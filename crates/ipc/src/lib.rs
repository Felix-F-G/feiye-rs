//! 扉页（Feiye）IPC 契约 crate（M0 骨架；M1 接线）。
//!
//! 对应旧仓 `apps/desktop/src/preload/index.ts` 的 `window.host` 桥与
//! `apps/desktop/src/shared/api.ts` 类型；Rust 侧是 Tauri command / event 的唯一契约源。
//!
//! 命名口径（`docs/architecture/ipc-contract.md`）：
//! - command：`host_<group>_<action>`（snake_case），旧 `host:<group>:<action>` 逐条映射；
//!   顶层 `host_describe` / `host_open_external` 例外。
//! - event：`host://<group>/<kebab>`，旧 `host:<group>:<kebab>` 逐条映射（18 条）。
//! - 单向 `send`（12 条）落成无返回值 command，不另造 event。
//! - 类型：请求/响应结构体字段一律 camelCase（`#[serde(rename_all = "camelCase")]`）；
//!   判别联合用 internally-tagged enum（`#[serde(tag = "kind" ...)]`）。
//! - 同步 IPC 两条（`settings.snapshot` / `clipboard.readTextSync`）只保留 command 名，
//!   M0 不写同步实现；方案待 M1 探针（R1-9）验证。
//! - `attachment.pathForFile` / `shell.mica` 不是 IPC（拖放 / 启动握手），不设 command。

pub mod app;
pub mod assets;
pub mod attachment;
pub mod clipboard;
pub mod close;
pub mod commands;
pub mod diag;
pub mod events;
pub mod files;
pub mod journal;
pub mod menu;
pub mod outline;
pub mod remote_image;
pub mod search;
pub mod settings;
pub mod shell;
pub mod startup;
pub mod types;
pub mod watch;
pub mod workspace;

pub use commands::{COMMANDS, is_command};
pub use events::{EVENTS, is_event};
pub use types::HostInfo;

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// 产品显示名（中文面）。
pub const PRODUCT_NAME_DISPLAY: &str = "扉页";
/// 产品 ASCII 面。
pub const PRODUCT_NAME_ASCII: &str = "Feiye";
/// 不动标识（appId，见 AGENTS.md）。
pub const APP_ID: &str = "com.hehymd.app";

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_registry_is_unique_and_prefixed() {
        let mut seen = std::collections::BTreeSet::new();
        for name in COMMANDS {
            assert!(seen.insert(*name), "command 重名：{name}");
            assert!(
                name.starts_with("host_"),
                "command 必须以 host_ 开头：{name}"
            );
            assert!(
                name.chars().all(|c| c.is_ascii_lowercase() || c == '_'),
                "command 必须 snake_case：{name}"
            );
            assert!(is_command(name));
        }
        assert!(!is_command("host_does_not_exist"));
        assert_eq!(
            COMMANDS.len(),
            52,
            "旧 preload 的 52 条 command 映射（含 12 条单向）"
        );
    }

    #[test]
    fn event_registry_is_unique_and_uses_host_scheme() {
        let mut seen = std::collections::BTreeSet::new();
        for name in EVENTS {
            assert!(seen.insert(*name), "event 重名：{name}");
            assert!(
                name.starts_with("host://"),
                "event 必须以 host:// 开头：{name}"
            );
            assert!(is_event(name));
        }
        assert!(!is_event("host://does/not-exist"));
        assert_eq!(EVENTS.len(), 18, "旧 preload 的 18 条事件订阅");
    }

    #[test]
    fn one_way_commands_are_registered() {
        for name in commands::ONE_WAY {
            assert!(is_command(name), "单向 command 未登记：{name}");
        }
        assert_eq!(commands::ONE_WAY.len(), 12, "旧 preload 的 12 条单向 send");
    }
}
