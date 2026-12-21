// @vitest-environment jsdom
/**
 * M1-87 产品接线回归：**设置里的打字机模式开关真的接到了编辑器的 state 上**。
 *
 * 滚动语义本身在 Core 的 `typewriter-mode.test.ts`（居中/死区/clamp/关闭不跳/零开销，
 * 15 条）；这里只钉 Host 的接线事实，且装真装配组件（不复制 extensionsOf——
 * 复制品测不出「开关没接」）。
 *
 * 观察点用 Core 的只读入口 `typewriterModeOn(state)`：打字机模式没有 DOM 产物
 * （专注模式能断 `md-focus-dim`），jsdom 里 `coordsAtPos` 返 null、`scrollTop` 恒 0，
 * 所以「开关值真的进了 StateField」只能从 state 里读。
 *
 * 这套断言同时是「裸传 effect」那条坑的守卫：`view.dispatch(setTypewriterMode.of(x))`
 * 会被 CM6 静默丢掉、不报错，开关永远不翻——那样下面每一条都会红。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { typewriterModeOn } from '@md-studio/editor-core'
import type { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（同 focus-mode 测试）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# 标题\n\n第一段。\n\n第二段。\n'

describe('M1-87 产品接线：打字机模式（settings → 编辑器滚动扩展）', () => {
  let root: Root
  let container: HTMLDivElement
  let view: EditorView
  let handle: { current: MarkdownEditorHandle | null }

  beforeEach(() => {
    document.body.innerHTML = ''
    root = undefined as unknown as Root
    container = undefined as unknown as HTMLDivElement
    handle = undefined as unknown as { current: MarkdownEditorHandle | null }
  })

  afterEach(async () => {
    await act(async () => {
      root?.unmount()
    })
    container?.remove()
  })

  async function render(typewriterMode: boolean, docKey = 'm1-87', value = DOC): Promise<void> {
    container ??= document.createElement('div')
    if (!container.isConnected) document.body.appendChild(container)
    root ??= createRoot(container)
    handle ??= { current: null }
    await act(async () => {
      root.render(
        <MarkdownEditor
          ref={handle}
          docKey={docKey}
          value={value}
          onChange={() => {}}
          typewriterMode={typewriterMode}
        />,
      )
    })
    const current = handle.current?.getView()
    if (!current) throw new Error('产品 view 未挂载（getView() 为 null）')
    view = current
  }

  it('开关值进 state：挂载时开＝true、关＝false（默认不开，不悄悄开）', async () => {
    await render(true)
    expect(typewriterModeOn(view.state)).toBe(true)

    await render(false)
    expect(typewriterModeOn(view.state)).toBe(false)
  })

  it('同一个 view 上翻转设置：开→关→开，state 跟着走（effect 必须包进 transaction spec）', async () => {
    await render(false)
    expect(typewriterModeOn(view.state)).toBe(false)

    await render(true)
    expect(typewriterModeOn(view.state)).toBe(true)

    await render(false)
    expect(typewriterModeOn(view.state)).toBe(false)

    await render(true)
    expect(typewriterModeOn(view.state)).toBe(true)
  })

  it('开态下切标签：新标签的 state 也带开关（每标签一份 EditorState，只在挂载时派发会静默失效）', async () => {
    await render(true)
    await render(true, '另一个标签')
    expect(typewriterModeOn(view.state)).toBe(true)
    await render(true)
    expect(typewriterModeOn(view.state)).toBe(true)
  })

  it('开态下重载同一文档（M1-7 reloadDocument）：新 state 建完仍带开关', async () => {
    await render(true)
    expect(typewriterModeOn(view.state)).toBe(true)
    // 重载＝dispose + switchTo：新 EditorState 里 field 是关闭态，不按当前设置补派发
    // 就会「设置里开着、界面不跟随」（与 M1-86 同款真缺口）。
    await act(async () => {
      handle.current?.reloadDocument('m1-87', DOC)
    })
    expect(typewriterModeOn(view.state)).toBe(true)
  })

  it('开态下整体换文本（setText）：不把开关状态弄丢', async () => {
    await render(true, 'm1-87', '')
    expect(typewriterModeOn(view.state)).toBe(true)
    await act(async () => {
      handle.current?.setText(DOC)
    })
    expect(typewriterModeOn(view.state)).toBe(true)
  })

  it('关态挂载：扩展照常在位，但不许悄悄开（零开销由 Core 的 listener 守卫保证）', async () => {
    await render(false)
    expect(typewriterModeOn(view.state)).toBe(false)
    // 移动光标也不许自己翻开关
    await act(async () => {
      view.dispatch({ selection: { anchor: 2 } })
    })
    expect(typewriterModeOn(view.state)).toBe(false)
  })
})
