import { describe, expect, test } from 'vitest'
import {
  buildLinkReferences,
  linkReferenceSignature,
  mathBlockTex,
  parseDocument,
} from '@md-studio/markdown-core'
import type { BlockInfo } from '@md-studio/markdown-core'
import { parseMarkdownTree, scanBlocks } from './index'
import { parseDocument as scanDocument } from './scan'

const lezerBlocks = (md: string): BlockInfo[] => scanBlocks(parseMarkdownTree(md), md)
const remarkBlocks = (md: string): readonly BlockInfo[] => parseDocument(md).blocks

const shape = (blocks: readonly BlockInfo[]): string[] =>
  blocks.map((b) => `${b.kind}@${b.from}-${b.to}#${b.depth ?? 0}`)

const INLINE_FIXTURE = [
  '# Title *em*',
  '',
  'para with *em* and **strong** and `code` and [link](https://example.com)',
  '',
].join('\n')

describe('lezer ↔ remark 块对齐（W0-4 共享 fixture）', () => {
  test('标题/段落（含行内强调、行内代码、链接）kind 与起止偏移一致', () => {
    expect(shape(lezerBlocks(INLINE_FIXTURE))).toEqual(shape(remarkBlocks(INLINE_FIXTURE)))
  })

  test('列表：容器在子块之前，list 与首个 listItem 同起点时 list 在前', () => {
    const md = '- apple\n- banana\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual([
      'list',
      'listItem',
      'paragraph',
      'listItem',
      'paragraph',
    ])
    expect(lezer[0]?.from).toBe(lezer[1]?.from)
  })

  test('引用 + 代码块 + 表格：kind/offset/depth 对齐', () => {
    const md = [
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
    ].join('\n')
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
  })

  test('front matter（M0-19）：两条路线都只出一个 frontmatter 块，块界逐字一致', () => {
    const md = '---\ntitle: x\n---\n# H1\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['frontmatter', 'heading'])
    expect(md.slice(lezer[0]!.from, lezer[0]!.to)).toBe('---\ntitle: x\n---')
  })

  test('front matter（M0-19）：文首 `---` 不再被 lezer 判成 hr / Setext 标题', () => {
    const md = '---\ntitle: x\n---\n'
    expect(lezerBlocks(md).map((b) => b.kind)).toEqual(['frontmatter'])
  })
  test('CRLF 不归一化：`\\r` 计入 offset，两边一致', () => {
    const md = '# T\r\n\r\npara\r\n'
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
  })

  test('块级公式：lezer 段落改判 mathBlock，kind/offset 与 remark 的 math 一致', () => {
    const md = '$$\n\\frac{1}{2}\n$$\n\nafter\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['mathBlock', 'paragraph'])
    expect(lezer[0]?.from).toBe(0)
    expect(lezer[0]?.to).toBe(md.indexOf('after') - 2)
  })

  test('块级公式：CRLF 下与 remark 同 offset', () => {
    const md = '$$\r\nx\r\n$$\r\n\r\nafter\r\n'
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
    expect(lezerBlocks(md)[0]?.kind).toBe('mathBlock')
  })

  test('半成品公式（缺闭围栏）按段落：有意收窄，不吞到 EOF', () => {
    const md = '$$x\nafter\n'
    const kinds = lezerBlocks(md).map((b) => b.kind)
    expect(kinds).toEqual(['paragraph'])
  })

  test('单行 `$$x$$` 是段落 + 行内公式，不是 mathBlock', () => {
    const md = '$$x$$\n'
    expect(lezerBlocks(md).map((b) => b.kind)).toEqual(['paragraph'])
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
  })
})

describe('scanBlocks 的 attrs', () => {
  test('fenced code 的 lang、任务项、表格对齐取首词/勾选/对齐', () => {
    const md =
      '```mermaid extra\nflow\n```\n\n- [x] done\n\n| L | C | R |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n'
    const blocks = lezerBlocks(md)
    const code = blocks.find((b) => b.kind === 'code')
    expect(code?.attrs).toMatchObject({ fenced: true, lang: 'mermaid' })

    const item = blocks.find((b) => b.kind === 'listItem')
    expect(item?.attrs).toMatchObject({ task: true, checked: true })

    const table = blocks.find((b) => b.kind === 'table')
    expect(table?.attrs.align).toEqual(['left', 'center', 'right'])
    expect(table?.attrs.columns).toBe(3)
  })
})

