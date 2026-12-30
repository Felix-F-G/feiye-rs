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

/**
 * R7-1 2.0.8（Tauri 打印/PDF，A 路线）：把打印版 HTML 放进隐藏 iframe → 调
 * `contentWindow.print()` 打开系统打印对话框。WebView2（Windows）可在对话框里选
 * 「Microsoft Print to PDF」、WKWebView（macOS）在对话框里选「存储为 PDF」——
 * 打印与另存 PDF 都走这一条；Tauri 2.11 没有 Electron `printToPDF` 等价 API
 * （wry 的 `print()` 只在 macOS 弹打印对话框，`window.print()` 全平台可用）。
 * 纯渲染层、零新依赖、零新命令；Electron 仍走原 `files.exportPdf` 直存 .pdf。
 */
export function printHtmlDocument(
  html: string,
  doc: Document = document,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const frame = doc.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    // R7-2 2.0.9（T-4b：PDF 里本地图/远程图都不显示）：导出 HTML 的 <img> 带
    // `loading="lazy"`；iframe 放视口外（left:-10000px）时懒加载图片永不触发 → 打印时
    // 0 张图（附件 PDF 实测 /Subtype /Image = 0）。改为「视口内透明层 + 打印前强制
    // loading=eager + 等图片加载/字体就绪再 print」。
    frame.style.position = 'fixed'
    frame.style.left = '0'
    frame.style.top = '0'
    frame.style.width = '1024px'
    frame.style.height = '768px'
    frame.style.border = '0'
    frame.style.opacity = '0'
    frame.style.pointerEvents = 'none'
    frame.style.zIndex = '-1'
    let settled = false
    const cleanup = (): void => {
      if (settled) return
      settled = true
      frame.remove()
    }
    const fail = (message: string): void => {
      cleanup()
      reject(new Error(message))
    }
    frame.addEventListener('load', () => {
      try {
        const win = frame.contentWindow
        if (!win || typeof win.print !== 'function') {
          fail('打印失败：打印视图没有就绪')
          return
        }
        const frameDoc = frame.contentDocument
        // 1) 图片：全部改 eager（导出 HTML 的 img 带 loading=lazy）；等加载完或 3s 兜底。
        const images = frameDoc ? Array.from(frameDoc.images) : []
        for (const img of images) img.loading = 'eager'
        const imagesReady = Promise.all(
          images.map(
            (img) =>
              new Promise<void>((done) => {
                if (img.complete && img.naturalWidth > 0) {
                  done()
                  return
                }
                const finish = (): void => done()
                img.addEventListener('load', finish, { once: true })
                img.addEventListener('error', finish, { once: true })
                win.setTimeout(finish, 3000)
              }),
          ),
        )
        // 2) 字体就绪（KaTeX/正文字体）；3) 最多等 4s，不因一张坏图卡死打印。
        const fonts = (
          frameDoc as (Document & { fonts?: { ready?: Promise<unknown> } }) | null
        )?.fonts?.ready
        const ready = Promise.all([imagesReady, fonts ?? Promise.resolve()])
        const timeout = new Promise<void>((done) => {
          win.setTimeout(done, 4000)
        })
        void Promise.race([ready, timeout]).then(() => {
          win.requestAnimationFrame(() => {
            try {
              win.focus()
              win.print()
            } catch (error) {
              fail(`打印失败：${error instanceof Error ? error.message : String(error)}`)
              return
            }
            // window.print 在 Chromium/WKWebView 为模态：返回后再清理隐藏 iframe。
            win.setTimeout(() => {
              cleanup()
              resolve()
            }, 0)
          })
        })
      } catch (error) {
        fail(`打印失败：${error instanceof Error ? error.message : String(error)}`)
      }
    })
    frame.addEventListener('error', () => fail('打印失败：打印视图加载失败'))
    frame.srcdoc = html
    doc.body.appendChild(frame)
  })
}

export interface PrintPdfSinkDeps {
  /** 单测注入 fake；生产走 `printHtmlDocument`（隐藏 iframe + window.print）。 */
  readonly print?: (html: string) => Promise<void>
}

/** Tauri 打印/PDF sink：把打印版 HTML 交给系统打印对话框（打印或另存 PDF）。 */
export function createPrintPdfSink(deps: PrintPdfSinkDeps = {}): ExportSink {
  const print = deps.print ?? ((html: string) => printHtmlDocument(html))
  return async (name, html) => {
    await print(html)
    return { name, mode: 'saved' }
  }
}

export interface PdfExporterDeps {
  /** Electron：主进程隐窗 printToPDF 通道；Tauri 用 `sink`（打印对话框）时可不传。 */
  readonly files?: HostFileBridge
  /** 自定义落盘/打印 sink（Tauri 打印对话框用）；缺省按 `files` 走 Electron 通道。 */
  readonly sink?: ExportSink
  /** 单测注入 fake；生产走动态 import（同 HTML 链路，shiki/KaTeX 不进首屏 bundle）。 */
  readonly render?: ExportRenderer
  /** M1-52：资源读取/Mermaid 工厂直通 HTML 管线（PDF 与 HTML 同一份装配，不许一条腿缺图）。 */
  readonly createAssetLoader?: HtmlExporterDeps['createAssetLoader']
  readonly createDiagram?: HtmlExporterDeps['createDiagram']
}

/** 建导出 PDF 命令：成功/取消/失败都不抛（同 `createHtmlExporter` 的约定）。 */
export function createPdfExporter(deps: PdfExporterDeps): HtmlExporter {
  const sink = deps.sink ?? (deps.files ? createHostPdfSink(deps.files) : null)
  if (sink === null) {
    throw new Error('createPdfExporter：缺 files（Electron）或 sink（Tauri 打印）')
  }
  return createHtmlExporter({
    sink,
    render: deps.render,
    print: true,
    extension: 'pdf',
    createAssetLoader: deps.createAssetLoader,
    createDiagram: deps.createDiagram,
  })
}
