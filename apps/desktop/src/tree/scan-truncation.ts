/**
 * M1-194：工作区扫描「被截断」的判定与文案（纯函数，无 React、无 DOM）。
 *
 * 两个触顶来源在宿主侧的形状**不一样**，所以这里分开判：
 *
 * - 文件数顶：`scanWorkspace` 收满 `WORKSPACE_SCAN_MAX_ENTRIES` 个文件后就不再收，
 *   并置 `truncated=true`。浏览器适配器（Vite／e2e 腿）恒回 `truncated:false`，
 *   所以再按「实收文件数 ≥ 上限」兜一层——两条腿都判得出来。
 * - 深度顶：`scanWorkspace` 到 `WORKSPACE_SCAN_MAX_DEPTH` 层就不往下列，**不置任何
 *   标志**（见 `packages/host/src/workspace-scan.ts` 的子目录分支）。只能从树的形状
 *   反推：第 `上限 + 1` 层还出现目录节点，就说明它的 children 是被截掉的——那个位置
 *   的目录必然带空 children，真目录在那一层之下不会出现。这不是猜，是上限的确定性后果。
 *
 * 判定输入只有「当前扫描结果」，不碰任何一次性事件态：所以 rescan／切标签／重开工作区
 * 之后，只要结果仍触顶，提示就要重新出现（票面 ②）。
 */
import {
  WORKSPACE_SCAN_MAX_DEPTH,
  WORKSPACE_SCAN_MAX_ENTRIES,
  type WorkspaceEntry,
} from '@md-studio/host'

export interface ScanTruncation {
  /** 文件数顶：文件条目收满了上限。 */
  readonly files: boolean
  /** 深度顶：目录嵌套到了上限之下还有一层。 */
  readonly depth: boolean
  /** 给用户看的一句一条「少了什么」，两种触顶各一条、可同现。 */
  readonly lines: readonly string[]
}

/** 树里有多少个文件条目（目录不计）。 */
export function countFiles(entries: readonly WorkspaceEntry[]): number {
  let files = 0
  for (const entry of entries) {
    if (entry.kind === 'directory') files += countFiles(entry.children ?? [])
    else files += 1
  }
  return files
}

/** 目录节点最深的嵌套层数（根的直接子项算第 1 层）；没有目录返回 0。 */
export function deepestDirectoryLevel(
  entries: readonly WorkspaceEntry[],
  level = 1,
): number {
  let deepest = 0
  for (const entry of entries) {
    if (entry.kind !== 'directory') continue
    deepest = Math.max(deepest, level)
    deepest = Math.max(deepest, deepestDirectoryLevel(entry.children ?? [], level + 1))
  }
  return deepest
}

/**
 * 判定当前扫描结果是否被截断；不触顶返回 `null`（调用方据此不渲染提示）。
 *
 * 文案里的数字取自宿主的单源常量，不在这里手写。
 */
export function detectScanTruncation(
  entries: readonly WorkspaceEntry[],
  truncated: boolean,
): ScanTruncation | null {
  const files = truncated || countFiles(entries) >= WORKSPACE_SCAN_MAX_ENTRIES
  const depth = deepestDirectoryLevel(entries) >= WORKSPACE_SCAN_MAX_DEPTH + 1
  if (!files && !depth) return null

  const lines: string[] = []
  if (files) {
    lines.push(
      `文件太多：只收了前 ${WORKSPACE_SCAN_MAX_ENTRIES.toLocaleString('en-US')} 个 Markdown 文件，其余的没进树。`,
    )
  }
  if (depth) {
    lines.push(
      `文件夹嵌套超过 ${WORKSPACE_SCAN_MAX_DEPTH} 层：更深的目录没有展开，里面的文件没进树。`,
    )
  }
  return { files, depth, lines }
}
