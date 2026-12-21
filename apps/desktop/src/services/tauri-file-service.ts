/**
 * Tauri 文件服务占位（R0-5，M1 才会接线：R1-9「window.host 适配层改调 Tauri invoke」）。
 *
 * 定位：
 * - 实现 `@md-studio/host` 的 `FileService` 接口（与 `electron-file-service.ts` /
 *   `browser-file-service.ts` 并列的第三种宿主适配器）；
 * - 内部只走 Tauri 2 的 `invoke`，**不**碰 `window.host` / `ipcRenderer` / `electron`；
 * - **不接线**：`services/index.ts` 的 `createServices` 仍只选 browser / electron 两条腿，
 *   `services/index.ts` 未改（R0-5 不改渲染层行为）。
 *
 * 命令名与入参/出参形状是**占位约定**：IPC 契约以 `docs/architecture/ipc-contract.md`
 * 与 Rust 侧 `crates/ipc` 为准，接线前逐条对表。命令名按旧 preload 通道去掉 `host:`
 * 前缀、`:` / `-` 换 `_` 派生（如 `host:files:open` → `host_files_open`），
 * 与 Rust 的 snake_case command 习惯一致；若最终契约不同，只改本文件。
 *
 * 「待验证」项（Pod 无 GUI，不能实测）：
 * - invoke 的握手时序：桥不存在时（纯浏览器 / 单测）`invoke` 会抛错，这里统一包成
 *   中文可展示的 Error（与 `describeHostError` 同口径）；
 * - 事件订阅 `listen` 是异步的：`onWatchEvent` 返回同步取消函数（接口要求），
 *   首次取消发生在 `listen` 完成前时，用 `cancelled` 标记兜底（unlisten 后补）；
 * - 附件字节跨 IPC：`Uint8Array` 走 Tauri 2 的 ArrayBuffer 序列化，大图性能**待测**；
 *   PDF 导出（WebView2 PrintToPdf / WKWebView createPDF）不属 FileService，另见
 *   `docs/architecture/ipc-contract.md` 与 R1-4 探针。
 */
import { invoke, type InvokeArgs } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type {
  AttachmentImportInput,
  AttachmentWriteInput,
  AttachmentWriteResult,
  FileContent,
  FileService,
  FileWatchEvent,
  FileWatchTargets,
  OpenFile,
  SaveResult,
} from '@md-studio/host'

/** 渲染层与 Tauri 侧约定的 command 名（占位；以 crates/ipc + ipc-contract.md 为准）。 */
export const TAURI_FILE_COMMANDS = {
  open: 'host_files_open',
  save: 'host_files_save',
  readText: 'host_files_read',
  attachmentSave: 'host_attachment_save',
  attachmentImport: 'host_attachment_import',
  watchSync: 'host_watch_sync',
} as const

/** 渲染层与 Tauri 侧约定的事件名（占位；事件名由 Rust `emit` 侧决定）。 */
export const TAURI_FILE_EVENTS = {
  watchExternalChange: 'host://watch/external-change',
  watchDegraded: 'host://watch/degraded',
} as const

/** 与 `shared/api.ts` 的 `HostFileRef` / `HostFileContent` 同形（R0-5 不迁 shared，故本地声明）。 */
interface HostFileRef {
  readonly name: string
  readonly path: string
  readonly mtimeMs?: number
}

interface HostFileContent extends HostFileRef {
  readonly text: string
}

interface HostFileSaveInput {
  readonly path?: string
  readonly suggestedName: string
  readonly text: string
  readonly expectedMtimeMs?: number
}

type HostSaveOutcome =
  | { readonly kind: 'saved'; readonly file: HostFileRef }
  | { readonly kind: 'conflict'; readonly diskMtimeMs: number }
  | { readonly kind: 'canceled' }

/**
 * 剥掉宿主 IPC 的错误包装（对齐 `electron-file-service.ts` 的 `describeHostError` 口径）：
 * Tauri 的 `invoke` 失败时 reject 的是 command 里 `Err(String)` 的原生串或 Error，
 * 这里统一收成 `Error`，不把实现细节直接抛给 UI。
 */
function describeTauriError(error: unknown): Error {
  if (error instanceof Error) return error
  return new Error(typeof error === 'string' ? error : String(error))
}

/** 可注入的 invoke/listen（测试与未来替换宿主用；缺省用 Tauri 真件）。 */
export interface TauriFileServiceDeps {
  readonly invoke?: <T>(command: string, args?: InvokeArgs) => Promise<T>
  readonly listen?: <T>(event: string, handler: (payload: T) => void) => Promise<UnlistenFn>
}

/**
 * 是否运行在 Tauri webview 里（占位探测）：Tauri 2 注入 `window.__TAURI_INTERNALS__`。
 * 组合根（M1 接线时）可据此选 Tauri 腿；**本函数未被任何现有代码调用**。
 */
export function hasTauriHost(): boolean {
  if (typeof window === 'undefined') return false
  return '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
}

