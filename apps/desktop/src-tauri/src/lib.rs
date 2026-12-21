//! 扉页（Feiye）Tauri 2 桌面壳（M0 骨架；M1 起接线窗口/命令/菜单/生命周期）。
//!
//! 构建门控（R0-4 / M0）：`tauri` 与 `tauri-build` 只对 Windows / macOS 目标启用。
//! - Windows 11 x64（主）与 macOS arm64（次）编译真壳；
//! - Linux（dsh Pod 无 webkit2gtk / pkg-config / GTK）只编占位分支，保证 workspace
//!   门禁 `cargo fmt/clippy/test` 在 Pod 与 ubuntu CI 上可跑；Linux 不是产品目标。
//!
//! 真壳尚未在 Windows/macOS runner 上编译验证 => 标记「待 Windows/macOS runner 验证」。

use serde::Serialize;

pub use fye_ipc::{COMMANDS, EVENTS};

/// 应用发布产物的占位标识（不动标识，见 AGENTS.md）。
pub const APP_ID: &str = "com.hehymd.app";
/// 产品显示名（中文面）。
pub const PRODUCT_NAME_DISPLAY: &str = "扉页";
/// 产品 ASCII 面。
pub const PRODUCT_NAME_ASCII: &str = "Feiye";
/// 当前版本（与 `Cargo.toml` / `tauri.conf.json` 一致；三处一致由门禁核对）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// 启动描述：占位分支与真壳分支共用的最小自检数据。
#[derive(Debug, Clone, Serialize)]
pub struct ShellDescriptor {
    pub app_id: &'static str,
    pub product_name: &'static str,
    pub version: &'static str,
    pub tauri: bool,
    pub command_count: usize,
    pub event_count: usize,
    /// 下游 crate 版本自检：M0 占位分支也把 host / md-core / export 的版本带出来，
    /// 确保 workspace 依赖边真的被编进来；M1 起由真壳命令消费。
    pub host_version: &'static str,
    pub md_core_version: &'static str,
    pub export_version: &'static str,
}

/// 当前构建是否编入 Tauri 真壳（Linux 占位分支为 false）。
pub const fn tauri_enabled() -> bool {
    cfg!(any(target_os = "windows", target_os = "macos"))
}

/// 启动描述（M0 自检用；M1 起由真壳 `host_describe` command 取代）。
pub fn descriptor() -> ShellDescriptor {
    ShellDescriptor {
        app_id: APP_ID,
        product_name: PRODUCT_NAME_DISPLAY,
        version: VERSION,
        tauri: tauri_enabled(),
        command_count: COMMANDS.len(),
        event_count: EVENTS.len(),
        host_version: fye_host::VERSION,
        md_core_version: fye_md_core::VERSION,
        export_version: fye_export::VERSION,
    }
}

/// Linux 占位分支：不启动窗口，只打印自检描述后正常退出（不是产品行为）。
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub fn run_placeholder() {
    let desc = descriptor();
    if let Ok(json) = serde_json::to_string(&desc) {
        println!("{json}");
    }
}

#[cfg(any(target_os = "windows", target_os = "macos"))]
mod tauri_shell {
    use super::descriptor;

    /// Tauri 2 真壳入口（M1 接线 `tauri::Builder`；M0 只保留最小 builder 以便 runner 验证编译）。
    pub fn run() {
        let _ = descriptor();
        tauri::Builder::default()
            // M1：注册 `fye_ipc::COMMANDS` 对应的 command、菜单/窗口/生命周期事件。
            .build(tauri::generate_context!())
            .expect("error while building Feiye Tauri application");
    }
}

/// 应用入口（真壳分支调用 Tauri；占位分支打印自检）。
pub fn run() {
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    tauri_shell::run();
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    run_placeholder();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn descriptor_has_identity_and_contracts() {
        let desc = descriptor();
        assert_eq!(desc.app_id, "com.hehymd.app");
        assert_eq!(desc.product_name, "扉页");
        assert_eq!(desc.command_count, 52, "旧 preload 的 52 条 command 映射");
        assert_eq!(desc.event_count, 18, "旧 preload 的 18 条事件订阅");
        assert_eq!(
            desc.tauri,
            cfg!(any(target_os = "windows", target_os = "macos"))
        );
        assert_eq!(desc.host_version, VERSION);
        assert_eq!(desc.md_core_version, VERSION);
        assert_eq!(desc.export_version, VERSION);
    }

    #[test]
    fn version_matches_workspace_version() {
        assert_eq!(VERSION, "2.0.0-alpha.0");
    }
}
