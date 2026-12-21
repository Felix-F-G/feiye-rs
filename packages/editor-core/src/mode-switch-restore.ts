/**
 * B1（M1-268 残留第二机制的触发面，Chief #W396 批B）：source → hybrid 切换完成后，
 * 主光标仍落在表格块内且无格编辑态时，主动恢复该格编辑态（`enterTableCellEdit`
 * 同款 effect，不动 selection）——整表回渲染 tile＋目标格编辑面，不再驻留「isActive
 * 且无编辑态 → 什么都不发」的整表源码真空态（decorations.ts `case 'table'` 的兜底
 * 分支保留，本件负责让它在正常链路上不出现）。
 *
 * 窄口径（防扩成「表格永不露源码」）：只认「重配帧 + hybrid + 光标在格 cell 修剪
 * 区间内 + 无编辑态」四条同时成立；光标落分隔行、行尾空隙或表外一律不触发，
 * 源码态照常（当行展开语义不动）。
 *
 * 机理（为什么需要一枚跨重配存活的信号 field）：
 * - mode 不在 state 里（装配闭包 options.mode），compartment 重配后新实例拿不到
 *   旧值；本件把 mode 注册成 facet（随重配进 state），再用一枚**模块级**信号
 *   StateField 记「上一帧 mode」——field 实例跨重配存活（模块级单例，与
 *   M1-268② 后 tableEditField 的实例化相反），重配事务流经它的 update，mode
 *   流转在 apply 阶段即被置位（switchedToHybrid，单帧寿命）。
 * - 这与 M1-268②「field 随装配实例走」不冲突：②禁的是**编辑态值**跨重配存活
 *   （tableEditField 的值是状态，残留即夺焦燃料）；本 field 只存 mode 信号，
 *   不含任何编辑态、不参与装饰，跨重配存活恰是感知重配的机制。
 * - 消费点 = 装配内的 ViewPlugin：重配帧新实例 create（此时 state 已是新装配、
 *   格编辑态已被 app 侧同笔预清），读信号面＋现算格定位，条件全中即排微任务派
 *   一笔恢复 dispatch。create 与 measure 的 read/write 拍都在 CM6 update 窗口内
 *   （6.43 机读实证：窗口内 dispatch 抛「update is not allowed」），微任务是窗口
 *   外最早的合法执行拍，且先于任何渲染步——真空态不成可见帧。
 * - 初装帧天然不触发：EditorState.create 时信号 field create()=null，无「上一帧
 *   mode」即无流转。切标签两腿同样安全：整 state 重建则信号归 null；同 state
 *   compartment 重配则 mode 未变、无流转。
 * - plugin value.update 不需要：只在重配帧 create 一次性判定，普通帧零开销
 *   （信号 field 的 update 每事务一次 O(1) facet 读）。
 */
