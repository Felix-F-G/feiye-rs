import { describe, expect, test } from 'vitest'
import {
  buildDecorations,
  type BuildDecorationsInput,
  type DecorationSpec,
} from './decorations'
import { fakeRegistry } from './decorations.corpora'
import { parseDocument, parseMarkdownTree, type SyntaxTree } from './scan'

/**
 * M1-9（ADR-0010）editor-core 侧：Lezer 树形状（scan 层）与编辑态装饰
 * （`cm-md-highlight`，Chief 盯的「编辑态能看到高亮」验收点）。
 * 语义点与 markdown-core 侧 highlight.test.ts 的片对应，两态同源在这里收口。
 */

interface Found {
  from: number
  to: number
}

function collect(tree: SyntaxTree, name: string): Found[] {
  const out: Found[] = []
  tree.iterate({
    enter(node) {
      if (node.name === name) out.push({ from: node.from, to: node.to })
    },
  })
  return out
}

/** 裸文档 → 装饰输入（光标钉在 `at`），构造与 decorations.inline.test.ts 同款。 */
function rawInput(doc: string, at: number): BuildDecorationsInput {
  const parsed = parseDocument(doc)
  return {
    doc,
    blocks: parsed.blocks,
    selection: [{ anchor: at, head: at }],
    widgets: fakeRegistry([]),
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  }
}

function marksOf(input: BuildDecorationsInput, className: string): DecorationSpec[] {
  return buildDecorations(input).filter(
    (s): s is Extract<DecorationSpec, { type: 'mark' }> =>
      s.type === 'mark' && s.className === className,
  )
}

function hidesWithin(input: BuildDecorationsInput, from: number, to: number): DecorationSpec[] {
  return buildDecorations(input).filter(
    (s): s is Extract<DecorationSpec, { type: 'hide' }> =>
      s.type === 'hide' && s.from >= from && s.to <= to,
  )
}

describe('highlight：Lezer 树形状（scan 层，与 remark 侧同源）', () => {
  test('==x== → Highlight(0..5) + 两个 HighlightMark', () => {
    const tree = parseMarkdownTree('==x==\n')
    expect(collect(tree, 'Highlight')).toEqual([{ from: 0, to: 5 }])
    expect(collect(tree, 'HighlightMark').map((m) => [m.from, m.to])).toEqual([
      [0, 2],
      [3, 5],
    ])
  })

  test('==== 四连不成节点（remark 片3 同源）', () => {
    expect(collect(parseMarkdownTree('====\n'), 'Highlight')).toEqual([])
  })

  test('三连不作起点：===x== 无节点；\\===x== 从转义后的真 run 头开配对（Highlight 2..7）', () => {
    expect(collect(parseMarkdownTree('===x==\n'), 'Highlight')).toEqual([])
    const tree = parseMarkdownTree('\\===x==\n')
    expect(collect(tree, 'Highlight')).toEqual([{ from: 2, to: 7 }])
    expect(collect(tree, 'Escape')).toEqual([{ from: 0, to: 2 }])
  })

  test('行内代码内不产节点（remark 片5 同源）', () => {
    const tree = parseMarkdownTree('`==x==`\n')
    expect(collect(tree, 'Highlight')).toEqual([])
    expect(collect(tree, 'InlineCode')).toHaveLength(1)
  })

  test('围栏代码块内不产节点（remark 片6 同源；围栏不走行内解析，钉死防重构）', () => {
    const tree = parseMarkdownTree('```\n==x==\n```\n')
    expect(collect(tree, 'Highlight')).toEqual([])
    expect(collect(tree, 'FencedCode')).toHaveLength(1)
  })

  test('表格单元格内同形（ADR 裁定 2 编辑态）', () => {
    const doc = '| a | b |\n| --- | --- |\n| ==x== | y |\n'
    const tree = parseMarkdownTree(doc)
    const hl = collect(tree, 'Highlight')
    expect(hl).toHaveLength(1)
    expect(doc.slice(hl[0]!.from, hl[0]!.to)).toBe('==x==')
    const cells = collect(tree, 'TableCell')
    expect(cells.some((c) => c.from <= hl[0]!.from && hl[0]!.to <= c.to)).toBe(true)
  })

  test('跨行 soft break 内仍成节点（remark 片8 同源）', () => {
    expect(collect(parseMarkdownTree('==x\ny==\n'), 'Highlight')).toEqual([{ from: 0, to: 7 }])
  })
})

describe('highlight：编辑态装饰（cm-md-highlight）', () => {
  const doc = 'a ==x== b\n\ntail\n'

  test('非活动行：两处 == 隐藏 + 整段 cm-md-highlight mark', () => {
    const input = rawInput(doc, doc.length)
    const marks = marksOf(input, 'cm-md-highlight')
    expect(marks.map((s) => [s.from, s.to])).toEqual([[2, 7]])
    expect(hidesWithin(input, 2, 7).map((s) => [s.from, s.to])).toEqual([
      [2, 4],
      [5, 7],
    ])
  })

  test('活动行：源码可见，行内 spec 整体不落（strike 同机制：段落活动态零装饰，探针实证）', () => {
    const input = rawInput(doc, 2)
    const inlineSpecs = buildDecorations(input).filter(
      (s) => (s.type === 'hide' || s.type === 'mark') && s.to <= 9,
    )
    expect(inlineSpecs).toEqual([])
  })

  test('表格 cell 编辑态（光标在表内）出 mark、hide 活动态不上（ADR 裁定 2；表外走 widget 路径无行内 spec）', () => {
    const cellDoc = '| ==x== | b |\n| --- | --- |\n| 1 | 2 |\n'
    const input = rawInput(cellDoc, 2)
    const marks = marksOf(input, 'cm-md-highlight')
    expect(marks.map((s) => cellDoc.slice(s.from, s.to))).toEqual(['==x=='])
  })

  test('行内代码内不装饰：cm-md-highlight 零出，code mark 照常', () => {
    const codeDoc = 'x `==y==` z\n\ntail\n'
    const input = rawInput(codeDoc, codeDoc.length)
    expect(marksOf(input, 'cm-md-highlight')).toEqual([])
    expect(
      buildDecorations(input).some(
        (s) => s.type === 'mark' && s.className === 'cm-md-code-inline',
      ),
    ).toBe(true)
  })
})
