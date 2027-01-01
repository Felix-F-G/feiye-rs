// @vitest-environment jsdom
/**
 * M1-259 B 档①红测：表格格内就地编辑——单击 cell 进编辑态。
 *
 * 病灶：点表格 cell 落 doc 光标进 cell 源码 span（M1-27 单击语义）→ 表格块变
 * 「活动」→ decorations case 'table' 整块卸下 widget、竖线源码露出。填表时
 * 看到的就是这块竖线。
 *
 * 行为改判（本票，Chief 夜间令 2026-11-30：先做「点进某一格能直接打字、不再
 * 整块露源码」）：
 * - 单击（detail=1、无修饰键）渲染态 cell → 进「格内编辑态」：StateField 记
 *   {from,to,row,col}，整块仍以渲染 tile 呈现（不露源码），目标格叠真实编辑面
 *   （textarea，IME 天然）；doc 不变 → tile 不重建 → 编辑面存活。
 * - 双击 / 三击 / 修饰键 = 精确选择手势，保留 M1-27 源码选区语义（编辑态存在时
 *   先退态）。
 * - 焦点在编辑面内的事件不进 CM6 选区链（编辑面 DOM 戳排除）。
 *
 * 全部走真实鼠标事件路径（dispatchEvent），不许手造事务（M1-10 先例）。
 */
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history, undo } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { contextMenuExtension } from './context-menu'
import { CELL_EDIT_KEEP_ATTR, CELL_EDIT_SOFT_KEEP_ATTR, flushActiveTableCellEdit, isCellEditActive, resolveTableEditField, setTableEdit, tableEditField, tableEditFieldSlot, TABLE_CELL_EDITOR_CLASS, writeBackTableCell } from './table-edit'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（find.test 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 装置挂编辑态 field：真装配（EditorEngine）里与 preview 同挂（preview 只读现值）。
const tableEditExtension: Extension = tableEditField

// L2 表头 '| 甲一 bar | 乙二 |'、L3 分隔、L4 body '| 丙三 | 丁四 |'、L5 '| | 戊五 |'。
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

/** 复刻 widgets `registry/instance.ts:271` 真契约：findAction(target)==null → 吞。 */
const ignoreLikeWidgets = (event: Event): boolean =>
  !(event.target instanceof Element && event.target.closest('[data-md-action]'))

/** DOM 结构照真渲染层（widgets render/table.ts）：thead(th) + tbody(td)，缺列补空 td。 */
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
      const rows: readonly (readonly string[])[] = [['丙三', '丁四'], ['', '戊五']]
      for (const cells of rows) {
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

function makeView(doc: string, widgets: WidgetRegistry, extra: readonly Extension[] = []): EditorView {
  const extensions: Extension[] = [
    markdown(),
    history(),
    tableEditExtension,
    createPreviewExtension({ widgets }),
    ...extra,
  ]
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  })
  view.focus()
  return view
}

/** 桩坐标：jsdom 无几何，widget 上内建落点按真机行为建模到块边界。 */
function spyCoords(view: EditorView, x: number, pos: number): void {
  vi.spyOn(view, 'posAtCoords').mockImplementation((coords: { x: number }) => {
    if (coords.x !== x) throw new Error(`posAtCoords 未建模的坐标 x=${coords.x}`)
    return pos
  })
  vi.spyOn(view, 'posAndSideAtCoords').mockImplementation((coords: { x: number }) => {
    if (coords.x !== x) throw new Error(`posAndSideAtCoords 未建模的坐标 x=${coords.x}`)
    return { pos, assoc: 1 }
  })
}

function fireMouse(target: Element, type: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(event)
  return event
}

/**
 * 真实单击序列（M1-259 B①：down 置编辑态，up 确认焦点交接）。
 *
 * 浏览器语义：mouseup 的 target 是 up 时刻的 hit-test 结果。down 置态后编辑态
 * tile 在 down 链结束即物化（M1-259 探针实证），原 target 随旧 tile 摘除已脱离
 * 文档——up 落到新 tile 的同位 cell（同 registry 同构，cellsOf 序对应同一格；
 * 取不到时退回原 target，模拟物化前 up 的罕见竞态）。
 */
function clickCell(view: EditorView, target: HTMLElement, clientX: number, clientY = 1): void {
  const index = cellsOf(view).indexOf(target)
  fireMouse(target, 'mousedown', { detail: 1, buttons: 1, clientX, clientY })
  const cells = cellsOf(view)
  const upTarget = cells[index] ?? target
  fireMouse(upTarget, 'mouseup', { detail: 1, buttons: 0, clientX, clientY })
}

