/**
 * M1-7：工作区外部变更监听 —— 纯逻辑层（Node 入口导出）。
 *
 * 职责切分：本文件只做「事件归一 + 自写忽略 + 去抖 + 句柄簿记」；
 * fs.watch 的接线在 apps/desktop 主进程（watch-bridge），渲染层仲裁在 App.tsx。
 *
 * OneDrive 纪律：WatcherDeps 里**没有**任何读文件接口——监听路径不可能
 * 读到内容，占位文件不会被触发下载；要读走渲染层既有的 readText 链路。
 */
import { dirname, join } from 'node:path'
import { toFileKey } from './windows-path'

export interface RawWatchEvent {
  readonly kind: 'change' | 'rename'
  readonly filename: string | null
}

export interface WatchEvent {
  /** 全路径；filename 为空时是监听目录本身。 */
  readonly path: string
  readonly kind: 'change' | 'rename' | 'unknown'
}

export interface WatcherHandle {
  close(): void
}

export interface WatcherDeps {
  watchDir(
    dir: string,
    handlers: { onEvent(raw: RawWatchEvent): void; onError(error: unknown): void },
  ): WatcherHandle
  now(): number
  schedule(cb: () => void, ms: number): () => void
}

export interface WorkspaceWatcher {
  /** 唯一写入口（file-bridge）写盘成功后登记，窗口内同路径事件被吞。 */
  markSelfWrite(path: string): void
  onEvent(listener: (event: WatchEvent) => void): () => void
  onError(listener: (error: unknown) => void): () => void
  /** 幂等；close 后不再冒泡。 */
  close(): void
}

/** 两种分隔符都认的最小 basename（Windows 路径与 fs.watch filename 混着来）。 */
function baseNameOf(path: string): string {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i === -1 ? path : path.slice(i + 1)
}

/**
 * 原子写的临时文件形态是 `<原名>.<pid>.<hex>.tmp`——basename 至少两个点。
 * 单点的 `x.tmp` / `.tmp` 可能是用户真文件，不吞（漏报好过误报）。
 */
function isTempArtifact(path: string): boolean {
  const name = baseNameOf(path)
  if (!name.toLowerCase().endsWith('.tmp')) return false
  return name.slice(0, -4).includes('.')
}

interface SelfWriteGuard {
  mark(path: string): void
  shouldIgnore(path: string, at?: number): boolean
}

/**
 * 自写忽略窗口：唯一写入口写盘成功后 mark，窗口内同路径事件不算外部变更
 * （writeTextAtomic 是 tmp+rename，watch 报的是 rename，必须靠窗口压掉）。
 */
export function createSelfWriteGuard(options: {
  now: () => number
  windowMs: number
}): SelfWriteGuard {
  const marks = new Map<string, number>()
  return {
    mark(path: string): void {
      marks.set(path, options.now())
    },
    shouldIgnore(path: string, at: number = options.now()): boolean {
      if (isTempArtifact(path)) return true
      const markedAt = marks.get(path)
      if (markedAt === undefined) return false
      return at - markedAt <= options.windowMs
    },
  }
}

interface EventDebouncer {
  push(path: string): void
}

/**
 * 同路径事件合并：窗口内首次 push 排定计时器，后续 push 不重复排定；
 * 到期 flush 一次。不同路径互不影响。
 */
export function createEventDebouncer(options: {
  delayMs: number
  flush: (path: string) => void
  deps?: { schedule(cb: () => void, ms: number): () => void }
}): EventDebouncer {
  const schedule =
    options.deps?.schedule ??
    ((cb: () => void, ms: number) => {
      const timer = setTimeout(cb, ms)
      return () => {
        clearTimeout(timer)
      }
    })
  const pending = new Map<string, () => void>()
  return {
    push(path: string): void {
      if (pending.has(path)) return
      const cancel = schedule(() => {
        pending.delete(path)
        options.flush(path)
      }, options.delayMs)
      pending.set(path, cancel)
    },
  }
}

const DEFAULT_DEBOUNCE_MS = 250
const DEFAULT_SELF_WRITE_WINDOW_MS = 500

/**
 * 组合层：对每个目录建一层监听（非递归，一层 + 已打开文件所在目录，
 * 不预读内容），事件先过自写忽略、再去抖，才冒泡给仲裁层。
 * 任一目录注册失败走 onError（降级口），不抛、其余目录照常。
 */
