/**
 * M1-143 出包后机读（Chief 2026-11-21 UTC 令）：**δ 恒定性**。
 *
 * 令的原文口径：段落／标题／列表项／代码围栏各一，外加「紧贴视口顶」。
 * 这里落成「四类锚各两条采样」：
 *   - A 组「紧贴视口顶」：`yMargin ≈ 0`，即锚块顶正好压在视口顶（历史最容易出问题的一拍）；
 *   - B 组「同块内位移 8px」：把同一块再上滚 8px，`yMargin ≈ −8`。
 * 两组的 δ 必须**同值**——δ 是块自身的「文字顶 − 块顶」偏移，是块的属性，
 * 不是滚动位置的函数。δ 随位置漂移就说明又在两套坐标系之间混算（738 那次的老病）。
 *
 * δ 的定义（`packages/editor-core/src/scroll-restore.ts` capture 段）：
 *   `deltaPx = 文字顶(文档系) − 块顶(文档系)`
 * 量纲正确时它必须是**行高量级**（本夹具实测几 px）；出过一次 −5364（视口系减文档系），
 * 那次把 6235 推了出去、恒定误差 738。所以本稿只钉三件事：
 *   ① δ 可得（不是 undefined／null）；
 *   ② |δ| ≤ 2 × 该行行高（行高量级；混系缺陷给的是几百到几千，差两个数量级）；
 *   ③ 同块 A/B 两条采样 δ 相同（|Δ| ≤ 0.5px）——恒定性本体。
 *
 * 读数面只走**产品真实路径**：切走那一刻 `captureScrollRestore` 落锚、切回那一刻
 * `applyScrollRestore` 落位；δ 由恢复入口回显到 counters（Core `5f80229` 加的只读回显，
 * 桥 `getScrollRestoreCounters()` 同一对象透传）。不注入、不改产品码、不手造事务。
 *
 * 定位方式：锚块顶用 DOM 实测（`.cm-line` 的 rect 换算到文档系），不依赖 CM 内部高度图
 * ——大文档高度图是估算的，本稿也不是它的判据。目标先经 `visibleRanges` 二分滚进视口，
 * 再按元素 rect 的残差反馈把块顶压到视口顶（CM6 会夹取 scrollTop，故装置只断言
 * 「块落在哪」，不断言 scrollTop 等于请求值）。**锚自证**：capture 选锚是
 * `lineBlockAtHeight(scrollTop − documentPadding.top)`，它的视口顶含内边距，所以按
 * 4px 步长抬到 capture 的 `lineNumber` ＝ 目标行为止；B 组还要求 `anchorFrom` 与 A 组
 * 逐位相同（同块才可比 δ）。锚没落在目标块上一律按装置错报，不算产品红。
 *
 * 跑法（显式 spec，不裸跑；e2e 单跑道，先持锁）：
 *   bash tests/e2e/lock.sh acquire QA-m1-143-<pid>
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-143-delta-invariance.spec.ts --workers=1
 *
 * 读数为红时的交件口径：把 `M1-143 δ READOUT` 那一行原样交票面，写清是哪一类锚、
 * 哪一组（A 紧贴／B 位移 8px）、δ 与行高各是多少。本用例不带 `test.fail` 壳。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'

import {
  activateTab,
  assertNoPageError,
  getMarkdown,
  getScrollRestoreCounters,
  getViewport,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

const TARGET_TAB = 'δ.md'
const OTHER_TAB = '短.md'

/** 四类锚的定位标记（在夹具里各出现一次，供 DOM 文本匹配用）。 */
const MARKERS = {
  paragraph: '段落 37 号',
  heading: '标题目标',
  listItem: '列表目标',
  codeFence: '代码目标',
} as const

type AnchorKind = keyof typeof MARKERS

const KIND_ORDER: readonly AnchorKind[] = ['paragraph', 'heading', 'listItem', 'codeFence']

/**
 * 夹具：纯文本段落铺底，四类锚各一处，且四类都不在文首／文末（避免首末块的夹取特例）。
 * 段落一律单行一块（块间空行），保证「块顶」与「行顶」可分辨。
 */
function buildDoc(): string {
  const blocks: string[] = ['# 标题甲', '']
  const para = (n: number): string => `段落 ${n} 号：δ 恒定性夹具行`
  for (let i = 1; i <= 40; i += 1) blocks.push(para(i), '')
  blocks.push('## 标题目标', '')
  for (let i = 41; i <= 70; i += 1) blocks.push(para(i), '')
  blocks.push('- 列表目标：δ 恒定性夹具项', '')
  for (let i = 71; i <= 100; i += 1) blocks.push(para(i), '')
  blocks.push('```js', 'const 代码目标 = 1', '```', '')
  for (let i = 101; i <= 140; i += 1) blocks.push(para(i), '')
  return blocks.join('\n')
}

