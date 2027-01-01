/**
 * @md-studio/editor-core —— 公开入口。
 *
 * 两条对外能力：`createPreviewExtension`（挂进现有 CM6 视图）与后续的 `EditorEngine`
 * （W0-4 只做 tracer，引擎接口见 DESIGN §1）。CodeMirror 细节不外泄。
 */
export { createPreviewExtension, previewDocStringSeed, setPreviewTheme } from './preview'
export type { PreviewOptions, RenderError, SetPreviewThemePayload } from './preview'

export { themeExtension } from './theme'

export {
  CODE_INDENT,
  adjacentCellTarget,
  codeBlockAt,
  dedentInCodeBlock,
  editingKeymap,
  indentInCodeBlock,
  splitTableCells,
  tableBlockAt,
  tableCellRows,
  tableNavigation,
} from './edit'
export type { TableRow, TextRange } from './edit'

export {
  DEFAULT_COMMANDS,
  applyFontFamily,
  commandByName,
  commandRegistry,
  continueMarkup,
  continueTaskList,
  exitEmptyListItem,
  insertCodeBlock,
  insertLink,
  listIndent,
  toggleHeading,
  toggleLineMarker,
  wrapMarkup,
} from './commands'
export type { CommandRegistry, EditorCommand, KeyOverrides } from './commands'

/** m1-295：键位两列单表的平台 seam（win 列／mac 列，装配期取一次）。 */
export { currentKeymapPlatform, resolveKey, setKeymapPlatform } from './keymap'
export type { KeyColumns, KeymapPlatform } from './keymap'

export { autoPairExtension, autoPairInput } from './input-rules'
export type { InputRuleResult } from './input-rules'

export { autocloseExtension, deleteBracketPair } from './autoclose'

export { shortcuts } from './shortcuts'
export type { ShortcutOptions } from './shortcuts'

export { tableBlankLine } from './table-blank-line'

/** W346 诊断读口：格内编辑会话是否活着（只读，渲染层诊断打点用）。 */
export { isCellEditActive } from './table-edit'

/** m1-267①：模式切换同笔预清的公开面（唯一清态通道，不开旁门 API）。 */
export { setTableEdit } from './table-edit'

/**
 * R3-14/R3-15：保存 / 切模式前把活动格内编辑面的未提交值写回 doc（保持编辑态与焦点；
 * 值未变/无编辑面不派发）。App 的 `saveById` 与 MarkdownEditor 的 reconfigure 前调用。
 */
export { flushActiveTableCellEdit } from './table-edit'

/**
 * #W758：菜单／原生 IPC 侧的行内命令路由出口。渲染层 `runEditorCommand` 先问本函数：
 * true ＝ 已就地改掉活跃格内编辑面（不要再走 CM6 命令）；false ＝ 无活跃编辑面或该命令
 * 不属行内层（走原路径，本函数不动 doc／焦点／textarea）。判定全在 `inline-format.ts`。
 */
export { applyFontFamilyForActiveCell, applyInlineFormatForActiveCell } from './table-edit'

/**
 * #W764：应用外框的「不算离开格子」标记名。渲染层把命令栏触发钮与它弹出的面板
 * 打上本属性（`dataset.cellEditKeep = '1'` 即可），格内编辑面就不会因点它而写回退态；
 * 标记外的点击/焦点转移照旧收尾（W594、M1-259 B④ 不变）。
 */
export { CELL_EDIT_KEEP_ATTR, CELL_EDIT_SOFT_KEEP_ATTR } from './table-edit'

/** #W382 拆卸链诊断计数（真机日志回传与出包门禁读口，名串在 table-edit.ts）。 */
export {
  TABLE_EDIT_DIAG_TEARDOWN_REFOCUS,
  TABLE_EDIT_DIAG_TEARDOWN_REMAT,
  tableEditDiagCounters,
} from './table-edit'

export { buildDecorations } from './decorations'
export type {
  BuildDecorationsInput,
  CodeHighlighter,
  DecorationSpec,
  EditorMode,
  MarkAttributes,
  SelectionRange,
} from './decorations'

export { blockIsActive, taskMarkerAt } from './decorations'
export type { TaskMarker } from './decorations'

export { toggleTaskBox } from './task'
export type { TaskToggle } from './task'

export {
  CODE_COPY_ACTION,
  CODE_LANG_ACTION,
  codeLangBadges,
  codeLangExtension,
  codeTextOf,
  infoEditForLanguage,
} from './code-lang'
export type { CodeLangBadge, CodeLangOptions, InfoEdit } from './code-lang'

export {
  CODE_LANGUAGES,
  TEXT_LANGUAGE_LABEL,
  clearLanguageCache,
  findLanguage,
  languageLabel,
  loadLanguage,
  normalizeInfoLang,
} from './languages'
export type { CodeLanguage } from './languages'

export {
  SYNTAX_HIGHLIGHTER,
  clearSyntaxCache,
  highlightText,
  onSyntaxUpdate,
  syntaxSpans,
} from './syntax'
export type { SyntaxSpan } from './syntax'

export { parseMarkdownTree, scanBlocks } from './scan'
export type { SyntaxTree } from './scan'

export { goToBlock } from './navigation'

export {
  // m1-296 遗留（#W660 定）：`FIND_KEYMAP` 是查找／替换两列键位的唯一真值源。
  // 之前只从 `find.ts` 导出、没进 index，`apps/desktop/**` 的效率指南只好抄字面量
  // （`efficiency-guide.ts:105-106`），两处会漂。这里开出去，Host 侧改引用即可。
  FIND_KEYMAP,
  closeFind,
  findExtension,
  findNext,
  findPrev,
  findSnapshot,
  openFind,
  replaceAll,
  replaceOne,
  setFindMode,
  setFindQuery,
} from './find'
export type { FindOptionsState, FindPanelMode, FindSnapshot } from './find'