export function createWorkspaceWatcher(
  dirs: readonly string[],
  options: { debounceMs?: number; selfWriteWindowMs?: number; deps: WatcherDeps },
): WorkspaceWatcher {
  const { deps } = options
  const guard = createSelfWriteGuard({ now: deps.now, windowMs: options.selfWriteWindowMs ?? DEFAULT_SELF_WRITE_WINDOW_MS })
  const eventListeners = new Set<(event: WatchEvent) => void>()
  const errorListeners = new Set<(error: unknown) => void>()
  const handles: WatcherHandle[] = []
  const lastKind = new Map<string, WatchEvent['kind']>()
  // 构造期注册失败发生在 onError 还没机会挂上的时候：缓存，首个 onError 到达即重放，
  // 否则降级信号永远送不到调用方（降级 = 不监听 + 保存前 mtime 比对，票面验收）。
  const pendingErrors: unknown[] = []
  let closed = false

  function emitError(error: unknown): void {
    if (closed) return
    if (errorListeners.size === 0) {
      pendingErrors.push(error)
      return
    }
    for (const listener of errorListeners) listener(error)
  }

  for (const dir of dirs) {
    const debouncer = createEventDebouncer({
      delayMs: options.debounceMs ?? DEFAULT_DEBOUNCE_MS,
      flush: (path) => {
        if (closed) return
        const kind = lastKind.get(path) ?? 'unknown'
        lastKind.delete(path)
        for (const listener of eventListeners) listener({ path, kind })
      },
      deps: { schedule: deps.schedule },
    })

    try {
      handles.push(
        deps.watchDir(dir, {
          onEvent(raw: RawWatchEvent): void {
            if (closed) return
            const filename = raw.filename
            const path = filename ? join(dir, filename) : dir
            const kind: WatchEvent['kind'] = filename ? raw.kind : 'unknown'
            if (guard.shouldIgnore(path)) return
            lastKind.set(path, kind)
            debouncer.push(path)
          },
          onError(error: unknown): void {
            emitError(error)
          },
        }),
      )
    } catch (error) {
      emitError(error)
    }
  }

  return {
    markSelfWrite(path: string): void {
      if (closed) return
      guard.mark(path)
    },
    onEvent(listener: (event: WatchEvent) => void): () => void {
      eventListeners.add(listener)
      return () => {
        eventListeners.delete(listener)
      }
    },
    onError(listener: (error: unknown) => void): () => void {
      errorListeners.add(listener)
      // 重放构造期缓存：注册前发生的降级信号一个不丢
      while (pendingErrors.length > 0) listener(pendingErrors.shift())
      return () => {
        errorListeners.delete(listener)
      }
    },
    close(): void {
      if (closed) return
      closed = true
      for (const handle of handles) handle.close()
      handles.length = 0
      eventListeners.clear()
      errorListeners.clear()
    },
  }
}

/**
 * 监听面归集：工作区根一层 + 每个已打开文件所在目录（一层根监听收不到
 * 子目录里文件的事件），按 toFileKey 去重。子目录里的文件必须带上它的目录。
 */
export function collectWatchDirs(
  root: string | null,
  files: readonly string[],
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const candidates: string[] = root
    ? [root, ...files.map((file) => dirname(file))]
    : [...files.map((file) => dirname(file))]
  for (const dir of candidates) {
    const key = toFileKey(dir)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(dir)
  }
  return out
}

export interface WatchSession {
  /** 整体替换监听面（照 HostAssetBridge.sync 先例）：面没变 no-op，变了就关旧建新。 */
  sync(root: string | null, files: readonly string[]): void
  markSelfWrite(path: string): void
  onEvent(listener: (event: WatchEvent) => void): () => void
  onError(listener: (error: unknown) => void): () => void
  /** 窗口销毁时兜底释放；之后 sync 失效。 */
  close(): void
}

/**
 * 监听会话：持有当前面，sync 时整体替换——旧面句柄全关、新面重建。
 * 关标签 / 切工作区都走 sync，句柄泄漏在这里挡住（close 次数有单测钉）。
 * 订阅者挂在会话上，换面不掉订阅。
 */
export function createWatchSession(
  deps: WatcherDeps,
  options: { debounceMs?: number; selfWriteWindowMs?: number } = {},
): WatchSession {
  const eventListeners = new Set<(event: WatchEvent) => void>()
  const errorListeners = new Set<(error: unknown) => void>()
  let watcher: WorkspaceWatcher | null = null
  let currentKeys: ReadonlySet<string> = new Set()
  let closed = false

  function attach(next: WorkspaceWatcher): void {
    next.onEvent((event) => {
      for (const listener of eventListeners) listener(event)
    })
    next.onError((error) => {
      for (const listener of errorListeners) listener(error)
    })
  }

  return {
    sync(root: string | null, files: readonly string[]): void {
      if (closed) return
      const dirs = collectWatchDirs(root, files)
      const keys = new Set(dirs.map(toFileKey))
      // 面没变 no-op（含空面→空面）；变了就整体替换
      const unchanged =
        keys.size === currentKeys.size && dirs.every((dir) => currentKeys.has(toFileKey(dir)))
      if (unchanged) return

      if (watcher) watcher.close()
      currentKeys = keys
      if (dirs.length === 0) {
        watcher = null
        return
      }
      const next = createWorkspaceWatcher(dirs, { deps, ...options })
      attach(next)
      watcher = next
    },
    markSelfWrite(path: string): void {
      if (closed) return
      watcher?.markSelfWrite(path)
    },
    onEvent(listener: (event: WatchEvent) => void): () => void {
      eventListeners.add(listener)
      return () => {
        eventListeners.delete(listener)
      }
    },
    onError(listener: (error: unknown) => void): () => void {
      errorListeners.add(listener)
      return () => {
        errorListeners.delete(listener)
      }
    },
    close(): void {
      if (closed) return
      closed = true
      watcher?.close()
      watcher = null
      eventListeners.clear()
      errorListeners.clear()
    },
  }
}
