/**
 * Tauri 最小宿主桥（R1-9 / R1-2，M1 接线）。
 *
 * 作用：`readHostBridge()` 在 Tauri 下返回这份对象，形状是 `HostApi`（`shared/api.ts`），
 * 但只实现 M1 最小面 + R3-2 outline：
 * - `files`：open/save/saveHtml/exportPdf/readText/initialFile + 10 条事件订阅 +
 *   setDirtyCount + openExternal；
 * - `describe`：`host_describe`（设置面板版本行 / 自检面板用）；
 * - `outline`：`host_outline_build`（R3-2 Rust 解析接线；`App.tsx` 的
 *   `readHostBridge()?.outline ?? null` 自动选 Rust 解析；失败时 outline-async 走同步 TS 兜底）。
 * 其余分组（workspace/assets/remoteImage/settings/journal/contextMenu/watch/search/
 * shell/diag/attachment/startup/clipboard/close/appMenu/appInfo/platform）保持 undefined →
 * 渲染层按既有「无桥」分支降级（见 apps/desktop/README.md §9）。
 *
 * 命令/事件名与 `crates/ipc/src/{commands,events}.rs` 逐字一致：
 * - command `host_<group>_<action>`；event `host://<group>/<kebab>`；
 * - 入参形状按 `docs/architecture/ipc-contract.md` 且对齐 `apps/desktop/src-tauri/src/lib.rs`
 *   的 M1 探针 handler：`host_files_open` 传 `{ defaultDir }`、`host_files_read` 传 `{ path }`、
 *   `host_files_save` 传**平铺** `{ path?, suggestedName, text, expectedMtimeMs? }`（`toTauriSaveArgs`）、
 *   `host_files_set_dirty` 传 `{ count }`、`host_open_external` 传 `{ url }`。
 *   `host_files_save_html` / `host_files_export_pdf` 用 `{ input }`（ipc-contract 口径；Rust 未注册，
 *   两者在当前 Tauri 腿均未调用）。若最终命令签名不同，只改本文件或 `toTauriSaveArgs`。
 *
 * 不碰 `window.host` / `ipcRenderer` / `electron`；与 `tauri-file-service.ts` 共用
 * `TAURI_FILE_COMMANDS` 与同一套 invoke/listen 注入面。
 */
import { invoke, type InvokeArgs } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import type { OutlineData } from '@md-studio/host'
import type {
  HostApi,
  HostFileBridge,
  HostFileContent,
  HostFileRef,
  HostFileSaveInput,
  HostHtmlSaveInput,
  HostInfo,
  HostOutlineBridge,
  HostPdfSaveInput,
  HostSaveOutcome,
} from '../shared/api'
import { TAURI_FILE_COMMANDS, toTauriSaveArgs } from './tauri-file-service'

/** 桥里用到的、不属于 files 组的 command 名（与 `crates/ipc/src/commands.rs` 一致）。 */
export const TAURI_HOST_COMMANDS = {
  describe: 'host_describe',
  openExternal: 'host_open_external',
  /** R3-2：Rust 解析接线（旧 `host:outline:build`，契约 #21；不新增 command 名）。 */
  outlineBuild: 'host_outline_build',
} as const

/** 桥里订阅的 event 名（与 `crates/ipc/src/events.rs` 一致；void 事件 payload 待实测）。 */
export const TAURI_HOST_EVENTS = {
  openRequested: 'host://files/open-requested',
  openDialogRequested: 'host://files/open-dialog-requested',
  saveRequested: 'host://files/save-requested',
  saveAsRequested: 'host://files/save-as-requested',
  exportRequested: 'host://files/export-requested',
  exportPdfRequested: 'host://files/export-pdf-requested',
  searchRequested: 'host://search/open-requested',
  focusModeRequested: 'host://view/focus-mode-requested',
  typewriterModeRequested: 'host://view/typewriter-mode-requested',
  closeDiscarded: 'host://files/close-discarded',
} as const

export interface TauriHostBridgeDeps {
  readonly invoke?: <T>(command: string, args?: InvokeArgs) => Promise<T>
  readonly listen?: <T>(event: string, handler: (payload: T) => void) => Promise<UnlistenFn>
}

