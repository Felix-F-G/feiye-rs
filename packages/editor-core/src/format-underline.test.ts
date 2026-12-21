// @vitest-environment jsdom
/**
 * m1-286 下划线 `Ctrl+U`（命令侧与键位侧）。
 *
 * 两件事分开钉：
 * 1. 命令语义＝Typora 形态：选区包 `<u>…</u>`、空选区插 `<u></u>` 光标居中、已在
 *    `<u>…</u>` 内再按一次脱壳；多行选区仍是一对标签包整段。
 * 2. 键位＝产品键必须压过 CM6 的 `Mod-u → undoSelection`。注意实证：那条在
 *    `@codemirror/commands` 6.11.1 dist `:573` 的 **historyKeymap** 里（票面写的
 *    defaultKeymap 是笔误），两套都由 `MarkdownEditor.tsx` 挂在默认优先级，
 *    与装配顺序无关地压过它＝本文件第 6、7 条（对照组先证默认键在本装置里真会响应）。
 */
import { EditorSelection, EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { DEFAULT_COMMANDS, commandByName, commandRegistry } from './commands'
import { editingKeymap } from './edit'
import { shortcuts } from './shortcuts'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

interface Harness {
  readonly view: EditorView
  readonly doc: string
  readonly selection: { readonly from: number; readonly to: number; readonly empty: boolean; readonly head: number }
}

/** 命令只读 `view.state` / `view.dispatch`，不需要真 DOM。 */
function run(name: string, doc: string, anchor: number, head = anchor): Harness & { handled: boolean } {
  const command = commandByName(name)
  expect(command, `未知命令 ${name}`).toBeDefined()
  let state = EditorState.create({ doc, selection: { anchor, head } })
  const view = {
    get state() {
      return state
    },
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      state = state.update(spec).state
    },
  } as unknown as EditorView
  const handled = command!.run(view)
  return {
    view,
    handled,
    get doc() {
      return state.doc.toString()
    },
    get selection() {
      return state.selection.main
    },
  }
}

/** 与 `MarkdownEditor.tsx` 同序挂载：CM6 默认键位在前，产品键位（Prec.high）在后。 */
function defaultExtensions(): Extension[] {
  return [history(), keymap.of([...defaultKeymap, ...historyKeymap]), markdown({ addKeymap: false }), editingKeymap()]
}

function view(extensions: readonly Extension[], doc: string, anchor: number, head = anchor): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, selection: { anchor, head }, extensions }),
    parent: document.body,
  })
}

/** 一次真实语义的 Ctrl+U keydown（`key:'u'`、`code:'KeyU'`、`keyCode:85`）。 */
function pressCtrlU(editor: EditorView): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'u',
    code: 'KeyU',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  Object.defineProperty(event, 'keyCode', { get: () => 85 })
  editor.contentDOM.dispatchEvent(event)
  return event
}

describe('m1-286 命令 format.underline：Typora 形态', () => {
  test('有选区：`hello` 两侧包 `<u>`/`</u>`，选区覆盖正文', () => {
    const result = run('format.underline', 'hello', 0, 5)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('<u>hello</u>')
    expect([result.selection.from, result.selection.to]).toEqual([3, 8])
  })

  test('空选区：插 `<u></u>`，光标落在中间', () => {
    const result = run('format.underline', 'x', 1)
    expect(result.doc).toBe('x<u></u>')
    expect(result.selection.empty).toBe(true)
    expect(result.selection.head).toBe(4)
  })

  test('已在 `<u>…</u>` 内再按一次：脱壳，文字还在', () => {
    const result = run('format.underline', '<u>hi</u>', 3, 5)
    expect(result.doc).toBe('hi')
    expect([result.selection.from, result.selection.to]).toEqual([0, 2])
  })

  test('多行选区：一对标签包整段（不逐行各包一层）', () => {
    const result = run('format.underline', '甲\n乙', 0, 3)
    expect(result.doc).toBe('<u>甲\n乙</u>')
  })

  test('命令在册：label 下划线、键 Ctrl-u 且全表恰一次', () => {
    const command = commandByName('format.underline')
    expect(command?.label).toBe('下划线')
    expect(command?.key).toBe('Ctrl-u')
    expect(DEFAULT_COMMANDS.filter((entry) => entry.key === 'Ctrl-u').length).toBe(1)
    // 菜单顺序口径（票面第 3 条）：在「行内代码」之后、「高亮」之前。
    const names = DEFAULT_COMMANDS.map((entry) => entry.name)
    expect(names.indexOf('format.underline')).toBe(names.indexOf('format.inlineCode') + 1)
    expect(names.indexOf('format.underline')).toBe(names.indexOf('format.highlight') - 1)
    expect(commandRegistry().keyFor('format.underline')).toBe('Ctrl-u')
  })
})

describe('m1-286 键位 Ctrl+U：产品键压过 CM6 默认 Mod-u → undoSelection', () => {
  test('对照组：只有 CM6 默认键位时，Ctrl+U 确实走 undoSelection（撤掉选区变更）', () => {
    const editor = view(defaultExtensions(), 'abc', 0)
    // 制造一次可被 undoSelection 撤销的选区变更（初始选区不进历史）。
    editor.dispatch({ selection: EditorSelection.single(0, 3), userEvent: 'select' })
    expect(editor.state.selection.main.empty).toBe(false)
    pressCtrlU(editor)
    // 默认键真的响应了：选区被撤销回光标，文档一字未动。
    expect(editor.state.doc.toString()).toBe('abc')
    expect(editor.state.selection.main.empty).toBe(true)
    editor.destroy()
  })

  test('产品装配：Ctrl+U 插 `<u>`，不撤销选区；默认键被压过（文档与选区都证明）', () => {
    const editor = view([...defaultExtensions(), shortcuts()], 'abc', 0)
    editor.dispatch({ selection: EditorSelection.single(0, 3), userEvent: 'select' })
    const event = pressCtrlU(editor)
    expect(editor.state.doc.toString()).toBe('<u>abc</u>')
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([3, 6])
    expect(event.defaultPrevented).toBe(true)
    editor.destroy()
  })
})
