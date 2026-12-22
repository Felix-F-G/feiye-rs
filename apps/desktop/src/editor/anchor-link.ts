/**
 * M1-208 文内锚点（`[文字](#slug)`）的渲染侧解析。
 *
 * slug 的唯一真相源是 `headingIds()`（markdown-core，github-slugger）——大纲面板的
 * `OutlineEntry.id` 就是它算出来的，所以这里**只查表**，绝不另写第二套 slug 规则：
 * 中文标题、重复标题的 `-1` / `-2` 后缀、空标题兜底 `section` 全由那一份引擎决定。
 *
 * 两层解析：
 * 1. 快路径查面板大纲 `outline.flat`（同 `tabId` 才可信）——绝大多数命中走这里，零解析；
 * 2. 兜底按当前文档文本现场算一次 `headingIds()`：worker 数据可能滞后一拍（切标签
 *    瞬间 `outline.tabId` 还是上一个标签），刚敲进去的标题也可能还没进快照。
 *    兜底必须回到 `headingIds` 而不是 `buildOutlineView`——`buildOutline` 按设计
 *    「空标题不进树」，`#section` 这类兜底 slug 在扁平表里根本查不到。
 * 跳转是一次性用户动作，这点解析成本可接受（不是每键路径）。
 *
 * R3-11 口径（ADR-0003 D2/D3 + ADR-0004）：Tauri 生产分支的快路径数据源是 **Rust
 * `host_outline_build`**（R3-2 接线；`App.tsx` 的 `readHostBridge()?.outline ?? null` 自动
 * 选中，Rust `OutlineData.flat` 与本文件消费的 `OutlineView.flat` 同形：`id`/`from` 由同一份
 * github-slugger 口径生成）；**本文件不改快路径语义**，兜底 `headingIds`/`parseDocument`
 * 按 ADR-0003 D2/D3 留 TS（编辑期/一次性渲染支撑面，不计入「生产 import」）；browser/e2e 腿
 * 的 `outline` 仍来自 worker + TS `buildOutlineData`（不删）。
 */
import { headingIds, parseDocument } from '@md-studio/markdown-core'
import type { OutlineView } from '@renderer/outline/outline-model'

/**
 * 链接原文 → slug。两个入口共用：预览里 ctrl+点击拿到的是 `#slug` 全形，菜单/命令面
 * 拿到的是判定层剥好的裸 slug，都从这里过一道，只解码一次（避免双重解码吃掉 `%25`）。
 *
 * 百分号解码与 Typora / GitHub 同语义：手写的 `[x](#%E4%B8%AD%E6%96%87)` 应命中中文
 * 标题。非法转义（含裸 `%`）原样使用，不抛——用户文档里什么都有，坏链接只该「没找到」。
 */
export function anchorSlugOf(value: string): string {
  const trimmed = value.trim()
  const raw = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/** 按当前文本现算：slug → 标题块首 offset（`headingIds` 的 `from` 键）。 */
function anchorFromText(text: string, anchor: string): number | null {
  const { ast } = parseDocument(text)
  for (const [from, id] of headingIds(ast)) {
    if (id === anchor) return from
  }
  return null
}

/**
 * slug → 目标标题的 offset（交给 `MarkdownEditorHandle.revealBlock` 只滚不改光标）。
 *
 * 返回 null = 这一节不存在 / 没有活动标签 / 空锚点——调用方负责上状态栏（零静默）。
 */
export function anchorTargetFrom(
  anchor: string,
  tabId: string | null,
  outline: OutlineView | null,
  text: string,
): number | null {
  if (anchor === '' || tabId === null) return null
  if (outline !== null && outline.tabId === tabId) {
    const hit = outline.flat.find((entry) => entry.id === anchor)
    if (hit) return hit.from
  }
  return anchorFromText(text, anchor)
}
