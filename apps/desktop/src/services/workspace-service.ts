import type {
  OpenFile,
  WorkspaceCreateInput,
  WorkspaceEntry,
  WorkspaceMutationResult,
  WorkspaceScan,
} from '@md-studio/host'
import type { HostApi } from '../shared/api'
import { readHostBridge } from './electron-file-service'

/**
 * 工作区服务（M0-7，M1-190 扩写通道）：选文件夹、只读目录树、按需读文本、树上的写操作。
 *
 * 三条硬约束在这里也成立：
 * - `scan` 只读元数据（`readdir` / `values()`），**绝不**读文件内容；
 * - `readFile` 只在用户点开标签时调（OneDrive 占位文件读内容会触发下载）；
 * - 写通道的根**由 main 侧持有**（Electron 腿 `setRoot` 推过去），渲染层不在每条
 *   mutation 里传根——「在根内写」不能退化成「渲染层说哪就是哪」。
 *
 * 渲染层只拿到这个接口，不 import Electron / node:*（ADR-0006）。
 */
export interface WorkspaceService {
  /**
   * 当前运行时能不能扫树**且**能变更（M1-190 §5 谓词：不新增第二个布尔）。
   * 只读能扫不能写的运行时按 `false` 处理，免得上层给出点了就失败的新建按钮。
   */
  readonly available: boolean
  /** 弹选择器；取消返回 null。`defaultDir` 同 `FileService.openFile`：只 Electron 腿用。 */
  choose(defaultDir?: string): Promise<string | null>
  scan(root: string): Promise<WorkspaceScan>
  /** 读一个文档；读不了抛错（调用方显示中文提示）。 */
  readFile(path: string): Promise<OpenFile>
  /**
   * 登记／清空写通道的根。Electron 腿转发 IPC（main 侧 `currentRoot` 是唯一真相）；
   * 浏览器腿没有跨进程根，空实现。
   */
  setRoot(root: string | null): void
  /**
   * 树上的五条写通道（M1-189 形状，M1-190 接线）。语义与 main 一致：入参非法、
   * 根外、撞名都给 `WorkspaceMutationResult`，**不抛异常**——UI 按 `kind` 分支。
   */
  createFile(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  createFolder(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  rename(path: string, name: string): Promise<WorkspaceMutationResult>
  trash(path: string): Promise<WorkspaceMutationResult>
  deleteHard(path: string): Promise<WorkspaceMutationResult>
}

/** File System Access 目录句柄的最小结构（lib.dom 还没有 values 的稳定类型）。 */
export interface DirectoryHandleLike {
  readonly name: string
  readonly kind?: 'file' | 'directory'
  values(): AsyncIterable<DirectoryHandleLike>
}

export interface WorkspaceFileHandleLike {
  readonly name: string
  getFile(): Promise<{ text(): Promise<string> }>
}

export function isDirectoryHandle(value: unknown): value is DirectoryHandleLike {
  const kind = (value as { kind?: unknown } | null)?.kind
  return kind === 'directory'
}

export function createElectronWorkspaceService(
  bridge: HostApi | undefined = readHostBridge(),
): WorkspaceService | null {
  const workspace = bridge?.workspace
  if (!workspace) return null
  return {
    available: true,
    choose: (defaultDir?: string): Promise<string | null> => workspace.choose(defaultDir),
    scan: (root: string): Promise<WorkspaceScan> => workspace.scan(root),
    async readFile(path: string): Promise<OpenFile> {
      const file = await workspace.readText(path)
      // mtimeMs 一并透传（M1-7）：作为该文档的磁盘基线，保存时交给比对链路。
      return { name: file.name, pathHint: file.path, text: file.text, mtimeMs: file.mtimeMs }
    },
    // 写通道（M1-190）：根只在 main 侧登记，这里不做第二份真相。
    setRoot: (root: string | null): void => workspace.setRoot(root),
    createFile: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      workspace.createFile(input),
    createFolder: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      workspace.createFolder(input),
    rename: (path: string, name: string): Promise<WorkspaceMutationResult> =>
      workspace.rename(path, name),
    trash: (path: string): Promise<WorkspaceMutationResult> => workspace.trash(path),
    deleteHard: (path: string): Promise<WorkspaceMutationResult> => workspace.deleteHard(path),
  }
}

const IGNORED = new Set([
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
  'release',
  'target',
  '.idea',
  '.vscode',
])

const MARKDOWN = /\.(?:md|markdown)$/i

export interface BrowserWorkspaceDeps {
  /** 注入 `window.showDirectoryPicker`；测试给假实现。 */
  readonly pickDirectory?: () => Promise<DirectoryHandleLike>
  /**
   * 虚拟工作区表（M1-5 测试注入面）：有表时 scan 出合成树、readFile 先查表——
   * e2e 注入的文件必须「进文件树、可点开」（QA 冻结桥语义）。null 表时两路都
   * 回真实实现（真实浏览器里没有这张表）。
   */
  readonly virtual?: import('./virtual-workspace').VirtualWorkspaceStore
}

type PickerWindow = { showDirectoryPicker?: () => Promise<DirectoryHandleLike> }

function detectDirectoryPicker(): BrowserWorkspaceDeps['pickDirectory'] {
  if (typeof window === 'undefined') return undefined
  const picker = (window as unknown as PickerWindow).showDirectoryPicker
  return picker ? () => picker.call(window) : undefined
}

function isAbort(error: unknown): boolean {
  return (error as { name?: unknown } | null)?.name === 'AbortError'
}

/**
 * 浏览器预览包的实现：`showDirectoryPicker` 拿到目录句柄后，扫树只走
 * `values()`（元数据），文件内容留着 `getFile()` 到点开时再读。
 */
export function createBrowserWorkspaceService(
  deps: BrowserWorkspaceDeps = {},
): WorkspaceService {
  const pick = deps.pickDirectory ?? detectDirectoryPicker()
  const virtual = deps.virtual ?? null
  /** root 标识 → 目录句柄。 */
  const roots = new Map<string, DirectoryHandleLike>()
  /** `${root}\u0000${伪路径}` → 文件句柄；按 root 分区，切工作区不互相清空。 */
  const files = new Map<string, WorkspaceFileHandleLike>()

  async function listDirectory(
    root: string,
    directory: DirectoryHandleLike,
    prefix: string,
    depth: number,
  ): Promise<WorkspaceEntry[]> {
    const entries: WorkspaceEntry[] = []
    if (depth > 12) return entries

    for await (const child of directory.values()) {
      const name = child.name
      const path = prefix === '' ? name : `${prefix}/${name}`

      if (isDirectoryHandle(child)) {
        if (IGNORED.has(name.toLowerCase())) continue
        const children = await listDirectory(root, child, path, depth + 1)
        entries.push({ name, path, kind: 'directory', children })
        continue
      }

      if (!MARKDOWN.test(name)) continue
      const handle = child as unknown as WorkspaceFileHandleLike
      if (typeof handle.getFile !== 'function') continue
      files.set(`${root}\u0000${path}`, handle)
      entries.push({ name, path, kind: 'file' })
    }

    return entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1
      return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
    })
  }

