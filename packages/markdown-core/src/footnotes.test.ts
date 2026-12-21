import { describe, expect, test } from 'vitest'
import { parseDocument } from './parse'
import { normalizeLinkLabel } from './links'
import {
  buildFootnotes,
  buildFootnotesFromText,
  scanFootnoteRefs,
  type FootnoteWarning,
} from './footnotes'
import { scanInlineHtml } from './html'

const indexOf = (md: string, warnings?: FootnoteWarning[]) =>
  buildFootnotes(parseDocument(md).ast, {
    text: md,
    onWarning: (warning) => warnings?.push(warning),
  })

const textIndexOf = (md: string, warnings?: FootnoteWarning[]) =>
  buildFootnotesFromText(md, { onWarning: (warning) => warnings?.push(warning) })

describe('buildFootnotes：remark AST → 脚注索引', () => {
  test('编号按首次引用顺序，不是定义顺序', () => {
    const md = '正文 [^a] 再 [^b]。\n\n[^b]: B 的内容\n\n[^a]: A 的内容\n'
    const index = indexOf(md)
    expect(index.order).toEqual(['A', 'B'])
    expect(index.refs.map((ref) => ref.index)).toEqual([1, 2])
    expect(index.defs.get('A')?.contentFrom).toBe(md.indexOf('A 的内容'))
  })

  test('同一脚注多次引用：编号不变、refs 各一条', () => {
    const md = 'one [^a] two [^a]\n\n[^a]: note\n'
    const index = indexOf(md)
    expect(index.order).toEqual(['A'])
    expect(index.refs.map((ref) => ref.index)).toEqual([1, 1])
  })

  test('重复定义首个胜，第二条报 duplicate 且指向保留的那条', () => {
    const warnings: FootnoteWarning[] = []
    const md = '[^a]: first\n[^a]: second\n\nuse [^a]\n'
    const index = indexOf(md, warnings)
    expect(index.defs.size).toBe(1)
    expect(index.defs.get('A')?.contentFrom).toBe(md.indexOf('first'))
    const duplicate = warnings.find((warning) => warning.kind === 'duplicate')
    expect(duplicate).toMatchObject({ kind: 'duplicate', label: 'A', keptFrom: 0 })
    expect(md.slice(duplicate?.from, duplicate?.to)).toContain('second')
  })

  test('引用无定义：照样占编号、报 missing、源码不丢', () => {
    const warnings: FootnoteWarning[] = []
    const md = 'text [^nope] end\n'
    const index = indexOf(md, warnings)
    expect(index.order).toEqual(['NOPE'])
    expect(index.refs[0].index).toBe(1)
    expect(index.defs.size).toBe(0)
    expect(warnings).toEqual([
      { kind: 'missing', label: 'NOPE', from: md.indexOf('[^nope]'), to: md.indexOf('[^nope]') + 7 },
    ])
  })

  test('未引用的定义：进 defs（定义行要隐藏），不进 order，报 unreferenced', () => {
    const warnings: FootnoteWarning[] = []
    const md = '[^a]: used\n[^b]: unused\n\nsee [^a]\n'
    const index = indexOf(md, warnings)
    expect(index.order).toEqual(['A'])
    expect([...index.defs.keys()].sort()).toEqual(['A', 'B'])
    expect(warnings.filter((warning) => warning.kind === 'unreferenced').map((warning) => warning.label)).toEqual(['B'])
  })

  test('多段 / 缩进续行定义：contentFrom 跳过 `[^a]:`，contentTo 覆盖到最后一段', () => {
    const md = 'x [^a]\n\n[^a]: first line\n    continued\n\n    second paragraph\n'
    const index = indexOf(md)
    const def = index.defs.get('A')
    expect(def).toBeDefined()
    expect(md.slice(def!.contentFrom, def!.contentFrom + 10)).toBe('first line')
    expect(md.slice(def!.contentTo - 9, def!.contentTo)).toBe('paragraph')
    expect(def!.to).toBe(md.trimEnd().length)
  })

  test('label 归一化与 M0-21 同一套：大小写 / 空白折叠', () => {
    const md = 'see [^NoteOne]\n\n[^noteone]: x\n'
    const index = indexOf(md)
    expect(index.order).toEqual([normalizeLinkLabel('NoteOne')])
    expect(index.defs.get(normalizeLinkLabel('noteone'))).toBeDefined()
  })

  test('没有脚注：空索引（文末区不渲染）', () => {
    const index = indexOf('# title\n\nplain text\n')
    expect(index).toEqual({ order: [], defs: new Map(), refs: [] })
  })
})

