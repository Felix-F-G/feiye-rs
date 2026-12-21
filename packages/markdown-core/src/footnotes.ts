/**
 * 脚注索引（M0-26）：引用编号、定义块区间、文末区顺序的**唯一来源**。
 *
 * 两条路线共用同一套归一化（复用 M0-21 的 `normalizeLinkLabel`）与编号规则：
 * - `buildFootnotes(ast)`：remark AST（导出 / 大纲 / 文末区），`remark-gfm` 已给
 *   `footnoteReference` / `footnoteDefinition`，不需要额外依赖；
 * - `buildFootnotesFromText(text)`：编辑期。lezer 不认识脚注，而每敲一个字都跑一遍
 *   remark 会吃掉输入延迟，所以这里做一遍轻量文本扫描（跳过围栏代码块、行内代码、
 *   转义 `\[`），规则与 AST 路线一致，测试里逐条对齐。
 *
 * 纯函数、无全局状态、不 import 解析器/编辑器库。
 */
import type { Nodes } from 'mdast'
import { normalizeLinkLabel } from './links'
import { maskFrontMatter, parseFrontMatter } from './frontmatter'
import { isEscaped, scanInlineHtml } from './html'
import { lines, scanHtmlBlockRegions } from './regions'

/** 一条脚注定义：`from`/`to` 是定义块整体（含 `[^label]:`），内容范围去掉标记。 */
export interface FootnoteDef {
  /** 归一化后的 label（与 M0-21 引用式链接同一套）。 */
  readonly label: string
  readonly from: number
  readonly to: number
  readonly contentFrom: number
  readonly contentTo: number
}

/** 一处引用：`from`/`to` 覆盖 `[^label]` 整段。 */
export interface FootnoteRef {
  readonly label: string
  readonly from: number
  readonly to: number
  /** 1-based 显示编号，按首次引用顺序。 */
  readonly index: number
}

export interface FootnoteIndex {
  /** 按**首次引用**顺序排列的 label（不是定义顺序）。 */
  readonly order: readonly string[]
  /** 全部定义（含未被引用的），归一化 label → 定义。重复定义首个胜。 */
  readonly defs: ReadonlyMap<string, FootnoteDef>
  /** 全部引用出现位置，按文档顺序。 */
  readonly refs: readonly FootnoteRef[]
}

export type FootnoteWarningKind = 'duplicate' | 'missing' | 'unreferenced'

export interface FootnoteWarning {
  readonly kind: FootnoteWarningKind
  readonly label: string
  /** 相关区间：重复定义的后一条、缺失定义的引用处、未引用定义的定义块。 */
  readonly from: number
  readonly to: number
  /** 重复定义时：保留的那条（首个）。 */
  readonly keptFrom?: number
}

export interface FootnoteOptions {
  /** 重复定义 / 引用无定义 / 未被引用的定义都从这里报告；不抛错、不改源码。 */
  readonly onWarning?: (warning: FootnoteWarning) => void
  /**
   * 原文。给了就用文本扫描取引用（能找到**未定义**的 `[^x]`）；不给则只用 AST 里的
   * `footnoteReference`——remark 会把引用无定义的 `[^x]` 降级成纯文本，AST 那条路看不见。
   */
  readonly text?: string
}

/**
 * 编号核心：两条路线都走这里，规则只写一份。
 *
 * - 编号按首次引用顺序（Typora / GitHub 行为），定义写在前不影响编号；
 * - 引用无定义：照样占编号并保留源码（上标显示编号，不吞字），报 `missing`；
 * - 定义重复：首个胜，后面的定义仍留在 `defs` 外面，报 `duplicate`；
 * - 定义没被引用：进 `defs`（定义行要隐藏），不进 `order`，报 `unreferenced`。
 */
