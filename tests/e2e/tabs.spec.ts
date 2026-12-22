import { expect, test, type Page } from '@playwright/test'
import {
  activateTab,
  editorText,
  getEditorFocusDom,
  getEditorSelection,
  getMarkdown,
  getScrollRestoreCounters,
  getTabs,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
  saveViaBridge,
  tabButton,
  toLf,
  type MdStudioEditorFocusDom,
} from './bridge'

/**
 * M0-7 多标签 + 换行保全的 E2E（QA 侧，Host 提请的两条）。
 *
 * 桥只追加了标签方法，老三签名（`loadMarkdown` / `getMarkdown` / `save`）没动；
 * `openTab` 走 React state，所以一律用 `expect.poll` 等可见完成点，不用固定等待。
 *
 * 换行断言分两层：编辑器内部永远是 LF（CM6 `Text` 只存 `\n`），
 * 交给 `FileService` 的文本才是还原后的原始换行——round-trip 必须逐字节相等。
 */
const A_CRLF = '# 甲\r\n\r\n第一份内容\r\n'
const B_LF = '# 乙\n\n第二份内容\n'

test.describe('M0-7 多标签：切换、内容与换行', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('两个标签来回切，active 与各自内容不串', async ({ page }) => {
    await openTab(page, '甲.md', A_CRLF)
    await openTab(page, '乙.md', B_LF)

    // 后开的标签自动激活，且只有一个 active
    await expect
      .poll(async () => (await getTabs(page)).filter((tab) => tab.active).length)
      .toBe(1)
    expect((await getTabs(page)).find((tab) => tab.active)?.name).toBe('乙.md')
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_LF))

    // 切回第一个标签：内容与 active 都跟着换
    expect(await activateTab(page, '甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_CRLF))
    expect((await getTabs(page)).find((tab) => tab.active)?.name).toBe('甲.md')

    // 再切回去，确认不是「第一次切换才生效」
    expect(await activateTab(page, '乙.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_LF))
    expect((await getTabs(page)).find((tab) => tab.active)?.name).toBe('乙.md')

    // 两个标签都还没改过，不应标脏（外壳可能自带一个初始标签，按名字取自己那两个）
    const mine = (await getTabs(page)).filter((tab) => tab.name === '甲.md' || tab.name === '乙.md')
    expect(mine.map((tab) => tab.dirty)).toEqual([false, false])
  })

  test('CRLF round-trip：载入后不动，保存交出的文本与原文件逐字节相等', async ({ page }) => {
    await loadMarkdown(page, A_CRLF, 'crlf.md')

    // 编辑器内部已归一成 LF
    expect(await getMarkdown(page)).toBe(toLf(A_CRLF))

    // 交回 FileService 的必须还原成 CRLF，末尾换行也不能丢
    expect(await saveViaBridge(page)).toBe(A_CRLF)
  })

  test('混合换行且未改动：原样写回原始字节，不被统一成单一换行', async ({ page }) => {
    const mixed = 'a\r\nb\nc\r\n'
    await loadMarkdown(page, mixed, 'mixed.md')

    expect(await getMarkdown(page)).toBe(toLf(mixed))
    expect(await saveViaBridge(page)).toBe(mixed)
  })
})

/**
 * M1-134 回归（0.16.0 真机报：tab 1→2→1 切回，光标不在原位、随意跳转）。
 *
 * 反例在先、断言在后。红跑实证（修复前、out 身份 `03cc0eae…`）：
 * **选区组绿**——`document-sessions.ts` 的 `switchTo` 按标签缓存 `EditorState`，选区在
 * state 里，切回本就恢复，所以它是**守卫**、不计修复证据；
 * **滚动组红**——切回后 `scrollTop` 归 0（实测偏差 5455px）。CM6 `view.setState` 复用同一个
 * `scrollDOM`，`scrollTop` 不进 EditorState，这才是本票的红证据。
 * 没有红跑日志的断言只能算守卫语义、不得计入修复证据（M1-90 教训）。
 *
 * 位置一律用**真实键序**落到确定偏移（Ctrl+End / Ctrl+Home / Shift+ArrowLeft），
 * 不点坐标——坐标受行高与滚动影响，且 M1-10 已证「手造路径」会掩盖真实分支。
 * 选区读取只用 `getSelection()`（`state.selection.main` 裸值，不与 DOM 坐标混用）。
 */
const A_MULTI = '# 甲\n\n第一段\n第二段\n第三段\n'
const B_MULTI = '# 乙\n\n乙的第一段\n乙的第二段\n'

test.describe('M1-134 多标签切换：光标/选区与滚动位置恢复', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('tab 1→2→1 切回，光标与选区落回原位', async ({ page }) => {
    await openTab(page, '甲.md', A_MULTI)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_MULTI))

    // 甲：把光标落到文末，再 Shift+← 三次形成一个 range 选区（同时覆盖点选与区间两种形态）
    await editorText(page).click()
    await page.keyboard.press('Control+End')
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowLeft')
    const aSel = await getEditorSelection(page)
    expect(aSel, '甲标签读不到选区——装置错，不是产品缺陷').not.toBeNull()
    // Ctrl+End 后反向扩选：anchor 钉在文末、head 逐次后退，区间是反向的 [len-3, len)。
    // 这里只钉区间端点（与方向无关）；方向由下一段的恢复断言逐位比对——方向错也是行为错。
    const aEnd = toLf(A_MULTI).length
    expect({
      from: Math.min(aSel!.anchor, aSel!.head),
      to: Math.max(aSel!.anchor, aSel!.head),
    }).toEqual({ from: aEnd - 3, to: aEnd })

    // 乙：光标落到文首，切走前留一个可分辨的位置
    await openTab(page, '乙.md', B_MULTI)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_MULTI))
    await editorText(page).click()
    await page.keyboard.press('Control+Home')
    expect(await getEditorSelection(page)).toEqual({ anchor: 0, head: 0 })

    // 切回甲：内容先对上（可见完成点），再断言选区回到切走前那份
    expect(await activateTab(page, '甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_MULTI))
    expect(await getEditorSelection(page)).toEqual(aSel)

    // 再切回乙：反向也要回原位，确认不是「只有第一次切回生效」
    expect(await activateTab(page, '乙.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_MULTI))
    expect(await getEditorSelection(page)).toEqual({ anchor: 0, head: 0 })
  })

  test('tab 1→2→1 切回，滚动位置落回原位', async ({ page }) => {
    const longLines = Array.from({ length: 400 }, (_, i) => `第 ${i + 1} 行：滚动位置回归夹具`)
    const longA = `${longLines.join('\n')}\n`
    const longB = '# 短乙\n\n短内容\n'

    await openTab(page, '长甲.md', longA)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longA))

    const scroller = page.locator('.cm-scroller')
    await expect(scroller).toHaveCount(1)
    // 滚到中段：目标值由 scrollHeight 决定，夹具足够长时隔断一致
    const atSet = await scroller.evaluate((el) => {
      el.scrollTop = Math.floor(el.scrollHeight / 2)
      return { top: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight }
    })
    const setTop = atSet.top
    expect(setTop, '夹具没撑出可滚高度——装置错，不是产品缺陷').toBeGreaterThan(200)
    await page.waitForTimeout(100)
    // 基线取「切走那一刻」的 DOM 真值，不取设置瞬间的读数：CM6 在下一帧 measure
    // 时会按新测得的视口高度滚动锚定微调 scrollTop，设置瞬间的值会过期
    // （M1-134 探针实证：5455 → 5497.47，来源 `EditorView.measure`，4.6ms 后写入）。
    // 断言仍是 ±2px 不变；无修复时切回落到 0，与本基线差 5000px 级，依旧真红。
    const atCut = await scroller.evaluate((el) => ({
      top: el.scrollTop,
      sh: el.scrollHeight,
      ch: el.clientHeight,
      lines: el.querySelectorAll('.cm-line').length,
      spans: el.querySelectorAll('.cm-line span').length,
    }))
    const target = atCut.top

    // ── 记录项 v2（Chief 2026-11-21 UTC 令：加 scrollTop 设置器钩子，判据不动）────
    // 给 `Element.prototype.scrollTop` 装一次只观测的钩子，抓整个回合里每一笔物理写：
    // 请求值 `v`、写后**立即**读回 `after`（分辨「写没生效／被 CM 覆盖回旧值」）、
    // 调用栈前几帧（分辨写者是我们那笔派发还是 CM6 自己的 measure）。
    // 循环的派发目标就是它写进 scrollTop 的值，所以这份序列即 `target` 序列。
    await page.evaluate(() => {
      const w = window as unknown as {
        __mdstudioScrollWrites?: Array<{
          t: number
          v: number
          after: number
          el: string
          st: string
        }>
      }
      const log: NonNullable<typeof w.__mdstudioScrollWrites> = []
      w.__mdstudioScrollWrites = log
      const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
      if (desc?.get === undefined || desc.set === undefined) return
      const get = desc.get
      const set = desc.set
      Object.defineProperty(Element.prototype, 'scrollTop', {
        configurable: true,
        enumerable: desc.enumerable,
        get,
        set(this: Element, v: number) {
          let st: string
          try {
            st = (new Error().stack ?? '').split('\n').slice(2, 6).join(' | ')
          } catch {
            st = '(no stack)'
          }
          set.call(this, v)
          let after: number
          try {
            after = get.call(this)
          } catch {
            after = Number.NaN
          }
          log.push({ t: performance.now(), v, after, el: this.className || this.tagName, st })
        },
      })
    })

    await openTab(page, '短乙.md', longB)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longB))
    // 「切走后」这一侧的读数：长甲已不在活动位，此时 scroller 上挂的是短乙
    const whileAway = await scroller.evaluate((el) => ({
      top: el.scrollTop,
      sh: el.scrollHeight,
      ch: el.clientHeight,
    }))

    expect(await activateTab(page, '长甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longA))
    // 恢复判定允许 2px 取整误差；CM6 不把 scrollTop 放进 EditorState，切回不还原即红
    let verdictErr: unknown = null
    try {
      await expect
        .poll(async () => Math.abs((await scroller.evaluate((el) => el.scrollTop)) - target))
        .toBeLessThanOrEqual(2)
    } catch (err) {
      verdictErr = err
    }

    // ── 记录项（Chief 2026-11-21 UTC 令二，产品码不动）────────────────────
    // 读数打在断言**之后**：≤2px 判据与 5s 轮询等待条件一字未动，红了也照样有读数
    // （先取结果 → 吐读数 → 原样抛出，失败消息不改）。采样从切回那一刻起 24×50ms，
    // 用来分辨落点是「一次落定」还是「装配期 sh 还在变、把落点带走」。
    const counters = await getScrollRestoreCounters(page).catch(() => null)
    const samples: Array<{
      t: number
      top: number
      sh: number
      ch: number
      lines: number
      spans: number
    }> = []
    const t0 = Date.now()
    for (let i = 0; i < 24; i++) {
      samples.push(
        await scroller.evaluate(
          (el, t) => ({
            t,
            top: el.scrollTop,
            sh: el.scrollHeight,
            ch: el.clientHeight,
            lines: el.querySelectorAll('.cm-line').length,
            spans: el.querySelectorAll('.cm-line span').length,
          }),
          Date.now() - t0,
        ),
      )
      if (i < 23) await page.waitForTimeout(50)
    }
    const last = samples[samples.length - 1]
    const writeLog = await page
      .evaluate(() => {
        const w = window as unknown as {
          __mdstudioScrollWrites?: Array<{
            t: number
            v: number
            after: number
            el: string
            st: string
          }>
        }
        return w.__mdstudioScrollWrites ?? []
      })
      .catch(() => [])
    const scrollerWrites = writeLog.filter((e) => e.el.includes('cm-scroller'))
    const valueCounts = new Map<number, number>()
    for (const e of scrollerWrites) valueCounts.set(e.v, (valueCounts.get(e.v) ?? 0) + 1)

    // ── 直接对账（Chief 2026-11-21 UTC 令：两套坐标系当面摆出来）─────────────
    // 读 Core 补的只读回显字段（缺失时一律 null，不改变任何判据）：
    //   counters.lastAnchorTop / lastScrollTop / lastError / lastTarget / yMargin /
    //   deltaPx / anchorFrom / lineNumber。
    // 对账式：capture 侧锚块顶 = topAtCut + yMargin；lastAnchorTop − captureAnchorTop
    // 是否 ≈738 就是「高度图系 vs DOM 实测系」的差；domLine 再把同一行的 DOM 实测
    // y（换算成文档坐标）与 lastAnchorTop 摆在一起。
    const c = (counters ?? {}) as unknown as Record<string, unknown>
    const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
    const yMargin = num(c.yMargin)
    const lastAnchorTop = num(c.lastAnchorTop)
    const captureAnchorTop = yMargin === null ? null : atCut.top + yMargin
    const directCompare = {
      yMargin,
      deltaPx: num(c.deltaPx),
      anchorFrom: num(c.anchorFrom),
      lineNumber: num(c.lineNumber),
      captureAnchorTop,
      lastAnchorTop,
      lastScrollTop: num(c.lastScrollTop),
      lastError: num(c.lastError),
      lastTarget: num(c.lastTarget),
      anchorTopMinusCapture:
        captureAnchorTop === null || lastAnchorTop === null ? null : lastAnchorTop - captureAnchorTop,
    }
    const domLine = await scroller
      .evaluate((el, lineNumber) => {
        if (lineNumber === null) return null
        const lines = el.querySelectorAll('.cm-line')
        const line = lines[lineNumber - 1]
        const sr = el.getBoundingClientRect()
        if (line === undefined) return { lines: lines.length, domTop: null, scrollTop: el.scrollTop }
        const r = line.getBoundingClientRect()
        return {
          lines: lines.length,
          domTop: r.top - sr.top + el.scrollTop,
          scrollTop: el.scrollTop,
          rectTop: r.top,
          scrollerTop: sr.top,
        }
      }, directCompare.lineNumber)
      .catch(() => null)
    console.log(
      `M1-134 READOUT ${JSON.stringify({
        topAtSet: atSet.top,
        shAtSet: atSet.sh,
        chAtSet: atSet.ch,
        topAtCut: atCut.top,
        shAtCut: atCut.sh,
        linesAtCut: atCut.lines,
        spansAtCut: atCut.spans,
        target,
        topWhileAway: whileAway.top,
        shWhileAway: whileAway.sh,
        counters,
        directCompare,
        domLine,
        finalTop: last?.top ?? null,
        finalDelta: last === undefined ? null : last.top - target,
        shDistinct: new Set(samples.map((s) => s.sh)).size,
        shFirst: samples[0]?.sh ?? null,
        shLast: last?.sh ?? null,
        linesDistinct: new Set(samples.map((s) => s.lines)).size,
        spansFirst: samples[0]?.spans ?? null,
        spansLast: last?.spans ?? null,
        verdict: verdictErr === null ? 'pass' : 'fail',
        writeLogTotal: writeLog.length,
        writeLogScroller: scrollerWrites.length,
        writeLogValues: [...valueCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([v, n]) => `${v}x${n}`),
        writeLogClamped: scrollerWrites.filter((e) => Math.abs(e.v - e.after) > 0.5).length,
        writeLogFirst: scrollerWrites.slice(0, 4).map((e) => ({ t: Math.round(e.t), v: e.v, after: e.after, st: e.st })),
        writeLogLast: scrollerWrites.slice(-4).map((e) => ({ t: Math.round(e.t), v: e.v, after: e.after, st: e.st })),
        samples,
      })}`,
    )
    if (verdictErr !== null) throw verdictErr
  })

  /**
   * 判据⑤（Host 审出的接线缺陷，Chief 2026-11-21 机核确认）：
   * 关**活动**标签时 `App.tsx:990` 先 `disposeDocument(id)` 清账，同一路径下一帧
   * `MarkdownEditor.tsx` 的切标签 effect 又把**刚关掉那个 key** 的 scrollTop 写回账本
   * （`prevKey` 还是旧标签，`rememberScroll(prevKey, …)` 把这笔账重新记上）。
   * 结果：同路径重开时 `sessions.scrollOf(key)` 命中残留账 → 恢复旧滚动位，判据⑤ 被穿。
   *
   * 走真实 UI：点标签上的 `×`（`button.tab__close`），**不走桥 `closeTab`**——桥那条直调
   * reducer，绕开 React 提交↔effect 的时序，正是本缺陷的机理面（M1-10 同型教训）。
   * 本用例**故意不带 `test.fail` 壳**：现在应为红（红证据保留），门控落地后自然转绿，
   * 断言一字不改；读数报票面与 README 登记段。
   */
  test('关活动标签再重开同一路径：不恢复旧滚动位与旧光标（判据⑤）', async ({ page }) => {
    const LONG_PATH = 'C:\\qa\\m1-134-close-reopen.md'
    const SHORT_PATH = 'C:\\qa\\m1-134-neighbour.md'
    const longLines = Array.from({ length: 400 }, (_, i) => `第 ${i + 1} 行：关重开回归夹具`)
    const longA = `${longLines.join('\n')}\n`
    const shortB = '# 邻居\n\n短内容\n'

    await openTab(page, '长关重开.md', longA, LONG_PATH)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longA))
    await openTab(page, '短邻居.md', shortB, SHORT_PATH)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(shortB))

    // 长档激活：光标落到文末，再把滚动位放到中段——关之前这两样都不是初始值
    expect(await activateTab(page, '长关重开.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longA))
    await editorText(page).click()
    await page.keyboard.press('Control+End')
    const docEnd = toLf(longA).length
    expect(await getEditorSelection(page), '选区位读不到——装置错，不是产品缺陷').toEqual({
      anchor: docEnd,
      head: docEnd,
    })

    const scroller = page.locator('.cm-scroller')
    await expect(scroller).toHaveCount(1)
    const target = await scroller.evaluate((el) => {
      el.scrollTop = Math.floor(el.scrollHeight / 2)
      return el.scrollTop
    })
    expect(target, '夹具没撑出可滚高度——装置错，不是产品缺陷').toBeGreaterThan(200)
    await page.waitForTimeout(100)

    // 关活动标签：点标签上的 ×，关完落到左邻居
    await page.locator('button.tab__close[aria-label="关闭 长关重开.md"]').click()
    await expect
      .poll(async () => (await getTabs(page)).some((tab) => tab.name === '长关重开.md'))
      .toBe(false)
    expect((await getTabs(page)).find((tab) => tab.active)?.name).toBe('短邻居.md')

    // 同路径重开：缺陷版会命中残留账 → 恢复旧滚动位；正确行为是全新的顶部与文首
    await openTab(page, '长关重开.md', longA, LONG_PATH)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(longA))
    await expect
      .poll(async () => Math.abs(await scroller.evaluate((el) => el.scrollTop)))
      .toBeLessThanOrEqual(2)
    expect(await getEditorSelection(page)).toEqual({ anchor: 0, head: 0 })
  })
})

