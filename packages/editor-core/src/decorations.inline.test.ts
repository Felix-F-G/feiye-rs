import { describe, expect, test } from 'vitest'
import {
  assembleBlockDecorations,
  blockDecorationContext,
  buildBlockDecorations,
  buildDecorations,
  createDecorationBlockCache,
  buildDecorationsCached,
  resolveFlatSpecs,
  type BuildDecorationsInput,
  type DecorationSpec,
} from './decorations'
import { CORPUS, fakeRegistry } from './decorations.corpora'
import { parseDocument } from './scan'

/**
 * M0-34（十八）行内维度红测试（ADR-0001 修订（十八），Lead 2026-11-13 批准）：
 *
 * 契约：单块行内扫描只走本块子树、产**未解析 span**（块内相对偏移），与块级 spec
 * 同入按块缓存条目；全篇 `collectInline` 退出每键路径；（十七）② 不变式继续——
 * seam 不碰 footnotes/definitions，引用式链接的 href/title 归 assemble 每帧查表解析，
 * **键不变**。过关条件②：33+ 语料行内逐项相等（含顺序），任何差异停手报。
 *
 * 三个维度：
 * ① span 契约（形状/块内相对/非叶块为空）+ 拼接 ≡ 整篇 + 每叶块行内子流逐项相等；
 * ② 块界结构专项：表格 cell（现状不装饰，钉住等价）、嵌套列表（照常装饰）、
 *    标题内引用式链接 + TOC（TOC 文本必须用解析后的隐藏区间）；
 * ③ `inlineMisses` 计数器：行内 span 只在缓存 miss 时重扫，命中帧零重扫。
 */

interface Case {
  readonly name: string
  readonly at: number
  readonly input: BuildDecorationsInput
  readonly blocks: BuildDecorationsInput['blocks']
}

function cases(): Case[] {
  const out: Case[] = []
  for (const entry of CORPUS) {
    const parsed = parseDocument(entry.doc)
    const cursors = [0, entry.doc.length]
    if (entry.probe != null) {
      const at = entry.doc.indexOf(entry.probe)
      if (at >= 0) cursors.push(at)
    }
    for (const at of cursors) {
      out.push({
        name: `${entry.name} @${at}`,
        at,
        blocks: parsed.blocks,
        input: {
          doc: entry.doc,
          blocks: parsed.blocks,
          selection: [{ anchor: at, head: at }],
          widgets: fakeRegistry(entry.widgets ?? []),
          tree: parsed.tree,
          references: parsed.links.references,
          definitions: parsed.links.definitions,
          footnotes: parsed.footnotes,
        },
      })
    }
  }
  return out
}

function lineStartAt(doc: string, pos: number): number {
  return doc.lastIndexOf('\n', Math.max(0, pos - 1)) + 1
}

function lineEndAt(doc: string, pos: number): number {
  let end = doc.indexOf('\n', pos)
  if (end < 0) end = doc.length
  if (end > 0 && doc[end - 1] === '\r') end -= 1
  return end
}

/** 行内发射的 spec 类型（（十八）后全部来自块 span 的解析）；脚注上标来自 ctx.footnotes，不算。 */
function isInlineSpec(spec: DecorationSpec): boolean {
  if (spec.type === 'widget') return !spec.block
  if (spec.type === 'hide' || spec.type === 'mark' || spec.type === 'atomic') return true
  if (spec.type === 'marker') return spec.marker.kind === 'entity'
  return false
}

const LEAF_KINDS: ReadonlySet<string> = new Set(['heading', 'paragraph'])

/** M0-35 红测试用：裸文档 → 活动输入（光标钉在 `at`）。 */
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

function spanCount(inline: {
  hides: unknown[]
  marks: unknown[]
  images: unknown[]
  math: unknown[]
  html: unknown[]
  entities: unknown[]
  refs: unknown[]
}): number {
  return (
    inline.hides.length +
    inline.marks.length +
    inline.images.length +
    inline.math.length +
    inline.html.length +
    inline.entities.length +
    inline.refs.length
  )
}

