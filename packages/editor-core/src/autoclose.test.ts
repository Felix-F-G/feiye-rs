// @vitest-environment jsdom
import { defaultKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState, type Transaction } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { shortcuts } from './shortcuts'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * 与产品装配同构的最小扩展集：`markdown({ addKeymap: false })`（inCode 判定靠
 * Lezer 树）＋ `keymap.of(defaultKeymap)`（产品侧 MarkdownEditor extensionsOf
 * 前段的兜底键位，Backspace 单删落在这里）＋ `shortcuts()`（M1-85 起 autoPair
 * 在前、autoclose 在后）。keymap 在 shortcuts() 之前注册＝与产品 extensionsOf
 * 同序；keymap facet 同优先级先注册先中（state dist 平铺序＋2026-11-17 探针），
 * 故 closeBracketsKeymap 靠 autocloseExtension 内的 Prec.high 抬过 default——
 * 成对删除先表态，declining 落回 defaultKeymap 单删。
 */
function view(doc: string, anchor: number, head = anchor): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor, head },
      extensions: [markdown({ addKeymap: false }), keymap.of(defaultKeymap), shortcuts()],
    }),
    parent: document.body,
  })
}

function press(target: EditorView, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  target.contentDOM.dispatchEvent(event)
  return event
}

/**
 * 走真实 facet 链的输入模拟：按 `state.facet(EditorView.inputHandler)` 的数组序
 * `.some()` 先真先赢，全部 declining 时走默认插入路径——与 CM6 view 内部输入
 * 分发顺序一致。装配序（autoPair → autoclose）与守卫语义都由这条链钉住。
 */
function typeText(target: EditorView, text: string): void {
  const { from, to } = target.state.selection.main
  // 与 view 内部 applyDOMChangeInner 同构（@codemirror/view 6.43.15 dist:4399-4402）：
  // 第 5 参 insert 是「默认插入事务」的记忆化 thunk，handler 需要时自取；全部
  // declining 时由调用方 dispatch 它。facet 签名（view d.ts:1223）第 5 参必填，
  // 不能按 4 参直调。
  let defaultTr: Transaction | undefined
  const defaultInsert = (): Transaction =>
    (defaultTr ??= target.state.update({
      changes: { from, to, insert: text },
      selection: { anchor: from + text.length },
      userEvent: 'input.type',
    }))
  for (const handler of target.state.facet(EditorView.inputHandler)) {
    if (handler(target, from, to, text, defaultInsert)) return
  }
  target.dispatch(defaultInsert())
}

describe('M1-85 autoclose：closeBrackets 接管 { " \' 配对与包裹', () => {
  test('`{` 配对：输入得 `{}` 光标居中', () => {
    const editor = view('', 0)
    typeText(editor, '{')
    expect(editor.state.doc.toString()).toBe('{}')
    expect(editor.state.selection.main.anchor).toBe(1)
    editor.destroy()
  })

  test(`'"' 配对：输入得 "" 光标居中`, () => {
    const editor = view('', 0)
    typeText(editor, '"')
    expect(editor.state.doc.toString()).toBe('""')
    expect(editor.state.selection.main.anchor).toBe(1)
    editor.destroy()
  })

  test(`"'" 配对：输入得 '' 光标居中`, () => {
    const editor = view('', 0)
    typeText(editor, "'")
    expect(editor.state.doc.toString()).toBe("''")
    expect(editor.state.selection.main.anchor).toBe(1)
    editor.destroy()
  })

  test('`{` 活体跳过：配对后输入 `}` 跳过而非插第二个', () => {
    const editor = view('', 0)
    typeText(editor, '{')
    // 活体跳过的前提是配对真发生过（closedBracket 标记随 closeBrackets 的事务落）。
    expect(editor.state.doc.toString()).toBe('{}')
    expect(editor.state.selection.main.anchor).toBe(1)
    typeText(editor, '}')
    expect(editor.state.doc.toString()).toBe('{}')
    expect(editor.state.selection.main.anchor).toBe(2)
    editor.destroy()
  })

  test('`(` 选中包裹：选区被 ( ) 包住且选区保持', () => {
    const editor = view('bold', 0, 4)
    typeText(editor, '(')
    expect(editor.state.doc.toString()).toBe('(bold)')
    expect(editor.state.selection.main.anchor).toBe(1)
    expect(editor.state.selection.main.head).toBe(5)
    editor.destroy()
  })

  test(`'"' 选中包裹：选区被 " " 包住且选区保持`, () => {
    const editor = view('bold', 0, 4)
    typeText(editor, '"')
    expect(editor.state.doc.toString()).toBe('"bold"')
    expect(editor.state.selection.main.anchor).toBe(1)
    expect(editor.state.selection.main.head).toBe(5)
    editor.destroy()
  })

  test('`*` 选中包裹：选区被 * * 包住且选区保持（Markdown 特例，autoPair 侧）', () => {
    const editor = view('bold', 0, 4)
    typeText(editor, '*')
    expect(editor.state.doc.toString()).toBe('*bold*')
    expect(editor.state.selection.main.anchor).toBe(1)
    expect(editor.state.selection.main.head).toBe(5)
    editor.destroy()
  })

  test('成对 Backspace（真 keydown）：() 中间退格一对同删', () => {
    const editor = view('()', 1)
    press(editor, 'Backspace')
    expect(editor.state.doc.toString()).toBe('')
    expect(editor.state.selection.main.anchor).toBe(0)
    editor.destroy()
  })
})

