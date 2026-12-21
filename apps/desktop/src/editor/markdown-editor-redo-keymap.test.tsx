// @vitest-environment jsdom
/**
 * M1-81 Windows 重做键位回归：Ctrl+Shift+Z 在产品 view 执行 redo。
 *
 * 缺陷（锋哥 0.8.1 真机，2026-11-17）：@codemirror/commands@6.11.1 `historyKeymap`
 * 的重做别名 `{key:"Mod-y", mac:"Mod-Shift-z"}` 使 Ctrl+Shift+Z 只存在于 mac，
 * `{linux:"Ctrl-Shift-z"}` 只在 linux——Windows 上重做只剩 Ctrl+Y，Ctrl+Shift+Z
 * 无任何绑定（Ctrl+Y 正常， Chief 复核）。修法＝产品 keymap 显式追加
 * `{key:"Mod-Shift-z", run: redo}`（票面修法节），本文件红测先行。
 *
 * 平台语义显式钉死（票面验收①，不依赖容器实际平台）：@codemirror/view 与
 * w3c-keyname 都在**模块加载时**读一次 `navigator.platform` 定平台，之后不再看。
 * `vi.hoisted` 在任何 import 求值前把 platform 钉成 "Win32"，于是
 * buildKeymap 的 currentPlatform="win"：linux 别名被跳过、mac 别名不生效——
 * 红测在 linux 容器上同样复现 Windows 真机缺口，不靠「容器恰好不是 mac」。
 *
 * 键序按真机上报建模（tests/e2e/README.md 键序装置注记：键名一律大写）：
 * - Ctrl+Shift+Z 真键盘上报 `key:'Z'`（Shift 作用于字母）。CM6 对单字符键
 *   首试丢 Shift 前缀（modifiers(name, event, !isChar)），首查 `Ctrl-Z` 不中后
 *   走 w3c-keyname base 表兜底（base[90]='z'）拼出 `Ctrl-Shift-z`。小写 `key:'z'`
 *   会在首查直接命中 `Ctrl-z`=undo——探针假象，M1-64 实证，禁用。
 * - jsdom 不派生 legacy keyCode（恒 0），兜底表查不到；按真机 KeyZ=90 补
 *   （真键盘 Chromium 同值）。性质同 multiselect 测试补 getClientRects：jsdom
 *   装置桩，不是伪造事件路径——keydown 仍走 contentDOM 真实监听者（M1-10 先例，
 *   不手造事务）。
 *
 * 三条钉：① Ctrl+Shift+Z 重做（本票红→绿）；② Ctrl+Z 撤销不回归；
 * ③ Ctrl+Y 重做不回归（修一条不废一条，票面验收②）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

vi.hoisted(() => {
  // vitest 变换会把本块提升到所有 import 求值之前（先于 @codemirror/view 模块加载），理由见头注。
  Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true })
})

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（multiselect 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = 'hello'

/** 真实 keydown 路径：dispatch 到 contentDOM（CM6 handleKeyEvents 的挂载点）。 */
function fireKey(
  view: EditorView,
  init: { key: string; ctrlKey?: boolean; shiftKey?: boolean; code?: string; keyCode?: number },
): void {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: init.key,
    code: init.code,
    ctrlKey: init.ctrlKey ?? false,
    shiftKey: init.shiftKey ?? false,
  })
  if (init.keyCode !== undefined) {
    Object.defineProperty(event, 'keyCode', { value: init.keyCode })
  }
  view.contentDOM.dispatchEvent(event)
}

/** 键入一个字符（真实事务、userEvent 与 CM6 输入路径同值），进撤销栈。 */
function typeChar(view: EditorView, insert: string): void {
  const at = view.state.doc.length
  view.dispatch({ changes: { from: at, to: at, insert }, userEvent: 'input.type' })
}

describe('M1-81 Windows 重做键位（Ctrl+Shift+Z，平台语义显式 win）', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
  })

  /** 挂真装配组件（不复制 extensionsOf 列表——复制品测不出接线缺口）。 */
  async function mountEditor(): Promise<void> {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root.render(<MarkdownEditor ref={handle} docKey="m1-81" value={DOC} onChange={() => {}} />)
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  it('Ctrl+Shift+Z 重做（Windows 语义；修复前必红）', async () => {
    await mountEditor()
    typeChar(view, '!')
    expect(view.state.doc.toString()).toBe('hello!')
    fireKey(view, { key: 'z', ctrlKey: true, code: 'KeyZ' })
    expect(view.state.doc.toString()).toBe('hello')
    fireKey(view, { key: 'Z', ctrlKey: true, shiftKey: true, code: 'KeyZ', keyCode: 90 })
    expect(view.state.doc.toString()).toBe('hello!')
  })

  it('Ctrl+Y 重做不回归（修一条不废一条）', async () => {
    await mountEditor()
    typeChar(view, '!')
    fireKey(view, { key: 'z', ctrlKey: true, code: 'KeyZ' })
    expect(view.state.doc.toString()).toBe('hello')
    fireKey(view, { key: 'y', ctrlKey: true, code: 'KeyY' })
    expect(view.state.doc.toString()).toBe('hello!')
  })

  it('Ctrl+Z 撤销不回归', async () => {
    await mountEditor()
    typeChar(view, '!')
    fireKey(view, { key: 'z', ctrlKey: true, code: 'KeyZ' })
    expect(view.state.doc.toString()).toBe('hello')
  })
})