describe('lezer ↔ remark 块对齐：HTML（M0-23）', () => {
  test('details 夹空行：两条路线都只出一个 html 块，区间到 `</details>`', () => {
    const md = '<details>\n<summary>细节</summary>\n\n内部段落\n\n</details>\n\n尾段\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    const html = lezer.filter((block) => block.kind === 'html')
    expect(html).toHaveLength(1)
    expect(md.slice(html[0]!.from, html[0]!.to)).toBe(
      '<details>\n<summary>细节</summary>\n\n内部段落\n\n</details>',
    )
    // 被吞进来的段落不再是独立块
    expect(lezer.some((block) => block.kind === 'paragraph' && block.from === md.indexOf('内部段落'))).toBe(false)
  })

  test('空行分隔的两段 HTML：各成一块，互不吞并', () => {
    const md = '<div>甲</div>\n\n<div>乙</div>\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.filter((block) => block.kind === 'html')).toHaveLength(2)
  })

  test('未闭合的 HTML 到空行为止，不吞后文', () => {
    const md = '<div>\n\n正文段落\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((block) => block.kind)).toEqual(['html', 'paragraph'])
  })

  test('独立注释块：lezer 的 CommentBlock 与 remark 的 html 节点对齐', () => {
    const md = '段落\n\n<!-- 注释 -->\n\n尾段\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((block) => block.kind)).toEqual(['paragraph', 'html', 'paragraph'])
  })
})

describe('M0-27：代码区里的同名标签不阻断 HTML 块合并（lezer 路线）', () => {
  /** 票面复现 A′（QA 绊线形态）：块内夹空行，行内代码里的 `<div>` 会进合并循环。 */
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

  test('复现 A′：行内代码里的 `<div>` 不进 unclosed，整块合并成一个 html 块', () => {
    const md = INLINE_BLANK + '\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const html = lezer[0]!
    expect(INLINE_BLANK.slice(html.from, html.to).startsWith('<div>')).toBe(true)
    expect(INLINE_BLANK.slice(html.from, html.to).endsWith('</div>')).toBe(true)
  })

  test('复现 B：围栏代码里的 `<details>` 不阻断合并，围栏标记吞进块区间', () => {
    const md = FENCE + '\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    expect(FENCE.slice(lezer[0]!.from, lezer[0]!.to)).toBe('<details>\n\n```\n<details>\n```\n\n</details>')
  })

  test('验收 5：围栏里的闭合标签 `</div>` 不截断合并，区间到真实闭合为止', () => {
    const md = FENCE_CLOSING + '\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['html', 'paragraph'])
    const merged = FENCE_CLOSING.slice(lezer[0]!.from, lezer[0]!.to)
    expect(merged).toContain('围栏后的正文')
    expect(merged.endsWith('</div>')).toBe(true)
  })

  test('缩进代码里的 `<div>` 同样不阻断合并', () => {
    const md = ['<div>', '', '    <div>', '', '段落', '', '</div>', '', '光标停在这一行'].join('\n') + '\n'
    const lezer = lezerBlocks(md)
    expect(shape(lezer)).toEqual(shape(remarkBlocks(md)))
    expect(lezer.map((b) => b.kind)).toEqual(['html', 'paragraph'])
  })
})

