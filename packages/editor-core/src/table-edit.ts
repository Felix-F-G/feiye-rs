/**
 * 表格格内就地编辑（M1-259 B 档）。
 *
 * 病灶：点表格 cell 落 doc 光标进 cell 源码 span（M1-27 单击语义）→ 表格块变
 * 「活动」→ 装饰层整块卸下 widget、竖线源码露出。填表时看到的就是这块竖线。
 *
 * 行为：单击渲染态 cell（detail=1、无修饰键）进「格内编辑态」——StateField 记
 * 目标（块区间 + 行列），整块仍以渲染 tile 呈现，目标格叠真实编辑面（textarea，
 * IME 天然）；编辑期间 doc 不变 → widget spec 不变 → tile 不重建 → 编辑面存活。
 * 收尾（回车 / 点格外的位置 / 跳格）时才把格文本写回源码（最小区间替换，一笔
 * 事务＝一笔撤销），退出编辑态恢复渲染。
 *
 * 分工：
 * - 进入判定在 `mouse-selection.ts`（mousedown 起手捕获处，cell→行列映射同源）；
 * - 编辑态消费在 `decorations.ts`（case 'table'，编辑态优先于 isActive，不露源码）；
 * - 编辑面挂载在本文件（`attachTableCellEditor`，与 image 拖角把手同型——tile
 *   DOM 的 editor-core 侧后处理）；
 * - 写回纯函数（`writeBackTableCell`）复用 markdown-core `parseTableSource`，
 *   不另写一份行列解析（find.ts `tableCellSpans` 同源）。
 *
 * 已知边界（票面记）：编辑中要跨格选词先收尾（Enter / 点外）；#W338 改判——cell
 * 范围内任何击数与修饰键的手势都置／保编辑态（含编辑面四周留白环，target=td），
 * 双击选词在编辑面内由 textarea 原生完成，表格永不因表格内手势翻源码（M1-27
 * 「精确手势退态走源码选区」旧口径废除）。
 */
import { Facet, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView } from '@codemirror/view'
import { parseTableSource } from '@md-studio/markdown-core'
import { commandRegistry } from './commands'
import type { TableCellEditRef } from './decorations'
import {
  CELL_INLINE_COMMANDS,
  applyFontFamilyToCell,
  applyInlineFormatToCell,
  isCellInlineCommand,
} from './inline-format'
import { keyEventMatches } from './keymap'

export type { TableCellEditRef }

/**
 * 渲染层 tr 序 → 源码行映射：`row` 跳过分隔行（分隔行不渲染），`parseTableSource`
 * 的 rows 含它——分隔行前的行照序，之后的行 +1。编辑面取值与写回共用，两处不许
 * 各算各的（M1-259 红测实证：直取 rows[row] 会把 `---` 当 body[0]）。
 */
function sourceRowOf(parsed: NonNullable<ReturnType<typeof parseTableSource>>, row: number) {
  const index = row < parsed.delimiterIndex ? row : row + 1
  return parsed.rows[index]
}

/** 格内编辑面 DOM 的类名（唯一标识；测试与事件排除都吃这一份）。 */
export const TABLE_CELL_EDITOR_CLASS = 'md-table-cell-editor'

/**
 * #W764：应用外框的「不算离开格子」标记（渲染层写入，本包只读）。
 *
 * 格内编辑时点命令栏「格式」钮，它的 mousedown 落在 `contentDOM` 外 ⇒ 收尾守卫
 * 当场写回退态，面板拿到命令时格内编辑面已死、命令落到正文（锋哥 1.12.1 原话
 * 「在单元格选中某段文字，使用命令栏中的"格式"，光标会跳出表格」）。命令栏触发钮
 * 与它弹出的面板打上本属性（值写 `"1"`）后，两道闸都认它：
 * - mousedown：保焦点、保 textarea 选区，**不写回、不退态**，`click` 照常派发；
 * - focusout：焦点去向在本属性内（触发钮 → 面板、面板内游走）**不写回、不退态**。
 *
 * 标记外的一切行为一个字不改（点正文／侧栏／切标签／quick-open 照旧写回退态，
 * W594、M1-259 B④ 老契约不松）。渲染层直接 `element.dataset.cellEditKeep = '1'`
 * 或引用本常量，不要另写字面量。
 */
export const CELL_EDIT_KEEP_ATTR = 'data-cell-edit-keep'

/** 标记命中用的选择器（属性存在即算，不校验值——值只是给人看的）。 */
const CELL_EDIT_KEEP_SELECTOR = `[${CELL_EDIT_KEEP_ATTR}]`

/**
 * R7-6 2.1.2：**软 keep**——不写回、不退格，但**不拦默认行为**（允许焦点落到里面的
 * 原生控件：设置面板的 `<select>`/`<input>` 要能正常开下拉/输入）。命令栏格式面板那种
 * 纯按钮面板用硬 keep（连焦点都不让走）；设置面板用软 keep。
 */
export const CELL_EDIT_SOFT_KEEP_ATTR = 'data-cell-edit-soft-keep'
const CELL_EDIT_SOFT_KEEP_SELECTOR = `[${CELL_EDIT_SOFT_KEEP_ATTR}]`

