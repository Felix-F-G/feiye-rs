//! 工作区扫描的两个上限（R4-1b2；对齐旧 `packages/host/src/workspace-limits.ts`，M1-194）。
//!
//! 单源就在这里：`scan_workspace` 拿它当缺省，渲染层「树已截断」的提示也拿它说「少了什么」。
//! 纯常量、不碰 fs。

/// 一次扫描最多收这么多个 Markdown 文件条目；超了截断并置 `truncated`。
pub const WORKSPACE_SCAN_MAX_ENTRIES: usize = 5000;

/// 目录最多往下列这么多层；更深的不列（这一种**不置标志**，只能从树形状反推）。
pub const WORKSPACE_SCAN_MAX_DEPTH: usize = 12;
