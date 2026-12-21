import { StateEffect, StateField, type Extension } from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import {
  collectSearchTargets,
  compileMatcher,
  parseDocument as remarkParseDocument,
  parseTableSource,
  searchTargets,
  type SearchTarget,
} from '@md-studio/markdown-core'
import { type EditorMode, blockIsActive } from './decorations'
import { resolveKey } from './keymap'
import { parseDocument as scanParse } from './scan'

/**
 * 面板查找/替换（M1-3）。与 markdown-core `searchTargets` 的分层：
 *
 * - **活动块**（与选区相交，`blockIsActive` 判定）＝源码直搜：命中可替换（identity 映射）。
 * - **非活动块**：模型命中走 markdown-core（remark 语义，取渲染文本内层）；块级 widget
 *   已挂载的块（表格/数学块/mermaid/HTML）改走 widget DOM 命中——渲染文本才是真相，且
 *   避免「模型 + DOM」双计；widget 未挂载（视口外）时模型命中兜底计数（高亮元素缺失＝
 *   视口外让步）。
 * - **行内 widget**（KaTeX）：模型 text 本就剔除公式段（lossy），DOM 命中与非公式模型
 *   命中天然互补，不双计。
 *
 * 命中元素统一 `.md-find-hit`，当前命中追加 `.md-find-current`；面板打开期间
 * `.md-find-hit` 元素数恒等于计数分母（e2e 契约⑤，视口外让步除外）。
 */

export type FindPanelMode = 'find' | 'replace'

export interface FindOptionsState {
  readonly regex: boolean
  readonly word: boolean
  readonly caseSensitive: boolean
}

export interface FindSnapshot {
  readonly open: boolean
  readonly mode: FindPanelMode
  readonly query: string
  readonly opts: FindOptionsState
  /** 命中总数（含视口外让步的兜底计数） */
  readonly total: number
  /** 当前命中下标（0 基；-1 = 无命中） */
  readonly current: number
  /** 正则模式下查询串非法 */
  readonly invalid: boolean
}

interface FindState {
  readonly open: boolean
  readonly mode: FindPanelMode
  readonly query: string
  readonly opts: FindOptionsState
  readonly current: number
}

const closedState: FindState = {
  open: false,
  mode: 'find',
  query: '',
  opts: { regex: false, word: false, caseSensitive: false },
  current: -1,
}

interface FindPatch {
  open?: boolean
  mode?: FindPanelMode
  query?: string
  opts?: Partial<FindOptionsState>
  current?: number
}

const setFindEffect = StateEffect.define<FindPatch>()

const findField = StateField.define<FindState>({
  create: () => closedState,
  update(state, tr) {
    let next = state
    for (const e of tr.effects) {
      if (e.is(setFindEffect)) {
        next = {
          open: e.value.open ?? next.open,
          mode: e.value.mode ?? next.mode,
          query: e.value.query ?? next.query,
          opts: { ...next.opts, ...e.value.opts },
          current: e.value.current ?? next.current,
        }
      }
    }
    return next
  },
})

interface FindHit {
  /** 源码区间；DOM-only 命中（无源码映射）为 -1。 */
  from: number
  to: number
  replaceable: boolean
  /** 命中元素：DOM 命中＝wrap 出的 span；mark 命中＝装饰元素（装饰晚一帧时可能为 null）。 */
  el: HTMLElement | null
}

/** 每个编辑器实例一份命中簿；命令层与快照都读这里（updateListener 每帧刷新）。 */
interface FindRuntime {
  hits: FindHit[]
  total: number
  invalid: boolean
  /** 本帧 wrap 出的 span，下帧 unwrap（不重建 widget）。 */
  spans: HTMLSpanElement[]
}

const runtimeMap = new WeakMap<EditorView, FindRuntime>()

function runtimeOf(view: EditorView): FindRuntime | undefined {
  return runtimeMap.get(view)
}

/** 模块级 remark 解析记忆：同一 doc 串只解析一次（字符串值比较）。 */
let memoDoc = ''
let memoTargets: readonly SearchTarget[] = []

function targetsFor(doc: string): readonly SearchTarget[] {
  if (doc !== memoDoc) {
    memoTargets = collectSearchTargets(doc, remarkParseDocument(doc))
    memoDoc = doc
  }
  return memoTargets
}