/**
 * R7-6 2.1.2：焦点/事件点是否落在「应用外框」（带 keep 标记的控件或面板）里。
 *
 * 用于两道守卫：`refocus`/`refocusWhenConnected` 只夺回**编辑面自己**的焦点，不抢
 * 应用外框（设置面板/框选菜单/命令栏格式面板）；`flushOnFocusOut` 只在焦点去往
 * 应用外框**之外**时才收尾写回。判据：`relatedTarget`（focusout）或 `activeElement`
 * （focus 守卫）本身或其任一祖先带 keep 属性。
 */
function inCellEditKeep(node: Element | null | undefined): boolean {
  return (
    node instanceof Element &&
    (node.closest(CELL_EDIT_KEEP_SELECTOR) !== null ||
      node.closest(CELL_EDIT_SOFT_KEEP_SELECTOR) !== null)
  )
}

/** 文档任一元素带 keep 标记时＝焦点在应用外框内（focus 守卫用）。 */
function activeElementInCellEditKeep(doc: Document): boolean {
  return inCellEditKeep(doc.activeElement)
}

/**
 * 编辑态：进格置位、收尾清空。doc 一变（写回 / 撤销 / 外部改动）即失效——块内
 * 行位置可能整体位移，留着就是悬空坐标；同事务显式置位（写回+跳格一笔）优先。
 */
export const setTableEdit = StateEffect.define<TableCellEditRef | null>()

/**
 * #W382 拆卸链诊断计数（m1-267①② 配套读数，出包门禁与真机日志回传用）：
 * - teardown-remat：`attachTableCellEditor` 实建并挂上编辑面一次 +1（同拍二次
 *   物化的直接判别面）；
 * - teardown-refocus：contentDOM capture 守卫实际夺焦一次 +1（守卫走到 focus
 *   那行才计；double-rAF 补焦握手不计）。
 * 冻结机理（#W382 真机日志）：切源码拆卸 → CM6 updateState 收尾把焦点甩回
 * contentDOM → 守卫同步夺回 → 与重配后的重物化同拍互咬。两串名与包内 grep
 * 命中对齐，Host 回传日志按名取值。
 */
export const TABLE_EDIT_DIAG_TEARDOWN_REFOCUS = 'teardown-refocus'
export const TABLE_EDIT_DIAG_TEARDOWN_REMAT = 'teardown-remat'
export const tableEditDiagCounters: Record<string, number> = {
  [TABLE_EDIT_DIAG_TEARDOWN_REFOCUS]: 0,
  [TABLE_EDIT_DIAG_TEARDOWN_REMAT]: 0,
}

/**
 * 编辑态 field 工厂：更新逻辑一份（docChanged 自清＋同笔 effect 覆盖），实例
 * 每装配一份。M1-268②——模块级单例的值跨 compartment 重配存活，是 #W382
 * 夺焦闭环与「切回后表格仍是源码」的共同燃料；真装配不再挂单例。
 */
export function createTableEditField(): StateField<TableCellEditRef | null> {
  return StateField.define<TableCellEditRef | null>({
    create: () => null,
    update(value, tr) {
      let next = tr.docChanged ? null : value
      for (const effect of tr.effects) {
        if (effect.is(setTableEdit)) next = effect.value
      }
      return next
    },
  })
}

/** 模块级单例保留作显式挂载装置（单测／精简装配）；真装配走 slot＋实例（下）。 */
export const tableEditField = createTableEditField()

/**
 * M1-268②：编辑态 field 随装配实例走。装配把实例 field 连同 slot 一起挂进
 * compartment，重配整体换新、值不跨重配存活；读取面统一走
 * `resolveTableEditField`——未挂 slot 的装置（旧测试／裸 state）回落单例，
 * 语义不变。
 */
export const tableEditFieldSlot = Facet.define<StateField<TableCellEditRef | null>>()

export function resolveTableEditField(state: EditorState): StateField<TableCellEditRef | null> {
  return state.facet(tableEditFieldSlot)[0] ?? tableEditField
}

/** 真装配挂载组（M1-268②）：实例 field 与 slot 注册原子成对，同数组进 compartment。 */
export function tableEditFieldWithSlot(): Extension[] {
  const field = createTableEditField()
  return [field, tableEditFieldSlot.of(field)]
}

/**
 * R4-10：表格横向滚动位置保护。`MarkdownWidget.eq` 把 `tableEdit.row/col` 计入判等——
 * 进/退编辑态、换格、写回（Enter/Tab/flush）都会重建 table tile；新 DOM 的
 * `.md-table--scroll` 的 `scrollLeft` 从 0 开始 → 宽表在右列编辑时整表跳回最左列。
 * 在会触发重建的 dispatch 前后抓/还 `scrollLeft`（同一块表；只读/写 DOM 属性，
 * 不改 doc/装饰契约）。
 */
function captureTableScroll(view: EditorView): number {
  const el = view.contentDOM.querySelector('.md-table--scroll')
  return el instanceof HTMLElement ? el.scrollLeft : 0
}
function restoreTableScroll(view: EditorView, left: number): void {
  if (left <= 0) return
  const el = view.contentDOM.querySelector('.md-table--scroll')
  if (el instanceof HTMLElement) el.scrollLeft = left
}

