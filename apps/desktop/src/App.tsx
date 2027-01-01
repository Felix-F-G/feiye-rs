import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { EditorState } from '@codemirror/state'
import {
  applyFontFamily,
  applyFontFamilyForActiveCell,
  applyInlineFormatForActiveCell,
  CELL_EDIT_KEEP_ATTR,
  CELL_EDIT_SOFT_KEEP_ATTR,
  commandByName,
  currentKeymapPlatform,
  flushActiveTableCellEdit,
  isCellEditActive,
} from '@md-studio/editor-core'
import type { FindSnapshot, MenuSpec } from '@md-studio/editor-core'
import type {
  AttachmentWriteResult,
  CapturedLineEndings,
  JournalEntry,
  OpenFile,
  SaveResult,
  SearchMatch,
  SettingsProblem,
  WorkspaceEntry,
  WorkspaceMutationResult,
} from '@md-studio/host'
import {
  applyLineEndings,
  attachmentLinkSyntax,
  captureLineEndings,
  clampAutosaveInterval,
  clampEditorFontSize,
  clampSidebarWidth,
  closeTab,
  dirName,
  attachmentExtensionFromFileName,
  isAttachmentFileName,
  JOURNAL_VERSION,
  MAX_AUTOSAVE_INTERVAL_MS,
  MAX_EDITOR_FONT_SIZE,
  MAX_SIDEBAR_WIDTH,
  MIN_AUTOSAVE_INTERVAL_MS,
  MIN_EDITOR_FONT_SIZE,
  MIN_SIDEBAR_WIDTH,
  pendingRecoveries,
  pushRecentFile,
  recentFileKey,
  removeRecentFile,
  serializeSettings,
  tabKeyOf,
  tabOf,
  toFileKey,
  type TabsState,
  type ThemeMode,
  type WorkspaceSettings,
} from '@md-studio/host'
import {
  autosaveGateOpen,
  createInitialStore,
  editorReducer,
  type DocumentState,
} from '@renderer/app-store'
import { CloseConfirmDialog } from '@renderer/close-confirm/CloseConfirmDialog'
import { OverwriteConfirmDialog } from '@renderer/close-confirm/OverwriteConfirmDialog'
import { FontPromptDialog } from './FontPromptDialog'
import {
  closeSaveTargetsOf,
  runCloseSaveSequence,
  type CloseSaveStatus,
  type CloseSaveTarget,
} from '@renderer/close-confirm/sequence'
import {
  abortCloseSave,
  beginCloseSave,
  closeCloseConfirm,
  dismissCloseConfirm,
  failCloseSave,
  IDLE_CLOSE_CONFIRM,
  openCloseConfirm,
  revertCloseSave,
  type CloseConfirmState,
} from '@renderer/close-confirm/state'
import type { HostCloseAnswer, HostFileContent } from './shared/api'
// m1-306：mac 原生菜单把编辑器命令按 id 推回渲染层，这里按同一张表判「是不是编辑器命令」。
import { isEditorCommandId } from './shared/editor-command-menu'
// M1-14 0.5.2：顶栏（窗口标题栏）左上角应用图标。32px 源放 16px CSS 盒：
// dpr 1.25 下实际占 20 设备像素，16px 源会被上采样拉虚，32→20 下采样保清晰（Chief 判据「125% 不虚」）。
import barIconUrl from '../resources/icon-32.png?url'
import { createAutosave, type AutosaveController } from '@renderer/editor/autosave'
import {
  NO_STARTUP_DOCUMENT,
  markStartupDocument,
  startupDocIdentity,
} from '@renderer/services/startup-timings'
import { describeRecovery, projectJournal, recoveryHeadline } from '@renderer/editor/journal-sync'
import {
  clearSaveFailure,
  describeSaveFailures,
  recordSaveFailure,
  retrySaveLabel,
  saveFailureEntries,
  type SaveFailures,
} from '@renderer/editor/save-failures'
import { MarkdownEditor, type MarkdownEditorHandle } from '@renderer/editor/MarkdownEditor'
import { logModeSwitchStart } from '@renderer/services/mode-switch-diag'
import { anchorSlugOf, anchorTargetFrom } from '@renderer/editor/anchor-link'
import { FindPanel } from '@renderer/find/FindPanel'
import { EfficiencyGuide } from '@renderer/guide/EfficiencyGuide'
import { frontMatterWarning, type FrontMatterWarning } from '@renderer/editor/frontmatter-warning'
import { countWords } from '@renderer/editor/word-count'
import {
  buildOutlineView,
  currentOutlineKey,
  emptyOutlineView,
  type OutlineEntry,
  type OutlineView,
} from '@renderer/outline/outline-model'
import { OutlinePanel } from '@renderer/outline/OutlinePanel'
import { createOutlineScheduler, type OutlineScheduler } from '@renderer/outline/outline-async'
import OutlineWorker from '@renderer/outline/outline.worker?worker'
import { GlobalSearchPanel } from '@renderer/search/GlobalSearchPanel'
import { createServices } from '@renderer/services'
import { showSidebarLabel, themeKeyHint } from '@renderer/services/key-hints'
import { traceAppearance, traceDocument } from '@renderer/services/action-trace'
import { FileTree, type TreeInlineEdit } from '@renderer/tree/FileTree'
import { TreeConfirm, type TreeConfirmState } from '@renderer/tree/TreeConfirm'
import { TreeMenu, type TreeMenuTarget } from '@renderer/tree/TreeMenu'
import { TreeTruncationNotice } from '@renderer/tree/TreeTruncationNotice'
import { detectScanTruncation } from '@renderer/tree/scan-truncation'
import {
  ancestorsOf,
  findEntry,
  followRename,
  initialSelection,
  isUnderPath,
  nearestVisiblePath,
  visibleRows,
} from '@renderer/tree/tree-crud'
import { OverflowMenu, type OverflowEntry } from '@renderer/OverflowMenu'
import { FormatMenu } from '@renderer/FormatMenu'
import { QuickOpenPanel } from '@renderer/quick-open/QuickOpenPanel'
import { flattenWorkspaceFiles } from '@renderer/quick-open/filter'
import { AppMenuBar, type AppMenuInvokeRequest } from '@renderer/AppMenuBar'
import { CommandPalette, isPaletteShortcut } from '@renderer/CommandPalette'
import { AboutDialog } from '@renderer/AboutDialog'
import { computeOverflowCollapse } from '@renderer/services/overflow-menu'
import { openFindReplace } from '@renderer/services/find-entry'
import { OVERFLOW_COLLAPSE_ORDER, groupStartOf, keepOf } from '@renderer/services/command-layout'
import {
  ExportHtmlIcon,
  ExportPdfIcon,
  FindIcon,
  FolderIcon,
  FormatIcon,
  MoreIcon,
  OpenIcon,
  SaveIcon,
  SettingsIcon,
  ViewCaretIcon,
  ViewIcon,
  type CommandIcon,
} from '@renderer/command-icons'
import {
  resolveShellStyle,
  SHELL_COMMAND_GAP,
  SHELL_COMMAND_GROUP_GAP,
  type ShellStyle,
} from './shared/shell'
import { applyShellMetrics } from '@renderer/services/shell-metrics'
import { readHostPlatform } from '@renderer/services/shell-platform'
import { DOCUMENT_DROP_OPEN } from './shared/documents'
import { PRODUCT_DISPLAY_NAME } from './shared/product'
import { historyFor, notesFor, type AboutHistoryEntry } from './shared/release-notes'
import { VIRTUAL_WORKSPACE_ROOT } from '@renderer/services/virtual-workspace'
import { formatRelative } from '@renderer/relative-time'
import { createMenuHost } from '@renderer/services/menu-host'
import { ContextMenu } from './ContextMenu'
import { installCloseGuard } from '@renderer/services/close-guard'
import { installExitFlush } from '@renderer/services/exit-flush'
import { describeHostError, hasNativeFiles, readHostBridge } from '@renderer/services/electron-file-service'
import { classifyDropPaths, installTauriDragDrop } from '@renderer/services/tauri-drag-drop'
import { hasTauriHost } from '@renderer/services/tauri-file-service'
import { createSettingsRuntime, resolveTheme } from '@renderer/settings/settings-runtime'
import { AppVersionRow } from '@renderer/settings/AppVersionRow'
import { SelfCheckPanel } from '@renderer/self-check/SelfCheckPanel'
import { ResetSettingsDialog } from '@renderer/settings/ResetSettingsDialog'
import { resetSettingsToDefaults } from '@renderer/settings/reset-settings'
import {
  createBuildPhaseStatsBridge,
  createContextMenuBridge,
  createDecorationBuildStatsBridge,
  createOpenDocumentBridge,
  createOpenDocumentWithFragmentBridge,
  createPendingBlocksBridge,
  createReloadFromDiskBridge,
  createScrollRestoreCountersBridge,
  createViewportBridge,
  createWorkspaceBridge,
  installTestBridge,
  isE2E,
} from '@renderer/testing/test-bridge'
import { armExportProxyFetch, disarmExportProxyFetch } from '@renderer/services/export-proxy-seam'


// M1-82/M1-83 图片附件两条腿的「请先保存」文案（模块级：不参与 useCallback 依赖）
/**
 * R7-6 2.1.1 字体设置（预设 + 自定义）：
 * - 正文字体/代码字体：下拉只列预设 + 「自定义…」；自定义值从输入框输入。
 * - 选中文字后改「正文字体」= 只给选区包行内字体 span（`applyFontFamily`），不改整篇设置；
 *   无选区 = 改全局设置（`--md-font-family`，整篇生效）。代码字体始终是全局设置（代码块）。
 * - 选区字体：预设来自右键「格式 → 字体」；设置面板里选/自定义同样按选区/整篇分流。
 */