/** 活动块 → 源码直搜伪 target（segment 铺满切片，映射 identity，可替换）。 */
function sourceTargetFor(block: BlockInfo, doc: string): SearchTarget {
  const text = doc.slice(block.from, block.to)
  return {
    kind: 'inline',
    block,
    text,
    segments: [{ rFrom: 0, rTo: text.length, sFrom: block.from, sTo: block.to }],
    lossy: false,
  }
}

const FIND_SKIP = '.katex-mathml, script, style, [data-md-find-skip]'

/** 有序块列中 pos 所属块（pos==to 归本块；块间空隙归前块，防御 posAtDOM 精度）。 */
function blockForPos(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let lo = 0
  let hi = blocks.length - 1
  let best: BlockInfo | null = null
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const b = blocks[mid]!
    if (b.from <= pos) {
      best = b
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return best
}

function posAtWidget(view: EditorView, el: Element): number {
  try {
    return view.posAtDOM(el)
  } catch {
    return -1
  }
}

/** 当前挂载且非活动的块级 widget 集合（按 block.from）。 */
function mountedBlocks(view: EditorView, blocks: readonly BlockInfo[]): Set<number> {
  const mounted = new Set<number>()
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>('[data-md-widget]')) {
    if (!el.hasAttribute('data-md-widget-block')) continue
    const pos = posAtWidget(view, el)
    if (pos < 0) continue
    const block = blockForPos(blocks, pos)
    if (block && !blockIsActive(block, view.state.selection.ranges)) mounted.add(block.from)
  }
  return mounted
}

/**
 * 模型命中：活动块源码直搜 + 未挂载块的 markdown-core 命中。
 * 挂载判定与活动判定都按「本帧」传入。
 */
function computeModel(
  view: EditorView,
  st: FindState,
  blocks: readonly BlockInfo[],
  mounted: ReadonlySet<number>,
): { hits: Array<{ from: number; to: number; replaceable: boolean }>; invalid: boolean } {
  const docStr = view.state.doc.toString()
  const matcher = compileMatcher(st.query, st.opts)
  if (!matcher) return { hits: [], invalid: true }
  const active = blocks.filter((b) => blockIsActive(b, view.state.selection.ranges))
  const pseudo = active.map((b) => sourceTargetFor(b, docStr))
  const modelTargets = targetsFor(docStr).filter(
    (t) =>
      t.kind !== 'dom-only' &&
      t.block != null &&
      !mounted.has(t.block.from) &&
      // 相交即排除：块树两块要么分离要么包含，活动块与 target 块相交
      // ⇒ 活动块包含 target 块 ⇒ 伪源码直搜已覆盖其全部内容。原「from
      // 相等」判定在缩进代码块上失效（lezer from = 首个内容字符、remark
      // from = 行首含缩进，M1-11 起模型目标含缩进块）→ 直搜与模型命中双计。
      !active.some((a) => a.from <= t.block!.to && t.block!.from <= a.to),
  )
  const result = searchTargets([...pseudo, ...modelTargets], st.query, st.opts)
  return {
    hits: result.hits.map((h) => ({
      from: h.sourceFrom,
      to: h.sourceTo,
      replaceable: h.sourceFrom >= 0,
    })),
    invalid: result.invalid,
  }
}

/** mark 命中的元素（装饰刚画完才找得到；找不到返回 null，下帧补）。 */
function markEl(view: EditorView, from: number): HTMLElement | null {
  try {
    const at = view.domAtPos(from)
    const el = at.node instanceof Element ? at.node : at.node.parentElement
    return el?.closest('.md-find-hit') ?? null
  } catch {
    return null
  }
}

interface DomText {
  nodes: Text[]
  starts: number[]
  text: string
}

