// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import {
  CODE_INDENT,
  adjacentCellTarget,
  codeBlockAt,
  dedentInCodeBlock,
  editingKeymap,
  indentInCodeBlock,
  splitTableCells,
  tableBlockAt,
  tableCellRows,
  tableNavigation,
} from './edit'
import { parseDocument } from './scan'

const TABLE = ['| a | b |', '| - | - |', '| 1 | 2 |'].join('\n')
const CODE = ['```ts', 'const a = 1', '```'].join('\n')

/** 命令只读 `view.state` / `view.dispatch`，不需要真 DOM。 */
function harness(doc: string, anchor: number, head = anchor) {
  let state = EditorState.create({ doc, selection: { anchor, head } })
  const view = {
    get state() {
      return state
    },
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      state = state.update(spec).state
    },
  } as unknown as EditorView
  return {
    view,
    get doc() {
      return state.doc.toString()
    },
    get selection() {
      return state.selection.main
    },
  }
}

describe('splitTableCells：单元格切分', () => {
  test('外侧竖线不进单元格，两端空白去掉', () => {
    expect(splitTableCells(TABLE, 0, 9)).toEqual([
      { from: 2, to: 3 },
      { from: 6, to: 7 },
    ])
  })

  test('没有外侧竖线的表也能切', () => {
    expect(splitTableCells('a | b', 0, 5)).toEqual([
      { from: 0, to: 1 },
      { from: 4, to: 5 },
    ])
  })

  test('空单元格保留（`| a || b |` 中间那格是真空格）', () => {
    expect(splitTableCells('| a || b |', 0, 10)).toEqual([
      { from: 2, to: 3 },
      { from: 5, to: 5 },
      { from: 7, to: 8 },
    ])
  })

  test('转义 `\\|` 不算分隔符', () => {
    expect(splitTableCells('| a \\| b | c |', 0, 14)).toEqual([
      { from: 2, to: 8 },
      { from: 11, to: 12 },
    ])
  })

  test('整行没有分隔符时整行算一格', () => {
    expect(splitTableCells('  plain  ', 0, 9)).toEqual([{ from: 2, to: 7 }])
  })
})

describe('tableCellRows / tableBlockAt：表格定位', () => {
  const blocks = () => parseDocument(TABLE).blocks

  test('对齐行不进可跳格序列', () => {
    const table = tableBlockAt(blocks(), 0)
    expect(table).not.toBeNull()
    const rows = tableCellRows(TABLE, table!)
    expect(rows).toHaveLength(2)
    expect(rows[0].map((cell) => TABLE.slice(cell.from, cell.to))).toEqual(['a', 'b'])
    expect(rows[1].map((cell) => TABLE.slice(cell.from, cell.to))).toEqual(['1', '2'])
  })

  test('块区间内的任意位置都命中表格块', () => {
    const table = tableBlockAt(blocks(), TABLE.length - 1)
    expect(table?.kind).toBe('table')
    expect(tableBlockAt(blocks(), TABLE.length + 1)).toBeNull()
  })

  test('代码块定位：围栏行与内容行都算块内', () => {
    const found = codeBlockAt(parseDocument(CODE).blocks, CODE.indexOf('const'))
    expect(found?.kind).toBe('code')
    expect(codeBlockAt(parseDocument(CODE).blocks, CODE.length + 1)).toBeNull()
  })
})

describe('adjacentCellTarget：Tab 跳格目标', () => {
  const rows = () => tableCellRows(TABLE, tableBlockAt(parseDocument(TABLE).blocks, 0)!)

  test('同一行内前进到下一格', () => {
    expect(adjacentCellTarget(rows(), 2, 1)).toBe(6)
  })

  test('行末前进回绕到下一行首格', () => {
    expect(adjacentCellTarget(rows(), 6, 1)).toBe(TABLE.indexOf('| 1 |') + 2)
  })

  test('最后一格再前进：null（键位吞掉，不甩焦点）', () => {
    expect(adjacentCellTarget(rows(), TABLE.lastIndexOf('2'), 1)).toBeNull()
  })

  test('首格后退：null；中间格后退到前一格', () => {
    expect(adjacentCellTarget(rows(), 2, -1)).toBeNull()
    expect(adjacentCellTarget(rows(), 6, -1)).toBe(2)
  })

  test('光标不在格内：前进落首格、后退落末格', () => {
    expect(adjacentCellTarget(rows(), 0, 1)).toBe(2)
    expect(adjacentCellTarget(rows(), 0, -1)).toBe(TABLE.lastIndexOf('2'))
  })
})

describe('tableNavigation：活动表格里的 Tab / Shift+Tab', () => {
  test('Tab 把光标移到下一格', () => {
    const h = harness(TABLE, 2)
    expect(tableNavigation(1)(h.view)).toBe(true)
    expect(h.selection.anchor).toBe(6)
  })

  test('Shift+Tab 回到上一格', () => {
    const h = harness(TABLE, 6)
    expect(tableNavigation(-1)(h.view)).toBe(true)
    expect(h.selection.anchor).toBe(2)
  })

  test('最后一格 Tab：命中但不动光标（不把焦点交给外壳）', () => {
    const h = harness(TABLE, TABLE.lastIndexOf('2'))
    expect(tableNavigation(1)(h.view)).toBe(true)
    expect(h.selection.anchor).toBe(TABLE.lastIndexOf('2'))
    expect(h.doc).toBe(TABLE)
  })

  test('表格外返回 false，交还通用键位', () => {
    const h = harness('para\n', 2)
    expect(tableNavigation(1)(h.view)).toBe(false)
  })

  test('表格内换格不改文档（撤销栈干净）', () => {
    const h = harness(TABLE, 2)
    tableNavigation(1)(h.view)
    expect(h.doc).toBe(TABLE)
  })
})

