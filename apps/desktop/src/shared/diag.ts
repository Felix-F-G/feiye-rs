/**
 * 诊断条目契约（M1-24）。
 *
 * 渲染层的 error / unhandledrejection 与 React 错误边界经 `host:diag:report`
 * 交主进程落盘。字段白名单 + 长度上限在这一份实现里钉死，渲染层构造与主进程
 * 校验共用——日志只记我们主动构造的字段（消息、栈、少许可控附注），
 * **不含文档内容**；超长截断，不因一条坏日志撑爆轮转窗口。
 */

export type DiagLevel = 'info' | 'warn' | 'error'

/** 单条诊断。main 侧 sanitize 不过就整条丢弃（记一条坏行），不猜字段。 */
export interface HostDiagEntry {
  readonly level: DiagLevel
  readonly event: string
  readonly message?: string
  readonly stack?: string
  readonly extra?: Readonly<Record<string, string | number | boolean | null>>
}

export const DIAG_LEVELS: readonly DiagLevel[] = ['info', 'warn', 'error']
export const DIAG_EVENT_MAX = 64
export const DIAG_KEY_MAX = 64
export const DIAG_MESSAGE_MAX = 2000
export const DIAG_STACK_MAX = 4000
export const DIAG_EXTRA_KEYS_MAX = 10
export const DIAG_EXTRA_VALUE_MAX = 500

/** 超长截断并留标记，让读日志的人知道有内容被丢。 */
function capText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  if (value.length <= max) return value
  return `${value.slice(0, max)}…(+${value.length - max} 字符截断)`
}

/**
 * 任意来路 → 合法条目；整条不可用返回 null（调用方丢弃）。
 * 白名单：level 三档、event 非空字符串、message/stack 字符串截断、
 * extra 只收标量值且最多 10 键——其余字段一律不进日志。
 */
export function sanitizeDiagEntry(raw: unknown): HostDiagEntry | null {
  if (typeof raw !== 'object' || raw === null) return null
  const input = raw as Record<string, unknown>
  const level = DIAG_LEVELS.includes(input['level'] as DiagLevel) ? (input['level'] as DiagLevel) : null
  const event = capText(input['event'], DIAG_EVENT_MAX)
  if (!level || !event) return null

  const extraInput = input['extra']
  let extra: Record<string, string | number | boolean | null> | undefined
  if (typeof extraInput === 'object' && extraInput !== null) {
    const collected: Record<string, string | number | boolean | null> = {}
    for (const [key, value] of Object.entries(extraInput as Record<string, unknown>)) {
      if (Object.keys(collected).length >= DIAG_EXTRA_KEYS_MAX) break
      if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        collected[key.slice(0, DIAG_KEY_MAX)] =
          typeof value === 'string' ? (capText(value, DIAG_EXTRA_VALUE_MAX) ?? '') : value
      }
    }
    if (Object.keys(collected).length > 0) extra = collected
  }

  return {
    level,
    event,
    message: capText(input['message'], DIAG_MESSAGE_MAX),
    stack: capText(input['stack'], DIAG_STACK_MAX),
    ...(extra ? { extra } : {}),
  }
}