describe('M0-21 文档级引用定义索引：lezer 路线与 remark 路线对齐', () => {
  const lezerLinks = (md: string) => scanDocument(md).links
  // eslint 边界：这里刻意两路都跑，比较的是公共契约，不是实现细节。
  const remarkLinks = (md: string) => buildLinkReferences(parseDocument(md).ast)

  test('转义与实体：两条路线 key/url/title 逐条相等（lezer 侧必须反转义）', () => {
    // QA 2026-11-12 实探：不做反转义时 `[a\\*b]:` 的 key 是 `A\*B`、remark 是 `A*B`，
    // 引用永远匹配不上；title 里的 `\"` / `&amp;` 同理。
    const md = [
      '[a\\*b]: https://esc.example "T \\"q\\""',
      '[a&amp;b]: https://ent.example "T &amp; q"',
      '',
      'use [a*b] and [a&b] end',
      '',
    ].join('\n')
    const lezer = lezerLinks(md).references
    const remark = remarkLinks(md)
    expect([...lezer.keys()].sort()).toEqual([...remark.keys()].sort())
    for (const key of remark.keys()) {
      expect(lezer.get(key)?.url, key).toBe(remark.get(key)?.url)
      expect(lezer.get(key)?.title, key).toBe(remark.get(key)?.title)
    }
    // 抽查真实值：不只是「两边一样」，也要是解码后的值。
    expect(remark.get('A*B')?.url).toBe('https://esc.example')
    expect(remark.get('A*B')?.title).toBe('T "q"')
    expect(remark.get('A&B')?.url).toBe('https://ent.example')
    expect(remark.get('A&B')?.title).toBe('T & q')
  })

  test('key 集合与 url/title 两条路线一致（位置只要求同坐标系）', () => {
    const md = [
      '[Foo   Bar]: https://one "T"',
      '[dup]: https://first',
      '[dup]: https://second',
      '> [quoted]: https://quote',
      '',
      'use [Foo Bar] and [dup] and [quoted]',
      '',
    ].join('\n')
    const lezer = lezerLinks(md).references
    const remark = remarkLinks(md)
    expect([...lezer.keys()].sort()).toEqual([...remark.keys()].sort())
    for (const key of remark.keys()) {
      expect(lezer.get(key)?.url, key).toBe(remark.get(key)?.url)
      expect(lezer.get(key)?.title, key).toBe(remark.get(key)?.title)
    }
  })

  test('`<>` 目标与多行 title：lezer 侧的 url/title 与 remark 同形', () => {
    const md = '[a]: <>\n[b]: https://x\n  "T"\n'
    const lezer = lezerLinks(md).references
    expect(lezer.get('A')?.url).toBe('')
    expect(lezer.get('B')?.url).toBe('https://x')
    expect(lezer.get('B')?.title).toBe('T')
    expect(lezer.get('B')?.to).toBe(md.indexOf('\n', md.indexOf('"T"')))
  })

  test('引用出现在表格单元格里也能查表（索引是文档级，不按容器）', () => {
    const md = '[a]: https://x\n\n| col |\n| --- |\n| [a] |\n'
    const { links, tree } = scanDocument(md)
    expect(links.references.has('A')).toBe(true)
    // 树里确实有表格单元格中的 Link（lezer 不校验定义，所以解析结果要靠索引判定）。
    const refs: string[] = []
    tree.iterate({
      enter: (ref) => {
        if (ref.name === 'LinkLabel') refs.push(md.slice(ref.from + 1, ref.to - 1))
        if (ref.name === 'Link' && !ref.node.firstChild?.name?.startsWith('LinkLabel')) {
          // shortcut 形式没有 LinkLabel，标签取两个 LinkMark 之间的文本。
          const marks = []
          for (let child = ref.node.firstChild; child; child = child.nextSibling) {
            if (child.name === 'LinkMark') marks.push(child)
          }
          if (marks[1]) refs.push(md.slice(marks[0].to, marks[1].from))
        }
      },
    })
    expect(refs).toContain('a')
  })

  test('脚注定义不进链接索引（M0-26）：`[^a]: https://x` 归 footnotes，不归 links', () => {
    // lezer 把 `[^a]: https://x` 解析成 LinkReference；不摘出去的话同一行会同时命中
    // M0-21 的「定义行隐藏」和 M0-26 的「上标 marker」。
    const md = '[^a]: https://x\n\ntext[^a]\n'
    const { links, footnotes } = scanDocument(md)
    expect(links.definitions.length).toBe(0)
    expect(links.references.size).toBe(0)
    expect(footnotes.defs.size).toBe(1)
    // 脚注 label 不带 `^`（remark 的 identifier 与文本扫描都在 `[^` 之后取），
    // 与链接索引的 `^A` 是两套 key —— 两套索引各自归一化，不互相查表。
    expect([...footnotes.defs.keys()]).toEqual(['A'])
    expect(footnotes.refs.map((ref) => ref.index)).toEqual([1])
  })
})

