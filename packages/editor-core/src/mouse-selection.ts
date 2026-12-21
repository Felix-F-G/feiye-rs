/**
 * M1-27 缺陷②：表格 cell 的鼠标选区（ADR-0013 决议 4「接管面」窄口径）。
 *
 * 背景：渲染态表格是块级 widget，内建 `MouseSelection` 用 `posAtCoords`/`posAndSideAtCoords`
 * 定位，而 widget 上的坐标只落到块边界——不接管就只能选中整块，cell 级的选择语义全丢。
 * 本模块用 `EditorView.mouseSelectionStyle` facet 接管**仅**「起手目标落在渲染态表格 cell
 * 内」的手势：cell 区间取 `parseTableSource` 修剪后的 span（与 `find.ts` 的 `tableCellSpans`
 * 同一份映射，不另写一份），其余一律返回 null 交回内建。
 *
 * 口径（M1-259 B① 起、#W338 改判收口）：
 * - cell 范围内（含编辑面四周留白环）任何击数（1/2/3）、任何修饰键，统一置／保
 *   「格内编辑态」——doc 选区只出单击语义（光标落 cell 源码 span 起点），双击选
 *   词、三击全格等精确选区交给编辑面 textarea 原生完成（表格永不翻源码）；
 * - 拖选起手在 cell 内时照旧扩选，收口退编辑态（selection 语义回源码面）；
 * - 右键不参与选区（`button !== 0` 直接放弃接管）——右键是查菜单，不是定位。
 *
 * 已知限制（ADR 决议 4 方向性条款，2026-11-15 Chief）：文本起手拖进表格时本 facet 不接管
 * （起手不在 cell 内），内建收口按坐标落**表格块边界**，不要求落进 cell——与图片/公式块
 * 同款限制，改进候选另立票，不进 0.5.2 门。
 */
import {
  EditorSelection,
  type Extension,
  type SelectionRange,
} from '@codemirror/state'
import { EditorView, type MouseSelectionStyle, type ViewUpdate } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import { parseDocument } from './scan'
import { tableBlockAt } from './context-menu'
import { tableCellSpans, type TableCellSpan } from './find'
import {
  CELL_EDIT_KEEP_ATTR,
  clearTableCellEdit,
  commitTableCellEdit,
  enterTableCellEdit,
  focusTableCellEditor,
  resolveTableEditField,
  TABLE_CELL_EDITOR_CLASS,
} from './table-edit'

/** 渲染层表格网格的唯一类名（与 widgets `render/table.ts` 同源；外来 html widget 的 `<td>` 不算）。 */
const TABLE_GRID_SELECTOR = 'table.md-table__grid'
const CELL_SELECTOR = 'td, th'

/** 手势中的一个落点：cell 目标带内容区间，非 cell 目标只带内建坐标落点。 */
interface Point {
  readonly pos: number
  readonly span: TableCellSpan | null
  readonly assoc: number
}

/** mousedown 起手捕获：一次解析定出「grid 中第 k 个 cell ↔ 源码 span」的映射，拖选期间复用。 */
interface TableCapture {
  readonly grid: Element
  readonly block: BlockInfo
  readonly spans: readonly TableCellSpan[]
  readonly start: Point
}

function cellUnder(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const cell = target.closest(CELL_SELECTOR)
  if (!(cell instanceof HTMLElement)) return null
  return cell.closest(TABLE_GRID_SELECTOR) ? cell : null
}

function cellIndexOf(grid: Element, cell: Element): number {
  return Array.from(grid.querySelectorAll(CELL_SELECTOR)).indexOf(cell)
}

/** 事件坐标 → 源码 pos。`posAtCoords` 先算；widget 上取不到时退回带侧的落点。 */
function coordPos(view: EditorView, event: MouseEvent): number | null {
  const coords = { x: event.clientX, y: event.clientY }
  const direct = view.posAtCoords(coords, false)
  if (direct != null) return direct
  return view.posAndSideAtCoords(coords, false)?.pos ?? null
}

/**
 * DOM 权威落点（M1-259 真机漏网修复）：widget 内容上 `posAtCoords` 不可信——真浏览器
 * 对块级 widget DOM 落块外/邻线、无布局环境恒 0，两端都错过块区间（`spansAt` 落空 →
 * capture null → 内建兜底 → 表格翻 active 露源码）。改从 cell 反解：`posAtDOM` 沿
 * CM6 tile 树（`setDOM` 把 tile 挂 `dom.cmTile`）找到 widget tile，其 `posAtStart`
 * 即装饰区间起点（= 块 from），零几何、双端同值（jsdom 探针 2026-12-01 实证：
 * `posAtDOM(td,0)`=10=块 from）。节点不在编辑器内容时 CM6 会抛，吞掉回 null 让位
 * `coordPos` 兜底。
 */
