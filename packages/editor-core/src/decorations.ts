/**
 * ②③：活动判定 + 装饰规格构建。**纯函数**，不 import CM6 运行时、不碰 DOM。
 *
 * 输入：原文 + 块序列 + 选区 + widget 注册表（+ 可选的 lezer 树，用于行内标记范围）。
 * 输出：`DecorationSpec[]`。应用装饰永不改文档，撤销/IME 安全（ADR-0002）。
 *
 * 口径（ADR-0002 / W0-4 票）：
 * - 与选区**相交**的块全部算活动；折叠光标取所在块；空行不属于任何块 → 按源码显示。
 * - 活动块内一个字符都不隐藏，也不挂替换 widget。
 * - 无法识别 / 未注册 widget 的节点保持源码可见，绝不吞字。
 */
import {
  decodeCharacterReference,
  imageWidthOf,
  isHtmlCommentOnly,
  isMathBlockSource,
  normalizeLinkLabel,
  parseFragment,
  scanInlineHtml,
  scanInlineMath,
  unescapeMarkdownText,
} from '@md-studio/markdown-core'
import type {
  BlockAttrs,
  BlockInfo,
  BlockKind,
  FootnoteIndex,
  InlineHtmlSpan,
  LinkDefinition,
  LinkReference,
} from '@md-studio/markdown-core'
import type { ChangedRange, SyntaxNode } from '@lezer/common'
import type { SyntaxTree } from './scan'
import type { WidgetKind, WidgetRegistry } from './widget-api'
import { isUsableDescriptor } from './widget-api'
import { recordDecorationBlockBuild } from './decoration-build-stats'
import { phaseBegin, phaseEnd, recordHighlightInitiated } from './build-phase-stats'

export type EditorMode = 'hybrid' | 'source'

export interface SelectionRange {
  readonly anchor: number
  readonly head: number
}

export interface MarkAttributes {
  readonly [name: string]: string
}

/**
 * 标记规格（M0-18，跨票契约）：列表/引用标记的展示与源码定位。
 *
 * - `text` 是**展示文本**：无序 `•`、有序为源码编号原样（`1.` / `10)`）、引用与任务为空串。
 *   有序编号绝不用 CSS counter 重排：用户写 `1. 1. 1.` 就显示三个 `1.`。
 * - `sourceFrom/sourceTo` 是原文标记区间：点击 marker 把光标放到 `sourceTo`；
 *   M0-22 的任务勾选只改 `sourceTo/sourceFrom` 之间那三个字符（`[ ]` ↔ `[x]`）。
 * - `level` 1 起：引用按 `>` 层数，列表按 `list` 祖先数（与 `cm-md-li--N` 同口径）。
 */
export interface MarkerSpec {
  readonly text: string
  /**
   * `entity` 是**文本替换**（M0-20 CI-8）：`text` 就是解码后的字符，不是列表/引用标记，
   * 所以 DOM 只挂 `md-entity`（继承正文字色、无 marker 右间距），
   * 但 `data-md-marker-*` 与 atomic 行为照旧——点击它同样是「把光标放到 sourceTo、露出源码」。
   *
   * `footnote` 是脚注引用上标（M0-26）：`text` 是**显示编号**（`1`），DOM 是
   * `<sup class="md-footnote-ref" data-md-footnote-index="N">N</sup>`；
   * 点击不是「把光标放到 sourceTo」，而是跳到定义（由 `preview.ts` 的委托处理）。
   */
  readonly kind: 'bullet' | 'ordered' | 'quote' | 'task' | 'entity' | 'footnote'
  readonly level: number
  readonly sourceFrom: number
  readonly sourceTo: number
  /** 仅 `task`：源码里是否已勾选（`[x]` / `[X]`）。 */
  readonly checked?: boolean
}

/** `[TOC]` 目录项（M0-24）：标题层级 + 可见文本 + 源码起点，编辑期只用这三样。 */
export interface TocItem {
  /** 1–6，与 `buildOutline` 的层级同口径。 */
  readonly level: number
  /** 去掉行内标记后的可见文本（`**粗**` → `粗`）。 */
  readonly text: string
  /** 标题源码起点，点击跳转的目标位置。 */
  readonly from: number
}

export type DecorationSpec =
  /** 零宽 replace：隐藏语法标记（`#`、`**`、反引号、链接外壳）。 */
  | { readonly type: 'hide'; readonly from: number; readonly to: number }
  /** 行内样式。`attributes` 只用于链接（`data-href` / `title`），不改变文档。 */
  | {
      readonly type: 'mark'
      readonly from: number
      readonly to: number
      readonly className: string
      readonly attributes?: MarkAttributes
    }
  /** 行样式；`from` 必须是行首。 */
  | {
      readonly type: 'line'
      readonly from: number
      readonly to: number
      readonly className: string
    }
  /** 用 widget 替换一个范围；`block` 区分块级 / 行内。 */
  | {
      readonly type: 'widget'
      readonly from: number
      readonly to: number
      readonly kind: WidgetKind
      readonly block: boolean
      readonly source: string
      readonly attrs: BlockAttrs
      /**
       * 表格格内编辑态（M1-259 B①）：本块正被就地编辑，目标是 `row`（0=表头）
       * 行 `col` 列。只在表格 widget spec 上出现；widget 侧据此挂格内编辑面，
       * 活动判定不参与（编辑态优先于 isActive——selection 留在块内也不露源码）。
       */
      readonly tableEdit?: TableCellEditRef
    }
  /** 光标不可落入（行内 widget）。 */
  | { readonly type: 'atomic'; readonly from: number; readonly to: number }
  /**
   * 整块隐藏（M0-19 前端信息）：跨行 replace 只能由 StateField 提交（插件里跨行
   * replace 直接抛 `RangeError`），所以单独一种 spec，提交侧按整行扩边界。
   */
  | { readonly type: 'blockHide'; readonly from: number; readonly to: number }
  /**
   * 标记 widget（M0-18）：把标记区间换成不可落入光标的行内 span。
   * 引用与任务列表共用同一套机制，`kind` 只决定 DOM 类名与 M0-22 的勾选分支。
   */
  | {
      readonly type: 'marker'
      readonly from: number
      readonly to: number
      readonly marker: MarkerSpec
    }
  /**
   * 目录块（M0-24）：非活动态的整行 `[TOC]` 换成块级 `<nav class="md-toc">`。
   * 数据来自同一帧的块扫描（见 `tocItemsOf`），不重跑 remark——理由见票尾。
   */
  | {
      readonly type: 'toc'
      readonly from: number
      readonly to: number
      readonly items: readonly TocItem[]
    }

/**
 * 代码高亮注入点（M0-25）。
 *
 * 装饰构建是**纯函数**，不 import CM6 运行时、不碰动态 `import()`：语言加载与解析
 * 留在 `syntax.ts` / `languages.ts`，由 `preview.ts` 注入。签名只用字符串，避免把
 * `CodeLanguage` 类型（进而把 `@codemirror/language`）拖进本模块。
 *
 * 返回 `null` = 语言还没加载好（这帧不染色，加载完成后由订阅者触发重算）；
 * 返回 `[]` = 降级纯文本。
 *
 * `block`（M1-99 视口门）：调用处代码块的源码区间。视口门在 `preview.ts` 的实现里判
 * 「块 ∩ 视口」，拉取集只含可见块；类型上带出来是为了让插件层 ensure 与块循环共用
 * 同一个实现（同键），不必再造一条染色入口。
 */
export type CodeHighlighter = (
  lang: string,
  text: string,
  block: { readonly from: number; readonly to: number },
) => readonly { readonly from: number; readonly to: number; readonly className: string }[] | null

export interface BuildDecorationsInput {
  readonly doc: string
  readonly blocks: readonly BlockInfo[]
  readonly selection: readonly SelectionRange[]
  readonly widgets: WidgetRegistry
  /**
   * lezer 语法树（与 `doc` 同源），用于行内标记范围。
   * 不给时只出块级装饰（行内标记不隐藏）——降级是「少隐藏」，不会吞字。
   */
  readonly tree?: SyntaxTree
  readonly mode?: EditorMode
  /** 代码块语法高亮；不注入则不出高亮（纯文本壳）。 */
  readonly highlight?: CodeHighlighter
  /**
   * 文档级引用定义索引（M0-21）。只由 `scan.parseDocument` 从 markdown-core 取，
   * 本模块不扫全文；缺省 = 引用式链接一律按源码显示（不吞字）。
   */
  readonly references?: ReadonlyMap<string, LinkReference>
  /** 定义列表（文档顺序），用于非活动态隐藏定义行；缺省 = 不隐藏定义行。 */
  readonly definitions?: readonly LinkDefinition[]
  /**
   * 脚注索引（M0-26）：编号、定义块区间、文末区顺序的唯一来源。
   * 只由 `scan.parseDocument` 从 markdown-core 取一次；缺省 = 脚注一律按源码显示。
   */
  readonly footnotes?: FootnoteIndex
  /**
   * scan 谱系（M1-76）：新块引用 → 上一帧同内容旧块引用，只含 scan 平移复用（非重扫）
   * 的块；全量路径不带（缺省 = 今日行为）。块级缓存据此把「整块平移」的新引用对到
   * 旧键串 memo 上，键入路径免逐块重拼。映射正确性由 scan.incremental 谱系 pin 与
   * 装饰等值护栏（M1-76 ② golden）共同把关。
   */
  readonly carried?: ReadonlyMap<BlockInfo, BlockInfo>
  /**
   * 视口门判谓词（M1-99 复核洞修复）：返回 true＝「该块此刻被视口门拒绝」（带
   * lang、快照在、块不在视口）——软裸条目标记与命中复检共用同一份门态，与
   * `highlight` 门（preview.ts `gatedHighlighter`）同源，不设第二条真值来源。
   * 缺省＝无门态（所有条目按门内构建对待），直接调用方（等值护栏等）行为不变。
   */
  readonly gatedOf?: (block: BlockInfo) => boolean
  /**
   * 提取门判谓词（M1-103 笔B）：返回 true＝「该块此刻被门拒绝，这帧不做内容提取」
   * （fail-closed 帧：快照缺失／docLength 身份不符／块不在视口——highlight 必返
   * null/[]，提取结果整帧白弃，票面 O(块数) 来源②的提取段）。与 `highlight` 门
   * （preview.ts `gatedHighlighter`）同源谓词，不设第二条真值来源；极性同 `gatedOf`。
   * 缺省＝不判门（所有块照旧提取），直接调用方（等值护栏等）行为不变。
   */
  readonly extractGateOf?: (block: BlockInfo) => boolean
  /**
   * 门「已知」判谓词（M1-103 极性 A）：返回 true＝门态可信（快照在且属于当前文档，
   * `gatedOf` 的放行/拒绝判都算数）；false＝未知门帧（快照缺失/身份不符）——此帧
   * `highlight` 门 fail-closed 产裸 spec，但 `gatedOf` 的 fail-open 返 false ≠ 放行。
   * 帧级语义：每次 build pass 取一次现值（排空跨 tick 复用 input，各 pass 重取）。
   * 消费点见 `buildBlockParts` 的 `gateBare`——只进**弃用复检**极性；写入极性＝
   * `denied`，两者有意不对称（各防一个已实证的洞），见该处长注。缺省＝门可信
   * （直接调用方行为不变）。
   */
  readonly gateKnownOf?: () => boolean
  /**
   * 表格格内编辑态（M1-259 B①）：来自 CM6 StateField 的现值（null=无编辑态），
   * preview 构建输入处透传。命中本块的表格按编辑态发 widget spec（`tableEdit`
   * 字段），**编辑态优先于 isActive**——selection 停在块内（mousedown 落点）也不
   * 卸 tile 露源码。缺省 = 无编辑态（表格行为与今日完全一致）。
   */
  readonly tableEdit?: TableCellEditRef | null
}

const INLINE_LEAF_KINDS: ReadonlySet<BlockKind> = new Set(['heading', 'paragraph'])

/**
 * 表格格内编辑目标（M1-259 B①，纯数据——CM6 无关）：`from`/`to` 是表格块区间，
 * `row` 是非分隔行序（0=表头、1=第一个表体行，与渲染层 tr 文档序一致，分隔行
 * 不渲染不占位），`col` 是格序。行列语义的唯一出处；widget 编辑面定位与写回
 * 都吃这一份，不许各算各的。
 */
export interface TableCellEditRef {
  readonly from: number
  readonly to: number
  readonly row: number
  readonly col: number
}

/**
 * 行内扫描门（M0-35，ADR-0001 修订（十九））：= 叶块 + `table`。表格块进行行内扫描，
 * 活动态的形态类（mark）从同一 `collectBlockInline` 出（树驱动，span 与叶块同形状）；
 * 非活动表格的 span 照常产出但 assemble 按 kind 跳过——widget 整块渲染，行内不叠
 * （M0-15 契约）。`INLINE_LEAF_KINDS`（ownerOf 的 leafBlocks、TOC 聚合）不动。
 */
const INLINE_SCAN_KINDS: ReadonlySet<BlockKind> = new Set<BlockKind>([
  ...INLINE_LEAF_KINDS,
  'table',
])

/**
 * 单块行内 span（ADR-0001 修订（十八））：块内**相对偏移**（相对 `block.from`），
 * 与块级 spec 同入按块缓存条目。内容全部块内可定稿（源码文本、位置、内联链接的
 * href）；引用式链接/图片只记**未解析 span**（`refs`），href/title 归 assemble
 * 每帧查表——（十七）②不变式继续：缓存键不含 `references`，改一条定义只重算
 * 定义行所在块。集合只读，共享常量条目不得改写。
 */
export interface BlockInlineSpans {
  /** 定稿 hide：强调/行内代码/井号/转义等，无需解析。 */
  readonly hides: readonly { readonly from: number; readonly to: number }[]
  /** 定稿 mark：className 与 attributes 全部块内可定稿（内联链接/自动链接/裸 URL）。 */
  readonly marks: readonly {
    readonly from: number
    readonly to: number
    readonly className: string
    readonly attributes?: MarkAttributes
  }[]
  /** 内联图片（有 URL 子节点）：src 块内可定稿。 */
  readonly images: readonly {
    readonly from: number
    readonly to: number
    readonly alt: { readonly from: number; readonly to: number } | null
    readonly src: string
  }[]
  /** 行内公式（含两侧 `$`）：`tex` 已按 remark 的 padding 规则处理。 */
  readonly math: readonly { readonly from: number; readonly to: number; readonly tex: string }[]
  /** 行内 HTML（M0-23）：`element` 投影成行内 widget，`comment` 从文本流剔除。 */
  readonly html: readonly InlineHtmlSpan[]
  /** HTML 实体（M0-20 CI-8）：已知实体换成 marker（`text` 是解码后的字符）。 */
  readonly entities: readonly { readonly from: number; readonly to: number; readonly text: string }[]
  /** 引用式链接/图片：未解析 span，assemble 查 `references` 后才发射。 */
  readonly refs: readonly InlineRefSpan[]
  /**
   * 独占段图片（M1-69 / ADR-0013 修订节条款 1）：块为 paragraph 且恰含一个图片单位
   * （裸图或最外层 Link 包裹）、单位区间外全空白时＝该图片的块内相对区间（与
   * `images[0]` 相等）；否则 null。发射期据此把该 image 升格块级 widget；引用式
   * 图片不升格（条款只点名内联形态，票尾记账）。
   */
  readonly soleImage: { readonly from: number; readonly to: number } | null
}

/**
 * 引用式链接/图片的未解析 span（（十八））。`label` 已按 `referenceTarget` 的旧规则
 * 在扫描期定稿（unescape + 折叠回退 + `normalizeLinkLabel`）；`lookup === false` 仅
 * 「直接标签非空但 trim 后为空」的 CommonMark 字面量（QA 2026-11-12 实探），assemble
 * 不查表、保持源码。`hides` 是命中后要隐藏的子区间（LinkMark/LinkLabel，文档序）；
 * `alt` 仅 image 携带（降级路径要它）。
 */
export interface InlineRefSpan {
  readonly kind: 'link' | 'image'
  /** Link / Image 节点整段（链接 mark / 图片 widget 的区间）。 */
  readonly linkFrom: number
  readonly linkTo: number
  readonly hides: readonly { readonly from: number; readonly to: number }[]
  readonly alt: { readonly from: number; readonly to: number } | null
  readonly label: string
  readonly lookup: boolean
}

const EMPTY_SPANS: BlockInlineSpans = {
  hides: [],
  marks: [],
  images: [],
  math: [],
  html: [],
  entities: [],
  refs: [],
  soleImage: null,
}

/**
 * 行内 HTML 扫描时的不透明范围：这些节点内部的 `<` 不参与配对。
 * `InlineCode` 在扫描器里按反引号跳过；URL/链接标题/图片/自动链接/转义由树节点剔除。
 */
const HTML_OPAQUE: ReadonlySet<string> = new Set([
  'URL',
  'LinkTitle',
  'Image',
  'Autolink',
  'Escape',
])

/**
 * 行内公式扫描时的不透明范围：这些节点内部的 `$` 不参与配对。
 * 与 remark 的 tokenizer 对齐：行内代码、URL、链接标题、图片、自动链接、行内 HTML、转义。
 */
const MATH_OPAQUE: ReadonlySet<string> = new Set([
  'InlineCode',
  'URL',
  'LinkTitle',
  'Image',
  'Autolink',
  'HTMLTag',
  'Escape',
])

/** `collectInline` 需要处理的节点名：其余节点直接跳过（M0-32，避免为 Text/容器造 SyntaxNode）。 */
const INLINE_HANDLED: ReadonlySet<string> = new Set([
  'HeaderMark',
  'HardBreak',
  'EmphasisMark',
  'StrikethroughMark',
  'HighlightMark',
  'SuperscriptMark',
  'SubscriptMark',
  'CodeMark',
  'LinkMark',
  'LinkTitle',
  'LinkLabel',
  'URL',
  'Autolink',
  'Escape',
  'Entity',
  'Image',
])

interface LeafBlock {
  block: BlockInfo
  index: number
}

function intersects(block: { readonly from: number; readonly to: number }, range: SelectionRange): boolean {
  const from = Math.min(range.anchor, range.head)
  const to = Math.max(range.anchor, range.head)
  if (from === to) return block.from <= from && from <= block.to
  return block.from < to && block.to > from
}

/**
 * 块是否「活动」（与选区相交，折叠光标取所在块）。
 * 装饰管线与语言胶囊（`code-lang.ts`）必须同一口径，所以导出这一份。
 */
export function blockIsActive(
  block: BlockInfo,
  selection: readonly SelectionRange[],
): boolean {
  return selection.some(
    (range) =>
      Number.isFinite(range.anchor) && Number.isFinite(range.head) && intersects(block, range),
  )
}

/**
 * 纯光标帧短路判据（M0-36 B）：两次选区在装饰管线的**全部**选区消费点上效果是否逐项相同。
 * 管线读选区的位置只有两类——① `blockDecorationContext` 的逐块活动判定（本函数上方
 * 的 `blockIsActive`，进 active Map 后驱动活动块全部行为）；② `assembleBlockDecorations`
 * 对引用定义行 / 脚注定义行的 `intersects` 判定——定义不属于任何 BlockInfo（lezer 的
 * LinkReference 不是块），必须单独比对。两者逐项全同，且 doc / parse 产物 / registry
 * 不变时，specs 是同一组输入的确定函数，重建产物逐字全等——field 层据此整帧复用上一帧
 * 值（`preview.ts` 的 StateField.update）。谓词与两个消费点同文件同源：管线改活动口径时
 * 这里跟着改、改漏了测试红，不会静默漂移。
 */
export function selectionActivityEqual(
  prev: readonly SelectionRange[],
  next: readonly SelectionRange[],
  blocks: readonly BlockInfo[],
  definitions: readonly { readonly from: number; readonly to: number }[],
  footnoteDefs: Iterable<{ readonly from: number; readonly to: number }>,
): boolean {
  for (const block of blocks) {
    if (blockIsActive(block, prev) !== blockIsActive(block, next)) return false
  }
  const defHidden = (
    def: { readonly from: number; readonly to: number },
    selection: readonly SelectionRange[],
  ): boolean => selection.some((range) => intersects(def, range))
  for (const def of definitions) {
    if (defHidden(def, prev) !== defHidden(def, next)) return false
  }
  for (const def of footnoteDefs) {
    if (defHidden(def, prev) !== defHidden(def, next)) return false
  }
  return true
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

/** 块覆盖的所有行（去掉 CRLF 的 `\r`）。 */
function linesOf(doc: string, from: number, to: number): { from: number; to: number }[] {
  const lines: { from: number; to: number }[] = []
  let start = lineStartAt(doc, from)
  while (start <= to) {
    const end = lineEndAt(doc, start)
    lines.push({ from: start, to: end })
    const next = doc.indexOf('\n', end)
    if (next < 0) break
    start = next + 1
  }
  return lines
}

const QUOTE_PREFIX = /^ {0,3}> ?/

/**
 * 行首容器前缀长度（M1-99 抽到模块层）：`> ` 计一段，`> > ` 两段。代码块内容提取
 * （`codeBlockPartsOf`）与插件层视口预热（preview.ts ensure）共用——围栏判定必须
 * 锚在剥掉前缀后的行首（M0-18：`> ```js` 的 ``` 不是围栏，直接锚 `line.from` 会漏）。
 */
function containerPrefixLength(doc: string, line: { from: number; to: number }): number {
  let pos = 0
  for (;;) {
    const match = QUOTE_PREFIX.exec(doc.slice(line.from + pos, line.to))
    if (!match) return pos
    pos += match[0].length
  }
}

const LIST_MARKER = /^[ \t]*([-*+]|\d{1,9}[.)])(?=[ \t]|$)/
const TASK_BOX = /^\[([ xX])\]/

