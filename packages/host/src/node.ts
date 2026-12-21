/**
 * `@md-studio/host/node` —— 只有在 Node 里跑的宿主实现（Electron 主进程 / 单测）。
 *
 * 渲染层与浏览器预览包**不许** import 这个入口：它会带走 node:fs。
 * 跨运行时共用的只有 `@md-studio/host`（纯类型 contracts）。
 */
export { HostFileError, classifyFileErrorCode, toHostFileError } from './errors'
export type { HostFileErrorCode } from './errors'

export { createTextFileStore } from './text-file'
export type { TextFileStore, TextFileStoreDeps, TextFileStoreOptions } from './text-file'

export {
  MAX_PATH,
  baseName,
  dirName,
  isLongPath,
  isWindowsAbsolutePath,
  joinWindows,
  splitLongPrefix,
  toFileKey,
  toLongPath,
} from './windows-path'
export type { SplitLongPath } from './windows-path'

export {
  IGNORED_DIRECTORIES,
  isMarkdownFile,
  scanWorkspace,
} from './workspace-scan'
export type { ReadDirectory, ScanWorkspaceOptions } from './workspace-scan'

// 文件树写操作（M1-189）：规则单源是纯函数（可注入列目录），fs 执行器只做闸门 +
// 系统调用 + 错误归一。渲染层不直接碰这一层——六条通道由主进程 workspace-bridge 串行化。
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
export { createWorkspaceOps } from './workspace-node'
export type { TrashItem, WorkspaceOps, WorkspaceOpsDeps } from './workspace-node'
export { createSerialQueue } from './serial-queue'
export type { SerialQueue } from './serial-queue'

// 全局搜索的 Node 半边（M1-5）：遍历 + stat + 惰性读，喂引擎；真装配在
// apps/desktop 的 search-worker（worker 线程）。跳过判定单源在引擎，这里只供数。
export {
  collectNodeSearchFiles,
  createNodeSearch,
} from './search-node'
export type { NodeSearchDeps, NodeSearchEmit, NodeSearchJob } from './search-node'

// 工作区监听（M1-7）：纯逻辑（事件归一/自写忽略/去抖/会话簿记）可注入单测；
// fs.watch 的真装配在 apps/desktop 主进程（watch-bridge）。本文件无读文件接口——
// 监听路径不会读到内容（OneDrive 占位文件纪律），读走渲染层既有 readText 链路。
export {
  collectWatchDirs,
  createEventDebouncer,
  createSelfWriteGuard,
  createWatchSession,
  createWorkspaceWatcher,
} from './watch'
export type {
  RawWatchEvent,
  WatchEvent,
  WatchSession,
  WatcherDeps,
  WatcherHandle,
  WorkspaceWatcher,
} from './watch'

export {
  activateTab,
  activePathOf,
  closeTab,
  createTabsState,
  openDocument,
  tabKeyOf,
  tabOf,
} from './tabs'
export type { CloseResult, OpenResult, TabDocument, TabInfo, TabsState } from './tabs'

export { applyLineEndings, captureLineEndings } from './eol'
export type { CapturedLineEndings, LineEnding } from './eol'

// 本地图片协议（M0-16）：主进程持有一个白名单实例，协议处理器只服务这些目录。
export { createAssetWhitelist, resolveAssetRequest } from './asset-roots'
export type { AssetWhitelist } from './asset-roots'
export {
  ASSET_SCHEME,
  assetBaseUrl,
  assetRootKey,
  assetUrlToPath,
  resolveLocalAssetUrl,
} from './asset-url'

// 应用数据文件（M0-8）：设置与崩溃恢复日志落在 userData，走同步原子写。
export { readTextFileSync, writeTextFileSyncAtomic } from './app-data-file'
export type { AppDataFileOptions } from './app-data-file'
export { createSettingsFileStore } from './settings-file'
export type { SettingsFileStore } from './settings-file'
export { createJournalFileStore } from './journal-file'
export type { JournalFileStore } from './journal-file'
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
