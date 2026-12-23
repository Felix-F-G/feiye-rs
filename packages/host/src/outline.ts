/**
 * 大纲引擎（M1-64）：`text → 大纲数据` 的唯一实现，宿主包单源。
 *
 * 原 `apps/desktop/src/renderer/src/outline/outline-model.ts` 的解析本体搬到这里：
 * 两条 worker 腿（主进程 worker_threads / 渲染层 Web Worker）必须共用同一份引擎
 * （depcruise `main-no-renderer-src` 禁 main → renderer import），放在 host 主入口
 * 两条腿都能 import（主入口无 Node 依赖，`scanTexts` 先例）。
 *
 * 三条硬约束（M0-6 票钉死，随代码走）：
 * 1. **key 必须是 `tabId + ':' + id`**：`headingIds` 只保证单文档内唯一，两个标签
 *    各有一个 `# A` 时 id 都是 `a`，只用 id 会让侧栏高亮/展开态串标签；
 * 2. **跳转与高亮只用 `from`**：`line` 只用于显示；按行反算 offset 在 CRLF 与
 *    混合换行下必错位；
 * 3. **不缓存、不持有文档状态**：文本一变就整棵重建，调用方按 `tabId` 丢弃过期结果。
 *
 * 输入文本必须是 CM6 里的那份（换行已归一成 LF）——`from` 是相对同一份文本的
 * UTF-16 offset，喂错版本的文本就会跳偏。
 *
 * **M4 定位（R4-6，2026-12-23，仅注释不改逻辑）**：本模块是 **browser/e2e 腿（`outline.worker.ts`）
 * + `outline-async` 同步兜底的"TS `buildOutlineData` 支撑**；Tauri 真壳生产分支的 outline 已走
 * Rust `host_outline_build`（R3-2 `0a244aa`，`apps/desktop/src-tauri/src/commands.rs` 的 `outline_data`
 * 与旧 `buildOutlineData` 逐字段同形、oracle 34 例对拍）；browser/e2e 腿保留 TS（ADR-0003 D13 2a），
 * 不删（R4-6；裁剪/删除另票）。
 */
import { buildOutline, parseDocument, type OutlineNode } from '@md-studio/markdown-core'

/**
 * 空态词表。`loading` 只由渲染层调度器（M1-64 outline-async）在 worker 结果落定前
 * 产出；`buildOutlineData` 本体不产出它。
 */
export type OutlineEmptyState = 'document-empty' | 'no-headings' | 'ready' | 'loading'

export interface OutlineEntry {
  /** `tabId:id` —— React key、高亮比较、DOM data 属性都用它。 */
  readonly key: string
  /** 文档内唯一的 GitHub 锚点（与导出 `<h* id>` 同源）。 */
  readonly id: string
  readonly level: number
  readonly text: string
  /** 标题起点，跳转只喂这个给 `goToBlock`。 */
  readonly from: number
  readonly to: number
  /** 树深（0 起），缩进用。 */
  readonly depth: number
  readonly children: readonly OutlineEntry[]
}

/** 大纲数据（原渲染层 `OutlineView` 的宿主侧单源形状；跨 IPC / worker 传的就是它）。 */
export interface OutlineData {
  readonly tabId: string
  readonly roots: readonly OutlineEntry[]
  /** 文档顺序的扁平表：找「当前标题」只遍历这一个。 */
  readonly flat: readonly OutlineEntry[]
  readonly empty: OutlineEmptyState
}

export function outlineKeyOf(tabId: string, id: string): string {
  return `${tabId}:${id}`
}

function toEntry(tabId: string, node: OutlineNode, depth: number, flat: OutlineEntry[]): OutlineEntry {
  const entry: OutlineEntry = {
    key: outlineKeyOf(tabId, node.id),
    id: node.id,
    level: node.level,
    text: node.text,
    from: node.from,
    to: node.to,
    depth,
    // 先占位再回填：`flat` 的文档顺序要求父节点先入表（DFS 前序 = 文档顺序）
    children: [],
  }
  flat.push(entry)
  const children = node.children.map((child) => toEntry(tabId, child, depth + 1, flat))
  return { ...entry, children }
}

/**
 * 文本 → 大纲数据。空文本直接给 `document-empty`（不解析）；有内容没标题给
 * `no-headings`（调用方据此显示提示，而不是渲染一棵空树）。
 */
export function buildOutlineData(tabId: string, markdown: string): OutlineData {
  if (markdown.trim() === '') {
    return { tabId, roots: [], flat: [], empty: 'document-empty' }
  }

  const ast = parseDocument(markdown).ast
  const flat: OutlineEntry[] = []
  const roots = buildOutline(ast).map((node) => toEntry(tabId, node, 0, flat))
  return { tabId, roots, flat, empty: flat.length === 0 ? 'no-headings' : 'ready' }
}
