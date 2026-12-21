/**
 * `parseDocument`：Markdown 文本 → remark AST + `BlockInfo[]`。
 *
 * 纯函数、同步、无全局可变状态；不碰 DOM / CodeMirror / Electron / Node 内置模块。
 * 只 `parse` 不 `process`：不做 remark 插件变换，AST 就是原文的结构快照。
 */
import { unified } from 'unified'
import remarkParse from 'remark-parse'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import { remarkHighlight } from './highlight'
import { remarkSupersub } from './supersub'
import type { Code, Html, Image, Link, LinkReference as MdastLinkReference, Nodes, PhrasingContent, Root, RootContent, Table, TableCell, Text } from 'mdast'
import type { InlineMath, Math } from 'mdast-util-math'
import type { Point, Position } from 'unist'
import type { BlockAlign, BlockAttrs, BlockInfo, BlockKind } from './blocks'
import { normalizeLinkLabel } from './links'
import type { LinkReference } from './links'
import { htmlUnclosedTags, maskCodeRegions } from './html'
import { maskFrontMatter, parseFrontMatter, type FrontMatter } from './frontmatter'
import { spliceImageWidths } from './image-width'

/**
 * widget 能收到的节点类型（ADR-0001「适配与生命周期」第 1 条）。
 *
 * **定义权在这里**，`editor-core` 与 `widgets/render` 只 re-export / 引用。
 * 形状与 mdast 同形，但不是 mdast 的任意节点：只白名单六类，且**子节点不拍平**
 * （表格单元格里的行内格式仍是 mdast 的 `PhrasingContent`）。
 * `inlineMath` / `math` 来自 `mdast-util-math` 的声明合并（`remark-math` 接入后才成立）。
 */
export type MdNode = Image | InlineMath | Math | Code | Html | Table

export interface ParseDocumentOptions {
  /** 快照版本号；所有 offset 都属于该版本。默认 0。 */
  version?: number
  /** 是否启用 GFM（表格、任务列表、删除线…）。默认 true。 */
  gfm?: boolean
}

export interface ParsedDocument {
  /** mdast root：只读、可 `structuredClone`。 */
  ast: Root
  /**
   * 文档顺序（`from` 升序）的块序列；容器块与其子块存在包含关系
   * （`list ⊃ listItem ⊃ 段落/子列表`，`blockquote ⊃ 内部块`）。
   */
  blocks: readonly BlockInfo[]
  version: number
  /** 原文快照；`text.slice(from, to)` 可直接取出块源码 */
  text: string
  /**
   * 文首 front matter（M0-19）；没有则为 `null`。
   *
   * 带 `valid` / `error`：非法 YAML 仍整段按 front matter 处理（不回落成正文），
   * 原因给状态栏展示。只出现在这里，AST 里没有 yaml 节点。
   */
  frontMatter: FrontMatter | null
}

/** 叶子块：内部只有行内内容，不再往下扫描。 */
const LEAF_KINDS = new Set<BlockKind>([
  'frontmatter',
  'heading',
  'paragraph',
  'code',
  'table',
  'thematicBreak',
  'html',
  'mathBlock',
])

/** 容器块：子块的 depth = 自身 depth + 1。 */
const CONTAINER_KINDS = new Set<BlockKind>(['blockquote', 'list', 'listItem'])

const KIND_BY_NODE_TYPE: Readonly<Record<string, BlockKind>> = {
  heading: 'heading',
  paragraph: 'paragraph',
  blockquote: 'blockquote',
  list: 'list',
  listItem: 'listItem',
  code: 'code',
  table: 'table',
  thematicBreak: 'thematicBreak',
  html: 'html',
  math: 'mathBlock',
}

type Parser = { parse: (text: string) => Root }

// 缓存的是无状态 processor（unified 的 processor 构建较贵，parse 本身是纯函数）。
// 只省构建开销，不缓存解析结果：同输入仍返回全新快照。
const parserCache = new Map<boolean, Parser>()