function createFootnoteIndex(
  refs: readonly { label: string; from: number; to: number }[],
  defs: readonly FootnoteDef[],
  options: FootnoteOptions = {},
): FootnoteIndex {
  const defsByLabel = new Map<string, FootnoteDef>()
  for (const def of defs) {
    const kept = defsByLabel.get(def.label)
    if (kept) {
      options.onWarning?.({
        kind: 'duplicate',
        label: def.label,
        from: def.from,
        to: def.to,
        keptFrom: kept.from,
      })
      continue
    }
    defsByLabel.set(def.label, def)
  }

  const order: string[] = []
  const index = new Map<string, number>()
  const numbered: { label: string; from: number; to: number; index: number }[] = []
  for (const ref of refs) {
    let number = index.get(ref.label)
    if (number == null) {
      if (!defsByLabel.has(ref.label)) {
        options.onWarning?.({ kind: 'missing', label: ref.label, from: ref.from, to: ref.to })
      }
      number = order.length + 1
      index.set(ref.label, number)
      order.push(ref.label)
    }
    numbered.push({ label: ref.label, from: ref.from, to: ref.to, index: number })
  }

  for (const [label, def] of defsByLabel) {
    if (!index.has(label)) {
      options.onWarning?.({ kind: 'unreferenced', label, from: def.from, to: def.to })
    }
  }

  return { order, defs: defsByLabel, refs: numbered }
}

function offset(node: Nodes, edge: 'start' | 'end'): number | null {
  const position = node.position
  return position?.[edge].offset ?? null
}

/**
 * remark AST → 脚注索引。
 *
 * `contentFrom`/`contentTo` 取定义块**子节点**的范围：`[^a]:` 与缩进续行都不算内容，
 * 导出与跳转需要的是真正的正文（定义只有一段就是那一段，多段就跨到最后一个子节点）。
 *
 * **两条已知限制（只在「只给 AST、不给 `options.text`」时出现）**，产品两条路径都传
 * `text`，用户不可见，`footnotes.test.ts` 各有一条锁行为用例（M0-26 双轴留）：
 * 1. 未定义引用在 remark 里没有 `footnoteReference` 节点（退化成文本），索引看不见它，
 *    编号会比编辑期少一格；
 * 2. 定义正文里的引用（`[^a]: 见 [^b]`）收不到：`visit` 在 `footnoteDefinition` 直接
 *    展开子节点取范围，不再往里递归找引用。
 */
export function buildFootnotes(ast: Nodes, options: FootnoteOptions = {}): FootnoteIndex {
  const refs: { label: string; from: number; to: number }[] = []
  const defs: FootnoteDef[] = []

  const visit = (node: Nodes): void => {
    if (node.type === 'footnoteReference') {
      const from = offset(node, 'start')
      const to = offset(node, 'end')
      if (from != null && to != null) {
        const identifier = (node as { identifier?: string }).identifier ?? ''
        refs.push({ label: normalizeLinkLabel(identifier), from, to })
      }
      return
    }
    if (node.type === 'footnoteDefinition') {
      const definition = node as unknown as {
        identifier?: string
        label?: string
        children?: Nodes[]
      }
      const from = offset(node, 'start')
      const to = offset(node, 'end')
      if (from != null && to != null) {
        const children = definition.children ?? []
        const first = children[0]
        const last = children[children.length - 1]
        const contentFrom = (first && offset(first, 'start')) ?? from
        const contentTo = (last && offset(last, 'end')) ?? to
        defs.push({
          label: normalizeLinkLabel(definition.identifier ?? definition.label ?? ''),
          from,
          to,
          contentFrom,
          contentTo,
        })
      }
      return
    }
    const children = (node as Nodes & { children?: Nodes[] }).children
    for (const child of children ?? []) visit(child)
  }

  visit(ast)
  // 给了原文就以文本扫描为准：remark 把「引用无定义」的 `[^x]` 降级成纯文本，
  // AST 里根本没有节点，只看 AST 会漏掉 missing。两条路线因此逐条对齐。
  // M0-31：AST 里的定义块是「遮蔽豁免区」——定义正文（含空行后的缩进续行，
  // remark 归入定义）里的引用照常计号，不能被缩进代码遮蔽吞掉。
  const keep = options.text != null ? defs.map((def) => ({ from: def.from, to: def.to })) : []
  return createFootnoteIndex(
    options.text != null ? scanFootnoteRefs(options.text, keep) : refs,
    defs,
    options,
  )
}

const DEF_START = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]*/
const REFERENCE = /\[\^([^\]\s]+)\]/g
/** 空行（只含空白的行）：段落边界。遮蔽区间跨过它就整条弃用（remark 已按块切开）。 */
const BLANK_LINE = /\r?\n[ \t]*\r?\n/

/**
 * 有序区间表 → 有序不相交并集（半开区间相邻/重叠合并，空区间丢弃）。并集不改变
 * 成员语义：「偏移命中任一原区间」≡「命中并集」。sort 只是保险——各表本就按构造
 * 升序（codeRanges 的 indexOf 游标序、regions 的行收块序、comments 的开括号序、
 * htmlSpans 的行内扫描序、keep 的 defs 文档序），排序让这条前提不再隐式。
 */