function cellPos(view: EditorView, cell: HTMLElement): number | null {
  try {
    return view.posAtDOM(cell, 0)
  } catch {
    return null
  }
}

/** pos 所在表格块与 cell span 表（文档序：表头在前，分隔行不占位）。 */
function spansAt(view: EditorView, pos: number): { block: BlockInfo; spans: readonly TableCellSpan[] } | null {
  const { blocks } = parseDocument(view.state.doc.toString())
  const block: BlockInfo | null = tableBlockAt(blocks, pos)
  if (!block) return null
  const spans = tableCellSpans(view.state.doc.sliceString(block.from, block.to), block.from)
  return spans.length > 0 ? { block, spans } : null
}

function captureTable(view: EditorView, event: MouseEvent): TableCapture | null {
  const cell = cellUnder(event.target)
  if (!cell) return null
  const grid = cell.closest(TABLE_GRID_SELECTOR)
  if (!grid) return null
  const index = cellIndexOf(grid, cell)
  if (index < 0) return null
  // M1-259 真机漏网：落点改 DOM 权威反解主路，`coordPos` 只兜底（posAtDOM 抛或 null）。
  // #W338 中间层：编辑面（textarea）插在 tile DOM 里、非 CM6 视图节点，含它的 cell
  // 上 posAtDOM 反解不可靠（真机 J/M 组）——编辑格的块区间 StateField 里有权威值，
  // 同格点击必命中此层，不猜几何。
  const editingRef = view.state.field(resolveTableEditField(view.state), false)
  let at = cellPos(view, cell)
  if (at == null && editingRef) {
    const rc = cellRowCol(grid, cell)
    if (rc && rc.row === editingRef.row && rc.col === editingRef.col) at = editingRef.from
  }
  at ??= coordPos(view, event)
  if (at == null) return null
  const table = spansAt(view, at)
  const span = table?.spans[index] ?? null
  if (!table || !span) return null
  return { grid, block: table.block, spans: table.spans, start: { pos: span.from, span, assoc: 1 } }
}

/**
 * 渲染层行列（M1-259 B①）：tr 文档序（分隔行不渲染，天然跳过）= `row`（0=表头）、
 * 本 tr 内 td 序 = `col`。**不走 flat cell 映射**——渲染层每行 td 数恒等于列数
 * （缺列补空 td），而 GFM 行短时 flat 序会错位；DOM 结构序与编辑态/写回的行列
 * 语义（`TableCellEditRef`）直接对齐。
 */
function cellRowCol(grid: Element, cell: Element): { row: number; col: number } | null {
  const tr = cell.parentElement
  if (!tr) return null
  const row = Array.from(grid.querySelectorAll('tr')).indexOf(tr as HTMLTableRowElement)
  const col = Array.from(tr.children).indexOf(cell)
  return row < 0 || col < 0 ? null : { row, col }
}

/** 单击确认的位移容忍（px）：以内算单击（进格内编辑态），超出算拖选。 */
const CLICK_SLOP_PX = 3

/**
 * #W769：在役的手势收口钩子（同一时刻至多一枚手势，挂在 document 捕获阶段）。
 *
 * 正常情况下钩子在自己那枚 mouseup 里自摘；但「按下后到窗口外松开」这类边界下
 * document 收不到 up，会残留到下一枚手势。新手势开始前先把旧的摘掉，保证钩子
 * 永远只作用于创建它的那枚手势——残留钩子会拿进格坐标判 `moved=true`，把格内
 * 编辑态误清（真机「点命令栏格式，光标跳出表格」的根因链尾）。
 */
let pendingMouseUp: ((event: MouseEvent) => void) | null = null

/**
 * cell 内 doc 选区恒单击语义（#W338）：光标落 cell 源码 span 起点。双击选词、
 * 三击全格等「精确选区」不再落 doc 源码面（M1-27 三档口径废除——表格永不给用户
 * 看源码），由编辑面 textarea 原生完成。
 */
function cellRange(span: TableCellSpan): SelectionRange {
  return EditorSelection.cursor(span.from)
}

/** 非 cell 落点按内建坐标落光标（拖选越过表格时用；起手一定在 cell 内，故不覆盖内建细节）。 */
function coordRange(point: Point): SelectionRange {
  return EditorSelection.cursor(point.pos, point.assoc)
}

