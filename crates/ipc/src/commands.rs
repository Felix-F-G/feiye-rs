//! Tauri command 名常量（`host_<group>_<action>`，snake_case）。
//!
//! 与旧 preload 的 `host:<group>:<action>` 逐条映射；分组名沿用旧 preload 对象名，
//! contextMenu 组例外用 `menu`，顶层 `describe` / `open-external` 例外。
//! 完整映射表见 `crates/ipc/README.md`。

/// 顶层：`host:describe`。
pub const DESCRIBE: &str = "host_describe";
/// 顶层：`host:open-external`。
pub const OPEN_EXTERNAL: &str = "host_open_external";

pub mod files {
    //! 旧 `files.*` 分组（`host:files:*`）。
    pub const OPEN: &str = "host_files_open";
    pub const SAVE: &str = "host_files_save";
    pub const SAVE_HTML: &str = "host_files_save_html";
    pub const EXPORT_PDF: &str = "host_files_export_pdf";
    pub const READ: &str = "host_files_read";
    pub const INITIAL: &str = "host_files_initial";
    /// 旧 `host:files:set-dirty`（单向 send；无返回值 command）。
    pub const SET_DIRTY: &str = "host_files_set_dirty";
}

pub mod workspace {
    //! 旧 `workspace.*` 分组（`host:workspace:*`）。
    pub const CHOOSE: &str = "host_workspace_choose";
    pub const SCAN: &str = "host_workspace_scan";
    pub const READ: &str = "host_workspace_read";
    /// 旧 `host:workspace:root`（单向 send）。
    pub const SET_ROOT: &str = "host_workspace_set_root";
    pub const CREATE_FILE: &str = "host_workspace_create_file";
    pub const CREATE_FOLDER: &str = "host_workspace_create_folder";
    pub const RENAME: &str = "host_workspace_rename";
    pub const TRASH: &str = "host_workspace_trash";
    pub const DELETE_HARD: &str = "host_workspace_delete_hard";
}

pub mod assets {
    //! 旧 `assets.sync`（`host:assets:sync`，单向 send）。
    pub const SYNC: &str = "host_assets_sync";
}

pub mod remote_image {
    //! 旧 `remoteImage.fetch`（`host:remote-image:fetch`）。
    pub const FETCH: &str = "host_remote_image_fetch";
}

pub mod outline {
    //! 旧 `outline.build`（`host:outline:build`）。
    pub const BUILD: &str = "host_outline_build";
}

pub mod watch {
    //! 旧 `watch.sync`（`host:watch:sync`，单向 send）。
    pub const SYNC: &str = "host_watch_sync";
}

pub mod settings {
    //! 旧 `settings.*`（`host:settings:*`）；`snapshot` 是旧 sendSync，M1 探针 R1-9 待验证。
    pub const SNAPSHOT: &str = "host_settings_snapshot";
    pub const READ: &str = "host_settings_read";
    pub const WRITE: &str = "host_settings_write";
    /// 旧 `host:settings:flush`（单向 send）。
    pub const FLUSH: &str = "host_settings_flush";
}

pub mod journal {
    //! 旧 `journal.*`（`host:journal:*`）。
    pub const READ: &str = "host_journal_read";
    pub const WRITE: &str = "host_journal_write";
    pub const CLEAR: &str = "host_journal_clear";
    /// 旧 `host:journal:flush`（单向 send）。
    pub const FLUSH: &str = "host_journal_flush";
}

pub mod menu {
    //! 旧 `contextMenu.*`（`host:menu:*`）；分组名用 `menu`。
    pub const POPUP: &str = "host_menu_popup";
    pub const COPY_TEXT: &str = "host_menu_copy_text";
    pub const OPEN_PATH: &str = "host_menu_open_path";
    pub const SHOW_ITEM_IN_FOLDER: &str = "host_menu_show_item_in_folder";
    pub const COPY_IMAGE: &str = "host_menu_copy_image";
    pub const WRITE_CLIPBOARD_HTML: &str = "host_menu_write_clipboard_html";
}

pub mod search {
    //! 旧 `search.*`（`host:search:*`）。
    pub const START: &str = "host_search_start";
    /// 旧 `host:search:cancel`（单向 send）。
    pub const CANCEL: &str = "host_search_cancel";
}

