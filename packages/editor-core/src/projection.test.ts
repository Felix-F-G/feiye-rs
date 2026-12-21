import { describe, expect, test } from 'vitest'
import {
  buildLinkReferences,
  linkReferenceSignature,
  parseDocument,
} from '@md-studio/markdown-core'
import { projectWidgetNode } from './projection'

describe('projectWidgetNode：真 mdast 节点（M0-1，无手搓正则）', () => {
  test('image：url/alt/title 全部来自 remark 解析', () => {
    const node = projectWidgetNode('image', '![图 *注*](assets/a.png "标题")', {})
    expect(node).toMatchObject({
      type: 'image',
      url: 'assets/a.png',
      alt: '图 注',
      title: '标题',
    })
  })

  test('image：尖括号 URL 与查询串原样保留', () => {
    const node = projectWidgetNode('image', '![a](<a b.png?x=1&y=2>)', {})
    expect(node).toMatchObject({ type: 'image', url: 'a b.png?x=1&y=2' })
  })

  test('table：表头/单元格文本与对齐来自 remark', () => {
    const node = projectWidgetNode('table', '| L | C | R |\n|:--|:-:|--:|\n| 1 | `2` | *3* |\n', {})
    expect(node.type).toBe('table')
    if (node.type !== 'table') throw new Error('type')
    expect(node.align).toEqual(['left', 'center', 'right'])
    expect(node.children).toHaveLength(2)
    const cellText = (cell: { children: readonly { type: string; value?: string }[] }): string =>
      cell.children[0]?.type === 'text' ? (cell.children[0].value ?? '') : ''
    expect(node.children[0]?.children.map(cellText)).toEqual(['L', 'C', 'R'])
    expect(node.children[1]?.children[1]?.children[0]).toMatchObject({
      type: 'inlineCode',
      value: '2',
    })
  })

  test('math-inline：value 去掉两侧 `$`，与 remark 的 padding 规则一致', () => {
    expect(projectWidgetNode('math-inline', '$ x $', {})).toMatchObject({
      type: 'inlineMath',
      value: 'x',
    })
    expect(projectWidgetNode('math-inline', '$$a$$', {})).toMatchObject({
      type: 'inlineMath',
      value: 'a',
    })
  })

  test('math-block：value 与 remark 的 math.value 一致（多行/缩进保留）', () => {
    expect(projectWidgetNode('math-block', '$$\n  \\frac{1}{2}\n$$', {})).toMatchObject({
      type: 'math',
      value: '  \\frac{1}{2}',
    })
    expect(projectWidgetNode('math-block', '$$\r\na\r\n$$', {})).toMatchObject({ value: 'a' })
  })

  test('mermaid：取围栏代码块的真 code 节点，lang 是 mermaid', () => {
    expect(projectWidgetNode('mermaid', '```mermaid\nflowchart LR\n```', {})).toMatchObject({
      type: 'code',
      lang: 'mermaid',
      value: 'flowchart LR',
    })
  })

  test('html：取真 html 节点', () => {
    expect(projectWidgetNode('html', '<div class="x">hi</div>', {})).toMatchObject({
      type: 'html',
      value: '<div class="x">hi</div>',
    })
  })

  // M0-23 补丁：块级 HTML 片段走的是 `parseFragment`，块范围必须与 `parseDocument`
  // 同一口径（空行不结束未闭合块）。投影层若只取第一个 html 节点，块内内容会整段丢失。
  test('html：details 内空行不丢内容，两段都在同一 widget 节点里', () => {
    const source = '<details>\n<summary>点我展开</summary>\n\n折叠段落一。\n\n折叠段落二。\n</details>'
    const node = projectWidgetNode('html', source, {}) as { type: string; value: string }
    expect(node.type).toBe('html')
    expect(node.value).toContain('折叠段落一。')
    expect(node.value).toContain('折叠段落二。')
    expect(node.value).toContain('</details>')
  })

  test('html：div 内空行不丢内容，两段都在同一 widget 节点里', () => {
    const source = '<div class="callout">\n\n段落一\n\n段落二\n</div>'
    const node = projectWidgetNode('html', source, {}) as { type: string; value: string }
    expect(node.type).toBe('html')
    expect(node.value).toContain('段落一')
    expect(node.value).toContain('段落二')
    expect(node.value).toContain('</div>')
  })

  test('解析失败/片段没有目标节点：兜底节点字段齐全、类型合法，不抛', () => {
    expect(projectWidgetNode('table', '不是表格', {})).toMatchObject({
      type: 'table',
      align: [],
      children: [],
    })
    expect(projectWidgetNode('html', '<!-- 只有注释 -->', {})).toMatchObject({ type: 'html' })
    expect(projectWidgetNode('image', '无图片', {})).toMatchObject({
      type: 'image',
      url: '',
      alt: '无图片',
    })
  })

  test('缓存按 kind + source：同一片段返回同一对象，source 变了重新解析', () => {
    const a = projectWidgetNode('image', '![x](a.png)', {})
    const b = projectWidgetNode('image', '![x](a.png)', {})
    expect(a).toBe(b)
    expect(projectWidgetNode('image', '![x](b.png)', {})).not.toBe(a)
  })
})

