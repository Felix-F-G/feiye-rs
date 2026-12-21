/**
 * 文档级引用定义索引（M0-21）：`[label]: https://x "title"`。
 *
 * 全仓**只有这一份** label 归一化与「重复定义首个胜」的实现：remark 路线（导出/大纲/搜索）
 * 走 `buildLinkReferences(ast)`，编辑期 lezer 路线走 `buildLinkReferencesFromTree(root, text)`，
 * 两边共用 `normalizeLinkLabel` / `createLinkReferenceIndex`，keys 才能对上。
 *
 * 纯函数、无全局状态；不 import 任何解析器或编辑器库——lezer 节点只按结构类型接收。
 */
import type { Definition, Nodes } from 'mdast'
import { decodeCharacterReference } from './char-ref'

/** 索引里的一条定义：目标 + 定义区间（原文 UTF-16 offset，不含行尾换行）。 */
export interface LinkReference {
  readonly url: string
  readonly title?: string
  readonly from: number
  readonly to: number
}

/** 从任意解析结果里收出来的原始定义（key 还没归一化）。 */
export interface LinkDefinition {
  readonly label: string
  readonly url: string
  readonly title?: string
  readonly from: number
  readonly to: number
}

export interface LinkReferenceOptions {
  /** 重复定义：首个胜，后续只报告（不改源码、不抛错）。 */
  readonly onDuplicate?: (dropped: LinkDefinition, kept: LinkReference) => void
}

const MARKDOWN_WHITESPACE = /[\t\n\r ]+/g

