//! 扉页（Feiye）IPC 契约 crate（占位骨架，M1 实现）。
//!
//! 目标：对应旧仓 `apps/desktop/src/preload/index.ts` 的 ~40 个通道与 `shared/api.ts` 类型，
//! 提供 Tauri command / event 的请求-响应类型与事件名常量。

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
