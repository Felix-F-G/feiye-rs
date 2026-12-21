// @vitest-environment jsdom
import { EditorSelection, EditorState, Transaction } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { history, undo } from '@codemirror/commands'
import { describe, expect, test } from 'vitest'
import { tableBlankLine } from './table-blank-line'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const TABLE = '| a | b |\n|---|---|\n| c | d |\n'

function view(doc: string, cursor: number, extra: Extension[] = []): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [history(), tableBlankLine(), ...extra],
    }),
    parent: document.body,
  })
}

/** 模拟一次用户输入（typing / paste / compose 由 userEvent 区分）。 */
function type(target: EditorView, from: number, text: string, userEvent = 'input.type'): void {
  target.dispatch({ changes: { from, to: from, insert: text }, userEvent })
}

describe('M1-10 表格下输入侧补空行（首字符输入前插，Lead 裁定 2026-11-14）', () => {
  test('表末行下方敲正文：同事务补空行，正文成独立段落', () => {
    const editor = view(TABLE, TABLE.length)
    type(editor, TABLE.length, '正文')
    expect(editor.state.doc.toString()).toBe(`${TABLE}\n正文`)
    // 光标跟随到补入空行之后的正文尾
    expect(editor.state.selection.main.head).toBe(TABLE.length + 1 + '正文'.length)
    editor.destroy()
  })

  test('一步撤销：回到「表格末行、无空行」原态（验收 :28，同事务一步撤销）', () => {
    const editor = view(TABLE, TABLE.length)
    type(editor, TABLE.length, '正文')
    undo(editor)
    expect(editor.state.doc.toString()).toBe(TABLE)
    expect(editor.state.selection.main.head).toBe(TABLE.length)
    editor.destroy()
  })

  test('撤销分组不破：补空行事务与后续打字同组，一次 Ctrl+Z 全清', () => {
    const editor = view(TABLE, TABLE.length)
    type(editor, TABLE.length, '正')
    type(editor, editor.state.selection.main.head, '文')
    undo(editor)
    expect(editor.state.doc.toString()).toBe(TABLE)
    editor.destroy()
  })

  test('手工续行不插：`| e | f |` 是加行不是正文', () => {
    const editor = view(TABLE, TABLE.length)
    type(editor, TABLE.length, '| e | f |')
    expect(editor.state.doc.toString()).toBe(`${TABLE}| e | f |`)
    editor.destroy()
  })

  test('打断构造不插：列表 / 引用 / 标题 / 围栏 / 纯空白', () => {
    for (const text of ['- 项', '> 引', '# 标', '```', '   ']) {
      const editor = view(TABLE, TABLE.length)
      type(editor, TABLE.length, text)
      expect(editor.state.doc.toString()).toBe(`${TABLE}${text}`)
      editor.destroy()
    }
  })

  test('隔一个空行再打字不插（非紧贴行）', () => {
    const editor = view(`${TABLE}\n`, TABLE.length + 1)
    type(editor, TABLE.length + 1, '正文')
    expect(editor.state.doc.toString()).toBe(`${TABLE}\n正文`)
    editor.destroy()
  })

  test('表格上方打字不插（探针口径：上方正文本就不粘连）', () => {
    const editor = view(`\n${TABLE}`, 0)
    type(editor, 0, '正文')
    expect(editor.state.doc.toString()).toBe(`正文\n${TABLE}`)
    editor.destroy()
  })

  test('表内打字不插（M0-12 放行现状不回退）', () => {
    const editor = view(TABLE, 27)
    type(editor, 27, 'x')
    expect(editor.state.doc.toString()).toBe('| a | b |\n|---|---|\n| c | dx |\n')
    editor.destroy()
  })

  test('紧贴行已有正文再补打不插（辅助只管「首字符进入」）', () => {
    const editor = view(`${TABLE}正文`, TABLE.length + '正文'.length)
    type(editor, TABLE.length + '正文'.length, '更')
    expect(editor.state.doc.toString()).toBe(`${TABLE}正文更`)
    editor.destroy()
  })

  test('IME 合成期不插（Lead 裁定④：合成期保持现状，真机清单补手感）', () => {
    // 真实 userEvent（@codemirror/view dist :4469-4477）：基础 "input.type"，
    // 合成中 `+= ".compose"`，首帧再 `+= ".start"` → 两个真实形态都不得插。
    const compose = view(TABLE, TABLE.length)
    type(compose, TABLE.length, '正文', 'input.type.compose')
    expect(compose.state.doc.toString()).toBe(`${TABLE}正文`)
    compose.destroy()

    const first = view(TABLE, TABLE.length)
    type(first, TABLE.length, '正', 'input.type.compose.start')
    expect(first.state.doc.toString()).toBe(`${TABLE}正`)
    first.destroy()
  })

  test('对照组：正常打字 input.type 必须插（防合成判断改过头挡掉正常输入）', () => {
    const editor = view(TABLE, TABLE.length)
    type(editor, TABLE.length, '正文', 'input.type')
    expect(editor.state.doc.toString()).toBe(`${TABLE}\n正文`)
    editor.destroy()
  })

  test('带显式 selection 的输入事务不越界（e2e 键序回归：真实打字事务总带 selection，且是新 doc 坐标）', () => {
    const editor = view(TABLE, TABLE.length)
    // 模拟真实键序：selection 是事务后的新 doc 坐标（TABLE.length + 1 = 'x' 之后）。
    // 首版实现拿它 map oldDoc 基组合变更 → RangeError，打字事务整体被拒、字符不进 doc。
    editor.dispatch({
      changes: { from: TABLE.length, insert: 'x' },
      selection: { anchor: TABLE.length + 1 },
      userEvent: 'input.type',
    })
    expect(editor.state.doc.toString()).toBe(`${TABLE}\nx`)
    expect(editor.state.selection.main.head).toBe(TABLE.length + 2)
    editor.destroy()
  })

  test('粘贴正文同样补空行；多行粘贴不破坏表格结构', () => {
    const single = view(TABLE, TABLE.length)
    type(single, TABLE.length, '复制来的正文', 'input.paste')
    expect(single.state.doc.toString()).toBe(`${TABLE}\n复制来的正文`)
    single.destroy()

    const multi = view(TABLE, TABLE.length)
    type(multi, TABLE.length, '第一段\n第二段\n', 'input.paste')
    expect(multi.state.doc.toString()).toBe(`${TABLE}\n第一段\n第二段\n`)
    // 表格结构完好：前三行原样
    expect(multi.state.doc.sliceString(0, TABLE.length)).toBe(TABLE)
    multi.destroy()
  })

  test('非命中路径原样返回 tr、命中路径重建且显式带 userEvent（Lead 约束①，夹心探针）', () => {
    let seenBefore: Transaction | undefined
    let seenAfter: Transaction | undefined
    // transactionFilter 按声明逆序执行：before 探针放最后（先跑、看原始 tr），
    // after 探针放 guard 之前（后跑、看处理产物）。
    const captureBefore = EditorState.transactionFilter.of((tr) => {
      seenBefore = tr
      return tr
    })
    const captureAfter = EditorState.transactionFilter.of((tr) => {
      seenAfter = tr
      return tr
    })
    const editor = new EditorView({
      state: EditorState.create({
        doc: TABLE,
        selection: { anchor: TABLE.length },
        extensions: [history(), captureAfter, tableBlankLine(), captureBefore],
      }),
      parent: document.body,
    })

    // 命中：重建出的事务必须带着原 userEvent（撤销分组的凭据）
    type(editor, TABLE.length, '正文')
    expect(seenAfter).toBeDefined()
    expect(seenAfter).not.toBe(seenBefore)
    expect(seenAfter?.annotation(Transaction.userEvent)).toBe('input.type')

    // 非命中：原实例原样穿过
    seenBefore = undefined
    seenAfter = undefined
    type(editor, editor.state.selection.main.head, '| x |')
    expect(seenBefore).toBeDefined()
    expect(seenAfter).toBe(seenBefore)
    editor.destroy()
  })
})

