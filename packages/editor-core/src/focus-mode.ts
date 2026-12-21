/**
 * M1-86 专注模式（只高亮当前段落）。
 *
 * 行为：开启后除光标所在段落（块）外逐行淡化（`md-focus-dim` class），光标所在
 * 块全亮；光标跨块时淡化跟随；关闭恢复全亮。开关状态与持久化归 Host（settings
 * ＋菜单/快捷键），本模块只暴露 `focusMode()` 扩展与 `setFocusMode` effect。
 *
 * 附加条件落点（Chief 批准令 2026-11-17，四条全是硬条件）：
 * ① **淡化纯 CSS**：只发 `Decoration.line({ class: 'md-focus-dim' })`，opacity 走
 *    CSS 变量 `--md-focus-dim-opacity`（默认 0.4＝Chief 令区间 0.3–0.45 起步的中点；
 *    判据「淡化但仍可读」，深浅主题共用相对量，深色观感归真机单独验）。**绝不包
 *    wrapper/mark 元素**——包元素动 DOM 结构，IME 组合态/选区/光标跟着抖；红测
 *    `assertLineClassOnly` 把装饰 spec 钉死在「只有 class」。
 * ② **全量铺装饰带上限**：文档行数 ≤ `FOCUS_FULL_MODE_MAX_LINES`（10000）才全量铺；
 *    超限退化窗口模式——只给当前块前后 `FOCUS_WINDOW_BLOCKS`（20）个顶层块内铺淡化，
 *    窗口外常亮（语义损失：远处不淡化；可见行为＝窗口内专注效果保留）。阈值依据：
 *    1 万行逐行块判定＋RangeSet 构造是一次性毫秒级开销，跨块 `RangeSet.update.filter`
 *    为 O(集合项数)；>1 万行后跨块成本线性涨且 5 万行档（M1-88 死因未清）不在同一
 *    风险面上叠第二个可疑因素，故取 10000（578k fixture 10001 行恰好进窗口模式）。
 * ③ **关闭＝零成本**：关闭态 update 直接返回共享常量 `OFF`（同一引用，零 map、零
 *    构造、零计数）；红测用千次打字事务前后 `toBe` 钉死，不是「理论上近零」。
 * ④ 性能机理：同段打字（块不变）装饰集合只 `map` 透传（O(changes)，零重建）；跨块
 *    才 `RangeSet.update` 局部增删（旧块加淡化、新块撤淡化，O(受影响行)）；全量/
 *    窗口构造只在「开启瞬间」「关闭后再开」「窗口模式跨块」「变更整体覆盖旧块
 *    （空文档整篇插入/全选重打/undo 恢复整篇，2026-11-17 缺口修复新增）」发生。计数经
 *    `FocusModeOptions.counters` 缝注入（blockCache 缝先例，M1-76），红测守卫
 *    `full ≥ 1` 防缝没接上的 0=0 假绿。
 *
 * 块边界（段落语义）：取 Lezer 树顶层块节点（标题/段落/代码块/引用/水平线各自
 * 独立；`List` 下钻到光标所在 `ListItem`——列表项各自算独立段落单元）；不属于任何
 * 块的空行不算独立段，淡化跟随（光标钉在空行上时该行全亮）。
 */
import { syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import {
  Facet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
  type Transaction,
} from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView } from '@codemirror/view'

/** 全量铺装饰的行数上限；超过退化为窗口模式（依据见头注释②）。 */
export const FOCUS_FULL_MODE_MAX_LINES = 10000
/** 窗口模式：当前块前后各取多少个顶层块铺淡化。 */
export const FOCUS_WINDOW_BLOCKS = 20

/** 开/关专注模式。true＝开。App/Host 层从设置态派发。 */
export const setFocusMode = StateEffect.define<boolean>()

/** 重建计数缝（测试仪器化用，M1-76 blockCache 缝同款；默认不注入＝零开销）。 */
export interface FocusCounters {
  /** 全量/窗口构造次数（开启、重开、窗口模式跨块）。 */
  full: number
  /** 跨块局部增删次数。 */
  partial: number
}

export interface FocusModeOptions {
  /** 注入计数缝（可选；产品路径不传）。 */
  readonly counters?: FocusCounters
  /**
   * 建 state 那一刻的模式真值（Host 从设置态读，M1-174）。true＝出生即开：
   * `focusField.create` 直接把装饰铺好，不需要先按默认值建、再补一次派发。
   */
  readonly initial?: boolean
}

