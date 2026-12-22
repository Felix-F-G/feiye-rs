import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'
import { switchTheme } from './theme-audit'

/**
 * M1-147 验收第 2 条（Chief 本群 #24313 判据根修正；票面订正 `fe2c85d`）。
 *
 * 判据根：`cache` 是 `widget-registry.ts:34` 的模块级单例、普通 `Map`、产品路径无
 * `clear`；`mermaid.ts:51-53` 只有 `get` 到非空串才出 SVG、否则出骨架。所以「同 key
 * 二次实例化骨架」在产品里**不可达**（有高度缓存必有 SVG），只能在单测里手工清键伪造。
 *
 * 真正可达、用户能看见的漂移源＝**同源码换主题**：`mermaid.ts:43` 的 key 是
 * `mermaid:${themeId}:${hashKey(code)}`，主题在键里，切主题必然 miss、骨架重现、
 * 按源码行数估高（`registry/instance.ts:215-224` 的 `measureEstimatedHeight`）再跳到
 * 真实像素高。修法（#24313）：实测高按主题无关键另存一份，骨架 setup 先查它。
 *
 * 这条腿的取证难点与做法：
 * - 骨架是**瞬时态**（真 mermaid 出图只要几十到几百 ms），`await expect` 抓不住，
 *   所以在切主题**之前**装一个 rAF 采样器，逐帧记 `data-md-state` 与骨架盒高，
 *   切完再把整段样本取回来判。样本为空＝这条腿没测到对象，按装置红处理，不许当绿。
 * - 断言是**相对**的：骨架高 ≈ 上一次实测高，不写死像素。绝对跳动量依赖真实渲染，
 *   票面已把首开（真 miss）的行数估算残差记为已知近似，不判红。
 * - 切主题必须在**同一文档、同一实例**上做（先亮后暗），用刷新后的新文档比就变成
 *   「首次首画 vs 首次首画」，测不到缓存命中（Chief 本群 #24313 后令）。
 *
 * 超时余量（宽 90s）：懒加载 mermaid（约 3MB）＋首次 initialize＋本例要出两次图
 * （亮→暗→回亮），30s 默认值在整仓 4 worker 并发下不够；断言口径一字未放宽。
 */
test.describe.configure({ timeout: 90_000 })

const FENCE = '```'

/** 竖向流程图：源码行数与真实像素高天然不成比例，正是这条腿要抓的漂移。 */
const CODE = [
  'flowchart TD',
  '  A[开始] --> B{第一层判断}',
  '  B -->|是| C[分支一]',
  '  B -->|否| D{第二层判断}',
  '  D -->|是| E[分支二]',
  '  D -->|否| F[分支三]',
  '  C --> G[汇合]',
  '  E --> G',
  '  F --> G',
  '  G --> H[结束]',
].join('\n')

/** 图后面留长段落：图高变化时下方内容跟着走，便于同时观察布局是否被压坏。 */
const DOC = [
  '# 切主题骨架',
  '',
  `${FENCE}mermaid`,
  CODE,
  FENCE,
  '',
  '图后面的段落第一段：切主题后这张图的高度不该变。',
  ...Array.from({ length: 30 }, (_, i) => `图后面的段落第 ${i + 2} 段：撑出滚动量。`),
  '',
].join('\n')

interface SkeletonSample {
  state: string | null
  /** 骨架盒高（`getBoundingClientRect`）；骨架不在时 null */
  skeletonH: number | null
  /** 骨架行内 style.height 原文（widget 自己算的估高）——与上面矩形高对照，判断有没有被容器拉伸 */
  skeletonStyleH: string | null
  /** `.md-diagram` 外层盒高，用于「出图后高度没变」的对照 */
  diagramH: number | null
  /** widget tile 根盒高与其行内 style（CM6 高度图/占位盒都可能钉住它） */
  rootH: number | null
  rootStyle: string | null
}

