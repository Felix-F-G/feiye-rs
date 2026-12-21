// @vitest-environment jsdom
/**
 * M1-103 Ctrl+End 排空期恢复环红测（2026-11-19 崩溃取证先行红件，6020057 基）。
 *
 * 环机理（五腿行号见群报 2026-11-19）：排空在途跳文末 → 端块 pending（field 无端块
 * specs）→ store cursorOnly 支路建空窗 → commit 尾 ensure 查 store 面无 mark ＋ spans
 * 可得（缓存 MISS→同步 Shiki）→ recoverStaleSyntax 失效端块键＋queueMicrotask(
 * syntaxReady)（守卫位派发前已复位）→ syntaxReady 帧 rebase=false：弃队列、从块 0 重来
 * （头部片占预算，chunk 并入的端块 specs 被丢）→ store 端窗重建仍裸 → 该 commit 尾
 * ensure 再 stale → 再 recover……微任务链不出让主线程＝单任务不回头（真机：rAF 停摆
 * 197-213s、v8_oom.cc:49）。
 *
 * jsdom 点火策略（照真机形态缩放）：5000 块 ≥ SLICE_MIN_BLOCKS(600) 走切片路径；构造后
 * **只预热尾部哨兵区的 spans**（ensure 只查可见块；语言装载一次完成、各块文本进 spans
 * 缓存），随后同步跳尾——此刻排空仍在途（5000 块需多个 tick）、尾块 spans 已可得，环
 * 在 6020057 上应真转。真机 spans 全暖，本装置只暖可见面，与 ensure 的可见面一致。
 *
 * 断链器：syntaxReady 形派发超过 3 次吞掉（不 commit 即不续派），环被截断页面不挂，
 * 红因呈 AssertionError 而非超时。形状探针注意：preview.ts:945/:1299 的 effects 是
 * **单个 StateEffect**（非数组），value===null；loadSliceChunk 的 value 带 specs（对象），
 * 二者结构可分、无需导出效果对象。
 *
 * 仪器勘误（探针期两处测量假象，红测定稿留档）：① 早版恢复探针按「effects 单元素数组」
 * 匹配，漏计全部 syntaxReady 派发（实为单效果）；② 早版染色探针用 '.cm-md-syn-' 前缀
 * 类选择器，按整 token 匹配匹配不到 'cm-md-syn-keyword'，marks 恒 0。两处均为仪器写错，
 * 非实现行为变化；本版改用「单效果或数组」形状探针＋[class*="cm-md-syn-"] 子串选择器。
 *
 * 守卫判据（红测纪律：形状＋渲染双断言；两条在 6020057 上都必须红）：
 * ① 恢复派发 ≤3——6020057 上微任务链无界，断链器溢出（红）；
 * ② 尾部码块面出现 cm-md-syn-*——6020057 上恢复环反复弃队列、端块 specs 进不了渲染面
 *   （叠加 store cursorOnly 复用盲区），永不染色（红）。
 * 修复后实测（de8daec，5 连绿）：恢复派发 2 次——断链器把 syntaxReady 与
 * syntaxRecover 合并计数（单效果 value===null 同形状），2 次＝spans 分批就绪的
 * ready 派发，recover 环已断（0 次）。排空以视口优先先把端块建出、暖 spans
 * 直接染色（fix⑧ 部分彩窗）。预期 0-1 系写注释时对 ready 合批的估计过乐观，
 * 断言（≤3）一字未改、未放宽。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { clearLanguageCache, findLanguage } from './languages'
import { syntaxSpans, clearSyntaxCache } from './syntax'
import { createDecorationBlockCache } from './decorations'
import { parseMarkdownTree, scanBlocks } from './scan'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const js = findLanguage('js')
if (!js) throw new Error('语言表里没有 js')

/** 5000 个互不相同（内容带序号，避开共享键面）的 js 围栏块：≥600 触发切片路径，
 * 且排空需多 tick 在途——跳转必须落在排空中（真机 5000 档崩溃形态）。 */
