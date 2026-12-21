/**
 * 导出的类型化错误（DESIGN §5.5）：跨 IPC 一律 `ExportResult`，不抛裸异常。
 *
 * 内部函数抛 `ExportError` 便于分层退出；`exportHtml` 在边界处把它翻成 `ExportResult`。
 */
import type { ExportErrorCode } from './types'

export class ExportError extends Error {
  readonly code: ExportErrorCode
  readonly details?: unknown

  constructor(code: ExportErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'ExportError'
    this.code = code
    this.details = details
  }
}

/** 把任意抛出物收成 `ExportError`（不吞 message）。 */
export function toExportError(error: unknown): ExportError {
  if (error instanceof ExportError) return error
  const message = error instanceof Error ? error.message : String(error)
  return new ExportError('EXPORT_RENDER_FAILED', message || '导出失败', error)
}
