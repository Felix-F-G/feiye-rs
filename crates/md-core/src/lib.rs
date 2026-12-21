//! 扉页（Feiye）Markdown 核心 crate（占位骨架，M2 实现）。
//!
//! 目标：承接旧仓 `packages/markdown-core` 的解析/AST/块模型/大纲/TOC/搜索索引/表格/脚注等纯函数能力。
//! 对齐基准：旧仓 1.12.2 行为（`docs/baseline/`）。

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
