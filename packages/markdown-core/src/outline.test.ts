import { describe, expect, it } from 'vitest'
import { parseDocument } from './parse'
import { buildOutline, headingIds, type OutlineNode } from './outline'
import type { Root } from 'mdast'

/** 便捷：Markdown → 大纲（走真实 remark 管线，不用手搓 AST）。 */
function outline(markdown: string): OutlineNode[] {
  return buildOutline(parseDocument(markdown).ast)
}

/** 树压平成 `level:id` 序列，便于断言层级与顺序。 */
function flatten(nodes: readonly OutlineNode[], depth = 0): string[] {
  return nodes.flatMap((n) => [`${depth}:${n.level}:${n.id}`, ...flatten(n.children, depth + 1)])
}

describe('buildOutline', () => {
  it('有 front matter 也照常：`title:` 不当标题，正文标题层级与 id 不变（M0-19）', () => {
    const markdown = '---\ntitle: x\ntags: [a, b]\n---\n\n# H1\n\n## H2\n'
    expect(flatten(outline(markdown))).toEqual(['0:1:h1', '1:2:h2'])
  })

  it('空文档返回空数组', () => {
    expect(outline('')).toEqual([])
    expect(outline('plain text\n\nno headings here\n')).toEqual([])
  })

  it('标题取文本、行号与位置（from/to 可直接 text.slice）', () => {
    const markdown = '# Title\n\nintro\n\n## Second\n'
    const [first] = outline(markdown)
    const second = first!.children[0]!

    expect(first).toMatchObject({ level: 1, text: 'Title', line: 1, from: 0, to: 7 })
    expect(markdown.slice(first!.from, first!.to)).toBe('# Title')

    expect(second).toMatchObject({ level: 2, text: 'Second', line: 5, from: 16, to: 25 })
    expect(markdown.slice(second.from, second.to)).toBe('## Second')
  })

  it('setext 标题覆盖标记行', () => {
    const markdown = 'Alpha\n=====\n'
    const [node] = outline(markdown)
    // mdast 的 end.offset 不含块后换行：11 = 'Alpha\n=====' 的长度
    expect(node).toMatchObject({ level: 1, text: 'Alpha', line: 1, from: 0, to: 11 })
    expect(markdown.slice(node!.from, node!.to)).toBe('Alpha\n=====')
  })

  it('嵌套：子标题挂到最近的高层级父节点下', () => {
    const tree = outline('# A\n\n## B\n\n### C\n\n## D\n\n# E\n')
    expect(flatten(tree)).toEqual(['0:1:a', '1:2:b', '2:3:c', '1:2:d', '0:1:e'])
  })

  it('跳级不补空节点：h2 后直接 h5 挂到 h2 下', () => {
    const tree = outline('## B\n\n##### E\n')
    expect(flatten(tree)).toEqual(['0:2:b', '1:5:e'])
    expect(tree[0]!.children[0]!.level).toBe(5)
  })

  it('文档以低级标题开头时不造伪根', () => {
    expect(flatten(outline('### C\n\n#### D\n'))).toEqual(['0:3:c', '1:4:d'])
  })

  it('重复标题 id 稳定唯一，重复构建结果一致', () => {
    const ast = parseDocument('# Same\n\n# Same\n\n# Same\n').ast
    const once = buildOutline(ast)
    expect(once.map((n) => n.id)).toEqual(['same', 'same-1', 'same-2'])
    expect(buildOutline(ast)).toEqual(once)
    // 换大小写仍然撞同一 base，序号继续累加
    expect(outline('# Same\n\n# SAME\n').map((n) => n.id)).toEqual(['same', 'same-1'])
  })

  it('空标题不进大纲树，但仍占 id（导出侧要给它锚点）', () => {
    const markdown = '#\n\n##   \n\n# section\n'
    const doc = parseDocument(markdown)
    const tree = buildOutline(doc.ast)

    expect(tree.map((n) => n.text)).toEqual(['section'])
    // 两个空标题先吃掉 `section` / `section-1`，正文标题只能是 `section-2`
    expect(tree[0]!.id).toBe('section-2')
    expect([...headingIds(doc.ast).values()]).toEqual(['section', 'section-1', 'section-2'])
  })

  it('行内代码 / 强调 / 链接取纯文本，公式取 TeX，图片取 alt', () => {
    const markdown = [
      '# `code` *em* **strong** [link](https://a.b) ![alt text](x.png)',
      '',
      '## 公式 $x+1$ 与 $$y$$',
      '',
    ].join('\n')
    const [head] = outline(markdown)
    expect(head!.text).toBe('code em strong link alt text')

    // h2 挂在 h1 下，不是平铺
    expect(head!.children[0]!.text).toBe('公式 x+1 与 y')
  })

  it('行内 html 去标签留文本，注释不产出文本', () => {
    expect(outline('# a <b>bold</b> c\n')[0]!.text).toBe('a bold c')
    expect(outline('# a <!-- hidden --> b\n')[0]!.text).toBe('a b')
  })

  it('代码块里的 # 不算标题', () => {
    const markdown = ['```md', '# not a heading', '```', '', '# real', ''].join('\n')
    expect(outline(markdown).map((n) => n.text)).toEqual(['real'])
  })

  it('中文与标点按 GitHub 风格 slug，中文保留', () => {
    expect(outline('# 中文 标题！\n')[0]!.id).toBe('中文-标题')
    expect(outline('# A/B: C?\n')[0]!.id).toBe('ab-c')
  })

  it('10k 行文档全量重建在宽松上限内（本机基准 < 100ms）', () => {
    const lines: string[] = []
    for (let i = 0; i < 1_000; i += 1) {
      lines.push(
        `## 第 ${i} 节`,
        '',
        '正文一行。',
        '更多正文。',
        '',
        '```js',
        'const x = 1',
        '```',
        '',
        '',
      )
    }
    const markdown = lines.join('\n')
    const ast = parseDocument(markdown).ast
    const started = performance.now()
    const tree = buildOutline(ast)
    const elapsed = performance.now() - started

    expect(tree).toHaveLength(1_000)
    expect(elapsed).toBeLessThan(100)
  })
})