function getParser(gfm: boolean): Parser {
  const cached = parserCache.get(gfm)
  if (cached) return cached
  // 数学与 GFM 正交：`remark-math` 常开（ADR-0001「数学节点的归属」）。
  // 行内高亮 `==x==` 常开（M1-9 / ADR-0010，非 GFM 语法，不随 gfm 开关）。
  // 上下标 `^x^`／`~x~` 常开（M1-287）。两条口径缺一不可：
  // 1) 注册顺序反直觉——micromark-util-combine-extensions 把后注册的 `text[code]`
  //    构造前置（`add !== 'after'` 走 before 队列 unshift），所以 remarkSupersub
  //    必须排在 remarkGfm **之后**，才在 `~` 上先试；
  // 2) `singleTilde: false`——`~x~` 归下标、`~~x~~` 才是删除线；不关单波浪线，
  //    remark-gfm 会用单 `~` 开删除线，`~a~~b~~c~` 退化成「删除线套删除线」。
  const base = unified().use(remarkParse).use(remarkMath).use(remarkHighlight)
  const parser = (gfm
    ? base.use(remarkGfm, { singleTilde: false }).use(remarkSupersub)
    : base.use(remarkSupersub)) as unknown as Parser
  parserCache.set(gfm, parser)
  return parser
}