describe('M0-34（十八）：行内 span 并入块层（契约与等价）', () => {
  test('① span 契约 + 拼接 ≡ 整篇 + 每叶块行内子流逐项相等（含顺序）', () => {
    let spanTotal = 0
    let leafParts = 0
    for (const c of cases()) {
      const whole = buildDecorations(c.input)
      const ctx = blockDecorationContext(c.input)
      const parts = c.blocks.map((block) => buildBlockDecorations(block, ctx))

      // —— span 契约：{ specs, inline }；全部块内相对偏移；非叶块 span 为空。
      c.blocks.forEach((block, i) => {
        const part = parts[i] as unknown as {
          specs: readonly DecorationSpec[]
          inline: {
            hides: { from: number; to: number }[]
            marks: { from: number; to: number }[]
            images: { from: number; to: number }[]
            math: { from: number; to: number }[]
            html: { from: number; to: number }[]
            entities: { from: number; to: number }[]
            refs: { linkFrom: number; linkTo: number }[]
          }
        }
        expect(part.inline, `${c.name}：seam 必须产出行内 span 集合`).toBeDefined()
        if (!LEAF_KINDS.has(block.kind) && block.kind !== 'table') {
          expect(spanCount(part.inline), `${c.name}：非叶块 ${block.kind} 不产行内 span`).toBe(0)
          return
        }
        // table（M0-35）：非叶也产行内 span（扫描门 = INLINE_SCAN_KINDS），同样受
        // 块内相对区间校验；不计 leafParts——那是叶块产出护栏，阈值钉的是叶块。
        leafParts += 1
        const span = block.to - block.from
        const within = (s: { from: number; to: number }, what: string): void => {
          expect(
            s.from >= 0 && s.to <= span && s.from <= s.to,
            `${c.name}：${what} [${s.from},${s.to}] 越出块相对区间 [0,${span}]`,
          ).toBe(true)
        }
        for (const s of part.inline.hides) within(s, 'hide')
        for (const s of part.inline.marks) within(s, 'mark')
        for (const s of part.inline.math) within(s, 'math')
        for (const s of part.inline.entities) within(s, 'entity')
        for (const s of part.inline.html) within(s, 'html')
        for (const s of part.inline.images) within(s, 'image')
        for (const s of part.inline.refs) within({ from: s.linkFrom, to: s.linkTo }, 'ref')
        spanTotal += spanCount(part.inline)
      })

      // —— 拼接 ≡ 整篇（全量，含顺序；行内维度从这里端到端过来）。A1 后归并产出
      // FlatSpecs（base 锚定＋deltas），对照前先解析。
      const assembled = resolveFlatSpecs(assembleBlockDecorations(ctx, parts as never))
      expect(assembled, `${c.name}：拼接 ≡ 整篇`).toEqual(whole)

      // —— 行内子流逐项（含顺序）：每叶块区间内的行内 spec 两侧相等。
      const doc = c.input.doc
      for (let i = 0; i < c.blocks.length; i += 1) {
        const block = c.blocks[i]!
        if (!LEAF_KINDS.has(block.kind)) continue
        const from = lineStartAt(doc, block.from)
        const to = lineEndAt(doc, block.to)
        const inBounds = (specs: readonly DecorationSpec[]): DecorationSpec[] =>
          specs.filter((s) => isInlineSpec(s) && s.from >= from && s.to <= to)
        expect(
          inBounds(assembled),
          `${c.name} @${block.from}：行内子流 ≡ 整篇同界子流`,
        ).toEqual(inBounds(whole))
      }
    }
    // —— 护栏：语料必须真产出叶块 span，否则行内等价在空集上恒真。
    // 实现落地时实测全语料 148 条 span（去重后、含 refs），阈值钉在其下方留回归余量；
    // 与旧实现的对等性由入库的 golden 对拍快照与 82 组 parity 快照承担。
    expect(leafParts).toBeGreaterThan(50)
    expect(spanTotal, '语料产出的 span 总量').toBeGreaterThan(120)
  })

  test('② 块界结构专项：cell 非活动零装饰、活动吃形态（M0-35 红）、列表装饰、TOC 用解析后的隐藏区间', () => {
    const inputOf = (name: string): BuildDecorationsInput => {
      const entry = CORPUS.find((e) => e.name === name)
      if (!entry) throw new Error(`缺语料：${name}`)
      const parsed = parseDocument(entry.doc)
      return {
        doc: entry.doc,
        blocks: parsed.blocks,
        selection: [],
        widgets: fakeRegistry(entry.widgets ?? []),
        tree: parsed.tree,
        references: parsed.links.references,
        definitions: parsed.links.definitions,
        footnotes: parsed.footnotes,
      }
    }

    // —— 表格 cell（M0-35）：非活动态零行内装饰（widget 整块渲染，M0-15 契约不叠）；
    // 活动态 cell 内容吃形态类——marks 上、标记符不 hide（ADR-0001 修订（十九））。
    const table = inputOf('表格 cell 行内标记')
    const tableWhole = buildDecorations(table)
    expect(
      tableWhole.filter((s) => isInlineSpec(s)),
      '非活动表格：零行内装饰（widget 负责渲染）',
    ).toEqual([])

    const tableBlock = table.blocks.find((b) => b.kind === 'table')
    if (!tableBlock) throw new Error('语料缺表格块')
    const at = tableBlock.from + 2
    const tableActive = buildDecorations({
      ...table,
      selection: [{ anchor: at, head: at }],
    })
    const activeInline = tableActive.filter((s) => isInlineSpec(s))
    expect(
      activeInline
        .map((s) => (s.type === 'mark' ? s.className : null))
        .filter((c): c is string => c != null)
        .sort(),
      '活动表格 cell 内容吃形态类：em / code-inline / strong / link 各一条',
    ).toEqual(['cm-md-code-inline', 'cm-md-em', 'cm-md-link', 'cm-md-strong'])
    expect(
      activeInline.filter((s) => s.type === 'hide'),
      '活动表格标记符保持可见：零 hide',
    ).toEqual([])

    // —— 嵌套列表：叶块段落内行内装饰照常生效，且不越出叶块区间。
    const list = inputOf('嵌套列表行内标记')
    const listWhole = buildDecorations(list)
    const leafRanges = list.blocks
      .filter((b) => LEAF_KINDS.has(b.kind))
      .map((b) => ({ from: b.from, to: b.to }))
    expect(leafRanges.length).toBe(3)
    const outside = listWhole.filter(
      (s) =>
        isInlineSpec(s) && !leafRanges.some((r) => s.from >= r.from && s.to <= r.to),
    )
    expect(outside, '列表行内装饰不许越出叶块区间').toEqual([])
    expect(
      listWhole.some((s) => s.type === 'mark' && s.className === 'cm-md-em'),
      '一级列表段 *em* 必须有强调 mark',
    ).toBe(true)
    expect(
      listWhole.some((s) => s.type === 'mark' && s.className === 'cm-md-code-inline'),
      '二级列表段 `code` 必须有行内代码 mark',
    ).toBe(true)

    // —— 标题内引用式链接 + TOC：目录文本必须来自解析后的隐藏区间（`[see][r]` 藏壳留文）。
    const toc = inputOf('标题内引用式链接与 TOC')
    const tocWhole = buildDecorations(toc)
    const tocSpec = tocWhole.find((s) => s.type === 'toc')
    expect(tocSpec, 'TOC spec 必须存在').toBeDefined()
    if (!tocSpec || tocSpec.type !== 'toc') throw new Error('TOC spec 必须是 toc 型')
    expect(tocSpec.items[0]?.text, 'TOC 首项文本').toBe('see 标题')
  })

  test('③ inlineMisses：行内 span 只在缓存 miss 时重扫，命中帧零重扫', () => {
    const entry = CORPUS.find((e) => e.name === '标题与行内标记')
    if (!entry) throw new Error('缺语料')
    const parsed = parseDocument(entry.doc)
    const input: BuildDecorationsInput = {
      doc: entry.doc,
      blocks: parsed.blocks,
      selection: [],
      widgets: fakeRegistry(entry.widgets ?? []),
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    }
    const cache = createDecorationBlockCache()
    const counters = cache as DecorationBlockCacheLike
    expect(typeof counters.inlineMisses, 'DecorationBlockCache 必须暴露 inlineMisses 计数').toBe(
      'number',
    )
    expect(counters.inlineMisses).toBe(0)

    buildDecorationsCached(input, cache)
    expect(counters.inlineMisses, '首帧全 miss：每个块重扫一次行内 span').toBe(cache.misses)
    expect(counters.inlineMisses).toBeGreaterThan(0)

    buildDecorationsCached(input, cache)
    expect(counters.inlineMisses, '同参命中帧：行内 span 零重扫').toBe(cache.misses)
  })
})