function cellsOf(view: EditorView): HTMLElement[] {
  const grid = view.contentDOM.querySelector('table.md-table__grid')
  return grid ? Array.from(grid.querySelectorAll('th,td')) : []
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('M1-259 B①：单击 cell 进格内编辑态', () => {
  test('单击 body cell：编辑态置位（块区间 + row/col），doc 未动', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]! // body[0][0] = '丙三'
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.from).toBe(T_FROM)
    expect(edit!.to).toBe(T_TO)
    expect(edit!.row).toBe(1) // 0 = 表头
    expect(edit!.col).toBe(0)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('单击表头 cell：row=0、col 正确', () => {
    const view = makeView(DOC, tableRegistry())
    const th = cellsOf(view)[0]! // header[0] = '甲一 bar'
    spyCoords(view, 51, T_FROM)
    clickCell(view, th, 51)
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(0)
    expect(edit!.col).toBe(0)
  })

  test('编辑态下表格仍以渲染 tile 呈现：竖线源码不露出（核心断言）', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    // tile 还在（渲染外观保持），源码竖线不在视口 DOM。
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('编辑态下目标格挂编辑面：textarea 值为格文本且聚焦', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect(editor).not.toBeNull()
    expect((editor as HTMLTextAreaElement).value).toBe('丙三')
    expect(view.contentDOM.ownerDocument.activeElement).toBe(editor)
  })

  test('空格（源码空 cell）编辑面值为空串', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[4]! // body[1][0] = 空
    spyCoords(view, 41, T_FROM)
    clickCell(view, td, 41)
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(2)
    expect(edit!.col).toBe(0)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    expect((editor as HTMLTextAreaElement).value).toBe('')
  })

  test('编辑面内 mousedown 不改编辑态、不动 doc', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const before = view.state.field(tableEditField)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)!
    spyCoords(view, 22, T_FROM)
    fireMouse(editor, 'mousedown', { detail: 1, buttons: 1, clientX: 22, clientY: 1 })
    expect(view.state.field(tableEditField)).toEqual(before)
    expect(view.state.doc.toString()).toBe(DOC)
  })
})

describe('M1-259 #W340：编辑期焦点守卫', () => {
  test('编辑态中 contentDOM 重新拿焦点：守卫同步夺回编辑面', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    expect(document.activeElement).toBe(editor)
    // 模拟偷焦（CM6 mustFocus／updateState 收尾 focus()）：焦点落回 contentDOM。
    // focus 事件在 focus() 调用内同步派发，守卫当场夺回——调用返回时焦点已在
    // 编辑面（这正是「打字必须进编辑面」的断言）。
    view.contentDOM.focus()
    expect(document.activeElement).toBe(editor)
  })

  test('收尾退态后守卫随 tile 销毁：不再抢焦点', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(view.state.field(tableEditField)).toBeNull()
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    // 编辑面已卸：contentDOM 拿焦点后没有守卫再夺回（否则光标回不了文档）。
    view.contentDOM.focus()
    expect(document.activeElement).toBe(view.contentDOM)
  })
})

describe('M1-259 B③：回车收尾写回', () => {
  /** 进 body[0][0] 编辑态并返回编辑面。 */
  function editFirstBodyCell(): { view: EditorView; editor: HTMLTextAreaElement } {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    return { view, editor }
  }

  test('Enter 写回：目标行源码变化、退态、恢复渲染、光标落表格块外', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三改'
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
    // 恢复渲染：编辑面卸下、竖线源码不露（doc 已变，tile 按新源码重建）。
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
    // 光标落表格块外（块 [10,61)——丙三→丙三改 块尾 60→61），不再保持块活动。
    expect(view.state.selection.main.anchor).toBeGreaterThanOrEqual(61)
  })

  test('写回是一笔：undo 一步回原文', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三改'
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(view.state.doc.toString()).not.toBe(DOC) // 先证写回真发生了，undo 才有意义
    undo(view)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('格文本含竖线与换行：转义 \\| 、换行折空格（单行格）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = 'a|b\nc'
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', 'a\\|b c'))
  })

  test('缺格行写回：目标列不存在时补到行尾（纯函数面）', () => {
    // body 行只有 1 格（GFM 允许行短于表头），col=1 不存在 → `| c |` → `| c | x |`。
    const out = writeBackTableCell('| a | b |\n| --- | --- |\n| c |', { from: 0, to: 29, row: 1, col: 1 }, 'x')
    expect(out).toEqual({ from: 29, to: 29, insert: ' x |' })
  })
})