function isFenced(codeFrom: number, text: string): boolean {
  const lineEnd = text.slice(codeFrom).search(/[\r\n]|$/)
  const firstLine = text.slice(codeFrom, lineEnd === -1 ? undefined : codeFrom + lineEnd)
  return /^ {0,3}(?:`{3,}|~{3,})/.test(firstLine)
}

function attrsFor(node: Nodes, kind: BlockKind, from: number, text: string): BlockAttrs {
  switch (kind) {
    case 'heading':
      return { level: (node as Nodes & { depth?: number }).depth ?? 1 }
    case 'code': {
      const code = node as Nodes & { lang?: string | null }
      return { lang: code.lang ?? '', fenced: isFenced(from, text) }
    }
    case 'list':
      return { ordered: (node as Nodes & { ordered?: boolean | null }).ordered ?? false }
    case 'listItem': {
      const item = node as Nodes & { checked?: boolean | null }
      return item.checked == null ? { task: false } : { task: true, checked: item.checked }
    }
    case 'table': {
      const table = node as Nodes & {
        align?: readonly BlockAlign[] | null
        children?: readonly { children?: readonly unknown[] }[]
      }
      const align = table.align ?? []
      return { align, columns: align.length || (table.children?.[0]?.children?.length ?? 0) }
    }
    case 'html':
      return { block: true }
    default:
      return {}
  }
}

function scan(node: Nodes, depth: number, text: string, out: BlockInfo[]): void {
  const kind = KIND_BY_NODE_TYPE[node.type]
  if (!kind) return

  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start != null && end != null) {
    out.push({ kind, from: start, to: end, depth, attrs: attrsFor(node, kind, start, text) })
  }

  if (LEAF_KINDS.has(kind)) return
  if (!CONTAINER_KINDS.has(kind)) return

  const children = (node as Nodes & { children?: Nodes[] }).children ?? []
  for (const child of children) scan(child, depth + 1, text, out)
}

/**
 * 合并「还欠闭合标签」的块级 HTML（M0-23）。
 *
 * CommonMark 的 type 6（`<div>`/`<table>`/`<details>` …）在空行处结束，remark 因此把
 * `<details>` 里夹空行的一整段切成「html 块 + 段落 + … + 一段 `</details>` 正文」。
 * Typora 口径是整块到自己的闭合标签，这里把后续兄弟节点吞进同一个 html 节点，
 * **AST 与 `BlockInfo` 同时只剩一个块**（两条路线不会各说一套）。
 *
 * 两条自保：① 后文根本没有同名闭合标签时不合并（保持 CommonMark，不吞到文件尾）；
 * ② 合并到平衡为止，平衡后立刻停（空行分隔的两段 div 互不吞并）。
 */
function mergeUnclosedHtml(children: readonly RootContent[], text: string): RootContent[] {
  const out: RootContent[] = []

  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    const merged = node.type === 'html' ? mergeFrom(children, index, text) : null
    if (merged) {
      out.push(merged.node)
      index = merged.last
      continue
    }
    const kids = (node as Nodes & { children?: RootContent[] }).children
    if (kids && kids.length > 0) {
      ;(node as unknown as { children: RootContent[] }).children = mergeUnclosedHtml(kids, text)
    }
    out.push(node)
  }

  return out
}

/**
 * M0-27：收集节点子树里的代码区偏移——行内代码（`inlineCode`）与围栏/缩进代码（`code`）
 * 在 remark 里就这两类节点。代码区对标签扫描不透明：里面的同名标签不是真实标签。
 */
function collectCodeRanges(node: Nodes, out: Array<{ from: number; to: number }>): void {
  if (node.type === 'code' || node.type === 'inlineCode') {
    const { start, end } = node.position ?? {}
    if (start?.offset != null && end?.offset != null) out.push({ from: start.offset, to: end.offset })
    return
  }
  const kids = (node as Nodes & { children?: Nodes[] }).children
  if (kids) for (const kid of kids) collectCodeRanges(kid, out)
}

function mergeFrom(
  children: readonly RootContent[],
  index: number,
  text: string,
): { node: Html; last: number } | null {
  const first = children[index] as Html
  const start = first.position?.start
  const end = first.position?.end
  if (start?.offset == null || end?.offset == null) return null
  const startOffset = start.offset
  const endOffset = end.offset

  // M0-27：扩 `raw` 前后把代码区遮成等长空白再判定——否则行内/围栏代码里的同名标签
  // 被当成真实开标签，`unclosed` 永远清不掉，整块放弃合并、`</div>` 以源码漏进正文。
  // 遮罩是等长替换，偏移不变；合并出的 `value` 仍是未遮罩原文。
  const codeRanges: Array<{ from: number; to: number }> = []
  collectCodeRanges(first, codeRanges)
  const unclosedOf = (to: number): readonly string[] =>
    htmlUnclosedTags(maskCodeRegions(text.slice(startOffset, to), startOffset, codeRanges))

  let raw = text.slice(startOffset, endOffset)
  let unclosed = unclosedOf(endOffset)
  if (unclosed.length === 0) return null

  // 后文得有同名闭合标签，否则按 CommonMark 到空行为止。
  const rest = text.slice(endOffset).toLowerCase()
  if (!unclosed.some((name) => rest.includes(`</${name}`))) return null

  let last = end
  let lastIndex = index
  while (unclosed.length > 0 && lastIndex + 1 < children.length) {
    lastIndex += 1
    const next = children[lastIndex]!
    collectCodeRanges(next, codeRanges)
    const nextEnd: Point | undefined = next.position?.end
    if (nextEnd?.offset == null) return null
    last = nextEnd
    raw = text.slice(startOffset, nextEnd.offset)
    unclosed = unclosedOf(nextEnd.offset)
  }
  if (unclosed.length > 0) return null

  return { node: { type: 'html', value: raw, position: { start, end: last } }, last: lastIndex }
}

/**
 * 单块片段解析（widget 投影用）：把一段块源码交给同一套 remark 解析，取真节点。
 *
 * 编辑期不能为了给 widget 造节点另写正则/切表——那是第三条解析路线（ADR-0001）。
 * 片段很小（一个块），调用方按 `kind + source` 缓存结果。
 */
export function parseFragment(markdown: string): Root {
  const root = getParser(true).parse(markdown) as Root
  // 与 `parseDocument` 同一口径：块内空行不结束未闭合的块级 HTML。
  // 少了这一步，widget 投影只拿到 details 的前半截 html 节点，块内内容整段丢失。
  root.children = mergeUnclosedHtml(root.children, markdown)
  // M1-239：`![alt](src =W)` 在 CommonMark 里整体失败成 text，这里拼回 Image。
  // 宽度语法的唯一识别点，两个解析入口同缝；识别口径与 data 契约见 image-width.ts 头注。
  spliceImageWidths(root, markdown)
  return root
}

/**
 * 带定义解析片段（M0-30，widget 投影用）：把文档级引用定义**注入片段尾部**再解析，
 * 按 micromark 的引用判定把引用式语法 resolve 成 `link` 节点。
 *
 * 三段事实决定了这个形状（探针实证）：
 * 1. micromark 在 parse 期就判「label 有没有定义」：无定义 → 直接降级 text（CommonMark
 *    「未定义引用显示原字面」的 micromark 实现），有定义 → 保留 `linkReference` 给渲染层。
 *    所以**必须注入定义文本**，否则片段里的引用永远是 text；`linkReference` → `link`
 *    的换壳由本函数做（remark parse 到此为止，与导出侧 remark-rehype 同语义）。
 * 2. 定义拼在片段**尾部**（`\n\n` 分隔）：cell 是单行、未闭合 html 块吞到空行为止，
 *    尾部定义不会被吸进块里。注入使 position 整体偏移——**不可信**，与
 *    `WidgetContext.node` 既有契约一致（widgets 不读 position）。
 * 3. GFM 表格单元格的 tokenize **裁掉了 label-end 构造**——cell 里的 `[a]` 整串留在
 *    text 节点里，注入定义也救不了（构造被裁，与定义无关）。所以 cell 的 text 还要按
 *    **原文切片 + 同一份定义**重走一遍解析（同 parser、同配置，只补齐被裁的构造；
 *    不是第三条解析路线），产物里出现 `linkReference` 才整组替换。
 *
 * M0-39 ①（ADR-0007 修订（二））：定义通道扩成 `defs = { links?, footnotes? }`，脚注定义
 * 与链接定义**同拼片段尾、同一次解析**——不开第二条参数通道、不开第二条解析路线。脚注侧
 * 两条探针事实（`m039-probe`，真 parser 对拍）：
 * - `footnoteReference` **不需要换壳**：定义进尾后 micromark 直接产节点；且脚注构造不走
 *   label-end，GFM 表格 cell 的 tokenize **不裁它**——cell 内引用从主解析直接回来，
 *   `expandTableCellText` 的重解析只服务链接（替换条件扩 `footnoteReference` 仅为防御对称）。
 * - 定义不在尾时 micromark 把 `[^x]` 降级成纯文本（与链接同判）：「未定义引用保持字面量」
 *   由 micromark 兑现（验收 4），投影侧不特判。
 *
 * resolve 规则：链接命中 → `link`（归一化单点在 links.ts 的 `normalizeLinkLabel`）；未命中 →
 * 还原为**原文字面** text（防御分支：micromark 判定与传入索引理论上同源，不命中不该发生）。
 * `footnoteReference` 保留原节点，命中 `numbers` 时把 1-based 编号写进 `data.mdFootnoteIndex`
 * （markdown-core 只做 AST 注记，不感知编辑器；`numbers` 未含的 label 无 data，渲染层回落）。
 * 根级 `definition` 与 `footnoteDefinition` 一律丢弃：定义不进投影产物。
 */
/** M0-39 ①：脚注侧 defs（`signature` 归 editor-core，markdown-core 只收结构子集）。 */
export interface FragmentFootnotes {
  /** 脚注定义块的原文拼接（编辑期首胜集的 doc 切片），原样拼进片段尾。 */
  defsText: string
  /** 规范化 label（`normalizeLinkLabel`，与 `FootnoteIndex` 的 label 同源）→ 1-based 编号。 */
  numbers: ReadonlyMap<string, number>
}

/** `parseFragmentWithReferences` 第二参（M0-39 组合 defs）：链接索引与脚注 defs 各占一字段。 */
export type FragmentDefs = {
  /** M0-30 链接索引（`buildLinkReferences` 产物）。 */
  links?: ReadonlyMap<string, LinkReference> | undefined
  /** M0-39 脚注侧（`signature` 归 editor-core，这里只收结构子集）。 */
  footnotes?: FragmentFootnotes | undefined
}

const EMPTY_REFERENCES: ReadonlyMap<string, LinkReference> = new Map()

export function parseFragmentWithReferences(markdown: string, defs?: FragmentDefs): Root {
  const links = defs?.links
  const footnotes = defs?.footnotes
  const linksText = links && links.size > 0 ? serializeDefinitions(links) : ''
  const footnotesText = footnotes?.defsText ?? ''
  // 同拼尾：链接定义在前、脚注定义在后，相邻行就是合法定义块；两段都空则不注入（直通）。
  const definitionsText = [linksText, footnotesText].filter((part) => part !== '').join('\n')
  if (definitionsText === '') return parseFragment(markdown)
  const source = `${markdown}\n\n${definitionsText}`
  const root = parseFragment(source)
  resolveReferencesIn(root.children, source, definitionsText, links ?? EMPTY_REFERENCES, footnotes)
  root.children = root.children.filter(
    (child) => child.type !== 'definition' && child.type !== 'footnoteDefinition',
  )
  return root
}

/** 索引 → 定义文本（label 用归一化后的 key，再解析归一化回自身，命中稳定）。 */
function serializeDefinitions(references: ReadonlyMap<string, LinkReference>): string {
  const lines: string[] = []
  for (const [key, ref] of references) {
    // 目标走 `<...>` 形式（url 里的空格只有它放得下）；`<` `>` `\` 反斜杠转义，防提前闭合。
    const url = ref.url.replace(/[<>\\]/g, '\\$&')
    const title = ref.title != null ? ` "${ref.title.replace(/["\\]/g, '\\$&')}"` : ''
    lines.push(`[${key}]: <${url}>${title}`)
  }
  return lines.join('\n')
}