describe('M0-35：活动表格行内装饰（树驱动，ADR-0001 修订（十九））', () => {
  test('④ 结构保持：`|`、对齐行、`\\|` 零覆盖，cell 内容照常吃形态（五类含删除线）', () => {
    const doc = '| a \\| b | **c** |\n| --- | --- |\n| ~~s~~ | e |\n'
    const tableBlock = parseDocument(doc).blocks.find((b) => b.kind === 'table')
    if (!tableBlock) throw new Error('缺表格块')
    const out = buildDecorations(rawInput(doc, tableBlock.from + 2)).filter((s) =>
      isInlineSpec(s),
    )
    // 结构字符零覆盖：任何行内 spec 都不许碰到 `|`（含 `\|` 的 Escape 节点）或对齐行的 `---`。
    expect(
      out.filter((s) => doc.slice(s.from, s.to).includes('|')),
      '无任何行内 spec 覆盖含 `|` 的文本',
    ).toEqual([])
    expect(
      out.filter((s) => doc.slice(s.from, s.to).includes('-')),
      '对齐行 `---` 零覆盖',
    ).toEqual([])
    expect(
      out.filter((s) => s.type === 'hide'),
      '活动表格零 hide：标记符保持可见',
    ).toEqual([])
    // cell 内容照常：**c** 整段 strong mark（mark 覆盖父节点全体，探针（十九）②）。
    expect(
      out.some(
        (s) =>
          s.type === 'mark' &&
          s.className === 'cm-md-strong' &&
          doc.slice(s.from, s.to) === '**c**',
      ),
      '`**c**` cell 必须有整段 strong mark',
    ).toBe(true)
    // 验收五类的第五类：删除线同机制（StrikethroughMark 的 hide 活动态不上）。
    expect(
      out.some(
        (s) =>
          s.type === 'mark' &&
          s.className === 'cm-md-strike' &&
          doc.slice(s.from, s.to) === '~~s~~',
      ),
      '`~~s~~` cell 必须有整段 strike mark',
    ).toBe(true)
  })

  test('⑤ 引用内表格：块 from 已剥 `> ` 前缀，活动态 em 落在 *y*、`>` 零覆盖', () => {
    const doc = '> | x | *y* |\n> | --- | --- |\n> | 1 | 2 |\n'
    const tableBlock = parseDocument(doc).blocks.find((b) => b.kind === 'table')
    if (!tableBlock) throw new Error('缺表格块')
    expect(
      doc.slice(tableBlock.from, tableBlock.from + 2),
      '表格块 from 与 Table 节点全等（前缀已剥，探针（十九）④）',
    ).toBe('| ')
    const out = buildDecorations(rawInput(doc, tableBlock.from + 2)).filter((s) =>
      isInlineSpec(s),
    )
    expect(
      out.filter((s) => doc.slice(s.from, s.to).includes('>')),
      '无任何行内 spec 覆盖 `>`（前缀剥净，引用标记零装饰）',
    ).toEqual([])
    expect(
      out.some(
        (s) =>
          s.type === 'mark' &&
          s.className === 'cm-md-em' &&
          doc.slice(s.from, s.to) === '*y*',
      ),
      'em mark 必须落在 *y* 上',
    ).toBe(true)
    expect(out.filter((s) => s.type === 'hide'), '活动表格零 hide').toEqual([])
  })
})

type DecorationBlockCacheLike = {
  readonly hits: number
  readonly misses: number
  readonly inlineMisses?: number
  clear(): void
}
