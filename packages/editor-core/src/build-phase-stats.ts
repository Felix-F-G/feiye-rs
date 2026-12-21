/**
 * M1-103 dev-only 装载阶段计时（Chief 令 2026-11-20，Widgets 只读排查后扩到构造帧）：
 * 把 5000 块档首次装载的长任务拆成命名阶段，每段记毫秒并给累计，归因表闭合 ≥80%
 * 才算交付。形制照 `decoration-build-stats`：幂等开启即清零／未开启 getter 返 null／
 * 仅桥挂载（`?e2e=1`）enable、生产路径零引用；记录点未开启时一次布尔判立即返回，
 * 零分配。
 *
 * 命名纪律（Chief 2026-11-20 纠偏）：编辑期高亮是 Lezer `highlightTree` 按整块
 * （decorations.ts 块循环内），shiki 只在导出侧（packages/export/src/shiki.ts）——
 * 字段名按 Lezer 叫（`lezerHighlight`），不写 shiki。
 *
 * 口径（字段起止，QA v3 装置读取面对齐用）：
 * - 同步阶段＝`phaseBegin(name)` / `phaseEnd(name, t0)` 一对，performance.now 差值；
 *   `phaseBegin` 未开启返 0（哨兵），`phaseEnd` 见 0 即返回——零行为改动、零分配。
 * - 嵌套合法性：`stateCreate ⊇ fieldUpdate ⊇ parseIncremental ⊇
 *   parseTree/scanBlocks/linkFootnoteIndex`；`decorateBuild ⊇ specsSort/
 *   codeExtract/lezerHighlight`；`tabSwitchReconfigure ⊇ fieldUpdate`（同名在窗内
 *   可两次出现：create 腿那次父是 `stateCreate`，reconfigure 腿这次父是
 *   `tabSwitchReconfigure`；phaseBegin/End 按名累加、无运行期栈，此形态结构上本就
 *   支持，声明只为读数解释）。闭合按外层算（含两个异步跨段），内层做归因，
 *   不做重；「其余装配」＝外层减全部内层，不在读数里单列。
 * - 异步跨段两个：`dispatchToFirstFrame`＝field 重算入口（事务应用起点）→下一个
 *   requestAnimationFrame 回调；`viewToFirstFrame`＝**新 state 装入 view 之后**
 *   （`new EditorView` 与 `view.setState` 两条装入腿都算，Host 侧装入完成后统一调
 *   `phaseViewBegin()` 一次；产品真实腿＝新建 EditorState 后 `view.setState`，不新建
 *   EditorView）→下一个 rAF 回调。rAF 不可用（jsdom 无渲染帧）或窗口内
 *   无闭合跨段时报 `'na'`——不许填 0。多帧窗口下 count 为全部跨段数，
 *   `firstMs`/`…Ms` 取首段＝装载任务。
 * - 无 try/finally：抛异常路径不计时（行为面与未开启完全一致，只丢计时不丢语义）。
 * - `highlightInitiatedBlocks`＝窗口内实际调高亮函数的次数（field 侧块循环＋
 *   `ensureVisibleSyntax` 预热侧），一个块多次调用计多次；装载稳态下 ≈ 实际发起
 *   高亮的块数（视口门生效性读数）。
 */