function resolveReferencesIn(
  children: Nodes[],
  source: string,
  definitionsText: string,
  references: ReadonlyMap<string, LinkReference>,
  footnotes?: FragmentFootnotes,
): void {
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    if (node.type === 'linkReference') {
      const ref = references.get(normalizeLinkLabel(node.identifier))
      children[index] = ref ? toLink(node, ref) : literalText(source, node.position)
    }
    if (node.type === 'footnoteReference' && footnotes) {
      // 编号唯一来源是 `numbers`（编辑期 FootnoteIndex.order 的序位）：命中才写 data，
      // 未含的 label 保留无 data（渲染层回落旧占位，票钉③）。`Data` 是空接口（@types/unist
      // 无索引签名），经白名单形状写入，消费方按 ADR-0007 修订（二）契约读 `data.mdFootnoteIndex`。
      const number = footnotes.numbers.get(
        normalizeLinkLabel((node as { identifier?: string }).identifier ?? ''),
      )
      if (number != null) {
        ;(node as { data?: Record<string, unknown> }).data = {
          ...node.data,
          mdFootnoteIndex: number,
        }
      }
    }
    if (node.type === 'tableCell') {
      expandTableCellText(node, source, definitionsText, references, footnotes)
    }
    if ('children' in node) {
      resolveReferencesIn(node.children, source, definitionsText, references, footnotes)
    }
  }
}

