/**
 * AST → `RenderedDocument`（DESIGN §5.1/§5.2）。纯函数：零 Electron、零 fs、零 DOM。
 *
 * 三件事：① 用 markdown-core 的 `headingIds` 建「与大纲同源」的锚点表；
 * ② 预加载图片/CSS 字体成 data URI；③ 逐块走 `walk.renderBlocks`（widget 节点复用 `renderToHtml`）。
 */
import {
  buildFootnotes,
  buildOutline,
  headingIds,
  normalizeLinkLabel,
  type FootnoteIndex,
  type FootnoteWarning,
  type FrontMatter,
} from '@md-studio/markdown-core'
import { tokensFor, tokensToCss, tokensToMermaidTheme } from '@md-studio/themes'
import {
  footnoteRefTargets,
  renderFootnotes,
  type MathRenderer,
  type RenderView,
  type WidgetCache,
  type WidgetEnv,
} from '@md-studio/widgets/render'
import { inlineCssUrls, pruneLegacyFontFormats, warnRemoteCssUrls } from './assets'
import { ExportError } from './errors'
import { createKatexMathRenderer } from './katex'
import { defaultKatexSheet } from './katex-css'
import { createShikiHighlighter } from './shiki'
import type { AstRoot, ExportRenderOptions, ExportWarning, RenderedDocument } from './types'
import {
  collectImageUrls,
  embedImages,
  renderBlocks,
  type WalkContext,
  type WalkNode,
} from './walk'

/** 抽成函数：TS 会把 `options.signal?.aborted === true` 在第一次判断后收窄成 `false`。 */
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true
}

function createCache(): WidgetCache {
  const map = new Map<string, string>()
  return {
    get: (key) => map.get(key),
    set: (key, value) => void map.set(key, value),
    clear: () => map.clear(),
  }
}

/** 没有注入净化器时，HTML 块一律丢弃（零脚本是硬约束，不能「先留着再说」）。 */
const DROP_HTML_BLOCK = (): string => ''

function textOf(node: WalkNode): string {
  if (typeof node.value === 'string') return node.value
  return (node.children ?? []).map(textOf).join('')
}

/**
 * 标题取值链（M0-19 / ADR-0001）：front matter 的 `title` → 首个 h1 → 文件名。
 *
 * YAML 语义只归 markdown-core：这里读 `frontMatter.data`，**自己不解 YAML、不再引 yaml**。
 * `data` 只在「合法且顶层是映射」时存在，非法 YAML / 空块 / 标量都不会冒充值。
 */
function titleFromFrontMatter(frontMatter: FrontMatter | null | undefined): string | undefined {
  const data = frontMatter?.data
  if (data === undefined || data === null) return undefined
  const title = data['title']
  if (typeof title !== 'string') return undefined
  const text = title.trim()
  return text.length > 0 ? text : undefined
}

/** 标题：front matter 的 `title` → 文档首个 h1 的纯文本 → 文件名。 */
function documentTitle(
  children: readonly WalkNode[],
  docPath: string,
  frontMatter?: FrontMatter | null,
): string {
  const fromFrontMatter = titleFromFrontMatter(frontMatter)
  if (fromFrontMatter !== undefined) return fromFrontMatter
  for (const node of children) {
    if (node.type === 'heading' && (node.depth ?? 1) === 1) {
      const text = textOf(node).trim()
      if (text.length > 0) return text
      break
    }
  }
  const name = docPath.split(/[\\/]/).pop() ?? ''
  return name.replace(/\.(?:md|markdown|mdown|txt)$/i, '') || '未命名文档'
}

/**
 * 脚注定义 → 正文节点（M0-26）。label 用 markdown-core 的 `normalizeLinkLabel` 归一化，
 * 与 `FootnoteIndex` 同一套规则，绝不在这里另写一份大小写/空白处理。
 */
function collectFootnoteDefinitions(
  nodes: readonly WalkNode[],
  into: Map<string, readonly WalkNode[]>,
): void {
  for (const node of nodes) {
    if (node.type === 'footnoteDefinition') {
      const label = normalizeLinkLabel(node.identifier ?? node.label ?? '')
      if (!into.has(label)) into.set(label, node.children ?? [])
      continue
    }
    if (node.children !== undefined) collectFootnoteDefinitions(node.children, into)
  }
}