function styleFor(view: EditorView, capture: TableCapture): MouseSelectionStyle {
  let startSel: EditorSelection = view.state.selection
  let start: Point = capture.start
  // 文档变更后源码↔cell 索引作废：置 null 让后续落点退回内建坐标，不猜映射。
  let spans: readonly TableCellSpan[] | null = capture.spans

  function pointOf(event: MouseEvent): Point {
    const cell = cellUnder(event.target)
    if (cell && spans && cell.closest(TABLE_GRID_SELECTOR) === capture.grid) {
      const span = spans[cellIndexOf(capture.grid, cell)] ?? null
      if (span) return { pos: span.from, span, assoc: 1 }
    }
    const coords = { x: event.clientX, y: event.clientY }
    const side = view.posAndSideAtCoords(coords, false)
    const pos = side?.pos ?? view.posAtCoords(coords, false) ?? start.pos
    return { pos, span: null, assoc: side && side.assoc < 0 ? -1 : 1 }
  }

  function rangeOf(point: Point): SelectionRange {
    return point.span ? cellRange(point.span) : coordRange(point)
  }

  return {
    get(event, extend, multiple) {
      const cur = pointOf(event)
      let range = rangeOf(cur)
      // 拖选：起点与当前点不同且非 extend 时，取两端并集并保持方向（镜像内建 basicMouseSelection）。
      if (start.pos !== cur.pos && !extend) {
        const startRange = rangeOf(start)
        const from = Math.min(startRange.from, range.from)
        const to = Math.max(startRange.to, range.to)
        range =
          from < range.from
            ? EditorSelection.range(from, to, range.assoc)
            : EditorSelection.range(to, from, range.assoc)
      }
      if (extend) return startSel.replaceRange(startSel.main.extend(range.from, range.to, range.assoc))
      // ctrl/⌘ 加选：加进整格内容区间（加选的对象是 cell，不是格内一个点）。
      if (multiple) {
        return startSel.addRange(cur.span ? EditorSelection.range(cur.span.from, cur.span.to) : range)
      }
      return EditorSelection.create([range])
    },
    update(update: ViewUpdate) {
      if (!update.docChanged) return
      startSel = startSel.map(update.changes)
      start = {
        pos: update.changes.mapPos(start.pos),
        span: start.span
          ? {
              from: update.changes.mapPos(start.span.from),
              to: update.changes.mapPos(start.span.to),
            }
          : null,
        assoc: start.assoc,
      }
      spans = null
    },
  }
}

/**
 * 表格 cell 鼠标选区扩展（ADR-0013 决议 4；M1-259 B① 改判单击语义）。
 *
 * 单击渲染态 cell：不再落 doc 光标进 cell 源码 span（旧行为让表格块变活动、整块
 * 露竖线源码），改为进入**格内编辑态**（`table-edit.ts`：StateField + 目标格编辑
 * 面，doc 不动 → tile 不重建）。行列从 DOM 结构取（`cellRowCol`），块区间从本次
 * 解析的 block 取——编辑面与写回吃同一份坐标。
 *
 * 双击 / 三击 / 修饰键手势保留源码选区语义（M1-27 原口径）；编辑态存在时这些手势
 * 先退态——选区要落在源码上，编辑面叠着反而挡。编辑面内的 mousedown 不接管
 * （textarea 自己处理选择与光标）。
 */