describe('buildFootnotesFromText：编辑期文本扫描与 AST 路线同规则', () => {
  const fixtures = [
    'body [^a] then [^b]\n\n[^b]: B\n\n[^a]: A\n',
    'one [^a] two [^a]\n\n[^a]: note\n',
    '[^a]: first\n[^a]: second\n\nuse [^a]\n',
    'text [^nope] end\n',
    '[^a]: used\n[^b]: unused\n\nsee [^a]\n',
    'x [^a]\n\n[^a]: first line\n    continued\n\n    second paragraph\n',
    'see [^NoteOne]\n\n[^noteone]: x\n',
  ]

  test.each(fixtures)('与 AST 路线逐字段一致：%s', (md) => {
    const fromAst = indexOf(md)
    const fromText = textIndexOf(md)
    expect(fromText.order).toEqual(fromAst.order)
    expect([...fromText.defs.keys()]).toEqual([...fromAst.defs.keys()])
    for (const [label, def] of fromAst.defs) {
      expect(fromText.defs.get(label), label).toEqual(def)
    }
    expect(fromText.refs).toEqual(fromAst.refs)
  })

  test.each(fixtures)('warning 也一致：%s', (md) => {
    const astWarnings: FootnoteWarning[] = []
    const textWarnings: FootnoteWarning[] = []
    indexOf(md, astWarnings)
    textIndexOf(md, textWarnings)
    expect(textWarnings).toEqual(astWarnings)
  })

  test('围栏代码块里的 `[^a]` 不是引用（含未闭合到文末）', () => {
    const md = '```md\n[^a]\n```\n\n正文 [^b]\n\n[^b]: B\n'
    expect(textIndexOf(md).order).toEqual(['B'])

    const unclosed = '```\n[^a]\n'
    expect(textIndexOf(unclosed)).toEqual({ order: [], defs: new Map(), refs: [] })
  })

  test('行内代码与转义方括号都不算引用', () => {
    const md = 'text `[^a]` and \\[^b] here\n\n[^a]: A\n[^b]: B\n'
    const index = textIndexOf(md)
    expect(index.refs).toEqual([])
    expect(index.order).toEqual([])
    // 两条定义都进了 defs（定义行要隐藏），但都报未引用。
    expect([...index.defs.keys()].sort()).toEqual(['A', 'B'])
  })
})

describe('M0-26 双轴 P1：front matter 不参与脚注计号', () => {
  const md = '---\ntitle: 说明[^x] 版本\n[^y]: 不是脚注\n---\n\n正文[^a] 与 [^b]\n\n[^a]: A\n\n[^b]: B\n'

  test('编辑期路线：yaml 里的 `[^x]` 不计号，正文从 1 起', () => {
    const index = textIndexOf(md)
    expect(index.order).toEqual(['A', 'B'])
    expect(index.refs.map((ref) => ref.index)).toEqual([1, 2])
    // yaml 里的 `[^y]:` 也不是定义，不进 defs
    expect([...index.defs.keys()]).toEqual(['A', 'B'])
  })

  test('AST + text 路线：编号与编辑期一致，from/to 仍是原文偏移', () => {
    const index = indexOf(md)
    expect(index.order).toEqual(['A', 'B'])
    expect(index.refs.map((ref) => ref.index)).toEqual([1, 2])
    // 遮蔽等长：引用区间落在原文的 `[^a]` / `[^b]` 上
    expect(index.refs[0]!.from).toBe(md.indexOf('[^a]', 10))
    expect(index.refs[1]!.from).toBe(md.indexOf('[^b]', 10))
  })

  test('没有 front matter 时行为不变（遮罩是纯增量）', () => {
    const plain = '正文[^a]\n\n[^a]: A\n'
    expect(textIndexOf(plain)).toEqual(indexOf(plain))
  })
})