describe('M1-283：格内 Shift+Enter 插入字面 <br>（不提交、不换格）', () => {
  /** 进 body[0][0]（'丙三'）编辑态并返回编辑面。 */
  function editFirstBodyCell(): { view: EditorView; editor: HTMLTextAreaElement } {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    return { view, editor }
  }

  const pressEnter = (editor: HTMLTextAreaElement, shift = false, keyCode?: number): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      shiftKey: shift,
      bubbles: true,
      cancelable: true,
    })
    if (keyCode !== undefined) Object.defineProperty(event, 'keyCode', { get: () => keyCode })
    editor.dispatchEvent(event)
    return event
  }

  test('Shift+Enter 在光标处插 <br>：不提交、仍在编辑态、光标停其后', () => {
    const { view, editor } = editFirstBodyCell()
    editor.setSelectionRange(2, 2)
    const event = pressEnter(editor, true)
    // 症状断言（先红的就是这条）：Shift+Enter 不被当收尾——doc 一字不动。
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editor)
    // 插入字面 <br>，光标移到其后。
    expect(editor.value).toBe('丙三<br>')
    expect(editor.selectionStart).toBe(6)
    expect(editor.selectionEnd).toBe(6)
    expect(event.defaultPrevented).toBe(true)
  })

  test('光标在格中间：<br> 插在中间，两侧原文不动', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = 'abcd'
    editor.setSelectionRange(2, 2)
    pressEnter(editor, true)
    expect(editor.value).toBe('ab<br>cd')
    expect(editor.selectionStart).toBe(6)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('有选区时 Shift+Enter 替换选区（同 textarea 原生语义）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = 'abcd'
    editor.setSelectionRange(1, 3)
    pressEnter(editor, true)
    expect(editor.value).toBe('a<br>d')
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('换行后提交：写回带字面 <br>（Enter 收尾语义不变）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三'
    editor.setSelectionRange(2, 2)
    pressEnter(editor, true)
    pressEnter(editor)
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三<br>'))
    expect(view.state.field(tableEditField)).toBeNull()
  })

  test('IME 组合中（keyCode=229）Shift+Enter 不插、不提交', () => {
    const { view, editor } = editFirstBodyCell()
    editor.setSelectionRange(2, 2)
    const event = pressEnter(editor, true, 229)
    expect(editor.value).toBe('丙三')
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(event.defaultPrevented).toBe(true)
  })

  test('普通 Enter 仍是收尾提交（不插 <br>）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三改'
    pressEnter(editor)
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBeNull()
  })
})

describe('M1-259 B②：Tab / Shift+Tab 跳格', () => {
  /** 进指定渲染序 cell 的编辑态并返回编辑面。 */
  function editCell(index: number, x: number): { view: EditorView; editor: HTMLTextAreaElement } {
    const view = makeView(DOC, tableRegistry())
    const cell = cellsOf(view)[index]!
    spyCoords(view, x, T_FROM)
    clickCell(view, cell, x)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    return { view, editor }
  }

  const pressTab = (editor: HTMLTextAreaElement, shift = false): void => {
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }))
  }

  test('Tab：写回当前格并跳下一格编辑态（值与焦点跟到新格）', () => {
    const { view, editor } = editCell(2, 21) // body[0][0] = '丙三'
    editor.value = '丙三改'
    pressTab(editor)
    // 当前格写回，下一格（body[0][1] = '丁四'）进编辑态；doc 只变目标行。
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    const edit = view.state.field(tableEditField)
    expect(edit).toMatchObject({ row: 1, col: 1 })
    const next = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    expect(next).not.toBeNull()
    expect(next.value).toBe('丁四')
    expect(view.contentDOM.ownerDocument.activeElement).toBe(next)
  })

  test('行末格 Tab：跳下一行首格', () => {
    const { view, editor } = editCell(3, 51) // body[0][1] = '丁四'（行末）
    pressTab(editor)
    const edit = view.state.field(tableEditField)
    expect(edit).toMatchObject({ row: 2, col: 0 })
    const next = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    expect(next.value).toBe('') // body[1][0] = 空
  })

  test('末行末格 Tab：吞键停原地，不改表结构、不动 doc', () => {
    const { view, editor } = editCell(5, 51) // body[1][1] = '戊五'（末行末格）
    const before = view.state.field(tableEditField)
    pressTab(editor)
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).toEqual(before)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).not.toBeNull()
  })

  test('Shift+Tab：回上一格；表头首格再 Shift+Tab 停原地', () => {
    const { view, editor } = editCell(2, 21) // body[0][0] = '丙三'
    pressTab(editor, true)
    let edit = view.state.field(tableEditField)
    expect(edit).toMatchObject({ row: 0, col: 1 }) // 表头[1] = '乙二'
    const header = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    expect(header.value).toBe('乙二')
    pressTab(header, true)
    edit = view.state.field(tableEditField)
    expect(edit).toMatchObject({ row: 0, col: 0 }) // 表头[0]
    const first = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    pressTab(first, true)
    // 表头首格是全表第一格：吞键停原地。
    expect(view.state.field(tableEditField)).toMatchObject({ row: 0, col: 0 })
    expect(view.state.doc.toString()).toBe(DOC)
  })
})

