// @vitest-environment jsdom
/**
 * M1-254 组字计数自愈（锋哥 2026-11-29 1.3.1 真机：「新开一个空白文档，鼠标点击非编辑区，
 * 那么就无法写字了。只有切换到别的 tab，再切换回来才行。」）。
 *
 * 为什么在 MarkdownEditor 这一层：病灶是 CM6 `inputState.composing` 卡在 >0
 * （`ignoreDuringComposition` 把之后所有按键当组字吃掉），复位动作＝`view.setState(view.state)`
 * ——和「切标签能救活」是同一刀。真装配组件（不复制 extensionsOf），只从产品入口走：
 * ① 正文 pointerdown（capture，挂 scrollDOM：正文与下方空白都在里面）；
 * ② handle.focus()（App 点当前标签 / 新建取焦都走它）。
 *
 * `composing` 是 `EditorView` 的只读 getter（@codemirror/view dist/index.js:7921
 * `get composing() { return !!this.inputState && this.inputState.composing > 0 }`），
 * jsdom 里造不出真组字（没有 IME），所以用 `Object.defineProperty` 桩影子它——只是把
 * 「产品读到的那个布尔」钉成 true，不改任何私有字段。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同既有编辑器测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '第一段。\n\n第二段。\n'

/** jsdom 无 PointerEvent 构造器；pointerdown 的 button/bubbles 是 MouseEvent 共享的事件面。 */
function pointerDown(element: Element): void {
  element.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }))
}

/** 把「组字计数卡住」钉成产品读到的那个布尔。 */
function stuckComposing(view: EditorView): void {
  Object.defineProperty(view, 'composing', { configurable: true, value: true })
}

/** 焦点交给编辑器外面一个真按钮（模拟点侧栏/工具栏后焦点离场）。 */
function focusOutside(): void {
  const outside = document.createElement('button')
  outside.type = 'button'
  document.body.appendChild(outside)
  outside.focus()
}

describe('M1-254 组字计数卡住时，把焦点交回编辑器就自愈', () => {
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
      root.render(<MarkdownEditor ref={handle} docKey="m1-254" value={DOC} onChange={() => {}} />)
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

  function focusIsInEditor(): boolean {
    return view.contentDOM.contains(document.activeElement)
  }

  it('组字卡住 + 焦点已离场：点正文一次就重建 DocView 并把焦点交给编辑器', () => {
    focusOutside()
    expect(focusIsInEditor()).toBe(false)
    stuckComposing(view)
    const setState = vi.spyOn(view, 'setState')

    pointerDown(view.contentDOM)

    expect(setState).toHaveBeenCalledTimes(1)
    expect(focusIsInEditor()).toBe(true)
  })

  it('组字卡住时 handle.focus()（点当前标签 / 新建取焦那条路）同样自愈', () => {
    focusOutside()
    stuckComposing(view)
    const setState = vi.spyOn(view, 'setState')

    act(() => {
      handle.current?.focus()
    })

    expect(setState).toHaveBeenCalledTimes(1)
    expect(focusIsInEditor()).toBe(true)
  })

  it('不是组字态时点击不重建（正常点击不能碰 DocView）', () => {
    const setState = vi.spyOn(view, 'setState')

    pointerDown(view.contentDOM)
    pointerDown(view.scrollDOM)

    expect(view.composing).toBe(false)
    expect(setState).not.toHaveBeenCalled()
  })

  it('真组字（计数真、焦点还在编辑器里）点击不重建，交给输入法', () => {
    view.focus()
    expect(view.hasFocus).toBe(true)
    stuckComposing(view)
    const setState = vi.spyOn(view, 'setState')

    pointerDown(view.contentDOM)

    expect(setState).not.toHaveBeenCalled()
  })

  it('复位把真实组字计数归零（setState 只换 DocView，不新建 InputState）', () => {
    // 真实计数（不用 getter 桩）：`inputState.composing = 1` 就是 CM6 记的「组字中」。
    const inputState = (view as unknown as { inputState: { composing: number } }).inputState
    inputState.composing = 1
    expect(view.composing).toBe(true)

    // 先钉住本修复所依赖的库事实：`view.setState` 只调 `inputState.ensureHandlers`
    // （dist `:8148`），**不新建 InputState**——所以光重建 DocView 清不掉这个计数，
    // 锋哥那台机器上「切标签能救活」若真是这条，切标签救的也不是它。归零必须直接写。
    view.setState(view.state)
    expect(view.composing).toBe(true)

    focusOutside()
    const setState = vi.spyOn(view, 'setState')
    pointerDown(view.contentDOM)

    expect(setState).toHaveBeenCalledTimes(1)
    expect(view.composing).toBe(false)
    expect(focusIsInEditor()).toBe(true)
  })
})