/** 脚注索引的 warning → 导出 warning：缺失与重复要提示；未引用是正常状态，不报。 */
function footnoteWarningCodes(
  warning: FootnoteWarning,
  warnings: ExportWarning[],
): void {
  if (warning.kind === 'missing') {
    warnings.push({
      code: 'FOOTNOTE_MISSING',
      message: `脚注 [^${warning.label}] 没有定义，已按源码文本保留`,
      source: `[^${warning.label}]`,
    })
  } else if (warning.kind === 'duplicate') {
    warnings.push({
      code: 'FOOTNOTE_DUPLICATE',
      message: `脚注 [^${warning.label}] 重复定义，已保留第一条`,
      source: `[^${warning.label}]:`,
    })
  }
}

/**
 * 文末脚注区（M0-26）：先按索引顺序把每条定义正文用**现有块渲染器**渲染好
 * （段落、列表、代码、公式、图片全走同一套，含净化），再交给 `renderFootnotes` 套结构。
 * 引用无定义 / 取不到内容时返回 `null`，宁缺也不留空 `li`。
 */
async function renderFootnoteSection(
  index: FootnoteIndex,
  definitions: ReadonlyMap<string, readonly WalkNode[]>,
  context: WalkContext,
): Promise<string> {
  if (index.order.length === 0) return ''
  const rendered = new Map<string, string>()
  for (const label of index.order) {
    const nodes = definitions.get(label)
    if (nodes === undefined) continue
    // 脚注定义内容按容器深一层渲染：里面的 `[TOC]` 是普通段落（M0-43 识别口径）。
    rendered.set(label, await renderBlocks(nodes, context, 1))
  }
  return renderFootnotes(index, (label) => rendered.get(label) ?? null)
}

/**
 * 缺省 math 渲染器的计数装饰（M0-44）：记录「这次渲染真的画过公式」，`buildCss` 据此决定
 * 是否烤入缺省 KaTeX 表。只包缺省渲染器——自注入的渲染器 CSS 归调用方管，与烤表无关。
 * 先计数再调用；KaTeX 语法错误照契约抛错，这里不捕获、向上冒泡走既有错误态。
 *
 * 顺序前提：`buildCss` 必须在渲染之后调用，由 bake 测试第 1 条守护（真入口哨兵串，挪早即红）。
 */
function countMathUsage(renderer: MathRenderer, onUse: () => void): MathRenderer {
  return {
    renderToString: (tex, katexOptions) => {
      onUse()
      return renderer.renderToString(tex, katexOptions)
    },
  }
}

function buildCss(options: ExportRenderOptions, mathUsed: boolean): string {
  const sheets = options.styleSheets ?? {}
  const tokens = tokensFor(options.theme?.mode ?? 'light')
  // KaTeX 表三态（M0-44）：
  // ① 显式 `styleSheets.katex`（含空串 = 显式不要）覆盖优先（M0-9 契约），维持原裁剪；
  // ② 缺省 math 渲染器 + 文档确有公式 + 未显式注入 → 烤包内构建期联好的缺省表
  //    （`katex-css.ts` 模块加载时已裁 legacy 字体并内联 data URI，这里不再包 prune）；
  // ③ 其余（自注入 math / 文档无公式）→ 空串，产物 0 增量。
  const katexSheet =
    sheets.katex !== undefined
      ? pruneLegacyFontFormats(sheets.katex)
      : mathUsed && options.math === undefined
        ? defaultKatexSheet()
        : ''
  return [
    // 单主题烤色（ADR-0005 2026-11-12 修订）：只把**当前主题**那套 token 写进 `:root`。
    // 不产 `[data-theme="dark"]` 覆盖块——零脚本产物里没有东西能改 `data-theme`，留着是死代码 + 白背体积。
    // `tokensToCss` 入参是 light/dark 一对，靠 `only:'light'` 裁掉第二段，故两边传同一套。
    tokensToCss({ light: tokens, dark: tokens }, { only: 'light', header: false }),
    sheets.structural ?? '',
    katexSheet,
    sheets.code ?? '',
  ]
    .filter((part) => part.trim().length > 0)
    .join('\n\n')
}