describe('M1-259 B④：点格外收尾与编辑态右键', () => {
  test('编辑态下单击表格块外：写回收尾退态（不残留在途编辑）', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    editor.value = '丙三改'
    // 块外单击走内建落光标：坐标桩只服务进格点击，先解除防 posAtCoords 撞桩。
    vi.restoreAllMocks()
    // 单击块外（target 不在表格 tile 内；内建单击随后自行落光标）。
    fireMouse(view.contentDOM, 'mousedown', { detail: 1, buttons: 1, clientX: 1, clientY: 1 })
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
  })

  test('编辑态下单击其它格：旧格写回不丢，新格进编辑态', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    editor.value = '丙三改'
    spyCoords(view, 51, T_FROM)
    clickCell(view, cellsOf(view)[3]!, 51) // body[0][1] = '丁四'
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toMatchObject({ row: 1, col: 1 })
    // 非 CM6 handler 域 dispatch 强制同步物化（探针实证 2026-11-30 同型）。
    view.dispatch({ selection: view.state.selection })
    const next = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    expect(next.value).toBe('丁四')
  })

  test('编辑态下右键：菜单照常弹出（表格档），手术执行后编辑态退', async () => {
    const host = {
      runtime: 'electron' as const,
      popupMenu: vi.fn(async () => 'tableDeleteRow'),
      openExternal: vi.fn(async () => {}),
      copyText: vi.fn(async () => {}),
    }
    const view = makeView(DOC, tableRegistry(), [contextMenuExtension({ host })])
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21) // 光标落 body[0][0]（源码侧 row 2，删除行可用）
    // 光标推到 cell 源码内部（块头边界 pos 不被 syntaxHitAt 认作表格档）。
    view.dispatch({ selection: { anchor: T_FROM + 11 } })
    // 右键链走「posAtCoords 不可用 → selection.head 兜底」：jsdom 真身退化返回 0
    // 而非 null，兜底不触发——显式 mock 成 null 对齐真机无布局退化形态。
    vi.spyOn(view, 'posAtCoords').mockReturnValue(null)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    // #W341-B 契约变更：进格即全选＝非空选区，右键出文字档四项；要回表格档须先塌缩
    // 选区（无选中文字的编辑态右键）。本用例回归本意是「菜单弹出、手术执行、编辑态退」，
    // 故塌缩后取表格档。
    editor.setSelectionRange(editor.value.length, editor.value.length)
    const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    editor.dispatchEvent(event)
    // 弹出即表格档九项，编辑态在菜单期间保持。
    expect(host.popupMenu).toHaveBeenCalledTimes(1)
    const items = (host.popupMenu.mock.calls[0] as unknown as [{ id: string; disabled?: boolean }[]])[0]
    const delRow = items.find((it) => it.id === 'tableDeleteRow')
    expect(delRow).toBeDefined()
    expect(delRow!.disabled).toBe(false)
    expect(view.state.field(tableEditField)).not.toBeNull()
    // 手术执行（删 body[0] 行）→ doc 变 → 编辑态随 docChanged 自清。
    await Promise.resolve()
    expect(view.state.doc.toString()).not.toContain('| 丙三 |')
    expect(view.state.field(tableEditField)).toBeNull()
  })
})

describe('M1-259 B① 真机漏网：真实 DOM 点击路径（不桩 posAtCoords）', () => {
  /**
   * 病灶（Chief 真浏览器探针 2026-12-01）：captureTable 的落点一直是 `coordPos`
   * （posAtCoords），桩测试把真机行为「建模」成落块边界骗过了门——真浏览器对块级
   * widget DOM 的 posAtCoords 落块外/邻线（jsdom 无布局恒 0），`spansAt` 找不到
   * 表格块 → capture null → 内建兜底落光标 → 表格翻 active 整块露源码。本组
   * **不打任何坐标桩**，走真实 mousedown/mouseup 与真实 DOM 点击，钉「落点来自
   * DOM 权威反解、不依赖几何」。
   */
  test('单击 body cell：编辑态置位、tile 保住、编辑面物化（全真实事件链）', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]! // body[0][0] = '丙三'
    clickCell(view, td, 21)
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.from).toBe(T_FROM)
    expect(edit!.to).toBe(T_TO)
    expect(edit!.row).toBe(1)
    expect(edit!.col).toBe(0)
    // 渲染面保持：tile 未摘、竖线源码不露、编辑面已物化、doc 未动。
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).not.toBeNull()
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('单击表头 cell：row=0（全真实事件链）', () => {
    const view = makeView(DOC, tableRegistry())
    const th = cellsOf(view)[0]!
    clickCell(view, th, 51)
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(0)
    expect(edit!.col).toBe(0)
  })
})

