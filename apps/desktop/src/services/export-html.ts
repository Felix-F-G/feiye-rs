import { tokensFor } from '@md-studio/themes'
import type {
  AssetLoader,
  DiagramRenderer,
  ExportArtifact,
  ExportHtmlOptions,
  ExportResult,
  ResolvedTheme,
} from '@md-studio/export'
import type { HostFileBridge } from '../shared/api'
import { DOCUMENT_OPEN } from '../shared/documents'
import { triggerDownload } from './browser-file-service'
import { describeHostError } from './electron-file-service'
import { editorSanitize } from '../editor/widget-registry'

// —— 导出结构样式（M0-42）——
// `?raw` 是**构建期**通道：打包时这三行被替换成 CSS 文件原文字符串，运行时不存在文件读取
// （ADR-0006 渲染器不碰 fs，打包后这些路径也不存在）——别「修」回 `node:fs` 读文件。
// 与上面的动态 import 约束不冲突，别借着 CSS 改动把 `@md-studio/export` 改回静态：
// 进首屏 bundle 的只是 ~20 KB CSS 字符串；shiki/KaTeX 仍然只在点导出那一刻动态加载。
// 只拼 base + widgets + print 三层结构表，按编辑器层序（main.tsx：token → base → widgets，print 末尾）；
// token 层由 `tokensToCss` 按当前亮暗烤色（ADR-0005），**不内联 light.css / dark.css**
// ——那是生成的 token 值文件，再内联 = 每份导出白背 3 KB + 变量双定义。
import baseCss from '@md-studio/themes/base.css?raw'
import widgetsCss from '@md-studio/themes/widgets.css?raw'
import printCss from '@md-studio/themes/print.css?raw'

/** 导出 HTML 的结构消费规则：base.css + widgets.css + print.css 按编辑器层序拼接（M0-42）。 */
const EXPORT_STRUCTURAL_CSS = [baseCss, widgetsCss, printCss].join('\n\n')

/**
 * 导出 HTML 的渲染层链路（M0-28）。
 *
 * 分工是票面定的，别混：**导出（AST → HTML）在这里跑**，纯函数、浏览器也能跑；
 * 主进程只负责「弹保存对话框 + 写字节」。所以这个模块不碰 `electron`，
 * `@md-studio/export` 也只做**类型**引用，真渲染是按下导出那一刻才动态 import 的
 * ——shiki / KaTeX 不该因为界面上多了一个按钮就进首屏 bundle（W0-9 的 shiki 门禁同理）。
 *
 * 行内 HTML 的净化器（m1-286）：从 `../editor/widget-registry` 取编辑期**同一实例**
 * （`editorSanitize()`，惰性建）。两条都是雷同入口：主 chunk 里本来就有 widget-registry
 * （App → MarkdownEditor），再多一条静态引用不新增 chunk、不改主体积；`@md-studio/export`
 * 自己也仍是动态 import。别在这里写第二处 `createSanitizer(...)`——同参也算两处单源。
 */

/** 产物落到哪里：`saved` 写进用户选的文件，`download` 是浏览器降级下载。 */
export interface ExportWrite {
  readonly name: string
  readonly mode: 'saved' | 'download'
}

/** 写盘目的地；返回 null = 用户取消，不算错误。
 *  第三参 context 把请求侧信息带给关心的 sink（M1-4：PDF 链路拿 theme.mode 做页眉页脚同源），其余 sink 忽略。 */
export type ExportSink = (
  name: string,
  html: string,
  context?: { readonly theme: 'light' | 'dark' },
) => Promise<ExportWrite | null>

export type ExportOutcome =
  | {
      readonly kind: 'saved'
      readonly write: ExportWrite
      /** 导出期间的降级提示（图片没内联、代码高亮失败…），一条一句。 */
      readonly warnings: readonly string[]
    }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string }

export interface ExportRequest {
  readonly markdown: string
  /** 标签名（`笔记.md`），用来推 `<文件名>.html`。 */
  readonly docName: string
  /** 文档路径；导出侧拿它解析相对图片，未保存标签就退回标签名。 */
  readonly docPath?: string
  /** 当前编辑器亮暗：导出走单主题烤色（ADR-0005），不产双主题覆盖块。 */
  readonly theme: 'light' | 'dark'
  /** R7-6 2.1.0：导出沿用的字体设置（空＝主题默认）。 */
  readonly fonts?: { readonly fontFamily?: string; readonly codeFontFamily?: string }
}

export type ExportRenderer = (
  options: ExportHtmlOptions,
) => Promise<ExportResult<ExportArtifact>>

export type HtmlExporter = (request: ExportRequest) => Promise<ExportOutcome>

export interface HtmlExporterDeps {
  readonly sink: ExportSink
  /** 单测注入 fake；生产走动态 import。 */
  readonly render?: ExportRenderer
  /**
   * 打印版式（M1-4 PDF 链路）：传给 `ExportHtmlOptions.print`，composeHtml 走
   * `md-export--print`，print.css 分页样式生效。渲染层只选开关，不手拼 HTML。
   */
  readonly print?: boolean
  /** 产物扩展名，默认 'html'；PDF 链路传 'pdf'（QA 双轴建议收窄，Chief 2026-11-14 批准）。 */
  readonly extension?: 'html' | 'pdf'
  /**
   * 导出资源读取器（M1-52）：**每次导出按该次请求的 docPath 现造**（未保存文档传 null）。
   * 本地相对图片走 md-asset:// 读文件、远程图读一次内联（产物零回连，Chief 硬验收②）；
   * 拿不到返回 null，walk.ts 记 IMAGE_NOT_EMBEDDED，状态栏可见（硬验收①）。
   * 不接（浏览器降级腿）＝维持现状：图片保留原路径。
   */
  readonly createAssetLoader?: (docPath: string | null) => AssetLoader | undefined
  /** 导出侧 Mermaid 渲染器（M1-52）：图块由导出管线主动渲染；不接＝降级源码 + DIAGRAM_FAILED。 */
  readonly createDiagram?: () => DiagramRenderer | undefined
}

