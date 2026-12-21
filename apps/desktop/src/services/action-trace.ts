/**
 * 动作面包屑（m1-264，Chief 2026-12-01 令）：卡死取证用。
 *
 * 病灶（锋哥真机 1.5.0，2026-12-01）：两次「窗口无响应」（北京 14:53:15／14:54:28），
 * 主进程活着、界面那层不动，而这段时间 `renderer.log` **一行没写**——现有诊断只挂
 * `error` / `unhandledrejection`，主线程原地打转时不抛错，于是事后无从知道卡在哪一步。
 *
 * 这里补的不是「更多错误」，而是**动作脚印**：用户做的每一步单一动作各记一条 info，
 * 下一次卡死时，日志最后一行就是「卡死前他刚做了什么」。只记文件名与字数行数，
 * **绝不记文档内容**（`apps/desktop/src/shared/diag.ts` 的白名单与红线）。
 *
 * 无桥（浏览器腿 / e2e / 预览包）由 `reportRendererDiagnostic` 退 console，不另写一份。
 */
import { reportRendererDiagnostic } from './diagnostics'

/** 换行计数不走 `split`：大文档上每切一次标签都造一串子串，不值当。 */
function countLines(text: string): number {
  if (text === '') return 0
  let lines = 1
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) lines += 1
  }
  return lines
}

/** 文档类动作：`doc-activate`（切标签/点文件树/新建）与 `doc-open`（打开对话框回来）。 */
export function traceDocument(
  event: 'doc-activate' | 'doc-open',
  name: string,
  text: string,
): void {
  reportRendererDiagnostic({
    level: 'info',
    event,
    message: name,
    extra: { chars: text.length, lines: countLines(text) },
  })
}

/** 外观类动作：亮暗轴与形状轴各算一次切换，`message` 记「亮暗/皮」代号。 */
export function traceAppearance(theme: 'light' | 'dark', style: string): void {
  reportRendererDiagnostic({
    level: 'info',
    event: 'theme-switch',
    message: `${theme}/${style}`,
    extra: { dark: theme === 'dark' },
  })
}
