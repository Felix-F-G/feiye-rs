// @vitest-environment jsdom
/**
 * m1-308 红测：表格格内编辑面的行内格式命令（12 条）。
 *
 * 病灶（锋哥 2026-12-09 北京 15:50 真机原话「表格内选中文字，无法加粗，相关快捷键也不好用」）：
 * 格内文字活在 `table-edit.ts` 叠的 textarea 里、不在 CM6 文档里；而 `format.*` 命令
 * 作用的是 view 的文档选区，CM6 keymap 又靠 `view.hasFocus`（焦点在 textarea 时不跑）
 * ⇒ 格内选中按 `Ctrl+B` 整条链断在第一步：既不包裹、也不改正文（现状实测见票面 Notes）。
 *
 * 本文件钉的是新口径（Chief #W756 §四）：格内按行内命令键 = 就地改 textarea、
 * 保持焦点、不 blur／不提交／不退表格；键位从同一张命令表按平台取，命中即
 * preventDefault＋stopPropagation，绝不许漏到正文；IME 帧一律不拦。
 */
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import {
  TABLE_CELL_EDITOR_CLASS,
  applyInlineFormatForActiveCell,
  focusTableCellEditor,
  setTableEdit,
  tableEditField,
} from './table-edit'
import { CELL_INLINE_COMMANDS, applyInlineFormatToCell, isCellInlineCommand } from './inline-format'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（table-edit.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const tableEditExtension: Extension = tableEditField

// 偏移（CM6 doc 只见 \n）：L2 [10,25)、L4 [40,51)、L5 [52,60) → 表格块 [10,60)。
const DOC = [
  '第一段普通文本。',
  '',
  '| 甲一 bar | 乙二 |',
  '| --- | --- |',
  '| 丙三 | 丁四 |',
  '| | 戊五 |',
  '',
].join('\n')

const T_FROM = 10
const T_TO = 60

const ignoreLikeWidgets = (event: Event): boolean =>
  !(event.target instanceof Element && event.target.closest('[data-md-action]'))

function tableRegistry(): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'table',
    placement: 'block',
    create: () => {
      const table = document.createElement('table')
      table.className = 'md-table__grid'
      const thead = document.createElement('thead')
      const headerRow = document.createElement('tr')
      for (const text of ['甲一 bar', '乙二']) {
        const th = document.createElement('th')
        th.textContent = text
        headerRow.appendChild(th)
      }
      thead.appendChild(headerRow)
      table.appendChild(thead)
      const tbody = document.createElement('tbody')
      for (const cells of [['丙三', '丁四'], ['', '戊五']] as const) {
        const tr = document.createElement('tr')
        for (const text of cells) {
          const td = document.createElement('td')
          td.textContent = text
          tr.appendChild(td)
        }
        tbody.appendChild(tr)
      }
      table.appendChild(tbody)
      return { dom: table, destroy: () => {}, ignoreEvent: ignoreLikeWidgets }
    },
  }
  return new Map([['table', descriptor]])
}

function makeView(doc: string): EditorView {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), history(), tableEditExtension, createPreviewExtension({ widgets: tableRegistry() })],
    }),
    parent: document.body,
  })
  view.focus()
  return view
}

/**
 * 进格内编辑态：走真事务置表（与鼠标链等价的状态），再取 DOM 里的 textarea。
 * 不用鼠标链是因为本文件的断言对象是「格内输入面怎么响应按键」，编辑态怎么来不属本票。
 */
function editCell(doc = DOC, cell = '丙三改'): { view: EditorView; editor: HTMLTextAreaElement } {
  const view = makeView(doc)
  view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 1, col: 0 }) })
  const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
  expect(editor).not.toBeNull()
  // 真机路径由鼠标链在物化后补焦（attach 跑在 toDOM 阶段，编辑面此刻还游离）；
  // 本装置直接置态，故显式走同一条 `focusTableCellEditor`，避免「静默无效的 focus」。
  focusTableCellEditor(view)
  editor.value = cell
  editor.setSelectionRange(cell.length, cell.length)
  return { view, editor }
}

