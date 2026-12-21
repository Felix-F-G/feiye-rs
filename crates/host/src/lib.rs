//! 扉页（Feiye）宿主 crate（占位骨架，M1/M4 实现）。
//!
//! 目标：承接旧仓 `packages/host` 与 `apps/desktop/src/main` 的宿主能力：
//! 文件读写（原子写/mtime/CRLF/长路径）、文件树与监听、设置与 journal、搜索索引、
//! 附件、资源协议、远程图代取等。

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