/** 进入格内编辑态（不动 selection——装饰层按编辑态渲染，不露源码）。 */
export function enterTableCellEdit(view: EditorView, target: TableCellEditRef): void {
  const scroll = captureTableScroll(view)
  view.dispatch({ effects: setTableEdit.of(target) })
  restoreTableScroll(view, scroll)
  // R4-22（2026-12-26 锋哥：宽表点后面格子跳回最左列）：dispatch 只同步改了旧 DOM 的 scrollLeft；
  // CM6 的 tile 是下一帧才物化/替换的，新 `.md-table--scroll` 的 scrollLeft 从 0 开始 →
  // 必须在下一帧（DOM 物化后）再还一次（对齐 R4-12 的 rAF 双帧做法）。
  const raf = view.dom.ownerDocument.defaultView?.requestAnimationFrame
  if (typeof raf === 'function' && scroll > 0) {
    raf(() => {
      restoreTableScroll(view, scroll)
    })
  }
}

/** 退出格内编辑态（不带写回——只用于「放弃编辑」语义，收尾写回走独立路径）。 */
export function clearTableCellEdit(view: EditorView): void {
  if (view.state.field(resolveTableEditField(view.state), false) == null) return
  const scroll = captureTableScroll(view)
  view.dispatch({ effects: setTableEdit.of(null) })
  restoreTableScroll(view, scroll)
  // R4-22：同上——退态重建 tile 后新 DOM 的 scrollLeft 从 0 开始，下一帧再还。
  const raf = view.dom.ownerDocument.defaultView?.requestAnimationFrame
  if (typeof raf === 'function' && scroll > 0) {
    raf(() => {
      restoreTableScroll(view, scroll)
    })
  }
}

/**
 * W346 诊断读口（Chief #W363）：格内编辑会话是否活着。只读 field，不派发、
 * 不改行为；field 未装配（精简装配/单测裸 state）返回 false，不抛。读缝走
 * resolver（M1-268②），对显式挂单例的装置与真装配都成立。
 */
export function isCellEditActive(state: EditorState): boolean {
  return state.field(resolveTableEditField(state), false) != null
}

/**
 * 写回纯函数（M1-259 B③，红测先行的接口位）：把 `text` 写回 `edit.row/col` 格。
 *
 * - 定位：`parseTableSource` 解析块源码 → 目标行 cells[col] 绝对区间（行列语义
 *   与 `TableCellEditRef` 同一份，见 decorations.ts 注）；
 * - 替换：只替换该格区间，行内其余格与全篇其余行逐字不动（不重排不补形）；
 * - 转义：格文本里的换行折成空格（GFM 单行格），未转义 `|` 转义成 `\|`；
 * - 缺格：目标行列数不足（GFM 允许行短于表头）时把文本补到行尾（`| 文本 |`）。
 *
 * 返回 null = 解析不了（块源码已不是 GFM 表格——编辑期间 doc 不变不应发生，
 * 防御性 fail-closed：放弃写回）。
 */
export function writeBackTableCell(
  source: string,
  edit: TableCellEditRef,
  text: string,
): { from: number; to: number; insert: string } | null {
  const parsed = parseTableSource(source)
  if (!parsed) return null
  const line = sourceRowOf(parsed, edit.row)
  if (!line) return null
  const cell = line.cells[edit.col]
  const insert = text.replace(/\r?\n/g, ' ').replace(/(?<!\\)\|/g, '\\|')
  if (cell) return { from: cell.from, to: cell.to, insert }
  // 缺格补到行尾：行内容末尾补「 文本」再闭管道——若行尾不是 `|` 结尾（罕见形状）
  // 放弃补形，避免猜源码意图。
  const content = source.slice(line.from, line.contentEnd)
  if (!content.trimEnd().endsWith('|')) return null
  const tail = source.slice(line.from, line.contentEnd).trimEnd()
  const cut = line.from + tail.length
  return { from: cut, to: line.contentEnd, insert: ` ${insert} |` }
}

/**
 * 回车收尾（M1-259 B③）：把编辑面文本写回目标格、退编辑态，一笔事务＝一笔撤销。
 *
 * - 定位：以进态时的块区间为准取块源码（编辑期间 doc 不变——编辑态 field 对
 *   docChanged 自清，走到这里块坐标必仍有效），`writeBackTableCell` 出最小区间
 *   替换，再换算回 doc 绝对坐标；
 * - 光标落表格块**外**（新块尾 +1，doc 尾 clamp）：落块内会让表格保持「活动」
 *   回到源码渲染，违背「恢复渲染」；块外则整块回到渲染 tile；
 * - 返回块尾位移 delta（`change.insert.length - 替换区间长`，写回导致块后内容
 *   整体平移的量）；null = 没有编辑态，或解析失败（fail-closed：只退态不写回）。
 *   调用方若在写回后仍持「写回前算的块区间」（如手势链的 capture），用 delta
 *   修 to——from 在块头不受影响。
 *
 * `moveCursor=false`（换格路径）：不落块外光标——换格后焦点归新格编辑面，主光标
 * 甩到块外徒增装饰层一次 active 重算。
 */
export function commitTableCellEdit(
  view: EditorView,
  text: string,
  moveCursor = true,
): number | null {
  const delta = commitTableEditCore(view, text, 0, moveCursor)
  return delta === false ? null : delta
}

