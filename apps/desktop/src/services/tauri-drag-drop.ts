/**
 * R4-7（F5③ 拖文件进编辑器无反应）：Tauri 2 WebView 拖放接线。
 *
 * Tauri 2 默认 `dragDropEnabled: true` 时 HTML5 `DataTransfer.files` / HTML5 drop 可能不触发
 * （WebView2/WKWebView 把拖放交宿主窗口事件），Electron 的 `webUtils.getPathForFile` 也不存在
 * → 用 `@tauri-apps/api/webview` 的 `getCurrentWebview().onDragDropEvent`：payload
 * `{ type: 'enter'|'over'|'drop'|'leave', paths, position }`；只在 `drop` 时把 `paths` 交给
 * App 做分流（图片/附件/文档）。Tauri 的 drag-drop 是 window 级（不区分编辑器内外）。
 *
 * 不新增 command/事件：落盘走既有 `host_attachment_import`（按路径）/`host_attachment_save`（读字节兜底），
 * 打开文档走既有 `host_workspace_read`/`host_files_read`。
 */
import { getCurrentWebview } from '@tauri-apps/api/webview'

export interface TauriDragDropPayload {
  readonly type: 'enter' | 'over' | 'drop' | 'leave'
  readonly paths: readonly string[]
  readonly position?: { readonly x: number; readonly y: number }
}

export interface TauriDragDropEvent {
  readonly payload: TauriDragDropPayload
}

export type TauriDragDropSubscribe = (
  handler: (event: TauriDragDropEvent) => void,
) => Promise<() => void>

export interface TauriDragDropDeps {
  /** 单测注入 fake；产品路径缺省走真 `getCurrentWebview().onDragDropEvent`。 */
  readonly onDragDropEvent?: TauriDragDropSubscribe
}

/** 路径 basename（兼容 `\` 与 `/`；拖放路径在 Windows 是反斜杠绝对路径）。 */
export function dropBasename(path: string): string {
  const cut = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return cut < 0 ? path : path.slice(cut + 1)
}

/**
 * 把 Tauri `paths` 分三桶（与旧 App 外层/编辑器内 drop 同一套扩展名判据，由调用方传入谓词）：
 * 文档（md 家族）→ 打开；图片（isAttachmentFileName）→ 走图片腿；其余 → 附件腿。
 */
export function classifyDropPaths(
  paths: readonly string[],
  isImage: (name: string) => boolean,
  isDocument: (name: string) => boolean,
): { readonly images: readonly string[]; readonly attachments: readonly string[]; readonly documents: readonly string[] } {
  const images: string[] = []
  const attachments: string[] = []
  const documents: string[] = []
  for (const path of paths) {
    const name = dropBasename(path)
    if (isDocument(name)) documents.push(path)
    else if (isImage(name)) images.push(path)
    else attachments.push(path)
  }
  return { images, attachments, documents }
}

/**
 * 挂 Tauri 拖放监听：只在 `drop` 且 `paths` 非空时回调 `onPaths`（`enter/over/leave` 忽略）。
 * 返回同步退订函数（`onDragDropEvent` 异步：订阅落定前退订的补调 unlisten；失败静默不炸）。
 */
export function installTauriDragDrop(
  onPaths: (paths: readonly string[]) => void,
  deps: TauriDragDropDeps = {},
): () => void {
  const subscribe: TauriDragDropSubscribe =
    deps.onDragDropEvent ??
    ((handler) =>
      getCurrentWebview().onDragDropEvent(
        handler as unknown as Parameters<ReturnType<typeof getCurrentWebview>['onDragDropEvent']>[0],
      ))
  let cancelled = false
  let unlisten: (() => void) | undefined
  void subscribe((event) => {
    if (cancelled) return
    const payload = event?.payload
    if (payload?.type !== 'drop') return
    const paths = Array.isArray(payload.paths) ? payload.paths : []
    if (paths.length === 0) return
    onPaths(paths)
  })
    .then((off) => {
      if (cancelled) off()
      else unlisten = off
    })
    .catch(() => undefined)
  return () => {
    cancelled = true
    unlisten?.()
    unlisten = undefined
  }
}