  /**
   * 浏览器腿的写通道：只有虚拟表在场且可变更时才真能写。真实浏览器里虽然拿到了
   * `showDirectoryPicker` 的句柄，但 190 不做 File System Access 写盘（票面 §7
   * 不做面），所以如实回 `failed` 让状态栏说明，而不是假装成功。
   */
  const mutate = (
    run: (store: import('./virtual-workspace').VirtualWorkspaceStore) => Promise<WorkspaceMutationResult>,
  ): Promise<WorkspaceMutationResult> => {
    if (virtual && virtual.canMutate()) return run(virtual)
    return Promise.resolve({ kind: 'failed', reason: '浏览器预览包不能改动磁盘文件夹' })
  }

  return {
    get available(): boolean {
      // M1-190 §5：可扫树且可变更。有 picker 或有虚拟表，两者都算「能开文件夹」；
      // 虚拟表在场时即使没有 picker，树也扫得出、也改得动（e2e 全靠这条腿）。
      return Boolean(pick) || (virtual?.getFiles() ?? null) !== null
    },

    async choose(): Promise<string | null> {
      if (!pick) return null
      let handle: DirectoryHandleLike
      try {
        handle = await pick()
      } catch (error) {
        if (isAbort(error)) return null
        throw error
      }
      // 同名目录可以选两次：加序号保证 root 标识唯一
      const base = handle.name || 'workspace'
      let root = base
      for (let index = 2; roots.has(root); index += 1) root = `${base} (${index})`
      roots.set(root, handle)
      return root
    },

    async scan(root: string): Promise<WorkspaceScan> {
      // M1-5：虚拟表生效时 scan 出合成树——e2e 注入的文件必须「进文件树」。
      // 表存在但 files 为 null 时不接管：真实浏览器里没有这张表。
      if (virtual && virtual.getFiles() !== null) {
        return { root, entries: virtual.buildEntries(), truncated: false }
      }
      const handle = roots.get(root)
      if (!handle) return { root, entries: [], truncated: false }
      const entries = await listDirectory(root, handle, '', 0)
      return { root, entries, truncated: false }
    },

    async readFile(path: string): Promise<OpenFile> {
      // M1-5：虚拟表命中优先（e2e 注入的文件不落盘）；未命中回落真实实现。
      const fromVirtual = virtual?.read(path) ?? null
      if (fromVirtual) return fromVirtual
      // 多个工作区可能有同名的相对路径：最近选择的 root 优先。
      const handle = [...roots.keys()]
        .reverse()
        .map((root) => files.get(`${root}\u0000${path}`))
        .find((candidate) => candidate !== undefined)
      if (!handle) throw new Error(`找不到文件：${path}`)
      const file = await handle.getFile()
      return { name: handle.name, text: await file.text() }
    },

    // 浏览器腿没有跨进程的「根」：Electron 那边靠 main 登记，这里由 handle 表承担。
    setRoot: (): void => {},
    createFile: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      mutate((store) => store.createFile(input)),
    createFolder: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      mutate((store) => store.createFolder(input)),
    rename: (path: string, name: string): Promise<WorkspaceMutationResult> =>
      mutate((store) => store.rename(path, name)),
    trash: (path: string): Promise<WorkspaceMutationResult> => mutate((store) => store.trash(path)),
    deleteHard: (path: string): Promise<WorkspaceMutationResult> =>
      mutate((store) => store.deleteHard(path)),
  }
}