/** 行首连续的引用前缀：`> a` 一段，`> > a` 两段（level 1、2）。 */
function quotePrefixes(
  doc: string,
  line: { from: number; to: number },
): { from: number; to: number; level: number }[] {
  const out: { from: number; to: number; level: number }[] = []
  let pos = line.from
  while (pos < line.to) {
    const match = QUOTE_PREFIX.exec(doc.slice(pos, line.to))
    if (!match) break
    out.push({ from: pos, to: pos + match[0].length, level: out.length + 1 })
    pos += match[0].length
  }
  return out
}

interface LineMarker {
  readonly kind: 'bullet' | 'ordered'
  readonly text: string
  readonly from: number
  readonly to: number
  readonly task: { readonly from: number; readonly to: number; readonly checked: boolean } | null
}

/**
 * 列表项首行的标记：先跳过引用前缀（`> - a` 的 `-` 在 `>` 之后），
 * 再认无序/有序；紧跟在标记后的 `[ ]` / `[x]` 另出一个任务框。
 */
function listMarkerOf(doc: string, line: { from: number; to: number }): LineMarker | null {
  const prefixes = quotePrefixes(doc, line)
  const start = prefixes.length > 0 ? prefixes[prefixes.length - 1].to : line.from
  const match = LIST_MARKER.exec(doc.slice(start, line.to))
  if (!match) return null
  const raw = match[1]
  const from = start + (match[0].length - raw.length)
  const to = from + raw.length
  const ordered = /\d/.test(raw)
  const space = /^[ \t]*/.exec(doc.slice(to, line.to))?.[0].length ?? 0
  const boxFrom = to + space
  const box = TASK_BOX.exec(doc.slice(boxFrom, line.to))
  return {
    kind: ordered ? 'ordered' : 'bullet',
    text: ordered ? raw : '•',
    from,
    to,
    task: box ? { from: boxFrom, to: boxFrom + box[0].length, checked: box[1] !== ' ' } : null,
  }
}

/**
 * 任务框定位（M0-22）：`Ctrl+Enter` 要知道「光标所在行是不是任务项、框在哪」。
 *
 * 只认**光标所在行**（续行不算）：任务项的续行里没有 `[ ]`，按行判定才和视觉一致。
 * 区间与 marker 的 `sourceFrom/sourceTo` 同口径，切换逻辑在 `task.ts`。
 * 返回的 `from`/`to` 指向 `[ ]` 三个字符。
 */
export interface TaskMarker {
  readonly from: number
  readonly to: number
  readonly checked: boolean
}

export function taskMarkerAt(doc: string, pos: number): TaskMarker | null {
  if (pos < 0 || pos > doc.length) return null
  const start = lineStartAt(doc, pos)
  const marker = listMarkerOf(doc, { from: start, to: lineEndAt(doc, start) })
  if (!marker?.task) return null
  return { from: marker.task.from, to: marker.task.to, checked: marker.task.checked }
}

/**
 * 列表紧凑/宽松（M0-18 项间 + M1-17 项内）：判据对齐 CommonMark 的
 * `loose = list.spread || items.some(i => i.spread)`（Chief 2026-11-15 裁定，
 * remark/micromark 双探针钉语义，与导出侧同源）——
 * ① 相邻两项之间有空行；② 任一项的**直接子块**之间夹空行。
 * 任一成立，整表宽松。
 *
 * 逐层独立、不外溢：子列表是外层项的**一个**直接子块，它内部的空行只翻
 * 子列表自己那一层（如 `- - 甲\n\n    - 乙`：内层松、外层紧）。
 *
 * `byItem` 把结果摊到每个 listItem 上，装饰侧按行取「或」（宽松优先），
 * 避免同一条行既像紧凑又像宽松。
 */
function listLoose(blocks: readonly BlockInfo[], doc: string): Map<number, boolean> {
  interface ListEntry {
    readonly items: number[]
    readonly itemFlags: { spread: boolean }[]
  }
  interface Frame {
    readonly block: BlockInfo
    readonly list: ListEntry | null
    readonly item: { spread: boolean } | null
    lastChildTo: number | null
  }
  const stack: Frame[] = []
  const entries: ListEntry[] = []
  const byItem = new Map<number, boolean>()
  blocks.forEach((block, index) => {
    while (stack.length > 0) {
      const top = stack[stack.length - 1].block
      if (top.from <= block.from && block.to <= top.to) break
      stack.pop()
    }
    // 弹栈完成后栈顶即当前块的直接父块：父块是 listItem 且已有直接子块时，
    // 相邻两个直接子块之间夹空行 → 该项 spread（第二条件）。
    // 列表块先于其项到达，孙块弹栈时栈顶是子列表帧，不会误判成祖项的子块。
    const parent = stack[stack.length - 1]
    if (parent?.item) {
      if (
        parent.lastChildTo != null &&
        /\n[ \t]*\n/.test(doc.slice(parent.lastChildTo, block.from))
      ) {
        parent.item.spread = true
      }
      parent.lastChildTo = block.to
    }
    let nearest: ListEntry | null = null
    for (let i = stack.length - 1; i >= 0; i -= 1) {
      if (stack[i].list) {
        nearest = stack[i].list
        break
      }
    }
    if (block.kind === 'list') {
      const entry: ListEntry = { items: [], itemFlags: [] }
      entries.push(entry)
      stack.push({ block, list: entry, item: null, lastChildTo: null })
      return
    }
    if (block.kind === 'listItem' && nearest) {
      nearest.items.push(index)
      const flag = { spread: false }
      nearest.itemFlags.push(flag)
      stack.push({ block, list: nearest, item: flag, lastChildTo: null })
      return
    }
    stack.push({ block, list: nearest, item: null, lastChildTo: null })
  })
  for (const entry of entries) {
    const interBlank = entry.items.some((item, position) => {
      const next = entry.items[position + 1]
      if (next == null) return false
      return /\n[ \t]*\n/.test(doc.slice(blocks[item].to, blocks[next].from))
    })
    const loose = interBlank || entry.itemFlags.some((flag) => flag.spread)
    for (const item of entry.items) byItem.set(item, loose)
  }
  return byItem
}

/**
 * 代码块**内容**（去掉围栏行与缩进块的 4 个空格）及其偏移映射。
 *
 * 逐行建段：高亮区间跨行时（块注释、多行字符串）会被切成按行的多段，
 * 缩进块吸收掉 4 个空格后也不会整体错位。段内偏移线性可加。
 */
interface CodeContent {
  readonly text: string
  readonly segments: readonly {
    readonly textFrom: number
    readonly docFrom: number
    readonly length: number
  }[]
}

function codeContent(
  doc: string,
  lines: readonly { from: number; to: number }[],
  contentIndexes: readonly number[],
  fenced: boolean,
): CodeContent {
  const parts: string[] = []
  const segments: CodeContent['segments'][number][] = []
  let textLength = 0
  contentIndexes.forEach((index, order) => {
    const line = lines[index]
    const raw = doc.slice(line.from, line.to)
    // 缩进代码块：只剥行首 4 个空格，内容其余字符不动；围栏块不剥。
    const indent = fenced ? 0 : /^ {4}/.test(raw) ? 4 : 0
    const piece = raw.slice(indent)
    if (order > 0) {
      parts.push('\n')
      textLength += 1
    }
    segments.push({ textFrom: textLength, docFrom: line.from + indent, length: piece.length })
    parts.push(piece)
    textLength += piece.length
  })
  return { text: parts.join(''), segments }
}

/**
 * 代码块内容提取的唯一实现（M1-99）：块装饰循环与插件层视口预热（preview.ts ensure）
 * 共用。两边必须产出同一份 `(lang, text)`，才能命中同一个 syntax 缓存键（`langId\0text`）
 * ——键漂移＝重复发起＋永不命中（Chief 条件④「同一块不重复发起」的键面保障）。
 */
export interface CodeBlockParts {
  readonly lines: readonly { readonly from: number; readonly to: number }[]
  readonly fenced: boolean
  readonly fenceIndexes: ReadonlySet<number>
  readonly contentIndexes: readonly number[]
  /** 每行容器前缀长度（`> ` 计一段）；围栏/缩进隐藏与围栏判定按它让位。 */
  readonly prefixes: readonly number[]
  /** 整行原文（未剥前缀）。 */
  readonly raws: readonly string[]
  /** 引用容器内的代码块本轮不给高亮（M0-18：内容带 `> ` 前缀，区间映射会错位）。 */
  readonly containerPrefixed: boolean
  /**
   * 内容文本＋段映射，惰性求值：只有真正要高亮时才算（活动块 / 视口门外 / 无高亮器
   * 路径零开销，与抽 helper 前的调用条件一致）。无内容行或 containerPrefixed 返回 null。
   */
  readonly contentOf: () => CodeContent | null
}

export function codeBlockPartsOf(doc: string, block: BlockInfo): CodeBlockParts {
  const lines = linesOf(doc, block.from, block.to)
  const fenced = block.attrs.fenced === true
  const prefixes = lines.map((line) => containerPrefixLength(doc, line))
  const raws = lines.map((line) => doc.slice(line.from, line.to))
  const isFenceLine = (index: number): boolean =>
    /^ {0,3}(?:`{3,}|~{3,})/.test(raws[index]!.slice(prefixes[index]!))
  const fenceIndexes = new Set<number>()
  if (fenced) {
    if (isFenceLine(0)) fenceIndexes.add(0)
    const lastIndex = lines.length - 1
    if (lastIndex > 0 && isFenceLine(lastIndex)) fenceIndexes.add(lastIndex)
  }
  const contentIndexes = lines.map((_, i) => i).filter((i) => !fenceIndexes.has(i))
  const containerPrefixed = prefixes.some((prefix) => prefix > 0)
  return {
    lines,
    fenced,
    fenceIndexes,
    contentIndexes,
    prefixes,
    raws,
    containerPrefixed,
    contentOf: () => {
      if (contentIndexes.length === 0 || containerPrefixed) return null
      return codeContent(doc, lines, contentIndexes, fenced)
    },
  }
}

/** 把内容相对偏移的高亮区间映射回文档偏移（按段切分，绝不跨段线性外推）。 */
function pushHighlightSpans(
  specs: DecorationSpec[],
  spans: readonly { readonly from: number; readonly to: number; readonly className: string }[],
  segments: CodeContent['segments'],
): void {
  for (const span of spans) {
    for (const segment of segments) {
      if (segment.length === 0) continue
      const from = Math.max(span.from, segment.textFrom)
      const to = Math.min(span.to, segment.textFrom + segment.length)
      if (from >= to) continue
      specs.push({
        type: 'mark',
        from: segment.docFrom + (from - segment.textFrom),
        to: segment.docFrom + (to - segment.textFrom),
        className: span.className,
      })
    }
  }
}

/**
 * 代码块染色段拼装的单一真值源（M1-126）：构建路径（`buildBlockDecorations` code
 * case）与裸条目原位升级（`upgradeBareCodeBlocks`）共用同一份——同 parts（其
 * `contentOf` 闭包捕获同一 doc，故「同 doc」由同 block 的 parts 承载）、同 highlight
 * 通道下产出逐位相等，等价性由结构保证而非约定。
 *
 * 返回语义（升级腿据此分流，构建腿只消费数组）：
 * - 数组（可空）＝染色段 specs，追加在结构壳段之后（与构建路径同位同序）；
 *   空数组＝纯文本降级**终态**（无内容/无高亮通道/引用内代码块/降级 spans）。
 * - null＝**非终态**：highlight 未就绪（pending，等下一批装载通知）或提取门拒绝
 *   （交 M1-99 复检链）。构建路径 null 与数组等价处理（都不 push）；升级路径
 *   null＝保持裸条目原样。
 *
 * 条件判定顺序与原 code case 内联版逐条对应（`contentIndexes`／`highlight`／
 * `containerPrefixed`／`extractGateOf`），phase 计时与 `recordHighlightInitiated`
 * 位置原样保留——升级腿的染色工作量照实计入 syntaxInvalidate 及其子段。
 */
function codeHighlightSpecsOf(
  block: BlockInfo,
  parts: CodeBlockParts,
  highlight: CodeHighlighter | undefined,
  extractGateOf: ((block: BlockInfo) => boolean) | undefined,
): readonly DecorationSpec[] | null {
  if (parts.contentIndexes.length === 0) return []
  if (!highlight) return []
  if (parts.containerPrefixed) return []
  if (extractGateOf?.(block)) return null
  const tExtract = phaseBegin('codeExtract')
  const content = parts.contentOf()
  phaseEnd('codeExtract', tExtract)
  if (!content || content.text.length === 0) return []
  const tHigh = phaseBegin('lezerHighlight')
  const spans = highlight(block.attrs.lang ?? '', content.text, block)
  phaseEnd('lezerHighlight', tHigh)
  recordHighlightInitiated()
  if (!spans) return null
  const out: DecorationSpec[] = []
  pushHighlightSpans(out, spans, content.segments)
  return out
}

/** 条目 specs 里是否已有语法染色 mark（`cm-md-syn-*`）。裸判定与恢复链同源（M1-103）。 */
function hasSynMark(specs: readonly DecorationSpec[]): boolean {
  return specs.some(
    (s) =>
      typeof (s as { className?: unknown }).className === 'string' &&
      (s as { className: string }).className.startsWith('cm-md-syn-'),
  )
}

/**
 * 本次构建产物是否裸代码块条目（M1-126）：是则返回块引用（put 第 6 参，入裸索引
 * 等 `upgradeBareCodeBlocks` 升级），否则 null（终态，不入索引）。
 * - 活动块（光标所在、显示源码）不入：源码态天然无染色，也不该被升级改写；
 * - 非 code 块不入（键首段判别，同 `invalidateCodeBlocks` 前缀口径）；
 * - specs 已含 syn mark（构建时就拿到了染色）不入——已是彩条目终态。
 */
function bareCodeBlockOf(
  key: string,
  active: number,
  specs: readonly DecorationSpec[],
  block: BlockInfo,
): BlockInfo | null {
  if (active !== 0) return null
  if (key.slice(0, key.indexOf('\u0000')) !== 'code') return null
  if (hasSynMark(specs)) return null
  return block
}

/**
 * Setext 标题的下划线行（`===` / `---`）。
 *
 * 判据是块覆盖的行：标题块的最后一行只有 `=+` 或 `-+`。ATX 标题块永远只覆盖一行，
 * 不会误判；hr 是独立块，也不在这个函数的作用域里。
 */
function setextUnderlineOf(
  doc: string,
  block: { from: number; to: number },
): { from: number; to: number } | null {
  const lines = linesOf(doc, block.from, block.to)
  if (lines.length < 2) return null
  const last = lines[lines.length - 1]
  return /^ {0,3}(?:=+|-+)\s*$/.test(doc.slice(last.from, last.to)) ? last : null
}

/** `[TOC]` 单独一行的判据：段落源码 trim 后严格等于 `[toc]`（大小写不敏感）。 */
const TOC_LINE = /^\[toc\]$/i

/**
 * `[TOC]` 只认**顶层段落**（M0-33，Architect 2026-11-13 裁定）：容器内（引用/列表项）的
 * `[TOC]` 是普通段落，源码可见，不产生 nav——否则整行替换会把 `>` / `-` / `1.` 标记
 * 一起吃掉，用户写的容器结构凭空消失。`depth` 语义见 `scan.ts`：祖先容器个数，顶层 0；
 * scan 对顶层段落恒产 0，发现不为 0 先报 Architect，不在这里打补丁。
 */
function isTocBlock(doc: string, block: BlockInfo): boolean {
  if (block.kind !== 'paragraph') return false
  if (block.depth !== 0) return false
  return TOC_LINE.test(doc.slice(block.from, block.to).trim())
}

/**
 * 去掉 `[from, to)` 里的隐藏区间，得到「用户能看到的文本」。
 *
 * `start` 是**调用方给的游标**：`hides` 按文档顺序排好，标题也按文档顺序扫，
 * 于是每条隐藏区间整帧只被跳过一次（O(整篇) 而不是 O(标题数 × 隐藏数)）。
 * 1 万行文档实测：逐条从 0 线性找 = 144 ms/帧，带游标后降到毫秒级。
 */
function visibleSlice(
  doc: string,
  from: number,
  to: number,
  hides: readonly { from: number; to: number }[],
  start = 0,
): string {
  let out = ''
  let pos = from
  for (let i = start; i < hides.length; i += 1) {
    const hide = hides[i]!
    if (hide.to <= pos) continue
    if (hide.from >= to) break
    if (hide.from > pos) out += doc.slice(pos, Math.min(hide.from, to))
    if (hide.to > pos) pos = Math.min(hide.to, to)
    if (pos >= to) break
  }
  if (pos < to) out += doc.slice(pos, to)
  return out
}

/**
 * `[TOC]` 的目录数据（M0-24）：同一帧的块扫描 + 行内隐藏区间，**不另跑解析器**。
 *
 * 为什么不用 `buildOutline(ast)`：那需要 remark AST，实测 1 万行文档一次 `parseDocument`
 * 约 **1.5 s**（lezer 全量解析约 90–130 ms），放在每次 docChanged 上等于每次敲键冻住。
 * 层级/文本与 `buildOutline` 的口径对齐由 `toc.test.ts` 的 fixture 对比钉住；导出侧
 * 仍用 `buildOutline`/`headingIds`，类名契约（`.md-toc*`/`data-level`）两边共用。
 */
function tocItemsOf(
  doc: string,
  blocks: readonly BlockInfo[],
  hides: readonly { from: number; to: number }[],
): TocItem[] {
  const items: TocItem[] = []
  // 隐藏区间与标题都按文档顺序，游标只向前走（见 `visibleSlice` 的 `start`）。
  let hideCursor = 0
  for (const block of blocks) {
    if (block.kind !== 'heading') continue
    while (hideCursor < hides.length && hides[hideCursor]!.to <= block.from) hideCursor += 1
    const level = block.attrs.level ?? 1
    const underline = setextUnderlineOf(doc, block)
    // Setext 的下划线行不属于标题文本；ATX 的 `#` 由行内隐藏区间去掉（无树时下面的正则兜底）。
    const to = underline ? underline.from : block.to
    let text = visibleSlice(doc, block.from, to, hides, hideCursor)
    if (underline == null) text = text.replace(/^ {0,3}#{1,6}[ \t]*/, '').replace(/[ \t]+#+[ \t]*$/, '')
    text = text.replace(/\s+/g, ' ').trim()
    // 空标题不进目录（与 `buildOutline` 一致：空标题占 id 但不进树）。
    if (text === '') continue
    items.push({ level, text, from: block.from })
  }
  return items
}

/** 围栏行 info string 的范围（```js 里的 `js`）；没有 info string 返回 null。 */
export function fenceInfoRange(doc: string, block: BlockInfo): { from: number; to: number } | null {
  const lineEnd = lineEndAt(doc, block.from)
  const line = doc.slice(block.from, lineEnd)
  const match = /^ {0,3}(?:`{3,}|~{3,})(.*)$/.exec(line)
  const rest = match?.[1] ?? ''
  const text = rest.trim()
  if (!text) return null
  const from = block.from + line.length - rest.length + (rest.length - rest.trimStart().length)
  return { from, to: from + text.length }
}

function closestAncestor(
  node: ReturnType<SyntaxTree['resolve']>,
  name: string,
): ReturnType<SyntaxTree['resolve']> | null {
  let current = node.parent
  while (current) {
    if (current.name === name) return current
    current = current.parent
  }
  return null
}

function childNode(
  node: ReturnType<SyntaxTree['resolve']>,
  name: string,
): ReturnType<SyntaxTree['resolve']> | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) return child
  }
  return null
}

/**
 * 内联链接 `[t](url)` 的**目标** URL：Link 直接子节点里、文本 `(` 的 LinkMark 之后的
 * 第一个 URL。链接**标签文本**里的裸 URL（M0-29，`[see https://x](https://y)`）也在
 * `](` 之前、同样挂 Link 下——只靠「有没有 Link 祖先」无法区分两者。
 */
function inlineLinkDestination(
  link: ReturnType<SyntaxTree['resolve']>,
  doc: string,
): ReturnType<SyntaxTree['resolve']> | null {
  let afterParen = false
  for (let child = link.firstChild; child; child = child.nextSibling) {
    if (!afterParen) {
      if (child.name === 'LinkMark' && doc.slice(child.from, child.to) === '(') afterParen = true
      continue
    }
    if (child.name === 'URL') return child
  }
  return null
}

/** 链接/图片的前两个 `LinkMark`（`[`…`]` / `![`…`]`）。 */
function linkMarkPair(
  node: ReturnType<SyntaxTree['resolve']>,
): [
  ReturnType<SyntaxTree['resolve']> | null,
  ReturnType<SyntaxTree['resolve']> | null,
] {
  let open: ReturnType<SyntaxTree['resolve']> | null = null
  let close: ReturnType<SyntaxTree['resolve']> | null = null
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name !== 'LinkMark') continue
    if (!open) open = child
    else if (!close) close = child
  }
  return [open, close]
}

/**
 * 引用式链接/图片的标签定稿（（十八）：原 `referenceTarget` 的标签半边）。
 *
 * `LinkLabel` 内文 unescape 后为空 → 折叠式 `[label][]` 回退到两个 LinkMark 之间的文本；
 * 只有**空串**才回退；`[text][ ]` 这种「原文非空、归一化后为空」在 CommonMark 里是
 * 字面量（QA 2026-11-12 实探）→ `lookup: false`，assemble 不查表、保持源码。
 * 返回的 `label` 未归一化，入 span 前要过 `normalizeLinkLabel`。
 */
function linkLabelOf(
  node: ReturnType<SyntaxTree['resolve']>,
  doc: string,
): { label: string; lookup: boolean } {
  const labelNode = childNode(node, 'LinkLabel')
  let label = labelNode ? unescapeMarkdownText(doc.slice(labelNode.from + 1, labelNode.to - 1)) : ''
  if (label === '') {
    const [open, close] = linkMarkPair(node)
    label = open && close && close.from > open.to ? unescapeMarkdownText(doc.slice(open.to, close.from)) : ''
  } else if (label.trim() === '') {
    return { label, lookup: false }
  }
  return { label, lookup: true }
}

/** 链接样式统一挂 `data-href` / `title`（标题暂用 href，与 M0-20 口径一致）。 */
function linkAttributes(href: string): MarkAttributes {
  return { 'data-href': href, title: href }
}

/**
 * 链接目标（M0-20 CI-5 / GF-4）：`<a@b.com>` 这类不带 scheme 的邮箱自动链接补 `mailto:`；
 * 写了 `mailto:a@b.com` 的原样保留，绝不改写用户写的 scheme。
 */
function linkTarget(raw: string): string {
  if (raw.includes('@') && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw)) return `mailto:${raw}`
  return raw
}

/**
 * 块根（（十八））：`resolveInner` 落点向上爬到**最外层**与块区间完全一致的节点。
 * 单块文档里 Document 与叶子同区间——取最外层，扫到的行内节点集合不变；
 * 对不上任何节点（非叶块、树的缺口）返回 null，调用方出空 span。
 */
function blockRootOf(
  tree: SyntaxTree,
  block: { readonly from: number; readonly to: number },
): ReturnType<SyntaxTree['resolve']> | null {
  let best: ReturnType<SyntaxTree['resolve']> | null = null
  for (
    let node: ReturnType<SyntaxTree['resolve']> | null = tree.resolveInner(block.from, 1);
    node != null;
    node = node.parent
  ) {
    if (node.from === block.from && node.to === block.to) best = node
  }
  return best
}

/**
 * M1-239：无 dest Image 的宽度尾串探测（`](dest =W)`）。`@lezer/markdown` 对
 * `![alt](dest =W)` 只认出无 dest 的 `![alt]`（URL 子节点缺失，`(dest =W)` 落裸
 * 文本），宽度图因此进不了 image widget 通道——这里探出尾串终点，切片交
 * markdown-core（语法唯一真相）判定。`]` 后必须紧邻 `(`（与 markdown-core 语法
 * 一致：`](` 之间不容空白）；bare dest 允许平衡括号，扫到深度归零的 `)`；遇换行
 * 未闭合即放弃（构造不容换行）。node 是 `![a]` 段，node.to 即 `]` 之后。
 */
function widthTailEndOf(node: SyntaxNode, doc: string): number | null {
  if (doc[node.to] !== '(') return null
  let depth = 1
  for (let i = node.to + 1; i < doc.length; i++) {
    const ch = doc[i]
    if (ch === '\n') return null
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth === 0) return i + 1
    }
  }
  return null
}