describe('headingIds', () => {
  it('每个 heading 一个 id，含空标题与纯标点标题，长度 == heading 数', () => {
    const markdown = ['# A', '', '# ???', '', '#', '', '# !!!', '', '# B', ''].join('\n')
    const doc = parseDocument(markdown)
    const ids = headingIds(doc.ast)

    expect([...ids.values()]).toEqual(['a', 'section', 'section-1', 'section-2', 'b'])
    expect(ids.size).toBe(5)
    expect([...ids.keys()]).toEqual(
      doc.blocks.filter((b) => b.kind === 'heading').map((b) => b.from),
    )
  })

  it('空标题占位后，后续同名标题的序号与导出侧一致（不错位）', () => {
    const ast = parseDocument('#\n\n# section\n').ast
    // 旧实现跳空标题不消耗 slugger，会让第二个变成 `section` 并与导出撞车
    expect([...headingIds(ast).values()]).toEqual(['section', 'section-1'])
    expect(buildOutline(ast).map((n) => n.id)).toEqual(['section-1'])
  })

  it('大纲节点的 id 与按 from 查表的结果一一对应', () => {
    const markdown = ['# A', '', '## B', '', '# ???', '', '# C', ''].join('\n')
    const ast = parseDocument(markdown).ast
    const ids = headingIds(ast)

    const walk = (nodes: readonly OutlineNode[]): void => {
      for (const node of nodes) {
        expect(node.id).toBe(ids.get(node.from))
        walk(node.children)
      }
    }
    walk(buildOutline(ast))
  })

  it('CRLF 文档的 from 仍是 UTF-16 offset，id 序列不受换行影响', () => {
    const doc = parseDocument('# A\r\n\r\n# A\r\n')
    expect([...headingIds(doc.ast).values()]).toEqual(['a', 'a-1'])
  })

  it('没有 position 的 AST 直接抛错，不静默兜底到 0（否则 Map key 相撞）', () => {
    const ast: Root = {
      type: 'root',
      children: [
        { type: 'heading', depth: 1, children: [{ type: 'text', value: 'A' }] },
        { type: 'heading', depth: 1, children: [{ type: 'text', value: 'B' }] },
      ],
    }
    expect(() => headingIds(ast)).toThrow(/position/)
    expect(() => buildOutline(ast)).toThrow(/position/)
  })
})
