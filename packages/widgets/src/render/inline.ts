/**
 * 行内节点 → HTML（表格单元格、导出侧段落/标题/列表项共用）。
 *
 * **单一实现**：编辑期表格与导出共用这一份，避免两套行内渲染漂移（ADR-0003）。
 * 纯字符串、零 DOM；未知节点类型不丢内容（有子节点透传、有值转义）。
 */
import { escapeHtml, UNSAFE_SCHEME } from './escape'
import { renderFootnoteRef } from './footnotes'
import { renderImage } from './image'
import { renderMath } from './math'
import type { RenderView } from './types'

/** 行内节点：mdast 同形，只读这里用到的字段（子节点不拍平）。 */
export interface InlineNode {
  type: string
  value?: string
  children?: readonly InlineNode[]
  url?: string
  alt?: string | null
  title?: string | null
  /** mdast `footnoteReference`：没有 `value`，标记在 `label`/`identifier` 上。 */
  label?: string | null
  identifier?: string
  /** 源码位置：导出期靠 `start.offset` 把脚注引用对上索引编号（M0-26）。 */
  position?: { start?: { offset?: number | null } }
  /**
   * 投影期注记（M0-39 ①契约，ADR-0007 修订（二））：markdown-core 在片段解析期把 1-based
   * 编号写进 `data.mdFootnoteIndex`（命中 `numbers` 才有），渲染层纯消费、不另立编号来源。
   * M1-239 起另有 `mdImageWidth`（`![alt](src =W)` 宽度注记），image 分支原样透传。
   */
  data?: {
    mdFootnoteIndex?: number
    hName?: string | undefined
    mdImageWidth?: { width: number; attrFrom: number; attrTo: number }
  }
}

/**
 * 链接：只放行非 `javascript:` 等危险协议。
 * 不安全协议只保留文字，不出 `href`（`href` 本身就是注入面）。
 *
 * 导出期保留 `data-md-action`：模板零脚本，这个属性没有行为，纯粹与编辑期同构；
 * 若将来想从导出物里去掉，属于 ADR-0003 白名单第 1 项的变更，要改 ADR。
 */
function renderLink(node: InlineNode, view: RenderView): string {
  const url = node.url ?? ''
  const label = renderInlineNodes(node.children ?? [], view)
  if (url.length === 0 || UNSAFE_SCHEME.test(url)) return label
  const title = node.title ? ` title="${escapeHtml(node.title)}"` : ''
  return `<a class="md-link" href="${escapeHtml(url)}"${title} data-md-action="open-link">${label}</a>`
}

/**
 * m1-283：**零属性 `<br>` 例外**——行内 html 节点的值 `trim()` 后整体就是 `<br>`／`<br/>`／
 * `<br />`（大小写不敏感）时，直接出字面 `<br>`，不经净化器。
 *
 * 为什么需要这条：源文档里的字面 `<br>`（格内 Shift+Enter 的产物）在编辑期走真净化器
 * （白名单含 `br`）出真换行；导出面不传 `sanitize` 时落 `DROP_HTML_BLOCK`（恒空），净化
 * 结果为空再回落 `escapeHtml`，于是导出物与 PDF 出 `&lt;br&gt;`——同一个文档两副样子。
 *
 * 边界（写死，不许扩大）：只认**零属性**形态；`<br class="x">`、`<br onclick=…>` 等带属性
 * 的一律走原路（净化器给什么给什么，空则转义原文）。块级 html、`DROP_HTML_BLOCK`、
 * `HTML_BLOCK_DROPPED` 降级与警告都不受这条影响。
 *
 * A 路线后冗余，留待下版清理：M1-286 起导出装配注入编辑期同一份净化器（DOMPurify 本就
 * 保留零属性 `<br>`），这条窄例外不再承担修复职责；本版**不回收**，行为保持不变。
 */
const BARE_BR_RE = /^<br\s*\/?>$/i

/**
 * m1-285：**整串就是一条 HTML 注释**——`trim()` 后 `<!--` 开头、`-->` 收尾，且中间不再出现
 * `-->`（再出现说明第一段已经闭合，后面还有别的字符）。
 *
 * 为什么不用 `^<!--[\s\S]*-->$`：那条会连 `<!-- a --> 中间 <!-- b -->` 一起放行——两头是注释、
 * 中间是正文，整串并不是「一个注释」。判定标准是「整串就是一个完整注释」，故中间禁 `-->`。
 */