interface Block {
  readonly from: number
  readonly to: number
}

interface FocusState {
  readonly enabled: boolean
  /** 当前块范围（新 doc 坐标）。关闭态为 null。 */
  readonly block: Block | null
  /** 窗口范围（窗口模式才有）。 */
  readonly window: Block | null
  readonly decorations: DecorationSet
}

/** 关闭态共享常量：所有关闭态 update 返回同一引用（附加条件③的结构基础）。 */
const OFF: FocusState = { enabled: false, block: null, window: null, decorations: Decoration.none }

/** 纯 CSS 淡化行装饰（附加条件①：只有 class，无 attributes/widget/tag）。 */
const dimDeco = Decoration.line({ class: 'md-focus-dim' })

const countersFacet = Facet.define<FocusCounters, FocusCounters | null>({
  combine: (v) => v[0] ?? null,
})

/** 初值 facet：只被 `focusField.create` 读一次（同一 state 内多扩展输入取最后一个）。 */
const initialFacet = Facet.define<boolean, boolean>({
  combine: (v) => v[v.length - 1] ?? false,
})

/**
 * 全量解析完成那一拍（ADR-0023 开放问题取 A 案）：出生期语法树只解析到前缀
 * （`LanguageState.init` 的 20ms／3000 字符预算），随后全量解析的事务会换掉树对象。
 * 判定只用公开 API（`syntaxTree`／`syntaxTreeAvailable`），不耦合私有 effect；
 * 三个条件合起来才是「收敛拍」：不是打字拍（打字拍树按增量重算，走 map 透传快
 * 路径）、出生树未覆盖全文、本拍已覆盖。短稿在 create 期就已全量，这里恒 false。
 */
function treeJustCompleted(tr: Transaction): boolean {
  if (tr.docChanged) return false
  // 「出生树未覆盖全文」必须读不可变的 Tree.length，不能读
  // `syntaxTreeAvailable(tr.startState, …)`：ParseContext 是跨 state 共享的可变
  // 对象，解析一推进，连 startState 都被读成「已覆盖」，判据会恒假（实测）。
  if (syntaxTree(tr.startState).length >= tr.startState.doc.length) return false
  return syntaxTreeAvailable(tr.state, tr.state.doc.length)
}

/**
 * 光标所在块范围（段落语义，见头注释「块边界」）。
 * 爬链不用与 topNode 的对象同一性比较（同一节点的两次 resolve 可能返回不同包装
 * 对象，实测 Tree.empty 下 `resolveInner() === topNode` 为 false，会退化成整树
 * {0,0}）；改用「parent.parent 为空即到达根」的无同一性判定。
 * 空行等不属于任何块的位置（resolveInner 直落根节点）：返回该行自身范围（不算
 * 独立段——只在没有块可归属时兜底成「光标所在行全亮」）。
 */
function blockRangeAt(state: EditorState, pos: number): Block {
  const tree = syntaxTree(state)
  let cur = tree.resolveInner(pos, -1)
  if (!cur.parent) {
    const line = state.doc.lineAt(pos)
    return { from: line.from, to: line.to }
  }
  for (;;) {
    const up = cur.parent
    if (!up || !up.parent) break // up 为根（parent 为空）时 cur 即顶层直接子块
    cur = up
  }
  // cur＝Document 的直接子块
  // 列表项独立：@lezer/markdown 的列表容器节点名是 BulletList/OrderedList（无
  // 级别后缀；「List」不是节点名），下钻到含 pos 的最深 ListItem。
  if (cur.name === 'BulletList' || cur.name === 'OrderedList') {
    let item = tree.resolveInner(pos, -1)
    while (item.name !== 'ListItem' && item.parent) item = item.parent
    if (item.name === 'ListItem' && item.from >= cur.from && item.to <= cur.to) {
      return { from: item.from, to: item.to }
    }
    // 列表内的空行等不落在任何 ListItem 的位置：不算独立段，兜底行范围
    const line = state.doc.lineAt(pos)
    return { from: line.from, to: line.to }
  }
  return { from: cur.from, to: cur.to }
}

