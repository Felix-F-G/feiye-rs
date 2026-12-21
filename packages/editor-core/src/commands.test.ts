import { markdown } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import {
  DEFAULT_COMMANDS,
  commandByName,
  commandRegistry,
  containerPrefixLength,
  continueTaskList,
  exitEmptyListItem,
  listIndent,
} from './commands'

/**
 * 命令只读 `view.state` / `view.dispatch`，不需要真 DOM。
 * m1-284 起带 Markdown 语言扩展：`block.body` 按语法树判标题，没有语法的 state 里
 * `syntaxTree()` 是空树（与真实编辑器不一致，会假红）。
 */
function harness(doc: string, anchor: number, head = anchor) {
  let state = EditorState.create({
    doc,
    selection: { anchor, head },
    extensions: [markdown({ addKeymap: false })],
  })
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

function run(name: string, doc: string, anchor: number, head = anchor) {
  const command = commandByName(name)
  expect(command, `未知命令 ${name}`).toBeDefined()
  const h = harness(doc, anchor, head)
  const handled = command!.run(h.view)
  return { handled, doc: h.doc, selection: h.selection }
}

/** 一段 Markdown 的 lezer 节点名——只用于「两层格式同存」这类结构断言。 */
function nodeNames(doc: string): string[] {
  const state = EditorState.create({
    doc,
    extensions: [markdown({ addKeymap: false })],
  })
  const names: string[] = []
  syntaxTree(state).iterate({
    enter: (node) => {
      names.push(node.name)
    },
  })
  return names
}

describe('命令注册表：名字与键位', () => {
  test('默认命令覆盖票面要求的每一项', () => {
    const names = DEFAULT_COMMANDS.map((command) => command.name)
    for (const expected of [
      'format.bold',
      'format.italic',
      'format.strike',
      'format.inlineCode',
      'format.link',
      'block.heading1',
      'block.heading2',
      'block.heading3',
      'block.heading4',
      'block.heading5',
      'block.heading6',
      'block.codeBlock',
      'block.quote',
      'block.bulletList',
      'block.orderedList',
      'block.taskList',
    ])
      expect(names, expected).toContain(expected)
  })

  test('有默认键的命令键位非空且唯一；无默认键的显式登记（键位另票排）', () => {
    const keys = DEFAULT_COMMANDS.map((command) => command.key).filter(
      (key): key is string => typeof key === 'string',
    )
    expect(keys.every((key) => key.length > 0)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
    expect(new Set(DEFAULT_COMMANDS.map((command) => command.name)).size).toBe(
      DEFAULT_COMMANDS.length,
    )
    // m1-279 已给 M1-1 增补的 strike／taskList 补键；仍无裁定键位的命令显式登记在此。
    expect(commandByName('insert.thematicBreak')?.key).toBeUndefined()
    expect(commandByName('format.inlineMath')?.key).toBeUndefined()
    expect(commandByName('insert.mermaid')?.key).toBeUndefined()
  })

  test('按名覆盖键位：原键让位，新键生效，未覆盖的不动', () => {
    const registry = commandRegistry({ 'format.bold': 'Ctrl-Alt-b' })
    expect(registry.keyFor('format.bold')).toBe('Ctrl-Alt-b')
    expect(registry.keyFor('format.italic')).toBe(commandByName('format.italic')!.key)
    expect(registry.keys()).not.toContain('Ctrl-b')
    expect(registry.keys()).toContain('Ctrl-Alt-b')
  })

  test('keymap() 可挂进 extensions；未知名字的覆盖被忽略（不让错字静默改键）', () => {
    const registry = commandRegistry({ 'format.boldd': 'Ctrl-Alt-b' })
    expect(registry.keymap() as Extension).toBeTruthy()
    expect(registry.keys()).toContain('Ctrl-b')
    expect(registry.keys()).not.toContain('Ctrl-Alt-b')
  })
})

describe('行内格式：选中包裹 / 无选区成对插入 / 再按一次脱壳', () => {
  test('加粗：选中文本两侧加 `**`，选区覆盖正文', () => {
    const result = run('format.bold', 'hello', 0, 5)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('**hello**')
    expect([result.selection.from, result.selection.to]).toEqual([2, 7])
  })

  test('加粗：无选区时插入成对标记，光标居中', () => {
    const result = run('format.bold', 'hello', 5)
    expect(result.doc).toBe('hello****')
    expect(result.selection.head).toBe(7)
    expect(result.selection.empty).toBe(true)
  })

  test('加粗：选区已被包裹时脱壳（不叠第二层）', () => {
    const result = run('format.bold', '**hello**', 2, 7)
    expect(result.doc).toBe('hello')
    expect([result.selection.from, result.selection.to]).toEqual([0, 5])
  })

  test('斜体：`*` 包裹；已有斜体时脱壳', () => {
    expect(run('format.italic', 'hi', 0, 2).doc).toBe('*hi*')
    expect(run('format.italic', '*hi*', 1, 3).doc).toBe('hi')
  })

  test('m1-304 腿 c：`**加粗**` 里选正文按斜体 → `***加粗***`（外层加粗不被吃掉）', () => {
    const result = run('format.italic', '**加粗**', 2, 4)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('***加粗***')
    // 外层 `**` 两字不少：整行 `*` 计数 = 3 + 3。
    expect(result.doc.split('*').length - 1).toBe(6)
  })

  test('m1-304 腿 c：粗＋斜里再按斜体是脱壳，回 `**加粗**`', () => {
    expect(run('format.italic', '***加粗***', 3, 5).doc).toBe('**加粗**')
  })

  test('m1-304 腿 c 反向：`*斜*` 里按加粗仍是 `***斜***`（外层斜体保住）', () => {
    expect(run('format.bold', '*斜*', 1, 2).doc).toBe('***斜***')
  })

  test('m1-304 腿 c：产物 AST 里 Emphasis 与 StrongEmphasis 同存', () => {
    const doc = run('format.italic', '**加粗**', 2, 4).doc
    expect(nodeNames(doc)).toEqual(expect.arrayContaining(['Emphasis', 'StrongEmphasis']))
  })

  test('m1-304 腿 c 守卫不回归：`~~a~~` 上按下标仍是一字不动', () => {
    const guarded = run('format.subscript', '~~a~~', 2, 3)
    expect(guarded.handled).toBe(false)
    expect(guarded.doc).toBe('~~a~~')
  })

  test('行内代码：反引号包裹', () => {
    expect(run('format.inlineCode', 'a=1', 0, 3).doc).toBe('`a=1`')
    expect(run('format.inlineCode', 'x', 1).doc).toBe('x``')
  })

  test('删除线：`~~` 包裹；已有删除线时脱壳；无选区插成对标记', () => {
    expect(run('format.strike', 'hi', 0, 2).doc).toBe('~~hi~~')
    expect(run('format.strike', '~~hi~~', 2, 4).doc).toBe('hi')
    const empty = run('format.strike', 'x', 1)
    expect(empty.doc).toBe('x~~~~')
    expect(empty.selection.head).toBe(3)
  })

  test('链接：有选区时正文进 `[]`，光标落在 `()` 里', () => {
    const result = run('format.link', 'hello', 0, 5)
    expect(result.doc).toBe('[hello]()')
    expect(result.selection.head).toBe(8)
  })

  test('链接：无选区时插入 `[]()`，光标在方括号内', () => {
    const result = run('format.link', '', 0)
    expect(result.doc).toBe('[]()')
    expect(result.selection.head).toBe(1)
  })

  test('只改选区、不动文档其它部分', () => {
    const result = run('format.bold', 'a b c', 2, 3)
    expect(result.doc).toBe('a **b** c')
  })
})

describe('标题：1–6 级切换', () => {
  test('无标记时加指定级别前缀', () => {
    expect(run('block.heading1', 'title', 0).doc).toBe('# title')
    expect(run('block.heading6', 'title', 0).doc).toBe('###### title')
  })

  test('同级别再按一次去掉前缀（切回正文）', () => {
    expect(run('block.heading2', '## title', 3).doc).toBe('title')
  })

  test('换级别是替换前缀，不叠加', () => {
    expect(run('block.heading3', '## title', 4).doc).toBe('### title')
    expect(run('block.heading1', '###### title', 8).doc).toBe('# title')
  })

  test('多行选区：每行各自处理，行首缩进保留', () => {
    const result = run('block.heading2', 'a\n  b', 0, 5)
    expect(result.doc).toBe('## a\n  ## b')
  })
})

/**
 * m1-304 腿 a：块标记（列表项／引用／任务框）是结构，标题命令只改它们之后的正文。
 * 判据钉住的形态写死在断言里：结构符号位置一字不动。
 */
describe('m1-304 腿 a：标题命令不顶掉列表／引用结构', () => {
  test('列表项内加标题：标记插在 `- ` 之后', () => {
    const result = run('block.heading1', '- 甲', 2)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('- # 甲')
  })

  test('列表项内换级：`- ### 甲` ＋ Ctrl-1 → `- # 甲`', () => {
    expect(run('block.heading1', '- ### 甲', 4).doc).toBe('- # 甲')
  })

  test('列表项内同级再按一次：`- ### 甲` ＋ Ctrl-3 → `- 甲`', () => {
    expect(run('block.heading3', '- ### 甲', 4).doc).toBe('- 甲')
  })

  test('引用内换级：`> ### 甲` ＋ Ctrl-1 → `> # 甲`', () => {
    expect(run('block.heading1', '> ### 甲', 4).doc).toBe('> # 甲')
  })

  test('引用套列表：`> - ### 甲` ＋ Ctrl-1 → `> - # 甲`', () => {
    expect(run('block.heading1', '> - ### 甲', 6).doc).toBe('> - # 甲')
  })

  test('缩进行只换标记：` ### 甲` ＋ Ctrl-1 → ` # 甲`（缩进保留）', () => {
    expect(run('block.heading1', ' ### 甲', 3).doc).toBe(' # 甲')
    expect(run('block.heading1', '   ### 甲', 5).doc).toBe('   # 甲')
  })

  test('任务项内落在任务框之后：`- [ ] 甲` ＋ Ctrl-2 → `- [ ] ## 甲`', () => {
    expect(run('block.heading2', '- [ ] 甲', 6).doc).toBe('- [ ] ## 甲')
  })

  test('分隔线当整块正文，不当三层列表项：`- - -` ＋ Ctrl-1 → `# - - -`', () => {
    expect(run('block.heading1', '- - -', 3).doc).toBe('# - - -')
  })

  test('多行选区：列表行与普通行各自落点', () => {
    const result = run('block.heading2', '- 甲\n乙', 0, 4)
    expect(result.doc).toBe('- ## 甲\n## 乙')
  })
})

describe('块级：代码块 / 引用 / 列表切换', () => {
  test('代码块：无选区时插入空围栏，光标落在中间空行', () => {
    const result = run('block.codeBlock', '', 0)
    expect(result.doc).toBe('```\n\n```')
    expect(result.selection.head).toBe(4)
  })

  test('代码块：有选区时把内容包进围栏', () => {
    const result = run('block.codeBlock', 'const a = 1', 0, 11)
    expect(result.doc).toBe('```\nconst a = 1\n```')
  })

  test('引用：每行加 `> `；再按一次去掉', () => {
    expect(run('block.quote', 'a\nb', 0, 3).doc).toBe('> a\n> b')
    const quoted = run('block.quote', '> a\n> b', 0, 7)
    expect(quoted.doc).toBe('a\nb')
  })

  test('无序列表：加 `- `；再按一次去掉', () => {
    expect(run('block.bulletList', 'a', 0).doc).toBe('- a')
    expect(run('block.bulletList', '- a', 1).doc).toBe('a')
  })

  test('有序列表：加 `1. `；再按一次去掉', () => {
    expect(run('block.orderedList', 'a', 0).doc).toBe('1. a')
    expect(run('block.orderedList', '1. a', 3).doc).toBe('a')
  })

  test('列表类型互换：`- ` 上按有序列表变 `1. `，不叠两个标记', () => {
    expect(run('block.orderedList', '- a', 2).doc).toBe('1. a')
    expect(run('block.bulletList', '1. a', 3).doc).toBe('- a')
  })

  test('空行上按列表只出标记，光标在标记后', () => {
    const result = run('block.bulletList', '', 0)
    expect(result.doc).toBe('- ')
    expect(result.selection.head).toBe(2)
  })

  test('任务列表：段落加 `- [ ] `；再按一次去掉（勾选态一并退）', () => {
    expect(run('block.taskList', 'a', 0).doc).toBe('- [ ] a')
    expect(run('block.taskList', '- [ ] a', 5).doc).toBe('a')
    expect(run('block.taskList', '- [x] a', 5).doc).toBe('a')
  })

  test('任务列表与普通列表互换：`- ` / `1. ` 都转 `- [ ] `，不叠两个标记', () => {
    expect(run('block.taskList', '- a', 2).doc).toBe('- [ ] a')
    expect(run('block.taskList', '1. a', 3).doc).toBe('- [ ] a')
  })

  test('任务列表：多行混合选区一律归一为未勾选', () => {
    const result = run('block.taskList', '- a\n- [x] b\n', 0, 10)
    expect(result.doc).toBe('- [ ] a\n- [ ] b\n')
  })

  test('空行上按任务列表只出标记，光标在标记后', () => {
    const result = run('block.taskList', '', 0)
    expect(result.doc).toBe('- [ ] ')
    expect(result.selection.head).toBe(6)
  })
})

describe('列表缩进：Tab / Shift+Tab', () => {
  test('列表项内 Tab 加两空格，Shift+Tab 去掉至多两空格', () => {
    const indented = harness('- a', 2)
    expect(listIndent(1)(indented.view)).toBe(true)
    expect(indented.doc).toBe('  - a')

    const outdented = harness('  - a', 4)
    expect(listIndent(-1)(outdented.view)).toBe(true)
    expect(outdented.doc).toBe('- a')
  })

  test('多行选区：每行各缩进两空格', () => {
    const h = harness('- a\n- b', 0, 7)
    expect(listIndent(1)(h.view)).toBe(true)
    expect(h.doc).toBe('  - a\n  - b')
  })

  test('不在列表里返回 false，把 Tab 交还给外壳', () => {
    expect(listIndent(1)(harness('para', 2).view)).toBe(false)
    expect(listIndent(-1)(harness('para', 2).view)).toBe(false)
  })

  test('缩进不写进文档之外：行首空白不够时反缩进不越界', () => {
    const h = harness('- a', 2)
    expect(listIndent(-1)(h.view)).toBe(true)
    expect(h.doc).toBe('- a')
  })
})

describe('Enter 续任务列表', () => {
  test('未勾选项：续行补 `- [ ] `，缩进保留', () => {
    const h = harness('- [ ] a', 7)
    expect(continueTaskList(h.view)).toBe(true)
    expect(h.doc).toBe('- [ ] a\n- [ ] ')
    expect(h.selection.head).toBe(14)
  })

  test('已勾选项：续行一律是未勾选', () => {
    const h = harness('  - [x] done', 12)
    expect(continueTaskList(h.view)).toBe(true)
    expect(h.doc).toBe('  - [x] done\n  - [ ] ')
  })

  test('空任务项不接：交给 markdown 键位退出列表', () => {
    expect(continueTaskList(harness('- [ ] ', 6).view)).toBe(false)
  })

  test('光标不在行尾时不猜：返回 false', () => {
    expect(continueTaskList(harness('- [ ] ab', 3).view)).toBe(false)
  })

  test('普通列表项不接：返回 false，走 lang-markdown 的续行', () => {
    expect(continueTaskList(harness('- a', 3).view)).toBe(false)
  })
})

describe('Enter 退出空列表项', () => {
  test('只剩标记的行：删掉标记，光标回行首', () => {
    const h = harness('- a\n- ', 6)
    expect(exitEmptyListItem(h.view)).toBe(true)
    expect(h.doc).toBe('- a\n')
    expect(h.selection.head).toBe(4)
  })

  test('空任务项同样退出', () => {
    const h = harness('- [ ] ', 6)
    expect(exitEmptyListItem(h.view)).toBe(true)
    expect(h.doc).toBe('')
  })

  test('有序列表与嵌套缩进：整行标记与缩进一起去掉', () => {
    const h = harness('1. a\n2. ', 8)
    expect(exitEmptyListItem(h.view)).toBe(true)
    expect(h.doc).toBe('1. a\n')
  })

  test('有内容的项不接（续行语义不同）', () => {
    expect(exitEmptyListItem(harness('- a', 3).view)).toBe(false)
  })
})

/**
 * #W342 插入命令（Lead 票面）：表格／分割线／行内公式／公式块／Mermaid。
 *
 * 块级插入的统一落点规则（实现注释同步）：
 * - 光标行非空 → 行尾后补 `\n\n` 再插模板（原本就有的下一空行保留在模板后）。
 * - 光标行为空且上一行非空 → 行首补 `\n` 再插模板（保证模板前有空行——`---`
 *   紧贴段落行会被解析成 Setext 二级标题，表格/围栏同样需要与上文隔开）。
 * - 光标行为空且上一行空或为首行 → 就地插模板。
 * 模板末尾不带换行；选区非空按 head 所在行处理，不删选区内容。
 */
describe('#W342：插入命令', () => {
  const TABLE = '|  |  |  |\n| --- | --- | --- |\n|  |  |  |'
  const MERMAID = '```mermaid\nflowchart LR\n    A[开始] --> B[结束]\n```'

  test('注册五条新命令：table／mathBlock 由 m1-279 补键，其余三条暂无裁定键位（只走菜单路径）', () => {
    for (const name of [
      'insert.table',
      'insert.thematicBreak',
      'format.inlineMath',
      'insert.mathBlock',
      'insert.mermaid',
    ]) {
      expect(commandByName(name), name).toBeDefined()
    }
    expect(commandByName('insert.table')!.key).toBe('Ctrl-t')
    expect(commandByName('insert.mathBlock')!.key).toBe('Ctrl-Shift-m')
    for (const name of ['insert.thematicBreak', 'format.inlineMath', 'insert.mermaid']) {
      expect(commandByName(name)!.key, `${name} 暂无键位`).toBeUndefined()
    }
  })

  test('insert.table：空文档就地插 3×3 空表，光标落表头第一格', () => {
    const r = run('insert.table', '', 0)
    expect(r.handled).toBe(true)
    expect(r.doc).toBe(TABLE)
    expect(r.selection.anchor).toBe(2)
  })

  test('insert.table：段落行后无空行 → 补空行插入', () => {
    const r = run('insert.table', '段落', 1)
    expect(r.doc).toBe(`段落\n\n${TABLE}`)
    expect(r.selection.anchor).toBe(6)
  })

  test('insert.table：段落后已有空行 → 保留它作下文分隔，上文另补空行', () => {
    // 插入点后原有的 \n（空行）原样保留：模板与「尾段」之间正好隔一个空行。
    const r = run('insert.table', '段落\n\n尾段', 1)
    expect(r.doc).toBe(`段落\n\n${TABLE}\n\n尾段`)
    expect(r.selection.anchor).toBe(6)
  })

  test('insert.thematicBreak：段落行后补空行插 `---`，光标落模板尾', () => {
    const r = run('insert.thematicBreak', '段落', 1)
    expect(r.doc).toBe('段落\n\n---')
    expect(r.selection.anchor).toBe(7)
  })

  test('insert.thematicBreak：光标在空行且上一行非空 → 先补空行，`---` 不贴段落（Setext 防线）', () => {
    // 光标所在空行成为分隔行，模板落在其后；插入点后原有的 \n（尾空行）原样保留。
    const r = run('insert.thematicBreak', '段落\n\n', 3)
    expect(r.doc).toBe('段落\n\n---\n')
    expect(r.selection.anchor).toBe(7)
  })

  test('format.inlineMath：无选区插 `$$`，光标居中', () => {
    const r = run('format.inlineMath', 'abc', 1)
    expect(r.doc).toBe('a$$bc')
    expect(r.selection.anchor).toBe(2)
  })

  test('format.inlineMath：有选区包裹成 `$bc$`，选区套住原文', () => {
    const r = run('format.inlineMath', 'abcd', 1, 3)
    expect(r.doc).toBe('a$bc$d')
    expect(r.selection.anchor).toBe(2)
    expect(r.selection.head).toBe(4)
  })

  test('insert.mathBlock：空文档插 `$$ $$`，光标落中间空行', () => {
    const r = run('insert.mathBlock', '', 0)
    expect(r.doc).toBe('$$\n\n$$')
    expect(r.selection.anchor).toBe(3)
  })

  test('insert.mathBlock：段落行后补空行插入，光标落公式区行首', () => {
    const r = run('insert.mathBlock', '段落', 1)
    expect(r.doc).toBe('段落\n\n$$\n\n$$')
    expect(r.selection.anchor).toBe(7)
  })

  test('insert.mermaid：空文档插 mermaid 围栏＋流程图模板，光标落图内容行首', () => {
    const r = run('insert.mermaid', '', 0)
    expect(r.doc).toBe(MERMAID)
    expect(r.selection.anchor).toBe(11)
  })

  test('insert.mermaid：段落行后补空行插入', () => {
    const r = run('insert.mermaid', '段落', 1)
    expect(r.doc).toBe(`段落\n\n${MERMAID}`)
    expect(r.selection.anchor).toBe(15)
  })
})

describe('m1-275 高亮 format.highlight', () => {
  test('注册：命令在册，label 高亮，零键（Ctrl-e 让给选中当前格式文本，m1-289）', () => {
    const command = commandByName('format.highlight')
    expect(command).toBeDefined()
    expect(command?.label).toBe('高亮')
    expect(command?.key).toBeUndefined()
  })

  test('语义照 wrapMarkup：有选区包裹 `==hi==`，选区套住正文', () => {
    const result = run('format.highlight', 'hi', 0, 2)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('==hi==')
    expect([result.selection.from, result.selection.to]).toEqual([2, 4])
  })

  test('语义照 wrapMarkup：无选区插成对标记，光标居中（含文末边界）', () => {
    const mid = run('format.highlight', 'ab', 1)
    expect(mid.doc).toBe('a====b')
    expect(mid.selection.head).toBe(3)
    expect(mid.selection.empty).toBe(true)
    const end = run('format.highlight', 'x', 1)
    expect(end.doc).toBe('x====')
    expect(end.selection.head).toBe(3)
  })

  test('语义照 wrapMarkup：已在 `==` 内再按一次脱壳（不叠第二层）', () => {
    const result = run('format.highlight', '==hi==', 2, 4)
    expect(result.doc).toBe('hi')
    expect([result.selection.from, result.selection.to]).toEqual([0, 2])
  })
})

describe('m1-276 清除格式 format.clear（新逻辑，非 wrapMarkup）', () => {
  test('注册：命令在册，label 清除格式，键 Ctrl-\\（m1-294 判据 4）', () => {
    const command = commandByName('format.clear')
    expect(command).toBeDefined()
    expect(command?.label).toBe('清除格式')
    expect(command?.key).toBe('Ctrl-\\')
    expect(command?.macKey).toBe('Cmd-\\')
  })

  test('语义①：行内七种标记各清一种，留文字', () => {
    const cases: readonly (readonly [string, string])[] = [
      ['**a**', 'a'],
      ['*a*', 'a'],
      ['~~a~~', 'a'],
      ['`a`', 'a'],
      ['==a==', 'a'],
      ['[a](u)', 'a'],
      ['![alt](s)', 'alt'],
    ]
    for (const [source, expected] of cases) {
      const result = run('format.clear', source, 0, source.length)
      expect(result.handled, source).toBe(true)
      expect(result.doc, source).toBe(expected)
      expect([result.selection.from, result.selection.to], source).toEqual([0, expected.length])
    }
  })

  test('语义③有选区：清选区覆盖范围内的全部行内标记', () => {
    const result = run('format.clear', '**a** b ~~c~~', 0, 13)
    expect(result.doc).toBe('a b c')
    expect([result.selection.from, result.selection.to]).toEqual([0, 5])
  })

  test('语义③无选区：只清光标所在的那个行内节点；光标在纯文本上不动', () => {
    const result = run('format.clear', '**a** *b*', 7)
    expect(result.doc).toBe('**a** b')
    expect(result.selection.empty).toBe(true)
    expect(result.selection.head).toBe(6)
    const idle = run('format.clear', 'abc', 1)
    expect(idle.handled).toBe(false)
    expect(idle.doc).toBe('abc')
  })

  test('语义②反向断言：块级四类一律不碰（含围栏内伪标记）', () => {
    const blockDoc = ['# 标题 a', '- 列表 b', '> 引用 c', '```js', '**x**', '```'].join('\n')
    const result = run('format.clear', blockDoc, 0, blockDoc.length)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe(blockDoc)
  })

  test('语义④反向断言：清完留文字、不留空括号；空链整段清空', () => {
    const bold = run('format.clear', '**a**', 0, 5)
    expect(bold.doc).not.toContain('*')
    const link = run('format.clear', '[a](u)', 0, 6)
    expect(link.doc).toBe('a')
    expect(link.doc).not.toContain('[')
    expect(link.doc).not.toContain('(')
    const image = run('format.clear', '![alt](s)', 0, 9)
    expect(image.doc).toBe('alt')
    expect(image.doc).not.toContain('!')
    expect(image.doc).not.toContain('(')
    const emptyLink = run('format.clear', '[ ](u)', 0, 6)
    expect(emptyLink.doc).toBe('')
  })
})

describe('m1-277 正文 block.body', () => {
  test('注册：命令在册，label 正文，键 Ctrl-0（m1-282 回 Typora 原键，旧键清零）', () => {
    const command = commandByName('block.body')
    expect(command).toBeDefined()
    expect(command?.label).toBe('正文')
    expect(command?.key).toBe('Ctrl-0')
    // 一个功能只绑一个键：全表含 '0' 的键位恰剩 Ctrl-0，旧 Shift 形态不复活。
    expect(commandRegistry().keys().filter((key) => key.includes('0'))).toEqual(['Ctrl-0'])
  })

  test('语义：1–6 级标题行 ATX 前缀全清（含尾随空格），文字保留', () => {
    for (let level = 1; level <= 6; level += 1) {
      const source = `${'#'.repeat(level)} 标题`
      const result = run('block.body', source, source.length - 1)
      expect(result.handled, source).toBe(true)
      expect(result.doc, source).toBe('标题')
    }
    const tabbed = run('block.body', '#\t制表', 3)
    expect(tabbed.doc).toBe('制表')
  })

  test('语义反向：非 ATX 行按了无变化（handled=false；#tag 无空格与七个井号不误判）', () => {
    const plain = run('block.body', '正文段落', 2)
    expect(plain.handled).toBe(false)
    expect(plain.doc).toBe('正文段落')
    const tag = run('block.body', '#tag 不是标题', 1)
    expect(tag.handled).toBe(false)
    expect(tag.doc).toBe('#tag 不是标题')
    const seven = run('block.body', '####### 七个井号', 1)
    expect(seven.handled).toBe(false)
    expect(seven.doc).toBe('####### 七个井号')
  })

  test('语义：多行选区逐行处理，非标题行跳过', () => {
    const result = run('block.body', '# 一\n## 二\n三\n#### 四', 0, 17)
    expect(result.doc).toBe('一\n二\n三\n四')
  })
})

describe('m1-284 正文对缩进标题与容器内标题', () => {
  test('1 空格缩进：` ### 甲` → ` 甲`（缩进空格保留，只删 `### `）', () => {
    const result = run('block.body', ' ### 甲', 3)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe(' 甲')
  })

  test('3 空格缩进：`   ### 甲` → `   甲`（同上，不 trim、不回排）', () => {
    const result = run('block.body', '   ### 甲', 5)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('   甲')
  })

  test('列表项内标题：`- ### 甲` → `- 甲`（列表标记与标记后空格不动）', () => {
    const result = run('block.body', '- ### 甲', 4)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('- 甲')
  })

  test('引用内标题：`> ### 甲` → `> 甲`（引用标记与标记后空格不动）', () => {
    const result = run('block.body', '> ### 甲', 4)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('> 甲')
  })

  test('尾随空格：`### 标题   ` → `标题`（前缀连同其后空白一起清）', () => {
    const result = run('block.body', '### 标题   ', 2)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('标题   ')
  })

  test('`- [ ] ### 甲`（树里无 ATXHeading）仍空转：run=false、一字不动', () => {
    const result = run('block.body', '- [ ] ### 甲', 5)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe('- [ ] ### 甲')
  })

  test('代码围栏里的 `# 甲` 不动（旧正则只看第 0 列，会误删；树判据天然躲开）', () => {
    const source = '```\n# 甲\n```'
    const result = run('block.body', source, 5)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe(source)
  })

  test('`###` 无尾随空白不动（删完只剩空行，不是本命令语义）', () => {
    const result = run('block.body', '###', 1)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe('###')
  })

  test('多行混排：缩进／列表／引用／普通行逐行处理，非标题行跳过', () => {
    const source = ' ### 甲\n- ### 乙\n> ### 丙\n正文\n### 丁'
    const result = run('block.body', source, 0, source.length)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe(' 甲\n- 乙\n> 丙\n正文\n丁')
  })

  test('state 未挂 Markdown 语言（探针装置口径）时退回自有解析器，判据不变', () => {
    let state = EditorState.create({ doc: '- ### 甲', selection: { anchor: 4 } })
    const view = {
      get state() {
        return state
      },
      dispatch(spec: Parameters<EditorState['update']>[0]) {
        state = state.update(spec).state
      },
    } as unknown as EditorView
    expect(commandByName('block.body')!.run(view)).toBe(true)
    expect(state.doc.toString()).toBe('- 甲')
  })
})

describe('m1-278 插入图片 insert.image', () => {
  test('注册：命令在册，label 图片，键 Ctrl-Shift-i 全表恰一次（键位唯一性）', () => {
    const command = commandByName('insert.image')
    expect(command).toBeDefined()
    expect(command?.label).toBe('图片')
    expect(command?.key).toBe('Ctrl-Shift-i')
    expect(DEFAULT_COMMANDS.filter((entry) => entry.key === 'Ctrl-Shift-i')).toHaveLength(1)
  })

  test('语义：无选区插 ![]()，光标落 URL 括号内', () => {
    const result = run('insert.image', '前文', 2)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('前文![]()')
    expect(result.selection.empty).toBe(true)
    // from+4＝`!`+`[`+`]` 三字符之后落在 `(` 与 `)` 之间；from+3 是 `(` 之前的
    // off-by-one（m1-278 落码笔写错，Chief 浏览器腿实证 `![]https://x()` 后订正）。
    expect(result.selection.anchor).toBe(6)
  })

  test('语义：有选区文字进 alt 位＝![选区]()，光标仍在 URL 括号内', () => {
    const result = run('insert.image', '风景图', 0, 3)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('![风景图]()')
    expect(result.selection.empty).toBe(true)
    expect(result.selection.anchor).toBe(7)
  })
})

describe('m1-279 补齐 Typora 键位', () => {
  // 票面五条；insert.image 由 m1-278 已落 Ctrl-Shift-i（本票验而不改）。
  const EXPECTED: readonly (readonly [string, string])[] = [
    ['format.strike', 'Alt-Shift-5'],
    ['block.taskList', 'Ctrl-Shift-x'],
    ['insert.table', 'Ctrl-t'],
    ['insert.mathBlock', 'Ctrl-Shift-m'],
    ['insert.image', 'Ctrl-Shift-i'],
  ]

  test('注册：五条命令的 key 与票面逐字相等（只加 key，命令实现与 label 不动）', () => {
    for (const [name, key] of EXPECTED) {
      expect(commandByName(name)?.key, name).toBe(key)
    }
  })

  test('键位唯一性：五条新键各自在全表恰出现一次', () => {
    for (const [, key] of EXPECTED) {
      expect(DEFAULT_COMMANDS.filter((command) => command.key === key), key).toHaveLength(1)
    }
  })
})

/**
 * m1-293（1.10.1）：引用块内的列表缩进与行首标记命令。
 *
 * 判据以 `docs/spec/1.10.1-scope.md` 为唯一真相：缩进插在**容器前缀之后**
 * （`> - 二` → `>   - 二`），标记命令在剥掉前缀后的内容上判定并回填 `prefixEnd`。
 * 文档里的 `>` 数量／顺序在此组里用整串相等断言（L4）。
 */
describe('m1-293 引用块内 Tab／Shift+Tab', () => {
  function indent(direction: 1 | -1, doc: string, anchor: number, head = anchor) {
    const h = harness(doc, anchor, head)
    const handled = listIndent(direction)(h.view)
    return { handled, doc: h.doc, selection: h.selection }
  }

  test('L1／L2 无序：单行 Tab 插在前缀之后（`> - 二` → `>   - 二`），光标不跳行首', () => {
    const result = indent(1, '> - 一\n> - 二\n', 10)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('> - 一\n>   - 二\n')
    expect(result.selection.head).toBe(12)
  })

  test('L1／L2 有序与任务：`> 1. 二` / `> - [ ] 二` 各插两空格在前缀之后', () => {
    expect(indent(1, '> 1. 二\n', 5).doc).toBe('>   1. 二\n')
    expect(indent(1, '> - [ ] 二\n', 8).doc).toBe('>   - [ ] 二\n')
  })

  test('L1／L2 嵌套引用：插在第 2 个 `>` 与其后空格之后', () => {
    expect(indent(1, '> > - 二\n', 6).doc).toBe('> >   - 二\n')
  })

  test('L1 多行选区：每行各插两空格，前缀位置各自独立', () => {
    const result = indent(1, '> - 一\n> - 二', 0, 11)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('>   - 一\n>   - 二')
  })

  test('L3 单位是两空格：不出 `\\t`、不出四空格', () => {
    const indented = indent(1, '> - 二\n', 4).doc
    expect(indented).toBe('>   - 二\n')
    expect(indented).not.toContain('\t')
  })

  test('L5 Shift+Tab：只剥前缀后的 1–2 空格（干净单层／嵌套）', () => {
    const single = indent(-1, '>   - 二\n', 6)
    expect(single.handled).toBe(true)
    expect(single.doc).toBe('> - 二\n')
    expect(single.selection.head).toBe(4)

    expect(indent(-1, '> >   - 二\n', 8).doc).toBe('> > - 二\n')
  })

  test('L5 前缀后没有空格：文档一字不动（到顶不跳出引用／列表）', () => {
    const result = indent(-1, '> - 二\n', 4)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('> - 二\n')
  })

  test('L6 全有或全无：选区含引用内空行 `>` 时整条 return false、文档不动', () => {
    const doc = '> - 一\n>\n> - 二\n'
    const result = indent(1, doc, 0, doc.length)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe(doc)
    const outdent = indent(-1, doc, 0, doc.length)
    expect(outdent.handled).toBe(false)
    expect(outdent.doc).toBe(doc)
  })

  test('L6 全有或全无：选区含引用外空行时整条 return false', () => {
    const doc = '> - 一\n\n> - 二\n'
    const result = indent(1, doc, 0, doc.length)
    expect(result.handled).toBe(false)
    expect(result.doc).toBe(doc)
  })

  test('L8 容器前缀单点定义：`^[ \\t]*>[ \\t]?` 的最长重复串', () => {
    expect(containerPrefixLength('> - 二')).toBe(2)
    expect(containerPrefixLength('> 二')).toBe(2)
    expect(containerPrefixLength('> > - 二')).toBe(4)
    expect(containerPrefixLength('  > - 二')).toBe(4)
    expect(containerPrefixLength('  >   - 二')).toBe(4)
    expect(containerPrefixLength('>\t- 二')).toBe(2)
    expect(containerPrefixLength('>>>')).toBe(3)
    expect(containerPrefixLength('二')).toBe(0)
    expect(containerPrefixLength('- 二')).toBe(0)
    expect(containerPrefixLength('')).toBe(0)
  })
})

describe('m1-293 引用块内行首标记命令', () => {
  test('B1 插入：`> 二` 点无序／有序／任务／一级标题，标记落在 `>` 之后', () => {
    const bullet = run('block.bulletList', '> 二\n', 2)
    expect(bullet.doc).toBe('> - 二\n')
    expect(bullet.selection.head).toBe(4)
    expect(run('block.orderedList', '> 二\n', 2).doc).toBe('> 1. 二\n')
    expect(run('block.taskList', '> 二\n', 2).doc).toBe('> - [ ] 二\n')
    expect(run('block.heading1', '> 二\n', 2).doc).toBe('> # 二\n')
  })

  test('B1 不出现 `- > `／`1. > `／`- [ ] > `／`# > `', () => {
    const docs = [
      run('block.bulletList', '> 二\n', 2).doc,
      run('block.orderedList', '> 二\n', 2).doc,
      run('block.taskList', '> 二\n', 2).doc,
      run('block.heading1', '> 二\n', 2).doc,
    ]
    for (const doc of docs) {
      expect(doc).not.toMatch(/(^|\n)(?:[-*+]|\d+[.)]|#{1,6}|\[[ xX]\]) > /)
    }
  })

  test('B2 往返：同一标记再点一次删回，判定在剥前缀后的内容上', () => {
    expect(run('block.bulletList', '> - 二\n', 4).doc).toBe('> 二\n')
    expect(run('block.bulletList', '> 1. 二\n', 5).doc).toBe('> - 二\n')
    expect(run('block.taskList', '> - [ ] 二\n', 8).doc).toBe('> 二\n')
    expect(run('block.heading1', '> # 二\n', 4).doc).toBe('> 二\n')
  })

  test('B2 引用外往返零变化（R2 回归）', () => {
    expect(run('block.bulletList', '二', 1).doc).toBe('- 二')
    expect(run('block.bulletList', '- 二', 2).doc).toBe('二')
  })

  test('B3 多行一致：两行一起去、再点一次一起回', () => {
    const removed = run('block.bulletList', '> - 一\n> - 二\n', 0, 11)
    expect(removed.handled).toBe(true)
    expect(removed.doc).toBe('> 一\n> 二\n')
    const restored = run('block.bulletList', '> 一\n> 二\n', 0, 7)
    expect(restored.doc).toBe('> - 一\n> - 二\n')
  })

  test('B4 懒续行对照：`> 一` 后无前缀的 `二` 仍插在行首', () => {
    const result = run('block.bulletList', '> 一\n二\n', 4)
    expect(result.handled).toBe(true)
    expect(result.doc).toBe('> 一\n- 二\n')
  })

  test('B5 引用开关不动：引用内点「引用」仍是逐层去掉 `>`', () => {
    expect(run('block.quote', '> 一\n', 2).doc).toBe('一\n')
    expect(run('block.quote', '> > 一\n', 4).doc).toBe('> 一\n')
  })
})

describe('m1-293 正文回归门', () => {
  test('R1 正文缩进与回退逐字一致', () => {
    const indented = harness('- 一\n- 二\n', 0, 7)
    expect(listIndent(1)(indented.view)).toBe(true)
    expect(indented.doc).toBe('  - 一\n  - 二\n')

    const outdented = harness('  - 一\n  - 二\n', 0, 11)
    expect(listIndent(-1)(outdented.view)).toBe(true)
    expect(outdented.doc).toBe('- 一\n- 二\n')
  })

  test('R3 引用内非列表段落行按 Tab 仍 return false、文档不动', () => {
    const result = harness('> 段落\n', 3)
    expect(listIndent(1)(result.view)).toBe(false)
    expect(result.doc).toBe('> 段落\n')
    expect(listIndent(-1)(result.view)).toBe(false)
    expect(result.doc).toBe('> 段落\n')
  })
})
