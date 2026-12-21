import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import {
  buildLinkReferences,
  linkReferenceSignature,
  normalizeLinkLabel,
  parseDocument,
  parseFragment,
  parseFragmentWithReferences,
} from './index'
import type { BlockInfo } from './blocks'

const kindsOf = (md: string): string[] => parseDocument(md).blocks.map((b) => b.kind)
const depthsOf = (md: string): number[] => parseDocument(md).blocks.map((b) => b.depth ?? 0)

function blockAt(md: string, index: number): BlockInfo {
  const block = parseDocument(md).blocks[index]
  if (!block) throw new Error(`no block at ${index}`)
  return block
}

const MIXED = [
  '# ATX',
  '',
  'para one',
  'para two',
  '',
  'Setext',
  '------',
  '',
  '- apple',
  '- banana',
  '',
  '1. first',
  '2. second',
  '',
  '> quoted',
  '',
  '```js',
  'const x = 1',
  '```',
  '',
  '| L | R |',
  '|:--|--:|',
  '| 1 | 2 |',
  '',
  '***',
  '',
  '<div>raw</div>',
  '',
].join('\n')

describe('parseDocument: 基本契约', () => {
  test('导出块类型与属性只含纯数据（可结构化克隆）', () => {
    const doc = parseDocument(MIXED)
    expect(() => structuredClone(doc.ast)).not.toThrow()
    expect(() => structuredClone(doc.blocks)).not.toThrow()
    expect(doc.text).toBe(MIXED)
    expect(doc.version).toBe(0)
  })

  test('version 由调用方注入，快照带同一个 version', () => {
    expect(parseDocument('x', { version: 7 }).version).toBe(7)
    expect(parseDocument('x').version).toBe(0)
  })

  test('空文档：blocks 为空，ast 为空 root', () => {
    const doc = parseDocument('')
    expect(doc.blocks).toEqual([])
    expect(doc.ast.children).toEqual([])
    expect(doc.text).toBe('')
  })

  test('只有空白：blocks 为空', () => {
    expect(parseDocument('   \n\n\t\n').blocks).toEqual([])
    expect(parseDocument('\r\n\r\n').blocks).toEqual([])
  })

  test('blocks 按 from 升序（同起点时容器在前），且 from <= to', () => {
    const blocks = parseDocument(MIXED).blocks
    for (let i = 1; i < blocks.length; i++) {
      expect(blocks[i]!.from).toBeGreaterThanOrEqual(blocks[i - 1]!.from)
    }
    for (const b of blocks) expect(b.to).toBeGreaterThanOrEqual(b.from)

    // 同起点容器在前：list 与它的第一个 listItem 起点相同，且 list 排在前面
    const listIndex = blocks.findIndex((b) => b.kind === 'list')
    const itemIndex = blocks.findIndex((b) => b.kind === 'listItem')
    expect(blocks[listIndex]!.from).toBe(blocks[itemIndex]!.from)
    expect(listIndex).toBeLessThan(itemIndex)
  })

  test('每个块的切片都能用原文验证（offset 是 UTF-16 code unit）', () => {
    const doc = parseDocument(MIXED)
    for (const b of doc.blocks) {
      const slice = doc.text.slice(b.from, b.to)
      // 块起点落在标记或内容的首字符上，不会落在换行符上
      expect(slice[0]).not.toMatch(/[\r\n]/)
      // 块终点之后是换行或文末：块与块之间不含空行
      const after = doc.text[b.to]
      if (after !== undefined) expect(after).toMatch(/[\r\n]/)
    }
  })
})