/**
 * 跳格收尾（M1-259 B②，dir=1 Tab／-1 Shift+Tab）：写回当前格并跳相邻格编辑态，
 * 同一笔事务（写回 doc 变化＋编辑态换格——field 的 effect 覆盖 docChanged 清空，
 * 写回与跳格原子）。
 *
 * - 推进规则：col+dir；行末（col 出右界）进下一行首格，行首反向进上一行末格；
 *   列数以表头为准（渲染层缺列补空 td，行列语义与 writeBackTableCell 同一份）；
 * - 出界（末行末格 Tab／表头首格 Shift+Tab）：**吞键**——不写回、不退态、doc
 *   不动（票面定案：不得改表结构，末格自动加行属 C 档候选）；
 * - 返回 false = 没有编辑态、解析失败（fail-closed 退态）或出界吞键。
 */
export function commitTableCellEditStep(view: EditorView, text: string, dir: 1 | -1): boolean {
  return commitTableEditCore(view, text, dir) !== false
}

function commitTableEditCore(
  view: EditorView,
  text: string,
  dir: 0 | 1 | -1,
  moveCursor = true,
): number | false {
  const edit = view.state.field(resolveTableEditField(view.state), false)
  if (!edit) return false
  const source = view.state.doc.sliceString(edit.from, edit.to)
  const parsed = parseTableSource(source)
  const change = parsed ? writeBackTableCell(source, edit, text) : null
  if (!change) {
    clearTableCellEdit(view)
    return false
  }
  const from = edit.from + change.from
  const to = edit.from + change.to
  const delta = change.insert.length - (to - from)
  if (dir !== 0) {
    // 跳格：渲染行序最大值＝rows.length - 2（rows 含分隔行，渲染序跳过它）。
    const lastRow = parsed!.rows.length - 2
    let { row, col } = edit
    col += dir
    if (col >= parsed!.columns) {
      row++
      col = 0
    } else if (col < 0) {
      row--
      col = parsed!.columns - 1
    }
    if (row >= 0 && row <= lastRow) {
      const scroll = captureTableScroll(view)
      view.dispatch({
        changes: { from, to, insert: change.insert },
        effects: setTableEdit.of({ from: edit.from, to: edit.to + delta, row, col }),
      })
      restoreTableScroll(view, scroll)
      // 编辑面焦点跟到新格（doc 变 → tile 重建 → 新编辑面须显式聚焦）。
      focusTableCellEditor(view)
      return delta
    }
    return false // 出界吞键：不写回、不退态（停在当前格编辑态）
  }
  const blockEnd = edit.to + delta
  const scroll = captureTableScroll(view)
  view.dispatch({
    changes: { from, to, insert: change.insert },
    ...(moveCursor
      ? { selection: { anchor: Math.min(blockEnd + 1, view.state.doc.length + delta) } }
      : {}),
    effects: setTableEdit.of(null),
  })
  restoreTableScroll(view, scroll)
  // R4-22：收尾重建 tile 后下一帧再还一次 scrollLeft。
  const raf = view.dom.ownerDocument.defaultView?.requestAnimationFrame
  if (typeof raf === 'function' && scroll > 0) {
    raf(() => {
      restoreTableScroll(view, scroll)
    })
  }
  return delta
}

/**
 * 格内编辑面（M1-259 B①）：编辑态表格 tile 的目标格里叠一个 textarea。
 *
 * 焦点与事件：focus+select 进格即全选（Typora 手感）；mousedown/click/keydown
 * stopPropagation——编辑面内的事件不进 CM6 选区链（`mouse-selection.ts` 另有
 * 戳排除兜底），双击选词走 textarea 内建。doc 不动 → spec 不变 → tile 不重建，
 * 编辑面随 tile 存活；tile 重建（换格 / 收尾）时旧面随旧 tile 销毁。
 */
