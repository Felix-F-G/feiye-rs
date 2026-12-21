/**
 * 大纲侧栏的数据层适配（M0-6 建，M1-64 改薄）。
 *
 * 解析本体已搬到 `@md-studio/host` 的 `buildOutlineData`（M1-64）：主进程
 * worker_threads 与渲染层 Web Worker 两条 worker 腿共用同一份引擎，这里的
 * `buildOutlineView` 只是同签名的薄壳。本文件保留渲染层的公开 API 与 UI 专属件：
 * `currentOutlineKey`（光标 → 当前标题）、`emptyOutlineView`（无激活标签的空壳）。
 *
 * 多标签安全的三条硬约束（key = `tabId:id`、跳转只用 `from`、不缓存文档状态）
 * 随引擎本体记在 `packages/host/src/outline.ts`，此处不再重复。
 */
import { buildOutlineData, outlineKeyOf, type OutlineData } from '@md-studio/host'

// 类型单源：引擎侧形状即渲染层形状；`OutlineView` 沿用 M0-6 的公开名。
export type { OutlineEmptyState, OutlineEntry } from '@md-studio/host'
export type OutlineView = OutlineData
export { outlineKeyOf }

/** 一份空视图（没有激活标签时用）。 */
export function emptyOutlineView(): OutlineView {
  return { tabId: '', roots: [], flat: [], empty: 'document-empty' }
}

/** 文本 → 大纲视图。薄壳：实现在 `@md-studio/host`（M1-64 双 worker 腿共用）。 */
export function buildOutlineView(tabId: string, markdown: string): OutlineView {
  return buildOutlineData(tabId, markdown)
}

/**
 * 光标所在的标题：文档顺序里**最后一个 `from <= cursor`** 的节点。
 *
 * 只用 offset 比较，不碰 `line`；光标在第一个标题之前返回 null（不高亮任何标题），
 * 在最后一个标题之后归属最后一个标题。
 */
export function currentOutlineKey(view: OutlineView | null, cursor: number): string | null {
  if (!view || !Number.isFinite(cursor)) return null
  let current: string | null = null
  for (const entry of view.flat) {
    if (entry.from > cursor) break
    current = entry.key
  }
  return current
}
