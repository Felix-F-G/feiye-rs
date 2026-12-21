/**
 * M1-181：视口空白点击兜底。
 *
 * 机理（Chief 裁定方案一，2026-11-23）：theme.ts 压掉 `.cm-content` 的
 * `minHeight:100%` 后，content 高度回归真实值，短文档下不再撑满视口。CM6 的全部
 * 事件 handler 挂在 contentDOM（@codemirror/view 6.43.15 dist/index.js:4630
 * `dom = view.contentDOM`），content 之下的视口空白点击不再经过任何 CM6 handler。
 * 本扩展在 scrollDOM 上接住这一部分，复刻压掉前的「点空白聚焦」语义。
 *
 * 钳制等价性（Chief 令四件之一）：不自己算钳制，直接转发 `view.posAtCoords(
 * {x, y}, false)`——CM6 内部（dist/index.js:3854）对 `yOffset > docHeight` 返回
 * `doc.length`、`yOffset < 0` 返回 `0`，与压掉 min-height 前点击空白走的是同一段
 * 内建代码，x 方向与精确度语义同源等价。
 *
 * 边界（空白区四类手势接与不接，Chief 2026-11-24 双轴后裁定；账记票面 §残差口径）：
 * - 背景：压掉 min-height 前，视口下方空白被 `min-height:100%` 撑进 contentDOM，
 *   手势由内建接；压掉后该区落到 contentDOM 外（CM6 handler 全挂 contentDOM，
 *   dist/index.js:4630），内建不再接。
 * - 接：primary button（`button === 0`）无 Ctrl/Alt/Meta 的 pointerdown＝设光标；
 *   Shift+primary＝扩选到落点（anchor 取现有选区起点；纯光标时 anchor==head，即
 *   「从光标起选」——复刻压掉 min-height 前内建 shift-click 的语义）。
 * - 不接＝已知残差：拖拽起手、双击选词、右键/中键菜单——下方空白无内容可选中，
 *   接右键要动 context-menu 挂点，风险大于收益；Ctrl/Alt/Meta 各有既有语义，放行。
 * - target 在 contentDOM 内（含所有 widget 内）一律不接——CM6 内建 mousedown 与
 *   既有 mousedown 通道（blockSourceEdit / tableMouseSelection / contextMenu）
 *   一字不动。
 * - 组合输入（IME）期间不接：`view.composing` 为真时放行，避免与组合同帧交错。
 * - 不 `preventDefault`、不 `stopPropagation`，只 focus ＋ 设光标/扩选，Host 层
 *   监听与浏览器原生行为不受影响。
 * - 纯事件驱动：不加轮询、不挂 ResizeObserver、不对 `.cm-content` 动态写样式
 *   再读（布局写读交替禁区）。
 */
import { EditorSelection } from '@codemirror/state'
import { ViewPlugin, type EditorView } from '@codemirror/view'

/**
 * 空白 pointerdown 的接管判定与动作。返回是否接管（仅供单测断言；壳层不依赖）。
 *
 * 「在 content 外」按 `contentDOM.contains(target)` 判：gutter（scroller 内、
 * content 外）若未来启用，落点 y 仍由 `posAtCoords` 钳到对应行，语义兼容。
 */
export function handleBlankPointerDown(view: EditorView, event: PointerEvent): boolean {
  if (event.button !== 0) return false
  // Ctrl/Alt/Meta 各有既有语义（Ctrl+单击、Alt 拖拽、Meta 系统手势），放行不接；
  // Shift 是扩选语义，不在此拦——pos 解析后在下面按 shiftKey 分派
  // （Chief 2026-11-24 裁定，见文件头注「边界」）。
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  if (view.composing) return false
  const target = event.target
  if (!(target instanceof Node)) return false
  if (view.contentDOM.contains(target)) return false
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false)
  if (pos == null) return false
  if (event.shiftKey) {
    // Shift+点空白＝扩选：anchor 取现有选区起点（纯光标时 anchor==head，即「从光标
    // 起选」），head 落 pos——与内建 shift-click 同语义（Chief 2026-11-24 定）。
    const main = view.state.selection.main
    view.dispatch({
      selection: EditorSelection.range(main.anchor, pos),
      // 扩选同样不把光标拽着滚动条跳（与 toggleTaskRange 同一口径）。
      scrollIntoView: false,
    })
    view.focus()
    return true
  }
  view.dispatch({
    selection: EditorSelection.cursor(pos),
    // 点空白不该把光标拽着滚动条跳（与 toggleTaskRange 同一口径）。
    scrollIntoView: false,
  })
  view.focus()
  return true
}

/** 挂 scrollDOM 的薄壳：监听生命周期跟 ViewPlugin 走，逻辑全在上面纯函数里。 */
export function blankClickFocus() {
  return ViewPlugin.fromClass(
    class {
      constructor(view: EditorView) {
        const onPointerDown = (event: PointerEvent): void => {
          handleBlankPointerDown(view, event)
        }
        view.scrollDOM.addEventListener('pointerdown', onPointerDown)
        this.destroy = () => view.scrollDOM.removeEventListener('pointerdown', onPointerDown)
      }

      destroy: () => void
    },
  )
}