/** 同步阶段名（固定 22 个；对象键集冻结，新增阶段走票面评审）。 */
export type PhaseName =
  /** 1. doc 字符串物化（toString 回退腿；键入帧的 applyDocString 拼串腿不计）。 */
  | 'docMaterialize'
  /** 2. parseDocumentIncremental 整体（外层锚，含 3–5 三个内层）。 */
  | 'parseIncremental'
  /** 2a. Lezer 树解析（parser.parse / parseMarkdownTree）。 */
  | 'parseTree'
  /** 2b. scanBlocks 构建 BlockInfo。 */
  | 'scanBlocks'
  /** 2c. links/footnotes 全文索引（buildLinks＋buildFootnotesFromText；344ms 嫌疑犯）。 */
  | 'linkFootnoteIndex'
  /** 3. buildInput（门态与投影装配）。 */
  | 'buildInput'
  /** 4. 装饰构建（drainAware／sliceBuildBounded／cached 三分支共用一名；含 8/18/19）。 */
  | 'decorateBuild'
  /** 4a. specs 排序（块流 sort＋sortMemo 查写＋文档级 sort）。 */
  | 'specsSort'
  /** 5. consumeBlockSpecs（spec → Decoration 范围归并）。 */
  | 'consumeBlockSpecs'
  /** 6. Decoration.set（range → 排序装饰集）。 */
  | 'decorationSet'
  /** 7. field 重算总时长（blockFieldOf 包层；并片快路与整帧复用快路不计）。 */
  | 'fieldUpdate'
  /** 11. EditorState.create 总时长（Host 侧接线记录；含 field.create）。 */
  | 'stateCreate'
  /** 12. commit 尾：syncViewportSnapshot。 */
  | 'syncViewportSnapshot'
  /** 13. commit 尾：ensureVisibleSyntax 预热（含预热侧提取＋高亮发起）。 */
  | 'ensureVisibleSyntax'
  /** 14. syntaxReady 帧：syntaxDirtyRanges 构造（5000 档＝5,000 条 code 区间）。 */
  | 'syntaxDirtyRanges'
  /** 15. syntaxReady 帧：分片仓窗级映射（planWindows＋viewportHits）。 */
  | 'chunkWindowMap'
  /** 16. syntaxReady 帧：裸条目原位升级（upgradeBareCodeBlocks，M1-126；原名 invalidateBareCodeBlocks 已删条目）。 */
  | 'syntaxInvalidate'
  /** 17. 代码块内容提取（parts.contentOf；条目重建的提取腿）。 */
  | 'codeExtract'
  /** 18. 编辑期高亮实际渲染（Lezer highlightTree 按整块；shiki 仅导出侧）。 */
  | 'lezerHighlight'
  /** 19. 切标签腿：compartment reconfigure 全句连参数求值（MarkdownEditor.tsx:426；Host 接线）。 */
  | 'tabSwitchReconfigure'
  /** 20. 专注模式同步函数体（MarkdownEditor.tsx:190-192；挂载腿与切标签腿都计，按名累加）。 */
  | 'focusModeSync'
  /** 21. 打字机模式同步函数体（MarkdownEditor.tsx:206-208；同上）。 */
  | 'typewriterModeSync'

const PHASE_NAMES: readonly PhaseName[] = [
  'docMaterialize',
  'parseIncremental',
  'parseTree',
  'scanBlocks',
  'linkFootnoteIndex',
  'buildInput',
  'decorateBuild',
  'specsSort',
  'consumeBlockSpecs',
  'decorationSet',
  'fieldUpdate',
  'stateCreate',
  'syncViewportSnapshot',
  'ensureVisibleSyntax',
  'syntaxDirtyRanges',
  'chunkWindowMap',
  'syntaxInvalidate',
  'codeExtract',
  'lezerHighlight',
  'tabSwitchReconfigure',
  'focusModeSync',
  'typewriterModeSync',
]

/** 单阶段累计条目：totalMs＝累计，count＝次数，maxMs＝单次最长（归因长任务用）。 */
export interface BuildPhaseEntry {
  readonly totalMs: number
  readonly count: number
  readonly maxMs: number
}

/** 异步跨段条目：首段值（装载任务）单列；无闭合跨段时 firstMs＝'na'。 */
export type BuildFrameEntry = BuildPhaseEntry & { readonly firstMs: number | 'na' }

export interface BuildPhaseStats {
  /** 22 个同步阶段的累计快照（键集固定，未出现的阶段为全零条目）。 */
  readonly phases: Readonly<Record<PhaseName, BuildPhaseEntry>>
  /** 装载帧「事务应用→首帧」首段毫秒；rAF 不可用或无闭合跨段＝'na'（不填 0）。 */
  readonly dispatchToFirstFrameMs: number | 'na'
  /** 「事务应用→首帧」跨段聚合（含排空帧等全部重算跨段）。 */
  readonly dispatchToFirstFrame: BuildFrameEntry
  /** 「state 装入→首帧」首段毫秒（起点＝new EditorView 或 view.setState，产品走后者）；同上 'na' 语义。 */
  readonly viewToFirstFrameMs: number | 'na'
  /** 「state 装入→首帧」跨段聚合。 */
  readonly viewToFirstFrame: BuildFrameEntry
  /** 窗口内实际调高亮函数的次数（field 侧块循环＋预热侧；视口门生效性读数）。 */
  readonly highlightInitiatedBlocks: number
}

interface MutableEntry {
  totalMs: number
  count: number
  maxMs: number
  firstMs: number | null
}

let enabled = false
let phaseTable: Map<PhaseName, MutableEntry> = new Map()
let dispatchT0: number | null = null
let viewT0: number | null = null
let dispatchEntry: MutableEntry = newFrameEntry()
let viewEntry: MutableEntry = newFrameEntry()
let highlightInitiated = 0

function newFrameEntry(): MutableEntry {
  return { totalMs: 0, count: 0, maxMs: 0, firstMs: null }
}

/** 开启计时（幂等，开启即清零）：e2e 桥挂载时调用；生产路径永不调用。 */
export function enableBuildPhaseStats(): void {
  enabled = true
  phaseTable = new Map()
  dispatchT0 = null
  viewT0 = null
  dispatchEntry = newFrameEntry()
  viewEntry = newFrameEntry()
  highlightInitiated = 0
}