/**
 * M1-239：mdast 片段里找第一个 image 节点。原样返回节点本身——宽度判定走
 * `imageWidthOf`（读 `node.data.mdImageWidth` 契约，副本拿不到 data）；结构化判定
 * 不 import mdast，editor-core 不新增依赖面。合成与写回共用。
 */
export function firstImageNodeOf(node: unknown): unknown {
  if (typeof node !== 'object' || node === null) return null
  const shaped = node as { type?: unknown; children?: unknown }
  if (shaped.type === 'image') return node
  if (Array.isArray(shaped.children)) {
    for (const child of shaped.children) {
      const hit = firstImageNodeOf(child)
      if (hit) return hit
    }
  }
  return null
}

/**
 * M1-239：image 节点的 alt/url 结构化提取（写回序列化用；实体解码语义归
 * markdown-core 的 parse，这里只搬运）。url 缺失返回 null。
 */
export function imageAltUrlOf(node: unknown): { alt: string | null; url: string } | null {
  if (typeof node !== 'object' || node === null) return null
  const shaped = node as { url?: unknown; alt?: unknown }
  if (typeof shaped.url !== 'string') return null
  return { url: shaped.url, alt: typeof shaped.alt === 'string' ? shaped.alt : null }
}

/**
 * 单块行内扫描（ADR-0001 修订（十八）①）：只走**本块子树**，产块内相对偏移的
 * 未解析 span；全篇 `collectInline` 退出每键路径，行内只在块级缓存 miss 时重扫。
 * 引用式链接/图片不查 `references`（（十七）②不变式）：记未解析 span，assemble
 * 每帧查表；内联链接/自动链接/裸 URL 的 href 来自块内文本，直接定稿进 mark。
 * 与活动判定无关——活动块的 span 照常产出（`[TOC]` 聚合要用），过滤归 assemble。
 * M0-35：门是 `INLINE_SCAN_KINDS`（叶块 + `table`）——活动表格的形态类同源产出；
 * 表格 span 的消费判定（非活动跳过、活动只取 marks + 命中 refs 的 mark）归 assemble。
 */
function collectBlockInline(
  block: BlockInfo,
  doc: string,
  tree: SyntaxTree | undefined,
): BlockInlineSpans {
  if (!tree || !INLINE_SCAN_KINDS.has(block.kind)) return EMPTY_SPANS
  const root = blockRootOf(tree, block)
  if (!root) return EMPTY_SPANS
  const off = block.from
  const hides: { from: number; to: number }[] = []
  const marks: { from: number; to: number; className: string; attributes?: MarkAttributes }[] = []
  const images: { from: number; to: number; alt: { from: number; to: number } | null; src: string }[] = []
  const entities: { from: number; to: number; text: string }[] = []
  // 去重键用数字而不是 `${from}:${to}` 字符串（M0-32）。块内去重与旧全篇去重等价：
  // 叶块互不重叠，跨块区间永不相同；块内先后序即文档序。
  const KEY_SCALE = 0x4000000
  const seenHide = new Set<number>()
  const seenMark = new Map<string, Set<number>>()

  const hide = (from: number, to: number): void => {
    if (to <= from) return
    const key = (from - off) * KEY_SCALE + (to - off)
    if (seenHide.has(key)) return
    seenHide.add(key)
    hides.push({ from: from - off, to: to - off })
  }

  const mark = (from: number, to: number, className: string, attributes?: MarkAttributes): void => {
    if (to <= from) return
    let seen = seenMark.get(className)
    if (!seen) {
      seen = new Set<number>()
      seenMark.set(className, seen)
    }
    const key = (from - off) * KEY_SCALE + (to - off)
    if (seen.has(key)) return
    seen.add(key)
    marks.push(
      attributes
        ? { from: from - off, to: to - off, className, attributes }
        : { from: from - off, to: to - off, className },
    )
  }

  // 引用式链接：一个 Link 节点一条未解析 span，LinkMark/LinkTitle/LinkLabel 各子节点
  // 往里追加待隐藏区间（键 = Link 起点，一次扫描内稳定；先触到的子节点定标签）。
  const pendingRefs = new Map<
    number,
    { span: InlineRefSpan; mutable: { from: number; to: number }[] }
  >()
  const refOf = (
    link: ReturnType<SyntaxTree['resolve']>,
  ): { span: InlineRefSpan; mutable: { from: number; to: number }[] } => {
    let entry = pendingRefs.get(link.from)
    if (!entry) {
      const { label, lookup } = linkLabelOf(link, doc)
      const mutable: { from: number; to: number }[] = []
      entry = {
        span: {
          kind: 'link',
          linkFrom: link.from - off,
          linkTo: link.to - off,
          hides: mutable,
          alt: null,
          label: normalizeLinkLabel(label),
          lookup,
        },
        mutable,
      }
      pendingRefs.set(link.from, entry)
    }
    return entry
  }
  const imageRefs: InlineRefSpan[] = []
  // 图片单位区间（M1-69）：与 images 一一对应（只收内联图片），单位＝最外层包裹
  // Link（`[![a](u)](U)` 整段算一个单位），无包裹就是 Image 本身；独占段判定用。
  const imageUnits: { from: number; to: number }[] = []

  // 同一趟遍历顺手收齐公式 / 行内 HTML 需要的东西（M0-32）：段落与两套「不透明范围」。
  // 旧实现每样各走一遍树（共 5 趟），1 万行文档上光是遍历就几十毫秒。
  // 块内只有根这一个 Paragraph（标题块没有，公式/行内 HTML 本来就不扫标题）。
  const paragraphs: { from: number; to: number }[] = []
  // 任务项块的根是 `Task` 节点（M1-136）：行内公式/HTML 的文本扫描吃「段落区间」，
  // 块根不是 Paragraph 名时用块根补位（Task 子树里没有 Paragraph 名节点，不会与
  // 下面 iterate 的收集重复；普通 paragraph 块根名就是 Paragraph，不走这条）。
  if (block.kind === 'paragraph' && root.name !== 'Paragraph') {
    paragraphs.push({ from: root.from, to: root.to })
  }
  const mathOpaque: { from: number; to: number }[] = []
  const htmlOpaque: { from: number; to: number }[] = []

  root.cursor().iterate((ref) => {
      // 先按名字分流（`ref.name` 不造 SyntaxNode）：绝大多数节点（Text、行内容器）到这就结束，
      // 只有下面这 15 种才需要 `ref.node` 与父节点链。
      const name = ref.name
      if (name === 'Paragraph') paragraphs.push({ from: ref.from, to: ref.to })
      if (MATH_OPAQUE.has(name)) mathOpaque.push({ from: ref.from, to: ref.to })
      if (HTML_OPAQUE.has(name)) htmlOpaque.push({ from: ref.from, to: ref.to })
      if (!INLINE_HANDLED.has(name)) return
      const node = ref.node
      switch (name) {
        case 'HeaderMark': {
          const parent = node.parent
          // Setext 的 HeaderMark 是下划线整行，隐藏需要整行 replace，留给 M0-1。
          if (!parent || !parent.name.startsWith('ATXHeading')) break
          const following = doc[node.to] === ' ' ? node.to + 1 : node.to
          hide(node.from, following)
          break
        }
        case 'HardBreak': {
          // 行尾 `\` 或两个以上空格。lezer 的节点范围**含换行**（`a\\\nb` → `\\\n`），
          // 直接隐藏会吞掉换行、把两行并成一行，必须剥掉尾部 `\r?\n` 再隐藏。
          let to = node.to
          if (to > node.from && doc[to - 1] === '\n') to -= 1
          if (to > node.from && doc[to - 1] === '\r') to -= 1
          hide(node.from, to)
          break
        }
        case 'EmphasisMark': {
          const parent = node.parent
          if (!parent) break
          if (parent.name === 'StrongEmphasis') {
            hide(node.from, node.to)
            mark(parent.from, parent.to, 'cm-md-strong')
          } else if (parent.name === 'Emphasis') {
            hide(node.from, node.to)
            mark(parent.from, parent.to, 'cm-md-em')
          }
          break
        }
        case 'StrikethroughMark': {
          const parent = node.parent
          if (parent?.name !== 'Strikethrough') break
          hide(node.from, node.to)
          mark(parent.from, parent.to, 'cm-md-strike')
          break
        }
        case 'HighlightMark': {
          const parent = node.parent
          if (parent?.name !== 'Highlight') break
          hide(node.from, node.to)
          mark(parent.from, parent.to, 'cm-md-highlight')
          break
        }
        // m1-287 上标／下标：位移类挂**父节点整段**（与高亮同型——类名要覆盖内容本体，
        // 定界符由上面两条 hide 吃掉，视觉上只剩缩小并移位的正文）。
        // 跨行不配对时树里根本没有节点（`supersub.ts` 的扫描遇空白/换行即放弃），
        // 所以「不配对不得隐藏定界符」由树形状保证，这里不需要额外判据。
        case 'SuperscriptMark': {
          const parent = node.parent
          if (parent?.name !== 'Superscript') break
          hide(node.from, node.to)
          mark(parent.from, parent.to, 'cm-md-sup')
          break
        }
        case 'SubscriptMark': {
          const parent = node.parent
          if (parent?.name !== 'Subscript') break
          hide(node.from, node.to)
          mark(parent.from, parent.to, 'cm-md-sub')
          break
        }
        case 'CodeMark': {
          const parent = node.parent
          if (parent?.name !== 'InlineCode') break
          hide(node.from, node.to)
          mark(parent.from, parent.to, 'cm-md-code-inline')
          break
        }
        case 'LinkMark':
        case 'LinkTitle': {
          const link = closestAncestor(node, 'Link')
          if (!link) break
          // M0-29：href 取 `(` 之后的目标 URL——childNode 取首个，标签里带裸 URL 时会取错。
          const urlNode = inlineLinkDestination(link, doc)
          // 内联链接（`[t](url)`）：href 在本块文本里，这里直接定稿（组装期不再动）。
          if (urlNode) {
            hide(node.from, node.to)
            mark(link.from, link.to, 'cm-md-link', linkAttributes(doc.slice(urlNode.from, urlNode.to)))
            break
          }
          // 引用式链接（（十七）②不变式）：不查 `references`，记未解析 span；
          // LinkMark / LinkTitle 往里追加待隐藏区间，命中与否归 assemble 每帧查表。
          refOf(link).mutable.push({ from: node.from - off, to: node.to - off })
          break
        }
        case 'LinkLabel': {
          // 引用式链接的 `[label]` 外壳（含折叠式 `[label][]`）；内联链接没有 LinkLabel
          // 子节点，图片引用的 LinkLabel 由 Image 分支整段处理（Image 不叫 Link）。
          const link = closestAncestor(node, 'Link')
          if (!link) break
          if (childNode(link, 'URL')) break
          refOf(link).mutable.push({ from: node.from - off, to: node.to - off })
          break
        }
        case 'URL': {
          const link = closestAncestor(node, 'Link')
          if (link) {
            // M0-29：链接**标签文本**里的裸 URL 同样挂 Link 下，但不是目标——
            // 按裸 URL 样式处理（只挂样式、不 hide 字符），别吃掉标签文本。
            // 目标判定按区间：cursor.node 与导航所得是不同包装实例，不能比引用。
            const dest = inlineLinkDestination(link, doc)
            if (!dest || dest.from !== node.from || dest.to !== node.to) {
              const href = linkTarget(doc.slice(node.from, node.to))
              mark(node.from, node.to, 'cm-md-link', { 'data-href': href, title: href })
              break
            }
            // `[t](url)` 的目标：外层的 mark 由 LinkMark 分支出（同一区间会被去重），这里只藏 URL。
            hide(node.from, node.to)
            const href = doc.slice(node.from, node.to)
            mark(link.from, link.to, 'cm-md-link', { 'data-href': href, title: href })
            break
          }
          // 自动链接交给 Autolink 分支（那里还要藏尖括号）、图片目标交给 Image 分支；
          // 两处都不能重复出链接标记。
          if (closestAncestor(node, 'Autolink')) break
          if (closestAncestor(node, 'Image')) break
          // 定义行（`[a]: url`）的目标不是正文裸 URL：整行由 M0-21 的定义行分支隐藏。
          if (closestAncestor(node, 'LinkReference')) break
          // GF-4 裸 URL：GFM 会给它一个 URL 节点，但**没有 Link 父节点**（旧代码在这里 break，
          // 裸 URL 就原样露出）。只挂样式，不 hide 任何字符。
          const href = linkTarget(doc.slice(node.from, node.to))
          mark(node.from, node.to, 'cm-md-link', { 'data-href': href, title: href })
          break
        }
        case 'Autolink': {
          // CI-5 `<https://x>` / `<mailto:a@b>` / `<a@b>`：lezer 结构是
          // LinkMark(`<`) URL LinkMark(`>`)。只藏两个尖括号，整段按链接样式（与链接同一套 token）。
          const urlNode = childNode(node, 'URL')
          const raw = urlNode
            ? doc.slice(urlNode.from, urlNode.to)
            : doc.slice(node.from, node.to).replace(/^<|>$/g, '')
          const href = linkTarget(raw)
          if (doc[node.from] === '<') hide(node.from, node.from + 1)
          const last = node.to - 1
          if (last > node.from && doc[last] === '>') hide(last, node.to)
          mark(node.from, node.to, 'cm-md-link', { 'data-href': href, title: href })
          break
        }
        case 'Escape': {
          // CI-7 反斜杠转义：只藏 `\` 本身，被转义的字符原样留下（`\*x\*` → `*x*`，不成斜体）。
          // 行尾 `\` 是 HardBreak 节点，不进这里（M0-17 已处理，别重复藏）。
          if (doc[node.from] === '\\') hide(node.from, node.from + 1)
          break
        }
        case 'Entity': {
          // CI-8：已知实体换成解码字符（marker），未知实体**保持源码**（不吞字）。
          // 解码规则单点在 markdown-core，这里只消费结果。
          const decoded = decodeCharacterReference(doc.slice(node.from, node.to))
          if (decoded != null) {
            entities.push({ from: node.from - off, to: node.to - off, text: decoded })
          }
          break
        }
        case 'Image': {
          // `![alt](url "title")`：lezer 结构是 LinkMark(`![`) alt LinkMark(`]`) LinkMark(`(`) URL LinkTitle? LinkMark(`)`)。
          // 降级时只需要「alt 区间」：`![` 之前到 alt 头、alt 尾到 `)` 全部隐藏。
          const linkMarks: { from: number; to: number }[] = []
          let urlNode: ReturnType<SyntaxTree['resolve']> | null = null
          for (let child = node.firstChild; child; child = child.nextSibling) {
            if (child.name === 'LinkMark') linkMarks.push({ from: child.from, to: child.to })
            else if (child.name === 'URL') urlNode = child
          }
          const open = linkMarks[0]
          const close = linkMarks[1]
          const alt =
            open && close && close.from > open.to ? { from: open.to, to: close.from } : null
          // 内联图片：src 在本块文本里，整段由 image widget 接管，这里定稿。
          if (urlNode) {
            // 单位区间（M1-69）：祖先链每遇一个 Link 覆盖一次，最外层包裹最后胜出；
            // 无包裹保持 Image 本身。
            let unitFrom = node.from
            let unitTo = node.to
            for (let p = node.parent; p; p = p.parent) {
              if (p.name === 'Link') {
                unitFrom = p.from
                unitTo = p.to
              }
            }
            images.push({
              from: node.from - off,
              to: node.to - off,
              alt: alt ? { from: alt.from - off, to: alt.to - off } : null,
              src: doc.slice(urlNode.from, urlNode.to),
            })
            imageUnits.push({ from: unitFrom - off, to: unitTo - off })
            break
          }
          // M1-239：宽度尾串合成。无 dest Image + 紧邻 `(` 的尾串，切片交
          // markdown-core parseFragment（语法唯一真相），imageWidthOf 命中才把
          // 区间扩到尾串合成——不命中一律落 imageRefs 回退路径，现状一字不变。
          const tailEnd = widthTailEndOf(node, doc)
          if (tailEnd != null) {
            const image = firstImageNodeOf(parseFragment(doc.slice(node.from, tailEnd)))
            const altUrl = image != null ? imageAltUrlOf(image) : null
            if (altUrl && imageWidthOf(image as { data?: unknown }) != null) {
              // 单位区间随合成区间走（M1-69 独占段判定按单位算块内前后空白）；
              // 外层 Link 包裹与 urlNode 路径同口径：Link 存在时单位取 Link 全区间。
              let unitFrom = node.from
              let unitTo = tailEnd
              for (let p = node.parent; p; p = p.parent) {
                if (p.name === 'Link') {
                  unitFrom = p.from
                  unitTo = p.to
                }
              }
              images.push({
                from: node.from - off,
                to: tailEnd - off,
                alt: alt ? { from: alt.from - off, to: alt.to - off } : null,
                src: altUrl.url,
              })
              imageUnits.push({ from: unitFrom - off, to: unitTo - off })
              break
            }
          }
          // 图片引用 `![alt][img]`（（十七）②不变式）：不查 `references`，记未解析 span；
          // 命中与否归 assemble 每帧查表，查不到保留源码、不渲染空图。
          const { label, lookup } = linkLabelOf(node, doc)
          imageRefs.push({
            kind: 'image',
            linkFrom: node.from - off,
            linkTo: node.to - off,
            hides: [],
            alt: alt ? { from: alt.from - off, to: alt.to - off } : null,
            label: normalizeLinkLabel(label),
            lookup,
          })
          break
        }
        default:
          break
      }
  })

  // 公式 / 行内 HTML 在绝对坐标上扫描（扫描器是纯文本函数，吃绝对段落/不透明区间），
  // 这里统一转块内相对偏移。
  const math = collectInlineMath(doc, paragraphs, mathOpaque).map((span) => ({
    from: span.from - off,
    to: span.to - off,
    tex: span.tex,
  }))
  const html = collectInlineHtml(doc, paragraphs, htmlOpaque).map((span) => ({
    ...span,
    from: span.from - off,
    to: span.to - off,
  }))

  // 引用式 span 定稿：`hides` 拷贝一份固化（span 里存的是扫描期可变数组，缓存条目要共享）。
  // 链接按 Link 首次触达序 = 文档序，图片追加在后；assemble 侧按 kind 分流。
  const refs: InlineRefSpan[] = [...pendingRefs.values()].map((entry) => ({
    ...entry.span,
    hides: [...entry.span.hides],
  }))
  refs.push(...imageRefs)

  // 独占段判定（M1-69 / ADR-0013 修订节条款 1）：paragraph 块内恰一个图片单位、且
  // 单位区间外（块内前后）全空白 → 该图整段升格块级。严格限 paragraph：heading 内
  // 独占图不升（ADR 拒绝项）；引用式图片不进 images，天然不升；多图段落不升。
  let soleImage: { from: number; to: number } | null = null
  if (block.kind === 'paragraph' && images.length === 1 && imageUnits.length === 1) {
    const unit = imageUnits[0]!
    const image = images[0]!
    const before = doc.slice(block.from, block.from + unit.from)
    const after = doc.slice(block.from + unit.to, block.to)
    if (before.trim() === '' && after.trim() === '') {
      soleImage = { from: image.from, to: image.to }
    }
  }

  return { hides, marks, images, math, html, entities, refs, soleImage }
}

