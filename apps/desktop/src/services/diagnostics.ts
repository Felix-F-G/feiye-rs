/**
 * 渲染层取证面（M1-24）：window 的 error / unhandledrejection 两个全局钩子。
 *
 * 条目经诊断桥（`window.host.diag`）交主进程落盘；浏览器模式（无桥，预览包 /
 * e2e）没有文件可写，退 console.warn——可见性不丢。必须在 React 挂载前安装
 * （main.tsx 模块顶），否则首帧异常漏记。
 */
import type { HostApi } from '../shared/api'
import type { HostDiagEntry } from '../shared/diag'

type WindowWithHost = Window & { readonly host?: HostApi }

export interface RendererDiagnostics {
  /** React 错误边界复用同一条出口。 */
  report(entry: HostDiagEntry): void
}

/**
 * 一次性上报出口（M1-91）：给「不是 window error 事件」的模块复用同一条落盘面
 * （worker 死亡这类错误由调度器自己接住，进不了全局钩子）。
 *
 * 有桥走 `host.diag.report`（主进程落盘）；无桥（浏览器腿 / e2e / 预览包）退
 * console.warn 保可见。不装全局监听——监听仍只在 `installRendererDiagnostics` 里装一次。
 */
export function reportRendererDiagnostic(entry: HostDiagEntry, win: Window = window): void {
  const bridge = (win as WindowWithHost).host?.diag
  if (bridge) {
    bridge.report(entry)
    return
  }
  // 无桥（浏览器腿）：没有落盘去处，打 console 保可见
  console.warn('[diag]', entry)
}

export function installRendererDiagnostics(win: Window = window): RendererDiagnostics {
  const report = (entry: HostDiagEntry): void => {
    reportRendererDiagnostic(entry, win)
  }

  win.addEventListener('error', (event) => {
    report({
      level: 'error',
      event: 'renderer-error',
      message: event.message,
      stack: event.error instanceof Error ? event.error.stack : undefined,
      extra: {
        source: event.filename ?? '',
        lineno: event.lineno ?? 0,
        colno: event.colno ?? 0,
      },
    })
  })

  win.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    report({
      level: 'error',
      event: 'unhandled-rejection',
      message: reason instanceof Error ? reason.message : String(reason),
      stack: reason instanceof Error ? reason.stack : undefined,
    })
  })

  return { report }
}