/** 装逐帧采样器：切主题前调用，切完用 `readSamples` 取回整段。 */
async function startSampling(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Sample = {
      state: string | null
      skeletonH: number | null
      skeletonStyleH: string | null
      diagramH: number | null
      rootH: number | null
      rootStyle: string | null
    }
    const holder = window as unknown as { __m1147Samples?: Sample[]; __m1147Stop?: () => void }
    const round2 = (value: number): number => Math.round(value * 100) / 100
    const samples: Sample[] = []
    holder.__m1147Samples = samples
    let running = true
    holder.__m1147Stop = () => {
      running = false
    }
    const tick = (): void => {
      if (!running) return
      const diagram = document.querySelector<HTMLElement>('.cm-content .md-diagram')
      if (diagram != null) {
        const skeleton = diagram.querySelector<HTMLElement>('.md-diagram__skeleton')
        const root = diagram.closest<HTMLElement>('.md-widget')
        samples.push({
          state: diagram.getAttribute('data-md-state'),
          skeletonH:
            skeleton == null ? null : round2(skeleton.getBoundingClientRect().height),
          skeletonStyleH: skeleton?.style.height || null,
          diagramH: round2(diagram.getBoundingClientRect().height),
          rootH: root == null ? null : round2(root.getBoundingClientRect().height),
          rootStyle: root?.getAttribute('style') || null,
        })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}

async function readSamples(page: Page): Promise<SkeletonSample[]> {
  return page.evaluate(() => {
    type Sample = {
      state: string | null
      skeletonH: number | null
      skeletonStyleH: string | null
      diagramH: number | null
      rootH: number | null
      rootStyle: string | null
    }
    const holder = window as unknown as { __m1147Samples?: Sample[]; __m1147Stop?: () => void }
    holder.__m1147Stop?.()
    return holder.__m1147Samples ?? []
  })
}

function logReadout(tag: string, value: unknown): void {
  console.log(`M1-147 READOUT ${tag} ${JSON.stringify(value)}`)
}

/** 骨架采样里第一条「有骨架、有高度」的样本；没采到返回 null。 */
function firstSkeleton(samples: readonly SkeletonSample[]): SkeletonSample | null {
  return samples.find((s) => s.state === 'loading' && (s.skeletonH ?? 0) > 0) ?? null
}

async function diagramBox(page: Page): Promise<{ height: number; state: string | null }> {
  return page.locator('.cm-content .md-diagram').first().evaluate((el) => {
    const rect = (el as HTMLElement).getBoundingClientRect()
    return {
      height: Math.round(rect.height * 100) / 100,
      state: (el as HTMLElement).getAttribute('data-md-state'),
    }
  })
}

test.describe('M1-147：切主题时 mermaid 骨架用上一次实测高', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('① 同文档同实例切主题：骨架高≈上一次实测高；切回缓存命中同步出图无骨架', async ({
    page,
  }) => {
    await loadMarkdown(page, DOC, 'm1-147-theme-switch.md')

    const diagram = page.locator('.cm-content .md-diagram')
    await expect(diagram).toHaveCount(1)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    // 先亮：等真 mermaid 出图（懒加载 3MB，首画慢），拿到实测高
    await expect(page.locator('.cm-content .md-diagram[data-md-state="ready"]')).toHaveCount(1, {
      timeout: 60_000,
    })
    await expect(page.locator('.cm-content .md-diagram svg')).toHaveCount(1)
    const lightBox = await diagramBox(page)
    logReadout('①-light-ready', lightBox)
    expect(lightBox.state, '亮色首画应已完成').toBe('ready')
    expect(lightBox.height, '实测高必须非零，否则这条腿没有比较基数').toBeGreaterThan(0)

    // 切暗：采样器先装好，再点主题——骨架是瞬时态，事后抓不到
    await startSampling(page)
    await switchTheme(page, 'dark')
    const darkSamples = await readSamples(page)
    await expect(page.locator('.cm-content .md-diagram[data-md-state="ready"]')).toHaveCount(1, {
      timeout: 60_000,
    })
    const darkBox = await diagramBox(page)
    const skeleton = firstSkeleton(darkSamples)
    logReadout('①-dark', {
      skeleton,
      darkBox,
      sampleCount: darkSamples.length,
      loadingFrames: darkSamples.filter((s) => s.state === 'loading').length,
    })

    // 装置自证：切主题必须重现骨架，否则这条腿测的不是「骨架用了什么高」
    expect(
      skeleton,
      `切主题后没采到带高度的骨架（样本 ${darkSamples.length} 帧）——若不是缓存残留，这条腿就是装置红`,
    ).not.toBeNull()

    // 主体断言：骨架高 ≈ 上一次实测高（相对断言，容差 max(2px, 2%)）
    const measured = lightBox.height
    const tolerance = Math.max(2, measured * 0.02)
    expect(
      Math.abs((skeleton as SkeletonSample).skeletonH! - measured),
      `切主题骨架高应＝上一次实测高 ${measured}px（实测 ${(skeleton as SkeletonSample).skeletonH}px，容差 ${tolerance.toFixed(2)}px）——差大＝骨架还在用源码行数估高`,
    ).toBeLessThanOrEqual(tolerance)

    // 同一张图换配色：出图后高度不变（不是重新排版）
    expect(
      Math.abs(darkBox.height - measured),
      `换主题后图高应不变（亮 ${measured}px／暗 ${darkBox.height}px）`,
    ).toBeLessThanOrEqual(2)
    // 暗色是真的重画了（缓存没把旧配色 SVG 顶回来）
    await expect(diagram).toHaveAttribute('data-md-key', /mermaid:dark:/)

    // 切回亮：同 key 缓存命中 → 同步出 SVG、全程不出现骨架
    await startSampling(page)
    await switchTheme(page, 'light')
    const backSamples = await readSamples(page)
    const backSkeleton = firstSkeleton(backSamples)
    logReadout('①-back-to-light', {
      skeleton: backSkeleton,
      sampleCount: backSamples.length,
      loadingFrames: backSamples.filter((s) => s.state === 'loading').length,
      box: await diagramBox(page),
    })
    await expect(page.locator('.cm-content .md-diagram[data-md-state="ready"]')).toHaveCount(1)
    expect(
      backSkeleton,
      '切回亮色时应命中缓存、同步出 SVG，不出现骨架（缓存命中路径行为不变）',
    ).toBeNull()

    // 回归守卫：内容没被改、没有页面错、图后段落仍在图下方
    expect(await getMarkdown(page)).toBe(DOC)
    const following = page
      .locator('.cm-content .cm-line')
      .filter({ hasText: '图后面的段落第一段' })
      .first()
    const geometry = await page.evaluate(() => {
      const diagramEl = document.querySelector('.cm-content .md-diagram')
      const line = Array.from(document.querySelectorAll('.cm-content .cm-line')).find((el) =>
        (el.textContent ?? '').includes('图后面的段落第一段'),
      )
      if (diagramEl == null || line == null) return null
      return {
        diagramBottom: diagramEl.getBoundingClientRect().bottom,
        lineTop: line.getBoundingClientRect().top,
      }
    })
    expect(geometry, '图与图后段落都必须还在 DOM（定位自证）').not.toBeNull()
    await expect(following).toBeVisible()
    expect(
      (geometry as { diagramBottom: number; lineTop: number }).lineTop,
      '图后段落顶不得压进图（切主题后布局不许重叠）',
    ).toBeGreaterThanOrEqual((geometry as { diagramBottom: number; lineTop: number }).diagramBottom - 1)
    await assertNoPageError(page, '①切主题骨架')
  })
})