describe('M0-26 双轴：`buildFootnotes(ast)` 只给 AST 时的两条已知限制', () => {
  test('限制一：未定义引用在 AST 里是文本，索引看不见、编号少一格', () => {
    const ast = parseDocument('one [^nope] two [^a]\n\n[^a]: A\n').ast
    const index = buildFootnotes(ast)
    expect(index.order).toEqual(['A'])
    // 传 text 时（产品路径）未定义引用照样占号，与编辑期一致
    expect(indexOf('one [^nope] two [^a]\n\n[^a]: A\n').order).toEqual(['NOPE', 'A'])
  })

  test('限制二：定义正文里的 `[^b]` 收不到', () => {
    const md = '[^a]: 见 [^b]\n\n[^b]: B\n\n正文 [^a]\n'
    const astOnly = buildFootnotes(parseDocument(md).ast)
    expect(astOnly.order).toEqual(['A'])
    // 传 text 时（产品路径）它算引用，且因为在文档里更靠前，编号排在正文引用之前
    expect(indexOf(md).order).toEqual(['B', 'A'])
  })
})

describe('M0-31: 非渲染区域不参与计号（HTML 注释 / 缩进代码块 / HTML 块）', () => {
  test('票面三区域：注释 / 缩进代码 / HTML 块里的引用与定义都不占号', () => {
    const md = [
      '<!-- 注释里的 [^x] -->',
      '',
      '    [^y]: 缩进代码块里的定义',
      '',
      '<div>[^z]</div>',
      '',
      '正文引用 [^a]，应编 1。',
      '',
      '[^a]: 正文脚注。',
      '',
    ].join('\n')
    const index = textIndexOf(md)
    expect(index.order).toEqual(['A'])
    expect([...index.defs.keys()]).toEqual(['A'])
    expect(index.refs[0]!.from).toBe(md.indexOf('[^a]'))
  })

  test('行首注释是 type 2 块：吞到 `-->` 所在行行尾（remark 口径）', () => {
    const md = '<!-- c [^x] --> 完 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual([])
  })

  test('行首未闭合注释吞到文档尾（type 2 到 EOF），定义也进不去', () => {
    const md = '<!-- [^x]\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual([])
    expect([...index.defs.keys()]).toEqual([])
  })

  test('行中注释只吞到 `-->`（行内语义），后面的引用照常计号', () => {
    const md = '看 <!-- c [^x] --> 完 [^a]\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['A'])
  })

  test('script 块吞到闭合标签所在行（含），块外引用照常', () => {
    const md = '<script>\n[^x]\n</script>\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['A'])
  })

  test('div 块吞多行（含块内引用与伪定义行）', () => {
    const md = '<div>\nabc [^d]\n</div>\n\n正文 [^a]\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['A'])
  })

  test('未闭合 div 跨空行合并到闭合标签（与 parse.ts mergeUnclosedHtml 同口径）', () => {
    const md = '<div>\n\n[^x]\n\n</div>\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['A'])
  })

  test('未闭合 div 无闭合标签：按 CommonMark 到空行为止，块外定义照常', () => {
    const md = '<div>[^z]\n\n[^z]: Z\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual([])
    expect([...index.defs.keys()]).toEqual(['Z'])
  })

  test('缩进代码块：4 空格与 tab，里面的定义不进 defs', () => {
    const md = '    [^y]: 缩进\n\n正文 [^a]\n\n[^a]: A\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual(['A'])
    expect([...index.defs.keys()]).toEqual(['A'])
    expect(textIndexOf('\t[^x]\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n').order).toEqual(['A'])
  })

  test('列表续行不是缩进代码：项内 4 空格是段落，引用照常计号', () => {
    const md = '- item\n\n    [^x]\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['X', 'A'])
  })

  test('列表项内真缩进代码（≥ 内容列 + 4）不占号', () => {
    const bullet = '- item\n\n        [^x]\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(bullet).order).toEqual(['A'])
    const ordered = '1. item\n\n        [^x]\n\n正文 [^a]\n\n[^x]: X\n\n[^a]: A\n'
    expect(textIndexOf(ordered).order).toEqual(['A'])
  })

  test('懒续行与引用块不受影响（回归钉）', () => {
    expect(textIndexOf('text\n    [^x] lazy\n\n[^x]: X\n').order).toEqual(['X'])
    expect(textIndexOf('> [^x]\n\n[^x]: X\n').order).toEqual(['X'])
  })

  test('行内代码里的 `<!--` 不外溢成注释', () => {
    const md = 'text `<!-- [^x]` --> 完 [^a]\n\n[^a]: A\n'
    expect(textIndexOf(md).order).toEqual(['A'])
  })

  test('遮蔽等长：区域之后的定义与引用 offset 逐字对齐', () => {
    const md = '<div>\n\n[^x]\n\n</div>\n\n正文 [^a]\n\n[^a]: A 的内容\n'
    const index = textIndexOf(md)
    expect(index.refs[0]!.from).toBe(md.indexOf('[^a]'))
    const def = index.defs.get('A')
    expect(def?.from).toBe(md.indexOf('[^a]: A 的内容'))
    expect(md.slice(def!.contentFrom, def!.contentTo)).toBe('A 的内容')
  })
})

