/**
 * m1-288：粘贴为纯文本（Ctrl-Shift-V）——只取剪贴板 `text/plain` 原文插入，
 * 绝不走 HTML→Markdown 转换；普通 Ctrl+V 一字不变（`paste-html.ts` 那条腿照旧）。
 *
 * 为什么不是一个「同步读剪贴板」的命令：渲染层读剪贴板一律要过 IPC（异步），
 * 而键盘路径必须**全同步**才拿得到 `paste` 事件里的原文。所以这里分两步：
 *
 * 1. 键按下 → 命令只做一件事：给这个 view 挂一枚**一次性开关**（`FALLBACK_MS`＝250ms
 *    后兜底、`WINDOW_MS`＝1500ms 后失效），**run 返回 false 不吞键**——让浏览器原生
 *    「粘贴为纯文本」自己触发 `paste` 事件；`paste` 事件由本文件的 DOM 腿取
 *    `clipboardData.getData('text/plain')` 原文插入并 preventDefault。
 *    `htmlPasteHandler` 见开关在置 → return false 让路，绝不许先转 Markdown 再覆盖。
 * 2. 兜底（不许留「按了没反应」）：250ms 到点开关仍未被 `paste` 事件消费 → 走注入的
 *    reader 读一次剪贴板再插；已被消费则整段不动（两世界都只落一次字）。
 *
 * reader seam 归 apps/desktop 接线（本包不 import Electron/Node）：
 * `setPlainTextClipboardReader(() => …)` 未接线时返回 null，本文件不抛错。
 * 菜单路径＝Host 读剪贴板（Electron `clipboard.readText()`，先例
 * `apps/desktop/src/main/index.ts:536` 的 `host:attachment:read-clipboard-image`）
 * → reader 返回原文 → `insertPlainText(view, 原文)`。
 *
 * P4 边界：剪贴板只有图片（`data.files` 全 `image/*` 且无 `text/plain`）→ 本腿消费开关后
 * return false，图片粘贴腿（M1-82，Host）照常接管，不吞不报错。
 */
import { Prec } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { Command } from '@codemirror/view'

/** 键路径的兜底等待：paste 事件通常是同一个输入任务内到达，250ms 留足余量。 */
const FALLBACK_MS = 250
/** 开关有效期：超过它到达的 paste 不再算「粘贴为纯文本」（防止开关滞留到下一次复制）。 */
const WINDOW_MS = 1500

/** 读剪贴板纯文本的注入点；未接线＝null，读失败返回 null（本文件不抛错）。 */
export type PlainTextClipboardReader = () => string | null | Promise<string | null>

let reader: PlainTextClipboardReader | null = null

/**
 * 接线 reader（apps/desktop 调用一次即可）。传 null 摘线——测试与浏览器腿都靠它。
 * 约定：返回 `null`／空串表示「没有可粘的纯文本」，本文件什么也不做。
 */
export function setPlainTextClipboardReader(next: PlainTextClipboardReader | null): void {
  reader = next
}

interface PendingPlainPaste {
  /** 超过这个时刻到达的 paste 不再认作纯文本粘贴。 */
  readonly until: number
  readonly timer: ReturnType<typeof setTimeout>
}

/**
 * 开关按 view 存（WeakMap）：多编辑器／多测试互不串味，view 释放即回收。
 * 不开 StateField 是因为它不该进文档状态——撤销、历史、协同都不关心这枚开关。
 */
const pendingByView = new WeakMap<EditorView, PendingPlainPaste>()

function armPlainTextPaste(view: EditorView): void {
  const existing = pendingByView.get(view)
  if (existing) clearTimeout(existing.timer)
  const until = Date.now() + WINDOW_MS
  const timer = setTimeout(() => {
    void runFallback(view)
  }, FALLBACK_MS)
  pendingByView.set(view, { until, timer })
}

/**
 * 取走开关：清定时器、删表项，返回「这次是否仍算纯文本语义」。
 * 事件腿与兜底腿都只从这里走，所以任一先到都不会让另一条再插一次。
 */
function takePending(view: EditorView): boolean {
  const entry = pendingByView.get(view)
  if (!entry) return false
  clearTimeout(entry.timer)
  pendingByView.delete(view)
  return Date.now() <= entry.until
}

/** 开关是否在置（`htmlPasteHandler` 据此让路；不消费）。 */
export function isPlainTextPastePending(view: EditorView): boolean {
  const entry = pendingByView.get(view)
  return entry !== undefined && Date.now() <= entry.until
}

/**
 * 唯一的插入实现：原文原样替换选区。保留换行与缩进，不做任何 Markdown 识别
 * （`text/plain` 里的 `**`／`[]()` 就是字面字符）；`input.paste` 让撤销栈把
 * 「一次粘贴」当一步。
 */
export function insertPlainText(view: EditorView, text: string): boolean {
  if (view.state.readOnly) return false
  view.dispatch({ ...view.state.replaceSelection(text), userEvent: 'input.paste' })
  return true
}

/** 兜底腿：250ms 内没有 paste 事件到 → 用 reader 读一次再插；事件腿已消费则整段不动。 */
async function runFallback(view: EditorView): Promise<void> {
  const entry = pendingByView.get(view)
  if (!entry) return // 事件腿已消费，防双插
  pendingByView.delete(view)
  if (!reader) return // 未接线：不插、不抛（Host 负责接线）
  let text: string | null
  try {
    text = await reader()
  } catch {
    return // 读剪贴板失败＝没有可粘的纯文本，绝不弹错
  }
  if (typeof text !== 'string' || text.length === 0) return
  insertPlainText(view, text)
}

/**
 * DOM 腿：开关在置时取 `text/plain` 原文插入。
 *
 * - 开关未置：不动事件（返回 false、零 dispatch），普通粘贴完全不受影响。
 * - `text/html` 同时存在也**只取 text/plain**（P1：产物里不许出现 `**`／`[]()`）。
 * - 图片-only：消费开关后让路图片腿（P4）。
 * - 空文本：消费开关后放行默认腿（与 `htmlPasteHandler` 的空串回退同口径）。
 */
export function plainPasteHandler(event: ClipboardEvent, view: EditorView): boolean {
  if (!pendingByView.has(view)) return false
  const files = event.clipboardData?.files ? Array.from(event.clipboardData.files) : []
  const text = event.clipboardData?.getData('text/plain') ?? ''
  const imageOnly =
    files.length > 0 && files.every((file) => file.type.startsWith('image/')) && text === ''
  if (imageOnly) {
    takePending(view)
    return false
  }
  if (!takePending(view)) return false
  if (text.length === 0) return false
  event.preventDefault()
  insertPlainText(view, text)
  return true
}

/**
 * 命令 `edit.pastePlainText` 的实现。**返回 false 是有意的**（契约）：
 * 本命令不吞键，让浏览器原生「粘贴为纯文本」触发 paste 事件；真正的插入在
 * `plainPasteHandler`／`runFallback` 里只发生一次。返回 true 会吞掉默认动作，
 * 那时只能靠异步兜底，键路径就丢了同步原文。
 */
export const pastePlainText: Command = (view: EditorView): boolean => {
  if (view.state.readOnly) return false
  armPlainTextPaste(view)
  return false
}

/** 编辑器扩展：DOM 腿挂 `Prec.high`，先于 `pasteHtml()` 那条 html→Markdown 腿。 */
export function plainTextPaste(): Extension {
  return Prec.high(EditorView.domEventHandlers({ paste: plainPasteHandler }))
}