function unionRanges(
  ranges: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): Array<{ from: number; to: number }> {
  const sorted = [...ranges].sort((a, b) => a.from - b.from)
  const out: Array<{ from: number; to: number }> = []
  for (const range of sorted) {
    if (range.to <= range.from) continue
    const last = out[out.length - 1]
    if (last && range.from <= last.to) {
      if (range.to > last.to) last.to = range.to
    } else {
      out.push({ from: range.from, to: range.to })
    }
  }
  return out
}

/**
 * 单调游标成员查询（M1-111）：替代 `inRanges` 的线性 `.some()`。调用方必须按偏移
 * **非降序**查询（行序、`matchAll` 序、注释开括号序都是如此），游标只前进，
 * 均摊 O(1)——5000 档 O(行×区间) 的每行 `.some()`（数亿次比较）降为 O(行+区间)。
 * 契约：区间表必须**有序且不相交**（游标跳表才不失真）。调用方二选一保证：先过
 * `unionRanges`（如 defs 遮蔽表的 regions），或构造上天然递增不重叠、直用不过并集
 * （如 `inlineCodeRanges` 的输出喂 `inlineCommentRanges`）。
 */
function rangeFinder(
  ranges: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): (offset: number) => boolean {
  let cursor = 0
  return (offset: number): boolean => {
    while (cursor < ranges.length && ranges[cursor]!.to <= offset) cursor += 1
    const range = ranges[cursor]
    return range != null && offset >= range.from
  }
}

/**
 * 行内 HTML 注释 `<!-- … -->` 的区间（M0-31）：注释里的 `[^x]` 不是引用。
 *
 * 口径与 remark 行内流一致：注释**不跨空行**（跨空行 remark 已按块切开，`[^x]` 独立
 * 成段照常计号，QA 探针 clip-blank-def 实测）；行内代码里的 `<!--` 不开注释（优先级
 * 与行内代码一致）；`\<!--` 是转义字面量。
 */
function inlineCommentRanges(
  source: string,
  codeRanges: readonly { readonly from: number; readonly to: number }[],
): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = []
  // 开括号位置只前进，游标查询合法（M1-111）。
  const inCode = rangeFinder(codeRanges)
  let cursor = 0
  while (cursor < source.length) {
    const open = source.indexOf('<!--', cursor)
    if (open < 0) break
    cursor = open + 4
    if (inCode(open) || isEscaped(source, open)) continue
    const close = source.indexOf('-->', open + 4)
    if (close < 0) break
    if (BLANK_LINE.test(source.slice(open, close + 3))) break
    out.push({ from: open, to: close + 3 })
    cursor = close + 3
  }
  return out
}

/**
 * 行内 HTML 元素的遮蔽区间（M0-38）：配对元素内容里的 `[^x]` 不是引用——remark
 * 行内流把平衡元素解析成单个 html 节点，内容不参与行内解析（探针实测）。
 *
 * 与注释同一条空行裁剪：span 跨空行说明段落已被切开，remark 里开/闭标签是两个
 * 独立 html 节点、中间是普通文本，引用照常计号——这种 span 整条弃用。
 * 注释不在这里拿：`inlineCommentRanges` 已按同一口径覆盖（M0-31）。
 */
function inlineHtmlMaskRanges(source: string): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = []
  for (const span of scanInlineHtml(source)) {
    if (span.kind !== 'element' || BLANK_LINE.test(span.raw)) continue
    out.push({ from: span.from, to: span.to })
  }
  return out
}

/** 行内代码 `` `a` `` / ``` ``b`` ``` 的区间：其中的 `[^x]` 不是引用。 */
function inlineCodeRanges(text: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = []
  let cursor = 0
  while (cursor < text.length) {
    const open = text.indexOf('`', cursor)
    if (open === -1) break
    let ticks = 1
    while (text[open + ticks] === '`') ticks += 1
    const delimiter = '`'.repeat(ticks)
    const close = text.indexOf(delimiter, open + ticks)
    if (close === -1) break
    ranges.push({ from: open, to: close + ticks })
    cursor = close + ticks
  }
  return ranges
}

