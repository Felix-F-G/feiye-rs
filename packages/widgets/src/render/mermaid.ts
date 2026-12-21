/**
 * Mermaid 图（DESIGN §1.5、§2.2；ADR-0005 修订）。
 *
 * 纯字符串输出：不碰 DOM、不 import mermaid。异步出图由 widget 实例调 `env.diagram`；
 * 本文件只做两件事：算 cache key、把「缓存命中」同步变成 SVG，未命中给骨架 + key。
 * 骨架高度由 `estimatedHeight()` 兜底（源码行高），不让滚动条抖（DESIGN §1.6）。
 */
import type { MdNode } from '@md-studio/markdown-core'
import { escapeHtml } from './escape'
import type { RenderView } from './types'

export const MERMAID_LANG = 'mermaid'

/**
 * 32 位 FNV-1a：换来短而稳定的 key/SVG id。
 * 不加密、不参与任何安全判断（安全边界是 `securityLevel:'strict'` + 净化）。
 */
export function hashKey(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36)
}

/** 围栏语言为 `mermaid`（大小写不敏感）的代码块才是图；其余代码块归 Core 的语言包。 */
export function isMermaidBlock(node: MdNode): boolean {
  return node.type === 'code' && (node.lang ?? '').trim().toLowerCase() === MERMAID_LANG
}

/**
 * 缓存 key = 主题 id + 代码哈希（DESIGN §1.5 第 3 条）。
 * themeId 必须在里面：切主题要重画，否则会复用旧配色 SVG（ADR-0005 修订第 4 条）。
 */
export function mermaidCacheKey(code: string, themeId: string): string {
  return `mermaid:${themeId}:${hashKey(code)}`
}

/**
 * SVG 元素 id：同一 key 恒等，导出可复现（M0-9 用同一份渲染器）。
 * 缓存命中时同一张图会共用 id —— SVG 里的 `<style>` 按 id 作用域，共用仍然生效。
 */
export function mermaidElementId(key: string): string {
  return `md-mermaid-${hashKey(key)}`
}

export function renderMermaid(node: MdNode, view: RenderView): string {
  const code = node.type === 'code' ? node.value : ''
  const key = mermaidCacheKey(code, view.env.theme.id)
  const cached = view.env.cache.get(key)
  const ready = cached != null && cached.length > 0
  const body = ready ? cached : '<span class="md-diagram__skeleton" aria-hidden="true"></span>'
  const state = ready ? 'ready' : 'loading'
  const busy = ready ? '' : ' aria-busy="true"'
  return `<div class="md-diagram" data-md-state="${state}" data-md-key="${escapeHtml(key)}"${busy}>${body}</div>`
}

/**
 * 错误态（DESIGN §1.7）：图标位 + 一行原因 + 折叠源码。
 * 原因来自适配器抛出的 Error（语法错/超时），源码永远保留——不吞内容。
 */
export function renderMermaidError(message: string, source: string): string {
  return [
    '<div class="md-diagram md-diagram--error" data-md-state="error" role="alert">',
    `<p class="md-diagram__error">${escapeHtml(message)}</p>`,
    `<pre class="md-widget__source">${escapeHtml(source)}</pre>`,
    '</div>',
  ].join('')
}
