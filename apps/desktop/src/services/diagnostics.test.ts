// @vitest-environment jsdom
/**
 * 渲染层取证面（M1-24）：error / unhandledrejection 两钩子 + 有桥/无桥两条腿。
 * 事件对象用 jsdom 真构造（ErrorEvent / PromiseRejectionEvent，node -e 实证过
 * 构造器可用）；投递走捕获到的 handler——jsdom 的 window 是文件级单例，真
 * dispatch 会让前序用例装的钩子一起触发、断言互相污染。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostApi, HostDiagBridge } from '../shared/api'
import type { HostDiagEntry } from '../shared/diag'
import { installRendererDiagnostics, type RendererDiagnostics } from './diagnostics'

type Handler = (event: unknown) => void

const reported: HostDiagEntry[] = []
const fakeDiag: HostDiagBridge = {
  report: (entry): void => {
    reported.push(entry)
  },
  openLogsDir: () => Promise.resolve(true),
  logsPath: () => Promise.resolve('/logs'),
}

beforeEach(() => {
  reported.length = 0
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** 装到捕获 handler 的假窗上，返回 handler 表与 report 出口（事件仍真构造）。 */
function installCaptured(host?: HostApi): {
  handlers: Record<string, Handler>
  diagnostics: RendererDiagnostics
} {
  const handlers: Record<string, Handler> = {}
  const win = {
    ...(host !== undefined ? { host } : {}),
    addEventListener: (type: string, handler: Handler): void => {
      handlers[type] = handler
    },
  } as unknown as Window
  return { handlers, diagnostics: installRendererDiagnostics(win) }
}

describe('installRendererDiagnostics', () => {
  it('有桥：error 事件 → report 收到白名单形状的条目', () => {
    const { handlers } = installCaptured({ diag: fakeDiag } as unknown as HostApi)
    handlers['error']?.(
      new ErrorEvent('error', {
        message: 'boom',
        filename: 'app.js',
        lineno: 3,
        colno: 7,
        error: new Error('boom'),
      }),
    )

    expect(reported).toHaveLength(1)
    const entry = reported[0] as HostDiagEntry
    expect(entry.level).toBe('error')
    expect(entry.event).toBe('renderer-error')
    expect(entry.message).toBe('boom')
    expect(entry.stack).toContain('boom')
    expect(entry.extra).toEqual({ source: 'app.js', lineno: 3, colno: 7 })
  })

  it('有桥：unhandledrejection → 条目带 reason 的消息与栈', () => {
    const { handlers } = installCaptured({ diag: fakeDiag } as unknown as HostApi)
    handlers['unhandledrejection']?.(
      new PromiseRejectionEvent('unhandledrejection', {
        promise: Promise.resolve(),
        reason: new Error('nope'),
      }),
    )

    expect(reported).toHaveLength(1)
    const entry = reported[0] as HostDiagEntry
    expect(entry.event).toBe('unhandled-rejection')
    expect(entry.message).toBe('nope')
    expect(entry.stack).toContain('nope')
  })

  it('无桥（浏览器腿）：退 console.warn，可见性不丢', () => {
    const { handlers } = installCaptured()
    handlers['error']?.(new ErrorEvent('error', { message: 'console 侧可见' }))

    expect(reported).toHaveLength(0) // 没有桥可上报
    expect(console.warn).toHaveBeenCalledTimes(1)
    const [tag, entry] = (console.warn as ReturnType<typeof vi.spyOn>).mock.calls[0] ?? []
    expect(tag).toBe('[diag]')
    expect((entry as HostDiagEntry).event).toBe('renderer-error')
  })

  it('返回的 report 供 ErrorBoundary 复用：直接调用即走同一条出口', () => {
    const { diagnostics } = installCaptured({ diag: fakeDiag } as unknown as HostApi)
    diagnostics.report({ level: 'error', event: 'react-render-error', message: '组件崩了' })

    expect(reported).toHaveLength(1)
    expect(reported[0]?.event).toBe('react-render-error')
  })
})
