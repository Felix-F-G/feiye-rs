/**
 * M1-184 A8：text/html 粘贴转换接线（editor-core）。
 *
 * - 硬约束①（ADR-0024）：turndown 不得进首屏 chunk——markdown-core/html-to-markdown
 *   走动态 import，加载失败 converter 置 null，粘贴放行默认腿。
 * - 只接管 text/html 腿（票面验收②）：无 clipboardData / 带 image/* 文件 /
 *   html 为空或纯空白 / converter 未就绪 / 转换抛异常 / 输出空白串——
 *   一律 return false，CM6 内建 paste 腿照常跑，不吞内容（硬约束⑥）。
 * - 防序（M1-82）：剪贴板带 image/* 文件时让位图片腿。本 handler 与 Host 的
 *   handlePaste（MarkdownEditor.tsx，注册于 extensionsOf 的 domEventHandlers 块）
 *   谁先注册都安全：Host 文字类一律放行 return false，图片腿自行接管 return true。
 * - preventDefault 只在真接管时调：return false 的分支不碰事件默认行为。
 */
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isPlainTextPastePending } from './paste-plain'

type Converter = (html: string) => string

let converter: Converter | null = null
let loadPromise: Promise<boolean> | null = null

/**
 * 预热转换器；resolve true＝就绪。永不 reject（硬约束①：缺件不炸粘贴，
 * 失败置 null 由 handler 放行默认腿）。
 */
export function preloadHtmlToMarkdown(): Promise<boolean> {
  loadPromise ??= import('@md-studio/markdown-core/html-to-markdown').then(
    (m) => {
      converter = m.htmlToMarkdown
      return true
    },
    () => {
      converter = null
      return false
    },
  )
  return loadPromise
}

/** CM6 DOMHandler 同款签名；直接喂给 domEventHandlers 的 paste 槽。 */
export function htmlPasteHandler(event: ClipboardEvent, view: EditorView): boolean {
  // m1-288：plain 语义在置（Ctrl-Shift-V 的一次性开关）时必须让路——绝不许先转 Markdown
  // 再被 plain 腿覆盖；真正的插入在 paste-plain.ts 的 DOM 腿里只发生一次。
  if (isPlainTextPastePending(view)) return false
  const data = event.clipboardData
  if (!data) return false
  const files = data.files ? Array.from(data.files) : []
  // 防序：带图片文件让位 M1-82 图片腿（与两 handler 注册顺序无关）。
  if (files.some((f) => f.type.startsWith('image/'))) return false
  const html = data.getData('text/html')
  if (html.trim() === '') return false
  if (!converter) return false
  let md: string
  try {
    md = converter(html)
  } catch {
    return false // 硬约束⑥：异常回退
  }
  if (md.trim() === '') return false // 硬约束⑥：空串回退
  event.preventDefault()
  view.dispatch(view.state.replaceSelection(md))
  return true
}

export function pasteHtml(): Extension {
  // 首屏预热；preload 内部已兜底，永不 reject，void 丢弃即可。
  void preloadHtmlToMarkdown()
  return EditorView.domEventHandlers({ paste: htmlPasteHandler })
}