const WHOLE_COMMENT_RE = /^<!--(?:(?!-->)[\s\S])*-->$/

/**
 * 注释是**不可渲染**的东西：整串一条注释时原样交出去（浏览器不显示、源码可回读），
 * 不经净化器——DOMPurify 会把注释整条剥掉，剥完为空就回落 `escapeHtml`，用户在导出物里
 * 就看见 `&lt;!-- … --&gt;` 了。只放行整串一条注释；`<!-- x --><script>…` 这类不匹配，
 * 仍走原路（行内转义／块级 DROP），零脚本不破。块级调用点见 `packages/export/src/walk.ts`。
 */
export function isWholeHtmlComment(value: string): boolean {
  return WHOLE_COMMENT_RE.test(value.trim())
}

/** 见 `BARE_BR_RE`：零属性 `<br>` 例外，其余行内 html 不放开（m1-283）。 */
function isBareLineBreak(value: string): boolean {
  return BARE_BR_RE.test(value.trim())
}

/** 行内节点 → HTML。未知类型：有子节点就透传子节点，有值就转义值，绝不丢内容。 */
export function renderInlineNode(node: InlineNode, view: RenderView): string {
  const children = node.children ?? []
  switch (node.type) {
    case 'text':
      return escapeHtml(node.value ?? '')
    case 'emphasis':
      return `<em>${renderInlineNodes(children, view)}</em>`
    case 'strong':
      return `<strong>${renderInlineNodes(children, view)}</strong>`
    case 'delete':
      return `<del>${renderInlineNodes(children, view)}</del>`
    // 行内高亮 `==x==`（M1-9，ADR-0010）：导出产裸 `<mark>` 不加类；与手打 `<mark>`
    // HTML 同一元素，base.css 单规则 `mark, .cm-md-highlight` 吃 `--md-highlight-bg`。
    case 'highlight':
      return `<mark>${renderInlineNodes(children, view)}</mark>`
    // m1-287：上标 `^x^`／下标 `~x~`——1.8.0 起 markdown-core 直接出 AST 节点
    // （`data.hName` 为 sup/sub），不经净化器、不扩白名单。原生元素、**不带内联 style**：
    // 字号与位移交给浏览器默认与主题（内联值会压过 themes）；类名与 `md-footnote-ref`
    // 同族，只作主题挂点——脚注那套 `<sup>` 不在本分支内，不受影响。
    case 'superscript':
      return `<sup class="md-sup">${renderInlineNodes(children, view)}</sup>`
    case 'subscript':
      return `<sub class="md-sub">${renderInlineNodes(children, view)}</sub>`
    case 'inlineCode':
      return `<code class="md-inline-code">${escapeHtml(node.value ?? '')}</code>`
    case 'inlineMath':
      return renderMath({ value: node.value ?? '' }, view, 'inline')
    case 'image':
      // data 原样透传（M1-239）：宽度注记住在 data.mdImageWidth，renderImage 经
      // imageWidthOf 消费；行内重建节点时丢了它，段落混排图在导出与表格面拿不到宽度。
      return renderImage(
        { url: node.url ?? '', alt: node.alt, title: node.title, data: node.data },
        view,
      )
    case 'link':
      return renderLink(node, view)
    case 'break':
      return '<br>'
    case 'footnoteReference': {
      // 导出期有索引（M0-26）：渲染成带编号与锚点的上标，编号来自 markdown-core 的索引。
      // 回调按源码偏移定位，只在导出路径成立（全文档 position 可信）。
      const target = view.footnoteRef?.(node.position?.start?.offset ?? null) ?? null
      if (target !== null) return renderFootnoteRef(target)
      // 投影路径（M0-39 ②）：position 不可信（ADR-0007 修订（二）Decision 3），编号唯一
      // 来源是投影期写进节点的 `data.mdFootnoteIndex`，渲染层纯消费、不查表不走回调。
      const index = node.data?.mdFootnoteIndex
      if (typeof index === 'number') return `<sup class="md-footnote-ref">${index}</sup>`
      // 缺省回落：无 data（全文档编辑态等）或值畸形，保持 M0-15 方括号占位。
      return `<sup class="md-footnote-ref">[${escapeHtml(node.label ?? node.identifier ?? '')}]</sup>`
    }
    // 行内 HTML（M0-23）：与块级**同一套 DOMPurify 白名单**，净化后内插；
    // 净化后为空（`<script>`、纯注释）退回转义原文——宁可显示尖括号，也不静默吞内容。
    case 'html': {
      const raw = node.value ?? ''
      // m1-285：整串一条注释 → 字面注释原样输出，**在净化器之前**判（注释不进 DOMPurify：
      // 它会把注释剥空，随后回落转义，导出物里就出现可见的 `&lt;!-- … --&gt;`）。
      if (isWholeHtmlComment(raw)) return raw.trim()
      // m1-283：零属性 `<br>` 直接出真换行，不进净化器（见 BARE_BR_RE）。
      if (isBareLineBreak(raw)) return '<br>'
      const cleaned = view.env.sanitize(raw).trim()
      return cleaned.length > 0 ? cleaned : escapeHtml(raw)
    }
    default:
      if (children.length > 0) return renderInlineNodes(children, view)
      return node.value === undefined ? '' : escapeHtml(node.value)
  }
}

