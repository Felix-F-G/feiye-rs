/**
 * 块级 AST → HTML（导出侧的「骨架」，widget 节点仍交给 `renderToHtml`）。
 *
 * ADR-0003：结构、class、内联样式必须与编辑期一致；`renderToHtml` 负责六类 widget 节点
 * （图片 / 公式 / 图表 / 表格 / 代码围栏里的 mermaid / HTML 块），本文件只负责它们之外的
 * 标准 Markdown 结构（标题、段落、引用、列表、分隔线、普通代码块）。
 *
 * 纯函数：零 DOM、零文件系统；异步只来自注入的 `DiagramRenderer` / `CodeHighlighter` / `AssetLoader`。
 */
import type { MdNode, OutlineNode } from '@md-studio/markdown-core'
import type { RenderView } from '@md-studio/widgets/render'
import {
  escapeHtml,
  isMermaidBlock,
  isWholeHtmlComment,
  mermaidCacheKey,
  renderInlineNodes,
  renderMermaidError,
  renderToHtml,
  type InlineNode,
} from '@md-studio/widgets/render'
import type { AssetLoader, ExportRenderOptions, ExportWarning } from './types'

/** 导出侧按 mdast 同形读取的节点（不另引 `@types/mdast`）。 */
export interface WalkNode extends InlineNode {
  /** 子节点收窄成同一套 WalkNode，否则列表项上的 `checked`/`spread` 看不见。 */
  children?: readonly WalkNode[]
  lang?: string | null
  depth?: number
  ordered?: boolean | null
  start?: number | null
  checked?: boolean | null
  spread?: boolean | null
  position?: { start?: { offset?: number }; end?: { offset?: number } }
}

export interface WalkContext {
  readonly view: RenderView
  readonly ids: ReadonlyMap<number, string>
  /** `[TOC]` 的目录树（M0-43）：markdown-core `buildOutline` 产物，与锚点/大纲同源。 */
  readonly toc: readonly OutlineNode[]
  readonly warnings: ExportWarning[]
  readonly assets: ReadonlyMap<string, string>
  readonly options: ExportRenderOptions
  /** Mermaid 预渲染的整篇截止时间（`Date.now()` 毫秒）。 */
  readonly diagramDeadline: number
}

function warn(ctx: WalkContext, warning: ExportWarning): void {
  ctx.warnings.push(warning)
}

function offsetOf(node: WalkNode): number | null {
  const offset = node.position?.start?.offset
  return typeof offset === 'number' ? offset : null
}

function sourceOf(node: WalkNode): string {
  return node.value ?? ''
}

/** 标题 id 来自 markdown-core 的 `headingIds(ast)`，绝不在这里生成。 */
function renderHeading(node: WalkNode, ctx: WalkContext): string {
  const depth = Math.min(6, Math.max(1, node.depth ?? 1))
  const offset = offsetOf(node)
  const id = offset === null ? undefined : ctx.ids.get(offset)
  if (id === undefined) {
    warn(ctx, {
      code: 'HEADING_ID_MISSING',
      message: '标题锚点缺失：与大纲同源的 id 表里没有这个标题，导出物无法跳转',
      source: (node.children ?? []).map((child) => child.value ?? '').join(''),
    })
  }
  const attr = id === undefined ? '' : ` id="${escapeHtml(id)}"`
  return `<h${depth}${attr}>${renderInlineNodes(node.children ?? [], ctx.view)}</h${depth}>`
}

/**
 * M1-73：独占段图判定——编辑期升格判据（editor-core decorations.ts:1142，M1-69）的
 * mdast 侧同构，本地实现不引 editor-core（M1-73 票面「否决备选」：soleImage 不下沉
 * markdown-core，纯 export 侧最小修复）。语义逐条对齐：
 * - paragraph 恰一个实质子节点、且是 image（块内其余全空白——trim 后空）；
 * - link 包图整链当单位（最外层 Link 覆盖胜出，link 内其余子节点不阻断）；
 * - 引用式图片是 imageReference 不是 image，天然不升（编辑期同判）；
 * - 多图段不升；heading 内独占图不经本分叉（renderHeading 不调这里）＝不升。
 */
function soleImageNode(node: WalkNode): WalkNode | null {
  const children = node.children ?? []
  const substantive = children.filter(
    (child) => !(child.type === 'text' && (child.value ?? '').trim() === ''),
  )
  if (substantive.length !== 1) return null
  const unit = substantive[0]!
  if (unit.type === 'image') return unit
  if (unit.type === 'link') {
    const images = (unit.children ?? []).filter((child) => child.type === 'image')
    if (images.length === 1) return images[0]!
  }
  return null
}