/**
 * M1-145（2026-11-22 真机报：选中一段文字 → 切到别的标签 → 切回，选区没了）。
 *
 * 真机读数（容器 HEAD `ffd42a0`，`/tmp` 探针）：切回后 **state 里的选区还在**
 * （35..64 原样），丢的是**绘制**——真实点 `.tab__label` 让焦点落到 `BUTTON.tab__label`，
 * 原生选区被折叠成 0 字符、`.cm-selectionLayer` 节点 0 个；脚本把焦点交回编辑器，
 * 29 字符原生选区立刻回来。`/tmp` 对照（唯一变量＝挂上 `drawSelection()`）同一用例
 * 自绘层存在且背景色与聚焦时同值（`rgb(219, 214, 205)`）。
 *
 * 之所以漏到现在：`:102` 那条「光标与选区复原」只断 state 层（`getEditorSelection`
 * 比 anchor/head），既不断 DOM 视觉层、也不看焦点；而且它用桥 `activateTab` 切标签，
 * 焦点根本不离开 `.cm-content`，缺陷在现场不会被触发。本组把两层都补上：
 *   ① 真实点标签腿（焦点被标签栏夺走，这是缺陷机理面）——state 不变 ＋ 选区可见（焦点仅 readout）；
 *   ② 程序化 `activateTab` 腿（只换 state、不动焦点）——state 不变 ＋ 选区可见，作对照；
 *   ③ 焦点交回腿——直接验证「交回焦点就把选区画回来」这条机理，供修复路径取证（只有这条硬断焦点）；
 *   ④ 点「当前活动标签」腿——选区仍可见且之后切换仍能复原（焦点仅 readout）；
 *   ⑤ 焦点本在标签栏时点另一个标签——焦点必须不被抢进编辑器（守「只交回自己带走的焦点」）。
 *
 * 判据「选区可见」＝ **自绘层可见 或 编辑器内原生选区非折叠**（任一即可）。
 * 不能死断自绘层：首选修复路是交回焦点、不挂 `drawSelection()`，那时可见性完全来自
 * 原生选区，死断自绘层会把修好的绿跑成红；反过来挂 `drawSelection()` 后 CM6 会接管
 * 并折叠原生 selection，死断原生选区同样会假红。两个来源都看，才是「看得见」。
 *
 * 硬断焦点只留在 ③（那一条验的就是「交回焦点 → 画回来」的机理）和 ⑤（验「不抢焦点」）；
 * ①④ 的焦点降为 readout——它们的判据是「选区画出来了」，硬断 `editorHasFocus` 等于绑死
 * 交回焦点这条实现路径，将来改走 `drawSelection()` 会假红（Chief 2026-11-22 UTC 订正）。
 *
 * 本组**故意不带 `test.fail` 壳**（照 M1-114／M1-134 判据⑤ 先例）：修复前为红、`58b7344`＋
 * `3ffc40c` 落库后自然转绿，故不装壳、不登记；装壳会在修复落地时报
 * 「expected to fail, but passed」把绿跑染红。
 */