/** 段落内的 `$…$`：在「不透明范围」之外的文本缺口里配对，规则由 markdown-core 单点定义。 */
function collectInlineMath(
  doc: string,
  paragraphs: readonly { from: number; to: number }[],
  opaque: readonly { from: number; to: number }[],
): { from: number; to: number; tex: string }[] {
  const math: { from: number; to: number; tex: string }[] = []
  // 段落互不重叠 → 游标只前进，归并代价 O(段落数 + 范围数)。
  let next = 0
  for (const para of paragraphs) {
    while (next < opaque.length && opaque[next].to <= para.from) next += 1
    // `$$…$$` 整块公式由块级 widget 处理，里面残留的 `$` 不配对。
    if (isMathBlockSource(doc.slice(para.from, para.to))) continue

    let cursor = para.from
    const scanGap = (to: number): void => {
      if (to <= cursor) return
      for (const span of scanInlineMath(doc.slice(cursor, to))) {
        math.push({ from: cursor + span.from, to: cursor + span.to, tex: span.tex })
      }
    }
    for (let i = next; i < opaque.length; i += 1) {
      const range = opaque[i]
      if (range.from >= para.to) break
      if (range.from > cursor) scanGap(range.from)
      cursor = Math.max(cursor, range.to)
    }
    scanGap(para.to)
  }
  return math
}

/** 段落内的行内 HTML：在「不透明范围」之外的文本缺口里做平衡标签配对。 */
function collectInlineHtml(
  doc: string,
  paragraphs: readonly { from: number; to: number }[],
  opaque: readonly { from: number; to: number }[],
): InlineHtmlSpan[] {
  const spans: InlineHtmlSpan[] = []
  let next = 0
  for (const para of paragraphs) {
    while (next < opaque.length && opaque[next].to <= para.from) next += 1
    let cursor = para.from
    const scanGap = (to: number): void => {
      if (to <= cursor) return
      for (const span of scanInlineHtml(doc.slice(cursor, to))) {
        spans.push({ ...span, from: cursor + span.from, to: cursor + span.to })
      }
    }
    for (let i = next; i < opaque.length; i += 1) {
      const range = opaque[i]
      if (range.from >= para.to) break
      if (range.from > cursor) scanGap(range.from)
      cursor = Math.max(cursor, range.to)
    }
    scanGap(para.to)
  }
  return spans
}

/** 块级 widget 的 kind 映射；围栏代码块只有 mermaid 是 widget。 */
export function blockWidgetKind(block: BlockInfo): WidgetKind | null {
  switch (block.kind) {
    case 'table':
      return 'table'
    case 'html':
      return 'html'
    case 'mathBlock':
      return 'math-block'
    case 'code':
      return (block.attrs.lang ?? '').toLowerCase() === 'mermaid' ? 'mermaid' : null
    default:
      return null
  }
}

export function widgetAvailable(widgets: WidgetRegistry, kind: WidgetKind): boolean {
  return isUsableDescriptor(widgets.get(kind), kind)
}

/**
 * 列表项嵌套层级（1 基，上限 8）：数祖先里的 `list` 块。
 *
 * `BlockInfo` 是扁平序列 + 包含关系（容器在子块之前），用包含栈还原祖先链，
 * 不要求调用方额外给父指针。层级只影响缩进（M0-10 主题），不改隐藏行为。
 *
 * 不用现成的 `BlockInfo.depth`：depth 数的是**所有**祖先容器，引用里的列表会变成 2 层，
 * 缩进就错了；这里只数 `list` 祖先（嵌套引用不叠加层级），是两套口径。
 */
function listLevels(blocks: readonly BlockInfo[]): Map<number, number> {
  const levels = new Map<number, number>()
  const stack: BlockInfo[] = []
  blocks.forEach((block, index) => {
    while (stack.length > 0) {
      const top = stack[stack.length - 1]
      if (top.from <= block.from && block.to <= top.to) break
      stack.pop()
    }
    if (block.kind === 'listItem') {
      let level = 0
      for (const ancestor of stack) if (ancestor.kind === 'list') level += 1
      levels.set(index, Math.min(Math.max(level, 1), 8))
    }
    stack.push(block)
  })
  return levels
}

/** spec 排序键：原 `buildDecorations` 尾部整体 sort 的口径，现在是拼接归并的口径。 */
const SPEC_ORDER: Record<DecorationSpec['type'], number> = {
  // 整块隐藏要在同起点的行类之前设定，行类才落得进被保留的那一行。
  blockHide: 0,
  hide: 1,
  mark: 2,
  line: 3,
  marker: 4,
  widget: 5,
  toc: 6,
  atomic: 7,
}

const specCompare = (a: DecorationSpec, b: DecorationSpec): number =>
  a.from - b.from || SPEC_ORDER[a.type] - SPEC_ORDER[b.type] || a.to - b.to

/**
 * 单块装饰上下文（ADR-0001 十六 ③）：文档级预计算结果的只读快照，同一帧内所有块共享。
 * `buildBlockDecorations` 必须是 (block, ctx) → specs 的纯函数——结果与其它块何时计算、
 * ctx 是共享还是现建无关；缓存（preview.ts 的 StateField）只建在它之上，
 * 所以这里不许出现任何跨块可变状态。
 */
export interface BlockDecorationContext {
  readonly doc: string
  /** 与 `doc` 同源的块序列（文档序，容器块先于其子块）。 */
  readonly blocks: readonly BlockInfo[]
  /** 已过滤非有限值的选区；块活动判定与定义行判定共用这一份。 */
  readonly selection: readonly SelectionRange[]
  readonly widgets: WidgetRegistry
  /** 代码块语法高亮；不注入则不出高亮（纯文本壳）。 */
  readonly highlight?: CodeHighlighter
  /**
   * 提取门判谓词（M1-103 笔B）：true＝门拒帧，`buildBlockDecorations` 据此整帧跳过
   * 代码块内容提取与高亮调用（提取结果本来就会被门拒的 highlight 丢弃）。与
   * `BuildDecorationsInput.extractGateOf` 同源；缺省＝不判门（提取照旧）。
   */
  readonly extractGateOf?: (block: BlockInfo) => boolean
  /**
   * lezer 语法树（与 `doc` 同源）：`[TOC]` 聚合按标题块现场扫行内 span（（十八）①）。
   * 不给时行内不隐藏（与 `BuildDecorationsInput.tree` 同一降级口径）。
   */
  readonly tree?: SyntaxTree
  /**
   * 文档级引用定义索引（M0-21）。`[TOC]` 聚合与行内引用 span 的每帧解析共用这一份；
   * 缺省 = 引用式链接一律按源码显示（不吞字）。
   */
  readonly references?: ReadonlyMap<string, LinkReference>
  /** 文档级引用定义索引；缺省 = 空（定义行不隐藏，不吞字）。 */
  readonly definitions: readonly LinkDefinition[]
  /** 脚注索引（M0-26）；缺省 = 脚注一律按源码显示。 */
  readonly footnotes?: FootnoteIndex
  /** `[TOC]` 目录项懒聚合：一个文档多个 `[TOC]` 共用同一份，各自渲染、不互相吞并。 */
  readonly tocItems: () => readonly TocItem[]
  /** 块的活动判定（与选区相交；折叠光标取所在块）。 */
  readonly isActiveOf: (block: BlockInfo) => boolean
  /**
   * 表格格内编辑判定（M1-259 B①）：本块处于编辑态时返回 {row, col}，否则 null。
   * 与 `isActiveOf` 分立——编辑态的表格**不发**源码行装饰（活动块的常规路径），
   * 只发带 `tableEdit` 的 widget spec。
   */
  readonly tableEditOf: (block: BlockInfo) => TableCellEditRef | null
  /** 列表项层级（1 起，`listLevels` 的按块视图）；marker spec 的 `level` 用。 */
  readonly listLevelOf: (block: BlockInfo) => number
  /**
   * 引用块的行类发射权：嵌套引用（`> > a`）产出多个 blockquote 块，`cm-md-quote` 行类
   * 只由**没有 blockquote 祖先的外层块**发射——外层的行覆盖内层全部行，等价于旧实现
   * lineClassSeen 跨块去重的结果；内层块对自己的行闭嘴。
   */
  readonly quoteLineEmitOf: (block: BlockInfo) => boolean
  /**
   * 引用块的 marker 发射权：旧实现的 markerSeen 去重按推入序保留**第一个发射者**，
   * 而活动块不发 marker——外层活动时，marker 由内层第一个非活动块接手
   *（parity 语料 doc#1 @0：外层活动、内层非活动，两条 `>` marker 由内层出）。
   * 规则：本块非活动，且它的全部 blockquote 祖先都活动（否则更外层的非活动块先发射）。
   */
  readonly quoteMarkerEmitOf: (block: BlockInfo) => boolean
  /**
   * A2 仪器化缝（M1-89）：拼接段的块流拷贝／sort 计数累加器——缓存路径
   * （`buildDecorationsCached`）把 store 自己传进来，非缓存路径（`buildDecorations`
   * 与测试对拍）不附＝不计。形状与 `DecorationBlockCache` 的两个计数器字段同名，
   * store 结构上直接满足，不引新类型。
   */
  readonly instrument?: {
    assemblerCopiedSpecs: number
    assemblerBlockSortedSpecs: number
  }
  /**
   * A2 排序产物 memo 缝（M1-89）：键 = 块流 specs 原数组引用，值 = 该数组按
   * `specCompare` 排序后的拷贝。缓存路径把 store 的 WeakMap 传进来供拼接段查／
   * 回写；非缓存路径不附＝全部走 miss 拷贝（测试对拍路径行为不变）。约束见
   * `BlockDecorationCache.assemblerSortMemo`。
   */
  readonly sortMemo?: WeakMap<DecorationSpec[], DecorationSpec[]>
  /**
   * M1-103 甲案：列表松紧按**块身份**的视图（`listLoose` 的索引键产物转成块键，
   * `blockDecorationContext` 一次预计算）。归并段可用「迭代面」（切片的块子序列）
   * 遍历而松紧仍按全量块查——切片边界不再错判列表松紧。查不到＝非列表项／无松紧
   * 信息，语义与原索引查表一致。
   */
  readonly looseByBlock: ReadonlyMap<BlockInfo, boolean>
}

/**
 * 从整篇输入预计算单块上下文。开销 = 一次块序列扫描（活动判定、列表层级、引用发射权）。
 * 按 ADR-0001 十六 ②，这些文档级数据照旧每帧整篇算，增量收益在 `buildBlockDecorations`
 * 与按块行内扫描（（十八）①）这两层；`[TOC]` 聚合懒算，只在出现 `[TOC]` 块的帧付费。
 */
export function blockDecorationContext(input: BuildDecorationsInput): BlockDecorationContext {
  const { doc, blocks, widgets, tree, highlight } = input
  const selection = input.selection.filter(
    (range) => Number.isFinite(range.anchor) && Number.isFinite(range.head),
  )
  const active = new Map<BlockInfo, boolean>()
  for (const block of blocks) active.set(block, blockIsActive(block, selection))
  // 格内编辑态（M1-259 B①）：整篇至多一个（StateField 单值），命中块查表 O(1)。
  const tableEdit = input.tableEdit ?? null
  const tableEditTarget =
    tableEdit != null ? blocks.find((b) => b.kind === 'table' && b.from === tableEdit.from && b.to === tableEdit.to) ?? null : null
  const tableEditOf = (block: BlockInfo): TableCellEditRef | null =>
    tableEditTarget === block
      ? { from: tableEdit!.from, to: tableEdit!.to, row: tableEdit!.row, col: tableEdit!.col }
      : null
  const levels = listLevels(blocks)
  const listLevel = new Map<BlockInfo, number>()
  blocks.forEach((block, index) => {
    if (block.kind !== 'listItem') return
    listLevel.set(block, levels.get(index) ?? 1)
  })
  // 引用发射权：blockquote 块按文档序扫一遍（容器先于子块），栈里留下的正是本块的
  // blockquote 祖先链（块嵌套是严格包含或不相交，一次线性扫完成）。
  // 行类归最外层；marker 归最外层的**非活动**块——旧实现的 markerSeen 去重按推入序
  // 保留第一个发射者，而活动块不发 marker，外层活动时由内层第一个非活动块接手。
  const quoteLineEmit = new Set<BlockInfo>()
  const quoteMarkerEmit = new Set<BlockInfo>()
  const quoteStack: BlockInfo[] = []
  for (const block of blocks) {
    if (block.kind !== 'blockquote') continue
    while (quoteStack.length > 0 && quoteStack[quoteStack.length - 1].to < block.from) {
      quoteStack.pop()
    }
    if (quoteStack.length === 0) quoteLineEmit.add(block)
    const ancestorsActive = quoteStack.every((ancestor) => active.get(ancestor) === true)
    if (!active.get(block) && ancestorsActive) quoteMarkerEmit.add(block)
    quoteStack.push(block)
  }
  // 目录项只算一次：一个文档多个 `[TOC]` 共用同一份，各自渲染、不互相吞并。
  // （十八）①：行内 span 改按标题块现场扫（不走块缓存——`[TOC]` 块本身永不入缓存，
  // 聚合只在出现 `[TOC]` 的帧付一次）。直接 hide 加引用命中（`lookup` 且查得到表）的
  // 待隐藏区间，绝对化后升序交给 `tocItemsOf`（visibleSlice 游标要升序）。
  let tocItems: readonly TocItem[] | null = null
  const collectTocHides = (): { from: number; to: number }[] => {
    const hides: { from: number; to: number }[] = []
    for (const block of blocks) {
      if (block.kind !== 'heading') continue
      const spans = collectBlockInline(block, doc, tree)
      for (const hide of spans.hides) {
        hides.push({ from: block.from + hide.from, to: block.from + hide.to })
      }
      for (const ref of spans.refs) {
        if (ref.kind !== 'link') continue
        if (!ref.lookup || !input.references?.has(ref.label)) continue
        for (const hide of ref.hides) {
          hides.push({ from: block.from + hide.from, to: block.from + hide.to })
        }
      }
    }
    return hides.sort((a, b) => a.from - b.from || a.to - b.to)
  }
  // M1-103 甲案：松紧查表一次预计算（`listLoose` 索引键→块键）。归并段按块身份查，
  // 切片迭代面与全量遍历同一真值源，不设第二条。
  const looseOfItem = listLoose(blocks, doc)
  const looseByBlock = new Map<BlockInfo, boolean>()
  blocks.forEach((block, index) => {
    const loose = looseOfItem.get(index)
    if (loose != null) looseByBlock.set(block, loose)
  })
  return {
    doc,
    blocks,
    selection,
    widgets,
    highlight,
    extractGateOf: input.extractGateOf,
    tree,
    references: input.references,
    definitions: input.definitions ?? [],
    footnotes: input.footnotes,
    tocItems: () => {
      if (tocItems == null) tocItems = tocItemsOf(doc, blocks, collectTocHides())
      return tocItems
    },
    isActiveOf: (block) => active.get(block) ?? false,
    tableEditOf,
    listLevelOf: (block) => listLevel.get(block) ?? 1,
    quoteLineEmitOf: (block) => quoteLineEmit.has(block),
    quoteMarkerEmitOf: (block) => quoteMarkerEmit.has(block),
    looseByBlock,
  }
}

/**
 * 单块构建结果（（十八）①）：块级 spec + 该块的行内 span（块内相对偏移）。
 * 行内发射归 `assembleBlockDecorations` 逐块展开；非叶块 / 无树时 `inline`
 * 是共享的 `EMPTY_SPANS`，assemble 侧跳过即可。
 */
export interface BlockPart {
  readonly specs: readonly DecorationSpec[]
  readonly inline: BlockInlineSpans
  /**
   * A1（M1-89）：`specs` 的行首锚。spec 的 from/to 以 `base`（构建时该块行首的文档
   * 偏移）为原点记录，块整体位移时**不重建对象**，消费端以 `delta = 当前行首 − base`
   * 解析出绝对位置（CM 装饰物化时才转绝对，见 `FlatSpecs`／`resolveFlatSpecs`）。
   * miss 构建的 part delta 恒 0（specs 就是当前绝对位）；缓存命中的 part 携带
   * `当前行首 − entry.base`，条目数组原样复用（同文双块共享同一条目不被破坏）。
   */
  readonly base: number
  readonly delta: number
}

/**
 * 单块 → 装饰 spec + 行内 span（ADR-0001 十六 ③ /（十八）①）：`buildDecorations`
 * 逐块调用的**纯函数**，缓存只能建在它之上。只看（block, ctx），输出全部落在该块的
 * 行区间内；不由单块决定的装饰——定义行、列表/引用行类聚合、行内发射、块级 widget
 * 对齐——归 `assembleBlockDecorations`。
 */