describe('M1-259 B① 真机漏网第二层：真装配必须自带编辑态 field', () => {
  /**
   * 病灶（真机探针 2026-12-01，after-enter 读数 field 键消失＝state.field 返回
   * undefined＝field 未注册）：编辑态 field 此前只在测试装置显式挂载，真装配
   * （preview.ts 扩展列表）漏挂——dispatch 的 setTableEdit effect 无人消费，
   * 真机点格永远进不了编辑态。本组用**不带装置补挂**的真装配建 view 钉注册门。
   * M1-268②（#W382）升级：field 随装配实例走（slot 注册，重配换新、值不跨
   * 重配存活）——注册门钉「slot 在、实例非单例、两装配身份互异」。
   */
  test('createPreviewExtension 装配的 view：编辑态 field 已随装配注册（slot 在、实例非单例）', () => {
    const view = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [markdown(), createPreviewExtension({ widgets: tableRegistry() })],
      }),
      parent: document.body,
    })
    const registered = view.state.facet(tableEditFieldSlot)
    expect(registered.length).toBe(1)
    expect(registered[0]).not.toBeUndefined()
    expect(registered[0]).not.toBe(tableEditField) // 单例不是真装配所挂（M1-268②）
    const second = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [markdown(), createPreviewExtension({ widgets: tableRegistry() })],
      }),
      parent: document.body,
    })
    // M1-268② 核心断言：两装配各持一份实例 field，身份互异。
    expect(second.state.facet(tableEditFieldSlot)[0]).not.toBe(registered[0])
    // 真装配下全真实事件链一次贯通：点格 → 编辑态置位 → 编辑面物化（读缝走 resolver）。
    const td = cellsOf(view)[2]! // body[0][0] = '丙三'
    clickCell(view, td, 21)
    const edit = view.state.field(resolveTableEditField(view.state), false)
    expect(edit).not.toBeUndefined()
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(1)
    expect(edit!.col).toBe(0)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).not.toBeNull()
    view.destroy()
    second.destroy()
  })
})