export function attachTableCellEditor(
  dom: HTMLElement,
  view: EditorView,
  // 窄形状而非 WidgetSpec（与 preview-image-resize 同型）：运行时方向 widget-adapter
  // → table-edit 已存在，type 反向边即成循环依赖，门禁 no-circular 拦（2026-12-01）。
  spec: { readonly source: string; readonly tableEdit?: { readonly row: number; readonly col: number } | null },
  signal: AbortSignal,
): void {
  const edit = spec.tableEdit
  if (!edit) return
  // tile 根有两种形状：真渲染层是 `div.md-table`（grid 是后代）、单测装置直接给
  // `<table.md-table__grid>` 作根——grid 判定兼容两者。
  const grid =
    dom.matches('table.md-table__grid') ? dom : dom.querySelector('table.md-table__grid')
  if (!grid) return
  const tr = grid.querySelectorAll('tr')[edit.row]
  const cell = tr?.cells[edit.col]
  if (!cell) return

  const parsed = parseTableSource(spec.source)
  const sourceRow = parsed ? sourceRowOf(parsed, edit.row) : undefined
  const cellText = sourceRow?.cells[edit.col]
    ? spec.source.slice(sourceRow.cells[edit.col]!.from, sourceRow.cells[edit.col]!.to)
    : ''

  const editor = document.createElement('textarea')
  editor.className = TABLE_CELL_EDITOR_CLASS
  editor.value = cellText
  editor.rows = 1
  editor.setAttribute('data-md-cell-editor', '')
  editor.setAttribute('spellcheck', 'false')
  // 格内编辑面外观贴格：无框透明占满，字号随格（视觉层细调归主题，不进本票）。
  const style = editor.style
  style.width = '100%'
  // R7-4（2.0.10，Windows+mac 真机：表格内多行/折行文字进入编辑态后折叠隐藏）：
  // 原 `height: 100%` 在 td 高度 auto 下不解析 → 回退到 rows=1 的单行高度 + overflow hidden
  // → 多行内容被裁成一行（截图里选中文字只露一行）。改「随内容自适应」：auto-grow
  // （scrollHeight → px），挂载/输入/Shift+Enter 后都重算；`height:100%` 不再用。
  style.height = 'auto'
  style.minHeight = '1em'
  style.border = 'none'
  style.padding = '0'
  style.margin = '0'
  style.background = 'transparent'
  style.resize = 'none'
  style.outline = 'none'
  style.overflow = 'hidden'
  style.display = 'block'
  style.font = 'inherit'
  style.color = 'inherit'

  // 编辑面随内容自适应高度（多行/折行文本编辑时看得全；单元格随行高增长）。
  // R7-4b（2.0.10，锋哥 2026-12-30 真机：逐字删除时每删一字视图往上跳一行，一直跳到顶）：
  // 编辑时「只增长、不收缩」——逐字删除时若 auto-grow 收缩 textarea 高度 → 行高/表格高度变
  // → CM6 高度图/锚点滚动补偿逐字把 scrollTop 往上带 → 跳到顶。编辑面高度只允许增大
  // （进入编辑/输入变长时），删除不缩；收尾退出/重进编辑面时再按内容重算（见
  // focusTableCellEditor）。`enlargeOnly` 只在 input 事件里用。
  const autoGrow = (enlargeOnly = false): void => {
    if (!editor.isConnected) return
    if (enlargeOnly) {
      // R7-4d（2.0.12，X-1 真机：2.0.11 逐字删除仍跳）：**不能先 `height:'auto'` 再量**——
      // 那一下会把 textarea 瞬时塌成单行（行高/表格高度瞬变）→ WebView2 滚动锚定/scrollTop
      // 被往上带一行；即便随后把高度写回原值，scrollTop 也不会还原（每删一字跳一行）。
      // 输入路径只在内容真的超出当前高度时增高（`scrollHeight > clientHeight`），
      // 删除时 `scrollHeight ≤ clientHeight` → 零 DOM 高度写、零瞬变、零跳动。
      const contentHeight = editor.scrollHeight
      if (contentHeight > editor.clientHeight + 1) {
        editor.style.height = `${contentHeight}px`
      }
      return
    }
    // 进入编辑 / 重进编辑面：一次性按内容定高（允许收缩，回到真实内容高度）。
    editor.style.height = 'auto'
    const next = editor.scrollHeight
    if (next > 0) editor.style.height = `${next}px`
  }
  editor.addEventListener('input', () => autoGrow(true))

  // 事件面：编辑面内手势不冒泡进 CM6 链；key 挡 Enter 换行（收尾语义在 keymap 层接管，见 B③）。
  const swallow = (event: Event): void => event.stopPropagation()
  editor.addEventListener('mousedown', swallow)
  editor.addEventListener('mouseup', swallow)
  editor.addEventListener('click', swallow)
  editor.addEventListener('dblclick', swallow)
  editor.addEventListener('keydown', (event) => {
    // 组合输入中的 Enter／Tab 是选候选，不收尾（IME 不丢字）；只挡默认防换行。
    const composing = event.isComposing || event.keyCode === 229
    const value = (event.target as HTMLTextAreaElement).value
    // m1-308：行内格式命令（12 条）——键位与正文同一张命令表按平台取，命中即
    // preventDefault＋stopPropagation，就地改格内 textarea；绝不漏到 CM6 的 keymap
    // 与正文选区（红线①）。IME 组合帧一律不拦：按键此刻归输入法。
    if (!composing) {
      const name = cellInlineCommandForKey(event)
      if (name !== null) {
        event.preventDefault()
        event.stopPropagation()
        applyInlineFormatToCell(event.target as HTMLTextAreaElement, name)
        return
      }
    }
    // M1-283：格内换行走字面 `<br>`（渲染层按行内 HTML 净化后出真换行），光标停在
    // 标记之后；不提交、不换格。格仍是单行文本框，绝不产生真换行符（单行格前提）。
    if (event.key === 'Enter' && !composing && event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      const target = event.target as HTMLTextAreaElement
      const start = target.selectionStart ?? target.value.length
      const end = target.selectionEnd ?? start
      target.value = `${target.value.slice(0, start)}<br>${target.value.slice(end)}`
      const caret = start + '<br>'.length
      target.setSelectionRange(caret, caret)
      autoGrow()
      return
    }
    if (event.key === 'Enter' && !composing) {
      event.preventDefault()
      event.stopPropagation()
      commitTableCellEdit(view, value)
      return
    }
    if (event.key === 'Tab' && !composing) {
      event.preventDefault()
      event.stopPropagation()
      commitTableCellEditStep(view, value, event.shiftKey ? -1 : 1)
      return
    }
    // 组合中的 Enter／Tab 只挡默认行为，防止 textarea 换行破坏「单行格」前提。
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  cell.textContent = ''
  cell.appendChild(editor)
  autoGrow()
  tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REMAT]++
  view.requestMeasure()
  // attach 跑在 toDOM 阶段，编辑面还游离（focus 静默无效，探针实证 2026-11-30）。
  // 这里同步 focus 服务「已连接」的装置路径（jsdom 单测），真机的连接后交接走下面
  // 的 double-rAF 与 refocus 守卫。
  editor.focus({ preventScroll: true })
  editor.select()
  // 连接后确定性补焦（#W340 探针实证 2026-12-01：ctrl 路径上 confirmClick 不达
  // focusTableCellEditor、view.requestMeasure({write}) 的 write 回调也不执行——
  // CM6 measure() 只在「视口未变」周期处理 requests（dist :8251-8254），不可依赖）。
  // double-rAF：第一帧跨过事件链与 DOM 同步，第二帧编辑面必已连接。不与用户主动
  // 焦点对抗：activeElement 已是编辑面就不动。
  const refocusWhenConnected = (): void => {
    if (signal.aborted || !editor.isConnected) return
    if (editor.ownerDocument.activeElement === editor) return
    // R7-6 2.1.2：焦点已在应用外框（设置面板等）里 ⇒ 不抢。
    if (activeElementInCellEditKeep(editor.ownerDocument)) return
    editor.focus({ preventScroll: true })
    editor.select()
  }
  if (typeof editor.ownerDocument.defaultView?.requestAnimationFrame === 'function') {
    editor.ownerDocument.defaultView!.requestAnimationFrame(() => {
      if (signal.aborted) return
      autoGrow()
      editor.ownerDocument.defaultView!.requestAnimationFrame(() => {
        autoGrow()
        refocusWhenConnected()
      })
    })
  }

  // 防御（#W340）：编辑期间焦点一旦落回 contentDOM 就同步夺回编辑面。旧实现是
  // `once: true` 监听——进格时 contentDOM 本来就有焦点、焦点没离开过就再也不会
  // 派发 focus 事件，兜底永不触发。改常驻 capture：任何把焦点钉回 contentDOM 的
  // 路径（CM6 handlers.mousedown 的 mustFocus 分支、updateState 收尾
  // `if (hadFocus) this.focus()`，@codemirror/view dist :5042 / :8159）都会派发
  // focus 事件，这里接住。signal.aborted／isConnected 双检：同轮事件里 abort 后
  // 的监听克隆仍会执行（removeEventListener 拦不住本轮）。
  const refocus = (): void => {
    if (signal.aborted || !editor.isConnected) return
    if (editor.ownerDocument.activeElement === editor) return
    // R7-6 2.1.2：焦点已在应用外框（设置面板等）里 ⇒ 不抢。
    if (activeElementInCellEditKeep(editor.ownerDocument)) return
    tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REFOCUS]++
    editor.focus({ preventScroll: true })
    editor.select()
  }
  view.contentDOM.addEventListener('focus', refocus, { capture: true })

  /**
   * #W594 A：焦点离开编辑面即收尾。覆盖「没有点击落在 document 上」的切走路径
   * （quick-open／查找面板等抢焦点、程序化 focus 迁移）：这些路径不派发
   * document 上的 mousedown，守卫接不到。
   *
   * 两道闸都在信号灯与「值真改过」上：
   * - `signal.aborted`／`!editor.isConnected`：tile 重建（换格／收尾／写回）后旧面
   *   已摘除，本轮残存的 focusout 不得再提交，否则会在新格的编辑态上多派一笔事务
   *   并把会话退掉；
   * - `editor.value === cellText`：没敲字就退出（点同一格、点别处但没改）不必物化
   *   一次 doc，避免无谓写回与退态。
   */
  const flushOnFocusOut = (event: FocusEvent): void => {
    if (signal.aborted || !editor.isConnected) return
    // #W764：焦点去向落在应用外框标记内（命令栏触发钮 → 面板、面板内游走）不算离开
    // 格子——不写回、不退态，用户选中的字与未提交内容都留着。标记外与 relatedTarget
    // 缺失（真离开窗口等）照旧写回，W594 老契约不松。
    const next = event.relatedTarget
    if (next instanceof Element && inCellEditKeep(next)) return
    if (editor.value === cellText) return
    commitTableCellEdit(view, editor.value)
  }
  editor.addEventListener('focusout', flushOnFocusOut)

  signal.addEventListener('abort', () => {
    view.contentDOM.removeEventListener('focus', refocus, true)
    editor.removeEventListener('focusout', flushOnFocusOut)
    editor.remove()
  }, { once: true })
}

