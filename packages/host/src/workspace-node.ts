/**
 * 文件树写操作的 fs 执行器（M1-189，ADR-0025 裁决③④）。
 *
 * 规则在 `workspace-mutation.ts`（纯函数），这里只做三件事：**闸门、系统调用、错误归一**。
 * 三条贯穿全文件的纪律：
 *
 * 1. **根未登记一律拒**：`root === null` 直接回 `outside-root`，此时连路径都不解析——
 *    通道能写什么，完全由主进程登记的根决定，不由渲染层传什么决定。
 * 2. **先标自写、再碰盘**：`beforeWrite` 在系统调用**之前**拿到最终路径（含撞名定完序号的
 *    名字），主进程靠它调 `markSelfWrite`，否则自己的写会触发自己的监听事件、把 UI 刷乱。
 *    `rename` 要标两条（源不在原位了、目标凭空出现）。
 * 3. **不许碰根自己**：`trash`／`rename`／`deleteHard` 对根自身回 `outside-root`，
 *    删根不是「在根内删一个条目」。
 *
 * 目标平台只有 Windows：路径一律 `toLongPath` 兜底超长路径；trash 走注入的
 * `shell.trashItem`（容器没有回收站，单测注入假件）。
 */
import {
  mkdir as mkdirReal,
  readdir,
  rename as renameReal,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises'

import type { WorkspaceCreateInput, WorkspaceMutationResult } from './contracts'
import {
  hasEntryName,
  isWithinRoot,
  isWorkspaceRoot,
  uniqueEntryName,
  validateEntryName,
  type PathCompareOptions,
} from './workspace-mutation'
import { joinPath } from './workspace-scan'
import { dirName, toFileKey, toLongPath } from './windows-path'

/**
 * 根内判定的比较口径（m1-296）：Win32 路径大小写不敏感（现网行为），其余平台按字面比较。
 * 纯函数 `workspace-mutation.ts` 不读 `process`，平台只在这里注入一次。
 */
const ROOT_COMPARE: PathCompareOptions = { caseFold: process.platform === 'win32' }

/** `shell.trashItem` 的形状：成功即移到回收站，失败抛错。 */
export type TrashItem = (path: string) => Promise<void>

export interface WorkspaceOpsDeps {
  /** 移到回收站。主进程传 `shell.trashItem`；单测注入假件。 */
  readonly trashItem: TrashItem
  /** 系统调用前的自写标记（主进程传 `markSelfWrite`）。 */
  readonly beforeWrite?: (path: string) => void
}

/** 写操作面：六个方法，`root` 一律是主进程登记的当前工作区根（未登记传 `null`）。 */
export interface WorkspaceOps {
  createFile(root: string | null, input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  createFolder(root: string | null, input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  rename(root: string | null, path: string, name: string): Promise<WorkspaceMutationResult>
  trash(root: string | null, path: string): Promise<WorkspaceMutationResult>
  deleteHard(root: string | null, path: string): Promise<WorkspaceMutationResult>
}

function errorCode(error: unknown): string | undefined {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** 系统错误归一：不存在／已存在是两个能判定的局面，其余进 `failed` 带原因。 */
function toFailure(error: unknown): WorkspaceMutationResult {
  const code = errorCode(error)
  if (code === 'ENOENT') return { kind: 'not-found' }
  if (code === 'EEXIST') return { kind: 'conflict' }
  return { kind: 'failed', reason: errorText(error) }
}

type ListResult =
  | { readonly ok: true; readonly names: readonly string[] }
  | { readonly ok: false; readonly result: WorkspaceMutationResult }

async function listNames(directory: string): Promise<ListResult> {
  try {
    const entries = await readdir(toLongPath(directory), { withFileTypes: true })
    return { ok: true, names: entries.map((entry) => entry.name) }
  } catch (error) {
    const code = errorCode(error)
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, result: { kind: 'not-found' } }
    }
    return { ok: false, result: toFailure(error) }
  }
}

export function createWorkspaceOps(deps: WorkspaceOpsDeps): WorkspaceOps {
  async function createEntry(
    root: string | null,
    input: WorkspaceCreateInput,
    kind: 'file' | 'directory',
  ): Promise<WorkspaceMutationResult> {
    if (!root) return { kind: 'outside-root' }
    const invalid = validateEntryName(input.name)
    if (invalid !== null) return { kind: 'invalid-name', reason: invalid }
    if (!isWithinRoot(root, input.dir, ROOT_COMPARE)) return { kind: 'outside-root' }

    const listed = await listNames(input.dir)
    if (!listed.ok) return listed.result

    let name = input.name
    if (input.unique === true) {
      name = uniqueEntryName(name, listed.names)
    } else if (hasEntryName(listed.names, name)) {
      return { kind: 'conflict' }
    }

    const path = joinPath(input.dir, name)
    // 名字已过校验（不含分隔符），仍再判一次根内——闸门宁可重复也不漏
    if (!isWithinRoot(root, path, ROOT_COMPARE)) return { kind: 'outside-root' }

    deps.beforeWrite?.(path)
    try {
      if (kind === 'file') {
        // `wx`：独占创建，撞名（并发下目录列表已过期）走 EEXIST 而不是覆盖
        await writeFile(toLongPath(path), '', { flag: 'wx' })
      } else {
        await mkdirReal(toLongPath(path))
      }
    } catch (error) {
      return toFailure(error)
    }
    return { kind: 'ok', path }
  }

  async function renameEntry(
    root: string | null,
    path: string,
    name: string,
  ): Promise<WorkspaceMutationResult> {
    if (!root) return { kind: 'outside-root' }
    const invalid = validateEntryName(name)
    if (invalid !== null) return { kind: 'invalid-name', reason: invalid }
    if (!isWithinRoot(root, path, ROOT_COMPARE) || isWorkspaceRoot(root, path, ROOT_COMPARE)) {
      return { kind: 'outside-root' }
    }

    const target = joinPath(dirName(path), name)
    if (!isWithinRoot(root, target, ROOT_COMPARE)) return { kind: 'outside-root' }

    // 源必须存在：不存在时改名是无意义请求，回 not-found 而不是让系统调用报错
    try {
      await stat(toLongPath(path))
    } catch (error) {
      return toFailure(error)
    }

    // 纯大小写改名（a.md → A.md）在大小写不敏感的盘上是同一个文件，不算撞名
    if (toFileKey(target) !== toFileKey(path)) {
      const listed = await listNames(dirName(path))
      if (!listed.ok) return listed.result
      if (hasEntryName(listed.names, name)) return { kind: 'conflict' }
    }

    deps.beforeWrite?.(path)
    deps.beforeWrite?.(target)
    try {
      await renameReal(toLongPath(path), toLongPath(target))
    } catch (error) {
      return toFailure(error)
    }
    return { kind: 'ok', path: target }
  }

  async function trashEntry(root: string | null, path: string): Promise<WorkspaceMutationResult> {
    if (!root) return { kind: 'outside-root' }
    if (!isWithinRoot(root, path, ROOT_COMPARE) || isWorkspaceRoot(root, path, ROOT_COMPARE)) {
      return { kind: 'outside-root' }
    }
    try {
      await stat(toLongPath(path))
    } catch (error) {
      return toFailure(error)
    }

    deps.beforeWrite?.(path)
    try {
      await deps.trashItem(toLongPath(path))
    } catch (error) {
      // 回收站不可用是**可恢复**的局面（191 会在这里弹二次确认走硬删），
      // 所以单独一个 kind，不并进 failed
      return { kind: 'trash-failed', reason: errorText(error) }
    }
    return { kind: 'ok', path }
  }

  async function deleteHardEntry(
    root: string | null,
    path: string,
  ): Promise<WorkspaceMutationResult> {
    if (!root) return { kind: 'outside-root' }
    if (!isWithinRoot(root, path, ROOT_COMPARE) || isWorkspaceRoot(root, path, ROOT_COMPARE)) {
      return { kind: 'outside-root' }
    }
    try {
      await stat(toLongPath(path))
    } catch (error) {
      return toFailure(error)
    }

    deps.beforeWrite?.(path)
    try {
      // 不加 force：路径刚 stat 过，ENOENT 说明状态变了，应当如实报 not-found
      await rm(toLongPath(path), { recursive: true })
    } catch (error) {
      return toFailure(error)
    }
    return { kind: 'ok', path }
  }

  return {
    createFile: (root, input) => createEntry(root, input, 'file'),
    createFolder: (root, input) => createEntry(root, input, 'directory'),
    rename: renameEntry,
    trash: trashEntry,
    deleteHard: deleteHardEntry,
  }
}