/** 行首（≤3 空格缩进）的 `[^label]:` 是定义标记。 */
function isDefinitionMarker(text: string, from: number, to: number): boolean {
  if (text[to] !== ':') return false
  const lineStart = text.lastIndexOf('\n', from - 1) + 1
  return /^ {0,3}$/.test(text.slice(lineStart, from))
}

/**
 * 脚注扫描的正文视图：front matter 区间遮蔽成**等长空白**（`maskFrontMatter` 保长度、
 * 保换行、保所有偏移）。yaml 里的 `[^x]` / `[^a]:` 是配置文本，不是引用也不是定义：
 * 不遮蔽的话正文第一处引用会被编成 `2`、文末区从 `fn-2` 起（QA M0-26 实测）。
 */
function bodyOf(text: string): string {
  const fm = parseFrontMatter(text)
  return fm ? maskFrontMatter(text, fm) : text
}

/**
 * 文本 → 脚注引用（编辑期）。
 *
 * 遮蔽集（命中即不算引用，偏移全部保持原文）：
 * - 块级区域 `scanHtmlBlockRegions`：围栏代码、HTML 块（type 1–7 + 未闭合合并）、
 *   缩进代码块（M0-31）；
 * - 行内代码与行内 HTML 注释（M0-31）；
 * - 行内 HTML 元素内容：`scanInlineHtml` 配对成立的 element span，空行裁剪同注释
 *   （M0-38，`inlineHtmlMaskRanges`）；
 * - front matter（`bodyOf` 的等长遮罩）与转义 `\[`、定义标记 `[^x]:`。
 *
 * `keep` 是**遮蔽豁免区**（M0-31）：调用方传入的区间（脚注定义块）优先于遮蔽——
 * 定义正文（含空行后的缩进续行）里的 `[^x]` 照常计号，remark 同口径。
 */
/**
 * 脚注引用扫描主体（M0-36 shaving）：遮蔽集已由调用方算好，这里只跑注释区间与
 * `[^x]` 匹配。`scanFootnoteRefs`（公共入口）与 `buildFootnotesFromText`（编辑期
 * 每键路径）共用——后者手里已有 codeRanges / 块级区域，复用同一份就不再把
 * `inlineCodeRanges` + `scanHtmlBlockRegions` 两趟全篇扫描跑第二遍。
 */
function scanRefs(
  source: string,
  codeRanges: ReadonlyArray<{ readonly from: number; readonly to: number }>,
  blockRegions: ReadonlyArray<{ readonly from: number; readonly to: number }>,
  keep: ReadonlyArray<{ readonly from: number; readonly to: number }>,
  htmlSpans: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): { label: string; from: number; to: number }[] {
  const comments = inlineCommentRanges(source, codeRanges)
  // M1-111：四张遮蔽表合成一张有序并集＋单调游标，keep 豁免单独一张——布尔公式与旧
  // `inRanges` 四连查逐字等价：(块级∨行内码∨注释∨行内HTML) ∧ ¬豁免。matchAll 的命中
  // 偏移按文档序递增，两张游标各自的查询序列都非降序。
  const shade = rangeFinder(
    unionRanges([...codeRanges, ...blockRegions, ...comments, ...htmlSpans]),
  )
  const exempt = rangeFinder(unionRanges(keep))
  const shaded = (offset: number): boolean => shade(offset) && !exempt(offset)

  const refs: { label: string; from: number; to: number }[] = []
  for (const match of source.matchAll(REFERENCE)) {
    const from = match.index
    const to = from + match[0].length
    if (isEscaped(source, from) || shaded(from)) continue
    // `[^label]:` 是**定义标记**，不是引用（定义正文里的 `[^x]` 仍算引用）。
    if (isDefinitionMarker(source, from, to)) continue
    refs.push({ label: normalizeLinkLabel(match[1]), from, to })
  }
  return refs
}

export function scanFootnoteRefs(
  text: string,
  keep: ReadonlyArray<{ readonly from: number; readonly to: number }> = [],
): { label: string; from: number; to: number }[] {
  // 遮蔽是等长的，下面的 from/to 仍可直接用于原文。
  const source = bodyOf(text)
  const codeRanges = inlineCodeRanges(source)
  const blockRegions: ReadonlyArray<{ from: number; to: number }> = scanHtmlBlockRegions(
    source,
    codeRanges,
  )
  return scanRefs(source, codeRanges, blockRegions, keep, inlineHtmlMaskRanges(source))
}

