import type {
  OpenFile,
  WorkspaceCreateInput,
  WorkspaceEntry,
  WorkspaceMutationResult,
} from '@md-studio/host'
import { uniqueEntryName, validateEntryName } from '@md-studio/host'

/**
 * 虚拟工作区表（M1-5，测试注入面）：e2e 用 `search.setFiles` 注入一组内存文件，
 * 它们必须「全链可达」——进文件树（workspace overlay）、搜索可命中、hit 可点开
 * （readFile 先查这里）。桥语义冻结：进行中改表不影响本轮、下轮生效。
 *
 * 只在浏览器 runtime 装配（Electron 有真盘，不需要）。产品路径的消费者只有一处：
 * M1-144 起的浏览器腿 `fileService.readText(path)`（`browser-file-service` 转调
 * `read`）——同一张表同时喂它，`App.reloadActive` 的读盘链因此可达。
 */

/** 虚拟文件：`/` 分隔相对路径（QA 桥声明冻结口径）。 */
export interface SearchVirtualFile {
  readonly path: string
  readonly text: string
}

/** 注入生效时文件树 root 的显示名（App 与面板共用一个常量，e2e 可复现）。 */
export const VIRTUAL_WORKSPACE_ROOT = '虚拟工作区'

/**
 * M1-144 键口径（定案，**唯一真相**）：虚拟工作区表的唯一键 = 表项 `path` 的归一化串。
 *
 * 表项侧（`setFiles` 注入的 `path`）与查询侧（`openTab` 的 `pathHint`、文件树点开的
 * `entry.path`）都过这一个函数，所以不需要第二套键、也不需要映射表。
 *
 * 规则：
 * 1. `\` → `/`——`pathHint` 可能是 Windows 风格串（如 `C:\qa\a.md`），表项恒 `/` 分隔；
 * 2. 去掉首个盘符前缀 `X:`——虚拟表没有盘符概念（`C:\qa\a.md` 的键是 `qa/a.md`）；
 * 3. 丢掉空段与 `.` 段——等价于去前导 `/` 与 `./`、折叠重复 `/`、去尾随 `/`；
 * 4. 其余逐字保留，**大小写不折叠**：表项是逐字注入的测试装置；Windows 真盘大小写不敏感
 *    属 Electron 腿职责（主进程读盘时自然成立），这里伪造折叠只会让 e2e 的键对不上。
 *
 * 不承担：`..` 路径解析（测试装置不是文件系统）。
 */
export function normalizeVirtualPath(path: string): string {
  const withoutDrive = path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  return withoutDrive
    .split('/')
    .filter((segment) => segment !== '' && segment !== '.')
    .join('/')
}

function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * M1-144：按 `normalizeVirtualPath` 的键在表里定位文件（表项键与查询键都归一）。
 *
 * 为什么不止「逐字相等」：`pathHint` 是宿主给的路径提示，可能是 Windows 绝对串，而表项
 * 是相对工作区根的 `/` 分隔串——**根的深度只有注入方知道，表里没有**。所以判定分档，
 * 严格程度递减，只有唯一命中才认：
 *
 * 1. 精确键相等；
 * 2. 段边界后缀命中（查询比表项多前缀段，如 `C:\proj\docs\a.md` → 表项 `docs/a.md`；
 *    反向同理，表项比查询更具体也算）；
 * 3. 同名兜底（仅 basename 相同，如 `C:\qa\a.md` → 表项 `docs/a.md`）。
 *
 * 最高档命中并列（两个不同目录下的同名文件）时返回 null——**虚拟表不猜**：宁可让调用方
 * 走「读不到」的分支，也不按注入序挑一个伪造出静默的错误文本。
 */
export function resolveVirtualFile(
  files: ReadonlyArray<SearchVirtualFile> | null,
  path: string,
): SearchVirtualFile | null {
  if (!files || files.length === 0) return null
  const key = normalizeVirtualPath(path)
  if (key === '') return null
  let best: SearchVirtualFile | null = null
  let bestRank = 0
  let tie = false
  for (const file of files) {
    const candidate = normalizeVirtualPath(file.path)
    if (candidate === '') continue
    let rank = 0
    if (candidate === key) rank = 3
    else if (key.endsWith(`/${candidate}`) || candidate.endsWith(`/${key}`)) rank = 2
    else if (baseName(candidate) === baseName(key)) rank = 1
    if (rank === 0) continue
    if (rank > bestRank) {
      best = file
      bestRank = rank
      tie = false
    } else if (rank === bestRank) {
      tie = true
    }
  }
  return tie ? null : best
}

