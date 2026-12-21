/**
 * M1-287 用户面（编辑器侧）：`^上标^`／`~下标~` 的编辑期装饰。
 *
 * 判据对账（票 `docs/tickets/m1-287-superscript-subscript-syntax.md` 验收表）：
 * - S4：非当前行隐藏定界符 ＋ 位移类 `cm-md-sup`／`cm-md-sub`；标题行／表格格／列表项内同形；
 * - S3 正对照：`~~划掉~~` 仍是删除线，本扩展不让路；
 * - 解析顺序（S1）：转义 `\^`／`\~`、脚注引用 `[^1]`、`$…$` 行内公式内的定界符都不装饰。
 *
 * 装饰口径与 `.cm-md-highlight`（M1-9）同一套：非活动块出 hides＋marks，活动块源码可见
 * （ADR-0002 当前行展开）；活动表格只出 marks、零 hide（M0-35 修订十九）。
 * 树形状本身（节点区间、配对顺序）由 `supersub.test.ts` 钉，这里只管上屏。
 */
import { describe, expect, test } from 'vitest'
import {
  buildDecorations,
  type BuildDecorationsInput,
  type DecorationSpec,
} from './decorations'
import { fakeRegistry } from './decorations.corpora'
import { parseDocument } from './scan'

/** 裸文档 → 装饰输入（光标钉在 `at`），与 highlight.test.ts 同款。 */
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

function markSlices(input: BuildDecorationsInput, className: string): string[] {
  return marksOf(input, className).map((s) => input.doc.slice(s.from, s.to))
}

/** 上屏后肉眼可见的文本：`hide` 是零宽 replace，其区间整段不显示（样式 mark 不改文字）。 */
function visibleText(input: BuildDecorationsInput): string {
  const hidden = buildDecorations(input)
    .filter((s): s is Extract<DecorationSpec, { type: 'hide' }> => s.type === 'hide')
    .sort((left, right) => left.from - right.from)
  let out = ''
  let cursor = 0
  for (const span of hidden) {
    if (span.from > cursor) out += input.doc.slice(cursor, span.from)
    cursor = Math.max(cursor, span.to)
  }
  return out + input.doc.slice(cursor)
}

function hidesWithin(input: BuildDecorationsInput, from: number, to: number): DecorationSpec[] {
  return buildDecorations(input).filter(
    (s): s is Extract<DecorationSpec, { type: 'hide' }> =>
      s.type === 'hide' && s.from >= from && s.to <= to,
  )
}

describe('m1-287 装饰：定界符隐藏 ＋ 位移类名（S4）', () => {
  const doc = 'a ^x^ b\n\ntail\n'

  test('上标：两枚 `^` 各一条 hide，`cm-md-sup` 盖整段 `^x^`', () => {
    const input = rawInput(doc, doc.length)
    expect(markSlices(input, 'cm-md-sup')).toEqual(['^x^'])
    expect(marksOf(input, 'cm-md-sup').map((s) => [s.from, s.to])).toEqual([[2, 5]])
    expect(hidesWithin(input, 2, 5).map((s) => [s.from, s.to])).toEqual([
      [2, 3],
      [4, 5],
    ])
  })

  test('下标：`~x~` 同形，`cm-md-sub` 走同一套 hide', () => {
    const subDoc = 'x ~y~ z\n\ntail\n'
    const input = rawInput(subDoc, subDoc.length)
    expect(marksOf(input, 'cm-md-sub').map((s) => [s.from, s.to])).toEqual([[2, 5]])
    expect(hidesWithin(input, 2, 5).map((s) => [s.from, s.to])).toEqual([
      [2, 3],
      [4, 5],
    ])
    // 上标类不上屏：两个类名各管各的，不许互相串。
    expect(marksOf(input, 'cm-md-sup')).toEqual([])
  })

  test('活动块：源码可见，hides 与 marks 整体不落（ADR-0002 当前行展开）', () => {
    const input = rawInput(doc, 3)
    const inline = buildDecorations(input).filter(
      (s) => (s.type === 'hide' || s.type === 'mark') && s.to <= 5,
    )
    expect(inline).toEqual([])
  })
})

describe('m1-287 装饰：解析顺序与让路（S1／S3）', () => {
  test('转义 `x\\^y\\^`：不成节点，零 sup mark（反斜杠照旧由 Escape 吞掉）', () => {
    const escaped = 'x\\^y\\^ z\n\ntail\n'
    const input = rawInput(escaped, escaped.length)
    expect(marksOf(input, 'cm-md-sup')).toEqual([])
    expect(
      buildDecorations(input).some((s) => s.type === 'hide' && escaped[s.from] === '\\'),
    ).toBe(true)
  })

  test('转义 `x\\~y\\~`：零 sub mark，上屏文本是 `x~y~ z`（反斜杠隐藏、波浪号可见）', () => {
    const escaped = 'x\\~y\\~ z\n\ntail\n'
    const input = rawInput(escaped, escaped.length)
    expect(marksOf(input, 'cm-md-sub')).toEqual([])
    expect(visibleText(input)).toBe('x~y~ z\n\ntail\n')
  })

  test('S3 正对照：`~~a~~b~~c~~` 两处删除线、零 sub mark', () => {
    const strike = '~~a~~b~~c~~\n\ntail\n'
    const input = rawInput(strike, strike.length)
    expect(marksOf(input, 'cm-md-strike').map((s) => input.doc.slice(s.from, s.to))).toEqual([
      '~~a~~',
      '~~c~~',
    ])
    expect(marksOf(input, 'cm-md-sub')).toEqual([])
  })

  test('脚注引用 `[^1]` 不当上标：只有后半 `x^2^` 出 sup', () => {
    const footnote = '[^1]x^2^\n\ntail\n'
    const input = rawInput(footnote, footnote.length)
    expect(markSlices(input, 'cm-md-sup')).toEqual(['^2^'])
    expect(marksOf(input, 'cm-md-sup').every((s) => s.from >= 4)).toBe(true)
  })

  test('`$a^b^c$` 行内公式内不开节点：零 sup mark', () => {
    const math = '$a^b^c$\n\ntail\n'
    const input = rawInput(math, math.length)
    expect(marksOf(input, 'cm-md-sup')).toEqual([])
  })
})