/** 顶层块序列（窗口模式用）；无语言树（Tree.empty）时退化为逐行块，保证窗口模式仍有意义。 */
function topBlocks(state: EditorState): Block[] {
  const blocks: Block[] = []
  let child = syntaxTree(state).topNode.firstChild
  while (child) {
    blocks.push({ from: child.from, to: child.to })
    child = child.nextSibling
  }
  if (blocks.length === 0) {
    for (let n = 1; n <= state.doc.lines; n += 1) {
      const line = state.doc.line(n)
      blocks.push({ from: line.from, to: line.to })
    }
  }
  return blocks
}

/** 窗口模式：当前块前后各 FOCUS_WINDOW_BLOCKS 个顶层块的范围。 */
function windowAround(state: EditorState, current: Block): Block {
  const blocks = topBlocks(state)
  if (blocks.length === 0) return current
  let idx = blocks.findIndex((b) => current.from >= b.from && current.from <= b.to)
  if (idx < 0) {
    // 空行等无块位置：视作属于前一个块的邻域
    for (let i = blocks.length - 1; i >= 0; i -= 1) {
      if (blocks[i].from < current.from) {
        idx = i
        break
      }
    }
  }
  if (idx < 0) idx = 0
  const lo = Math.max(0, idx - FOCUS_WINDOW_BLOCKS)
  const hi = Math.min(blocks.length - 1, idx + FOCUS_WINDOW_BLOCKS)
  return { from: blocks[lo].from, to: blocks[hi].to }
}

/**
 * 构造淡化集合：全量（window=null）或窗口模式。逐行判定块归属（同块跳过重复
 * resolve），当前块与窗口外行跳过。行序遍历天然满足 RangeSetBuilder 排序要求。
 */
function buildDimSet(state: EditorState, current: Block, window: Block | null): DecorationSet {
  const b = new RangeSetBuilder<Decoration>()
  const doc = state.doc
  let blk: Block | null = null
  for (let n = 1; n <= doc.lines; n += 1) {
    const line = doc.line(n)
    if (!blk || line.from < blk.from || line.from > blk.to) blk = blockRangeAt(state, line.from)
    if (line.from >= current.from && line.from <= current.to) continue // 当前块全亮
    if (window && (line.from < window.from || line.from > window.to)) continue // 窗口外常亮
    b.add(line.from, line.from, dimDeco)
  }
  return b.finish()
}

/**
 * 旧块（map 后坐标）内需要补淡化的行；`exclude` 非空时跳过与其重叠的行——
 * 合并/拆分后这些行属于新块（当前块），必须全亮（红测「段间合并/段落拆分」钉：
 * 不排除会把光标所在块重新打暗）。
 */
function dimRangesFor(doc: Text, block: Block, exclude: Block | null): Range<Decoration>[] {
  const add: Range<Decoration>[] = []
  const first = doc.lineAt(block.from).number
  const last = doc.lineAt(block.to).number
  for (let n = first; n <= last; n += 1) {
    const line = doc.line(n)
    if (exclude && line.from <= exclude.to && line.to >= exclude.from) continue
    add.push(dimDeco.range(line.from))
  }
  return add
}

function mapBlock(tr: Transaction, block: Block): Block {
  // assoc -1：段首/段尾打字（在 from/to 边界插入）时块边界保持不动，才能与
  // 重解析出的块判为同块（默认 assoc 1 会把段尾打字误判成跨块，每键触发局部增删）。
  return { from: tr.changes.mapPos(block.from, -1), to: tr.changes.mapPos(block.to, -1) }
}