describe('M0-38: 行内 HTML 元素内容不参与计号（遮蔽 scanInlineHtml element span）', () => {
  test('平衡元素：<kbd>[^x]</kbd> 不计号，正文真实引用编 1', () => {
    const md = '<kbd>[^x]</kbd>\n正文 [^y]\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual(['Y'])
    expect(index.refs).toHaveLength(1)
    expect(index.refs[0]!.index).toBe(1)
    expect(index.refs[0]!.from).toBe(md.indexOf('[^y]'))
  })

  test('嵌套、带属性、属性引号内 >、大小写混排同样遮蔽', () => {
    expect(textIndexOf('<a><b>[^x]</b></a>\n正文 [^y]\n').order).toEqual(['Y'])
    expect(textIndexOf('<span class="c">[^x]</span>\n正文 [^y]\n').order).toEqual(['Y'])
    expect(textIndexOf('<span title="a>b">[^x]</span>\n正文 [^y]\n').order).toEqual(['Y'])
    expect(textIndexOf('<KBD>[^x]</kbd>\n正文 [^y]\n').order).toEqual(['Y'])
  })

  test('void / 自闭合不打断：标签外的引用照常计号', () => {
    const md = '<br>[^a] <img src="x">[^b] <x/>[^c]\n正文 [^d]\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual(['A', 'B', 'C', 'D'])
    expect(index.refs.map((ref) => ref.index)).toEqual([1, 2, 3, 4])
    for (const ref of index.refs) {
      expect(md.slice(ref.from, ref.to)).toBe(`[^${ref.label.toLowerCase()}]`)
    }
  })

  test('同一 label：元素内那处不占号，正文真实引用编 1 且指向正文', () => {
    const md = '<span>[^a]</span>\n正文 [^a]\n\n[^a]: d\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual(['A'])
    expect(index.refs).toHaveLength(1)
    expect(index.refs[0]!.index).toBe(1)
    expect(index.refs[0]!.from).toBe(md.indexOf('[^a]', md.indexOf('</span>')))
    expect([...index.defs.keys()]).toEqual(['A'])
  })

  test('遮蔽不改写文本：与行内代码遮蔽并存时 from/to 仍精确落在原文', () => {
    const md = '<em>[^x]</em> [^y] `[^z]`\n'
    const index = textIndexOf(md)
    expect(index.order).toEqual(['Y'])
    expect(index.refs[0]!.from).toBe(md.indexOf('[^y]'))
    expect(md.slice(index.refs[0]!.from, index.refs[0]!.to)).toBe('[^y]')
  })

  test('编辑期与 AST+text 双跑同索引：导出侧共用同一索引，编号不再偏移', () => {
    const md = '<kbd>[^x]</kbd>\n正文 [^y]\n\n[^y]: Y\n'
    expect(indexOf(md)).toEqual(textIndexOf(md))
    expect(indexOf(md).order).toEqual(['Y'])
  })

  test('元素跨空行：段落已被切开，未配对标签是字面量，引用照常计号', () => {
    expect(textIndexOf('<kbd>[^x]\n\n正文 [^y]</kbd>\n').order).toEqual(['X', 'Y'])
    expect(textIndexOf('<kbd>a\n\nb [^x]</kbd>\n正文 [^y]\n').order).toEqual(['X', 'Y'])
  })

  test('对拍钉（平衡单元素形态）：remark 行内 html 节点区间 == scanInlineHtml element span', () => {
    const cases = [
      '<kbd>[^x]</kbd>\n正文 [^y]\n',
      '<a><b>[^x]</b></a>\n正文 [^y]\n',
      '<span class="c">[^x]</span>\n正文 [^y]\n',
      '<span title="a>b">[^x]</span>\n正文 [^y]\n',
      '<KBD>[^x]</kbd>\n正文 [^y]\n',
    ]
    for (const md of cases) {
      const { ast } = parseDocument(md)
      const remark: Array<readonly [number, number]> = []
      const walk = (node: {
        type: string
        position?: { start: { offset: number }; end: { offset: number } }
        children?: unknown[]
      }): void => {
        if (node.type === 'html' && node.position) {
          remark.push([node.position.start.offset, node.position.end.offset])
        }
        for (const child of node.children ?? []) walk(child as never)
      }
      walk(ast as never)
      const spans = scanInlineHtml(md)
        .filter((span) => span.kind === 'element')
        .map((span) => [span.from, span.to] as const)
      expect(spans).toEqual(remark)
    }
  })
})

