/**
 * 字体到达 / widget 异步出尺寸后的重测与滚动补偿（ADR-0001「适配与生命周期」第 6 条）。
 *
 * `ctx.requestMeasure()` 走这里，不是裸 `view.requestMeasure()`：
 * 在测量帧开始前记下锚点块顶与 `scrollTop`，在**同一个** `requestMeasure` 的 write 回调里
 * 按块高差修 `scrollDOM.scrollTop`——与 `adjustScrollForAnchor` 共用同一套数学。
 * widgets 只发请求，不碰 `view.scrollDOM`。
 */
import type { EditorView } from '@codemirror/view'
import { adjustScrollForAnchor, type BlockBox } from './anchor'

function topBox(from: number, top: number): BlockBox {
  return { from, top, height: 0 }
}

/** 锚点 = 光标所在行；无光标（不该发生）时用文档首行。 */
function anchorFrom(view: EditorView): number {
  return view.lineBlockAt(view.state.selection.main.head).from
}

/** 在下一个测量帧里保持锚点块的视口相对位置。同帧内多次调用只留一次补偿。 */
export function requestMeasureKeepingAnchor(view: EditorView): void {
  const from = anchorFrom(view)
  const beforeTop = view.lineBlockAt(from).top
  const scrollTop = view.scrollDOM.scrollTop

  view.requestMeasure({
    read: () => undefined,
    write: () => {
      const result = adjustScrollForAnchor({
        anchorFrom: from,
        scrollTop,
        before: [topBox(from, beforeTop)],
        after: [topBox(from, view.lineBlockAt(from).top)],
      })
      if (result.delta !== 0) view.scrollDOM.scrollTop = result.scrollTop
    },
  })
}
