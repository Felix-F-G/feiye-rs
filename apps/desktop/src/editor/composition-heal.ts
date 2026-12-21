/**
 * M1-254：组字计数自愈（锋哥 2026-11-29 1.3.1 真机：「新开一个空白文档，鼠标点击非编辑区，
 * 那么就无法写字了。只有切换到别的 tab，再切换回来才行。」）。
 *
 * 机理（#W191 取证）：CM6 的 `inputState.composing` 只在 `compositionend` 归零，`blur`
 * 只清选区范围、不清计数（@codemirror/view dist/index.js:5306-5310）；计数一旦卡在 >0，
 * `ignoreDuringComposition`（同 dist:4699-4703）把之后**所有**按键当组字吃掉——焦点在、
 * 光标在，就是打不出字。点非编辑区那一下把焦点从 contenteditable 拿走时 compositionend
 * 可能不落地，于是卡住；切标签能救活，是因为 `view.setState` 重建了整棵正文 DOM
 * （dist:8143-8144 `docView.destroy(); new DocView(this)`）。
 *
 * 本函数就是「照切标签那一刀」做最小复位：state 一字不动（撤销栈、光标、滚动都在），
 * 只让 DocView 重建、把组字计数从根上归零。调用点两处（都在 MarkdownEditor 里，见
 * `MarkdownEditor.tsx` 的 pointerdown capture 与 handle.focus）：都是「用户要把焦点交回
 * 编辑器」的时刻，不在 CM6 自己的事件处理中间，因此 `setState` 不会撞
 * 「update in progress」。
 */
import type { EditorView } from '@codemirror/view'

/**
 * 组字计数卡住时重建 DocView。返回是否真的动手（调用方可据此决定是否补 focus）。
 *
 * 只在 `view.composing` 为真时动手：正常点击零成本（一次布尔读）。
 */
export function healStuckComposition(view: EditorView): boolean {
  if (!view.composing) return false
  // 两刀都要，缺一不可：
  // ① 直接归零计数——`view.setState` **不新建 `InputState`**（只调 `ensureHandlers`，
  //    dist `:8148`），所以重建 DocView 清不掉这个计数，只有这里写回 -1 才算真复位
  //    （-1＝不在组字，与 InputState 构造值同义，dist `:4574`）。
  // ② 重建 DocView —— 与「切标签能救活」同一刀：`contenteditable`／`tabindex` 等属性
  //    由 `updateAttrs` 重新落下、输入 handler 重新绑一遍（dist `:8143-8151`）。
  resetComposingCount(view)
  const scroller = view.scrollDOM
  // 重建 DocView 期间浏览器可能夹紧 scrollTop（正文节点被整批换掉），先记后还；
  // 再补一拍 rAF——CM6 的 measure 在本函数之后才跑，同步还的值可能被它改回去。
  const top = scroller.scrollTop
  view.setState(view.state)
  scroller.scrollTop = top
  requestAnimationFrame(() => {
    scroller.scrollTop = top
  })
  return true
}

/**
 * 把 CM6 的组字计数写回「不在组字」。
 *
 * `inputState` / `composing` 不在 `@codemirror/view` 的公开类型里（库没给复位 API），
 * 这里用就地声明的结构类型取用，不引依赖、不用 `any`；字段不在（库换实现）就直接放弃，
 * 只留第 ② 刀——失败方向是「回到没这次修复之前」，不会把视图写坏。
 */
function resetComposingCount(view: EditorView): void {
  const inputState = (
    view as unknown as { inputState?: { composing?: unknown; compositionFirstChange?: unknown } }
  ).inputState
  if (!inputState || typeof inputState.composing !== 'number') return
  inputState.composing = -1
  // 「下一笔改动算组字首笔」的标记同属一次组字的中间态（dist `:4576`），一并清掉，
  // 否则复位后的第一次键入可能仍按 compositionstart 之前的中间态记账。
  inputState.compositionFirstChange = null
}
