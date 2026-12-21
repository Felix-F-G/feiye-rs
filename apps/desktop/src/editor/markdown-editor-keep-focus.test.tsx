// @vitest-environment jsdom
/**
 * M1-254（#W198 真机腿）：点正文外空白不许被 `scrollDOM` 抢焦。
 *
 * 真机读数（QA 2026-11-29 在 HEAD `e29649ed` 上跑真实 Chromium）：空文档点正文下方空白，
 * pointerdown 结束时 `activeElement` 已是 `.cm-scroller`，下一帧 rAF 仍在它上面，随后键入
 * 10 字 `getMarkdown()` 仍为 `""`。根因是 CM6 给 `scrollDOM` 写了 `tabIndex = -1`
 * （@codemirror/view dist/index.js:7969），浏览器在 **mousedown 的默认动作**里聚焦落点元素，
 * 把我们 pointerdown 里交还 contentDOM 的焦点盖掉。
 *
 * jsdom 没有「默认聚焦动作」，造不出被抢的那一帧；这里能钉住的是修法的**机制面**：
 * 落点在 contentDOM 外 → mousedown 被 `preventDefault`（默认动作被掐），落点在 contentDOM
 * 内 → 一律放行（正文点击／拖选／双击选词靠原生默认动作，不能碰）。真机绿读数另行取证。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '第一段。\n\n第二段。\n'

/** `dispatchEvent` 返回 `!defaultPrevented`：false 就是被掐掉了默认动作。 */
function mouseDown(element: Element, init: MouseEventInit = {}): boolean {
  return element.dispatchEvent(
    new MouseEvent('mousedown', { button: 0, bubbles: true, cancelable: true, ...init }),
  )
}

function focusOutside(): void {
  const outside = document.createElement('button')
  outside.type = 'button'
  document.body.appendChild(outside)
  outside.focus()
}

describe('M1-254 点正文外空白：掐掉 scrollDOM 的默认聚焦', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }

  beforeEach(async () => {
    document.body.innerHTML = ''
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    handle = { current: null }
    await act(async () => {
      root.render(<MarkdownEditor ref={handle} docKey="m1-254-keep" value={DOC} onChange={() => {}} />)
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  })

  afterEach(async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
  })

  it('落点在 scrollDOM（正文下方空白）→ mousedown 默认动作被掐，焦点交给正文', () => {
    focusOutside()
    expect(view.contentDOM.contains(document.activeElement)).toBe(false)
    const setState = vi.spyOn(view, 'setState')

    const notPrevented = mouseDown(view.scrollDOM)

    expect(notPrevented).toBe(false)
    expect(view.contentDOM.contains(document.activeElement)).toBe(true)
    // 取焦不该顺手重建 DocView（那是组字自愈的活，只有焦点离场且计数卡住才做）
    expect(setState).not.toHaveBeenCalled()
  })

  it('落点在 contentDOM 内 → 不拦事件，照常交给 CM6（正文点击／拖选／双击选词不能碰）', () => {
    focusOutside()
    let seenByContentHandler = false
    view.contentDOM.addEventListener(
      'mousedown',
      () => {
        seenByContentHandler = true
      },
      { once: true },
    )

    mouseDown(view.contentDOM)

    expect(seenByContentHandler).toBe(true)
    expect(view.contentDOM.contains(document.activeElement)).toBe(true)
  })

  it('右键／中键落点不掐默认动作（右键菜单、中键粘贴各有既有语义）', () => {
    expect(mouseDown(view.scrollDOM, { button: 2 })).toBe(true)
    expect(mouseDown(view.scrollDOM, { button: 1 })).toBe(true)
  })

  it('真组字（焦点还在编辑器里）点正文外空白不重建 DocView', () => {
    view.focus()
    expect(view.hasFocus).toBe(true)
    Object.defineProperty(view, 'composing', { configurable: true, value: true })
    const setState = vi.spyOn(view, 'setState')

    mouseDown(view.scrollDOM)

    expect(setState).not.toHaveBeenCalled()
  })
})