/** CommonMark 的 ASCII 标点集合（反斜杠只能转义这些字符）。 */
const ASCII_PUNCTUATION = /[!-/:-@[-`{-~]/
/** 字符引用的最大长度上限（`&` 到 `;`，CommonMark 实体名最长 32）。 */
const MAX_REFERENCE_LENGTH = 33

/**
 * label 归一化：与 CommonMark / remark 同一套 canonical form。
 *
 * 折叠 Markdown 空白、去首尾空白、先小写再大写（`ϴ`/`θ` 这类字符只小写会撞错，
 * micromark 用的就是 lower+upper），最后 NFC 让兼容等价的 Unicode 命中同一个 key。
 * 返回的是**大写**串——原型链上不存在大写属性名，避免 `constructor` 之类的 key 撞车。
 */
export function normalizeLinkLabel(label: string): string {
  return label
    .normalize('NFC')
    .replace(MARKDOWN_WHITESPACE, ' ')
    .replace(/^ | $/g, '')
    .toLowerCase()
    .toUpperCase()
}

/**
 * CommonMark 反转义：`\X`（X 为 ASCII 标点）+ 字符引用。
 *
 * 编辑期 lezer 树保留**源码原文**，remark 的 `label`/`url`/`title` 是**已反转义**的；
 * 两条路线要对上同一个 key，lezer 侧必须先过这一层。不做这层时，
 * `[a\\b]:` 的 key 是 `A\\B`、引用 `[a\b]` 的 key 是 `A\B`，永远匹配不上（QA 2026-11-12 实探）。
 * 认不出的引用原样保留（`&nope;` 不吞字符）。
 */
export function unescapeMarkdownText(raw: string): string {
  if (!raw.includes('\\') && !raw.includes('&')) return raw
  let out = ''
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index]
    if (char === '\\' && index + 1 < raw.length && ASCII_PUNCTUATION.test(raw[index + 1])) {
      out += raw[index + 1]
      index += 1
      continue
    }
    if (char === '&') {
      const semicolon = raw.indexOf(';', index + 1)
      if (semicolon > index + 1 && semicolon - index < MAX_REFERENCE_LENGTH) {
        const decoded = decodeCharacterReference(raw.slice(index, semicolon + 1))
        if (decoded != null) {
          out += decoded
          index = semicolon
          continue
        }
      }
    }
    out += char
  }
  return out
}

/** 建索引：归一化 key、重复取首个；空 label 丢弃。 */
export function createLinkReferenceIndex(
  definitions: Iterable<LinkDefinition>,
  options: LinkReferenceOptions = {},
): Map<string, LinkReference> {
  const index = new Map<string, LinkReference>()
  for (const definition of definitions) {
    const key = normalizeLinkLabel(definition.label)
    if (key === '') continue
    const kept = index.get(key)
    if (kept) {
      options.onDuplicate?.(definition, kept)
      continue
    }
    index.set(
      key,
      definition.title != null
        ? { url: definition.url, title: definition.title, from: definition.from, to: definition.to }
        : { url: definition.url, from: definition.from, to: definition.to },
    )
  }
  return index
}

function collectDefinitions(node: Nodes, out: LinkDefinition[]): void {
  if (node.type === 'definition') {
    const definition = node as Definition
    const from = definition.position?.start.offset
    const to = definition.position?.end.offset
    if (from != null && to != null) {
      const title = definition.title ?? undefined
      out.push({
        label: definition.label ?? definition.identifier,
        url: definition.url,
        ...(title != null ? { title } : {}),
        from,
        to,
      })
    }
    return
  }
  const children = (node as Nodes & { children?: Nodes[] }).children
  for (const child of children ?? []) collectDefinitions(child, out)
}

/** remark AST → 原始定义（文档顺序；定义可以在引用块 / 列表里）。 */
export function collectLinkDefinitions(ast: Nodes): LinkDefinition[] {
  const out: LinkDefinition[] = []
  collectDefinitions(ast, out)
  return out
}

/** remark AST → 文档级索引（导出 / 大纲 / 搜索等非编辑期路径）。 */
export function buildLinkReferences(
  ast: Nodes,
  options: LinkReferenceOptions = {},
): Map<string, LinkReference> {
  return createLinkReferenceIndex(collectLinkDefinitions(ast), options)
}

/**
 * lezer 语法树节点的**结构**类型：`@lezer/common` 的 `SyntaxNode` 直接满足它。
 * 本包不 import lezer（依赖方向 markdown-core → 无解析器），编辑期从 editor-core 传入。
 */
export interface LinkSyntaxNode {
  readonly name: string
  readonly from: number
  readonly to: number
  readonly firstChild: LinkSyntaxNode | null
  readonly nextSibling: LinkSyntaxNode | null
}

function childNamed(node: LinkSyntaxNode, name: string): LinkSyntaxNode | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === name) return child
  }
  return null
}

/** `<https://x>` 这种尖括号目标去掉外层尖括号（与 remark 的 `url` 同形）。 */
function cleanDestination(raw: string): string {
  return raw.length >= 2 && raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw
}

/** `"t"` / `'t'` / `(t)` 去外层定界符；没定界符原样返回。 */
function cleanTitle(raw: string): string {
  if (raw.length >= 2) {
    const first = raw[0]
    const last = raw[raw.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'") || (first === '(' && last === ')')) {
      return raw.slice(1, -1)
    }
  }
  return raw
}

/**
 * 块内容容器白名单（M1-111）：`LinkReference` 是块级节点，只可能出现在块内容容器的
 * 子树里。@lezer/markdown 的块容器面就这几个：Document / Blockquote / BulletList /
 * OrderedList / ListItem（Table 防御性放行——GFM 表格单元格是行内流，产不出块级
 * 定义，多下钻一层只为将来块扩展有变时先红在对拍）。其余节点按叶处理不再下钻：
 * 行内子树（Paragraph / 标题的 inline 内容）与代码 / HTML 块占节点数大头，5000 档
 * 的全树遍历从 ~30 万节点降到块级骨架。语义由 36 语料＋三档 fixture 逐字节对拍与
 * links.test.ts 钉住。
 */
const LINK_CONTAINER_NODES = new Set([
  'Document',
  'Blockquote',
  'BulletList',
  'OrderedList',
  'ListItem',
  'Table',
])

/**
 * lezer 语法树 → 原始定义。
 *
 * 只认 `LinkReference` 节点（`[label]: url "title"`），不按正则扫全文：代码块里的
 * `]:` 不会被误伤。lezer **不校验**引用有没有定义，所以这里只负责「定义有哪些」，
 * 「引用处能不能解析」由索引查表决定。
 */
export function collectLinkDefinitionsFromTree(
  root: LinkSyntaxNode,
  text: string,
): LinkDefinition[] {
  const out: LinkDefinition[] = []

  const visit = (node: LinkSyntaxNode): void => {
    if (node.name === 'LinkReference') {
      const label = childNamed(node, 'LinkLabel')
      const url = childNamed(node, 'URL')
      if (label && url) {
        const title = childNamed(node, 'LinkTitle')
        // 三条都要反转义：remark 侧给的是解码后的值，不转义就永远对不上 key / url / title。
        const labelText = unescapeMarkdownText(text.slice(label.from + 1, label.to - 1))
        const urlText = unescapeMarkdownText(cleanDestination(text.slice(url.from, url.to)))
        const titleText = title
          ? unescapeMarkdownText(cleanTitle(text.slice(title.from, title.to)))
          : null
        out.push({
          label: labelText,
          url: urlText,
          ...(titleText != null ? { title: titleText } : {}),
          from: node.from,
          to: node.to,
        })
      }
      // 定义内部不会再有定义，不往下走。
      return
    }
    // 容器白名单剪枝（M1-111）：非容器节点当叶，不下钻。
    if (!LINK_CONTAINER_NODES.has(node.name)) return
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
  }

  visit(root)
  return out
}

/** lezer 语法树 → 文档级索引（编辑期；与 remark 路线共用同一套归一化与首发胜）。 */
export function buildLinkReferencesFromTree(
  root: LinkSyntaxNode,
  text: string,
  options: LinkReferenceOptions = {},
): Map<string, LinkReference> {
  return createLinkReferenceIndex(collectLinkDefinitionsFromTree(root, text), options)
}

/**
 * 定义索引的内容签名（M0-30）：widget 投影缓存键的键成分。
 *
 * 只由 `normalizedLabel → url\ttitle` 决定，按 key 排序拼接；**不含 from/to**——
 * 定义上方多敲一个字就换签名的话，每次按键全量重解析，缓存等于没有（ADR-0007）。
 * 在建索引处算一次、随索引携带，不在投影层对 `Map` 懒算（可变对象会拿到过期值）。
 */
export function linkReferenceSignature(references: ReadonlyMap<string, LinkReference>): string {
  const lines: string[] = []
  const entries = [...references].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  for (const [key, ref] of entries) lines.push(`${key} → ${ref.url}\t${ref.title ?? ''}`)
  return lines.join('\n')
}
