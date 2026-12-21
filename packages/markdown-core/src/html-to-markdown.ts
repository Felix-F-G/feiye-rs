/**
 * A8 / M1-184：HTML→Markdown 粘贴转换（ADR-0024：引 turndown＋Joplin 系 gfm，不自研）。
 *
 * - 全仓唯一允许 import turndown 系的文件（ADR-0024 硬约束 2）；库被淘汰时替换成本＝
 *   重写本文件（Decision 3）。定制规则一律写在这里、逐条注明出处，不散进调用方。
 * - 不进 index barrel，只经包子路径 `@md-studio/markdown-core/html-to-markdown` 被
 *   editor-core 的粘贴 handler 动态 import——转换库整体留在懒加载 chunk、不进首屏
 *   （ADR-0024 硬约束 5；产物侧判据以该 ADR 与票 M1-184 ④ 终读数为准，不在注释复写）。
 * - 接口按票面钉死：`htmlToMarkdown(html: string): string`，同步、无副作用。抛异常
 *   或输出空串时的「回退 text/plain」决策在 editor-core 粘贴腿（paste-html.ts），
 *   不在本模块——本模块只负责转换本身。
 * - 净化（ADR-0024 Decision 5）：入口先剥 `<script>/<style>`/事件属性/注释，
 *   `img src` 白名单（http/https/相对/data:image）。净化必须在转换**前**做，实证
 *   依据 2026-11-24 探针：turndown 裸跑会把 `<script>`
 *   的文本内容漏进输出（`<script>alert(1)</script>` → 输出含 `alert(1)`）、
 *   `javascript:` 的 img src 原样出（`![](javascript:alert\(1\))`）。
 */
import TurndownService from 'turndown'
import { gfm } from '@joplin/turndown-plugin-gfm'

/** 带 scheme 的 src 只放行这两类前缀；相对路径（无 scheme）单独放行。 */
const TRUSTED_SRC_SCHEMES = /^(?:https?:|data:image\/)/i
/** 判断 src 是否带 URL scheme（`javascript:`、`vbscript:` 之类都算）。 */
const HAS_URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * 转换前净化（ADR-0024 Decision 5）：script/style 整节点剥、注释节点剥、
 * on* 事件属性剥、img src 白名单外的整节点剥（宁可丢图，不放可疑 URL 进文档；
 * 渲染层 images.spec.ts:61 的 `javascript:` 防线照旧兜底，两层互不替代）。
 */
function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  if (!doc.body) return ''
  for (const el of Array.from(doc.querySelectorAll('script, style'))) el.remove()
  const comments: Comment[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) comments.push(node as Comment)
  for (const node of comments) node.remove()
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name)
    }
    if (el.tagName === 'IMG') {
      const src = el.getAttribute('src') ?? ''
      const trusted = HAS_URL_SCHEME.test(src) ? TRUSTED_SRC_SCHEMES.test(src) : src !== ''
      // 无 src 的 img 是垃圾节点一并剥；白名单外（javascript: 等）整节点剥。
      if (!trusted) el.remove()
    }
  }
  return doc.body.innerHTML
}

let cached: TurndownService | null = null

/**
 * 转换器单例。选项与仓库 markdown 书写习惯一致：ATX 标题、围栏代码、`-` 列表符、
 * `**` 加粗、`_` 斜体。gfm 聚合插件＝tables / strikethrough / taskListItems /
 * highlightedCodeBlock（Joplin fork 1.0.71，ADR-0024 Decision 2）。
 */
function converter(): TurndownService {
  if (cached) return cached
  const svc = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '_',
    strongDelimiter: '**',
  })
  svc.use(gfm)
  cached = svc
  return svc
}

/**
 * HTML → Markdown（同步）。空串/纯空白入参直接返回空串（无 DOM 开销）；转换异常
 * 向上抛，由调用方决定回退（ADR-0024 硬约束 6 的分工）。
 */
export function htmlToMarkdown(html: string): string {
  if (typeof html !== 'string') throw new TypeError('htmlToMarkdown: 入参必须是 string')
  if (html.trim() === '') return ''
  return converter().turndown(sanitize(html))
}
