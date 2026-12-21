import { describe, expect, test } from 'vitest'
import type { WidgetDescriptor, WidgetKind, WidgetRegistry } from './widget-api'
import { buildDecorations, taskMarkerAt, type DecorationSpec } from './decorations'
import { parseDocument, parseMarkdownTree, scanBlocks } from './scan'

const DOC = ['# Heading', '', 'intro *em* **strong** `code` [link](https://example.com)', ''].join(
  '\n',
)

const blocksOf = (doc: string) => scanBlocks(parseMarkdownTree(doc), doc)

function fakeRegistry(kinds: readonly WidgetKind[]): WidgetRegistry {
  const map = new Map<string, WidgetDescriptor>()
  for (const kind of kinds) {
    map.set(kind, {
      kind,
      placement: kind === 'image' || kind === 'math-inline' ? 'inline' : 'block',
      create: () => ({ dom: {} as HTMLElement, destroy: () => {} }),
    })
  }
  return map
}

function specsOf(
  doc: string,
  options: Partial<Parameters<typeof buildDecorations>[0]> = {},
): DecorationSpec[] {
  // 走生产同一条入口：树 / 块 / 文档级链接索引都从 scan.parseDocument 出。
  const parsed = parseDocument(doc)
  return buildDecorations({
    doc,
    blocks: parsed.blocks,
    selection: [{ anchor: doc.length, head: doc.length }],
    widgets: new Map(),
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    ...options,
  })
}

const hides = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'hide')
const marks = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'mark')
const widgets = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'widget')
type LineSpec = Extract<DecorationSpec, { type: 'line' }>
const lineSpecs = (specs: DecorationSpec[], className: string): LineSpec[] =>
  specs.filter(
    // 按**整类名 token** 匹配：`includes` 会让 `cm-md-quote` 命中 `cm-md-quote--2`。
    (spec): spec is LineSpec =>
      spec.type === 'line' && spec.className.split(' ').includes(className),
  )
const hasHide = (specs: DecorationSpec[], from: number, to: number): boolean =>
  hides(specs).some((s) => s.from === from && s.to === to)

describe('buildDecorations：非活动块隐藏语法标记', () => {
  test('标题：行样式 cm-md-h1 + 隐藏 `# `', () => {
    const specs = specsOf(DOC)
    expect(specs).toContainEqual({ type: 'line', from: 0, to: 9, className: 'cm-md-h1' })
    expect(hasHide(specs, 0, 2)).toBe(true)
  })

  test('强调、粗体、行内代码：标记隐藏 + mark 保留样式', () => {
    const specs = specsOf(DOC)
    const emFrom = DOC.indexOf('*em*')
    expect(hasHide(specs, emFrom, emFrom + 1)).toBe(true)
    expect(hasHide(specs, emFrom + 3, emFrom + 4)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: emFrom,
      to: emFrom + 4,
      className: 'cm-md-em',
    })

    const strongFrom = DOC.indexOf('**strong**')
    expect(hasHide(specs, strongFrom, strongFrom + 2)).toBe(true)
    expect(hasHide(specs, strongFrom + 8, strongFrom + 10)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: strongFrom,
      to: strongFrom + 10,
      className: 'cm-md-strong',
    })

    const codeFrom = DOC.indexOf('`code`')
    expect(hasHide(specs, codeFrom, codeFrom + 1)).toBe(true)
    expect(hasHide(specs, codeFrom + 5, codeFrom + 6)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: codeFrom,
      to: codeFrom + 6,
      className: 'cm-md-code-inline',
    })
  })

  test('链接：隐藏 `[]()` 外壳与 URL，文字带 data-href 可点击且不改文档', () => {
    const specs = specsOf(DOC)
    const linkFrom = DOC.indexOf('[link]')
    const linkTo = linkFrom + '[link](https://example.com)'.length
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: linkFrom,
      to: linkTo,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://example.com', title: 'https://example.com' },
    })
    expect(hasHide(specs, linkFrom, linkFrom + 1)).toBe(true) // [
    expect(hasHide(specs, linkFrom + 5, linkFrom + 6)).toBe(true) // ]
    expect(hasHide(specs, linkFrom + 6, linkFrom + 7)).toBe(true) // (
    expect(hasHide(specs, linkFrom + 7, linkTo - 1)).toBe(true) // url
    expect(hasHide(specs, linkTo - 1, linkTo)).toBe(true) // )
  })
})

describe('buildDecorations：活动块', () => {
  test('光标所在块一个字符都不隐藏，其他块照常渲染', () => {
    const cursor = DOC.indexOf('Heading') + 2
    const specs = specsOf(DOC, { selection: [{ anchor: cursor, head: cursor }] })
    const headingTo = blocksOf(DOC).find((b) => b.kind === 'heading')?.to ?? 0
    for (const spec of specs) {
      if (spec.type === 'hide' || spec.type === 'mark' || spec.type === 'widget') {
        expect(spec.from).toBeGreaterThanOrEqual(headingTo)
      }
    }
    // 段落仍然渲染
    expect(hides(specs).length).toBeGreaterThan(0)
  })

  test('多块选区：所有相交块都展开，整篇零隐藏', () => {
    const specs = specsOf(DOC, { selection: [{ anchor: 0, head: DOC.length - 1 }] })
    expect(hides(specs)).toEqual([])
    expect(marks(specs)).toEqual([])
  })

  test('光标在空行：不属于任何块，按源码显示（块保持非活动）', () => {
    const blank = DOC.indexOf('\n\n') + 1
    const specs = specsOf(DOC, { selection: [{ anchor: blank, head: blank }] })
    expect(hasHide(specs, 0, 2)).toBe(true)
  })

  test('源码模式：零装饰', () => {
    expect(specsOf(DOC, { mode: 'source' })).toEqual([])
  })

  test('没有语法树时只出块级装饰，不隐藏行内标记', () => {
    const specs = specsOf(DOC, { tree: undefined })
    expect(hides(specs)).toEqual([])
    expect(specs.some((s) => s.type === 'line' && s.className === 'cm-md-h1')).toBe(true)
  })
})