interface CountersReadout {
  readonly deltaPx: number | null
  readonly yMargin: number | null
  readonly anchorFrom: number | null
  readonly lineNumber: number | null
  readonly lastError: number | null
  readonly lastScrollTop: number | null
  readonly lastAnchorTop: number | null
  readonly frames: number | null
  readonly writes: number | null
  readonly stopReason: string | null
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

async function readCounters(page: Page): Promise<CountersReadout> {
  const raw = (await getScrollRestoreCounters(page)) as unknown as Record<string, unknown> | null
  return {
    deltaPx: num(raw?.deltaPx),
    yMargin: num(raw?.yMargin),
    anchorFrom: num(raw?.anchorFrom),
    lineNumber: num(raw?.lineNumber),
    lastError: num(raw?.lastError),
    lastScrollTop: num(raw?.lastScrollTop),
    lastAnchorTop: num(raw?.lastAnchorTop),
    frames: num(raw?.frames),
    writes: num(raw?.writes),
    stopReason: typeof raw?.stopReason === 'string' ? raw.stopReason : null,
  }
}

/** 等收敛循环收尾（`cancelled` 是初值，落到终态才算这一拍读完）。 */
async function readCountersSettled(page: Page): Promise<CountersReadout> {
  await expect
    .poll(async () => (await readCounters(page)).stopReason, { timeout: 15_000 })
    .not.toBe('cancelled')
  return readCounters(page)
}

/** 目标行顶相对滚动容器顶的偏移（正值＝行在视口顶下方）。DOM 实测，不碰高度图。 */
async function lineResidual(scroller: Locator, marker: string): Promise<number> {
  const line = scroller.locator('.cm-line', { hasText: marker }).first()
  await expect(line, `夹具里找不到「${marker}」这一行——装置错，不是产品缺陷`).toHaveCount(1)
  const box = await line.boundingBox()
  const scrollerBox = await scroller.boundingBox()
  expect(box, '目标行没有布局盒——装置错').not.toBeNull()
  expect(scrollerBox, '滚动容器没有布局盒——装置错').not.toBeNull()
  return (box!.y - scrollerBox!.y) as number
}

/** 目标行自身的布局盒（判据② 的「行高量级」用它，不用视口顶那一行猜）。 */
async function anchorLineHeight(scroller: Locator, marker: string): Promise<number> {
  const line = scroller.locator('.cm-line', { hasText: marker }).first()
  await expect(line, `夹具里找不到「${marker}」这一行——装置错，不是产品缺陷`).toHaveCount(1)
  const box = await line.boundingBox()
  expect(box, '目标行没有布局盒——装置错').not.toBeNull()
  return box!.height
}

async function nextFrame(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
}

/**
 * 把目标行顶滚到距视口顶 `want`（px）处，按 DOM 实测残差反馈收敛（最多 8 轮）。
 *
 * **不断言 `scrollTop` 等于写进去的值**：CM6 会在 measure 里夹取／改写它——本轮实测
 * 写 4891.625 落 4819（差 72.6px，10s 不收敛）。装置要量的是「块落在哪」，不是
 * 「scrollTop 数字是多少」；判据量的是块顶与文字顶之差（δ），与 scrollTop 无关。
 * 夹住了就记实际落位值，不硬凑。
 */
async function placeBlock(
  scroller: Locator,
  page: Page,
  marker: string,
  want: number,
): Promise<{ scrollTop: number; residual: number }> {
  let residual = await lineResidual(scroller, marker)
  for (let i = 0; i < 8; i += 1) {
    if (Math.abs(residual - want) <= 1) break
    const current = await scroller.evaluate((el) => el.scrollTop)
    await scroller.evaluate((el, value) => {
      el.scrollTop = value
    }, current + (residual - want))
    await nextFrame(page)
    const after = await lineResidual(scroller, marker)
    const moved = Math.abs(after - residual) >= 0.5
    residual = after
    if (!moved) break
  }
  const scrollTop = await scroller.evaluate((el) => el.scrollTop)
  console.log(`δ PLACE ${JSON.stringify({ marker, want, scrollTop, residual })}`)
  return { scrollTop, residual }
}

/** 把目标 doc 偏移滚进视口（在 scrollTop 上二分；visibleRanges 是单调映射）。 */
async function bringIntoView(scroller: Locator, page: Page, targetOffset: number): Promise<void> {
  let lo = 0
  let hi = await scroller.evaluate((el) => el.scrollHeight)
  let top = Math.round(hi / 2)
  for (let i = 0; i < 16; i += 1) {
    await scroller.evaluate((el, value) => {
      el.scrollTop = value
    }, top)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
    const vp = await getViewport(page)
    const from = Math.min(...vp.visibleRanges.map((r) => r.from))
    const to = Math.max(...vp.visibleRanges.map((r) => r.to))
    if (targetOffset >= from && targetOffset <= to) return
    if (targetOffset < from) hi = top
    else lo = top
    const next = Math.round((lo + hi) / 2)
    if (next === top) return
    top = next
  }
}

/** 视口顶那一行的行高（行高量级阈值用现场值，不写死像素）。 */
async function topLineMetrics(scroller: Locator): Promise<{
  text: string
  lineHeight: number
  topInViewport: number
}> {
  return scroller.evaluate((el) => {
    const sr = el.getBoundingClientRect()
    const lines = Array.from(el.querySelectorAll('.cm-line'))
    let best: Element | null = null
    let bestTop = Number.POSITIVE_INFINITY
    for (const line of lines) {
      const top = line.getBoundingClientRect().top - sr.top
      if (top >= -2 && top < bestTop) {
        best = line
        bestTop = top
      }
    }
    if (best === null) return { text: '', lineHeight: 0, topInViewport: Number.NaN }
    const measured = Number.parseFloat(getComputedStyle(best).lineHeight)
    const rect = best.getBoundingClientRect()
    return {
      text: (best.textContent ?? '').slice(0, 40),
      lineHeight: Number.isFinite(measured) ? measured : rect.height,
      topInViewport: bestTop,
    }
  })
}

/** 切走再切回：capture 落在切走那一刻，restore 落在切回那一刻（产品真实路径）。 */
async function switchAwayAndBack(page: Page): Promise<void> {
  expect(await activateTab(page, OTHER_TAB), '切不到另一标签——装置错').toBe(true)
  expect(await activateTab(page, TARGET_TAB), '切不回目标标签——装置错').toBe(true)
}

interface Sample {
  readonly kind: AnchorKind
  readonly group: 'pin' | 'offset8'
  readonly scrollTop: number
  readonly residual: number
  readonly shift: number
  readonly expectedLineNumber: number
  readonly anchorHeight: number
  readonly counters: CountersReadout
  readonly topLine: { text: string; lineHeight: number; topInViewport: number }
}

/** 一拍完整采样：落位（DOM 残差反馈）→ 切走切回（产品真实 capture/restore）→ 读 counters。 */
async function captureAt(
  scroller: Locator,
  page: Page,
  marker: string,
  want: number,
): Promise<Omit<Sample, 'kind' | 'group' | 'shift' | 'expectedLineNumber' | 'anchorHeight'>> {
  const placed = await placeBlock(scroller, page, marker, want)
  await switchAwayAndBack(page)
  return {
    scrollTop: placed.scrollTop,
    residual: placed.residual,
    counters: await readCountersSettled(page),
    topLine: await topLineMetrics(scroller),
  }
}

/**
 * 装置自证：capture 的锚必须落在**目标那一行**上。
 * capture 选锚用 `lineBlockAtHeight(scrollTop − documentPadding.top)`（产品 dist 同一式），
 * 它的「视口顶」含内容内边距，所以块顶压到 scrollDOM 顶（residual=0）时锚还停在**上一块**。
 * 锚掉到上一块＝装置没压在视口顶，这种红不算产品红。
 */
function anchorOnTarget(doc: string, expectedLineNumber: number, counters: CountersReadout): boolean {
  if (counters.lineNumber !== expectedLineNumber) return false
  const from = counters.anchorFrom
  if (from === null) return false
  const lineStart = doc.lastIndexOf('\n', from - 1) + 1
  const lineEnd = doc.indexOf('\n', from)
  return doc.slice(lineStart, lineEnd === -1 ? doc.length : lineEnd).length > 0
}

test.describe('M1-143 δ 恒定性：四类锚 × 紧贴视口顶 / 同块位移 8px', () => {
  test('δ 必须是行高量级，且同一块在两种滚动位置下同值', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)

    const doc = buildDoc()
    await openTab(page, TARGET_TAB, doc)
    await expect.poll(() => getMarkdown(page)).toBe(doc)
    await openTab(page, OTHER_TAB, '# 短\n\n短内容\n')
    // openTab 会把新标签激活，DOM 此刻显示的是短文档；先切回目标标签再定位（否则一定找不到行）。
    expect(await activateTab(page, TARGET_TAB), '切不回目标标签——装置错').toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(doc)

    const scroller = page.locator('.cm-scroller')
    await expect(scroller, '编辑器没渲染出 .cm-scroller——装置错').toHaveCount(1)

    const samples: Sample[] = []

    for (const kind of KIND_ORDER) {
      const marker = MARKERS[kind]
      const targetOffset = doc.indexOf(marker)
      expect(targetOffset, `夹具里找不到「${marker}」——装置错`).toBeGreaterThan(0)
      const expectedLineNumber = doc.slice(0, targetOffset).split('\n').length

      await bringIntoView(scroller, page, targetOffset)
      const anchorHeight = await anchorLineHeight(scroller, marker)

      // A 组「紧贴视口顶」：块顶压到 scrollDOM 顶时 capture 仍选上一块（内边距语义），
      // 故按 4px 步长把块顶再抬，直到 capture 的锚＝目标那一行；取到的那一拍才是
      // 产品的「挖口顶」，yMargin 是产品自己的读数，不手算内边距。
      let pin: Sample | null = null
      let pinWant = 0
      for (let want = 0; want >= -40; want -= 4) {
        const at = await captureAt(scroller, page, marker, want)
        pin = { kind, group: 'pin', shift: 0, expectedLineNumber, anchorHeight, ...at }
        pinWant = want
        if (anchorOnTarget(doc, expectedLineNumber, at.counters)) break
      }
      expect(
        pin!.counters.lineNumber,
        `【装置】${kind} 的锚落在第 ${pin!.counters.lineNumber} 行，不是目标第 ${expectedLineNumber} 行——块没压到视口顶，红不算产品红`,
      ).toBe(expectedLineNumber)
      samples.push(pin!)

      // B 组：同一块再上滚 8px（块高不足时退到 4px，shift 原样进 READOUT）；锚块必须仍是它。
      let off: Sample | null = null
      for (const shift of [8, 4]) {
        const at = await captureAt(scroller, page, marker, pinWant - shift)
        off = { kind, group: 'offset8', shift, expectedLineNumber, anchorHeight, ...at }
        if (at.counters.anchorFrom === pin!.counters.anchorFrom) break
      }
      expect(
        off!.counters.anchorFrom,
        `【装置】${kind} 的 B 组锚（第 ${off!.counters.lineNumber} 行）不是 A 组同一块（第 ${pin!.counters.lineNumber} 行）——同块对比不成立，装置错`,
      ).toBe(pin!.counters.anchorFrom)
      samples.push(off!)
    }

    await assertNoPageError(page, 'δ 恒定性采样')

    console.log(`M1-143 δ READOUT ${JSON.stringify({ samples })}`)

    // ── 判据①：δ 可得（装置面完好；null 一律不许当 0）───────────────────────
    for (const sample of samples) {
      expect(
        sample.counters.deltaPx,
        `【1/3】${sample.kind}/${sample.group} 的 δ 读不到（null）——capture 回显缺失或走了回退分支`,
      ).not.toBeNull()
    }

    // ── 判据②：|δ| ≤ 2 × 行高（行高量级；混系缺陷给的是几百到几千）──────────
    for (const sample of samples) {
      const delta = sample.counters.deltaPx!
      const budget = Math.max(sample.anchorHeight, 12) * 2
      expect(
        Math.abs(delta),
        `【2/3】${sample.kind}/${sample.group} 的 δ=${delta}px 超出 2×行高（${budget.toFixed(1)}px）——量纲或坐标基准又混了（预算＝2×锚块行高 ${sample.anchorHeight.toFixed(1)}px）`,
      ).toBeLessThanOrEqual(budget)
    }

    // ── 判据③：同块 A/B 两组 δ 同值（恒定性本体；δ 不许随滚动位置漂移）─────
    for (const kind of KIND_ORDER) {
      const pin = samples.find((s) => s.kind === kind && s.group === 'pin')
      const off = samples.find((s) => s.kind === kind && s.group === 'offset8')
      expect(pin, `${kind} 缺 pin 样本`).not.toBeUndefined()
      expect(off, `${kind} 缺 offset8 样本`).not.toBeUndefined()
      expect(
        Math.abs(pin!.counters.deltaPx! - off!.counters.deltaPx!),
        `【3/3】${kind} 的 δ 随滚动位置漂移：紧贴 ${pin!.counters.deltaPx} vs 位移 8px ${off!.counters.deltaPx}`,
      ).toBeLessThanOrEqual(0.5)
    }

    // ── 读数面（不参与判据，供票面／汇报引用）：yMargin／落位残差／实际位移原样进 READOUT ──
    for (const sample of samples) {
      expect(
        sample.counters.yMargin,
        `${sample.kind}/${sample.group} 的 yMargin 读不到——回显缺失`,
      ).not.toBeNull()
    }
  })
})