function update(value: FocusState, tr: Transaction): FocusState {
  let enabled = value.enabled
  for (const e of tr.effects) if (e.is(setFocusMode)) enabled = e.value
  // 附加条件③：关闭态零工作——直接返回共享常量（同一引用），零 map 零构造。
  if (!enabled) return OFF

  const counters = tr.state.facet(countersFacet)
  const state = tr.state
  const sel = state.selection.main
  const newBlock = blockRangeAt(state, sel.head)
  const windowMode = state.doc.lines > FOCUS_FULL_MODE_MAX_LINES
  // 前缀树→全量树的收敛拍：跳过 map 透传/局部增删，直接按真树重算一次
  // （出生期按前缀树铺的淡化可能与真块边界不同，此时一次性对齐）。
  const treeDone = treeJustCompleted(tr)

  if (!treeDone && value.enabled && value.block) {
    const oldBlock = value.block
    // 快路径守卫＋重建判据（2026-11-17 Host 接线实测缺口；undo/redo 没有 Host 入口
    // 可补派发，本 field 是唯一卡点）：变更整体覆盖旧块（空文档整篇插入、全选重打、
    // 全删后 undo 恢复）时，旧集合 map 透传会把新结构漏成零淡化/残留，必须全量重建；
    // 变更越出旧块但未覆盖（段间合并/拆分）走下方局部增删（add 按新块排除）。
    // 严格内含且未覆盖＝同段打字/组合输入，保持 map 透传快路径（23 键计数主证不动）。
    let fastSafe = true
    let covered = false
    tr.changes.iterChangedRanges((fromA, toA) => {
      if (fromA < oldBlock.from || toA > oldBlock.to) fastSafe = false
      if (fromA <= oldBlock.from && toA >= oldBlock.to) covered = true
    })
    const oldMapped = mapBlock(tr, oldBlock)
    const mapped = value.decorations.map(tr.changes)
    // 同块判定＝变更严格内含于旧块且未整体覆盖、from 未动、新块范围内无旧装饰
    // 残留（跨块删除把邻块并进当前块时，并入行的淡化会落在块内，必须走局部增删
    // 清掉，否则留视觉残留）。between 查询是 O(log n + 命中数)，当前块正常为全亮
    // （0 命中），不是重建。
    let dimInside = false
    mapped.between(newBlock.from, newBlock.to, () => {
      dimInside = true
    })
    const sameBlock = fastSafe && !covered && oldMapped.from === newBlock.from && !dimInside
    if (sameBlock) {
      // 同段打字/同块内移动：装饰集合 map 透传（O(changes)），零重建零增删。
      const win = value.window
        ? {
            from: tr.changes.mapPos(value.window.from, -1),
            to: tr.changes.mapPos(value.window.to, -1),
          }
        : null
      return { enabled: true, block: newBlock, window: win, decorations: mapped }
    }
    // 覆盖型变更（空篇插入/全选重打/undo 恢复整篇）结构不可局部推断，跳过局部
    // 增删直接落下方全量/窗口重建；仅越出旧块的合并/拆分仍走局部路径（O(受影响行)，
    // 不吃每键全量重建）。
    if (!windowMode && !covered) {
      // 跨块：局部增删——旧块补淡化、新块撤淡化，第三方块 map 跟随位移。
      if (counters) counters.partial += 1
      const decorations = mapped.update({
        filter: (from) => !(from >= newBlock.from && from <= newBlock.to),
        filterFrom: newBlock.from,
        filterTo: newBlock.to,
        add: dimRangesFor(state.doc, oldMapped, newBlock),
      })
      return { enabled: true, block: newBlock, window: null, decorations }
    }
  }

  // 开启瞬间 / 关闭后再开 / 窗口模式跨块：全量（或窗口）构造，一次性成本。
  if (counters) counters.full += 1
  if (windowMode) {
    const win = windowAround(state, newBlock)
    return { enabled: true, block: newBlock, window: win, decorations: buildDimSet(state, newBlock, win) }
  }
  return { enabled: true, block: newBlock, window: null, decorations: buildDimSet(state, newBlock, null) }
}

export const focusField = StateField.define<FocusState>({
  create: (state) => {
    if (!state.facet(initialFacet)) return OFF
    // 出生即开（M1-174）：create 期语法树已经可读（短稿全量、长稿前缀），在这一拍
    // 直接兑现装饰——与「出生后补一次 setFocusMode 派发」看到的是同一棵树，故最终
    // 行集合不变，只是少一拍默认值中间态。
    const counters = state.facet(countersFacet)
    if (counters) counters.full += 1
    const block = blockRangeAt(state, state.selection.main.head)
    const win = state.doc.lines > FOCUS_FULL_MODE_MAX_LINES ? windowAround(state, block) : null
    return { enabled: true, block, window: win, decorations: buildDimSet(state, block, win) }
  },
  update,
  provide: (f) => EditorView.decorations.from(f, (s) => s.decorations),
})

// 附加条件①：淡化纯 CSS。opacity 用相对量，深浅主题共用；变量可被主题覆盖。
const focusTheme = EditorView.theme({
  '.cm-line.md-focus-dim': {
    opacity: 'var(--md-focus-dim-opacity, 0.4)',
  },
})

export function focusMode(options: FocusModeOptions = {}): Extension {
  return [
    options.counters ? countersFacet.of(options.counters) : [],
    options.initial === true ? initialFacet.of(true) : [],
    focusField,
    focusTheme,
  ]
}
