/**
 * 文件树的路径与行算术（M1-190，ADR-0025 裁决⑥）。
 *
 * 全是纯函数：不碰 DOM、不碰 IPC、不碰 `services.*`。两条用途——
 * 1. App 的编排（改名后把打开标签的 `pathHint` 跟着改、rescan 后定点展开、焦点归还）；
 * 2. `FileTree` 的键盘导航（可见行序列、父/子跳转）。
 *
 * 路径口径：树里的 `path` 是 main 扫盘给的绝对路径（盘符 + 反斜杠），虚拟工作区腿是
 * `/` 分隔的相对串。这里统一按「分隔符折叠成 `\`、大小写折叠」比较（Win32 语义），
 * 但**返回给调用方的仍是原串**——`pathHint` 与 `data-path` 都按原样落地，不做改写。
 */

import type { WorkspaceEntry } from '@md-studio/host'

/** 比较键：分隔符统一成 `\`、大小写折叠。不做长路径前缀还原（树里的 path 不带 `\\?\`）。 */
export function treePathKey(path: string): string {
  return path.replace(/\//g, '\\').toLowerCase()
}

/** 去掉尾分隔符的比较键（`C:\a\` 与 `C:\a` 同一条）。 */
function trimmedKey(path: string): string {
  const key = treePathKey(path)
  return key.length > 1 ? key.replace(/\\+$/, '') : key
}

/** 同一个条目。 */
export function samePath(left: string, right: string): boolean {
  return trimmedKey(left) === trimmedKey(right)
}

/**
 * `value` 是否落在 `target` 上。
 *
 * 文件只认同一路径；目录认自身与后代，后代按**分隔符边界**判——`C:\docs2` 不是
 * `C:\docs` 的后代（前缀比较不加分隔符就会在这里出错）。
 */
export function isUnderPath(value: string, target: string, kind: 'file' | 'directory'): boolean {
  const targetKey = trimmedKey(target)
  const valueKey = trimmedKey(value)
  if (valueKey === targetKey) return true
  if (kind === 'file') return false
  return valueKey.startsWith(`${targetKey}\\`)
}

/**
 * 改名后的新路径；不命中返回 null。
 *
 * 文件只命中原路径；目录按前缀替换，剩余段原样拼回（保留原名自己的分隔符风格——
 * Electron 腿是 `\`，虚拟腿是 `/`）。分隔符风格由 `to` 决定，所以尾巴从 `value`
 * 的原串上切，不用比较键拼。
 */
export function followRename(
  value: string,
  from: string,
  to: string,
  kind: 'file' | 'directory',
): string | null {
  if (!isUnderPath(value, from, kind)) return null
  if (samePath(value, from)) return to
  // 目录命中：尾巴以分隔符开头（`isUnderPath` 的边界判据已保证），直接拼
  return `${to}${value.slice(from.length)}`
}

/** 可见行（按展开集合过滤），顺序＝渲染顺序。空目录自己的占位行不算行。 */
export function visibleRows(
  entries: readonly WorkspaceEntry[],
  expanded: ReadonlySet<string>,
): WorkspaceEntry[] {
  const rows: WorkspaceEntry[] = []
  const walk = (list: readonly WorkspaceEntry[]): void => {
    for (const entry of list) {
      rows.push(entry)
      if (entry.kind === 'directory' && expanded.has(entry.path) && entry.children) {
        walk(entry.children)
      }
    }
  }
  walk(entries)
  return rows
}

/** 目标行的祖先目录链（根在前，不含目标自身）；找不到返回 null。 */
export function ancestorsOf(
  entries: readonly WorkspaceEntry[],
  target: string,
): string[] | null {
  const walk = (list: readonly WorkspaceEntry[], trail: string[]): string[] | null => {
    for (const entry of list) {
      if (samePath(entry.path, target)) return trail
      if (entry.kind === 'directory' && entry.children) {
        const found = walk(entry.children, [...trail, entry.path])
        if (found !== null) return found
      }
    }
    return null
  }
  return walk(entries, [])
}

/**
 * 回退落点：可见行里与 `target` 共享前缀最长的那一行（§6 只允许在「定点展开后仍
 * 不可见」时用）。一段都不共享返回 null。
 */
export function nearestVisiblePath(
  rows: readonly WorkspaceEntry[],
  target: string,
): string | null {
  const targetSegments = trimmedKey(target).split('\\')
  let best: string | null = null
  let bestDepth = 0
  for (const row of rows) {
    const segments = trimmedKey(row.path).split('\\')
    let depth = 0
    while (
      depth < segments.length &&
      depth < targetSegments.length &&
      segments[depth] === targetSegments[depth]
    ) {
      depth += 1
    }
    if (depth > bestDepth) {
      best = row.path
      bestDepth = depth
    }
  }
  return best
}

/** 就地输入的初值与选区：文件只选主名（去 `.md`／`.markdown`），目录全选。 */
export function initialSelection(
  name: string,
  kind: 'file' | 'directory',
): { readonly value: string; readonly start: number; readonly end: number } {
  if (kind === 'directory') return { value: name, start: 0, end: name.length }
  const stem = /^(.*)\.(?:md|markdown)$/i.exec(name)
  const end = stem === null ? name.length : stem[1].length
  return { value: name, start: 0, end }
}

/**
 * 树里定位一个条目（含未展开目录的后代）：rescan 锚定与焦点归还都用它。
 * `kind` 命中不了就返回 null——调用方据此判「锚不可见」。
 */
export function findEntry(
  entries: readonly WorkspaceEntry[],
  target: string,
): WorkspaceEntry | null {
  for (const entry of entries) {
    if (samePath(entry.path, target)) return entry
    if (entry.kind === 'directory' && entry.children) {
      const found = findEntry(entry.children, target)
      if (found !== null) return found
    }
  }
  return null
}