describe('块扫描：表驱动', () => {
  test('九类块都覆盖，顺序与文档一致', () => {
    expect(kindsOf(MIXED)).toEqual([
      'heading',
      'paragraph',
      'heading',
      'list',
      'listItem',
      'paragraph',
      'listItem',
      'paragraph',
      'list',
      'listItem',
      'paragraph',
      'listItem',
      'paragraph',
      'blockquote',
      'paragraph',
      'code',
      'table',
      'thematicBreak',
      'html',
    ])
  })

  test('depth = 祖先容器（list / listItem / blockquote）数量，顶层为 0', () => {
    expect(depthsOf(MIXED)).toEqual([0, 0, 0, 0, 1, 2, 1, 2, 0, 1, 2, 1, 2, 0, 1, 0, 0, 0, 0])
  })

  test('切片的起止包含块标记、不含块后空行', () => {
    const h1 = blockAt(MIXED, 0)
    expect(MIXED.slice(h1.from, h1.to)).toBe('# ATX')
    const setext = blockAt(MIXED, 2)
    expect(MIXED.slice(setext.from, setext.to)).toBe('Setext\n------')
    const list = blockAt(MIXED, 3)
    expect(MIXED.slice(list.from, list.to)).toBe('- apple\n- banana')
    const code = blockAt(MIXED, 15)
    expect(MIXED.slice(code.from, code.to)).toBe('```js\nconst x = 1\n```')
    const html = blockAt(MIXED, 18)
    expect(MIXED.slice(html.from, html.to)).toBe('<div>raw</div>')
  })

  test('标题：ATX 与 setext 的 level', () => {
    expect(blockAt(MIXED, 0).attrs.level).toBe(1)
    expect(blockAt(MIXED, 2).attrs.level).toBe(2)
  })

  test('列表：有序/无序，item 的 depth 递增', () => {
    expect(blockAt(MIXED, 3).attrs.ordered).toBe(false)
    expect(blockAt(MIXED, 8).attrs.ordered).toBe(true)
    expect(depthsOf('- a\n  - b\n')).toEqual([0, 1, 2, 2, 3, 4])
    expect(kindsOf('- a\n  - b\n')).toEqual([
      'list',
      'listItem',
      'paragraph',
      'list',
      'listItem',
      'paragraph',
    ])
    const nested = parseDocument('- a\n  - b\n').blocks[3]!
    expect('- a\n  - b\n'.slice(nested.from, nested.to)).toBe('- b')
  })

  test('任务项：task / checked', () => {
    const blocks = parseDocument('- [x] done\n- [ ] todo\n').blocks.filter(
      (b) => b.kind === 'listItem',
    )
    expect(blocks.map((b) => [b.attrs.task, b.attrs.checked])).toEqual([
      [true, true],
      [true, false],
    ])
  })

  test('代码：围栏带 lang / 缩进代码 fenced=false', () => {
    const fenced = blockAt(MIXED, 15)
    expect(fenced.attrs.lang).toBe('js')
    expect(fenced.attrs.fenced).toBe(true)

    const indented = blockAt('    const x = 1\n', 0)
    expect(indented.kind).toBe('code')
    expect(indented.attrs.fenced).toBe(false)
    expect(indented.attrs.lang).toBe('')
  })

  test('表格：align 与 columns', () => {
    const table = blockAt(MIXED, 16)
    expect(table.attrs.align).toEqual(['left', 'right'])
    expect(table.attrs.columns).toBe(2)

    const plain = blockAt('| a |\n|---|\n| 1 |\n', 0)
    expect(plain.attrs.align).toEqual([null])
    expect(plain.attrs.columns).toBe(1)
  })

  test('分隔线与 setext 不混淆', () => {
    expect(kindsOf('A\n\n---\n')).toEqual(['paragraph', 'thematicBreak'])
    expect(kindsOf('A\n---\n')).toEqual(['heading'])
    expect(blockAt('A\n---\n', 0).attrs.level).toBe(2)
  })

  test('引用嵌套：深度与外层切片', () => {
    const md = '> a\n>\n> > b\n'
    expect(kindsOf(md)).toEqual(['blockquote', 'paragraph', 'blockquote', 'paragraph'])
    expect(depthsOf(md)).toEqual([0, 1, 1, 2])
    const outer = parseDocument(md).blocks[0]!
    expect(md.slice(outer.from, outer.to)).toBe('> a\n>\n> > b')
  })

  test('HTML：块级进 html，行内 HTML 留在段落里', () => {
    expect(kindsOf('<div>raw</div>\n')).toEqual(['html'])
    expect(blockAt('<div>raw</div>\n', 0).attrs.block).toBe(true)
    expect(kindsOf('a <b>c</b>\n')).toEqual(['paragraph'])
  })
})

