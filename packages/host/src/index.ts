export type {
  FileContent,
  FileService,
  FileWatchEvent,
  FileWatchTargets,
  HostMenuItem,
  HostMenuSeparator,
  HostMenuSpec,
  HostMenuSubmenu,
  OpenFile,
  RendererHost,
  SaveResult,
  AttachmentImportInput,
  AttachmentWriteInput,
  AttachmentWriteResult,
  ClipboardImage,
  WorkspaceCreateInput,
  WorkspaceEntry,
  WorkspaceMutationResult,
  WorkspaceScan,
} from './contracts'

// M1-1 右键菜单：渲染层解析图片相对路径要用的 Windows 路径工具（纯函数）。
// baseName 由 M1-83 拖拽腿消费（从源文件名取扩展名），同样纯函数、无 fs。
export { baseName, dirName, isWindowsAbsolutePath, joinWindows } from './windows-path'

// 浏览器安全入口补多标签簿记（M0-7）：纯函数、不碰 fs，渲染层可直接用。
// 文件读写、扫描等 Node 能力仍只从 `@md-studio/host/node` 取。
export {
  activateTab,
  closeTab,
  createTabsState,
  openDocument,
  tabKeyOf,
  tabOf,
} from './tabs'
export type { CloseResult, OpenResult, TabDocument, TabInfo, TabsState } from './tabs'
export { toFileKey } from './windows-path'

// 工作区扫描上限（M1-194）：纯常量，宿主扫描拿它当缺省，渲染层「树已截断」提示
// 拿它说「少了什么」。数字单源，两处不许各写一份。
export { WORKSPACE_SCAN_MAX_DEPTH, WORKSPACE_SCAN_MAX_ENTRIES } from './workspace-limits'

// 换行保全（M0-7）：CM6 会把 CRLF 归一成 LF，保存前按原文件贴回去。
export { applyLineEndings, captureLineEndings } from './eol'
export type { CapturedLineEndings, LineEnding } from './eol'

// 设置（M0-6 起：侧栏宽度/折叠；M0-8 扩主题/自动保存/字号；M1-250 扩外观）。
// 校验与合并只有这一份：渲染层用 localStorage 或 main 进程经 IPC 的 userData 文件，
// 两条路径共用同一套夹范围逻辑。
export {
  DEFAULT_AUTOSAVE_INTERVAL_MS,
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_SETTINGS,
  DEFAULT_SHELL_STYLE,
  MAX_FONT_FAMILY_LENGTH,
  defaultStyleFor,
  normalizeFontFamily,
  DEFAULT_SIDEBAR_WIDTH,
  MAX_AUTOSAVE_INTERVAL_MS,
  MAX_EDITOR_FONT_SIZE,
  MAX_SIDEBAR_WIDTH,
  MIN_AUTOSAVE_INTERVAL_MS,
  MIN_EDITOR_FONT_SIZE,
  MIN_SIDEBAR_WIDTH,
  SETTINGS_VERSION,
  SIDEBAR_DEFAULT_WIDTHS,
  clampAutosaveInterval,
  clampEditorFontSize,
  clampSidebarWidth,
  createSettingsStore,
  defaultSettingsFor,
  normalizeStyle,
  normalizeThemeMode,
  parseSettings,
  parseSettingsReport,
  serializeSettings,
} from './settings'
export type {
  AutosaveSettings,
  EditorSettings,
  LastOpenDirs,
  SettingsBackend,
  SettingsPatch,
  SettingsProblem,
  SettingsReport,
  SettingsStore,
  ShellStyle,
  SidebarSettings,
  ThemeMode,
  WorkspaceSettings,
} from './settings'

// 最近打开（M1-157）：纯列表运算，上限/倒序/Windows 大小写不敏感去重都只有这一份。
// 菜单模型（apps/desktop/src/shared/app-menu.ts）引 `RECENT_FILES_LIMIT`，不许各写一个常量。
export {
  RECENT_FILES_LIMIT,
  hasRecentFile,
  normalizeRecentFiles,
  pushRecentFile,
  recentFileKey,
  removeRecentFile,
} from './recent-files'