import { Facet, StateField, type EditorState, type Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import { parseTableSource } from '@md-studio/markdown-core'
import type { EditorMode } from './decorations'
import { tableBlockAt } from './context-menu'
import { parseDocument } from './scan'
import { enterTableCellEdit, resolveTableEditField, type TableCellEditRef } from './table-edit'

/** mode 的 state 注册面：装配时 `previewModeFacet.of(mode)`，重配后新值随 state 可读。 */
export const previewModeFacet = Facet.define<EditorMode, EditorMode | undefined>({
  // 单值语义（combine 取末位；无输入返回 undefined）——无 combine 时 state.facet
  // 返回数组，modeOf 的等值比较会错。
  combine: (values) => values[values.length - 1],
})

interface ModeSignal {
  /** 上一帧 mode（流转检测的基准）。 */
  readonly mode: EditorMode
  /** 仅流转帧为 true 的瞬态标志：下一帧任何事务即清除，防陈旧标志误触发。 */
  readonly switchedToHybrid?: boolean
}

/** 当前 mode：facet 未注册（裸 state 装置）按 hybrid 算，与 PreviewOptions 缺省一致。 */
function modeOf(state: EditorState): EditorMode {
  return state.facet(previewModeFacet) ?? 'hybrid'
}

/**
 * 模块级单例信号 field（跨重配存活的唯一目的见文件头「机理」段）：记上一帧 mode、
 * 标记 source→hybrid 流转帧。非流转帧返回原引用（每事务一次比较，零分配）。
 */
const modeSwitchSignalField = StateField.define<ModeSignal | null>({
  create: () => null,
  update(value, tr) {
    const mode = modeOf(tr.state)
    if (value == null) return { mode } // 初装基线：只记录，无流转
    if (value.mode === mode) return value.switchedToHybrid ? { mode } : value
    return { mode, switchedToHybrid: mode === 'hybrid' }
  },
})

/**
 * pos 所在格的编辑态目标（row/col 与 TableCellEditRef 同一份口径：row 为渲染 tr 序、
 * 分隔行不占位——与写回链 `sourceRowOf` 对齐；cells 相对块源码，绝对位加 block.from，
 * 与装饰层 tableCellSpans 同式）。光标不落任何 cell 修剪区间内（分隔行/行尾空隙/
 * 表外）返回 null，不触发恢复。
 */
function tableCellRefAt(
  state: EditorState,
  pos: number,
  blocksOf: BlocksOf,
): TableCellEditRef | null {
  const blocks = blocksOf(state) ?? parseDocument(state.doc.toString()).blocks
  const block: BlockInfo | null = tableBlockAt(blocks, pos)
  if (!block) return null
  const parsed = parseTableSource(state.doc.sliceString(block.from, block.to))
  if (!parsed) return null
  let row = -1
  for (let i = 0; i < parsed.rows.length; i++) {
    if (i === parsed.delimiterIndex) continue
    row++
    const line = parsed.rows[i]!
    const col = line.cells.findIndex(
      (cell) => block.from + cell.from <= pos && pos <= block.from + cell.to,
    )
    if (col >= 0) return { from: block.from, to: block.to, row, col }
  }
  return null
}

/** 块序列只读钩子（与 tableScrollGuard 同款）：复用装配增量解析，切换帧免二次全量解析。 */
type BlocksOf = (state: EditorState) => readonly BlockInfo[] | null

function queueTableCellEditRestore(
  view: EditorView,
  blocksOf: BlocksOf,
  isAlive: () => boolean,
): void {
  const sig = view.state.field(modeSwitchSignalField, false)
  if (!sig?.switchedToHybrid) return
  if (view.state.field(resolveTableEditField(view.state), false) != null) return
  const ref = tableCellRefAt(view.state, view.state.selection.main.head, blocksOf)
  if (!ref) return
  // CM6 6.43 机读实证（@codemirror/view dist 8018）：measure 的 read/write 拍处于
  // update 窗口内，dispatch 直接抛「update is not allowed while an update is in
  // progress」；plugin create 同样在窗口内。恢复 dispatch 排微任务——update() 的
  // finally 复位 updateState 后微任务即刻执行（同步任务收尾时清空微任务队列，先于
  // 任何渲染步），真空态不成可见帧，且不依赖 rAF 存在。执行拍全条件重算（现场
  // 为准，不用 create 拍快照）；存活旗挡「重配/拆卸竞态下对旧视图 dispatch」
  // （EditorView.destroyed 私有，TS2341 实证，不可直读）。
  queueMicrotask(() => {
    if (!isAlive()) return
    if (modeOf(view.state) !== 'hybrid') return
    if (view.state.field(resolveTableEditField(view.state), false) != null) return
    const live = tableCellRefAt(view.state, view.state.selection.main.head, blocksOf)
    if (live) enterTableCellEdit(view, live)
  })
}

/**
 * B1 装配件（两种 mode 都挂：facet/field 无条件注册，source 装配的 plugin create
 * 见 sig 无流转即零开销早退）。`mode` 是本装配实例的初装值；`blocksOf` 由装配处
 * 传（复用 preview field 增量解析），缺省自解析（裸 state 装置）。
 */
export function modeSwitchRestore(
  options: { mode?: EditorMode; blocksOf?: BlocksOf } = {},
): Extension {
  const blocksOf: BlocksOf = options.blocksOf ?? ((state) => parseDocument(state.doc.toString()).blocks)
  return [
    previewModeFacet.of(options.mode ?? 'hybrid'),
    modeSwitchSignalField,
    ViewPlugin.fromClass(
      class {
        #alive = true
        constructor(view: EditorView) {
          queueTableCellEditRestore(view, blocksOf, () => this.#alive)
        }
        destroy() {
          this.#alive = false
        }
      },
    ),
  ]
}