function renderParagraph(node: WalkNode, ctx: WalkContext): string {
  const inner = renderInlineNodes(node.children ?? [], ctx.view)
  // M1-73：独占段图套块图壳（间距样式在 themes/base.css，对齐编辑期块 tile 的
  // --md-block-gap）；行内形态保持纯 <p>，间距随段落 margin 零变化。
  return soleImageNode(node) !== null
    ? `<p class="md-image-block">${inner}</p>`
    : `<p>${inner}</p>`
}

/** `[TOC]` 单独一行的判据：段落源码 trim 后严格等于 `[toc]`（大小写不敏感）——与编辑期 `decorations.ts` 同一正则。 */
const TOC_LINE = /^\[toc\]$/i

/**
 * 导出侧的 `[TOC]` 识别（M0-43）：判据走**原文切片**，与编辑期一致——转义 `\[TOC\]`
 * 的 AST 文本同样是 `[TOC]`，只看 AST 会误判。`options.source` 缺省 = 不识别（同
 * 脚注的「没原文就宁缺」口径，`exportHtml` 恒填 source，不受影响）。
 */
function isTocBlock(node: WalkNode, ctx: WalkContext): boolean {
  const from = node.position?.start?.offset
  const to = node.position?.end?.offset
  const source = ctx.options.source
  if (from === undefined || to === undefined || source === undefined) return false
  return TOC_LINE.test(source.slice(from, to).trim())
}

/**
 * `[TOC]` 的目录 DOM（M0-43）：类名契约照 ADR-0001（十四）2 /（十五）2、3，与编辑期
 * `preview.ts` 的 `tocList` 共用同一套（`.md-toc*` / `data-level`）。
 *
 * - 树就是 `buildOutline` 的层级：嵌套 `ul.md-toc__list` 放父 `li` 里，缩进只由嵌套给；
 *   `data-level` 写源码真层级，不参与布局。跳级不补空层（buildOutline 不造空节点）。
 * - `href` 取 ctx.ids（与 `<hN id>` 同一张表）；取不到退纯文本保位（不产 href，条目仍在）。
 * - 条目文本是 `buildOutline` 的成品语义：实体已由 remark 解码、图片取 alt、行内公式
 *   剥 TeX 原文、行内 HTML 剥标签（M0-43 导出契约，方向 A）。
 * - 不产编辑期专有的 `data-md-heading-from` / `data-md-toc-source` / `.md-toc__empty`。
 */
function renderTocList(nodes: readonly OutlineNode[], ctx: WalkContext): string {
  const items = nodes.map((node) => {
    const id = ctx.ids.get(node.from)
    const href = id === undefined ? '' : ` href="#${escapeHtml(id)}"`
    const children = node.children.length > 0 ? renderTocList(node.children, ctx) : ''
    return `<li data-level="${node.level}"><a class="md-toc__link"${href}>${escapeHtml(node.text)}</a>${children}</li>`
  })
  return `<ul class="md-toc__list">${items.join('')}</ul>`
}

function renderTocNav(ctx: WalkContext): string {
  // `data-md-toc` 值写 "true"，与编辑期 `preview.ts`（`nav.dataset.mdToc = 'true'`）逐字同值。
  return `<nav class="md-toc" data-md-toc="true">${renderTocList(ctx.toc, ctx)}</nav>`
}

function renderBlockquote(node: WalkNode, ctx: WalkContext, depth: number): Promise<string> {
  return renderBlocks(node.children ?? [], ctx, depth + 1).then(
    (inner) => `<blockquote class="md-blockquote">${inner}</blockquote>`,
  )
}

function renderThematicBreak(): string {
  return '<hr class="md-hr">'
}

function renderListItem(
  node: WalkNode,
  ctx: WalkContext,
  tight: boolean,
  contentDepth: number,
): Promise<string> {
  const children = node.children ?? []
  const checked = node.checked
  const isTask = checked === true || checked === false
  const checkbox = isTask
    ? `<input type="checkbox" class="md-task-checkbox" disabled${checked === true ? ' checked' : ''}> `
    : ''

  if (tight && children.length > 0 && children[0]?.type === 'paragraph') {
    const first = children[0]
    const rest = children.slice(1)
    return renderBlocks(rest, ctx, contentDepth).then((tail) => {
      const lead = `${checkbox}${renderInlineNodes(first.children ?? [], ctx.view)}`
      return `<li class="md-list-item${isTask ? ' md-task-item' : ''}">${lead}${tail}</li>`
    })
  }

  return renderBlocks(children, ctx, contentDepth).then(
    (inner) => `<li class="md-list-item${isTask ? ' md-task-item' : ''}">${checkbox}${inner}</li>`,
  )
}