describe('M1-133: 文档级短路门——遮罩后全文无 `[^` 时跳过遮蔽扫描链', () => {
  // 守卫语义说明：本门是行为等价的纯性能优化（未命中短路 ⇒ 空索引，与全量扫描在无
  // `[^` 文档上的结果相同），三案在改动前后都绿、无红测面；fail-open 与「不短路时
  // 结果一致」都由「与全量管线同源对拍／等价断言」验收。性能红绿归 Runner 两档复测
  //（M1-132 票尾矩阵：甲档无脚注看收益、乙档带脚注看不回归）。

  test('① 无 `[^` 文档（front matter／围栏／HTML 块／行内码／普通链接干扰）返回空索引', () => {
    const md = [
      '---',
      'title: 没有脚注',
      'link: [1]: https://a.example', // front matter 里的普通链接定义形式，不触发
      '---',
      '',
      '# 标题',
      '',
      '普通段落带 [链接](https://a.example)、`code` 与 **强调**。',
      '',
      '```js',
      'const arr = [1, 2]; // 方括号不少，就是没有 ^',
      '```',
      '',
      '<div>HTML 块里 [^ 也没有成对出现</div>', // 有 `[` 无 `[^`
      '',
      '| a | b |',
      '| - | - |',
    ].join('\n')
    const index = buildFootnotesFromText(md)
    expect(index.defs.size).toBe(0)
    expect(index.refs).toEqual([])
    expect(index.order).toEqual([])
  })

  test('② 有 `[^` 文档：门开全量路径，refs 与同源 scanFootnoteRefs 对拍一致', () => {
    const md = [
      '正文引 [^b] 与 [^a]，行内码 `[^fake]` 不算引用。',
      '',
      '```js',
      'const s = "[^also-fake]";',
      '```',
      '',
      '[^a]: A 的内容',
      '[^b]: B 的内容',
      '[^c]: 未被引用的定义',
    ].join('\n')
    const index = buildFootnotesFromText(md)
    // 对拍：refs 与无门的独立导出 scanFootnoteRefs（同一条遮蔽链）逐条一致。
    expect(index.refs.map((r) => [r.label, r.from, r.to])).toEqual(
      scanFootnoteRefs(md).map((r) => [r.label, r.from, r.to]),
    )
    // 非空断言：证明走的是真扫描（门未误短路）。
    expect(index.order).toEqual(['B', 'A'])
    expect(index.defs.size).toBe(3)
    expect(index.refs.map((r) => r.index)).toEqual([1, 2])
  })

  test('③ `[^` 只出现在遮蔽区（行内码／围栏）时：fail-open 照走全量，结果仍为空索引', () => {
    const md = [
      '行内码里出现 `[^x]` 不算引用。',
      '',
      '```text',
      '围栏里 [^y]: 也不是定义',
      '```',
    ].join('\n')
    const index = buildFootnotesFromText(md)
    // 短路与否从外部不可见；fail-open 验收＝行为与全量管线一致（`[^` 存在时门必然
    // 放行，全量结果就是空索引——遮蔽区内的 `[^` 不产生 refs/defs）。
    expect(index.defs.size).toBe(0)
    expect(index.refs).toEqual([])
    expect(index.order).toEqual([])
    // 同一文档与同源 scanFootnoteRefs 对拍，钉住「走的是全量且结果一致」。
    expect(index.refs).toEqual(scanFootnoteRefs(md))
  })
})