describe('M1-13 多光标「只处理首个」契约钉（实现注释 + 票尾记档 → 测试锁行为）', () => {
  // 多光标 selection 的前提面：产品装配开了 allowMultipleSelections
  // （apps/desktop MarkdownEditor.tsx:167），测试构造照产品装配带 facet——
  // 不开 facet 时 EditorState.create 会把多 range selection asSingle() 裁成
  // 单 range（@codemirror/state dist :2770），测试就测不到多光标了。
  const MULTI = EditorState.allowMultipleSelections.of(true)
  const TWO_TABLES = `${TABLE}\n${TABLE}`

  /** 多光标版真实构造：真实 view.dispatch + 显式带 selection（改动后坐标，M1-10 教训）。 */
  function multiView(doc: string, cursors: number[]): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: EditorSelection.create(cursors.map((p) => EditorSelection.cursor(p))),
        extensions: [history(), tableBlankLine(), MULTI],
      }),
      parent: document.body,
    })
  }

  test('iterChanges 只取首个命中点：双表格双命中只补第一个，其余光标输入照常穿行落 doc', () => {
    const editor = multiView(TWO_TABLES, [TABLE.length, TWO_TABLES.length])
    // 一个事务两 range 打字：光标 1 在第一表下紧贴空行（命中候选），光标 2 在第二表下。
    // selection 是改动后（newDoc）坐标：各光标落各自输入之后。
    editor.dispatch({
      changes: [
        { from: TABLE.length, insert: '甲' },
        { from: TWO_TABLES.length, insert: '乙' },
      ],
      selection: EditorSelection.create([
        EditorSelection.cursor(TABLE.length + 1),
        EditorSelection.cursor(2 * TABLE.length + 2),
      ]),
      userEvent: 'input.type',
    })
    // 只首个命中点前插空行（'甲' 独立成段）；'乙' 照常穿行（不补，被第二表吸收
    // 是 GFM 语义现状，M1-10 票尾记档边界）——doc 形状即契约。
    expect(editor.state.doc.toString()).toBe(`${TABLE}\n甲\n${TABLE}乙`)
    editor.destroy()
  })

  test('selection 整体 map：命中光标 + 表内光标，多 range 全映射且命中侧 assoc 1 落补入空行后', () => {
    const editor = multiView(TABLE, [2, TABLE.length])
    editor.dispatch({
      changes: [
        { from: 2, insert: 'x' },
        { from: TABLE.length, insert: '甲' },
      ],
      selection: EditorSelection.create([
        EditorSelection.cursor(3),
        EditorSelection.cursor(TABLE.length + 2),
      ]),
      userEvent: 'input.type',
    })
    // 表内 'x' 穿行（不插），'甲' 前补空行。
    expect(editor.state.doc.toString()).toBe('| xa | b |\n|---|---|\n| c | d |\n\n甲')
    // 多光标 selection 整体映射（table-blank-line.ts:104 startState.selection.map(combined, 1)）：
    // 表内光标 map 过补空行插入（3 → 3），命中光标 assoc 1 落补入空行与 '甲' 之后
    // （30 + 1('x') + 1('\n') + 1('甲') = 33）。两 range 都在、顺序保持——整体 map，
    // 不是只映射首个。
    expect(editor.state.selection.ranges.map((r) => [r.from, r.to])).toEqual([[3, 3], [33, 33]])
    editor.destroy()
  })
})
