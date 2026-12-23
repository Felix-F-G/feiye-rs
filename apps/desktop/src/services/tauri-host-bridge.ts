/**
 * Tauri 最小宿主桥（R1-9 / R1-2，M1 接线）。
 *
 * 作用：`readHostBridge()` 在 Tauri 下返回这份对象，形状是 `HostApi`（`shared/api.ts`），
 * 已接分组（R1-9 / R3-2 / R4-1a）：
 * - `files`：open/save/saveHtml/exportPdf/readText/initialFile + 10 条事件订阅 +
 *   setDirtyCount + openExternal；
 * - `describe`：`host_describe`（设置面板版本行 / 自检面板用）；
 * - `outline`：`host_outline_build`（R3-2 Rust 解析接线；`App.tsx` 的
 *   `readHostBridge()?.outline ?? null` 自动选 Rust 解析；失败时 outline-async 走同步 TS 兜底）；
 * - `platform` / `settings` / `shell`（R4-1a）：首帧同步值来自 `window.__FEIYE_BOOT__`
 *   （Tauri `initialization_script` 注入；`readBoot()`）：`platform` 原值、`settings.snapshot()`
 *   原文、`shell.mica`；`settings.read/write/flush` → `host_settings_*`、`shell.reportTitlebarColors`
 *   → `host_shell_report_titlebar`；无 boot 时 platform undefined / snapshot null / mica false；
 * - `journal`（R4-1a）：`read/write/clear/flush` → `host_journal_*`（`App.tsx` 崩溃恢复/exit flush
 *   既有逻辑通用，桥接即可）；
 * 其余分组（workspace/assets/remoteImage/contextMenu/watch/search/diag/attachment/startup/
 * clipboard/close/appMenu/appInfo）保持 undefined → 渲染层按既有「无桥」分支降级（README §9）。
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
import type {
  AttachmentImportInput,
  AttachmentWriteInput,
  AttachmentWriteResult,
  ClipboardImage,
  HostMenuSpec,
  JournalEntry,
  OutlineData,
  SearchEvent,
  SettingsProblem,
  WorkspaceCreateInput,
  WorkspaceMutationResult,
  WorkspaceScan,
} from '@md-studio/host'
import type { HostDiagEntry } from '../shared/diag'
import type {
  HostApi,
  HostAppInfoBridge,
  HostAppMenuBridge,
  HostAppMenuInvokeRequest,
  HostAppMenuInvokeResult,
  HostAssetBridge,
  HostAttachmentBridge,
  HostClipboardBridge,
  HostCloseAnswer,
  HostCloseBridge,
  HostClosePromptEvent,
  HostContextMenuBridge,
  HostDiagBridge,
  HostFileBridge,
  HostFileContent,
  HostFileRef,
  HostFileSaveInput,
  HostHtmlSaveInput,
  HostInfo,
  HostJournalBridge,
  HostOutlineBridge,
  HostPdfSaveInput,
  HostSaveOutcome,
  HostRemoteImageBridge,
  HostSearchBridge,
  HostSearchStartInput,
  HostSettingsBridge,
  HostShellBridge,
  HostStartupBridge,
  HostWatchBridge,
  HostWatchEvent,
  HostWatchTargets,
  HostWorkspaceBridge,
  RemoteImageResult,
} from '../shared/api'
import { readBoot } from './boot'
import { TAURI_FILE_COMMANDS, toTauriSaveArgs } from './tauri-file-service'

/** 桥里用到的、不属于 files 组的 command 名（与 `crates/ipc/src/commands.rs` 一致）。 */
export const TAURI_HOST_COMMANDS = {
  describe: 'host_describe',
  openExternal: 'host_open_external',
  /** R3-2：Rust 解析接线（旧 `host:outline:build`，契约 #21；不新增 command 名）。 */
  outlineBuild: 'host_outline_build',
  /** R4-1a：设置/journal 桥（命令名以 `crates/ipc/src/commands.rs` 为准）。 */
  settingsRead: 'host_settings_read',
  settingsWrite: 'host_settings_write',
  settingsFlush: 'host_settings_flush',
  journalRead: 'host_journal_read',
  journalWrite: 'host_journal_write',
  journalClear: 'host_journal_clear',
  journalFlush: 'host_journal_flush',
  shellTitlebar: 'host_shell_report_titlebar',
  /** R4-1b：附件/图片白名单（命令名以 `crates/ipc/src/commands.rs` 为准）。 */
  attachmentSave: 'host_attachment_save',
  attachmentImport: 'host_attachment_import',
  attachmentReadClipboardImage: 'host_attachment_read_clipboard_image',
  assetsSync: 'host_assets_sync',
  /** R4-2b：全局搜索（命令名以 `crates/ipc/src/commands.rs` 为准；start 平铺、cancel {generation}）。 */
  searchStart: 'host_search_start',
  searchCancel: 'host_search_cancel',
  /** R4-1c：关窗/菜单/应用菜单/外壳/诊断/启动/身份/剪贴板（命令名按 crates/ipc 逐字）。 */
  closeAnswer: 'host_close_answer',
  appmenuInvoke: 'host_appmenu_invoke',
  windowIsFullscreen: 'host_window_is_fullscreen',
  menuPopup: 'host_menu_popup',
  menuCopyText: 'host_menu_copy_text',
  menuOpenPath: 'host_menu_open_path',
  menuShowItemInFolder: 'host_menu_show_item_in_folder',
  menuCopyImage: 'host_menu_copy_image',
  menuWriteClipboardHtml: 'host_menu_write_clipboard_html',
  diagReport: 'host_diag_report',
  diagReportMain: 'host_diag_report_main',
  diagOpenLogs: 'host_diag_open_logs',
  diagLogsPath: 'host_diag_logs_path',
  startupMark: 'host_startup_mark',
  appVersion: 'host_app_version',
  clipboardReadText: 'host_clipboard_read_text',
  /** R4-1b2：工作区 9 命令（命令名按 crates/ipc；入参按 f4f4ec3 平铺）。 */
  workspaceChoose: 'host_workspace_choose',
  workspaceScan: 'host_workspace_scan',
  workspaceRead: 'host_workspace_read',
  workspaceSetRoot: 'host_workspace_set_root',
  workspaceCreateFile: 'host_workspace_create_file',
  workspaceCreateFolder: 'host_workspace_create_folder',
  workspaceRename: 'host_workspace_rename',
  workspaceTrash: 'host_workspace_trash',
  workspaceDeleteHard: 'host_workspace_delete_hard',
  /** R4-2：远程图代取 + 工作区监听（命令名按 crates/ipc）。 */
  remoteImageFetch: 'host_remote_image_fetch',
  watchSync: 'host_watch_sync',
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
  /** R4-1a：多窗口设置同步（契约 #14；单窗口可延后，桥先订阅不炸）。 */
  settingsChanged: 'host://settings/changed',
  /** R4-2b：全局搜索批次/进度/终态事件（payload `SearchEvent`，含 generation；既有事件 #9）。 */
  searchBatch: 'host://search/batch',
  /** R4-1c：关窗确认/应用菜单意图/最近缺失/全屏变化（crates/ipc/src/events.rs）。 */
  closePrompt: 'host://close/prompt',
  appmenuRequested: 'host://appmenu/requested',
  appmenuRecentMissing: 'host://appmenu/recent-missing',
  windowFullscreenChanged: 'host://window/fullscreen-changed',
  /** R4-2：外部变更/监听降级（crates/ipc/src/events.rs）。 */
  watchExternalChange: 'host://watch/external-change',
  watchDegraded: 'host://watch/degraded',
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

  // R4-1a：首帧同步值来自 `window.__FEIYE_BOOT__`（Tauri initialization_script 注入；无 boot 腿 undefined/null/false）。
  // 在桥创建时读一次：`main.tsx` 在首帧前创建/读取桥，boot 由壳在页面脚本前写好。
  const boot = readBoot()

  const settings: HostSettingsBridge = {
    snapshot: (): string | null => boot?.settings ?? null,
    read: (): Promise<{ readonly raw: string | null; readonly problem: SettingsProblem }> =>
      call<{ raw: string | null; problem: SettingsProblem }>(TAURI_HOST_COMMANDS.settingsRead),
    write: (raw: string): Promise<string> =>
      call<string>(TAURI_HOST_COMMANDS.settingsWrite, { raw }),
    onChanged: (listener: (raw: string) => void): (() => void) =>
      subscribeEvent<string>(subscribe, TAURI_HOST_EVENTS.settingsChanged, (raw) => listener(raw)),
    // 单向（旧 send）：退出路径同步落盘；火后不管，失败不抛给 UI（与旧语义一致）
    flush: (raw: string): void => {
      void call<void>(TAURI_HOST_COMMANDS.settingsFlush, { raw }).catch(() => undefined)
    },
  }

  const journal: HostJournalBridge = {
    read: (): Promise<readonly JournalEntry[]> =>
      call<JournalEntry[]>(TAURI_HOST_COMMANDS.journalRead),
    // 返回 void（Tauri `()` 序列化为 null；`HostJournalBridge` 契约是 Promise<void>）
    write: async (entries: readonly JournalEntry[]): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.journalWrite, { entries })
    },
    clear: async (): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.journalClear)
    },
    // 单向（旧 send）：退出路径同步原子写；火后不管
    flush: (entries: readonly JournalEntry[]): void => {
      void call<void>(TAURI_HOST_COMMANDS.journalFlush, { entries }).catch(() => undefined)
    },
  }

  // R4-1b：附件组（贴图/拖图落盘走 Rust；pathForFile 仍占位——Tauri 拖放路径数组 R4-1c）
  const attachment: HostAttachmentBridge = {
    save: (input: AttachmentWriteInput): Promise<AttachmentWriteResult> =>
      // bytes 走 JSON 数字数组（与 tauri-file-service.saveAttachment 同一形态；大字节传输待真机）
      call<AttachmentWriteResult>(TAURI_HOST_COMMANDS.attachmentSave, {
        input: { ...input, bytes: Array.from(input.bytes) },
      }),
    importFromPath: (input: AttachmentImportInput): Promise<AttachmentWriteResult> =>
      call<AttachmentWriteResult>(TAURI_HOST_COMMANDS.attachmentImport, { input }),
    // Tauri 2 无 File.path/webUtils.getPathForFile 等价物：占位空串 → App 退回读字节走 saveAttachment（R4-1c/拖放）
    pathForFile: (): string => '',
    // 剪贴板取图兜底：平台未接时 Rust 明确 Err → 静默 null（App 按普通粘贴继续，不吞事件）
    readClipboardImage: async (): Promise<ClipboardImage | null> => {
      try {
        return await call<ClipboardImage | null>(TAURI_HOST_COMMANDS.attachmentReadClipboardImage)
      } catch {
        return null
      }
    },
  }

  // R4-1b：本地图片协议白名单（`md-asset://` 协议本身归 R4-2；这里只把打开文档路径同步给宿主）
  const assets: HostAssetBridge = {
    sync: (docPaths: readonly string[]): void => {
      // 单向：失败静默（与旧 assets.sync send 同语义）
      void call<void>(TAURI_HOST_COMMANDS.assetsSync, { docPaths: [...docPaths] }).catch(
        () => undefined,
      )
    },
  }

  // R4-2b：全局搜索桥（Rust 后台线程串行/取消文件边界；start 平铺入参、cancel {generation}、
  // 事件 host://search/batch payload=SearchEvent）。generation 过滤/终态/空 root 本地 done 由
  // `createTauriSearchService`（复用 `createElectronSearchService` 同一套桥语义）处理。
  const search: HostSearchBridge = {
    start: async (input: HostSearchStartInput): Promise<void> => {
      // 平铺（Rust 3eb5658：{ generation, query, caseSensitive?, word?, regex?, root }）
      await call<void>(TAURI_HOST_COMMANDS.searchStart, { ...input })
    },
    cancel: (generation: number): void => {
      // 单向；失败静默（与旧 send 同语义）
      void call<void>(TAURI_HOST_COMMANDS.searchCancel, { generation }).catch(() => undefined)
    },
    onEvent: (listener: (event: SearchEvent) => void): (() => void) =>
      subscribeEvent<SearchEvent>(subscribe, TAURI_HOST_EVENTS.searchBatch, (event) => listener(event)),
  }

  // R4-1c：关窗确认桥（Rust 未落时命令/事件未注册：订阅不炸、answer reject 由调用方按旧语义处理；
  // App 的 closeConfirm 端口/状态机原有，这里只桥接）
  const close: HostCloseBridge = {
    onPrompt: (listener: (event: HostClosePromptEvent) => void): (() => void) =>
      subscribeEvent<HostClosePromptEvent>(subscribe, TAURI_HOST_EVENTS.closePrompt, (event) =>
        listener(event),
      ),
    answer: async (choice: HostCloseAnswer): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.closeAnswer, { choice })
    },
  }

  // R4-1c：单入口应用菜单桥（invoke 顶栏下拉/菜单项；事件 = 原生菜单/菜单栏意图/最近缺失/全屏变化）
  const appMenu: HostAppMenuBridge = {
    invoke: (request: HostAppMenuInvokeRequest): Promise<HostAppMenuInvokeResult> =>
      call<HostAppMenuInvokeResult>(TAURI_HOST_COMMANDS.appmenuInvoke, { ...request }),
    onRequested: (listener: (request: HostAppMenuInvokeRequest) => void): (() => void) =>
      subscribeEvent<HostAppMenuInvokeRequest>(
        subscribe,
        TAURI_HOST_EVENTS.appmenuRequested,
        (event) => listener(event),
      ),
    onRecentMissing: (listener: (path: string) => void): (() => void) =>
      subscribeEvent<{ path: string }>(
        subscribe,
        TAURI_HOST_EVENTS.appmenuRecentMissing,
        (event) => listener(event.path),
      ),
    isFullScreen: (): Promise<boolean> => call<boolean>(TAURI_HOST_COMMANDS.windowIsFullscreen),
    onFullScreenChanged: (listener: (fullscreen: boolean) => void): (() => void) =>
      subscribeEvent<{ fullscreen: boolean }>(
        subscribe,
        TAURI_HOST_EVENTS.windowFullscreenChanged,
        (event) => listener(event.fullscreen),
      ),
  }

  // R4-1c：右键菜单 6 条（host_menu_*；Tauri 下自绘/原生实现待 Rust，桥先接）
  const contextMenu: HostContextMenuBridge = {
    popup: (items: readonly HostMenuSpec[]): Promise<string | null> =>
      call<string | null>(TAURI_HOST_COMMANDS.menuPopup, { items: [...items] }),
    copyText: async (text: string): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.menuCopyText, { text })
    },
    openPath: async (path: string): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.menuOpenPath, { path })
    },
    showItemInFolder: async (path: string): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.menuShowItemInFolder, { path })
    },
    copyImageToClipboard: async (path: string): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.menuCopyImage, { path })
    },
    writeClipboardHtml: async (html: string, text: string): Promise<void> => {
      await call<void>(TAURI_HOST_COMMANDS.menuWriteClipboardHtml, { html, text })
    },
  }

  // R4-1c：诊断桥（report/reportMain 单向火后不管；openLogsDir/logsPath 走 invoke）
  const diag: HostDiagBridge = {
    report: (entry: HostDiagEntry): void => {
      void call<void>(TAURI_HOST_COMMANDS.diagReport, { ...entry }).catch(() => undefined)
    },
    reportMain: (entry: HostDiagEntry): void => {
      void call<void>(TAURI_HOST_COMMANDS.diagReportMain, { ...entry }).catch(() => undefined)
    },
    openLogsDir: (): Promise<boolean> => call<boolean>(TAURI_HOST_COMMANDS.diagOpenLogs),
    logsPath: (): Promise<string> => call<string>(TAURI_HOST_COMMANDS.diagLogsPath),
  }

  // R4-1c：启动计时（单向；firstFrame → 'first-frame'，Rust StartupMark kebab-case）
  const startup: HostStartupBridge = {
    mark: (mark, doc): void => {
      const markArg = mark === 'firstFrame' ? 'first-frame' : mark
      void call<void>(TAURI_HOST_COMMANDS.startupMark, {
        mark: markArg,
        ...(doc ? { doc } : {}),
      }).catch(() => undefined)
    },
  }

  const appInfo: HostAppInfoBridge = {
    version: (): Promise<string> => call<string>(TAURI_HOST_COMMANDS.appVersion),
  }

  // R4-1c：剪贴板纯文本——同步 reader seam 不硬改（旧 sendSync；Tauri invoke 异步）：
  // `readTextSync` 暂占位 ''；`readText` 异步命令已接（供后续 seam 异步化/缓存回填）。
  let clipboardCache = ''
  const clipboard: HostClipboardBridge & { readText(): Promise<string> } = {
    readTextSync: (): string => clipboardCache,
    readText: async (): Promise<string> => {
      try {
        clipboardCache = await call<string>(TAURI_HOST_COMMANDS.clipboardReadText)
        return clipboardCache
      } catch {
        return ''
      }
    },
  }

  // R4-1b2：工作区桥（9 命令，Rust f4f4ec3 入参平铺；root 是 Tauri 搜索/文件树/CRUD 的前置）。
  // choose 成功时 Rust 内部同时登记写通道根；setRoot 单向（null 清根）；写操作不吃渲染层传的根。
  const workspace: HostWorkspaceBridge = {
    choose: (defaultDir?: string): Promise<string | null> =>
      call<string | null>(TAURI_HOST_COMMANDS.workspaceChoose, { defaultDir: defaultDir ?? null }),
    scan: (root: string): Promise<WorkspaceScan> =>
      call<WorkspaceScan>(TAURI_HOST_COMMANDS.workspaceScan, { root }),
    readText: (path: string): Promise<HostFileContent> =>
      call<HostFileContent>(TAURI_HOST_COMMANDS.workspaceRead, { path }),
    setRoot: (root: string | null): void => {
      // 单向：失败静默（与旧 send 同语义）
      void call<void>(TAURI_HOST_COMMANDS.workspaceSetRoot, { root }).catch(() => undefined)
    },
    createFile: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      call<WorkspaceMutationResult>(TAURI_HOST_COMMANDS.workspaceCreateFile, { ...input }),
    createFolder: (input: WorkspaceCreateInput): Promise<WorkspaceMutationResult> =>
      call<WorkspaceMutationResult>(TAURI_HOST_COMMANDS.workspaceCreateFolder, { ...input }),
    rename: (path: string, name: string): Promise<WorkspaceMutationResult> =>
      call<WorkspaceMutationResult>(TAURI_HOST_COMMANDS.workspaceRename, { path, name }),
    trash: (path: string): Promise<WorkspaceMutationResult> =>
      call<WorkspaceMutationResult>(TAURI_HOST_COMMANDS.workspaceTrash, { path }),
    deleteHard: (path: string): Promise<WorkspaceMutationResult> =>
      call<WorkspaceMutationResult>(TAURI_HOST_COMMANDS.workspaceDeleteHard, { path }),
  }

  // R4-2：远程图代取桥（host_remote_image_fetch { url }；Rust bytes=Vec<u8> → JSON number[]，
  // 这里转回 Uint8Array<ArrayBuffer>（RemoteImageResult 契约；可直接作 Response BodyInit）。
  // 失败形状 ok:false + reason 原样返回、不 reject（URL 判定/guard 在宿主侧逐跳做）。
  const remoteImage: HostRemoteImageBridge = {
    fetch: async (url: string): Promise<RemoteImageResult> => {
      type WireRemoteImageResult = Omit<RemoteImageResult, 'bytes'> & { bytes?: number[] | Uint8Array }
      const result = await call<WireRemoteImageResult>(TAURI_HOST_COMMANDS.remoteImageFetch, { url })
      const bytes =
        result.bytes === undefined
          ? undefined
          : result.bytes instanceof Uint8Array
            ? result.bytes
            : Uint8Array.from(result.bytes)
      return { ...result, ...(bytes === undefined ? {} : { bytes }) } as RemoteImageResult
    },
  }

  // R4-2：工作区监听桥（与 tauri-file-service.watchDocs/onWatchEvent/onWatchDegraded 同命令/事件；
  // 该 fileService 已供 App 消费；本组供 readHostBridge()?.watch 语义对齐 Electron）。
  const watch: HostWatchBridge = {
    sync: (targets: HostWatchTargets): void => {
      void call<void>(TAURI_HOST_COMMANDS.watchSync, {
        targets: { root: targets.root, files: [...targets.files] },
      }).catch(() => undefined)
    },
    onExternalChange: (listener: (event: HostWatchEvent) => void): (() => void) =>
      subscribeEvent<HostWatchEvent>(
        subscribe,
        TAURI_HOST_EVENTS.watchExternalChange,
        (event) => listener(event),
      ),
    onDegraded: (listener: (reason: string) => void): (() => void) =>
      subscribeEvent<string>(subscribe, TAURI_HOST_EVENTS.watchDegraded, (reason) =>
        listener(reason),
      ),
  }

  const shell: HostShellBridge = {
    mica: boot?.mica === true,
    // 单向：标题栏色上报；R4-1c 前命令未注册 → 静默失败（不抛给 UI）
    reportTitlebarColors: (colors): void => {
      void call<void>(TAURI_HOST_COMMANDS.shellTitlebar, {
        color: colors.color,
        symbolColor: colors.symbolColor,
      }).catch(() => undefined)
    },
  }

  return {
    describe: (): Promise<HostInfo> => call<HostInfo>(TAURI_HOST_COMMANDS.describe),
    files,
    outline,
    platform: boot?.platform,
    settings,
    journal,
    shell,
    attachment,
    assets,
    search,
    close,
    appMenu,
    contextMenu,
    diag,
    startup,
    appInfo,
    clipboard,
    workspace,
    remoteImage,
    watch,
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