const BODY_FONT_PRESETS: readonly { readonly value: string; readonly label: string }[] = [
  { value: '', label: '默认（主题字体）' },
  { value: 'Microsoft YaHei', label: '微软雅黑' },
  { value: 'SimSun', label: '宋体' },
  { value: 'SimHei', label: '黑体' },
  { value: 'KaiTi', label: '楷体' },
  { value: 'DengXian', label: '等线' },
  { value: 'PingFang SC', label: '苹方' },
  { value: 'Songti SC', label: '宋体-简' },
  { value: 'Heiti SC', label: '黑体-简' },
  { value: 'Segoe UI', label: 'Segoe UI' },
  { value: 'Helvetica Neue', label: 'Helvetica Neue' },
]
const CODE_FONT_PRESETS: readonly { readonly value: string; readonly label: string }[] = [
  { value: '', label: '默认（主题字体）' },
  { value: 'Consolas', label: 'Consolas' },
  { value: 'Cascadia Code', label: 'Cascadia Code' },
  { value: 'SF Mono', label: 'SF Mono' },
  { value: 'Menlo', label: 'Menlo' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono' },
  { value: 'Courier New', label: 'Courier New' },
]
const CUSTOM_FONT_OPTION = '__custom__'

/** 当前字体值 → 下拉选项值：预设/空＝自身；其余（自定义串）＝`__custom__`。 */
function fontSelectValue(
  value: string,
  presets: readonly { readonly value: string }[],
): string {
  if (value === '' || presets.some((preset) => preset.value === value)) return value
  return CUSTOM_FONT_OPTION
}

const UNSAVED_PASTE_IMAGE = '请先保存文档，再粘贴图片（附件要写在文档同目录的 assets/ 里）'
const UNSAVED_DROP_IMAGE = '请先保存文档，再拖入图片（附件要写在文档同目录的 assets/ 里）'
const UNSAVED_DROP_ATTACHMENT =
  '请先保存文档，再拖入文件（附件要写在文档同目录的 assets/ 里）'
/** M1-215 P7（B12）：「最近」块最多几行（空态那份「最近打开」也取 3，同一条口径）。 */
const RECENT_SHOWN_LIMIT = 3

/**
 * #W765：格内编辑面的 DOM 选择器（Core `table-edit.ts` 的 `TABLE_CELL_EDITOR_CLASS` 同串，
 * 该常量与 `activeCellEditor()` 都未从包根导出）。只用来「把焦点交回格内」，不碰内容；
 * `App.cell-inline-command.test.tsx` 用同一串取编辑面，Core 改类名时本层测试当场红。
 */
const CELL_EDITOR_SELECTOR = 'textarea.md-table-cell-editor'

/**
 * 搜索命中跳转的绝对路径拼装（M1-5，Electron 分支）：命中 path 是工作区相对路径
 * 且统一正斜杠（contracts.ts 冻结口径），工作区根是 Windows 绝对路径——反斜杠化后
 * 按根是否带尾分隔符拼。文件层按 Windows 假设（AGENTS 环境事实），不做 POSIX 分支。
 */
function joinWorkspacePath(root: string, relativePath: string): string {
  const normalized = relativePath.replace(/\//g, '\\')
  return /[\\/]$/.test(root) ? `${root}${normalized}` : `${root}\\${normalized}`
}

/**
 * 只取路径末段（M1-169 空态「最近打开」的显示名）：空态只报文件名，完整路径
 * 挂在按钮 title 上。Windows 反斜杠与正斜杠都可能出现，这里两种都切。
 */
function baseNameOf(path: string): string {
  const parts = path.split(/[\\/]/)
  const last = parts[parts.length - 1]
  return last !== undefined && last.length > 0 ? last : path
}

/** 大纲随输入更新但要防抖：解析整篇文档放到每次停顿之后，不阻塞键入。 */
const OUTLINE_DEBOUNCE_MS = 180

/** M1-238 状态栏字数的输入防抖：票面写死 300ms，不逐键重算（切标签另走立即刷新）。 */
const WORD_COUNT_DEBOUNCE_MS = 300

/** 崩溃恢复日志的写入防抖：跟 Outline 一样，停顿才落盘，键入路径不碰 IPC。 */
const JOURNAL_DEBOUNCE_MS = 1000

/**
 * M1-195 手动刷新的在飞最短可见时长（#W27 D2）：只延迟「钮回常态」，不延迟 scan
 * （scan 立刻发，读数不受影响）。150 是 Designer 的取值：<100 感知不到在飞，>300 读成卡顿。
 */
const REFRESH_MIN_BUSY_MS = 150

/**
 * M1-254 兜底取焦的排除表：这些元素自己管焦点，点它们时不许把焦点抢回编辑器。
 * `[contenteditable="true"]` 既排除正文（CM6 自己在 mousedown 里取焦，不必重复），
 * 也排除正文里的可编辑 widget。
 */
const FOCUS_OWNED_SELECTOR =
  'button, a, input, textarea, select, label, [role="menuitem"], [contenteditable="true"]'


/** 等一拍（最小在飞时长用）。 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

function describeError(error: unknown): string {
  return describeHostError(error).message
}

/**
 * M1-234：跨文档锚点「首屏就绪」判据——编辑器里装的必须**正是**刚读进来的这份文本，
 * 不是上一份文档的残影。文件层读来的串保留 `\r\n`，CM6 只存 `\n`（Lead 2026-11-14
 * 定案：编辑器内部只见 `\n`），所以按归一化后的整串相等判定，不为省比较而截前缀。
 */
function sameDocumentText(editorText: string, fileText: string): boolean {
  return editorText === fileText || editorText === fileText.replace(/\r\n/g, '\n')
}

function isDirtyOf(docs: Readonly<Record<string, DocumentState>>, id: string | null): boolean {
  if (!id) return false
  const doc = docs[id]
  return Boolean(doc && doc.text !== doc.savedText)
}

/**
 * M1-173：跨标签保存序列撞上「磁盘已被外部修改」时的中止说明。
 *
 * 序列**不是原子的**——前面几个标签可能已经写盘了，所以文案必须如实报个数
 * （Chief 2026-11-23 B 条第 2 款：不许写成「一个都没存」），并把用户该做的事情
 * 说清楚（先处理冲突），而不是一句泛泛的失败。
 */
function closeOverwriteNote(savedCount: number, name: string): string {
  const head = savedCount > 0 ? `已保存 ${savedCount} 个，` : '还没有写入任何文件，'
  return `${head}「${name}」在磁盘上已被外部修改，先处理冲突。`
}

/**
 * M1-190：单标签弹窗「先问」之后的续跑动作。同一个弹窗服务三件事（关标签、删除前问、
 * 改名脏文件前问），收尾分岔靠这一条：`delete`＝关标签再进回收站框，`rename`＝**不关
 * 标签**、把磁盘文件挪个名字（编辑器里的改动按用户选的保存／不保存处理）。
 */
interface TabClosePending {
  readonly kind: 'delete' | 'rename'
  readonly entry: WorkspaceEntry | null
  readonly path: string
  readonly name: string
}

/**
 * R7-1 2.0.8（锋哥定 A+B）：标签重命名就地输入态。
 * 与文件树 `TreeInlineEdit` 同口径：初值/选区按文件（选中主干、扩展名保留），
 * 提交走 `workspace.rename`，失败留在输入框 + 状态栏报错。
 */
interface TabInlineEdit {
  readonly id: string
  readonly value: string
  readonly busy: boolean
  readonly error: string | null
  readonly start: number
  readonly end: number
  readonly seq: number
}

/**
 * mutation 结果的文案（七态按通道给的话说，不自己造词）。`action` 是动作用词
 * （「新建文件」「重命名」「删除」），`ok` 不在这里——成功那句话各自带细节。
 */
function treeMutationMessage(result: WorkspaceMutationResult, action: string): string {
  switch (result.kind) {
    case 'ok':
      return ''
    case 'conflict':
      return `${action}失败：这个名字已经有了`
    case 'invalid-name':
      return `${action}失败：${result.reason}`
    case 'outside-root':
      return `${action}失败：不在当前文件夹里`
    case 'not-found':
      return `${action}失败：它已经不在磁盘上`
    case 'trash-failed':
      return `移到回收站失败：${result.reason}`
    case 'failed':
      return `${action}失败：${result.reason}`
  }
}

/**
 * §4.6「删除成功 → 下一可见行；无下一行 → 上一行」的落点序：删除前的可见行里，先数
 * 删掉那一行（目录连带整棵子树）之后的各行，再倒过来数它之前的各行。重扫后按这个顺序
 * 取第一个还在树上的行；一个都不在就是树空（`files-new`／0 行）。
 *
 * 只给「删除成功」这条路径用——非删除原因的重扫仍走 `nearestVisiblePath`。
 */
function deleteLandingOrder(
  rows: readonly WorkspaceEntry[],
  removedPath: string,
  kind: 'file' | 'directory',
): readonly string[] {
  const index = rows.findIndex((row) => row.path === removedPath)
  if (index < 0) return []
  const kept = (row: WorkspaceEntry): boolean => !isUnderPath(row.path, removedPath, kind)
  return [
    ...rows.slice(index + 1).filter(kept).map((row) => row.path),
    ...rows.slice(0, index).reverse().filter(kept).map((row) => row.path),
  ]
}

/**
 * M1-6 WCO 上报色。M1-115 收窄（锋哥 2026-11-20 拍板保守方案；m1-6「有接缝即退
 * B 路」备案兑现）：M1-106 的 A 路半透明上报（`--shell-mica-overlay` 经临时元素
 * 解析成 color(srgb … / 0.62)）退役——半透明色由原生层与 Mica 面合成，与页面
 * 不透明顶栏不同一像素合成，恒差约 2 级（真机实测按钮区 RGB(36,35,32) vs 顶栏
 * (34,34,32)，硬竖边 x=2388）；且该串 45/44 字符超出 WCO 32 字符上限、靠
 * isColorString 拒收兜底。现 mica 与否恒上报不透明 `--md-bg-subtle`（与
 * `--shell-mica-solid` 同值、与页面顶栏背景 styles.css `.app__bar` 同 tint 源），
 * 按钮区与顶栏同色无缝；分隔线断口由 main 侧 overlay 高度预留 1px 治
 * （window-chrome.ts，M1-115 Host 半）。
 */
function resolveTitlebarColor(rootStyle: CSSStyleDeclaration): string {
  return rootStyle.getPropertyValue('--md-bg-subtle').trim()
}

function resolveTabId(tabs: TabsState, nameOrId: string): string | null {
  const exact = tabs.tabs.find((tab) => tab.id === nameOrId)
  if (exact) return exact.id
  const named = tabs.tabs.find((tab) => tab.name === nameOrId)
  return named ? named.id : null
}

/**
 * 空态（M1-169 U1）：一行说明 + 两个入口 + 最近 3 条。
 *
 * 两处复用同一块，形态不同（实测口径见票尾）：
 * - 无标签（标签全关）：`.app__empty` 直接占满 `.app__body`（历史行为，容器本就存在）；
 * - 空白文档：启动时应用就带着一篇 `未命名.md`（`app-store.ts:96` 的 `createInitialStore`
 *   开了一篇空文档，`INITIAL_TEXT = ''`），此时 `.app__empty` 从没出现过——所以这一态
 *   用 `--overlay` 浮在编辑器上（`pointer-events: none` 容器，只有按钮收事件），
 *   点空白处仍然落到编辑器上、打字即消失，不抢焦点、不改编辑器装载路径。
 */
interface EmptyStateProps {
  /** 'no-tabs' = 标签全关；'blank-doc' = 有标签但文档空白且未修改。 */
  readonly mode: 'no-tabs' | 'blank-doc'
  readonly canOpenFolder: boolean
  readonly recent: readonly string[]
  readonly onNew: () => void
  readonly onOpenFile: () => void
  readonly onOpenFolder: () => void
  readonly onOpenRecent: (path: string) => void
}

function EmptyState(props: EmptyStateProps): React.JSX.Element {
  const { mode, canOpenFolder, recent, onNew, onOpenFile, onOpenFolder, onOpenRecent } = props
  const blank = mode === 'blank-doc'
  // 最近 3 条：上限在票面（U1 建议「最近 3 条」），settings 里存的是全量路径表
  const recentShown = recent.slice(0, 3)
  return (
    <div
      className={blank ? 'app__empty app__empty--overlay' : 'app__empty'}
      data-testid={blank ? 'empty-blank-doc' : 'empty-no-tabs'}
    >
      <h2 className="app__empty-title">开始写作</h2>
      <p className="app__empty-lead">
        {blank
          ? '直接输入就是一篇新文档；也可以打开已有的文件或文件夹。'
          : '新建一篇 Markdown，或打开一个文件夹，继续你已经有的笔记。'}
      </p>
      <div className="app__empty-actions">
        {blank ? (
          <button
            type="button"
            className="app__empty-primary"
            data-testid="empty-open-file"
            onClick={onOpenFile}
            title="打开一个 Markdown 文件"
          >
            打开文件
          </button>
        ) : (
          <button
            type="button"
            className="app__empty-primary"
            data-testid="empty-new"
            onClick={onNew}
          >
            新建文档
          </button>
        )}
        <button
          type="button"
          className="app__empty-secondary"
          data-testid="empty-open-folder"
          onClick={onOpenFolder}
          disabled={!canOpenFolder}
          title={canOpenFolder ? '选一个文件夹，左侧显示只读文件树' : '当前运行时不支持打开文件夹'}
        >
          选择文件夹
        </button>
      </div>
      {recentShown.length > 0 ? (
        <div className="app__empty-recent">
          <span className="app__empty-recent-title">最近打开</span>
          <ul className="app__empty-recent-list">
            {recentShown.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  className="app__empty-recent-item"
                  data-testid="empty-recent"
                  title={path}
                  onClick={() => onOpenRecent(path)}
                >
                  {baseNameOf(path)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}

/**
 * 命令栏按钮定义（M1-51）：栏上渲染、屏外量测行、溢出菜单三方共用的**唯一**
 * 文案/testid/onClick 源。收进菜单的按钮从命令栏移除 DOM（Chief 硬要求④口径：
 * 是同一颗按钮的移动，不是复制——任一时刻全页只有一份可访问名）。
 */
interface CommandDef {
  readonly id: string
  /** true＝永远在栏上、不进「⋯ 更多」。取值单源见 `services/command-layout.ts`
   *  （`keepOf(id)`；M1-94 起含「视图」，可发现性本体）。 */
  readonly keep: boolean
  readonly label: string
  readonly testid?: string
  readonly title?: string
  readonly disabled?: boolean
  /** 面板/区域态（侧栏开关、设置钮，M1-94 起「视图」下拉）；只表达开合，
   *  不表达模式态——模式勾选只在面板内读 settings 真值。 */
  readonly ariaExpanded?: boolean
  readonly onAction: () => void
}

// 命令栏处置（M1-94 单源）：keep 一律走 `keepOf(id)`（services/command-layout.ts）——
// 未登记的 id 当场抛错，新增按钮漏登记不再静默。可收序也由那里导出；
// 运行时交给 computeOverflowCollapse 的 keep 集从「实际渲染的 defs」派生
// （commandDefs.filter(keep)），与处置表互为校验。

// ---- M1-170：命令栏＝图标＋文字（Designer A 终稿为唯一基础） ----

/**
 * 按钮位 → 图标（设计稿「图形 ↔ 按钮位」）。
 * M1-192：侧栏按钮撤出栏面（改挂大纲标题行的收起钮与正文左缘叫回条）；M1-271 加
 * 「格式」后栏上 8 个按钮位；`SidebarIcon` 仍在 `command-icons.tsx` 导出，只是不再上栏。
 * `export-` 两颗分立图形：M1-227 起导出 HTML／PDF 各用一颗文档形（两形差异只在
 * 末行横线长度），与「打开」的文档形按折角起笔区分；「更多」单独给 `more-`。
 */
const COMMAND_ICON_BY_ID: Readonly<Record<string, CommandIcon>> = {
  'open-file': OpenIcon,
  'open-folder': FolderIcon,
  save: SaveIcon,
  'format-menu': FormatIcon,
  'find-replace': FindIcon,
  'export-html': ExportHtmlIcon,
  'export-pdf': ExportPdfIcon,
  'view-menu': ViewIcon,
  'open-settings': SettingsIcon,
}

/**
 * 按钮内容＝**图标＋文字**，栏上各颗一律如此（单形态；侧栏那颗 M1-192 已撤出栏面；
 * M1-271 的「格式」另带 caret，形状与「视图」同款）。
 *
 * 形态来源：锋哥 2026-11-22 拍板「图标＋文字，别做成纯图标」，Chief 2026-11-23
 * 群令定为单形态——不做「宽窗带字、窄窗 icon-only」两态。设计稿 v1 把文字只留给
 * 视图／设置，那是拍板之前的建议，不作准。
 *
 * 图标是装饰（`aria-hidden`，见 command-icons.tsx），可访问名只由文字提供，
 * 因此栏面文案、`textContent` 与既有文案断言全不变。
 */
function CommandButtonContent({
  id,
  label,
}: {
  readonly id: string
  readonly label: string
}): React.JSX.Element {
  const Icon = COMMAND_ICON_BY_ID[id]
  return (
    <>
      {Icon ? <Icon /> : null}
      <span className="app__cmd-label">{label}</span>
      {/* M1-226：视图钮带向下 caret（稿 `design-lab/look-dev-v1/index.html:199`）。
          按 id 判而不是加一个入参——屏外量测行同样调本组件，按 id 判保证
          栏面与量测行同构，盒宽账只需记一处。 */}
      {id === 'view-menu' || id === 'format-menu' ? <ViewCaretIcon /> : null}
    </>
  )
}

/**
 * M1-173：一条待答的「要不要覆盖磁盘版本」请求。`resolve(true)` 才写盘，
 * `resolve(false)` 等于本次保存作废（不写盘、不动 dirty）。同一时刻只许有一条——
 * 见 `askOverwrite` 的单飞判定。
 */
interface PendingOverwrite {
  readonly id: string
  readonly name: string
  readonly resolve: (ok: boolean) => void
}

/**
 * M1-192 的侧栏叫回条文案（「显示侧栏（Ctrl+Shift+L）」）与收起钮文案，m1-296 起统一由
 * `services/key-hints.ts` 按平台给（win `Ctrl+Shift+L`、mac `Cmd+Shift+L`），不在这里另写字面量。
 * （win 列 m1-294 起也从 `Ctrl+\` 挪到 `Ctrl+Shift+L`——那个键让给「清除格式」。）
 */

export function App(): React.JSX.Element {
  const [store, dispatch] = useReducer(editorReducer, undefined, createInitialStore)
  const [status, setStatus] = useState('拖入 .md 文件，或点「打开」')
  /** M1-238 状态栏字数：计数口径在 `editor/word-count.ts`，这里只存显示值。 */
  const [wordCount, setWordCount] = useState(0)
  /** 导出在跑：状态栏只有一行，重入会让先回的那条被后回的盖掉（M0-28）。 */
  const [exporting, setExporting] = useState(false)
  /** 导出 PDF 在跑（M1-4）：与 HTML 导出各挂一个，两个按钮互相置灰防并发。 */
  const [pdfExporting, setPdfExporting] = useState(false)
  const [services] = useState(() => createServices(setStatus))
  const [workspace, setWorkspace] = useState<{
    readonly root: string
    readonly entries: readonly WorkspaceEntry[]
    /** scan 的文件上限截断（M1-233 面板内提示「列表不全」用；只读提示，不阻断）。 */
    readonly truncated: boolean
  } | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>())
  /**
   * M1-169 U2：工作区扫描在跑。
   *
   * 为什么要一个显式状态：`chooseWorkspace` 里 `choose()` 返回后还要等 `scan()` 走完
   * 才 `setWorkspace`，这一段侧栏「文件」区停在**上一态**的文案（首次打开时是「点
   * 『打开文件夹』…」那句说明，换文件夹时是旧树），用户无从判断是在读、还是本来就没
   * 东西。现在这段由 `.app__hint--busy`（转圈 + 「读取中…」）接管，与空态的静态形状分开。
   */
  const [workspaceScanning, setWorkspaceScanning] = useState(false)
  /**
   * M1-194：树被截断的**常驻**提示。按每一次扫描结果重算（rescan／切标签／重开工作区
   * 都会重建），所以这里不放「提示过就记住」的状态——提示源必须是当前结果，不是事件。
   * 判定与文案在 `tree/scan-truncation.ts`（两种触顶各一条，纯函数可单测）。
   */
  const treeTruncation = useMemo(
    () =>
      workspace === null ? null : detectScanTruncation(workspace.entries, workspace.truncated),
    [workspace],
  )
  /**
   * M1-190 文件树的 UI 状态（编排代码在下面「M1-190 文件树」一段）：
   * - `treeFocusPath`／`treeFocusSeq`：roving tabindex 的那一行＋「请把焦点搬过去」的序号；
   * - `treeEdit`：就地命名（新建后命名与 F2 重命名共用一份状态）；
   * - `treeMenu`：右键／`files-new` 的菜单（目标＋指针位置＋回焦节点）；
   * - `treeConfirm`：删除的两道框（trash／hard），每次实弹、不记忆；
   * - `treeMutating`：树上的 mutation 在飞（菜单与 `files-new` 禁用、输入框 readOnly）。
   */
  const [treeFocusPath, setTreeFocusPath] = useState<string | null>(null)
  const [treeFocusSeq, setTreeFocusSeq] = useState(0)
  const [treeEdit, setTreeEdit] = useState<TreeInlineEdit | null>(null)
  /** R7-1 2.0.8：标签重命名就地输入态（双击标签名／标签聚焦 F2／右键菜单共用一份）。 */
  const [tabEdit, setTabEdit] = useState<TabInlineEdit | null>(null)
  const [treeMenu, setTreeMenu] = useState<{
    readonly target: TreeMenuTarget
    readonly x: number
    readonly y: number
    readonly trigger: HTMLElement | null
  } | null>(null)
  const [treeConfirm, setTreeConfirm] = useState<TreeConfirmState | null>(null)
  const [treeMutating, setTreeMutating] = useState(false)
  /**
   * M1-195 手动刷新在飞。给钮的禁用态与「图标在转」用；单飞真值在
   * `refreshInFlightRef`（state 落后一拍，连点在两次渲染之间挡不住第二次）。
   */
  const [treeRefreshing, setTreeRefreshing] = useState(false)
  /**
   * #W27 D1：头部刷新钮的 DOM 句柄（收尾要把焦点交回它）＋「本次刷新是不是它触发的」
   * 的标记（`null`＝用户期间点了别处或本次由树内触发，收尾不接焦点）。
   */
  const refreshButtonRef = useRef<HTMLButtonElement | null>(null)
  const refreshReturnFocusRef = useRef<HTMLButtonElement | null>(null)
  /** 全局搜索面板开关（M1-5）：挂侧栏第三区块，关面板即移除 DOM（冻结契约）。 */
  const [searchOpen, setSearchOpen] = useState(false)
  // R4-16（P4）：Ctrl+Shift+P 命令面板开关（全局 Ctrl+Shift+P / mac Cmd+Shift+P；面板受 open 控制）
  const [paletteOpen, setPaletteOpen] = useState(false)
  /**
   * Ctrl+P 快速打开面板开关（M1-233）。面板关掉即移除 DOM（照搜索面板/关窗弹窗先例），
   * 打开动作仍走既有 `openWorkspaceFile` 链路——面板不自己读盘。
   */
  const [quickOpenOpen, setQuickOpenOpen] = useState(false)
  /**
   * M1-7 变更事件计数：搜索面板打开时按它防抖重扫上一轮（票面 scope）。
   * 计数器而不是事件对象：面板只需要「又变了」这一个事实。
   */
  const [watchTick, setWatchTick] = useState(0)
  const editorRef = useRef<MarkdownEditorHandle>(null)
  /**
   * M1-145：这一拍点标签时，编辑器是否**原本**持有焦点（切回后要交回给编辑器）。
   * 记的是被点的 tab id 而不是一个布尔——同一标签重复点击不改 `activeId`，布尔会残留到
   * 下一次无关的切换上、把焦点从侧栏/菜单抢走；id 对不上就作废（见下面那个 effect）。
   */
  const tabRefocusRef = useRef<string | null>(null)
  /**
   * M1-243：程序化新建（标签栏加号／空态「新建文档」／Ctrl+N）之后要把焦点交进编辑器。
   * 那条路不经过点标签，`tabRefocusRef` 只由 `tab__label` 的 mousedown 写、排不上队，
   * 所以单开一个「下一拍取焦」旗标，由下面那个 `[activeId]` effect 消费——一处分支覆盖
   * 三个入口。布尔而不是 id：新标签 id 由 reducer 里的 `openDocument` 现造，dispatch
   * 之前拿不到。
   */
  const focusAfterSwitchRef = useRef(false)
  /**
   * M1-125：测试桥在途块读口的取数把手。`MarkdownEditor` 每次（重）建预览扩展都会
   * 回调一次 `testHooks`，这里存下最新那份 `pendingBlocksOf`（活动标签的 state 必然
   * 由最新那次装进去的 field 承载）。产品路径不传 `testHooks`，这个 ref 恒为 null，
   * 桥也不挂——零引用、零开销。
   */
  const pendingBlocksOfRef = useRef<
    ((state: EditorState) => readonly { from: number; to: number }[] | null) | null
  >(null)
  /**
   * 设置（M0-6 起：侧栏宽度/折叠；M0-8 扩主题/自动保存/字号）。
   * 运行时按环境选后端：Electron 走 main 进程的 userData 文件，浏览器预览包退回 localStorage；
   * 校验与夹范围两边共用 `@md-studio/host` 的 settings 模块。
   */
  const [settingsRuntime] = useState(() => createSettingsRuntime())
  const settingsStore = settingsRuntime.store
  const [settings, setSettings] = useState<WorkspaceSettings>(() => settingsStore.get())
  /**
   * M1-215 P7（B12＋Q5）：侧栏「最近」行尾相对时间的数据面。键走 `recentFileKey`
   * 同一套归一化（反斜杠归一＋全小写），否则 `C:\A\x.md` 与 `c:/a/X.MD` 会各记一份。
   * mtime 在开档那一刻就在手上（`OpenFile.mtimeMs`），重启后设置里只剩路径——
   * 本版按 Chief 裁定走 `readText` 过渡腿（≤3 份、按 path 缓存、读失败静默、不设定时器）；
   * 换 `statFile` 见 M1-218（1.1 起做，需先出 ADR）。
   */
  const [recentMtimes, setRecentMtimes] = useState<Record<string, number>>({})
  /** 时间的「现在」（Q5）：不设定时器，只在列表重渲染与 focus／visibilitychange 时刷新。 */
  const [recentNowMs, setRecentNowMs] = useState(() => Date.now())
  /** 设置面板开关（M0-8）；面板是浮层，不占编辑器布局。 */
  const [settingsPanelOpen, setSettingsPanelOpen] = useState(false)
  /**
   * M1-273：效率指南浮层开关——**只活在本组件内存里**，不落设置、不记忆：票面边界
   * 「每次打开都是新开，关了就关，重启不恢复」，设置 schema 一个键都不加。
   */
  const [guideOpen, setGuideOpen] = useState(false)
  /** 入口按钮：关面板后焦点要回这里（非 modal 也得有焦点归宿，否则 Tab 从文档头重来）。 */
  const guideEntryRef = useRef<HTMLButtonElement>(null)
  const closeGuide = useCallback(() => {
    setGuideOpen(false)
    guideEntryRef.current?.focus()
  }, [])
  /** M1-241：恢复出厂设置的确认弹窗（真恢复在 confirmResetSettings 里做）。 */
  const [resetSettingsOpen, setResetSettingsOpen] = useState(false)
  /**
   * M1-236 源码模式（hybrid ↔ source）：**只活在本组件内存里**，不落设置——票面边界
   * 「不做跨会话模式记忆，重启回 hybrid」。真值只此一处：Ctrl+/、顶栏「视图」下拉、
   * 原生菜单（走主进程同一意图通道）三个入口都落同一个 toggle，编辑器侧由 `mode`
   * prop 派发到既有 mode compartment 重配（不重建 EditorState，光标/滚动天然保留）。
   */
  const [sourceMode, setSourceMode] = useState(false)
  /**
   * R7-6 2.1.0 双栏对比（第一版）：`splitRightId` = 右栏显示的标签 id（null＝单栏）。
   * 右栏是第二个 `MarkdownEditor` 实例（同一个标签可同时显示，状态走 App 的 store；
   * 左右各自独立编辑/滚动）。不做 diff 高亮/合并。
   */
  const [splitRightId, setSplitRightId] = useState<string | null>(null)
  /** R7-6 双栏：可选同步滚动（按比例跟随；第一版仅会话内，不持久化）。 */
  const [splitSyncScroll, setSplitSyncScroll] = useState(false)
  /**
   * R7-6 2.1.1 双栏宽度：**左栏**占「侧栏之外剩余宽度」的比例（0.25–0.75，默认 0.5 平分）。
   * 拖中间分隔条改它；双击/Home 回 50/50；持久化在 localStorage（不新增设置 schema）。
   *
   * 为什么还要 `splitWidths`（实测宽度）：`.app__body` 在卡片风有左右 padding（44px 48px 96px），
   * 只靠 `flex-grow` 平分时 padding 会算进 body 的外宽（实测 555 对 460，差 96-1px）——
   * 左栏看起来偏大。故由 effect 量容器：可用宽度＝main 内宽 − 侧栏 − 分隔条 − gaps，
   * 再按比例直接给两栏定宽（border-box，含 padding），平分就是真平分；侧栏显隐/窗口缩放
   * 重新量（侧栏隐藏时两栏自动变宽）。
   */
  const [splitRatio, setSplitRatio] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('hehymd:split-ratio')
      const value = raw === null ? Number.NaN : Number(raw)
      if (Number.isFinite(value) && value >= 0.25 && value <= 0.75) return value
    } catch {
      // 读不到/坏值回落 0.5
    }
    return 0.5
  })
  const splitRatioRef = useRef(splitRatio)
  splitRatioRef.current = splitRatio
  const [splitWidths, setSplitWidths] = useState<{ left: number; right: number } | null>(null)
  const splitDragRef = useRef<{ startX: number; startRatio: number; total: number } | null>(null)
  const splitRightRef = useRef<string | null>(null)
  splitRightRef.current = splitRightId
  const splitEditorRef = useRef<MarkdownEditorHandle>(null)
  /**
   * M1-240 全屏：**只做镜像**。真值在主进程窗口上（`win.isFullScreen()`），挂载问一次、
   * 之后只跟 `enter/leave-full-screen` 推来的事件走；渲染层不自己 toggle。
   */
  const [fullscreen, setFullscreen] = useState(false)
  /** M1-157 关于弹窗：版本号开时向主进程取（运行时 `app.getVersion()`，禁 import package.json）。 */
  const [aboutOpen, setAboutOpen] = useState(false)
  const [aboutVersion, setAboutVersion] = useState<string | null>(null)
  /**
   * M1-188 更新内容：与版本号同一个 `.then` 里一次取全（同一张 `RELEASE_NOTES` 表派生），
   * 失败分支两者都置 `null`——弹窗退回「表头 + 页脚」，不显示半个加载态。
   * `null` 与 `[]` 语义不同，这里原样透传，不归一。
   */
  const [aboutNotes, setAboutNotes] = useState<readonly string[] | null>(null)
  const [aboutHistory, setAboutHistory] = useState<readonly AboutHistoryEntry[] | null>(null)
  /** 设置文件诊断（坏文件/旧版本）：只在异常时显示一条横幅，正常启动看不到。 */
  const [settingsWarning, setSettingsWarning] = useState<string | null>(null)
  /**
   * 保存失败（M0-8，C1 修复）：按 tabId 记账，不按「当前激活标签」过滤——
   * 后台标签的自动保存失败同样要能在状态栏看到并重试。
   */
  const [saveFailures, setSaveFailures] = useState<SaveFailures>({})
  /**
   * M1-152 关窗确认：main 拦下 close 后发 prompt，渲染层自绘弹窗（四态状态机在
   * `close-confirm/state.ts`）。`idle` 时组件返回 null，不占 DOM。
   */
  const [closeConfirm, setCloseConfirm] = useState<CloseConfirmState>(IDLE_CLOSE_CONFIRM)
  /** 启动时从 journal 读到的未保存内容；用户选「恢复 / 丢弃」前一直挂着。 */
  const [recovery, setRecovery] = useState<readonly JournalEntry[]>([])
  /**
   * M1-44 守卫面（journal 两条写路径——防抖尾巴/退出 flush——同源共用）：
   * ① `journalReadSettledRef`：启动 read 是否已落定（成败都算）。落定前盘上可能留着
   *    待恢复条目、无从投影，任何覆写都可能把它整份抹掉，写路径必须跳过。
   * ② `recoveryRef`：recovery 的渲染期镜像（storeRef 同款手法）——buildJournalProjection
   *    是空依赖 useCallback 读不到 state，横幅挂着期间靠它把待恢复条目并回写入集。
   */
  const journalReadSettledRef = useRef(false)
  const recoveryRef = useRef(recovery)
  recoveryRef.current = recovery
  /**
   * 自动保存的 pending/saving/error 只反映激活标签（后台标签的 pending 不刷状态栏）；
   * 失败不在这里——全部记进上面的 `saveFailures`，后台标签的失败也看得到。
   */
  const [autosaveState, setAutosaveState] = useState<'idle' | 'pending' | 'saving' | 'error'>('idle')
  const autosaveRef = useRef<AutosaveController | null>(null)
  /** Electron 的 journal 桥；浏览器预览包没有，等于不启用崩溃恢复。 */
  const [journalBridge] = useState(() => readHostBridge()?.journal ?? null)

  /** 操作系统亮暗偏好（`theme: 'system'` 时生效）。 */
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  /** 拖拽时的临时宽度：松手才写设置，拖的过程不落盘（避免每次 pointermove 都写 localStorage）。 */
  const [dragWidth, setDragWidth] = useState<number | null>(null)
  const dragRef = useRef<{ startX: number; startWidth: number; width: number } | null>(null)
  /** 大纲（M0-6）：只保存「当前标签的树」，切标签同步重建，不沿用上一条。 */
  const [outline, setOutline] = useState<OutlineView>(() => emptyOutlineView())
  /** 上一棵树属于哪个标签：切标签要同步重建，不能沿用上一条的树。 */
  const outlineTabRef = useRef<string | null>(null)
  /** M1-238：字数上次是按哪个标签算的——切标签立即重算，同标签输入才走防抖。 */
  const wordCountTabRef = useRef<string | null>(null)
  /**
   * 大纲调度器（M1-64）：解析离开键入路径的主管（缓存/版本守卫/三腿择一），只建一次，
   * apply 直通 setOutline。腿面：Electron=IPC（main worker_threads）、浏览器=Web Worker、
   * jsdom/构造失败=同步兜底（buildOutlineView）。
   */
  const outlineSchedulerRef = useRef<OutlineScheduler | null>(null)
  if (outlineSchedulerRef.current === null) {
    outlineSchedulerRef.current = createOutlineScheduler({
      bridge: readHostBridge()?.outline ?? null,
      createWorker: typeof Worker === 'undefined' ? null : () => new OutlineWorker(),
      fallback: buildOutlineView,
      apply: setOutline,
    })
  }
  const outlineScheduler = outlineSchedulerRef.current
  /**
   * 激活标签的 front matter YAML 错误（M0-19）：与大纲同一趟防抖重建。
   * 坏 YAML 不挡编辑与保存——文档照常渲染，这里只负责状态栏那一行提示。
   */
  const [frontMatterWarn, setFrontMatterWarn] = useState<FrontMatterWarning | null>(null)
  const [cursor, setCursor] = useState<{ tabId: string; offset: number } | null>(null)
  /**
   * 测试桥 `loadMarkdown` 是同步生效的（先写 CM6、再 dispatch），
   * 紧接着的 `save()` 可能早于 React 重渲染，`storeRef` 里的 eol 还是旧的。
   * 这里放一份同步覆盖，保存时优先取它。
   */
  const eolOverridesRef = useRef(new Map<string, CapturedLineEndings>())
  /**
   * M1-25 握手：主进程「不保存，直接关闭」授权后置位。此后渲染层停记账——
   * 脏计数报 0、journal 停写，防抖尾巴不许把已授权丢弃的内容再记回去。
   */
  const closeDiscardedRef = useRef(false)
  /**
   * M1-152：弹窗状态的渲染期镜像（`storeRef` 同款手法）。保存序列是异步的，跑完要按
   * 「当时还在不在弹窗里」决定退回 prompt 还是换失败态，直接读 state 会拿到旧帧。
   */
  const closeConfirmRef = useRef(closeConfirm)
  closeConfirmRef.current = closeConfirm
  /**
   * M1-173 覆盖确认（自绘，替换 M1-7 的原生 `window.confirm`）：待答请求只存一条，
   * 弹窗是它的投影。单飞的判据就在这个 ref 上——有 pending 时新的保存请求直接回
   * `null`，既不叠第二个弹窗，也不顶掉原来那条（原来的 promise 还在等同一个答案）。
   */
  const [overwriteAsk, setOverwriteAsk] = useState<{ id: string; name: string } | null>(null)
  const overwriteAskRef = useRef<PendingOverwrite | null>(null)
  /** 保存序列在跑（连点闸的第二道；第一道是状态机的 `mode === 'saving'`）。 */
  const closeSavingRef = useRef(false)
  /** e2e 专用：给每步保存加延迟，好让 L2 停在 saving 帧上取断言（生产恒 0）。 */
  const closeSaveDelayRef = useRef(0)
  /**
   * M1-168（U6 第 2 条）：**单个脏标签**关闭改自绘弹窗，不再 `window.confirm`。
   * 状态机与关窗确认共用一套（`close-confirm/state.ts`），只多一个「关哪个标签」的目标，
   * 三键语义照 0.22.0 口径：取消／不保存，直接关闭／全部保存并关闭。
   */
  const [tabCloseTarget, setTabCloseTarget] = useState<{ id: string; name: string } | null>(null)
  const [tabCloseConfirm, setTabCloseConfirm] = useState<CloseConfirmState>(IDLE_CLOSE_CONFIRM)
  const tabCloseConfirmRef = useRef(tabCloseConfirm)
  tabCloseConfirmRef.current = tabCloseConfirm
  const tabCloseTargetRef = useRef(tabCloseTarget)
  tabCloseTargetRef.current = tabCloseTarget
  /**
   * M1-190：「先问」之后要续跑的动作（删除前问／改名脏文件前问）。单飞一条，与
   * `tabCloseTarget` 同生同灭——`clearTabClose` 会把它一起清掉，取消即终止。
   */
  const tabClosePendingRef = useRef<TabClosePending | null>(null)
  /**
   * 续跑钩子：`discardTabClose`／`runTabCloseSave` 定义在树编排之前，而续跑要调
   * 后定义的那两个函数，走 ref 免得把整段编排提前。渲染期后的一次 effect 里挂上。
   */
  const treeCommitRenameRef = useRef<(path: string, name: string) => void>(() => {})
  /**
   * 就地输入按 Tab 提交的方向（§3.5）：脏文件改名要先过「关标签确认」那一问，
   * 方向得跨这一问带过去，提交时读完即清。
   */
  const treeEditMoveRef = useRef<'next' | 'prev' | null>(null)
  const requestTreeFocusRef = useRef<(path: string | null) => void>(() => {})
  /** 单标签保存序列在跑（连点闸；第一道是状态机的 `mode === 'saving'`）。 */
  const tabCloseSavingRef = useRef(false)
  /** 测试桥 `tabClose.answer` 的转发点（桥的 useCallback 不吃这些依赖，走 ref 免得反复重建）。 */
  const tabCloseAnswerRef = useRef<(choice: HostCloseAnswer) => void>(() => {})

  const storeRef = useRef(store)
  storeRef.current = store
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  const activeId = store.tabs.activeId
  // R7-6 双栏：右栏标签不属于左栏标签条（同一标签不能同时在左右两边——左栏只显示
  // 非 splitRightId 的标签；若当前 activeId 恰是 splitRightId，左栏需另选一个 active）。
  const splitRightTab = splitRightId ? tabOf(store.tabs, splitRightId) : undefined
  const splitRightDoc = splitRightId ? store.docs[splitRightId] : undefined
  const leftTabs = splitRightId ? store.tabs.tabs.filter((tab) => tab.id !== splitRightId) : store.tabs.tabs
  const leftActiveId = splitRightId && activeId === splitRightId ? (leftTabs[0]?.id ?? null) : activeId
  const activeTab = activeId ? tabOf(store.tabs, activeId) : undefined
  const activeTabName = activeTab?.name ?? null
  const activeDoc = activeId ? store.docs[activeId] : undefined
  /**
   * M1-169 U1：空白文档（启动即带一篇 `未命名.md`，文本与已保存文本都是空）时，
   * 编辑器区域浮一层空态引导。只在「真的还是那张白纸」时出现——一旦有字或变成
   * 已修改就不再浮，免得挡住正在写的内容。
   */
  const blankDocument =
    activeId !== null &&
    activeDoc !== undefined &&
    activeDoc.text === '' &&
    activeDoc.savedText === ''
  const activeDirty = isDirtyOf(store.docs, activeId)
  const anyDirty = store.tabs.tabs.some((tab) => isDirtyOf(store.docs, tab.id))
  /** 未保存标签数（M1-25）：主进程弹框文案与 journal 兜底都按数量走。 */
  const dirtyCount = store.tabs.tabs.filter((tab) => isDirtyOf(store.docs, tab.id)).length
  /** 真正生效的亮/暗：`system` 跟随系统，其余按用户选择。 */
  const appTheme: 'light' | 'dark' = resolveTheme(settings.theme, systemDark)

  /**
   * M1-291：窗口标题按品牌官 §二 统一格式 `文件名 — 扉页`（文件名在前、产品名在后、
   * 中间全角破折号）。没有激活标签时只显示产品名。图标栏那颗标题仍只显示文件名
   * （`.app__title`），两级各有各的口径，互不顶替。
   */
  useEffect(() => {
    document.title =
      activeTabName === null ? PRODUCT_DISPLAY_NAME : `${activeTabName} — ${PRODUCT_DISPLAY_NAME}`
  }, [activeTabName])

  const sidebarWidth = dragWidth ?? settings.sidebar.width
  /** 大纲高亮：光标必须属于激活标签才算，切标签的瞬间不许错指到上一条。 */
  const currentKey =
    cursor && cursor.tabId === activeId ? currentOutlineKey(outline, cursor.offset) : null

  /**
   * 右键菜单宿主（M1-1）：只建一次，动作里的路径/主题/选区全走闭包现取，挂进
   * PreviewOptions 后不随重渲染重建编辑器扩展。浏览器预览 runtime 为 null，
   * MarkdownEditor 不挂 contextmenu 监听，原生菜单保留（票面口径）。
   */
  const appThemeRef = useRef(appTheme)
  appThemeRef.current = appTheme
  /**
   * 相对 .md 链接的宿主打开通道（M1-54 病根二）：真身在组件下部（依赖 openWithReread /
   * workspace），这里挂 ref 让 menuHost 建一次就能用到最新闭包，不撞 TDZ。
   */
  const openDocumentRef = useRef<
    (
      absolutePath: string,
      meta?: { anchorStripped?: boolean; fragment?: string },
    ) => Promise<void> | null
  >(null)
  /**
   * 文内锚点通道（M1-208）：判定层把 `#slug` 剥好后从这里回到渲染侧。同样用 ref——
   * menuHost 只建一次，而 revealAnchor 要读到最新的 outline / 标签状态。
   */
  const revealAnchorRef = useRef<((anchor: string) => void) | null>(null)
  // R7-1（A 方案）：Tauri 右键自绘菜单状态——`contextMenuExtension` → menuHost.popupMenu
  // 返回 Promise；这里按右键点坐标挂 `<ContextMenu>`，点项/ Esc 后 resolve 并卸载。
  const [contextMenu, setContextMenu] = useState<{
    readonly items: readonly MenuSpec[]
    readonly x: number
    readonly y: number
    readonly resolve: (id: string | null) => void
  } | null>(null)
  /** R7-6 2.1.1：右键「格式 → 字体 → 自定义…」的输入弹窗（待答 resolve；null＝无待答）。 */
  const [fontPrompt, setFontPrompt] = useState<{
    readonly resolve: (family: string | null) => void
  } | null>(null)
  /** R7-6 2.1.1：字体下拉选「自定义…」态 + 自定义输入草稿（不直接绑定全局设置，选区时也能输入）。 */
  const [bodyFontCustom, setBodyFontCustom] = useState(false)
  const [codeFontCustom, setCodeFontCustom] = useState(false)
  const [bodyFontDraft, setBodyFontDraft] = useState('')
  const [codeFontDraft, setCodeFontDraft] = useState('')
  const tauriPopupMenu = useCallback(
    (
      items: readonly MenuSpec[],
      position?: { readonly x: number; readonly y: number },
    ): Promise<string | null> =>
      new Promise((resolve) => {
        setContextMenu({
          items,
          x: position?.x ?? 0,
          y: position?.y ?? 0,
          resolve: (id) => {
            setContextMenu(null)
            resolve(id)
          },
        })
      }),
    [],
  )
  const [menuHost] = useState(() => {
    // Electron：原生 Menu.popup（rendererHost.popupMenu 在场）；
    // Tauri：渲染层自绘（R7-1 A 方案；host_menu_popup 仍 Err，不走原生）；浏览器：null。
    const tauri = services.runtime === 'tauri'
    if (!tauri && !(services.runtime === 'electron' && services.rendererHost.popupMenu !== undefined)) {
      return null
    }
    return createMenuHost({
      rendererHost: services.rendererHost,
      ...(tauri ? { runtime: 'tauri' as const, popupMenu: tauriPopupMenu } : {}),
      docPath: () => {
        const id = storeRef.current.tabs.activeId
        return id ? (tabOf(storeRef.current.tabs, id)?.pathHint ?? null) : null
      },
      theme: () => appThemeRef.current,
      sliceText: (from, to) => editorRef.current?.sliceText(from, to) ?? '',
      openDocument: (absolutePath, meta) =>
        openDocumentRef.current?.(absolutePath, meta) ?? Promise.resolve(),
      openAnchor: (anchor) => revealAnchorRef.current?.(anchor),
      promptFontFamily: () =>
        new Promise<string | null>((resolve) => {
          setFontPrompt({ resolve })
        }),
    })
  })

  // 设置只有一个真值源：订阅 store，拖宽/折叠/主题/字号都从这里回流
  useEffect(() => settingsStore.subscribe(setSettings), [settingsStore])

  // 别的窗口改了设置 → 本窗口跟随，不回写（避免两窗口互相 ping-pong）
  useEffect(() => settingsRuntime.subscribeExternal(setSettings), [settingsRuntime])

  // 启动诊断：坏文件/旧版本要留一条横幅，别让用户以为设置「自己变了」
  useEffect(() => {
    let cancelled = false
    void settingsRuntime.diagnose().then((problem: SettingsProblem) => {
      if (cancelled) return
      if (problem === 'corrupt') setSettingsWarning('设置文件读不出来，本次用默认值（原文件已保留）')
      else if (problem === 'unsupported-version') setSettingsWarning('设置文件来自更新的版本，本次用默认值')
      else if (problem === 'migrated') setSettingsWarning('设置已从旧版本升级')
    })
    return () => {
      cancelled = true
    }
  }, [settingsRuntime])

  // 系统亮暗变化：只更新 `systemDark`；light/dark 模式不受影响
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (): void => setSystemDark(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  // R7-6 双栏：右栏标签被关闭（/被删）→ 自动退出双栏（防右栏指向一个不存在的标签）。
  useEffect(() => {
    if (splitRightId !== null && !tabOf(store.tabs, splitRightId)) setSplitRightId(null)
  }, [splitRightId, store.tabs])

  // R7-6 2.1.1 双栏宽度：按「侧栏之外剩余宽度」量出两栏的精确像素宽（border-box）。
  // 依赖：双栏开关、比例、侧栏显隐/宽度、左栏文档切换（侧栏收起后重新量）；窗口 resize 也重量。
  useEffect(() => {
    if (splitRightId === null) {
      setSplitWidths(null)
      return
    }
    const measure = (): void => {
      const body = document.querySelector<HTMLElement>('.app__body')
      const split = document.querySelector<HTMLElement>('.app__split')
      const main = body?.parentElement ?? null
      if (!body || !split || !main) return
      const style = getComputedStyle(main)
      const inner =
        main.getBoundingClientRect().width -
        (Number.parseFloat(style.paddingLeft) || 0) -
        (Number.parseFloat(style.paddingRight) || 0)
      const gap = Number.parseFloat(style.columnGap) || 0
      const aside = main.querySelector<HTMLElement>('.app__sidebar')
      const resizer = main.querySelector<HTMLElement>('.app__split-resizer')
      const avail =
        inner -
        (aside ? aside.getBoundingClientRect().width : 0) -
        (resizer ? resizer.getBoundingClientRect().width : 0) -
        gap * Math.max(0, main.children.length - 1)
      if (!(avail > 0)) return
      const left = Math.round(avail * splitRatioRef.current)
      const right = Math.max(0, Math.round(avail) - left)
      setSplitWidths((prev) => (prev !== null && prev.left === left && prev.right === right ? prev : { left, right }))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [splitRightId, splitRatio, settings.sidebar.collapsed, settings.sidebar.width, leftActiveId])

  // R7-6 2.1.1 双栏宽度拖拽：中间分隔条（pointer capture；左右两栏的可见宽度合计为分母）。
  const beginSplitResize = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const body = event.currentTarget.previousElementSibling
    const split = event.currentTarget.nextElementSibling
    const total =
      (body instanceof HTMLElement ? body.getBoundingClientRect().width : 0) +
      (split instanceof HTMLElement ? split.getBoundingClientRect().width : 0)
    if (total <= 0) return
    splitDragRef.current = { startX: event.clientX, startRatio: splitRatioRef.current, total }
    event.currentTarget.setPointerCapture(event.pointerId)
  }, [])

  const moveSplitResize = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = splitDragRef.current
    if (!drag) return
    const next = Math.min(0.75, Math.max(0.25, drag.startRatio + (event.clientX - drag.startX) / drag.total))
    setSplitRatio(next)
  }, [])

  const endSplitResize = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (!splitDragRef.current) return
    splitDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    try {
      localStorage.setItem('hehymd:split-ratio', String(splitRatioRef.current))
    } catch {
      // 存不了就只保留本次会话
    }
  }, [])

  /** 键盘也能调（可访问性）：左右方向键 ±5%，Shift ±10%；Home 回 50/50。 */
  const resizeSplitByKeyboard = useCallback((event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Home') {
      event.preventDefault()
      setSplitRatio(0.5)
      try {
        localStorage.setItem('hehymd:split-ratio', '0.5')
      } catch {
        // ignore
      }
      return
    }
    const step = event.shiftKey ? 0.1 : 0.05
    const delta = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    if (delta === 0) return
    event.preventDefault()
    const next = Math.min(0.75, Math.max(0.25, splitRatioRef.current + delta))
    setSplitRatio(next)
    try {
      localStorage.setItem('hehymd:split-ratio', String(next))
    } catch {
      // ignore
    }
  }, [])

  // R7-6 双栏：可选同步滚动——按比例跟随（左滚 → 右；右滚 → 左），带程序化写回防抖标记。
  // 第一版：仅会话内开关（不持久化），不同步选区/光标。
  useEffect(() => {
    if (splitRightId === null || !splitSyncScroll) return
    let cancelled = false
    let cleanup: (() => void) | null = null
    const attach = (attempt: number): void => {
      if (cancelled) return
      const left = editorRef.current?.getView()?.scrollDOM
      const right = splitEditorRef.current?.getView()?.scrollDOM
      if (!left || !right) {
        if (attempt < 20) window.setTimeout(() => attach(attempt + 1), 50)
        return
      }
      let writing = 0
      const follow = (from: HTMLElement, to: HTMLElement): void => {
        if (Date.now() - writing < 40) return
        const fromRange = from.scrollHeight - from.clientHeight
        const toRange = to.scrollHeight - to.clientHeight
        if (fromRange <= 0 || toRange <= 0) return
        const ratio = from.scrollTop / fromRange
        const next = Math.round(ratio * toRange)
        if (Math.abs(to.scrollTop - next) < 1) return
        writing = Date.now()
        to.scrollTop = next
      }
      const onLeft = (): void => follow(left, right)
      const onRight = (): void => follow(right, left)
      left.addEventListener('scroll', onLeft, { passive: true })
      right.addEventListener('scroll', onRight, { passive: true })
      cleanup = () => {
        left.removeEventListener('scroll', onLeft)
        right.removeEventListener('scroll', onRight)
      }
    }
    attach(0)
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [splitRightId, splitSyncScroll, leftActiveId])

  // 主题（M0-8）：只切 <html data-theme>，不重算样式、不重建编辑器（M0-11 口径）
  useEffect(() => {
    document.documentElement.dataset['theme'] = appTheme
  }, [appTheme])

  // 外观（形状轴，M1-251）：`settings.style` → `<html data-style>`，与 `data-theme` 两轴独立。
  // 切皮当场生效、不重载页面：属性先切（themes 的 `html[data-style=…]` 两段接管形状 token，
  // 含版心 `--editor-measure`），再按新皮重注入四栏高——注入点只有 services/shell-metrics.ts
  // 一处（启动时 main.tsx 调同一个函数），这里不写第二份像素。
  // 声明位置是契约：紧跟主题 effect、在字号注入与 overlay 色上报之前，三步的先后不能乱。
  // m1-299：平台轴随皮一起重注入——`shellMetricsFor` 收平台原值，mac 落 SHELL_METRICS_MAC。
  // 平台读数走 services/shell-platform.ts（无桥＝win32），不在这里再读一次桥。
  useEffect(() => {
    const style = resolveShellStyle(settings.style)
    document.documentElement.dataset['style'] = style
    applyShellMetrics(style, readHostPlatform())
  }, [settings.style])

  // R7-6 2.1.0 护眼模式：`settings.eyeCare` → `<html data-eye-care>`；themes 的
  // `html[data-eye-care]` 亮/暗两段接管暖纸色 token（与 data-theme/data-style 正交）。
  useEffect(() => {
    const root = document.documentElement
    if (settings.eyeCare) root.dataset['eyeCare'] = '1'
    else delete root.dataset['eyeCare']
  }, [settings.eyeCare])

  // R7-6 2.1.0 字体：正文字体/代码字体（空串＝主题默认，不写内联）。写 `<html>` 内联变量，
  // 与字号同一处（--md-font-family / --md-mono-font-family 由 editor-core theme.ts 的
  // .cm-scroller / .cm-content 读取）。
  useEffect(() => {
    const root = document.documentElement
    const body = settings.editor.fontFamily.trim()
    const code = settings.editor.codeFontFamily.trim()
    if (body !== '') root.style.setProperty('--md-font-family', body)
    else root.style.removeProperty('--md-font-family')
    if (code !== '') root.style.setProperty('--md-mono-font-family', code)
    else root.style.removeProperty('--md-mono-font-family')
    return () => {
      root.style.removeProperty('--md-font-family')
      root.style.removeProperty('--md-mono-font-family')
    }
  }, [settings.editor.fontFamily, settings.editor.codeFontFamily])

  // m1-264 卡死面包屑（Chief 2026-12-01 令）：真机两次「窗口无响应」那段时间
  // `renderer.log` 一行没写——只挂 error 钩子的诊断抓不到「原地打转」。这里按用户
  // 动作记账：外观（亮暗轴／形状轴）与文档（打开／切标签）各记一条 info，下一次
  // 卡死时日志最后一行就是「卡死前他刚做了什么」。只记文件名与字数行数，**不记正文**。
  // 首帧不算「切换」故不记；键没变不重复记，避免重渲染刷日志。
  const appearanceTraceRef = useRef<string | null>(null)
  useEffect(() => {
    const key = `${appTheme}/${resolveShellStyle(settings.style)}`
    if (appearanceTraceRef.current === key) return
    const first = appearanceTraceRef.current === null
    appearanceTraceRef.current = key
    if (first) return
    traceAppearance(appTheme, resolveShellStyle(settings.style))
  }, [appTheme, settings.style])

  // 切标签同一条面包屑：激活的标签 id 变了就记一行（点文件树、点标签、键盘切换都收口在这里）。
  const docTraceRef = useRef<string | null>(null)
  useEffect(() => {
    const id = storeRef.current.tabs.activeId
    if (!id || docTraceRef.current === id) return
    docTraceRef.current = id
    const tab = tabOf(storeRef.current.tabs, id)
    traceDocument('doc-activate', tab?.name ?? '', storeRef.current.docs[id]?.text ?? '')
  }, [activeId])

  // 正文字号（M1-231）：设置写 CSS 变量，只是**写到 `<html>` 内联**，不是重算样式。
  // 两个键同一处来源：`--editor-font-size` 给 `.cm-editor` 外壳（行高/行号槽跟着走），
  // `--md-font-size` 给正文 `.cm-content`（`editor-core` 的 theme.ts）与 widget 度量。
  // 落 `documentElement` 而不是 `.app`：同元素后写先赢，e2e 在 `:root` 上的覆写才压得过它
  // （写在 `.app` 上会压过 `:root`，把覆写吃掉）。依赖只放字号值：别的 state 变动重跑会刷掉覆写。
  useEffect(() => {
    const root = document.documentElement
    const size = `${settings.editor.fontSize}px`
    root.style.setProperty('--editor-font-size', size)
    root.style.setProperty('--md-font-size', size)
    return () => {
      root.style.removeProperty('--editor-font-size')
      root.style.removeProperty('--md-font-size')
    }
  }, [settings.editor.fontSize])

  // M1-6：标题栏 overlay 色跟随主题。data-theme 生效后读 CSS 计算值上报——
  // 色值单源 themes CSS（main 不持色板，初始色只兜首帧）。浏览器预览无桥 no-op。
  // 与上面的 data-theme effect 同序声明：属性已切换，getComputedStyle 取到的就是新值。
  // M1-115：上报恒为不透明 `--md-bg-subtle`（resolveTitlebarColor 已收窄，mica
  // 半透明分支退役）——按钮区与顶栏同色；shell.mica 不再影响上报色。
  useEffect(() => {
    const shell = readHostBridge()?.shell
    if (!shell) return
    const style = getComputedStyle(document.documentElement)
    const symbolColor = style.getPropertyValue('--md-fg').trim()
    const color = resolveTitlebarColor(style)
    if (color && symbolColor) shell.reportTitlebarColors({ color, symbolColor })
  }, [appTheme])

  // 崩溃恢复（M0-8）：启动读 journal，只提示「真脏」的条目；坏文件当空，不拦启动
  useEffect(() => {
    if (!journalBridge) return
    let cancelled = false
    void journalBridge.read().then(
      (entries) => {
        // M1-44：read 落定（成败都算）才放行两条写路径——守卫只关「未落定就覆写」的窗口；
        // read 失败仍按 M0-8「坏文件当空」走既有语义，不因守卫把本会话的 journal 写死。
        journalReadSettledRef.current = true
        if (cancelled) return
        const pending = pendingRecoveries({ version: JOURNAL_VERSION, entries })
        setRecovery(pending)
        if (pending.length > 0) setStatus(recoveryHeadline(pending))
      },
      () => {
        journalReadSettledRef.current = true
        return undefined
      },
    )
    return () => {
      cancelled = true
    }
  }, [journalBridge])

  // 全部标签的 journal 投影（M1-20 抽出）：防抖尾巴与退出 flush 共用同一来源，
  // 保证「退出时写入的」和「停顿后本会写的」是同一份投影。
  // M1-44 两条守卫（两条写路径同源受益，exit-flush 的 null 语义既有）：
  // ① 启动 read 未落定 → 返回 null＝无从投影：盘上可能留着待恢复条目，此刻覆写有
  //    整份抹掉的风险，写路径必须跳过；
  // ② 恢复横幅挂着期间把待恢复条目并回写入集——「挂横幅→未点恢复→再崩/关窗」兜底
  //    仍在，横幅期间打的新内容也照记；点「恢复」后由标签投影接管（按 id 去重、投影
  //    优先＝较新），点「丢弃」后横幅清空、并回自然停止。
  const buildJournalProjection = useCallback((): readonly JournalEntry[] | null => {
    if (!journalReadSettledRef.current) return null
    const current = storeRef.current
    const docs = current.tabs.tabs.map((tab) => ({
      id: tab.id,
      name: tab.name,
      pathHint: tab.pathHint,
      text: current.docs[tab.id]?.text ?? '',
      savedText: current.docs[tab.id]?.savedText ?? '',
    }))
    const projected = projectJournal(docs, Date.now())
    const pending = recoveryRef.current
    if (pending.length === 0) return projected
    const projectedIds = new Set(projected.map((entry) => entry.id))
    return [...projected, ...pending.filter((entry) => !projectedIds.has(entry.id))]
  }, [])

  // journal 落盘：停顿 1 秒后把全部标签投影过去，只记真脏的条目（正常保存成功后自动消失）
  useEffect(() => {
    if (!journalBridge) return
    const timer = window.setTimeout(() => {
      // M1-25：discard 授权后停写——内容已按用户授权丢弃，不许再记回 journal
      if (closeDiscardedRef.current) return
      // M1-44：read 未落定＝无从投影（盘上可能有待恢复条目），写了就有覆写风险，跳过
      const projection = buildJournalProjection()
      if (projection === null) return
      void journalBridge.write(projection).catch(() => undefined)
    }, JOURNAL_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [journalBridge, buildJournalProjection, store.docs, store.tabs])

  // M1-20 退出路径 flush：pagehide（窗口真正关闭前，main 还活着）把当前投影与设置
  // 原文同步 send 给 main 落盘——补「保存成功后 1s 内退出、防抖尾巴没跑」的假恢复
  // 窗口。丢弃授权后跳过 journal flush（M1-25 语义：不许把丢弃内容记回），设置照常；
  // 浏览器腿无桥 → no-op。盘点表与接线方案见 m1-20 票尾。
  useEffect(() => {
    const host = readHostBridge()
    return installExitFlush(window, { journal: host?.journal ?? null, settings: host?.settings ?? null }, {
      discardAuthorized: () => closeDiscardedRef.current,
      journalProjection: buildJournalProjection,
      settingsRaw: () => serializeSettings(settingsRef.current),
    })
  }, [buildJournalProjection])

  // 大纲（M1-64）：切标签立即请求（缓存命中零解析即时切回；miss 先给 loading），
  // 同一标签内输入防抖 180ms 后发请求——整篇解析全在 worker 腿落定，键入路径只剩
  // 一次 ~ms 级 postMessage/IPC。front matter 警示是廉价正则，留在本趟同步算。
  useEffect(() => {
    if (!activeId) {
      outlineTabRef.current = null
      outlineScheduler.reset()
      setOutline(emptyOutlineView())
      setFrontMatterWarn(null)
      return
    }
    const text = activeDoc?.text ?? ''
    const request = (): void => {
      outlineTabRef.current = activeId
      outlineScheduler.request(activeId, text)
      setFrontMatterWarn(frontMatterWarning(text))
    }
    if (outlineTabRef.current !== activeId) {
      request()
      return
    }
    const timer = window.setTimeout(request, OUTLINE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [activeId, activeDoc?.text, outlineScheduler])

  // M1-64：卸载时终止浏览器腿 worker（Electron 腿的 worker_threads 随窗口全关由 main 收）
  useEffect(() => () => outlineScheduler.dispose(), [outlineScheduler])

  // 状态栏字数（M1-238）：切标签/打开文档立即出数（同一 doc 文本在开场就已就位），
  // 同一篇内输入走 300ms 防抖——连续键入不逐键重算。源码模式（M1-236）按同一份
  // doc 文本计，不随显示模式变化（这里只读 `activeDoc.text`，与模式无关）。
  useEffect(() => {
    if (!activeId) {
      wordCountTabRef.current = null
      setWordCount(0)
      return
    }
    const text = activeDoc?.text ?? ''
    if (wordCountTabRef.current !== activeId) {
      wordCountTabRef.current = activeId
      setWordCount(countWords(text))
      return
    }
    const timer = window.setTimeout(() => setWordCount(countWords(text)), WORD_COUNT_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [activeId, activeDoc?.text])

  // 本地图片白名单（M0-16）：打开 / 另存为 / 关标签时把「当前全部文档路径」整体推给 main。
  // 只推路径不推内容；未保存标签（pathHint 为空）不产生可服务目录。
  useEffect(() => {
    services.assets.sync(store.tabs.tabs.map((tab) => tab.pathHint))
  }, [services, store.tabs.tabs])

  // 工作区监听（M1-7）：监听面（工作区根一层 + 全部已打开文件所在目录）整体推送，
  // 照 assets.sync 先例；外部事件按路径匹配标签后逐个探测分叉。浏览器适配器没有
  // 这组方法，效果整体跳过（保存链路的 mtime 比对兜底不依赖监听）。
  useEffect(() => {
    const fileService = services.fileService
    if (!fileService.watchDocs || !fileService.onWatchEvent || !fileService.onWatchDegraded) return
    const offDegraded = fileService.onWatchDegraded((reason) => {
      setStatus(`文件监听已降级（${reason}）：外部修改不再自动提示，保存前仍按 mtime 比对兜底`)
    })
    const offEvent = fileService.onWatchEvent((event) => {
      // M1-5：全局搜索面板打开时按变更事件防抖重扫（计数器触发，面板自debounce）
      setWatchTick((tick) => tick + 1)
      // kind 'unknown' = filename 退化，事件 path 是监听目录本身：按「同目录」匹配
      const eventDir = toFileKey(dirName(event.path))
      for (const tab of storeRef.current.tabs.tabs) {
        if (!tab.pathHint) continue
        const hit =
          event.kind === 'unknown'
            ? toFileKey(dirName(tab.pathHint)) === eventDir
            : toFileKey(tab.pathHint) === toFileKey(event.path)
        if (hit) void probeExternalChangeRef.current(tab.id, tab.pathHint)
      }
    })
    fileService.watchDocs({
      root: workspace?.root ?? null,
      files: store.tabs.tabs.flatMap((tab) => (tab.pathHint ? [tab.pathHint] : [])),
    })
    return () => {
      offEvent()
      offDegraded()
    }
  }, [services, workspace?.root, store.tabs.tabs])

  /**
   * 外部变更探测（M1-7）：读一次盘，与「我们掌握的基线内容」比对分叉——
   * 一致 = 只是 mtime 动了（或自写回声），刷基线即可；不一致 = 真外部修改，挂仲裁；
   * 读不到 = 文件没了，标记走另存为。比较对象用 savedText（上次落盘/打开时的内容），
   * 不能用当前编辑文本：脏标签的未保存编辑会伪造「磁盘变了」。
   */
  const probeExternalChange = useCallback(
    async (id: string, path: string): Promise<void> => {
      const readText = services.fileService.readText
      if (!readText || !storeRef.current.docs[id]) return
      try {
        const content = await readText(path)
        const latest = storeRef.current.docs[id]
        if (!latest) return
        if (captureLineEndings(content.text).normalized === latest.savedText) {
          dispatch({ type: 'disk-synced', id, mtimeMs: content.mtimeMs })
          return
        }
        dispatch({ type: 'disk-changed', id })
        if (id === storeRef.current.tabs.activeId) {
          setStatus(`「${tabOf(storeRef.current.tabs, id)?.name ?? path}」在磁盘上已被外部修改`)
        }
      } catch {
        dispatch({ type: 'disk-missing', id })
        if (id === storeRef.current.tabs.activeId) {
          setStatus(`「${tabOf(storeRef.current.tabs, id)?.name ?? path}」已不在磁盘上`)
        }
      }
    },
    [services],
  )

  /** 监听效应里用的探测回调：走 ref，效应订阅不必随回调身份重挂。 */
  const probeExternalChangeRef = useRef(probeExternalChange)
  probeExternalChangeRef.current = probeExternalChange

  /**
   * 打开去重的仲裁口径（M1-7 验收6）：已有标签未脏 → reducer 重读磁盘刷新内容；
   * 已脏 → reducer 只激活（不覆盖未保存编辑），磁盘是否也变了交给探测按冲突口径挂仲裁。
   */
  const openWithReread = useCallback(
    (doc: OpenFile): void => {
      // m1-264 卡死面包屑：一次「打开」记一行（文件名＋字数行数，不含正文），
      // 全队在 openWithReread 这一处收口——对话框、文件树、链接跳转都走这里。
      traceDocument('doc-open', doc.name, doc.text)
      // M1-157 最近打开记账：只有带真实路径的文档入列（新建「未命名」标签不记）。
      // 倒序／Windows 大小写不敏感去重／截上限全在 `pushRecentFile` 里，这里只判
      // 真变了才写设置（避免每次打开都白写一次磁盘）。
      if (doc.pathHint) {
        const current = settingsRef.current.recentFiles
        const next = pushRecentFile(current, doc.pathHint)
        if (next.join('\u0000') !== current.join('\u0000')) {
          void settingsStore.update({ recentFiles: next })
        }
        // M1-215 P7（Q5）：开档这一刻 mtime 就在手上，顺手记进「最近」时间列缓存——
        // 这一行的时间不必为此再读一次盘。
        const openedMtime = doc.mtimeMs
        if (typeof openedMtime === 'number') {
          const mtimeKey = recentFileKey(doc.pathHint)
          setRecentMtimes((previous) =>
            previous[mtimeKey] === openedMtime ? previous : { ...previous, [mtimeKey]: openedMtime },
          )
        }
      }
      const key = tabKeyOf(doc)
      const existing =
        key === null ? undefined : storeRef.current.tabs.tabs.find((tab) => tabKeyOf(tab) === key)
      dispatch({ type: 'open', doc })
      if (existing && doc.pathHint) {
        const prior = storeRef.current.docs[existing.id]
        if (prior && prior.text !== prior.savedText) {
          void probeExternalChange(existing.id, doc.pathHint)
        }
      }
    },
    [probeExternalChange, settingsStore],
  )

  // M1-215 P7（Q5）：切回窗口时刷新「现在」——隔天不重启软件，也能从「N 分钟前」
  // 跳到「N 天前」。不设定时器：窗挂后台时不白跑，靠这两个事件与列表重渲染重算。
  useEffect(() => {
    const refreshNow = (): void => setRecentNowMs(Date.now())
    window.addEventListener('focus', refreshNow)
    document.addEventListener('visibilitychange', refreshNow)
    return () => {
      window.removeEventListener('focus', refreshNow)
      document.removeEventListener('visibilitychange', refreshNow)
    }
  }, [])

  // M1-215 P7（Q5 过渡腿）：重启后设置里只剩路径，最多读 3 份拿 mtime；按 path 缓存，
  // 读失败（不存在／无权限）静默跳过——那一行只是不显示时间。换 `statFile` 见 M1-218。
  useEffect(() => {
    const readText = services.fileService.readText
    if (!readText) return
    const pending = settings.recentFiles
      .slice(0, RECENT_SHOWN_LIMIT)
      .filter((path) => recentMtimes[recentFileKey(path)] === undefined)
    if (pending.length === 0) return
    let cancelled = false
    void (async () => {
      const found: Record<string, number> = {}
      for (const path of pending) {
        try {
          const content = await readText(path)
          if (typeof content.mtimeMs === 'number') found[recentFileKey(path)] = content.mtimeMs
        } catch {
          // 读不到就不显示时间（Q5 静默分支）：不写「未知」，也不写 0。
        }
      }
      if (!cancelled && Object.keys(found).length > 0) {
        setRecentMtimes((previous) => ({ ...previous, ...found }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [services, settings.recentFiles, recentMtimes])

  /** 用主进程给的文本打开（菜单打开、第二实例、启动参数）。 */
  const applyHostFile = useCallback(
    (file: HostFileContent): void => {
      openWithReread({
        name: file.name,
        pathHint: file.path,
        text: file.text,
        mtimeMs: file.mtimeMs,
      })
      setStatus(`已打开 ${file.name}`)
    },
    [openWithReread],
  )

  /**
   * 「打开」对话框（M1-258）：起始目录取设置里的记录，**确认后**把这次所在目录写回。
   *
   * 取消不写——记的是用户选中的地方，不是他们划过的地方。写回走 `dirName`（文件父目录），
   * 与「选择文件夹」记的那个目录本身不是一回事。记录可用性由 main 侧 stat 判，这里不碰盘。
   */
  const openFile = useCallback(async (): Promise<void> => {
    try {
      const opened = await services.fileService.openFile(settingsRef.current.lastOpenDirs.file)
      if (!opened) {
        setStatus('已取消打开')
        return
      }
      openWithReread(opened)
      setStatus(`已打开 ${opened.name}`)
      if (opened.pathHint) {
        const dir = dirName(opened.pathHint)
        if (dir !== settingsRef.current.lastOpenDirs.file) {
          void settingsStore.update({ lastOpenDirs: { file: dir } })
        }
      }
    } catch (error) {
      setStatus(`打开失败：${describeError(error)}`)
    }
  }, [services, openWithReread, settingsStore])

  /** 菜单「打开…」意图走 ref：订阅效应不必随回调身份重挂（与 saveRef 同口径）。 */
  const openFileRef = useRef(openFile)
  openFileRef.current = openFile

  /**
   * 结算那条待答的覆盖询问（M1-173）。`ok` 与否就是「这次保存写不写盘」的答案。
   *
   * 只有一条 pending：先把 ref 清空再 resolve，重复结算（Esc 之后又点了「取消」、
   * 或关窗请求抢在前面）不会把同一条 promise 解析两次。`ok === false` 时**只**改
   * 状态栏文案——dirty 不动、`overwriteConfirm` 不清，下次保存仍要问（Chief
   * 2026-11-23 B 条第 3 款）。
   */
  const settleOverwrite = useCallback((ok: boolean): void => {
    const pending = overwriteAskRef.current
    if (!pending) return
    overwriteAskRef.current = null
    setOverwriteAsk(null)
    if (!ok) setStatus('已取消保存')
    pending.resolve(ok)
  }, [])
  /** 渲染期镜像：关窗请求／测试桥的 effect 拿不到最新的 settle（不吃依赖，走 ref）。 */
  const settleOverwriteRef = useRef(settleOverwrite)
  settleOverwriteRef.current = settleOverwrite

  /**
   * 问一次「要不要覆盖磁盘版本」，答案由自绘弹窗给。**单飞**：已经有待答请求时
   * 新的保存请求直接按「取消」结算（返回 false ⇒ 调用方返回 `null`），既不叠第二个
   * 弹窗，也不顶掉原来那条——原来那个 promise 还在等同一个答案。
   */
  const askOverwrite = useCallback((id: string, name: string): Promise<boolean> => {
    if (overwriteAskRef.current !== null) return Promise.resolve(false)
    setStatus(`「${name}」在磁盘上已被外部修改，等确认是否覆盖。`)
    return new Promise<boolean>((resolve) => {
      overwriteAskRef.current = { id, name, resolve }
      setOverwriteAsk({ id, name })
    })
  }, [])

  /**
   * 保存链路（M0-8 起按 id 存：自动保存与「重试保存」都要能指名标签，不再只认激活标签）。
   * 返回交给 `FileService` 的文本（测试桥的 round-trip 断言用它），取消或失败返回 null。
   * `silent` 只影响状态栏文案（自动保存不喊「已保存」打扰用户）。
   */
  const saveById = useCallback(
    async (
      id: string,
      options: {
        readonly silent?: boolean
        readonly throwOnError?: boolean
        /** 无条件弹「另存为」对话框：即使已有路径也不原地覆盖，原文件不动。 */
        readonly forceDialog?: boolean
        /**
         * M1-173：撞上 `overwriteIntent` 时的处理策略。
         * - `ask`（默认）：开自绘弹窗问一句，用户点「取消」就返回 null；
         * - `cancel`：**不问**，直接按取消结算（关窗保存序列用——弹窗本身是模态，
         *   不许在同一层里再叠一层问话），并把标签名交给 `onOverwriteBlocked`。
         */
        readonly overwritePolicy?: 'ask' | 'cancel'
        /** `overwritePolicy: 'cancel'` 时被拦下的标签名（调用方用它写中止说明）。 */
        readonly onOverwriteBlocked?: (name: string) => void
      } = {},
    ): Promise<string | null> => {
      const current = storeRef.current
      const doc = current.docs[id]
      const tab = tabOf(current.tabs, id)
      if (!doc || !tab) return null
      const silent = options.silent === true
      const forceDialog = options.forceDialog === true

      // R3-14：表格格内编辑态（textarea 持焦）时未提交值还不在 doc 里——保存前先写回
      // （`flushActiveTableCellEdit`：只写回、保持编辑态与焦点，不退出编辑；写回后读到的才是
      // 真值），否则第一次 Ctrl+S 写的是旧内容、第二次才含新值（beta.1 真机格 4①）。
      // 只对激活标签做：后台标签的格内编辑在切标签时已按 #W594 写回。
      if (id === current.tabs.activeId) {
        const view = editorRef.current?.getView()
        if (view) flushActiveTableCellEdit(view)
      }
      // 只有激活标签的 CM6 是真值源；后台标签用 React 镜像（两边由 onChange 同步）
      const text = id === current.tabs.activeId ? (editorRef.current?.getText() ?? doc.text) : doc.text
      // CM6 把换行归一成 LF，写盘前按原文件贴回去：CRLF / 混合换行不许被抹平
      const eol = eolOverridesRef.current.get(id) ?? doc.eol
      const outgoing = applyLineEndings(text, eol)
      const hasTarget = Boolean(doc.handle) || Boolean(tab.pathHint)
      const dirty = text !== doc.savedText

      // M1-7 知情覆盖（验收4）：磁盘已被外部改过而编辑器里有要保的内容（脏标签直接
      // Ctrl+S，或仲裁里选了「保留当前」），覆盖前确认一次；确认取消就什么都不写。
      // 自动保存被 gate 拦在 stale/待确认期间，不会走这条静默覆盖。
      //
      // M1-173：确认从原生 `window.confirm`（无头腿上恒 false、不可测）改成自绘弹窗。
      // 挂起期间的并发语义见 `askOverwrite`：新请求按取消结算、不顶掉原来那条。
      const overwriteIntent =
        (doc.stale === 'disk-changed' && dirty) || doc.overwriteConfirm === true
      if (overwriteIntent && !forceDialog && !silent) {
        if (options.overwritePolicy === 'cancel') {
          options.onOverwriteBlocked?.(tab.name)
          return null
        }
        if (!(await askOverwrite(id, tab.name))) return null
      }

      // M1-7 路由：文件已不在磁盘上（disk-missing）原地写回必然失败，改走「另存为」；
      // 覆盖意图下不带 mtime 基线（覆盖是用户刚确认过的），其余原地写回都带基线比对
      const routeDialog = !hasTarget || forceDialog || doc.stale === 'disk-missing'
      const skipBaseline = routeDialog || doc.stale !== undefined || overwriteIntent
      const target: OpenFile = {
        name: tab.name,
        pathHint: tab.pathHint,
        text: outgoing,
        handle: doc.handle,
        ...(skipBaseline || doc.mtimeMs === undefined ? {} : { mtimeMs: doc.mtimeMs }),
      }
      try {
        // 「另存为」不走原地写回：有路径也弹对话框，选完写新文件、原文件不动
        const result: SaveResult | null = routeDialog
          ? await services.fileService.saveFileAs(outgoing, tab.name)
          : await services.fileService.saveFile(target, outgoing)

        if (!result) {
          if (!silent) setStatus('已取消保存')
          return null
        }

        if (result.mode === 'conflict') {
          // main 的 mtime 比对拦下了这次写盘：磁盘内容没动，挂仲裁横幅等用户选边
          dispatch({ type: 'disk-changed', id })
          setStatus(`「${tab.name}」在磁盘上已被外部修改，这次保存没有写入（磁盘内容未动）`)
          return null
        }

        eolOverridesRef.current.delete(id)
        dispatch({
          type: 'saved',
          id,
          name: result.name,
          pathHint: result.mode === 'handle' ? (result.pathHint ?? tab.pathHint) : tab.pathHint,
          dropHandle: forceDialog,
          text,
          eol: captureLineEndings(outgoing),
          mtimeMs: result.mode === 'handle' ? result.mtimeMs : undefined,
        })
        setSaveFailures((previous) => clearSaveFailure(previous, id))
        setStatus(
          silent
            ? `已自动保存 ${result.name}`
            : forceDialog
              ? `已另存为 ${result.name}`
              : result.mode === 'download'
                ? `已下载到默认下载目录：${result.name}`
                : `已保存 ${result.name}`,
        )
        autosaveRef.current?.noteSaved(id)
        return outgoing
      } catch (error) {
        const message = describeError(error)
        setSaveFailures((previous) => recordSaveFailure(previous, id, message))
        setStatus(`「${tab.name}」保存失败：${message}`)
        // 自动保存要把真实原因交给控制器上报，别让它只能看到「没有写入磁盘」这种兜底文案
        if (options.throwOnError === true) throw error
        return null
      }
    },
    [askOverwrite, services],
  )

  /** 激活标签保存（按钮 / Ctrl+S / 菜单）。 */
  const saveActive = useCallback((): Promise<string | null> => {
    const id = storeRef.current.tabs.activeId
    return id ? saveById(id) : Promise.resolve(null)
  }, [saveById])

  /** 「另存为」（菜单 / Ctrl+Shift+S）：无条件弹对话框，写完标签切到新路径，原文件不动。 */
  const saveActiveAs = useCallback((): Promise<string | null> => {
    const id = storeRef.current.tabs.activeId
    return id ? saveById(id, { forceDialog: true }) : Promise.resolve(null)
  }, [saveById])

  /**
   * M1-152 关窗确认（自绘弹窗）。
   *
   * 分工：main 拦下 close、单飞、10s 超时按取消（`main/close-confirm.ts`）；渲染层
   * 只做三件事——按 prompt 开弹窗、跑「全部保存」序列、把三选一的回话发回去。
   * 序列放渲染层的理由：脏标签明细、未命名判据、保存链路（含「另存为」对话框）
   * 本来只有这里有；main 只认得「几个标签没存」这个数字。
   */

  /** 回话三选一：`save-all` 只由序列**全部成功**之后发出（Chief 红线第 1 条）。 */
  const answerClose = useCallback(
    (choice: HostCloseAnswer): void => {
      // 收起而非清空：`saveRuns` 留着，L2-3 / L2-5 在弹窗消失后还要读它
      const dismissed = dismissCloseConfirm(closeConfirmRef.current)
      closeConfirmRef.current = dismissed
      setCloseConfirm(dismissed)
      void services.closeConfirm.answer(choice)
    },
    [services],
  )

  /**
   * 「全部保存并关闭」/「重试」：逐个存脏标签，全部成功才回 `save-all`。
   *
   * `saveById(..., { throwOnError: true })`：IO 错抛出 → 失败态点名 + 原因；返回
   * null（取消保存位置 / 冲突未写入）→ 按「没有保存」中止，退回 prompt 并留一句
   * 说明，**不静默跳过**这个文件（Chief 红线第 3 条）。
   */
  const runCloseSaveAll = useCallback(async (): Promise<void> => {
    if (closeSavingRef.current) return
    const current = closeConfirmRef.current
    if (current.mode !== 'prompt' && current.mode !== 'failed') return
    // M1-173：序列开跑前先把挂着的覆盖询问按取消结算——同一时刻只许有一层模态，
    // 关窗弹窗压过来时那张「要不要覆盖」的弹窗必须让位（原来那条保存也就此作废）。
    settleOverwriteRef.current(false)

    // 两道闸都留着：状态机挡重复进入（`saveRuns` 只 +1），这把 ref 连同一帧内的
    // 两次点击一起挡——两次都进到这里时只有一个序列会真的跑起来。
    closeSavingRef.current = true
    const saving = beginCloseSave(current)
    closeConfirmRef.current = saving
    setCloseConfirm(saving)
    try {
      const now = storeRef.current
      const targets = closeSaveTargetsOf(
        now.tabs.tabs.map((tab) => {
          const doc = now.docs[tab.id]
          return {
            id: tab.id,
            name: tab.name,
            // 未命名＝既没有磁盘 handle 也没有路径提示，两条都要看
            unnamed: !doc?.handle && !tab.pathHint,
            dirty: isDirtyOf(now.docs, tab.id),
          }
        }),
      )
      const delayMs = closeSaveDelayRef.current
      // 撞上「外部修改」被拦下的那个标签：有值就说明这次中止是它引起的
      const blocked = { name: null as string | null }
      let savedCount = 0
      const result = await runCloseSaveSequence({
        targets,
        saveOne: async (target: CloseSaveTarget): Promise<CloseSaveStatus> => {
          // e2e 专用延迟：只为让 L2 停在 saving 帧取断言，生产恒 0
          if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs))
          const text = await saveById(target.id, {
            throwOnError: true,
            // 关窗序列里不叠第二层模态：撞上就中止，退回 prompt 写清冲突
            overwritePolicy: 'cancel',
            onOverwriteBlocked: (name) => {
              blocked.name = name
            },
          })
          if (text === null) return 'canceled'
          savedCount += 1
          return 'saved'
        },
      })
      if (result.ok) {
        answerClose('save-all')
        return
      }
      const blockedName = blocked.name
      const after =
        blockedName !== null
          ? // 已经写盘的那几个照实报（序列不是原子的），且 overwriteConfirm 不清
            abortCloseSave(closeConfirmRef.current, closeOverwriteNote(savedCount, blockedName))
          : result.aborted === 'cancel'
            ? revertCloseSave(closeConfirmRef.current, result.abortedFile ?? '')
            : failCloseSave(closeConfirmRef.current, result.failures)
      closeConfirmRef.current = after
      setCloseConfirm(after)
    } finally {
      closeSavingRef.current = false
    }
  }, [answerClose, saveById])

  /** 三选一的统一入口：弹窗按钮与测试桥 `closeConfirm.answer` 共用这一条。 */
  const answerCloseChoice = useCallback(
    (choice: HostCloseAnswer): void => {
      if (choice === 'save-all') {
        void runCloseSaveAll()
        return
      }
      answerClose(choice)
    },
    [answerClose, runCloseSaveAll],
  )

  /**
   * main 的关窗请求（浏览器腿 `available:false`，这条 effect 直接不挂）。
   * 重复 prompt 不叠加：`openCloseConfirm` 在非 idle 态原样返回。
   */
  useEffect(() => {
    const port = services.closeConfirm
    if (!port.available) return
    return port.onPrompt((unsaved) => {
      // M1-173：关窗请求优先——挂着的覆盖询问先按取消结算，别两层模态叠着问
      settleOverwriteRef.current(false)
      const next = openCloseConfirm(closeConfirmRef.current, unsaved)
      closeConfirmRef.current = next
      setCloseConfirm(next)
    })
  }, [services])

  /**
   * M1-173：真卸载时把待答的覆盖询问按取消结算——promise 不许悬挂（否则那条保存链
   * 永远卡在等答案上）。这里直接解析而不走 `settleOverwrite`：卸载后 setState 是
   * 空操作，也不该再动状态栏。
   */
  useEffect(() => {
    return () => {
      const pending = overwriteAskRef.current
      overwriteAskRef.current = null
      pending?.resolve(false)
    }
  }, [])

  /**
   * 重载的**应用段**（M1-7 语义的唯一实现）：横幅按钮（`reloadActive`，读真盘）与
   * M1-143 测试桥（`reloadFromDisk`，读虚拟工作区）共用这一个落笔点——桥口不许另造
   * 语义，两侧只差「文本从哪来」。
   */
  const applyReload = useCallback((id: string, text: string, mtimeMs?: number): void => {
    const tab = tabOf(storeRef.current.tabs, id)
    const captured = captureLineEndings(text)
    editorRef.current?.reloadDocument(id, captured.normalized)
    eolOverridesRef.current.delete(id)
    dispatch({ type: 'reloaded', id, text, mtimeMs })
    setStatus(`已重新载入「${tab?.name ?? id}」`)
  }, [])

  /**
   * 仲裁-重新载入（M1-7 验收3，未脏横幅按钮）：按磁盘文本重建该标签的 EditorState
   * （MarkdownEditor.reloadDocument：dispose + switchTo，撤销栈随之清空，符合
   * 「回到磁盘版本」的语义），eol 捕获也按磁盘内容重取。
   */
  const reloadActive = useCallback(async (): Promise<void> => {
    const current = storeRef.current
    const id = current.tabs.activeId
    const tab = id ? tabOf(current.tabs, id) : undefined
    const readText = services.fileService.readText
    if (!id || !tab?.pathHint || !readText) return
    try {
      const content = await readText(tab.pathHint)
      applyReload(id, content.text, content.mtimeMs)
    } catch (error) {
      // 读不到多半是文件真被删了：转入 disk-missing 口径（保存走另存为）
      dispatch({ type: 'disk-missing', id })
      setStatus(`重新载入失败：${describeError(error)}`)
    }
  }, [services, applyReload])

  /**
   * 仲裁-保留当前（M1-7 验收4）：以编辑器内容为准。stale 解除、基线丢弃并置
   * overwriteConfirm——下次保存前还要确认一次；autosave 在确认前保持挂起（验收5）。
   */
  const keepActiveCurrent = useCallback((): void => {
    const id = storeRef.current.tabs.activeId
    if (!id) return
    const name = tabOf(storeRef.current.tabs, id)?.name ?? ''
    dispatch({ type: 'kept-current', id })
    setStatus(`已保留当前编辑；下次保存「${name}」会先确认再覆盖磁盘版本`)
  }, [])

  /**
   * 导出 HTML（M0-28）：菜单、Ctrl+Shift+E 与工具栏按钮都调这一条。
   *
   * 文本取法与保存链路一致：激活标签以 CM6 为真值源，后台标签用 React 镜像。
   * 取消（用户在保存对话框点了取消）走「已取消导出」，不报红。
   */
  const exportActive = useCallback(async (): Promise<void> => {
    const exporter = services.exportHtml
    const current = storeRef.current
    const id = current.tabs.activeId
    const tab = id ? tabOf(current.tabs, id) : undefined
    if (!exporter || !id || !tab) return
    const doc = current.docs[id]
    // R3-14：格内编辑态未提交值还不在 doc 里——导出前先写回（保持编辑态与焦点），
    // 否则导出的 HTML 是旧内容（同 Ctrl+S 根因；`flushActiveTableCellEdit` 无编辑面即 no-op）。
    if (id === current.tabs.activeId) {
      const view = editorRef.current?.getView()
      if (view) flushActiveTableCellEdit(view)
    }
    const text = id === current.tabs.activeId ? (editorRef.current?.getText() ?? doc?.text ?? '') : (doc?.text ?? '')

    setExporting(true)
    setStatus('正在导出 HTML…')
    try {
      const outcome = await exporter({
        markdown: text,
        docName: tab.name,
        theme: appTheme,
        fonts: {
          fontFamily: settingsRef.current.editor.fontFamily,
          codeFontFamily: settingsRef.current.editor.codeFontFamily,
        },
        ...(tab.pathHint ? { docPath: tab.pathHint } : {}),
      })
      if (outcome.kind === 'cancelled') {
        setStatus('已取消导出')
        return
      }
      if (outcome.kind === 'failed') {
        setStatus(outcome.message)
        return
      }
      const { write, warnings } = outcome
      const degraded =
        warnings.length > 0 ? `（${warnings.length} 处降级：${warnings[0] ?? ''}）` : ''
      setStatus(
        write.mode === 'download'
          ? `已下载到默认下载目录：${write.name}${degraded}`
          : `已导出 ${write.name}${degraded}`,
      )
    } finally {
      setExporting(false)
    }
  }, [services, appTheme])

  /**
   * 导出 PDF（M1-4）：菜单「导出 PDF…」/ Ctrl+Shift+P（菜单 accelerator）与工具栏
   * 按钮都调这一条。同一条导出管线，产物走主进程 printToPDF；文本取法与 HTML
   * 导出一致。浏览器 runtime 没有这个入口（services.exportPdf 为 null）。
   */
  const pdfExportActive = useCallback(async (): Promise<void> => {
    const exporter = services.exportPdf
    const current = storeRef.current
    const id = current.tabs.activeId
    const tab = id ? tabOf(current.tabs, id) : undefined
    if (!exporter || !id || !tab) return
    const doc = current.docs[id]
    // R3-14：同 HTML 导出——格内编辑态未提交值先写回 doc 再读文本（Electron 直存 .pdf；
    // Tauri 2.0.8 走系统打印对话框；浏览器 exportPdf 为 null 到不了这里）。
    if (id === current.tabs.activeId) {
      const view = editorRef.current?.getView()
      if (view) flushActiveTableCellEdit(view)
    }
    const text = id === current.tabs.activeId ? (editorRef.current?.getText() ?? doc?.text ?? '') : (doc?.text ?? '')

    setPdfExporting(true)
    setStatus(services.runtime === 'tauri' ? '正在准备打印…' : '正在导出 PDF…')
    try {
      const outcome = await exporter({
        markdown: text,
        docName: tab.name,
        theme: appTheme,
        fonts: {
          fontFamily: settingsRef.current.editor.fontFamily,
          codeFontFamily: settingsRef.current.editor.codeFontFamily,
        },
        ...(tab.pathHint ? { docPath: tab.pathHint } : {}),
      })
      if (outcome.kind === 'cancelled') {
        setStatus('已取消导出')
        return
      }
      if (outcome.kind === 'failed') {
        setStatus(outcome.message)
        return
      }
      const { write, warnings } = outcome
      const degraded =
        warnings.length > 0 ? `（${warnings.length} 处降级：${warnings[0] ?? ''}）` : ''
      // R7-1 2.0.8（Tauri 打印/PDF，A 路线）：打印对话框无法区分「打印/另存/取消」，
      // 如实说打开了打印对话框；Electron 仍走直存 .pdf → 「已导出」。
      if (services.runtime === 'tauri') {
        setStatus(`已打开打印对话框（${write.name}）：可直接打印，或选 PDF 打印机另存${degraded}`)
        return
      }
      setStatus(`已导出 ${write.name}${degraded}`)
    } finally {
      setPdfExporting(false)
    }
  }, [services, appTheme])

  /** 自动保存用最新版 saveById：控制器只创建一次，不能吃旧闭包。 */
  const saveByIdRef = useRef(saveById)
  saveByIdRef.current = saveById

  // 自动保存控制器（M0-8）：只创建一次；开关/间隔靠 setConfig 即时生效
  useEffect(() => {
    const controller = createAutosave(
      {
        enabled: settingsRef.current.autosave.enabled,
        intervalMs: settingsRef.current.autosave.intervalMs,
      },
      {
        // M1-7 仲裁门（验收4/5）：stale 待仲裁期间、以及「保留当前」后等确认期间，
        // 自动保存一律挂起——否则下个周期就会把旧内容写回磁盘（Chief 裁定的竞争边界）。
        // 手动确认保存成功后 saved 清位，门自然打开，待办的自动保存续上。
        gate: (id) => autosaveGateOpen(storeRef.current.docs[id]),
        save: async (id) => {
          const current = storeRef.current
          const doc = current.docs[id]
          const tab = tabOf(current.tabs, id)
          // 没有落盘目标（未命名/从未保存）就不自动存：否则会弹「另存为」打断输入
          if (!doc || !tab || (!doc.handle && !tab.pathHint)) return
          const written = await saveByIdRef.current(id, { silent: true, throwOnError: true })
          if (written === null) {
            // 在飞保存撞上外部变更时，把真实原因带出来，别报「没有写入磁盘」兜底文案
            const stale = storeRef.current.docs[id]?.stale
            throw new Error(
              stale === 'disk-changed'
                ? '磁盘已被外部修改，这次自动保存没有写入（等仲裁）'
                : '自动保存没有写入磁盘',
            )
          }
        },
        onEvent: (event) => {
          // C1：失败不能按激活标签过滤。后台标签的自动保存失败同样记进状态栏，
          // 否则用户只能看到 tab 上的 ●，既不知道原因也没有重试入口。
          if (event.status === 'error') {
            const message = event.error ?? '未知错误'
            const name = tabOf(storeRef.current.tabs, event.id)?.name ?? '未命名'
            setSaveFailures((previous) => recordSaveFailure(previous, event.id, message))
            setStatus(`「${name}」自动保存失败：${message}`)
            // C3：激活标签报错时要复位状态栏的「自动保存中…」，否则它会和「重试保存」
            // 并排挂着，直到下一次编辑事件才消失（失败本身由 retry-save 兜）。
            if (event.id === storeRef.current.tabs.activeId) setAutosaveState('idle')
            return
          }
          if (event.id === storeRef.current.tabs.activeId) setAutosaveState(event.status)
        },
      },
    )
    autosaveRef.current = controller
    return () => {
      autosaveRef.current = null
      controller.dispose()
    }
  }, [])

  useEffect(() => {
    autosaveRef.current?.setConfig({
      enabled: settings.autosave.enabled,
      intervalMs: settings.autosave.intervalMs,
    })
  }, [settings.autosave.enabled, settings.autosave.intervalMs])

  /**
   * M1-168：脏标签关闭先开自绘弹窗（返回 true＝已拦下，本次不关）。
   * 已经在问另一个标签时不叠第二条（`close-confirm/state.ts` 的单飞语义）。
   */
  const openTabCloseConfirm = useCallback(
    (id: string, name: string, pending: TabClosePending | null = null): boolean => {
      // M1-173：单标签弹窗也是模态——开之前先把挂着的覆盖询问按取消结算（一层模态）
      settleOverwriteRef.current(false)
      if (tabCloseTargetRef.current !== null) return true
      const target = { id, name }
      const next = openCloseConfirm(closeCloseConfirm(tabCloseConfirmRef.current), 1)
      tabCloseTargetRef.current = target
      // M1-190：删除／改名那两条链把「问完接着干什么」一并挂上（不挂＝原来的关标签）
      tabClosePendingRef.current = pending
      setTabCloseTarget(target)
      tabCloseConfirmRef.current = next
      setTabCloseConfirm(next)
      return true
    },
    [],
  )

  /** 关标签：脏标签先走自绘弹窗；确认后才丢 `EditorState`（撤销栈一起丢）。 */
  const closeTabById = useCallback((id: string, force = false): boolean => {
    const current = storeRef.current
    const tab = tabOf(current.tabs, id)
    if (!tab) return false
    // M1-168（U6 第 2 条）：原生 `window.confirm` 退役——无头腿上恒 false 不可测，
    // 也给不出「全部保存并关闭」。改由自绘弹窗拿同一套三键口径问一句。
    if (isDirtyOf(current.docs, id) && !force) {
      return openTabCloseConfirm(id, tab.name)
    }
    const result = closeTab(current.tabs, id, { dirty: false })
    if (result.state === current.tabs) return false
    if (splitRightRef.current === id) {
      splitEditorRef.current?.disposeDocument(id)
      setSplitRightId(null)
    }
    editorRef.current?.disposeDocument(id)
    dispatch({ type: 'close', id })
    setSaveFailures((previous) => clearSaveFailure(previous, id))
    return true
  }, [openTabCloseConfirm])

  /** 收掉单标签关闭弹窗（取消／已处理完）：状态与目标全清，不跨次留 `saveRuns`。 */
  const clearTabClose = useCallback((): void => {
    tabCloseTargetRef.current = null
    tabClosePendingRef.current = null
    setTabCloseTarget(null)
    tabCloseConfirmRef.current = IDLE_CLOSE_CONFIRM
    setTabCloseConfirm(IDLE_CLOSE_CONFIRM)
  }, [])

  /**
   * 删除链第二段：开回收站确认框（§4②）。脏文件「先问」问完**不直接删**——A 案每次
   * 确认，关标签那一问与回收站这一问是两道，合成一道就等于替用户点了「移到回收站」。
   */
  const openTreeTrashConfirm = useCallback((entry: WorkspaceEntry): void => {
    setTreeConfirm({
      stage: 'trash',
      kind: entry.kind,
      path: entry.path,
      name: entry.name,
      reason: null,
      busy: false,
    })
  }, [])

  /**
   * 「不保存，直接关闭」：丢掉这条标签的修改直接关（`force` 绕过弹窗分支）。
   *
   * M1-190 起这条键还服务另外两条链，收尾按 `TabClosePending` 分岔：
   * - `rename`：**不关标签**——把磁盘文件改名，编辑器里的改动原样留着（用户选的就是不保存）；
   * - `delete`：先关标签，再开回收站确认框（§4② 的第二段，真删要用户再点一次）。
   */
  const discardTabClose = useCallback((): void => {
    const target = tabCloseTargetRef.current
    const pending = tabClosePendingRef.current
    clearTabClose()
    if (pending !== null && pending.kind === 'rename') {
      treeCommitRenameRef.current(pending.path, pending.name)
      return
    }
    if (target) closeTabById(target.id, true)
    if (pending !== null && pending.kind === 'delete' && pending.entry !== null) {
      openTreeTrashConfirm(pending.entry)
    }
  }, [clearTabClose, closeTabById, openTreeTrashConfirm])

  /** 「取消」：先问的那一步作废，别的什么都不发生（就地输入退回可编辑，值还在）。 */
  const cancelTabClose = useCallback((): void => {
    const pending = tabClosePendingRef.current
    setTreeEdit((previous) => (previous === null ? previous : { ...previous, busy: false }))
    clearTabClose()
    if (pending !== null && pending.kind === 'rename') requestTreeFocusRef.current(pending.path)
  }, [clearTabClose])

  /**
   * 「全部保存并关闭」/失败态「重试」：只存**这一个**标签，成功才关。
   * 三条与关窗序列同口径：取消保存位置退回 `prompt` 并留一句说明（不当失败）；
   * IO 错进 `failed` 点名 + 原因；`saving` 中不许再进（ref ＋ 状态机两道闸）。
   */
  const runTabCloseSave = useCallback(async (): Promise<void> => {
    if (tabCloseSavingRef.current) return
    const target = tabCloseTargetRef.current
    const current = tabCloseConfirmRef.current
    if (!target || (current.mode !== 'prompt' && current.mode !== 'failed')) return
    // M1-173：开跑前先结算挂着的覆盖询问（单层模态；原来那条保存按取消作废）
    settleOverwriteRef.current(false)
    tabCloseSavingRef.current = true
    const saving = beginCloseSave(current)
    tabCloseConfirmRef.current = saving
    setTabCloseConfirm(saving)
    try {
      // 单标签弹窗同样不叠第二层：撞上「外部修改」就按取消中止，退回 prompt 说明冲突
      const blocked = { name: null as string | null }
      const text = await saveById(target.id, {
        throwOnError: true,
        overwritePolicy: 'cancel',
        onOverwriteBlocked: (name) => {
          blocked.name = name
        },
      })
      if (text === null) {
        const blockedName = blocked.name
        const back =
          blockedName !== null
            ? abortCloseSave(
                tabCloseConfirmRef.current,
                `「${blockedName}」在磁盘上已被外部修改，先处理冲突再关闭。`,
              )
            : revertCloseSave(tabCloseConfirmRef.current, target.name)
        tabCloseConfirmRef.current = back
        setTabCloseConfirm(back)
        return
      }
      const pending = tabClosePendingRef.current
      clearTabClose()
      // M1-190：改名的链只存不改关（标签留着，内容已经是盘上的），删除的链先关再问回收站
      if (pending !== null && pending.kind === 'rename') {
        treeCommitRenameRef.current(pending.path, pending.name)
        return
      }
      closeTabById(target.id, true)
      if (pending !== null && pending.kind === 'delete' && pending.entry !== null) {
        openTreeTrashConfirm(pending.entry)
        return
      }
      setStatus(`已保存并关闭「${target.name}」`)
    } catch (error) {
      const after = failCloseSave(tabCloseConfirmRef.current, [
        { file: target.name, reason: describeError(error) },
      ])
      tabCloseConfirmRef.current = after
      setTabCloseConfirm(after)
    } finally {
      tabCloseSavingRef.current = false
    }
  }, [clearTabClose, closeTabById, openTreeTrashConfirm, saveById])

  // 桥口转发（放在渲染期赋值，桥的 useCallback 不必因这几个函数变化而重建）
  tabCloseAnswerRef.current = (choice: HostCloseAnswer): void => {
    if (choice === 'save-all') {
      void runTabCloseSave()
      return
    }
    if (choice === 'discard') {
      discardTabClose()
      return
    }
    clearTabClose()
  }

  const newTab = useCallback((): void => {
    // M1-243：新建不经过点标签，焦点得自己交（旗标由 [activeId] effect 消费）
    focusAfterSwitchRef.current = true
    dispatch({ type: 'open', doc: { name: '未命名.md', text: '' } })
    setStatus('已新建标签')
  }, [])

  const chooseWorkspace = useCallback(async (): Promise<void> => {
    if (!services.workspace.available) {
      setStatus('当前运行时不支持打开文件夹（需要 Electron 或 Edge 的目录选择器）')
      return
    }
    // 不写 `= null`：catch 里就 return，初值永远读不到（no-useless-assignment 会红）。
    let root: string | null
    try {
      // M1-258：起始目录＝上次确认的目录本身（不是它的父目录），失效由 main 侧兜回系统默认
      root = await services.workspace.choose(settingsRef.current.lastOpenDirs.workspace)
    } catch (error) {
      setStatus(`打开文件夹失败：${describeError(error)}`)
      return
    }
    if (!root) {
      setStatus('已取消打开文件夹')
      return
    }
    // 确认即写回（取消已在上面 return 掉）；扫树失败也保留这次选择——用户确实选了这个目录
    if (root !== settingsRef.current.lastOpenDirs.workspace) {
      void settingsStore.update({ lastOpenDirs: { workspace: root } })
    }
    // M1-169 U2：选择器关掉到树就位之间是「读取中」——这一段由侧栏自己说，
    // 不再让上一态的文案冒充结果（finally 兜住异常，宁可退回空态也不挂在转圈上）。
    setWorkspaceScanning(true)
    try {
      const scan = await services.workspace.scan(root)
      setWorkspace({ root, entries: scan.entries, truncated: scan.truncated })
      setExpanded(new Set<string>())
      setStatus(
        scan.truncated
          ? `已打开工作区 ${root}（文件过多，树已截断）`
          : `已打开工作区 ${root}`,
      )
    } catch (error) {
      setStatus(`打开文件夹失败：${describeError(error)}`)
    } finally {
      setWorkspaceScanning(false)
    }
  }, [services, settingsStore])

  const openWorkspaceFile = useCallback(
    async (entry: WorkspaceEntry): Promise<void> => {
      try {
        const opened = await services.workspace.readFile(entry.path)
        openWithReread({ ...opened, pathHint: opened.pathHint ?? entry.path })
        setStatus(`已打开 ${opened.name}`)
      } catch (error) {
        setStatus(`打开失败：${describeError(error)}`)
      }
    },
    [services, openWithReread],
  )

  /** M1-169 U1：空态「最近打开」的入口——与文件树同一段读盘/开档链路，只差路径来源。 */
  const openRecentFile = useCallback(
    (path: string): void => {
      void openWorkspaceFile({ name: baseNameOf(path), path, kind: 'file' })
    },
    [openWorkspaceFile],
  )

  /**
   * M1-233 快速打开的候选：文件树摊平成路径清单，只在工作区变化时重算。
   * 候选源就是 `scan()` 的结果（不另开遍历），所以「只搜当前工作区」是结构性的。
   */
  const quickOpenFiles = useMemo(
    () => flattenWorkspaceFiles(workspace?.entries ?? [], workspace?.root ?? null),
    [workspace],
  )

  // 虚拟工作区表（M1-5 测试注入面，仅浏览器 runtime 装配）：表变化 → 重扫文件树。
  // files=null 恢复「没有工作区」；有文件 → 合成树（root 固定名，e2e 可复现）。
  // Electron 没有这张表（services.search.virtual 恒 null），效果整体跳过。
  useEffect(() => {
    const virtual = services.search?.virtual ?? null
    if (!virtual) return
    const rescan = (): void => {
      const files = virtual.getFiles()
      setWorkspace(
        files === null
          ? null
          : { root: VIRTUAL_WORKSPACE_ROOT, entries: virtual.buildEntries(), truncated: false },
      )
      setExpanded(new Set<string>())
    }
    rescan()
    return virtual.subscribe(rescan)
  }, [services])

  const toggleDirectory = useCallback((path: string): void => {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  // ─────────── M1-190 文件树：新建／重命名／删除（编排全在这里，tree/* 只报事件） ───────────

  /** 树与展开集的镜像：mutation 之后的异步续跑读最新值，不读渲染闭包。 */
  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace
  const expandedRef = useRef(expanded)
  expandedRef.current = expanded
  /** 就地输入的最新值（提交回调在事件里跑，不能只靠重渲染）＋编辑序号发号器。 */
  const treeEditRef = useRef<TreeInlineEdit | null>(treeEdit)
  treeEditRef.current = treeEdit
  const treeEditSeqRef = useRef(0)
  const tabEditRef = useRef<TabInlineEdit | null>(tabEdit)
  tabEditRef.current = tabEdit
  const tabEditSeqRef = useRef(0)
  const tabRenameInputRef = useRef<HTMLInputElement>(null)
  /** 刷新锚点＝当前 roving tabindex 那一行：刷新回调在事件里跑，读镜像不读闭包。 */
  const treeFocusPathRef = useRef<string | null>(treeFocusPath)
  treeFocusPathRef.current = treeFocusPath
  /** 手动刷新的单飞闸：ref 而不是 state（同一拍连点两次时 state 还没落到 DOM）。 */
  const refreshInFlightRef = useRef(false)

  /** 请求把 DOM 焦点搬到某一行（序号递增才触发，重复点同一行也能再搬一次）。 */
  const requestTreeFocus = useCallback((path: string | null): void => {
    setTreeFocusPath(path)
    setTreeFocusSeq((seq) => seq + 1)
  }, [])
  useEffect(() => {
    requestTreeFocusRef.current = requestTreeFocus
  }, [requestTreeFocus])

  /** 路径 → 标签 id（`pathHint` 命中；Win 大小写折叠由 `toFileKey` 负责）。 */
  const tabIdForPath = useCallback((path: string): string | null => {
    const key = toFileKey(path)
    for (const tab of storeRef.current.tabs.tabs) {
      if (tab.pathHint !== undefined && toFileKey(tab.pathHint) === key) return tab.id
    }
    return null
  }, [])

  /** 树的 DOM 行（右键菜单的回焦节点；输入框也带 `data-path`，两态都能命中）。 */
  const treeRowElement = (path: string | null): HTMLElement | null => {
    if (path === null) return null
    for (const node of document.querySelectorAll<HTMLElement>('[data-path]')) {
      if (node.dataset.path === path) return node
    }
    return null
  }

  /**
   * 重扫并「锚定 + 定点展开」（票面 §6）：mutation 成功后树要回到刚动过的那一行，不许
   * 整棵收起来退到根。锚点在新树里存在 → 先把它的祖先链展开（定点展开）；不存在 →
   * 才退到最近的可见行（`nearestVisiblePath`），**不许跳过定点展开直接回退**。
   *
   * `move`：就地输入按 Tab 提交（§3.5）时给方向——锚点行提交后再按方向挪一格，否则焦点
   * 会被拉回原行、用户按 Tab 等于没动。
   *
   * `landing`：删除成功时给一串落点候选（`deleteLandingOrder` 算的 §4.6 顺序）。非空时
   * 只按这串取第一个还在新树上的行，**不走锚点／`nearestVisiblePath`**——被删掉的那一行
   * 在新树里本来就不存在，走锚点只会退到父目录。候选全落空＝树空，焦点交还给 `files-new`。
   */
  const rescanWorkspace = useCallback(
    async (
      anchor: string | null,
      move: 'next' | 'prev' | null = null,
      landing: readonly string[] | null = null,
      options: { readonly quiet?: boolean; readonly restoreFocus?: boolean } = {},
    ): Promise<void> => {
      const root = workspaceRef.current?.root ?? null
      if (root === null) return
      // `quiet`：手动刷新专用（m1-195，Designer 稿 §5）。首次扫描与 mutation 后的重扫仍
      // 走 `workspaceScanning`（那两处本来就该有「读取中…」）；手动刷新期间树行、根名
      // 都不许闪空，在飞状态由刷新钮自己的 `aria-busy` 报。
      const quiet = options.quiet === true
      // `restoreFocus`（#W27 D1）：只有触发者在树内（右键菜单／树内键盘）或自动重扫才把
      // roving 焦点搬回树。侧栏头的刷新钮触发时焦点原本不在树上，搬走＝把用户焦点抢进树。
      // 它只管「搬焦点」：下面的定点展开照旧执行，展开态与选区保持不打折扣。
      const restoreFocus = options.restoreFocus !== false
      if (!quiet) setWorkspaceScanning(true)
      try {
        const scan = await services.workspace.scan(root)
        setWorkspace({ root, entries: scan.entries, truncated: scan.truncated })
        if (landing !== null) {
          const hit = landing.find((candidate) => findEntry(scan.entries, candidate) !== null) ?? null
          if (hit !== null) {
            const chain = ancestorsOf(scan.entries, hit) ?? []
            const missing = chain.filter((path) => !expandedRef.current.has(path))
            if (missing.length > 0) {
              const next = new Set(expandedRef.current)
              for (const path of missing) next.add(path)
              expandedRef.current = next
              setExpanded(next)
            }
          }
          if (restoreFocus) requestTreeFocus(hit)
          return
        }
        let focus: string | null = null
        if (anchor !== null && findEntry(scan.entries, anchor) !== null) {
          const chain = ancestorsOf(scan.entries, anchor) ?? []
          const missing = chain.filter((path) => !expandedRef.current.has(path))
          if (missing.length > 0) {
            const next = new Set(expandedRef.current)
            for (const path of missing) next.add(path)
            expandedRef.current = next
            setExpanded(next)
          }
          focus = anchor
        }
        if (focus === null && anchor !== null) {
          focus = nearestVisiblePath(visibleRows(scan.entries, expandedRef.current), anchor)
        }
        if (move !== null && focus !== null) {
          const visible = visibleRows(scan.entries, expandedRef.current)
          const index = visible.findIndex((row) => row.path === focus)
          const target =
            index < 0 ? undefined : move === 'next' ? visible[index + 1] : visible[index - 1]
          if (target !== undefined) focus = target.path
        }
        if (restoreFocus) requestTreeFocus(focus)
      } catch (error) {
        // 失败时树保持刷新前内容（不空、不回根）：这里只报状态栏，不动 `workspace`。
        setStatus(`读取文件夹失败：${describeError(error)}`)
      } finally {
        if (!quiet) setWorkspaceScanning(false)
      }
    },
    [requestTreeFocus, services],
  )

  /**
   * M1-195 手动刷新：主入口＝侧栏头的 `files-refresh`，次入口＝树右键菜单末项
   * （`tree-menu-refresh`）。ADR-0025 §7 写的「手动刷新语义」两个入口都从这里进。
   *
   * 走**既有** `rescanWorkspace`，不另起通道：同一把 `services.workspace.scan`、同一套
   * 锚定＋定点展开。锚点＝传进来的那一行（右键菜单给的是**被右键的那一行**，D3）或当前
   * 树焦点行（`treeFocusPathRef`），所以刷新后展开态与选区按 m1-190 §6 原样保持。
   *
   * `source`（#W27 D1）＝触发者原来在哪：只有 `'tree'`（右键菜单／树内键盘触发）才把
   * roving 焦点搬回树；`'sidebar'`（头部钮）焦点原本不在树上，收尾不许搬——钮自己的
   * 焦点由下面那个 effect 接回来。搬不搬焦点只影响焦点，不影响锚定与定点展开。
   *
   * 单飞：`refreshInFlightRef` 在飞直接 return——头部钮与菜单项都从这里进，所以两处
   * 入口共用同一道闸；钮同时 `disabled`＋`aria-busy`，连点两下只发一次 scan，
   * 刷新期间树不假死也不重入。在飞最短 `REFRESH_MIN_BUSY_MS`（#W27 D2）：`Promise.all`
   * 只把「钮回常态」押后，scan 立刻发，读数不受影响。
   */
  const refreshTree = useCallback(
    async (source: 'sidebar' | 'tree', anchor: string | null = null): Promise<void> => {
      if (refreshInFlightRef.current) return
      if (workspaceRef.current === null) return
      refreshInFlightRef.current = true
      // 头部钮触发：记下它，收尾把焦点接回来（在飞期钮 disabled，浏览器把焦点退回 body）。
      refreshReturnFocusRef.current = source === 'sidebar' ? refreshButtonRef.current : null
      setTreeRefreshing(true)
      try {
        await Promise.all([
          rescanWorkspace(anchor ?? treeFocusPathRef.current, null, null, {
            quiet: true,
            restoreFocus: source === 'tree',
          }),
          sleep(REFRESH_MIN_BUSY_MS),
        ])
      } finally {
        refreshInFlightRef.current = false
        setTreeRefreshing(false)
      }
    },
    [rescanWorkspace],
  )

  /**
   * #W27 D1 收尾：头部钮触发的那次刷新结束后把焦点交回钮。只接「焦点还在 body／本来就
   * 在钮上」这一种——用户刷新期间点了编辑器或标签，不许把焦点抢回来。
   *
   * 必须放在提交之后（`treeRefreshing` 已转 false、钮重新可用）：disabled 的钮 `.focus()`
   * 是空操作，在 `finally` 里同步调用不会生效。
   */
  useEffect(() => {
    if (treeRefreshing) return
    const trigger = refreshReturnFocusRef.current
    if (trigger === null) return
    refreshReturnFocusRef.current = null
    const active = document.activeElement
    if (active === null || active === document.body || active === trigger) trigger.focus()
  }, [treeRefreshing])

  /** 进入就地命名态：新建后命名与 F2／菜单重命名共用，初值与选区按文件／目录分口径。 */
  const beginTreeEdit = useCallback((path: string, name: string, kind: 'file' | 'directory'): void => {
    treeEditSeqRef.current += 1
    const selection = initialSelection(name, kind)
    const next: TreeInlineEdit = {
      path,
      value: selection.value,
      busy: false,
      error: null,
      seq: treeEditSeqRef.current,
      start: selection.start,
      end: selection.end,
    }
    treeEditRef.current = next
    setTreeFocusPath(path)
    setTreeEdit(next)
  }, [])

  /** 名字落盘：七态按通道给的结果分支，成功才收输入框。 */
  const commitTreeRename = useCallback(
    async (from: string, name: string, move: 'next' | 'prev' | null = null): Promise<void> => {
      // Tab 提交的方向只对本次提交有效，读完即清（失败留在输入框时也不许带出去）
      const direction = move ?? treeEditMoveRef.current
      treeEditMoveRef.current = null
      const entry =
        workspaceRef.current === null ? null : findEntry(workspaceRef.current.entries, from)
      const kind = entry?.kind ?? 'file'
      const working: TreeInlineEdit | null = treeEditRef.current === null ? null : { ...treeEditRef.current, busy: true, error: null }
      treeEditRef.current = working
      setTreeEdit(working)
      setTreeMutating(true)
      const fail = (message: string): void => {
        const back: TreeInlineEdit | null = treeEditRef.current === null ? null : { ...treeEditRef.current, busy: false, error: message }
        treeEditRef.current = back
        setTreeEdit(back)
      }
      try {
        const result = await services.workspace.rename(from, name)
        if (result.kind === 'ok') {
          const next = result.path
          // 命中标签只改 name／pathHint，**不动 tab.id**：迁 id 会换 CM6 session 键，
          // 撤销栈与滚动位一起丢（理由见 app-store `retarget` 的注释）。
          for (const tab of storeRef.current.tabs.tabs) {
            const hint = tab.pathHint
            if (hint === undefined) continue
            const moved = followRename(hint, from, next, kind)
            if (moved === null || moved === hint) continue
            dispatch({ type: 'retarget', id: tab.id, name: baseNameOf(moved), pathHint: moved })
          }
          // 目录改名：展开集按前缀重写（脏缓冲与 mtime 一律不动）
          if (kind === 'directory') {
            const rewritten = new Set<string>()
            for (const path of expandedRef.current) {
              rewritten.add(followRename(path, from, next, 'directory') ?? path)
            }
            expandedRef.current = rewritten
            setExpanded(rewritten)
          }
          treeEditRef.current = null
          setTreeEdit(null)
          await rescanWorkspace(next, direction)
          setStatus(`已重命名为「${baseNameOf(next)}」`)
          return
        }
        if (result.kind === 'not-found') {
          treeEditRef.current = null
          setTreeEdit(null)
          await rescanWorkspace(from)
          setStatus(`「${baseNameOf(from)}」已不在磁盘上`)
          return
        }
        // 名字不行（invalid-name／conflict／outside-root／failed／trash-failed）：留在输入框里说
        fail(treeMutationMessage(result, '重命名'))
      } catch (error) {
        fail(`重命名失败：${describeError(error)}`)
      } finally {
        setTreeMutating(false)
      }
    },
    [dispatch, rescanWorkspace, services],
  )

  // ---------------------------------------------------------------------------
  // R7-1 2.0.8：标签重命名（A+B：双击标签名 / 标签聚焦 F2 / 右键标签「重命名」）
  // 与文件树重命名同一条通道（workspace.rename，七态文案一致）；tab id 不动（撤销栈/
  // 滚动位保留），成功后标签名+pathHint 跟、树重扫、状态栏报；失败留输入框+状态栏报。
  // ---------------------------------------------------------------------------
  /**
   * 这个标签能不能改名：已落盘（有 pathHint）且有工作区写通道。虚拟工作区（测试注入面/
   * 浏览器预览）与文件树共用同一条 `workspace.rename`，树能改标签也能改；未保存新文档
   * （无 pathHint）不提供（与文件树 rename 只对树里已落盘条目同口径）。
   */
  const canRenameTab = useCallback(
    (tab: { readonly pathHint?: string }): boolean =>
      tab.pathHint !== undefined && services.workspace !== undefined,
    [services],
  )

  const beginTabRename = useCallback(
    (tabId: string): void => {
      if (tabEditRef.current?.busy === true) return
      const tab = tabOf(storeRef.current.tabs, tabId)
      if (!tab) return
      if (tab.pathHint === undefined) {
        setStatus('未保存的文档请先保存再重命名')
        return
      }
      if (!canRenameTab(tab)) {
        setStatus('当前工作区不支持重命名')
        return
      }
      const selection = initialSelection(tab.name, 'file')
      tabEditSeqRef.current += 1
      const next: TabInlineEdit = {
        id: tabId,
        value: selection.value,
        busy: false,
        error: null,
        seq: tabEditSeqRef.current,
        start: selection.start,
        end: selection.end,
      }
      tabEditRef.current = next
      setTabEdit(next)
    },
    [canRenameTab],
  )

  const updateTabEditValue = useCallback((value: string): void => {
    const current = tabEditRef.current
    if (current === null) return
    const next = { ...current, value }
    tabEditRef.current = next
    setTabEdit(next)
  }, [])

  const cancelTabRename = useCallback((): void => {
    tabEditRef.current = null
    setTabEdit(null)
    editorRef.current?.focus()
  }, [])

  const commitTabRename = useCallback(
    async (tabId: string): Promise<void> => {
      const edit = tabEditRef.current
      if (edit === null || edit.id !== tabId || edit.busy) return
      const tab = tabOf(storeRef.current.tabs, tabId)
      const from = tab?.pathHint
      if (!tab || from === undefined) {
        tabEditRef.current = null
        setTabEdit(null)
        return
      }
      const fail = (message: string): void => {
        const current = tabEditRef.current ?? edit
        const back: TabInlineEdit = { ...current, busy: false, error: message }
        tabEditRef.current = back
        setTabEdit(back)
        setStatus(message)
      }
      const name = edit.value.trim()
      if (name.length === 0) {
        fail('重命名失败：名字不能为空')
        return
      }
      if (name === tab.name) {
        tabEditRef.current = null
        setTabEdit(null)
        return
      }
      const working: TabInlineEdit = { ...edit, busy: true, error: null }
      tabEditRef.current = working
      setTabEdit(working)
      try {
        const result = await services.workspace.rename(from, name)
        if (result.kind === 'ok') {
          const next = result.path
          // 命中标签只改 name/pathHint，**不动 tab.id**（同树重命名：迁 id 会换 CM6 session
          // 键，撤销栈与滚动位一起丢）。同一路径的其它标签一起跟。
          for (const t of storeRef.current.tabs.tabs) {
            const hint = t.pathHint
            if (hint === undefined) continue
            const moved = followRename(hint, from, next, 'file')
            if (moved === null || moved === hint) continue
            dispatch({ type: 'retarget', id: t.id, name: baseNameOf(moved), pathHint: moved })
          }
          tabEditRef.current = null
          setTabEdit(null)
          await rescanWorkspace(next, null, null, { restoreFocus: false })
          setStatus(`已重命名为「${baseNameOf(next)}」`)
          editorRef.current?.focus()
          return
        }
        if (result.kind === 'not-found') {
          tabEditRef.current = null
          setTabEdit(null)
          await rescanWorkspace(from, null, null, { restoreFocus: false })
          setStatus(`「${baseNameOf(from)}」已不在磁盘上`)
          return
        }
        fail(treeMutationMessage(result, '重命名'))
      } catch (error) {
        fail(`重命名失败：${describeError(error)}`)
      }
    },
    [dispatch, rescanWorkspace, services],
  )

  /** 右键标签的小菜单（重命名/关闭）：复用自绘 `ContextMenu`，不新增命令/事件。 */
  const openTabMenu = useCallback(
    (tabId: string, x: number, y: number): void => {
      const tab = tabOf(storeRef.current.tabs, tabId)
      if (!tab) return
      const items: MenuSpec[] = [
        { kind: 'item', id: 'tab.rename', label: '重命名', disabled: !canRenameTab(tab) },
        {
          kind: 'item',
          id: 'tab.split',
          label: splitRightRef.current === tabId ? '取消双栏（右栏）' : '在右侧打开（双栏）',
        },
        { kind: 'item', id: 'tab.close', label: '关闭' },
      ]
      setContextMenu({
        items,
        x,
        y,
        resolve: (id) => {
          setContextMenu(null)
          if (id === 'tab.rename') beginTabRename(tabId)
          else if (id === 'tab.close') closeTabById(tabId)
          else if (id === 'tab.split') setSplitRightId((current) => (current === tabId ? null : tabId))
        },
      })
    },
    [beginTabRename, canRenameTab, closeTabById],
  )

  // 进入就地编辑后聚焦并选中主干（与文件树 initialSelection 同口径）；失败重聚焦输入框。
  useEffect(() => {
    if (tabEdit === null) return
    const input = tabRenameInputRef.current
    if (input === null) return
    input.focus()
    input.setSelectionRange(tabEdit.start, tabEdit.end)
  }, [tabEdit?.id, tabEdit?.error])

  useEffect(() => {
    treeCommitRenameRef.current = (path, name) => {
      void commitTreeRename(path, name)
    }
  }, [commitTreeRename])

  /** 关掉被删路径下的所有标签（目录按前缀，文件按同路径）；脏的也强制关——已经问过了。 */
  const closeTabsUnder = useCallback(
    (path: string, kind: 'file' | 'directory'): void => {
      const targets = storeRef.current.tabs.tabs.filter(
        (tab) => tab.pathHint !== undefined && isUnderPath(tab.pathHint, path, kind),
      )
      for (const tab of targets) closeTabById(tab.id, true)
    },
    [closeTabById],
  )

  /** ① 回收站那一段。`ok` 收树；`trash-failed` 才开第二道框（§4③，唯一合法 deleteHard 入口）。 */
  const runTreeTrash = useCallback(
    async (entry: {
      readonly path: string
      readonly name: string
      readonly kind: 'file' | 'directory'
    }): Promise<void> => {
      setTreeConfirm({
        stage: 'trash',
        kind: entry.kind,
        path: entry.path,
        name: entry.name,
        reason: null,
        busy: true,
      })
      setTreeMutating(true)
      // 落点序必须在删除前取：删完再看树，这一行已经不在，数不出「下一行」。
      const landing = deleteLandingOrder(
        workspaceRef.current === null
          ? []
          : visibleRows(workspaceRef.current.entries, expandedRef.current),
        entry.path,
        entry.kind,
      )
      try {
        const result = await services.workspace.trash(entry.path)
        if (result.kind === 'ok') {
          setTreeConfirm(null)
          closeTabsUnder(entry.path, 'file')
          await rescanWorkspace(entry.path, null, landing)
          setStatus(`已把「${entry.name}」移到回收站`)
          return
        }
        if (result.kind === 'trash-failed') {
          setTreeConfirm({
            stage: 'hard',
            kind: entry.kind,
            path: entry.path,
            name: entry.name,
            reason: result.reason,
            busy: false,
          })
          return
        }
        setTreeConfirm(null)
        if (result.kind === 'not-found') {
          // §4④：盘上已经没有了，不弹框，重扫完事
          await rescanWorkspace(entry.path)
          setStatus(`「${entry.name}」已不在磁盘上`)
          return
        }
        setStatus(treeMutationMessage(result, '删除'))
        requestTreeFocus(entry.path)
      } catch (error) {
        setTreeConfirm(null)
        setStatus(`删除失败：${describeError(error)}`)
        requestTreeFocus(entry.path)
      } finally {
        setTreeMutating(false)
      }
    },
    [closeTabsUnder, requestTreeFocus, rescanWorkspace, services],
  )

  /** ② 永久删除那一段（只在 `trash-failed` 之后出现）。 */
  const runTreeHard = useCallback(
    async (state: TreeConfirmState): Promise<void> => {
      setTreeConfirm({ ...state, busy: true })
      setTreeMutating(true)
      // 同回收站段：落点序在删除前取，`state.path` 这一行删完就数不出下一行了。
      const landing = deleteLandingOrder(
        workspaceRef.current === null
          ? []
          : visibleRows(workspaceRef.current.entries, expandedRef.current),
        state.path,
        state.kind,
      )
      try {
        const result = await services.workspace.deleteHard(state.path)
        if (result.kind === 'ok') {
          setTreeConfirm(null)
          closeTabsUnder(state.path, 'file')
          await rescanWorkspace(state.path, null, landing)
          setStatus(`已永久删除「${state.name}」`)
          return
        }
        setTreeConfirm(null)
        if (result.kind === 'not-found') {
          await rescanWorkspace(state.path)
          setStatus(`「${state.name}」已不在磁盘上`)
          return
        }
        setStatus(treeMutationMessage(result, '删除'))
        requestTreeFocus(state.path)
      } catch (error) {
        setTreeConfirm(null)
        setStatus(`删除失败：${describeError(error)}`)
        requestTreeFocus(state.path)
      } finally {
        setTreeMutating(false)
      }
    },
    [closeTabsUnder, requestTreeFocus, rescanWorkspace, services],
  )

  const runTreeConfirm = useCallback((): void => {
    const state = treeConfirm
    if (state === null || state.busy) return
    if (state.stage === 'trash') {
      void runTreeTrash(state)
      return
    }
    void runTreeHard(state)
  }, [runTreeHard, runTreeTrash, treeConfirm])

  /**
   * 删除入口（§4①）：当前打开的文件且脏 → **先走关标签确认链**，取消即终止；确认之后
   * 才进回收站框。不脏、或不是当前打开的文件 → 直接进回收站框。
   */
  const requestTreeDelete = useCallback(
    (entry: WorkspaceEntry): void => {
      setTreeMenu(null)
      const tabId = tabIdForPath(entry.path)
      const tab = tabId === null ? null : (tabOf(storeRef.current.tabs, tabId) ?? null)
      if (tabId !== null && tab !== null && isDirtyOf(storeRef.current.docs, tabId)) {
        openTabCloseConfirm(tabId, tab.name, {
          kind: 'delete',
          entry,
          path: entry.path,
          name: entry.name,
        })
        return
      }
      setTreeConfirm({
        stage: 'trash',
        kind: entry.kind,
        path: entry.path,
        name: entry.name,
        reason: null,
        busy: false,
      })
    },
    [openTabCloseConfirm, tabIdForPath],
  )

  /** 取消就地命名：名字没改、不发请求；新建文件夹按 Esc 口径**留空目录不回滚**（§2）。 */
  const cancelTreeEdit = useCallback((): void => {
    treeEditMoveRef.current = null
    const edit = treeEditRef.current
    treeEditRef.current = null
    setTreeEdit(null)
    requestTreeFocus(edit?.path ?? null)
  }, [requestTreeFocus])

  /**
   * 提交就地命名。三条本地短路（§2）：名字没改、去空白后为空、正在提交中——都**不发请求**；
   * 空名字按取消处理。脏文件改名先问（验收第 24 条／ADR-0025 裁决⑥）。
   */
  const submitTreeEdit = useCallback((direction?: 'next' | 'prev'): void => {
    const edit = treeEditRef.current
    if (edit === null || edit.busy) return
    treeEditMoveRef.current = direction ?? null
    const trimmed = edit.value.trim()
    const entry =
      workspaceRef.current === null ? null : findEntry(workspaceRef.current.entries, edit.path)
    const currentName = entry?.name ?? baseNameOf(edit.path)
    if (trimmed === '' || trimmed === currentName) {
      cancelTreeEdit()
      return
    }
    if (entry !== null && entry.kind === 'file') {
      const tabId = tabIdForPath(edit.path)
      const tab = tabId === null ? null : (tabOf(storeRef.current.tabs, tabId) ?? null)
      if (tabId !== null && tab !== null && isDirtyOf(storeRef.current.docs, tabId)) {
        const busy = { ...edit, busy: true, error: null }
        treeEditRef.current = busy
        setTreeEdit(busy)
        openTabCloseConfirm(tabId, tab.name, {
          kind: 'rename',
          entry,
          path: edit.path,
          name: trimmed,
        })
        return
      }
    }
    void commitTreeRename(edit.path, trimmed, direction ?? null)
  }, [cancelTreeEdit, commitTreeRename, openTabCloseConfirm, tabIdForPath])

  /**
   * 新建文件：**不进就地输入**（§2）。落一个 `未命名.md`（撞名由通道 `uniqueName` 序号化），
   * rescan 以 `ok.path` 为锚，然后走既有打开链进编辑态、焦点进编辑器。
   */
  const createTreeFile = useCallback(
    async (dir: string): Promise<void> => {
      setTreeMenu(null)
      setTreeMutating(true)
      try {
        const result = await services.workspace.createFile({ dir, name: '未命名.md', unique: true })
        if (result.kind !== 'ok') {
          setStatus(treeMutationMessage(result, '新建文件'))
          return
        }
        await rescanWorkspace(result.path)
        await openWorkspaceFile({ name: baseNameOf(result.path), path: result.path, kind: 'file' })
        // 焦点进编辑器：直接摸 ref（`restoreEditorFocus` 在下面才声明，这里取不到）
        editorRef.current?.focus()
      } catch (error) {
        setStatus(`新建文件失败：${describeError(error)}`)
      } finally {
        setTreeMutating(false)
      }
    },
    [openWorkspaceFile, rescanWorkspace, services],
  )

  /** 新建文件夹：先建后命名（Esc 留空目录、不回滚、不调 deleteHard）。 */
  const createTreeFolder = useCallback(
    async (dir: string): Promise<void> => {
      setTreeMenu(null)
      setTreeMutating(true)
      try {
        const result = await services.workspace.createFolder({
          dir,
          name: '新建文件夹',
          unique: true,
        })
        if (result.kind !== 'ok') {
          setStatus(treeMutationMessage(result, '新建文件夹'))
          return
        }
        const name = baseNameOf(result.path)
        await rescanWorkspace(result.path)
        beginTreeEdit(result.path, name, 'directory')
        setStatus('已新建文件夹，输入名字后回车')
      } catch (error) {
        setStatus(`新建文件夹失败：${describeError(error)}`)
      } finally {
        setTreeMutating(false)
      }
    },
    [beginTreeEdit, rescanWorkspace, services],
  )

  /** 右键菜单（行与空白处两个入口，§5：不可变更时整组不渲染，所以这里先判谓词）。 */
  const openTreeContextMenu = useCallback(
    (entry: WorkspaceEntry | null, x: number, y: number): void => {
      if (!services.workspace.available) return
      const root = workspaceRef.current?.root ?? ''
      if (entry === null) {
        setTreeMenu({
          target: { kind: 'new', path: null, name: null, entryKind: null, dir: root },
          x,
          y,
          trigger: null,
        })
        return
      }
      setTreeMenu({
        target: {
          kind: 'node',
          path: entry.path,
          name: entry.name,
          entryKind: entry.kind,
          dir: entry.kind === 'directory' ? entry.path : dirName(entry.path),
        },
        x,
        y,
        trigger: treeRowElement(entry.path),
      })
    },
    [services],
  )

  /** 菜单里的节点项按路径取条目（条目可能刚被别处删掉，取不到就当没事发生）。 */
  const menuEntry = (path: string): WorkspaceEntry | null =>
    workspaceRef.current === null ? null : findEntry(workspaceRef.current.entries, path)


  // 保存链路最新版本留给事件订阅与测试桥（它们不该因为闭包过期而存旧文本）
  const saveRef = useRef(saveActive)
  useEffect(() => {
    saveRef.current = saveActive
  }, [saveActive])
  const saveAsRef = useRef(saveActiveAs)
  useEffect(() => {
    saveAsRef.current = saveActiveAs
  }, [saveActiveAs])
  const exportRef = useRef(exportActive)
  useEffect(() => {
    exportRef.current = exportActive
  }, [exportActive])
  const pdfExportRef = useRef(pdfExportActive)
  useEffect(() => {
    pdfExportRef.current = pdfExportActive
  }, [pdfExportActive])
  const closeRef = useRef(closeTabById)
  useEffect(() => {
    closeRef.current = closeTabById
  }, [closeTabById])

  /**
   * M1-86 专注模式开关：真值只有设置一处（菜单勾选态由主进程镜像、快捷键走这里），
   * 编辑器侧的装饰由 `focusMode` prop 派发——三处入口同一条写路径。
   */
  const toggleFocusMode = useCallback((): void => {
    settingsStore.update({ editor: { focusMode: !settingsRef.current.editor.focusMode } })
  }, [settingsStore])
  const toggleFocusModeRef = useRef(toggleFocusMode)
  useEffect(() => {
    toggleFocusModeRef.current = toggleFocusMode
  }, [toggleFocusMode])

  /**
   * M1-87 打字机模式开关：与专注模式同一条形态——真值只有设置一处（菜单勾选态由主进程
   * 镜像、快捷键走这里），编辑器侧的滚动跟随由 `typewriterMode` prop 派发。
   */
  const toggleTypewriterMode = useCallback((): void => {
    settingsStore.update({
      editor: { typewriterMode: !settingsRef.current.editor.typewriterMode },
    })
  }, [settingsStore])
  const toggleTypewriterModeRef = useRef(toggleTypewriterMode)
  useEffect(() => {
    toggleTypewriterModeRef.current = toggleTypewriterMode
  }, [toggleTypewriterMode])

  /**
   * M1-236 源码模式开关：与专注/打字机不同，真值**不进设置**（重启回 hybrid 是票面边界），
   * 所以是本组件本地 state。切换只换 `mode` prop，编辑器走既有 compartment 重配，
   * 同一个 EditorState 不重建——光标位与滚动位因此天然保留。
   */
  const sourceModeRef = useRef(sourceMode)
  useEffect(() => {
    sourceModeRef.current = sourceMode
  }, [sourceMode])

  const toggleSourceMode = useCallback((): void => {
    // W346 诊断打点（Chief #W363）：切换处理的第一行。logModeSwitchStart 内部吞
    // 异常，收集失败也照常切换——打点绝不影响行为。state 是布尔，折算成模式名。
    const fromMode = sourceModeRef.current ? 'source' : 'hybrid'
    logModeSwitchStart(
      fromMode,
      fromMode === 'hybrid' ? 'source' : 'hybrid',
      editorRef.current?.getView() ?? null,
    )
    setSourceMode((on) => !on)
  }, [])
  const toggleSourceModeRef = useRef(toggleSourceMode)
  useEffect(() => {
    toggleSourceModeRef.current = toggleSourceMode
  }, [toggleSourceMode])

  /**
   * M1-270 自检读数复制：走既有剪贴板通道（`rendererHost.copyText`，与右键「复制」同路）。
   * 浏览器预览腿没有主进程桥，退到 Clipboard API——两条腿都能复制，读数才带得回来。
   */
  const copySelfCheckReading = useCallback(async (text: string): Promise<void> => {
    const copy = services.rendererHost.copyText
    if (copy) {
      await copy(text)
      return
    }
    await navigator.clipboard.writeText(text)
  }, [services.rendererHost])

  /**
   * M1-157 关于弹窗：版本号唯一来源是运行时 `app.getVersion()`（主进程 `host.app:version`）。
   * 渲染层**不 import package.json**——打包态那份 JSON 与安装包 FileVersion 可能不同步，
   * 运行时值才与包身份天然一致（Chief #25126 ③）。浏览器腿没有桥 → 显示占位「—」。
   */
  const showAbout = useCallback((): void => {
    setAboutOpen(true)
    const request = readHostBridge()?.appInfo?.version()
    if (!request) {
      // 浏览器腿无桥：版本与更新内容一起置空，弹窗停在「表头 + 页脚」。
      setAboutVersion(null)
      setAboutNotes(null)
      setAboutHistory(null)
      return
    }
    void request.then(
      (version) => {
        // 同一张表派生两条读：当前版本一组 + 其余键（倒序）。组件不 import 数据文件。
        setAboutVersion(version)
        setAboutNotes(notesFor(version))
        setAboutHistory(historyFor(version))
      },
      () => {
        setAboutVersion(null)
        setAboutNotes(null)
        setAboutHistory(null)
      },
    )
  }, [])

  /** 菜单/面板关闭后的焦点归还（票面口径：回编辑器）。 */
  const restoreEditorFocus = useCallback((): void => {
    editorRef.current?.focus()
  }, [])

  /** R4-16（P4）：关闭命令面板并还焦点编辑器（普通命令/最近打开/Esc/Tab/scrim/Ctrl+Shift+P 关闭同一条）。 */
  const closePalette = useCallback((): void => {
    setPaletteOpen(false)
    restoreEditorFocus()
  }, [restoreEditorFocus])

  /**
   * R4-16（P4）：全局 Ctrl+Shift+P（mac Cmd+Shift+P）开关命令面板——window 捕获阶段，编辑器/工具栏/标签条/
   * 输入框内都生效；面板输入框内再按一次关闭。R3-7：原 Ctrl+K 与 format.link（链接）冲突 → 改 Ctrl+Shift+P；
   * 无 shift/alt 修饰；preventDefault 阻止浏览器默认行为。
   */
  const paletteOpenRef = useRef(paletteOpen)
  paletteOpenRef.current = paletteOpen
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isPaletteShortcut(event, currentKeymapPlatform())) return
      event.preventDefault()
      if (paletteOpenRef.current) {
        setPaletteOpen(false)
        restoreEditorFocus()
      } else {
        setPaletteOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [restoreEditorFocus])

  /**
   * M1-233：面板里选中一条＝走文件树同一条打开链路（`openRecentFile` → `readFile` →
   * `openWithReread`）。去重、脏标签只激活不覆盖、最近打开记账都由那条链路负责，
   * 面板不另实现一份——已开标签只会被激活，不会出现第二个同名标签。
   */
  const openQuickOpenFile = useCallback(
    (path: string): void => {
      setQuickOpenOpen(false)
      openRecentFile(path)
      restoreEditorFocus()
    },
    [openRecentFile, restoreEditorFocus],
  )

  /** Esc／点遮罩：关面板、焦点回编辑器，不碰任何文件。 */
  const closeQuickOpen = useCallback((): void => {
    setQuickOpenOpen(false)
    restoreEditorFocus()
  }, [restoreEditorFocus])

  /**
   * #W765：把焦点交回**活着的**格内编辑面（不写回、不退态、不动 doc）。
   *
   * 选择器与 Core `table-edit.ts` 的 `TABLE_CELL_EDITOR_CLASS` 同串——该常量与取编辑面的
   * `activeCellEditor()` 都未从包根导出，Host 只能按 DOM 契约取；`App.cell-inline-command.test.tsx`
   * 早已用同一串，Core 改类名时本层测试当场红。返回 true ＝ 焦点真交给了格内 textarea
   * （调用方据此决定要不要回退到别的焦点）。
   */
  const focusCellEditor = useCallback((): boolean => {
    const view = editorRef.current?.getView() ?? null
    if (!view || !isCellEditActive(view.state)) return false
    const editor = view.contentDOM.querySelector<HTMLTextAreaElement>(CELL_EDITOR_SELECTOR)
    if (!editor) return false
    editor.focus({ preventScroll: true })
    return true
  }, [])

  /**
   * 编辑器命令的唯一执行入口（命令栏「格式」面板、右键菜单、主进程推来的菜单意图
   * 都走它）。命令体一律不在这里复制，但**作用对象要按格内编辑面分流**：
   *
   * m1-308：格内编辑时选中的字活在 `table-edit.ts` 叠的 textarea 里、不在 CM6 文档里，
   * 而 `commandByName(name).run(view)` 只认正文选区——直接跑会改**正文**（高亮／上标／
   * 下标／行内公式四条无键位，只能走菜单，断了就只剩一半对齐），`view.focus()` 还会把
   * 焦点从格内抢走、丢掉未提交的字。故：
   * ① 先问 editor-core 的出口 `applyInlineFormatForActiveCell`：返 true ＝ 已就地改掉
   *    格内 textarea（判定与实现都在表内，本层零第二份名单），**立即 return**——不跑命令体、
   *    不调 `view.focus()`（焦点必须留在格内）；
   * ② 返 false 但格内编辑面活着（`isCellEditActive`）：该命令不属行内层（标题／列表／
   *    插入图……），**什么都不做**也是对的——红线是「格内编辑中绝不落到正文命令体」，
   *    宁可这一项这次点不动，也绝不能把用户正在编的表格内容以外的东西改掉；
   * ③ 无格内编辑面：原样 `commandByName(name).run(view)` ＋ 回焦。
   *
   * #W765：① 命中的那条在 return 前补一次 `focusCellEditor()`——真机 `execCommand` 路径
   * 在 `applyInlineFormatForActiveCell` 里已回焦，jsdom／回退赋值路径没有；焦点本来就在
   * textarea 上时是 no-op（不重建选区），面板点完项后不会把焦点丢给 body。
   *
   * 置灰那半在 `FormatMenu` 里落：格内编辑态打开面板时按 Core 的唯一来源
   * `isCellModeDisabledCommand()` 置灰（#W764 起用它替掉「guard 先退态、置灰是死代码」
   * 那条旧前提）。mac 原生菜单仍是主进程静态构建，响应式置灰要重建菜单／加 IPC，未做。
   */
  /** R7-6 2.1.1：收掉字体输入弹窗并回话（null＝取消）。 */
  const settleFontPrompt = useCallback(
    (family: string | null): void => {
      const pending = fontPrompt
      setFontPrompt(null)
      pending?.resolve(family)
    },
    [fontPrompt],
  )

  /**
   * R7-6 2.1.1：字体改动分流——
   * - 正文字体且正文有非空选区 → 只给选区包/换/清行内字体 span（不改整篇设置）；
   * - 其余（无选区 / 代码字体）→ 改全局设置（整篇生效）。
   * 选区字体落笔后回焦编辑器（选中文字保留），状态栏给一句回执。
   */
  const applyFontChange = useCallback(
    (key: 'fontFamily' | 'codeFontFamily', value: string): void => {
      const view = editorRef.current?.getView() ?? null
      if (key === 'fontFamily' && view !== null) {
        // R7-6 2.1.1 补：表格格内编辑面（选中文字）→ 只改选中格文字（textarea），不改整篇设置。
        if (applyFontFamilyForActiveCell(view, value)) {
          setStatus(value === '' ? '已清除选中文字的字体' : `已对选中文字应用字体：${value}`)
          // 不抢焦点/不 select() 整格：保留 textarea 里刚包好的选区（再改字体是替换而非整格）。
          return
        }
        const range = view.state.selection.main
        if (!range.empty) {
          const changed = applyFontFamily(view, value)
          if (changed) {
            setStatus(value === '' ? '已清除选中文字的字体' : `已对选中文字应用字体：${value}`)
            view.focus()
          }
          return
        }
      }
      settingsStore.update({ editor: { [key]: value } })
    },
    [settingsStore, focusCellEditor],
  )

  const runEditorCommand = useCallback(
    (name: string): void => {
      const view = editorRef.current?.getView() ?? null
      if (!view) return
      if (applyInlineFormatForActiveCell(view, name)) {
        focusCellEditor()
        return
      }
      if (isCellEditActive(view.state)) {
        // R7-4c（2.0.11，e2e ④ 偶发红：焦点应仍在格内编辑面，实际 DIV）：非行内命令
        // 在格内编辑时本该「点不动」——但此前只 `return` 不保焦点，命令栏「格式」面板
        // 等入口的按钮会先把焦点带走（textarea blur），此后如无回焦，焦点停在 DIV，
        // 后续键入落空。这里补回焦格内编辑面（不跑正文命令、不动 doc、不重建选区）。
        focusCellEditor()
        return
      }
      commandByName(name)?.run(view)
      view.focus()
    },
    [focusCellEditor],
  )

  /**
   * m1-306：mac 原生菜单的「侧栏」「切换亮暗主题」两条开关。它们的实现在本文件
   * 更下方（toggleSidebar／toggleTheme，与键位同一批函数），而分派表在上面——
   * 沿用本文件既有的 ref 转发写法（见 `recoveryRef`），不在渲染期引用未初始化的 const。
   */
  const toggleSidebarRef = useRef<() => void>(() => {})
  const toggleThemeRef = useRef<() => void>(() => {})

  /**
   * M1-157 单入口菜单的命令分派。
   *
   * 渲染层自有动作（打开/保存/另存为/两个导出/搜索工作区/专注/打字机/设置/关于/
   * 清空最近打开）**本地直调与快捷键同一批函数**——不经主进程绕一圈，否则下拉
   * 与 Ctrl+S 就是两套实现。role 类命令（撤销/剪切/缩放/重载/devtools/退出）与
   * `recent.open` 必须由主进程执行（要 webContents / app / 存在性判断），交
   * `host.appMenu.invoke`；失败带机读 reason，不静默吞。
   *
   * m1-282 的 `edit.body` 也走这张表：键被主进程 `before-input-event` 兜住后推来，
   * 这里只把 id 换成命令栏同一条执行入口（`runEditorCommand`）。
   *
   * m1-306：mac 原生菜单的 31 条编辑器命令也落在这张表——不认识的 id 若是编辑器命令，
   * 直接 `runEditorCommand`，绝不落到下面 `appMenu.invoke` 那条 IPC（主进程不跑命令体）。
   */
  const handleAppMenuInvoke = useCallback(
    (request: AppMenuInvokeRequest): void => {
      switch (request.id) {
        case 'file.open':
          void openFile()
          return
        case 'file.save':
          void saveActive()
          return
        case 'file.save-as':
          void saveActiveAs()
          return
        case 'file.export-html':
          void exportActive()
          return
        case 'file.export-pdf':
          void pdfExportActive()
          return
        case 'edit.search-workspace':
          setSearchOpen((open) => !open)
          return
        // m1-282：正文键的主进程兜底（真机上 Ctrl+0／Ctrl+Shift+0 到不了页面）。
        // 走命令栏同一个执行入口，切正文逻辑不在分派表里复制一份。
        case 'edit.body':
          runEditorCommand('block.body')
          return
        case 'view.source-mode':
          toggleSourceMode()
          return
        case 'view.focus-mode':
          toggleFocusMode()
          return
        case 'view.typewriter-mode':
          toggleTypewriterMode()
          return
        // m1-306：mac 视图菜单的两条开关与编辑菜单的查找替换（原生菜单与顶栏下拉同路）
        case 'view.toggle-sidebar':
          toggleSidebarRef.current()
          return
        case 'view.toggle-theme':
          toggleThemeRef.current()
          return
        case 'edit.find-replace':
          openFindReplace(getEditorView())
          return
        case 'file.settings':
          setSettingsPanelOpen(true)
          return
        case 'help.about':
          showAbout()
          return
        case 'recent.clear':
          void settingsStore.update({ recentFiles: [] })
          return
        default: {
          // m1-306：编辑器命令（格式／段落／插入＋粘贴为纯文本）只在本档执行——
          // 命令体在渲染层（CM6 view），主进程那一腿也只把 name 推回这里。
          if (isEditorCommandId(request.id)) {
            runEditorCommand(request.id)
            return
          }
          const appMenu = readHostBridge()?.appMenu
          if (!appMenu) return // 浏览器腿：role 类命令没有宿主可执行，不伪装成功
          void appMenu
            .invoke(request.path === undefined ? { id: request.id } : { id: request.id, path: request.path })
            .then((result) => {
              if (!result.ok) setStatus(`菜单命令未执行：${result.reason}`)
            })
        }
      }
    },
    [
      openFile,
      saveActive,
      saveActiveAs,
      exportActive,
      pdfExportActive,
      toggleFocusMode,
      toggleTypewriterMode,
      toggleSourceMode,
      showAbout,
      settingsStore,
      runEditorCommand,
    ],
  )
  const appMenuInvokeRef = useRef(handleAppMenuInvoke)
  useEffect(() => {
    appMenuInvokeRef.current = handleAppMenuInvoke
  }, [handleAppMenuInvoke])

  /**
   * M1-157：主进程推来的菜单意图与失效路径。
   * - `onRequested`：原生菜单项（设置／关于／清空最近打开）与顶栏下拉同一条通道，
   *   按 id 走同一张分派表（面板开关只有渲染层一份状态）。
   * - `onRecentMissing`：文件被删／改名 → 不报错不崩溃，提示一句并从列表剔除
   *   （票面硬性限制②）。
   */
  /** M1-240：全屏现状一次性问主进程，之后只认主进程推来的变化。 */
  useEffect(() => {
    const appMenu = readHostBridge()?.appMenu
    if (!appMenu?.isFullScreen || !appMenu.onFullScreenChanged) return
    let alive = true
    void appMenu.isFullScreen().then((value) => {
      if (alive) setFullscreen(value)
    })
    const off = appMenu.onFullScreenChanged((value) => setFullscreen(value))
    return () => {
      alive = false
      off()
    }
  }, [])

  useEffect(() => {
    const appMenu = readHostBridge()?.appMenu
    if (!appMenu) return
    const offRequested = appMenu.onRequested((request) => appMenuInvokeRef.current(request))
    const offMissing = appMenu.onRecentMissing((path) => {
      setStatus('文件不存在，已从最近打开移除')
      const current = settingsRef.current.recentFiles
      const next = removeRecentFile(current, path)
      if (next.length !== current.length) void settingsStore.update({ recentFiles: next })
    })
    return () => {
      offRequested()
      offMissing()
    }
  }, [settingsStore])

  /** M1-192：侧栏 DOM 与叫回条的把手——判「按键那一刻焦点在不在侧栏里」、搬焦点用。 */
  const sidebarRef = useRef<HTMLElement | null>(null)
  const revealRef = useRef<HTMLButtonElement | null>(null)
  /** 本次切换后焦点该落到哪：`reveal`＝收到叫回条，`collapse`＝收到标题行收起钮。 */
  const focusAfterToggleRef = useRef<'reveal' | 'collapse' | null>(null)

  const toggleSidebar = useCallback((): void => {
    const collapsed = settingsRef.current.sidebar.collapsed
    const active = document.activeElement
    // 焦点在侧栏里（收起钮／大纲项／文件树）→ 收起后交给叫回条，不丢给 body；
    // 焦点在叫回条上 → 展开后交给标题行收起钮，键盘用户原地续走。
    // 焦点在别处就原地不动——不替用户搬家。
    const fromInside = !collapsed && sidebarRef.current?.contains(active) === true
    const fromReveal = collapsed && active === revealRef.current
    focusAfterToggleRef.current = collapsed
      ? fromReveal
        ? 'collapse'
        : null
      : fromInside
        ? 'reveal'
        : null
    settingsStore.update({ sidebar: { collapsed: !collapsed } })
  }, [settingsStore])

  // M1-192：折叠状态落地后再搬焦点（DOM 已挂载，这里取得到目标元素）。
  useEffect(() => {
    const target = focusAfterToggleRef.current
    if (target === null) return
    focusAfterToggleRef.current = null
    if (target === 'reveal') {
      revealRef.current?.focus()
      return
    }
    sidebarRef.current?.querySelector<HTMLElement>('[data-testid="sidebar-collapse"]')?.focus()
  }, [settings.sidebar.collapsed])

  /**
   * 亮/暗主题直切（M1-192；win 自 m1-294 起是 `Ctrl+Shift+T`，挪前那个键让给了侧栏；
   * mac 是 `Cmd+Option+L`）。读的是
   * **真正生效**的 `appTheme`（`system` 档下由系统偏好解析而来），写回的一律是显式
   * `'light'` / `'dark'`——绝不写回 `system`，否则「切一次」在下一次系统主题变化时
   * 会被悄悄翻回去。
   */
  const toggleTheme = useCallback((): void => {
    const fromSystem = settingsRef.current.theme === 'system'
    const next: 'light' | 'dark' = appThemeRef.current === 'dark' ? 'light' : 'dark'
    settingsStore.update({ theme: next })
    const name = next === 'dark' ? '深色' : '浅色'
    // 文案里的键帽按平台取（win `Ctrl+Shift+T`、mac `Cmd+Option+L`），单源在
    // `services/key-hints.ts`：键帽与刚按的键必须一致，散写两处迟早对不上。
    setStatus(`已切换为${name}主题（${themeKeyHint()}）${fromSystem ? '，已退出「跟随系统」' : ''}`)
  }, [settingsStore])

  // m1-306：把这两个开关交给上面 appMenu 分派表里的 ref（定义顺序在此，赋值放渲染期，
  // 与 `recoveryRef.current = recovery` 同一写法）。
  toggleSidebarRef.current = toggleSidebar
  toggleThemeRef.current = toggleTheme

  /**
   * M1-241 一键恢复出厂设置：确认后才动，动完状态栏留一句（本仓没有 toast 腿，轻提示
   * 走状态栏这一行——与「已切换为深色主题」同一出口）。设置面板保持打开，让用户当场
   * 看见各项回到出厂值。
   */
  const confirmResetSettings = useCallback((): void => {
    resetSettingsToDefaults(settingsStore)
    setResetSettingsOpen(false)
    setStatus('已恢复默认设置')
  }, [settingsStore])

  const cancelResetSettings = useCallback((): void => {
    setResetSettingsOpen(false)
  }, [])

  // Ctrl+S / Ctrl+O / Ctrl+W（Windows 惯例；mac 走同一张两列键位表的 mac 列，m1-296）。
  // 主进程菜单里也有打开与保存。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      // 平台判据只有这一处来源：editor-core 的键位 seam（`main.tsx` 首帧前按 preload
      // 平台设好）。这里**不**读 navigator.platform。
      const mac = currentKeymapPlatform() === 'mac'
      const key = event.key.toLowerCase()

      // 专注/打字机＝`F8`／`F9`（Typora 官方表，列内同一枚）：mac 自 m1-296 起就是这两枚，
      // win 自 m1-294（1.12.0）从 `Ctrl+Shift+D`／`Ctrl+Shift+T` 拉回 `F8`／`F9`。
      // 无修饰键，必须先于下面「必须带 Ctrl/⌘」的早退——否则这两条永远进不来。
      if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
        if (event.key === 'F8') {
          event.preventDefault()
          toggleFocusModeRef.current()
          return
        }
        if (event.key === 'F9') {
          event.preventDefault()
          toggleTypewriterModeRef.current()
          return
        }
      }

      // m1-296 mac 主题直切 `Cmd+Option+L`：带 Alt，必须在 Alt 早退之前认。
      // （win 侧主题是 `Ctrl+Shift+T`，见下面 shift 段。）
      if (mac && event.metaKey && event.altKey && !event.ctrlKey && !event.shiftKey && key === 'l') {
        event.preventDefault()
        toggleTheme()
        return
      }

      // Ctrl 是 Windows 口径；⌘ 一并认（mac 上两列键位表的修饰键就是 ⌘）。
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      // Ctrl+Shift+S：另存为。Electron 下菜单 accelerator 已经接了，这里是浏览器预览包
      // 与测试的同一入口（没有原生菜单时快捷键不能凭空消失）
      if (event.shiftKey) {
        if (key === 's') {
          event.preventDefault()
          void saveAsRef.current()
        } else if (key === 'e') {
          // Ctrl+Shift+E：导出 HTML。Electron 下菜单 accelerator 接了同一条命令，
          // 这里保浏览器预览包与测试也有入口（与 Ctrl+Shift+S 同一处理）。
          event.preventDefault()
          void exportRef.current()
        } else if (key === 'f') {
          // Ctrl+Shift+F：全局搜索面板（M1-5 唯一入口；Electron 菜单项「搜索工作区…」
          // 无 accelerator，经 onSearchRequested 发同一意图）。toggle 语义。
          event.preventDefault()
          setSearchOpen((open) => !open)
        } else if (key === 'o' && mac) {
          // m1-296：mac 快速打开是 `Cmd+Shift+O`（win 的 `Ctrl+P` 让给打印惯例）。
          // win 侧 `Ctrl+Shift+O` 本来无绑定，这一支只在 mac 上开。
          event.preventDefault()
          setQuickOpenOpen(true)
        } else if (key === 'd') {
          // `Ctrl+Shift+D` 自 1.12.0（m1-294）起两列都不认：专注模式改由 `F8` 承担
          // （Typora Windows 官方表）。这里不 preventDefault、不触发开关，也不留第二入口。
          return
        } else if (key === 't') {
          // win：`Ctrl+Shift+T` 亮/暗主题直切（1.12.0 从 `Ctrl+Shift+L` 挪来——侧栏要拿回
          // 那个键；打字机已改 `F9` 让出本键，T＝theme 助记）。
          // mac：主题是 `Cmd+Option+L`（m1-296），本键在 mac 上不认。
          if (mac) return
          event.preventDefault()
          toggleTheme()
        } else if (key === 'l') {
          // 两列都是「收起／叫回侧栏」（Typora 官方表：win `Ctrl+Shift+L`、mac `Cmd+Shift+L`）。
          // win 侧那个位置原本是亮/暗主题直切（M1-192），1.12.0 起让给侧栏、主题挪到 `Ctrl+Shift+T`。
          event.preventDefault()
          toggleSidebar()
        }
        return
      }
      if (key === 's') {
        event.preventDefault()
        void saveRef.current()
      } else if (key === 'o') {
        event.preventDefault()
        void openFile()
      } else if (key === 'w') {
        const id = storeRef.current.tabs.activeId
        if (!id) return
        event.preventDefault()
        closeRef.current(id)
      } else if (key === 'n') {
        // Ctrl+N：新建标签（M1-244）。验收清单自 0.6.1 起一直写这条键位，但从未绑定；
        // 与标签栏加号／空态「新建文档」走同一个 `newTab`（焦点由 M1-243 的旗标交回）。
        // Shift 段只处理 s/e/f/t/l/o；`d` 那一支是空支——`Ctrl+Shift+D` 自 m1-294 起
        // 让给 `F8`，只拦不留入口。故 `Ctrl+Shift+N` 不会落到这里。
        event.preventDefault()
        newTab()
      } else if (key === 'p') {
        // Ctrl+P：快速打开面板（M1-233）。Ctrl+Shift+P 是导出 PDF，键位挂在
        // `shared/app-menu.ts` 的菜单 accelerator 上（本函数 shift 段没有 p 分支；
        // 浏览器腿不注册原生菜单，故那条组合键在此不可用）。
        // m1-296：mac 上 ⌘P 不拦（快速打开改 `Cmd+Shift+O`），交给系统默认手感。
        if (mac) return
        event.preventDefault()
        setQuickOpenOpen(true)
      } else if (key === '/') {
        // Ctrl+/：源码模式往返（M1-236）。只认不带 Shift 的 `/`——`Ctrl+Shift+/`
        // 键帽是 `?`，本来也落不到这里；Alt 组合在函数开头已排除（留给菜单）。
        event.preventDefault()
        toggleSourceModeRef.current()
      }
      // `Ctrl+\` 自 1.12.0（m1-294）起不再收侧栏：侧栏改 `Ctrl+Shift+L`（Typora 官方表），
      // 这个键让给「清除格式」（editor-core 两列键位表：win `Ctrl+\`、mac `Cmd+\`）。
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [newTab, openFile, toggleSidebar, toggleTheme])

  // M1-25 关窗确认单一所有者：Electron（有 host 桥）不注册 beforeunload——主进程
  // confirmClose 是唯一出处，两套确认互不知情正是「选不保存关不掉、再点无响应」
  // 的根因；浏览器腿（预览包 / e2e）在这里保留唯一的关窗提示面，不回退。
  useEffect(() => {
    return installCloseGuard(window, { active: anyDirty, native: hasNativeFiles() })
  }, [anyDirty])

  // Electron：把未保存标签数同步给主进程（M1-25），关窗确认与数量文案都在它那边；
  // discard 授权后恒报 0，防抖尾巴不许把已授权丢弃的内容再记成未保存。
  useEffect(() => {
    const files = readHostBridge()?.files
    if (!files) return
    files.setDirtyCount(closeDiscardedRef.current ? 0 : dirtyCount)
    return () => files.setDirtyCount(0)
  }, [dirtyCount])

  // Electron：启动参数 / 菜单 / 第二实例推来的文件，以及菜单里的「保存」
  useEffect(() => {
    const files = readHostBridge()?.files
    if (!files) return
    let cancelled = false

    // R4-24（rust-host-2 评审 P1）：先注册 open-requested 监听再调 initialFile——热启动
    // `RunEvent::Opened` 在 host_files_initial 消费后到达时，若监听还没挂上会丢事件；
    // listen 的 IPC 先于 initial 的 IPC 发出，主线程按序处理，缩小竞态窗口（真机 E9b 验）。
    const offOpen = files.onOpenRequested((file) => applyHostFile(file))

    // M1-139 启动计时段⑤：首个文档装载完。启动参数里的文档应用之后（或确认本次
    // 空窗启动）报一次「装载完」；main 收到即把一行 JSON 异步落 startup-timings.log。
    // 只报形状＋大小，不带正文；无桥（浏览器腿）no-op。
    void files.initialFile().then(
      (file) => {
        if (cancelled) return
        if (file) applyHostFile(file)
        markStartupDocument(file ? startupDocIdentity(file.name, file.text) : NO_STARTUP_DOCUMENT)
      },
      (error: unknown) => {
        if (cancelled) return
        setStatus(`打开失败：${describeError(error)}`)
        // 打开失败也算「首个文档装载完」（形状 none）：否则插桩永远等不到段⑤。
        markStartupDocument(NO_STARTUP_DOCUMENT)
      },
    )
    // M1-258：菜单「打开…」只推意图，弹框走这条与按钮同源的 openFile——
    // 起始目录要带设置里的记录、确认后也要写回设置，两件事只有渲染层做得到。
    const offOpenDialog = files.onOpenDialogRequested(() => {
      void openFileRef.current()
    })
    const offSave = files.onSaveRequested(() => {
      void saveRef.current()
    })
    const offSaveAs = files.onSaveAsRequested(() => {
      void saveAsRef.current()
    })
    const offExport = files.onExportRequested(() => {
      void exportRef.current()
    })
    // 导出 PDF（M1-4）：菜单意图推过来，跑同一条 pdfExportActive；渲染层 keydown
    // 不接 Ctrl+Shift+P——浏览器 runtime 没有导出 PDF，快捷键也不伪装（票面口径）
    const offExportPdf = files.onExportPdfRequested(() => {
      void pdfExportRef.current()
    })
    // 搜索工作区（M1-5）：菜单意图推过来，与 Ctrl+Shift+F 同一 toggle 语义
    const offSearch = files.onSearchRequested(() => {
      setSearchOpen((open) => !open)
    })
    // 专注模式（M1-86）：菜单意图与 `F8` 同一 toggle 语义
    const offFocusMode = files.onFocusModeRequested(() => {
      toggleFocusModeRef.current()
    })
    // 打字机模式（M1-87）：菜单意图与 `F9` 同一 toggle 语义
    const offTypewriterMode = files.onTypewriterModeRequested(() => {
      toggleTypewriterModeRef.current()
    })
    // M1-25 握手：主进程「不保存，直接关闭」授权后推送一次——渲染层停记账
    // （脏计数归零、journal 停写），窗口随即关闭
    const offDiscarded = files.onCloseDiscarded(() => {
      closeDiscardedRef.current = true
      files.setDirtyCount(0)
    })
    return () => {
      cancelled = true
      offOpen()
      offOpenDialog()
      offSave()
      offSaveAs()
      offExport()
      offExportPdf()
      offSearch()
      offFocusMode()
      offTypewriterMode()
      offDiscarded()
    }
  }, [applyHostFile])

  // M1-254：点回正文的兜底取焦。锋哥 1.3.1 真机「点非编辑区再点回正文就打不出字」，
  // 非编辑区＝侧栏／工具栏／标签条／状态栏四处全中，共同点就是「焦点离开 contenteditable」。
  // 点回来时，正文文字的取焦归 CM6 自己的 mousedown，正文下方空白归 Core `blank-click.ts`，
  // 两条都各有静默 early-return（组字挡板、`posAtCoords` 兜底）；这一层只兜一件事：
  // **点在编辑器范围内、又不是自管焦点的控件，就把焦点交回编辑器**（focus 幂等，重复无害）。
  // 编辑器外的点击（标签条按钮、侧栏、菜单）target 不在 `view.dom` 内，一律不碰。
  // 组字计数卡住的那条不在外面抢——编辑器自己在 scrollDOM 的 pointerdown 上复位 DocView，
  // 这里若先 focus，会让那边「焦点不在编辑器」的判据失效。
  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      const view = editorRef.current?.getView() ?? null
      if (!view || view.composing) return
      const target = event.target
      if (!(target instanceof Node) || !view.dom.contains(target)) return
      if (target instanceof Element && target.closest(FOCUS_OWNED_SELECTOR)) return
      editorRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
    }
  }, [])

  // W0-7 测试桥：只在 ?e2e=1 时挂载。老签名（loadMarkdown/getMarkdown/save）保持不变。
  useEffect(() => {
    if (!isE2E()) return
    // M1-5：虚拟工作区表只经测试桥暴露（产品路径不挂桥，冻结契约）；浏览器
    // runtime 才有表（Electron 恒 null），缺表时字段整个不出现。
    const virtual = services.search?.virtual ?? null
    // M1-21：保存失败注入组（store 建在组合根浏览器分支；桥在而组缺是接线缺失）
    const saveFault = services.saveFault
    return installTestBridge({
      loadMarkdown(markdown: string, name?: string): void {
        const id = storeRef.current.tabs.activeId
        if (id) {
          // 同步写进 CM6，桥上 getMarkdown() 立刻能取到；换行按原样记下来
          const captured = captureLineEndings(markdown)
          editorRef.current?.setText(captured.normalized)
          eolOverridesRef.current.set(id, captured)
          dispatch({ type: 'replace', id, text: markdown, name })
          return
        }
        dispatch({ type: 'open', doc: { name: name ?? 'e2e.md', text: markdown } })
      },
      getMarkdown(): string {
        return editorRef.current?.getText() ?? ''
      },
      save(): Promise<string | null> {
        return saveRef.current()
      },
      saveAs(): Promise<string | null> {
        return saveAsRef.current()
      },
      openTab(name: string, markdown: string, path?: string): void {
        dispatch({ type: 'open', doc: { name, pathHint: path, text: markdown } })
      },
      getTabs(): { id: string; name: string; active: boolean; dirty: boolean }[] {
        const current = storeRef.current
        return current.tabs.tabs.map((tab) => ({
          id: tab.id,
          name: tab.name,
          active: tab.id === current.tabs.activeId,
          dirty: isDirtyOf(current.docs, tab.id),
        }))
      },
      activateTab(nameOrId: string): boolean {
        const id = resolveTabId(storeRef.current.tabs, nameOrId)
        if (!id) return false
        dispatch({ type: 'activate', id })
        return true
      },
      closeTab(nameOrId: string): boolean {
        const id = resolveTabId(storeRef.current.tabs, nameOrId)
        if (!id) return false
        return closeRef.current(id, true)
      },
      // M1-3：只读当前 CM6 主选区 anchor/head（doc 坐标）。面板聚焦时编辑器不持有
      // DOM selection，这条桥通道是唯一可靠读取点（Lead 2026-11-14 令）。
      getSelection(): { anchor: number; head: number } | null {
        const view = editorRef.current?.getView() ?? null
        if (!view) return null
        const { anchor, head } = view.state.selection.main
        return { anchor, head }
      },
      // M1-1：右键菜单两方法走同一批 editor-core 产品函数，绝不弹菜单
      ...createContextMenuBridge({ getView: () => editorRef.current?.getView() ?? null }),
      // M1-99：只读视口读数（J2 判据要现场按 visibleRanges 算块数上界，禁死数）
      ...createViewportBridge({ getView: () => editorRef.current?.getView() ?? null }),
      // M1-103：装饰构建计数器（纯透传；构造即 enable，挂载时先 enable 再挂 get/reset）
      ...createDecorationBuildStatsBridge(),
      // M1-103：装载阶段计时（纯透传；构造即 enable，挂 enable/reset/get 三方法）
      ...createBuildPhaseStatsBridge(),
      // M1-125：在途块读口（QA 判据 v1.4 §1 第 4 条闭合门；数据源＝MarkdownEditor
      // 透传的 testHooks.pendingBlocksOf，产品路径不传、桥也不挂）
      ...createPendingBlocksBridge({
        getView: () => editorRef.current?.getView() ?? null,
        getPendingBlocksOf: () => pendingBlocksOfRef.current,
      }),
      // M1-103：产品真实开档腿（B 腿，归因只认它）——桥只转发 `dispatch({type:'open'})`，
      // 之后的 switchTo／EditorState.create／view.setState 全走产品链路（不 setText 冒充）
      ...createOpenDocumentBridge({ dispatchOpen: (doc) => dispatch({ type: 'open', doc }) }),
      // M1-234：跨文档带锚点打开的**同一个真身**（menuHost.openDocument 指的也是它）。
      // 浏览器腿不装配 menuHost，没有这条缝就测不到「首屏就绪后才滚／脏标签不滚」。
      ...createOpenDocumentWithFragmentBridge({
        openDocument: (path, meta) => openDocumentRef.current?.(path, meta) ?? Promise.resolve(),
      }),
      // M1-143（Chief 2026-11-21 UTC 15:15 第三版契约）：reload 回顶部 e2e 的终证入口。
      // 文本取自虚拟工作区表（浏览器腿唯一可读面），落笔点复用 `applyReload`——与
      // stale 横幅按钮同一个应用段，账本/eol 同步不靠桥另写。无虚拟表（Electron 腿）
      // 或活动文档没有 pathHint 时返回 false，什么都不做。
      ...createReloadFromDiskBridge({
        activeDocument: () => {
          const tabs = storeRef.current.tabs
          const id = tabs.activeId
          const tab = id ? tabOf(tabs, id) : undefined
          return id && tab?.pathHint ? { id, pathHint: tab.pathHint } : null
        },
        virtualFiles: () => virtual?.getFiles() ?? null,
        reloadDocument: (id, text) => applyReload(id, text),
      }),
      // M1-143：收敛计数器只读口（QA 契约三条：同一对象／恢复前 null／缺入口硬红）。
      // 源是编辑器最近一次 handle 的 counters，桥零派生。
      ...createScrollRestoreCountersBridge({
        getCounters: () => editorRef.current?.getScrollRestoreCounters() ?? null,
      }),
      // M1-191：虚拟工作区表只读桥面＋trash 失败注入（QA 契约四条）。四个成员全是
      // 直通：表＝`buildEntries()` 快照、available＝产品同一条谓词（不另立布尔）、
      // 失败注入只影响 `trash()`、计数含失败。写入口一个都不给（变更只走 UI）。
      ...(virtual
        ? createWorkspaceBridge({
            getTable: () => virtual.buildEntries(),
            canMutate: () => services.workspace.available,
            setTrashFailure: (reason: string | null) => virtual.setTrashFailure(reason),
            getMutationCount: () => virtual.getMutationCount(),
          })
        : {}),
      // M1-5：虚拟文件注入（进文件树、可搜索、hit 可点开，全链可达）
      ...(virtual
        ? {
            search: {
              setFiles: (files: readonly { readonly path: string; readonly text: string }[] | null) =>
                virtual.setFiles(files),
              setDelay: (ms: number) => virtual.setReadDelay(ms),
            },
          }
        : {}),
      // M1-21：保存失败注入（once/always/restore 直通组合根 store，仅浏览器 runtime 有）
      ...(saveFault
        ? {
            saveFailure: {
              once: (message?: string) => saveFault.arm('once', message),
              always: (message?: string) => saveFault.arm('always', message),
              restore: () => saveFault.restore(),
            },
          }
        : {}),
      // M1-152：关窗确认桥组（仅 `?e2e=1`）。`open` 直接拉起弹窗——判据文档的硬
      // 约束是「L2 必须在 App.tsx 未改状态下也能跑」，所以这条入口不许依赖 main 的
      // close 事件（浏览器腿路由不到它）。`saveDelayMs` 也只在桥入参里，生产无此洞。
      closeConfirm: {
        open(options?: { unsaved?: number; saveDelayMs?: number }): void {
          // M1-173：桥口同为测试入口——先结算挂着的覆盖询问，免得两层模态叠着
          settleOverwriteRef.current(false)
          closeSaveDelayRef.current =
            typeof options?.saveDelayMs === 'number' && options.saveDelayMs > 0
              ? options.saveDelayMs
              : 0
          const now = storeRef.current
          const dirty = now.tabs.tabs.filter((tab) => isDirtyOf(now.docs, tab.id)).length
          const unsaved =
            typeof options?.unsaved === 'number' && Number.isInteger(options.unsaved)
              ? options.unsaved
              : Math.max(dirty, 1)
          // 先归零再开：桥口是测试入口，允许反复拉起同一次弹窗（生产 prompt 不走这里）
          const next = openCloseConfirm(closeCloseConfirm(closeConfirmRef.current), unsaved)
          closeConfirmRef.current = next
          setCloseConfirm(next)
        },
        state(): {
          mode: CloseConfirmState['mode']
          unsaved: number
          failures: { file: string; reason: string }[]
          saveRuns: number
          note: string
        } {
          const current = closeConfirmRef.current
          return {
            mode: current.mode,
            unsaved: current.unsaved,
            failures: current.failures.map((failure) => ({
              file: failure.file,
              reason: failure.reason,
            })),
            saveRuns: current.saveRuns,
            note: current.note,
          }
        },
        answer(choice: HostCloseAnswer): void {
          answerCloseChoice(choice)
        },
      },
      // M1-168：单标签关闭弹窗桥组（仅 `?e2e=1`）。不另开 `open` 入口——判据要求
      // 「点脏标签的 × 不再直关」必须在真实点击链上验，这里只给读数与作答。
      tabClose: {
        state(): {
          open: boolean
          target: string | null
          mode: CloseConfirmState['mode']
          failures: { file: string; reason: string }[]
          saveRuns: number
          note: string
        } {
          const current = tabCloseConfirmRef.current
          const target = tabCloseTargetRef.current
          return {
            open: target !== null,
            target: target ? target.name : null,
            mode: current.mode,
            failures: current.failures.map((failure) => ({
              file: failure.file,
              reason: failure.reason,
            })),
            saveRuns: current.saveRuns,
            note: current.note,
          }
        },
        answer(choice: HostCloseAnswer): void {
          tabCloseAnswerRef.current(choice)
        },
      },
      // M1-72：假代取器注入（arm=同源映射 fetchImpl 进浏览器腿 seam，bytes 由 e2e
      // route.fulfill 供；CSP 零改、不冒充真 IPC。产品路径不调 arm/disarm）
      remoteImage: {
        arm: () =>
          armExportProxyFetch((url) =>
            fetch(`/__mdstudio-remote-proxy?src=${encodeURIComponent(url)}`),
          ),
        disarm: () => disarmExportProxyFetch(),
      },
    })
  }, [applyReload])

  const handleChange = useCallback((text: string, docKey: string): void => {
    dispatch({ type: 'text', id: docKey, text })
    if (!settingsRef.current.autosave.enabled) return
    const current = storeRef.current
    const doc = current.docs[docKey]
    const tab = tabOf(current.tabs, docKey)
    // 只有能落盘的文档才排自动保存；未命名文档由 journal 兜底
    if (doc?.handle || tab?.pathHint) autosaveRef.current?.noteChange(docKey)
  }, [])

  /** 恢复上次崩溃前的未保存内容：按 journal 的 savedText 存基线，标签保持脏（再崩也不丢）。 */
  const recoverJournalEntries = useCallback((): void => {
    if (recovery.length === 0) return
    for (const entry of recovery) {
      const samePath = entry.pathHint
        ? storeRef.current.tabs.tabs.find((tab) => tab.pathHint === entry.pathHint)
        : undefined
      if (samePath) {
        dispatch({ type: 'text', id: samePath.id, text: entry.text })
        continue
      }
      dispatch({
        type: 'open',
        doc: {
          name: entry.name,
          ...(entry.pathHint ? { pathHint: entry.pathHint } : {}),
          text: entry.text,
        },
        savedText: entry.savedText,
      })
    }
    setStatus(`已恢复 ${recovery.length} 篇未保存内容`)
    setRecovery([])
  }, [recovery])

  /** 丢弃：清 journal 文件，本次启动不再提示。 */
  const discardJournalEntries = useCallback((): void => {
    void journalBridge?.clear().catch(() => undefined)
    setRecovery([])
    setStatus('已丢弃上次未保存的内容')
  }, [journalBridge])

  /** 重试保存：所有失败过的标签都重试一次（不只是当前激活的那个）。 */
  const retrySave = useCallback((): void => {
    const entries = saveFailureEntries(saveFailures)
    if (entries.length === 0) return
    setStatus(
      entries.length === 1
        ? `重试保存「${tabOf(storeRef.current.tabs, entries[0]?.id ?? '')?.name ?? '未命名'}」`
        : `重试保存 ${entries.length} 个标签`,
    )
    for (const entry of entries) void saveById(entry.id)
  }, [saveById, saveFailures])

  /** 编辑器报光标：只记 offset，不按行反算（CRLF/混合换行下按行必错位）。 */
  const handleCursorChange = useCallback((offset: number, docKey: string): void => {
    setCursor({ tabId: docKey, offset })
  }, [])

  /**
   * 查找快照（M1-3）：编辑器逐字段比对后推送，这里只存；FindPanel 纯消费渲染。
   * 面板 DOM 只在打开期间存在，关闭态渲染 null（e2e 以 not.toBeVisible 钉关闭）。
   */
  const [findSnap, setFindSnap] = useState<FindSnapshot | null>(null)
  const handleFindSnapshot = useCallback((snapshot: FindSnapshot): void => {
    setFindSnap(snapshot)
  }, [])
  /** FindPanel 调 facade 的唯一 view 出口；编辑器未挂载（无激活标签）为 null。 */
  const getEditorView = useCallback(() => editorRef.current?.getView() ?? null, [])

  /** 点大纲：跳转只喂 `from`，滚动与光标都交给 editor-core 的 `goToBlock`。 */
  const selectOutlineEntry = useCallback((entry: OutlineEntry): void => {
    if (!editorRef.current?.goToBlock(entry.from)) setStatus('这个标题暂时跳不过去')
  }, [])

  /**
   * 文内锚点跳转（M1-208）：`[文字](#slug)` → 滚到目标标题，**只滚不改光标**
   * （Chief 2026-11-28 #W109/#W111 令：禁用 goToBlock 那条「放光标 + 抢焦点」的路）。
   *
   * 两个入口共用同一条：预览里 ctrl+点击（App.openLink 的 `#` 分支）与 Electron 右键
   * 菜单（menuHost 的 in-page 分档经 openAnchor 回到这里）。
   * 解析走 `anchorTargetFrom`（快路径查面板大纲、兜底按当前文本算 `headingIds`——
   * slug 口径唯一真相源在 markdown-core）；没命中就上状态栏，与菜单侧同一条可见面。
   */
  const revealAnchor = useCallback(
    (rawLink: string): void => {
      const anchor = anchorSlugOf(rawLink)
      const tabId = storeRef.current.tabs.activeId
      const text = editorRef.current?.getText() ?? ''
      const from = anchorTargetFrom(anchor, tabId, outline, text)
      if (from === null || !editorRef.current?.revealBlock(from)) {
        setStatus(`没有找到这一节：「${anchor === '' ? rawLink.trim() : anchor}」`)
      }
    },
    [outline, setStatus],
  )
  revealAnchorRef.current = revealAnchor

  /**
   * 点搜索命中跳转（M1-5）。口径（冻结）：CM6 doc 归一化 \n，跳转 =
   * doc.line(line).from + match.from（match.from/to 是行内偏移），选区 [from, to)。
   * 两个 runtime 都走 workspace.readFile：Electron 喂绝对路径（root + 反斜杠化 rel），
   * 浏览器喂相对路径（虚拟表命中）。已打开的脏标签由 reducer 'open' 只激活不覆盖
   * （M1-7 口径），不会拿磁盘内容冲掉未保存编辑。
   */
  /**
   * 待跳转（两个来源共用一条「等首屏就绪再跳」的通道）：
   * - `search`（M1-5）：搜索命中 → 放光标到命中区间并滚过去（会改光标，本就是跳转语义）；
   * - `anchor`（M1-234）：跨文档带锚点打开 `a.md#sec` → 等编辑器换上这份文本后
   *   **只滚不改光标**（同一出口 `revealAnchor`，与 M1-208 共用口径）。
   *
   * `anchor.readyText` 是判就绪的依据：读盘拿到的全文原样存着，轮询时与 `getText()`
   * 比整串——只凭「编辑器挂上了」就滚，滚的是上一份文档的坐标，等于跳到别处。
   */
  const pendingJumpRef = useRef<
    | { readonly kind: 'search'; readonly line: number; readonly from: number; readonly to: number }
    | { readonly kind: 'anchor'; readonly slug: string; readonly readyText: string }
    | null
  >(null)
  /** 搜索腿的轮询上限（20×50ms≈1s，同 M1-5 原值）。 */
  const SEARCH_JUMP_ATTEMPTS = 20
  /** 锚点腿放宽到 60×50ms≈3s：大文件首屏 + 换文本 + 高亮解析都在这窗口内。 */
  const ANCHOR_JUMP_ATTEMPTS = 60
  const consumePendingJump = useCallback((attempt = 0): void => {
    const pending = pendingJumpRef.current
    if (!pending) return
    const view = editorRef.current?.getView() ?? null
    const limit = pending.kind === 'anchor' ? ANCHOR_JUMP_ATTEMPTS : SEARCH_JUMP_ATTEMPTS
    if (!view) {
      // 编辑器还没挂上（首开文档）：限次轮询，超限放弃不留悬挂跳转
      if (attempt < limit) window.setTimeout(() => consumePendingJump(attempt + 1), 50)
      else {
        pendingJumpRef.current = null
        if (pending.kind === 'anchor') {
          setStatus(`文档还没就绪，等它加载完再点一次：「${pending.slug}」`)
        }
      }
      return
    }
    if (pending.kind === 'anchor') {
      // 首屏就绪：编辑器里装的必须正是这份文本，否则等下一拍（不抢跑、不按旧坐标滚）
      const text = editorRef.current?.getText() ?? ''
      if (!sameDocumentText(text, pending.readyText)) {
        if (attempt < limit) {
          window.setTimeout(() => consumePendingJump(attempt + 1), 50)
          return
        }
        pendingJumpRef.current = null
        setStatus(`文档还没就绪，等它加载完再点一次：「${pending.slug}」`)
        return
      }
      pendingJumpRef.current = null
      // 与 M1-208 同一个出口：只 scrollIntoView，不 dispatch selection、不 focus；
      // 没命中时 revealAnchor 自己上状态栏（同一句「没有找到这一节」）
      revealAnchorRef.current?.(pending.slug)
      return
    }
    pendingJumpRef.current = null
    if (pending.line < 1 || pending.line > view.state.doc.lines) {
      setStatus('跳转失败：文件内容与搜索结果不一致（可能已被更改）')
      return
    }
    const line = view.state.doc.line(pending.line)
    const anchor = Math.min(line.from + pending.from, line.to)
    const head = Math.min(line.from + pending.to, line.to)
    // 选区 + 滚动一步到位；不进 editor-core（goToBlock 只收单点，搜索要区间选区）
    view.dispatch({ selection: { anchor, head }, scrollIntoView: true, userEvent: 'select.search' })
    view.focus()
  }, [])
  useEffect(() => {
    // 打开命中文件后 activeId 变化触发；子组件 effect 先挂好 view，这里直接消费
    if (pendingJumpRef.current) consumePendingJump()
  }, [activeId, consumePendingJump])
  /**
   * M1-145（Chief 2026-11-22 群裁定，首选路线）：切标签后把焦点交回编辑器——**只**在
   * 「切走前焦点本来在编辑器内」时交（`tabRefocusRef` 由 `tab__label` 的 mousedown 写，
   * 键盘激活不写）。病灶是绘制不是 state：QA 读数里切回那刻 `selection.main` 仍 35..64，
   * 但焦点落到 `BUTTON.tab__label`，原生选区被折叠成 0 字符、`.cm-selectionLayer` 节点
   * 0 个；焦点一交回编辑器，29 字符选区立刻回来。所以走这条更小的路，不挂全局
   * `drawSelection()`（那会把光标与选区的绘制路径整体换掉，中文 IME 组字容器内测不了）。
   *
   * 时机：子组件 `MarkdownEditor` 的切标签 effect 先跑（React 子 effect 先于父 effect），
   * 本 effect 落在恢复派发之后——Core 机读依据（@codemirror/view 6.43.15 dist
   * `:8702-8706`）：`view.focus()` = `focusPreventScroll(contentDOM)` ＋
   * `docView.updateSelection()`，不跟恢复循环抢滚动，并顺手把原生选区画回来。
   */
  useEffect(() => {
    const pending = tabRefocusRef.current
    tabRefocusRef.current = null
    // M1-243：程序化新建（加号／空态「新建文档」／Ctrl+N）排在 id 判定之前消费——
    // 那条路不写 `tabRefocusRef`，靠 `newTab` 置的旗标。旗标每拍都清，不许残留到
    // 下一次无关的激活上（同下面 id 那段的道理）。
    const afterSwitch = focusAfterSwitchRef.current
    focusAfterSwitchRef.current = false
    // id 对不上 ⇒ 这一拍肯定不是「点那个标签」引出的切换（侧栏/菜单/程序化激活），
    // 不抢焦点。反过来不成立：id 对上也不必然来自点标签——所以标签按钮那两处回调
    // （点当前活动标签的 onClick、指针离开按钮的 onMouseLeave）都把 pending 收拾干净，
    // 别让残留的 id 借别的激活路径把焦点抢回编辑器。
    if (!afterSwitch && (pending === null || pending !== activeId)) return
    editorRef.current?.focus()
  }, [activeId])
  /**
   * M1-243：启动自带的那篇 `未命名.md` 就绪后同样要取焦——锋哥 1.3.0 追问「都不行」
   * ＝首屏也打不出字。只在挂载这一拍取一次：子组件 `MarkdownEditor` 的挂载 effect 先于
   * 父 effect，这里 view 已建好；之后切标签的取焦口径仍归 M1-145（点标签才交回，不抢）。
   */
  useEffect(() => {
    editorRef.current?.focus()
  }, [])

  const jumpToSearchHit = useCallback(
    async (match: SearchMatch): Promise<void> => {
      // R4-9（G3 搜索跳转）：Electron 与 Tauri 的 host workspace 都返回「相对 root 的 match.path」，
      // 需 join workspace.root 成绝对路径再 readFile/匹配 pathHint；浏览器虚拟工作区才用相对 path。
      const pathToOpen =
        services.runtime === 'electron' || services.runtime === 'tauri'
          ? workspace
            ? joinWorkspacePath(workspace.root, match.path)
            : null
          : match.path
      if (!pathToOpen) {
        setStatus('先打开文件夹再跳转搜索结果')
        return
      }
      // 目标已是激活标签：不开文件直接跳（脏标签的未保存编辑原样保留）
      const activeIdNow = storeRef.current.tabs.activeId
      const activeTab = activeIdNow ? tabOf(storeRef.current.tabs, activeIdNow) : undefined
      if (activeTab?.pathHint && toFileKey(activeTab.pathHint) === toFileKey(pathToOpen)) {
        pendingJumpRef.current = { kind: 'search', line: match.line, from: match.from, to: match.to }
        consumePendingJump()
        return
      }
      try {
        const opened = await services.workspace.readFile(pathToOpen)
        pendingJumpRef.current = { kind: 'search', line: match.line, from: match.from, to: match.to }
        openWithReread({ ...opened, pathHint: opened.pathHint ?? pathToOpen })
        setStatus(`已打开 ${opened.name}`)
      } catch (error) {
        setStatus(`打开搜索结果失败：${describeError(error)}`)
      }
    },
    [services, workspace, openWithReread, consumePendingJump],
  )

  /** 拖宽：pointer capture 保证拖出侧栏边界也不丢事件；松手才写设置。 */
  const beginSidebarResize = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    const startWidth = settingsRef.current.sidebar.width
    dragRef.current = { startX: event.clientX, startWidth, width: startWidth }
    event.currentTarget.setPointerCapture(event.pointerId)
  }, [])

  const moveSidebarResize = useCallback((event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag) return
    drag.width = clampSidebarWidth(drag.startWidth + event.clientX - drag.startX)
    setDragWidth(drag.width)
  }, [])

  const endSidebarResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      const drag = dragRef.current
      if (!drag) return
      dragRef.current = null
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      setDragWidth(null)
      settingsStore.update({ sidebar: { width: drag.width } })
    },
    [settingsStore],
  )

  /** 键盘也能调宽（无鼠标/可访问性）：方向键 10px，Shift+方向键 40px。 */
  const resizeSidebarByKeyboard = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>): void => {
      const step = event.shiftKey ? 40 : 10
      const delta = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      if (delta === 0) return
      event.preventDefault()
      settingsStore.update({
        sidebar: { width: clampSidebarWidth(settingsRef.current.sidebar.width + delta) },
      })
    },
    [settingsStore],
  )

  // ---- M1-82 粘贴剪贴板图片／M1-83 拖入图片文件：落盘文档同目录 assets/ 再插相对路径 ----
  // 三条口径来自票面：未保存文档不落游离文件（提示先保存）、写失败必须可见（状态栏带
  // 原因且不插入任何东西）、插入的相对路径与读侧 resolveLocalAssetUrl 互逆（策略层
  // 保证，这里只原样用 src）。落盘规则单源在 packages/host 的 attachment-policy，渲染层
  // 两条腿（Electron / 浏览器）只消费不另写；**粘贴与拖拽共用这一处提交**（M1-83 纪律：
  // 不许各自另开一条 drop 通道）。

  /**
   * 光标处插入一段 Markdown 语法；编辑器未就绪返回 false，由调用方给可见提示（不静默）。
   * 图片 `![](src)` 与附件链接 `[原名](src)` 共用这一处，插入通道只有一条。
   */
  const insertText = useCallback((snippet: string): boolean => {
    const view = editorRef.current?.getView() ?? null
    if (!view) return false
    view.dispatch(view.state.replaceSelection(snippet))
    return true
  }, [])

  const insertAttachmentText = useCallback(
    (src: string): boolean => insertText(`![](${src})`),
    [insertText],
  )

  const insertPastedImage = useCallback(
    async (bytes: Uint8Array, mime: string | null, docKey: string): Promise<void> => {
      const tab = tabOf(storeRef.current.tabs, docKey)
      const docPath = tab?.pathHint ?? null
      if (!docPath) {
        setStatus(UNSAVED_PASTE_IMAGE)
        return
      }
      const saveAttachment = services.fileService.saveAttachment
      if (!saveAttachment) {
        setStatus('当前运行时不支持粘贴图片保存到本地')
        return
      }
      try {
        const result = await saveAttachment({ docPath, bytes, mime })
        if (result.kind === 'unsaved') {
          setStatus(UNSAVED_PASTE_IMAGE)
        } else if (result.kind === 'failed') {
          setStatus(`图片没能保存：${result.reason}`)
        } else if (!insertAttachmentText(result.src)) {
          setStatus(`图片已保存到 ${result.src}，但编辑器未就绪，没能插入`)
        } else {
          setStatus(`已插入图片 ${result.src}`)
        }
      } catch (error) {
        setStatus(`图片没能保存：${describeError(error)}`)
      }
    },
    [insertAttachmentText, services],
  )

  /**
   * M1-83 拖入图片文件：按拖入顺序**逐张串行**复制进 `assets/` 再插入（不并发——
   * 命名含同秒时间戳 + 序号，并发会让先后顺序不可控）。
   *
   * 两条腿共用同一个 `FileService` 落盘口：
   * - Electron：`pathForFile` 取盘上真实路径 → 主进程 `copyFile`（原文件留在原地）；
   * - 浏览器：没有真实路径（虚拟 File），退回「读字节 → saveAttachment 虚拟盘」。
   * 返回一句状态文案（成功/部分失败/全失败），由调用方决定怎么展示。
   */
  const dropImageFiles = useCallback(
    async (files: readonly File[]): Promise<string> => {
      const docKey = storeRef.current.tabs.activeId
      const docPath = docKey ? (tabOf(storeRef.current.tabs, docKey)?.pathHint ?? null) : null
      if (!docPath) return UNSAVED_DROP_IMAGE
      const fileService = services.fileService
      const importAttachment = fileService.importAttachment
      const saveAttachment = fileService.saveAttachment
      if (!importAttachment && !saveAttachment) {
        return '当前运行时不支持把图片文件复制到本地'
      }
      let written = 0
      let failed = 0
      let firstFailure = ''
      let lastSrc = ''
      for (const file of files) {
        try {
          const sourcePath = fileService.pathForFile?.(file) ?? ''
          let result: AttachmentWriteResult
          if (sourcePath !== '' && importAttachment) {
            result = await importAttachment({ docPath, sourcePath })
          } else if (saveAttachment) {
            const bytes = new Uint8Array(await file.arrayBuffer())
            result = await saveAttachment({
              docPath,
              bytes,
              mime: file.type === '' ? null : file.type,
              // 拖拽腿的类型真凭据是文件名：显式给出，MIME 只作兜底
              extension: attachmentExtensionFromFileName(file.name),
            })
          } else {
            result = { kind: 'failed', reason: '当前运行时不支持把图片文件复制到本地' }
          }
          if (result.kind === 'unsaved') return UNSAVED_DROP_IMAGE
          if (result.kind === 'failed') {
            failed += 1
            if (firstFailure === '') firstFailure = result.reason
            continue
          }
          if (!insertAttachmentText(result.src)) {
            failed += 1
            if (firstFailure === '') firstFailure = '编辑器未就绪，没能插入'
            continue
          }
          written += 1
          lastSrc = result.src
        } catch (error) {
          failed += 1
          if (firstFailure === '') firstFailure = describeError(error)
        }
      }
      if (failed === 0) return written === 1 ? `已插入图片 ${lastSrc}` : `已插入 ${written} 张图片`
      if (written === 0) return `图片没能保存：${firstFailure}`
      return `已插入 ${written} 张图片，${failed} 张没能保存：${firstFailure}`
    },
    [insertAttachmentText, services],
  )

  /**
   * M1-84：拖入**非图片**文件 → 复制进 `assets/`（保留原名、重名递增），插入
   * `[原名](assets/原名)` 链接。原文件留在原地（与图片腿同一条口径）。
   *
   * 与图片腿共用同一个 `FileService` 落盘口，差别只有三处：契约带 `kind`/`fileName`、
   * 插入的是链接语法（`attachmentLinkSyntax`）、失败文案点「文件」不点「图片」。
   */
  const dropAttachmentFiles = useCallback(
    async (files: readonly File[]): Promise<string> => {
      const docKey = storeRef.current.tabs.activeId
      const docPath = docKey ? (tabOf(storeRef.current.tabs, docKey)?.pathHint ?? null) : null
      if (!docPath) return UNSAVED_DROP_ATTACHMENT
      const fileService = services.fileService
      const importAttachment = fileService.importAttachment
      const saveAttachment = fileService.saveAttachment
      if (!importAttachment && !saveAttachment) {
        return '当前运行时不支持把文件复制到本地'
      }
      let written = 0
      let failed = 0
      let firstFailure = ''
      let lastLink = ''
      for (const file of files) {
        try {
          const sourcePath = fileService.pathForFile?.(file) ?? ''
          let result: AttachmentWriteResult
          if (sourcePath !== '' && importAttachment) {
            // Electron 腿：盘上真有这个文件，主进程按原名复制（不读字节）
            result = await importAttachment({ docPath, sourcePath, kind: 'attachment' })
          } else if (saveAttachment) {
            const bytes = new Uint8Array(await file.arrayBuffer())
            result = await saveAttachment({
              docPath,
              bytes,
              mime: file.type === '' ? null : file.type,
              fileName: file.name,
            })
          } else {
            result = { kind: 'failed', reason: '当前运行时不支持把文件复制到本地' }
          }
          if (result.kind === 'unsaved') return UNSAVED_DROP_ATTACHMENT
          if (result.kind === 'failed') {
            failed += 1
            if (firstFailure === '') firstFailure = result.reason
            continue
          }
          // 链接文字用**拖入时**的原名（用户认得），目标用**实际落盘**的相对路径
          // （重名时是 `notes-2.txt`）——两者不是同一个字符串。
          const link = attachmentLinkSyntax(file.name, result.src)
          if (!insertText(link)) {
            failed += 1
            if (firstFailure === '') firstFailure = '编辑器未就绪，没能插入'
            continue
          }
          written += 1
          lastLink = result.src
        } catch (error) {
          failed += 1
          if (firstFailure === '') firstFailure = describeError(error)
        }
      }
      if (failed === 0) return written === 1 ? `已插入附件 ${lastLink}` : `已插入 ${written} 个附件`
      if (written === 0) return `文件没能保存：${firstFailure}`
      return `已插入 ${written} 个附件，${failed} 个没能保存：${firstFailure}`
    },
    [insertText, services],
  )

  // ---- R4-7：Tauri 拖放（getCurrentWebview().onDragDropEvent）路径分支 ----
  // Tauri WebView 默认 dragDropEnabled=true 时 HTML5 drop/DataTransfer.files 可能不触发；
  // 宿主给的是盘上绝对路径（无 File 对象）→ 图片/附件走 host_attachment_import（按路径复制），
  // md 文档走 workspace.readFile 打开；与旧外层 drop 的图片/文档两桶 + 编辑器内附件腿同一套落盘/插入通道。
  const dropImagePaths = useCallback(
    async (paths: readonly string[]): Promise<string> => {
      const docKey = storeRef.current.tabs.activeId
      const docPath = docKey ? (tabOf(storeRef.current.tabs, docKey)?.pathHint ?? null) : null
      if (!docPath) return UNSAVED_DROP_IMAGE
      const fileService = services.fileService
      const importAttachment = fileService.importAttachment
      if (!importAttachment) return '当前运行时不支持把图片文件复制到本地'
      let written = 0
      let failed = 0
      let firstFailure = ''
      let lastSrc = ''
      for (const sourcePath of paths) {
        try {
          const result = await importAttachment({ docPath, sourcePath })
          if (result.kind === 'unsaved') return UNSAVED_DROP_IMAGE
          if (result.kind === 'failed') {
            failed += 1
            if (firstFailure === '') firstFailure = result.reason
            continue
          }
          if (!insertAttachmentText(result.src)) {
            failed += 1
            if (firstFailure === '') firstFailure = '编辑器未就绪，没能插入'
            continue
          }
          written += 1
          lastSrc = result.src
        } catch (error) {
          failed += 1
          if (firstFailure === '') firstFailure = describeError(error)
        }
      }
      if (failed === 0) return written === 1 ? `已插入图片 ${lastSrc}` : `已插入 ${written} 张图片`
      if (written === 0) return `图片没能保存：${firstFailure}`
      return `已插入 ${written} 张图片，${failed} 张没能保存：${firstFailure}`
    },
    [insertAttachmentText, services],
  )

  const dropAttachmentPaths = useCallback(
    async (paths: readonly string[]): Promise<string> => {
      const docKey = storeRef.current.tabs.activeId
      const docPath = docKey ? (tabOf(storeRef.current.tabs, docKey)?.pathHint ?? null) : null
      if (!docPath) return UNSAVED_DROP_ATTACHMENT
      const fileService = services.fileService
      const importAttachment = fileService.importAttachment
      if (!importAttachment) return '当前运行时不支持把文件复制到本地'
      let written = 0
      let failed = 0
      let firstFailure = ''
      let lastLink = ''
      for (const sourcePath of paths) {
        try {
          const name = sourcePath.split(/[\\/]/).pop() ?? sourcePath
          const result = await importAttachment({ docPath, sourcePath, kind: 'attachment' })
          if (result.kind === 'unsaved') return UNSAVED_DROP_ATTACHMENT
          if (result.kind === 'failed') {
            failed += 1
            if (firstFailure === '') firstFailure = result.reason
            continue
          }
          // 链接文字用拖入时原名，目标用实际落盘相对路径（重名时是 notes-2.txt）
          if (!insertText(attachmentLinkSyntax(name, result.src))) {
            failed += 1
            if (firstFailure === '') firstFailure = '编辑器未就绪，没能插入'
            continue
          }
          written += 1
          lastLink = result.src
        } catch (error) {
          failed += 1
          if (firstFailure === '') firstFailure = describeError(error)
        }
      }
      if (failed === 0) return written === 1 ? `已插入附件 ${lastLink}` : `已插入 ${written} 个附件`
      if (written === 0) return `文件没能保存：${firstFailure}`
      return `已插入 ${written} 个附件，${failed} 个没能保存：${firstFailure}`
    },
    [insertText, services],
  )

  /** R4-7：Tauri 窗口级 drop（paths）→ 图片/附件/文档三桶分流，状态栏合并一句。 */
  const handleTauriDropPaths = useCallback(
    async (paths: readonly string[]): Promise<void> => {
      const { images, attachments, documents } = classifyDropPaths(
        paths,
        isAttachmentFileName,
        (name) => DOCUMENT_DROP_OPEN.test(name),
      )
      const summaries: string[] = []
      try {
        if (images.length > 0) summaries.push(await dropImagePaths(images))
        if (attachments.length > 0) summaries.push(await dropAttachmentPaths(attachments))
        const [documentPath] = documents
        if (documentPath) {
          const opened = await services.workspace.readFile(documentPath)
          openWithReread({ ...opened, pathHint: opened.pathHint ?? documentPath })
          summaries.push(`已拖入 ${opened.name}`)
        }
      } catch (error) {
        summaries.push(`读取失败：${describeError(error)}`)
      }
      if (summaries.length > 0) setStatus(summaries.join('；'))
    },
    [dropAttachmentPaths, dropImagePaths, openWithReread, services],
  )
  const handleTauriDropPathsRef = useRef(handleTauriDropPaths)
  useEffect(() => {
    handleTauriDropPathsRef.current = handleTauriDropPaths
  }, [handleTauriDropPaths])
  useEffect(() => {
    // 仅 Tauri 运行时挂（浏览器/e2e 腿保持 HTML5 drop；Tauri 默认 dragDropEnabled=true 时 HTML5 drop 不触发，避免双处理）
    if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) return
    return installTauriDragDrop((paths) => {
      void handleTauriDropPathsRef.current(paths)
    })
  }, [])

  const handleDrop = useCallback(
    async (event: React.DragEvent<HTMLElement>): Promise<void> => {
      event.preventDefault()
      const dropped = Array.from(event.dataTransfer.files)
      if (dropped.length === 0) return
      // 编辑器**外**的 drop（窗口空白 / 外壳区域）只认两桶：① 图片 → 复制进 assets/
      // 插图片语法；② md 家族（md/markdown/mdown/mdx）→ 打开文档。其余（txt/pdf/zip…）
      // **一律不响应**：票面「预期行为补充」（2026-11-17）：拖 .txt 到编辑器外＝不响应、
      // 不再打开文档。附件腿只在编辑器内那一路跑（那里有光标，插链接才有落点）。
      // 判据全部取 `shared/documents` 与 host 扩展名表，UI 侧不另写一套。
      const images = dropped.filter((candidate) => isAttachmentFileName(candidate.name))
      const documents = dropped.filter((candidate) => DOCUMENT_DROP_OPEN.test(candidate.name))

      const summaries: string[] = []
      if (images.length > 0) summaries.push(await dropImageFiles(images))
      const [documentFile] = documents
      if (documentFile) {
        try {
          const text = await documentFile.text()
          dispatch({ type: 'open', doc: { name: documentFile.name, text } })
          summaries.push(`已拖入 ${documentFile.name}`)
        } catch (error) {
          summaries.push(`读取失败：${describeError(error)}`)
        }
      }
      if (summaries.length > 0) setStatus(summaries.join('；'))
    },
    [dropImageFiles],
  )

  /**
   * 编辑器内 drop（M1-83 图片 / M1-84 附件）：编辑器已接管事件并停冒泡，并且已经把
   * md 家族文件**漏在外层**（那条链要打开文档，不能在这里截断）。这里只按扩展名把
   * 剩下的文件分成两条落盘腿，同一次 drop 里两腿都跑，状态栏合并成一句。
   */
  const dropFilesFromEditor = useCallback(
    (files: readonly File[]): void => {
      const images = files.filter((file) => isAttachmentFileName(file.name))
      const attachments = files.filter((file) => !isAttachmentFileName(file.name))
      void (async (): Promise<void> => {
        const summaries: string[] = []
        if (images.length > 0) summaries.push(await dropImageFiles(images))
        if (attachments.length > 0) summaries.push(await dropAttachmentFiles(attachments))
        if (summaries.length > 0) setStatus(summaries.join('；'))
      })().catch((error: unknown) => setStatus(`文件没能保存：${describeError(error)}`))
    },
    [dropAttachmentFiles, dropImageFiles],
  )

  // 预览里的 Ctrl+点击链接（M1-54 病根二入口核实②）：Electron 腿与右键菜单**共用同一
  // openExternal 通道**（分派＋失败可见化一处修两入口）；浏览器腿维持原样（无文件系统语义）。
  const openLink = useCallback(
    (href: string): void => {
      // M1-208：`#slug` 是**本文档内**的标题锚点，两个 runtime 都就地跳（不进
      // openExternal——浏览器腿没有 menuHost，Electron 腿也不必为纯锚点绕主进程）。
      // 右键菜单里的同一条链接走 menuHost 的 in-page 分档 → openAnchor → 同一个
      // revealAnchor，两条入口共用一份解析与提示。
      if (href.trim().startsWith('#')) {
        revealAnchor(href)
        return
      }
      if (menuHost) {
        void menuHost.openExternal(href)
        return
      }
      void services.rendererHost.openExternal(href)
    },
    [menuHost, revealAnchor, services],
  )

  // M1-61：Ctrl+单击图片＝打开图片。走 menuHost.openPath（内含 resolveImageSrc＋through
  // 失败可见化），与右键菜单「打开图片」同一条通道；浏览器腿 menuHost 为空＝吞（无
  // 文件系统语义，票面口径「未注入＝吞、光标不动」）。
  const openImage = useCallback(
    (src: string): void => {
      if (menuHost) {
        void menuHost.openPath?.(src)
      }
    },
    [menuHost],
  )

  // 剪贴板事件自带 File（截图工具、网页图片、Office 复制）：直接取字节，不再读剪贴板。
  const pasteImage = useCallback(
    (blob: Blob, mime: string, docKey: string): void => {
      void blob.arrayBuffer().then(
        (buffer) => void insertPastedImage(new Uint8Array(buffer), mime, docKey),
        (error: unknown) => setStatus(`读不到剪贴板里的图片：${describeError(error)}`),
      )
    },
    [insertPastedImage],
  )

  // 兜底：剪贴板里没有图片文件、也没有任何文字载荷时，问宿主读一次剪贴板位图
  // （Electron 的 clipboard.read()）。读不到＝本来就没东西可粘，静默即可。
  const pasteImageFromClipboard = useCallback(
    (docKey: string): void => {
      const readClipboardImage = services.rendererHost.readClipboardImage
      if (!readClipboardImage) return
      void readClipboardImage().then(
        (image) => {
          if (image) void insertPastedImage(image.bytes, image.mime, docKey)
        },
        () => undefined,
      )
    },
    [insertPastedImage, services],
  )

  // 文档通道真身（M1-54 病根二）：Typora 语义——相对 .md 链接进编辑器。与搜索跳转
  // （jumpToSearchHit）同款：workspace.readFile → openWithReread（脏标签由 reducer
  // 'open' 只激活不覆盖）；目标已是激活标签直接返回。读不到抛给 menu-host 的
  // through() → 状态栏「打开链接失败：<原因>」，不静默。
  // M1-234：`meta.fragment`（`./a.md#sec` 剥下来的锚点）——文档开好后**等首屏就绪**
  // 再滚（pendingJump 的 anchor 档），不在文档还没换上时按旧坐标跳。
  openDocumentRef.current = async (absolutePath, meta) => {
    const fragment = meta?.fragment !== undefined && meta.fragment !== '' ? meta.fragment : null
    const activeIdNow = storeRef.current.tabs.activeId
    const activeTab = activeIdNow ? tabOf(storeRef.current.tabs, activeIdNow) : undefined
    if (activeTab?.pathHint && toFileKey(activeTab.pathHint) === toFileKey(absolutePath)) {
      // 目标已是激活标签：不开文件就地跳（脏标签的未保存编辑原样保留——内容就是
      // 锚点所属内容，不存在「跳错文档」的问题；只滚不改光标走同一条出口）
      if (fragment !== null) revealAnchorRef.current?.(fragment)
      return
    }
    const opened = await services.workspace.readFile(absolutePath)
    // 脏标签：reducer 'open' 只激活不覆盖，编辑器里还是用户未保存的文本——锚点可能
    // 根本不在那份内容里，滚了就是跳错。照常打开（不吞用户编辑），但**不滚**，明说。
    const existingId = tabIdForPath(opened.pathHint ?? absolutePath)
    const targetDirty = existingId !== null && isDirtyOf(storeRef.current.docs, existingId)
    if (fragment !== null && targetDirty) {
      openWithReread({ ...opened, pathHint: opened.pathHint ?? absolutePath })
      setStatus(`已打开 ${opened.name}（这个标签有未保存的修改，先不跳到「${fragment}」）`)
      return
    }
    if (fragment !== null) {
      // 先把跳转愿望挂上，再开文档：activeId 变化的 effect 与下面的即时消费都能接到，
      // 文档换上那一刻才滚（openWithReread 是同步 dispatch，渲染在下一拍）
      pendingJumpRef.current = {
        kind: 'anchor',
        slug: fragment,
        readyText: opened.text,
      }
      openWithReread({ ...opened, pathHint: opened.pathHint ?? absolutePath })
      consumePendingJump()
      setStatus(`已打开 ${opened.name}`)
      return
    }
    openWithReread({ ...opened, pathHint: opened.pathHint ?? absolutePath })
    setStatus(`已打开 ${opened.name}`)
  }

  /** 失败标签的名字：状态栏与重试按钮都要能指名是哪一个（含后台标签）。 */
  const failureNameOf = (id: string): string | undefined => tabOf(storeRef.current.tabs, id)?.name

  /**
   * 「视图」下拉开关（M1-94）：面板状态与「⋯ 更多」各自独立——两颗触发钮、两个面板，
   * 同一套 OverflowMenu 交互（键盘路径 / Esc / 外点关）。声明在 commandDefs 之前：
   * 「视图」那颗按钮的 aria-expanded 直接读它。
   */
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  const viewMenuButtonRef = useRef<HTMLButtonElement>(null)

  /**
   * 「格式」下拉开关（M1-271）：与「视图」各自独立（两颗触发钮、两个面板、同一套
   * 开合与关法）。面板项执行走 `commandByName(name).run(view)`——与右键菜单同一条
   * 命令实现，面板里不复制任何命令体；跑完回焦编辑器，用户接着敲。
   *
   * #W765：`formatMenuCellMode` 记「开面板那一刻格内编辑面还活着」。它只在开面板时算
   * 一次——触发钮与面板都打了 Core 的 `CELL_EDIT_KEEP_ATTR` 标记，面板内的点击/焦点转移
   * 不再写回退态，开面板期间这个值不会翻；关面板（Esc／再点触发钮）时据此把焦点交回
   * 格内 textarea，而不是交给触发钮或正文。
   */
  const [formatMenuOpen, setFormatMenuOpen] = useState(false)
  const [formatMenuCellMode, setFormatMenuCellMode] = useState(false)
  const formatMenuButtonRef = useRef<HTMLButtonElement>(null)

  const toggleFormatMenu = useCallback((): void => {
    if (formatMenuOpen) {
      setFormatMenuOpen(false)
      // 关闭但没执行命令：格内编辑态仍在就把焦点交回格内，别飘到触发钮/正文。
      focusCellEditor()
      return
    }
    const view = editorRef.current?.getView() ?? null
    setFormatMenuCellMode(view !== null && isCellEditActive(view.state))
    setFormatMenuOpen(true)
  }, [formatMenuOpen, focusCellEditor])

  // ---- M1-51 命令栏 9 颗按钮（M1-94 加「视图」，M1-192 撤出侧栏那颗，M1-271 加
  // 「格式」，M1-272 加「查找替换」；顺序＝迁移前
  // .app__actions 顺序，文案/testid 零删减）----
  const commandDefs: readonly CommandDef[] = [
    { id: 'open-file', keep: keepOf('open-file'), label: '打开', onAction: () => void openFile() },
    {
      id: 'open-folder',
      keep: keepOf('open-folder'),
      label: '选择文件夹',
      testid: 'open-folder',
      disabled: !services.workspace.available,
      title: services.workspace.available
        ? '选一个文件夹，左侧显示只读文件树'
        : '当前运行时不支持打开文件夹',
      onAction: () => void chooseWorkspace(),
    },
    {
      id: 'save',
      keep: keepOf('save'),
      label: '保存',
      disabled: !activeId,
      onAction: () => void saveActive(),
    },
    {
      // M1-271：格式／段落／插入三组命令的唯一栏上入口（形态方向 B，面板自己成一组）。
      // keep:true 是可发现性本体——544 档必须留在栏上（宽度账见 CMD-BAR-PLAN §5.5）；
      // 没有活动文档时置灰：三组命令全作用于正文，空文档点开只会得到一排无效项。
      id: 'format-menu',
      keep: keepOf('format-menu'),
      label: '格式',
      testid: 'format-menu',
      ariaExpanded: formatMenuOpen,
      disabled: !activeId,
      title: '格式、段落、插入',
      // #W765：开要记格内态（给面板置灰）、关要把焦点交回格内，统一走 toggleFormatMenu。
      onAction: toggleFormatMenu,
    },
    {
      // M1-272：查找替换的唯一栏上入口（**不并列两颗**：票面明确不做「查找」「替换」分开
      // 的入口，替换能力由面板内替换格承担）。点击直进替换档——`find-entry.ts` 里
      // `openFind(view, 'replace')` 是硬约束，因为替换框只在 replace 档渲染。
      // keep:false：544 档按稿 §3.1 收进「更多」，Ctrl+F／Ctrl+H 两条键路兜底；
      // 无活动文档置灰，与「格式」同属编辑组（稿 §9）。
      id: 'find-replace',
      keep: keepOf('find-replace'),
      label: '查找替换',
      testid: 'find-replace',
      disabled: !activeId,
      title: '查找替换（Ctrl+F 查找 / Ctrl+H 替换）',
      // 走与 FindPanel 同一个 view 出口（`getEditorView`），不另开一条取 view 的路。
      onAction: () => openFindReplace(getEditorView()),
    },
    ...(services.exportHtml
      ? [
          {
            id: 'export-html',
            keep: keepOf('export-html'),
            label: exporting ? '导出中…' : '导出 HTML',
            testid: 'export-html',
            title: '导出为自包含 HTML（Ctrl+Shift+E）',
            disabled: !activeId || exporting || pdfExporting,
            onAction: () => void exportActive(),
          } satisfies CommandDef,
        ]
      : []),
    ...(services.exportPdf
      ? [
          {
            id: 'export-pdf',
            keep: keepOf('export-pdf'),
            label: pdfExporting ? '导出中…' : '导出 PDF',
            testid: 'export-pdf',
            title:
              services.runtime === 'tauri'
                ? '打印 / 导出 PDF（Ctrl+Shift+P；系统打印对话框，可选 PDF 打印机另存）'
                : '导出为 PDF（Ctrl+Shift+P）',
            disabled: !activeId || exporting || pdfExporting,
            onAction: () => void pdfExportActive(),
          } satisfies CommandDef,
        ]
      : []),
    {
      // M1-94：应用内「视图」入口（WCO frameless 没有原生菜单栏，见票面机理节）。
      // keep:true 是可发现性本体——窄窗下它不许进「⋯ 更多」，否则入口又找不到了。
      // **按钮本体不做开关态镜像**（Chief 2026-11-18 拍板，修法第 6 条）：两项互相
      // 独立、聚合态必然歧义；M1-51 顶栏无 active 视觉原语；模式生效本身全屏可见。
      // 所以这里只给 aria-expanded（面板开合），不给 aria-pressed／点亮 class——
      // 用户确认模式状态的方式是开面板看 ✓（代价条款见票面验收）。
      id: 'view-menu',
      keep: keepOf('view-menu'),
      label: '视图',
      testid: 'view-menu',
      ariaExpanded: viewMenuOpen,
      title: '专注模式、打字机模式',
      onAction: () => setViewMenuOpen((open) => !open),
    },
    {
      id: 'open-settings',
      keep: keepOf('open-settings'),
      label: '设置',
      testid: 'open-settings',
      ariaExpanded: settingsPanelOpen,
      title: '主题、自动保存、字号',
      onAction: () => setSettingsPanelOpen((open) => !open),
    },
  ]
  /** recalc 从 ref 读最新 defs（RO 回调 / effect 里不闭包旧渲染的文案）。 */
  const commandDefsRef = useRef(commandDefs)
  commandDefsRef.current = commandDefs

  /**
   * M1-170：栏上分组的「组首」集合（每组第一个在场的按钮，栏首那组不算）。
   * 渲染侧只用来打 `data-cmd-group-start`（CSS 给 16px 组间空隙），recalcOverflow
   * 用同一个纯函数按同一份 id 序列算——两边同源，不会出现「量的时候算组界、
   * 画的时候不算」。
   */
  const commandGroupStarts = groupStartOf(commandDefs.map((def) => def.id))

  const commandsRowRef = useRef<HTMLDivElement>(null)
  const measureRowRef = useRef<HTMLDivElement>(null)
  const moreButtonRef = useRef<HTMLButtonElement>(null)
  const [overflowCollapsed, setOverflowCollapsed] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  )
  const [overflowOpen, setOverflowOpen] = useState(false)

  /** 溢出重算：量测行实测自然宽 → 纯函数决策（无魔法断点，Chief 硬要求⑥）。 */
  const recalcOverflow = useCallback(() => {
    const row = commandsRowRef.current
    const measure = measureRowRef.current
    if (!row || !measure) return
    const widthOf = (measureId: string): number =>
      measure.querySelector<HTMLElement>(`[data-measure-id="${measureId}"]`)?.getBoundingClientRect()
        .width ?? 0
    // M1-170：组首那颗在 CSS 里额外吃 GROUP_GAP−GAP 的左边距（组间净距 16px），
    // 这里把同一笔差额补进它的计量宽——纯函数仍按「可见颗数-1」累计 gap，
    // 于是「实测放得下」与「实际放得下」还是同一本账。组首按**在场**算：
    // 导出整组缺失或已被收走时，下一组首颗顶上组界（见 groupStartOf）。
    const groupStarts = groupStartOf(commandDefsRef.current.map((def) => def.id))
    const groupExtra = SHELL_COMMAND_GROUP_GAP - SHELL_COMMAND_GAP
    const items = commandDefsRef.current.map((def) => ({
      id: def.id,
      width: widthOf(def.id) + (groupStarts.has(def.id) ? groupExtra : 0),
    }))
    // keep 集从「实际渲染的 defs」派生（M1-94 单源）：不再有第二张手写表；
    // defs 里标了 keep 的一律永不被收，没标的一律进可收序候选。
    const keepIds = new Set(
      commandDefsRef.current.filter((def) => def.keep).map((def) => def.id),
    )
    // 无布局环境（jsdom clientWidth 恒 0、真实浏览器的隐藏瞬帧）不决策：
    // 溢出收起是渐进增强，量不到布局就保持全量展开，不走「0 宽全收兜底」。
    if (row.clientWidth <= 0) return
    // 可用宽＝按钮行内容盒（命令栏自身 padding 已被内层行排除，reservedWidth=0）。
    const next = computeOverflowCollapse(
      row.clientWidth,
      items,
      keepIds,
      OVERFLOW_COLLAPSE_ORDER,
      widthOf('__more'),
      SHELL_COMMAND_GAP,
      0,
    )
    setOverflowCollapsed((prev) => {
      if (prev.size === next.size && [...next].every((id) => prev.has(id))) return prev
      return next
    })
  }, [])

  // ResizeObserver 回调 rAF 合并（Chief 附加⑤）：命令栏宽度只在窗口 resize 时变化，
  // 键入路径不进这里、不触发强制布局；rAF 帧内只跑一次重算。
  useLayoutEffect(() => {
    const row = commandsRowRef.current
    if (!row) return
    // jsdom 等无 ResizeObserver 的环境不装监听（jsdom 渲染 App 的测试直接走
    // 下面的初量，clientWidth=0 → 不决策）；真实浏览器两条件都过。
    if (typeof ResizeObserver === 'undefined') return
    let raf = 0
    const ro = new ResizeObserver(() => {
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        recalcOverflow()
      })
    })
    ro.observe(row)
    // 首帧前量一次（layout effect 在 paint 前），首帧即正确收放，不闪全量按钮。
    recalcOverflow()
    return () => {
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [recalcOverflow])

  // 字体度量就绪后复测（票面 §8.4「fonts.ready 复测」）：web font 落地前后按钮自然宽
  // 会变，首帧量到的可能是 fallback 字体的宽度——量测行同 class，字体一就绪重算一次。
  // jsdom 无 document.fonts 就跳过（那里 clientWidth=0 本来也不决策）。
  useLayoutEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined
    if (!fonts) return
    let cancelled = false
    void fonts.ready.then(() => {
      if (!cancelled) recalcOverflow()
    })
    return () => {
      cancelled = true
    }
  }, [recalcOverflow])

  // 文案宽度会变的量（导出中… ↔ 导出 HTML 等）落到量测行后重算一次。
  useLayoutEffect(() => {
    recalcOverflow()
  }, [
    recalcOverflow,
    exporting,
    pdfExporting,
    services.exportHtml,
    services.exportPdf,
    services.workspace.available,
    settings.sidebar.collapsed,
  ])

  /** 收进菜单的条目＝可收且已收（顺序沿 defs＝栏上顺序＝可收序）。 */
  const overflowEntries: readonly OverflowEntry[] = commandDefs
    .filter((def) => !def.keep && overflowCollapsed.has(def.id))
    .map((def) => ({
      id: def.id,
      label: def.label,
      testid: def.testid,
      title: def.title,
      disabled: def.disabled,
      onAction: def.onAction,
    }))

  /**
   * 「视图」下拉三项（M1-94 起两项，M1-236 加源码模式）：专注/打字的勾选态直接读
   * settings 真值（与主进程菜单镜像同源），源码模式读本地 state（不落设置）；动作
   * 一律走各自那条 toggle（快捷键／原生菜单同一批函数）——零新写入口。
   * 点选即执行并关面板：两个模式的反馈都是全屏可见，且面板悬在正文上部会挡住
   * 要看的效果（打字机模式尤其要接着打字才显）。
   */
  const viewMenuEntries: readonly OverflowEntry[] = [
    {
      id: 'source-mode',
      label: '源码模式',
      testid: 'view-source-mode',
      checked: sourceMode,
      onAction: toggleSourceMode,
    },
    {
      id: 'focus-mode',
      label: '专注模式',
      testid: 'view-focus-mode',
      checked: settings.editor.focusMode,
      onAction: toggleFocusMode,
    },
    {
      id: 'typewriter-mode',
      label: '打字机模式',
      testid: 'view-typewriter-mode',
      checked: settings.editor.typewriterMode,
      onAction: toggleTypewriterMode,
    },
  ]

  /**
   * m1-306：mac 外观的平台门控。判据与键位、菜单同一来源——`currentKeymapPlatform()`
   * （m1-295 的两列单表 seam，生产路径由 main.tsx 依 preload 平台设一次），不新造
   * 第二套平台判断（`html[data-platform]` 同一个值就是这么来的）。
   *
   * mac 上命令栏整排不渲染：入口在系统菜单栏（笔一已把 31 条命令与侧栏／主题／查找替换
   * 补齐），栏上再留一排就是重复入口。Win 侧一字不动。
   */
  const macShell = currentKeymapPlatform() === 'mac'
  // R4-8（2026-12-25 锋哥截图）：Tauri Windows 走原生标题栏三行（原生标题栏 + 标签条 + 工具栏），
  // **不再渲染旧 .app__bar 标题行**（否则多出一行 logo+文件名，应用菜单入口也不在工具栏「⋯」）；
  // 浏览器/Electron 保持旧标题行；mac 走系统菜单栏（.app__bar 仍作为系统标题行占位）。
  const tauriShell = hasTauriHost()

  return (
    <div className="app">
      {/* M1-51 三层第 1 行：标题行（--shell-titlebar-height，整行 drag）。右侧零 DOM——
          整段让给原生 WCO（Chief 硬要求③）；padding-right 消费 --shell-wco-inset-right
          仍钉住 .app__doc 不伸入安全区（m1-50 改写钉的量测面）。类名保留 .app__bar：
          m1-0 几何钉引用它，语义收窄为标题行。 */}
      {tauriShell ? null : (
        <header className="app__bar">
          {/* M1-157：标题栏图标与单入口应用菜单合体——那颗 16×16 img 仍是同一个源图
              （M1-155 换的字节直接生效），外面套一颗按钮。按钮自带 no-drag：本行整条
              是 drag 区，而 drag 区不把 click 交给子元素，不声明就点不开（Chief #25126 ①）。
              按钮之外的标题区照旧按住即拖窗口。 */}
          <AppMenuBar
            state={{
              focusMode: settings.editor.focusMode,
              typewriterMode: settings.editor.typewriterMode,
              sourceMode,
              fullscreen,
              recentFiles: settings.recentFiles,
              // m1-296：全屏键帽在 mac 上是 `Cmd+Option+F`（模型据此出 accelerator），
              // 顶栏下拉与原生菜单必须同一值。
              keymapPlatform: currentKeymapPlatform(),
            }}
            iconSrc={barIconUrl}
            onInvoke={handleAppMenuInvoke}
            onClosed={restoreEditorFocus}
          />
          {/* m1-306：mac 上文件名只出现一次——系统标题栏已经在左上角显示窗口标题
              （document.title 就是 `${文件名} — 扉页`），自画这一行不再重复；脏标记 ●
              也交给标签条（`.tab__dirty`，与 win 同一条数据源），避免红黄绿灯右边
              紧跟一颗无归属的圆点。win 侧这一格一字不动。 */}
          {macShell ? null : (
            <div className="app__doc">
              <span className="app__title">{activeTab?.name ?? PRODUCT_DISPLAY_NAME}</span>
              {activeDirty ? (
                <span className="app__dirty" title="有未保存修改">
                  ●
                </span>
              ) : null}
            </div>
          )}
        </header>
      )}


      {/* M1-157 关于弹窗：浮层（open=false 时不占 DOM），版本号来自运行时 app.getVersion()。 */}
      <AboutDialog
        open={aboutOpen}
        version={aboutVersion}
        notes={aboutNotes}
        history={aboutHistory}
        onClose={() => setAboutOpen(false)}
      />

      {/* M1-51 三层第 2 行：命令栏（--shell-command-bar-height，no-drag，左对齐，
          不铺 Mica、不透明 --md-bg-subtle——Chief 认口径②）。9 颗按钮整排下移
          （M1-271 加「格式」、M1-272 加「查找替换」，M1-94 起最后一颗为「视图」下拉，
          M1-192 起侧栏钮已撤出栏面）；
          窄窗按可收序收进「⋯ 更多」（收进菜单的按钮从栏上移除 DOM），无收项时
          「⋯ 更多」整体不渲染（Chief 认口径①：不占位/不可 Tab/不进可访问树）。
          M1-170 起是**图标＋文字**形态，按四组分组（入口与写入／编辑／导出／视图与设置），
          组间 16px 空隙、不画竖线；组界只用 `data-cmd-group-start` 标记，**不加
          包裹元素**——`.app__commands > button` 仍是每颗按钮的直接父子关系，
          量测行/选择器口径不变。 */}
      {/* R4-18 撤回（2026-12-25 锋哥：mac 系统菜单栏正常，macOS 版没问题）：
          mac 保持 m1-306 原设计——命令栏整排不渲染、应用菜单入口在系统菜单栏（截图：文件/编辑/格式/段落/插入/视图/窗口/帮助）；
          浏览器/Electron/Windows 照旧。标题行（.app__bar）在 Tauri（win+mac）都不渲染；浏览器/Electron 保留旧标题行。 */}
      {macShell ? null : (
        <div className="app__commandbar">
          <div className="app__commands" ref={commandsRowRef}>
            {commandDefs
              .filter((def) => !overflowCollapsed.has(def.id))
              .map((def) =>
                def.id === 'view-menu' ? (
                  // M1-94「视图」下拉：交互与「⋯ 更多」同构（同一个 OverflowMenu 组件：
                  // Enter 开 → 首项获焦 → 方向键 / Home / End → Esc / Tab / 外点关），
                  // 但触发钮 keep:true 常驻栏上，面板开关与「更多」各自独立。
                  // M1-170 起它是第 3 组的组首（`data-cmd-group-start` 给 16px 组间空隙）。
                  <span
                    className="app__more-wrap"
                    key={def.id}
                    data-cmd-group-start={commandGroupStarts.has(def.id) ? 'true' : undefined}
                    {...{ [CELL_EDIT_KEEP_ATTR]: '1' }}
                  >
                    <button
                      type="button"
                      data-testid={def.testid}
                      title={def.title}
                      aria-haspopup="menu"
                      aria-expanded={def.ariaExpanded}
                      ref={viewMenuButtonRef}
                      onClick={def.onAction}
                    >
                      <CommandButtonContent id={def.id} label={def.label} />
                    </button>
                    <OverflowMenu
                      open={viewMenuOpen}
                      onClose={() => setViewMenuOpen(false)}
                      entries={viewMenuEntries}
                      triggerRef={viewMenuButtonRef}
                    />
                  </span>
                ) : def.id === 'format-menu' ? (
                  // M1-271「格式 ▾」：触发钮 keep:true 常驻，面板两栏三段、项读
                  // COMMAND_MENU_GROUPS（与效率指南同一张表）；开合与关法同「视图」。
                  <span
                    className="app__more-wrap"
                    key={def.id}
                    data-cmd-group-start={commandGroupStarts.has(def.id) ? 'true' : undefined}
                  >
                    <button
                      type="button"
                      data-testid={def.testid}
                      title={def.title}
                      aria-haspopup="menu"
                      aria-expanded={def.ariaExpanded}
                      disabled={def.disabled}
                      ref={formatMenuButtonRef}
                      onClick={def.onAction}
                      // #W765：命令栏这颗触发钮进 Core 的「应用外框」白名单——格内编辑时
                      // 点它不写回退态（W594/M1-259 B④ 只给这一条横条与它弹出的面板开口）。
                      {...{ [CELL_EDIT_KEEP_ATTR]: '1' }}
                    >
                      <CommandButtonContent id={def.id} label={def.label} />
                    </button>
                    <FormatMenu
                      open={formatMenuOpen}
                      onClose={() => setFormatMenuOpen(false)}
                      onRun={runEditorCommand}
                      triggerRef={formatMenuButtonRef}
                      cellEditActive={formatMenuCellMode}
                      onRestoreCellFocus={focusCellEditor}
                    />
                  </span>
                ) : (
                  <button
                    key={def.id}
                    type="button"
                    data-testid={def.testid}
                    data-cmd-group-start={commandGroupStarts.has(def.id) ? 'true' : undefined}
                    title={def.title}
                    aria-expanded={def.ariaExpanded}
                    // R7-6 2.1.2：设置钮进「软 keep」——格内选中文字后点「设置」打开面板，
                    // 格内编辑面与选区不被写回退出；但允许焦点落到设置面板里的 select/input。
                    {...(def.id === 'open-settings' ? { [CELL_EDIT_SOFT_KEEP_ATTR]: '1' } : {})}
                    disabled={def.disabled}
                    onClick={def.onAction}
                  >
                    <CommandButtonContent id={def.id} label={def.label} />
                  </button>
                ),
              )}
            {overflowCollapsed.size > 0 ? (
              <span className="app__more-wrap">
                {/* M1-271：图标-only（42px）。可访问名与 hover 提示都走 aria-label／title
                    ——文字节点删掉后按钮里只剩装饰性 svg，不给名字读屏就念「按钮」。 */}
                <button
                  type="button"
                  className="app__more"
                  data-testid="overflow-more"
                  title="更多"
                  aria-label="更多"
                  aria-haspopup="menu"
                  aria-expanded={overflowOpen}
                  ref={moreButtonRef}
                  onClick={() => setOverflowOpen(true)}
                >
                  <MoreIcon />
                </button>
                <OverflowMenu
                  open={overflowOpen}
                  onClose={() => setOverflowOpen(false)}
                  entries={overflowEntries}
                  triggerRef={moreButtonRef}
                />
              </span>
            ) : null}
            {/* 屏外量测行：visibility:hidden 布局在位（rect 可量）、不进可访问树、
                不可 Tab。9 颗 + 「⋯ 更多」的自然宽全部在此实测——这是 overflow-menu.ts
                纯函数的量测面；宽度入参非法按「放不下」防御（纯函数口径）。
                M1-170 起内容与栏上**同构**（图标＋文字、同 class），否则量到的是纯文字
                宽、栏上是图标宽，两边会对不上。 */}
            <div className="app__cmd-measure" aria-hidden="true" ref={measureRowRef}>
              {commandDefs.map((def) => (
                <button
                  key={def.id}
                  type="button"
                  data-measure-id={def.id}
                  disabled={def.disabled}
                  tabIndex={-1}
                >
                  <CommandButtonContent id={def.id} label={def.label} />
                </button>
              ))}
              <button type="button" className="app__more" data-measure-id="__more" tabIndex={-1}>
                <MoreIcon />
              </button>
            </div>
          </div>
          {/* R4-16（P3′ 定稿）：Tauri 腿应用菜单入口放工具栏最右「⋯」三个点（固定最右、不参与折叠）；
              浏览器/Electron 腿仍保留 .app__bar 里旧 logo 入口（不重复）；mac 走系统菜单栏（整排不渲染）。 */}
          {!macShell && hasTauriHost() ? (
            <AppMenuBar
              variant="kebab"
              showLabel
              state={{
                focusMode: settings.editor.focusMode,
                typewriterMode: settings.editor.typewriterMode,
                sourceMode,
                fullscreen,
                recentFiles: settings.recentFiles,
                keymapPlatform: currentKeymapPlatform(),
              }}
              iconSrc={barIconUrl}
              onInvoke={handleAppMenuInvoke}
              onClosed={restoreEditorFocus}
            />
          ) : null}
        </div>
      )}

      {recovery.length > 0 ? (
        <div className="banner banner--recover" role="status" data-testid="recovery-banner">
          <span>{describeRecovery(recovery)}</span>
          <span className="banner__actions">
            <button
              type="button"
              data-testid="recovery-restore"
              title="按上次退出时的样子打开这些文档（未保存的修改原样回来）"
              onClick={recoverJournalEntries}
            >
              恢复
            </button>
            <button
              type="button"
              data-testid="recovery-discard"
              title="清掉退出前未保存的修改；磁盘上已保存的版本不受影响"
              onClick={discardJournalEntries}
            >
              丢弃
            </button>
          </span>
        </div>
      ) : null}

      {settingsWarning ? (
        <div className="banner banner--warn" role="status" data-testid="settings-warning">
          <span>{settingsWarning}</span>
          <button type="button" onClick={() => setSettingsWarning(null)}>
            知道了
          </button>
        </div>
      ) : null}

      {activeDoc?.stale && activeTab ? (
        <div className="banner banner--warn" role="status" data-testid="stale-banner">
          {activeDoc.stale === 'disk-missing' ? (
            <span>
              「{activeTab.name}」已不在磁盘上（被移动或删除）；保存时会改走「另存为」。
            </span>
          ) : activeDirty ? (
            <span>
              「{activeTab.name}」在磁盘上已被外部修改，而你有未保存编辑；保存会先确认再覆盖。
            </span>
          ) : (
            <>
              <span>「{activeTab.name}」在磁盘上已被外部修改，以哪个版本为准？</span>
              <span className="banner__actions">
                <button type="button" data-testid="stale-reload" onClick={() => void reloadActive()}>
                  重新载入
                </button>
                <button type="button" data-testid="stale-keep" onClick={keepActiveCurrent}>
                  保留当前
                </button>
              </span>
            </>
          )}
        </div>
      ) : null}

      {/* R4-20（2026-12-25 锋哥 mac 真机）：mac Tauri 下 `.app__bar` 不渲染（R4-18 撤回），
          而 WKWebView 不吃 `-webkit-app-region: drag` → 窗口无拖动区；给标签条空区挂 Tauri 的
          `data-tauri-drag-region`（只命中元素本身：标签/按钮是子元素不受影响），mac Tauri 可拖窗。 */}
      <div
        className={tauriShell && macShell ? 'tabs tabs--mac-tauri' : 'tabs'}
        role="tablist"
        aria-label="打开的文档"
        data-tauri-drag-region={tauriShell && macShell ? '' : undefined}
      >
        {/* R4-16（P3′ 定稿）：应用菜单入口从标签条挪到工具栏最右「⋯」kebab（见下方 .app__commandbar）；
            标签条只放 tabs；mac 走系统菜单栏不渲染（同 macShell 门控）。 */}
        {leftTabs.map((tab) => {
          const active = tab.id === leftActiveId
          const tabEditing = tabEdit?.id === tab.id
          return (
            <div
              key={tab.id}
              className={active ? 'tab tab--active' : 'tab'}
              role="tab"
              aria-selected={active}
              onContextMenu={(event) => {
                event.preventDefault()
                openTabMenu(tab.id, event.clientX, event.clientY)
              }}
            >
              {tabEditing ? (
                <input
                  ref={tabRenameInputRef}
                  className="tab__label tab__rename"
                  data-testid="tab-rename-input"
                  type="text"
                  value={tabEdit?.value ?? ''}
                  readOnly={tabEdit?.busy === true}
                  aria-busy={tabEdit?.busy ? 'true' : undefined}
                  aria-label="文件名"
                  aria-invalid={tabEdit?.error !== null ? 'true' : undefined}
                  title={tabEdit?.error ?? '输入新文件名：回车或失焦提交，Esc 取消'}
                  onChange={(event) => updateTabEditValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      if (tabEdit !== null && !tabEdit.busy) void commitTabRename(tab.id)
                      return
                    }
                    if (event.key === 'Escape') {
                      event.preventDefault()
                      cancelTabRename()
                    }
                  }}
                  onBlur={() => {
                    if (tabEdit !== null && !tabEdit.busy) void commitTabRename(tab.id)
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="tab__label"
                  title={tab.pathHint ?? tab.name}
                  // M1-145：mousedown 先于浏览器的焦点转移，此刻读到的还是「切走前」的
                  // 焦点归属，正好是这套判据要的那个瞬间。键盘激活（Enter/空格）不触发
                  // mousedown——标签栏的键盘导航因此不会被抢焦点（裁定原话：只在切走前
                  // 焦点本来就在编辑器内时才交回）。
                  onMouseDown={() => {
                    tabRefocusRef.current = editorRef.current?.hasFocus() ? tab.id : null
                  }}
                  // M1-145 加固（Core 双轴评审发现的 stale pending，Chief 裁定本票解决）：
                  // mousedown 写了 pending、但 click 没发生（按住拖出按钮再释放）时，这个 id
                  // 会留在 ref 里；此后任何恰好让同一标签变成 activeId 的路径（× 关掉活动
                  // 标签、邻居轮到它、侧栏打开同一文件）都会触发 effect 交回焦点——那是本票
                  // 明确记过边界的路径。指针离开按钮即视为这次点击放弃：清 pending，失败方向
                  // 只是「漏交回一次」，不会去抢别人的焦点（比留着更安全）。
                  onMouseLeave={() => {
                    tabRefocusRef.current = null
                  }}
                  // M1-145：点「当前活动标签」这一下必须单独收尾——activeId 不变，上面那条
                  // [activeId] effect 根本不会跑；若此处不管，mousedown 写下的 pending 会
                  // 残留，而焦点已经被这个按钮拿走、选区当场消失。更糟的是下一拍点别的
                  // 标签时 mousedown 读到的 hasFocus() 已是 false → pending 记 null → 交回
                  // 失效（症状：高亮没了，之后几轮切换都不复原，得再点一次正文才回来）。
                  // 所以这里就地清掉 pending 并把焦点交回编辑器：不清 pending、不丢焦点，
                  // 也不 dispatch（对当前标签 activate 本就是个空操作，别让 effect 变多余）。
                  onClick={() => {
                    if (tabRefocusRef.current === tab.id && tab.id === activeId) {
                      tabRefocusRef.current = null
                      editorRef.current?.focus()
                      return
                    }
                    dispatch({ type: 'activate', id: tab.id })
                  }}
                  // R7-1 2.0.8：双击标签名 → 就地重命名；标签聚焦时 F2 也可（A+B 方案）。
                  onDoubleClick={(event) => {
                    event.preventDefault()
                    beginTabRename(tab.id)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'F2') {
                      event.preventDefault()
                      beginTabRename(tab.id)
                    }
                  }}
                >
                  <span className="tab__name">{tab.name}</span>
                  {isDirtyOf(store.docs, tab.id) ? (
                    <span className="tab__dirty" aria-label="未保存">
                      ●
                    </span>
                  ) : null}
                  {store.docs[tab.id]?.stale === 'disk-missing' ? (
                    <span
                      className="tab__stale"
                      aria-label="文件已不在磁盘上"
                      title="文件已不在磁盘上：保存会走另存为"
                    >
                      ⚠
                    </span>
                  ) : null}
                </button>
              )}
              <button
                type="button"
                className="tab__close"
                aria-label={`关闭 ${tab.name}`}
                onClick={() => closeTabById(tab.id)}
              >
                ×
              </button>
            </div>
          )
        })}
        <button type="button" className="tabs__new" title="新建标签" onClick={newTab}>
          +
        </button>
      </div>

      <main
        className="app__main"
        onDragOver={(event) => {
          event.preventDefault()
          event.dataTransfer.dropEffect = 'copy'
        }}
        onDrop={(event) => void handleDrop(event)}
      >
        {settings.sidebar.collapsed ? null : (
          <aside
            ref={sidebarRef}
            className="app__sidebar"
            aria-label="大纲与文件"
            style={{ width: sidebarWidth }}
          >
            <div
              className="app__resizer"
              role="separator"
              aria-orientation="vertical"
              aria-label="调整侧栏宽度"
              aria-valuemin={MIN_SIDEBAR_WIDTH}
              aria-valuemax={MAX_SIDEBAR_WIDTH}
              aria-valuenow={sidebarWidth}
              tabIndex={0}
              data-testid="sidebar-resizer"
              onPointerDown={beginSidebarResize}
              onPointerMove={moveSidebarResize}
              onPointerUp={endSidebarResize}
              onPointerCancel={endSidebarResize}
              onKeyDown={resizeSidebarByKeyboard}
            />
            <OutlinePanel
              hasDocument={Boolean(activeId)}
              view={outline}
              currentKey={currentKey}
              onSelect={selectOutlineEntry}
              onCollapseSidebar={toggleSidebar}
            />
            <div className="app__files">
              <div className="app__sidebar-head">
                <span className="app__sidebar-title">文件</span>
                <span className="app__sidebar-root" title={workspace?.root}>
                  {/* 扫描期这一格也说「读取中」：否则首次打开时头写「未打开文件夹」、
                      身体写「读取中…」，同一块自己跟自己打架。 */}
                  {workspaceScanning
                    ? '读取中…'
                    : workspace
                      ? baseNameOf(workspace.root)
                      : '未打开文件夹'}
                </span>
                {/* M1-195 主入口（Designer 稿 §2）：侧栏「文件」头里的图标钮，第二入口
                    是树的右键菜单末项（`tree-menu-refresh`）。两处调同一个 `refreshTree`，
                    共用同一处单飞闸；头部这一颗自带展开态，摘掉不影响菜单那一条。
                    #W27 D1：钮触发的这次刷新不搬树内焦点（`source='sidebar'`），收尾把
                    焦点交回钮；树内触发的才保 roving 焦点。
                    与 `files-new` 同一个 `available` 谓词：不可变更时整组不渲染。 */}
                {services.workspace.available && workspace !== null ? (
                  <button
                    ref={refreshButtonRef}
                    type="button"
                    className="app__sidebar-refresh"
                    data-testid="files-refresh"
                    aria-label="刷新文件树"
                    title="刷新文件树"
                    aria-busy={treeRefreshing ? 'true' : undefined}
                    disabled={treeMutating || treeEdit !== null || treeRefreshing}
                    onClick={() => void refreshTree('sidebar')}
                  >
                    {/* 在飞换同盒转圈（稿 §5）：盒不变、不跳位；可访问名不动，
                        只加 `aria-busy`——名字漂移会让读屏反复重念。 */}
                    {treeRefreshing ? (
                      <span className="app__spinner" aria-hidden="true" />
                    ) : (
                      <svg
                        viewBox="0 0 16 16"
                        width="16"
                        height="16"
                        strokeWidth="1.6"
                        stroke="currentColor"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        focusable="false"
                      >
                        {/* 自研几何（稿 §4）：圆环中心 (8,8) r4.4、缺口 90° 在右上，
                            箭头 chevron 顶点落在弧端、指向正上。不抄第三方图标路径。 */}
                        <path d="M8 3.6A4.4 4.4 0 1 0 12.4 8" />
                        <path d="M11.3 9.2L12.4 8L13.5 9.2" />
                      </svg>
                    )}
                  </button>
                ) : null}
                {/* M1-190 §1：头改 42px 单行「文件＋基名＋新建钮」。新建钮与右键菜单判
                    同一个 `available` 谓词（§5），工作区不可变时整组不渲染——不是 disabled。 */}
                {services.workspace.available && workspace !== null ? (
                  <button
                    type="button"
                    className="app__sidebar-new"
                    data-testid="files-new"
                    aria-label="新建文件或文件夹"
                    title="新建文件或文件夹"
                    aria-haspopup="menu"
                    disabled={treeMutating || treeEdit !== null}
                    onClick={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect()
                      openTreeContextMenu(null, rect.left, rect.bottom + 4)
                    }}
                  >
                    <svg
                      viewBox="0 0 16 16"
                      width="16"
                      height="16"
                      strokeWidth="1.6"
                      stroke="currentColor"
                      fill="none"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M8 3.5 V12.5 M3.5 8 H12.5" />
                    </svg>
                  </button>
                ) : null}
              </div>
              {/* M1-194：树被截断时常驻在树上方——不是 toast，随扫描结果重放，
                  rescan／切标签／重开工作区之后只要结果仍触顶就还在。 */}
              <TreeTruncationNotice truncation={treeTruncation} />
              {/* M1-169 U2：三种形状必须可分——加载中是「动的」（转圈 + 「读取中…」），
                  空文件夹与未开文件夹是「静的」（各自一句，不共用同一个省略号）。
                  加载态优先级最高：`choose()` 之后旧工作区还挂着、`scan()` 在途，
                  这段就是那段时间的唯一反馈。 */}
              {workspaceScanning ? (
                <p className="app__hint app__hint--busy" data-testid="files-loading" role="status">
                  <span className="app__spinner" aria-hidden="true" />
                  读取中…
                </p>
              ) : workspace ? (
                workspace.entries.length > 0 ? (
                  <FileTree
                    entries={workspace.entries}
                    expanded={expanded}
                    activePath={activeTab?.pathHint ?? null}
                    focusPath={treeFocusPath}
                    focusSeq={treeFocusSeq}
                    edit={treeEdit}
                    onToggle={toggleDirectory}
                    onOpen={(entry) => void openWorkspaceFile(entry)}
                    onFocusRow={setTreeFocusPath}
                    onRequestFocus={requestTreeFocus}
                    onEditInput={(value) =>
                      setTreeEdit((previous) => (previous === null ? previous : { ...previous, value }))
                    }
                    onEditSubmit={submitTreeEdit}
                    onEditCancel={cancelTreeEdit}
                    onContextMenu={openTreeContextMenu}
                    onRenameRequest={(entry) => beginTreeEdit(entry.path, entry.name, entry.kind)}
                    onDeleteRequest={requestTreeDelete}
                  />
                ) : (
                  <p className="app__hint app__hint--idle" data-testid="files-empty">
                    这个文件夹里没有 Markdown 文件
                  </p>
                )
              ) : services.workspace.available ? (
                <div className="app__hint app__hint--idle" data-testid="files-no-folder">
                  <p className="app__hint-line">还没有打开文件夹。</p>
                  <button
                    type="button"
                    data-testid="files-open-folder"
                    className="app__empty-primary"
                    onClick={() => void chooseWorkspace()}
                  >
                    选择文件夹
                  </button>
                </div>
              ) : (
                <p className="app__hint app__hint--idle" data-testid="files-no-folder">
                  当前运行时不支持打开文件夹。
                </p>
              )}
            </div>
            {/* M1-215 P7（B12）：「最近」块，故意落在 `.app__files` **外面**——视觉基准
                取的是 `.app__files` 内首个树行，插进去会把基准换成这里的按钮。一条记录
                都没有时整块不进 DOM（不渲染空标题）；条数口径同空态那份「最近打开」。 */}
            {settings.recentFiles.length > 0 ? (
              <section className="app__recent" aria-label="最近打开">
                <div className="app__recent-title">最近</div>
                {settings.recentFiles.slice(0, RECENT_SHOWN_LIMIT).map((path) => {
                  const when = formatRelative(recentNowMs, recentMtimes[recentFileKey(path)])
                  return (
                    <button
                      key={path}
                      type="button"
                      className="app__recent-item"
                      data-testid="recent-file"
                      title={path}
                      onClick={() => openRecentFile(path)}
                    >
                      <span className="app__recent-name">{baseNameOf(path)}</span>
                      {/* 没有 mtime（读不到）就不显示时间，不留占位宽度。 */}
                      {when ? <span className="app__recent-when">{when}</span> : null}
                    </button>
                  )
                })}
              </section>
            ) : null}
            {/* M1-5 全局搜索面板：侧栏第三区块；关面板即移除 DOM（冻结契约）。
                侧栏折叠时随 aside 一起不在 DOM（再展开是全新面板，v1 取舍）。 */}
            {searchOpen && services.search ? (
              <GlobalSearchPanel
                run={services.search.run}
                root={workspace?.root ?? null}
                watchTick={watchTick}
                onJump={(match) => void jumpToSearchHit(match)}
                onClose={() => setSearchOpen(false)}
              />
            ) : null}
          </aside>
        )}
        <div
          className="app__body"
          style={
            splitRightId !== null
              ? splitWidths !== null
                ? { flex: '0 0 auto', width: `${splitWidths.left}px` }
                : { flexGrow: splitRatio, flexBasis: 0 }
              : undefined
          }
        >
          {/* M1-192 §4.3：侧栏收起后浮在正文左缘的叫回条。24px 热区吃满正文左内边距，
              芯片默认透明、悬停/键盘聚焦才显形；`aria-expanded="false"` 明说侧栏当前收起。 */}
          {settings.sidebar.collapsed ? (
            <button
              ref={revealRef}
              type="button"
              className="app__sidebar-reveal"
              data-testid="sidebar-reveal"
              aria-label={showSidebarLabel()}
              title={showSidebarLabel()}
              aria-expanded="false"
              onClick={toggleSidebar}
            >
              <span className="app__sidebar-reveal-chip" aria-hidden="true">
                <svg
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  strokeWidth="1.5"
                  stroke="currentColor"
                  fill="none"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M6.5 4.5 L10 8 L6.5 11.5" />
                </svg>
              </span>
            </button>
          ) : null}
          {leftActiveId ? (
            <MarkdownEditor
              ref={editorRef}
              docKey={leftActiveId}
              theme={appTheme}
              value={(leftActiveId ? store.docs[leftActiveId]?.text : undefined) ?? ''}
              onChange={handleChange}
              docPath={leftActiveId ? (tabOf(store.tabs, leftActiveId)?.pathHint ?? null) : null}
              resolveAsset={(src, docPath) => services.rendererHost.toAssetUrl(src, docPath)}
              openLink={openLink}
              openImage={openImage}
              onPasteImage={pasteImage}
              onPasteImageFromClipboard={pasteImageFromClipboard}
              onDropFiles={dropFilesFromEditor}
              focusMode={settings.editor.focusMode}
              typewriterMode={settings.editor.typewriterMode}
              // M1-261：真值只有设置一处，编辑器只消费（不传＝开，与设置默认值同口径）
              activeLineHighlight={settings.editor.activeLineHighlight}
              mode={sourceMode ? 'source' : 'hybrid'}
              // M1-125：在途块读口的取数把手（只在 ?e2e=1 挂；产品路径不传）
              testHooks={
                isE2E()
                  ? (hooks) => {
                      pendingBlocksOfRef.current = hooks.pendingBlocksOf
                    }
                  : undefined
              }
              contextMenuHost={menuHost ?? undefined}
              onCursorChange={handleCursorChange}
              onFindSnapshot={handleFindSnapshot}
            />
          ) : null}
          {/* M1-169 U1：两处空态共用一块。无标签时占满正文区；空白文档时浮在编辑器上
              （见 EmptyState 注释：启动本来就带一篇空的「未命名.md」，此时编辑器在、正文是空的）。 */}
          {activeId === null ? (
            <EmptyState
              mode="no-tabs"
              canOpenFolder={services.workspace.available}
              recent={settings.recentFiles}
              onNew={newTab}
              onOpenFile={() => void openFile()}
              onOpenFolder={() => void chooseWorkspace()}
              onOpenRecent={openRecentFile}
            />
          ) : blankDocument ? (
            <EmptyState
              mode="blank-doc"
              canOpenFolder={services.workspace.available}
              recent={settings.recentFiles}
              onNew={newTab}
              onOpenFile={() => void openFile()}
              onOpenFolder={() => void chooseWorkspace()}
              onOpenRecent={openRecentFile}
            />
          ) : null}
          {/* M1-3 查找/替换面板：浮层，只在打开期间占 div；无激活标签不渲染
              （标签全关时快照可能残留 open，不能让面板浮在空态上）。 */}
          {activeId ? <FindPanel snapshot={findSnap} getView={getEditorView} /> : null}
        </div>
        {/* R7-6 2.1.1 双栏宽度：中间分隔条（可拖；双击/Home 回 50/50；方向键微调）。 */}
        {splitRightId !== null && splitRightTab ? (
          <div
            className="app__split-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="调整双栏宽度"
            aria-valuemin={25}
            aria-valuemax={75}
            aria-valuenow={Math.round(splitRatio * 100)}
            tabIndex={0}
            data-testid="split-resizer"
            title="拖动调整左右宽度（双击恢复平分）"
            onPointerDown={beginSplitResize}
            onPointerMove={moveSplitResize}
            onPointerUp={endSplitResize}
            onPointerCancel={endSplitResize}
            onDoubleClick={() => {
              setSplitRatio(0.5)
              try {
                localStorage.setItem('hehymd:split-ratio', '0.5')
              } catch {
                // ignore
              }
            }}
            onKeyDown={resizeSplitByKeyboard}
          />
        ) : null}
        {/* R7-6 2.1.0 双栏对比（第一版）：右栏＝第二个编辑器 + 自己的标签头（可关闭/切换右栏文档）。
            左栏标签条不再显示 splitRightId；右栏标签在右栏头部自己显示。
            2.1.1：左右按「侧栏之外剩余宽度」比例平分（默认 50/50），中间分隔条可拖。 */}
        {splitRightId !== null && splitRightTab ? (
          <section
            className="app__split"
            aria-label="双栏对比（右栏）"
            style={
              splitWidths !== null
                ? { flex: `0 0 ${splitWidths.right}px`, width: `${splitWidths.right}px` }
                : { flexGrow: 1 - splitRatio, flexBasis: 0 }
            }
          >
            <div className="app__split-head">
              {/* R7-6 双栏：右栏自己的文档选择器（右栏可切到任意已开标签；切到左栏当前标签时两栏互换）。 */}
              <select
                className="app__split-title"
                data-testid="split-doc-select"
                aria-label="右栏文档"
                title={splitRightTab.pathHint ?? splitRightTab.name}
                value={splitRightId}
                onChange={(event) => {
                  const next = event.currentTarget.value
                  if (next === splitRightId) return
                  if (next === leftActiveId) {
                    dispatch({ type: 'activate', id: splitRightId })
                  }
                  setSplitRightId(next)
                }}
              >
                {store.tabs.tabs.map((tab) => (
                  <option key={tab.id} value={tab.id}>
                    {tab.name}
                  </option>
                ))}
              </select>
              <label className="app__split-sync" title="左右两栏按比例同步滚动">
                <input
                  type="checkbox"
                  data-testid="split-sync-scroll"
                  checked={splitSyncScroll}
                  onChange={(event) => setSplitSyncScroll(event.currentTarget.checked)}
                />
                <span>同步滚动</span>
              </label>
              <button
                type="button"
                className="app__split-close"
                data-testid="split-close"
                title="关闭右栏（退出双栏）"
                aria-label="关闭右栏（退出双栏）"
                onClick={() => setSplitRightId(null)}
              >
                ×
              </button>
            </div>
            <div className="app__split-body">
              {splitRightId ? (
                <MarkdownEditor
                  ref={splitEditorRef}
                  docKey={splitRightId}
                  theme={appTheme}
                  value={splitRightDoc?.text ?? ''}
                  onChange={handleChange}
                  docPath={splitRightTab.pathHint ?? null}
                  resolveAsset={(src, docPath) => services.rendererHost.toAssetUrl(src, docPath)}
                  openLink={openLink}
                  openImage={openImage}
                  onPasteImage={pasteImage}
                  onPasteImageFromClipboard={pasteImageFromClipboard}
                  onDropFiles={dropFilesFromEditor}
                  focusMode={settings.editor.focusMode}
                  typewriterMode={settings.editor.typewriterMode}
                  activeLineHighlight={settings.editor.activeLineHighlight}
                  mode={sourceMode ? 'source' : 'hybrid'}
                  contextMenuHost={menuHost ?? undefined}
                />
              ) : null}
            </div>
          </section>
        ) : null}
      </main>

      {/* M1-51 三层第 3 行：状态栏（--shell-status-bar-height，窗口底部通栏，不铺
          Mica——Chief 硬要求⑤）。.app__meta 整体迁入：搬家不是复制，原顶栏渲染点
          已删（硬要求④），testid 与文案零删减。aria-live 覆盖四项状态播报（Chief
          附加⑦）；retry-save 是原生 button、键盘可聚焦。类名保留 .app__meta：
          m0-acceptance / save-as / save-failure 等钉引用它。 */}
      <footer className="app__statusbar" aria-live="polite">
        <span className="app__meta">
          {/* M1-273：首段（运行时·状态）是全行唯一可省的一截——长状态字在窄窗里靠省略号
              收；字数与「重试保存」钮不省（字数要读得出、重试是按钮必须可点）。 */}
          <span className="app__status-text">
            {services.runtime === 'browser'
              ? '浏览器预览'
              : PRODUCT_DISPLAY_NAME}{' '}
            · {status}
          </span>
          {/* M1-238：字数常驻（口径见 editor/word-count.ts）。aria-live=off：这截每
              停顿一次就可能变一次，别跟着状态一起灌给读屏。 */}
          <span className="app__word-count" data-testid="word-count" aria-live="off">
            字数 {wordCount}
          </span>
          {autosaveState === 'saving' ? (
            <span className="app__autosave" data-testid="autosave-saving">
              自动保存中…
            </span>
          ) : null}
          {frontMatterWarn ? (
            <span
              className="app__frontmatter-warn"
              data-testid="frontmatter-warning"
              title={frontMatterWarn.detail}
            >
              {frontMatterWarn.label}
            </span>
          ) : null}
          {saveFailureEntries(saveFailures).length > 0 ? (
            <button
              type="button"
              className="app__retry"
              data-testid="retry-save"
              title={describeSaveFailures(saveFailures, failureNameOf)}
              onClick={retrySave}
            >
              {retrySaveLabel(saveFailures, failureNameOf)}
            </button>
          ) : null}
        </span>
        {/* M1-273 第二段：状态栏右下角右侧区（指南入口 ＋ 条件渲染的浮层）。浮层挂在
            这个 relative 盒子里向上弹，不占布局、不进 .app__meta（那是状态文字的家）。 */}
        <div className="app__status-right">
          <button
            type="button"
            className="app__guide-entry"
            data-testid="guide-entry"
            ref={guideEntryRef}
            aria-haspopup="dialog"
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen((open) => !open)}
          >
            效率指南
          </button>
          {guideOpen ? <EfficiencyGuide onClose={closeGuide} entryRef={guideEntryRef} /> : null}
        </div>
      </footer>

      {contextMenu ? (
        <ContextMenu
          items={contextMenu.items}
          x={contextMenu.x}
          y={contextMenu.y}
          onPick={(id) => contextMenu.resolve(id)}
          onClose={() => contextMenu.resolve(null)}
        />
      ) : null}

      {settingsPanelOpen ? (
        <div
          className="settings"
          role="dialog"
          aria-label="设置"
          data-testid="settings-panel"
          {...{ [CELL_EDIT_SOFT_KEEP_ATTR]: '1' }}
        >
          <div className="settings__head">
            <span className="settings__title">设置</span>
            <button
              type="button"
              className="settings__close"
              aria-label="关闭设置"
              onClick={() => setSettingsPanelOpen(false)}
            >
              ×
            </button>
          </div>

          <section className="settings__group">
            <h2 className="settings__label">主题</h2>
            <div className="settings__row">
              {(['light', 'dark', 'system'] as readonly ThemeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`theme-${mode}`}
                  aria-pressed={settings.theme === mode}
                  className={
                    settings.theme === mode
                      ? 'settings__choice settings__choice--on'
                      : 'settings__choice'
                  }
                  onClick={() => settingsStore.update({ theme: mode })}
                >
                  {mode === 'light' ? '浅色' : mode === 'dark' ? '深色' : '跟随系统'}
                </button>
              ))}
            </div>
          </section>

          {/* R7-6 2.1.0 护眼模式：暖纸配色开关（导出 HTML/PDF 仍按亮/暗，不受影响）。 */}
          <section className="settings__group">
            <label className="settings__row settings__row--check">
              <input
                type="checkbox"
                data-testid="eye-care-toggle"
                checked={settings.eyeCare}
                onChange={(event) => settingsStore.update({ eyeCare: event.currentTarget.checked })}
              />
              <span>护眼模式（暖纸配色）</span>
            </label>
          </section>

          {/* M1-251 外观（形状轴）：两套皮的显示名是用户可见面，**不出现品牌名**，
              也不出现内部 id（settings / outlook 只在 data-style 与设置文件里）。
              观感沿用上面主题那组（settings__choice ＋ aria-pressed），不新造控件；
              选项名下面一行小字说明两套各自长什么样（锋哥 2026-11-30 要的：新用户看不懂
              「设置风／邮件风」，改叫「平铺风／卡片风」并各配一句）。 */}
          <section className="settings__group">
            <h2 className="settings__label">外观</h2>
            <div className="settings__row">
              {(['settings', 'outlook', 'mac'] as readonly ShellStyle[]).map((style) => (
                <button
                  key={style}
                  type="button"
                  data-testid={`style-${style}`}
                  aria-pressed={resolveShellStyle(settings.style) === style}
                  className={
                    resolveShellStyle(settings.style) === style
                      ? 'settings__choice settings__choice--stack settings__choice--on'
                      : 'settings__choice settings__choice--stack'
                  }
                  onClick={() => settingsStore.update({ style })}
                >
                  <span>
                    {style === 'settings' ? '平铺风' : style === 'outlook' ? '卡片风' : 'mac 风格'}
                  </span>
                  <span className="settings__choice-hint">
                    {style === 'settings'
                      ? '细线分区，内容铺满窗口'
                      : style === 'outlook'
                        ? '内容装进卡片，带圆角与阴影'
                        : '浅灰侧栏 + 白色内容面，细边与小圆角（macOS 观感）'}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="settings__group">
            <label className="settings__row settings__row--check">
              <input
                type="checkbox"
                data-testid="autosave-toggle"
                checked={settings.autosave.enabled}
                onChange={(event) =>
                  settingsStore.update({ autosave: { enabled: event.currentTarget.checked } })
                }
              />
              <span>自动保存（有路径的文件，停顿后写盘）</span>
            </label>
            <label className="settings__row">
              <span>间隔</span>
              <input
                type="number"
                data-testid="autosave-interval"
                value={settings.autosave.intervalMs / 1000}
                min={MIN_AUTOSAVE_INTERVAL_MS / 1000}
                max={MAX_AUTOSAVE_INTERVAL_MS / 1000}
                step={0.5}
                disabled={!settings.autosave.enabled}
                onChange={(event) =>
                  settingsStore.update({
                    autosave: { intervalMs: clampAutosaveInterval(Number(event.currentTarget.value) * 1000) },
                  })
                }
              />
              <span className="settings__unit">秒</span>
            </label>
          </section>

          <section className="settings__group">
            <label className="settings__row">
              <span>正文字号</span>
              <input
                type="number"
                data-testid="font-size"
                value={settings.editor.fontSize}
                min={MIN_EDITOR_FONT_SIZE}
                max={MAX_EDITOR_FONT_SIZE}
                step={1}
                onChange={(event) =>
                  settingsStore.update({
                    editor: { fontSize: clampEditorFontSize(Number(event.currentTarget.value)) },
                  })
                }
              />
              <span className="settings__unit">px</span>
            </label>
            {/* M1-261：光标行淡底色开关。默认开（出厂值在 host 的设置表里）；关掉只是把
                装饰卸载，token 值一个不动。与专注/打字机不同——本票的开关放在设置面板，
                不进「视图」下拉与原生菜单（票面范围只点了设置面板入口）。 */}
            <label className="settings__row settings__row--check">
              <input
                type="checkbox"
                data-testid="active-line-highlight-toggle"
                checked={settings.editor.activeLineHighlight}
                onChange={(event) =>
                  settingsStore.update({
                    editor: { activeLineHighlight: event.currentTarget.checked },
                  })
                }
              />
              <span>光标所在行显示淡底色</span>
            </label>
            {/* R7-6 2.1.1 字体：下拉（预设 + 自定义…），替换 2.1.0 的 datalist（WebView2 只显示当前项）。
                选中文字后改「正文字体」= 只对选区生效（行内 span）；无选区 = 整篇正文字体。
                代码字体始终整篇（代码块）。 */}
            <label className="settings__row">
              <span>正文字体</span>
              <select
                data-testid="font-family"
                value={
                  bodyFontCustom
                    ? CUSTOM_FONT_OPTION
                    : fontSelectValue(settings.editor.fontFamily, BODY_FONT_PRESETS)
                }
                onChange={(event) => {
                  const next = event.currentTarget.value
                  if (next === CUSTOM_FONT_OPTION) {
                    setBodyFontCustom(true)
                    setBodyFontDraft(settings.editor.fontFamily)
                    return
                  }
                  setBodyFontCustom(false)
                  applyFontChange('fontFamily', next)
                }}
              >
                {BODY_FONT_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
                <option value={CUSTOM_FONT_OPTION}>自定义…</option>
              </select>
            </label>
            {bodyFontCustom ||
            fontSelectValue(settings.editor.fontFamily, BODY_FONT_PRESETS) === CUSTOM_FONT_OPTION ? (
              <label className="settings__row">
                <span>自定义</span>
                <input
                  type="text"
                  data-testid="font-family-custom"
                  placeholder="输入字体名（如 思源宋体、Source Han Serif SC）"
                  value={bodyFontCustom ? bodyFontDraft : settings.editor.fontFamily}
                  onChange={(event) => {
                    const next = event.currentTarget.value
                    setBodyFontDraft(next)
                    applyFontChange('fontFamily', next)
                  }}
                />
              </label>
            ) : null}
            <label className="settings__row">
              <span>代码字体</span>
              <select
                data-testid="code-font-family"
                value={
                  codeFontCustom
                    ? CUSTOM_FONT_OPTION
                    : fontSelectValue(settings.editor.codeFontFamily, CODE_FONT_PRESETS)
                }
                onChange={(event) => {
                  const next = event.currentTarget.value
                  if (next === CUSTOM_FONT_OPTION) {
                    setCodeFontCustom(true)
                    setCodeFontDraft(settings.editor.codeFontFamily)
                    return
                  }
                  setCodeFontCustom(false)
                  applyFontChange('codeFontFamily', next)
                }}
              >
                {CODE_FONT_PRESETS.map((preset) => (
                  <option key={preset.value} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
                <option value={CUSTOM_FONT_OPTION}>自定义…</option>
              </select>
            </label>
            {codeFontCustom ||
            fontSelectValue(settings.editor.codeFontFamily, CODE_FONT_PRESETS) === CUSTOM_FONT_OPTION ? (
              <label className="settings__row">
                <span>自定义</span>
                <input
                  type="text"
                  data-testid="code-font-family-custom"
                  placeholder="输入代码字体名（如 思源黑体、JetBrains Mono）"
                  value={codeFontCustom ? codeFontDraft : settings.editor.codeFontFamily}
                  onChange={(event) => {
                    const next = event.currentTarget.value
                    setCodeFontDraft(next)
                    applyFontChange('codeFontFamily', next)
                  }}
                />
              </label>
            ) : null}
            <p className="settings__hint">
              正文字体：选中文字后修改只作用于选中文字（右键「格式 → 字体」亦可）；未选中时修改整篇生效。
            </p>
          </section>

          <section className="settings__group">
            <button
              type="button"
              className="settings__choice"
              data-testid="reset-settings-open"
              onClick={() => setResetSettingsOpen(true)}
            >
              恢复默认设置…
            </button>
          </section>

          {/* M1-270 自检组（spec §1 第 6 组）：插在「恢复默认设置」之后、版本行之前。
              面板无「点外关闭」行为（实测：关设置只有右上角 × 这一条路），所以 recv 腿
              要求的「运行中暂停点外关闭」天然成立；× 关掉面板＝卸载本组件，在跑的自检
              由 runner 的 finally 与组件 cleanup 一并注销，不留监听。 */}
          <SelfCheckPanel
            getHandle={() => editorRef.current}
            toggleMode={toggleSourceMode}
            isHybrid={() => !sourceModeRef.current}
            copyText={copySelfCheckReading}
          />

          <AppVersionRow />

          <p className="settings__foot">
            设置存储：
            {settingsRuntime.backend === 'userData'
              ? '用户数据目录（重启保留）'
              : settingsRuntime.backend === 'localStorage'
                ? '浏览器本地存储'
                : '内存（关闭即丢）'}
          </p>
        </div>
      ) : null}

      {/* M1-241 恢复出厂设置确认：浮在设置面板之上，关掉即移除 DOM */}
      <ResetSettingsDialog
        open={resetSettingsOpen}
        onCancel={cancelResetSettings}
        onConfirm={confirmResetSettings}
      />

      {/* M1-233 Ctrl+P 快速打开：浮层置于关窗确认之下（z-index 35），关掉即移除 DOM */}
      {quickOpenOpen ? (
        <QuickOpenPanel
          files={quickOpenFiles}
          recentFiles={settings.recentFiles}
          workspaceOpen={workspace !== null}
          truncated={workspace?.truncated ?? false}
          onOpen={openQuickOpenFile}
          onClose={closeQuickOpen}
        />
      ) : null}

      {/* M1-152 关窗确认：浮在最上层（`.close-confirm-scrim` z-index 40），空态返回 null */}
      <CloseConfirmDialog
        // 单标签弹窗开着时关窗那条让位（同时只能有一张 alertdialog，焦点不打两处）
        state={tabCloseTarget === null ? closeConfirm : IDLE_CLOSE_CONFIRM}
        onCancel={() => answerCloseChoice('cancel')}
        onDiscard={() => answerCloseChoice('discard')}
        onSaveAll={() => answerCloseChoice('save-all')}
      />
      {/* M1-168：单个脏标签关闭确认——同一个自绘组件，`scope="tab"` 只换主体文案。
          M1-190：同一张框还承接「脏文件改名／删除前先问」（ADR-0025 裁决⑥），
          靠 `intent` 换三个键的文案与主体句；取消要退回命名态，所以走 `cancelTabClose`。 */}
      <CloseConfirmDialog
        state={tabCloseConfirm}
        scope="tab"
        intent={tabClosePendingRef.current?.kind === 'rename' ? 'rename' : 'close'}
        tabName={tabCloseTarget?.name}
        onCancel={cancelTabClose}
        onDiscard={discardTabClose}
        onSaveAll={() => void runTabCloseSave()}
      />
      {/* M1-190：树右键菜单／`files-new` 的下拉（指针定位）。不可变更时 App 根本不挂它（§5） */}
      {treeMenu !== null ? (
        <TreeMenu
          target={treeMenu.target}
          x={treeMenu.x}
          y={treeMenu.y}
          trigger={treeMenu.trigger}
          busy={treeMutating || treeRefreshing}
          onClose={() => setTreeMenu(null)}
          onNewFile={(dir) => void createTreeFile(dir)}
          onNewFolder={(dir) => void createTreeFolder(dir)}
          onOpen={(path) => {
            const entry = menuEntry(path)
            setTreeMenu(null)
            if (entry !== null) void openWorkspaceFile(entry)
          }}
          onRename={(path) => {
            const entry = menuEntry(path)
            setTreeMenu(null)
            if (entry !== null) beginTreeEdit(entry.path, entry.name, entry.kind)
          }}
          onDelete={(path) => {
            const entry = menuEntry(path)
            if (entry !== null) requestTreeDelete(entry)
            else setTreeMenu(null)
          }}
          onRefresh={() => {
            // #W27 D1／D3：树内触发＝保 roving 焦点（`'tree'`），锚点取**被右键的那一行**
            // 而不是 `treeFocusPath`——不然刷新后焦点跳到上次停靠的行，不是用户点的行。
            // 「新建」菜单（空白处／`files-new`）没有行，路径为 null，落回当前焦点行。
            const path = treeMenu.target.path
            setTreeMenu(null)
            void refreshTree('tree', path)
          }}
        />
      ) : null}
      {/* M1-190 §4：删除两段确认（trash｜hard 共用同一外观，`data-stage` 分两段）。
          两道框每次实弹，不做「本次会话不再提示」；取消为默认焦点。 */}
      {treeConfirm !== null ? (
        <TreeConfirm
          state={treeConfirm}
          onCancel={() => {
            setTreeConfirm(null)
            requestTreeFocus(treeConfirm.path)
          }}
          onAccept={runTreeConfirm}
        />
      ) : null}
      {/* M1-173：覆盖确认（两键，替换 M1-7 的原生 `window.confirm`）。
          待答请求在 `overwriteAskRef` 里，弹窗只是投影：`name === null` 时返回 null */}
      <OverwriteConfirmDialog
        name={overwriteAsk?.name ?? null}
        onCancel={() => settleOverwrite(false)}
        onContinue={() => settleOverwrite(true)}
      />
      {/* R7-6 2.1.1：右键「格式 → 字体 → 自定义…」输入框。 */}
      <FontPromptDialog
        open={fontPrompt !== null}
        onCancel={() => settleFontPrompt(null)}
        onConfirm={(family) => settleFontPrompt(family)}
      />
      {/* R4-16（P4）：Ctrl+Shift+P 命令面板（全端挂载；命令与 AppMenuBar 同源 createAppMenuModel；
          执行统一走 handleAppMenuInvoke；关闭还焦点编辑器）。 */}
      <CommandPalette
        open={paletteOpen}
        state={{
          focusMode: settings.editor.focusMode,
          typewriterMode: settings.editor.typewriterMode,
          sourceMode,
          fullscreen,
          recentFiles: settings.recentFiles,
          keymapPlatform: currentKeymapPlatform(),
        }}
        onInvoke={handleAppMenuInvoke}
        onClose={closePalette}
      />
    </div>
  )
}
