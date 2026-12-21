/**
 * M1-230 第 2a 步：IncrementalParse.topSpans（顶层子树区间缓存）。
 *
 * 契约：topSpans ＝ 本帧语法树顶层子树的 {from,to,name} 序列，front matter 块
 * 与对位循环同款规则跳过（`child.to <= fmNew.to`）。冷路（buildParsed，经
 * parseDocumentIncremental(null, doc) 与 parseDocument 两个口）与增量路
 * （buildParsedIncremental）都必须填；测试侧用独立遍历对拍，不 import 生产 helper。
 */
import { describe, expect, test } from 'vitest'
import { ChangeSet, Text } from '@codemirror/state'
import { type ChangedRange } from '@lezer/common'
import { parseDocument, parseDocumentIncremental, type SyntaxTree } from './scan'

interface TopSpan {
  from: number
  to: number
  name: string
}

/** 现场逐节点遍历（测试侧独立实现）：顶层子树逐个走，止于 fmEnd 的子树跳过。 */
const walkTop = (tree: SyntaxTree, fmEnd: number): TopSpan[] => {
  const spans: TopSpan[] = []
  for (let child = tree.topNode.firstChild; child; child = child.nextSibling) {
    if (child.to <= fmEnd) continue
    spans.push({ from: child.from, to: child.to, name: child.name })
  }
  return spans
}

const rangesOf = (changes: ChangeSet): ChangedRange[] => {
  const out: ChangedRange[] = []
  changes.iterChanges((fromA, toA, fromB, toB) => out.push({ fromA, toA, fromB, toB }))
  return out
}

/** `ChangeSet.apply` 只吃 CM6 `Text`；按行重建再转回字符串。 */
const applyToString = (doc: string, changes: ChangeSet): string =>
  changes.apply(Text.of(doc.split('\n'))).toString()

describe('IncrementalParse.topSpans', () => {
  test('单段落冷路：与现场遍历逐项相等（name/from/to 全比）', () => {
    const state = parseDocumentIncremental(null, 'Hello\n')
    expect(state.topSpans).toEqual(walkTop(state.tree, -1))
    expect(state.topSpans).toEqual([{ from: 0, to: 5, name: 'Paragraph' }])
  })

  test('空行分段：两段各自一棵，from/to 逐项可辨', () => {
    const state = parseDocumentIncremental(null, 'Alpha\n\nBeta\n')
    expect(state.topSpans).toEqual(walkTop(state.tree, -1))
    expect(state.topSpans.map((s) => s.name)).toEqual(['Paragraph', 'Paragraph'])
    expect(state.topSpans[0]!).toEqual({ from: 0, to: 5, name: 'Paragraph' })
    expect(state.topSpans[1]!.from).toBe(7)
  })

  test('front matter：FM 子树按对位循环同款规则跳过', () => {
    const doc = '---\ntitle: x\n---\n\nPara\n'
    const state = parseDocumentIncremental(null, doc)
    // FM 区止于第二个 --- 行（下标 0..16，含行尾换行至 17）；跳过后只剩 Para。
    expect(state.topSpans).toEqual(walkTop(state.tree, 17))
    expect(state.topSpans).toEqual([{ from: 18, to: 22, name: 'Paragraph' }])
  })

  test('围栏代码块：FencedCode 与后续段落各一棵', () => {
    const state = parseDocumentIncremental(null, '```js\nconst a = 1\n```\n\nAfter\n')
    expect(state.topSpans).toEqual(walkTop(state.tree, -1))
    expect(state.topSpans.map((s) => s.name)).toEqual(['FencedCode', 'Paragraph'])
  })

  test('parseDocument 冷路口同样带 topSpans', () => {
    expect(parseDocument('Solo\n').topSpans).toEqual([{ from: 0, to: 4, name: 'Paragraph' }])
  })

  test('文首/文尾编辑（增量路）：与冷路逐项相等', () => {
    const doc = 'Alpha\n\nBeta\n'
    // 文首插入：三段。
    const head = ChangeSet.of({ from: 0, insert: 'Head\n\n' }, doc.length)
    const headDoc = applyToString(doc, head)
    const next0 = parseDocumentIncremental(
      parseDocumentIncremental(null, doc),
      headDoc,
      rangesOf(head),
    )
    expect(next0.topSpans).toEqual(walkTop(next0.tree, -1))
    expect(next0.topSpans).toEqual(parseDocument(headDoc).topSpans)
    expect(next0.topSpans.map((s) => s.name)).toEqual(['Paragraph', 'Paragraph', 'Paragraph'])
    // 文尾追加：三段，尾段从 'Tail' 起笔。
    const tail = ChangeSet.of({ from: doc.length, insert: '\n\nTail' }, doc.length)
    const tailDoc = applyToString(doc, tail)
    const next1 = parseDocumentIncremental(
      parseDocumentIncremental(null, doc),
      tailDoc,
      rangesOf(tail),
    )
    expect(next1.topSpans).toEqual(walkTop(next1.tree, -1))
    expect(next1.topSpans).toEqual(parseDocument(tailDoc).topSpans)
    expect(next1.topSpans.map((s) => s.name)).toEqual(['Paragraph', 'Paragraph', 'Paragraph'])
    expect(next1.topSpans[2]!.from).toBe(tailDoc.indexOf('Tail'))
  })

  test('FM 不变＋正文中部插字（增量路 2b-1）：topSpans 与全量重析逐项相等', () => {
    const doc = '---\ntitle: x\n---\n\nAlpha para\n\nBeta para\n\nGamma para\n'
    const prev = parseDocumentIncremental(null, doc)
    // 正文第二段段首插字：FM 子树不动、fmEnd 不变，正文各棵区间平移。
    const cs = ChangeSet.of({ from: doc.indexOf('Beta para'), insert: 'BETA ' }, doc.length)
    const nextDoc = applyToString(doc, cs)
    const next = parseDocumentIncremental(prev, nextDoc, rangesOf(cs))
    // 增量路确已走通、未静默回退全量：FM 块原对象复用（全量路必重建新对象）。
    expect(next.blocks[0]).toBe(prev.blocks[0])
    // FM 止于第二个 --- 行尾（下标 0..17，同上文首例）；正文各棵照现场遍历对拍。
    expect(next.topSpans).toEqual(walkTop(next.tree, 17))
    // 核心：增量路对位循环收集的 topSpans ＝ 全量重析 topSpans，逐项相等。
    expect(next.topSpans).toEqual(parseDocument(nextDoc).topSpans)
  })
})