/**
 * 编辑面焦点交接：进编辑态的 dispatch 同步完成 tile 物化＋连接（toDOM 阶段编辑面
 * 还是游离 DOM，attach 里的 focus() 静默无效——未连接元素 focus 在 jsdom 与真机
 * 同样不生效，探针实证 2026-11-30）。dispatch 返回后编辑面已在文档里，此刻 focus
 * 同步生效。所有进态路径（单击确认 / Tab 跳格 / 写回跳格）统一走这里。
 */
export function focusTableCellEditor(view: EditorView): void {
  const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
  if (editor instanceof HTMLTextAreaElement) {
    // R7-1 修（2.0.2 表格下跳）：左键点格后 `select()` 在 WebView2 下可能把滚动容器
    // 滚到编辑面（点最后一行必跳）；focus 已 preventScroll，select 之后同步把 scrollTop
    // 还回点击前的值（只在被滚动时还原；不碰 scrollLeft、不加 rAF——m1-259 ⑦ 零位移
    // 契约保持：点击前/后最终 scrollTop 不变）。
    const scroller = view.scrollDOM
    const top = scroller.scrollTop
    editor.focus({ preventScroll: true })
    editor.select()
    // R7-4（2.0.10）：重进编辑面时也按内容自适应高度（多行/折行文本不折叠）。
    if (editor.isConnected) {
      editor.style.height = 'auto'
      const next = editor.scrollHeight
      if (next > 0) editor.style.height = `${next}px`
    }
    if (scroller.scrollTop !== top) scroller.scrollTop = top
  }
}