pub mod attachment {
    //! 旧 `attachment.*`（`host:attachment:*`）；`pathForFile` 不是 IPC，不设 command。
    pub const SAVE: &str = "host_attachment_save";
    pub const IMPORT: &str = "host_attachment_import";
    pub const READ_CLIPBOARD_IMAGE: &str = "host_attachment_read_clipboard_image";
}

pub mod shell {
    //! 旧 `shell.*`（`host:shell:titlebar`，单向 send）；`mica` 是启动握手，不设 command。
    pub const REPORT_TITLEBAR: &str = "host_shell_report_titlebar";
}

pub mod diag {
    //! 旧 `diag.*`（`host:diag:*`）与旧 `host:keyprobe:report`（→ report_main）。
    pub const REPORT: &str = "host_diag_report";
    /// 旧 `host:keyprobe:report`（单向 send；写 main.log）。
    pub const REPORT_MAIN: &str = "host_diag_report_main";
    pub const OPEN_LOGS: &str = "host_diag_open_logs";
    pub const LOGS_PATH: &str = "host_diag_logs_path";
}

pub mod startup {
    //! 旧 `startup.mark`（`host:startup:mark`，单向 send）。
    pub const MARK: &str = "host_startup_mark";
}

pub mod close {
    //! 旧 `close.answer`（`host:close:answer`，单向 send）。
    pub const ANSWER: &str = "host_close_answer";
}

pub mod appmenu {
    //! 旧 `appMenu.invoke`（`host:appmenu:invoke`）。
    pub const INVOKE: &str = "host_appmenu_invoke";
}

pub mod window {
    //! 旧 `appMenu.isFullScreen`（`host:window:is-fullscreen`）。
    pub const IS_FULLSCREEN: &str = "host_window_is_fullscreen";
}

pub mod app {
    //! 旧 `appInfo.version`（`host:app:version`）。
    pub const VERSION: &str = "host_app_version";
}

pub mod clipboard {
    //! 旧 `clipboard.readTextSync`（`host:clipboard:read-text`）；旧 sendSync，M1 探针 R1-9 待验证。
    pub const READ_TEXT: &str = "host_clipboard_read_text";
}

/// 全量 command 清单（注册/测试用；顺序与旧 preload 通道顺序一致）。
pub const COMMANDS: &[&str] = &[
    DESCRIBE,
    OPEN_EXTERNAL,
    files::OPEN,
    files::SAVE,
    files::SAVE_HTML,
    files::EXPORT_PDF,
    files::READ,
    files::INITIAL,
    files::SET_DIRTY,
    workspace::CHOOSE,
    workspace::SCAN,
    workspace::READ,
    workspace::SET_ROOT,
    workspace::CREATE_FILE,
    workspace::CREATE_FOLDER,
    workspace::RENAME,
    workspace::TRASH,
    workspace::DELETE_HARD,
    assets::SYNC,
    remote_image::FETCH,
    outline::BUILD,
    watch::SYNC,
    settings::SNAPSHOT,
    settings::READ,
    settings::WRITE,
    settings::FLUSH,
    journal::READ,
    journal::WRITE,
    journal::CLEAR,
    journal::FLUSH,
    menu::POPUP,
    menu::COPY_TEXT,
    menu::OPEN_PATH,
    menu::SHOW_ITEM_IN_FOLDER,
    menu::COPY_IMAGE,
    menu::WRITE_CLIPBOARD_HTML,
    search::START,
    search::CANCEL,
    attachment::SAVE,
    attachment::IMPORT,
    attachment::READ_CLIPBOARD_IMAGE,
    shell::REPORT_TITLEBAR,
    diag::REPORT,
    diag::REPORT_MAIN,
    diag::OPEN_LOGS,
    diag::LOGS_PATH,
    startup::MARK,
    close::ANSWER,
    appmenu::INVOKE,
    window::IS_FULLSCREEN,
    app::VERSION,
    clipboard::READ_TEXT,
];

/// 旧 preload 里 12 条单向 `send` 通道：Tauri 一律落成无返回值 command（调用方不等回执）。
pub const ONE_WAY: &[&str] = &[
    files::SET_DIRTY,
    workspace::SET_ROOT,
    assets::SYNC,
    watch::SYNC,
    settings::FLUSH,
    journal::FLUSH,
    search::CANCEL,
    shell::REPORT_TITLEBAR,
    diag::REPORT,
    diag::REPORT_MAIN,
    startup::MARK,
    close::ANSWER,
];

/// 是否为已登记的 command 名。
pub fn is_command(name: &str) -> bool {
    COMMANDS.contains(&name)
}
