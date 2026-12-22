/**
 * M1-143 复现稿（QA）：多标签切走再切回，大文档视图没有滚回光标所在块。
 *
 * 来由：锋哥 0.19.0 真机报「打开 5000-blocks.md，光标放到第 1075 块附近，切到别的 tab
 * 再切回，落点不是原来那块」。Chief 立票 `docs/tickets/m1-143-tab-switch-large-doc-restore.md`
 * （`a5bf3d5`）。M1-134 修过同现象（0.17.0 §二 全过），但它的回归夹具是 400 行纯文本、
 * 零代码块；本文件用真实 5000 块档，是「验证面缺口」的补稿，不写成「回归」。
 *
 * 判据分工（Chief 2026-11-21 本群令）：
 *   ③ 主判据：切回后光标所在行必须落在视口内（桥 `getViewport().visibleRanges` 现算）。
 *   ② 已知前提，不作判据：锋哥判别「光标还在原块，只是视图没滚到它」——本稿把它记成
 *      前提核对，红了说明机理归侧要重查，不直接当红证据。
 *   ① 辅助记录：`.cm-scroller` 的 scrollTop 回到切走那一刻 ±2px。**大文档高度是估算的**
 *      （CM6 只测视口），所以像素位只作辅助记录，主判据用 ③。
 *
 * 装置身份（硬钉，红了是装置无效、不是产品红）：
 *   - 夹具由本文件现生成，必须与 test-docs 的 `5000-blocks.md` 逐字节同形：
 *     837,627 B、sha256 d8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4
 *     （m1-133 钉过；树上无实体，在 test-docs 包）。
 *   - **该夹具有一处特例**：第 1200 块与第 1201 块之间少一个空行，其余 4998 处都有。
 *     生成式照抄这个特例，才能逐字节对上钉值；别把特例当笔误改掉——改了 sha 就不对。
 *   - 落点走真实键序：Ctrl+F 搜「第 1075 块」→ Esc → 点命中行（元素级点击，不点坐标），
 *     然后断言光标确实落在第 1075 块的标题行；点错即装置红。
 *
 * 跑法（显式 spec，不裸跑；e2e 单跑道，先持锁）：
 *   bash tests/e2e/lock.sh acquire QA-m1-143
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-143-tab-switch-large-doc.spec.ts --workers=1
 *
 * 夹取饱和列（Chief 2026-11-21 补钉）：READOUT 里 `restoreTop/restoreScrollHeight/restoreClientHeight/
 * restoreClampMax/restoreSaturated`（切回后立刻）、`frame*`（两个 rAF 后，夹取第二发之后）、
 * `settledScrollHeight/settledClientHeight`（收敛）、`converged*`＋`backTopStillUnderCeiling`。
 * 若 backTop 正好等于某刻的 scrollHeight−clientHeight（±2px），说明写进去的是夹取天花板、
 * 机理闭合；不等则 ADR 前提要改。**这几列只作诊断，不参与判据**。
 *
 * 读数为红时（现在应为红）：把 `M1-143 READOUT` 那一行原样交票面，红证据入票后才谈修法。
 * 本用例**故意不带 `test.fail` 壳**：现在应为红（红证据保留），修好后自然转绿，断言不改；
 * 登记见 `tests/e2e/README.md` 的「已知红」段（票号 M1-143）。
 *
 * ## 装置 v4（Chief 2026-11-21 UTC ② 裁定，让路腿）
 *
 * 证词拆成两段，各自独立取证：
 *   - **滚轮位移是否真的发生**：由 control 腿证明——循环停住后在同一位置再投一次**真实**
 *     `page.mouse.wheel`，位移必须 >50px（实测 900px）。真实输入管线没被替代。
 *   - **让路反应是否发生**：由**页内派发的 `wheel`** 证明——`new WheelEvent('wheel',
 *     {bubbles:true})` 派在 `.cm-scroller` 上，命中产品自己注册的那个冒泡监听器
 *     （`scroll-restore.ts:392` `addEventListener('wheel', onGestureIntent)`），
 *     `stop('user-scroll')` 走的是同一条代码路径。失去的只是「CDP 传输」这一项装置属性。
 *
 * 为什么放弃 CDP 滚轮（**装置 v3 读数，原样留档**）：δ 修复后收敛窗只剩 frames 1→3
 * ≈**32ms**，而页内首帧闸 resolve 到 CDP `mouse.wheel` 真正落页是 **531.9ms**（≈16 倍）——
 * 渲染器忙时输入送不进来，不是「等得更巧」能解决的往返。真机上人手滚动时窗口宽得多。
 * **e2e 不测 CDP 传输。**
 *
 * ## 注入验红（Chief 2026-11-21 UTC 令，装置自证）
 *
 * 规矩（同 M1-142 `4c118c5` 教训）：新装置必须拿一次**故意注入的坏产品态**验出红、
 * 改回再验绿，只贴绿不认。注入器与 v3 相同：
 *
 *   M1143_INJECT_NO_SYNC_STOP=1 时，用 `page.addInitScript` 在应用脚本之前包一层
 *   `EventTarget.prototype.addEventListener`，把循环注册在 `.cm-scroller` 上的
 *   `wheel`／`touchstart`／`pointerdown` 监听器吞掉（我们自己的监听器带 `__m1143Ours`
 *   标记、放行）。产品态于是退回到「靠 scrollTop 差判别方向」的旧路，同步让路不存在。
 *
 * 期望结果（两条都必须是这个方向，反过来就是装置没能力）：
 *   - 注入态：**三条判据全红**，由 `stopReasonAtWheel` / `writes@轮 ≠ writes@稳定` /
 *     页内延迟 >1 帧 三条**软断言**报出（`expect.soft` 一次收齐，不早退）。
 *   - 改回（不设环境变量）：**三条全绿**。
 *
 * 注入器自身也有装置断言（先跑、必须绿）：吞掉的监听器数必须 >0，否则「红」是假红
 * （说明注入点没打循环身上）。
 */
import { createHash } from 'node:crypto'
import { expect, test, type Locator, type Page } from '@playwright/test'

import {
  activateTab,
  assertNoPageError,
  getEditorSelection,
  getMarkdown,
  getScrollRestoreCounters,
  getViewport,
  openApp,
  openTab,
  requireBridge,
  toLf,
} from './bridge'

const BLOCKS = 5000
const FIXTURE_BYTES = 837_627
const FIXTURE_SHA256 = 'd8584318a1d58f7108ed4f49b95b3ff5a3c791856d36279bc7f3baba571c22c4'
const TARGET_BLOCK = 1075
const BIG_PATH = 'C:\\qa\\m1-143-5000-blocks.md'
const SHORT_DOC = '# 小乙\n\n切走用的短文档。\n'

/**
 * 注入验红开关（见文件头「注入验红」节）：设 1 时吞掉循环的输入事件监听器，
 * 产品退回到「靠 scrollTop 差判别让路」的旧行为——两处新装置必须因此转红。
 * 正常跑批不设，走真实产品路径。
 */
const INJECT_NO_SYNC_STOP = process.env.M1143_INJECT_NO_SYNC_STOP === '1'

/**
 * 头 6 行照抄 test-docs `5000-blocks.md`（0.12.0 真机验收用件）。
 * 注意：`1200` 这个数是夹具自带的旧标题文案，与本节实际 5000 块无关，别改。
 */