describe('buildDecorations：widget 挂载点', () => {
  const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n\ntext\n'

  test('注册了 table descriptor：整表换成 block widget', () => {
    const specs = specsOf(TABLE, {
      widgets: fakeRegistry(['table']),
      selection: [{ anchor: TABLE.length, head: TABLE.length }],
    })
    const widget = widgets(specs).find((s) => s.kind === 'table')
    expect(widget).toMatchObject({ kind: 'table', from: 0, block: true })
    expect(widget?.source).toContain('| 1 | 2 |')
  })

  test('未注册 kind：表格保持源码，绝不吞字', () => {
    const specs = specsOf(TABLE)
    expect(widgets(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })

  test('光标在表内：整表源码，不创建 widget', () => {
    const specs = specsOf(TABLE, {
      widgets: fakeRegistry(['table']),
      selection: [{ anchor: 2, head: 2 }],
    })
    expect(widgets(specs)).toEqual([])
  })

  test('describe 版本不匹配的 descriptor 不加载', () => {
    const registry = new Map<string, WidgetDescriptor>([
      [
        'table',
        {
          kind: 'table',
          placement: 'block',
          apiVersion: 999,
          create: () => ({ dom: {} as HTMLElement, destroy: () => {} }),
        },
      ],
    ])
    const specs = specsOf(TABLE, { widgets: registry })
    expect(widgets(specs)).toEqual([])
  })
})

describe('buildDecorations：数学公式（M0-1）', () => {
  const MATH_BLOCK = '$$\n\\frac{1}{2}\n$$\n\ntext\n'
  const end = (doc: string) => [{ anchor: doc.length, head: doc.length }]

  test('块级公式：有 math-block descriptor → 整块 block widget，不隐藏字符', () => {
    const specs = specsOf(MATH_BLOCK, {
      widgets: fakeRegistry(['math-block']),
      selection: end(MATH_BLOCK),
    })
    const widget = widgets(specs).find((s) => s.kind === 'math-block')
    expect(widget).toMatchObject({ kind: 'math-block', from: 0, block: true })
    expect(widget?.source).toBe('$$\n\\frac{1}{2}\n$$')
    expect(hides(specs)).toEqual([])
  })

  test('块级公式：没注册 widget → 每行 cm-md-block--math、源码可见', () => {
    const specs = specsOf(MATH_BLOCK, { selection: end(MATH_BLOCK) })
    expect(widgets(specs)).toEqual([])
    const lines = specs.filter((s) => s.type === 'line' && s.className === 'cm-md-block--math')
    expect(lines.length).toBe(3)
    expect(hides(specs)).toEqual([])
  })

  test('光标在公式块内：零隐藏、零 widget，`$` 原样可见', () => {
    const specs = specsOf(MATH_BLOCK, {
      widgets: fakeRegistry(['math-block']),
      selection: [{ anchor: 5, head: 5 }],
    })
    expect(widgets(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })

  test('行内公式：有 math-inline descriptor → widget + atomic，`$` 不隐藏', () => {
    const doc = 'a $x^2$ b\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['math-inline']), selection: end(doc) })
    expect(widgets(specs)).toContainEqual({
      type: 'widget',
      from: 2,
      to: 7,
      kind: 'math-inline',
      block: false,
      source: '$x^2$',
      attrs: {},
    })
    expect(specs).toContainEqual({ type: 'atomic', from: 2, to: 7 })
    expect(hides(specs)).toEqual([])
  })

  test('行内公式：没有 widget → 两侧 `$` 隐藏、正文挂 cm-md-math-inline', () => {
    const doc = 'a $x^2$ b\n'
    const specs = specsOf(doc, { selection: end(doc) })
    expect(hasHide(specs, 2, 3)).toBe(true)
    expect(hasHide(specs, 6, 7)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: 3,
      to: 6,
      className: 'cm-md-math-inline',
    })
  })

  test('行内双 `$`：降级时两侧整段隐藏，不留残余 `$`', () => {
    const doc = 'a $$x$$ b\n'
    const specs = specsOf(doc, { selection: end(doc) })
    expect(hasHide(specs, 2, 4)).toBe(true)
    expect(hasHide(specs, 5, 7)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: 4,
      to: 5,
      className: 'cm-md-math-inline',
    })
  })

  test('行内代码里的 `$` 不投影（不透明范围）', () => {
    const doc = 'a `$x$` b\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['math-inline']), selection: end(doc) })
    expect(widgets(specs)).toEqual([])
    expect(marks(specs).some((s) => s.className === 'cm-md-math-inline')).toBe(false)
  })

  test('SIMD 类文本不是公式：`价格 $5 和 $6` 按 remark 配对成公式（契约行为）', () => {
    const doc = '价格 $5 和 $6\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['math-inline']), selection: end(doc) })
    const widget = widgets(specs).find((s) => s.kind === 'math-inline')
    expect(widget?.source).toBe('$5 和 $')
  })
})

describe('buildDecorations：图片降级（M0-1 验收）', () => {
  const DOC = 'text ![图 a](assets/a.png "t") end\n'
  const end = [{ anchor: DOC.length, head: DOC.length }]
  const from = DOC.indexOf('![')
  const alt = '图 a'
  const altFrom = from + 2
  const altTo = altFrom + alt.length

  test('有 image descriptor：整段换成行内 widget + atomic，不隐藏字符', () => {
    const specs = specsOf(DOC, { widgets: fakeRegistry(['image']), selection: end })
    expect(widgets(specs)).toContainEqual({
      type: 'widget',
      from,
      to: DOC.indexOf(')') + 1,
      kind: 'image',
      block: false,
      source: '![图 a](assets/a.png "t")',
      attrs: {},
    })
    expect(hides(specs)).toEqual([])
  })

  test('没有 image descriptor：隐藏语法、alt 变带 data-src 的占位', () => {
    const specs = specsOf(DOC, { selection: end })
    expect(hasHide(specs, from, altFrom)).toBe(true)
    expect(hasHide(specs, altTo, DOC.indexOf(')') + 1)).toBe(true)
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from: altFrom,
      to: altTo,
      className: 'cm-md-image-alt',
      attributes: { 'data-src': 'assets/a.png' },
    })
  })

  test('空 alt：整段隐藏，不留残余括号', () => {
    const doc = 'a ![](x.png) b\n'
    const specs = specsOf(doc, { selection: [{ anchor: doc.length, head: doc.length }] })
    expect(hasHide(specs, 2, 12)).toBe(true)
    expect(marks(specs).some((s) => s.className === 'cm-md-image-alt')).toBe(false)
  })

  test('光标在图片所在段落：零隐藏、零 widget（源码可见）', () => {
    const specs = specsOf(DOC, {
      widgets: fakeRegistry(['image']),
      selection: [{ anchor: altFrom, head: altFrom }],
    })
    expect(widgets(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })
})

describe('buildDecorations：引用与列表的主题锚点（M0-10）', () => {
  test('引用：整块每行挂 cm-md-quote，不隐藏 `>` 标记', () => {
    const doc = '> first\n> second\n\npara\n'
    const specs = specsOf(doc)
    expect(lineSpecs(specs, 'cm-md-quote').map((spec) => spec.from)).toEqual([
      0,
      doc.indexOf('> second'),
    ])
    expect(hides(specs).some((hide) => hide.from < doc.indexOf('\n\n'))).toBe(false)
  })

  test('嵌套引用：同一行只挂一次类', () => {
    const specs = specsOf('> > deep\n')
    expect(lineSpecs(specs, 'cm-md-quote')).toHaveLength(1)
  })

  test('列表：嵌套项按祖先 list 数出 --1 / --2，同层只留最深一个类', () => {
    const doc = '- a\n  - b\n'
    const specs = specsOf(doc)
    const at = (from: number) =>
      lineSpecs(specs, 'cm-md-li')
        .filter((spec) => spec.from === from)
        .map((spec) => spec.className)
    // M0-18：一行一个行类 spec，层级 + 标记类型 + 紧凑/宽松同一个串；父项不会给子行多挂一层。
    expect(at(0)).toEqual(['cm-md-li cm-md-li--1 cm-md-li--bullet cm-md-list--tight'])
    // 父项的 to 覆盖子行，但同一行只能挂一个层级类，取最深（--2）
    expect(at(doc.indexOf('  - b'))).toEqual([
      'cm-md-li cm-md-li--2 cm-md-li--bullet cm-md-list--tight',
    ])
  })

  test('列表：三级嵌套的行只挂一个 spec，类是 --3', () => {
    const doc = '- a\n  - b\n    - c\n'
    const specs = specsOf(doc)
    const deep = lineSpecs(specs, 'cm-md-li').filter((spec) => spec.from === doc.indexOf('    - c'))
    expect(deep).toHaveLength(1)
    expect(deep[0].className).toBe('cm-md-li cm-md-li--3 cm-md-li--bullet cm-md-list--tight')
    // 其余两行也各只有一个
    const all = lineSpecs(specs, 'cm-md-li')
    expect(all).toHaveLength(3)
    expect(all.map((spec) => spec.className)).toEqual([
      'cm-md-li cm-md-li--1 cm-md-li--bullet cm-md-list--tight',
      'cm-md-li cm-md-li--2 cm-md-li--bullet cm-md-list--tight',
      'cm-md-li cm-md-li--3 cm-md-li--bullet cm-md-list--tight',
    ])
  })

  test('引用里的列表：层级只数 list，不把引用算进去', () => {
    const specs = specsOf('> - a\n')
    const at = lineSpecs(specs, 'cm-md-li').map((spec) => spec.className)
    expect(at).toEqual(['cm-md-li cm-md-li--1 cm-md-li--bullet cm-md-list--tight'])
    expect(lineSpecs(specs, 'cm-md-quote')).toHaveLength(1)
  })

  test('光标在引用内：锚点类保留，只露源码标记（M0-2 口径）', () => {
    const doc = '> first\n\npara\n'
    const specs = specsOf(doc, { selection: [{ anchor: 3, head: 3 }] })
    expect(lineSpecs(specs, 'cm-md-quote')).toHaveLength(1)
    expect(hides(specs).some((hide) => hide.from >= 0 && hide.to <= 9)).toBe(false)
  })

  test('源码模式：引用/列表也不出锚点', () => {
    expect(specsOf('> a\n\n- b\n', { mode: 'source' })).toEqual([])
  })
})

describe('buildDecorations：表格与围栏代码块的编辑（M0-2）', () => {
  const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n'
  const tableWidgets = () => fakeRegistry(['table'])
  const end = (doc: string) => [{ anchor: doc.length, head: doc.length }]
  const lineAt = (from: number) => ({ anchor: from, head: from })

  test('表格块内任意位置都算活动：表头、对齐行、末行末列', () => {
    const positions = [1, TABLE.indexOf('| -'), TABLE.indexOf('| 1'), TABLE.lastIndexOf('2')]
    for (const pos of positions) {
      const specs = specsOf(TABLE, { widgets: tableWidgets(), selection: [lineAt(pos)] })
      expect(widgets(specs)).toEqual([])
      expect(hides(specs)).toEqual([])
    }
  })

  test('只有表格外的光标才让表格渲染成 widget', () => {
    const specs = specsOf(TABLE, { widgets: tableWidgets(), selection: [lineAt(0)] })
    // 行首 `|` 也在表格块内（block.from === 0），所以仍然算活动
    expect(widgets(specs)).toEqual([])
    const after = specsOf(`${TABLE}\npara\n`, {
      widgets: tableWidgets(),
      selection: [lineAt(TABLE.length + 3)],
    })
    expect(widgets(after).map((spec) => spec.kind)).toEqual(['table'])
  })

  test('增删行后重建：widget 的 source 跟着变，不残留旧内容', () => {
    const grown = `| a | b |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n\ntext\n`
    const built = specsOf(grown, { widgets: tableWidgets(), selection: end(grown) })
    const widget = widgets(built).find((spec) => spec.kind === 'table')
    expect(widget?.source).toContain('| 3 | 4 |')
    const shrunk = '| a |\n| - |\n\ntext\n'
    const after = specsOf(shrunk, { widgets: tableWidgets(), selection: end(shrunk) })
    expect(widgets(after)[0]?.source).toBe('| a |\n| - |')
  })

  test('源码里 `|` 与对齐行原样保留：活动表格零隐藏、零替换', () => {
    const specs = specsOf(TABLE, { widgets: tableWidgets(), selection: [lineAt(2)] })
    expect(hides(specs)).toEqual([])
    expect(widgets(specs)).toEqual([])
    expect(
      specs.filter((spec) => spec.type === 'mark' && spec.className !== 'cm-md-code-lang'),
    ).toEqual([])
  })

  test('围栏代码块非活动：壳类铺满每行、内容行等宽、围栏行收掉', () => {
    const doc = '```ts\nconst a = 1\n```\n'
    const specs = specsOf(doc, { selection: end(doc) })
    const shells = lineSpecs(specs, 'cm-md-code-block')
    expect(shells).toHaveLength(3)
    // M0-17：首末类挪到内容行，背景与圆角才连得上；围栏行挂 `--collapsed` 压成 0 高。
    expect(shells[0].className).toContain('cm-md-code-block--fence')
    expect(shells[0].className).toContain('cm-md-code-block--collapsed')
    expect(shells[1].className).toContain('cm-md-block--code')
    expect(shells[1].className).toContain('cm-md-code-block--first')
    expect(shells[1].className).toContain('cm-md-code-block--last')
    expect(shells[2].className).toContain('cm-md-code-block--collapsed')
    // 围栏行不靠「压成 0 高」豁免替换：字符也整行收掉。
    expect(hides(specs).map((spec) => doc.slice(spec.from, spec.to))).toEqual(['```ts', '```'])
  })

  test('围栏代码块非活动：语言标签随围栏行一起消失，内容不受影响', () => {
    const doc = '```ts\nconst a = 1\n```\n'
    const specs = specsOf(doc, { selection: end(doc) })
    // M0-17 取舍：info string 长在围栏行上，围栏行收掉后胶囊无处可挂；语言下拉归 M0-25。
    expect(marks(specs).some((spec) => spec.className === 'cm-md-code-lang')).toBe(false)
    expect(hides(specs).every((spec) => !doc.slice(spec.from, spec.to).includes('const'))).toBe(
      true,
    )
  })

  test('活动代码块：保留壳类、露出源码与 info string，语言标签挂在 info string 上', () => {
    const doc = '```ts\nconst a = 1\n```\n'
    const specs = specsOf(doc, { selection: [lineAt(doc.indexOf('const'))] })
    expect(lineSpecs(specs, 'cm-md-code-block')).toHaveLength(3)
    // 活动块不压高、不替换：源码可点可改。
    expect(hides(specs)).toEqual([])
    expect(lineSpecs(specs, 'cm-md-code-block--collapsed')).toHaveLength(0)
    const lang = marks(specs).find((spec) => spec.className === 'cm-md-code-lang')
    expect(lang).toMatchObject({ from: 3, to: 5, attributes: { 'data-lang': 'ts' } })
  })

  test('活动标题保留行级类，字号不回落（QA 在 M0-10 提的口径）', () => {
    const specs = specsOf(DOC, { selection: [lineAt(DOC.indexOf('Heading'))] })
    expect(lineSpecs(specs, 'cm-md-h1')).toHaveLength(1)
    expect(hides(specs).some((hide) => hide.to <= 9)).toBe(false)
  })

  test('mermaid 围栏有 widget 时整块替换，没有则走代码壳', () => {
    const doc = '```mermaid\ngraph TD\n```\n'
    const withWidget = specsOf(doc, { widgets: fakeRegistry(['mermaid']), selection: end(doc) })
    expect(widgets(withWidget)[0]).toMatchObject({ kind: 'mermaid', block: true })
    const plain = specsOf(doc, { selection: end(doc) })
    expect(widgets(plain)).toEqual([])
    expect(lineSpecs(plain, 'cm-md-code-block')).toHaveLength(3)
  })
})

describe('buildDecorations：块级源码隐藏（M0-17）', () => {
  const caret = (pos: number) => [{ anchor: pos, head: pos }]
  const hiddenTexts = (specs: DecorationSpec[], doc: string): string[] =>
    hides(specs).map((spec) => doc.slice(spec.from, spec.to))
  /** 替换区间必须落在单行内：换行一旦被替换，两行会并成一行。 */
  const noNewlineReplaced = (specs: DecorationSpec[], doc: string): boolean =>
    hides(specs).every((spec) => !doc.slice(spec.from, spec.to).includes('\n'))

  test('hr 三种写法非活动：整行收掉、挂 --rendered 画线类', () => {
    for (const marker of ['---', '***', '___']) {
      const doc = `上方段落\n\n${marker}\n\n下方段落\n`
      const specs = specsOf(doc, { selection: caret(doc.length) })
      expect(hiddenTexts(specs, doc)).toEqual([marker])
      const hrLines = lineSpecs(specs, 'cm-md-hr')
      expect(hrLines).toHaveLength(1)
      expect(hrLines[0].className).toContain('cm-md-hr--rendered')
      expect(hrLines[0].from).toBe(doc.indexOf(marker))
      expect(noNewlineReplaced(specs, doc)).toBe(true)
    }
  })

  test('hr 活动：只挂锚点类、不替换，整行原文可删', () => {
    const doc = '段落\n\n---\n\n下一段\n'
    const specs = specsOf(doc, { selection: caret(doc.indexOf('---') + 2) })
    expect(hides(specs)).toEqual([])
    const hrLines = lineSpecs(specs, 'cm-md-hr')
    expect(hrLines.map((spec) => spec.className)).toEqual(['cm-md-hr'])
    expect(hrLines[0].from).toBe(doc.indexOf('---'))
  })

  test('连续两个 hr / 末行：各画一条，不吞相邻段落（M0-19 起文首 `---` 对按 front matter 处理，不再算 hr）', () => {
    const doc = '上段\n\n---\n\n---\n\n段落\n\n---'
    const specs = specsOf(doc, { selection: caret(doc.indexOf('段落')) })
    expect(hiddenTexts(specs, doc)).toEqual(['---', '---', '---'])
    const rendered = lineSpecs(specs, 'cm-md-hr--rendered')
    expect(rendered).toHaveLength(3)
    expect(rendered[0].from).toBe(doc.indexOf('---'))
    expect(rendered[2].from).toBe(doc.lastIndexOf('---'))
  })

  test('引用里的 hr：替换区间从行首开始（含 `>` 前缀），与引用行类同一行', () => {
    const doc = '> 引用正文\n>\n> ---\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['> ---'])
    const hrLine = lineSpecs(specs, 'cm-md-hr--rendered')[0]
    expect(hrLine.from).toBe(doc.indexOf('> ---'))
    expect(lineSpecs(specs, 'cm-md-quote').some((spec) => spec.from === hrLine.from)).toBe(true)
  })

  test('缩进代码块非活动：只吃行首 4 空格、内容一个字符不动（CB-11 回归钉，M1-49）', () => {
    const doc = '段落\n\n    const a = 1\n    const b = 2\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    // 每行只藏行首 4 个缩进空格，代码原文不动；Typora 口径「同围栏代码块，缩进不显示」。
    expect(hiddenTexts(specs, doc)).toEqual(['    ', '    '])
    const shell = lineSpecs(specs, 'cm-md-code-block')
    expect(shell).toHaveLength(2)
    expect(shell[0].className).toContain('cm-md-block--code')
    expect(noNewlineReplaced(specs, doc)).toBe(true)
  })

  test('缩进代码块活动：前缀回来、零隐藏，源码可见可编辑（CB-11 活动态，M1-49）', () => {
    const doc = '段落\n\n    const a = 1\n'
    const specs = specsOf(doc, { selection: caret(doc.indexOf('const')) })
    expect(hides(specs)).toEqual([])
    expect(lineSpecs(specs, 'cm-md-code-block')).toHaveLength(1)
  })

  test('Setext 两种写法非活动：下划线行收掉 + 行高类，标题文字仍是 H1/H2', () => {
    for (const [marker, className] of [
      ['===', 'cm-md-h1'],
      ['---', 'cm-md-h2'],
    ] as const) {
      const doc = `Title\n${marker}\n\n尾段\n`
      const specs = specsOf(doc, { selection: caret(doc.length) })
      expect(hiddenTexts(specs, doc)).toEqual([marker])
      const underline = lineSpecs(specs, 'cm-md-setext-underline')
      expect(underline).toHaveLength(1)
      expect(underline[0].from).toBe(doc.indexOf(marker))
      expect(lineSpecs(specs, className).some((spec) => spec.from === 0)).toBe(true)
      // 标题文字行一个字符都不替换
      expect(hides(specs).every((spec) => spec.from >= doc.indexOf(marker))).toBe(true)
    }
  })

  test('Setext 活动：下划线原文可见，不做替换', () => {
    const doc = 'Title\n===\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(2) })
    expect(hides(specs)).toEqual([])
    expect(lineSpecs(specs, 'cm-md-setext-underline')).toHaveLength(0)
  })

  test('硬换行（反斜杠）：只收标记本身，换行结构不动', () => {
    const doc = '第一行\\\n第二行\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['\\'])
    expect(noNewlineReplaced(specs, doc)).toBe(true)
  })

  test('硬换行（两个尾随空格）：空格不可见，换行仍在', () => {
    const doc = '第一行  \n第二行\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['  '])
    expect(noNewlineReplaced(specs, doc)).toBe(true)
  })

  test('硬换行活动：光标在同一段落时不替换', () => {
    const doc = '第一行\\\n第二行\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.indexOf('第二行')) })
    expect(hides(specs)).toEqual([])
  })

  test('缩进代码块非活动：只收 4 空格，内容与行数不变', () => {
    const doc = '段落\n\n    const a = 1\n    const b = 2\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['    ', '    '])
    const lines = lineSpecs(specs, 'cm-md-block--code')
    expect(lines).toHaveLength(2)
    expect(lines[0].className).toContain('cm-md-code-block--first')
    expect(lines[1].className).toContain('cm-md-code-block--last')
    expect(hides(specs).every((spec) => doc.slice(spec.from, spec.to).trim() === '')).toBe(true)
  })

  test('空围栏代码块非活动：留一行空白壳可点入，另一行压成 0 高', () => {
    const doc = '段落\n\n```\n```\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    const shells = lineSpecs(specs, 'cm-md-code-block')
    expect(shells).toHaveLength(2)
    expect(shells[0].className).toContain('cm-md-code-block--first')
    expect(shells[0].className).toContain('cm-md-code-block--last')
    expect(hiddenTexts(specs, doc)).toEqual(['```', '```'])
  })

  test('~~~ 围栏：开闭两行都收掉，内容行不被替换', () => {
    const doc = '~~~\ncode\n~~~\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['~~~', '~~~'])
    expect(lineSpecs(specs, 'cm-md-block--code')).toHaveLength(1)
  })

  test('列表里的围栏代码块：围栏行整行收掉，内容行缩进不动（M0-18 兼容）', () => {
    const doc = '- 列表项\n\n  ```js\n  const a = 1\n  ```\n'
    const specs = specsOf(doc, { selection: caret(doc.length) })
    expect(hiddenTexts(specs, doc)).toEqual(['  ```js', '  ```'])
  })
})

describe('buildDecorations：块级 HTML 与行内 HTML（M0-23）', () => {
  const caret = (pos: number) => [{ anchor: pos, head: pos }]
  const DETAILS = [
    '<details>',
    '<summary>细节</summary>',
    '',
    '内部段落',
    '',
    '</details>',
    '',
    '尾段',
    '',
  ].join('\n')

  test('details 含空行：一个块只出一个 block widget，闭合标签不漏', () => {
    const specs = specsOf(DETAILS, {
      widgets: fakeRegistry(['html']),
      selection: caret(DETAILS.length),
    })
    const htmlWidgets = widgets(specs).filter((spec) => spec.kind === 'html')
    expect(htmlWidgets).toHaveLength(1)
    expect(htmlWidgets[0]).toMatchObject({ block: true })
    expect(htmlWidgets[0].from).toBe(0)
    expect(DETAILS.slice(htmlWidgets[0].from, htmlWidgets[0].to)).toContain('</details>')
  })

  test('光标在块内：整块露源码，不创建 widget', () => {
    const specs = specsOf(DETAILS, {
      widgets: fakeRegistry(['html']),
      selection: caret(3),
    })
    expect(widgets(specs).filter((spec) => spec.kind === 'html')).toEqual([])
  })

  test('未注册 html widget：块保持源码，既不出 widget 也不吞字', () => {
    const specs = specsOf(DETAILS, { selection: caret(DETAILS.length) })
    expect(widgets(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })

  test('空行分隔的两段 HTML：各成一块、各一个 widget，互不吞并', () => {
    const doc = '<div>甲</div>\n\n<div>乙</div>\n\n尾段\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    const htmlWidgets = widgets(specs).filter((spec) => spec.kind === 'html')
    expect(htmlWidgets).toHaveLength(2)
    expect(htmlWidgets[0].source).toBe('<div>甲</div>')
    expect(htmlWidgets[1].source).toBe('<div>乙</div>')
  })

  test('纯注释块非活动：整块替换 + 0 高行类，不出 widget', () => {
    const doc = '上方段落\n\n<!-- 注释 -->\n<!-- 第二行 -->\n\n下方段落\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    expect(widgets(specs).filter((spec) => spec.kind === 'html')).toEqual([])
    const commentLines = lineSpecs(specs, 'cm-md-html-comment')
    expect(commentLines).toHaveLength(2)
    expect(commentLines[0].from).toBe(doc.indexOf('<!--'))
    const hidden = hides(specs).map((spec) => doc.slice(spec.from, spec.to))
    expect(hidden).toContain('<!-- 注释 -->')
    expect(hidden).toContain('<!-- 第二行 -->')
  })

  test('纯注释块活动：注释原文可见可编辑，不挂 0 高行类', () => {
    const doc = '段落\n\n<!-- 注释 -->\n\n尾段\n'
    const specs = specsOf(doc, { selection: caret(doc.indexOf('注释')) })
    expect(hides(specs)).toEqual([])
    expect(lineSpecs(specs, 'cm-md-html-comment')).toEqual([])
  })

  test('行内 <kbd>：投影成 inline widget + atomic，区间恰好是标签起点到终点', () => {
    const doc = '按 <kbd>Ctrl</kbd> 保存\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    const span = { from: doc.indexOf('<kbd>'), to: doc.indexOf('</kbd>') + '</kbd>'.length }
    const inlineWidgets = widgets(specs).filter((spec) => spec.kind === 'html')
    expect(inlineWidgets).toHaveLength(1)
    expect(inlineWidgets[0]).toMatchObject({ block: false, from: span.from, to: span.to })
    expect(inlineWidgets[0].source).toBe('<kbd>Ctrl</kbd>')
    expect(specs).toContainEqual({ type: 'atomic', from: span.from, to: span.to })
  })

  test('两个行内元素：各出一个 widget，不合并成一段', () => {
    const doc = '<kbd>Ctrl</kbd> + <sup>2</sup>\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    expect(widgets(specs).filter((spec) => spec.kind === 'html')).toHaveLength(2)
    expect(specs.filter((spec) => spec.type === 'atomic')).toHaveLength(2)
  })

  test('行内注释：从文本流剔除，不产空 widget', () => {
    const doc = '前段 <!-- 注释 --> 后段\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    const commentFrom = doc.indexOf('<!--')
    expect(hasHide(specs, commentFrom, doc.indexOf('-->') + 3)).toBe(true)
    expect(widgets(specs)).toEqual([])
  })

  test('光标在段落内：行内 widget 与注释隐藏全部让位，原文可见', () => {
    const doc = '按 <kbd>Ctrl</kbd> 保存 <!-- 注 -->\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(0) })
    expect(widgets(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })

  test('行内代码里的尖括号：不当作行内 HTML', () => {
    const doc = '用 `<kbd>` 写标签\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['html']), selection: caret(doc.length) })
    expect(widgets(specs).filter((spec) => spec.kind === 'html')).toEqual([])
  })
})

describe('buildDecorations：代码语法高亮（M0-25）', () => {
  const FENCED = ['```js', 'const a = 1', '```', ''].join('\n')

  test('非活动围栏块：高亮区间映射回文档，围栏行不染色', () => {
    const seen: { lang: string; text: string }[] = []
    const specs = specsOf(FENCED, {
      highlight: (lang, text) => {
        seen.push({ lang, text })
        const at = text.indexOf('const')
        return [{ from: at, to: at + 5, className: 'cm-md-syn-keyword' }]
      },
    })

    // 只把内容行交给高亮器：围栏行（```js / ```）不参与。
    expect(seen).toEqual([{ lang: 'js', text: 'const a = 1' }])
    const from = FENCED.indexOf('const')
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from,
      to: from + 5,
      className: 'cm-md-syn-keyword',
    })
    // 围栏行 `\`\`\`js` 占 0–5，里面不能出现染色区间。
    expect(marks(specs).some((mark) => mark.to <= 5)).toBe(false)
  })

  test('活动块不高亮：高亮器根本不被调用', () => {
    const seen: string[] = []
    const specs = specsOf(FENCED, {
      selection: [{ anchor: FENCED.indexOf('const') + 2, head: FENCED.indexOf('const') + 2 }],
      highlight: (_lang, text) => {
        seen.push(text)
        return [{ from: 0, to: 5, className: 'cm-md-syn-keyword' }]
      },
    })
    expect(seen).toEqual([])
    expect(marks(specs).filter((mark) => mark.className.startsWith('cm-md-syn-'))).toEqual([])
  })

  test('高亮器返回 null（语言未加载）：这一帧纯文本，不出区间也不抛', () => {
    const specs = specsOf(FENCED, { highlight: () => null })
    expect(marks(specs).filter((mark) => mark.className.startsWith('cm-md-syn-'))).toEqual([])
  })

  test('空 info string：高亮器收到空语言键，由调用方决定纯文本', () => {
    const doc = ['```', 'plain', '```', ''].join('\n')
    const seen: string[] = []
    specsOf(doc, {
      highlight: (lang) => {
        seen.push(lang)
        return []
      },
    })
    expect(seen).toEqual([''])
  })

  test('缩进代码块：跳过 4 个缩进空格，区间落在内容上', () => {
    const doc = ['前段', '', '    const a = 1', ''].join('\n')
    const specs = specsOf(doc, {
      highlight: (_lang, text) => {
        const at = text.indexOf('const')
        return [{ from: at, to: at + 5, className: 'cm-md-syn-keyword' }]
      },
    })
    const from = doc.indexOf('const')
    expect(marks(specs)).toContainEqual({
      type: 'mark',
      from,
      to: from + 5,
      className: 'cm-md-syn-keyword',
    })
  })

  test('跨行区间按行切分：块注释不会把区间外推到下一行开头', () => {
    const doc = ['```js', '/* 第一行', '第二行 */', '```', ''].join('\n')
    const specs = specsOf(doc, {
      highlight: (_lang, text) => [{ from: 0, to: text.length, className: 'cm-md-syn-comment' }],
    })
    const syn = marks(specs).filter((mark) => mark.className === 'cm-md-syn-comment')
    expect(syn).toHaveLength(2)
    const firstLine = doc.indexOf('/* 第一行')
    const secondLine = doc.indexOf('第二行 */')
    expect(syn[0]).toEqual({
      type: 'mark',
      from: firstLine,
      to: firstLine + '/* 第一行'.length,
      className: 'cm-md-syn-comment',
    })
    expect(syn[1]).toEqual({
      type: 'mark',
      from: secondLine,
      to: secondLine + '第二行 */'.length,
      className: 'cm-md-syn-comment',
    })
  })
describe('M0-18 列表与引用标记', () => {
  const markers = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'marker')
  const lineSpecs = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'line')
  const lineAt = (specs: DecorationSpec[], from: number) =>
    lineSpecs(specs).filter((spec) => spec.from === from)

  test.each(['-', '*', '+'])('无序 %s：恰好一个 • marker，区间恰为标记段', (bullet) => {
    const doc = `${bullet} 项一\n\n尾段\n`
    expect(markers(specsOf(doc))).toEqual([
      {
        type: 'marker',
        from: 0,
        to: 1,
        marker: { text: '•', kind: 'bullet', level: 1, sourceFrom: 0, sourceTo: 1 },
      },
    ])
  })

  test('有序编号按源码原样展示：`1.` / `1)` / `10.` 不重排', () => {
    const cases: [string, string][] = [
      ['1. 甲\n', '1.'],
      ['1) 甲\n', '1)'],
      ['10. 甲\n', '10.'],
    ]
    for (const [doc, text] of cases) {
      const [spec] = markers(specsOf(doc))
      expect(spec).toMatchObject({ from: 0, to: text.length, marker: { text, kind: 'ordered' } })
    }
  })

  test('用户写 `1. 1. 1.`：三项各出一个 `1.`，绝不重编号成 1/2/3', () => {
    const doc = '1. 甲\n1. 乙\n1. 丙\n'
    expect(markers(specsOf(doc)).map((spec) => spec.marker.text)).toEqual(['1.', '1.', '1.'])
  })

  test('任务项：bullet marker + 空文本 task marker，`checked` 来自 `[x]` / `[X]`', () => {
    const doc = '- [ ] 未完成\n- [x] 已勾选\n- [X] 大写\n'
    const specs = specsOf(doc)
    const box = (needle: string, checked: boolean) => {
      const sourceFrom = doc.indexOf(needle)
      const sourceTo = sourceFrom + needle.length
      return {
        type: 'marker',
        from: sourceFrom,
        to: sourceTo,
        marker: { text: '', kind: 'task', level: 1, sourceFrom, sourceTo, checked },
      }
    }
    expect(markers(specs).filter((spec) => spec.marker.kind === 'task')).toEqual([
      box('[ ]', false),
      box('[x]', true),
      box('[X]', true),
    ])
    // 任务项同时保留 bullet：勾选框的视觉位置由主题决定，不靠吞掉 `-`。
    expect(markers(specs).filter((spec) => spec.marker.kind === 'bullet')).toHaveLength(3)
  })

  test('多层引用：每层一个空 marker，2 层起挂 cm-md-quote--N', () => {
    const doc = '> 一层\n>> 两层\n'
    const specs = specsOf(doc)
    const quotes = markers(specs).filter((spec) => spec.marker.kind === 'quote')
    expect(quotes).toEqual([
      { type: 'marker', from: 0, to: 2, marker: { text: '', kind: 'quote', level: 1, sourceFrom: 0, sourceTo: 2 } },
      { type: 'marker', from: 5, to: 6, marker: { text: '', kind: 'quote', level: 1, sourceFrom: 5, sourceTo: 6 } },
      { type: 'marker', from: 6, to: 8, marker: { text: '', kind: 'quote', level: 2, sourceFrom: 6, sourceTo: 8 } },
    ])
    expect(lineAt(specs, 5).map((spec) => spec.className)).toContain('cm-md-quote--2')
    // 单层引用不加 `--N`：层级 1 的缩进由 `.cm-md-quote` 自己给。
    expect(lineAt(specs, 0).map((spec) => spec.className)).not.toContain('cm-md-quote--1')
  })

  test('嵌套列表：同一行只有一个 cm-md-li--N，取最深层级', () => {
    const doc = '- 父\n  - 子\n'
    const specs = specsOf(doc)
    const childLine = doc.indexOf('  - 子')
    const li = lineAt(specs, childLine).filter((spec) => spec.className.startsWith('cm-md-li'))
    expect(li).toHaveLength(1)
    expect(li[0].className).toBe('cm-md-li cm-md-li--2 cm-md-li--bullet cm-md-list--tight')
    expect(lineAt(specs, 0).filter((spec) => spec.className.startsWith('cm-md-li'))).toHaveLength(1)
  })

  test('光标进入列表项：该项 0 个 marker，源码 `-` 露出', () => {
    const doc = '- 甲\n- 乙\n\n尾段\n'
    const specs = specsOf(doc, { selection: [{ anchor: 1, head: 1 }] })
    const second = doc.indexOf('- 乙')
    expect(markers(specs)).toEqual([
      {
        type: 'marker',
        from: second,
        to: second + 1,
        marker: { text: '•', kind: 'bullet', level: 1, sourceFrom: second, sourceTo: second + 1 },
      },
    ])
  })

  test('紧凑列表挂 cm-md-list--tight，项间空行则整表 cm-md-list--loose', () => {
    const tight = '- 甲\n- 乙\n'
    expect(
      lineSpecs(specsOf(tight))
        .filter((spec) => spec.className.split(' ').includes('cm-md-list--tight'))
        .map((spec) => spec.from),
    ).toEqual([0, tight.indexOf('- 乙')])
    const loose = '- 甲\n\n- 乙\n'
    expect(
      lineSpecs(specsOf(loose))
        .filter((spec) => spec.className.split(' ').includes('cm-md-list--loose'))
        .map((spec) => spec.from),
    ).toEqual([0, loose.indexOf('- 乙')])
  })

  // —— M1-17 松紧判据（Chief 2026-11-15 裁定）：判据对齐 CommonMark
  // `loose = list.spread || items.some(i => i.spread)`，逐层独立、不外溢。
  // 六个形状的期望语义经 micromark HTML + remark spread 双探针钉死（非目测）：
  // 宽松 ⇔ 项被 `<p>` 包裹；D 形状外层 `<li>` 不包 `<p>`、内层包。
  const looseFroms = (doc: string): number[] =>
    lineSpecs(specsOf(doc))
      .filter((spec) => spec.className.split(' ').includes('cm-md-list--loose'))
      .map((spec) => spec.from)
  const tightFroms = (doc: string): number[] =>
    lineSpecs(specsOf(doc))
      .filter((spec) => spec.className.split(' ').includes('cm-md-list--tight'))
      .map((spec) => spec.from)

  test('M1-17 对照：项间空行 → 整表宽松（remark list.spread=true）', () => {
    const doc = '- 甲\n\n- 乙\n'
    expect(looseFroms(doc)).toEqual(expect.arrayContaining([0, doc.indexOf('- 乙')]))
    expect(tightFroms(doc)).toEqual([])
  })

  test('M1-17 项内直接子块夹空行 → 整表宽松（remark item.spread=true 而 list.spread=false）', () => {
    const doc = '- 甲\n\n  续段\n- 乙\n'
    expect(looseFroms(doc)).toEqual(expect.arrayContaining([0, doc.indexOf('- 乙')]))
    expect(tightFroms(doc)).toEqual([])
  })

  test('M1-17 项间与项内兼有 → 宽松（两条件同权）', () => {
    const doc = '- 甲\n\n  续段\n\n- 乙\n'
    expect(looseFroms(doc)).toEqual(expect.arrayContaining([0, doc.indexOf('- 乙')]))
    expect(tightFroms(doc)).toEqual([])
  })

  test('M1-17 对照：无任何空行 → 整表紧凑', () => {
    const doc = '- 甲\n- 乙\n'
    expect(tightFroms(doc)).toEqual(expect.arrayContaining([0, doc.indexOf('- 乙')]))
    expect(looseFroms(doc)).toEqual([])
  })

  test('M1-17 C 形状：项内空行后接子列表 → 外层宽松（子列表算直接子块）', () => {
    const doc = '- 甲\n\n  - 子\n'
    expect(looseFroms(doc)).toContain(0)
    expect(tightFroms(doc)).toEqual([])
  })

  test('M1-17 D 形状：嵌套层内空行不外溢 —— 外层保持紧凑', () => {
    const doc = '- - 甲\n\n    - 乙\n- 丙\n'
    // 实际结构（scanBlocks 探针钉死）：`    - 乙` 是甲项内的子列表（三级嵌套）。
    // 内层松 = 甲项的直接子块（段落 + 子列表）之间夹空行；外层项只有一个
    // 直接子块（整个子列表），内层的空行不得外溢——`- 丙` 行必须保持紧凑。
    expect(looseFroms(doc)).toEqual(expect.arrayContaining([0, doc.indexOf('    - 乙')]))
    expect(tightFroms(doc)).toEqual([doc.indexOf('- 丙')])
  })

  test('引用里的代码块：围栏不露源码，hide 从 `>` 前缀之后开始（不与 marker 重叠）', () => {
    const doc = '> 引言\n> ```js\n> const a = 1\n> ```\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['table']) })
    const openFence = doc.indexOf('```js')
    const openEnd = doc.indexOf('\n', openFence)
    const closeFence = doc.lastIndexOf('```')
    // 围栏文字整段藏掉（行首 `> ` 留给 marker，否则两个 replace 区间重叠）
    expect(hasHide(specs, openFence, openEnd)).toBe(true)
    expect(hasHide(specs, openFence - 2, openEnd)).toBe(false)
    expect(hides(specs).some((spec) => spec.from === closeFence)).toBe(true)
    // 围栏行压成 0 高，与顶层围栏同一套类（describe 内的 lineSpecs 是「全部行装饰」，这里直接筛类名）
    const collapsed = specs.filter(
      (spec) =>
        spec.type === 'line' && spec.className.split(' ').includes('cm-md-code-block--collapsed'),
    )
    expect(collapsed.map((spec) => spec.from)).toEqual([5, 27])
    // 引用前缀照旧出 marker（`> 引言` 一行 + 三行围栏 = 4 个）
    expect(markers(specs)).toHaveLength(4)
  })

  test('引用里的表格：块级 widget 扩到整行，marker 让位（否则插件跨行替换抛 RangeError）', () => {
    const doc = '> | a | b |\n> |---|---|\n> | 1 | 2 |\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['table']) })
    // `from` 扩到行首（0），`source` 仍是 AST 里的原文（从 `>` 之后开始）
    const body = doc.indexOf('| a | b |')
    expect(widgets(specs)).toEqual([
      {
        type: 'widget',
        from: 0,
        to: doc.length - 1,
        kind: 'table',
        block: true,
        source: doc.slice(body, doc.length - 1),
        attrs: { align: [null, null], columns: 2 },
      },
    ])
    // 整块被 widget 换掉，前缀 marker 一并剔除
    expect(markers(specs)).toEqual([])
  })
})
})

describe('front matter 整块隐藏（M0-19）', () => {
  const FM_DOC = '---\ntitle: x\n---\n\n# H1\n'
  const blockHides = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'blockHide')

  test('非活动块出 blockHide，区间覆盖整块（from 含开行、to 含闭合行）', () => {
    expect(blockHides(specsOf(FM_DOC))).toEqual([{ type: 'blockHide', from: 0, to: 16 }])
  })

  test('活动块（光标在 YAML 内）不出 blockHide：源码可见可编辑', () => {
    const specs = specsOf(FM_DOC, { selection: [{ anchor: 5, head: 5 }] })
    expect(blockHides(specs)).toEqual([])
  })

  test('块后正文照常出装饰（front matter 不吞后面的块）', () => {
    const kinds = specsOf(FM_DOC).map((s) => s.type)
    expect(kinds).toContain('line')
    expect(blockHides(specsOf(FM_DOC))).toHaveLength(1)
  })
})

describe('M0-20 行内细节：尖括号链接 / 裸 URL / 转义 / 实体', () => {
  const markers = (specs: DecorationSpec[]) => specs.filter((s) => s.type === 'marker')
  const linkMarks = (specs: DecorationSpec[]) =>
    marks(specs).filter((spec) => spec.className === 'cm-md-link')

  test('CI-5 尖括号链接：`<` `>` 各一个 hide，整段挂 cm-md-link，data-href 取 URL 节点', () => {
    const doc = '<https://example.com>\n'
    const specs = specsOf(doc)
    expect(hides(specs)).toEqual([
      { type: 'hide', from: 0, to: 1 },
      { type: 'hide', from: 20, to: 21 },
    ])
    expect(linkMarks(specs)).toEqual([
      {
        type: 'mark',
        from: 0,
        to: 21,
        className: 'cm-md-link',
        attributes: { 'data-href': 'https://example.com', title: 'https://example.com' },
      },
    ])
  })

  test('CI-5 `mailto:` 原样，不被改写成 http 或吃掉 scheme', () => {
    const doc = '<mailto:a@b.com>\n'
    expect(linkMarks(specsOf(doc))).toEqual([
      {
        type: 'mark',
        from: 0,
        to: 16,
        className: 'cm-md-link',
        attributes: { 'data-href': 'mailto:a@b.com', title: 'mailto:a@b.com' },
      },
    ])
    expect(hides(specsOf(doc))).toEqual([
      { type: 'hide', from: 0, to: 1 },
      { type: 'hide', from: 15, to: 16 },
    ])
  })

  test('CI-5 裸邮箱自动链接：缺 scheme 时补 `mailto:`，源码不动', () => {
    const doc = '<a@b.com>\n'
    expect(linkMarks(specsOf(doc))[0].attributes).toEqual({
      'data-href': 'mailto:a@b.com',
      title: 'mailto:a@b.com',
    })
  })

  test('GF-4 裸 URL：整段一个 cm-md-link，不 hide；查询串不被截断', () => {
    const doc = '见 https://example.com/a?b=1 结束\n'
    const specs = specsOf(doc)
    const from = doc.indexOf('https')
    const to = doc.indexOf(' 结束')
    expect(hides(specs).filter((spec) => spec.from >= from && spec.to <= to)).toEqual([])
    expect(linkMarks(specs)).toEqual([
      {
        type: 'mark',
        from,
        to,
        className: 'cm-md-link',
        attributes: { 'data-href': 'https://example.com/a?b=1', title: 'https://example.com/a?b=1' },
      },
    ])
  })

  test('GF-4 不误伤：行内代码里的 URL 不成链接', () => {
    const specs = specsOf('`https://x`\n')
    expect(linkMarks(specs)).toEqual([])
  })

  test('GF-4 不误伤：`[t](url)` 的链接目标只出**一个**整段 link mark，URL 节点不重复标记', () => {
    const doc = '[t](https://y)\n'
    expect(linkMarks(specsOf(doc))).toEqual([
      {
        type: 'mark',
        from: 0,
        to: 14,
        className: 'cm-md-link',
        attributes: { 'data-href': 'https://y', title: 'https://y' },
      },
    ])
  })

  test('GF-4 不误伤：自动链接里的 URL 节点不额外出裸 URL 标记', () => {
    const specs = specsOf('<https://example.com>\n')
    expect(linkMarks(specs)).toHaveLength(1)
  })

  test('CI-7 反斜杠转义：只藏 `\\`，字符按字面留下，且不触发斜体', () => {
    const doc = '\\*not italic\\*\n'
    const specs = specsOf(doc)
    expect(hides(specs)).toEqual([
      { type: 'hide', from: 0, to: 1 },
      { type: 'hide', from: 12, to: 13 },
    ])
    expect(marks(specs).filter((mark) => mark.className === 'cm-md-em')).toEqual([])
  })

  test('CI-7 `\\\\`（转义反斜杠）：藏一个，留下一个可见', () => {
    const doc = 'a\\\\b\n'
    const specs = specsOf(doc)
    expect(hides(specs)).toEqual([{ type: 'hide', from: 1, to: 2 }])
  })

  test('CI-7 行尾 `\\` 归 M0-17 硬换行：只藏反斜杠本身，不重复出 hide', () => {
    const doc = 'a\\\nb\n'
    expect(hides(specsOf(doc))).toEqual([{ type: 'hide', from: 1, to: 2 }])
  })

  test('CI-8 实体：已知实体出 entity marker，文本是解码后的字符', () => {
    const doc = '&amp; &#65; &#x41; &nbsp;\n'
    expect(markers(specsOf(doc))).toEqual([
      { type: 'marker', from: 0, to: 5, marker: { text: '&', kind: 'entity', level: 0, sourceFrom: 0, sourceTo: 5 } },
      { type: 'marker', from: 6, to: 11, marker: { text: 'A', kind: 'entity', level: 0, sourceFrom: 6, sourceTo: 11 } },
      { type: 'marker', from: 12, to: 18, marker: { text: 'A', kind: 'entity', level: 0, sourceFrom: 12, sourceTo: 18 } },
      {
        type: 'marker',
        from: 19,
        to: 25,
        marker: { text: '\u00a0', kind: 'entity', level: 0, sourceFrom: 19, sourceTo: 25 },
      },
    ])
  })

  test('CI-8 未知实体：源码原样保留，不出 marker、不出 hide（不吞字）', () => {
    const doc = '&notarealentity;\n'
    const specs = specsOf(doc)
    expect(markers(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
  })

  test('查找走源码：装饰不改文档，`&amp;` 可搜、解码后的 `&` 不可搜（M0-12 只落快捷键，未落查找控件）', () => {
    const doc = 'A &amp; B\n'
    const specs = specsOf(doc)
    // 装饰是**只读覆盖层**：原文串一个字符都不变，任何按文档文本做的查找都看到源码形态。
    expect(doc.indexOf('&amp;')).toBe(2)
    // 解码结果只活在装饰层：按文档文本搜 `A & B` 搜不到（这正是行为约定）。
    expect(doc.includes('A & B')).toBe(false)
    // 与装饰结果无关：`&amp;` 的替换是 marker，不改 doc。
    expect(markers(specs).map((spec) => spec.marker.text)).toEqual(['&'])
  })

  test('活动块：四类都 0 替换、0 marker，源码全可见（ADR-0002）', () => {
    const cases = [
      '<https://example.com>\n',
      'https://example.com\n',
      '\\*not italic\\*\n',
      '&amp; &#65;\n',
    ]
    for (const doc of cases) {
      const specs = specsOf(doc, { selection: [{ anchor: 1, head: 1 }] })
      expect(hides(specs), doc).toEqual([])
      expect(markers(specs), doc).toEqual([])
      expect(linkMarks(specs), doc).toEqual([])
    }
  })
})

describe('M0-21 引用定义索引：定义行隐藏与引用解析', () => {
  const linkMarks = (specs: DecorationSpec[]) =>
    marks(specs).filter((spec) => spec.className === 'cm-md-link')
  const defLineClasses = (specs: DecorationSpec[]) =>
    lineSpecs(specs, 'cm-md-link-def--hidden')
  /** 把 hide 区间从原文里挖掉：等价于用户看到的文本（marker 未使用在这些用例里）。 */
  const visibleText = (doc: string, specs: DecorationSpec[]): string => {
    let out = ''
    let cursor = 0
    for (const hide of hides(specs).sort((a, b) => a.from - b.from)) {
      if (hide.from > cursor) out += doc.slice(cursor, hide.from)
      cursor = Math.max(cursor, hide.to)
    }
    return out + doc.slice(cursor)
  }

  test('非活动块：定义行整行隐藏，引用 `[text][a]` 解析到 URL/title', () => {
    const doc = '[a]: https://x.example "T"\n\ntext [text][a] end\n'
    const specs = specsOf(doc)
    const lineEnd = doc.indexOf('\n')
    expect(hasHide(specs, 0, lineEnd)).toBe(true)
    expect(defLineClasses(specs)).toHaveLength(1)
    const linkFrom = doc.indexOf('[text][a]')
    expect(linkMarks(specs)).toEqual([
      {
        type: 'mark',
        from: linkFrom,
        to: linkFrom + '[text][a]'.length,
        className: 'cm-md-link',
        attributes: { 'data-href': 'https://x.example', title: 'https://x.example' },
      },
    ])
    // `[`、`][a]` 这些外壳不可见，链接文字留着；定义整行看不见。
    expect(visibleText(doc, specs)).toBe('\n\ntext text end\n')
  })

  test('活动块：光标进定义行即展开，0 隐藏、源码可编辑', () => {
    const doc = '[a]: https://x.example\n\ntext [a]\n'
    const specs = specsOf(doc, { selection: [{ anchor: 3, head: 3 }] })
    expect(defLineClasses(specs)).toEqual([])
    expect(hides(specs).filter((spec) => spec.to <= doc.indexOf('\n'))).toEqual([])
  })

  test('折叠式 `[a][]` 与 shortcut `[a]` 命中同一目标；`[missing]` 保留源码', () => {
    const doc = '[a]: https://x\n\none [a][] two [a] three [missing]\n'
    const specs = specsOf(doc)
    expect(linkMarks(specs).map((mark) => mark.attributes?.['data-href'])).toEqual([
      'https://x',
      'https://x',
    ])
    expect(visibleText(doc, specs)).toBe('\n\none a two a three [missing]\n')
  })

  test('空白 label 不是折叠式：`[text][ ]` 保留源码，只有 `[]` 才算折叠', () => {
    // QA 2026-11-12 实探：`trim()` 回退把 `[text][ ]` 整串记成 link 并藏掉 `[ ]`，
    // 在 CommonMark / remark 里它是字面量（定义 `[a]` 与引用 label 空串无关）。
    // 定义 label 与链接文字同名才暴露缺陷：此时空白 label 的回退会命中 `text` 的定义。
    for (const raw of ['[text][ ]', '[text][  ]', '[text][\t]']) {
      const doc = `[text]: https://x\n\n${raw} end\n`
      const specs = specsOf(doc)
      expect(linkMarks(specs)).toEqual([])
      expect(hides(specs).filter((hide) => hide.from > doc.indexOf('\n\n'))).toEqual([])
      expect(visibleText(doc, specs)).toBe(`\n\n${raw} end\n`)
    }
    // 对照组：`[text][]` 仍是折叠式，解析到 `text` 的定义。
    const collapsed = specsOf('[text]: https://x\n\n[text][] end\n')
    expect(linkMarks(collapsed).map((mark) => mark.attributes?.['data-href'])).toEqual([
      'https://x',
    ])
    expect(visibleText('[text]: https://x\n\n[text][] end\n', collapsed)).toBe('\n\ntext end\n')
  })

  test('label 里的反斜杠转义与字符实体：定义侧 `[a\\*b]:` 命中引用 `[a*b]`，`[a&amp;b]:` 命中 `[a&b]`', () => {
    // 定义侧原文带转义、引用侧是解码后的字符；lezer 路线不做反转义就永远对不上 key。
    const doc = '[a\\*b]: https://x\n[a&amp;b]: https://y\n\nsee [a*b] and [a&b] end\n'
    const specs = specsOf(doc)
    expect(linkMarks(specs).map((mark) => mark.attributes?.['data-href'])).toEqual([
      'https://x',
      'https://y',
    ])
  })

  test('label 归一化：`[foo   bar]:` 命中 `[Foo Bar]` 与 `[FOO BAR][]`', () => {
    const doc = '[foo   bar]: https://x\n\nsee [Foo Bar] and [FOO BAR][]\n'
    const specs = specsOf(doc)
    expect(linkMarks(specs)).toHaveLength(2)
    expect(linkMarks(specs)[0].attributes?.['data-href']).toBe('https://x')
  })

  test('重复定义首个胜；第二个定义行照样隐藏', () => {
    const doc = '[a]: https://one\n[a]: https://two\n\n[a]\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(2)
    expect(linkMarks(specs)[0].attributes?.['data-href']).toBe('https://one')
    expect(visibleText(doc, specs)).not.toContain('https://')
  })

  test('未定义引用：源码原样、不出空链接（不吞字）', () => {
    const doc = '[a][nope] and [nope] and ![x][nope]\n'
    const specs = specsOf(doc)
    expect(linkMarks(specs)).toEqual([])
    expect(hides(specs)).toEqual([])
    expect(widgets(specs)).toEqual([])
  })

  test('没有 image widget 时 `![alt][img]` 降级成 alt 占位，data-src 取定义 URL', () => {
    const doc = '[img]: https://i.example/x.png\n\n![alt][img] tail\n'
    const specs = specsOf(doc)
    const alt = marks(specs).find((mark) => mark.className === 'cm-md-image-alt')
    expect(alt?.attributes).toEqual({ 'data-src': 'https://i.example/x.png' })
    expect(visibleText(doc, specs)).toBe('\n\nalt tail\n')
  })

  test('有 image widget 时 `![alt][img]` 整段投影成图片 widget（src 来自定义）', () => {
    const doc = '[img]: https://i.example/x.png\n\n![alt][img] tail\n'
    const specs = specsOf(doc, { widgets: fakeRegistry(['image']) })
    const image = widgets(specs).find((spec) => spec.kind === 'image')
    expect(image?.source).toBe('![alt][img]')
    expect(image?.from).toBe(doc.indexOf('![alt]'))
  })

  test('定义在引用块里：只隐定义体，不吃 `> ` 前缀；引用照常解析', () => {
    const doc = '> [a]: https://x\n\n> see [a]\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(1)
    // `> ` 由引用 marker 负责，两段 replace 不能重叠。
    expect(hasHide(specs, 0, 2)).toBe(false)
    expect(hasHide(specs, 2, doc.indexOf('\n'))).toBe(true)
    expect(linkMarks(specs)[0]?.attributes?.['data-href']).toBe('https://x')
  })

  test('定义在列表里：不吃 `- ` 前缀；列表正文里的引用解析到它', () => {
    const doc = '- [a]: https://x\n\n- item [a]\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(1)
    expect(hasHide(specs, 0, 2)).toBe(false)
    expect(linkMarks(specs)[0]?.attributes?.['data-href']).toBe('https://x')
  })

  test('定义在有序列表里：不吃 `1. ` 前缀；列表正文里的引用解析到它', () => {
    const doc = '1. [b]: https://x\n\n2. item [b]\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(1)
    expect(hasHide(specs, 0, 3)).toBe(false)
    expect(linkMarks(specs)[0]?.attributes?.['data-href']).toBe('https://x')
  })

  test('多行定义（title 在下一行）：两行都隐藏，不跨行 replace', () => {
    const doc = '[a]: https://x\n  "T"\n\ntext [a]\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(2)
    for (const hide of hides(specs)) expect(doc.slice(hide.from, hide.to)).not.toContain('\n')
    expect(visibleText(doc, specs)).toBe('\n\n\ntext a\n')
  })

  test('整篇只有定义（没有块）：定义仍然不显示', () => {
    const doc = '[a]: https://x\n'
    const specs = specsOf(doc)
    expect(defLineClasses(specs)).toHaveLength(1)
    expect(visibleText(doc, specs)).toBe('\n')
  })

  test('引用出现在标题 / 引用块 / 列表里都能解析（不因容器错位）', () => {
    const doc = [
      '[a]: https://x',
      '',
      '# see [a]',
      '',
      '> quote [a]',
      '',
      '- item [a]',
      '',
    ].join('\n')
    const specs = specsOf(doc)
    expect(linkMarks(specs)).toHaveLength(3)
    for (const mark of linkMarks(specs)) {
      expect(mark.attributes?.['data-href']).toBe('https://x')
    }
  })

  test('source 模式：不出任何装饰（定义行源码可见）', () => {
    const doc = '[a]: https://x\n\ntext [a]\n'
    expect(specsOf(doc, { mode: 'source' })).toEqual([])
  })
})

describe('taskMarkerAt：定位光标所在行的任务框（M0-22 Ctrl+Enter 用）', () => {
  test('无序 / 有序 / 引用内任务项：返回 `[ ]` 三个字符的区间', () => {
    const doc = '- [ ] 甲\n1. [x] 乙\n> - [ ] 丙\n'
    expect(taskMarkerAt(doc, doc.indexOf('甲'))).toEqual({
      from: doc.indexOf('[ ]'),
      to: doc.indexOf('[ ]') + 3,
      checked: false,
    })
    const second = doc.indexOf('[x]')
    expect(taskMarkerAt(doc, doc.indexOf('乙'))).toEqual({ from: second, to: second + 3, checked: true })
    const third = doc.lastIndexOf('[ ]')
    expect(taskMarkerAt(doc, doc.indexOf('丙'))).toEqual({ from: third, to: third + 3, checked: false })
  })

  test('非任务行返回 null：普通列表、正文、块内没有框、越界', () => {
    const doc = '- 普通项\n正文 [ ] 不是列表\n- [a] 不是任务框\n'
    expect(taskMarkerAt(doc, doc.indexOf('普通项'))).toBeNull()
    expect(taskMarkerAt(doc, doc.indexOf('正文'))).toBeNull()
    expect(taskMarkerAt(doc, doc.indexOf('[a]'))).toBeNull()
    expect(taskMarkerAt(doc, 9999)).toBeNull()
  })

  test('光标在任务项第二行（续行）：按所在行判定，不在框上就 null', () => {
    const doc = '- [ ] 甲\n  续行\n'
    const from = doc.indexOf('[ ]')
    expect(taskMarkerAt(doc, doc.indexOf('续行'))).toBeNull()
    expect(taskMarkerAt(doc, from)).toEqual({ from, to: from + 3, checked: false })
  })
})

describe('M0-29：链接标签文本里的裸 URL 不被藏', () => {
  const linkMarks = (specs: DecorationSpec[]) =>
    marks(specs).filter((spec) => spec.className === 'cm-md-link')

  test('复现：标签文本完整可见（裸 URL 不 hide），目标仍藏，链接 href 指向目标而非标签里的 URL', () => {
    const doc = '[see https://x.example](https://y.example)\n'
    const specs = specsOf(doc)
    const labelFrom = doc.indexOf('https://x.example')
    const labelTo = labelFrom + 'https://x.example'.length
    // 标签区间（含裸 URL）一个字符都不许 hide。
    expect(hides(specs).some((s) => s.from < labelTo && s.to > labelFrom)).toBe(false)
    // 目标仍藏（票面树：URL 24..41）。
    expect(hasHide(specs, 24, 41)).toBe(true)
    // 链接整段 mark 的 href 取 `(` 之后的**目标** URL（y），不是标签里的 x；
    // 标签内裸 URL 按裸 URL 样式处理（mark 自身区间、data-href 指向自身）。
    expect(linkMarks(specs)).toHaveLength(2)
    expect(linkMarks(specs)).toContainEqual({
      type: 'mark',
      from: 0,
      to: 42,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://y.example', title: 'https://y.example' },
    })
    expect(linkMarks(specs)).toContainEqual({
      type: 'mark',
      from: labelFrom,
      to: labelTo,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://x.example', title: 'https://x.example' },
    })
  })

  test('边界：标签内两个裸 URL 都不 hide、各挂自身样式；目标唯一且仍藏', () => {
    const doc = '[a https://1.example b https://2.example](https://3.example)\n'
    const specs = specsOf(doc)
    // 标签区间 0..40（`]` 在 40）里两段 URL 3..20 与 23..40 都不许 hide。
    expect(hides(specs).some((s) => s.from < 20 && s.to > 3)).toBe(false)
    expect(hides(specs).some((s) => s.from < 40 && s.to > 23)).toBe(false)
    // 目标 42..59 仍藏。
    expect(hasHide(specs, 42, 59)).toBe(true)
    // 三个 mark：链接整段（href = 目标 3.example）+ 两个标签内裸 URL（各指自身）。
    expect(linkMarks(specs)).toHaveLength(3)
    expect(linkMarks(specs)).toContainEqual({
      type: 'mark',
      from: 0,
      to: 60,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://3.example', title: 'https://3.example' },
    })
    expect(linkMarks(specs)).toContainEqual({
      type: 'mark',
      from: 3,
      to: 20,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://1.example', title: 'https://1.example' },
    })
    expect(linkMarks(specs)).toContainEqual({
      type: 'mark',
      from: 23,
      to: 40,
      className: 'cm-md-link',
      attributes: { 'data-href': 'https://2.example', title: 'https://2.example' },
    })
  })

  test('活动块：光标进块后 0 装饰，复现文档整段源码可见', () => {
    const doc = '[see https://x.example](https://y.example)\n'
    const specs = specsOf(doc, { selection: [{ anchor: 2, head: 2 }] })
    expect(hides(specs)).toEqual([])
    expect(linkMarks(specs)).toEqual([])
  })
})