export function tableMouseSelection(): Extension {
  return EditorView.mouseSelectionStyle.of((view, startEvent) => {
    if (view.composing) return null
    // 右键（button 2）不是选区手势：直接放弃接管，光标不动（ADR 决议 4 右键条款）。
    if (startEvent.button !== 0) return null
    const onCellEditor = (startEvent.target as Element | null)?.closest?.('[data-md-cell-editor]')
    // 编辑面（textarea）内一切手势交还原生：单击置光标、双击选词、三击全选段。
    // M1-27 旧口径「编辑面内多击退编辑态走源码选区」废除（#W338）——表格永不给
    // 用户看源码；选词在编辑面内由 textarea 原生完成，不许退到源码面。
    if (onCellEditor) return null
    let capture = captureTable(view, startEvent)
    if (!capture) return null
    {
      // cell 范围内（含编辑面四周留白环）任何击数（1/2/3）、任何修饰键，统一置／
      // 保编辑态（#W338：多击与修饰键的「源码精确选区」语义废除，与「表格永不露
      // 源码」冲突）。down 链内区分不了「进格」与「拖选起手」，但 up 确认不可行
      // ——探针实证（2026-11-30）：down 链内内建 select(event) 落光标使表格翻
      // active、tile 同步摘除换源码，up 派发到已脱离文档的旧 td，冒泡断在 tile
      // 层，document 收不到。正解：down 即置编辑态（装饰层编辑态分支优先于
      // isActive，tile 保住不摘）；styleFor 照旧返回，拖选扩选照旧（M1-27 回归①）；
      // up 只负责「拖了就退编辑态」。
      const cell = cellUnder(startEvent.target)
      const rc = cell ? cellRowCol(capture.grid, cell) : undefined
      if (rc) {
        const editing = view.state.field(resolveTableEditField(view.state), false)
        // 同格再点（含留白环、多击）：保态零重建——不写回不清态，tile 不摘、
        // textarea 引用不变（#W338 M 组：同格点击走「commit 清态重建再重进」会
        // 闪源码面）；改值的写回只发生在换格与 tile 外收尾。
        const sameCell = editing != null && editing.row === rc.row && editing.col === rc.col
        if (editing && !sameCell) {
          // 换格写回（M1-259 B④）：编辑态存在时旧格先写回退态，再进新格。capture
          // 是写回前算的块区间，写回的 delta 修 to（from 在块头不受影响）。CM6
          // handler 域内嵌套 dispatch、物化统一在链尾，事件 target 全程有效；块外
          // 收尾不走这里（table-edit.ts 的 tile 外守卫，capture 阶段同步写回）。
          const old = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
          if (old instanceof HTMLTextAreaElement) {
            const delta = commitTableCellEdit(view, old.value, false)
            if (delta) {
              capture = {
                ...capture,
                block: { ...capture.block, to: capture.block.to + delta },
              }
            }
          }
        }
        if (!sameCell) {
          enterTableCellEdit(view, { from: capture.block.from, to: capture.block.to, row: rc.row, col: rc.col })
        }
        // 焦点交接不在 down 链调：CM6 对 contentDOM handler 内的 dispatch 延迟 DOM
        // 物化（state 立即生效、tile 在事件链后才插入），此刻编辑面还查不到——探针
        // 实证 2026-11-30（ED-STATE null）。focus 挪到 up 的 confirmClick 补。
      }
      const down = { x: startEvent.clientX, y: startEvent.clientY }
      const confirmClick = (event: MouseEvent): void => {
        document.removeEventListener('mouseup', confirmClick, true)
        if (pendingMouseUp === confirmClick) pendingMouseUp = null
        if (event.button !== 0) return
        if (!view.dom.isConnected) return
        // #W769：up 落在格内编辑面上 = 编辑面自己的手势（进格那一下 tile 重物化、
        // textarea 正好盖在光标下，就是这形状）。焦点与选区归 textarea 原生，本钩子
        // 只负责自摘——绝不能走下面的 focusTableCellEditor（它的 select() 会把用户
        // 的原生选区改成全选）。改前这枚 up 被 swallow 挡在冒泡外，本来也跑不到这里。
        if ((event.target as Element | null)?.closest?.('[data-md-cell-editor]') != null) return
        // #W764 的「应用外框不算离开格子」在 up 侧同样成立：命令栏触发钮／面板都带
        // `CELL_EDIT_KEEP_ATTR`。万一仍有残留钩子（窗口外松开等边界），吃到落在标记内
        // 的 up 也不许清态——这是老契约的延伸，不是新名单。
        if (
          (event.target as Element | null)?.closest?.(`[${CELL_EDIT_KEEP_ATTR}]`) != null
        ) {
          return
        }
        const moved =
          Math.abs(event.clientX - down.x) > CLICK_SLOP_PX ||
          Math.abs(event.clientY - down.y) > CLICK_SLOP_PX
        if (!moved) {
          // 单击确认：down 已置态，此刻（document 层、非 CM6 handler 域）编辑面已
          // 物化连接，focus 同步生效（探针实证 2026-11-30）。
          focusTableCellEditor(view)
          return
        }
        const editing = view.state.field(resolveTableEditField(view.state), false)
        if (editing) {
          // #W339：格内任何手势不退态——拖选收口只对 tile 外的 up 生效。格内
          // 拖选的选区即使落进表块源码，编辑态装饰分支优先于 isActive，tile 保
          // 住不露源码；退态反而制造「field null＋选区在块内」的露源码窗口。
          // 真机探针实证 2026-12-01：同格 up 被收口分支误清编辑态 → tile 摘。
          const upInTile =
            (event.target as Element | null)?.closest?.('table.md-table__grid') != null
          if (upInTile) {
            focusTableCellEditor(view)
          } else {
            clearTableCellEdit(view) // 拖选收口：selection 语义回源码面
          }
        }
      }
      // #W769（P0）：挂**捕获阶段**。进格那一下 tile 重物化、textarea 正好盖在光标
      // 下，这枚手势的 mouseup 打在 textarea 上并被 `swallow` stopPropagation；冒泡
      // 阶段收不到 up ⇒ 钩子残留，下一枚 mouseup（点命令栏）被它判成 tile 外拖选、
      // 清掉格态——真机「光标跳出表格」。捕获阶段先于目标节点的 stopPropagation
      // 执行，钩子必能自摘；摘除必须带同一 capture 标志（漏了等于没摘）。
      // 新手势开始前先摘旧钩子：窗口外松开等 document 收不到 up 的边界不留残留。
      if (pendingMouseUp) document.removeEventListener('mouseup', pendingMouseUp, true)
      pendingMouseUp = confirmClick
      document.addEventListener('mouseup', confirmClick, true)
      return styleFor(view, capture)
    }
  })
}
