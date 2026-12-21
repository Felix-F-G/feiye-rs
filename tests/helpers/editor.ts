/**
 * CM6 测试辅助（jsdom 环境）。
 *
 * 用法：测试文件顶部加 `// @vitest-environment jsdom`，然后
 *   const ed = createEditor('**粗体**', [markdown(), livePreview()])
 *   ed.setSelection(2)
 *   expect(ed.visibleText()).toContain('粗体')
 *   ed.destroy()
 *
 * 只暴露用户可见的观察点，不暴露任何插件内部状态。
 */
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export interface TestEditor {
  readonly view: EditorView
  /** 以用户看到的 DOM 文本为准（widget 的文本也算）。 */
  visibleText(): string
  /** 当前文档内容。 */
  doc(): string
  /** 设置选区；`to` 省略时为光标。 */
  setSelection(from: number, to?: number): void
  /** 在当前位置插入文本，走真实事务路径。 */
  insert(text: string): void
  /** 用一次事务替换整个文档（模拟打开文件 / 外部变更）。 */
  replaceDoc(doc: string): void
  destroy(): void
}

export function createEditor(doc: string, extensions: Extension = []): TestEditor {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  })

  return {
    view,
    visibleText: () => view.dom.textContent ?? '',
    doc: () => view.state.doc.toString(),
    setSelection(from, to = from) {
      view.dispatch({ selection: { anchor: from, head: to } })
    },
    insert(text) {
      view.dispatch(view.state.replaceSelection(text))
    },
    replaceDoc(next) {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: next },
      })
    },
    destroy: () => view.destroy(),
  }
}

/**
 * 等一帧，让 ViewPlugin 的 requestAnimationFrame 生效。
 * jsdom 没有真实布局，这里只用于让插件跑完，不用于测时间。
 */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}