const BLOCK_COUNT = 5000
const doc = Array.from(
  { length: BLOCK_COUNT },
  (_, i) => ['```js', `let v${i} = ${i}`, '```'].join('\n'),
).join('\n')

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 视口内在途段（块序口径）：pendingBlocks 段是块序区间（M1-121 面1 fix① 口径，
 * blockPendingAt(blockIndex) 同源），与字符口径的视口区间比对必须先换块序号——
 * 对 scanBlocks 序号出的视口交叠块序集合，段内任一块序命中即算在途。与
 * preview-load-slicing.test.ts 同法（测试文件不互 import，各留一份小段）。
 */
function pendingInViewportOf(
  ranges: readonly { from: number; to: number }[],
  segs: readonly { from: number; to: number }[],
): { from: number; to: number }[] {
  const viewportBlocks = new Set<number>()
  let i = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (ranges.some((r) => block.from <= r.to && block.to >= r.from)) viewportBlocks.add(i)
    i += 1
  }
  return segs.filter((seg) => {
    for (let b = seg.from; b < seg.to; b++) if (viewportBlocks.has(b)) return true
    return false
  })
}

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

test(
  'M1-103 排空期 Ctrl+End 恢复环：恢复派发 ≤3、尾块限时染色、页面不挂',
  { timeout: 60_000 },
  async () => {
    const cache = createDecorationBlockCache()
    // 终态断言缝（M1-103 第二笔）：field 闭包私有，在途面只能从 testHooks 拿。
    let pendingBlocksOf:
      | ((state: EditorState) => readonly { from: number; to: number }[] | null)
      | undefined
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [
          createPreviewExtension({
            widgets: new Map(),
            blockCache: cache,
            testHooks: (hooks) => {
              pendingBlocksOf = hooks.pendingBlocksOf
            },
          }),
        ],
      }),
      parent: document.body,
    })

    // 形状断言①：块数 ≥600（甲案切片阈值）且逐块带 lang——环的前提面。
    const blocks = scanBlocks(parseMarkdownTree(doc), doc).filter((b) => b.kind === 'code')
    expect(blocks.length, '装置必须 ≥600 块触发切片路径').toBeGreaterThanOrEqual(600)
    expect(blocks.length).toBe(BLOCK_COUNT)
    const tailBlock = blocks[blocks.length - 2]! // 最后一块是活动块（光标落内），取倒数第二块作尾哨兵
    expect(tailBlock.attrs.lang?.trim()).toBe('js')

    // 预热尾区 spans（ensure 只查可见块，预热面＝尾哨兵 ±20 块）：先等语言装载完成，
    // 再把尾区各块文本拉进 spans 缓存。不预热首部——排空仍按文档序从头部推进，保持在途。
    const warmFrom = Math.max(0, blocks.length - 21)
    const warmTexts = blocks.slice(warmFrom).map((b) => doc.slice(b.from, b.to))
    expect(syntaxSpans(js, 'let __warm__ = 0')).toBeNull() // 触发 js 语言装载
    await vi.waitFor(() => {
      expect(syntaxSpans(js, 'let __warm__ = 0')).not.toBeNull()
    }, { timeout: 10_000, interval: 10 })
    for (const text of warmTexts) syntaxSpans(js, text)
    await vi.waitFor(() => {
      for (const text of warmTexts) expect(syntaxSpans(js, text)).not.toBeNull()
    }, { timeout: 10_000, interval: 10 })

    // 排空在途时同步跳尾：端块 pending、尾块 spans 已暖——环的点火条件齐了。
    view.dispatch({ selection: { anchor: doc.length - 2 }, scrollIntoView: true })
    const ranges = view.visibleRanges
    const tailVisible = ranges.some((r) => tailBlock.from <= r.to && tailBlock.to >= r.from)
    expect(tailVisible, '前置：尾哨兵块必须在视口内（跳转生效）').toBe(true)

    // 断链器：只数「恢复派发」（effects 为单个 syntaxReady 或单元素数组，value===null）。
    let recoveryDispatched = 0
    let overflow = false
    const origDispatch = view.dispatch.bind(view)
    ;(view as unknown as { dispatch: (tr: unknown) => void }).dispatch = (tr) => {
      const spec = tr as { effects?: unknown }
      const eff = spec.effects
      const single = (
        Array.isArray(eff) ? (eff as readonly unknown[])[0] : (eff as { value?: unknown } | undefined)
      ) as { value?: unknown } | undefined
      const isRecovery = single != null && 'value' in single && single.value === null
      if (isRecovery) {
        recoveryDispatched += 1
        if (recoveryDispatched > 3) {
          overflow = true
          return // 吞掉：不重算即不 commit 即不续派，微任务链断、页面不挂
        }
      }
      origDispatch(tr as never)
    }

    // 渲染断言②：尾哨兵块区间内出现 cm-md-syn-*（posAtDOM 定位；子串选择器按真 token 匹配）。
    const tailMarked = (): boolean => {
      try {
        for (const el of Array.from(view.dom.querySelectorAll<HTMLElement>('[class*="cm-md-syn-"]'))) {
          const pos = view.posAtDOM(el, 0)
          if (pos >= tailBlock.from && pos <= tailBlock.to) return true
        }
      } catch {
        return false
      }
      return false
    }

    const tWait0 = performance.now()
    let colored = false
    try {
      await vi.waitFor(() => {
        expect(tailMarked()).toBe(true)
      }, { timeout: 4000, interval: 20 })
      colored = true
    } catch {
      // 红路径：断链器截断后的稳态（尾块永不染色）。
    }
    const waitMs = Math.round(performance.now() - tWait0)
    await sleep(100) // 计数冻结

    const reading = {
      recoveryDispatched,
      overflow,
      colored,
      waitMs,
      docIntact: view.state.doc.toString() === doc,
      // 终态断言③的视口快照：destroy 后 visibleRanges 不可读，先采。
      viewport: view.visibleRanges.map((r) => ({ from: r.from, to: r.to })),
    }
    console.log(`[m1-103-ctrlend-loop] ${JSON.stringify(reading)}`)

    view.destroy()
    expect(view.state.doc.toString()).toBe(doc)
    expect(
      overflow,
      `恢复派发必须有上界（≤3）：实际 ${recoveryDispatched} 次${overflow ? '（断链器已截断＝恢复环实证）' : ''}`,
    ).toBe(false)
    expect(colored, '排空期跳尾后，尾块必须在有界恢复派发内出现 cm-md-syn-*').toBe(true)

    // 终态断言③（M1-121 面1 口径改形，Chief 2026-11-20 拍板）：排空完成后**视口内**
    // 在途必须清空——pending 只含视口外块，不许只靠 waitMs 时限背书。旧「pending
    // 全清零」判据随视口化退役：视口外段按视口请求语义常驻队列（滚动帧唤醒建），
    // 恒非空是设计态不是病理；跳尾后视口钉尾部，头段在视口外、尾窗段必须已被建。
    // 口径：pendingBlocks 段是块序区间（fix①），与字符口径 viewport 比对先换块序
    // （pendingInViewportOf）——直接数值比是两个口径碰巧不相交，不是判据。
    const pendingFinal = pendingBlocksOf?.(view.state)
    expect(pendingFinal, 'field 必须在场（切片路径注册的测试缝）').not.toBeNull()
    const pendingInViewport = pendingInViewportOf(reading.viewport, pendingFinal!)
    expect(
      pendingInViewport,
      `排空完成后视口内仍有在途段 ${JSON.stringify(pendingInViewport)}（pendingBlocks 视口内在途＝排空没有终点）`,
    ).toEqual([])
  },
)