export interface VirtualWorkspaceStore {
  /** 注入 / 清空（null 恢复真实工作区语义，e2e 里即「没有文件」）。 */
  setFiles(files: ReadonlyArray<SearchVirtualFile> | null): void
  getFiles(): ReadonlyArray<SearchVirtualFile> | null
  /** 测试注入：每次 `read()` 前的延迟（毫秒），流式/取消用例的节流阀。 */
  setReadDelay(ms: number): void
  getReadDelay(): number
  /** 表变化（含延迟变化）通知；App 据此重扫文件树。 */
  subscribe(listener: () => void): () => void
  /** 合成树：目录按路径段嵌套，全部保持注入序（不排序，e2e 可复现）。 */
  buildEntries(): WorkspaceEntry[]
  /**
   * 按路径读一个虚拟文件；没有返回 null（调用方回落真实实现）。
   *
   * 键口径见 `normalizeVirtualPath` / `resolveVirtualFile`：查询串与表项两侧都归一，
   * 并按「精确 → 段边界后缀 → 唯一同名」分档定位，Windows 风格 `pathHint`（`C:\qa\a.md`）
   * 能查到 `/` 分隔表项（`docs/a.md`），不再静默 miss（M1-144）。
   * 返回的 `pathHint` 仍是**表项原串**——标签上的路径显示不因查表而归一化。
   */
  read(path: string): Promise<OpenFile> | null
  /**
   * 可变表是否在场（`getFiles() !== null`）。渲染层用它判浏览器腿的 `available`：
   * 有表就能扫树也能变更，没有表只剩「能不能挑目录」。
   */
  canMutate(): boolean
  /**
   * 写通道（M1-190）：虚拟表在测试里就是一块能改的内存盘。语义与 main 侧
   * `workspace-node` 对齐——同样的七态 `WorkspaceMutationResult`、同样的
   * `unique` 撞名递增、同样允许 case-only 改名（Win32 大小写不敏感）。
   * 表不在场（`setFiles(null)`）时一律 `outside-root`。
   */
  createFile(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  createFolder(input: WorkspaceCreateInput): Promise<WorkspaceMutationResult>
  rename(path: string, name: string): Promise<WorkspaceMutationResult>
  trash(path: string): Promise<WorkspaceMutationResult>
  deleteHard(path: string): Promise<WorkspaceMutationResult>
  /** 测试注入：下一次 `trash()` 回 `trash-failed`（`null` 恢复正常）。 */
  setTrashFailure(reason: string | null): void
  /** 收到过多少次写调用（含失败）。e2e 用它断言「本地短路不发请求」。 */
  getMutationCount(): number
  /** 当前表快照（只读），e2e 断言写结果用；不能拿它改表。 */
  getTable(): VirtualWorkspaceSnapshot
}

/** `getTable()` 的快照形状：文件按注入/写入序，显式目录（含空目录）单列。 */
export interface VirtualWorkspaceSnapshot {
  readonly files: ReadonlyArray<SearchVirtualFile>
  readonly directories: ReadonlyArray<string>
}

/** 虚拟表的 path 分隔符（注入口径与 `normalizeVirtualPath` 一致，恒 `/`）。 */
function parentKeyOf(path: string): string {
  const index = path.lastIndexOf('/')
  return index < 0 ? '' : path.slice(0, index)
}

function nameKeyOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function childKeyOf(directory: string, name: string): string {
  return directory === '' ? name : `${directory}/${name}`
}

export function createVirtualWorkspaceStore(): VirtualWorkspaceStore {
  let files: SearchVirtualFile[] | null = null
  /** 显式目录（含空目录）：文件路径能推出的目录不在这里，`buildEntries` 会补。 */
  let explicitDirectories = new Set<string>()
  let readDelay = 0
  let trashFailure: string | null = null
  let mutationCount = 0
  const listeners = new Set<() => void>()

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  /** 现有键全集：文件、文件隐含的各级目录、显式目录，统一小写折叠（Win32 语义）。 */
  const existingKeys = (): string[] => {
    const keys = new Set<string>()
    for (const file of files ?? []) {
      const key = normalizeVirtualPath(file.path)
      let parent = parentKeyOf(key)
      keys.add(key)
      while (parent !== '') {
        keys.add(parent)
        parent = parentKeyOf(parent)
      }
    }
    for (const directory of explicitDirectories) keys.add(directory)
    return [...keys]
  }

  /** 该键是否被占用；`except` 是「自己」（改名时要把自己排除掉，否则 case-only 改名全撞）。 */
  const isTaken = (key: string, except?: string): boolean => {
    const target = key.toLowerCase()
    const skip = except === undefined ? null : except.toLowerCase()
    return existingKeys().some((candidate) => {
      const folded = candidate.toLowerCase()
      return folded !== skip && folded === target
    })
  }

  /** 某目录下的条目名（撞名定序号用；大小写按原样返回，比较在 `uniqueEntryName` 里折叠）。 */
  const namesInDirectory = (directory: string): string[] => {
    const names = new Set<string>()
    for (const key of existingKeys()) {
      if (parentKeyOf(key) === directory) names.add(nameKeyOf(key))
    }
    return [...names]
  }

  /** 删掉键自身与它下面的一切；返回是否真的动过表。 */
  const removeKeys = (key: string): boolean => {
    const target = key.toLowerCase()
    const before = (files ?? []).length + explicitDirectories.size
    files = (files ?? []).filter((file) => {
      const candidate = normalizeVirtualPath(file.path).toLowerCase()
      return candidate !== target && !candidate.startsWith(`${target}/`)
    })
    explicitDirectories = new Set(
      [...explicitDirectories].filter((directory) => {
        const candidate = directory.toLowerCase()
        return candidate !== target && !candidate.startsWith(`${target}/`)
      }),
    )
    return before !== (files ?? []).length + explicitDirectories.size
  }

  /** 新建的公共腿（文件与目录只差最后落哪张表）。`unique` 撞名递增。 */
  const createEntry = (
    input: WorkspaceCreateInput,
    kind: 'file' | 'directory',
  ): WorkspaceMutationResult => {
    mutationCount += 1
    if (!files) return { kind: 'outside-root' }
    const invalid = validateEntryName(input.name)
    if (invalid !== null) return { kind: 'invalid-name', reason: invalid }
    // 目标目录：App 传的「根」在这条腿上是显示名（`VIRTUAL_WORKSPACE_ROOT`），虚拟表
    // 没有这一层，折成空串；其余目录按表键原样比对（`\`／盘符都已归一）。
    const normalizedDir = normalizeVirtualPath(input.dir)
    const directory = normalizedDir === VIRTUAL_WORKSPACE_ROOT ? '' : normalizedDir
    if (directory !== '' && !isTaken(directory)) return { kind: 'not-found' }
    const name =
      input.unique === true ? uniqueEntryName(input.name, namesInDirectory(directory)) : input.name
    const key = childKeyOf(directory, name)
    if (isTaken(key)) return { kind: 'conflict' }
    if (kind === 'file') files = [...(files ?? []), { path: key, text: '' }]
    else explicitDirectories = new Set([...explicitDirectories, key])
    notify()
    return { kind: 'ok', path: key }
  }

  return {
    setFiles(next) {
      files = next === null ? null : next.map((file) => ({ ...file, path: normalizeVirtualPath(file.path) }))
      explicitDirectories = new Set()
      trashFailure = null
      mutationCount = 0
      notify()
    },
    getFiles: () => files,
    setReadDelay(ms) {
      const next = Number.isFinite(ms) ? Math.max(0, ms) : 0
      if (next === readDelay) return
      readDelay = next
      notify()
    },
    getReadDelay: () => readDelay,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    buildEntries(): WorkspaceEntry[] {
      if (!files) return []
      const topLevel: WorkspaceEntry[] = []
      // prefix → 可变 children 桶：WorkspaceEntry.children 是 readonly 数组，
      // 桶单独持有可变引用，嵌套时才能继续往里 push。
      const directories = new Map<string, WorkspaceEntry[]>()

      const ensureDirectory = (segments: readonly string[]): WorkspaceEntry[] => {
        let level = topLevel
        let prefix = ''
        for (const segment of segments) {
          prefix = prefix === '' ? segment : `${prefix}/${segment}`
          let children = directories.get(prefix)
          if (!children) {
            children = []
            directories.set(prefix, children)
            level.push({ name: segment, path: prefix, kind: 'directory', children })
          }
          level = children
        }
        return level
      }

      for (const file of files) {
        const segments = file.path.split('/')
        const name = segments.at(-1) ?? file.path
        const level = segments.length > 1 ? ensureDirectory(segments.slice(0, -1)) : topLevel
        level.push({ name, path: file.path, kind: 'file' })
      }
      // 显式目录（含空目录）：文件推不出来的那些必须自己补，否则「新建文件夹」看不见，
      // 空目录也只是磁盘上的事实而不是树上的行。
      for (const directory of explicitDirectories) {
        ensureDirectory(directory.split('/'))
      }
      return topLevel
    },
    read(path: string): Promise<OpenFile> | null {
      const file = resolveVirtualFile(files, path)
      if (!file) return null
      // read 延迟在每次读时生效：start() 时刻捕获的是 delay 快照，这里只管慢
      return sleep(readDelay).then(() => ({
        name: file.path.split('/').at(-1) ?? file.path,
        pathHint: file.path,
        text: file.text,
      }))
    },
    canMutate: () => files !== null,
    createFile(input) {
      return Promise.resolve(createEntry(input, 'file'))
    },
    createFolder(input) {
      return Promise.resolve(createEntry(input, 'directory'))
    },
    rename(path, name) {
      mutationCount += 1
      if (!files) return Promise.resolve<WorkspaceMutationResult>({ kind: 'outside-root' })
      const invalid = validateEntryName(name)
      if (invalid !== null) return Promise.resolve({ kind: 'invalid-name', reason: invalid })
      const key = normalizeVirtualPath(path)
      if (key === '') return Promise.resolve({ kind: 'outside-root' })
      const isFile = (files ?? []).some(
        (file) => normalizeVirtualPath(file.path).toLowerCase() === key.toLowerCase(),
      )
      const isDirectory = !isFile && isTaken(key)
      if (!isFile && !isDirectory) return Promise.resolve({ kind: 'not-found' })
      const directory = parentKeyOf(key)
      const target = childKeyOf(directory, name)
      if (target === key) return Promise.resolve({ kind: 'ok', path: key })
      if (isTaken(target, key)) return Promise.resolve({ kind: 'conflict' })
      const retarget = (value: string): string => `${target}${value.slice(key.length)}`
      /**
       * 是否落在 `key` 上：自身或**按分隔符边界的**后代。
       * 前缀比较不带 `/` 会把 `docs2/b.md` 当成 `docs` 的后代，改名时一起搬走
       * （`tree-crud.isUnderPath` 是同一口径的纯函数版）。
       */
      const underKey = (value: string): boolean => {
        const folded = value.toLowerCase()
        const at = key.toLowerCase()
        return folded === at || folded.startsWith(`${at}/`)
      }
      if (isFile) {
        files = (files ?? []).map((file) =>
          normalizeVirtualPath(file.path).toLowerCase() === key.toLowerCase()
            ? { ...file, path: target }
            : file,
        )
      } else {
        files = (files ?? []).map((file) => {
          const candidate = normalizeVirtualPath(file.path)
          return underKey(candidate) ? { ...file, path: retarget(candidate) } : file
        })
        explicitDirectories = new Set(
          [...explicitDirectories].map((entry) => (underKey(entry) ? retarget(entry) : entry)),
        )
      }
      notify()
      return Promise.resolve({ kind: 'ok', path: target })
    },
    trash(path) {
      mutationCount += 1
      if (!files) return Promise.resolve<WorkspaceMutationResult>({ kind: 'outside-root' })
      const key = normalizeVirtualPath(path)
      if (key === '') return Promise.resolve({ kind: 'outside-root' })
      if (!isTaken(key)) return Promise.resolve({ kind: 'not-found' })
      // 注入的失败必须先于删除生效：`trash-failed` 的语义是「文件还在盘上」
      if (trashFailure !== null) {
        return Promise.resolve({ kind: 'trash-failed', reason: trashFailure })
      }
      removeKeys(key)
      notify()
      return Promise.resolve({ kind: 'ok', path: key })
    },
    deleteHard(path) {
      mutationCount += 1
      if (!files) return Promise.resolve<WorkspaceMutationResult>({ kind: 'outside-root' })
      const key = normalizeVirtualPath(path)
      if (key === '') return Promise.resolve({ kind: 'outside-root' })
      if (!removeKeys(key)) return Promise.resolve({ kind: 'not-found' })
      notify()
      return Promise.resolve({ kind: 'ok', path: key })
    },
    setTrashFailure(reason) {
      trashFailure = reason
    },
    getMutationCount: () => mutationCount,
    getTable: () => ({ files: [...(files ?? [])], directories: [...explicitDirectories] }),
  }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}
