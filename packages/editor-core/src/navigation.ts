/**
 * 大纲 / 搜索 / TOC 的跳转入口：把 offset 变成选区 + 滚动到位。
 *
 * 包一层是为了以后加「展开目标块、滚动锚定校正」时外壳不用改（Design §1.2）。
 */
import type { EditorView } from '@codemirror/view'

export function goToBlock(view: EditorView, from: number): boolean {
  if (!Number.isFinite(from)) return false
  const pos = Math.max(0, Math.min(view.state.doc.length, Math.round(from)))
  view.dispatch({
    selection: { anchor: pos },
    scrollIntoView: true,
    userEvent: 'select.outline',
  })
  view.focus()
  return true
}