/**
 * #W341-B 判定源：格编辑面打开且其中有非空选区（selectionStart≠selectionEnd）时
 * 返回该 textarea，否则 null。菜单模型（buildContextMenu 出文字档四项）与执行面
 * （runBuiltin 把剪贴板/全选路由到 textarea）共用，保证「弹什么」与「打在哪」同判。
 */
export function activeCellEditorWithSelection(view: EditorView): HTMLTextAreaElement | null {
  const editor = activeCellEditor(view)
  return editor !== null && editor.selectionStart !== editor.selectionEnd ? editor : null
}

/**
 * m1-308：格编辑面本体（开不开，不看选区）。菜单模型据此把右键档切成格内档；
 * 执行面据此把行内命令路由到 textarea。与 `activeCellEditorWithSelection` 同源
 * （后者只在有选区时才给）。
 */
export function activeCellEditor(view: EditorView): HTMLTextAreaElement | null {
  const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
  return editor instanceof HTMLTextAreaElement ? editor : null
}

/**
 * R3-14/R3-15：保存 / 切模式前把活动格内编辑面的未提交值写回 doc，**保持编辑态与焦点**
 * （区别于 Enter/Tab/点格外收尾的 `commitTableCellEdit`：那条会退态并落块外光标）。
 *
 * - 无编辑面 / 无编辑态 / 解析失败 / 值未变：返回 false，不派发（不制造无谓事务）；
 * - 写回：只替换目标格区间（`writeBackTableCell` 同一套转义与缺格规则），编辑态 ref 的 `to`
 *   按 delta 修正、`row/col` 不变 → tile 重建后 `focusTableCellEditor` 把焦点交回新编辑面，
 *   用户仍留在同一格继续编辑；写回后再次调用因值已一致直接 false（不重复写）。
 *
 * 调用点：`App.tsx` 保存前（`saveById`，Ctrl+S/自动保存/另存为共用）与 `MarkdownEditor.tsx`
 * 切模式/换 docPath 的 reconfigure 前——否则保存读到旧 doc、`setTableEdit.of(null)` 直接丢字。
 */
export function flushActiveTableCellEdit(view: EditorView): boolean {
  const editor = activeCellEditor(view)
  if (editor === null) return false
  const edit = view.state.field(resolveTableEditField(view.state), false)
  if (!edit) return false
  const source = view.state.doc.sliceString(edit.from, edit.to)
  const parsed = parseTableSource(source)
  const change = parsed ? writeBackTableCell(source, edit, editor.value) : null
  if (!change) return false
  const from = edit.from + change.from
  const to = edit.from + change.to
  // 值未变（含「刚 flush 过」）：不派发、不退态（不重复写）
  if (view.state.doc.sliceString(from, to) === change.insert) return false
  const delta = change.insert.length - (to - from)
  const scroll = captureTableScroll(view)
  // R4-12：只给 flush 抓/还纵向 scrollTop（Ctrl+S/自动保存/切模式写回后 tile 重建会改高度图，
  // 不还就整页往下跳）；enter/clear/commit 不碰 scrollTop——m1-266 长表逐格点要求点格本身
  // 零位移（run 31/32 把 top 读/还放进通用快照时 m1-259 ⑦ 第 5 行 -33 两次红）。
  const top = view.scrollDOM.scrollTop
  view.dispatch({
    changes: { from, to, insert: change.insert },
    effects: setTableEdit.of({ from: edit.from, to: edit.to + delta, row: edit.row, col: edit.col }),
  })
  restoreTableScroll(view, scroll)
  const restoreTop = (): void => {
    if (top > 0 && view.scrollDOM.scrollTop !== top) {
      view.scrollDOM.scrollTop = top
    }
  }
  restoreTop()
  // R4-12（R3-5 仍跳）：CM6 的 measure 在 dispatch 之后的帧里异步改高度图/滚动；同步还一次
  // 不够 → 再在下一帧（rAF）与微任务各补一次（只在用户没有自己滚动/点别处时；比较的是
  // 相对目标值，若用户已滚到新位置则不强拉回）。
  const raf = view.dom.ownerDocument.defaultView?.requestAnimationFrame
  if (typeof raf === 'function') {
    raf(() => {
      restoreTop()
      raf(() => restoreTop())
    })
  }
  // tile 按新 doc 重建 → 新编辑面须显式聚焦（与 Tab 跳格同法）
  focusTableCellEditor(view)
  return true
}

/**
 * 格内键位 → 行内命令名（m1-308）。键位真值只有一张表：`commands.ts` 的
 * `DEFAULT_COMMANDS` 按平台解析后的那一列（`commandRegistry().keyFor`），本处
 * 不新造键、不写死组合。未命中返回 null，调用方一律放行给后续既有分支。
 */