describe('projectWidgetNode：带定义解析（M0-30，widget 投影的引用式链接）', () => {
  const TABLE = '| [a] | [a][ref] | [ref][] | [nope] |\n| --- | --- | --- | --- |\n| x | y | z | w |'
  const DEFS = '[a]: https://a.example\n[ref]: https://e.com "t"'

  type WalkNode = { type: string; children?: readonly WalkNode[]; url?: string }
  const linksIn = (node: WalkNode): string[] => {
    const out: string[] = []
    if (node.type === 'link') out.push(node.url ?? '')
    for (const child of node.children ?? []) out.push(...linksIn(child))
    return out
  }

  const defsOf = (defs: string) => {
    const references = buildLinkReferences(parseDocument(defs).ast)
    return { links: { references, signature: linkReferenceSignature(references) } }
  }

  test('带定义：表格三格引用式语法都解析成 link，url/title 来自定义；未定义 [nope] 保持字面', () => {
    const node = projectWidgetNode('table', TABLE, {}, defsOf(DEFS)) as unknown as WalkNode
    expect(node.type).toBe('table')
    expect(linksIn(node)).toEqual([
      'https://a.example',
      'https://e.com',
      'https://e.com',
    ])
    // 验收 2：未定义引用不吞字——第四格仍是文本 `[nope]`，不产 link。
    const cells = (node.children ?? []).flatMap((row) => row.children ?? [])
    const texts = cells
      .flatMap((cell) => cell.children ?? [])
      .filter((c) => c.type === 'text')
      .map((c) => (c as unknown as { value?: string }).value ?? '')
    expect(texts).toContain('[nope]')
  })

  test('缓存键含定义内容：同 source 不同定义不串缓存', () => {
    const n1 = projectWidgetNode('table', TABLE, {}, defsOf(DEFS)) as WalkNode
    const n2 = projectWidgetNode(
      'table',
      TABLE,
      {},
      defsOf('[a]: https://other.example\n[ref]: https://e.com'),
    ) as WalkNode
    expect(n1).not.toBe(n2)
    expect(linksIn(n2)).toContain('https://other.example')
    expect(linksIn(n2)).not.toContain('https://a.example')
  })

  test('同定义内容、不同对象：签名相同 → 命中同一缓存条目', () => {
    const n1 = projectWidgetNode('table', TABLE, {}, defsOf(DEFS))
    const n1again = projectWidgetNode('table', TABLE, {}, defsOf(DEFS))
    expect(n1again).toBe(n1)
  })

  test('缺省 links：签名空串走旧键，行为与不带定义一致', () => {
    const n0 = projectWidgetNode('table', TABLE, {})
    expect(projectWidgetNode('table', TABLE, {})).toBe(n0)
    // 不带定义的解析不产 link（micromark 对无定义引用降级 text），与 M0-30 之前一致。
    expect(linksIn(n0 as WalkNode)).toEqual([])
  })

  test('M0-39 守门：无脚注文档 defs 段空串 → 缓存键与未激活等值，不产生新条目', () => {
    const n1 = projectWidgetNode('table', TABLE, {}, defsOf(DEFS))
    const n2 = projectWidgetNode('table', TABLE, {}, {
      ...defsOf(DEFS),
      footnotes: { defsText: '', numbers: new Map(), signature: '' },
    })
    expect(n2).toBe(n1)
  })
})
