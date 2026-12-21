import type { HostFileBridge } from '../shared/api'
import {
  createHtmlExporter,
  htmlFileName,
  type ExportSink,
  type ExportRenderer,
  type HtmlExporter,
  type HtmlExporterDeps,
} from './export-html'

/**
 * 导出 PDF 的渲染层链路（M1-4）。
 *
 * 与导出 HTML 共用同一条 `createHtmlExporter` 管线（票面纪律：不许 renderer 手拼
 * HTML，打印也走 `renderDocument` 既有管线），差异只有三点：
 * ① render 拿 `print: true`（composeHtml 挂 `md-export--print`，print.css 分页生效）；
 * ② 产物名 `.pdf`；③ 落盘走 `files.exportPdf`——主进程隐窗 `printToPDF`，
 *   不是浏览器的下载。浏览器 runtime 一律不建这个 exporter（组合根传 null）：
 *   浏览器没有 printToPDF，置灰/隐藏，不伪装。
 */

/** Electron PDF sink：打印版 HTML 交主进程，隐窗印完弹「保存 PDF」对话框；取消返回 null。
 *  mode 与导出同源（票尾两侧契约：主进程零选档逻辑）；headerFooter 开关本票不做 UI，默认关。 */
export function createHostPdfSink(files: HostFileBridge): ExportSink {
  return async (name, html, context) => {
    const saved = await files.exportPdf({
      suggestedName: name,
      html,
      ...(context ? { mode: context.theme } : {}),
    })
    return saved ? { name: saved.name, mode: 'saved' } : null
  }
}

/** `笔记.md` → `笔记.pdf`（扩展名换出规则与 HTML 链路同源）。 */
export function pdfFileName(docName: string): string {
  return htmlFileName(docName, 'pdf')
}

export interface PdfExporterDeps {
  readonly files: HostFileBridge
  /** 单测注入 fake；生产走动态 import（同 HTML 链路，shiki/KaTeX 不进首屏 bundle）。 */
  readonly render?: ExportRenderer
  /** M1-52：资源读取/Mermaid 工厂直通 HTML 管线（PDF 与 HTML 同一份装配，不许一条腿缺图）。 */
  readonly createAssetLoader?: HtmlExporterDeps['createAssetLoader']
  readonly createDiagram?: HtmlExporterDeps['createDiagram']
}

/** 建导出 PDF 命令：成功/取消/失败都不抛（同 `createHtmlExporter` 的约定）。 */
export function createPdfExporter(deps: PdfExporterDeps): HtmlExporter {
  return createHtmlExporter({
    sink: createHostPdfSink(deps.files),
    render: deps.render,
    print: true,
    extension: 'pdf',
    createAssetLoader: deps.createAssetLoader,
    createDiagram: deps.createDiagram,
  })
}
