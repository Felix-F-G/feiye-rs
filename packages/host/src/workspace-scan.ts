/**
 * 工作区目录扫描（M0-7）。
 *
 * 硬约束：**只读元数据，不读内容**。列目录一律 `readdir(withFileTypes)`，
 * 不 `stat`、不 `open`、不 `readFile`——OneDrive 占位文件一旦被读内容就会触发
 * 云端下载（慢、离线直接失败），目录扫描绝不能碰。点开标签时才按需读文本。
 *
 * 目标平台只有 Windows 11：不写 POSIX 分支；每次 fs 调用都套 `toLongPath`
 * 兜底超长路径，符号链接/目录联接直接跳过（避免成环）。
 */
import { readdir as readdirReal } from 'node:fs/promises'
import type { WorkspaceEntry, WorkspaceScan } from './contracts'
import { HostFileError } from './errors'
import { toLongPath } from './windows-path'
import { WORKSPACE_SCAN_MAX_DEPTH, WORKSPACE_SCAN_MAX_ENTRIES } from './workspace-limits'

/** 不参与扫描的目录：依赖、版本库、构建产物、工具缓存。 */
export const IGNORED_DIRECTORIES: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.pnpm-store',
  'release',
  'target',
  '.idea',
  '.vscode',
])

/** 文件树只收这两种；`.mdx`/`.txt` 留给「打开文件」对话框，不进树。 */
const MARKDOWN_EXTENSIONS = ['.md', '.markdown'] as const

export function isMarkdownFile(name: string): boolean {
  const lower = name.toLowerCase()
  return MARKDOWN_EXTENSIONS.some((extension) => lower.endsWith(extension))
}

/**
 * `readdir(withFileTypes)` 返回项的最小形状。用结构类型而不是 `Dirent`：
 * 单测可以注入假条目（造符号链接、造读不了的目录），而真实 `Dirent` 天然满足。
 */
export interface DirentLike {
  readonly name: string
  isDirectory(): boolean
  isFile(): boolean
  isSymbolicLink(): boolean
}

export type ReadDirectory = (
  path: string,
  options: { withFileTypes: true },
) => Promise<readonly DirentLike[]>

export interface ScanWorkspaceOptions {
  /** 文件条目上限，缺省 `WORKSPACE_SCAN_MAX_ENTRIES`；超了截断并置 `truncated`。 */
  readonly maxEntries?: number
  /** 目录深度上限，缺省 `WORKSPACE_SCAN_MAX_DEPTH`。 */
  readonly maxDepth?: number
  /** 注入点：单测用它断言「只 readdir、不读内容」。 */
  readonly readdir?: ReadDirectory
}

interface Budget {
  files: number
  truncated: boolean
}

function compareEntries(a: WorkspaceEntry, b: WorkspaceEntry): number {
  if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
  return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
}

/**
 * 扫描工作区，返回目录树（目录节点带 `children`，文件节点不带）。
 *
 * 单个子目录读不了（权限、离线）只跳过它的子项，节点保留——不能让一棵
 * 坏分支把整个工作区变成错误页。根目录读不了才抛错。
 */
export async function scanWorkspace(
  root: string,
  options: ScanWorkspaceOptions = {},
): Promise<WorkspaceScan> {
  const readdir: ReadDirectory = options.readdir ?? readdirReal
  const maxEntries = options.maxEntries ?? WORKSPACE_SCAN_MAX_ENTRIES
  const maxDepth = options.maxDepth ?? WORKSPACE_SCAN_MAX_DEPTH
  const budget: Budget = { files: 0, truncated: false }

  const entries = await listDirectory(root, 0)
  return { root, entries, truncated: budget.truncated }

  async function listDirectory(directory: string, depth: number): Promise<WorkspaceEntry[]> {
    let dirents: readonly DirentLike[]
    try {
      dirents = await readdir(toLongPath(directory), { withFileTypes: true })
    } catch (error) {
      if (depth === 0) {
        throw new HostFileError(
          'access-denied',
          root,
          `无法读取文件夹：${root}`,
          error instanceof Error ? error : undefined,
        )
      }
      // 子目录读不了：保留空节点，父层照常返回
      return []
    }

    const entries: WorkspaceEntry[] = []
    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) continue

      if (dirent.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(dirent.name.toLowerCase())) continue
        const children = depth + 1 <= maxDepth ? await listDirectory(joinPath(directory, dirent.name), depth + 1) : []
        entries.push({
          name: dirent.name,
          path: joinPath(directory, dirent.name),
          kind: 'directory',
          children,
        })
        continue
      }

      if (!dirent.isFile() || !isMarkdownFile(dirent.name)) continue
      if (budget.files >= maxEntries) {
        budget.truncated = true
        continue
      }
      budget.files += 1
      entries.push({
        name: dirent.name,
        path: joinPath(directory, dirent.name),
        kind: 'file',
      })
    }

    return entries.sort(compareEntries)
  }
}

/**
 * 拼树节点路径。目标平台是 Windows，正常情况下走反斜杠；容器里的单测用 POSIX
 * 临时目录，所以按父目录已用的分隔符跟着走（`C:\x` / `\\server\share` 都用反斜杠）。
 * 单源导出：search-node（M1-5）同语义复用，不再各写一份（双轴 smell 消除）。
 */
export function joinPath(directory: string, name: string): string {
  const separator = directory.includes('\\') ? '\\' : '/'
  return directory.endsWith('\\') || directory.endsWith('/')
    ? `${directory}${name}`
    : `${directory}${separator}${name}`
}