export function cellInlineCommandForKey(event: KeyboardEvent): string | null {
  const registry = commandRegistry()
  for (const name of CELL_INLINE_COMMANDS) {
    const key = registry.keyFor(name)
    if (key !== undefined && keyEventMatches(key, event)) return name
  }
  return null
}

/**
 * #W758：菜单／原生 IPC 侧的行内命令路由出口（`apps/desktop` 是 Host 写区，故只出薄函数）。
 *
 * 渲染层命令栏「格式 ▾」与原生菜单 IPC 共用 `runEditorCommand` → `commandByName(name).run(view)`，
 * 那条路作用的是 CM6 文档选区；格内编辑时点「加粗」会改到正文（高亮／上标／下标／行内公式
 * 四条无键位，只能走菜单，断了就只剩一半对齐）。调用方先问本函数：
 *
 * - `true` ＝ 已就地改掉格内 textarea，**不要再走 CM6 命令**；
 * - `false` ＝ 当前无活跃格内编辑面、或该命令不属行内层 ⇒ 调用方走原路径。此处
 *   **不动 doc、不动焦点、不改 textarea**（红线③：false 绝不许留下副作用）。
 *
 * 判定只此一处：`activeCellEditor` 判「有没有编辑面」、`isCellInlineCommand` 判「是不是
 * 行内层」、`applyInlineFormatToCell` 判「怎么改」——本函数零新名单、零第二份判定。
 */
export function applyInlineFormatForActiveCell(view: EditorView, name: string): boolean {
  const editor = activeCellEditor(view)
  if (editor === null) return false
  if (!isCellInlineCommand(name)) return false
  // 命令属行内层且编辑面活着 ⇒ 一律认领（返回值恒 true），哪怕判定为「无可改」
  // （如 `format.clear` 遇上无标记文本）：此时若回 false，调用方会转去改正文，
  // 正好踩红线①③。副作用为零，编辑面与焦点原样保留。
  applyInlineFormatToCell(editor, name)
  return true
}

/**
 * R7-6 2.1.1：格内选区字体（设置面板/右键「格式 → 字体」共用）。
 * 编辑面活着且有非空选区 → 只改选中文字；无编辑面/无选区返回 false（调用方回落：
 * 设置面板走整篇设置、右键项不落笔）。不提交、不退表格，与行内命令同口径。
 */
export function applyFontFamilyForActiveCell(view: EditorView, family: string): boolean {
  const editor = activeCellEditor(view)
  if (editor === null) return false
  return applyFontFamilyToCell(editor, family)
}

/**
 * 块外收尾守卫（M1-259 B④）：编辑态存在时，「表格 tile 之外」的任何 mousedown
 * （正文、其它块、编辑面外的 tile 空隙不计——那在 tile 内）先把编辑面文本写回
 * 退态，再放行后续链路——落光标由内建与 `mouse-selection.ts` 手势照常接管。
 *
 * 换格（点其它 cell）**不归它管**：capture 阶段写回会同步物化、旧 tile 即摘、
 * 事件 target 脱离文档，内建 mousedown handler 对已脱离的 target 直接放弃，手势
 * 链（captureTable→换格）整段不跑（探针实证 2026-11-30：field 停 null、编辑面
 * 不物化）。换格写回收在手势链内（mouse-selection.ts，CM6 handler 域嵌套
 * dispatch、物化统一在链尾，target 全程有效）。
 */
export function tableCellEditGuard(): Extension {
  return ViewPlugin.fromClass(
    class {
      private readonly detach: () => void
      constructor(view: EditorView) {
        const handler = (event: MouseEvent): void => {
          if (!view.state.field(resolveTableEditField(view.state), false)) return
          const target = event.target instanceof Element ? event.target : null
          // #W764：应用外框（命令栏触发钮／它弹出的面板）不算离开格子。拦下 mousedown
          // 的默认行为＝不抢焦点、textarea 选区原样留着；不写回、不退态，click 照常
          // 派发（面板照常开）。只在编辑面真活着时拦，免得无谓吞默认行为。
          if (target?.closest(CELL_EDIT_KEEP_SELECTOR)) {
            if (activeCellEditor(view) !== null) event.preventDefault()
            return
          }
          // R7-6 2.1.2：软 keep（设置面板）——不写回、不退格，但放行默认行为（select 能开下拉、
          // input 能获焦）；焦点离开编辑面由 flushOnFocusOut 按软 keep 放行。
          if (target?.closest(CELL_EDIT_SOFT_KEEP_SELECTOR)) return
          // tile 内（含编辑面）点击交回内建与手势链；tile 外才收尾。
          if (target?.closest('table.md-table__grid')) return
          const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
          if (editor instanceof HTMLTextAreaElement) commitTableCellEdit(view, editor.value)
        }
        // #W594 A：根从 contentDOM 扩到整个 document。切标签是点**标签条／侧栏／
        // 文件树／quick-open 行**——全在 contentDOM 外，旧口径一律漏，未提交文本随
        // `view.setState` 进不了旧标签缓存（切回来就没了）。捕获阶段先写回，写在
        // 应用层 `switchTo` 读 `host.state` 之前，缓存拿到的是已写回的 state。
        const doc = view.dom.ownerDocument
        doc.addEventListener('mousedown', handler, true)
        this.detach = () => doc.removeEventListener('mousedown', handler, true)
      }
      destroy() {
        this.detach()
      }
    },
  )
}
