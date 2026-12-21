/**
 * 渲染层启动计时上报（M1-139）：只报**时刻种类**，时间由 main 取。
 *
 * 三个时刻：首帧（双 rAF，React 首次提交后画面上屏那一下）、可输入（编辑器
 * `.cm-content` 已挂载＝用户能敲字）、首个文档装载完（启动参数里的文档已应用，
 * 或确认本次没有文档）。三者都走 `host:startup:mark`（火后不管）。
 *
 * 浏览器腿（预览包 / e2e / Vite dev）没有启动计时桥：全部 no-op——插桩不许改变
 * 任何产品行为，也不许在没有落盘去处时把读数假装出来。
 *
 * **不许**把文档正文带出去：只报形状（有无文档）、文件名与 UTF-8 字节数。
 */
import type { HostApi } from '../shared/api'

type WindowWithHost = Window & { readonly host?: HostApi }

export interface StartupDocIdentity {
  readonly kind: 'none' | 'file'
  readonly name: string | null
  readonly bytes: number
}

/** 本次启动没有文档（空窗启动）：形状 none。 */
export const NO_STARTUP_DOCUMENT: StartupDocIdentity = { kind: 'none', name: null, bytes: 0 }

/** 文档身份（形状＋大小，**不含正文**）：名字照抄，字节数按 UTF-8 计。 */
export function startupDocIdentity(name: string, text: string): StartupDocIdentity {
  return { kind: 'file', name, bytes: new TextEncoder().encode(text).length }
}

function bridgeOf(win: Window): HostApi['startup'] {
  return (win as WindowWithHost).host?.startup
}

export function markStartupFirstFrame(win: Window = window): void {
  bridgeOf(win)?.mark('firstFrame')
}

export function markStartupInteractive(win: Window = window): void {
  bridgeOf(win)?.mark('interactive')
}

export function markStartupDocument(doc: StartupDocIdentity, win: Window = window): void {
  bridgeOf(win)?.mark('document', doc)
}

/**
 * 首帧与「可输入」的自动序列（main.tsx 在 render 之后调一次）：
 * - 首帧＝双 rAF（第一次 rAF 只是把回调排到下一帧，第二次才在首帧绘完后跑）；
 * - 可输入＝轮询 `.cm-content` 出现（编辑器挂载），最多等 `timeoutMs`。
 *   超时也上报：读数里「可输入」是个真实时刻，不是无限等。
 */
export function installStartupMarks(win: Window = window, timeoutMs = 15_000): void {
  if (!bridgeOf(win)) return
  win.requestAnimationFrame(() => {
    win.requestAnimationFrame(() => {
      markStartupFirstFrame(win)
    })
  })

  const startedAt = Date.now()
  const poll = (): void => {
    if (win.document.querySelector('.cm-content') !== null) {
      markStartupInteractive(win)
      return
    }
    if (Date.now() - startedAt >= timeoutMs) {
      markStartupInteractive(win)
      return
    }
    win.requestAnimationFrame(poll)
  }
  win.requestAnimationFrame(poll)
}