function toLink(node: MdastLinkReference, ref: LinkReference): Link {
  return {
    type: 'link',
    url: ref.url,
    ...(ref.title != null ? { title: ref.title } : {}),
    children: node.children,
    position: node.position,
  }
}

/** 未命中引用还原成原文字面：position 区间切片就是 CommonMark 的原样文本（含转义前的形态）。 */
function literalText(source: string, position: Position | undefined): Text {
  const start = position?.start.offset
  const end = position?.end.offset
  return {
    type: 'text',
    value: start != null && end != null ? source.slice(start, end) : '',
    ...(position ? { position } : {}),
  }
}

/**
 * 表格 cell 的 text 按「原文切片 + 注入定义」重新解析（补齐被裁的 label-end 构造）。
 * 产物坐标以拼接文档为原点：resolve 在拼接文档内闭合（`literalText` 也切 doc），不污染
 * 外层坐标。产物不含 `linkReference` 就保留原 text——不含引用的 cell 零漂移。
 */
function expandTableCellText(
  cell: TableCell,
  source: string,
  definitionsText: string,
  references: ReadonlyMap<string, LinkReference>,
  footnotes?: FragmentFootnotes,
): void {
  const out: PhrasingContent[] = []
  let expanded = false
  for (const child of cell.children) {
    const start = child.type === 'text' ? child.position?.start.offset : undefined
    const end = child.type === 'text' ? child.position?.end.offset : undefined
    const raw =
      child.type === 'text' && start != null && end != null ? source.slice(start, end) : null
    const doc = raw == null ? null : `${raw}\n\n${definitionsText}`
    const first = doc == null ? null : parseFragment(doc).children[0]
    // 替换条件含 footnoteReference 是防御对称：cell tokenize 不裁脚注构造（探针实证），
    // 注入后引用从主解析直接回来、走不到这条重解析；万一某形态被裁，这里仍能补齐。
    if (
      first?.type !== 'paragraph' ||
      !first.children.some((c) => c.type === 'linkReference' || c.type === 'footnoteReference')
    ) {
      out.push(child)
      continue
    }
    resolveReferencesIn(first.children, doc!, definitionsText, references, footnotes)
    out.push(...first.children)
    expanded = true
  }
  if (expanded) cell.children = out
}

export function parseDocument(markdown: string, opts: ParseDocumentOptions = {}): ParsedDocument {
  const { version = 0, gfm = true } = opts
  const frontMatter = parseFrontMatter(markdown)
  // front matter 不交给 remark：等长遮蔽后它在 AST 里彻底消失（M0-19 / ADR-0001），
  // 于是导出与大纲不必再记「遇到 yaml 节点就跳过」这条规则，偏移也与原文逐字对齐。
  const source = frontMatter ? maskFrontMatter(markdown, frontMatter) : markdown
  const ast = getParser(gfm).parse(source)
  ast.children = mergeUnclosedHtml(ast.children, source)
  // M1-239：宽度语法与 parseFragment 同缝（源用遮蔽后文本，front matter 等长遮蔽偏移不变）。
  spliceImageWidths(ast, source)

  const blocks: BlockInfo[] = []
  if (frontMatter) {
    blocks.push({ kind: 'frontmatter', from: frontMatter.from, to: frontMatter.to, depth: 0, attrs: {} })
  }
  for (const child of ast.children) scan(child, 0, source, blocks)

  return { ast, blocks, version, text: markdown, frontMatter }
}