export function buildBlockDecorations(
  block: BlockInfo,
  ctx: BlockDecorationContext,
): BlockPart {
  const { doc } = ctx
  const isActive = ctx.isActiveOf(block)

  // `[TOC]`（M0-24）：非活动态整块换成目录 nav；活动态什么都不做，`[TOC]` 源码可见可编辑。
  if (!isActive && isTocBlock(doc, block)) {
    return {
      specs: [
        {
          type: 'toc',
          from: lineStartAt(doc, block.from),
          to: lineEndAt(doc, block.to),
          items: ctx.tocItems(),
        },
      ],
      inline: EMPTY_SPANS,
      base: lineStartAt(doc, block.from),
      delta: 0,
    }
  }

  const specs: DecorationSpec[] = []
  const pushLine = (line: { from: number; to: number }, className: string): void => {
    specs.push({ type: 'line', from: line.from, to: line.to, className })
  }
  const pushMarker = (marker: MarkerSpec): void => {
    specs.push({ type: 'marker', from: marker.sourceFrom, to: marker.sourceTo, marker })
  }

  switch (block.kind) {
    // 行级锚点类对活动块**保留**：光标进入标题时字号不掉回正文、引用竖线与列表缩进不闪断
    // （QA 在 M0-10 指出的口径）。活动块只多露源码标记，不少样式。
    case 'heading': {
      const level = block.attrs.level ?? 1
      specs.push({
        type: 'line',
        from: lineStartAt(doc, block.from),
        to: lineEndAt(doc, block.from),
        className: `cm-md-h${level}`,
      })
      // Setext：下划线行整行收掉（类名把行高压成 0），标题文字行保持 H1/H2 排版。
      // 活动块不替换，原文可见——这是 ADR-0002「当前行展开」的口径。
      const underline = setextUnderlineOf(doc, block)
      if (underline && !isActive) {
        specs.push({ type: 'hide', from: underline.from, to: underline.to })
        pushLine(underline, 'cm-md-setext-underline')
      }
      break
    }
    case 'frontmatter': {
      // M0-19：非活动态整块收掉（块级 replace 由 StateField 提交，插件不能跨行 replace）。
      // 活动态什么都不做——原文可见、可编辑；光标 `Ctrl+Home` 落在块内即展开。
      if (!isActive) specs.push({ type: 'blockHide', from: block.from, to: block.to })
      break
    }
    case 'thematicBreak': {
      const line = {
        from: lineStartAt(doc, block.from),
        to: lineEndAt(doc, block.from),
      }
      if (isActive) {
        // 活动块：只挂锚点类，`---` 原文可见可编辑。
        pushLine(line, 'cm-md-hr')
        break
      }
      // 非活动块：整行换成空 + 画线类。`cm-md-hr--rendered` 是主题里画 `border-block-start`
      // 的开关，不能和活动态共用——活动态不该有那条线。
      specs.push({ type: 'hide', from: line.from, to: line.to })
      pushLine(line, 'cm-md-hr cm-md-hr--rendered')
      break
    }
    case 'blockquote': {
      // 引用挂主题锚点（左侧竖线/内边距）；层级用 `cm-md-quote--N` 累加缩进（M0-18）。
      // 嵌套引用（`> > a`）产出多个 blockquote 块：行类只由最外层发射（其行覆盖内层全部
      // 行，等价于旧的跨块去重）；marker 由最外层的**非活动**块发射——活动块不发 marker，
      // 外层活动时由内层第一个非活动块接手，与旧的 markerSeen 推入序去重一致。
      // 两把发射权分开判：内层块可能不行类、却要出 marker（外层活动时）。
      const emitLine = ctx.quoteLineEmitOf(block)
      const emitMarker = ctx.quoteMarkerEmitOf(block)
      if (!emitLine && !emitMarker) break
      for (const line of linesOf(doc, block.from, block.to)) {
        if (emitLine) pushLine(line, 'cm-md-quote')
        const prefixes = quotePrefixes(doc, line)
        if (!emitMarker || prefixes.length === 0) continue
        // 每层 `>` 各出一个空 marker：光标进不去，`>` 也不会出现在 innerText 里。
        for (const prefix of prefixes) {
          pushMarker({
            text: '',
            kind: 'quote',
            level: prefix.level,
            sourceFrom: prefix.from,
            sourceTo: prefix.to,
          })
        }
      }
      break
    }
    case 'listItem': {
      // 列表项只出 marker（无序 `•`、有序源码编号原样；任务项先 `-` 再 `[ ]`）。
      // 行级样式（`cm-md-li--N` 等）按行取最深层级、父项覆盖子行——那是跨块聚合，
      // 归 assemble 统一收集统一次出类，这里不碰。
      const lines = linesOf(doc, block.from, block.to)
      const marker = lines[0] ? listMarkerOf(doc, lines[0]) : null
      if (isActive || !marker) break
      const level = ctx.listLevelOf(block)
      pushMarker({
        text: marker.text,
        kind: marker.kind,
        level,
        sourceFrom: marker.from,
        sourceTo: marker.to,
      })
      if (marker.task) {
        pushMarker({
          text: '',
          kind: 'task',
          level,
          sourceFrom: marker.task.from,
          sourceTo: marker.task.to,
          checked: marker.task.checked,
        })
      }
      break
    }
    case 'code': {
      const widgetKind = blockWidgetKind(block)
      if (!isActive && widgetKind && widgetAvailable(ctx.widgets, widgetKind)) {
        specs.push({
          type: 'widget',
          from: block.from,
          to: block.to,
          kind: widgetKind,
          block: true,
          source: doc.slice(block.from, block.to),
          attrs: block.attrs,
        })
        break
      }
      // 非活动代码块 = 样式壳：每行挂 `cm-md-code-block`（背景/圆角由主题给），内容行等宽。
      //
      // M0-17：围栏行（开/闭 ``` 行）整行换成空并**压成 0 高**（`--collapsed`），
      // `--first` / `--last` 改挂到第一条/最后一条内容行，背景与圆角才连得上；
      // 缩进代码块（4 空格）隐藏那 4 个空格，内容与行数不变。
      // 行提取/围栏判定/内容提取统一走 `codeBlockPartsOf`（M1-99）：与插件层视口预热
      // 共用同一实现，保证 `(lang, text)` 同键（Chief 硬条件①）。
      const parts = codeBlockPartsOf(doc, block)
      const { lines, fenced, fenceIndexes, contentIndexes, prefixes, raws } =
        parts
      const firstContent = contentIndexes[0]
      const lastContent = contentIndexes[contentIndexes.length - 1]
      // 空围栏块（两行围栏、零内容行）：留第一行当空白壳，其余围栏行压成 0 高。
      const shellIndex = contentIndexes.length === 0 ? 0 : -1
      lines.forEach((line, index) => {
        const classes = ['cm-md-code-block']
        const fence = fenceIndexes.has(index)
        if (fence) classes.push('cm-md-code-block--fence')
        else classes.push('cm-md-block--code')
        if (index === shellIndex) {
          classes.push('cm-md-code-block--first', 'cm-md-code-block--last')
        } else {
          if (index === firstContent) classes.push('cm-md-code-block--first')
          if (index === lastContent) classes.push('cm-md-code-block--last')
          // 非活动块里围栏行压成 0 高（活动块不加这个类，点进来照常可点可编辑）；
          // 空代码块的那一行壳不压，留出可点入的高度。
          if (fence && !isActive) classes.push('cm-md-code-block--collapsed')
        }
        specs.push({ type: 'line', from: line.from, to: line.to, className: classes.join(' ') })
        // 容器前缀（引用 `> `）由 marker 装饰负责替换，这里从**前缀之后**开始藏，
        // 两个 replace 区间不重叠，否则 RangeSet 会因为重叠区间直接抛错。
        const prefix = prefixes[index]!
        if (!isActive) {
          // 围栏行一律藏掉文字：空代码块那一行藏完就是空白壳，不是「```可见」。
          if (fence) specs.push({ type: 'hide', from: line.from + prefix, to: line.to })
          else if (!fenced) {
            // 缩进代码块：只吃那 4 个缩进空格，内容一个字符都不动。
            const indent = /^ {4}/.exec(raws[index]!.slice(prefix))
            if (indent) {
              specs.push({ type: 'hide', from: line.from + prefix, to: line.from + prefix + 4 })
            }
          }
        }
      })
      // 语法高亮只给**非活动**块（活动块显示源码，高亮撤掉）：按内容取区间。
      // 返回 null = 语言还没加载好（这帧纯文本），加载完成后由订阅者触发重算。
      // 命名订正（Chief 2026-11-20）：编辑期高亮是 Lezer `highlightTree` 按整块；
      // Shiki 只在导出侧（packages/export/src/shiki.ts），本注释原「Shiki」为
      // M0-25 历史残留。
      //
      // 引用里的代码块（`> ```js`）本轮**不给高亮**：内容行带着 `> ` 前缀进
      // `codeContent()`，高亮 span 偏移会整体右移、颜色落到被 marker 藏掉的前缀上。
      // 正确做法是在取内容时剥前缀，归 M1（本票只保证围栏不露源码、内容不错位）。
      // M1-126：染色段拼装抽为 `codeHighlightSpecsOf`（单一真值源），裸条目原位
      // 升级共用同一份；条件与计时逐条对应原内联版，行为逐位不变。
      if (!isActive) {
        const highlightSpecs = codeHighlightSpecsOf(block, parts, ctx.highlight, ctx.extractGateOf)
        if (highlightSpecs != null && highlightSpecs.length > 0) specs.push(...highlightSpecs)
      }
      // 语言标签（info string）随围栏行一起消失：M0-17 接受这个结果，
      // 语言下拉归 M0-25，不在这里为保住胶囊临时加 widget。
      if (isActive) {
        const lang = (block.attrs.lang ?? '').trim()
        const info = block.attrs.fenced ? fenceInfoRange(doc, block) : null
        if (lang && info) {
          specs.push({
            type: 'mark',
            from: info.from,
            to: info.to,
            className: 'cm-md-code-lang',
            attributes: { 'data-lang': lang },
          })
        }
      }
      break
    }
    case 'mathBlock': {
      const widgetKind = blockWidgetKind(block)
      if (!isActive && widgetKind && widgetAvailable(ctx.widgets, widgetKind)) {
        specs.push({
          type: 'widget',
          from: block.from,
          to: block.to,
          kind: widgetKind,
          block: true,
          source: doc.slice(block.from, block.to),
          attrs: block.attrs,
        })
        break
      }
      for (const line of linesOf(doc, block.from, block.to)) {
        specs.push({ type: 'line', from: line.from, to: line.to, className: 'cm-md-block--math' })
      }
      break
    }
    case 'table': {
      const widgetKind = blockWidgetKind(block)
      // 格内编辑态（M1-259 B①）优先于 isActive：selection 停在块内（点击落点）
      // 也不卸 tile 露源码——整块照常渲染，仅目标格叠编辑面（widget 侧挂）。
      const editCell = ctx.tableEditOf(block)
      if (editCell && widgetKind && widgetAvailable(ctx.widgets, widgetKind)) {
        specs.push({
          type: 'widget',
          from: block.from,
          to: block.to,
          kind: widgetKind,
          block: true,
          source: doc.slice(block.from, block.to),
          attrs: block.attrs,
          tableEdit: editCell,
        })
        break
      }
      if (!isActive && widgetKind && widgetAvailable(ctx.widgets, widgetKind)) {
        specs.push({
          type: 'widget',
          from: block.from,
          to: block.to,
          kind: widgetKind,
          block: true,
          source: doc.slice(block.from, block.to),
          attrs: block.attrs,
        })
      }
      break
    }
    case 'html': {
      const source = doc.slice(block.from, block.to)
      // 纯注释块（`<!-- note -->`）：不渲染、不留高度。活动块照常露源码，
      // 否则光标进不去、注释就成了不可编辑的黑洞（ADR-0002 当前行展开）。
      if (!isActive && isHtmlCommentOnly(source)) {
        for (const line of linesOf(doc, block.from, block.to)) {
          specs.push({ type: 'hide', from: line.from, to: line.to })
          pushLine(line, 'cm-md-html-comment')
        }
        break
      }
      if (!isActive && widgetAvailable(ctx.widgets, 'html')) {
        specs.push({
          type: 'widget',
          from: block.from,
          to: block.to,
          kind: 'html',
          block: true,
          source,
          attrs: block.attrs,
        })
        // 块级 widget 的原子性由 StateField 侧的块装饰负责（见 preview.ts）；这里不再补 atomic。
      }
      break
    }
    default:
      // list / paragraph：块级样式在 M0-1，行内标记走 assemble 统一处理。
      break
  }
  // 行内 span 与块级 spec 同票出块（（十八）①）：非叶块 / 无树在 collectBlockInline
  // 内部早退为共享空值，这里不重复判。
  // A1：miss 构建即当前绝对位——base = 当前行首、delta = 0。
  return {
    specs,
    inline: collectBlockInline(block, doc, ctx.tree),
    base: lineStartAt(doc, block.from),
    delta: 0,
  }
}

/**
 * 已序 spec 流（A1，assemble 内部）：`specs[i]` 的绝对位 = `specs[i].from + delta`。
 * `deltas` 为 null 时整流均匀 `delta`（热路径零数字分配）；非 null 时逐 spec 覆盖
 * （只出现在块级 widget 对齐帧——对齐 widget 换成绝对位对象、delta 0，同流其余保持
 * base 锚定）。`specs` 可变：块流排序发生在拼接段的浅拷贝／memo 产物上（源数组——
 * 可能是缓存条目——不动）；文档级流每帧 fresh，拼接段原位 sort。
 */
interface SpecStream {
  specs: DecorationSpec[]
  delta: number
  deltas: Int32Array | null
}

/** 流内第 index 条 spec 的平移量：逐 spec deltas 优先，否则流级 delta。 */
function deltaAt(stream: SpecStream, index: number): number {
  return stream.deltas ? stream.deltas[index]! : stream.delta
}

/**
 * 平面 spec 流（M1-89 A1）：`specs[i]` 是 base 锚定引用（**不是**绝对位置），第 i 条
 * 的绝对位置 = `specs[i].from + deltas[i]`／`specs[i].to + deltas[i]`。数组按解析后的
 * `from` 全局有序（分片仓二分的地基）。specs 的对象身份跨帧稳定（缓存条目复用），
 * 分配面只剩一个并行 Int32Array——逐键新建 spec 对象的分配源就此消除。
 */
export interface FlatSpecs {
  readonly specs: readonly DecorationSpec[]
  readonly deltas: Int32Array
}

/**
 * 平面流的解析物化：全部 delta=0 时原样返回（引用不拷贝——非缓存路径与测试对拍
 * 的地基）；否则逐条 delta≠0 的项经 `shiftOne` 转绝对（delta=0 的项原引用直通）。
 * 消费点：`buildDecorations`（非缓存整篇路径）、preview.ts 的回退 toDecorations、
 * 分片仓 `buildOne` 的窗切片（O(窗)）、测试对拍。
 */
/** 空平面流（source 模式早退共用，零分配共享单例）。 */
const EMPTY_FLAT: FlatSpecs = { specs: [], deltas: new Int32Array(0) }

export function resolveFlatSpecs(flat: FlatSpecs): readonly DecorationSpec[] {
  const { specs, deltas } = flat
  let shifted = false
  for (let index = 0; index < deltas.length; index += 1) {
    if (deltas[index] !== 0) {
      shifted = true
      break
    }
  }
  if (!shifted) return specs
  return specs.map((spec, index) => (deltas[index] === 0 ? spec : shiftOne(spec, deltas[index]!)))
}

/** 解析位三键比较（A1）：与 `specCompare` 同序，只是 from/to 先加各自流的 delta。 */
function resolvedCompare(a: DecorationSpec, da: number, b: DecorationSpec, db: number): number {
  return (
    a.from + da - (b.from + db) ||
    SPEC_ORDER[a.type] - SPEC_ORDER[b.type] ||
    a.to + da - (b.to + db)
  )
}

/**
 * M1-103 甲案：归并段可选面。`blocksFace`＝与 `parts` 对齐的块子序列（切片构建时
 * 为本片已过逐块缝的块）；缺省＝`ctx.blocks` 全量（现有路径行为逐位不变）。
 * `docStreams`＝是否发射文档级流（引用定义行/脚注定义行——不属于任何 BlockInfo，
 * 整篇只许出一次；切片路径只在首个落地的片发射，其余片跳过）。
 */
export interface AssembleOptions {
  readonly blocksFace?: readonly BlockInfo[]
  readonly docStreams?: boolean
}

/**
 * 逐块拼接（ADR-0001 十六 ③⑤ /（十八）①）：把 `buildBlockDecorations` 的逐块结果
 * （可来自缓存，顺序 = `ctx.blocks` 的文档序）拼回整篇，并补上**不由单块决定**的
 * 文档级装饰：引用定义行、脚注定义行、列表/引用行类聚合、行内发射、块级 widget
 * 对齐与 marker 剔除。
 *
 * 拼接是「各路已序流的 k 路归并」，**不许整体 sort**（⑤：白吃增量收益）；
 * 结果必须与整篇 `buildDecorations` 逐项相等（区间、类型、className、属性、顺序）。
 * `parts` 数组与里面的 spec / span 一律只读，本函数不改写调用方的缓存。
 *
 * A1（M1-89）：返回 base 锚定平面流（`FlatSpecs`）——块流直接引用缓存条目数组
 * （delta = `part.delta`，零 spec 对象新建），文档级流每帧现建、恒 delta 0；归并以
 * 解析位比较，输出的绝对位置由消费端按 `deltas` 解析（CM 物化点见各消费方）。
 * 逐项相等语义不变：解析后与整篇 `buildDecorations` 逐项相等（含顺序）。
 */