// 崩溃恢复日志（M0-8）：纯模型，渲染层用类型 + 增删判定；落盘在 `./journal-file`（node 入口）。
export {
  JOURNAL_VERSION,
  emptyJournal,
  parseJournal,
  pendingRecoveries,
  removeJournalEntry,
  serializeJournal,
  upsertJournalEntry,
} from './journal'
export type { JournalEntry, JournalState } from './journal'

// 本地图片协议（M0-16）：URL 编解码与越界判定是纯函数，main 与渲染层共用同一套。
// 真正的文件读取与白名单实例在 main 进程（`./asset-roots` 从 node 入口取）。
export {
  ASSET_SCHEME,
  assetBaseUrl,
  assetRootKey,
  assetUrlToPath,
  resolveLocalAssetUrl,
} from './asset-url'

// 跨文件全局搜索引擎（M1-5）：纯函数 scanTexts，Node worker 与浏览器适配器
// 共用同一套匹配（读盘与匹配解耦，Chief 裁定）。事件形状单源在 ./contracts。
export {
  SEARCH_BATCH_SIZE,
  SEARCH_BINARY_SNIFF_CHARS,
  SEARCH_MAX_FILE_CHARS,
  SEARCH_MAX_HITS,
  SEARCH_MAX_MATCH_FILES,
  SEARCH_MAX_PREVIEW_CHARS,
  SEARCH_PROGRESS_EVERY,
  scanTexts,
} from './search-engine'
export type { ScanTextsEmit, ScanTextsOptions } from './search-engine'
export type {
  SearchEvent,
  SearchFileInput,
  SearchMatch,
  SearchRunOptions,
  SearchSession,
} from './contracts'
// 粘贴/拖拽图片落盘规则（M1-82 单源；M1-83/M1-84 复用，不另写一套命名与路径）：
// 目录 `assets/`、`image-YYYYMMDD-HHmmss-n.ext` 存在性递增、MIME 判不出落 .png、
// 相对路径与 asset-url 的 resolveLocalAssetUrl 互逆。纯函数，不碰 fs（写盘在 main）。
export {
  ATTACHMENT_DIR_NAME,
  DEFAULT_ATTACHMENT_EXTENSION,
  attachmentBaseName,
  attachmentDirectoryOf,
  attachmentExtensionFromFileName,
  attachmentExtensionFromMime,
  attachmentFileName,
  attachmentLinkSyntax,
  attachmentRelativeSrc,
  escapeAttachmentPathSegment,
  attachmentTimestamp,
  isAttachmentFileName,
  planAttachment,
  planNamedAttachment,
} from './attachment-policy'
export type {
  AttachmentExtension,
  AttachmentTarget,
  PlanAttachmentOptions,
  PlanNamedAttachmentOptions,
} from './attachment-policy'

export {
  judgeRemoteImageUrl,
  type RemoteImageJudgement,
  type RemoteImageRejectReason,
} from './remote-image-guard'

// 文件树写规则（M1-189 单源，M1-190 渲染层复用）：名字校验、撞名序号、根内判定都是纯函数，
// 不碰 fs（真执行器在 `./node` 的 `workspace-node`）。两处必须共用一套，否则输入期预校验
// 与提交期判定会给出不同结论。
export {
  INVALID_NAME_CHARS,
  hasEntryName,
  isWithinRoot,
  isWorkspaceRoot,
  uniqueEntryName,
  uniqueName,
  validateEntryName,
} from './workspace-mutation'
export type { ListEntryNames } from './workspace-mutation'

// 大纲引擎（M1-64）：主进程 worker 与渲染层 Web Worker 共用的同一份解析（纯函数，
// `loading` 空态只由渲染层调度器产出，引擎本体不产出）。
export { buildOutlineData, outlineKeyOf } from './outline'
export type { OutlineData, OutlineEmptyState, OutlineEntry } from './outline'
