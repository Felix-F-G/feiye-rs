/**
 * 工作区扫描的两个上限（M1-194）。
 *
 * 单源就在这里：宿主的 `scanWorkspace` 拿它当缺省（见 `workspace-scan.ts` 的
 * `maxEntries`／`maxDepth`），渲染层「树已截断」的常驻提示也拿它说「少了什么」——
 * 文案里的数字不许两处各写一份，上限一改两边一起变。
 *
 * 纯常量、不碰 fs，所以渲染层可以从 `@md-studio/host`（浏览器安全入口）直接取。
 */

/** 一次扫描最多收这么多个 Markdown 文件条目；超了截断并置 `truncated`。 */
export const WORKSPACE_SCAN_MAX_ENTRIES = 5000

/** 目录最多往下列这么多层；更深的不列（这一种**不置标志**，只能从树形状反推）。 */
export const WORKSPACE_SCAN_MAX_DEPTH = 12
