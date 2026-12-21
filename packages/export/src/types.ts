/**
 * `@md-studio/export` 的公开类型（DESIGN §5.2、ADR-0003/ADR-0004）。
 *
 * 本包只做「AST → HTML 字符串」的纯函数：零 Electron、零文件系统、零 DOM。
 * 数学 / 图表 / 代码高亮 / 资源读取全部经注入的接口进来，单测注入 fake。
 */
import type { ParsedDocument } from '@md-studio/markdown-core'
import type {
  DiagramRenderer,
  MathRenderer,
  ResolvedTheme,
  Sanitizer,
  WidgetCache,
} from '@md-studio/widgets/render'

/** markdown-core 的 mdast root（避免再引一份 `@types/mdast`）。 */
export type AstRoot = ParsedDocument['ast']

export type { DiagramRenderer, MathRenderer, ResolvedTheme, Sanitizer }

/**
 * 代码高亮：导出侧实现（ADR-0003 第 5 条经文末 2026-11-13 修订节：主窗口渲染层
 * 按需动态 `import('shiki')`，懒 chunk、不进首屏闭包）。
 *
 * 返回**完整的代码块 HTML**（通常自带 `<pre class="shiki">`），导出只负责放进文档；
 * 返回空串按失败处理，走「转义源码」降级并记 warning——单块失败不中断整篇。
 */
export interface CodeHighlighter {
  highlight(code: string, options: { readonly lang: string }): string | Promise<string>
}

/** 图片/字体等资源读取：由调用方注入实现（读文件、抓远程）。 */
export interface AssetLoader {
  /**
   * 把 `src`（相对文档路径或远程 URL）读成可内联的 data URI。
   * 拿不到返回 `null`（不抛）；导出记 warning，产物落可见占位（M1-52 ①，不再静默保留原 URL）。
   */
  load(src: string): Promise<AssetData | null>
}

export interface AssetData {
  readonly dataUri: string
  /** 原始字节数；用于单图体积上限判断与 `assets` 清单。 */
  readonly bytes: number
}

/** 导出侧样式：由调用方读文件注入，本包不碰 fs。 */
export interface ExportStyleSheets {
  /** `themes/base.css` + `widgets.css` + `print.css`（可由调用方拼接）。 */
  readonly structural?: string
  /** KaTeX 样式（自包含模式里字体已 base64）。 */
  readonly katex?: string
  /** 代码高亮所需样式（Shiki 内联样式时留空）。 */
  readonly code?: string
}

export interface ExportRenderOptions {
  /** 已解析主题；不接受 `'system'`。 */
  readonly theme: ResolvedTheme
  /** 相对图片/资源的解析基准（文档路径）；票面 `exportHtml({ docPath })` 即此项。 */
  readonly docPath: string
  readonly math?: MathRenderer
  readonly diagram?: DiagramRenderer
  readonly code?: CodeHighlighter
  readonly sanitize?: Sanitizer
  readonly assetLoader?: AssetLoader
  /** `embed`（默认）→ 内联 data URI；`link`（copy-as-html 剪贴板通道）→ 保留原 URL，零 warning。 */
  readonly imageMode?: 'embed' | 'link'
  /** 单图内联上限（默认 5 MB），超限记 warning、产物落占位。 */
  readonly maxImageBytes?: number
  /** 单个资源读取超时（默认 10 s），超时记 warning、产物落占位。 */
  readonly assetTimeoutMs?: number
  /** 整篇 Mermaid 预渲染的超时上限（默认 15 s），耗尽即降级，不吊死导出。 */
  readonly diagramTimeoutMs?: number
  readonly styleSheets?: ExportStyleSheets
  readonly lang?: string
  /**
   * Markdown 原文（可选）。给了才能看见「引用无定义」的 `[^x]`：remark 会把它们降级成
   * 纯文本、AST 里没有节点，只看 AST 会少一个编号，导出与编辑期就对不上（M0-26）。
   * `exportHtml` 自动填。
   */
  readonly source?: string
  readonly signal?: AbortSignal
}

export type ExportWarningCode =
  | 'IMAGE_NOT_EMBEDDED'
  | 'IMAGE_TOO_LARGE'
  | 'CSS_ASSET_NOT_EMBEDDED'
  | 'DIAGRAM_FAILED'
  | 'DIAGRAM_TIMEOUT'
  | 'CODE_HIGHLIGHT_FAILED'
  | 'HTML_BLOCK_DROPPED'
  | 'HEADING_ID_MISSING'
  | 'FOOTNOTE_MISSING'
  | 'FOOTNOTE_DUPLICATE'

export interface ExportWarning {
  readonly code: ExportWarningCode
  /** 给用户看的中文短句。 */
  readonly message: string
  /** 出问题的源码片段（截断），方便定位。 */
  readonly source?: string
}

export interface RenderedDocument {
  /** `<main>` 内的 HTML 片段。 */
  readonly bodyHtml: string
  /** token + 注入的结构/KaTeX/代码样式，已可直接内联。 */
  readonly css: string
  readonly warnings: readonly ExportWarning[]
  readonly meta: {
    readonly title: string
    readonly lang: string
    /** 与侧栏大纲同源的标题 id 序列（文档顺序），供测试与诊断。 */
    readonly headingIds: readonly string[]
  }
}

export type ExportErrorCode =
  | 'EXPORT_RENDER_FAILED'
  | 'EXPORT_BAD_AST'
  | 'EXPORT_ABORTED'
  | 'E_EXPORT_NO_RENDERER'

export type ExportResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false
      readonly code: ExportErrorCode
      readonly message: string
      readonly details?: unknown
    }

export interface ExportHtmlOptions extends ExportRenderOptions {
  /** Markdown 源文本；内部走 `parseDocument`（GFM + math）。 */
  readonly markdown: string
  /** 打印版式（`print.css` 已由调用方拼进 `styleSheets.structural`）。 */
  readonly print?: boolean
}

export interface ExportArtifact {
  readonly html: string
  readonly warnings: readonly ExportWarning[]
  readonly title: string
}

/** `renderToHtml` 要的缓存/环境由导出侧构造：同一份渲染器，不另写一套。 */
export interface ExportRuntime {
  readonly cache: WidgetCache
}
