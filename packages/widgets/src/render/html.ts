/**
 * 原始 HTML 块（DESIGN §2.1、D7、ADR-0004、ADR-0008）。
 *
 * 唯一安全边界是注入的 `Sanitizer`（DOMPurify 白名单）：本文件不做第二套判断，
 * 编辑期与导出期同一套配置。净化后为空（例如整块只有 `<script>`）就返回 `''`，
 * 调用方按 ADR-0001 降级显示源码——既不吞内容，也不留空白。
 *
 * M0-37（ADR-0008）：块级 HTML 内的围栏代码先渲染。做法是整段一次 sanitize：
 * 净化前把围栏区间整体换成纯文本占位 token（标记行随区间一起消失，不会被
 * 解析器看见），净化后回填 escape 过的 `<pre><code>`。围栏识别单点在
 * markdown-core 的 `scanFenceRanges`（ADR-0008 Decision 2），本文件只消费
 * `contentFrom/contentTo`，不写行边界手术。inline placement 不做围栏处理
 * （窄口子：只做块级）。
 */
import { lines, scanFenceRanges } from '@md-studio/markdown-core'
import type { MdNode } from '@md-studio/markdown-core'
import { escapeHtml } from './escape'
import type { RenderView } from './types'

/** 占位 token：可打印 ASCII、带票号溯源尾缀；与源码冲突时整块降级为纯文本。 */
const fenceCodeToken = (index: number): string => `md-fence-code-${index}-m0x37`

/**
 * 块级围栏处理。无围栏返回 `null`，调用方走原路径（字节不变）；
 * 有围栏时返回完整的 `<div class="md-html">…</div>`。
 */
function renderBlockHtmlWithFences(source: string, view: RenderView): string | null {
  const ranges = scanFenceRanges(lines(source), source.length)
  if (ranges.length === 0) return null

  // 冲突检测在原始 source 上：占位 token 序列恰好已出现时，回填会串位，
  // 整块按纯文本降级（escape 后无注入面，内容一个字不吞）。
  for (let index = 0; index < ranges.length; index += 1) {
    if (source.includes(fenceCodeToken(index))) {
      return `<div class="md-html">${escapeHtml(source)}</div>`
    }
  }

  // 占位替换在 sanitize 之前：标记行不进净化器，剩余 HTML 照旧一次净化。
  let tokenized = ''
  let cursor = 0
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index]!
    tokenized += source.slice(cursor, range.from) + fenceCodeToken(index)
    cursor = range.to
  }
  tokenized += source.slice(cursor)

  const cleaned = view.env.sanitize(tokenized)
  if (cleaned.trim().length === 0) return ''

  // 回填在 sanitize 之后：`<pre><code>` 是我们自己生成的，内容已 escape，
  // 不再过净化器（净化器不碰纯文本节点，token 原样到达这里）。
  let html = cleaned
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index]!
    const code = `<pre><code>${escapeHtml(source.slice(range.contentFrom, range.contentTo))}</code></pre>`
    html = html.split(fenceCodeToken(index)).join(code)
  }
  return `<div class="md-html">${html}</div>`
}

export function renderHtmlBlock(node: MdNode, view: RenderView): string {
  if (node.type !== 'html') return ''
  if (view.placement !== 'inline') {
    const fenced = renderBlockHtmlWithFences(node.value, view)
    if (fenced !== null) return fenced
  }
  const cleaned = view.env.sanitize(node.value)
  if (cleaned.trim().length === 0) return ''
  // 内联 HTML 是段落里的一段元素（CI-6）：容器必须是 `span`，
  // 否则 `div` 会打断行内流、把一段正文拆成两行。
  if (view.placement === 'inline') return `<span class="md-html md-html--inline">${cleaned}</span>`
  return `<div class="md-html">${cleaned}</div>`
}