describe('M1-259 #W338：cell 范围内任何手势不翻源码（留白环／多击／修饰键）', () => {
  /**
   * 病灶（Chief 真浏览器探针 2026-12-01 三份日志）：编辑面没铺满 td——四周留白环
   * 里的事件 target 是 td 不是 textarea。多击／修饰键手势走 M1-27 旧口径
   * 「精确选区先退编辑态、selection 落 cell 源码区间」→ 表格块 isActive → 整块
   * 卸 tile 露竖线源码（J/K/L 组）；同格 detail=1 还有一条「先 commit 清态重建
   * 再重进」的 tile 闪烁路径（M 组）。改判：cell 范围内任何击数（1/2/3）、任何
   * 修饰键统一置／保编辑态，双击选词交给编辑面 textarea 原生完成，表格永不翻源码。
   */
  /** detail 可调的真实双击序列：down(detail) → 重取 up target → up。 */
  function clickCellDetail(view: EditorView, target: HTMLElement, detail: number, init: MouseEventInit = {}): void {
    const index = cellsOf(view).indexOf(target)
    fireMouse(target, 'mousedown', { detail, buttons: 1, clientX: 21, clientY: 1, ...init })
    const cells = cellsOf(view)
    const upTarget = cells[index] ?? target
    fireMouse(upTarget, 'mouseup', { detail, buttons: 0, clientX: 21, clientY: 1 })
  }

  test('J 静态 cell 双击（detail=2）：进编辑态，不露源码', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    clickCellDetail(view, td, 2)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('K 编辑态中同格双击（detail=2）：保态零重建，不露源码', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM) // 真机 coordPos 对块内可用（jsdom 恒 0 的兜底建模）
    clickCell(view, td, 21)
    const editBefore = view.state.field(tableEditField)
    const editorBefore = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    clickCellDetail(view, td, 2)
    expect(view.state.field(tableEditField)).toEqual(editBefore)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editorBefore)
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('N 编辑态中格内拖选收口（up 位移超 slop）：同格不退态，不露源码（#W339）', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editBefore = view.state.field(tableEditField)
    // 格内 up 相对 down 位移超 slop（拖选收口路径）：tile 内 up 一律不退态
    fireMouse(td, 'mousedown', { detail: 1, buttons: 1, clientX: 21, clientY: 1 })
    fireMouse(td, 'mouseup', { detail: 1, buttons: 0, clientX: 21, clientY: 12 })
    expect(view.state.field(tableEditField)).toEqual(editBefore)
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('M 编辑态中同格单击（detail=1）：编辑面零重建（tile 不摘），doc 不动', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editBefore = view.state.field(tableEditField)
    const editorBefore = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)
    clickCell(view, td, 21)
    expect(view.state.field(tableEditField)).toEqual(editBefore)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editorBefore)
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('cell 上修饰键单击：置编辑态，不落源码选区', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCellDetail(view, td, 1, { ctrlKey: true })
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(view.contentDOM.querySelector('table.md-table__grid')).not.toBeNull()
    expect(view.contentDOM.textContent).not.toContain('|')
  })

  test('编辑面内双击：编辑态保住（选词交 textarea 原生，不退源码面）', () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const before = view.state.field(tableEditField)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)!
    fireMouse(editor, 'mousedown', { detail: 2, buttons: 1, clientX: 21, clientY: 1 })
    expect(view.state.field(tableEditField)).toEqual(before)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  test('编辑态改值后双击另一格：写回旧格并进新格（改动不丢、不露源码）', () => {
    const view = makeView(DOC, tableRegistry())
    const td0 = cellsOf(view)[2]! // body[0][0] = '丙三'
    clickCell(view, td0, 21)
    const editor = view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`) as HTMLTextAreaElement
    editor.value = '丙三改'
    // 进格后编辑态 tile 重建：改值后重取连接态的格 B 引用再派发（旧 td 已脱离文档）。
    const td1 = cellsOf(view)[3]! // body[0][1] = '丁四'
    clickCellDetail(view, td1, 2)
    expect(view.state.doc.toString()).toContain('丙三改')
    const edit = view.state.field(tableEditField)
    expect(edit).not.toBeNull()
    expect(edit!.row).toBe(1)
    expect(edit!.col).toBe(1)
    expect(view.contentDOM.textContent).not.toContain('|')
  })
})


describe('#W341-A：焦点交接全程 preventScroll（点靠下格子不得拽页面）', () => {
  test('进格后 textarea.focus 的每一次调用都带 {preventScroll:true}', async () => {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    const spy = vi.spyOn(HTMLTextAreaElement.prototype, 'focus')
    clickCell(view, td, 21)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).not.toBeNull()
    // attach 同步焦、double-rAF 补焦、refocus 守卫都在 rAF 节拍上：等三帧再断言，
    // 覆盖同步与异步两条交接路径（jsdom 的 focus(options) 原样转递实参）。
    for (let i = 0; i < 3; i++) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    }
    expect(spy.mock.calls.length, 'textarea.focus 至少被调一次').toBeGreaterThan(0)
    for (const call of spy.mock.calls) {
      expect(call[0], 'focus 只许带 {preventScroll:true}').toEqual({ preventScroll: true })
    }
    spy.mockRestore()
    view.destroy()
  })
})

describe('W346 诊断读口：isCellEditActive（只读，不派发）', () => {
  test('field 未装配返回 false 不抛；装配后初值 false，置位后 true', () => {
    const bare = EditorState.create({ doc: '| 甲 |\n| - |' })
    expect(isCellEditActive(bare)).toBe(false)
    const withField = EditorState.create({ doc: '| 甲 |\n| - |', extensions: tableEditField })
    expect(isCellEditActive(withField)).toBe(false)
    const set = withField.update({ effects: setTableEdit.of({ from: 0, to: 5, row: 0, col: 0 }) })
    expect(isCellEditActive(set.state)).toBe(true)
  })
})

/**
 * #W594 A（P0）：格内未提交文本在「切标签」这条路径上没有提交点。
 *
 * 真机症状（锋哥 2026-12-06）：「在回填表某一行写入文字（例如第九行），切换 tab
 * 再回来，写入的文字丢失。」
 *
 * 机理：切标签＝`MarkdownEditor` 的 `sessions.switchTo` → 先把当前 state 归位到
 * 旧标签的账本、再 `view.setState(新 state)`（document-sessions.ts :112-140）。
 * 格内文字只活在 textarea 里，而截止 #W594 只有三条提交点（Enter／Tab／
 * contentDOM 内 tile 外 mousedown），没有一条覆盖「点标签条」——标签条在
 * `contentDOM` **外**，守卫只挂在 contentDOM 上，于是账本里那份旧 state 没有这几个
 * 字，切回来自然没有。
 *
 * 修法（保守，全部在 editor-core 内）：收尾守卫的监听根从 contentDOM 扩到
 * `ownerDocument`（点击落地前先写回），再给编辑面补 `focusout`（焦点被面板／
 * 程序化移走的路径）。两条都只**增加**提交时机，不改换格路径与写回语义。
 */
describe('#W594 A：切标签前把格内未提交文本写回', () => {
  /** 进格打字（真鼠标路径进态；textarea 是原生控件，值直接按用户敲进去的样子给）。 */
  function typeInCell(view: EditorView, text: string): HTMLTextAreaElement {
    const td = cellsOf(view)[2]! // body[0][0] = '丙三'
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement
    editor.value = text
    return editor
  }

  const otherState = (): EditorState =>
    EditorState.create({
      doc: '另一篇文档。',
      extensions: [
        markdown(),
        history(),
        tableEditField,
        createPreviewExtension({ widgets: tableRegistry() }),
      ],
    })

  test('点标签条（contentDOM 外的 tab）mousedown：旧 state 已带字，切走再切回不丢', () => {
    const view = makeView(DOC, tableRegistry())
    typeInCell(view, '丙三改')
    // 标签条不在 contentDOM 内（真壳是顶部 tab 按钮／侧栏文件项／quick-open 行）。
    const tab = document.createElement('button')
    document.body.appendChild(tab)
    fireMouse(tab, 'mousedown', { detail: 1, buttons: 1 })
    // switchTo 的缓存拍：这一拍读到的 host.state 就是旧标签留下的那份 state。
    const cached = view.state
    view.setState(otherState())
    expect(cached.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    // 切回来：缓存命中，字还在。
    view.setState(cached)
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
  })

  test('编辑面 focusout：焦点被面板／程序化移走也写回', () => {
    const view = makeView(DOC, tableRegistry())
    const editor = typeInCell(view, '丙三改')
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
  })

  test('未改动时 focusout：不派发、编辑态保持（不制造无谓写回退态）', () => {
    const view = makeView(DOC, tableRegistry())
    const editor = typeInCell(view, '丙三')
    const dispatch = vi.spyOn(view, 'dispatch')
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    expect(dispatch).not.toHaveBeenCalled()
    expect(view.state.field(tableEditField)).not.toBeNull()
  })
})

/**
 * #W764（P0）：格内编辑时点命令栏「格式」钮，光标跳出表格。
 *
 * 真机症状（锋哥 1.12.1 原话）：「在单元格选中某段文字，使用命令栏中的"格式"，
 * 光标会跳出表格。」
 *
 * 机理：命令栏触发钮与它弹出的面板都在 `contentDOM` 外——
 * ① 按钮 mousedown 被 `tableCellEditGuard()` 当成「离开格子」，当场写回退态；
 * ② 面板开即首项获焦，编辑面 `focusout` 再写一次。
 * 于是面板拿到命令时 `activeCellEditor(view)` 已空，命令落到正文选区。
 *
 * 修法：应用外框打 `data-cell-edit-keep` 标记，两道闸都认它——mousedown 只
 * `preventDefault()`（保焦点、保 textarea 选区），focusout 看 `relatedTarget` 是否
 * 在标记内。标记外一切照旧（W594、M1-259 B④ 老契约不松，另有既有测试钉住）。
 */
describe('#W764：格内编辑时应用外框的点击与焦点转移不算离开格子', () => {
  /** 进格打字（真鼠标路径进态，与 #W594 同一装置）。 */
  function enterCellWithText(view: EditorView, text: string): HTMLTextAreaElement {
    const td = cellsOf(view)[2]! // body[0][0] = '丙三'
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement
    editor.value = text
    return editor
  }

  /** 应用外框标记（渲染层就是 `dataset.cellEditKeep = '1'`；这里写字面量，钉真机口径）。 */
  function markedFrame(): HTMLElement {
    const frame = document.createElement('div')
    frame.setAttribute('data-cell-edit-keep', '1')
    document.body.appendChild(frame)
    return frame
  }

  test('标记名对外只此一份（渲染层照抄，不许另写字面量）', () => {
    expect(CELL_EDIT_KEEP_ATTR).toBe('data-cell-edit-keep')
  })

  test('标记内 mousedown：不写回、不退态、焦点与选区都在，且拦下默认行为', () => {
    const view = makeView(DOC, tableRegistry())
    const editor = enterCellWithText(view, '丙三改')
    editor.setSelectionRange(1, 2)
    const frame = markedFrame()
    const event = fireMouse(frame, 'mousedown', { detail: 1, buttons: 1 })
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(editor)
    expect(editor.selectionStart).toBe(1)
    expect(editor.selectionEnd).toBe(2)
    expect(view.contentDOM.querySelector(`textarea.${TABLE_CELL_EDITOR_CLASS}`)).toBe(editor)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(view.state.doc.toString()).toBe(DOC)

    // 同一测试里对未标记元素派 mousedown：照旧写回退态（老契约一个字不改）。
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    fireMouse(outside, 'mousedown', { detail: 1, buttons: 1 })
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
  })

  test('标记内的任意子元素（面板里的菜单项）mousedown 同样算在标记内', () => {
    const view = makeView(DOC, tableRegistry())
    const editor = enterCellWithText(view, '丙三改')
    const frame = markedFrame()
    const item = document.createElement('button')
    frame.appendChild(item)
    const event = fireMouse(item, 'mousedown', { detail: 1, buttons: 1 })
    expect(event.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(editor)
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
  })

  test('focusout 到标记内：不写回、不退态、未提交文字还在；焦点出到正文照旧写回', () => {
    const view = makeView(DOC, tableRegistry())
    const editor = enterCellWithText(view, '丙三改')
    const frame = markedFrame()
    const item = document.createElement('button')
    frame.appendChild(item)

    // 触发钮 → 面板／面板内游走：焦点去向在标记内，不算离开格子。
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: item }))
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(editor.isConnected).toBe(true)
    expect(editor.value).toBe('丙三改')

    // 焦点出到正文（标记外）：照旧写回并退态。
    editor.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: view.contentDOM }),
    )
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
  })

  test('R7-6 2.1.2 软 keep（设置面板）：不拦默认行为（select 可获焦开下拉）、不写回不退态；focusout 到软 keep 内不收尾', () => {
    expect(CELL_EDIT_SOFT_KEEP_ATTR).toBe('data-cell-edit-soft-keep')
    const view = makeView(DOC, tableRegistry())
    const editor = enterCellWithText(view, '丙三改')
    editor.setSelectionRange(1, 2)
    const frame = document.createElement('div')
    frame.setAttribute('data-cell-edit-soft-keep', '1')
    const select = document.createElement('select')
    frame.appendChild(select)
    document.body.appendChild(frame)

    // 软 keep：mousedown 不被 preventDefault（焦点可落到 select 上、原生下拉可开），但不写回。
    const event = fireMouse(select, 'mousedown', { detail: 1, buttons: 1 })
    expect(event.defaultPrevented).toBe(false)
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(editor.selectionStart).toBe(1)

    // focusout 到软 keep 内（点设置面板里的控件）：不写回、不退态、textarea 选区还在。
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: select }))
    expect(view.state.doc.toString()).toBe(DOC)
    expect(view.state.field(tableEditField)).not.toBeNull()
    expect(editor.isConnected).toBe(true)
    expect(editor.value).toBe('丙三改')
    expect(editor.selectionStart).toBe(1)
    expect(editor.selectionEnd).toBe(2)

    // 焦点出到标记外（正文）：照旧写回并退态。
    editor.dispatchEvent(
      new FocusEvent('focusout', { bubbles: true, relatedTarget: view.contentDOM }),
    )
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).toBeNull()
  })
})

/**
 * R3-14 / R3-15：保存与切源码模式前把活动格内编辑面的未提交值写回 doc。
 *
 * beta.1 真机格 4（`docs/status/m3-windows-issues.md`）：格内编辑态（textarea 持焦）时
 * 一次 Ctrl+S 写的是旧 doc、Ctrl+/ 切源码直接丢未提交值——根因都是没先 flush。
 * `flushActiveTableCellEdit` 只写回、**保持编辑态与焦点**（区别于 Enter/Tab/点格外收尾的
 * `commitTableCellEdit`：那条会退态），调用方（App 保存 / MarkdownEditor 切模式）再继续
 * 自己的读 doc 保存或 `setTableEdit.of(null)`+reconfigure。
 */
describe('R3-14/R3-15：flushActiveTableCellEdit（写回未提交格内编辑，保持编辑态）', () => {
  function editFirstBodyCell(): { view: EditorView; editor: HTMLTextAreaElement } {
    const view = makeView(DOC, tableRegistry())
    const td = cellsOf(view)[2]!
    spyCoords(view, 21, T_FROM)
    clickCell(view, td, 21)
    const editor = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement
    return { view, editor }
  }

  test('未提交值写回 doc，编辑态/焦点保持（不退出、不丢字）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三改'
    const anchorBefore = view.state.selection.main.anchor

    expect(flushActiveTableCellEdit(view)).toBe(true)

    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    // 编辑态仍活着：field 非空、新编辑面在、值是新值、焦点在新编辑面
    expect(view.state.field(tableEditField)).not.toBeNull()
    const next = view.contentDOM.querySelector(
      `textarea.${TABLE_CELL_EDITOR_CLASS}`,
    ) as HTMLTextAreaElement
    expect(next).toBeTruthy()
    expect(next.value).toBe('丙三改')
    expect(document.activeElement).toBe(next)
    // 主选区不因 flush 被改动（保持编辑态 = 不碰光标语义；区别于 commitTableCellEdit 落块外）
    expect(view.state.selection.main.anchor).toBe(anchorBefore)
  })

  test('写回后再次 flush：无未提交改动 → false、不再派发（不重复写）', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三改'
    expect(flushActiveTableCellEdit(view)).toBe(true)
    const dispatch = vi.spyOn(view, 'dispatch')
    expect(flushActiveTableCellEdit(view)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', '丙三改'))
    expect(view.state.field(tableEditField)).not.toBeNull()
  })

  test('值未变：false、不派发、编辑态保持', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = '丙三'
    const dispatch = vi.spyOn(view, 'dispatch')
    expect(flushActiveTableCellEdit(view)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    expect(view.state.field(tableEditField)).not.toBeNull()
  })

  test('无活动编辑面：false、不派发', () => {
    const view = makeView(DOC, tableRegistry())
    const dispatch = vi.spyOn(view, 'dispatch')
    expect(flushActiveTableCellEdit(view)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })

  test('转义规则同写回：竖线转义、换行折空格；编辑态保持', () => {
    const { view, editor } = editFirstBodyCell()
    editor.value = 'a|b\nc'
    expect(flushActiveTableCellEdit(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(DOC.replace('丙三', 'a\\|b c'))
    expect(view.state.field(tableEditField)).not.toBeNull()
  })
})