describe('M1-85 绿钉：M0-12 autoPair 既有语义不被 closeBrackets 入链改写', () => {
  test('`(` 句中照常配对（词字符前不配对是 closeBrackets 的守卫，autoPair 先表态）', () => {
    const editor = view('ab', 1)
    typeText(editor, '(')
    expect(editor.state.doc.toString()).toBe('a()b')
    expect(editor.state.selection.main.anchor).toBe(2)
    editor.destroy()
  })

  test('inCode 内 `(` 原样落下（autoPair 硬约束吞下输入，不漏给 closeBrackets）', () => {
    const editor = view('a `xy` b', 4)
    typeText(editor, '(')
    expect(editor.state.doc.toString()).toBe('a `x(y` b')
    expect(editor.state.selection.main.anchor).toBe(5)
    editor.destroy()
  })

  test('行首 `*` 不配对（列表入口守卫）', () => {
    const editor = view('', 0)
    typeText(editor, '*')
    expect(editor.state.doc.toString()).toBe('*')
    expect(editor.state.selection.main.anchor).toBe(1)
    editor.destroy()
  })

  test('`)` 跳过：光标后已是 ) 时直接越过（autoPair CLOSERS）', () => {
    const editor = view('()', 1)
    typeText(editor, ')')
    expect(editor.state.doc.toString()).toBe('()')
    expect(editor.state.selection.main.anchor).toBe(2)
    editor.destroy()
  })

  test('全角 `（` 原生输入，不进任何配对集', () => {
    const editor = view('', 0)
    typeText(editor, '（')
    expect(editor.state.doc.toString()).toBe('（')
    expect(editor.state.selection.main.anchor).toBe(1)
    editor.destroy()
  })

  test(`'"' 词字符前不配对（closeBrackets 守卫，正文中撇号/引号照常输入）`, () => {
    const editor = view('abcd', 2)
    typeText(editor, '"')
    expect(editor.state.doc.toString()).toBe('ab"cd')
    expect(editor.state.selection.main.anchor).toBe(3)
    editor.destroy()
  })

  test('反引号 / `_` 选中包裹两套都不接：原生替换选区', () => {
    const tick = view('bold', 0, 4)
    typeText(tick, '`')
    expect(tick.state.doc.toString()).toBe('`')
    expect(tick.state.selection.main.anchor).toBe(1)
    tick.destroy()
    const under = view('bold', 0, 4)
    typeText(under, '_')
    expect(under.state.doc.toString()).toBe('_')
    expect(under.state.selection.main.anchor).toBe(1)
    under.destroy()
  })

  test('`**` 中间 Backspace 单删不成对删（`*` 不在 closeBrackets 配置集）', () => {
    const editor = view('**', 1)
    press(editor, 'Backspace')
    expect(editor.state.doc.toString()).toBe('*')
    expect(editor.state.selection.main.anchor).toBe(0)
    editor.destroy()
  })

  test('inCode 内非词字符旁 `(` 原样落下（钉运行序：autoPair 必须先于 autoclose 表态）', () => {
    // closeBrackets 的词字符守卫会把多数代码内场景挡回去、遮住运行序翻转；
    // 前后都是空白时若 closeBrackets 先跑就会配对成 `a ` ()` b`——本例是运行序
    // 的判别用例（判别力三段实证：探针证注册序即运行序；既有绿钉「句中照常配对」
    // 证 closeBrackets 非词字符旁会配对；既有绿钉「inCode `(` 原样落下」证
    // autoPair 守卫吞输入）。（2026-11-17 订正：doc 夹具原多打一个空格，属期望
    // 写错——光标应在闭合反引号前一位；期望形状与 anchor 未动，不是实现让步。）
    const editor = view('a ` ` b', 4)
    typeText(editor, '(')
    expect(editor.state.doc.toString()).toBe('a ` (` b')
    expect(editor.state.selection.main.anchor).toBe(5)
    editor.destroy()
  })
})