export {
  buildContextMenu,
  CELL_MODE_DISABLED_COMMANDS,
  contextMenuExtension,
  domMenuHitOf,
  executeMenuItem,
  findMenuItem,
  isCellModeDisabledCommand,
  isMultiBlockSelection,
  resolveMenuTarget,
  resolveMenuTargetAt,
} from './context-menu'
export type {
  DomMenuHit,
  MenuBuiltin,
  MenuContext,
  MenuHit,
  MenuHost,
  MenuRuntime,
  MenuSeparatorSpec,
  MenuSpec,
  MenuItemSpec,
  MenuSubmenuSpec,
} from './context-menu'

export { WIDGET_API_VERSION, isUsableDescriptor } from './widget-api'
export type {
  WidgetContext,
  WidgetDescriptor,
  WidgetInstance,
  WidgetKind,
  WidgetRegistry,
} from './widget-api'
export type { WidgetEnv, WidgetSpec } from './widget-adapter'
export { MarkdownWidget, widgetFor } from './widget-adapter'

export { projectWidgetNode } from './projection'

export { adjustScrollForAnchor, stackTop } from './anchor'
export { requestMeasureKeepingAnchor } from './measure'
export type { BlockBox, ScrollAnchorInput, ScrollAnchorResult } from './anchor'

/**
 * M1-143 大文档标签切换滚动恢复（ADR-0021 路A 签名块，`318db0e` 定稿；
 * 载体＝同 ADR「Decision 1 修订·载体策略」终版——首笔 scrollIntoView effect
 * 同 tick 派发＋校验再派发，锚点路径零像素写）。语义分支 B（docLength 失配）
 * 长度比对只落 scroll-restore 一处，Host 据此走像素账本回退。
 */
export {
  applyScrollRestore,
  captureScrollRestore,
  SCROLL_RESTORE_EPSILON_PX,
  SCROLL_RESTORE_FRAME_CAP,
  SCROLL_RESTORE_SETTLE_FRAMES,
} from './scroll-restore'
export type {
  ScrollRestoreAnchor,
  ScrollRestoreCounters,
  ScrollRestoreHandle,
  ScrollRestoreMeasure,
  ScrollRestoreOptions,
  ScrollRestoreStopReason,
} from './scroll-restore'

export { focusMode, setFocusMode, FOCUS_FULL_MODE_MAX_LINES } from './focus-mode'

export { centeredScrollTop, setTypewriterMode, typewriterMode, typewriterModeOn } from './typewriter-mode'
export type { ScrollInput, TypewriterCounters, TypewriterOptions } from './typewriter-mode'

export { activeLineHighlight, setActiveLineHighlight } from './active-line-highlight'
export type { ActiveLineHighlightOptions } from './active-line-highlight'

/**
 * M1-103 e2e 只读构建计数器（导出面）：仅供 Host 测试桥在 `?e2e=1` 下挂载
 * `window.__mdstudioTest`，生产路径零引用零开销。签名与限制见模块头注释
 * （无批令牌／观测窗探针圈定／perBlock 索引＝块序号且窗内不得有 doc 变更）。
 */
export {
  enableDecorationBuildStats,
  getDecorationBuildStats,
  resetDecorationBuildStats,
} from './decoration-build-stats'
export type { DecorationBuildStats } from './decoration-build-stats'

/**
 * M1-103 dev-only 装载阶段计时（导出面）：QA v3 装置经测试桥在 `?e2e=1` 下
 * `enableBuildPhaseStats()`／`resetBuildPhaseStats()`／`getBuildPhaseStats()` 读写；
 * Host 侧另用 `phaseBegin`/`phaseEnd` 包 `EditorState.create`（`stateCreate` 段）、
 * `phaseViewBegin()` 在新 state 装入 view 后开「state 装入→首帧」跨段（两条装入腿都
 * 算：`new EditorView` 与 `view.setState`，产品真实腿＝后者）。生产路径零引用；
 * 记录点未开启时一次布尔判直通，零分配。字段口径见模块头注释。
 */
export {
  enableBuildPhaseStats,
  getBuildPhaseStats,
  phaseBegin,
  phaseEnd,
  phaseViewBegin,
  resetBuildPhaseStats,
} from './build-phase-stats'
export type {
  BuildPhaseStats,
  BuildPhaseEntry,
  BuildFrameEntry,
  PhaseName,
} from './build-phase-stats'

/**
 * M1-184 A8 粘贴保结构（text/html 腿）：turndown 本体在 markdown-core
 * `html-to-markdown` 子路径（本模块内动态 import，不进首屏 chunk），这里只出小接线。
 */
export {
  htmlPasteHandler,
  pasteHtml,
  preloadHtmlToMarkdown,
} from './paste-html'

/**
 * m1-288 粘贴为纯文本（Ctrl-Shift-V）：`plainTextPaste()` 挂进视图扩展，
 * `pastePlainText` 是命令表那条零改动的命令；`setPlainTextClipboardReader` 归
 * apps/desktop 接线（本包不 import Electron/Node，未接线时兜底腿不插不抛）。
 * 机制与两世界只落一次字的契约见 `paste-plain.ts` 文件头。
 */
export {
  insertPlainText,
  isPlainTextPastePending,
  pastePlainText,
  plainPasteHandler,
  plainTextPaste,
  setPlainTextClipboardReader,
} from './paste-plain'
export type { PlainTextClipboardReader } from './paste-plain'