const A_SEL = `# 甲\n\n${Array.from(
  { length: 12 },
  (_, i) => `第 ${i + 1} 行：真机格 2 那行文字在这里，用来验选区可见性。`,
).join('\n')}\n`
const B_SEL = '# 乙\n\n乙的短内容\n'

/** M1-145 判据：选区「看得见」＝自绘层可见 或 编辑器内原生选区非折叠（任一即可）。 */
function selectionVisible(dom: MdStudioEditorFocusDom): boolean {
  return dom.selectionLayerVisible || dom.nativeSelectionInEditor
}

/** 用真实键序造一个整行区间选区：Ctrl+Home → 下移 `down` 行 → Shift+End。 */
async function selectLineByKeyboard(page: Page, down: number): Promise<void> {
  await editorText(page).click()
  await page.keyboard.press('Control+Home')
  for (let i = 0; i < down; i += 1) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+End')
}

/** 把焦点交回编辑器：不点鼠标（点击会移动光标、点出折叠选区）。 */
async function focusContent(page: Page): Promise<void> {
  await page.evaluate(() => {
    const content = document.querySelector('.cm-content') as HTMLElement | null
    content?.focus()
  })
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
  await page.waitForTimeout(150)
}

/** 用真实键盘把焦点落到标签栏：先把焦点放到末尾标签按钮上（只作键序起点，不算被测行为），
 *  Shift+Tab 走出标签栏、Tab 再走回来——两下都是真实键盘，焦点最终停在 `.tab__label`。
 *  不点编辑器、不靠鼠标，保证第⑤条腿的前提「焦点本来就在标签栏」不是模拟焦点造出来的。
 *  返回两跳的落点串，供 readout 取证（焦点顺序若变，读数里一眼能看出来）。 */