describe('HTML block（M0-23）：到自己的闭合标签结束', () => {
  const DETAILS = [
    '<details>',
    '<summary>点我展开</summary>',
    '',
    '折叠段落一。',
    '',
    '折叠段落二。',
    '</details>',
    '',
    '尾段',
    '',
  ].join('\n')

  test('块内空行不切断 details：仍是一个 html 块，区间覆盖到 </details>', () => {
    const blocks = parseDocument(DETAILS).blocks
    expect(blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = blocks[0]!
    expect(html.attrs.block).toBe(true)
    expect(DETAILS.slice(html.from, html.to)).toBe(
      '<details>\n<summary>点我展开</summary>\n\n折叠段落一。\n\n折叠段落二。\n</details>',
    )
  })

  test('AST 与块序列一致：合并后 details 只剩一个 html 节点', () => {
    const ast = parseDocument(DETAILS).ast
    const html = ast.children[0]
    expect(html?.type).toBe('html')
    expect(html?.position?.start.offset).toBe(0)
    expect(html?.position?.end.offset).toBe(DETAILS.indexOf('</details>') + '</details>'.length)
  })

  test('单行闭合的 div 不吞后面的内容', () => {
    const md = '<div class="callout">单行</div>\n\n后面的段落\n'
    expect(kindsOf(md)).toEqual(['html', 'paragraph'])
  })

  test('空行分隔的两段 div 各自成块（平衡的块不合并）', () => {
    const md = '<div class="first">第一段</div>\n\n<div class="second">第二段</div>\n'
    const blocks = parseDocument(md).blocks
    expect(blocks.map((b) => b.kind)).toEqual(['html', 'html'])
    expect(md.slice(blocks[0]!.from, blocks[0]!.to)).toBe('<div class="first">第一段</div>')
    expect(md.slice(blocks[1]!.from, blocks[1]!.to)).toBe('<div class="second">第二段</div>')
  })

  test('后面根本没有闭合标签时保持 CommonMark：到空行为止，不吞到文件尾', () => {
    const md = '<div>\n\n段落一\n\n段落二\n'
    expect(kindsOf(md)).toEqual(['html', 'paragraph', 'paragraph'])
  })

  test('script 块（type 1）闭合后不合并；后续段落独立', () => {
    const md = '<script>\nalert(1)\n</script>\n\n后段\n'
    expect(kindsOf(md)).toEqual(['html', 'paragraph'])
  })

  test('嵌套容器：外层未闭合时一起并到外层闭合', () => {
    const md = '<div>\n<details>\n\n段落\n</details>\n</div>\n\n后段\n'
    const blocks = parseDocument(md).blocks
    expect(blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    expect(md.slice(blocks[0]!.from, blocks[0]!.to)).toBe(
      '<div>\n<details>\n\n段落\n</details>\n</div>',
    )
  })

  test('parseFragment 与 parseDocument 同口径：details 内空行不切断', () => {
    const root = parseFragment(DETAILS)
    expect(root.children.map((child) => child.type)).toEqual(['html', 'paragraph'])
    const html = root.children[0]
    expect(html?.type).toBe('html')
    expect((html as { value: string }).value).toBe(
      '<details>\n<summary>点我展开</summary>\n\n折叠段落一。\n\n折叠段落二。\n</details>',
    )
  })

  test('parseFragment：div 内空行不切断，两段都在同一块内', () => {
    const md = '<div class="callout">\n\n段落一\n\n段落二\n</div>\n'
    const root = parseFragment(md)
    expect(root.children.map((child) => child.type)).toEqual(['html'])
    const html = root.children[0] as { value: string }
    expect(html.value).toContain('段落一')
    expect(html.value).toContain('段落二')
    expect(html.value).toContain('</div>')
  })

  test('注释块单独成 html 块，区间就是注释本身', () => {
    const md = '<!-- note: 不显示 -->\n\n后段\n'
    const blocks = parseDocument(md).blocks
    expect(blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    expect(md.slice(blocks[0]!.from, blocks[0]!.to)).toBe('<!-- note: 不显示 -->')
  })
})

describe('M0-27：代码区里的同名标签不阻断 HTML 块合并', () => {
  /** 票面复现 A′（QA 绊线形态）：行内代码类真复现——块内夹空行，代码里的 `<div>` 会进 mergeFrom。 */
  const INLINE_BLANK = [
    '<div>',
    '',
    '正文里写了 `<div>` 这个标签',
    '',
    '段落二',
    '',
    '</div>',
    '',
    '光标停在这一行',
  ].join('\n')

  /** 票面复现 B：围栏代码里的同名开标签。 */
  const FENCE = ['<details>', '', '```', '<details>', '```', '', '</details>', '', '光标停在这一行'].join('\n')

  /** 票面验收 5：围栏里的**闭合**标签不得被当成真实闭合提前截断合并区间。 */
  const FENCE_CLOSING = [
    '<div>',
    '',
    '```',
    '</div>',
    '```',
    '',
    '围栏后的正文',
    '',
    '</div>',
    '',
    '光标停在这一行',
  ].join('\n')

  /** 缩进代码同样是不透明范围（票面修法明确列出的第三类）。 */
  const INDENTED = ['<div>', '', '    <div>', '', '段落', '', '</div>', '', '光标停在这一行'].join('\n')

  test('复现 A′：行内代码里的 `<div>` 不进 unclosed，整块合并成一个 html 块', () => {
    const parsed = parseDocument(INLINE_BLANK + '\n')
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = parsed.blocks[0]!
    expect(html.attrs.block).toBe(true)
    // 遮罩不改变偏移：合并出的区间与原文逐字节一致（验收 4）。
    expect(INLINE_BLANK.slice(html.from, html.to).startsWith('<div>')).toBe(true)
    expect(INLINE_BLANK.slice(html.from, html.to).endsWith('</div>')).toBe(true)
    // AST 同口径：只剩一个 html 节点，value 是未遮罩的原文。
    const astHtml = parsed.ast.children[0]
    expect(astHtml?.type).toBe('html')
    expect((astHtml as { value: string }).value).toContain('`<div>`')
  })

  test('复现 A′ CRLF：遮罩在混合换行下偏移同样逐字节一致', () => {
    const md = INLINE_BLANK.replace(/\n/g, '\r\n') + '\r\n'
    const parsed = parseDocument(md)
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = parsed.blocks[0]!
    expect(md.slice(html.from, html.to).startsWith('<div>')).toBe(true)
    expect(md.slice(html.from, html.to).endsWith('</div>')).toBe(true)
  })

  test('复现 B：围栏代码里的 `<details>` 不阻断合并，围栏标记吞进块区间', () => {
    const parsed = parseDocument(FENCE + '\n')
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = parsed.blocks[0]!
    expect(FENCE.slice(html.from, html.to)).toBe(
      '<details>\n\n```\n<details>\n```\n\n</details>',
    )
  })

  test('验收 5：围栏里的闭合标签 `</div>` 不截断合并，区间到真实闭合为止', () => {
    const parsed = parseDocument(FENCE_CLOSING + '\n')
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = parsed.blocks[0]!
    const merged = FENCE_CLOSING.slice(html.from, html.to)
    expect(merged).toContain('围栏后的正文')
    expect(merged.endsWith('</div>')).toBe(true)
    expect(merged).toContain('```')
  })

  test('缩进代码里的 `<div>` 同样不阻断合并', () => {
    const parsed = parseDocument(INDENTED + '\n')
    expect(parsed.blocks.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    expect(INDENTED.slice(parsed.blocks[0]!.from, parsed.blocks[0]!.to)).toBe(
      '<div>\n\n    <div>\n\n段落\n\n</div>',
    )
  })

  test('parseFragment 与 parseDocument 同口径：代码区不阻断投影侧合并', () => {
    const root = parseFragment(INLINE_BLANK)
    expect(root.children.map((child) => child.type)).toEqual(['html', 'paragraph'])
    const html = root.children[0] as { value: string }
    expect(html.value).toContain('`<div>`')
    expect(html.value).toContain('段落二')
    expect(html.value.endsWith('</div>')).toBe(true)
  })
})

describe('换行与边界', () => {
  test('CRLF：offset 指向原文，切片保留 \\r', () => {
    const md = '# A\r\n\r\nB\r\n'
    const blocks = parseDocument(md).blocks
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph'])
    expect(md.slice(blocks[0]!.from, blocks[0]!.to)).toBe('# A')
    expect(md.slice(blocks[1]!.from, blocks[1]!.to)).toBe('B')
  })

  test('混合换行：软换行不拆块，切片保留原样', () => {
    const md = 'a\r\nb\n'
    const blocks = parseDocument(md).blocks
    expect(blocks).toHaveLength(1)
    expect(md.slice(blocks[0]!.from, blocks[0]!.to)).toBe('a\r\nb')
  })

  test('无结尾换行', () => {
    const blocks = parseDocument('x').blocks
    expect(blocks).toHaveLength(1)
    expect(blocks[0]).toMatchObject({ kind: 'paragraph', from: 0, to: 1 })
  })

  test('围栏代码里的伪标题不产生 heading', () => {
    expect(kindsOf('```\n# not heading\n```\n')).toEqual(['code'])
  })

  test('列表项里的嵌套代码：作为子块出现，depth 递增且被 item 切片覆盖', () => {
    const md = '- a\n\n  ```js\n  x\n  ```\n'
    const blocks = parseDocument(md).blocks
    const code = blocks.find((b) => b.kind === 'code')!
    expect(code.depth).toBe(2)
    expect(code.attrs.lang).toBe('js')
    expect(code.attrs.fenced).toBe(true)
    expect(md.slice(code.from, code.to)).toBe('```js\n  x\n  ```')
    const item = blocks.find((b) => b.kind === 'listItem')!
    expect(md.slice(item.from, item.to)).toContain('```js')
  })
})

describe('M0-30：parseFragmentWithReferences（widget 投影带定义解析）', () => {
  type AnyNode = {
    type: string
    url?: string
    title?: string
    value?: string
    children?: AnyNode[]
  }
  const collect = (node: AnyNode, links: AnyNode[], texts: string[], defs: string[]): void => {
    if (node.type === 'link') links.push(node)
    if (node.type === 'text' && node.value != null) texts.push(node.value)
    if (node.type === 'definition') defs.push(node.value ?? '')
    for (const child of node.children ?? []) collect(child, links, texts, defs)
  }
  const defsOf = (defs: string) => ({
    links: buildLinkReferences(parseDocument(defs).ast),
  })

  test('带定义索引时 shortcut / full / collapsed 引用都解析成 link，根级 definition 已丢', () => {
    const refs = defsOf('[a]: https://a.example\n[ref]: https://e.com "t"\n')
    const root = parseFragmentWithReferences(
      '| [a] | [a][ref] | [ref][] |\n| --- | --- | --- |\n| x | y | z |',
      refs,
    ) as unknown as AnyNode
    const links: AnyNode[] = []
    const texts: string[] = []
    const defs: string[] = []
    collect(root, links, texts, defs)
    expect(defs).toEqual([])
    expect(links.map((l) => [l.url, l.title])).toEqual([
      ['https://a.example', undefined],
      ['https://e.com', 't'],
      ['https://e.com', 't'],
    ])
    // 定义行没混进片段内容
    expect(texts.join('')).not.toContain('a.example')
    expect(texts.join('')).not.toContain('e.com')
  })

  test('未定义引用保留字面量：不生成 link、不吞字、不抛错', () => {
    const refs = defsOf('[a]: https://a.example\n')
    const root = parseFragmentWithReferences('| [nope] |\n| --- |\n', refs) as unknown as AnyNode
    const links: AnyNode[] = []
    const texts: string[] = []
    const defs: string[] = []
    collect(root, links, texts, defs)
    expect(links).toEqual([])
    expect(texts.join('')).toContain('[nope]')
  })

  test('索引里的 url / title 原样进 link 节点（含空格、引号，无转义环节）', () => {
    const refs = new Map([
      [
        normalizeLinkLabel('a'),
        { url: 'a b.png?x=1', title: 'he said "hi"', from: 0, to: 9 } satisfies {
          url: string
          title: string
          from: number
          to: number
        },
      ],
    ])
    const root = parseFragmentWithReferences('[x][a]', { links: refs }) as unknown as AnyNode
    const links: AnyNode[] = []
    collect(root, links, [], [])
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ url: 'a b.png?x=1', title: 'he said "hi"' })
  })

  test('转义方括号不误命中：`\\[esc\\]` 即使有同名定义也保持字面量', () => {
    const refs = defsOf('[esc]: https://x.example\n')
    const root = parseFragmentWithReferences('| \\[esc\\] |\n| --- |\n', refs) as unknown as AnyNode
    const links: AnyNode[] = []
    const texts: string[] = []
    const defs: string[] = []
    collect(root, links, texts, defs)
    expect(links).toEqual([])
    expect(texts.join('')).toContain('[esc]')
  })

  test('同 cell 混合：命中的成 link，未命中的保持原文字面，互不影响', () => {
    const refs = defsOf('[a]: https://a.example\n')
    const root = parseFragmentWithReferences('| [a] [nope] |\n| --- |\n', refs) as unknown as AnyNode
    const links: AnyNode[] = []
    const texts: string[] = []
    collect(root, links, texts, [])
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ url: 'https://a.example' })
    expect(texts.join('')).toContain('[nope]')
  })

  test('缺省 / 空索引 = 无定义：行为与 parseFragment 相同（引用保持字面量）', () => {
    const source = '[x][a] and [b]'
    expect(parseFragmentWithReferences(source)).toEqual(parseFragment(source))
    expect(parseFragmentWithReferences(source, {})).toEqual(parseFragment(source))
    // 签名口径的空索引（空串签名）同样安全
    expect(linkReferenceSignature(new Map())).toBe('')
  })
})