const HEADER = [
  '# 1200 个 js 代码块（0.12.0 真机验收用）',
  '',
  '每一节一个 ```js 围栏，共 1200 个。0.10.0 的 210 块档在 0.12.0 上应秒开；本档用于验证大文档首次装载切片：块数放大到 1200，装载时可见分片门。',
  '',
  '判读：打开即出正文、滚动与输入不卡；底部状态栏字数与块数口径正常；关闭再开不残留空白。',
  '',
]

interface BigDoc {
  readonly text: string
  /** 块号 → 标题行行号（0 基）。 */
  readonly headingLineOf: ReadonlyMap<number, number>
  /** 每行起始 doc 偏移（0 基行号 → 偏移）。 */
  readonly lineStarts: readonly number[]
}

function buildBigDoc(blocks: number): BigDoc {
  const lines: string[] = [...HEADER]
  const headingLineOf = new Map<number, number>()
  for (let i = 1; i <= blocks; i++) {
    headingLineOf.set(i, lines.length)
    lines.push(
      `## 第 ${i} 块`,
      '',
      `这一块的编号是 ${i}，下面是一个三行 js 代码块。`,
      '',
      '```js',
      `const n${i} = ${i}`,
      `console.log("block ${i}", n${i})`,
      `export default n${i}`,
      '```',
    )
    // 夹具特例（见文件头）：第 1200 块后没有空行。
    if (i !== 1200) lines.push('')
  }
  const text = `${lines.join('\n')}\n`
  const lineStarts: number[] = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lineStarts.push(i + 1)
  return { text, headingLineOf, lineStarts }
}

/** doc 偏移 → 行号（0 基）。 */
function lineOfOffset(doc: BigDoc, offset: number): number {
  let lo = 0
  let hi = doc.lineStarts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (doc.lineStarts[mid] <= offset) lo = mid
    else hi = mid - 1
  }
  return lo
}

/** 行号 → 该行所在块号（取标题行不大于该行的最大块）。 */
function blockAtLine(doc: BigDoc, line: number): number | null {
  let found: number | null = null
  for (const [block, headingLine] of doc.headingLineOf) {
    if (headingLine <= line && (found === null || headingLine > (doc.headingLineOf.get(found) ?? -1)))
      found = block
  }
  return found
}

/** scrollTop 连续两读一致才算稳定（CM6 的 measure 会在下一帧微调）。 */
async function settledScrollTop(scroller: Locator): Promise<number> {
  let last = Number.NaN
  for (let i = 0; i < 40; i++) {
    const now = await scroller.evaluate((el) => el.scrollTop)
    if (now === last) return now
    last = now
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return last
}

/** restore 那刻的高度几何：用来判 backTop 是否正好是夹取饱和值（scrollHeight−clientHeight）。 */
async function scrollerProbe(
  scroller: Locator,
): Promise<{ top: number; scrollHeight: number; clientHeight: number }> {
  return scroller.evaluate((el) => ({
    top: el.scrollTop,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
  }))
}

/**
 * 注入验红装置（只在 `M1143_INJECT_NO_SYNC_STOP=1` 时调用，见文件头）：
 * 在应用脚本之前包 `EventTarget.prototype.addEventListener`，吞掉循环注册在
 * `.cm-scroller` 上的手势监听器（`wheel`／`touchstart`／`pointerdown`）。
 * 带 `__m1143Ours` 标记的监听器（本 spec 自己的页内快照器）放行。
 *
 * 自证：吞掉的监听器数记在 `__m1143Swallowed`，断言必须 >0——为 0 说明注入没打到
 * 循环身上，后面两条「红」就是假红。
 */
async function installNoSyncStopInjection(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // 手势事件是循环让路路径的触发面（`scroll-restore.ts` 的 `onGestureIntent`）。
    const SWALLOWED = ['wheel', 'touchstart', 'pointerdown']
    const w = window as unknown as {
      __m1143Injected?: boolean
      __m1143Swallowed?: number
    }
    w.__m1143Injected = true
    w.__m1143Swallowed = 0

    const proto = EventTarget.prototype
    const nativeAdd = proto.addEventListener
    proto.addEventListener = function patchedAddEventListener(
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: boolean | AddEventListenerOptions,
    ): void {
      try {
        // 只有 `.cm-scroller` 上的手势监听器属于循环（CM6 自己的也在 scroller 上，
        // 一并吞掉——它们是同一条让路路径的注册面）。
        const onScroller = this instanceof Element && this.classList.contains('cm-scroller')
        const ours = (listener as { __m1143Ours?: boolean } | null)?.__m1143Ours === true
        if (onScroller && SWALLOWED.includes(type) && !ours) {
          w.__m1143Swallowed = (w.__m1143Swallowed ?? 0) + 1
          return
        }
      } catch {
        // 注入器自身绝不许影响应用：判断出错就走原生注册。
      }
      nativeAdd.call(this, type, listener as EventListener, options)
    } as typeof proto.addEventListener
  })
}

async function waitForDoc(page: Page, expected: string): Promise<void> {
  // 0.8MB 的取回比默认 5s 慢，按可见完成点轮询长度，再逐字比对一次。
  await expect
    .poll(async () => (await getMarkdown(page)).length, {
      timeout: 120_000,
      message: `大文档载入超时（期望 ${expected.length} 字符）`,
    })
    .toBe(expected.length)
  expect(await getMarkdown(page)).toBe(expected)
}

