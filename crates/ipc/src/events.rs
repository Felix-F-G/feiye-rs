//! Tauri event 名常量（`host://<group>/<kebab>`，18 条）。
//!
//! 与旧 preload 的 `subscribe('host:<group>:<kebab>')` 逐条映射；分组名按旧通道中段
//! （如 `host:view:focus-mode-requested` → `host://view/focus-mode-requested`），
//! 不按 preload 挂载的对象名。完整 payload 映射见 `crates/ipc/README.md`。

pub mod files {
    //! 旧 `host:files:*` 事件。
    /// `host:files:open-requested`（payload：`HostFileContent`）。
    pub const OPEN_REQUESTED: &str = "host://files/open-requested";
    /// `host:files:open-dialog-requested`（payload：void）。
    pub const OPEN_DIALOG_REQUESTED: &str = "host://files/open-dialog-requested";
    /// `host:files:save-requested`（payload：void）。
    pub const SAVE_REQUESTED: &str = "host://files/save-requested";
    /// `host:files:save-as-requested`（payload：void）。
    pub const SAVE_AS_REQUESTED: &str = "host://files/save-as-requested";
    /// `host:files:export-requested`（payload：void）。
    pub const EXPORT_REQUESTED: &str = "host://files/export-requested";
    /// `host:files:export-pdf-requested`（payload：void）。
    pub const EXPORT_PDF_REQUESTED: &str = "host://files/export-pdf-requested";
    /// `host:files:close-discarded`（payload：void）。
    pub const CLOSE_DISCARDED: &str = "host://files/close-discarded";
}

pub mod search {
    //! 旧 `host:search:*` 事件。
    /// `host:search:open-requested`（payload：void）。
    pub const OPEN_REQUESTED: &str = "host://search/open-requested";
    /// `host:search:batch`（payload：`SearchEvent`，含 generation）。
    pub const BATCH: &str = "host://search/batch";
}

pub mod view {
    //! 旧 `host:view:*` 事件。
    /// `host:view:focus-mode-requested`（payload：void）。
    pub const FOCUS_MODE_REQUESTED: &str = "host://view/focus-mode-requested";
    /// `host:view:typewriter-mode-requested`（payload：void）。
    pub const TYPEWRITER_MODE_REQUESTED: &str = "host://view/typewriter-mode-requested";
}

pub mod watch {
    //! 旧 `host:watch:*` 事件。
    /// `host:watch:external-change`（payload：`HostWatchEvent`）。
    pub const EXTERNAL_CHANGE: &str = "host://watch/external-change";
    /// `host:watch:degraded`（payload：string 中文原因）。
    pub const DEGRADED: &str = "host://watch/degraded";
}

pub mod settings {
    //! 旧 `host:settings:changed`（payload：string 原文）。
    pub const CHANGED: &str = "host://settings/changed";
}

pub mod close {
    //! 旧 `host:close:prompt`（payload：`HostClosePromptEvent`）。
    pub const PROMPT: &str = "host://close/prompt";
}

pub mod appmenu {
    //! 旧 `host:appmenu:*` 事件。
    /// `host:appmenu:requested`（payload：`HostAppMenuInvokeRequest`）。
    pub const REQUESTED: &str = "host://appmenu/requested";
    /// `host:appmenu:recent-missing`（payload：`{ path }`，渲染层只解 path）。
    pub const RECENT_MISSING: &str = "host://appmenu/recent-missing";
}

pub mod window {
    //! 旧 `host:window:fullscreen-changed`（payload：`{ fullscreen: boolean }`）。
    pub const FULLSCREEN_CHANGED: &str = "host://window/fullscreen-changed";
}

/// 全量 event 清单（18 条，顺序与 `docs/architecture/ipc-contract.md` §3 一致）。
pub const EVENTS: &[&str] = &[
    files::OPEN_REQUESTED,
    files::OPEN_DIALOG_REQUESTED,
    files::SAVE_REQUESTED,
    files::SAVE_AS_REQUESTED,
    files::EXPORT_REQUESTED,
    files::EXPORT_PDF_REQUESTED,
    search::OPEN_REQUESTED,
    view::FOCUS_MODE_REQUESTED,
    view::TYPEWRITER_MODE_REQUESTED,
    files::CLOSE_DISCARDED,
    watch::EXTERNAL_CHANGE,
    watch::DEGRADED,
    settings::CHANGED,
    search::BATCH,
    close::PROMPT,
    appmenu::REQUESTED,
    appmenu::RECENT_MISSING,
    window::FULLSCREEN_CHANGED,
];

/// 是否为已登记的 event 名。
pub fn is_event(name: &str) -> bool {
    EVENTS.contains(&name)
}