/** 清零观测窗（保留开启态）。 */
export function resetBuildPhaseStats(): void {
  phaseTable = new Map()
  dispatchT0 = null
  viewT0 = null
  dispatchEntry = newFrameEntry()
  viewEntry = newFrameEntry()
  highlightInitiated = 0
}

function entryOf(name: PhaseName): MutableEntry {
  let e = phaseTable.get(name)
  if (e == null) {
    e = { totalMs: 0, count: 0, maxMs: 0, firstMs: null }
    phaseTable.set(name, e)
  }
  return e
}

/**
 * 阶段起点。未开启返 0（哨兵，零分配）；开启返 performance.now() 起点。
 * 用法：`const t = phaseBegin('x'); …工作…; phaseEnd('x', t)`。
 */
export function phaseBegin(name: PhaseName): number {
  if (!enabled) return 0
  entryOf(name) // 首次即建档：getter 键集恒定
  return performance.now()
}

/** 阶段终点。t0＝0（未开启哨兵）时 no-op。 */
export function phaseEnd(name: PhaseName, t0: number): void {
  if (!enabled || t0 === 0) return
  const e = entryOf(name)
  const ms = performance.now() - t0
  e.totalMs += ms
  e.count += 1
  if (ms > e.maxMs) e.maxMs = ms
}

/**
 * 「事务应用→首帧」跨段起点（blockFieldOf 入口＝事务应用起点）。已有开口跨段时
 * 保留最早（装载帧优先，排空帧不覆盖）。rAF 不可用则跨段永不闭合（getter 报 'na'）。
 */
export function phaseFrameBegin(): void {
  if (!enabled || dispatchT0 != null) return
  dispatchT0 = performance.now()
  armClose(
    () => dispatchT0,
    () => {
      dispatchT0 = null
    },
    dispatchEntry,
  )
}

/**
 * 「state 装入→首帧」跨段起点（Host 侧在新 state 装入 view 后调用；生产路径不调）。
 * 装入腿＝`new EditorView` 或 `view.setState` 都算，产品真实腿＝新建 EditorState 后
 * `view.setState`（不新建 EditorView），Host 侧装入完成后统一调一次。
 * 语义同 phaseFrameBegin：已有开口跨段保留最早，rAF 不可用永不闭合（'na'）。
 */
export function phaseViewBegin(): void {
  if (!enabled || viewT0 != null) return
  viewT0 = performance.now()
  armClose(
    () => viewT0,
    () => {
      viewT0 = null
    },
    viewEntry,
  )
}

/** 高亮发起点计数（field 侧块循环与 ensureVisibleSyntax 预热侧各计一次）。 */
export function recordHighlightInitiated(): void {
  if (!enabled) return
  highlightInitiated += 1
}

function armClose(
  get: () => number | null,
  clear: () => void,
  entry: MutableEntry,
): void {
  const raf = typeof globalThis.requestAnimationFrame === 'function'
    ? globalThis.requestAnimationFrame.bind(globalThis)
    : undefined
  if (raf == null) return
  raf(() => {
    const t0 = get()
    if (t0 == null) return
    const ms = performance.now() - t0
    entry.totalMs += ms
    entry.count += 1
    if (ms > entry.maxMs) entry.maxMs = ms
    if (entry.firstMs == null) entry.firstMs = ms
    clear()
  })
}

function snapshotFrame(e: MutableEntry): BuildFrameEntry {
  return {
    totalMs: e.totalMs,
    count: e.count,
    maxMs: e.maxMs,
    firstMs: e.firstMs == null ? 'na' : e.firstMs,
  }
}

/** 只读快照；未开启返 null（与计数器同口径）。 */
export function getBuildPhaseStats(): BuildPhaseStats | null {
  if (!enabled) return null
  const out = {} as Record<PhaseName, BuildPhaseEntry>
  for (const name of PHASE_NAMES) {
    const e = phaseTable.get(name)
    out[name] = e == null
      ? { totalMs: 0, count: 0, maxMs: 0 }
      : { totalMs: e.totalMs, count: e.count, maxMs: e.maxMs }
  }
  return {
    phases: out,
    dispatchToFirstFrameMs: dispatchEntry.firstMs == null ? 'na' : dispatchEntry.firstMs,
    dispatchToFirstFrame: snapshotFrame(dispatchEntry),
    viewToFirstFrameMs: viewEntry.firstMs == null ? 'na' : viewEntry.firstMs,
    viewToFirstFrame: snapshotFrame(viewEntry),
    highlightInitiatedBlocks: highlightInitiated,
  }
}