/** 空元素：进平衡栈没有意义（没有对应的闭合标签）。 */
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

/** 标签/注释扫描：属性值里的 `>` 不算标签结束，`/>` 认作自闭合。 */
const TAG_RE = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g
const COMMENT_RE = /<!--[\s\S]*?-->/g

/** 把一段原文里的标签压进 `stack`，返回见到的完整开标签（含空元素）个数。 */
function scanTags(raw: string, stack: string[]): number {
  const text = raw.replace(COMMENT_RE, '')
  let complete = 0
  TAG_RE.lastIndex = 0
  for (let m = TAG_RE.exec(text); m !== null; m = TAG_RE.exec(text)) {
    const closing = m[1] === '/'
    const name = (m[2] ?? '').toLowerCase()
    const selfClosing = (m[3] ?? '').trimEnd().endsWith('/')
    if (closing) {
      if (stack[stack.length - 1] === name) stack.pop()
      continue
    }
    complete += 1
    if (selfClosing || VOID_TAGS.has(name)) continue
    stack.push(name)
  }
  return complete
}

interface InlineHtmlRun {
  /** 交给净化器的原文：文本节点已转义，HTML 节点原样。 */
  raw: string
  /** 全部转义后的版本，净化结果为空时兜底。 */
  escaped: string
  /** 区间最后一个节点的下标。 */
  end: number
}

/**
 * 从 `start` 起找一段**标签平衡**的行内 HTML 区间。
 *
 * mdast 会把 `<kbd>`、`</kbd>` 拆成两个节点、正文夹在中间（表格单元格与导出路径常见）。
 * 逐节点净化时开标签被 DOMPurify 补成 `<kbd></kbd>`、闭标签落成 `&lt;/kbd&gt;`，用户看到裸的
 * `</kbd>`。这里按标签栈合并后整体净化；起点不是 html、中间夹了别的行内节点、标签收不平，
 * 一律返回 `null` 退回逐节点渲染（宁可显示尖括号，也不静默吞内容）。
 */
function mergeBalancedHtml(nodes: readonly InlineNode[], start: number): InlineHtmlRun | null {
  const stack: string[] = []
  const raw: string[] = []
  const escaped: string[] = []
  let complete = 0
  for (let i = start; i < nodes.length; i += 1) {
    const node = nodes[i]!
    if (node.type !== 'html' && node.type !== 'text') return null
    const value = node.value ?? ''
    raw.push(value)
    escaped.push(escapeHtml(value))
    if (node.type === 'html') complete += scanTags(value, stack)
    if (complete > 0 && stack.length === 0) {
      return { raw: raw.join(''), escaped: escaped.join(''), end: i }
    }
  }
  return null
}

export function renderInlineNodes(nodes: readonly InlineNode[], view: RenderView): string {
  const out: string[] = []
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!
    if (node.type === 'html') {
      // m1-283：单个零属性 `<br>` 必须先判掉，否则会被下面的平衡合并路径当一段标签区间
      // 吃掉（`<br>` 是空元素，`scanTags` 立即可收），净化结果空时又落回 `escaped`。
      if (isBareLineBreak(node.value ?? '')) {
        out.push('<br>')
        continue
      }
      const run = mergeBalancedHtml(nodes, i)
      if (run) {
        const cleaned = view.env.sanitize(run.raw).trim()
        out.push(cleaned.length > 0 ? cleaned : run.escaped)
        i = run.end
        continue
      }
    }
    out.push(renderInlineNode(node, view))
  }
  return out.join('')
}