async function focusTabBarByKeyboard(page: Page, lastTabName: string): Promise<string> {
  const readActive = () =>
    page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      if (!el) return null
      const cls = (el.className ?? '').toString().trim().replace(/\s+/g, ' ')
      return `${el.tagName}.${cls}`
    })
  await tabButton(page, lastTabName).focus()
  await page.keyboard.press('Shift+Tab')
  const out = await readActive()
  await page.keyboard.press('Tab')
  const back = await readActive()
  return `out=${out ?? 'null'};back=${back ?? 'null'}`
}

test.describe('M1-145 切标签后选区是否被画出来（焦点层 + DOM 绘制层）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('真实点标签 甲→乙→甲：切回后选区可见（焦点仅 readout）', async ({ page }) => {
    await openTab(page, '甲.md', A_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await openTab(page, '乙.md', B_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))

    // 回到甲，用真实键序在第 4 个逻辑行上拉一个非空选区
    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await selectLineByKeyboard(page, 3)
    const aSel = await getEditorSelection(page)
    expect(aSel, '选区读不到——装置错，不是产品缺陷').not.toBeNull()
    const doc = toLf(A_SEL)
    const from = Math.min(aSel!.anchor, aSel!.head)
    const to = Math.max(aSel!.anchor, aSel!.head)
    expect(to - from, '键盘没造出非空选区——装置错，不是产品缺陷').toBeGreaterThan(10)
    const selectedText = doc.slice(from, to)
    expect(selectedText, '选中的不是「真机格 2」那行——夹具或键序错').toContain('真机格 2')

    const before = await getEditorFocusDom(page)
    console.log(
      `M1-145 READOUT leg1-before ${JSON.stringify({
        stateFrom: from,
        stateTo: to,
        selectedText,
        before,
      })}`,
    )
    expect(
      selectionVisible(before),
      '前置：选中后既无自绘背景也无编辑器内原生选区——装置错',
    ).toBe(true)

    // 真实点标签切走再切回（焦点被标签按钮夺走，正是本缺陷的机理面）
    await tabButton(page, '乙.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))
    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))

    // 绘制层：选区看得见（自绘层可见 或 编辑器内原生选区非折叠）。
    // 焦点不在这里硬断：本腿判据是「选区画出来了」，焦点只进下面的 readout——
    // 硬断 editorHasFocus 会把「交回焦点」这条实现路径绑死，将来走 drawSelection() 会假红。
    // 焦点交回的机理由 leg3 硬断，方向守卫由 leg5 硬断。
    await expect
      .poll(
        async () => selectionVisible(await getEditorFocusDom(page)),
        { message: '切回甲后选区不可见：自绘层不可见，且编辑器内没有原生选区' },
      )
      .toBe(true)

    const after = await getEditorFocusDom(page)
    const stateAfter = await getEditorSelection(page)
    console.log(
      `M1-145 READOUT leg1-after ${JSON.stringify({ stateAfter, selectedText, after })}`,
    )
    expect(stateAfter, '切回后 state 里的选区丢了——不是绘制问题').toEqual(aSel)
  })

  test('程序化 activateTab 甲→乙→甲：切回后选区仍可见（焦点不动对照腿）', async ({ page }) => {
    await openTab(page, '甲.md', A_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await selectLineByKeyboard(page, 3)
    const aSel = await getEditorSelection(page)
    expect(aSel, '选区读不到——装置错，不是产品缺陷').not.toBeNull()
    expect(Math.abs(aSel!.head - aSel!.anchor), '键盘没造出非空选区——装置错').toBeGreaterThan(10)
    const before = await getEditorFocusDom(page)
    console.log(`M1-145 READOUT leg2-before ${JSON.stringify({ aSel, before })}`)
    expect(
      selectionVisible(before),
      '前置：选中后既无自绘背景也无编辑器内原生选区——装置错',
    ).toBe(true)

    await openTab(page, '乙.md', B_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))
    // 只换 state、不动焦点：与「点标签夺焦点」分开测，避免两条腿混成一条
    expect(await activateTab(page, '甲.md')).toBe(true)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))

    const after = await getEditorFocusDom(page)
    const stateAfter = await getEditorSelection(page)
    console.log(`M1-145 READOUT leg2-after ${JSON.stringify({ stateAfter, after })}`)
    expect(stateAfter, '切回后 state 里的选区丢了——不是绘制问题').toEqual(aSel)
    expect(
      selectionVisible(after),
      '程序化切回后选区不可见：自绘层不可见，且编辑器内没有原生选区',
    ).toBe(true)
  })

  test('切回后把焦点交回编辑器：选区立刻可见（机理腿）', async ({ page }) => {
    await openTab(page, '甲.md', A_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await openTab(page, '乙.md', B_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))

    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await selectLineByKeyboard(page, 3)
    const aSel = await getEditorSelection(page)
    expect(aSel, '选区读不到——装置错，不是产品缺陷').not.toBeNull()
    expect(Math.abs(aSel!.head - aSel!.anchor), '键盘没造出非空选区——装置错').toBeGreaterThan(10)

    await tabButton(page, '乙.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))
    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))

    const after = await getEditorFocusDom(page)
    await focusContent(page)
    const handed = await getEditorFocusDom(page)
    const stateHanded = await getEditorSelection(page)
    console.log(`M1-145 READOUT leg3 ${JSON.stringify({ stateHanded, after, handed })}`)

    expect(stateHanded, '焦点交回后 state 里的选区丢了——不是绘制问题').toEqual(aSel)
    expect(handed.editorHasFocus, '焦点没交回编辑器——装置错，不是产品缺陷').toBe(true)
    expect(selectionVisible(handed), '焦点交回后选区仍不可见：自绘层与原生选区都没有').toBe(true)
  })

  /**
   * 第四条腿（Chief 2026-11-22 UTC 群令）：真实点「当前活动标签」。
   *
   * 缺陷链：点当前标签时 activeId 不变，靠 activeId 变化的交回 effect 不会跑，
   * 而 mousedown 已经把 pending 写成该 tab；焦点被标签按钮拿走、高亮当场消失。
   * 紧接着点别的标签，mousedown 读到的 hasFocus() 已是 false → pending 记 null
   * → 交回不生效，表现为「高亮没了，之后好几轮切换都不复原」。
   *
   * 所以这一条同时验两件事：① 点当前标签后选区仍可见（pending 当场被清）；② 之后的真实切换
   * （乙→甲）仍然能复原（pending 没被污染成 null）。焦点两处都只进 readout——
   * 判据是「选区还在」，污染走的是可见性，硬断焦点会绑死交回实现路径（Chief 订正）。
   */
  test('真实点「当前活动标签」：选区仍可见，且之后切换仍能复原（焦点仅 readout）', async ({ page }) => {
    await openTab(page, '甲.md', A_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await openTab(page, '乙.md', B_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))

    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await selectLineByKeyboard(page, 3)
    const aSel = await getEditorSelection(page)
    expect(aSel, '选区读不到——装置错，不是产品缺陷').not.toBeNull()
    expect(Math.abs(aSel!.head - aSel!.anchor), '键盘没造出非空选区——装置错').toBeGreaterThan(10)
    const before = await getEditorFocusDom(page)
    expect(selectionVisible(before), '前置：点当前标签之前选区就不可见——装置错').toBe(true)

    // ① 真实点「当前活动标签」：activeId 没变，选区不能丢。
    // 焦点只进 readout（afterSelf 里带 editorHasFocus）——判据是「选区仍可见」，
    // 硬断焦点会绑死交回实现路径；pending 被污染这件事由 ② 的「之后还能复原」来证。
    await tabButton(page, '甲.md').click()
    const afterSelf = await getEditorFocusDom(page)
    console.log(`M1-145 READOUT leg4-self ${JSON.stringify({ before, afterSelf })}`)
    await expect
      .poll(async () => selectionVisible(await getEditorFocusDom(page)), {
        message: '点了当前活动标签后选区不可见',
        timeout: 5_000,
      })
      .toBe(true)

    // ② pending 没被污染：真实切到乙再切回甲，选区仍要回来
    await tabButton(page, '乙.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))
    await tabButton(page, '甲.md').click()
    await expect
      .poll(() => getMarkdown(page), { message: '切回甲后正文没换回来——装置错', timeout: 10_000 })
      .toBe(toLf(A_SEL))
    await expect
      .poll(async () => selectionVisible(await getEditorFocusDom(page)), {
        message: '点过当前标签之后，真实切回时选区不再可见——pending 被污染',
        timeout: 10_000,
      })
      .toBe(true)

    const afterRound = await getEditorFocusDom(page)
    const stateAfterRound = await getEditorSelection(page)
    console.log(`M1-145 READOUT leg4-round ${JSON.stringify({ stateAfterRound, afterRound })}`)
    expect(stateAfterRound, '连续切换后 state 里的选区丢了——不是绘制问题').toEqual(aSel)
  })

  /**
   * 第五条腿（Chief 2026-11-22 UTC 订正）：守「只交回自己带走的焦点」这条边界。
   *
   * 焦点本来在标签栏（键盘 Tab 进来的），这时点另一个标签：mousedown 读到的
   * `hasFocus()` 是 false → pending 记 null → 不该交回焦点。若实现无条件交回，
   * 键盘用户的焦点会被抢进正文、导航被打断。
   *
   * 这条腿修复前后都应为绿——它守的是「不该发生的行为」，不是缺陷面；
   * 硬断焦点在这一条是对的（判据本身就在焦点上）。
   */
  test('焦点在标签栏时点另一个标签：焦点不被抢进编辑器', async ({ page }) => {
    await openTab(page, '甲.md', A_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await openTab(page, '乙.md', B_SEL)
    await expect.poll(() => getMarkdown(page)).toBe(toLf(B_SEL))

    const kbPath = await focusTabBarByKeyboard(page, '乙.md')
    const beforeClick = await getEditorFocusDom(page)
    console.log(`M1-145 READOUT leg5-tabbar ${JSON.stringify({ kbPath, beforeClick })}`)
    expect(beforeClick.activeClass, `装置错：键盘没把焦点落在标签按钮上（${kbPath}）`).toContain(
      'tab__label',
    )
    expect(beforeClick.editorHasFocus, '装置错：走完键盘后焦点仍在编辑器内').toBe(false)

    await tabButton(page, '甲.md').click()
    await expect.poll(() => getMarkdown(page)).toBe(toLf(A_SEL))
    await page.waitForTimeout(300)
    const after = await getEditorFocusDom(page)
    console.log(`M1-145 READOUT leg5-after ${JSON.stringify({ beforeClick, after })}`)
    expect(
      after.editorHasFocus,
      '焦点被抢进了编辑器——违反「只在切走前焦点在编辑器内才交回」',
    ).toBe(false)
  })
})