/** `笔记.md` → `笔记.html`（M1-4 起带扩展名参数：PDF 链路传 'pdf'）；没有扩展名也补上，空名退回「未命名」。 */
export function htmlFileName(docName: string, extension = 'html'): string {
  const name = docName.trim().replace(DOCUMENT_OPEN, '').trim()
  return `${name.length > 0 ? name : '未命名'}.${extension}`
}

/**
 * 导出用的主题：单主题烤色（ADR-0005），token 与编辑器当前亮暗同源。
 * R7-6 2.1.0：正文字体/代码字体设置随导出走——`fonts` 非空时覆写 `--md-font-family` /
 * `--md-mono-font-family`（导出产物与编辑器一致；空＝主题默认）。
 */
export function exportTheme(
  mode: 'light' | 'dark',
  fonts?: { readonly fontFamily?: string; readonly codeFontFamily?: string },
): ResolvedTheme {
  const base = tokensFor(mode)
  const body = fonts?.fontFamily?.trim() ?? ''
  const code = fonts?.codeFontFamily?.trim() ?? ''
  const tokens =
    body === '' && code === ''
      ? base
      : {
          ...base,
          ...(body !== '' ? { '--md-font-family': body } : {}),
          ...(code !== '' ? { '--md-mono-font-family': code } : {}),
        }
  return { id: mode, mode, tokens }
}

function messageOf(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  return String(error)
}

/**
 * 导出装配合并（M1-52 防呆，Chief 2026-11-16）：工厂产物优先，工厂缺席时回退
 * options 显式注入——不许「工厂只提供一个」把调用方已给的另一半静默降级成 undefined。
 */
export function mergeAssetAssembly(
  options: Pick<ExportHtmlOptions, 'assetLoader' | 'diagram'>,
  deps: Pick<HtmlExporterDeps, 'createAssetLoader' | 'createDiagram'>,
  docPath: string | null,
): Pick<ExportHtmlOptions, 'assetLoader' | 'diagram'> {
  return {
    assetLoader: deps.createAssetLoader?.(docPath) ?? options.assetLoader,
    diagram: deps.createDiagram?.() ?? options.diagram,
  }
}

/**
 * 建导出命令。成功/取消/失败都不抛：状态栏要的是一条能直接显示的话，
 * 让异常穿到 React 事件里只会变成一个没人接的 unhandled rejection。
 */
export function createHtmlExporter(deps: HtmlExporterDeps): HtmlExporter {
  const render: ExportRenderer =
    deps.render ??
    (async (options) => {
      const { exportHtml } = await import('@md-studio/export')
      return exportHtml({
        ...options,
        // m1-286：行内 HTML 与编辑期同一份净化器（同一实例，不是同参再建）。块级仍是
        // packages/export 的显式 DROP（HTML_BLOCK_DROPPED → md-html-source），注入净化器打不开它。
        sanitize: editorSanitize(),
        // M1-52 装配点：loader 按本次请求的 docPath 现造；读取失败由 walk.ts 记
        // warning，图块渲染失败降级源码 + DIAGRAM_FAILED。合并防呆见 mergeAssetAssembly。
        ...mergeAssetAssembly(options, deps, options.docPath ?? null),
      })
    })

  return async function exportTo(request: ExportRequest): Promise<ExportOutcome> {
    const name = htmlFileName(request.docName, deps.extension)

    let result: ExportResult<ExportArtifact>
    try {
      result = await render({
        markdown: request.markdown,
        docPath: request.docPath ?? request.docName,
        theme: exportTheme(request.theme, request.fonts),
        // 结构消费规则（M0-42）：编辑器同款排版/widget/print 进导出产物；
        // 消费侧 `buildCss`（render-document.ts）把 token 烤色拼在最前。
        styleSheets: { structural: EXPORT_STRUCTURAL_CSS },
        // 打印版式（M1-4）：PDF 链路传 true，composeHtml 挂 md-export--print
        ...(deps.print === true ? { print: true } : {}),
      })
    } catch (error) {
      return { kind: 'failed', message: `导出失败：${messageOf(error)}` }
    }
    if (!result.ok) return { kind: 'failed', message: `导出失败：${result.message}` }

    const warnings = result.value.warnings.map((warning) => warning.message)
    try {
      const written = await deps.sink(name, result.value.html, { theme: request.theme })
      if (!written) return { kind: 'cancelled' }
      return { kind: 'saved', write: written, warnings }
    } catch (error) {
      // 取消已在上面按 null 处理掉了；走到这里是真失败（权限/只读/占用），
      // 宿主错误本来就是中文短句，剥掉 IPC 包装直接显示。
      return { kind: 'failed', message: `导出失败：${messageOf(describeHostError(error))}` }
    }
  }
}

/** Electron：主进程弹 HTML 另存为对话框并原子写盘；取消返回 null。 */
export function createHostExportSink(files: HostFileBridge): ExportSink {
  return async (name, html) => {
    const saved = await files.saveHtml({ suggestedName: name, html })
    return saved ? { name: saved.name, mode: 'saved' } : null
  }
}

/** 浏览器降级：直接下载（没有 showSaveFilePicker 也要能导出）。 */
export function createDownloadExportSink(
  download: (name: string, html: string) => void = (name, html) =>
    triggerDownload(name, html, 'text/html;charset=utf-8'),
): ExportSink {
  return async (name, html) => {
    download(name, html)
    return { name, mode: 'download' }
  }
}