/** 收集 root 下可搜文本节点（跳过 KaTeX mathml 副本等），拼出全文。 */
function collectDomText(root: Element): DomText {
  const nodes: Text[] = []
  const starts: number[] = []
  let text = ''
  const walker = document.createTreeWalker(root, 4 /* SHOW_TEXT */, {
    acceptNode(node: Text) {
      return node.parentElement?.closest(FIND_SKIP) ? 2 /* FILTER_REJECT */ : 1 /* FILTER_ACCEPT */
    },
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text
    starts.push(text.length)
    text += t.data
    nodes.push(t)
  }
  return { nodes, starts, text }
}

interface DomMatch {
  start: number
  end: number
  text: string
}

/** 快照全文上收集全部匹配（升序、互不重叠——regex exec 语义保证）。 */
function collectMatches(dom: DomText, matcher: RegExp): DomMatch[] {
  matcher.lastIndex = 0
  const matches: DomMatch[] = []
  for (let m = matcher.exec(dom.text); m; m = matcher.exec(dom.text)) {
    if (m[0].length === 0) {
      matcher.lastIndex += 1 // 空匹配防死循环
      continue
    }
    matches.push({ start: m.index, end: m.index + m[0].length, text: m[0] })
  }
  return matches
}

/**
 * 把快照区间 [i,j) 包成 `.md-find-hit` span（跨 text node）。
 * 批量包装必须**倒序**调用（后面的匹配先包）：后包者只 split 前缀节点尾部，
 * 先包（更靠前）匹配的节点引用与偏移不被破坏——本函数只用最初快照的 node 列表。
 */
function wrapOffset(dom: DomText, i: number, j: number): HTMLSpanElement | null {
  const involved: Array<{ node: Text; from: number; to: number }> = []
  for (let idx = 0; idx < dom.nodes.length; idx += 1) {
    const node = dom.nodes[idx]!
    const start = dom.starts[idx]!
    const end = start + node.length
    if (end <= i || start >= j) continue
    involved.push({ node, from: Math.max(i, start) - start, to: Math.min(j, end) - start })
  }
  if (involved.length === 0) return null
  const span = document.createElement('span')
  span.className = 'md-find-hit'
  const parts: Text[] = []
  for (const seg of involved) {
    let piece = seg.node
    if (seg.to < piece.length) piece.splitText(seg.to) // 掐掉尾部，piece 保留 [0..to)
    if (seg.from > 0) piece = piece.splitText(seg.from) // piece = [from..to)
    parts.push(piece)
  }
  const anchor = parts[0]!
  for (let k = 1; k < parts.length; k += 1) span.appendChild(parts[k]!) // 中段/尾段移进 span
  anchor.replaceWith(span) // span 落在 anchor 原位
  span.appendChild(anchor)
  return span
}

/** 大小写折叠定位：第 occurrence（0 基）次出现处；找不到 -1。 */
function indexOfFold(haystack: string, needle: string, occurrence: number): number {
  const h = haystack.toLowerCase()
  const n = needle.toLowerCase()
  let at = 0
  for (let k = 0; ; k += 1) {
    at = h.indexOf(n, at)
    if (at < 0) return -1
    if (k === occurrence) return at
    at += Math.max(n.length, 1)
  }
}

interface TableDomHit extends FindHit {
  cellIndex: number
}

/** widget 根内通用 DOM 命中：一次收集、倒序 wrap span，无源码映射（不可替换）。 */
function genericDomHits(root: Element, matcher: RegExp): FindHit[] {
  const dom = collectDomText(root)
  const matches = collectMatches(dom, matcher)
  const hits: FindHit[] = []
  for (let k = matches.length - 1; k >= 0; k -= 1) {
    const m = matches[k]!
    const el = wrapOffset(dom, m.start, m.end)
    hits.unshift({ from: -1, to: -1, replaceable: false, el })
  }
  return hits
}

/** 表格 cell 源码区间（绝对坐标，原文含两侧空白——修剪在消费侧）。 */
export interface TableCellSpan {
  readonly from: number
  readonly to: number
}

/**
 * 第 k 个 td/th ↔ `parseTableSource` 第 k 个非分隔 cell 的源码区间（绝对坐标）。
 * k↔cell 口径的唯一实现（M1-27 / ADR-0013 决议 4）：本文件的命中定位与
 * mouse-selection.ts 的选区映射都吃这一份，不许各写一份。
 */
export function tableCellSpans(source: string, blockFrom: number): TableCellSpan[] {
  const parsed = parseTableSource(source)
  if (!parsed) return []
  return parsed.rows
    .flatMap((row, i) => (i === parsed.delimiterIndex ? [] : [row.cells]))
    .flat()
    .map((cell) => ({ from: blockFrom + cell.from, to: blockFrom + cell.to }))
}

/**
 * 表格 widget 命中：第 k 个 td/th ↔ `parseTableSource` 第 k 个非分隔 cell 的源码映射。
 * 命中文本在 cell 原文按出现序定位（大小写折叠）；定位不到（转义差异）保留计数、标不可替换。
 */
function tableDomHits(view: EditorView, el: Element, block: BlockInfo, matcher: RegExp): TableDomHit[] {
  const source = view.state.doc.sliceString(block.from, block.to)
  const cells = el.querySelectorAll('td,th')
  const spans = cells.length === 0 ? [] : tableCellSpans(source, block.from)
  if (spans.length === 0) {
    return genericDomHits(el, matcher).map((h) => ({ ...h, cellIndex: -1 }))
  }
  const hits: TableDomHit[] = []
  cells.forEach((cell, k) => {
    const cellSpan = spans[k]
    const raw = cellSpan ? view.state.doc.sliceString(cellSpan.from, cellSpan.to) : null
    const dom = collectDomText(cell)
    const matches = collectMatches(dom, matcher)
    let occurrence = 0
    for (let m = matches.length - 1; m >= 0; m -= 1) {
      const match = matches[m]!
      const wrapped = wrapOffset(dom, match.start, match.end)
      if (!wrapped) continue
      let from = -1
      if (raw && cellSpan) {
        const at = indexOfFold(raw, match.text, occurrence)
        if (at >= 0) from = cellSpan.from + at
      }
      occurrence += 1
      hits.unshift({
        from,
        to: from >= 0 ? from + match.text.length : -1,
        replaceable: from >= 0,
        el: wrapped,
        cellIndex: k,
      })
    }
  })
  return hits
}

class FindPlugin {
  decorations: DecorationSet = Decoration.none

  constructor(view: EditorView) {
    this.decorations = this.compute(view)
  }

  update(update: ViewUpdate) {
    this.decorations = this.compute(update.view)
  }

  /** mark 装饰只盖模型命中（活动块源码 + 未挂载块渲染文本）；DOM 命中由 updateListener wrap。 */
  compute(view: EditorView): DecorationSet {
    const st = view.state.field(findField, false)
    if (!st?.open || st.query === '') return Decoration.none
    const blocks = scanParse(view.state.doc.toString()).blocks
    const mounted = mountedBlocks(view, blocks)
    const { hits, invalid } = computeModel(view, st, blocks, mounted)
    if (invalid || hits.length === 0) return Decoration.none
    return Decoration.set(
      hits.map((h) => Decoration.mark({ class: 'md-find-hit' }).range(h.from, h.to)),
      true,
    )
  }
}

const findPlugin = ViewPlugin.fromClass(FindPlugin, {
  decorations: (v) => v.decorations,
})

/** 每帧刷新命中簿：unwrap 旧 span → DOM 命中 → 模型命中 → 合并 → current 类。 */
function onFrame(view: EditorView): void {
  const runtime = runtimeOf(view)
  if (!runtime) return
  for (const span of runtime.spans) {
    if (!span.isConnected) continue
    const parent = span.parentNode
    if (!parent) continue
    while (span.firstChild) parent.insertBefore(span.firstChild, span)
    span.remove()
    parent.normalize()
  }
  runtime.spans = []
  const st = view.state.field(findField, false)
  if (!st?.open || st.query === '') {
    runtime.hits = []
    runtime.total = 0
    runtime.invalid = false
    applyCurrentClass(view)
    return
  }
  const matcher = compileMatcher(st.query, st.opts)
  if (!matcher) {
    runtime.hits = []
    runtime.total = 0
    runtime.invalid = true
    applyCurrentClass(view)
    return
  }
  const docStr = view.state.doc.toString()
  const { blocks } = scanParse(docStr)
  const selection = view.state.selection.ranges
  const domHits: Array<FindHit | TableDomHit> = []
  const mounted = new Set<number>()
  for (const el of view.contentDOM.querySelectorAll<HTMLElement>('[data-md-widget]')) {
    const isBlock = el.hasAttribute('data-md-widget-block')
    const pos = posAtWidget(view, el)
    const block = pos >= 0 ? blockForPos(blocks, pos) : null
    if (!block || blockIsActive(block, selection)) continue
    if (isBlock) {
      mounted.add(block.from)
      const kind = el.getAttribute('data-md-widget') ?? ''
      domHits.push(...(kind === 'table' ? tableDomHits(view, el, block, matcher) : genericDomHits(el, matcher)))
    } else {
      domHits.push(...genericDomHits(el, matcher))
    }
  }
  for (const h of domHits) {
    if (h.el) runtime.spans.push(h.el)
  }
  const model = computeModel(view, st, blocks, mounted)
  const merged: FindHit[] = [
    ...domHits,
    ...model.hits.map((h) => ({
      from: h.from,
      to: h.to,
      replaceable: h.replaceable,
      el: h.from >= 0 ? markEl(view, h.from) : null,
    })),
  ]
  merged.sort((a, b) => {
    const fa = a.from >= 0 ? a.from : Number.MAX_SAFE_INTEGER
    const fb = b.from >= 0 ? b.from : Number.MAX_SAFE_INTEGER
    return fa - fb
  })
  runtime.hits = merged
  runtime.total = merged.length
  runtime.invalid = model.invalid
  applyCurrentClass(view)
}

/** current 类 DOM 即时纠偏：装饰层不背 current（避免与 DOM 命中合并序错位）。 */
function applyCurrentClass(view: EditorView): void {
  const runtime = runtimeOf(view)
  const st = view.state.field(findField, false)
  if (!runtime || !st?.open) return
  for (const el of view.contentDOM.querySelectorAll('.md-find-hit.md-find-current')) {
    el.classList.remove('md-find-current')
  }
  const total = runtime.total
  const current = total > 0 ? Math.min(Math.max(st.current, 0), total - 1) : -1
  if (current >= 0) runtime.hits[current]?.el?.classList.add('md-find-current')
}

/**
 * 面板键位两列（m1-295）：win 列＝原 `Mod-f`／`Mod-h` 的 Windows 实值（Windows 上
 * `Mod` 就是 Ctrl，逐字等价），mac 列照 Typora 官方 macOS 表：Find `Cmd+F`、
 * **Replace `Cmd+H`**（scope §5.4-5：代价是 mac 首版没有「Cmd+H 隐藏应用」，
 * 主进程 `hide` role 那一半归 m1-296，两处不许都挂）。
 */
const FIND_KEYS = { win: 'Ctrl-f', mac: 'Cmd-f' } as const
const REPLACE_KEYS = { win: 'Ctrl-h', mac: 'Cmd-h' } as const

/** 面板两列键位的只读读口（e2e／诊断取当前平台键位，不在测试里抄字面量）。 */
export const FIND_KEYMAP = { find: FIND_KEYS, replace: REPLACE_KEYS } as const

export function findExtension(_options: { mode?: EditorMode } = {}): Extension {
  const runtime: FindRuntime = { hits: [], total: 0, invalid: false, spans: [] }
  return [
    findField,
    findPlugin,
    EditorView.updateListener.of((u) => {
      if (!runtimeMap.has(u.view)) runtimeMap.set(u.view, runtime)
      onFrame(u.view)
    }),
    keymap.of([
      {
        key: resolveKey(FIND_KEYS),
        run: (v) => {
          openFind(v)
          return true
        },
      },
      {
        key: resolveKey(REPLACE_KEYS),
        run: (v) => {
          openFind(v, 'replace')
          return true
        },
      },
      {
        key: 'Escape',
        run: (v) => {
          const st = v.state.field(findField, false)
          if (!st?.open) return false
          closeFind(v)
          return true
        },
      },
    ]),
  ]
}

export function openFind(view: EditorView, mode: FindPanelMode = 'find'): void {
  view.dispatch({ effects: setFindEffect.of({ open: true, mode }) })
}

export function closeFind(view: EditorView): void {
  view.dispatch({ effects: setFindEffect.of({ open: false }) })
}

export function setFindQuery(view: EditorView, query: string, opts?: Partial<FindOptionsState>): void {
  view.dispatch({ effects: setFindEffect.of({ query, ...(opts ? { opts } : {}), current: 0 }) })
  revealCurrent(view)
}

export function setFindMode(view: EditorView, mode: FindPanelMode): void {
  view.dispatch({ effects: setFindEffect.of({ mode }) })
}

export function findNext(view: EditorView): void {
  goto(view, 1)
}

export function findPrev(view: EditorView): void {
  goto(view, -1)
}

function goto(view: EditorView, dir: 1 | -1): void {
  const st = view.state.field(findField, false)
  if (!st?.open) return
  const runtime = runtimeOf(view)
  const total = runtime?.total ?? 0
  if (total === 0) return
  const cur = Math.min(Math.max(st.current, 0), total - 1)
  const next = (cur + dir + total) % total
  view.dispatch({ effects: setFindEffect.of({ current: next }) })
  revealCurrent(view)
}

/**
 * 把当前命中滚入视口（滚动归属 Core facade，Lead 2026-11-14 裁定；e2e「fill 后首个命中可见」依赖此步）。
 * 边界（同裁定）：面板未开 / 非法正则 / 0 命中 / 无当前命中 → 不滚；命中已在视口内 → 不强制居中（防抖动）。
 * DOM 命中滚元素（jsdom 无布局、rect 全 0，视为不可见走居中）；模型命中按 visibleRanges 判，
 * 视口外走 EditorView.scrollIntoView（视口外的行不在 DOM，面板侧兜不了底，坐标只在这里有）。
 */
function revealCurrent(view: EditorView): void {
  const st = view.state.field(findField, false)
  if (!st?.open || st.current < 0) return
  const runtime = runtimeOf(view)
  if (!runtime || runtime.invalid || runtime.total === 0) return
  const hit = runtime.hits[st.current]
  if (!hit) return
  if (hit.el) {
    const rect = hit.el.getBoundingClientRect()
    const viewRect = view.scrollDOM.getBoundingClientRect()
    const inView = rect.height > 0 && rect.top >= viewRect.top && rect.bottom <= viewRect.bottom
    if (!inView) hit.el.scrollIntoView?.({ block: 'center' })
    return
  }
  if (hit.from >= 0 && !view.visibleRanges.some((r) => hit.from >= r.from && hit.from <= r.to)) {
    view.dispatch({ effects: EditorView.scrollIntoView(hit.from, { y: 'center' }) })
  }
}

/**
 * 单次替换：写回源码、选区塌缩到写入文本末尾。
 * undo 隔离：替换事务不带 userEvent，CM6 history 的合并规则（相邻同 userEvent 前缀）
 * 天然不合并，无需 isolateHistory——本仓 @codemirror/commands 与 state 双实例，
 * isolateHistory 产的 effect 缺 `is` 方法会在 applyTransaction 崩（M1-3 实测）。
 */
export function replaceOne(view: EditorView, replacement: string): void {
  const st = view.state.field(findField, false)
  const hit = runtimeOf(view)?.hits[Math.max(st?.current ?? 0, 0)]
  if (!st?.open || !hit?.replaceable || hit.from < 0) return
  view.dispatch({
    changes: { from: hit.from, to: hit.to, insert: replacement },
    selection: { anchor: hit.from + replacement.length },
  })
}

/** 全部替换：可替换命中一次事务倒序写回；选区经 changes 映射（区间内落末端，区间外原位）。 */
export function replaceAll(view: EditorView, replacement: string): void {
  const st = view.state.field(findField, false)
  if (!st?.open) return
  const hits = (runtimeOf(view)?.hits ?? []).filter((h) => h.replaceable && h.from >= 0 && h.to >= h.from)
  if (hits.length === 0) return
  const changes = hits.map((h) => ({ from: h.from, to: h.to, insert: replacement }))
  const dry = view.state.update({ changes })
  view.dispatch({
    changes,
    selection: { anchor: dry.changes.mapPos(view.state.selection.main.anchor, 1) },
  })
}

export function findSnapshot(view: EditorView): FindSnapshot {
  const st = view.state.field(findField, false) ?? closedState
  const runtime = runtimeOf(view)
  const total = runtime?.total ?? 0
  const current = total > 0 ? Math.min(Math.max(st.current, 0), total - 1) : -1
  return {
    open: st.open,
    mode: st.mode,
    query: st.query,
    opts: st.opts,
    total,
    current,
    invalid: runtime?.invalid ?? false,
  }
}