export function assembleBlockDecorations(
  ctx: BlockDecorationContext,
  parts: readonly BlockPart[],
  blockOut?: DecorationSpec[],
  opts?: AssembleOptions,
): FlatSpecs {
  const { doc, blocks, selection, widgets, references, definitions, footnotes } = ctx
  const face = opts?.blocksFace ?? blocks
  const emitDocStreams = opts?.docStreams ?? true

  // —— 引用定义行（M0-21 CB-14）：非活动态整行隐藏，活动态源码可见可编辑。
  // 定义不属于任何 BlockInfo（lezer 的 LinkReference 不是块），活动判定直接看选区。
  const defSpecs: DecorationSpec[] = []
  for (const definition of emitDocStreams ? definitions : []) {
    if (selection.some((range) => intersects(definition, range))) continue
    for (const line of linesOf(doc, definition.from, definition.to)) {
      const from = Math.max(line.from, definition.from)
      // 逐行隐藏：单行定义一轮；多行定义（title 换行）也绝不跨行 replace（CM6 插件会抛）。
      if (line.to > from) defSpecs.push({ type: 'hide', from, to: line.to })
      defSpecs.push({
        type: 'line',
        from: line.from,
        to: line.to,
        className: 'cm-md-link-def--hidden',
      })
    }
  }

  // —— 脚注定义行（M0-26）：与引用定义行同一套处理——非活动态逐行零宽隐藏
  //（绝不跨行 replace，插件侧会抛），活动态源码可见可编辑。
  // 未引用定义的 `defs` 也在索引里，所以照常隐藏；重复定义的后一条不在 `defs`，保留源码。
  const footnoteDefSpecs: DecorationSpec[] = []
  if (emitDocStreams && footnotes) {
    for (const def of footnotes.defs.values()) {
      if (selection.some((range) => intersects(def, range))) continue
      for (const line of linesOf(doc, def.from, def.to)) {
        const from = Math.max(line.from, def.from)
        if (line.to > from) footnoteDefSpecs.push({ type: 'hide', from, to: line.to })
        footnoteDefSpecs.push({
          type: 'line',
          from: line.from,
          to: line.to,
          className: 'cm-md-footnote-def--hidden',
        })
      }
    }
  }

  // —— 行级聚合：列表按「每行最深层级」（父项覆盖子行），引用按「每行最深层数」。
  // 都是纯 max/OR 归并，与块的遍历顺序无关；收集完统一次出类，每行恰好一个 spec
  //（同一行收到两笔行装饰时，`cm-md-li` 与 `cm-md-list--*` 谁生效取决于 CM6 的应用
  // 顺序，段距会不确定）。宽松优先：任一层宽松则该行宽松。
  const listLineLevels = new Map<number, number>()
  const listLineKinds = new Map<number, 'bullet' | 'ordered'>()
  const listLineLoose = new Map<number, boolean>()
  const quoteLineLevels = new Map<number, number>()
  face.forEach((block) => {
    if (block.kind === 'listItem') {
      const level = ctx.listLevelOf(block)
      const loose = ctx.looseByBlock.get(block)
      const lines = linesOf(doc, block.from, block.to)
      // 标记类型在活动判定之外也要知道：活动行同样挂 `cm-md-li--bullet/--ordered`（只多露源码）。
      const marker = lines[0] ? listMarkerOf(doc, lines[0]) : null
      for (const line of lines) {
        const current = listLineLevels.get(line.from)
        if (current == null || level > current) {
          listLineLevels.set(line.from, level)
          if (marker) listLineKinds.set(line.from, marker.kind)
        }
        if (loose != null) {
          listLineLoose.set(line.from, (listLineLoose.get(line.from) ?? false) || loose)
        }
      }
      return
    }
    if (block.kind !== 'blockquote') return
    for (const line of linesOf(doc, block.from, block.to)) {
      const prefixes = quotePrefixes(doc, line)
      if (prefixes.length === 0) continue
      if ((quoteLineLevels.get(line.from) ?? 0) < prefixes.length) {
        quoteLineLevels.set(line.from, prefixes.length)
      }
    }
  })
  const listSpecs: DecorationSpec[] = []
  for (const [from, level] of [...listLineLevels].sort((a, b) => a[0] - b[0])) {
    const kind = listLineKinds.get(from)
    const loose = listLineLoose.get(from)
    const classes = [
      'cm-md-li',
      `cm-md-li--${level}`,
      kind ? `cm-md-li--${kind}` : '',
      loose == null ? '' : loose ? 'cm-md-list--loose' : 'cm-md-list--tight',
    ]
    listSpecs.push({ type: 'line', from, to: lineEndAt(doc, from), className: classes.filter(Boolean).join(' ') })
  }
  // 引用层级：level 1 的缩进由 `.cm-md-quote` 自己给，2 层起才要额外类。
  const quoteSpecs: DecorationSpec[] = []
  for (const [from, level] of [...quoteLineLevels].sort((a, b) => a[0] - b[0])) {
    if (level > 1) {
      quoteSpecs.push({
        type: 'line',
        from,
        to: lineEndAt(doc, from),
        className: `cm-md-quote--${Math.min(level, 8)}`,
      })
    }
  }

  // —— 归属查找索引（M0-32，（十八）后只剩脚注引用上标用）：叶块只有 heading /
  // paragraph，两者不会互相嵌套，所以叶块之间不重叠，且 `scanBlocks` 按文档序产出 →
  // 按 `from` 升序后二分定位，单次查找 O(log n)。行内 span 的活动过滤已随块判定，
  // 不再逐区间查 owner（见下面的行内发射段）。
  const leafBlocks: LeafBlock[] = []
  const leafFroms: number[] = []
  face.forEach((block, index) => {
    if (!INLINE_LEAF_KINDS.has(block.kind)) return
    leafBlocks.push({ block, index })
    leafFroms.push(block.from)
  })
  const ownerOf = (from: number, to: number): LeafBlock | null => {
    // 找到最后一个 `from` 不晚于区间起点的叶块：叶块不重叠，它就是唯一可能包含该区间的那块。
    let lo = 0
    let hi = leafFroms.length - 1
    let hit = -1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (leafFroms[mid] <= from) {
        hit = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    // 没有叶块起点落在区间之前（如空行、只在容器行里的区间）→ 不在任何行内块内。
    if (hit < 0) return null
    const leaf = leafBlocks[hit]
    // 起点已由二分保证在叶块内，只需校验终点；叶块互不重叠，不必向外层回退。
    return to <= leaf.block.to ? leaf : null
  }
  const isInlineVisible = (from: number, to: number): boolean => {
    const owner = ownerOf(from, to)
    return owner != null && !ctx.isActiveOf(owner.block)
  }

  // —— 行内发射（（十八）①）：span 随块出（`buildBlockDecorations` 一并带回），这里逐块
  // 展开成整篇流。旧的「每 span 二分找 owner」退役：span 属于它所在的块，活动过滤从
  // 每区间一次二分变成每块一次布尔判定。相对偏移按 base = block.from 还原为绝对坐标。
  // 引用式链接/图片（（十七）②不变式）在这里每帧查 `references`：href/title 与命中
  // 与否不进缓存键，改一条定义只重算定义行所在块。
  const hideSpecs: DecorationSpec[] = []
  const markSpecs: DecorationSpec[] = []
  const imageEntries: {
    from: number
    to: number
    alt: { from: number; to: number } | null
    src: string
    /** M1-69：独占段图片升格块级（true 时 widget spec.block=true）。 */
    block: boolean
  }[] = []
  const mathEntries: { from: number; to: number; tex: string }[] = []
  const entityEntries: { from: number; to: number; text: string }[] = []
  const htmlEntries: InlineHtmlSpan[] = []
  const pushMarks = (base: number, list: BlockInlineSpans['marks']): void => {
    for (const mark of list) {
      markSpecs.push(
        mark.attributes
          ? {
              type: 'mark',
              from: base + mark.from,
              to: base + mark.to,
              className: mark.className,
              attributes: mark.attributes,
            }
          : { type: 'mark', from: base + mark.from, to: base + mark.to, className: mark.className },
      )
    }
  }
  face.forEach((block, index) => {
    const spans = parts[index]!.inline
    const active = ctx.isActiveOf(block)
    if (block.kind === 'table') {
      // M0-35（ADR-0001 修订（十九））活动表格：cell 内容吃形态类——只上 marks +
      // 引用式链接命中后的 link mark；`|`、对齐行、`\|`、标记符一律保持源码（零
      // hide），images/math/html/entities/refs 的隐藏与替换全不上（验收五类）。
      // 非活动表格：span 照常产出但不上屏，widget 整块渲染（M0-15 契约），行内不叠。
      if (!active) return
      const base = block.from
      pushMarks(base, spans.marks)
      for (const ref of spans.refs) {
        if (ref.kind !== 'link') continue
        const target = ref.lookup ? references?.get(ref.label) : undefined
        if (!target) continue
        markSpecs.push({
          type: 'mark',
          from: base + ref.linkFrom,
          to: base + ref.linkTo,
          className: 'cm-md-link',
          attributes: linkAttributes(target.url),
        })
      }
      return
    }
    // 共享空值（非叶块 / 无树）或活动块（源码可见，行内一律不动）直接跳过。
    if (spans === EMPTY_SPANS || active) return
    const base = block.from
    for (const hide of spans.hides) {
      hideSpecs.push({ type: 'hide', from: base + hide.from, to: base + hide.to })
    }
    pushMarks(base, spans.marks)
    for (const image of spans.images) {
      // M1-69：独占段图片升格块级——soleImage 与该 image 区间相等才升；多图段落、
      // 非独占形态一律维持行内（行内 plain 语义归 M1-60，本票不动）。
      const block =
        spans.soleImage != null &&
        spans.soleImage.from === image.from &&
        spans.soleImage.to === image.to
      imageEntries.push({
        from: base + image.from,
        to: base + image.to,
        alt: image.alt ? { from: base + image.alt.from, to: base + image.alt.to } : null,
        src: image.src,
        block,
      })
    }
    for (const span of spans.math) {
      mathEntries.push({ from: base + span.from, to: base + span.to, tex: span.tex })
    }
    for (const entity of spans.entities) {
      entityEntries.push({ from: base + entity.from, to: base + entity.to, text: entity.text })
    }
    for (const span of spans.html) {
      htmlEntries.push({ ...span, from: base + span.from, to: base + span.to })
    }
    for (const ref of spans.refs) {
      // `lookup === false` 是 CommonMark 字面量（`[text][ ]`），查表都免了，保持源码。
      const target = ref.lookup ? references?.get(ref.label) : undefined
      if (!target) continue
      if (ref.kind === 'image') {
        imageEntries.push({
          from: base + ref.linkFrom,
          to: base + ref.linkTo,
          alt: ref.alt ? { from: base + ref.alt.from, to: base + ref.alt.to } : null,
          src: target.url,
          // M1-69：引用式图片不升格（ADR 条款 1 只点名内联形态，票尾记账）。
          block: false,
        })
        continue
      }
      for (const hide of ref.hides) {
        hideSpecs.push({ type: 'hide', from: base + hide.from, to: base + hide.to })
      }
      markSpecs.push({
        type: 'mark',
        from: base + ref.linkFrom,
        to: base + ref.linkTo,
        className: 'cm-md-link',
        attributes: linkAttributes(target.url),
      })
    }
  })

  // 脚注引用上标（M0-26）：非活动块把 `[^label]` 整段换成 inline marker widget，
  // 编号来自索引（按首次引用，与导出同源）。活动块里一个字符都不动，可见可编辑。
  // 缺失定义的引用也照样出上标（编号已占），不吞文本。
  const footnoteRefSpecs: DecorationSpec[] = []
  if (footnotes) {
    for (const ref of footnotes.refs) {
      if (!isInlineVisible(ref.from, ref.to)) continue
      footnoteRefSpecs.push({
        type: 'marker',
        from: ref.from,
        to: ref.to,
        marker: {
          kind: 'footnote',
          text: String(ref.index),
          level: 1,
          sourceFrom: ref.from,
          sourceTo: ref.to,
        },
      })
    }
  }

  const imageSpecs: DecorationSpec[] = []
  for (const image of imageEntries) {
    if (widgetAvailable(widgets, 'image')) {
      imageSpecs.push({
        type: 'widget',
        from: image.from,
        to: image.to,
        kind: 'image',
        // M1-69：独占段图片升格块级——下游复用 M1-55 块级放行表，不为 image 另开表
        // （Chief 三边界①）；行内形态恒 false。盖戳仍按声明位（stampWidget 不动，M1-71）。
        block: image.block,
        source: doc.slice(image.from, image.to),
        attrs: {},
      })
      imageSpecs.push({ type: 'atomic', from: image.from, to: image.to })
      continue
    }
    // 没有 image widget：隐藏整段语法、把 alt 显示成带 `data-src` 的占位（M0-1 验收）。
    const alt = image.alt
    if (alt && alt.to > alt.from) {
      imageSpecs.push({ type: 'hide', from: image.from, to: alt.from })
      imageSpecs.push({ type: 'hide', from: alt.to, to: image.to })
      imageSpecs.push({
        type: 'mark',
        from: alt.from,
        to: alt.to,
        className: 'cm-md-image-alt',
        attributes: { 'data-src': image.src },
      })
    } else {
      imageSpecs.push({ type: 'hide', from: image.from, to: image.to })
    }
  }

  const mathSpecs: DecorationSpec[] = []
  for (const span of mathEntries) {
    if (widgetAvailable(widgets, 'math-inline')) {
      mathSpecs.push({
        type: 'widget',
        from: span.from,
        to: span.to,
        kind: 'math-inline',
        block: false,
        source: doc.slice(span.from, span.to),
        attrs: {},
      })
      mathSpecs.push({ type: 'atomic', from: span.from, to: span.to })
      continue
    }
    // 没有 widget：只留公式内容，两侧 `$` 序列整段隐藏、内容挂样式（与强调同一套降级）。
    // 分隔符长度 ≥ 2（`$$a$$` 在行内合法），按实际 run 长度隐藏，别只吃一个 `$`。
    const openLen = /^\$+/.exec(doc.slice(span.from, span.to))?.[0].length ?? 1
    const closeLen = /\$+$/.exec(doc.slice(span.from, span.to))?.[0].length ?? 1
    const bodyFrom = span.from + openLen
    const bodyTo = Math.max(bodyFrom, span.to - closeLen)
    if (bodyFrom > span.from) mathSpecs.push({ type: 'hide', from: span.from, to: bodyFrom })
    if (bodyTo > bodyFrom) {
      mathSpecs.push({ type: 'mark', from: bodyFrom, to: bodyTo, className: 'cm-md-math-inline' })
      mathSpecs.push({ type: 'hide', from: bodyTo, to: span.to })
    }
  }

  // CI-8：实体是**文本替换**，不是列表/引用标记；level 恒 0（不属于任何层级）。
  const entitySpecs: DecorationSpec[] = []
  for (const entity of entityEntries) {
    entitySpecs.push({
      type: 'marker',
      from: entity.from,
      to: entity.to,
      marker: {
        text: entity.text,
        kind: 'entity',
        level: 0,
        sourceFrom: entity.from,
        sourceTo: entity.to,
      },
    })
  }

  const htmlSpecs: DecorationSpec[] = []
  for (const span of htmlEntries) {
    // 行内注释：直接从文本流剔除，不产空 widget（否则会在段落里留一个零宽盒子）。
    if (span.kind === 'comment') {
      htmlSpecs.push({ type: 'hide', from: span.from, to: span.to })
      continue
    }
    // 行内元素：能渲染就投影成行内 widget。没有 html widget 时保持源码可见，
    // 绝不吞字——这是本包对所有未知 kind 的统一降级口径。
    if (widgetAvailable(widgets, 'html')) {
      htmlSpecs.push({
        type: 'widget',
        from: span.from,
        to: span.to,
        kind: 'html',
        block: false,
        source: span.raw,
        attrs: {},
      })
      htmlSpecs.push({ type: 'atomic', from: span.from, to: span.to })
    }
  }

  // —— 块级 widget 对齐与 marker 剔除：块级 widget 必须是**整行**区间（引用里的块在 lezer
  // 树里从 `>` 之后开始，不是行首；插件侧只能内联替换，跨行的 replace 会被 CM6 直接抛
  // 「Decorations that replace line breaks may not be specified via plugins」），StateField
  // 侧才认那两条门。落在块级 widget 区间里的 marker 没有意义（整块已被 widget 换掉）：
  // 一并剔除，免得插件的 replace 和 StateField 的 block replace 在同一批位置上打架。
  // 没有块级 widget 时（绝大多数帧）整段对齐与剔除都不必做：1 万行文档上 `map` + `filter`
  // 两趟 4 万多项单独就要几毫秒（M0-32）。
  //
  // A1：块流是 base 锚定＋流级 delta；对齐帧里块级 widget spec 换成**新建的绝对位**
  // 对象（delta 0，缓存条目不被改写——原注释的只读约束原样保留），同流其余 spec 保持
  // base 锚定。流内 delta 出现混合（对齐 widget=0、其余=part.delta）时物化逐 spec
  // deltas（Int32Array）；无变化 / 剔除后 delta 仍均匀的流保持流级 delta、零数字分配。
  // 对齐区间与 marker 剔除的判定一律用解析位。
  // 对齐段会整流替换（widget 对齐 / marker 剔除），所以是 let。
  let blockStreams: SpecStream[] = parts.map((part) => ({
    // part.specs 只读，但 SpecStream 声明可变——这里引用直通：块流数组从不改写
    // （A2 排序发生在拼接段的浅拷贝／memo 产物上），文档级流排序在本帧 fresh
    // 数组上原位进行。
    specs: part.specs as DecorationSpec[],
    delta: part.delta,
    deltas: null,
  }))
  let docStreams: SpecStream[] = [
    defSpecs,
    footnoteDefSpecs,
    listSpecs,
    quoteSpecs,
    hideSpecs,
    markSpecs,
    footnoteRefSpecs,
    imageSpecs,
    mathSpecs,
    entitySpecs,
    htmlSpecs,
  ].map((specs) => ({ specs, delta: 0, deltas: null }))
  const blockWidgets: DecorationSpec[] = []
  for (const stream of blockStreams) {
    for (const spec of stream.specs) {
      if (spec.type === 'widget' && spec.block) blockWidgets.push(spec)
    }
  }
  if (blockWidgets.length > 0) {
    const alignedRanges = blockStreams.flatMap((stream) =>
      stream.specs.flatMap((spec, index) =>
        spec.type === 'widget' && spec.block
          ? [
              {
                from: lineStartAt(doc, spec.from + deltaAt(stream, index)),
                to: lineEndAt(doc, spec.to + deltaAt(stream, index)),
              },
            ]
          : [],
      ),
    )
    const insideBlockWidget = (from: number, to: number): boolean =>
      alignedRanges.some((range) => range.from <= from && to <= range.to)
    blockStreams = blockStreams.map((stream) => {
      let touched = false
      // 均匀判据覆盖**全部推入项**（含对齐替换的绝对位对象 delta=0）：整流全是对齐
      // widget 时流级 delta 必须落 0，否则解析端双重平移。
      let uniformDelta: number | null = null
      let uniform = true
      const specs: DecorationSpec[] = []
      const deltas: number[] = []
      for (let index = 0; index < stream.specs.length; index += 1) {
        const spec = stream.specs[index]!
        const d = deltaAt(stream, index)
        if (spec.type === 'widget' && spec.block) {
          // spec 是只读结构，不改原对象（缓存里的还要复用）；对齐后 StateField 侧才认。
          specs.push({
            ...spec,
            from: lineStartAt(doc, spec.from + d),
            to: lineEndAt(doc, spec.to + d),
          })
          deltas.push(0)
          touched = true
          if (uniformDelta == null) uniformDelta = 0
          else if (uniformDelta !== 0) uniform = false
          continue
        }
        if (spec.type === 'marker' && insideBlockWidget(spec.from + d, spec.to + d)) {
          touched = true
          continue
        }
        specs.push(spec)
        deltas.push(d)
        if (uniformDelta == null) uniformDelta = d
        else if (uniformDelta !== d) uniform = false
      }
      if (!touched) return stream
      if (uniform) return { specs, delta: uniformDelta!, deltas: null }
      return { specs, delta: 0, deltas: Int32Array.from(deltas) }
    })
    docStreams = docStreams.map((stream) => {
      const specs = stream.specs.filter(
        (spec) => spec.type !== 'marker' || !insideBlockWidget(spec.from, spec.to),
      )
      return specs.length === stream.specs.length ? stream : { specs, delta: 0, deltas: null }
    })
  }

  // —— 拼接：每路流按 spec 口径稳定排序后 k 路归并，不整体 sort（ADR-0001 十六 ⑤）。
  // 流的先后顺序 = 原来整篇稳定 sort 的推入序：块流按块序在前，文档级流按上面各段顺序在后。
  // A1：排序在**浅拷贝**的流上原位进行（流数组可能就是缓存条目，绝不可改写）；均匀
  // delta 的流排序序与平移后排序逐位相同（平移不改变流内相对序），直接用 specCompare；
  // 逐 spec deltas 的流（对齐帧）按解析位带 delta 排，两数组同步重排。
  // A2：块流排序产物按 specs 引用 memo 化（store.assemblerSortMemo）——数组内容永不
  // 改写，引用相同 ⇒ 排序序相同，未变块流（缓存条目复用）免拷贝免 sort 直读产物，
  // miss 块流才拷贝＋sort＋回写。流级 delta 不进 memo，命中时由本帧流对象带上；逐
  // spec deltas 的对齐流排序序依赖 delta 数组，不进 memo、照旧拷贝重排。文档级 11 路
  // 每帧 fresh 构建、本帧之外无人持有，免二次拷贝直接原位 sort（计数不量它——非缓存
  // 物化面，判据保持档位无关）。
  const instrument = ctx.instrument
  const sortMemo = ctx.sortMemo
  // M1-103 阶段计时：specs 排序（块流 sort＋sortMemo 查写＋文档级 sort；decorateBuild 内层）。
  const tSort = phaseBegin('specsSort')
  const streams: SpecStream[] = [
    ...blockStreams.map((stream): SpecStream => {
      const deltas = stream.deltas
      if (deltas != null) {
        if (instrument) instrument.assemblerCopiedSpecs += stream.specs.length
        if (instrument) instrument.assemblerBlockSortedSpecs += stream.specs.length
        const order = stream.specs.map((_, index) => index)
        order.sort((a, b) => resolvedCompare(stream.specs[a]!, deltas[a]!, stream.specs[b]!, deltas[b]!))
        return {
          specs: order.map((index) => stream.specs[index]!),
          delta: stream.delta,
          deltas: Int32Array.from(order, (index) => deltas[index]!),
        }
      }
      const memoed = sortMemo?.get(stream.specs)
      if (memoed) return { specs: memoed, delta: stream.delta, deltas: null }
      if (instrument) instrument.assemblerCopiedSpecs += stream.specs.length
      const sorted = [...stream.specs]
      if (instrument) instrument.assemblerBlockSortedSpecs += sorted.length
      sorted.sort(specCompare)
      if (sortMemo) sortMemo.set(stream.specs, sorted)
      return { specs: sorted, delta: stream.delta, deltas: null }
    }),
    ...docStreams.map((stream): SpecStream => {
      stream.specs.sort(specCompare)
      return stream
    }),
  ]
  phaseEnd('specsSort', tSort)
  // M1-58 ②：blockOut 必须在这里才拿到——widget 对齐替换（上面）发生在归并之前，
  // 归并分流收集的已经是「对齐后」的 spec 对象，与 field 原全量循环消费的逐位一致。
  // A1：blockOut 在收集点就地解析为绝对位（field 消费的三类都是稀有 spec，分配可忽略）。
  return mergeOrderedStreams(streams, blockOut)
}

/** field 消费的三类块级 spec（M1-58 ②）：整块隐藏 / TOC / 块级 widget——StateField 侧别的不看。 */
function isFieldBlockSpec(spec: DecorationSpec): boolean {
  return spec.type === 'blockHide' || spec.type === 'toc' || (spec.type === 'widget' && spec.block)
}

/**
 * k 路归并（A1）：每路已按解析位稳定排序；同键平局按流下标先后（= 原来整篇稳定 sort
 * 的推入序）。二叉堆，O(n log k)——k 是块数 + 文档级流数，不整篇 sort（ADR-0001 十六 ⑤）。
 * 输出 base 锚定平面流：spec 引用原样汇出（零拷贝），绝对位置由并行 `deltas` 承载；
 * 逐项相等语义不变——消费端按 deltas 解析后与整篇 `buildDecorations` 逐位相同。
 * `blockOut` 在收集点就地解析为绝对位（field 消费的三类都是稀有 spec，分配可忽略）。
 */
function mergeOrderedStreams(
  streams: readonly SpecStream[],
  blockOut?: DecorationSpec[],
): FlatSpecs {
  let total = 0
  for (const stream of streams) total += stream.specs.length
  const outSpecs: DecorationSpec[] = new Array(total)
  const outDeltas = new Int32Array(total)
  let outAt = 0
  const cursor = new Int32Array(streams.length)
  const heap: number[] = []
  const before = (a: number, b: number): boolean => {
    const cmp = resolvedCompare(
      streams[a].specs[cursor[a]]!,
      deltaAt(streams[a], cursor[a]),
      streams[b].specs[cursor[b]]!,
      deltaAt(streams[b], cursor[b]),
    )
    return cmp < 0 || (cmp === 0 && a < b)
  }
  const swap = (i: number, j: number): void => {
    const t = heap[i]
    heap[i] = heap[j]
    heap[j] = t
  }
  const up = (i: number): void => {
    let c = i
    while (c > 0) {
      const p = (c - 1) >> 1
      if (!before(heap[c], heap[p])) break
      swap(c, p)
      c = p
    }
  }
  const down = (i: number): void => {
    let p = i
    for (;;) {
      const l = 2 * p + 1
      const r = l + 1
      let m = p
      if (l < heap.length && before(heap[l], heap[m])) m = l
      if (r < heap.length && before(heap[r], heap[m])) m = r
      if (m === p) return
      swap(p, m)
      p = m
    }
  }
  streams.forEach((stream, index) => {
    if (stream.specs.length > 0) {
      heap.push(index)
      up(heap.length - 1)
    }
  })
  while (heap.length > 0) {
    const s = heap[0]
    const spec = streams[s].specs[cursor[s]]!
    const d = deltaAt(streams[s], cursor[s])
    outSpecs[outAt] = spec
    outDeltas[outAt] = d
    // M1-58 ②：归并本来就是唯一逐项汇点，顺手分流 field 消费的块级 spec——不新增
    // 全量扫描。推入序 = 归并输出序 = field 原全量循环的遍历序，widget 出现序号逐位一致。
    // A1：field 只认绝对位，收集点就地解析（稀有 spec，逐条 shiftOne 可忽略）。
    if (blockOut && isFieldBlockSpec(spec)) blockOut.push(d === 0 ? spec : shiftOne(spec, d))
    outAt += 1
    cursor[s] += 1
    if (cursor[s] >= streams[s].specs.length) {
      heap[0] = heap[heap.length - 1]
      heap.pop()
    }
    if (heap.length > 0) down(0)
  }
  return { specs: outSpecs, deltas: outDeltas }
}

export function buildDecorations(input: BuildDecorationsInput): DecorationSpec[] {
  const { blocks, mode = 'hybrid' } = input
  const definitions = input.definitions ?? []
  if (mode === 'source') return []
  if (blocks.length === 0 && definitions.length === 0 && input.footnotes == null) return []

  // ADR-0001 十六 ③：`buildDecorations` = 逐块调用后拼接。语义、顺序、现有测试全部保持；
  // 缓存不在这里读——增量路径由 preview.ts 的 StateField 直接调 seam 两件套。
  const ctx = blockDecorationContext(input)
  const parts = blocks.map((block) => buildBlockDecorations(block, ctx))
  // A1：拼接输出 base 锚定平面流，非缓存路径（测试对拍/直接调用方）在这里解析回绝对位
  // ——全部 delta=0 时 resolveFlatSpecs 原引用返回，行为与 A1 前逐位一致。
  return resolveFlatSpecs(assembleBlockDecorations(ctx, parts)) as DecorationSpec[]
}

/**
 * 块级装饰缓存（M0-34 ③，ADR-0001 十六④／十七）。
 *
 * 缓存建在 `buildBlockDecorations` 之上：值 = 该块上次构建的 spec 数组 + 构建时的
 * 行首偏移（base）。键只含 seam 实际消费的跨块输入（十七②硬约束）——块 kind、
 * 块内相对行偏移、块源码、活动判定、列表层级、两类引用发射权——**不含文档绝对偏移**，
 * 所以「编辑点以上改动、整块下移」仍命中：命中按 `当前行首 − base` 把 spec 整体平移
 * （`marker` 连 `sourceFrom/sourceTo` 一起移）。平移的正确性由步骤②性质③钉住：
 * spec 不越块界，块整体位移时块内所有 spec 平移量一致。同文双块共享同一条目，
 * 各自按 base 差值取正确位置，无需出现序号去歧义。
 *
 * `[TOC]` 块按**输出**检测、永不入缓存（十七③）：toc spec 携带全文位置（items[].from），
 * 「标题在上、编辑在中、TOC 在下」时内容指纹挡不住位移错位。
 *
 * 失效口径（十六④，M1-29 b1 收窄）：语言包加载完成（高亮 spec 会变，`syntaxReady`）
 * 时 preview.ts 调 `invalidateCodeBlocks()` 只清代码块条目；`clear()` 保留为全量
 * 失效原语。registry 换绑 / 主题切换 = 扩展整体重建 = 新缓存。
 * 超限整表清空不做 LRU（先例 `syntax.ts` 的 `MAX_CACHED_BLOCKS`）。
 */
export interface DecorationBlockCache {
  /** 只增不减的命中 / 未命中计数（等价性护栏与性能护栏读）。 */
  readonly hits: number
  readonly misses: number
  /**
   * 行内重扫计数（（十八）护栏）：与 `misses` 同涨——每次块级 miss 必然伴随一次
   * 单块行内扫描。两者出现分歧说明行内走了独立的缓存 / 失效路径，等价性已破。
   */
  readonly inlineMisses: number
  /**
   * 拼键 memo miss 计数（M1-76）：`memoedKey` 未能给出键串（腰带不过 / 无 memo 可复
   * 用）、调用方必然重拼键串的次数。与 `rekeySliceCalls` 同涨——分歧说明键串重拼
   * 绕开了 memo 判定，仪器化前提已破（同 `misses`/`inlineMisses` 的护栏惯例）。
   */
  readonly keyMemoMisses: number
  /**
   * 键串重拼计数（M1-76）：`buildDecorationsCached` 里 `doc.slice` + 模板拼接实际
   * 执行的次数。键入路径上它应与块总数无关（只随编辑邻域常数变化），逐键值是
   * M1-76 的机制判据读数。
   */
  readonly rekeySliceCalls: number
  /**
   * 平移拷贝计数（M1-89 A1 仪器化）：**A1 平移零拷贝落地后恒 0**——命中路径返回
   * base 锚定引用＋delta，不再逐 spec 物化。保留字段作护网声明：若未来命中路径重新
   * 引入逐 spec 新建（比如改回平移即拷贝），必须同步恢复这里的累加，否则
   * `decorations-shift-copies.test.ts` 的红测判据（delta≠0 帧计数归 0）失去牙齿。
   */
  readonly shiftCopies: number
  /**
   * 块流浅拷贝项数（M1-89 A2 仪器化，只增）：assemble 拼接段对**块流**（缓存条目面）
   * 做 `[...specs]` 拷贝的逐项总数。打字帧里未变块也照拷＝逐帧全量物化；A2 落地
   * （排序产物按 specs 引用复用）后未变块流零拷贝，计数只剩 miss 块流。文档级 11 路
   * 是每帧 fresh 构建，不属缓存物化，不计入（计数保持档位无关，判据才尺寸无关）。
   */
  readonly assemblerCopiedSpecs: number
  /**
   * 块流 sort 涉及项数（M1-89 A2 仪器化，只增）：拼接段对块流原位排序覆盖的逐项总数
   * （含逐 spec deltas 的对齐流）。与 `assemblerCopiedSpecs` 同口径只量块流；A2 后
   * 未变块流连 sort 都跳过（排序产物复用），计数随拷贝一起收敛到 miss 面。
   */
  readonly assemblerBlockSortedSpecs: number
  /**
   * `memoedKey` 调用数（M1-89 A2 仪器化，只增）：拼键入口每块每帧一调——47k 档每键
   * 调用数=块数。C 案读数 memoedKey whole 23.5–29.5ms/69 键但构成（get／比对／谱系
   * 回写分配）无分项读数，先上计数再定治法，不猜。
   */
  readonly memoedKeyCalls: number
  /** 全量失效：清空全部条目（命中/未命中计数不清）。 */
  clear(): void
  /**
   * 只失效代码块条目（M1-29 b1）：语言包加载完成（`syntaxReady`）时高亮 spec 只变
   * 代码块，其余块条目与 syntax 结构无关——保留即可继续命中。开门失效面从「全篇
   * 块数」收窄到「代码块数」，配合分片仓脏窗增量，开门成本与围栏数量挂钩而非块总数。
   */
  invalidateCodeBlocks(): void
  /**
   * 单块键串（M1-99 复核洞修复）：`keyMemo` 按 BlockInfo 引用记着 miss 路径拼出的
   * 键串，这里原样取出——重门失效面据此 O(可见块) 精确删，不重建第二条拼键逻辑
   * （Chief 令 2026-11-19）。返回 null＝本引用无键 memo（field 侧从未构建过，
   * 无条目可删，调用方跳过即可）。
   */
  keyOfBlock(block: BlockInfo): string | null
  /**
   * 按键精确失效（M1-99 复核洞修复）：重门恢复只删「本帧判定为裸的可见块」的键，
   * 不再全表扫 code 前缀——全量失效＝下一帧全篇每块重新提取内容（decorations.ts
   * buildBlockDecorations 先取内容再进门判），破硬边界②「滚入不许全篇 walk」。
   * 键不存在的删除是 no-op。`invalidateCodeBlocks` 保留为全量语义（调用方自行
   * 取用）；`onSyntaxLoaded` 的通知面已收窄到裸条目（M1-103 fix⑤；M1-126 起为
   * `upgradeBareCodeBlocks` 原位升级，不再删条目）。
   */
  invalidateKeys(keys: readonly string[]): void
  /**
   * 裸条目**原位升级**（M1-126，Chief 2026-11-20 终裁）：对裸集（`bareByKey` 索引，
   * 条目进索引即裸、出即终态）逐条用与构建路径同一份染色段拼装
   * （`codeHighlightSpecsOf`）重算，命中即把条目升级为含 `cm-md-syn-*` 的彩条目，
   * **不删条目、不触发重算**——替换掉的「删裸条目等 syntaxReady 帧重算」会让
   * 可见围栏块重走完整构建（同块建两遍，perBlock=2）。调用时机＝语言包加载完成
   * 通知（preview.ts `onSyntaxLoaded`，此刻染色数据已落 `syntax.ts` 缓存）。
   *
   * ctx 三件与构建路径同源：`doc`（同文档串）、`highlight`（同 `gatedHighlighter`
   * 通道，含视口门）、`extractGateOf`（同提取门谓词）。升级分流：
   * - 染色段数组（可空）＝升级完成：条目替换为彩条目、出索引（空数组＝纯文本
   *   降级终态，specs 原样保留、只出索引）。
   * - null（highlight pending / 提取门拒）＝保持裸条目原样，等下一批通知或
   *   M1-99 复检链。
   * - `gated` 条目（视口门拒写入的软裸）不升级——裸是门降级结果不是终态，
   *   交既有 M1-99 复检链（命中方按当前门判复检）。
   */
  upgradeBareCodeBlocks(ctx: {
    readonly doc: string
    readonly highlight?: CodeHighlighter
    readonly extractGateOf?: (block: BlockInfo) => boolean
  }): void
}

interface BlockCacheEntry {
  /** 构建时该块行首的文档偏移。 */
  readonly base: number
  readonly specs: readonly DecorationSpec[]
  /**
   * 该块的行内 span（（十八）①）：**块内相对偏移**，块整体位移不用平移、不用重扫；
   * 与 spec 同条目进缓存，键不含 `references`（（十七）②），解析归 assemble 每帧。
   */
  readonly inline: BlockInlineSpans
  /**
   * 软裸条目标记（M1-99 复核洞修复）：条目构建时该块被视口门拒绝（带 lang、快照
   * 在、块不在视口）——裸是门降级的结果，不是块的终态。键按内容共享（（十七）②）
   * 不含门态，同文双块下「视口外块先写的裸条目」会被「视口内同文块」命中成永久
   * 裸（活锁，Chief 2026-11-19 复核洞）；命中方按当前门判复检，门已放行即弃用重建。
   * false＝门未拒绝（门内构建 / 无 lang / 快照缺失的 fail-closed 帧），命中即信，
   * 恢复语义与既有链（onSyntaxLoaded 全量失效＋ensure 重门）一致。
   */
  readonly gated: boolean
}

/**
 * 拼键 memo 的驻留值（M0-36 ①b）：键串 + 生成它时的全部输入。键串的贵处在
 * `doc.slice` + 模板拼接；四个动态值（活动/层级/两类引用发射权）只是查表。
 * 复用条件 = 同一 BlockInfo 引用且这份输入逐项未变，比对不过就重建键串回写。
 * `relFrom`（M1-76）：键串第二段（`from − lineStart`）的生成时值——谱系回退用它
 * 验证「键串的全部输入在新块上逐位重现」，是键串可复用的充要输入之一。
 */
interface BlockKeyMemo {
  readonly key: string
  readonly from: number
  readonly to: number
  readonly relFrom: number
  readonly active: number
  readonly level: number
  readonly quoteLine: number
  readonly quoteMarker: number
}

class BlockDecorationCache implements DecorationBlockCache {
  hits = 0
  misses = 0
  inlineMisses = 0
  keyMemoMisses = 0
  rekeySliceCalls = 0
  shiftCopies = 0
  assemblerCopiedSpecs = 0
  assemblerBlockSortedSpecs = 0
  memoedKeyCalls = 0
  private readonly entries = new Map<string, BlockCacheEntry>()
  /**
   * 裸条目反向索引（M1-126，Chief 2026-11-20 终裁①）：key → 产生该裸条目的块引用。
   **进索引即裸、出即终态**——不做 `bare: boolean` 标记，不两张表记同一件事：条目在
   * `bareByKey` 里＝它还是「高亮未就绪时建出的纯文本条目」，等语言包就绪后由
   * `upgradeBareCodeBlocks` 原位升级；被删（`deleteEntry`）或被升级替换（`put` 传
   * `bareBlock: null`）＝终态（含 highlight 返回空数组的纯文本降级终态）。单一真相
   * 源，省掉 flag 与索引漂移这一整类 bug。值存块引用：升级时要用块位置重跑染色段
   * 拼装（`codeBlockPartsOf`＋`codeHighlightSpecsOf`），条目本身不存块引用；引用是
   * 「put 那刻」的快照，命中帧由 `refreshBareRef` 刷新到当前块（判回修复①）——键串
   * 在整体位移下不变，陈旧引用会让升级腿按旧坐标切新 doc。
   */
  private readonly bareByKey = new Map<string, BlockInfo>()
  /**
   * 拼键 memo（M0-36 ①b）：键串按 BlockInfo 引用缓存。scan 对编辑点之前的块
   * **原引用复用**（`scan.ts` 的 isBefore 分支），同一引用跨帧再到来时省掉整串拼接。
   * `clear()`/`evict()` 不清它：memo 只产键，条目仍由下面的字符串 Map 把关——
   * 陈旧键最多多算一次拼接或一次 miss，不会错命中。
   */
  private readonly keyMemo = new WeakMap<BlockInfo, BlockKeyMemo>()
  /**
   * 块流排序产物 memo（M1-89 A2）：键 = 块流 specs 原数组引用，值 = 该数组按
   * `specCompare` 排序后的拷贝。前提＝数组内容永不被改写——缓存条目零拷贝引用
   * （A1）、排序只发生在 miss 的浅拷贝上，所以「引用相同 ⇒ 排序序相同」，未变块流
   * 跨帧命中免拷贝免 sort。只收 deltas 为 null 的均匀流：逐 spec deltas 的对齐流
   * 排序序依赖 delta 数组、不能只按 specs 引用记忆（且对齐流每帧 fresh 构建，本就
   * 不会命中）；流级 delta 不进 memo——同文双块共享同一条目、base 不同 ⇒ delta
   * 不同，delta 由使用者（命中构造的流对象）带上。条目随数组引用死亡自动消失
   * （WeakMap），`evict`／`clear` 无需同步。
   */
  readonly assemblerSortMemo = new WeakMap<DecorationSpec[], DecorationSpec[]>()

  /**
   * 已建块标记（M1-103 甲案排空途中重建）：块引用 → 「该块的装饰至少完整构建过一次」。
   * 排空途中的键入/光标帧据此把 miss 分成两类：建过的块（邻域，键真变）照常同步重建，
   * 与 <600 全量档逐键计数逐位对齐（typing-cost 尺寸无关判据）；没建过的块（装载切片
   * 未排空的尾部）连键都不拼，记区间交还排空队列——尾部绝不搭乘键入帧。WeakSet 随
   * 块引用死亡自动消失；条目淘汰（evict）不清它——「建过」是历史事实，条目被淘汰后
   * 下一帧 miss 会照常重建（全量路径同款语义）。
   */
  readonly builtBlocks = new WeakSet<BlockInfo>()

  /**
   * 唯一删条目路径（M1-126，Chief 终裁②）：条目表与裸索引同点同步清。所有删除
   * （`clear` 除外——它两表同清）必须走这里：漏清裸索引的后果不是泄漏，是
   * `upgradeBareCodeBlocks` 回头把已就绪条目当裸升级，把已彩 specs 覆盖掉。
   */
  private deleteEntry(key: string): void {
    this.entries.delete(key)
    this.bareByKey.delete(key)
  }

  clear(): void {
    this.entries.clear()
    this.bareByKey.clear()
  }

  /**
   * 命中帧刷新裸索引引用（M1-126 判回修复①，Chief 2026-11-20）：裸索引存 put 那刻
   * 的块引用，命中路径只消费条目、不写索引。键串第二段是相对量、块未被编辑时内容段
   * 也不变——块整体位移后键不变、条目照常命中，而旧引用的 from/to 已移位，升级腿
   * 会按旧坐标切新 doc（判回缺陷窗口）。size 快退＝索引空的热路径零成本；只刷已在
   * 索引的键，不把彩条目（终态）误插进去。
   */
  refreshBareRef(key: string, block: BlockInfo): void {
    if (this.bareByKey.size > 0 && this.bareByKey.has(key)) this.bareByKey.set(key, block)
  }

  /**
   * 只删代码块条目（M1-29 b1）：键首段是 `block.kind`（`\u0000` 分隔，见
   * `buildDecorationsCached` 的拼键；`BlockKind` 字面量不含 `\u0000`），按前缀判别。
   * 扫全表而非旁路维护 kind 索引：条目上限 ~4096，扫描远低于一次块级重算，
   * 且没有第二结构的同步问题；Map 迭代中删当前键安全。
   */
  invalidateCodeBlocks(): void {
    for (const key of this.entries.keys()) {
      if (key.slice(0, key.indexOf('\u0000')) === 'code') this.deleteEntry(key)
    }
  }

  /**
   * 裸条目原位升级（M1-126，Chief 终裁）：接口注释见声明处。流程：
   * ① 拷贝迭代裸索引（升级过程会 `deleteEntry` 改表，不拷贝会跳条目）；
   * ② 条目已不在（被 invalidate/evict 先清）→ `deleteEntry` 自愈死键；
   * ③ `gated` 条目跳过——裸是门降级结果不是终态，交既有 M1-99 复检链；
   * ④ 升级前校验块引用对位（判回修复②，Chief 2026-11-20 两道令）：引用所指行首
   *    ≠ 条目 base（坐标系变，原位升级会被消费端 delta 二次平移）或键串内容段
   *    ≠ 引用切出的文本（内容变，陈旧引用）→ `deleteEntry` 一次性重算；**禁写
   *    rebase 算术**（令原话：那段差值加减是下一个 bug 的温床）。残量语义：位移帧
   *    该块建两遍（perBlock=2）＝设计结果，A 腿探针纯装载窗不敲字仍应为 0。
   * ⑤ 与构建路径同源重跑染色段拼装（同 doc／同 highlight 通道／同提取门）：
   *    null＝pending 或门拒，保持裸条目等下一批；数组＝升级完成，`deleteEntry`
   *    出索引后 `put` 回彩条目（`bareBlock: null`）。数组为空＝纯文本降级终态，
   *    specs 原样保留、只出索引。升级不删条目、不触发重算——这是相对
   *    `invalidateBareCodeBlocks` 的本票正改：删条目等 syntaxReady 帧重取会让
   *    可见围栏块重走完整构建（同块建两遍，perBlock=2，红测实证）。
   */
  upgradeBareCodeBlocks(ctx: {
    readonly doc: string
    readonly highlight?: CodeHighlighter
    readonly extractGateOf?: (block: BlockInfo) => boolean
  }): void {
    for (const [key, block] of [...this.bareByKey]) {
      const entry = this.entries.get(key)
      if (!entry) {
        this.deleteEntry(key)
        continue
      }
      if (entry.gated) continue
      // 判回修复②（Chief 2026-11-20 两道令）：坐标系臂在前（行首 ≠ base——specs 是
      // 文档绝对坐标，失配时原位升级会被二次平移），内容臂在后（键串第三段 ≠ 引用
      // 切出的文本——陈旧引用指向的不是这个块）；失配即 deleteEntry，不消费 highlight。
      if (
        lineStartAt(ctx.doc, block.from) !== entry.base ||
        key.split('\u0000')[2] !== ctx.doc.slice(block.from, block.to)
      ) {
        this.deleteEntry(key)
        continue
      }
      const highlightSpecs = codeHighlightSpecsOf(
        block,
        codeBlockPartsOf(ctx.doc, block),
        ctx.highlight,
        ctx.extractGateOf,
      )
      if (highlightSpecs == null) continue
      this.deleteEntry(key)
      this.put(
        key,
        entry.base,
        highlightSpecs.length > 0 ? entry.specs.concat(highlightSpecs) : entry.specs,
        entry.inline,
        entry.gated,
        null,
      )
    }
  }

  keyOfBlock(block: BlockInfo): string | null {
    return this.keyMemo.get(block)?.key ?? null
  }

  invalidateKeys(keys: readonly string[]): void {
    for (const key of keys) this.deleteEntry(key)
  }

  /**
   * 命中返回零拷贝条目（M1-89 A1）：`specs` 是 base 锚定的缓存数组原引用、`base` 是
   * 构建时行首，平移量 `lineStart − base` 由调用方并进 BlockPart.delta，热路径不再
   * 逐 spec 物化；行内 span 原样复用（相对偏移，不随块位移变化）。未命中返回 null
   * 并计 miss，由调用方记。
   */
  get(
    key: string,
    _lineStart: number,
  ): {
    readonly specs: readonly DecorationSpec[]
    readonly base: number
    readonly inline: BlockInlineSpans
    readonly gated: boolean
  } | null {
    const entry = this.entries.get(key)
    if (!entry) return null
    this.hits += 1
    return { specs: entry.specs, base: entry.base, inline: entry.inline, gated: entry.gated }
  }

  /**
   * 第 6 参 `bareBlock`（M1-126，Chief 终裁①）：本次构建产出的条目仍是裸条目时传
   * 块引用（入裸索引、等 `upgradeBareCodeBlocks` 升级），已是终态（含彩条目、
   * 纯文本降级终态、非代码块、活动块源码条目）传 null（同时确保出索引——同键
   * 曾以裸身份入索引后被同键覆盖时，靠这里摘除）。
   */
  put(
    key: string,
    lineStart: number,
    specs: readonly DecorationSpec[],
    inline: BlockInlineSpans,
    gated = false,
    bareBlock: BlockInfo | null = null,
  ): void {
    this.entries.set(key, { base: lineStart, specs, inline, gated })
    if (bareBlock != null) this.bareByKey.set(key, bareBlock)
    else this.bareByKey.delete(key)
  }

  /**
   * 取缓存键串（M0-36 ①b 腰带 + M1-76 谱系回退）：
   * ① 同引用腰带：scan 契约下复用引用的 from/to 不变，动态值未变 → 直接给键串；
   *    腰带不过说明契约被破或输入真变，计 miss 重拼（宁可重拼，防御性）。
   * ② 谱系回退：本引用无 memo，但 scan 背书它是上一帧某块的整块平移（`lineage` 即
   *    旧块引用）。键串的全部输入在新块上逐位重现——kind 同、整体平移（from/to 差
   *    相等）、相对行偏移 = 旧 relFrom、四动态值相等——就复用旧键串并**回写本帧
   *    memo**：键入是连续帧，本帧平移块就是下帧谱系的旧引用，不回写则谱系链断在
   *    第二键（红测实证：第 2/4/8 键回到 O(编辑点后块数)）。WeakMap.set 是查表级
   *    开销，条目仍由字符串 Map 把关，陈旧键最多一次 miss，不会错命中。
   * 两路都走不通才计 miss 返 null，由调用方重拼（`rekeySliceCalls` 同涨）。
   */
  memoedKey(
    block: BlockInfo,
    from: number,
    to: number,
    active: number,
    level: number,
    quoteLine: number,
    quoteMarker: number,
    lineStart: number,
    lineage: BlockInfo | null,
  ): string | null {
    this.memoedKeyCalls += 1
    const memoed = this.keyMemo.get(block)
    if (memoed) {
      if (
        memoed.from === from &&
        memoed.to === to &&
        memoed.active === active &&
        memoed.level === level &&
        memoed.quoteLine === quoteLine &&
        memoed.quoteMarker === quoteMarker
      ) {
        return memoed.key
      }
      this.keyMemoMisses += 1
      return null
    }
    if (lineage) {
      const prevMemo = this.keyMemo.get(lineage)
      if (
        prevMemo &&
        lineage.kind === block.kind &&
        from - prevMemo.from === to - prevMemo.to &&
        from - lineStart === prevMemo.relFrom &&
        prevMemo.active === active &&
        prevMemo.level === level &&
        prevMemo.quoteLine === quoteLine &&
        prevMemo.quoteMarker === quoteMarker
      ) {
        // 谱系命中也回写本帧 memo（键输入是本帧的 from/to/动态值）——续住谱系链。
        this.keyMemo.set(block, {
          key: prevMemo.key,
          from,
          to,
          relFrom: from - lineStart,
          active,
          level,
          quoteLine,
          quoteMarker,
        })
        return prevMemo.key
      }
    }
    this.keyMemoMisses += 1
    return null
  }

  /** 回写拼键 memo（miss 路径专用；hit 路径零分配）。 */
  memoKey(
    block: BlockInfo,
    key: string,
    from: number,
    to: number,
    relFrom: number,
    active: number,
    level: number,
    quoteLine: number,
    quoteMarker: number,
  ): void {
    this.keyMemo.set(block, { key, from, to, relFrom, active, level, quoteLine, quoteMarker })
  }

  /** 超限整表清空：打字让旧键缓慢累积，换文档后旧条目全失效，按当前块数给 4 倍余量。 */
  evict(cap: number): void {
    if (this.entries.size > cap) {
      // 走 deleteEntry 循环而非 entries.clear()（M1-126，Chief 点名）：裸索引在
      // 同一点同步清，整表清空也不会留下回头被误升级的死裸键。O(n) 与 clear 同阶。
      for (const key of [...this.entries.keys()]) this.deleteEntry(key)
    }
  }
}

/**
 * 单条 spec 平移到绝对位（M1-89 A1）：`shiftSpecs` 的逐条体抽出来——A1 后「逐 spec
 * 物化」只剩稀有点位（归并 blockOut 收集点、resolveFlatSpecs 的 delta≠0 项），热路径
 * 整流平移零拷贝。`marker` 的 `sourceFrom/sourceTo` 是文档绝对位置（点击落点 / M0-22
 * 勾选区间），随块平移。逐变体字面量构造（M0-36 ①b）。
 */
function shiftOne(spec: DecorationSpec, delta: number): DecorationSpec {
  switch (spec.type) {
    case 'marker':
      return {
        type: 'marker',
        from: spec.from + delta,
        to: spec.to + delta,
        marker: {
          text: spec.marker.text,
          kind: spec.marker.kind,
          level: spec.marker.level,
          sourceFrom: spec.marker.sourceFrom + delta,
          sourceTo: spec.marker.sourceTo + delta,
          ...(spec.marker.checked === undefined ? {} : { checked: spec.marker.checked }),
        },
      }
    case 'mark':
      return spec.attributes === undefined
        ? { type: 'mark', from: spec.from + delta, to: spec.to + delta, className: spec.className }
        : {
            type: 'mark',
            from: spec.from + delta,
            to: spec.to + delta,
            className: spec.className,
            attributes: spec.attributes,
          }
    case 'line':
      return { type: 'line', from: spec.from + delta, to: spec.to + delta, className: spec.className }
    case 'widget':
      return {
        type: 'widget',
        from: spec.from + delta,
        to: spec.to + delta,
        kind: spec.kind,
        block: spec.block,
        source: spec.source,
        attrs: spec.attrs,
      }
    case 'toc':
    case 'blockHide':
      // 防御分支：toc 永不入缓存（十七③），blockHide 也到不了平移路径；
      // 保 spread，未来变体加字段时漏平移会在这里炸出来。
      return { ...spec, from: spec.from + delta, to: spec.to + delta }
    default:
      // hide / atomic：只有 from/to 携带位置（attributes/attrs 都是内容）。
      return { type: spec.type, from: spec.from + delta, to: spec.to + delta }
  }
}

export function createDecorationBlockCache(): DecorationBlockCache {
  return new BlockDecorationCache()
}

/**
 * 与整篇 `buildDecorations` 逐项相等（含顺序）的增量路径：ctx 照旧每帧整篇预计算
 * （十六②，文档级数据不缓存），块级 spec 与该块的行内 span 同条目走缓存（（十八）①，
 * 引用 span 的解析仍归 assemble 每帧）；`mode === 'source'` 与整篇函数同样早退为 `[]`。
 * 不触碰缓存的使用方（`assembleBlockDecorations`）不变。
 * A1：返回 base 锚定 `FlatSpecs`——命中条目零拷贝引用，平移量进 `BlockPart.delta`。
 * 传 `blockOut` 时（M1-58 ②）顺路收集 field 消费的块级 spec（归并收集点已解析为
 * 绝对位），StateField 免每帧全量循环。
 */
export function buildDecorationsCached(
  input: BuildDecorationsInput,
  cache: DecorationBlockCache,
  blockOut?: DecorationSpec[],
): FlatSpecs {
  const { blocks, mode = 'hybrid' } = input
  if (mode === 'source') return EMPTY_FLAT
  return buildBlockParts(input, cache, blockDecorationContext(input), blocks, blockOut, true)
}

/**
 * 逐块循环＋归并（M1-103 甲案从 `buildDecorationsCached` 抽出，全量路径行为逐位
 * 不变）：`blocksToBuild` 是要过逐块缝的块序列（全量路径＝`input.blocks`；切片路径
 * ＝本片块子序列，按块序与 `parts` 对齐），`fullCtx` 恒由**全量** input 预计算——
 * 键与判定的跨块输入（活动/列表层级/引用发射权/松紧）不随切片面收窄（十七②硬约束）。
 * `docStreams` 只控制文档级流（引用/脚注定义行）是否随本批发射（整篇一次）。
 * 循环内 `ctx`＝`fullCtx`（键拼装与单块构建不带仪器化面），归并走 `instrumentCtx`
 * （A2 sort memo＋仪器化计数），与抽取前一致。
 */
/** 编辑帧的 changed 范围（新 doc 坐标 fromB/toB）是否贴合该块——排空途中重建帧
 * 里，编辑/新增块强制进同步构建判定的判据（邻域本体，不 defer）。用贴合（≤/≥）而非
 * 严格相交：纯插入的空老范围在新 doc 是 [fromB, fromB+len)，换行拆块时劈出的
 * 第二半块 `from === toB`，严格 `<` 会漏掉它——小档全量重建建过、大档被 defer，
 * 后续光标帧的 active 翻转就少记一次键账（typing-cost 两档逐键相等必红）。 */
function inChangedRanges(block: BlockInfo, changed?: readonly ChangedRange[]): boolean {
  if (changed == null) return false
  for (const range of changed) {
    if (block.from <= range.toB && block.to >= range.fromB) return true
  }
  return false
}

/** 排空途中重建帧的 assemble face：全块序剔除 `pending` 未建区间。未建块本帧不出
 * part，face 必须与 parts 一一对应，块级编号/排序才能与全量构建逐位一致；
 * `pending` 区间按文档序不重叠（defer 按块序追加并合并）。 */
function faceOfBlocks(
  blocks: readonly BlockInfo[],
  pending: readonly { from: number; to: number }[],
): readonly BlockInfo[] {
  const face: BlockInfo[] = []
  let at = 0
  for (const range of pending) {
    for (; at < range.from; at++) face.push(blocks[at]!)
    at = range.to
  }
  for (; at < blocks.length; at++) face.push(blocks[at]!)
  return face
}

function buildBlockParts(
  input: BuildDecorationsInput,
  cache: DecorationBlockCache,
  fullCtx: BlockDecorationContext,
  blocksToBuild: readonly BlockInfo[],
  blockOut: DecorationSpec[] | undefined,
  docStreams: boolean,
  /** `blocksToBuild` 首块在全量 `input.blocks` 里的块序偏移（切片路径＝fromIndex；计数器 perBlock 索引用）。 */
  blockOffset?: number,
  pending?: { from: number; to: number }[],
  changed?: readonly ChangedRange[],
): FlatSpecs {
  const store = cache as BlockDecorationCache
  const ctx = fullCtx
  const instrumentCtx: BlockDecorationContext = { ...fullCtx, instrument: store, sortMemo: store.assemblerSortMemo }
  const doc = input.doc
  const parts: BlockPart[] = []
  // M1-103 极性 A：门「已知」判，build pass 级取一次现值（pass 内无 dispatch，快照
  // 不会变；排空跨 tick 复用 input，每个 pass 重取）。未知门帧的处置见循环内 gateBare。
  const gateKnown = input.gateKnownOf?.() ?? true
  // 排空途中重建（M1-103 甲案）：assemble 的 face 只收**本帧真的出了 spec 的块**
  //（与 parts 一一对应，块序编号才与全量构建逐位一致）。未建块被剔出 face，其
  // 区间记录在 `pending` 里交还排空队列；`pending` 为空或不在场时 face＝全量。
  for (let blockIndex = 0; blockIndex < blocksToBuild.length; blockIndex++) {
    const block = blocksToBuild[blockIndex]!
    if (pending != null) {
      // 排空途中重建（M1-103 甲案）：键入/光标帧只做邻域工作，块分两类——
      // ① 建过的块（builtBlocks 有引用；平移块沿 lineage 探旧引用）：键入/光标帧里
      //    键真变的只有编辑点邻域，照常走下面全量同款的键→命中/重建路径，与
      //    <600 全量档逐键计数逐位对齐（typing-cost 尺寸无关判据的 rebase 侧）；
      // ② 没建过的块（装载切片未排空的尾部）：键都不拼（memoedKey/get 都不碰，
      //    免 O(尾部) doc.slice 重拼），记连续块序区间交还排空队列，尾部绝不搭乘
      //    键入帧。skip 不动 hits/misses 计数（skip≠build，等值护栏读数不漂）。
      // 编辑/新增块（changed 范围内，新 doc 坐标）引用必然全新、无 lineage 可探，
      // 强制进同步构建判定——这就是邻域本体，不 defer（defer 会让编辑块装饰晚一帧，
      // 大文档里码块逐键闪源码，体验不可收）。探针必须在拼键之前。
      const probe = input.carried?.get(block) ?? block
      if (!store.builtBlocks.has(probe) && !inChangedRanges(block, changed)) {
        const last = pending.length > 0 ? pending[pending.length - 1] : undefined
        if (last && last.to === blockIndex) last.to = blockIndex + 1
        else pending.push({ from: blockIndex, to: blockIndex + 1 })
        continue
      }
    }
    const lineStart = lineStartAt(doc, block.from)
    // 格内编辑态（M1-259 B①）照 `[TOC]` 永不入缓存先例：缓存键不含编辑态，编辑
    // 帧命中旧条目（无编辑面的 spec）会让编辑面不挂、退态帧又命中编辑面条目——
    // 键串加位涉及 memoedKey 全链，编辑态表格恒单块，直接绕缓存（miss/构建/不 put）。
    if (ctx.tableEditOf(block) != null) {
      store.misses += 1
      store.inlineMisses += 1
      parts.push(buildBlockDecorations(block, ctx))
      store.builtBlocks.add(block)
      continue
    }
    // 键 = seam 消费的全部跨块输入（十七②硬约束）；相对行偏移让块整体位移仍命中。
    // 拼键 memo（M0-36 ①b）：动态值先提出来（四次查表），同引用复用帧直接拿
    // memo 的键串，省掉 `doc.slice` + 模板拼接；比对不过（引用新 / 位置或动态
    // 变了）才重拼并回写。
    const active = ctx.isActiveOf(block) ? 1 : 0
    const level = ctx.listLevelOf(block)
    const quoteLine = ctx.quoteLineEmitOf(block) ? 1 : 0
    const quoteMarker = ctx.quoteMarkerEmitOf(block) ? 1 : 0
    // 谱系（M1-76）：scan 平移块的新引用对到旧块 memo，整块平移免重拼键串。
    const lineage = input.carried?.get(block) ?? null
    let key = store.memoedKey(block, block.from, block.to, active, level, quoteLine, quoteMarker, lineStart, lineage)
    if (key == null) {
      // 仪器化（M1-76）：键串重拼 = doc.slice + 模板拼接，逐键次数是机制判据。
      store.rekeySliceCalls += 1
      key = `${block.kind}\u0000${block.from - lineStart}\u0000${doc.slice(block.from, block.to)}\u0000${active}\u0000${level}\u0000${quoteLine}\u0000${quoteMarker}`
      store.memoKey(block, key, block.from, block.to, block.from - lineStart, active, level, quoteLine, quoteMarker)
    }
    const hit = store.get(key, lineStart)
    const denied = input.gatedOf?.(block) ?? false
    // M1-103 极性 A（探针修订 2026-11-19）：复检与写入**有意不对称**，各防一个已实证
    // 的洞——
    // ① 复检极性 gateBare = !gateKnown ∨ denied：未知门帧**不弃用** gated 命中（gated
    //    条目是已知最好的真相；未知帧重建只会再产裸 spec 且写成 gated=false，把门拒绝
    //    写入的软裸标记洗掉＝毒化）。可信帧上 `hit.gated && !gateBare` ⟹ 门已放行 ⟹
    //    弃用重建——别的同文块（共享键）门降级时写入的裸条目由此拿到自己的真彩条目，
    //    M1-99 复核洞的活锁链在此断开（syntax.duplicate-blocks 红测钉住）。
    // ② 写入极性＝denied（M1-99 原语义，**不含** !gateKnown 臂）：门标记面只收「门
    //    拒绝写入」，与 gateDeniesOf 注记同一条语义边界——快照缺失/失配的 fail-closed
    //    全局态不算拒绝，全篇皆裸属既有恢复链的语义面。曾按 put 不变量
    //    `gated ≡ (!gateKnown ∨ denied)` 把未知门帧也标 gated，探针实证其结构性翻车：
    //    field 路径里 field init（EditorState.create，快照必 null）与 doc 变更 field
    //    pass（快照恒滞后一帧）**帧帧都是未知门帧**，「未知门帧罕见」前提不成立——
    //    mount 后首个可信帧（纯选区）把 256 条 gated 命中全弃用、全量同步重建（G1
    //    hits 塌 0／assembler-frame-gate 第 6 键 220≠33 双红；一次性自愈，key7 恢复
    //    hits=254）。未知门帧的裸由重门恢复链兜底（ensureVisibleSyntax 可见裸检测），
    //    不进门标记。
    const gateBare = !gateKnown || denied
    if (hit && !(hit.gated && !gateBare)) {
      // A1 零拷贝：specs 原引用＋base 差值进 delta，平移解析推迟到消费端（分片窗/点击/回退）。
      // 命中消费同样标记已建（见 builtBlocks）：shift 块每帧新引用、只被命中消费过，
      // 不标记的话下一帧探针失败会被误 defer，装饰闪失（探针实测 hits 767→36）。
      store.builtBlocks.add(block)
      // M1-126 判回修复①（Chief 2026-11-20）：命中帧把裸索引里的块引用刷新为当前
      // 块——索引存 put 那刻的引用，键串（相对量＋内容）在整体位移下不变、照常命中，
      // 旧引用 from/to 却已移位；不刷新的话升级腿按旧坐标切新 doc，染色段全错位。
      store.refreshBareRef(key, block)
      parts.push({ specs: hit.specs, inline: hit.inline, base: hit.base, delta: lineStart - hit.base })
      continue
    }
    if (hit) {
      // 弃用的 gated 命中按 miss 记（hits 回吐）：护栏不变量「miss ⟺ 行内重扫」与
      // 「hit＝被消费的命中」都保持，等值护栏读数不漂。
      store.hits -= 1
    }
    // 行内与块级同票重算（（十八）①）：两个 miss 计数必须同步涨，护栏读这对数。
    store.misses += 1
    store.inlineMisses += 1
    const part = buildBlockDecorations(block, ctx)
    store.builtBlocks.add(block)
    // M1-103 e2e 只读计数点：真实构建 +1（命中不计）。绝对块序＝切片偏移＋本循环序，
    // perBlock 索引全文档一致；未开启时一次布尔判，零分配。
    recordDecorationBlockBuild((blockOffset ?? 0) + blockIndex)
    if (!part.specs.some((spec) => spec.type === 'toc')) {
      // 写入极性＝denied（上方注②）；复检极性＝gateBare（注①）——不对称见注。
      // 第 6 参（M1-126）：裸代码块条目随写随入裸索引，语言包就绪后原位升级，
      // 不再走「删条目等 syntaxReady 帧重算」（那条路让可见围栏块建两遍）。
      store.put(key, lineStart, part.specs, part.inline, denied, bareCodeBlockOf(key, active, part.specs, block))
    }
    parts.push(part)
  }
  store.evict(Math.max(4096, fullCtx.blocks.length * 4 + 64))
  const face: readonly BlockInfo[] =
    pending != null && pending.length > 0 ? faceOfBlocks(blocksToBuild, pending) : blocksToBuild
  return assembleBlockDecorations(instrumentCtx, parts, blockOut, { blocksFace: face, docStreams })
}

/**
 * M1-103 甲案切片缝：按块序区间 [fromIndex, toIndex) 构建本片。`ctx` 由调用方以
 * **全量** input 预计算并跨片复用（一个排空序列一份，跨块输入不随片收窄）；本片
 * 只把 `input.blocks.slice(fromIndex, toIndex)` 过逐块缝，缓存照常写穿（键与全量
 * 构建逐位一致）。`docStreams` 只在首个落地的片传 true（文档级流整篇一次）。
 * `mode === 'source'` 早退与全量路径一致。
 */
export function buildDecorationsSlice(
  input: BuildDecorationsInput,
  cache: DecorationBlockCache,
  blockOut: DecorationSpec[] | undefined,
  ctx: BlockDecorationContext,
  fromIndex: number,
  toIndex: number,
  docStreams: boolean,
): FlatSpecs {
  const { blocks, mode = 'hybrid' } = input
  if (mode === 'source') return EMPTY_FLAT
  return buildBlockParts(
    input,
    cache,
    ctx,
    blocks.slice(fromIndex, toIndex),
    blockOut,
    docStreams,
    fromIndex,
  )
}

/**
 * M1-103 甲案排空途中重建缝：装载切片未排空时，键入/光标帧的整值替换走这里——
 * 邻域（建过且键真变的块＋`changed` 范围内的编辑/新增块）照常同步重建，与
 * <600 全量档逐键计数逐位对齐；未建尾部连键都不拼，块序区间经 `pending` 交还
 * 排空队列，绝不搭乘键入帧（硬约束③）。`changed` 用新 doc 坐标（ChangedRange
 * 的 fromB/toB）。与全量 `buildDecorations` 的差异只在「未建块晚建」：排空完成后
 * 键入帧 pending 恒空，产物与全量路径逐位一致。`docStreams` 恒 true：整值替换帧
 * 若不补发文档级流，文档级装饰会丢，照旧整篇发射。`mode === 'source'` 早退与
 * 全量路径一致（源模式无排空队列，无此风险）。
 */
export function buildDecorationsDrainAware(
  input: BuildDecorationsInput,
  cache: DecorationBlockCache,
  blockOut: DecorationSpec[] | undefined,
  ctx: BlockDecorationContext,
  changed?: readonly ChangedRange[],
): { flat: FlatSpecs; pending: { from: number; to: number }[] } {
  if (input.mode === 'source') return { flat: EMPTY_FLAT, pending: [] }
  const pending: { from: number; to: number }[] = []
  // input.blocks 即全量序列，blockOffset＝0（perBlock 索引＝块序号）。
  const flat = buildBlockParts(input, cache, ctx, input.blocks, blockOut, true, 0, pending, changed)
  return { flat, pending }
}