export function buildFootnotesFromText(text: string, options: FootnoteOptions = {}): FootnoteIndex {
  // 与 `scanFootnoteRefs` 同一条遮罩：front matter 里的 `[^a]:` 也不能进定义表。
  const source = bodyOf(text)
  // M1-133 文档级短路门：`DEF_START`（:196）与 `REFERENCE`（:197）都要求字面 `[^`，
  // 遮罩后全文无 `[^` ⇒ refs 必空、DEF_START 无一命中 ⇒ defs 也必空——整条遮蔽扫描链
  // （inlineCodeRanges / scanHtmlBlockRegions / inlineCommentRanges / inlineHtmlMaskRanges）
  // 只喂 scanRefs 与定义行判定，全部可跳。未命中（-1）直接返回空索引（Chief 确认语义：
  // 未命中才短路，命中照走全量）；fail-open——`[^` 出现在任何位置（含遮蔽区、行内码）
  // 就不短路，省不掉但不错杀。机理与 :409-415 行级 charCode 快门同一思路再上一层。
  if (source.indexOf('[^') === -1) {
    return createFootnoteIndex([], [], options)
  }
  const all = lines(source)
  const refs: { label: string; from: number; to: number }[] = []
  const defs: FootnoteDef[] = []

  // 块级区域（围栏 / HTML 块 / 缩进代码，M0-31）里的 `[^x]:` 不是定义；
  // 行内代码区间一并传给 regions 做不透明前置，与引用扫描同源。
  const codeRanges = inlineCodeRanges(source)
  const regions: ReadonlyArray<{ from: number; to: number }> = scanHtmlBlockRegions(
    source,
    codeRanges,
  )
  // 行偏移按行序递增，游标查询合法（M1-111）：这里原来是每行对 regions 整表
  // `.some()`——5000 档 5 万行 × 5000 区间，是 linkFootnoteIndex 的大头。
  const shaded = rangeFinder(unionRanges(regions))

  for (let index = 0; index < all.length; index += 1) {
    const line = all[index]
    if (shaded(line.start)) continue

    // 快速前置（M1-111）：`^ {0,3}\[`（`[` = 91）才可能命中 DEF_START，绝大多数
    // 正文行一次 charCode 判掉，不再每行跑正则。判式与 DEF_START 的行首前缀等价
    // （≤3 空格后必须是 `[`；4 空格与 tab 都不可能命中）。
    const row = line.text
    let spaces = 0
    while (spaces < 4 && row.charCodeAt(spaces) === 32) spaces += 1
    if (spaces > 3 || row.charCodeAt(spaces) !== 91) continue

    const definition = DEF_START.exec(row)
    if (definition) {
      const markerEnd = line.start + definition[0].length
      let blockEnd = line.start + line.text.length
      let contentEnd = line.start + line.text.trimEnd().length
      let cursor = index + 1
      while (cursor < all.length) {
        const next = all[cursor]
        const blank = next.text.trim() === ''
        const indented = /^(?: {2,}|\t)/.test(next.text)
        if (!blank && !indented) break
        if (blank && cursor + 1 < all.length) {
          const after = all[cursor + 1]
          if (after.text.trim() === '' || !/^(?: {2,}|\t)/.test(after.text)) break
        } else if (blank) {
          break
        }
        if (next.text.trim() !== '') blockEnd = next.start + next.text.length
        if (next.text.trim() !== '') contentEnd = next.start + next.text.trimEnd().length
        cursor += 1
      }
      defs.push({
        label: normalizeLinkLabel(definition[1]),
        from: line.start,
        to: blockEnd,
        contentFrom: markerEnd,
        contentTo: Math.max(markerEnd, contentEnd),
      })
      index = cursor - 1
      continue
    }
  }

  // 定义块是遮蔽豁免区：定义正文（含空行后的缩进续行）里的引用照常计号（remark 同口径）。
  // M0-36 shaving：source / codeRanges / regions 都是上面刚算好的同一份，直接传给
  // scanRefs——不再走 `scanFootnoteRefs` 把 bodyOf + inlineCodeRanges +
  // scanHtmlBlockRegions 三趟全篇扫描每键跑第二遍。M0-38 的 element span 也只跑这一趟。
  refs.push(
    ...scanRefs(
      source,
      codeRanges,
      regions,
      defs.map((def) => ({ from: def.from, to: def.to })),
      inlineHtmlMaskRanges(source),
    ),
  )

  return createFootnoteIndex(refs, defs, options)
}
