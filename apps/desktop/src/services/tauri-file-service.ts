/**
 * Tauri 文件服务（R0-5 占位 → R1-9 / R1-2 M1 接线）。
 *
 * 定位：
 * - 实现 `@md-studio/host` 的 `FileService` 接口（与 `electron-file-service.ts` /
 *   `browser-file-service.ts` 并列的第三种宿主适配器）；
 * - 内部只走 Tauri 2 的 `invoke`，**不**碰 `window.host` / `ipcRenderer` / `electron`；
 * - 已接线：`services/index.ts` 的 `createServices` 在 `hasTauriHost()` 时选它
 *   （优先于 Electron 的 `hasNativeFiles()`）；`readHostBridge()` 在 Tauri 下返回
 *   `tauri-host-bridge.ts` 的最小 `HostApi` 桥（`files` + `describe`）。
 *
 * 命令名与 `crates/ipc/src/commands.rs` 逐字一致（`host_<group>_<action>`）；入参形状按
 * `docs/architecture/ipc-contract.md` 且对齐 `apps/desktop/src-tauri/src/lib.rs` 的 M1 探针
 * handler：`host_files_open` 传 `{ defaultDir }`、`host_files_read` 传 `{ path }`、
 * `host_files_save` 传**平铺** `{ path?, suggestedName, text, expectedMtimeMs? }`
 * （Tauri 2 按 camelCase 解析 Rust 实参名，`toTauriSaveArgs` 单点生成）；若后续 Rust handler
 * 改成 `input` 包装，只改 `toTauriSaveArgs`。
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
import type { HostFileContent, HostFileSaveInput, HostSaveOutcome } from '../shared/api'

/** 渲染层与 Tauri 侧约定的 command 名（与 `crates/ipc/src/commands.rs` 逐字一致）。 */
export const TAURI_FILE_COMMANDS = {
  open: 'host_files_open',
  save: 'host_files_save',
  saveHtml: 'host_files_save_html',
  exportPdf: 'host_files_export_pdf',
  readText: 'host_files_read',
  initial: 'host_files_initial',
  setDirty: 'host_files_set_dirty',
  attachmentSave: 'host_attachment_save',
  attachmentImport: 'host_attachment_import',
  watchSync: 'host_watch_sync',
} as const

/** 渲染层与 Tauri 侧约定的事件名（与 `crates/ipc/src/events.rs` 逐字一致）。 */
export const TAURI_FILE_EVENTS = {
  watchExternalChange: 'host://watch/external-change',
  watchDegraded: 'host://watch/degraded',
} as const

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
 * 是否运行在 Tauri webview 里：Tauri 2 注入 `window.__TAURI_INTERNALS__`。
 * 组合根（`services/index.ts`）据此优先选 Tauri 腿；`readHostBridge()` 据此返回最小 Tauri 桥。
 */
export function hasTauriHost(): boolean {
  if (typeof window === 'undefined') return false
  return '__TAURI_INTERNALS__' in (window as unknown as Record<string, unknown>)
}

/**
 * `host_files_save` 入参形状：Tauri 2 默认按 camelCase 解析 command 的 Rust 实参名
 * （`host_files_save(path, suggested_name, text, expected_mtime_ms)` → JS 键
 * `path`/`suggestedName`/`text`/`expectedMtimeMs`，见 `apps/desktop/src-tauri/src/lib.rs`
 * 的 M1 探针 handler）——**平铺参数**，不是 `{ input }` 包装。
 * 若后续 Rust handler 改成单参 `input: FilesSaveInput`，只改这一个函数。
 */
export function toTauriSaveArgs(input: HostFileSaveInput): InvokeArgs {
  return {
    ...(input.path === undefined ? {} : { path: input.path }),
    suggestedName: input.suggestedName,
    text: input.text,
    ...(input.expectedMtimeMs === undefined ? {} : { expectedMtimeMs: input.expectedMtimeMs }),
  }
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
      const outcome = await invokeGuarded<HostSaveOutcome>(
        TAURI_FILE_COMMANDS.save,
        toTauriSaveArgs({
          ...(file.pathHint === undefined ? {} : { path: file.pathHint }),
          suggestedName: file.name,
          text,
          ...(file.mtimeMs === undefined ? {} : { expectedMtimeMs: file.mtimeMs }),
        }),
      )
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
      // 另存为不带 mtime 基线（目标是新路径，不存在比对场景）；不带 path → Rust 侧报
      // 「另存为对话框尚未接线」（M1 探针），按真实错误上抛（不伪装成功）。
      const outcome = await invokeGuarded<HostSaveOutcome>(
        TAURI_FILE_COMMANDS.save,
        toTauriSaveArgs({ suggestedName, text }),
      )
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
