// @vitest-environment jsdom
/**
 * m1-289 选中当前格式文本 `Ctrl+E`（命令侧＋高亮让键）。
 *
 * 判定口径按票面写死：光标在格式**内容**里 → 选中内容（不含定界符）；嵌套取最内层；
 * 无格式（或跨行选区）→ 不动选区、返 false、不 preventDefault，让键位链下落。
 * `format.highlight` 同时让出 `Ctrl-e`（零键，只留菜单），全表只剩一条 `Ctrl-e`。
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
  readonly handled: boolean
  readonly doc: string
  readonly selection: { readonly from: number; readonly to: number; readonly empty: boolean; readonly head: number }
}

function run(doc: string, anchor: number, head = anchor): Harness {
  const command = commandByName('format.selectFormatText')
  expect(command, '未知命令 format.selectFormatText').toBeDefined()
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
    handled,
    get doc() {
      return state.doc.toString()
    },
    get selection() {
      return state.selection.main
    },
  }
}

function view(doc: string, anchor: number, head = anchor): EditorView {
  const extensions: Extension[] = [
    history(),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    markdown({ addKeymap: false }),
    editingKeymap(),
    shortcuts(),
  ]
  return new EditorView({
    state: EditorState.create({ doc, selection: { anchor, head }, extensions }),
    parent: document.body,
  })
}

function pressCtrlE(editor: EditorView): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'e',
    code: 'KeyE',
    ctrlKey: true,
    bubbles: true,
    cancelable: true,
  })
  Object.defineProperty(event, 'keyCode', { get: () => 69 })
  editor.contentDOM.dispatchEvent(event)
  return event
}

describe('m1-289 format.selectFormatText：识别行内格式并选中内容', () => {
  test('加粗：光标在 `**粗体**` 中间 → 选中 `粗体`，不含 `**`', () => {
    const result = run('**粗体**', 3)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('**粗体**')
    expect([result.selection.from, result.selection.to]).toEqual([2, 4])
  })

  test('斜体：`*斜体*` → 选中 `斜体`', () => {
    expect([run('*斜体*', 2).selection.from, run('*斜体*', 2).selection.to]).toEqual([1, 3])
  })

  test('删除线：`~~删除线~~` → 选中 `删除线`', () => {
    const result = run('~~删除线~~', 3)
    expect([result.selection.from, result.selection.to]).toEqual([2, 5])
  })

  test('行内代码：`` `码` `` → 选中 `码`', () => {
    const result = run('`码`', 1)
    expect([result.selection.from, result.selection.to]).toEqual([1, 2])
  })

  test('高亮：`==高亮==` → 选中 `高亮`', () => {
    const result = run('==高亮==', 2)
    expect([result.selection.from, result.selection.to]).toEqual([2, 4])
  })

  test('下划线：`<u>下划线</u>` → 选中 `下划线`，不含标签', () => {
    const result = run('<u>下划线</u>', 4)
    expect([result.selection.from, result.selection.to]).toEqual([3, 6])
  })

  test('上标／下标：`^上^`、`~下~` → 各选中内容', () => {
    const sup = run('^上^', 1)
    expect([sup.selection.from, sup.selection.to]).toEqual([1, 2])
    const sub = run('~下~', 1)
    expect([sub.selection.from, sub.selection.to]).toEqual([1, 2])
  })

  test('链接：`[文字](https://x)` → 只选链接文字，不含 `[](…)`', () => {
    const result = run('[文字](https://x)', 2)
    expect([result.selection.from, result.selection.to]).toEqual([1, 3])
  })

  test('嵌套：取最内层（`**粗 *斜* 体**` 光标在「斜」里 → 只选「斜」）', () => {
    const doc = '**粗 *斜* 体**'
    const head = doc.indexOf('斜')
    const result = run(doc, head)
    expect([result.selection.from, result.selection.to]).toEqual([head, head + 1])
    expect(result.doc).toBe(doc)
  })

  test('行内代码里的 `**` 是字面：`` `**a**` `` 光标在 a 上 → 选中整段代码内容', () => {
    const doc = '`**a**`'
    const result = run(doc, 3)
    expect([result.selection.from, result.selection.to]).toEqual([1, 6])
  })

  test('光标在普通正文：返 false、选区一字不动', () => {
    const result = run('普通正文', 2)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe('普通正文')
    expect([result.selection.from, result.selection.to]).toEqual([2, 2])
  })

  test('跨行选区：返 false、选区一字不动（E5）', () => {
    const result = run('**甲\n乙**', 1, 5)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe('**甲\n乙**')
    expect([result.selection.from, result.selection.to]).toEqual([1, 5])
  })

  test('空文档／光标在定界符外：返 false，不乱选', () => {
    const outside = run('**甲**', 0)
    expect(outside.handled).toBe(false)
    expect([outside.selection.from, outside.selection.to]).toEqual([0, 0])
  })
})

describe('m1-289 键位：Ctrl-e 归「选中当前格式文本」，高亮零键', () => {
  test('注册：命令在册、label 正确、键 Ctrl-e；全表 Ctrl-e 恰一条；高亮无键', () => {
    const command = commandByName('format.selectFormatText')
    expect(command?.label).toBe('选中当前格式文本')
    expect(command?.key).toBe('Ctrl-e')
    expect(DEFAULT_COMMANDS.filter((entry) => entry.key === 'Ctrl-e').length).toBe(1)
    const highlight = commandByName('format.highlight')
    expect(highlight).toBeDefined()
    expect(highlight?.key).toBeUndefined()
    expect(commandRegistry().keyFor('format.highlight')).toBeUndefined()
    // 菜单顺序（票面第 3 条）：紧跟「清除格式」之后。
    const names = DEFAULT_COMMANDS.map((entry) => entry.name)
    expect(names.indexOf('format.selectFormatText')).toBe(names.indexOf('format.clear') + 1)
  })

  test('键路：`**甲**` 里按 Ctrl-e → 选中「甲」且事件被吞（不再插 `==`）', () => {
    const editor = view('**甲**', 2)
    const event = pressCtrlE(editor)
    expect(editor.state.doc.toString()).toBe('**甲**')
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([2, 3])
    expect(event.defaultPrevented).toBe(true)
    editor.destroy()
  })

  test('键路：普通正文按 Ctrl-e → 文档不变、选区不动、不 preventDefault、不吞键', () => {
    const editor = view('普通正文', 2)
    const event = pressCtrlE(editor)
    expect(editor.state.doc.toString()).toBe('普通正文')
    expect([editor.state.selection.main.from, editor.state.selection.main.to]).toEqual([2, 2])
    expect(event.defaultPrevented).toBe(false)
    editor.destroy()
  })

  test('高亮命令本身仍在：菜单路径插 `==高亮==`（只是没有键）', () => {
    const command = commandByName('format.highlight')
    expect(command).toBeDefined()
    let state = EditorState.create({ doc: '甲', selection: EditorSelection.range(0, 1) })
    const fakeView = {
      get state() {
        return state
      },
      dispatch(spec: Parameters<EditorState['update']>[0]) {
        state = state.update(spec).state
      },
    } as unknown as EditorView
    expect(command!.run(fakeView)).toBe(true)
    expect(state.doc.toString()).toBe('==甲==')
  })
})