describe('M0-39 ①：脚注定义注入（defs 第二参，脚注与链接同拼尾同次解析）', () => {
  type AnyNode = {
    type: string
    value?: string
    identifier?: string
    url?: string
    data?: Record<string, unknown>
    children?: AnyNode[]
  }
  const collect = (node: AnyNode, refs: AnyNode[], texts: string[], defs: string[]): void => {
    if (node.type === 'footnoteReference') refs.push(node)
    if (node.type === 'text' && node.value != null) texts.push(node.value)
    if (node.type === 'footnoteDefinition') defs.push(node.value ?? '')
    for (const child of node.children ?? []) collect(child, refs, texts, defs)
  }
  const fnote = (defsText: string, numbers: ReadonlyMap<string, number>) => ({
    footnotes: { defsText, numbers },
  })

  test('段落路径：注入 defsText 后 [^1] 成 footnoteReference，编号写进 data，根级定义丢弃', () => {
    const root = parseFragmentWithReferences(
      '见文末[^1]',
      fnote('[^1]: 文本', new Map([['1', 1]])),
    ) as unknown as AnyNode
    const refs: AnyNode[] = []
    const texts: string[] = []
    const defs: string[] = []
    collect(root, refs, texts, defs)
    expect(refs).toHaveLength(1)
    expect(refs[0]!.data?.mdFootnoteIndex).toBe(1)
    expect(defs).toEqual([])
    expect(texts.join('')).not.toContain('文本')
  })

  test('表格 cell 重解析路径（QA 实证用例）：| 见文末[^1] | 出 footnoteReference + data', () => {
    const root = parseFragmentWithReferences(
      '| 见文末[^1] |\n| --- |\n',
      fnote('[^1]: 文本', new Map([['1', 1]])),
    ) as unknown as AnyNode
    const refs: AnyNode[] = []
    collect(root, refs, [], [])
    expect(refs).toHaveLength(1)
    expect(refs[0]!.data?.mdFootnoteIndex).toBe(1)
  })

  test('numbers 未含的 label：footnoteReference 保留、无 data（渲染层回落旧占位）', () => {
    const root = parseFragmentWithReferences(
      '见文末[^1]',
      fnote('[^1]: 文本', new Map()),
    ) as unknown as AnyNode
    const refs: AnyNode[] = []
    collect(root, refs, [], [])
    expect(refs).toHaveLength(1)
    expect(refs[0]!.data?.mdFootnoteIndex).toBeUndefined()
  })

  test('未定义 [^nope]：保持字面量（micromark 降级，与导出侧同语义）', () => {
    const root = parseFragmentWithReferences(
      '见文末[^nope]',
      fnote('[^1]: 文本', new Map([['1', 1]])),
    ) as unknown as AnyNode
    const refs: AnyNode[] = []
    const texts: string[] = []
    collect(root, refs, texts, [])
    expect(refs).toEqual([])
    expect(texts.join('')).toContain('[^nope]')
  })

  test('links 与 footnotes 同拼尾同次解析：cell 里链接引用与脚注引用零互扰', () => {
    const links = buildLinkReferences(parseDocument('[a]: https://a.example\n').ast)
    const root = parseFragmentWithReferences(
      '| [a] 与 见文末[^1] |\n| --- |\n',
      { links, ...fnote('[^1]: 文本', new Map([['1', 1]])) },
    ) as unknown as AnyNode
    const refs: AnyNode[] = []
    const texts: string[] = []
    const linksOut: AnyNode[] = []
    const walk = (node: AnyNode): void => {
      if (node.type === 'link' && node.url != null) linksOut.push(node)
      if (node.type === 'footnoteReference') refs.push(node)
      if (node.type === 'text' && node.value != null) texts.push(node.value)
      for (const child of node.children ?? []) walk(child)
    }
    walk(root)
    expect(linksOut.map((l) => l.url)).toEqual(['https://a.example'])
    expect(refs).toHaveLength(1)
    expect(refs[0]!.data?.mdFootnoteIndex).toBe(1)
    expect(texts.join('')).not.toContain('a.example')
    expect(texts.join('')).not.toContain('文本')
  })

  test('只有脚注没有链接：定义尾只有脚注文本；缺省 / 空 footnotes 直通路径不回归', () => {
    const source = '| [a] |\n| --- |\n'
    expect(parseFragmentWithReferences(source, fnote('[^1]: 文本', new Map([['1', 1]])))).not.toEqual(
      parseFragment(source),
    )
    expect(parseFragmentWithReferences(source)).toEqual(parseFragment(source))
  })
})

describe('包边界守卫', () => {
  test('src 不 import DOM / CodeMirror / Electron / Node 内置模块', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url))
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue
      if (file.endsWith('.d.ts')) continue
      const src = readFileSync(join(dir, file), 'utf8')
      expect(src).not.toMatch(/from ['"]node:/)
      expect(src).not.toMatch(/from ['"](fs|path|electron|@codemirror\/\w+)['"]/)
      expect(src).not.toMatch(/\bwindow\./)
      expect(src).not.toMatch(/\bdocument\.(querySelector|createElement)/)
    }
  })
})