describe('LinkIndex.signature（M0-30：投影缓存的内容键）', () => {
  test('签名随解析一次算出：同内容重解析签名相同，内容变了签名变', () => {
    const defs = '[a]: https://a.example\n[ref]: https://e.com "t"\n\ntext\n'
    const s1 = scanDocument(defs).links.signature
    // memo 命中与重解析（换文档再换回，绕开 scanDocument 的单条 memo）都拿到同一签名。
    expect(scanDocument(defs).links.signature).toBe(s1)
    scanDocument('其它文档')
    expect(scanDocument(defs).links.signature).toBe(s1)
    // 内容键：改一个 url，签名必须变（否则投影缓存拿旧 url 渲染）。
    const s2 = scanDocument(defs.replace('https://a.example', 'https://b.example')).links.signature
    expect(s2).not.toBe(s1)
    // 与 markdown-core 的签名函数一致：同一份索引内容，两条路线一个键。
    expect(s1).toBe(linkReferenceSignature(buildLinkReferences(parseDocument(defs).ast)))
  })

  test('无定义文档：签名是空串', () => {
    expect(scanDocument('没有定义的一行\n').links.signature).toBe('')
  })
})

describe('M1-2 门禁：生产解析器必须识别 GFM 表格', () => {
  // 票面陷阱①：@lezer/markdown 1.8.1 的 `configure({ extensions: GFM })` **静默失效**
  // （解析出 Paragraph、不报错）。scan.ts 的生产入口必须保持 `configure(GFM)` 直传
  // 数组——谁改配置写法都可能静默失去表格且全绿，这条门禁让失效当场变红。
  test('parseMarkdownTree 对最小 GFM 表格产出 Table 节点（而非 Paragraph）', () => {
    const tree = parseMarkdownTree('| a | b |\n| --- | --- |')
    expect(tree.topNode.firstChild?.name).toBe('Table')
    const names = new Set<string>()
    tree.iterate({ enter: (node) => void names.add(node.name) })
    expect(names.has('TableDelimiter')).toBe(true)
    expect(names.has('TableCell')).toBe(true)
  })

  test('scanBlocks 把它定性为 table 块（菜单命中与装饰的下游真值）', () => {
    const md = '| a | b |\n| --- | --- |\n| 1 | 2 |'
    expect(lezerBlocks(md).map((b) => b.kind)).toEqual(['table'])
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
  })
})

describe('M1-28：无空行相邻 math 块拆成多个 mathBlock（scan 改判层，A 案）', () => {
  // 病灶（探针钉死 2026-11-15）：lezer 无 math 语法，无空行相邻的两个 `$$` 块是
  // 一个 Paragraph [0,19)；isMathBlockSource 只查首行开栏＋末行闭栏（markdown-core
  // math.ts:35-42），拼接段全过 → 整段收编一个 mathBlock → widget 源码含内嵌
  // `$$` → KaTeX 红。remark 侧本就拆两块（remark 读数 mathBlock@0-9#0 +
  // mathBlock@10-19#0，临时探针实测后已删）。修法 = scan 三处改判点按 remark
  // 口径拆分（A 案）；本组红测钉行为面，删壳判据 = expected to fail, but passed。
  test('相邻两对围栏（无空行）：拆两个 mathBlock，偏移与 remark 逐位一致（M1-28）', () => {
    const md = '$$\na^2\n$$\n$$\nb^2\n$$'
    expect(shape(lezerBlocks(md))).toEqual(shape(remarkBlocks(md)))
    const lezer = lezerBlocks(md)
    expect(lezer.map((b) => b.kind)).toEqual(['mathBlock', 'mathBlock'])
    expect(lezer[0]).toMatchObject({ from: 0, to: 9 })
    expect(lezer[1]).toMatchObject({ from: 10, to: 19 })
  })

  test('相邻两块的 tex 干净：各块 mathBlockTex 恰为围栏内文本、无内嵌 $$（M1-28）', () => {
    const md = '$$\na^2\n$$\n$$\nb^2\n$$'
    const blocks = lezerBlocks(md).filter((b) => b.kind === 'mathBlock')
    expect(blocks).toHaveLength(2)
    const texes = blocks.map((b) => mathBlockTex(md.slice(b.from, b.to)))
    expect(texes).toEqual(['a^2', 'b^2'])
    for (const tex of texes) expect(tex).not.toContain('$$')
  })
})