/** 真键盘事件：jsdom 不从 `key` 推 `keyCode`，需要时显式补。 */
function press(
  target: HTMLTextAreaElement,
  init: KeyboardEventInit & { keyCode?: number; isComposing?: boolean } = {},
): KeyboardEvent {
  const { keyCode, isComposing, ...rest } = init
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...rest })
  if (keyCode !== undefined) Object.defineProperty(event, 'keyCode', { get: () => keyCode })
  if (isComposing !== undefined) Object.defineProperty(event, 'isComposing', { get: () => isComposing })
  target.dispatchEvent(event)
  return event
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('m1-308 ①：格内加粗——有选区就地包裹，不动正文、不退态、焦点不跑', () => {
  test('选中「三」按 Ctrl+B：textarea 变 `丙**三**改`，doc 一字不动，仍在编辑态', () => {
    const { view, editor } = editCell()
    editor.setSelectionRange(1, 2)
    const event = press(editor, { key: 'b', ctrlKey: true })

    // 红测本体：现状 = 无反应（value 仍是 '丙三改'）。
    expect(editor.value).toBe('丙**三**改')
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([3, 4])
    // 正文绝不许被偷偷改（Chief 红线①）。
    expect(view.state.doc.toString()).toBe(DOC)
    // 仍在格内编辑态，焦点不跑（不退表格、不 blur、不提交）。
    expect(view.state.field(tableEditField)).toEqual({ from: T_FROM, to: T_TO, row: 1, col: 0 })
    expect(view.contentDOM.ownerDocument.activeElement).toBe(editor)
    // 事件被拦下：不漏到 CM6 keymap／浏览器默认。
    expect(event.defaultPrevented).toBe(true)
  })

  test('无选区按 Ctrl+B：插成对标记、光标居中', () => {
    const { view, editor } = editCell(DOC, '甲乙')
    editor.setSelectionRange(1, 1)
    press(editor, { key: 'b', ctrlKey: true })
    expect(editor.value).toBe('甲****乙')
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([3, 3])
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('再按一次 Ctrl+B：脱壳（toggle 语义与正文同一条纯函数）', () => {
    const { editor } = editCell(DOC, '甲**乙**丙')
    editor.setSelectionRange(3, 4) // 选中「乙」的粗体内容段
    press(editor, { key: 'b', ctrlKey: true })
    expect(editor.value).toBe('甲乙丙')
  })
})

describe('m1-308 ②：12 条行内命令逐条在格内生效', () => {
  const cases: readonly {
    readonly name: string
    readonly cell: string
    readonly from: number
    readonly to: number
    readonly expect: string
    readonly selection?: readonly [number, number]
  }[] = [
    { name: 'format.bold', cell: '甲乙丙', from: 1, to: 2, expect: '甲**乙**丙', selection: [3, 4] },
    { name: 'format.italic', cell: '甲乙丙', from: 1, to: 2, expect: '甲*乙*丙', selection: [2, 3] },
    { name: 'format.strike', cell: '甲乙丙', from: 1, to: 2, expect: '甲~~乙~~丙', selection: [3, 4] },
    { name: 'format.inlineCode', cell: '甲乙丙', from: 1, to: 2, expect: '甲`乙`丙', selection: [2, 3] },
    { name: 'format.underline', cell: '甲乙丙', from: 1, to: 2, expect: '甲<u>乙</u>丙', selection: [4, 5] },
    { name: 'format.highlight', cell: '甲乙丙', from: 1, to: 2, expect: '甲==乙==丙', selection: [3, 4] },
    { name: 'format.superscript', cell: '甲乙丙', from: 1, to: 2, expect: '甲^乙^丙', selection: [2, 3] },
    { name: 'format.subscript', cell: 'H2O', from: 1, to: 2, expect: 'H~2~O', selection: [2, 3] },
    { name: 'format.inlineMath', cell: '甲乙丙', from: 1, to: 2, expect: '甲$乙$丙', selection: [2, 3] },
    { name: 'format.clear', cell: '甲**乙**丙', from: 0, to: 8, expect: '甲乙丙' },
    { name: 'format.selectFormatText', cell: '甲**乙**丙', from: 3, to: 3, expect: '甲**乙**丙', selection: [3, 4] },
    { name: 'format.link', cell: '甲文字丙', from: 1, to: 3, expect: '甲[文字]()丙', selection: [6, 6] },
  ]

  for (const item of cases) {
    test(`${item.name}：${item.cell} → ${item.expect}`, () => {
      expect(isCellInlineCommand(item.name)).toBe(true)
      const { view, editor } = editCell(DOC, item.cell)
      editor.setSelectionRange(item.from, item.to)
      const applied = applyInlineFormatToCell(editor, item.name)
      expect(applied).toBe(true)
      expect(editor.value).toBe(item.expect)
      if (item.selection) {
        expect([editor.selectionStart, editor.selectionEnd]).toEqual(item.selection)
      }
      expect(view.state.doc.toString()).toBe(DOC)
      expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editor)
    })
  }
})

describe('m1-308 ③：键位从命令表按平台取，命中即拦、未命中放行', () => {
  const keyCases: readonly { readonly key: string; readonly init: KeyboardEventInit; readonly expect: string }[] = [
    { key: 'format.bold', init: { key: 'b', ctrlKey: true }, expect: '甲**乙**丙' },
    { key: 'format.italic', init: { key: 'i', ctrlKey: true }, expect: '甲*乙*丙' },
    { key: 'format.strike', init: { key: '5', altKey: true, shiftKey: true }, expect: '甲~~乙~~丙' },
    { key: 'format.inlineCode', init: { key: '`', ctrlKey: true, shiftKey: true }, expect: '甲`乙`丙' },
    { key: 'format.underline', init: { key: 'u', ctrlKey: true }, expect: '甲<u>乙</u>丙' },
    { key: 'format.clear', init: { key: '\\', ctrlKey: true }, expect: '甲乙丙' },
    { key: 'format.link', init: { key: 'k', ctrlKey: true }, expect: '甲[乙]()丙' },
  ]

  for (const item of keyCases) {
    test(`${item.key}：${item.init.key} 命中即生效且 preventDefault`, () => {
      const cell = item.key === 'format.clear' ? '甲**乙**丙' : '甲乙丙'
      const { view, editor } = editCell(DOC, cell)
      editor.setSelectionRange(1, 2)
      const event = press(editor, item.init)
      expect(editor.value).toBe(item.expect)
      expect(event.defaultPrevented).toBe(true)
      expect(view.state.doc.toString()).toBe(DOC)
    })
  }

  test('format.selectFormatText：Ctrl+E 把选区扩到格式内容段', () => {
    const { editor } = editCell(DOC, '甲**乙**丙')
    editor.setSelectionRange(3, 3)
    press(editor, { key: 'e', ctrlKey: true })
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([3, 4])
  })

  test('非行内命令键（Ctrl+1 标题）不被格内接管：textarea 不变、事件不拦', () => {
    const { editor } = editCell(DOC, '甲乙丙')
    editor.setSelectionRange(1, 2)
    const event = press(editor, { key: '1', ctrlKey: true })
    expect(editor.value).toBe('甲乙丙')
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('m1-308 ④：IME 帧一律不拦（组合输入中按键归输入法）', () => {
  test('isComposing 帧按 Ctrl+B：不改字、不 preventDefault', () => {
    const { editor } = editCell(DOC, '甲乙丙')
    editor.setSelectionRange(1, 2)
    const event = press(editor, { key: 'b', ctrlKey: true, isComposing: true })
    expect(editor.value).toBe('甲乙丙')
    expect(event.defaultPrevented).toBe(false)
  })

  test('keyCode 229 帧按 Ctrl+B：不改字、不 preventDefault', () => {
    const { editor } = editCell(DOC, '甲乙丙')
    editor.setSelectionRange(1, 2)
    const event = press(editor, { key: 'Process', ctrlKey: true, keyCode: 229 })
    expect(editor.value).toBe('甲乙丙')
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('m1-308 ⑤：既有守卫与既存语义不被这套接线破坏', () => {
  test('删除线内选中下标命令：文档/格值一字不动（m1-287 guardRuns，有意守卫）', () => {
    const { editor } = editCell(DOC, '~~a~~')
    editor.setSelectionRange(2, 3)
    const applied = applyInlineFormatToCell(editor, 'format.subscript')
    expect(applied).toBe(false)
    expect(editor.value).toBe('~~a~~')
  })

  test('格内命令不触发提交：值改了但 doc 未回写，退态后仍按既有路径收尾', () => {
    const { view, editor } = editCell()
    editor.setSelectionRange(1, 2)
    press(editor, { key: 'b', ctrlKey: true })
    expect(view.state.doc.toString()).toBe(DOC)
    // 既有收尾路径不变：Enter 才写回（此断言只锁「命令不写回」这一条）。
    expect(view.state.field(tableEditField)).not.toBeNull()
  })

  test('格内命令后撤销可用性口径：execCommand 不可用时退回整值赋值，语义仍正确', () => {
    const { editor } = editCell(DOC, '甲乙丙')
    editor.setSelectionRange(1, 2)
    // jsdom 无 execCommand 实现 ⇒ 走赋值分支；结果必须与原生分支一致。
    expect(typeof editor.ownerDocument.execCommand).not.toBe('function')
    expect(applyInlineFormatToCell(editor, 'format.bold')).toBe(true)
    expect(editor.value).toBe('甲**乙**丙')
  })
})

describe('#W758：公开出口 applyInlineFormatForActiveCell（菜单／原生 IPC 侧路由）', () => {
  /** 12 条行内命令在格内的期望结果（与 ② 同表，此处验的是公开出口那条路）。 */
  const menuCases: readonly {
    readonly name: string
    readonly cell: string
    readonly from: number
    readonly to: number
    readonly expect: string
  }[] = [
    { name: 'format.bold', cell: '甲乙丙', from: 1, to: 2, expect: '甲**乙**丙' },
    { name: 'format.italic', cell: '甲乙丙', from: 1, to: 2, expect: '甲*乙*丙' },
    { name: 'format.strike', cell: '甲乙丙', from: 1, to: 2, expect: '甲~~乙~~丙' },
    { name: 'format.inlineCode', cell: '甲乙丙', from: 1, to: 2, expect: '甲`乙`丙' },
    { name: 'format.underline', cell: '甲乙丙', from: 1, to: 2, expect: '甲<u>乙</u>丙' },
    { name: 'format.highlight', cell: '甲乙丙', from: 1, to: 2, expect: '甲==乙==丙' },
    { name: 'format.superscript', cell: '甲乙丙', from: 1, to: 2, expect: '甲^乙^丙' },
    { name: 'format.subscript', cell: 'H2O', from: 1, to: 2, expect: 'H~2~O' },
    { name: 'format.inlineMath', cell: '甲乙丙', from: 1, to: 2, expect: '甲$乙$丙' },
    { name: 'format.clear', cell: '甲**乙**丙', from: 0, to: 8, expect: '甲乙丙' },
    { name: 'format.selectFormatText', cell: '甲**乙**丙', from: 3, to: 3, expect: '甲**乙**丙' },
    { name: 'format.link', cell: '甲文字丙', from: 1, to: 3, expect: '甲[文字]()丙' },
  ]

  test('12 条行内命令：格内活跃时逐条返回 true，只改 textarea，焦点不跑、doc 不变', () => {
    // 名单只此一张：cases 必须覆盖 CELL_INLINE_COMMANDS 全量（缺一条即红）。
    expect(menuCases.map((item) => item.name).sort()).toEqual([...CELL_INLINE_COMMANDS].sort())
    for (const item of menuCases) {
      document.body.innerHTML = ''
      const { view, editor } = editCell(DOC, item.cell)
      editor.setSelectionRange(item.from, item.to)
      const applied = applyInlineFormatForActiveCell(view, item.name)

      expect(applied).toBe(true)
      expect(editor.value).toBe(item.expect)
      // 红线①：doc 一字不动、编辑态不退、焦点仍在 textarea、编辑面未失焦。
      expect(view.state.doc.toString()).toBe(DOC)
      expect(view.state.field(tableEditField)).toEqual({ from: T_FROM, to: T_TO, row: 1, col: 0 })
      expect(view.contentDOM.ownerDocument.activeElement).toBe(editor)
      expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editor)
      view.destroy()
    }
  })

  test('非行内命令（block.heading1／format.comment）：返回 false，doc 与 textarea 都不变', () => {
    for (const name of ['block.heading1', 'format.comment', 'insert.image', 'insert.table']) {
      document.body.innerHTML = ''
      const { view, editor } = editCell(DOC, '丙三改')
      editor.setSelectionRange(1, 2)
      const before = editor.value
      const [selStart, selEnd] = [editor.selectionStart, editor.selectionEnd]

      expect(applyInlineFormatForActiveCell(view, name)).toBe(false)

      // 红线③：返回 false 绝不许留下副作用。
      expect(editor.value).toBe(before)
      expect([editor.selectionStart, editor.selectionEnd]).toEqual([selStart, selEnd])
      expect(view.state.doc.toString()).toBe(DOC)
      expect(view.state.field(tableEditField)).toEqual({ from: T_FROM, to: T_TO, row: 1, col: 0 })
      expect(view.contentDOM.ownerDocument.activeElement).toBe(editor)
      view.destroy()
    }
  })

  test('无格内编辑面：返回 false，doc、焦点、选区都不变（调用方走原 CM6 路径）', () => {
    const view = makeView(DOC)
    const docBefore = view.state.doc.toString()
    const selBefore = view.state.selection.main
    const activeBefore = document.activeElement

    expect(applyInlineFormatForActiveCell(view, 'format.bold')).toBe(false)

    expect(view.state.doc.toString()).toBe(docBefore)
    expect(view.state.selection.main.from).toBe(selBefore.from)
    expect(view.state.selection.main.to).toBe(selBefore.to)
    expect(document.activeElement).toBe(activeBefore)
    view.destroy()
  })
})

// 保留：避免 vi 未使用告警（本文件用 spy 做事件的可用性兜底）。
void vi