describe('m1-287 装饰：三个容器各一条（S4 容器判据）', () => {
  test('标题行：`## a^b^` 类名与 hide 照出', () => {
    const heading = '## a^b^\n\ntail\n'
    const input = rawInput(heading, heading.length)
    expect(marksOf(input, 'cm-md-sup').map((s) => [s.from, s.to])).toEqual([[4, 7]])
    expect(hidesWithin(input, 4, 7)).toHaveLength(2)
  })

  test('列表项：`- a^b^` 内容段落同形（行内扫描门走 paragraph 块）', () => {
    const list = '- a^b^\n\ntail\n'
    const input = rawInput(list, list.length)
    expect(marksOf(input, 'cm-md-sup').map((s) => [s.from, s.to])).toEqual([[3, 6]])
    expect(hidesWithin(input, 3, 6)).toHaveLength(2)
  })

  test('表格格内编辑态：只出 marks、零 hide（M0-35 活动表格口径）', () => {
    const table = '| ^x^ | b |\n| --- | --- |\n| 1 | 2 |\n'
    const input = rawInput(table, 2)
    expect(marksOf(input, 'cm-md-sup').map((s) => table.slice(s.from, s.to))).toEqual(['^x^'])
    expect(hidesWithin(input, 2, 5)).toEqual([])
  })

  test('表格非活动态：块内零行内 spec，渲染归表格 widget（与 highlight 同契约）', () => {
    const table = '| ^x^ | b |\n| --- | --- |\n| 1 | 2 |\n'
    const input = rawInput(table, table.length)
    expect(marksOf(input, 'cm-md-sup')).toEqual([])
  })
})

/**
 * m1-304 腿 b：删除线内嵌下标的上屏形态（A 案「内层优先」）。
 *
 * 树形状由 `supersub.test.ts` 的同名组钉；这里只钉「deletion 盖外层、sub 盖内层、定界符全隐」。
 * 解析层已出 `Subscript` 节点，装饰侧不需要新映射——`decorations.ts` 的 `SubscriptMark` 白名单
 * 与 `case 'SubscriptMark'` 在嵌套情况下照常生效。本组因此是**钉死正对照**，产品码零改动。
 */
describe('m1-304 腿 b 装饰：删除线内嵌下标', () => {
  const doc = '~~H~2~O~~\n\ntail\n'

  test('缺口本体：strike 盖整段、sub 盖 `~2~`，四枚定界符全 hide，上屏 `H2O`', () => {
    const input = rawInput(doc, doc.length)
    expect(marksOf(input, 'cm-md-strike').map((s) => [s.from, s.to])).toEqual([[0, 9]])
    expect(marksOf(input, 'cm-md-sub').map((s) => [s.from, s.to])).toEqual([[3, 6]])
    expect(hidesWithin(input, 0, 9).map((s) => [s.from, s.to])).toEqual([
      [0, 2],
      [3, 4],
      [5, 6],
      [7, 9],
    ])
    expect(visibleText(input)).toBe('H2O\n\ntail\n')
  })

  test('正对照 1 装饰：~~划掉~~ 只有 strike、零 sub', () => {
    const strike = '~~划掉~~\n\ntail\n'
    const input = rawInput(strike, strike.length)
    expect(marksOf(input, 'cm-md-strike').map((s) => [s.from, s.to])).toEqual([[0, 6]])
    expect(marksOf(input, 'cm-md-sub')).toEqual([])
    expect(visibleText(input)).toBe('划掉\n\ntail\n')
  })

  test('正对照 2 装饰：行首 ~~~x~~~ 走围栏代码样式，零 sub、零 strike', () => {
    const fenced = '~~~x~~~\n\ntail\n'
    const input = rawInput(fenced, fenced.length)
    expect(marksOf(input, 'cm-md-sub')).toEqual([])
    expect(marksOf(input, 'cm-md-strike')).toEqual([])
    expect(markSlices(input, 'cm-md-code-lang')).toEqual(['x~~~'])
  })

  test('正对照 3 装饰：x ~~~a~~~ y 不产 sub（行内不成围栏）', () => {
    const inline = 'x ~~~a~~~ y\n\ntail\n'
    const input = rawInput(inline, inline.length)
    expect(marksOf(input, 'cm-md-sub')).toEqual([])
    expect(hidesWithin(input, 0, 11).map((s) => [s.from, s.to])).toEqual([
      [3, 5],
      [7, 9],
    ])
  })
})