export async function renderDocument(
  ast: AstRoot,
  options: ExportRenderOptions,
  /** 调用方已有 `parseDocument` 结果时直接传，省得再解析一遍；只读 `data.title`。 */
  frontMatter?: FrontMatter | null,
): Promise<RenderedDocument> {
  if (isAborted(options.signal)) {
    throw new ExportError('EXPORT_ABORTED', '导出已取消')
  }

  const children = ast.children as unknown as WalkNode[]
  const ids = headingIds(ast)
  // `[TOC]` 的目录树（M0-43）：与锚点同一份 AST 产物，多处 `[TOC]` 共用。
  const toc = buildOutline(ast)
  const warnings: ExportWarning[] = []

  // 脚注索引（M0-26）：编号/顺序的唯一来源。必须带 `text`——remark 会把「引用无定义」的
  // `[^x]` 降级成纯文本，只看 AST 会少一个编号，导出与编辑期就对不上（Core 已冻结此口径）。
  const footnotes = buildFootnotes(ast as unknown as Parameters<typeof buildFootnotes>[0], {
    text: options.source,
    onWarning: (warning) => footnoteWarningCodes(warning, warnings),
  })
  const footnoteDefinitions = new Map<string, readonly WalkNode[]>()
  collectFootnoteDefinitions(children, footnoteDefinitions)
  const footnoteTargets = footnoteRefTargets(footnotes)

  const assets = await embedImages(
    collectImageUrls(children),
    options.assetLoader,
    options,
    warnings,
  )

  const cache = createCache()
  const theme = options.theme
  // M0-44：只有缺省 math 渲染器包计数装饰；自注入渲染器的公式照画，但不参与烤表决策。
  let mathUsed = false
  const env: WidgetEnv = {
    theme,
    math:
      options.math === undefined
        ? countMathUsage(createKatexMathRenderer(), () => {
            mathUsed = true
          })
        : options.math,
    // 真正的 Mermaid 出图由 `walk.renderDiagram` 主动触发；这里只是 `WidgetEnv` 的占位。
    diagram: options.diagram ?? { render: async () => '' },
    sanitize: options.sanitize ?? DROP_HTML_BLOCK,
    cache,
    settings: { remoteImages: true },
    mermaidTheme: tokensToMermaidTheme,
    baseUrl: null,
    // M1-52 ①：embed 模式下「在 assets 里找不到」＝该内联而没内联（loader 缺席/读取失败/
    // 超限），回退 null → image widget 落可见占位，不再原样放相对路径被 CSP 拦成无声缺图。
    // link 模式（copy-as-html 剪贴板通道）：保留原 URL 是有意设计，照旧透传。
    resolveAsset: (src) => {
      const embedded = assets.get(src)
      if (embedded !== undefined) return embedded
      return (options.imageMode ?? 'embed') === 'link' ? src : null
    },
  }

  // 代码高亮缺省走导出自带 Shiki（动态 import，按文档主题上色）；
  // 不注入 = 不想要高亮，只能由调用方显式传一个空实现，免得「忘了接线」悄悄丢高亮。
  const renderOptions: ExportRenderOptions =
    options.code === undefined
      ? { ...options, code: createShikiHighlighter({ mode: theme.mode }) }
      : options

  // 行内渲染器靠源码偏移把 `[^x]` 查成编号上标：表格里、嵌套定义里都不会错位。
  const view: RenderView = {
    env,
    mode: 'export',
    footnoteRef: (offset) => (offset === null ? null : (footnoteTargets.get(offset) ?? null)),
  }

  const context: WalkContext = {
    view,
    ids,
    toc,
    warnings,
    assets,
    options: renderOptions,
    diagramDeadline: Date.now() + (options.diagramTimeoutMs ?? 15_000),
  }

  const bodyHtml =
    (await renderBlocks(children, context)) +
    (await renderFootnoteSection(footnotes, footnoteDefinitions, context))

  let css = buildCss(options, mathUsed)
  warnRemoteCssUrls(css, warnings)
  css = await inlineCssUrls(css, options.assetLoader, options, warnings)

  if (isAborted(options.signal)) {
    throw new ExportError('EXPORT_ABORTED', '导出已取消')
  }

  return {
    bodyHtml,
    css,
    warnings,
    meta: {
      title: documentTitle(children, options.docPath, frontMatter),
      lang: options.lang ?? 'zh-CN',
      // 与侧栏大纲同一张表；空/纯标点标题也在表里（`buildOutline` 不出树但 id 已占位）。
      headingIds: [...ids.values()],
    },
  }
}
