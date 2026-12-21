/**
 * `@md-studio/export` 的公开入口（DESIGN §5.2）。
 *
 * 三档 API：
 * - `exportHtml(options)`：一站式，Markdown → 完整 HTML；跨 IPC 只回 `ExportResult`，不抛裸异常。
 * - `renderDocument(ast, options, frontMatter?)` / `composeHtml(doc, mode)`：需要 AST 复用或自定义模板的调用方用。
 * - `createKatexMathRenderer` / `createShikiHighlighter`：渲染层导出链的默认重依赖适配器（Shiki 动态 import）。
 */
import { parseDocument } from '@md-studio/markdown-core'
import { composeHtml } from './compose-html'
import { ExportError, toExportError } from './errors'
import { renderDocument } from './render-document'
import type { ExportArtifact, ExportHtmlOptions, ExportResult } from './types'

export { composeHtml, EXPORT_CSP } from './compose-html'
export type { ComposeHtmlOptions } from './compose-html'
export { ExportError, toExportError } from './errors'
export { createKatexMathRenderer } from './katex'
export type { KatexRendererOptions } from './katex'
export { renderDocument } from './render-document'
export { PRINT_CSS, composePrintHeaderFooter, printPageDefaults } from './print'
export type {
  PrintHeaderFooter,
  PrintHeaderFooterOptions,
  PrintPageDefaults,
} from './print'
export { createShikiHighlighter } from './shiki'
export type { ShikiHighlighterOptions } from './shiki'
export type * from './types'

export async function exportHtml(
  options: ExportHtmlOptions,
): Promise<ExportResult<ExportArtifact>> {
  try {
    if (options.signal?.aborted === true) {
      throw new ExportError('EXPORT_ABORTED', '导出已取消')
    }
    const { ast, frontMatter } = parseDocument(options.markdown)
    // 原文一起交下去：脚注编号要能看见「引用无定义」，与编辑期编号保持一致（M0-26）。
    const doc = await renderDocument(ast, { ...options, source: options.markdown }, frontMatter)
    const html = composeHtml(doc, options.theme.mode, { print: options.print })
    return {
      ok: true,
      value: { html, warnings: doc.warnings, title: doc.meta.title },
    }
  } catch (error) {
    const exportError = toExportError(error)
    return {
      ok: false,
      code: exportError.code,
      message: exportError.message,
      details: exportError.details,
    }
  }
}
