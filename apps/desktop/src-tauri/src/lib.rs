//! 扉页（Feiye）Tauri 2 桌面壳（M0 骨架；M1 起接线窗口/命令/菜单/生命周期）。
//!
//! 构建门控（R0-4 / M0）：`tauri` 与 `tauri-build` 只对 Windows / macOS 目标启用。
//! - Windows 11 x64（主）与 macOS arm64（次）编译真壳；
//! - Linux（dsh Pod 无 webkit2gtk / pkg-config / GTK）只编占位分支，保证 workspace
//!   门禁 `cargo fmt/clippy/test` 在 Pod 与 ubuntu CI 上可跑；Linux 不是产品目标。
//!
//! 真壳尚未在 Windows/macOS runner 上编译验证 => 标记「待 Windows/macOS runner 验证」。

use serde::Serialize;

pub mod commands;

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

/// Tauri 2 真壳（仅 Windows/macOS 编译；Linux 占位分支不编 tauri）。
///
/// M1 探针（R1-3/R1-7 + R1-2/R1-9 前端桥）：注册 7 条最小 command（见 [`commands`]），其余 45 条 command 与 18 条
/// event 待 R1-9 按 `docs/architecture/ipc-contract.md` 接线。命令名/参数名与 `fye_ipc` 契约一致：
/// Tauri 2 默认把 Rust 形参 `snake_case` 映射为 JS `camelCase`（如 `expected_mtime_ms` → `expectedMtimeMs`）。
#[cfg(any(target_os = "windows", target_os = "macos"))]
mod tauri_shell {
    use fye_ipc::files::FilesSaveInput;
    use fye_ipc::types::{HostFileContent, HostInfo, HostSaveOutcome};

    /// `host_describe`（旧 `host:describe`）。
    #[tauri::command]
    fn host_describe() -> HostInfo {
        crate::commands::describe()
    }

    /// `host_files_open`（旧 `host:files:open`；M1 探针最小语义，见 [`crate::commands::files_open`]）。
    #[tauri::command]
    fn host_files_open(default_dir: Option<String>) -> Result<Option<HostFileContent>, String> {
        crate::commands::files_open(default_dir.as_deref())
    }

    /// `host_files_read`（旧 `host:files:read`）。
    #[tauri::command]
    fn host_files_read(path: String) -> Result<HostFileContent, String> {
        crate::commands::files_read(&path)
    }

    /// `host_files_initial`（旧 `host:files:initial`；M1 最小实现恒 `None`，argv/open-file 待 R1-5）。
    #[tauri::command]
    fn host_files_initial() -> Option<HostFileContent> {
        crate::commands::files_initial()
    }

    /// `host_files_set_dirty`（旧 `host:files:set-dirty`；单向无返回）。
    #[tauri::command]
    fn host_files_set_dirty(count: u32) {
        crate::commands::files_set_dirty(count);
    }

    /// `host_files_save`（旧 `host:files:save`；参数对象 `{ path?, suggestedName, text, expectedMtimeMs? }`）。
    #[tauri::command]
    fn host_files_save(
        path: Option<String>,
        suggested_name: String,
        text: String,
        expected_mtime_ms: Option<f64>,
    ) -> Result<HostSaveOutcome, String> {
        crate::commands::files_save(&FilesSaveInput {
            path,
            suggested_name,
            text,
            expected_mtime_ms,
        })
    }

    /// `host_settings_snapshot`（旧 `host:settings:snapshot`；M1 探针 R1-9 待验证同步注入方案）。
    #[tauri::command]
    fn host_settings_snapshot() -> Option<String> {
        crate::commands::settings_snapshot()
    }

    /// Tauri 2 真壳入口：注册最小 command 并运行事件循环（M1 起接菜单/窗口/生命周期）。
    pub fn run() {
        tauri::Builder::default()
            .invoke_handler(tauri::generate_handler![
                host_describe,
                host_files_open,
                host_files_read,
                host_files_save,
                host_files_initial,
                host_files_set_dirty,
                host_settings_snapshot,
            ])
            .run(tauri::generate_context!())
            .expect("error while running Feiye Tauri application");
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