export function createTauriFileService(deps: TauriFileServiceDeps = {}): FileService {
  const call = deps.invoke ?? ((command: string, args?: InvokeArgs) => invoke(command, args))
  const subscribe =
    deps.listen ??
    (<T>(event: string, handler: (payload: T) => void) =>
      listen<T>(event, (e) => handler(e.payload)))

  async function invokeGuarded<T>(command: string, args?: InvokeArgs): Promise<T> {
    try {
      return await call<T>(command, args)
    } catch (error) {
      throw describeTauriError(error)
    }
  }

  return {
    async openFile(defaultDir?: string): Promise<OpenFile | null> {
      const opened = await invokeGuarded<HostFileContent | null>(TAURI_FILE_COMMANDS.open, {
        defaultDir: defaultDir ?? null,
      })
      if (!opened) return null
      // mtime 基线一并透传（与 electron-file-service.ts 同口径）
      return {
        name: opened.name,
        pathHint: opened.path,
        text: opened.text,
        mtimeMs: opened.mtimeMs,
      }
    },

    async saveFile(file: OpenFile, text: string): Promise<SaveResult> {
      const outcome = await invokeGuarded<HostSaveOutcome>(TAURI_FILE_COMMANDS.save, {
        input: {
          path: file.pathHint,
          suggestedName: file.name,
          text,
          expectedMtimeMs: file.mtimeMs,
        } satisfies HostFileSaveInput,
      })
      if (outcome.kind === 'conflict') {
        return { mode: 'conflict', diskMtimeMs: outcome.diskMtimeMs }
      }
      if (outcome.kind === 'canceled') throw new Error('保存已取消')
      return {
        mode: 'handle',
        name: outcome.file.name,
        pathHint: outcome.file.path,
        mtimeMs: outcome.file.mtimeMs,
      }
    },

    async saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null> {
      // 另存为不带 mtime 基线（目标是新路径，不存在比对场景）
      const outcome = await invokeGuarded<HostSaveOutcome>(TAURI_FILE_COMMANDS.save, {
        input: { suggestedName, text } satisfies HostFileSaveInput,
      })
      if (outcome.kind === 'canceled') return null
      if (outcome.kind === 'conflict') {
        // 不可达：另存为没有比对基线；防御性收窄
        throw new Error('另存为不应出现冲突结果')
      }
      return {
        mode: 'handle',
        name: outcome.file.name,
        pathHint: outcome.file.path,
        mtimeMs: outcome.file.mtimeMs,
      }
    },

    async readText(path: string): Promise<FileContent> {
      const file = await invokeGuarded<HostFileContent>(TAURI_FILE_COMMANDS.readText, { path })
      return { text: file.text, mtimeMs: file.mtimeMs }
    },

    async saveAttachment(input: AttachmentWriteInput): Promise<AttachmentWriteResult> {
      // 字节走 Tauri 2 的 ArrayBuffer 序列化：Uint8Array → number[] 后再传（契约待验证）
      return invokeGuarded<AttachmentWriteResult>(TAURI_FILE_COMMANDS.attachmentSave, {
        input: { ...input, bytes: Array.from(input.bytes) },
      })
    },

    async importAttachment(input: AttachmentImportInput): Promise<AttachmentWriteResult> {
      return invokeGuarded<AttachmentWriteResult>(TAURI_FILE_COMMANDS.attachmentImport, { input })
    },

    /**
     * 拖入文件的真实路径：Tauri 2 由 `onDragDropEvent` 给路径数组，没有
     * `File.path` / `webUtils.getPathForFile` 的等价物（**待验证**；见 README「Tauri host
     * 适配计划」）。
     * 占位返回空串 = 「拿不到」，调用方据此退回「读字节走 saveAttachment」。
     */
    pathForFile(_file: unknown): string {
      return ''
    },

    watchDocs(targets: FileWatchTargets): void {
      // 单向同步；invoke 失败静默吞掉，由宿主降级事件兜底（与 electron 腿 watch.sync 同语义）
      void call(TAURI_FILE_COMMANDS.watchSync, {
        targets: { root: targets.root, files: [...targets.files] },
      }).catch(() => undefined)
    },

    onWatchEvent(listener: (event: FileWatchEvent) => void): () => void {
      return subscribeGuarded<FileWatchEvent>(
        subscribe,
        TAURI_FILE_EVENTS.watchExternalChange,
        listener,
      )
    },

    onWatchDegraded(listener: (reason: string) => void): () => void {
      return subscribeGuarded<string>(subscribe, TAURI_FILE_EVENTS.watchDegraded, listener)
    },
  }
}

/**
 * `listen` 是异步的、取消函数是同步的：先返回取消闭包，订阅完成前取消的补调 unlisten。
 */
function subscribeGuarded<T>(
  subscribe: <T>(event: string, handler: (payload: T) => void) => Promise<UnlistenFn>,
  event: string,
  listener: (payload: T) => void,
): () => void {
  let cancelled = false
  let unlisten: UnlistenFn | undefined
  void subscribe<T>(event, listener)
    .then((off) => {
      if (cancelled) off()
      else unlisten = off
    })
    .catch(() => undefined)
  return () => {
    cancelled = true
    unlisten?.()
    unlisten = undefined
  }
}