describe('indentInCodeBlock / dedentInCodeBlock', () => {
  test('代码块内 Tab 在光标处插两个空格', () => {
    const h = harness(CODE, CODE.indexOf('const'))
    expect(indentInCodeBlock(h.view)).toBe(true)
    expect(h.doc).toBe(CODE.replace('const', `${CODE_INDENT}const`))
  })

  test('跨行选区：每行各加两个空格', () => {
    const doc = ['```', 'a', 'b', '```'].join('\n')
    const from = doc.indexOf('a')
    const to = doc.indexOf('b') + 1
    const h = harness(doc, from, to)
    expect(indentInCodeBlock(h.view)).toBe(true)
    expect(h.doc).toBe(['```', '  a', '  b', '```'].join('\n'))
  })

  test('代码块外返回 false（不抢普通段落的 Tab）', () => {
    const h = harness('para\n', 2)
    expect(indentInCodeBlock(h.view)).toBe(false)
    expect(h.doc).toBe('para\n')
  })

  test('未闭合围栏也能插缩进（块延伸到文末）', () => {
    const doc = '```ts\nconst a = 1'
    const h = harness(doc, doc.indexOf('const'))
    expect(indentInCodeBlock(h.view)).toBe(true)
    expect(h.doc).toBe('```ts\n  const a = 1')
  })

  test('Shift+Tab 去掉两个前导空格；没有缩进也算命中', () => {
    const doc = '```\n    x\n```\n'
    const h = harness(doc, doc.indexOf('x'))
    expect(dedentInCodeBlock(h.view)).toBe(true)
    expect(h.doc).toBe('```\n  x\n```\n')

    const plain = harness('```\nx\n```\n', 5)
    expect(dedentInCodeBlock(plain.view)).toBe(true)
    expect(plain.doc).toBe('```\nx\n```\n')
  })
})

describe('editingKeymap：键位组合', () => {
  test('返回一个可挂进 extensions 的扩展，Tab 优先表格再代码块', () => {
    const extension = editingKeymap() as Extension
    expect(extension).toBeTruthy()
  })

  /**
   * 真 keydown：挂一个真 `EditorView`，把 `KeyboardEvent` 打到 `contentDOM`，
   * 断言按键被吃掉（`defaultPrevented`）且光标/文档按预期变化。
   * 只断言 `editingKeymap()` 非空挡不住「键位没绑上」的回归。
   */
  function realView(doc: string, anchor: number): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor },
        extensions: [editingKeymap()],
      }),
      parent: document.body,
    })
  }

  function pressTab(view: EditorView, shift = false): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: shift,
      bubbles: true,
      cancelable: true,
    })
    view.contentDOM.dispatchEvent(event)
    return event
  }

  test('表格内 Tab：第 1 格 → 第 2 格，按键被吃掉', () => {
    const view = realView(TABLE, 2)
    const event = pressTab(view)
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.selection.main.head).toBe(6)
    view.destroy()
  })

  test('表格内 Shift+Tab：第 2 格 → 第 1 格，按键被吃掉', () => {
    const view = realView(TABLE, 6)
    const event = pressTab(view, true)
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.selection.main.head).toBe(2)
    view.destroy()
  })

  test('代码块内 Tab：光标处插两个空格，按键被吃掉', () => {
    const doc = ['```', 'x', '```'].join('\n')
    const view = realView(doc, doc.indexOf('x') + 1)
    const event = pressTab(view)
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe(['```', 'x  ', '```'].join('\n'))
    view.destroy()
  })

  test('两者都不命中：按键交还外壳，doc 不变', () => {
    const view = realView('para\n', 2)
    const event = pressTab(view)
    expect(event.defaultPrevented).toBe(false)
    expect(view.state.doc.toString()).toBe('para\n')
    view.destroy()
  })
})

describe('tableCellRows：引用里的表格', () => {
  const QUOTED = ['> | a | b |', '> | - | - |', '> | 1 | 2 |'].join('\n')

  test('剥掉每行行首的 > 再切格，单元格范围落在内容上', () => {
    const table = parseDocument(QUOTED).blocks.find((block) => block.kind === 'table')
    expect(table).toBeDefined()
    const rows = tableCellRows(QUOTED, table!)
    expect(rows).toHaveLength(2)
    expect(rows[0].map((cell) => QUOTED.slice(cell.from, cell.to))).toEqual(['a', 'b'])
    expect(rows[1].map((cell) => QUOTED.slice(cell.from, cell.to))).toEqual(['1', '2'])
  })

  test('引用内 Tab 从第 1 格到第 2 格', () => {
    const h = harness(QUOTED, QUOTED.lastIndexOf('1'))
    expect(tableNavigation(1)(h.view)).toBe(true)
    expect(h.selection.anchor).toBe(QUOTED.lastIndexOf('2'))
  })
})
