// @vitest-environment jsdom
/**
 * m1-288 产品接线回归（Host #W582）：`extensionsOf` 真的挂了 `plainTextPaste()`、
 * 编辑器初始化真的注入了 reader（`window.host.clipboard.readTextSync`）。
 *
 * 钉三件事，且都走**真装配组件**（不复制 extensionsOf——复制品测不出接线缺口）：
 * ① 键路径：Ctrl+Shift+V → 命令 arm 一次性开关 → `paste` 事件由 plain 腿取
 *    `text/plain` 原文插入并 preventDefault；剪贴板里同时有 `text/html` 也只落
 *    纯文本原文（一次插入、不转 Markdown）；
 * ② 菜单路径：没有 `paste` 事件，只有命令 arm → 250ms 兜底读注入的 reader 插一次；
 * ③ 未接线（没有 `window.host`）：兜底腿读不到东西时**不插、不抛**。
 *
 * 装置照 `markdown-editor-ctrl-slash-keymap.test.tsx`：jsdom 无布局，补
 * `Range.getClientRects`；keydown 派发到 contentDOM（CM6 `handleKeyEvents` 挂载点）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（其余编辑器测试同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = 'A\n'

/** 真实键盘形状：Ctrl+Shift+V（Typora 原键，与非 mac 的 `Ctrl-Shift-v` 同义）。 */
function firePastePlainKey(view: EditorView): void {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    key: 'v',
    code: 'KeyV',
    ctrlKey: true,
    shiftKey: true,
  })
  view.contentDOM.dispatchEvent(event)
}

/** jsdom 没有 ClipboardEvent 的可用实现，按真实粘贴形状造最小替身。 */
function pasteEventOf(payload: { plain: string; html?: string }, files: File[] = []): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: {
      files,
      getData: (type: string): string => {
        if (type === 'text/plain') return payload.plain
        if (type === 'text/html') return payload.html ?? ''
        return ''
      },
    },
  })
  return event
}

describe('m1-288 粘贴为纯文本：产品接线（键路径与菜单兜底各只落一次字）', () => {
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
    delete (window as Window & { host?: unknown }).host
  })

  async function mountEditor(): Promise<{ view: EditorView; text: () => string }> {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    let latest = DOC
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <MarkdownEditor
          ref={handle}
          docKey="m1-288-plain-paste"
          value={DOC}
          onChange={(text) => {
            latest = text
          }}
        />,
      )
    })
    const view = handle.current?.getView()
    if (!view) throw new Error('产品 view 未挂载（getView() 为 null）')
    return { view, text: () => latest }
  }

  it('键路径：Ctrl+Shift+V 后同一次粘贴只取 text/plain 原文（html 腿让路）', async () => {
    const { view } = await mountEditor()
    await act(async () => {
      view.dispatch({ selection: { anchor: 0 } })
    })

    firePastePlainKey(view)
    // 真实浏览器里 paste 事件紧跟着 keydown 到（同一输入任务）；这里同步派发。
    view.contentDOM.dispatchEvent(
      pasteEventOf({ plain: '**not bold**', html: '<p><strong>not bold</strong></p>' }),
    )

    // 恰好一次插入：原文逐字节在首位，且没有任何 HTML→Markdown 转换产物。
    expect(view.state.doc.toString()).toBe(`**not bold**${DOC}`)
  })

  it('菜单路径：只 arm 命令、没有 paste 事件 → 250ms 兜底经注入 reader 插一次', async () => {
    const readTextSync = vi.fn(() => 'menu `plain` text')
    ;(window as Window & { host?: unknown }).host = { clipboard: { readTextSync } }
    const { view } = await mountEditor()
    await act(async () => {
      view.dispatch({ selection: { anchor: 0 } })
    })

    firePastePlainKey(view) // 命令只置开关；下面不派发 paste 事件＝菜单路径
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })

    expect(readTextSync).toHaveBeenCalledTimes(1)
    expect(view.state.doc.toString()).toBe(`menu \`plain\` text${DOC}`)
  })

  it('未接线：没有 window.host 时兜底腿什么也不插、不抛错', async () => {
    const { view } = await mountEditor()
    firePastePlainKey(view)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))
    })

    expect(view.state.doc.toString()).toBe(DOC)
  })
})
