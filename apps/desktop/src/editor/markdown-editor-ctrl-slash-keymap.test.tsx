// @vitest-environment jsdom
/**
 * M1-236 真缺陷回归：Ctrl+/ 不许再改文档正文。
 *
 * 缺陷（2026-11-29 定位）：产品 keymap 展开了 `@codemirror/commands` 的
 * `defaultKeymap`，其中一条是 `{key:"Mod-/", run: toggleComment}`；lang-markdown 的
 * `commentTokens` 是 `{block:{open:"<!--", close:"-->"}}`。编辑器有焦点时按 Ctrl+/，
 * CM6 先跑 toggleComment、把光标所在行包成 `<!-- … -->` 并 preventDefault——文件里真写进
 * 注释（源码模式存盘即污染正文，hybrid 下该段还不再渲染）。而 Ctrl+/ 在产品里是 M1-236 的
 * 「切源码/混合视图」，所以一次按键干了两件事。
 *
 * 修法（票面钉死）：产品 keymap 里把 `Mod-/` 这一条从 defaultKeymap 过滤掉，Ctrl+/ 只归
 * App 侧 window 监听。本文件只钉产品 view 这一半：真实 contentDOM keydown 路径
 * （不手造事务，M1-10 先例），断言文档**逐字节不变**且不含 `<!--`。
 *
 * 装置说明：jsdom 无布局，CM6 measure 会走 `Range.getClientRects`，补空实现；
 * key 用真键盘上报的 `'/'`（Ctrl 不改字符名），与 redo-keymap 那份头注同口径。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（multiselect 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = 'aaa\n\nbbb\n\nccc\n'

/** 真实 keydown 路径：派发到 contentDOM（CM6 `handleKeyEvents` 的挂载点）。 */
function fireCtrlSlash(view: EditorView): void {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: '/',
    code: 'Slash',
    ctrlKey: true,
    shiftKey: false,
  })
  view.contentDOM.dispatchEvent(event)
}

describe('M1-236 Ctrl+/：CM6 的 Mod-/（toggleComment）不许改写正文', () => {
  let root: Root | null = null
  let container: HTMLDivElement | null = null

  afterEach(async () => {
    const current = root
    root = null
    if (current) {
      await act(async () => {
        current.unmount()
      })
    }
    container?.remove()
    container = null
    document.body.innerHTML = ''
  })

  /** 挂真装配组件（不复制 extensionsOf 列表——复制品测不出接线缺口）。 */
  async function mountEditor(): Promise<EditorView> {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <MarkdownEditor ref={handle} docKey="m1-236-ctrl-slash" value={DOC} onChange={() => {}} />,
      )
    })
    const view = handle.current?.getView()
    if (!view) throw new Error('产品 view 未挂载（getView() 为 null）')
    return view
  }

  it('光标在 bbb 行内按 Ctrl+/：文档逐字节不变、不含注释包装', async () => {
    const view = await mountEditor()
    // 光标落在第三行「bbb」行尾（pos 8）——真机探针同一位置
    await act(async () => {
      view.dispatch({ selection: { anchor: 8 } })
    })
    await act(async () => {
      view.focus()
      fireCtrlSlash(view)
    })

    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.doc.toString()).not.toContain('<!--')
  })
})