async function renderList(node: WalkNode, ctx: WalkContext, depth: number): Promise<string> {
  const items = node.children ?? []
  const isTaskList = items.some((item) => item.checked === true || item.checked === false)
  const tag = node.ordered === true ? 'ol' : 'ul'
  const startAttr =
    node.ordered === true && typeof node.start === 'number' && node.start !== 1
      ? ` start="${node.start}"`
      : ''
  const classAttr = isTaskList ? ' class="md-list md-task-list"' : ' class="md-list"'
  // M1-17（Chief 2026-11-15 裁定）：loose = list.spread || 任一项 spread，与编辑期
  // （editor-core `listLoose()`）同一语义。remark 在「项内两块夹空行」时只翻 item 级
  // spread（list.spread 仍 false），只读 list 级会把这类列表判成紧；逐层独立判定——
  // 嵌套列表在各自的 renderList 里算自己的 tight，不外溢。
  const tight = node.spread !== true && !items.some((item) => item.spread === true)
  const rendered = await Promise.all(items.map((item) => renderListItem(item, ctx, tight, depth + 1)))
  return `<${tag}${classAttr}${startAttr}>${rendered.join('')}</${tag}>`
}

/** 普通代码块：导出用 Shiki（注入），没有高亮器或失败则转义源码。 */
async function renderCodeBlock(node: WalkNode, ctx: WalkContext): Promise<string> {
  const code = sourceOf(node)
  const lang = (node.lang ?? '').trim()
  const html = await (async (): Promise<string> => {
    try {
      return (await ctx.options.code?.highlight(code, { lang })) ?? ''
    } catch {
      return ''
    }
  })()
  if (html.length > 0) return html

  if (ctx.options.code !== undefined) {
    warn(ctx, {
      code: 'CODE_HIGHLIGHT_FAILED',
      message: `代码高亮失败，已降级为纯文本${lang.length > 0 ? `（${lang}）` : ''}`,
      source: code.slice(0, 200),
    })
  }
  const cls = lang.length > 0 ? ` class="language-${escapeHtml(lang)}"` : ''
  return `<pre class="md-code"><code${cls}>${escapeHtml(code)}</code></pre>`
}

/** 图块：导出侧自己主动渲染，不等编辑期的 IntersectionObserver（M0-9 验收）。 */
async function renderDiagram(node: WalkNode, ctx: WalkContext): Promise<string> {
  const code = sourceOf(node)
  const key = mermaidCacheKey(code, ctx.view.env.theme.id)
  const remaining = ctx.diagramDeadline - Date.now()

  if (remaining <= 0) {
    warn(ctx, {
      code: 'DIAGRAM_TIMEOUT',
      message: 'Mermaid 预渲染超出整篇时限，已降级为源码 + 错误态',
      source: code.slice(0, 200),
    })
    return renderMermaidError('图表渲染超时（导出整篇时限）', code)
  }

  const diagram = ctx.options.diagram
  if (diagram === undefined) {
    warn(ctx, {
      code: 'DIAGRAM_FAILED',
      message: '没有可用的 Mermaid 渲染器，已降级为源码 + 错误态',
      source: code.slice(0, 200),
    })
    return renderMermaidError('本次导出未注入图表渲染器', code)
  }

  const themeVariables =
    ctx.view.env.mermaidTheme?.(ctx.view.env.theme.tokens ?? {}) ?? {}

  try {
    const svg = await diagram.render(code, key, themeVariables)
    if (svg.length === 0) throw new Error('渲染器返回空 SVG')
    // 灌进同一份缓存：renderToHtml 随即同步命中，导出物与编辑期同构。
    ctx.view.env.cache.set(key, svg)
    return renderToHtml(node as unknown as MdNode, ctx.view)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    warn(ctx, {
      code: 'DIAGRAM_FAILED',
      message: `Mermaid 渲染失败，已降级为源码 + 错误态：${message}`,
      source: code.slice(0, 200),
    })
    return renderMermaidError(message, code)
  }
}

function renderFallbackSource(node: WalkNode, cls: string): string {
  return `<pre class="${cls}">${escapeHtml(node.value ?? '')}</pre>`
}

