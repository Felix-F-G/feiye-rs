/**
 * 宿主侧文件错误（W0-5）。
 *
 * 渲染层拿到的必须是「能直接显示给用户」的错误：带语义 code + 中文 message + 原路径。
 * 不要把这些错误映射成裸 errno 字符串，UI 会变成 `EPERM: operation not permitted`。
 */

export type HostFileErrorCode =
  'not-found' | 'access-denied' | 'busy' | 'is-directory' | 'no-space' | 'unknown'

export class HostFileError extends Error {
  readonly code: HostFileErrorCode
  readonly path: string
  override readonly cause?: unknown

  constructor(code: HostFileErrorCode, path: string, message: string, cause?: unknown) {
    super(message)
    this.name = 'HostFileError'
    this.code = code
    this.path = path
    this.cause = cause
  }
}

const MESSAGES: Record<HostFileErrorCode, (path: string) => string> = {
  'not-found': (path) => `文件不存在：${path}`,
  'access-denied': (path) => `没有权限读写：${path}`,
  busy: (path) => `文件被占用，稍后重试：${path}`,
  'is-directory': (path) => `这是一个目录，不是文件：${path}`,
  'no-space': (path) => `磁盘空间不足：${path}`,
  unknown: (path) => `文件操作失败：${path}`,
}

/** errno → 语义 code。认不出来的归 unknown，但保留原文，别丢诊断信息。 */
export function classifyFileErrorCode(error: unknown): HostFileErrorCode {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  switch (code) {
    case 'ENOENT':
      return 'not-found'
    case 'EACCES':
    case 'EPERM':
      return 'access-denied'
    case 'EBUSY':
    case 'ETXTBSY':
      return 'busy'
    case 'EISDIR':
      return 'is-directory'
    case 'ENOSPC':
      return 'no-space'
    default:
      return 'unknown'
  }
}

/** 把任意 errno 包装成 HostFileError；已经是 HostFileError 就原样返回。 */
export function toHostFileError(error: unknown, path: string): HostFileError {
  if (error instanceof HostFileError) return error
  const code = classifyFileErrorCode(error)
  const detail = error instanceof Error ? error.message : String(error)
  const message =
    code === 'unknown' ? `${MESSAGES.unknown(path)}（${detail}）` : MESSAGES[code](path)
  return new HostFileError(code, path, message, error)
}