test.describe('M1-143 大量块文档：切走再切回后的视图复原', () => {
  test('5000 块档：切走再切回，光标所在行必须回到视口内（主判据③）', async ({ page }) => {
    // 0.8MB 首建 + 两次切换 + 1000+ 块渲染，默认 30s 不够（历史读数 30–40s 量级）。
    test.setTimeout(300_000)

    const big = buildBigDoc(BLOCKS)
    expect(
      Buffer.byteLength(big.text, 'utf8'),
      '装置红：生成件字节数与 test-docs 5000-blocks.md 不等（生成式被改过？）',
    ).toBe(FIXTURE_BYTES)
    expect(
      createHash('sha256').update(big.text, 'utf8').digest('hex'),
      '装置红：生成件与 test-docs 5000-blocks.md 不同形（m1-133 钉值）',
    ).toBe(FIXTURE_SHA256)

    await openApp(page)
    await requireBridge(page)

    await openTab(page, '大甲.md', big.text, BIG_PATH)
    await waitForDoc(page, big.text)
    // 让首建后的 measure/高亮/异步 widget 先沉淀，再谈落点（M1-99 静置窗同口径）。
    await page.waitForTimeout(1500)

    // 落点：真实键序。先点一行拿编辑器焦点（Mod-f 是编辑器键位，失焦不生效），
    // 再用查找面板把第 1075 块滚进视口，Esc 关面板，点命中行（元素级点击，不点坐标）。
    await page.locator('.cm-line').first().click()
    await page.keyboard.press('ControlOrMeta+f')
    const panel = page.locator('.md-find-panel')
    await expect(panel).toBeVisible()
    await page.locator('input.md-find-query').fill(`第 ${TARGET_BLOCK} 块`)
    await expect(page.locator('.md-find-hit.md-find-current')).toHaveCount(1, { timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(panel).not.toBeVisible()

    const headingLine = page.locator('.cm-line', { hasText: `第 ${TARGET_BLOCK} 块` })
    await expect(headingLine, '装置红：第 1075 块标题行未进视口（查找定位失效）').toHaveCount(1, {
      timeout: 20_000,
    })
    await headingLine.first().click()

    const caret = await getEditorSelection(page)
    expect(caret, '装置红：桥读不到选区').not.toBeNull()
    if (caret === null) return
    const caretLine = lineOfOffset(big, caret.anchor)
    const expectedHeadingLine = big.headingLineOf.get(TARGET_BLOCK)
    expect(
      caretLine,
      `装置红：点击后光标落在第 ${caretLine} 行，不在第 ${TARGET_BLOCK} 块标题行（${expectedHeadingLine}）`,
    ).toBe(expectedHeadingLine)

    const vpBefore = await getViewport(page)
    expect(vpBefore.docLength, '装置红：激活文档不是 5000 块档').toBe(big.text.length)
    expect(
      vpBefore.visibleRanges.some((r) => caret.anchor >= r.from && caret.anchor <= r.to),
      '装置红：切走前光标行就不在视口内，切回判据无意义',
    ).toBe(true)

    const scroller = page.locator('.cm-scroller')
    await expect(scroller).toHaveCount(1)
    // ① 块级判据的基准（Chief 2026-11-21 UTC 改判）：切走前视口顶部所在块。
    const topLineBefore = lineOfOffset(big, vpBefore.visibleRanges[0]?.from ?? 0)
    const topBlockBefore = blockAtLine(big, topLineBefore)
    const targetTop = await settledScrollTop(scroller)
    expect(targetTop, '装置红：夹具没撑出可滚高度').toBeGreaterThan(400)

    // 切走 → 切回。可见完成点仍是「文本对上」，之后留出恢复 effect 与估算高度
    // 逐块测出来的时间窗；红的时候这个位置不会再被写回，窗口长短不影响读数。
    // 逐帧轨迹（Chief 钉子第二发）：夹取若发生在 activateTab 返回之前的更早时刻，
    // 采样点抓不到；这里在切回**之前**起一个 rAF logger，逐帧记 scrollTop/scrollHeight/
    // clientHeight/可见行数，切回后停止并压成「状态变化点」序列。纯读取，不改产品。
    await page.evaluate(() => {
      const w = window as unknown as {
        __m1143Log?: Array<{ t: number; top: number; sh: number; ch: number; lines: number }>
        __m1143Stop?: boolean
      }
      w.__m1143Log = []
      w.__m1143Stop = false
      const t0 = performance.now()
      const tick = (): void => {
        const el = document.querySelector('.cm-scroller') as HTMLElement | null
        w.__m1143Log?.push({
          t: Math.round(performance.now() - t0),
          top: Math.round(el?.scrollTop ?? -1),
          sh: Math.round(el?.scrollHeight ?? -1),
          ch: Math.round(el?.clientHeight ?? -1),
          lines: document.querySelectorAll('.cm-line').length,
        })
        if (!w.__m1143Stop) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })

    // 归因探针（Chief：232,012 到底是谁写的）：切走前替换 `.cm-scroller` 实例的 scrollTop
    // setter，逐次记录「写入值 + 当时 scrollHeight + 调用栈前几行」。纯测试侧 DOM 挂钩，
    // 不碰产品代码；栈里能直接读出 measure.ts / MarkdownEditor.tsx / CM 自身谁落的手。
    await page.evaluate(() => {
      const w = window as unknown as {
        __m1143Writes?: Array<{ t: number; v: number; sh: number; ch: number; stack: string }>
      }
      const el = document.querySelector('.cm-scroller') as HTMLElement | null
      if (el === null) return
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
      if (desc?.get == null || desc.set == null) return
      const nativeGet = desc.get
      const nativeSet = desc.set
      w.__m1143Writes = []
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get(this: HTMLElement) {
          return nativeGet.call(this) as number
        },
        set(this: HTMLElement, value: number) {
          const stack = (new Error().stack ?? '')
            .split('\n')
            .slice(1, 7)
            .map((l) => l.trim().replace(/^at\s+/, '').replace(/https?:\/\/[^/]+\//, ''))
            .join(' | ')
          w.__m1143Writes?.push({
            t: Math.round(performance.now()),
            v: Math.round(Number(value)),
            sh: this.scrollHeight,
            ch: this.clientHeight,
            stack,
          })
          nativeSet.call(this, value)
        },
      })
    })

    await openTab(page, '小乙.md', SHORT_DOC)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(SHORT_DOC))
    expect(await activateTab(page, '大甲.md')).toBe(true)
    // restore 那刻的几何（Chief 钉子，2026-11-21）：恢复是在 switchTo 之后「立即夹取写一次＋
    // 下一帧 rAF 再夹一次」，两次都按当时的 scrollHeight 夹。此处取三组快照：
    // ① 切回后立刻（最接近 restore effect 的那刻）；② 两个 rAF 之后（夹取第二发之后）；
    // ③ 收敛后（现有 backTop 点）。若 backTop 等于第①/②组当时的 scrollHeight−clientHeight，
    // 说明写进去的就是夹取天花板、机理闭合；不等则 ADR 前提要改。
    const restoreProbe = await scrollerProbe(scroller)
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const frameProbe = await scrollerProbe(scroller)
    await waitForDoc(page, big.text)
    await page.waitForTimeout(1000)

    const backTop = await settledScrollTop(scroller)
    const backSel = await getEditorSelection(page)
    const vpAfter = await getViewport(page)
    const caretLineAfter = backSel === null ? null : lineOfOffset(big, backSel.anchor)
    const caretBlockAfter = caretLineAfter === null ? null : blockAtLine(big, caretLineAfter)
    const caretInView =
      backSel === null
        ? false
        : vpAfter.visibleRanges.some((r) => backSel.anchor >= r.from && backSel.anchor <= r.to)
    const topLineAfter = lineOfOffset(big, vpAfter.visibleRanges[0]?.from ?? 0)
    const settledGeo = await scrollerProbe(scroller)
    const settledProbeScrollHeight = settledGeo.scrollHeight
    const settledProbeClientHeight = settledGeo.clientHeight

    // 停 rAF logger，把逐帧记录压成「状态变化点」（只留 top / sh 有变化的帧）。
    await page.evaluate(() => {
      ;(window as unknown as { __m1143Stop?: boolean }).__m1143Stop = true
    })
    const trajectory = await page.evaluate(() => {
      const w = window as unknown as {
        __m1143Log?: Array<{ t: number; top: number; sh: number; ch: number; lines: number }>
      }
      return w.__m1143Log ?? []
    })
    const trajectoryChanges = trajectory
      .map((f, i) => ({ f, i }))
      .filter(({ f, i }) => {
        if (i === 0) return true
        const prev = trajectory[i - 1]
        return f.top !== prev.top || f.sh !== prev.sh
      })
      .map(({ f }) => f)
      .slice(0, 60)

    const scrollWrites = await page.evaluate(() => {
      const w = window as unknown as {
        __m1143Writes?: Array<{ t: number; v: number; sh: number; ch: number; stack: string }>
      }
      return (w.__m1143Writes ?? []).slice(0, 25)
    })

    // 机读读数行：红证据原样交票面（列名不要改，票面引用这个键）。
    // 夹取饱和判：backTop 与「该刻 scrollHeight−clientHeight」之差 ≤2px 即饱和。
    const saturated = (top: number, p: { scrollHeight: number; clientHeight: number }): boolean =>
      Math.abs(top - (p.scrollHeight - p.clientHeight)) <= 2
    console.log(
      `M1-143 READOUT ${JSON.stringify({
        targetTop,
        backTop,
        delta: backTop - targetTop,
        caretBlockBefore: TARGET_BLOCK,
        caretLineAfter,
        caretBlockAfter,
        caretInView,
        topLineAfter,
        topBlockAfter: blockAtLine(big, topLineAfter),
        topLineBefore,
        topBlockBefore,
        visibleRanges: vpAfter.visibleRanges,
        docLength: vpAfter.docLength,
        restoreTop: restoreProbe.top,
        restoreScrollHeight: restoreProbe.scrollHeight,
        restoreClientHeight: restoreProbe.clientHeight,
        restoreClampMax: restoreProbe.scrollHeight - restoreProbe.clientHeight,
        restoreSaturated: saturated(restoreProbe.top, restoreProbe),
        frameTop: frameProbe.top,
        frameScrollHeight: frameProbe.scrollHeight,
        frameClientHeight: frameProbe.clientHeight,
        frameClampMax: frameProbe.scrollHeight - frameProbe.clientHeight,
        frameSaturated: saturated(frameProbe.top, frameProbe),
        settledScrollHeight: settledProbeScrollHeight,
        settledClientHeight: settledProbeClientHeight,
        // 收敛后高度：backTop 已被冻结，仍按「当前 scrollHeight−clientHeight」是否已越过它判。
        convergedScrollHeight: await scroller.evaluate((el) => el.scrollHeight),
        convergedClientHeight: await scroller.evaluate((el) => el.clientHeight),
        backTopStillUnderCeiling: await scroller.evaluate(
          (el) => el.scrollHeight - el.clientHeight > el.scrollTop + 2,
        ),
        trajectoryFrames: trajectory.length,
        trajectoryChanges,
        scrollWrites,
      })}`,
    )

    // ② 已知前提核对（Chief：不作为红判据）。红了＝「光标也丢了」，机理归侧要重查。
    expect
      .soft(
        caretBlockAfter,
        '② 已知前提（非判据）：切回后光标应仍在第 1075 块；此项红说明机理归侧需复核',
      )
      .toBe(TARGET_BLOCK)
    // ① 块级判据（Chief 2026-11-21 UTC 口径，取代原像素 ±2px）：视口顶部必须还是同一块
    // （±1 块）。为什么不看像素：大文档高度是估高，切回收敛后同一逻辑行必然换基
    // （2026-11-21 实测 scrollTop 292371 → 368001，delta +75,630，块 1071 → 1071），
    // 换基是锚点恢复的固有性质，换任何载体都一样。「视口顶部还是同一块」才是恢复语义；
    // 像素差只进 READOUT 做记录，不进判据。
    const topBlockAfter = blockAtLine(big, topLineAfter)
    const sameTopBlock =
      topBlockBefore !== null && topBlockAfter !== null && Math.abs(topBlockAfter - topBlockBefore) <= 1
    expect(
      sameTopBlock,
      `① 块级判据：切回后视口顶部块 ${topBlockAfter} ≠ 切走前 ${topBlockBefore}（±1 块容差；`
        + `像素 ${targetTop} → ${backTop} 仅记录，不作判据）`,
    ).toBe(true)
    // ③ 主判据：切回后光标所在行落在视口内。
    expect(
      caretInView,
      `③ 主判据：切回后光标（偏移 ${backSel?.anchor}，第 ${caretBlockAfter} 块）不在视口内`
        + `（scrollTop ${targetTop} → ${backTop}，视口块 ${blockAtLine(big, topLineAfter)}）`,
    ).toBe(true)

    await assertNoPageError(page, 'M1-143 切回')
  })

  /**
   * 判据：`'user-scroll'` 让路路径（ADR-0021 硬约束②；Chief 2026-11-21 UTC 派单）。
   *
   * 为什么必须验：ADR 载体策略条把「首笔走 `scrollIntoView` effect、收敛循环校验再派发」
   * 定了下来，同时如实登记一条残余风险——effect 生效窗内到达的用户滚动会被覆盖一次
   * （毫秒级、同一测量拍）。真正要钉死的是：**收敛循环在跑的时候用户自己滚**，循环必须
   * 立刻让路、此后零写、落点不再被拉走；否则就是「用户抢不过机器」。
   *
   * 装置 v4（Chief 2026-11-21 UTC ② 裁定）：
   *   · **位移面**由 control 腿证明：循环停住后在同一位置再投一次**真实**
   *     `page.mouse.wheel`，位移必须 >50px（实测 900px）。真实输入管线没被替代。
   *   · **让路面**由**页内派发的 `wheel`** 证明：`new WheelEvent('wheel', {bubbles:true})`
   *     派在 `.cm-scroller` 上，命中产品自己注册的那个冒泡监听器
   *     （`scroll-restore.ts:392`），`stop('user-scroll')` 是同一条代码路径；只去掉
   *     「CDP 传输」这一项装置属性，产品行为不变。
   * 装置 v3 读数（原样留档）：收敛窗＝frames 1→3 ≈**32ms**，而页内首帧闸 resolve 到 CDP
   * `mouse.wheel` 真正落页 **531.9ms**（≈16 倍，渲染器忙时输入送不进来）。**e2e 不测
   * CDP 传输**；真机上人手滚动时窗口宽得多。
   * 「循环在跑」的证据在 capture 相位同刻取：`stopReason` 仍是初值 `'cancelled'`
   *（`stop()` 一旦落定才改成终值）且首笔同步派发已计过 `writes ≥ 1`；这两条不成立即
   * 装置红，不算产品红。
   *
   * 断言（Chief 2026-11-21 UTC ② 口径，三条，一条不少）：
   *   ① 立刻让路：`stopReason === 'user-scroll'`，且**页内**「`wheel` 事件时刻 → 循环写下
   *      终值」的延迟 ≤1 帧（17ms）。起点必须是页内 `performance.now()`：Node 侧时刻把
   *      CDP 传输与排队算进了机制反应时间，那个数只记录、不作判据；
   *   ② 此后零写：从落定那刻起 2.5s（> `frameCap` 90 帧 ≈1.5s）内，`.cm-scroller.scrollTop`
   *      没有任何程序化写入（`wheel` 改 scrollTop 不经过 setter，挂钩只抓程序化写）；
   *   ③ 落点不被再拉走：停后最终 `scrollTop` 与停时读数差 ≤2px；再读一次计数器仍是
   *      `'user-scroll'`（防停后又被别的路径重启）。
   * 不断言「没有任何一帧在顶部」——Chief 2026-11-21 UTC 明确取消该要求，别加回来。
   */
  test('5000 块档：切回收敛中页内派发一次 wheel，循环立刻让路（user-scroll）', async ({ page }) => {
    test.setTimeout(300_000)

    // 注入验红（见文件头）：必须在任何应用脚本之前装，所以放在 `openApp` 前。
    if (INJECT_NO_SYNC_STOP) await installNoSyncStopInjection(page)

    const big = buildBigDoc(BLOCKS)
    expect(
      Buffer.byteLength(big.text, 'utf8'),
      '装置红：生成件字节数与 test-docs 5000-blocks.md 不等（生成式被改过？）',
    ).toBe(FIXTURE_BYTES)
    expect(
      createHash('sha256').update(big.text, 'utf8').digest('hex'),
      '装置红：生成件与 test-docs 5000-blocks.md 不同形（m1-133 钉值）',
    ).toBe(FIXTURE_SHA256)

    await openApp(page)
    await requireBridge(page)

    await openTab(page, '大甲.md', big.text, BIG_PATH)
    await waitForDoc(page, big.text)
    // 首建后的 measure/高亮/异步 widget 先沉淀（同主判据用例的静置窗）。
    await page.waitForTimeout(1500)

    const scroller = page.locator('.cm-scroller')
    await expect(scroller).toHaveCount(1)
    const placedMid = await scroller.evaluate((el) => {
      el.scrollTop = Math.floor(el.scrollHeight / 2)
      return el.scrollTop
    })
    expect(placedMid, '装置红：夹具没撑出可滚高度，滚不到中部').toBeGreaterThan(400)
    await page.waitForTimeout(300)

    // 程序化写入钩子（同主判据用例的归因挂钩，只留时间与值）：切回后任何程序化
    // scrollTop 写入都会进数组；真实滚轮走浏览器滚动管线、不经过 setter，天然区分。
    await page.evaluate(() => {
      const w = window as unknown as {
        __m1143UserWrites?: Array<{ t: number; v: number; stack: string }>
      }
      const el = document.querySelector('.cm-scroller') as HTMLElement | null
      if (el === null) return
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
      if (desc?.get == null || desc.set == null) return
      const nativeGet = desc.get
      const nativeSet = desc.set
      w.__m1143UserWrites = []
      Object.defineProperty(el, 'scrollTop', {
        configurable: true,
        get(this: HTMLElement) {
          return nativeGet.call(this) as number
        },
        set(this: HTMLElement, value: number) {
          const stack = (new Error().stack ?? '')
            .split('\n')
            .slice(1, 5)
            .map((l) => l.trim().replace(/^at\s+/, '').replace(/https?:\/\/[^/]+\//, ''))
            .join(' | ')
          w.__m1143UserWrites?.push({ t: performance.now(), v: Math.round(Number(value)), stack })
          nativeSet.call(this, value)
        },
      })
    })

    await openTab(page, '小乙.md', SHORT_DOC)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(SHORT_DOC))

    // ── 快照器（装置 v4 沿用 v3 的两相位结构：capture 取轮时状态，bubble 取翻牌后）──────
    // 病根（2026-11-21 终证实证）：δ 坐标系修好后收敛只剩 2 帧（~32ms），旧装置
    // 「先 `expect.poll(frames≥2)` 再读 `beforeWheel`」要两次以上 CDP 往返（poll 间隔
    // 100ms 起），等它返回循环已经 `settled`——注入永远落在窗口外，报的是装置红。
    // 现在把全部快照监听器装在切回**之前**，靠 DOM 相位保证先后，不靠注册顺序：
    //   · document `capture` 相位先于循环在 `.cm-scroller` 上的冒泡监听——取「轮时」的
    //     frames/停因/写数/scrollTop，并在同一个 counters 对象上懒挂 `stopReason` 写钩子
    //     （精确停刻；切回后的视图对象在 capture 那一刻取到，必然是最新那个）；
    //   · document `bubble` 相位后于循环的冒泡监听——循环同派发内 `stop('user-scroll')`
    //     已落，这里读到的才是「轮时」翻牌后的值；注入态循环监听被吞，读到仍是初值。
    // 两相位都装在切回前也仍可分辨，注入验红 1/3 那条不会退化成恒真。
    // 滚轮紧随 `activateTab` 返回立即发，中间不插任何读计数往返。
    await page.evaluate(() => {
      const w = window as unknown as {
        __m1143WheelAt?: number | null
        __m1143WritesAtWheel?: number | null
        __m1143StopReasonAtWheel?: string | null
        __m1143PreFrames?: number | null
        __m1143PreWrites?: number | null
        __m1143PreStopReason?: string | null
        __m1143TopAtWheel?: number | null
        __m1143StopAt?: number | null
        __m1143StopHookOn?: unknown
        __m1143PrevCounters?: unknown
        __m1143FirstFrame?: Promise<string> | null
        __m1143FirstFrameAt?: number | null
        __m1143DispatchAt?: number | null
      }
      w.__m1143WheelAt = null
      w.__m1143DispatchAt = null
      w.__m1143WritesAtWheel = null
      w.__m1143StopReasonAtWheel = null
      w.__m1143PreFrames = null
      w.__m1143PreWrites = null
      w.__m1143PreStopReason = null
      w.__m1143TopAtWheel = null
      w.__m1143StopAt = null
      w.__m1143StopHookOn = null
      w.__m1143FirstFrameAt = null

      // ① 轮时快照（document capture，先于循环的 scroller 冒泡监听）。
      const onWheelPre = (): void => {
        if (w.__m1143WheelAt != null) return
        w.__m1143WheelAt = performance.now()
        const el = document.querySelector('.cm-scroller') as HTMLElement | null
        w.__m1143TopAtWheel = el === null ? null : el.scrollTop
        const c = window.__mdstudioTest?.getScrollRestoreCounters?.() as
          | { frames?: number; writes?: number; stopReason?: string }
          | null
          | undefined
        w.__m1143PreFrames = c?.frames ?? null
        w.__m1143PreWrites = c?.writes ?? null
        w.__m1143PreStopReason = c?.stopReason ?? null
        if (c != null && w.__m1143StopHookOn !== c) {
          w.__m1143StopHookOn = c
          const rec = c as Record<string, unknown>
          let v = rec.stopReason
          Object.defineProperty(rec, 'stopReason', {
            configurable: true,
            enumerable: true,
            get: () => v,
            set: (nv: unknown) => {
              v = nv
              if (nv !== 'cancelled') w.__m1143StopAt = performance.now()
            },
          })
        }
      }
      ;(onWheelPre as { __m1143Ours?: boolean }).__m1143Ours = true
      document.addEventListener('wheel', onWheelPre, { passive: true, capture: true })

      // ② 同刻快照（document bubble，后于循环的 scroller 冒泡监听）。
      const onWheelPost = (): void => {
        const c = window.__mdstudioTest?.getScrollRestoreCounters?.() as
          | { writes?: number; stopReason?: string }
          | null
          | undefined
        w.__m1143WritesAtWheel = c?.writes ?? null
        w.__m1143StopReasonAtWheel = c?.stopReason ?? null
      }
      // 注入验红模式下要活下来（见文件头）：打标记，`patchedAddEventListener` 放行。
      ;(onWheelPost as { __m1143Ours?: boolean }).__m1143Ours = true
      document.addEventListener('wheel', onWheelPost, { passive: true })

      // ③ 恢复在跑闸（装置 v4 的时序件）：切回后**新**计数器对象出现、首笔同步派发已计过
      // `writes≥1`、仍在初值 `'cancelled'`，即 resolve。**不等帧**——`applyScrollRestore`
      // 的首笔派发就是同一同步 tick 里做的（`scroll-restore.ts:391-397`），从这里到循环
      // 第一帧之间是整段恢复窗口；v3 那个「等 frames≥1」的闸会把窗口让给循环第一帧的
      // 再派发（writes 1→2），让路与不让路两态在 `writes` 上就分不开了。
      w.__m1143PrevCounters = window.__mdstudioTest?.getScrollRestoreCounters?.() ?? null
      w.__m1143FirstFrame = new Promise<string>((resolve) => {
        const started = performance.now()
        const tick = (): void => {
          const c = window.__mdstudioTest?.getScrollRestoreCounters?.()
          if (
            c != null &&
            c !== w.__m1143PrevCounters &&
            (c.writes ?? 0) >= 1 &&
            c.stopReason === 'cancelled'
          ) {
            w.__m1143FirstFrameAt = performance.now()
            resolve('ready')
            return
          }
          if (performance.now() - started > 5_000) {
            resolve('timeout')
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    })

    // 逐帧位移采样器（投滚轮前起）：判断「滚轮到底推没推动视口」，以及位移被谁写回去。
    // 纯读取，不改 scrollTop；与下面 settle 的 rAF 轮询同一个时钟（performance.now）。
    await page.evaluate(() => {
      const w = window as unknown as {
        __m1143UserTraj?: Array<{ t: number; top: number }>
        __m1143UserStop?: boolean
      }
      w.__m1143UserTraj = []
      w.__m1143UserStop = false
      const tick = (): void => {
        const el = document.querySelector('.cm-scroller') as HTMLElement | null
        w.__m1143UserTraj?.push({ t: performance.now(), top: Math.round(el?.scrollTop ?? -1) })
        if (!w.__m1143UserStop) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })

    // 指针先停在 scroller 中央：control 腿的真实滚轮要用（位移面证据）。
    const box = await scroller.boundingBox()
    if (box === null) throw new Error('装置红：拿不到 .cm-scroller 的盒，对照腿滚轮投不进去')
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    // ── 装置 v4：切 tab ＋ 等首帧 ＋ **页内派发 wheel** 塞进同一个 evaluate ────────────
    // 零 CDP 往返：首帧闸在 rAF 里 resolve，await 的续体是同一帧的微任务，紧接着派发。
    // 事件派在 `.cm-scroller` 上、`bubbles: true`——目标相位命中产品自己注册的
    // `addEventListener('wheel', onGestureIntent)`（`scroll-restore.ts:392`），
    // 同步 `stop('user-scroll')`；document capture/bubble 两个快照器照旧分辨先后。
    const switched = await page.evaluate(async () => {
      const w = window as unknown as {
        __m1143FirstFrame?: Promise<string> | null
        __m1143DispatchAt?: number | null
      }
      const activated = window.__mdstudioTest?.activateTab?.('大甲.md') ?? false
      const firstFrame = w.__m1143FirstFrame == null ? 'missing' : await w.__m1143FirstFrame
      const el = document.querySelector('.cm-scroller') as HTMLElement | null
      if (el === null) return { activated, firstFrame, dispatched: false, dispatchAt: null }
      w.__m1143DispatchAt = performance.now()
      el.dispatchEvent(
        new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 900, deltaMode: 0 }),
      )
      return { activated, firstFrame, dispatched: true, dispatchAt: w.__m1143DispatchAt }
    })
    expect(switched.activated, '装置红：activateTab 没切到 大甲.md').toBe(true)
    expect(switched.firstFrame, '装置红：切回后循环首帧没等到（首帧闸超时/缺失）').toBe('ready')
    expect(switched.dispatched, '装置红：页内 wheel 没派出去（.cm-scroller 不在）').toBe(true)

    // 页内按帧等终值：跨 evaluate 的轮询粒度会把「≤400ms」泡松，所以在页面里用
    // rAF 取落定时刻（`stopReason` 离开初值 `'cancelled'` 的那一帧）。
    const settled = await page.evaluate(
      () =>
        new Promise<{ stopReason: string; tStop: number | null } | null>((resolve) => {
          const started = performance.now()
          const tick = (): void => {
            const counters = window.__mdstudioTest?.getScrollRestoreCounters?.()
            if (counters != null && counters.stopReason !== 'cancelled') {
              resolve({ stopReason: counters.stopReason, tStop: performance.now() })
              return
            }
            if (performance.now() - started > 5_000) {
              resolve(counters == null ? null : { stopReason: counters.stopReason, tStop: null })
              return
            }
            requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        }),
    )
    expect(settled, '装置红：页内 wheel 后 5s 内读不到滚动恢复计数器').not.toBeNull()
    // 页内起点：Chief 2026-11-21 UTC ② 口径的判据起点（Node 侧时刻含 CDP 传输，只记录）。
    const wheelEventAt = await page.evaluate(
      () => (window as unknown as { __m1143WheelAt?: number | null }).__m1143WheelAt ?? null,
    )
    const dispatchAt = switched.dispatchAt
    // 轮时快照（document capture 相位，wheel 到达那一刻的循环状态）：装置 v4 的「循环在跑」
    // 证据。旧装置用 `expect.poll(frames≥2)` 的 Node 侧往返取证，δ 修好后收敛只剩 2 帧，
    // 等它返回循环已 settled——「在跑」只能在事件同刻、页内取证。
    const preWheel = await page.evaluate(() => {
      const w = window as unknown as {
        __m1143PreFrames?: number | null
        __m1143PreWrites?: number | null
        __m1143PreStopReason?: string | null
        __m1143TopAtWheel?: number | null
        __m1143FirstFrameAt?: number | null
        __m1143DispatchAt?: number | null
      }
      return {
        frames: w.__m1143PreFrames ?? null,
        writes: w.__m1143PreWrites ?? null,
        stopReason: w.__m1143PreStopReason ?? null,
        top: w.__m1143TopAtWheel ?? null,
        firstFrameAt: w.__m1143FirstFrameAt ?? null,
        dispatchAt: w.__m1143DispatchAt ?? null,
      }
    })
    const topBeforeWheel = preWheel.top ?? 0
    // 停后由本 evaluate 首次读到的滞后（含 evaluate 排队与帧边界量化，只记录）。
    expect(settled!.tStop, '装置红：停因已落定但取不到落定时刻').not.toBeNull()
    const stopReadLagMs = dispatchAt === null ? null : settled!.tStop! - dispatchAt

    // 循环写下终值的那一毫秒（钩子读数）：判据用的「页内起点 → 写下 stopReason」精确延迟。
    const stopAtExact = await page.evaluate(
      () => (window as unknown as { __m1143StopAt?: number | null }).__m1143StopAt ?? null,
    )
    const stopLatencyFromWheelEventMs =
      stopAtExact === null || wheelEventAt === null ? null : stopAtExact - wheelEventAt
    // 滚轮那一刻（document bubble 相位，循环同派发内已翻牌之后）的写计数与停因。
    // 判据②用的就是这两个；Node 侧已无「早先快照」可言（v4 不再有 poll 往返）。
    const atWheel = await page.evaluate(() => {
      const w = window as unknown as {
        __m1143WritesAtWheel?: number | null
        __m1143StopReasonAtWheel?: string | null
      }
      return {
        writes: w.__m1143WritesAtWheel ?? null,
        stopReason: w.__m1143StopReasonAtWheel ?? null,
      }
    })

    // 收位移采样器：滚轮后首帧位移、最大位移，以及「位移被写回」的量。
    await page.evaluate(() => {
      ;(window as unknown as { __m1143UserStop?: boolean }).__m1143UserStop = true
    })
    const wheelTraj = await page.evaluate((tWheel: number) => {
      const w = window as unknown as { __m1143UserTraj?: Array<{ t: number; top: number }> }
      return (w.__m1143UserTraj ?? []).filter((f) => f.t >= tWheel)
    }, wheelEventAt ?? 0)
    const maxTopAfterWheel = wheelTraj.length === 0 ? null : Math.max(...wheelTraj.map((f) => f.top))

    // 让滚轮自身带来的位移沉一帧，再取「停时落点」当基准。
    await page.evaluate(
      () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    const topAtStop = await scroller.evaluate((el) => el.scrollTop)

    // ② 此后零写：等过 frameCap 90（≈1.5s），循环若没真停早该把落点写回去。
    await page.waitForTimeout(2500)
    const writesAfterStop = await page.evaluate((tStop: number) => {
      const w = window as unknown as { __m1143UserWrites?: Array<{ t: number; v: number; stack: string }> }
      return (w.__m1143UserWrites ?? [])
        .filter((x) => x.t > tStop)
        .map((x) => ({ dt: Math.round(x.t - tStop), v: x.v, stack: x.stack }))
    }, settled!.tStop!)
    // 滚轮时刻→落定时刻之间的逐笔程序化写入（带调用栈）：归因「谁在用户滚动后继续写」。
    const writesBetweenWheelStop = await page.evaluate(
      (args: { t0: number; t1: number }) => {
        const w = window as unknown as { __m1143UserWrites?: Array<{ t: number; v: number; stack: string }> }
        return (w.__m1143UserWrites ?? [])
          .filter((x) => x.t > args.t0 && x.t <= args.t1)
          .map((x) => ({ dt: Math.round(x.t - args.t0), v: x.v, stack: x.stack }))
          .slice(0, 30)
      },
      { t0: wheelEventAt ?? 0, t1: settled!.tStop! },
    )
    // ③ 落点不被再拉走
    const finalTop = await scroller.evaluate((el) => el.scrollTop)
    // 停后不被别的路径重启（计数器仍是 user-scroll）
    const countersStable = await getScrollRestoreCounters(page)

    // 位移面判据（Chief 2026-11-21 UTC ② 口径）：页内合成 wheel 不驱动原生滚动，
    // 所以「真实滚轮推得动视口」必须由本腿证明——停后同位置投一次真实 `page.mouse.wheel`，
    // 位移 >50px 即装置有位移能力，页内事件的让路判据才不是空判。
    const topBeforeControl = await scroller.evaluate((el) => el.scrollTop)
    await page.mouse.wheel(0, 900)
    await page.waitForTimeout(400)
    const topAfterControl = await scroller.evaluate((el) => el.scrollTop)

    // 先量后判（Chief 2026-11-21 UTC ⑤ 口径）：读数一律在断言之前落日志——原先把 readout
    // 放在断言后被它挡在后面，让路一红就什么都不打印，读数拿不到。断言门槛按本版口径
    // 执行（页内 ≤1 帧），Node 侧与 rAF 观测值只作记录。
    console.log(
      `M1-143 USER-SCROLL READOUT ${JSON.stringify({
        injectMode: INJECT_NO_SYNC_STOP,
        deviceVersion: 'v4',
        stopReason: settled!.stopReason,
        // 判据①的真值：页内 wheel 事件 → 循环写下 stopReason 的精确延迟。
        stopLatencyFromWheelEventMs:
          stopLatencyFromWheelEventMs === null ? null : Math.round(stopLatencyFromWheelEventMs * 10) / 10,
        // 派发 → 监听器收到：v4 的零传输证据（v3 同一指标 531.9ms，含 CDP 传输）。
        dispatchToWheelListenerMs:
          dispatchAt === null || wheelEventAt === null
            ? null
            : Math.round((wheelEventAt - dispatchAt) * 10) / 10,
        // 首帧闸 → wheel 事件：v4 应为毫秒级（v3 是 531.9ms）。
        firstFrameAt: preWheel.firstFrameAt === null ? null : Math.round(preWheel.firstFrameAt),
        gateToWheelEventMs:
          preWheel.firstFrameAt === null || wheelEventAt === null
            ? null
            : Math.round((wheelEventAt - preWheel.firstFrameAt) * 10) / 10,
        // 停后首次被本 evaluate 读到的滞后（含 evaluate 排队，只记录）。
        stopReadLagMs: stopReadLagMs === null ? null : Math.round(stopReadLagMs),
        // 「轮时循环在跑」的证据：capture 相位同刻快照。
        framesAtWheel: preWheel.frames,
        framesFinal: countersStable?.frames ?? null,
        writesAtWheelPre: preWheel.writes,
        topBeforeWheel: Math.round(topBeforeWheel),
        topAtStop: Math.round(topAtStop),
        wheelDrift: Math.round(Math.abs(topAtStop - topBeforeWheel)),
        finalTop: Math.round(finalTop),
        landingDrift: Math.round(Math.abs(finalTop - topAtStop)),
        writesAfterStop: writesAfterStop.length,
        // 判据②的真值：页内同一个 wheel 的冒泡相位快照（循环翻牌之后）。
        writesAtWheel: atWheel.writes,
        stopReasonAtWheel: atWheel.stopReason,
        stopReasonAtWheelPre: preWheel.stopReason,
        writesStable: countersStable?.writes,
        countersStopReasonStable: countersStable?.stopReason ?? null,
        // 不记「合成事件推了多少 px」：合成事件不驱动原生滚动（同一同步 tick 内 scrollTop
        // 不动），而 `topBeforeWheel→topAtStop` 的差是**恢复自己落点**写出来的（栈在
        // `writesBetweenWheelStop` 里可见 scrollRectIntoView），记成「合成事件位移」会把
        // 装置自己的落点冒充成位移面证据。「位移真发生」只由 control 腿证明。
        wheelClobberPx: maxTopAfterWheel === null ? null : Math.round(maxTopAfterWheel - topAtStop),
        // 位移面判据（control 腿：真实 mouse.wheel，停后同位置）。
        controlTopBefore: Math.round(topBeforeControl),
        controlTopAfter: Math.round(topAfterControl),
        controlWheelMovedPx: Math.round(topAfterControl - topBeforeControl),
        writesBetweenWheelStop,
      })}`,
    )

    // ── 注入验红分支（见文件头「注入验红」节）────────────────────────────────
    // 只在 `M1143_INJECT_NO_SYNC_STOP=1` 时走。顺序有讲究：
    //   1）先证「注入器真打到了循环身上」——吞掉的监听器数 >0，这条必须**绿**；
    //   2）再用 `expect.soft` 把三条判据一次收齐——它们必须**红**。红的读数正是
    //      「装置有能力分辨同步让路」的证据；一次收齐是为了两条新装置各报一条，
    //      不在第一条就早退（先前装置缺陷两轮的教训：只看到一条红就以为验过了）。
    if (INJECT_NO_SYNC_STOP) {
      const injected = await page.evaluate(() => {
        const w = window as unknown as {
          __m1143Injected?: boolean
          __m1143Swallowed?: number
        }
        return { injected: w.__m1143Injected === true, swallowed: w.__m1143Swallowed ?? 0 }
      })
      expect(
        injected.swallowed,
        `装置红：注入器装上了（injected=${injected.injected}）但一个手势监听器都没吞掉`
          + `（swallowed=${injected.swallowed}）——注入点没打到循环身上，下面的红不算装置验红`,
      ).toBeGreaterThan(0)

      expect
        .soft(
          atWheel.stopReason,
          '【注入验红·必须红 1/3】同步 stop 已关掉，页内同刻 stopReasonAtWheel 却仍读到 '
            + 'user-scroll——这处装置分辨不出「同步让路」，等于恒真',
        )
        .toBe('user-scroll')
      expect
        .soft(
          atWheel.writes,
          '【注入验红·必须红 2/3】同步 stop 已关掉，writes@轮 仍等于 writes@稳定'
            + `（${atWheel.writes} → ${countersStable?.writes}）——页内 writes 快照分辨不出`
            + '「滚轮后仍在写」，等于恒真',
        )
        .toBe(countersStable?.writes)
      expect
        .soft(
          stopLatencyFromWheelEventMs ?? 1e9,
          '【注入验红·必须红 3/3】同步 stop 已关掉，页内「wheel 事件 → 写下 stopReason」'
            + `却仍在 1 帧内（${stopLatencyFromWheelEventMs?.toFixed(1) ?? 'null'}ms）——装置分辨不出同步让路`,
        )
        .toBeLessThanOrEqual(17)

      console.log(
        `M1-143 INJECT VERDICT ${JSON.stringify({
          swallowed: injected.swallowed,
          // 三条判据在注入态的取值：预期 1/3 假（stopReason 不是 user-scroll）、
          // 2/3 假（writes 还在涨）、3/3 假（延迟远超 1 帧或取不到）。
          stopReasonAtWheel: atWheel.stopReason,
          writesAtWheel: atWheel.writes,
          writesStable: countersStable?.writes ?? null,
          stopReasonStable: countersStable?.stopReason ?? null,
          stopLatencyFromWheelEventMs:
            stopLatencyFromWheelEventMs === null ? null : Math.round(stopLatencyFromWheelEventMs * 10) / 10,
        })}`,
      )

      await assertNoPageError(page, 'M1-143 inject')
      return
    }

    // ── 装置 v4 前置（必须先于产品断言）────────────────────────────────────
    // Chief 2026-11-21 UTC 令：先证明新装置仍有可辨窗口，再判绿。窗口＝滚轮到达那一刻
    // 循环还没停（`stopReason` 仍是初值 `cancelled`，且首笔同步派发已计过数）。
    // 若这里就红，说明窗口在装置侧不存在（滚轮落到了收敛之后或恢复之前），
    // 下面的「让路」判据无从谈起——按装置红报，不当产品红。
    expect(
      preWheel.stopReason,
      `装置红：投滚动那一刻循环已停（stopReasonAtWheelPre=${preWheel.stopReason}，`
        + `framesAtWheel=${preWheel.frames}，writesAtWheelPre=${preWheel.writes}，`
        + `top=${preWheel.top}）——首帧闸之后派发，循环已不在跑，这不是产品红`,
    ).toBe('cancelled')
    expect(
      preWheel.writes,
      '装置红：投滚动那一刻恢复循环的首笔同步派发都还没计上（恢复没起步？），判据无意义',
    ).toBeGreaterThanOrEqual(1)

    expect(settled!.stopReason, `循环未按 user-scroll 让路（stopReason=${settled!.stopReason}）`).toBe(
      'user-scroll',
    )
    // 延迟判据（Chief 2026-11-21 UTC ② 口径）：页内 `wheel` 事件时刻 → 循环写下 `stopReason`
    // 的精确延迟 ≤1 帧（17ms）。不量「位置静止」——那是页面惯性，不是机制反应时间；
    // 也不用 Node 侧起点（含 CDP 传输与排队，只作记录）。
    // 读的是 `stopReason` 写钩子：桥返回同一个 counters 对象，循环原地改值，钩子能读到
    // 真正写下的那一毫秒；rAF 轮询只有帧边界，量不了 1 帧粒度。
    expect(stopAtExact, '装置红：拿不到 stopReason 的精确写刻（钩子未挂上）').not.toBeNull()
    expect(wheelEventAt, '装置红：页内 wheel 监听器没收到事件（滚轮没打到 .cm-scroller）').not.toBeNull()
    expect(
      stopLatencyFromWheelEventMs!,
      `循环没有在滚轮后 1 帧内让路：页内计时 ${stopLatencyFromWheelEventMs?.toFixed(1)}ms`
        + `（停后首读滞后 ${stopReadLagMs === null ? 'null' : Math.round(stopReadLagMs)}ms 只作记录）`,
    ).toBeLessThanOrEqual(17)
    // 装置对照腿：停后同位置同样的滚轮必须推得动，否则上面的「滚轮零位移」不算产品证据。
    expect(
      topAfterControl - topBeforeControl,
      `装置红：循环停后真实滚轮也推不动视口（${Math.round(topBeforeControl)} → ${Math.round(topAfterControl)}），`
        + '合成事件不驱动原生滚动，位移面全靠本腿——推不动即装置无位移能力',
    ).toBeGreaterThan(50)
    expect(
      writesAfterStop,
      `循环判停后仍有程序化 scrollTop 写入：${JSON.stringify(writesAfterStop)}`,
    ).toEqual([])
    expect(
      Math.abs(finalTop - topAtStop),
      `循环停后落点被拉走：${Math.round(topAtStop)} → ${Math.round(finalTop)}`,
    ).toBeLessThanOrEqual(2)
    expect(countersStable?.stopReason).toBe('user-scroll')
    // ④ Chief 2026-11-21 UTC 令（硬约束②的计数器面判据）：滚轮那一刻的 `writes` 快照
    // 必须等于稳定后的 `writes`——用户一滚就停写。与上面 DOM setter 钩子互补：钩子看
    // 「停后有没有人写」，本判据看「循环自己的写计数有没有继续涨」（含不经 setter 的路径）。
    // **快照口径（2026-11-21 实测订正）**：只能用页内 wheel 监听器同刻取的 `atWheel.writes`。
    // `counters.writes` 数的是循环 `dispatch(view, anchor)` 的次数（`scroll-restore.ts` 两处
    // `+= 1`：首笔同步派发＋每帧 `|error| > epsilonPx` 时的一次派发），不是物理 scrollTop 写。
    // v4 起装置不再有 Node 侧 poll／早先快照，轮时值只有这一个来源。
    expect(atWheel.writes, '装置红：页内 wheel 监听器没取到循环写计数').not.toBeNull()
    expect(
      countersStable?.writes,
      `滚轮后循环仍在派发：writes@轮 ${atWheel.writes} → writes@稳定 ${countersStable?.writes}`
        + `（capture 相位 writesAtWheelPre=${preWheel.writes}，只作记录）`,
    ).toBe(atWheel.writes)

    await assertNoPageError(page, 'M1-143 user-scroll')
  })
})