export async function renderBlock(node: WalkNode, ctx: WalkContext, depth = 0): Promise<string> {
  switch (node.type) {
    case 'heading':
      return renderHeading(node, ctx)
    case 'paragraph':
      // `[TOC]` 只认顶层段落（对齐编辑期）：容器内/脚注定义里是普通段落；
      // 空目录（全文档无标题）也退普通段落，不产空 nav（M0-43 ⑤）。
      if (depth === 0 && ctx.toc.length > 0 && isTocBlock(node, ctx)) return renderTocNav(ctx)
      return renderParagraph(node, ctx)
    case 'blockquote':
      return renderBlockquote(node, ctx, depth)
    case 'list':
      return renderList(node, ctx, depth)
    case 'listItem':
      // 直接喂 listItem 只发生在容器内部（mdast 里 listItem 不出现在根），内容按容器深一层。
      return renderListItem(node, ctx, false, depth + 1)
    case 'thematicBreak':
      return renderThematicBreak()
    case 'code':
      return isMermaidBlock(node as unknown as MdNode)
        ? renderDiagram(node, ctx)
        : renderCodeBlock(node, ctx)
    case 'html': {
      // m1-285：整块就是**一条完整注释**（`trim()` 后整串匹配，同一份判定见 inline.ts）→
      // 保留字面注释：浏览器不显示，导出源码可回读（Typora 用注释存表格列宽这类隐藏标记，
      // G3 兼容）。不记 HTML_BLOCK_DROPPED、不落 `<pre class="md-html-source">`，也不经净化器。
      const source = sourceOf(node)
      if (isWholeHtmlComment(source)) return source
      // M1-286「行内 A」：块级 HTML 的处置权收在这里，**显式 DROP**——绝不把注入的
      // `env.sanitize` 用于块级（连 `renderToHtml` 都不再调），否则导出注入行内净化器时
      // 块级会被动变成 `md-html`，与「块级一律降级源码」的既有口径冲突。
      // 行内 HTML 仍走 `renderInlineNodes` → `env.sanitize`（见 render/inline.ts）。
      warn(ctx, {
        code: 'HTML_BLOCK_DROPPED',
        message: 'HTML 块不参与导出渲染（只做行内 HTML），已降级为源码文本',
        source: source.slice(0, 200),
      })
      return renderFallbackSource(node, 'md-html-source')
    }
    case 'math':
    case 'table':
    case 'image':
      return renderToHtml(node as unknown as MdNode, ctx.view)
    default:
      // 定义、脚注定义等 M0 不导出的节点：不产生内容，也不污染 warnings。
      return ''
  }
}

export async function renderBlocks(
  nodes: readonly WalkNode[],
  ctx: WalkContext,
  depth = 0,
): Promise<string> {
  const parts: string[] = []
  for (const node of nodes) {
    if (ctx.options.signal?.aborted === true) break
    parts.push(await renderBlock(node, ctx, depth))
  }
  return parts.join('')
}

/** 收集所有图片 URL（含表格单元格里的），供预加载阶段内联成 data URI。 */
export function collectImageUrls(nodes: readonly WalkNode[]): string[] {
  const urls = new Set<string>()
  const visit = (node: WalkNode): void => {
    if (node.type === 'image' && typeof node.url === 'string' && node.url.length > 0) {
      urls.add(node.url)
    }
    for (const child of node.children ?? []) visit(child)
  }
  for (const node of nodes) visit(node)
  return [...urls]
}

/** 预加载图片：返回 `url → data URI`。失败记 warning，产物由 resolveAsset 落可见占位（M1-52 ①）。 */
export async function embedImages(
  urls: readonly string[],
  loader: AssetLoader | undefined,
  options: ExportRenderOptions,
  warnings: ExportWarning[],
): Promise<Map<string, string>> {
  const embedded = new Map<string, string>()
  // link（copy-as-html 剪贴板通道）：保留原 URL 是有意设计，静默、零 warning，别报假警。
  if (options.imageMode === 'link') return embedded

  // M1-52 ①：embed 模式下 loader 缺席不许静默——产物必然缺图。记一条文档级 warning
  // （不逐图刷屏），占位由 render-document 的 resolveAsset 回退 null 落地。
  if (loader === undefined) {
    const external = urls.filter((url) => !url.startsWith('data:'))
    if (external.length > 0) {
      warnings.push({
        code: 'IMAGE_NOT_EMBEDDED',
        message: '导出未配置资产读取，图片未能内联，产物中以占位图提示',
        source: external[0],
      })
    }
    return embedded
  }

  const maxBytes = options.maxImageBytes ?? 5 * 1024 * 1024
  const timeoutMs = options.assetTimeoutMs ?? 10_000

  await Promise.all(
    urls.map(async (url) => {
      // data: 已是内联，不必再读
      if (url.startsWith('data:')) return
      let timer: ReturnType<typeof setTimeout> | undefined
      try {
        const data = await Promise.race([
          loader.load(url),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), timeoutMs)
          }),
        ])
        if (data === null) {
          warnings.push({
            code: 'IMAGE_NOT_EMBEDDED',
            message: '图片读取失败或超时，产物中以占位图提示',
            source: url,
          })
          return
        }
        if (data.bytes > maxBytes) {
          warnings.push({
            code: 'IMAGE_TOO_LARGE',
            message: `图片超过单图上限（${maxBytes} 字节），产物中以占位图提示`,
            source: url,
          })
          return
        }
        embedded.set(url, data.dataUri)
      } catch (error) {
        warnings.push({
          code: 'IMAGE_NOT_EMBEDDED',
          message: `图片读取失败，产物中以占位图提示：${error instanceof Error ? error.message : String(error)}`,
          source: url,
        })
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    }),
  )

  return embedded
}