/** `listen` 是异步的、取消函数是同步的：订阅完成前取消的补调 unlisten（与 file-service 同法）。 */
function subscribeEvent<T>(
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

/**
 * 建一份最小 Tauri 桥。`invoke`/`listen` 可注入（单测用假件；产品路径缺省走
 * `@tauri-apps/api` 真件，真件内部读 `window.__TAURI_INTERNALS__`）。
 */
export function createTauriHostBridge(deps: TauriHostBridgeDeps = {}): HostApi {
  const call = deps.invoke ?? ((command: string, args?: InvokeArgs) => invoke(command, args))
  const subscribe =
    deps.listen ??
    (<T>(event: string, handler: (payload: T) => void) =>
      listen<T>(event, (e) => handler(e.payload)))

  const files: HostFileBridge = {
    open: (defaultDir?: string): Promise<HostFileContent | null> =>
      call<HostFileContent | null>(TAURI_FILE_COMMANDS.open, { defaultDir: defaultDir ?? null }),

    save: (input: HostFileSaveInput): Promise<HostSaveOutcome> =>
      call<HostSaveOutcome>(TAURI_FILE_COMMANDS.save, toTauriSaveArgs(input)),

    saveHtml: (input: HostHtmlSaveInput): Promise<HostFileRef | null> =>
      call<HostFileRef | null>(TAURI_FILE_COMMANDS.saveHtml, { input }),

    exportPdf: (input: HostPdfSaveInput): Promise<HostFileRef | null> =>
      call<HostFileRef | null>(TAURI_FILE_COMMANDS.exportPdf, { input }),

    readText: (path: string): Promise<HostFileContent> =>
      call<HostFileContent>(TAURI_FILE_COMMANDS.readText, { path }),

    async initialFile(): Promise<HostFileContent | null> {
      try {
        return await call<HostFileContent | null>(TAURI_FILE_COMMANDS.initial)
      } catch {
        // `host_files_initial` 已由真壳注册（rust-host 287b044；M1 最小实现恒 None，argv/open-file 待
        // R1-5）。仍保留 catch→null：命令缺失/读盘失败时按「启动无自带文件」处理，不让启动链路
        // 报「打开失败」（限制见 README §9.2）。
        return null
      }
    },

    onOpenRequested: (listener: (file: HostFileContent) => void): (() => void) =>
      subscribeEvent<HostFileContent>(subscribe, TAURI_HOST_EVENTS.openRequested, listener),

    onOpenDialogRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.openDialogRequested, () => listener()),

    onSaveRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.saveRequested, () => listener()),

    onSaveAsRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.saveAsRequested, () => listener()),

    onExportRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.exportRequested, () => listener()),

    onExportPdfRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.exportPdfRequested, () => listener()),

    onSearchRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.searchRequested, () => listener()),

    onFocusModeRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.focusModeRequested, () => listener()),

    onTypewriterModeRequested: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.typewriterModeRequested, () => listener()),

    onCloseDiscarded: (listener: () => void): (() => void) =>
      subscribeEvent<unknown>(subscribe, TAURI_HOST_EVENTS.closeDiscarded, () => listener()),

    setDirtyCount(count: number): void {
      // 单向 command（真壳 287b044 起注册，AtomicU32 记账）：失败不抛给 UI（关窗确认尚未接，见 README §9）
      void call(TAURI_FILE_COMMANDS.setDirty, { count }).catch(() => undefined)
    },

    openExternal(url: string): Promise<void> {
      return call<void>(TAURI_HOST_COMMANDS.openExternal, { url })
    },
  }

  const outline: HostOutlineBridge = {
    build: (input): Promise<OutlineData> =>
      call<OutlineData>(TAURI_HOST_COMMANDS.outlineBuild, {
        tabId: input.tabId,
        text: input.text,
      }),
  }

  return {
    describe: (): Promise<HostInfo> => call<HostInfo>(TAURI_HOST_COMMANDS.describe),
    files,
    outline,
  }
}

let cachedBridge: HostApi | undefined

/**
 * 取 Tauri 最小桥（单例）：`main.tsx` / `App.tsx` 多处 `readHostBridge()` 拿到同一份。
 * 传 `deps` 时替换缓存（单测注入 invoke/listen 假件）；产品路径不传。
 */
export function getTauriHostBridge(deps?: TauriHostBridgeDeps): HostApi {
  if (!cachedBridge || deps) cachedBridge = createTauriHostBridge(deps)
  return cachedBridge
}

/** 仅单测用：清掉单例，避免用例之间互相污染。 */
export function resetTauriHostBridge(): void {
  cachedBridge = undefined
}
