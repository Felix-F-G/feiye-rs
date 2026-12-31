//! M1 最小 command 实现（R1-3/R1-7 真壳探针；逻辑跨平台可单测，真壳注册在 `lib.rs::tauri_shell`）。
//!
//! 已接 31 条（与 `crates/ipc` + `docs/architecture/ipc-contract.md` 同名同形；R3-2 加 `host_outline_build`，
//! R4-1a 加 settings/journal 7 条，R4-1b 加 attachment 3 条 + assets 1 条，R4-2b 加 search 2 条，
//! R4-1b2 加 workspace 9 条，R4-1c 加 close/appmenu/menu/diag/startup/app/open-external/window/clipboard 18 条）：
//! - `host_describe`：`{ name: 扉页, version, platform }`（旧 `host:describe`）；
//! - `host_files_read`：`fye_host::files::read_text` → `HostFileContent`（含 mtimeMs 基线）；
//! - `host_files_save`：**已有路径**原地保存（`fye_host::files::save`：原子写 + mtime 冲突判定）→ `HostSaveOutcome`；
//! - `host_files_open`：**M1 探针最小语义**（见下）；
//! - `host_settings_snapshot`：读 `%APPDATA%\HEHYMD\settings.json`（macOS `~/Library/Application Support/HEHYMD/settings.json`）
//!   原文（旧 `settings.snapshot()`；R4-1a 起首帧值由 `window.__FEIYE_BOOT__` 注入，本 command 保留）；
//! - `host_settings_read/write/flush`：R4-1a 设置完整语义（旧 `settings.*`；读诊断 `{raw, problem}`、
//!   写 = 旧 `applySettingsPayload` 归一后原子写并返回原文、flush 单向退出兜底）；
//! - `host_journal_read/write/clear/flush`：R4-1a 崩溃恢复日志（旧 `journal.*`；`%APPDATA%\HEHYMD\journal.json`）；
//! - `host_attachment_save/import`：R4-1b 附件落盘/拖入复制（旧 `attachment.*`；规则单源 `fye_host::attachment`，
//!   三态 `written`/`unsaved`/`failed`，失败不 reject）；`host_attachment_read_clipboard_image`：平台剪贴板读图
//!   尚未接线 → 明确错误面（不冒充 null）；`host_assets_sync`：R4-1b 整体替换 `md-asset://` 白名单（R4-2 协议读）；
//! - `host_files_initial`：启动参数/`open-file` 文件（旧 `files.initialFile()`；R1-5 已接 argv：启动时
//!   `extract_document_path` 解析并存槽，`read_initial_document` 消费一次；macOS `open-file` 仍未接）；
//! - `host_files_set_dirty`：未保存标签计数（旧 `send('host:files:set-dirty', count)`，单向无返回；关窗确认 R1-2 前只记账）；
//! - `host_outline_build`：R3-2 Rust 解析接线——`fye_md_core::parse_document` + `build_outline` →
//!   `OutlineData`（旧 `packages/host/src/outline.ts` 的 `buildOutlineData` 同形；outline 引擎已 25/25 oracle 0 diff）。
//!
//! 首帧同步注入（R4-1a，M4 裁定 ①）：`run()` 在 `setup` 里用 `initialization_script` 于页面脚本前注入
//! 只读 `window.__FEIYE_BOOT__ = { platform, settings, mica }`（[`boot_script`]）；`host_settings_snapshot`
//! 保留为既有 command。
//!
//! 对话框（R1-2，task-13）：真「打开」/「另存为」由 `lib.rs::tauri_shell` 接 `tauri-plugin-dialog`
//! （仅 Windows/macOS 编译；`app.dialog().file().blocking_pick_file/save_file`）。本模块保持跨平台纯逻辑：
//! - `files_open`：`defaultDir` 指向已存在文件时直接读（保留探针语义，便于自动化冒烟），否则 `None`；
//!   真壳在 `None` 时弹打开框（取消返回 `None`）；
//! - `files_save`：有 `path` 走原子写 + mtime 冲突；无 `path` 在纯逻辑层返回明确错误（真壳另弹另存为框，
//!   取消返回 `canceled`，选中路径后以 `path` 调本函数）。
//! - `host_files_save_html`（R3-7）：导出 HTML 原生另存为——真壳弹「导出 HTML」保存框（HTML 文件
//!   html/htm，对齐旧 `file-bridge.ts` `saveHtmlDocument`）后调 [`write_export_html`] 原子写；
//!   导出渲染仍在渲染层（TS `@md-studio/export`，ADR-0004 A），Rust 只做「问路径 + 写字节」。
//!
//! 其余 1 条 command（`host_files_export_pdf`）待 R4-4 接线；event 已接 close/appmenu/window/search/files/watch 等。

use fye_host::asset_roots::{AssetWhitelist, resolve_asset_request};
use fye_host::attachment::{
    AttachmentExtension as HostAttachmentExtension, AttachmentImportRequest, AttachmentKind,
    AttachmentOutcome, AttachmentWriteRequest, ClipboardImage as HostClipboardImage,
    import_attachment, write_attachment,
};
use fye_host::clipboard::{read_clipboard_text, write_clipboard_html, write_clipboard_text};
use fye_host::close_confirm::{
    self, CloseAnswerOutcome, CloseController, ClosePromptChoice, should_confirm_close,
};
use fye_host::diag::{
    DIAG_LOG_KEEP, DIAG_LOG_MAX_BYTES, DiagLogger, now_epoch_ms, sanitize_diag_entry,
};
use fye_host::files::{self, SaveOutcome};
use fye_host::journal::{JournalEntry as HostJournalEntry, JsonFileJournal};
use fye_host::open_target::{
    open_external, open_logs_dir, open_path_or_external, show_item_in_folder,
};
use fye_host::remote_image::{
    RemoteImagePolicy, RemoteImageResult as HostRemoteImageResult, ReqwestRemoteImageHttp,
    fetch_remote_image,
};
use fye_host::search::{
    ScanTextsOptions, SearchEvent as HostSearchEvent,
    SearchInvalidQueryReason as HostSearchInvalidQueryReason, SearchMatch as HostSearchMatch,
    collect_search_files, scan_texts,
};
use fye_host::settings::{
    DEFAULT_SHELL_STYLE, JsonFileSettings, LegacyMigration, SettingsProblem as HostSettingsProblem,
    SettingsStore, USER_DATA_DIR_NAME, default_settings_for, migrate_legacy_user_data,
    serialize_settings,
};
use fye_host::startup::{StartupMark, StartupTimings};
use fye_host::watch::{WatchEvent, WatchEventKind, WatchSession, WatchTargets};
use fye_host::workspace::{
    WorkspaceCreateInput as HostCreateInput, WorkspaceMutationOutcome, WorkspaceOps,
};
use fye_host::workspace_scan::{
    ScanOptions, WorkspaceEntry as HostWorkspaceEntry,
    WorkspaceEntryKind as HostWorkspaceEntryKind, scan_workspace,
};
use fye_ipc::attachment::{
    AttachmentExtension as IpcAttachmentExtension, AttachmentImportInput,
    AttachmentImportKind as IpcAttachmentImportKind, AttachmentWriteInput, AttachmentWriteResult,
};
use fye_ipc::files::FilesSaveInput;
use fye_ipc::outline::{OutlineData, OutlineEmptyState, OutlineEntry};
use fye_ipc::search::{
    SearchEvent as IpcSearchEvent, SearchInvalidQueryReason as IpcSearchInvalidQueryReason,
    SearchMatch as IpcSearchMatch, SearchStartInput,
};
use fye_ipc::settings::SettingsReadResult;
use fye_ipc::types::{
    ClipboardImage, HostCloseAnswer, HostFileContent, HostFileRef, HostInfo, HostSaveOutcome,
    HostWatchEvent, HostWatchEventKind, HostWatchTargets, JournalEntry, RemoteImageResult,
    SettingsProblem as IpcSettingsProblem, WorkspaceMutationResult,
};
use fye_ipc::workspace::{WorkspaceCreateInput, WorkspaceEntry, WorkspaceEntryKind, WorkspaceScan};
use fye_md_core::{OutlineNode, build_outline, parse_document};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock, RwLock};

/// 产品显示名（旧 `PRODUCT_DISPLAY_NAME`；`host_describe.name`）。
pub const PRODUCT_DISPLAY_NAME: &str = "扉页";

/// 打开/另存为对话框的文件过滤器扩展名（对齐旧 `shared/documents.ts` 的
/// `DOCUMENT_OPEN_EXTENSIONS = ['md','markdown','mdown','mdx','txt']`；另配「所有文件」`*`）。
pub const OPEN_FILTER_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mdx", "txt"];

/// 平台名（旧 preload `process.platform` 原值：`win32` / `darwin`；其它为 `linux`）。
/// R4-1a：`std::env::consts::OS` 映射（`windows`→`win32`、`macos`→`darwin`、其余→`linux`），
/// 同时供 `host_describe.platform`、boot 注入与设置平台轴（mac 侧栏默认 240）使用。
pub fn platform_name() -> &'static str {
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        _ => "linux",
    }
}

/// `host_describe`：应用身份（旧 `host:describe` → `{ name, version, platform }`）。
pub fn describe() -> HostInfo {
    HostInfo {
        name: PRODUCT_DISPLAY_NAME.to_string(),
        version: crate::VERSION.to_string(),
        platform: platform_name().to_string(),
    }
}

/// 平台数据根目录（Windows `%APPDATA%`、macOS `~/Library/Application Support`；Linux 非产品目标返回 `None`）。
/// 旧 `user-data-migration.ts` 的 `appDataDir`（**不含**应用名段）。
pub fn app_data_root() -> Option<PathBuf> {
    if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|base| {
            PathBuf::from(base)
                .join("Library")
                .join("Application Support")
        })
    } else {
        None
    }
}

/// 平台数据目录下的 `HEHYMD`（数据目录不改：Windows `%APPDATA%\HEHYMD`、
/// macOS `~/Library/Application Support/HEHYMD`；Linux 非产品目标，返回 `None`）。
pub fn app_data_dir() -> Option<PathBuf> {
    app_data_root().map(|root| root.join(USER_DATA_DIR_NAME))
}

/// 设置文件路径（旧 `userData/settings.json`；`userData` 显式钉在 `HEHYMD`）。
pub fn settings_path() -> Option<PathBuf> {
    app_data_dir().map(|dir| dir.join("settings.json"))
}

/// journal 文件路径（旧 `userData/journal.json`）。
pub fn journal_path() -> Option<PathBuf> {
    app_data_dir().map(|dir| dir.join(fye_host::journal::JOURNAL_FILE_NAME))
}

/// 真壳设置后端（平台轴穿进解析链：mac 新装侧栏默认 240、win 300/280）。
pub fn settings_store() -> Option<JsonFileSettings> {
    settings_path().map(|path| JsonFileSettings::new(path).with_platform(platform_name()))
}

/// 真壳 journal 后端。
pub fn journal_store() -> Option<JsonFileJournal> {
    journal_path().map(JsonFileJournal::new)
}

/// 启动时旧 `md-studio` 目录一次性只读复制迁移（旧 `migrateLegacyUserData`；默认参数即真实路径形状）。
pub fn migrate_legacy_user_data_at(app_data_root: &Path) -> LegacyMigration {
    migrate_legacy_user_data(app_data_root)
}

/// 启动迁移（真壳路径）：把 `%APPDATA%\md-studio` 下白名单两文件只读复制到 `%APPDATA%\HEHYMD`；
/// 无数据根（非产品 Linux）时什么也不做。幂等：新目录已有则跳过，旧目录只读不删。
pub fn migrate_legacy_user_data_if_needed() -> LegacyMigration {
    app_data_root().map_or_else(LegacyMigration::default, |root| {
        migrate_legacy_user_data(&root)
    })
}

fn file_name_of(path: &Path) -> String {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(str::to_string)
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// `host_files_read`：按路径读整份文档（UTF-8 + mtime 基线）。
pub fn files_read(path: &str) -> Result<HostFileContent, String> {
    let target = Path::new(path);
    let file = files::read_text(target).map_err(|error| error.to_string())?;
    Ok(HostFileContent {
        name: file_name_of(target),
        path: path.to_string(),
        mtime_ms: Some(file.mtime_ms),
        text: file.text,
    })
}

/// `host_files_save` 的纯逻辑部分：已有路径 → 原子写 + mtime 冲突判定；无路径 → 明确报错
/// （真壳 `tauri_shell::host_files_save` 在无 `path` 时先弹另存为框，取消返回 `canceled`，
/// 选中路径后以 `path` 调本函数，所以正常路径不会走到这里的错误分支）。
///
/// 返回值严格按 `HostSaveOutcome` 三态：`saved` / `conflict` / `canceled`；冲突不是异常。
pub fn files_save(input: &FilesSaveInput) -> Result<HostSaveOutcome, String> {
    let Some(target) = input.path.as_deref() else {
        return Err(format!(
            "host_files_save: 另存为对话框尚未接线（M1 探针只支持已有路径原地保存；suggestedName={}；R1-2 接 tauri-plugin-dialog）",
            input.suggested_name
        ));
    };
    let target_path = Path::new(target);
    match files::save(target_path, &input.text, input.expected_mtime_ms)
        .map_err(|error| error.to_string())?
    {
        SaveOutcome::Saved { mtime_ms } => {
            // R4-2：唯一写入口写盘成功后登记自写忽略（旧 `markSelfWrite`；500ms 窗口内同路径事件不算外部变更）。
            mark_self_write(target);
            Ok(HostSaveOutcome::Saved {
                file: HostFileRef {
                    name: file_name_of(target_path),
                    path: target.to_string(),
                    mtime_ms: Some(mtime_ms),
                },
            })
        }
        SaveOutcome::Conflict { disk_mtime_ms } => Ok(HostSaveOutcome::Conflict { disk_mtime_ms }),
    }
}

/// 导出 HTML 的写盘（R3-7）：原子写整份 HTML，返回 `HostFileRef { name, path }`。
///
/// 导出产物是派生文件：**不带 `mtimeMs`**（旧 `saveHtmlDocument` 只回 `{ name, path }`；旧 `api.ts`
/// 注释：导出产物永不参与冲突比对），也不走 `files::save` 的 mtime 基线（永远另存为，绝不原地覆盖打开的 .md）。
pub fn write_export_html(path: &Path, html: &str) -> Result<HostFileRef, String> {
    files::write_atomic(path, html).map_err(|error| error.to_string())?;
    mark_self_write(&path.to_string_lossy());
    Ok(HostFileRef {
        name: file_name_of(path),
        path: path.to_string_lossy().into_owned(),
        mtime_ms: None,
    })
}

/// `host_files_open` 的纯逻辑部分：`defaultDir` 指向已存在的文件时直接读取该文件并返回
/// `HostFileContent`（探针语义保留，便于真机/自动化冒烟）；否则返回 `None`。
///
/// 真壳 `tauri_shell::host_files_open` 在此返回 `None` 时弹 `tauri-plugin-dialog` 打开框
/// （`defaultDir` 为目录时作为起始目录）；取消返回 `None`。
pub fn files_open(default_dir: Option<&str>) -> Result<Option<HostFileContent>, String> {
    let Some(candidate) = default_dir.map(Path::new).filter(|path| path.is_file()) else {
        return Ok(None);
    };
    files_read(&candidate.to_string_lossy()).map(Some)
}

/// `host_settings_snapshot`（指定路径版；单测用）：读设置文件原文；没有文件/读不到返回 `None`。
pub fn settings_snapshot_at(path: &Path) -> Option<String> {
    JsonFileSettings::new(path).snapshot()
}

/// `host_settings_snapshot`：启动瞬间设置原文（旧同步快照；Tauri invoke 异步，R4-1a 起首帧值
/// 由 `window.__FEIYE_BOOT__.settings` 注入，本 command 保留为既有契约）。
pub fn settings_snapshot() -> Option<String> {
    settings_path().and_then(|path| settings_snapshot_at(&path))
}

/// 旧 `SettingsProblem` → IPC 契约枚举（host crate 不依赖 `fye-ipc`，在 app 适配层映射）。
pub fn ipc_settings_problem(problem: HostSettingsProblem) -> IpcSettingsProblem {
    match problem {
        HostSettingsProblem::Ok => IpcSettingsProblem::Ok,
        HostSettingsProblem::Empty => IpcSettingsProblem::Empty,
        HostSettingsProblem::Corrupt => IpcSettingsProblem::Corrupt,
        HostSettingsProblem::UnsupportedVersion => IpcSettingsProblem::UnsupportedVersion,
        HostSettingsProblem::Migrated => IpcSettingsProblem::Migrated,
        HostSettingsProblem::Partial => IpcSettingsProblem::Partial,
    }
}

fn host_error_message(error: fye_host::HostError) -> String {
    match error {
        fye_host::HostError::InvalidInput(message) => message,
        other => other.to_string(),
    }
}

/// `host_settings_read`（指定路径版；单测用）：旧 `host:settings:read` 语义——
/// `raw` = 归一后序列化（恒 `Some`），`problem` = 读诊断（旧 main 读盘 + 平台轴归一）。
pub fn settings_read_at(path: &Path, platform: &str) -> Result<SettingsReadResult, String> {
    let store = JsonFileSettings::new(path).with_platform(platform);
    let report = store.read_report().map_err(host_error_message)?;
    Ok(SettingsReadResult {
        raw: report.raw,
        problem: ipc_settings_problem(report.problem),
    })
}

/// `host_settings_read`：读设置诊断（无数据目录的非产品 Linux 回退默认值 + empty，不报错）。
pub fn settings_read() -> Result<SettingsReadResult, String> {
    if let Some(store) = settings_store() {
        let report = store.read_report().map_err(host_error_message)?;
        return Ok(SettingsReadResult {
            raw: report.raw,
            problem: ipc_settings_problem(report.problem),
        });
    }
    // R7-6 2.1.0：无数据目录回退也按平台默认外观（mac→mac 风格）。
    let platform = platform_name();
    let defaults = default_settings_for(fye_host::settings::default_style_for(platform), platform);
    Ok(SettingsReadResult {
        raw: Some(serialize_settings(&defaults)),
        problem: IpcSettingsProblem::Empty,
    })
}

/// `host_settings_write`（指定路径版；单测用）：旧 `applySettingsPayload` 语义——
/// 损坏/版本不认识拒绝并保留磁盘原值，其余归一后原子写，返回归一后的原文。
pub fn settings_write_at(path: &Path, raw: &str) -> Result<String, String> {
    JsonFileSettings::new(path)
        .write_raw(raw)
        .map_err(host_error_message)
}

/// `host_settings_write`：写设置（返回归一后的原文；坏载荷报错，磁盘保留原值）。
pub fn settings_write(raw: &str) -> Result<String, String> {
    let store = settings_store().ok_or_else(|| "无法定位设置目录（HEHYMD）".to_string())?;
    store.write_raw(raw).map_err(host_error_message)
}

/// `host_settings_flush`（指定路径版；单测用）：退出兜底写，坏载荷/写失败只吞掉（旧 send 无回执）。
pub fn settings_flush_at(path: &Path, raw: &str) {
    let _ = JsonFileSettings::new(path).write_raw(raw);
}

/// `host_settings_flush`：退出 flush 单向落盘；坏载荷/写失败保留现状，不抛给渲染层。
pub fn settings_flush(raw: &str) {
    if let Some(store) = settings_store() {
        let _ = store.write_raw(raw);
    }
}

/// IPC `JournalEntry` → host 领域条目。
pub fn journal_entry_from_ipc(entry: &JournalEntry) -> HostJournalEntry {
    HostJournalEntry {
        id: entry.id.clone(),
        name: entry.name.clone(),
        path_hint: entry.path_hint.clone(),
        text: entry.text.clone(),
        saved_text: entry.saved_text.clone(),
        updated_at: entry.updated_at,
    }
}

/// host 领域条目 → IPC `JournalEntry`。
pub fn journal_entry_to_ipc(entry: HostJournalEntry) -> JournalEntry {
    JournalEntry {
        id: entry.id,
        name: entry.name,
        path_hint: entry.path_hint,
        text: entry.text,
        saved_text: entry.saved_text,
        updated_at: entry.updated_at,
    }
}

/// `host_journal_read`（指定路径版；单测用）：读 journal（损坏/空 → 空数组）。
pub fn journal_read_at(path: &Path) -> Vec<JournalEntry> {
    JsonFileJournal::new(path)
        .read()
        .entries
        .into_iter()
        .map(journal_entry_to_ipc)
        .collect()
}

/// `host_journal_read`：读崩溃恢复日志（旧 `journal.read()` → `JournalEntry[]`）。
pub fn journal_read() -> Vec<JournalEntry> {
    journal_store()
        .map(|store| {
            store
                .read()
                .entries
                .into_iter()
                .map(journal_entry_to_ipc)
                .collect()
        })
        .unwrap_or_default()
}

/// `host_journal_write`（指定路径版；单测用）：旧 `writeJournalPayload` 归一后原子写。
pub fn journal_write_at(path: &Path, entries: &[JournalEntry]) -> Result<(), String> {
    let host_entries: Vec<HostJournalEntry> = entries.iter().map(journal_entry_from_ipc).collect();
    JsonFileJournal::new(path)
        .write_entries(&host_entries)
        .map_err(|error| error.to_string())
}

/// `host_journal_write`：写 journal（坏载荷丢坏条、写失败只丢兜底，不抛给渲染层——旧语义）。
pub fn journal_write(entries: &[JournalEntry]) {
    if let Some(store) = journal_store() {
        let host_entries: Vec<HostJournalEntry> =
            entries.iter().map(journal_entry_from_ipc).collect();
        let _ = store.write_entries(&host_entries);
    }
}

/// `host_journal_clear`（指定路径版；单测用）：写空 journal（`{"version":1,"entries":[]}`）。
pub fn journal_clear_at(path: &Path) -> Result<(), String> {
    JsonFileJournal::new(path)
        .clear()
        .map_err(|error| error.to_string())
}

/// `host_journal_clear`：清空 journal（旧 `journal.clear()`；写失败只丢兜底）。
pub fn journal_clear() {
    if let Some(store) = journal_store() {
        let _ = store.clear();
    }
}

/// `host_journal_flush`（指定路径版；单测用）：退出兜底写，与 write 同一份归一/落盘。
pub fn journal_flush_at(path: &Path, entries: &[JournalEntry]) -> Result<(), String> {
    journal_write_at(path, entries)
}

/// `host_journal_flush`：退出 flush 单向落盘（旧 send 无回执；坏载荷/写失败不抛）。
pub fn journal_flush(entries: &[JournalEntry]) {
    journal_write(entries);
}

/// 附件扩展名（IPC → host）。
pub fn host_attachment_extension(extension: IpcAttachmentExtension) -> HostAttachmentExtension {
    match extension {
        IpcAttachmentExtension::Png => HostAttachmentExtension::Png,
        IpcAttachmentExtension::Jpg => HostAttachmentExtension::Jpg,
        IpcAttachmentExtension::Webp => HostAttachmentExtension::Webp,
        IpcAttachmentExtension::Gif => HostAttachmentExtension::Gif,
    }
}

/// 拖入文件分流类别（IPC → host）。
pub fn host_attachment_kind(kind: IpcAttachmentImportKind) -> AttachmentKind {
    match kind {
        IpcAttachmentImportKind::Image => AttachmentKind::Image,
        IpcAttachmentImportKind::Attachment => AttachmentKind::Attachment,
    }
}

/// host 三态结果 → IPC `AttachmentWriteResult`（`written`/`unsaved`/`failed` 判别联合）。
pub fn attachment_write_result(outcome: AttachmentOutcome) -> AttachmentWriteResult {
    match outcome {
        AttachmentOutcome::Written {
            path,
            src,
            byte_length,
        } => AttachmentWriteResult::Written {
            path,
            src,
            byte_length,
        },
        AttachmentOutcome::Unsaved => AttachmentWriteResult::Unsaved,
        AttachmentOutcome::Failed { reason } => AttachmentWriteResult::Failed { reason },
    }
}

/// `host_attachment_save`：字节腿落盘（旧 `writeAttachment`；规则单源在 `fye_host::attachment`）。
///
/// 失败一律 `failed` + 中文 reason（不 reject）；未保存文档 → `unsaved`、一字节不写。
/// 入参 `bytes` 走 Tauri 2 的 `Vec<u8>`（前端 `Array.from(bytes)` 数字数组；真壳往返待验证）。
pub fn attachment_save(input: AttachmentWriteInput) -> AttachmentWriteResult {
    let request = AttachmentWriteRequest {
        doc_path: input.doc_path,
        bytes: input.bytes,
        mime: input.mime,
        extension: input.extension.map(host_attachment_extension),
        file_name: input.file_name,
        now_ms: input.now_ms,
    };
    attachment_write_result(write_attachment(&request))
}

/// `host_attachment_import`：拖入盘上文件复制成附件（旧 `importAttachmentFromPath`）。
pub fn attachment_import(input: AttachmentImportInput) -> AttachmentWriteResult {
    let request = AttachmentImportRequest {
        doc_path: input.doc_path,
        source_path: input.source_path,
        kind: input.kind.map(host_attachment_kind),
        now_ms: input.now_ms,
    };
    attachment_write_result(import_attachment(&request))
}

/// `host_attachment_read_clipboard_image`：读系统剪贴板位图（旧 `clipboardImageOf`）。
///
/// R4-1b 第一批：平台剪贴板 API（Win32 剪贴板 DIB→PNG / macOS NSPasteboard+NSImage→PNG）尚未接线，
/// 返回明确错误面（前端 `App.tsx` 已对 rejection 静默降级为「没有图片」）；不返回 `Ok(None)` 冒充
/// 「剪贴板里没有图片」。平台腿接线后按实际返回 `Some({bytes, mime})` / `None`。
pub fn attachment_read_clipboard_image() -> Result<Option<ClipboardImage>, String> {
    fye_host::attachment::read_clipboard_image()
        .map(|image| image.map(|HostClipboardImage { bytes, mime }| ClipboardImage { bytes, mime }))
}

/// `md-asset://` 目录白名单常驻（`host_assets_sync` 整体替换；R4-2 协议处理器读取）。
static ASSET_WHITELIST: Mutex<AssetWhitelist> = Mutex::new(AssetWhitelist::new());

/// `host_assets_sync`：渲染层把「当前打开的全部文档路径」整体推过来，重建白名单（旧 `assets.sync`，单向）。
///
/// 空列表 = 没有任何可服务目录（只剩未保存标签），一切 `md-asset://` 请求 404。R4-2 的协议注册/读文件
/// 不在本批；本函数只更新白名单，[`resolve_asset_request_now`] 供 R4-2/单测使用。
pub fn assets_sync(doc_paths: &[String]) {
    let refs: Vec<&str> = doc_paths.iter().map(String::as_str).collect();
    if let Ok(mut whitelist) = ASSET_WHITELIST.lock() {
        whitelist.sync(&refs);
    }
    // R4-13 诊断：真机 F6 仍 404 时看 main.log 的 assets-sync 行（白名单是否收到绝对 docPath）。
    let roots = asset_whitelist_snapshot().roots().join(";");
    let mut entry = serde_json::Map::new();
    entry.insert(
        "level".to_string(),
        serde_json::Value::String("info".to_string()),
    );
    entry.insert(
        "event".to_string(),
        serde_json::Value::String("assets-sync".to_string()),
    );
    entry.insert(
        "message".to_string(),
        serde_json::Value::String(format!("count={} roots={roots}", doc_paths.len())),
    );
    let _ = diag_report_main_raw(&serde_json::Value::Object(entry));
}

/// 当前白名单快照（协议处理器/测试用）。
pub fn asset_whitelist_snapshot() -> AssetWhitelist {
    ASSET_WHITELIST
        .lock()
        .map(|whitelist| whitelist.clone())
        .unwrap_or_default()
}

/// 当前白名单目录（诊断/测试用）。
pub fn asset_whitelist_roots() -> Vec<String> {
    ASSET_WHITELIST
        .lock()
        .map(|whitelist| whitelist.roots())
        .unwrap_or_default()
}

/// 按当前白名单解析 `md-asset://` 请求（R4-2 协议处理器/单测用）；越界/非法 → `None`（404）。
pub fn resolve_asset_request_now(url: &str) -> Option<String> {
    let whitelist = ASSET_WHITELIST.lock().ok()?;
    resolve_asset_request(url, &whitelist)
}

/// host 搜索事件 → IPC `SearchEvent`（同形；app 适配层映射，`generation` 原样回显）。
pub fn ipc_search_match(matched: HostSearchMatch) -> IpcSearchMatch {
    IpcSearchMatch {
        path: matched.path,
        line: matched.line,
        from: matched.from,
        to: matched.to,
        preview: matched.preview,
        preview_from: matched.preview_from,
        preview_to: matched.preview_to,
    }
}

/// 非法查询原因（host → IPC）。
pub fn ipc_search_invalid_reason(
    reason: HostSearchInvalidQueryReason,
) -> IpcSearchInvalidQueryReason {
    match reason {
        HostSearchInvalidQueryReason::Empty => IpcSearchInvalidQueryReason::Empty,
        HostSearchInvalidQueryReason::Newline => IpcSearchInvalidQueryReason::Newline,
    }
}

/// host 搜索事件 → IPC `SearchEvent`。
pub fn ipc_search_event(event: HostSearchEvent) -> IpcSearchEvent {
    match event {
        HostSearchEvent::Batch {
            matches,
            generation,
        } => IpcSearchEvent::Batch {
            matches: matches.into_iter().map(ipc_search_match).collect(),
            generation,
        },
        HostSearchEvent::Progress {
            scanned,
            total,
            generation,
        } => IpcSearchEvent::Progress {
            scanned,
            total,
            generation,
        },
        HostSearchEvent::InvalidQuery { reason, generation } => IpcSearchEvent::InvalidQuery {
            reason: ipc_search_invalid_reason(reason),
            generation,
        },
        HostSearchEvent::Cancelled {
            scanned,
            generation,
        } => IpcSearchEvent::Cancelled {
            scanned,
            generation,
        },
        HostSearchEvent::Done {
            match_count,
            file_count,
            truncated,
            generation,
        } => IpcSearchEvent::Done {
            match_count,
            file_count,
            truncated,
            generation,
        },
    }
}

/// 搜索 worker 的内部命令（`Start` 走队列；`cancel`/顶替走共享 `cancelled` 集合，不排进队列）。
enum SearchCommand {
    Start(SearchStartInput),
}

/// 搜索 worker 运行时（旧 `search-worker.ts` 的 Rust 对应）：**单线程串行**跑轮次（新轮先取消在跑
/// 轮次再排队，避免两轮事件交错）；取消/顶替经共享 `cancelled` 集合在**文件边界**生效（命令线程
/// 直接写集合，不等待 worker 收消息）；事件经 `emit` 在搜索线程上同步发出。
pub struct SearchRuntime {
    tx: Sender<SearchCommand>,
    cancelled: Arc<Mutex<HashSet<u32>>>,
    running: Arc<Mutex<Option<u32>>>,
}

impl SearchRuntime {
    /// 启动后台搜索线程（懒起由调用方控制；线程随进程退出）。`emit` 在搜索线程上调用。
    pub fn spawn(emit: impl Fn(IpcSearchEvent) + Send + 'static) -> Self {
        let (tx, rx) = mpsc::channel::<SearchCommand>();
        let cancelled = Arc::new(Mutex::new(HashSet::new()));
        let running = Arc::new(Mutex::new(None));
        let worker_cancelled = Arc::clone(&cancelled);
        let worker_running = Arc::clone(&running);
        let _ = std::thread::Builder::new()
            .name("feiye-search".to_string())
            .spawn(move || search_worker_loop(rx, worker_cancelled, worker_running, emit));
        Self {
            tx,
            cancelled,
            running,
        }
    }

    /// 发起一轮扫描（旧 worker `scan` 消息）：在跑轮次先标记取消（新轮顶替），再入队（串行）。
    pub fn start(&self, input: SearchStartInput) {
        if let Ok(running) = self.running.lock() {
            if let Some(generation) = *running {
                if let Ok(mut cancelled) = self.cancelled.lock() {
                    cancelled.insert(generation);
                }
            }
        }
        let _ = self.tx.send(SearchCommand::Start(input));
    }

    /// 取消一轮（旧 worker `cancel` 消息）：写共享集合，在跑轮次下个文件边界生效；未开跑的排队轮次
    /// 开跑前跳过（不产事件）；未知 generation 幂等。
    pub fn cancel(&self, generation: u32) {
        if let Ok(mut cancelled) = self.cancelled.lock() {
            cancelled.insert(generation);
        }
    }
}

fn search_worker_loop(
    rx: Receiver<SearchCommand>,
    cancelled: Arc<Mutex<HashSet<u32>>>,
    running: Arc<Mutex<Option<u32>>>,
    emit: impl Fn(IpcSearchEvent),
) {
    while let Ok(SearchCommand::Start(input)) = rx.recv() {
        let generation = input.generation;
        // 开跑前已被取消（cancel 先到 / 新轮顶替）：跳过、不产任何事件（旧 worker 同口径）。
        let already_cancelled = cancelled
            .lock()
            .map(|mut set| set.remove(&generation))
            .unwrap_or(false);
        if already_cancelled {
            continue;
        }
        if let Ok(mut slot) = running.lock() {
            *slot = Some(generation);
        }
        let cancel_flag = Arc::clone(&cancelled);
        let options = ScanTextsOptions {
            case_sensitive: input.case_sensitive.unwrap_or(false),
            word: input.word.unwrap_or(false),
            regex: input.regex.unwrap_or(false),
            generation: Some(generation),
            should_continue: Some(Box::new(move || {
                cancel_flag
                    .lock()
                    .map(|set| !set.contains(&generation))
                    .unwrap_or(true)
            })),
            ..Default::default()
        };
        let files = collect_search_files(&input.root);
        scan_texts(&files, &input.query, &options, |event| {
            emit(ipc_search_event(event))
        });
        if let Ok(mut slot) = running.lock() {
            if *slot == Some(generation) {
                *slot = None;
            }
        }
        if let Ok(mut set) = cancelled.lock() {
            set.remove(&generation);
        }
    }
}

/// 真壳搜索运行时（懒起：首次 start/cancel 时建；单窗口应用一份，事件 `app.emit(host://search/batch)`）。
static SEARCH_RUNTIME: OnceLock<Mutex<Option<SearchRuntime>>> = OnceLock::new();

fn with_search_runtime<R>(
    emit: impl Fn(IpcSearchEvent) + Send + 'static,
    action: impl FnOnce(&SearchRuntime) -> R,
) -> Option<R> {
    let mut slot = SEARCH_RUNTIME
        .get_or_init(|| Mutex::new(None))
        .lock()
        .ok()?;
    if slot.is_none() {
        *slot = Some(SearchRuntime::spawn(emit));
    }
    slot.as_ref().map(action)
}

/// `host_search_start`：发起一轮扫描（旧 `host:search:start`）。
///
/// 校验对齐旧 `parseSearchStart`：`root` 为空 → 静默丢弃（不产事件、不 reject）；其余类型由 Tauri
/// 反序列化保证。启动/复用后台搜索线程后立即返回（不阻塞 UI）；事件走 `host://search/batch`。
pub fn search_start(input: SearchStartInput, emit: impl Fn(IpcSearchEvent) + Send + 'static) {
    if input.root.is_empty() {
        return;
    }
    let _ = with_search_runtime(emit, |runtime| runtime.start(input));
}

/// `host_search_cancel`：取消一轮（旧 `host:search:cancel`，单向、幂等）。
pub fn search_cancel(generation: u32, emit: impl Fn(IpcSearchEvent) + Send + 'static) {
    let _ = with_search_runtime(emit, |runtime| runtime.cancel(generation));
}

/// 写通道的工作区根（旧 `workspace-bridge.ts` `currentRoot`）：`None` = 未登记，mutation 一律
/// `outside-root`。`host_workspace_choose` 成功时同笔登记；`host_workspace_set_root` 登记/清空。
static WORKSPACE_ROOT: RwLock<Option<String>> = RwLock::new(None);

/// 当前登记的根（诊断/测试用；旧 `getWorkspaceRoot`）。
pub fn workspace_root() -> Option<String> {
    WORKSPACE_ROOT
        .read()
        .map(|guard| guard.clone())
        .unwrap_or(None)
}

/// `host_workspace_set_root`：登记/清空写通道的根（旧 `setWorkspaceRoot`；`None` = 收回写权限）。
pub fn workspace_set_root(root: Option<&str>) {
    if let Ok(mut guard) = WORKSPACE_ROOT.write() {
        *guard = root.map(str::to_string);
    }
}

/// 写操作串行队列（旧 `workspace-bridge.ts` `createSerialQueue` + 模块级 `mutations`）：
/// 文件树操作彼此有先后意义，前一条落定（无论成败）再跑下一条。用锁实现（不引入 tokio）。
static WORKSPACE_MUTATION_LOCK: Mutex<()> = Mutex::new(());

fn with_workspace_lock<R>(action: impl FnOnce() -> R) -> R {
    let guard = WORKSPACE_MUTATION_LOCK.lock();
    let result = action();
    drop(guard);
    result
}

/// host 七态 → IPC `WorkspaceMutationResult`。
pub fn ipc_workspace_mutation(outcome: WorkspaceMutationOutcome) -> WorkspaceMutationResult {
    match outcome {
        WorkspaceMutationOutcome::Ok { path } => WorkspaceMutationResult::Ok { path },
        WorkspaceMutationOutcome::Conflict => WorkspaceMutationResult::Conflict,
        WorkspaceMutationOutcome::InvalidName { reason } => {
            WorkspaceMutationResult::InvalidName { reason }
        }
        WorkspaceMutationOutcome::OutsideRoot => WorkspaceMutationResult::OutsideRoot,
        WorkspaceMutationOutcome::NotFound => WorkspaceMutationResult::NotFound,
        WorkspaceMutationOutcome::TrashFailed { reason } => {
            WorkspaceMutationResult::TrashFailed { reason }
        }
        WorkspaceMutationOutcome::Failed { reason } => WorkspaceMutationResult::Failed { reason },
    }
}

fn host_workspace_create_input(input: &WorkspaceCreateInput) -> HostCreateInput {
    HostCreateInput {
        dir: input.dir.clone(),
        name: input.name.clone(),
        unique: input.unique.unwrap_or(false),
    }
}

fn ipc_workspace_entry(entry: HostWorkspaceEntry) -> WorkspaceEntry {
    WorkspaceEntry {
        name: entry.name,
        path: entry.path,
        kind: match entry.kind {
            HostWorkspaceEntryKind::File => WorkspaceEntryKind::File,
            HostWorkspaceEntryKind::Directory => WorkspaceEntryKind::Directory,
        },
        children: entry
            .children
            .map(|children| children.into_iter().map(ipc_workspace_entry).collect()),
    }
}

/// `host_workspace_choose` 的纯逻辑收尾：选中目录 → 同笔登记写根并返回（旧 `chooseWorkspace`）。
pub fn workspace_choose_finish(picked: Option<PathBuf>) -> Option<String> {
    let root = picked.map(|path| path.to_string_lossy().into_owned())?;
    workspace_set_root(Some(&root));
    Some(root)
}

/// `host_workspace_scan`：只读目录树扫描（旧 `scanWorkspace`；只元数据、不读内容）。
pub fn workspace_scan(root: &str) -> Result<WorkspaceScan, String> {
    let scan = scan_workspace(root, &ScanOptions::default())?;
    Ok(WorkspaceScan {
        root: scan.root,
        entries: scan.entries.into_iter().map(ipc_workspace_entry).collect(),
        truncated: scan.truncated,
    })
}

/// `host_workspace_read`：按路径读整份文档（旧 `readWorkspaceDocument` → `readDocument`，即 `files_read`）。
pub fn workspace_read(path: &str) -> Result<HostFileContent, String> {
    files_read(path)
}

/// `host_workspace_create_file`：新建文件（串行；根 = 已登记根；旧 `createWorkspaceFile`）。
pub fn workspace_create_file(input: &WorkspaceCreateInput) -> WorkspaceMutationResult {
    with_workspace_lock(|| {
        let root = workspace_root();
        let ops = WorkspaceOps::default();
        ipc_workspace_mutation(
            ops.create_file(root.as_deref(), &host_workspace_create_input(input)),
        )
    })
}

/// `host_workspace_create_folder`：新建文件夹（旧 `createWorkspaceFolder`）。
pub fn workspace_create_folder(input: &WorkspaceCreateInput) -> WorkspaceMutationResult {
    with_workspace_lock(|| {
        let root = workspace_root();
        let ops = WorkspaceOps::default();
        ipc_workspace_mutation(
            ops.create_folder(root.as_deref(), &host_workspace_create_input(input)),
        )
    })
}

/// `host_workspace_rename`：只改名不移动（旧 `renameWorkspaceEntry`）。
pub fn workspace_rename(path: &str, name: &str) -> WorkspaceMutationResult {
    with_workspace_lock(|| {
        let root = workspace_root();
        let ops = WorkspaceOps::default();
        ipc_workspace_mutation(ops.rename(root.as_deref(), path, name))
    })
}

/// `host_workspace_trash`：移到回收站（旧 `trashWorkspaceEntry`；失败单独 `trash-failed`）。
pub fn workspace_trash(path: &str) -> WorkspaceMutationResult {
    with_workspace_lock(|| {
        let root = workspace_root();
        let ops = WorkspaceOps::default();
        ipc_workspace_mutation(ops.trash(root.as_deref(), path))
    })
}

/// `host_workspace_delete_hard`：永久删除（旧 `deleteWorkspaceEntry`；唯一不可恢复口）。
pub fn workspace_delete_hard(path: &str) -> WorkspaceMutationResult {
    with_workspace_lock(|| {
        let root = workspace_root();
        let ops = WorkspaceOps::default();
        ipc_workspace_mutation(ops.delete_hard(root.as_deref(), path))
    })
}

// ---------------------------------------------------------------------------
// R4-1c：关窗确认 / 标题栏上报 / 诊断 / 启动计时 / 打开外链 / 剪贴板 / 菜单
// ---------------------------------------------------------------------------

/// 关窗请求单飞控制器（旧 `createClosePrompt`；Tauri `CloseRequested` 与 `host_close_answer` 共用）。
static CLOSE_CONTROLLER: Mutex<CloseController> = Mutex::new(CloseController::new());

/// 关窗是否需要确认（旧 `shouldConfirmClose`：有未保存标签才问）。
pub fn close_should_prompt(unsaved: u32) -> bool {
    should_confirm_close(unsaved)
}

/// 开一次关窗请求（旧 `closePrompt.begin`）：已有在途 → `None`（单飞）；否则返回 `(request_id, unsaved)`，
/// 调用方发 `host://close/prompt` 并安排超时（[`close_spawn_timeout`]）。
pub fn close_begin(unsaved: u32) -> Option<(u64, u32)> {
    let now = now_epoch_ms();
    let mut controller = CLOSE_CONTROLLER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    controller
        .begin(unsaved, now)
        .map(|request_id| (request_id, unsaved))
}

/// 超时兜底（旧 10s `setTimeout(finish('cancel'))`）：到点清掉匹配 `request_id` 的在途请求（窗口保留）。
pub fn close_spawn_timeout(request_id: u64) {
    let _ = std::thread::Builder::new()
        .name("feiye-close-timeout".to_string())
        .spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(
                close_confirm::CLOSE_PROMPT_TIMEOUT_MS as u64,
            ));
            let now = now_epoch_ms();
            let mut controller = CLOSE_CONTROLLER
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            let _ = controller.expire(request_id, now);
        });
}

/// `host_close_answer` 的回话路由（旧 `closePrompt.answer` + `decideCloseChoice`）：
/// 无在途/未知 → `Ignored`；`cancel` → `Stay`；`discard`/`save-all` → `Close`（调用方清计数/清 journal/发
/// `host://files/close-discarded` 后 destroy）。Tauri 枚举已净化，未知值在 app 层映射为 `Cancel`。
pub fn close_answer(choice: HostCloseAnswer) -> CloseAnswerOutcome {
    let prompt_choice = match choice {
        HostCloseAnswer::Cancel => ClosePromptChoice::Cancel,
        HostCloseAnswer::Discard => ClosePromptChoice::Discard,
        HostCloseAnswer::SaveAll => ClosePromptChoice::SaveAll,
    };
    let mut controller = CLOSE_CONTROLLER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    controller.answer(prompt_choice)
}

/// 清空关窗控制器（单测用；也供未来「应用退出」路径复位）。
pub fn close_reset() {
    let mut controller = CLOSE_CONTROLLER
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *controller = CloseController::new();
}

/// 在途关窗请求的未保存数（诊断用）。
pub fn close_pending_unsaved() -> Option<u32> {
    CLOSE_CONTROLLER
        .lock()
        .map(|controller| controller.pending_unsaved())
        .unwrap_or(None)
}

/// 关窗放行后的清理（旧 `confirmClose` 放行段）：脏计数清零 + journal 清空；`close-discarded` 事件由 app 层发。
pub fn close_finalize() {
    files_set_dirty(0);
    journal_clear();
}

/// 标题栏色值门（旧 `parseTitlebarColors`）：`rgb()/rgba()`/`#hex`，trim 后 1..=32 字符；不合法返回 `None`。
pub fn parse_titlebar_colors(color: &str, symbol_color: &str) -> Option<(String, String)> {
    fn is_color_string(value: &str) -> bool {
        let trimmed = value.trim();
        if trimmed.is_empty() || trimmed.chars().count() > 32 {
            return false;
        }
        if let Some(hex) = trimmed.strip_prefix('#') {
            return (3..=8).contains(&hex.len()) && hex.chars().all(|ch| ch.is_ascii_hexdigit());
        }
        let inner = trimmed
            .strip_prefix("rgba(")
            .or_else(|| trimmed.strip_prefix("rgb("));
        let Some(inner) = inner.and_then(|rest| rest.strip_suffix(')')) else {
            return false;
        };
        !inner.is_empty()
            && inner
                .chars()
                .all(|ch| ch.is_ascii_digit() || matches!(ch, ' ' | '.' | ',' | '%'))
    }
    if is_color_string(color) && is_color_string(symbol_color) {
        Some((color.trim().to_string(), symbol_color.trim().to_string()))
    } else {
        None
    }
}

/// 最近一次合法标题栏上报色（旧 main 的 overlay 槽；Tauri 2.11 无 Windows WCO 等价 API，只校验/暂存，不应用——票尾）。
static TITLEBAR_COLORS: Mutex<Option<(String, String)>> = Mutex::new(None);

/// `host_shell_report_titlebar`：校验并暂存颜色；不合法忽略（旧回落到当前档 tokens 再应用；本实现无槽可设，
/// 不应用，只留合法值）。返回是否被色值门收下。
pub fn report_titlebar_colors(color: &str, symbol_color: &str) -> bool {
    match parse_titlebar_colors(color, symbol_color) {
        Some(valid) => {
            let mut guard = TITLEBAR_COLORS
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            *guard = Some(valid);
            true
        }
        None => false,
    }
}

/// 最近一次合法标题栏上报（诊断/测试用）。
pub fn titlebar_colors() -> Option<(String, String)> {
    TITLEBAR_COLORS.lock().ok().and_then(|guard| guard.clone())
}

/// 诊断日志目录：`%APPDATA%\HEHYMD\logs`（mac `~/Library/Application Support/HEHYMD/logs`）；非产品平台 `None`。
pub fn diag_logs_dir() -> Option<PathBuf> {
    app_data_dir().map(|dir| dir.join("logs"))
}

fn main_logger(logs_dir: &Path) -> DiagLogger {
    DiagLogger::new(logs_dir, "main", DIAG_LOG_MAX_BYTES, DIAG_LOG_KEEP)
}

fn renderer_logger(logs_dir: &Path) -> DiagLogger {
    DiagLogger::new(logs_dir, "renderer", DIAG_LOG_MAX_BYTES, DIAG_LOG_KEEP)
}

/// main.log 落一条内部诊断（`diagEntry` 的 Rust 侧：缺省字段不进 JSON）。
pub fn diag_main_event_at(
    logs_dir: &Path,
    level: &str,
    event: &str,
    message: Option<&str>,
    extra: Option<Value>,
) {
    let mut object = serde_json::Map::new();
    object.insert("level".to_string(), Value::String(level.to_string()));
    object.insert("event".to_string(), Value::String(event.to_string()));
    if let Some(message) = message {
        object.insert("message".to_string(), Value::String(message.to_string()));
    }
    if let Some(extra) = extra {
        object.insert("extra".to_string(), extra);
    }
    main_logger(logs_dir).log(&Value::Object(object));
}

/// main.log 落一条内部诊断（真壳路径；无日志目录则 no-op）。
pub fn diag_main_event(level: &str, event: &str, message: Option<&str>, extra: Option<Value>) {
    if let Some(logs_dir) = diag_logs_dir() {
        diag_main_event_at(&logs_dir, level, event, message, extra);
    }
}

/// 平铺 `HostDiagEntry` 字段 → `Value`（Tauri 命令按名收 `{ level, event, message?, stack?, extra? }`；
/// 净化仍由 `sanitize_diag_entry` 做）。
pub fn diag_entry_value(
    level: String,
    event: String,
    message: Option<String>,
    stack: Option<String>,
    extra: Option<serde_json::Map<String, Value>>,
) -> Value {
    let mut object = serde_json::Map::new();
    object.insert("level".to_string(), Value::String(level));
    object.insert("event".to_string(), Value::String(event));
    if let Some(message) = message {
        object.insert("message".to_string(), Value::String(message));
    }
    if let Some(stack) = stack {
        object.insert("stack".to_string(), Value::String(stack));
    }
    if let Some(extra) = extra {
        object.insert("extra".to_string(), Value::Object(extra));
    }
    Value::Object(object)
}

/// `host_diag_report`（指定目录版；单测用）：坏条目整条丢弃并在 main.log 记 `diag-report-invalid`；
/// 合法条目写 renderer.log（旧 `host:diag:report` 口径）。
pub fn diag_report_at(logs_dir: &Path, entry: &Value) -> bool {
    match sanitize_diag_entry(entry) {
        Some(clean) => {
            renderer_logger(logs_dir).log(&clean);
            true
        }
        None => {
            diag_main_event_at(logs_dir, "warn", "diag-report-invalid", None, None);
            false
        }
    }
}

/// `host_diag_report`：渲染层诊断上报（火后不管；写失败只丢）。
pub fn diag_report(entry: &Value) -> bool {
    diag_logs_dir().is_some_and(|logs_dir| diag_report_at(&logs_dir, entry))
}

/// `host_diag_report_main`（指定目录版）：坏条目记 `key-probe-invalid`；合法条目写 **main.log**（旧 #W527 口径）。
pub fn diag_report_main_at(logs_dir: &Path, entry: &Value) -> bool {
    match sanitize_diag_entry(entry) {
        Some(clean) => {
            main_logger(logs_dir).log(&clean);
            true
        }
        None => {
            diag_main_event_at(logs_dir, "warn", "key-probe-invalid", None, None);
            false
        }
    }
}

/// `host_diag_report_main`：按键取证件等写 main.log（火后不管）。
pub fn diag_report_main(entry: &Value) -> bool {
    diag_logs_dir().is_some_and(|logs_dir| diag_report_main_at(&logs_dir, entry))
}

/// 内部诊断行（R4-14 md-asset 404 等）：不经白名单净化，直接写 main.log（仅宿主自己造的对象）。
pub fn diag_report_main_raw(entry: &Value) -> bool {
    diag_logs_dir().is_some_and(|logs_dir| {
        main_logger(&logs_dir).log(entry);
        true
    })
}

/// `host_diag_logs_path`：日志目录绝对路径（非产品平台返回 `""`）。
pub fn diag_logs_path() -> String {
    diag_logs_dir()
        .map(|dir| dir.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// `host_diag_open_logs`：在文件管理器中打开日志目录；返回是否成功（旧 `shell.openPath` 空串=成功）。
pub fn diag_open_logs() -> bool {
    diag_logs_dir().is_some_and(|logs_dir| open_logs_dir(&logs_dir))
}

/// 启动计时状态（旧 `createStartupTimings`；`run()` 启动时初始化，渲染层 mark 经 `host_startup_mark` 进入）。
static STARTUP_TIMINGS: Mutex<Option<StartupTimings>> = Mutex::new(None);

/// 启动计时初始化（`run()` 启动时调；无数据目录的非产品平台 no-op）。`process_started_at` 用当前时刻近似进程起点。
pub fn startup_init() {
    let Some(dir) = app_data_dir() else {
        return;
    };
    let mut guard = STARTUP_TIMINGS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *guard = Some(StartupTimings::new(dir, crate::VERSION, now_epoch_ms()));
}

/// main 侧打点（`mainLog` / `window`；已打过不覆盖）。
pub fn startup_mark_main(mark: StartupMark) {
    let now = now_epoch_ms();
    let mut guard = STARTUP_TIMINGS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(timings) = guard.as_mut() {
        timings.mark(mark, None, now);
    }
}

/// `host_startup_mark`：渲染层上报（旧 `markFromRenderer` 白名单：只认 `first-frame`/`interactive`/`document`；
/// 未知 mark 静默忽略）。`document` 带文档身份并收笔写 `startup-timings.log`。
pub fn startup_mark_from_renderer(mark: &str, doc: Option<&Value>) -> bool {
    let kind = match mark {
        "first-frame" => StartupMark::FirstFrame,
        "interactive" => StartupMark::Interactive,
        "document" => StartupMark::Document,
        _ => return false,
    };
    let now = now_epoch_ms();
    let mut guard = STARTUP_TIMINGS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(timings) = guard.as_mut() {
        timings.mark(kind, doc, now);
    }
    true
}

/// 启动计时兜底收笔（旧 60s `setTimeout(() => finish())`）：渲染层 60s 内没报 document 也把已有时刻落盘。
pub fn startup_finish() {
    let now = now_epoch_ms();
    let mut guard = STARTUP_TIMINGS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if let Some(timings) = guard.as_mut() {
        let _ = timings.finish(now);
    }
}

/// `host_appmenu_invoke` 的纯校验部分（旧 `parseMenuInvokeRequest`）：id 去空白后非空；`recent.open` 需非空 path。
pub fn validate_appmenu_request(id: &str, path: Option<&str>) -> Result<(), &'static str> {
    if id.trim().is_empty() {
        return Err("unknown-command");
    }
    if id == "recent.open" && path.map(str::trim).unwrap_or("").is_empty() {
        return Err("missing-path");
    }
    Ok(())
}

/// `host_open_external`：外链白名单（http/https/mailto）后交系统默认程序（旧 `openExternal`）。
pub fn open_external_url(url: &str) -> Result<(), String> {
    open_external(url)
}

/// `host_clipboard_read_text`：读剪贴板纯文本；空/失败返回 `""`（旧 handler 口径；不 reject）。
pub fn clipboard_read_text() -> String {
    read_clipboard_text()
}

/// `host_menu_copy_text`：写剪贴板纯文本（旧 `clipboard.writeText`）。
pub fn menu_copy_text(text: &str) -> Result<(), String> {
    write_clipboard_text(text)
}

/// `host_menu_open_path`：打开链接/图片（旧 `openPathOrExternal`：外链白名单/`file:`/本地路径）。
pub fn menu_open_path(path: &str) -> Result<(), String> {
    open_path_or_external(path)
}

/// `host_menu_show_item_in_folder`：文件管理器定位（旧 `shell.showItemInFolder`；失败静默）。
pub fn menu_show_item_in_folder(path: &str) {
    show_item_in_folder(path);
}

/// `host_menu_copy_image`：复制本地图片到剪贴板——需图片解码 + 剪贴板图片 API，尚未接线；
/// 明确 `Err`（不假装成功）。
pub fn menu_copy_image(path: &str) -> Result<(), String> {
    Err(format!(
        "host_menu_copy_image：复制图片到剪贴板尚未接线（需图片解码/剪贴板图片 API；未复制 {path}）"
    ))
}

/// `host_menu_write_clipboard_html`：当前只写 text/plain 兜底（HTML flavor 未接，票尾登记；不声称双 flavor）。
pub fn menu_write_clipboard_html(html: &str, text: &str) -> Result<(), String> {
    write_clipboard_html(html, text)
}

/// `host_menu_popup`：Tauri 2.11 无 Electron `Menu.popup` 等价物（需自绘菜单/插件）；明确 `Err`，
/// 不返回 `null` 冒充「用户取消」。
pub fn menu_popup(_items: &[fye_ipc::types::HostMenuSpec]) -> Result<Option<String>, String> {
    Err(
        "host_menu_popup：Tauri 右键菜单弹出尚未接线（需自绘菜单/插件；不冒充用户取消）"
            .to_string(),
    )
}

// ---------------------------------------------------------------------------
// R4-2：远程图代取（host_remote_image_fetch）+ 工作区监听（host_watch_sync + watch 事件）
// ---------------------------------------------------------------------------

/// host 远程图结果 → IPC `RemoteImageResult`（同形）。
pub fn ipc_remote_image_result(result: HostRemoteImageResult) -> RemoteImageResult {
    RemoteImageResult {
        ok: result.ok,
        status: result.status,
        mime: result.mime,
        bytes: result.bytes,
        reason: result.reason,
    }
}

/// `host_remote_image_fetch`：远程图代取（旧 `remoteImage.fetch` / ADR-0014）。
///
/// 真实 HTTP 客户端 = `fye_host::remote_image::ReqwestRemoteImageHttp`（reqwest blocking + rustls，禁自动重定向、
/// 无 cookies/默认 header、无系统代理；R4-2 收尾接入）。编排（入参/首跳守卫、逐跳守卫/重定向≤5/整链 30s 超时/
/// 20MiB/MIME/2xx）在 `fye_host::remote_image::fetch_remote_image`；失败一律 `ok:false` 不 reject。
/// 真机网络/DNS/CORS/二进制往返 → R4-4（Pod 用本地 std mock 服务器单测 200/302/404/MIME/超限/超时/loopback 拒绝）。
pub fn remote_image_fetch(url: &str) -> RemoteImageResult {
    // 真实 HTTP（reqwest blocking + rustls；无 cookies/自动重定向/系统代理）；编排/守卫/逐跳/超时/体积
    // 全部复用 `fye_host::remote_image::fetch_remote_image`；失败一律 `ok:false` 不 reject。
    let policy = RemoteImagePolicy::default();
    let http = match ReqwestRemoteImageHttp::new() {
        Ok(http) => http,
        Err(message) => {
            return ipc_remote_image_result(HostRemoteImageResult::network_error(&message));
        }
    };
    ipc_remote_image_result(fetch_remote_image(url, &http, &policy))
}

/// host 监听事件 → IPC `HostWatchEvent`（`kind` kebab：change/rename/unknown）。
pub fn ipc_watch_event(event: WatchEvent) -> HostWatchEvent {
    HostWatchEvent {
        path: event.path,
        kind: match event.kind {
            WatchEventKind::Change => HostWatchEventKind::Change,
            WatchEventKind::Rename => HostWatchEventKind::Rename,
            WatchEventKind::Unknown => HostWatchEventKind::Unknown,
        },
    }
}

/// 监听线程发给 app 层的消息（事件 / 降级原因）。
pub enum WatchMessage {
    Event(WatchEvent),
    Degraded(String),
}

enum WatchCommand {
    Sync(WatchTargets),
    MarkSelfWrite(String),
}

/// 工作区监听运行时（旧 `watch-session.ts` + `watch-bridge.ts` 的 Rust 对应）：后台线程每 100ms 轮询
/// `WatchSession`（`PollingWatcher` 快照对比 + 自写忽略 500ms + 去抖 250ms + 降级）；`notify` 后端未接
/// （不在 lock，不硬加）——轮询后端记「后续」。
pub struct WatchRuntime {
    tx: Sender<WatchCommand>,
}

impl WatchRuntime {
    /// 启动后台监听线程（懒起由调用方控制；线程随进程退出）。`emit` 在监听线程上同步调用。
    pub fn spawn(emit: impl Fn(WatchMessage) + Send + 'static) -> Self {
        let (tx, rx) = mpsc::channel::<WatchCommand>();
        let _ = std::thread::Builder::new()
            .name("feiye-watch".to_string())
            .spawn(move || watch_loop(rx, emit));
        Self { tx }
    }

    /// 整体替换监听面（旧 `sync`；面没变时只更新已打开文件基线）。
    pub fn sync(&self, targets: WatchTargets) {
        let _ = self.tx.send(WatchCommand::Sync(targets));
    }

    /// 登记自写（旧 `markSelfWrite`）：保存成功后调；线程在下一轮 poll 前先处理（`recv_timeout` 立刻返回）。
    pub fn mark_self_write(&self, path: &str) {
        let _ = self.tx.send(WatchCommand::MarkSelfWrite(path.to_string()));
    }
}

fn watch_loop(rx: Receiver<WatchCommand>, emit: impl Fn(WatchMessage)) {
    let mut session = WatchSession::new();
    loop {
        match rx.recv_timeout(std::time::Duration::from_millis(100)) {
            Ok(WatchCommand::Sync(targets)) => {
                if let Some(reason) = session.sync(targets) {
                    emit(WatchMessage::Degraded(reason));
                }
            }
            Ok(WatchCommand::MarkSelfWrite(path)) => {
                session.mark_self_write(&path, now_epoch_ms() as u64);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
        let (events, degraded) = session.poll(now_epoch_ms() as u64);
        for event in events {
            emit(WatchMessage::Event(event));
        }
        if let Some(reason) = degraded {
            emit(WatchMessage::Degraded(reason));
        }
    }
}

/// 真壳监听运行时（懒起：首次 `host_watch_sync` 时建；单窗口一份）。
static WATCH_RUNTIME: OnceLock<Mutex<Option<WatchRuntime>>> = OnceLock::new();

fn with_watch_runtime<R>(
    emit: impl Fn(WatchMessage) + Send + 'static,
    action: impl FnOnce(&WatchRuntime) -> R,
) -> Option<R> {
    let mut slot = WATCH_RUNTIME.get_or_init(|| Mutex::new(None)).lock().ok()?;
    if slot.is_none() {
        *slot = Some(WatchRuntime::spawn(emit));
    }
    slot.as_ref().map(action)
}

/// `host_watch_sync`（旧 `host:watch:sync`，单向）：整体替换监听面（根一层 + 已打开文件所在目录，非递归）。
/// 入参 `{ targets: { root, files } }`（对齐 `tauri-file-service.ts` 的 `watchDocs` 调用 `{ targets }`）；
/// 校验失败静默丢弃（旧 `parseWatchTargets`）。
pub fn watch_sync(targets: HostWatchTargets, emit: impl Fn(WatchMessage) + Send + 'static) {
    let host_targets = WatchTargets {
        root: targets.root,
        files: targets.files,
    };
    let _ = with_watch_runtime(emit, |runtime| runtime.sync(host_targets));
}

/// 保存成功后的自写登记（旧 `markSelfWrite`；`files_save` / `write_export_html` 写盘成功后调）。
/// 运行时未起（尚未 sync）时 no-op。
pub fn mark_self_write(path: &str) {
    if let Some(slot) = WATCH_RUNTIME.get() {
        if let Ok(guard) = slot.lock() {
            if let Some(runtime) = guard.as_ref() {
                runtime.mark_self_write(path);
            }
        }
    }
}

/// 首帧启动对象（M4 裁定 ①）：`window.__FEIYE_BOOT__` 的 JSON 形状。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BootPayload {
    /// `'win32' | 'darwin' | 'linux'`（`std::env::consts::OS` 映射）。
    pub platform: String,
    /// 启动瞬间 `settings_snapshot()` 原文（`null` = 没有配置文件）；前端 `parseSettings` 归一后消费。
    pub settings: Option<String>,
    /// Mica 握手值（旧 `MICA_ARGV_FLAG`）：true 才置 `data-mica='on'`。
    pub mica: bool,
}

/// 构造首帧启动对象（纯逻辑；`settings` 原文按 JSON 转义，注入脚本由 [`boot_script`] 生成）。
pub fn boot_payload(platform: &str, settings: Option<&str>, mica: bool) -> BootPayload {
    BootPayload {
        platform: platform.to_string(),
        settings: settings.map(str::to_string),
        mica,
    }
}

/// Mica 握手值（旧 Electron：`win32` 且 Windows build ≥ 22621 才 true）。
///
/// R4-1a 先恒 `false`：旧 MICA 标记的等价物是 `win32 && build≥22621`，Rust `window_runtime`
/// 当前对 Windows 无条件尝试 `Effect::Mica`（无 build 判定，可见性未真机验证）；在真机验证前
/// 不冒充「Mica 实际生效」，故 boot 恒 false（前端不置 `data-mica='on'`）。真机确认后按实际回填
/// （R4-1c/真机格）。
pub fn boot_mica() -> bool {
    false
}

/// 构造首帧注入脚本（Tauri `initialization_script`，在页面脚本前执行）：
/// 只读 `window.__FEIYE_BOOT__ = { platform, settings, mica }`。
///
/// 用 `Object.defineProperty(..., { writable: false, configurable: false })` + `Object.freeze`
/// 双重只读；值走 `serde_json::to_string` 转义（`settings` 原文里的引号/反斜杠/控制字符/中文安全）。
pub fn boot_script(platform: &str, settings: Option<&str>, mica: bool) -> String {
    let payload = boot_payload(platform, settings, mica);
    let json = serde_json::to_string(&payload)
        .unwrap_or_else(|_| r#"{"platform":"linux","settings":null,"mica":false}"#.to_string());
    format!(
        "Object.defineProperty(window, \"__FEIYE_BOOT__\", {{ value: Object.freeze({json}), writable: false, configurable: false, enumerable: true }});"
    )
}

/// 真壳启动首帧注入脚本：先做旧 `md-studio` 目录迁移（幂等），再取启动瞬间 `settings_snapshot()` 原文。
pub fn initial_boot_script() -> String {
    let _ = migrate_legacy_user_data_if_needed();
    let snapshot = settings_snapshot();
    boot_script(platform_name(), snapshot.as_deref(), boot_mica())
}

/// 启动参数里的文档路径（对齐旧 `shared/argv.ts` 的 `extractDocumentPath`，R1-5）。
///
/// - 跳过 `args[0]`（可执行文件本身）、空串、`.`、`-` 开头（`--inspect` / macOS `-psn_*` 等开关）；
/// - 扩展名按旧 `DOCUMENT_OPEN`（md/markdown/mdown/mdx/txt，大小写不敏感）；只认第一个文档；
/// - 绝对路径：Windows 盘符（`C:\` / `C:/`）、UNC（`\\`）、POSIX（`/` 开头）都认，原样返回；
/// - 相对路径：按旧 `joinPath` 拼 `cwd`（分隔符跟 cwd 走：POSIX 形态用 `/`，其余用 `\`）。
pub fn extract_document_path(args: &[String], cwd: &Path) -> Option<PathBuf> {
    for arg in args.iter().skip(1) {
        if arg.is_empty() || arg == "." || arg.starts_with('-') {
            continue;
        }
        if !is_document_open(arg) {
            continue;
        }
        return Some(if is_absolute_path(arg) {
            PathBuf::from(arg)
        } else {
            join_path(cwd, arg)
        });
    }
    None
}

/// 旧 `DOCUMENT_OPEN = /\.(?:md|markdown|mdown|mdx|txt)$/i`：大小写不敏感的后缀判定。
fn is_document_open(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    OPEN_FILTER_EXTENSIONS
        .iter()
        .any(|ext| lower.ends_with(&format!(".{ext}")))
}

/// 绝对路径判定（旧 `argv.ts` m1-296）：Windows 盘符 / UNC + POSIX `/` 都认。
fn is_absolute_path(path: &str) -> bool {
    let bytes = path.as_bytes();
    if path.starts_with('/') || path.starts_with("\\\\") {
        return true;
    }
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
}

/// 拼 cwd 与相对文件名（旧 `joinPath`）：分隔符跟 cwd 走，POSIX 形态（`/` 开头且不夹反斜杠）用 `/`，
/// 其余（Windows 盘符/UNC/纯相对目录）用 `\`；cwd 为空原样返回。
fn join_path(dir: &Path, name: &str) -> PathBuf {
    let dir = dir.to_string_lossy();
    if dir.is_empty() {
        return PathBuf::from(name);
    }
    if dir.ends_with('\\') || dir.ends_with('/') {
        return PathBuf::from(format!("{dir}{name}"));
    }
    let sep = if dir.starts_with('/') && !dir.contains('\\') {
        '/'
    } else {
        '\\'
    };
    PathBuf::from(format!("{dir}{sep}{name}"))
}

/// 启动文件槽：真壳启动时解析 argv 存一次，`host_files_initial` 消费一次。
pub type InitialDocumentSlot = Mutex<Option<PathBuf>>;

/// 从槽里取走启动文件路径（只消费一次；之后恒 `None`）。
pub fn take_initial_document(slot: &InitialDocumentSlot) -> Option<PathBuf> {
    slot.lock().ok().and_then(|mut guard| guard.take())
}

/// 消费启动文件槽并读盘：首次取走路径并 `files_read`；读失败返回 `None`（槽已清空，不重试）；
/// 槽为空/已消费返回 `None`。真壳 `host_files_initial` 调这个（只消费一次语义）。
pub fn read_initial_document(slot: &InitialDocumentSlot) -> Option<HostFileContent> {
    let path = take_initial_document(slot)?;
    files_read(&path.to_string_lossy()).ok()
}

/// second-instance 的启动文件（R3-13）：按旧 `main/index.ts` 的 `second-instance` 口径，
/// 用二次实例的 argv + workingDirectory 解析文档路径并读盘；无文档/读失败返回 `None`
/// （调用方仍会聚焦已有窗口；读失败不推空事件）。纯逻辑，Linux 单测可跑。
pub fn second_instance_document(args: &[String], cwd: &Path) -> Option<HostFileContent> {
    let path = extract_document_path(args, cwd)?;
    files_read(&path.to_string_lossy()).ok()
}

/// 非真壳占位：Linux 占位分支不消费启动文件，恒 `None`（真壳走 `read_initial_document` + 状态槽）。
///
/// 真壳（Windows/macOS）在 `tauri_shell::run` 启动时用 [`extract_document_path`] 解析 argv 存槽；
/// macOS `open-file` Apple Event 仍未接（R1-5 后续）。
pub fn files_initial() -> Option<HostFileContent> {
    None
}

/// 未保存标签计数（旧 `host:files:set-dirty` 的宿主侧记账；关窗确认 R1-2 接线前只保存、不消费）。
static DIRTY_COUNT: AtomicU32 = AtomicU32::new(0);

/// `host_files_set_dirty`：单向无返回 command；记下未保存标签数量（旧 `sanitizeDirtyCount` 净化在 M1 后续补）。
pub fn files_set_dirty(count: u32) {
    DIRTY_COUNT.store(count, Ordering::Relaxed);
}

/// 当前未保存标签计数（M1 占位：供关窗确认接线与单测读取）。
pub fn dirty_count() -> u32 {
    DIRTY_COUNT.load(Ordering::Relaxed)
}

/// `host_outline_build`（旧 `host:outline:build`；R3-2 Rust 解析接线）：
/// `fye_md_core` 整篇解析 + `build_outline` → `OutlineData`（旧 `packages/host/src/outline.ts`
/// 的 `buildOutlineData` 逐字段对齐：key=`tabId:id`、from/to UTF-16 offset、flat DFS 前序、
/// empty=`document-empty`/`no-headings`/`ready`；`loading` 只归渲染层调度器，本函数不产出）。
pub fn outline_data(tab_id: &str, text: &str) -> OutlineData {
    if text.trim().is_empty() {
        return OutlineData {
            tab_id: tab_id.to_string(),
            roots: Vec::new(),
            flat: Vec::new(),
            empty: OutlineEmptyState::DocumentEmpty,
        };
    }
    let parsed = parse_document(text);
    let nodes = build_outline(&parsed.ast);
    let mut flat: Vec<OutlineEntry> = Vec::new();
    let roots: Vec<OutlineEntry> = nodes
        .iter()
        .map(|node| to_outline_entry(tab_id, node, 0, &mut flat))
        .collect();
    let empty = if flat.is_empty() {
        OutlineEmptyState::NoHeadings
    } else {
        OutlineEmptyState::Ready
    };
    OutlineData {
        tab_id: tab_id.to_string(),
        roots,
        flat,
        empty,
    }
}

/// 大纲节点映射（旧 `toEntry`）：key=`tabId:id`、depth 从 0 起、flat 先父后子（DFS 前序＝文档顺序）。
fn to_outline_entry(
    tab_id: &str,
    node: &OutlineNode,
    depth: u32,
    flat: &mut Vec<OutlineEntry>,
) -> OutlineEntry {
    let entry = OutlineEntry {
        key: format!("{tab_id}:{}", node.id),
        id: node.id.clone(),
        level: u32::from(node.level),
        text: node.text.clone(),
        from: node.from,
        to: node.to,
        depth,
        children: Vec::new(),
    };
    // 先占位再回填：flat 的文档顺序要求父节点先入表（旧 toEntry 同口径）
    flat.push(entry.clone());
    let children = node
        .children
        .iter()
        .map(|child| to_outline_entry(tab_id, child, depth + 1, flat))
        .collect();
    OutlineEntry { children, ..entry }
}

/// 已注册的 command 名（与 `lib.rs::tauri_shell` 的 `generate_handler!` 一一对应；
/// Linux 单测核对它们在 `fye_ipc::COMMANDS` 里）。R4-1a：9→16（settings read/write/flush +
/// journal read/write/clear/flush）。
pub const REGISTERED_COMMANDS: &[&str] = &[
    fye_ipc::commands::DESCRIBE,
    fye_ipc::commands::files::OPEN,
    fye_ipc::commands::files::READ,
    fye_ipc::commands::files::SAVE,
    fye_ipc::commands::files::SAVE_HTML,
    fye_ipc::commands::files::INITIAL,
    fye_ipc::commands::files::SET_DIRTY,
    fye_ipc::commands::outline::BUILD,
    fye_ipc::commands::settings::SNAPSHOT,
    fye_ipc::commands::settings::READ,
    fye_ipc::commands::settings::WRITE,
    fye_ipc::commands::settings::FLUSH,
    fye_ipc::commands::journal::READ,
    fye_ipc::commands::journal::WRITE,
    fye_ipc::commands::journal::CLEAR,
    fye_ipc::commands::journal::FLUSH,
    fye_ipc::commands::attachment::SAVE,
    fye_ipc::commands::attachment::IMPORT,
    fye_ipc::commands::attachment::READ_CLIPBOARD_IMAGE,
    fye_ipc::commands::assets::SYNC,
    fye_ipc::commands::search::START,
    fye_ipc::commands::search::CANCEL,
    fye_ipc::commands::workspace::CHOOSE,
    fye_ipc::commands::workspace::SCAN,
    fye_ipc::commands::workspace::READ,
    fye_ipc::commands::workspace::SET_ROOT,
    fye_ipc::commands::workspace::CREATE_FILE,
    fye_ipc::commands::workspace::CREATE_FOLDER,
    fye_ipc::commands::workspace::RENAME,
    fye_ipc::commands::workspace::TRASH,
    fye_ipc::commands::workspace::DELETE_HARD,
    fye_ipc::commands::close::ANSWER,
    fye_ipc::commands::appmenu::INVOKE,
    fye_ipc::commands::window::IS_FULLSCREEN,
    fye_ipc::commands::shell::REPORT_TITLEBAR,
    fye_ipc::commands::menu::POPUP,
    fye_ipc::commands::menu::COPY_TEXT,
    fye_ipc::commands::menu::OPEN_PATH,
    fye_ipc::commands::menu::SHOW_ITEM_IN_FOLDER,
    fye_ipc::commands::menu::COPY_IMAGE,
    fye_ipc::commands::menu::WRITE_CLIPBOARD_HTML,
    fye_ipc::commands::diag::REPORT,
    fye_ipc::commands::diag::REPORT_MAIN,
    fye_ipc::commands::diag::OPEN_LOGS,
    fye_ipc::commands::diag::LOGS_PATH,
    fye_ipc::commands::startup::MARK,
    fye_ipc::commands::app::VERSION,
    fye_ipc::commands::OPEN_EXTERNAL,
    fye_ipc::commands::clipboard::READ_TEXT,
    fye_ipc::commands::remote_image::FETCH,
    fye_ipc::commands::watch::SYNC,
];

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::time::Duration;

    static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

    struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "fye-app-{tag}-{}-{}",
                std::process::id(),
                NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).expect("创建测试临时目录");
            Self { path }
        }

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn describe_matches_old_host_info_shape() {
        let info = describe();
        assert_eq!(info.name, "扉页");
        assert_eq!(info.version, "2.0.11");
        assert_eq!(info.platform, platform_name());
        assert!(["win32", "darwin", "linux"].contains(&info.platform.as_str()));
    }

    #[test]
    fn registered_commands_are_contract_names() {
        assert_eq!(REGISTERED_COMMANDS.len(), 51);
        for name in REGISTERED_COMMANDS {
            assert!(fye_ipc::is_command(name), "未登记的 command：{name}");
        }
        assert_eq!(
            REGISTERED_COMMANDS,
            &[
                "host_describe",
                "host_files_open",
                "host_files_read",
                "host_files_save",
                "host_files_save_html",
                "host_files_initial",
                "host_files_set_dirty",
                "host_outline_build",
                "host_settings_snapshot",
                "host_settings_read",
                "host_settings_write",
                "host_settings_flush",
                "host_journal_read",
                "host_journal_write",
                "host_journal_clear",
                "host_journal_flush",
                "host_attachment_save",
                "host_attachment_import",
                "host_attachment_read_clipboard_image",
                "host_assets_sync",
                "host_search_start",
                "host_search_cancel",
                "host_workspace_choose",
                "host_workspace_scan",
                "host_workspace_read",
                "host_workspace_set_root",
                "host_workspace_create_file",
                "host_workspace_create_folder",
                "host_workspace_rename",
                "host_workspace_trash",
                "host_workspace_delete_hard",
                "host_close_answer",
                "host_appmenu_invoke",
                "host_window_is_fullscreen",
                "host_shell_report_titlebar",
                "host_menu_popup",
                "host_menu_copy_text",
                "host_menu_open_path",
                "host_menu_show_item_in_folder",
                "host_menu_copy_image",
                "host_menu_write_clipboard_html",
                "host_diag_report",
                "host_diag_report_main",
                "host_diag_open_logs",
                "host_diag_logs_path",
                "host_startup_mark",
                "host_app_version",
                "host_open_external",
                "host_clipboard_read_text",
                "host_remote_image_fetch",
                "host_watch_sync",
            ]
        );
    }

    /// R3-2：`outline_data` 对齐旧 `packages/host/src/outline.ts` 的 `buildOutlineData`（M1-64）。
    /// 旧 `packages/host/src/outline.test.ts` 的期望逐条搬：空文本 `document-empty`（不解析）、
    /// 有内容没标题 `no-headings`、有标题 `ready`、永不产出 `loading`（只归渲染层调度器）、
    /// from/to 是相对输入文本的 UTF-16 offset。
    #[test]
    fn outline_data_matches_old_host_engine_shape() {
        use fye_ipc::outline::OutlineEmptyState;
        for text in ["", "   \n \n"] {
            let view = outline_data("t1", text);
            assert_eq!(view.tab_id, "t1");
            assert!(view.roots.is_empty());
            assert!(view.flat.is_empty());
            assert_eq!(view.empty, OutlineEmptyState::DocumentEmpty);
        }
        assert_eq!(
            outline_data("t1", "只有正文\n").empty,
            OutlineEmptyState::NoHeadings
        );
        let view = outline_data("t1", "# 甲\n\n正文\n");
        assert_eq!(view.empty, OutlineEmptyState::Ready);
        assert_eq!(
            view.flat.iter().map(|e| e.key.as_str()).collect::<Vec<_>>(),
            vec!["t1:甲"]
        );
        // 永不产出 loading（只归渲染层调度器）
        for text in ["", "# 甲\n", "正文\n"] {
            assert_ne!(outline_data("t1", text).empty, OutlineEmptyState::Loading);
        }
        // from/to 是相对输入文本的 UTF-16 offset（跳转只喂 from）
        let view = outline_data("t1", "# 甲\n\n## 乙\n");
        assert_eq!(
            view.flat.iter().map(|e| e.from).collect::<Vec<_>>(),
            vec![0, 5]
        );
        assert_eq!(
            view.flat.iter().map(|e| e.to).collect::<Vec<_>>(),
            vec![3, 9]
        );
    }

    /// R3-2：嵌套 key/depth/flat 顺序（DFS 前序＝父先入表；旧 `toEntry` 同口径）。
    #[test]
    fn outline_data_nested_flat_order_and_depth() {
        let view = outline_data("t9", "# 一\n\n### 三\n\n## 二\n");
        assert_eq!(view.roots.len(), 1);
        let root = &view.roots[0];
        assert_eq!(root.key, "t9:一");
        assert_eq!(root.id, "一");
        assert_eq!(root.depth, 0);
        assert_eq!(root.children.len(), 2);
        assert_eq!(root.children[0].key, "t9:三");
        assert_eq!(root.children[0].depth, 1);
        assert_eq!(root.children[1].key, "t9:二");
        assert_eq!(
            view.flat.iter().map(|e| e.key.as_str()).collect::<Vec<_>>(),
            vec!["t9:一", "t9:三", "t9:二"]
        );
        assert_eq!(
            view.flat.iter().map(|e| e.depth).collect::<Vec<_>>(),
            vec![0, 1, 1]
        );
        // key = tabId + ':' + id：同一文档换 tabId 不串标签
        assert_eq!(outline_data("t2", "# 一\n").flat[0].key, "t2:一");
    }

    /// R3-2：重复标题追加 `-1`/`-2`；空标题不进树但占 id 位（与导出共用 `heading_ids`）。
    #[test]
    fn outline_data_duplicate_and_empty_headings_match_old_slugger() {
        let view = outline_data("t1", "# A\n\n# A\n");
        assert_eq!(
            view.flat.iter().map(|e| e.key.as_str()).collect::<Vec<_>>(),
            vec!["t1:a", "t1:a-1"]
        );
        let view = outline_data("t1", "# \n\n## B\n");
        assert_eq!(
            view.flat.iter().map(|e| e.key.as_str()).collect::<Vec<_>>(),
            vec!["t1:b"]
        );
    }

    /// R3-2：offset 是 UTF-16 码元（与 JS 字符串索引同口径；emoji 占 2）。
    #[test]
    fn outline_data_offsets_are_utf16() {
        // "正文😀" = 2 + 2 码元；"\n\n" = 2 → 标题起点 6；"# 标题" 占 4 码元 → to 10
        let view = outline_data("t1", "正文😀\n\n# 标题\n");
        assert_eq!(view.flat[0].from, 6);
        assert_eq!(view.flat[0].to, 10);
    }

    /// R3-2 对拍（Architect 验收建议）：Rust `outline_data` ≡ 旧 TS `buildOutlineData`。
    /// 输入取 `crates/md-core/tests/oracle/snapshots/inputs/<case>.json` 原文，期望树取旧 TS 生成的
    /// `outline/<case>.json`（`buildOutline` 输出，R2-1/R2-3 已 34/34 0 diff）；再按旧
    /// `packages/host/src/outline.ts` 的规则独立算 flat DFS 前序 / key / depth / empty 对拍。
    #[test]
    fn outline_data_matches_ts_oracle_snapshots() {
        use fye_ipc::outline::OutlineEmptyState;
        use serde_json::Value;

        fn tree_of(node: &Value) -> Value {
            let mut obj = serde_json::Map::new();
            obj.insert("id".into(), node["id"].clone());
            obj.insert("level".into(), node["level"].clone());
            obj.insert("text".into(), node["text"].clone());
            obj.insert("from".into(), node["from"].clone());
            obj.insert("to".into(), node["to"].clone());
            obj.insert(
                "children".into(),
                Value::Array(
                    node["children"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .map(tree_of)
                        .collect(),
                ),
            );
            Value::Object(obj)
        }

        fn walk(nodes: &[Value], tab: &str, depth: u32, out: &mut Vec<(String, u32, String)>) {
            for node in nodes {
                let id = node["id"].as_str().unwrap();
                out.push((format!("{tab}:{id}"), depth, id.to_string()));
                walk(node["children"].as_array().unwrap(), tab, depth + 1, out);
            }
        }

        let snapshots = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../crates/md-core/tests/oracle/snapshots");
        let inputs_dir = snapshots.join("inputs");
        let outline_dir = snapshots.join("outline");
        let mut entries: Vec<PathBuf> = fs::read_dir(&inputs_dir)
            .expect("读 oracle inputs 目录")
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.path())
            .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
            .collect();
        entries.sort();

        let mut checked = 0usize;
        for path in entries {
            let input_doc: Value =
                serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
            let case = input_doc["case"].as_str().unwrap();
            let text = input_doc["input"].as_str().unwrap();
            let Ok(snapshot_raw) = fs::read_to_string(outline_dir.join(format!("{case}.json")))
            else {
                continue;
            };
            let snapshot: Value = serde_json::from_str(&snapshot_raw).unwrap();
            let expected_outline = snapshot["expected"]["outline"].as_array().unwrap();

            let view = outline_data("t1", text);
            let got = serde_json::to_value(&view).unwrap();
            let got_tree: Vec<Value> = got["roots"]
                .as_array()
                .unwrap()
                .iter()
                .map(tree_of)
                .collect();
            let expected_tree: Vec<Value> = expected_outline.iter().map(tree_of).collect();
            assert_eq!(
                Value::Array(got_tree),
                Value::Array(expected_tree),
                "case {case}：树与 oracle 不一致"
            );

            // 独立按旧 `buildOutlineData` 规则算 flat（DFS 前序＝父先入表）/ key / depth
            let mut expected_flat: Vec<(String, u32, String)> = Vec::new();
            walk(expected_outline, "t1", 0, &mut expected_flat);
            let got_flat: Vec<(String, u32, String)> = view
                .flat
                .iter()
                .map(|entry| (entry.key.clone(), entry.depth, entry.id.clone()))
                .collect();
            assert_eq!(got_flat, expected_flat, "case {case}：flat 与旧规则不一致");

            let expected_empty = if text.trim().is_empty() {
                OutlineEmptyState::DocumentEmpty
            } else if expected_outline.is_empty() {
                OutlineEmptyState::NoHeadings
            } else {
                OutlineEmptyState::Ready
            };
            assert_eq!(view.empty, expected_empty, "case {case}：empty 不一致");
            checked += 1;
        }
        assert!(checked >= 25, "应至少对拍 25 例，实际 {checked}");
    }

    /// R3-2：序列化形状＝旧 `OutlineData`（camelCase；`empty` kebab-case）。
    #[test]
    fn outline_data_serializes_like_old_ipc_shape() {
        let value = serde_json::to_value(outline_data("t1", "# 甲\n")).unwrap();
        assert_eq!(value["tabId"], "t1");
        assert_eq!(value["empty"], "ready");
        assert_eq!(value["flat"][0]["key"], "t1:甲");
        assert_eq!(value["roots"][0]["children"], serde_json::json!([]));
        assert_eq!(value["roots"][0]["from"], 0);
    }

    #[test]
    fn initial_file_is_none_and_dirty_count_is_tracked() {
        assert!(files_initial().is_none(), "M1 最小实现：无启动文件");
        files_set_dirty(3);
        assert_eq!(dirty_count(), 3);
        files_set_dirty(0);
        assert_eq!(dirty_count(), 0);
    }

    #[test]
    fn read_then_save_roundtrips_and_reports_mtime() {
        let dir = TempDir::new("read-save");
        let path = dir.path().join("a.md");
        fs::write(&path, "old").unwrap();
        let read = files_read(path.to_str().unwrap()).unwrap();
        assert_eq!(read.name, "a.md");
        assert_eq!(read.text, "old");
        assert!(read.mtime_ms.unwrap() > 0.0);

        let saved = files_save(&FilesSaveInput {
            path: Some(path.to_string_lossy().into_owned()),
            suggested_name: "a.md".into(),
            text: "new".into(),
            expected_mtime_ms: read.mtime_ms,
        })
        .unwrap();
        match saved {
            HostSaveOutcome::Saved { file } => {
                assert_eq!(file.name, "a.md");
                assert_eq!(file.path, path.to_string_lossy());
                assert!(file.mtime_ms.unwrap() >= read.mtime_ms.unwrap());
            }
            other => panic!("期望 Saved，得到 {other:?}"),
        }
        assert_eq!(files_read(path.to_str().unwrap()).unwrap().text, "new");
    }

    #[test]
    fn save_conflict_does_not_touch_disk() {
        let dir = TempDir::new("save-conflict");
        let path = dir.path().join("a.md");
        fs::write(&path, "disk").unwrap();
        let outcome = files_save(&FilesSaveInput {
            path: Some(path.to_string_lossy().into_owned()),
            suggested_name: "a.md".into(),
            text: "mine".into(),
            expected_mtime_ms: Some(0.0),
        })
        .unwrap();
        assert!(matches!(outcome, HostSaveOutcome::Conflict { .. }));
        assert_eq!(fs::read_to_string(&path).unwrap(), "disk");
    }

    #[test]
    fn save_without_path_is_explicit_error_not_fake_cancel() {
        let error = files_save(&FilesSaveInput {
            path: None,
            suggested_name: "未命名.md".into(),
            text: "x".into(),
            expected_mtime_ms: None,
        })
        .unwrap_err();
        assert!(error.contains("另存为对话框尚未接线"), "{error}");
    }

    #[test]
    fn open_minimal_semantics_reads_file_or_returns_none() {
        let dir = TempDir::new("open");
        let path = dir.path().join("a.md");
        fs::write(&path, "hello").unwrap();
        assert!(files_open(None).unwrap().is_none());
        assert!(
            files_open(Some(dir.path().to_str().unwrap()))
                .unwrap()
                .is_none()
        );
        assert!(
            files_open(Some(dir.path().join("missing.md").to_str().unwrap()))
                .unwrap()
                .is_none()
        );
        let opened = files_open(Some(path.to_str().unwrap())).unwrap().unwrap();
        assert_eq!(opened.name, "a.md");
        assert_eq!(opened.text, "hello");
    }

    #[test]
    fn settings_snapshot_reads_raw_or_none() {
        let dir = TempDir::new("settings");
        let path = dir.path().join("settings.json");
        assert_eq!(settings_snapshot_at(&path), None);
        fs::write(&path, r#"{"version":3}"#).unwrap();
        assert_eq!(
            settings_snapshot_at(&path).as_deref(),
            Some(r#"{"version":3}"#)
        );
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn app_data_dir_is_none_on_non_product_linux() {
        assert!(app_data_dir().is_none());
        assert!(settings_path().is_none());
        assert!(settings_snapshot().is_none());
    }

    fn argv(list: &[&str]) -> Vec<String> {
        list.iter().map(|item| (*item).to_string()).collect()
    }

    #[test]
    fn extract_document_path_skips_exe_flags_and_non_documents() {
        let cwd = Path::new("C:\\work");
        assert_eq!(extract_document_path(&argv(&[]), cwd), None);
        assert_eq!(extract_document_path(&argv(&["Feiye.exe"]), cwd), None);
        // args[0] 本身是 .md 也不认（它永远是可执行文件位）
        assert_eq!(extract_document_path(&argv(&["a.md"]), cwd), None);
        assert_eq!(
            extract_document_path(
                &argv(&[
                    "Feiye.exe",
                    "",
                    ".",
                    "--inspect",
                    "-psn_0_123",
                    "a.png",
                    "b.md"
                ]),
                cwd
            ),
            Some(PathBuf::from("C:\\work\\b.md"))
        );
    }

    #[test]
    fn extract_document_path_keeps_windows_unc_and_posix_absolute_paths() {
        let cwd = Path::new("C:\\work");
        let windows = "C:\\Users\\me\\我的 笔记.MD";
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", windows]), cwd),
            Some(PathBuf::from(windows))
        );
        let forward = "C:/docs/a.markdown";
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", forward]), cwd),
            Some(PathBuf::from(forward))
        );
        let unc = "\\\\server\\share\\a.mdx";
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", unc]), cwd),
            Some(PathBuf::from(unc))
        );
        // mac 双击/命令行：POSIX 绝对路径不能再拼 cwd（旧 m1-296）
        let posix = "/Users/me/notes/a.txt";
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", posix]), Path::new("/Users/me")),
            Some(PathBuf::from(posix))
        );
    }

    #[test]
    fn extract_document_path_joins_relative_paths_with_cwd_separator() {
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", "notes\\a.md"]), Path::new("C:\\work")),
            Some(PathBuf::from("C:\\work\\notes\\a.md"))
        );
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", "notes/a.md"]), Path::new("C:\\work\\")),
            Some(PathBuf::from("C:\\work\\notes/a.md"))
        );
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", "notes/a.md"]), Path::new("/home/me")),
            Some(PathBuf::from("/home/me/notes/a.md"))
        );
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", "a.md"]), Path::new("")),
            Some(PathBuf::from("a.md"))
        );
    }

    #[test]
    fn extract_document_path_matches_extensions_case_insensitively_and_takes_first() {
        let cwd = Path::new("/home/me");
        for name in [
            "a.md",
            "a.MD",
            "a.Markdown",
            "a.MDOWN",
            "a.mdx",
            "a.TXT",
            "带 空格 的.md",
        ] {
            assert!(
                extract_document_path(&argv(&["Feiye.exe", name]), cwd).is_some(),
                "{name} 应被认作文档"
            );
        }
        for name in ["a.png", "a.md.bak", "a", "md", "a.markdownx"] {
            assert_eq!(
                extract_document_path(&argv(&["Feiye.exe", name]), cwd),
                None,
                "{name} 不应被认作文档"
            );
        }
        assert_eq!(
            extract_document_path(&argv(&["Feiye.exe", "first.md", "second.md"]), cwd),
            Some(PathBuf::from("/home/me/first.md")),
            "只认第一个文档（Windows 文件关联一次只传一个）"
        );
    }

    #[test]
    fn initial_document_slot_is_consumed_once() {
        let dir = TempDir::new("initial");
        let path = dir.path().join("启动 笔记.MD");
        fs::write(&path, "# 标题").unwrap();
        let slot: InitialDocumentSlot = Mutex::new(Some(path));
        let first = read_initial_document(&slot).expect("首次应读到启动文件");
        assert_eq!(first.name, "启动 笔记.MD");
        assert_eq!(first.text, "# 标题");
        assert!(read_initial_document(&slot).is_none(), "只消费一次");
        assert!(take_initial_document(&slot).is_none(), "槽已清空");
    }

    #[test]
    fn write_export_html_is_atomic_and_has_no_mtime_baseline() {
        let dir = TempDir::new("save-html");
        let path = dir.path().join("导出 笔记.html");
        let first = write_export_html(&path, "<!doctype html><p>一</p>").unwrap();
        assert_eq!(first.name, "导出 笔记.html");
        assert_eq!(first.path, path.to_string_lossy());
        assert_eq!(
            first.mtime_ms, None,
            "派生文件不带 mtime 基线（旧 saveHtmlDocument 口径）"
        );
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "<!doctype html><p>一</p>"
        );
        // 另存为可覆盖已有文件（永远弹框，不原地比对）
        let second = write_export_html(&path, "<!doctype html><p>二</p>").unwrap();
        assert_eq!(second.mtime_ms, None);
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            "<!doctype html><p>二</p>"
        );
        // 写盘失败（父目录不存在）返回明确错误，不 panic
        let bad = dir.path().join("missing-dir").join("x.html");
        assert!(write_export_html(&bad, "x").is_err());
    }

    #[test]
    fn second_instance_document_parses_argv_with_cwd_and_reads() {
        let dir = TempDir::new("second-instance");
        let path = dir.path().join("二次 打开.md");
        fs::write(&path, "# 二次启动").unwrap();
        // 相对路径按 second-instance 的 workingDirectory 解析（旧 second-instance(argv, workingDirectory)）
        let relative = argv(&["Feiye.exe", "二次 打开.md"]);
        let file = second_instance_document(&relative, dir.path()).expect("应读到二次启动文档");
        assert_eq!(file.name, "二次 打开.md");
        assert_eq!(file.text, "# 二次启动");
        // 绝对路径原样读
        let absolute = argv(&["Feiye.exe", &path.to_string_lossy()]);
        assert_eq!(
            second_instance_document(&absolute, Path::new("C:\\unrelated")).map(|f| f.text),
            Some("# 二次启动".to_string())
        );
        // 无文档参数（只聚焦窗口）：None；不存在的文档：None
        assert!(second_instance_document(&argv(&["Feiye.exe"]), dir.path()).is_none());
        assert!(
            second_instance_document(&argv(&["Feiye.exe", "missing.md"]), dir.path()).is_none()
        );
        assert!(
            second_instance_document(&argv(&["Feiye.exe", "--inspect", "a.png"]), dir.path())
                .is_none()
        );
    }

    #[test]
    fn initial_document_read_failure_returns_none_and_clears_slot() {
        let dir = TempDir::new("initial-missing");
        let slot: InitialDocumentSlot = Mutex::new(Some(dir.path().join("missing.md")));
        assert!(read_initial_document(&slot).is_none());
        assert!(take_initial_document(&slot).is_none(), "读失败也已消费");
        let empty: InitialDocumentSlot = Mutex::new(None);
        assert!(read_initial_document(&empty).is_none());
    }

    /// R4-1a：`host_settings_read` 旧 `host:settings:read` 语义（raw=归一后序列化 + problem 诊断）。
    #[test]
    fn settings_read_returns_normalized_raw_and_problem() {
        let dir = TempDir::new("settings-read");
        let path = dir.path().join("HEHYMD").join("settings.json");
        // 没有文件：默认值 + empty
        let read = settings_read_at(&path, "win32").unwrap();
        assert_eq!(read.problem, IpcSettingsProblem::Empty);
        let raw = read.raw.expect("read 恒回归一后原文");
        assert!(raw.contains(r#""style":"outlook""#), "{raw}");
        assert!(raw.contains(r#""width":300"#), "{raw}");
        assert!(!path.exists(), "读不建文件");

        // v1 文件：problem=migrated，raw 归一为 v3
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(
            &path,
            r#"{"version":1,"sidebar":{"width":412,"collapsed":true}}"#,
        )
        .unwrap();
        let read = settings_read_at(&path, "win32").unwrap();
        assert_eq!(read.problem, IpcSettingsProblem::Migrated);
        let raw = read.raw.unwrap();
        assert!(raw.contains(r#""version":3"#), "{raw}");
        assert!(raw.contains(r#""width":412"#), "{raw}");
        // 读不写盘（迁移由启动/migrate_if_needed 负责）
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            r#"{"version":1,"sidebar":{"width":412,"collapsed":true}}"#
        );

        // v3 坏字段 → partial，字段逐项兜底
        fs::write(
            &path,
            r#"{"version":3,"sidebar":{"width":300},"theme":"solarized","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}"#,
        )
        .unwrap();
        let read = settings_read_at(&path, "win32").unwrap();
        assert_eq!(read.problem, IpcSettingsProblem::Partial);
        assert!(read.raw.unwrap().contains(r#""theme":"system""#));

        // 损坏 → corrupt + 默认值；原文件保留
        fs::write(&path, "{bad").unwrap();
        let read = settings_read_at(&path, "win32").unwrap();
        assert_eq!(read.problem, IpcSettingsProblem::Corrupt);
        assert!(read.raw.unwrap().contains(r#""style":"outlook""#));
        assert_eq!(fs::read_to_string(&path).unwrap(), "{bad");
    }

    /// R4-1a：`host_settings_write` = 旧 `applySettingsPayload`；坏载荷拒绝且不动盘；flush 吞错。
    #[test]
    fn settings_write_normalizes_rejects_and_flush_swallows() {
        let dir = TempDir::new("settings-write");
        let path = dir.path().join("HEHYMD").join("settings.json");
        // 合法载荷：归一（夹字号/补默认组/强制 v3）并原子写
        let written = settings_write_at(
            &path,
            r#"{"version":3,"theme":"dark","editor":{"fontSize":999}}"#,
        )
        .unwrap();
        assert!(written.contains(r#""version":3"#), "{written}");
        assert!(written.contains(r#""theme":"dark""#), "{written}");
        assert!(written.contains(r#""fontSize":24"#), "{written}");
        assert_eq!(fs::read_to_string(&path).unwrap(), written);
        let read = settings_read_at(&path, "win32").unwrap();
        assert_eq!(read.problem, IpcSettingsProblem::Ok);
        assert_eq!(read.raw.as_deref(), Some(written.as_str()));

        // 坏载荷：拒绝、保留磁盘原值（错误消息对齐旧 `设置内容无法解析，已保留原设置`）
        for bad in [
            "not json",
            "[1,2,3]",
            r#"{"theme":"dark"}"#,
            r#"{"version":99}"#,
        ] {
            let error = settings_write_at(&path, bad).unwrap_err();
            assert!(error.contains("设置内容无法解析，已保留原设置"), "{error}");
            assert_eq!(fs::read_to_string(&path).unwrap(), written);
        }

        // v1 载荷（migrated）也接受并归一写回 v3（旧 applySettingsPayload 接受 migrated/partial）
        let migrated = settings_write_at(
            &path,
            r#"{"version":1,"sidebar":{"width":400,"collapsed":true}}"#,
        )
        .unwrap();
        assert!(migrated.contains(r#""version":3"#), "{migrated}");
        assert!(migrated.contains(r#""width":400"#), "{migrated}");

        // flush：坏载荷吞掉、保留磁盘现状；好载荷照常落盘
        let before = fs::read_to_string(&path).unwrap();
        settings_flush_at(&path, "{bad");
        assert_eq!(fs::read_to_string(&path).unwrap(), before);
        settings_flush_at(
            &path,
            r#"{"version":3,"theme":"light","editor":{"fontSize":18}}"#,
        );
        let read = settings_read_at(&path, "win32").unwrap();
        assert!(read.raw.unwrap().contains(r#""theme":"light""#));
    }

    /// R4-1a：平台轴穿进读/写链（mac 缺 width → 240；win → 300）。
    #[test]
    fn settings_platform_axis_through_commands() {
        let dir = TempDir::new("settings-platform");
        let path = dir.path().join("HEHYMD").join("settings.json");
        let mac = settings_read_at(&path, "darwin").unwrap();
        assert!(mac.raw.unwrap().contains(r#""width":240"#));
        let win = settings_read_at(&path, "win32").unwrap();
        assert!(win.raw.unwrap().contains(r#""width":300"#));
        // 写路径走旧 `applySettingsPayload` 口径：先按缺省 win32 归一（缺 width → 300），再按 store
        // 平台夹一次（300 已有限 → 逐值不变；旧 `store.update(incoming)` 同口径）。
        let written = settings_write_at(
            &path,
            r#"{"version":3,"style":"settings","sidebar":{"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}"#,
        )
        .unwrap();
        assert!(written.contains(r#""width":280"#), "{written}");
        let darwin_store = JsonFileSettings::new(&path).with_platform("darwin");
        let darwin_written = darwin_store
            .write_raw(
                r#"{"version":3,"style":"outlook","sidebar":{"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}"#,
            )
            .unwrap();
        // 旧行为：incoming 的宽度在 parse 阶段已按 win 落成有限 300，update 的平台收口不改有限值。
        assert!(
            darwin_written.contains(r#""width":300"#),
            "{darwin_written}"
        );
    }

    /// R4-1a：journal 四条 command 的纯逻辑面（读写/归一/clear/损坏/flush）。
    #[test]
    fn journal_commands_roundtrip_normalize_and_clear() {
        let dir = TempDir::new("journal-cmd");
        let path = dir.path().join("HEHYMD").join("journal.json");
        // 没有文件 → 空数组，不建文件
        assert!(journal_read_at(&path).is_empty());
        assert!(!path.exists());

        let entries = vec![
            JournalEntry {
                id: "t1".into(),
                name: "a.md".into(),
                path_hint: Some("C:\\doc\\a.md".into()),
                text: "草稿".into(),
                saved_text: "已保存".into(),
                updated_at: 1_700_000_000_000.0,
            },
            JournalEntry {
                id: "t2".into(),
                name: "".into(),
                path_hint: None,
                text: "未命名草稿".into(),
                saved_text: "".into(),
                updated_at: 0.0,
            },
        ];
        journal_write_at(&path, &entries).unwrap();
        let read = journal_read_at(&path);
        assert_eq!(read.len(), 2);
        assert_eq!(read[0], entries[0]);
        // 空 name 归一为 未命名.md（旧 parseEntry 口径）
        assert_eq!(read[1].name, "未命名.md");
        assert_eq!(read[1].path_hint, None);
        // IPC 形状：camelCase、pathHint 缺省不写
        let json = serde_json::to_value(&read[1]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "id": "t2", "name": "未命名.md", "text": "未命名草稿",
                "savedText": "", "updatedAt": 0.0
            })
        );
        // 落盘原文键序与旧 TS 一致
        assert!(
            fs::read_to_string(&path)
                .unwrap()
                .starts_with(r#"{"version":1,"entries":[{"id":"t1","name":"a.md","pathHint":"C:\\doc\\a.md","text":"草稿","savedText":"已保存","updatedAt":1700000000000}"#)
        );

        // 坏条（空 id）丢弃，不牵连整份
        journal_write_at(
            &path,
            &[
                JournalEntry {
                    id: "".into(),
                    name: "x.md".into(),
                    path_hint: None,
                    text: "坏".into(),
                    saved_text: "".into(),
                    updated_at: 1.0,
                },
                entries[0].clone(),
            ],
        )
        .unwrap();
        let read = journal_read_at(&path);
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].id, "t1");

        // clear → 空 journal（文件保留为空状态）
        journal_clear_at(&path).unwrap();
        assert!(journal_read_at(&path).is_empty());
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            r#"{"version":1,"entries":[]}"#
        );

        // 损坏文件 → 空数组（不挡启动）；flush 与 write 同语义
        fs::write(&path, "not json").unwrap();
        assert!(journal_read_at(&path).is_empty());
        journal_flush_at(&path, &entries[..1]).unwrap();
        assert_eq!(journal_read_at(&path).len(), 1);
        assert_eq!(journal_read_at(&path)[0].id, "t1");
    }

    /// R4-1a：boot 载荷/注入脚本形状与 JSON 转义（`settings` 原文里的引号/反斜杠/换行/中文）。
    #[test]
    fn boot_payload_and_script_are_json_safe_and_read_only() {
        assert_eq!(
            serde_json::to_value(boot_payload("win32", Some(r#"{"theme":"dark"}"#), false))
                .unwrap(),
            serde_json::json!({
                "platform": "win32",
                "settings": "{\"theme\":\"dark\"}",
                "mica": false
            })
        );
        assert_eq!(
            serde_json::to_value(boot_payload("darwin", None, false)).unwrap(),
            serde_json::json!({"platform": "darwin", "settings": null, "mica": false})
        );
        assert!(
            !boot_mica(),
            "R4-1a：Mica 握手先恒 false（真机验证前不冒充生效）"
        );

        let settings_raw = "{\"theme\":\"dark\",\"recentFiles\":[\"C:\\\\a\\\\b.md\"],\"x\":\"引号\\\"与\\n换行中文\"}";
        let script = boot_script("win32", Some(settings_raw), false);
        assert!(
            script.contains("Object.defineProperty(window, \"__FEIYE_BOOT__\""),
            "{script}"
        );
        assert!(
            script.contains("writable: false, configurable: false"),
            "{script}"
        );
        assert!(script.contains("Object.freeze("), "{script}");
        // 从脚本里抠出 JSON 并解析：必须与 payload 逐值相等（转义安全）
        let start = script.find("Object.freeze(").unwrap() + "Object.freeze(".len();
        let end = script.find("), writable: false").unwrap();
        let embedded: serde_json::Value = serde_json::from_str(&script[start..end]).unwrap();
        assert_eq!(embedded["platform"], "win32");
        assert_eq!(embedded["settings"], settings_raw);
        assert_eq!(embedded["mica"], serde_json::json!(false));
        // settings=None → JSON null
        let script = boot_script("linux", None, false);
        assert!(
            script.contains(r#"{"platform":"linux","settings":null,"mica":false}"#),
            "{script}"
        );
        // 无数据目录（本 Pod Linux）：initial_boot_script 走 no-op 迁移 + null 快照
        let script = initial_boot_script();
        assert!(script.contains(r#""settings":null"#), "{script}");
        assert!(
            script.contains(&format!(r#""platform":"{}""#, platform_name())),
            "{script}"
        );
    }

    /// R4-1a：旧 `md-studio` 目录只读复制迁移（app 层入口；幂等、旧目录原样、白名单两文件）。
    #[test]
    fn legacy_user_data_migration_from_app_root() {
        let dir = TempDir::new("legacy-app");
        let root = dir.path();
        let legacy = root.join("md-studio");
        fs::create_dir_all(&legacy).unwrap();
        fs::write(
            legacy.join("settings.json"),
            r#"{"version":3,"theme":"dark"}"#,
        )
        .unwrap();
        fs::write(legacy.join("journal.json"), r#"{"version":1,"entries":[]}"#).unwrap();
        fs::write(legacy.join("cache.bin"), "x").unwrap();

        let first = migrate_legacy_user_data_at(root);
        assert_eq!(
            first.copied,
            vec!["md-studio/settings.json", "md-studio/journal.json"]
        );
        assert!(first.skipped.is_empty());
        assert_eq!(
            fs::read_to_string(root.join("HEHYMD").join("settings.json")).unwrap(),
            r#"{"version":3,"theme":"dark"}"#
        );
        assert!(!root.join("HEHYMD").join("cache.bin").exists());
        assert!(legacy.join("cache.bin").exists(), "旧目录只读不删");

        // 第二次：全 skipped，新值不被旧值重写
        fs::write(root.join("HEHYMD").join("settings.json"), r#"{"new":1}"#).unwrap();
        let second = migrate_legacy_user_data_at(root);
        assert!(second.copied.is_empty());
        assert_eq!(
            second.skipped,
            vec!["md-studio/settings.json", "md-studio/journal.json"]
        );
        assert_eq!(
            fs::read_to_string(root.join("HEHYMD").join("settings.json")).unwrap(),
            r#"{"new":1}"#
        );
        // 非产品 Linux：无 app data root → no-op（不报错）
        let noop = migrate_legacy_user_data_if_needed();
        assert!(noop.copied.is_empty());
    }

    /// R4-1b：附件三态 → IPC 判别联合形状（written/unsaved/failed 逐字段）。
    #[test]
    fn attachment_outcomes_map_to_ipc_shape() {
        assert_eq!(
            serde_json::to_value(attachment_write_result(AttachmentOutcome::Written {
                path: "D:\\docs\\assets\\image-1.png".into(),
                src: "assets/image-1.png".into(),
                byte_length: 10,
            }))
            .unwrap(),
            serde_json::json!({
                "kind": "written",
                "path": "D:\\docs\\assets\\image-1.png",
                "src": "assets/image-1.png",
                "byteLength": 10
            })
        );
        assert_eq!(
            serde_json::to_value(attachment_write_result(AttachmentOutcome::Unsaved)).unwrap(),
            serde_json::json!({"kind": "unsaved"})
        );
        assert_eq!(
            serde_json::to_value(attachment_write_result(AttachmentOutcome::Failed {
                reason: "磁盘满".into(),
            }))
            .unwrap(),
            serde_json::json!({"kind": "failed", "reason": "磁盘满"})
        );
    }

    /// R4-1b：`host_attachment_save` 的失败面（空字节 / 未保存文档；不碰真盘）与映射。
    #[test]
    fn attachment_save_failure_faces_without_touching_disk() {
        let base = AttachmentWriteInput {
            doc_path: Some("D:\\docs\\a.md".into()),
            bytes: vec![1, 2, 3],
            mime: Some("image/png".into()),
            extension: None,
            file_name: None,
            now_ms: Some(1_700_000_000_000.0),
        };
        // 空字节 → failed（不写盘、不 reject）
        let mut empty = base.clone();
        empty.bytes = Vec::new();
        assert_eq!(
            attachment_save(empty),
            AttachmentWriteResult::Failed {
                reason: "图片是空的，没有可写入的内容".into(),
            }
        );
        // 未保存文档（null / 非绝对路径）→ unsaved，一字节不写（真实写盘面在 fye-host 假盘单测覆盖）
        for doc_path in [None, Some("docs/a.md".to_string())] {
            let mut input = base.clone();
            input.doc_path = doc_path;
            assert_eq!(attachment_save(input), AttachmentWriteResult::Unsaved);
        }
        // 显式扩展名映射（jpg）
        let mut jpg = base.clone();
        jpg.extension = Some(IpcAttachmentExtension::Jpg);
        jpg.doc_path = None;
        assert_eq!(attachment_save(jpg), AttachmentWriteResult::Unsaved);
    }

    /// R4-1b：`host_attachment_import` 的失败面（空/相对源路径、未保存文档、扩展名认不出）。
    #[test]
    fn attachment_import_failure_faces() {
        let base = AttachmentImportInput {
            doc_path: Some("D:\\docs\\a.md".into()),
            source_path: "D:\\src\\截图.png".into(),
            kind: None,
            now_ms: Some(1_700_000_000_000.0),
        };
        // 空源路径 → failed
        let mut empty = base.clone();
        empty.source_path = "   ".into();
        assert_eq!(
            attachment_import(empty),
            AttachmentWriteResult::Failed {
                reason: "没有拿到拖入文件的路径，没能复制".into(),
            }
        );
        // 非绝对路径 → failed
        let mut relative = base.clone();
        relative.source_path = "relative/a.png".into();
        assert!(
            matches!(attachment_import(relative), AttachmentWriteResult::Failed { reason } if reason == "拖入的文件路径不是绝对路径：relative/a.png")
        );
        // 图片源扩展名认不出 → failed（不套兜底 png）
        let mut exe = base.clone();
        exe.source_path = "D:\\src\\a.exe".into();
        assert!(
            matches!(attachment_import(exe), AttachmentWriteResult::Failed { reason } if reason == "不支持的图片格式：a.exe（只支持 png / jpg / jpeg / webp / gif）")
        );
        // 未保存文档 → unsaved（规划阶段挡住，不碰源文件）
        let mut unsaved = base.clone();
        unsaved.doc_path = None;
        assert_eq!(attachment_import(unsaved), AttachmentWriteResult::Unsaved);
        // 附件腿未保存文档 → unsaved
        let mut unsaved_attachment = base.clone();
        unsaved_attachment.doc_path = None;
        unsaved_attachment.kind = Some(IpcAttachmentImportKind::Attachment);
        unsaved_attachment.source_path = "D:\\src\\说明.txt".into();
        assert_eq!(
            attachment_import(unsaved_attachment),
            AttachmentWriteResult::Unsaved
        );
    }

    /// R4-1b：`host_attachment_read_clipboard_image` 明确错误面（平台剪贴板未接线，不冒充 null）。
    #[test]
    fn attachment_read_clipboard_image_is_explicit_error() {
        let error = attachment_read_clipboard_image().unwrap_err();
        assert!(error.contains("尚未接线"), "{error}");
        assert!(
            error.contains("host_attachment_read_clipboard_image"),
            "{error}"
        );
    }

    /// R4-1b：`host_assets_sync` 整体替换白名单 + `resolve_asset_request_now` 前缀/越界判定。
    #[test]
    fn assets_sync_rebuilds_global_whitelist_and_resolves_requests() {
        assets_sync(&[
            "C:\\docs\\a.md".into(),
            "C:\\docs\\b.md".into(),
            "D:\\work\\c.md".into(),
        ]);
        assert_eq!(asset_whitelist_roots(), vec!["c:\\docs", "d:\\work"]);
        assert_eq!(
            resolve_asset_request_now("md-asset:///c:/docs/img/a%20b.png").as_deref(),
            Some("C:\\docs\\img\\a b.png")
        );
        assert_eq!(
            resolve_asset_request_now("md-asset:///c:/docs2/a.png"),
            None
        );
        assert_eq!(
            resolve_asset_request_now("md-asset:///c:/docs/%2e%2e/x.png"),
            None
        );
        assert_eq!(resolve_asset_request_now("file:///c:/docs/a.png"), None);
        // 整体替换：关掉的标签不再放行
        assets_sync(&["C:\\docs\\a.md".into()]);
        assert_eq!(asset_whitelist_roots(), vec!["c:\\docs"]);
        assert_eq!(resolve_asset_request_now("md-asset:///d:/work/a.png"), None);
        // 空列表 = 一切 404
        assets_sync(&[]);
        assert!(asset_whitelist_roots().is_empty());
        assert_eq!(resolve_asset_request_now("md-asset:///c:/docs/a.png"), None);
        // 未保存标签/UNC 不产生根
        assets_sync(&["".into(), "\\\\server\\share\\a.md".into()]);
        assert!(asset_whitelist_roots().is_empty());
    }
    /// R4-2b：host 搜索事件 → IPC `SearchEvent` 逐变体映射（与旧 `SearchEvent` 形状一致）。
    #[test]
    fn ipc_search_event_maps_all_variants() {
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::Batch {
                matches: vec![HostSearchMatch {
                    path: "a.md".into(),
                    line: 3,
                    from: 2,
                    to: 5,
                    preview: "foo bar".into(),
                    preview_from: 2,
                    preview_to: 5,
                }],
                generation: Some(7),
            }))
            .unwrap(),
            serde_json::json!({
                "type": "batch",
                "matches": [{
                    "path": "a.md", "line": 3, "from": 2, "to": 5,
                    "preview": "foo bar", "previewFrom": 2, "previewTo": 5
                }],
                "generation": 7
            })
        );
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::Progress {
                scanned: 1,
                total: 2,
                generation: Some(3),
            }))
            .unwrap(),
            serde_json::json!({"type": "progress", "scanned": 1, "total": 2, "generation": 3})
        );
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::InvalidQuery {
                reason: HostSearchInvalidQueryReason::Newline,
                generation: Some(1),
            }))
            .unwrap(),
            serde_json::json!({"type": "invalid-query", "reason": "newline", "generation": 1})
        );
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::InvalidQuery {
                reason: HostSearchInvalidQueryReason::Empty,
                generation: None,
            }))
            .unwrap(),
            serde_json::json!({"type": "invalid-query", "reason": "empty"})
        );
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::Cancelled {
                scanned: 4,
                generation: None,
            }))
            .unwrap(),
            serde_json::json!({"type": "cancelled", "scanned": 4})
        );
        assert_eq!(
            serde_json::to_value(ipc_search_event(HostSearchEvent::Done {
                match_count: 2,
                file_count: 1,
                truncated: false,
                generation: Some(3),
            }))
            .unwrap(),
            serde_json::json!({"type": "done", "matchCount": 2, "fileCount": 1, "truncated": false, "generation": 3})
        );
    }

    fn search_input(generation: u32, root: &str) -> SearchStartInput {
        SearchStartInput {
            generation,
            query: "needle".into(),
            case_sensitive: None,
            word: None,
            regex: None,
            root: root.to_string(),
        }
    }

    fn collect_until_terminal(rx: &Receiver<IpcSearchEvent>) -> Vec<IpcSearchEvent> {
        let mut events = Vec::new();
        loop {
            let event = rx
                .recv_timeout(Duration::from_secs(10))
                .expect("搜索事件超时");
            let terminal = matches!(
                event,
                IpcSearchEvent::Done { .. }
                    | IpcSearchEvent::Cancelled { .. }
                    | IpcSearchEvent::InvalidQuery { .. }
            );
            events.push(event);
            if terminal {
                break;
            }
        }
        events
    }

    fn batch_matches(events: &[IpcSearchEvent]) -> Vec<IpcSearchMatch> {
        events
            .iter()
            .flat_map(|event| match event {
                IpcSearchEvent::Batch { matches, .. } => matches.clone(),
                _ => Vec::new(),
            })
            .collect()
    }

    /// R4-2b：后台搜索线程（串行）跑一轮：batch + done、generation 回显、相对路径。
    #[test]
    fn search_runtime_emits_batches_done_and_generation() {
        let dir = TempDir::new("search-runtime");
        let root = dir.path();
        std::fs::write(root.join("a.md"), "first\nneedle here\n").unwrap();
        std::fs::write(root.join("b.md"), "needle again\n").unwrap();
        let (tx, rx) = mpsc::channel::<IpcSearchEvent>();
        let runtime = SearchRuntime::spawn(move |event| {
            let _ = tx.send(event);
        });
        runtime.start(search_input(7, &root.to_string_lossy()));
        let events = collect_until_terminal(&rx);
        let matches = batch_matches(&events);
        assert_eq!(matches.len(), 2);
        let mut paths: Vec<&str> = matches.iter().map(|m| m.path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(paths, vec!["a.md", "b.md"]);
        assert!(events.iter().all(|event| match event {
            IpcSearchEvent::Batch { generation, .. } | IpcSearchEvent::Done { generation, .. } => {
                *generation == Some(7)
            }
            _ => true,
        }));
        match events.last().unwrap() {
            IpcSearchEvent::Done {
                match_count,
                file_count,
                truncated,
                generation,
            } => assert_eq!(
                (*match_count, *file_count, *truncated, *generation),
                (2, 2, false, Some(7))
            ),
            other => panic!("期望 done，得到 {other:?}"),
        }
    }

    /// R4-2b：取消在文件边界生效 → `cancelled{scanned}` 终态（不 flush 半批、不发 done）。
    #[test]
    fn search_runtime_cancel_mid_run_stops_before_done() {
        let dir = TempDir::new("search-cancel");
        let root = dir.path();
        for index in 1..=3 {
            std::fs::write(root.join(format!("f{index}.md")), "hit").unwrap();
        }
        let (event_tx, event_rx) = mpsc::channel::<IpcSearchEvent>();
        let (paused_tx, paused_rx) = mpsc::channel::<()>();
        let (resume_tx, resume_rx) = mpsc::channel::<()>();
        let first = Arc::new(Mutex::new(true));
        let first_flag = Arc::clone(&first);
        let resume = Arc::new(Mutex::new(resume_rx));
        let runtime = SearchRuntime::spawn(move |event| {
            let should_pause = {
                let mut flag = first_flag.lock().unwrap();
                let value = *flag;
                *flag = false;
                value
            };
            if should_pause {
                let _ = paused_tx.send(());
                let _ = resume.lock().unwrap().recv();
            }
            let _ = event_tx.send(event);
        });
        let mut input = search_input(3, &root.to_string_lossy());
        input.query = "hit".into();
        runtime.start(input);
        paused_rx
            .recv_timeout(Duration::from_secs(10))
            .expect("未收到首个 batch（暂停点）");
        runtime.cancel(3);
        let _ = resume_tx.send(());
        let events = collect_until_terminal(&event_rx);
        assert_eq!(events.len(), 2, "{events:?}");
        assert!(matches!(
            events[0],
            IpcSearchEvent::Batch {
                generation: Some(3),
                ..
            }
        ));
        match &events[1] {
            IpcSearchEvent::Cancelled {
                scanned,
                generation,
            } => assert_eq!((*scanned, *generation), (1, Some(3))),
            other => panic!("期望 cancelled，得到 {other:?}"),
        }
    }

    /// R4-2b：新轮顶替在跑轮次（旧 worker：`if runningGeneration !== undefined → cancelled.add`）：
    /// 旧轮在文件边界 `cancelled`，新轮随后完整 `done`，两轮事件不交错。
    #[test]
    fn search_runtime_new_start_supersedes_running_generation() {
        let dir = TempDir::new("search-supersede");
        let root = dir.path();
        for index in 1..=3 {
            std::fs::write(root.join(format!("f{index}.md")), "hit").unwrap();
        }
        let (event_tx, event_rx) = mpsc::channel::<IpcSearchEvent>();
        let (paused_tx, paused_rx) = mpsc::channel::<()>();
        let (resume_tx, resume_rx) = mpsc::channel::<()>();
        let first = Arc::new(Mutex::new(true));
        let first_flag = Arc::clone(&first);
        let resume = Arc::new(Mutex::new(resume_rx));
        let runtime = SearchRuntime::spawn(move |event| {
            let should_pause = {
                let mut flag = first_flag.lock().unwrap();
                let value = *flag;
                *flag = false;
                value
            };
            if should_pause {
                let _ = paused_tx.send(());
                let _ = resume.lock().unwrap().recv();
            }
            let _ = event_tx.send(event);
        });
        let mut first_input = search_input(3, &root.to_string_lossy());
        first_input.query = "hit".into();
        runtime.start(first_input);
        paused_rx
            .recv_timeout(Duration::from_secs(10))
            .expect("未收到首个 batch（暂停点）");
        // 旧轮在跑（暂停在 emit 里）：新轮进来先标记取消旧轮，再排队
        let mut second_input = search_input(4, &root.to_string_lossy());
        second_input.query = "hit".into();
        runtime.start(second_input);
        let _ = resume_tx.send(());
        // 旧轮以 cancelled 收口（终态），新轮随后完整跑完：收事件到新轮 done 为止。
        let mut events = Vec::new();
        loop {
            let event = event_rx
                .recv_timeout(Duration::from_secs(10))
                .expect("搜索事件超时");
            let done = matches!(
                event,
                IpcSearchEvent::Done {
                    generation: Some(4),
                    ..
                }
            );
            events.push(event);
            if done {
                break;
            }
        }
        assert!(matches!(
            events[0],
            IpcSearchEvent::Batch {
                generation: Some(3),
                ..
            }
        ));
        assert!(matches!(
            events[1],
            IpcSearchEvent::Cancelled {
                scanned: 1,
                generation: Some(3)
            }
        ));
        assert!(events[2..].iter().all(|event| match event {
            IpcSearchEvent::Batch { generation, .. } | IpcSearchEvent::Done { generation, .. } => {
                *generation == Some(4)
            }
            _ => true,
        }));
        match events.last().unwrap() {
            IpcSearchEvent::Done {
                match_count,
                file_count,
                truncated,
                generation,
            } => assert_eq!(
                (*match_count, *file_count, *truncated, *generation),
                (3, 3, false, Some(4))
            ),
            other => panic!("期望 done，得到 {other:?}"),
        }
    }

    /// R4-2b：`host_search_start` 空 root 静默丢弃（旧 `parseSearchStart`：不产事件、不 reject）。
    #[test]
    fn search_start_rejects_empty_root_silently() {
        let (tx, rx) = mpsc::channel::<IpcSearchEvent>();
        search_start(search_input(1, ""), move |event| {
            let _ = tx.send(event);
        });
        assert!(
            rx.recv_timeout(Duration::from_millis(200)).is_err(),
            "空 root 不应产生任何事件"
        );
    }

    /// R4-2b：真壳全局入口 `search_start`（懒起运行时）→ 事件经回调流出；`search_cancel` 幂等。
    #[test]
    fn search_start_global_emits_events_and_cancel_is_idempotent() {
        let dir = TempDir::new("search-global");
        let root = dir.path();
        std::fs::write(root.join("a.md"), "one needle\n").unwrap();
        let (tx, rx) = mpsc::channel::<IpcSearchEvent>();
        search_start(search_input(101, &root.to_string_lossy()), move |event| {
            let _ = tx.send(event);
        });
        let events = collect_until_terminal(&rx);
        let matches = batch_matches(&events);
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].path, "a.md");
        assert!(matches!(
            events.last().unwrap(),
            IpcSearchEvent::Done {
                match_count: 1,
                file_count: 1,
                truncated: false,
                generation: Some(101)
            }
        ));
        // 终态后取消：幂等 no-op，不产事件
        search_cancel(101, |_event| {});
        search_cancel(999, |_event| {});
        assert!(rx.recv_timeout(Duration::from_millis(150)).is_err());
    }
    /// R4-1b2：host 七态 → IPC `WorkspaceMutationResult` 逐变体映射。
    #[test]
    fn workspace_mutation_outcomes_map_to_ipc_shape() {
        use fye_host::workspace::WorkspaceMutationOutcome as Outcome;
        let cases = [
            (
                Outcome::Ok {
                    path: "C:\\doc\\a.md".into(),
                },
                serde_json::json!({"kind": "ok", "path": "C:\\doc\\a.md"}),
            ),
            (Outcome::Conflict, serde_json::json!({"kind": "conflict"})),
            (
                Outcome::InvalidName {
                    reason: "bad".into(),
                },
                serde_json::json!({"kind": "invalid-name", "reason": "bad"}),
            ),
            (
                Outcome::OutsideRoot,
                serde_json::json!({"kind": "outside-root"}),
            ),
            (Outcome::NotFound, serde_json::json!({"kind": "not-found"})),
            (
                Outcome::TrashFailed {
                    reason: "busy".into(),
                },
                serde_json::json!({"kind": "trash-failed", "reason": "busy"}),
            ),
            (
                Outcome::Failed {
                    reason: "denied".into(),
                },
                serde_json::json!({"kind": "failed", "reason": "denied"}),
            ),
        ];
        for (outcome, expected) in cases {
            assert_eq!(
                serde_json::to_value(ipc_workspace_mutation(outcome)).unwrap(),
                expected
            );
        }
    }

    /// R4-1b2：`workspace_scan` 映射（root/entries/kind/children/truncated）——只读元数据。
    #[test]
    fn workspace_scan_maps_tree_shape() {
        let dir = TempDir::new("ws-scan-cmd");
        let root = dir.path();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("a.md"), "x").unwrap();
        std::fs::write(root.join("docs").join("b.md"), "y").unwrap();
        std::fs::write(root.join("skip.txt"), "z").unwrap();
        let scan = workspace_scan(&root.to_string_lossy()).unwrap();
        assert_eq!(scan.root, root.to_string_lossy());
        assert!(!scan.truncated);
        assert_eq!(
            scan.entries
                .iter()
                .map(|e| e.name.as_str())
                .collect::<Vec<_>>(),
            vec!["docs", "a.md"]
        );
        assert_eq!(scan.entries[0].kind, WorkspaceEntryKind::Directory);
        let children = scan.entries[0].children.as_deref().unwrap();
        assert_eq!(children.len(), 1);
        assert_eq!(children[0].name, "b.md");
        assert_eq!(children[0].kind, WorkspaceEntryKind::File);
        assert!(children[0].children.is_none());
        // 根读不了 → 可读错误（reject）
        let error = workspace_scan(&root.join("missing").to_string_lossy()).unwrap_err();
        assert!(error.contains("无法读取文件夹"), "{error}");
    }

    /// R4-1b2：`workspace_read` = `files_read`（`HostFileContent` + mtime 基线）。
    #[test]
    fn workspace_read_returns_file_content() {
        let dir = TempDir::new("ws-read-cmd");
        let path = dir.path().join("a.md");
        std::fs::write(&path, "hello").unwrap();
        let content = workspace_read(&path.to_string_lossy()).unwrap();
        assert_eq!(content.name, "a.md");
        assert_eq!(content.text, "hello");
        assert!(content.mtime_ms.unwrap() > 0.0);
    }

    /// R4-1b2：9 条命令的全局面：根闸门/扫描/新建/改名/回收站失败面/硬删/choose 收尾（单一测试触碰全局根，避免并行串味）。
    #[test]
    fn workspace_commands_end_to_end_and_root_gate() {
        let dir = TempDir::new("ws-cmd-e2e");
        let root = dir.path();
        let docs = root.join("docs");
        std::fs::create_dir_all(&docs).unwrap();
        let root_string = root.to_string_lossy().into_owned();
        let docs_string = docs.to_string_lossy().into_owned();
        let create_input = |name: &str, unique: Option<bool>| WorkspaceCreateInput {
            dir: docs_string.clone(),
            name: name.to_string(),
            unique,
        };

        // 根未登记：mutation 一律 outside-root（连路径都不解析）
        workspace_set_root(None);
        assert_eq!(
            workspace_create_file(&create_input("a.md", None)),
            WorkspaceMutationResult::OutsideRoot
        );
        assert!(workspace_root().is_none());

        // 登记根：新建文件 → ok（落空文件）；撞名 → conflict；unique=true → 自动序号
        workspace_set_root(Some(&root_string));
        assert_eq!(workspace_root().as_deref(), Some(root_string.as_str()));
        let created = workspace_create_file(&create_input("a.md", None));
        let WorkspaceMutationResult::Ok { path: created_path } = created else {
            panic!("期望 ok，得到 {created:?}");
        };
        assert_eq!(created_path, docs.join("a.md").to_string_lossy());
        assert!(docs.join("a.md").exists());
        assert_eq!(
            workspace_create_file(&create_input("a.md", None)),
            WorkspaceMutationResult::Conflict
        );
        let unique = workspace_create_file(&create_input("a.md", Some(true)));
        let WorkspaceMutationResult::Ok { path: unique_path } = unique else {
            panic!("期望 ok，得到 {unique:?}");
        };
        assert_eq!(unique_path, docs.join("a 2.md").to_string_lossy());

        // 新建文件夹 + 非法名
        let folder = workspace_create_folder(&create_input("notes", None));
        assert!(
            matches!(folder, WorkspaceMutationResult::Ok { .. }),
            "{folder:?}"
        );
        assert!(docs.join("notes").is_dir());
        let invalid = workspace_create_file(&create_input("a:b.md", None));
        assert!(
            matches!(invalid, WorkspaceMutationResult::InvalidName { ref reason } if !reason.is_empty()),
            "{invalid:?}"
        );

        // 根外目录 → outside-root（根内判定）
        let outside = TempDir::new("ws-cmd-outside");
        let outside_input = WorkspaceCreateInput {
            dir: outside.path().to_string_lossy().into_owned(),
            name: "x.md".into(),
            unique: None,
        };
        assert_eq!(
            workspace_create_file(&outside_input),
            WorkspaceMutationResult::OutsideRoot
        );

        // 改名：只改名不移动；撞名 conflict；根自身 outside-root
        let source = docs.join("a.md").to_string_lossy().into_owned();
        let renamed = workspace_rename(&source, "b.md");
        let WorkspaceMutationResult::Ok { path: renamed_path } = renamed else {
            panic!("期望 ok，得到 {renamed:?}");
        };
        assert_eq!(renamed_path, docs.join("b.md").to_string_lossy());
        assert!(docs.join("b.md").exists());
        assert!(!docs.join("a.md").exists());
        assert_eq!(
            workspace_rename(&docs.join("b.md").to_string_lossy(), "notes"),
            WorkspaceMutationResult::Conflict
        );
        assert_eq!(
            workspace_rename(&root_string, "x.md"),
            WorkspaceMutationResult::OutsideRoot
        );

        // 读：改名后的文件
        let content = workspace_read(&docs.join("b.md").to_string_lossy()).unwrap();
        assert_eq!(content.name, "b.md");
        assert_eq!(content.text, "");

        // 扫描：树里能看到新建的 notes 目录与 b.md（根一层 docs）
        let scan = workspace_scan(&root_string).unwrap();
        assert_eq!(
            scan.entries
                .iter()
                .map(|e| e.name.as_str())
                .collect::<Vec<_>>(),
            vec!["docs"]
        );
        let docs_children = scan.entries[0].children.as_deref().unwrap();
        let child_names: Vec<&str> = docs_children.iter().map(|e| e.name.as_str()).collect();
        assert!(child_names.contains(&"b.md"), "{child_names:?}");
        assert!(child_names.contains(&"notes"), "{child_names:?}");

        // trash：不存在的路径 → not-found（不触平台回收站）；根自身 → outside-root；
        // 存在的文件：Linux 非产品平台 → trash-failed（明确错误面，不假装成功）；Windows/macOS 真机走平台实现。
        assert_eq!(
            workspace_trash(&docs.join("missing.md").to_string_lossy()),
            WorkspaceMutationResult::NotFound
        );
        assert_eq!(
            workspace_trash(&root_string),
            WorkspaceMutationResult::OutsideRoot
        );
        let b_path = docs.join("b.md").to_string_lossy().into_owned();
        let trashed = workspace_trash(&b_path);
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        assert!(
            matches!(trashed, WorkspaceMutationResult::TrashFailed { ref reason } if reason.contains("回收站不可用")),
            "{trashed:?}"
        );
        #[cfg(any(target_os = "windows", target_os = "macos"))]
        {
            let _ = trashed;
        }

        // delete_hard：唯一不可恢复口；文件删掉、再删 → not-found；根自身 → outside-root
        assert_eq!(
            workspace_delete_hard(&b_path),
            WorkspaceMutationResult::Ok {
                path: b_path.clone()
            }
        );
        assert!(!docs.join("b.md").exists());
        assert_eq!(
            workspace_delete_hard(&b_path),
            WorkspaceMutationResult::NotFound
        );
        assert_eq!(
            workspace_delete_hard(&root_string),
            WorkspaceMutationResult::OutsideRoot
        );
        // 目录硬删（递归）
        let notes_path = docs.join("notes").to_string_lossy().into_owned();
        assert_eq!(
            workspace_delete_hard(&notes_path),
            WorkspaceMutationResult::Ok { path: notes_path }
        );
        assert!(!docs.join("notes").exists());

        // choose 收尾：取消不动根；选中 → 同笔登记并返回
        assert_eq!(workspace_choose_finish(None), None);
        assert_eq!(workspace_root().as_deref(), Some(root_string.as_str()));
        let picked = TempDir::new("ws-cmd-chosen");
        let chosen = workspace_choose_finish(Some(picked.path().to_path_buf()));
        let chosen_string = picked.path().to_string_lossy().into_owned();
        assert_eq!(chosen.as_deref(), Some(chosen_string.as_str()));
        assert_eq!(workspace_root().as_deref(), Some(chosen_string.as_str()));

        // 收尾：清空根，避免影响其它测试
        workspace_set_root(None);
        assert!(workspace_root().is_none());
        assert_eq!(
            workspace_create_file(&create_input("c.md", None)),
            WorkspaceMutationResult::OutsideRoot
        );
    }
    /// R4-1c：关窗状态机（单飞 / 未知回话忽略 / cancel 留窗 / discard·save-all 放行）。
    #[test]
    fn close_controller_flow_through_commands() {
        close_reset();
        assert!(!close_should_prompt(0));
        assert!(close_should_prompt(2));
        // 没有在途请求时的回话：静默丢弃
        assert_eq!(
            close_answer(HostCloseAnswer::Discard),
            fye_host::close_confirm::CloseAnswerOutcome::Ignored
        );
        // 首次请求登记；弹窗期间再点关闭：单飞（None），不叠加第二个
        let (request_id, unsaved) = close_begin(2).expect("首次应登记");
        assert!(request_id > 0);
        assert_eq!(unsaved, 2);
        assert_eq!(close_pending_unsaved(), Some(2));
        assert!(close_begin(5).is_none());
        // cancel：留窗、清在途
        assert_eq!(
            close_answer(HostCloseAnswer::Cancel),
            fye_host::close_confirm::CloseAnswerOutcome::Stay
        );
        assert_eq!(close_pending_unsaved(), None);
        // 迟到回话：静默丢弃
        assert_eq!(
            close_answer(HostCloseAnswer::SaveAll),
            fye_host::close_confirm::CloseAnswerOutcome::Ignored
        );
        // discard：放行
        let _ = close_begin(1).expect("新请求应登记");
        assert_eq!(
            close_answer(HostCloseAnswer::Discard),
            fye_host::close_confirm::CloseAnswerOutcome::Close
        );
        // save-all：放行
        let _ = close_begin(1).expect("新请求应登记");
        assert_eq!(
            close_answer(HostCloseAnswer::SaveAll),
            fye_host::close_confirm::CloseAnswerOutcome::Close
        );
        close_reset();
        assert_eq!(close_pending_unsaved(), None);
    }

    /// R4-1c：标题栏色值门（`#hex`/`rgb()`/`rgba()`，trim 后 1..=32）+ 合法才暂存。
    #[test]
    fn titlebar_colors_validate_and_store() {
        assert_eq!(
            parse_titlebar_colors("#ffffff", "#000000"),
            Some(("#ffffff".to_string(), "#000000".to_string()))
        );
        assert_eq!(
            parse_titlebar_colors("  rgb(243, 243, 243) ", "rgba(1, 2, 3, 0.5)"),
            Some((
                "rgb(243, 243, 243)".to_string(),
                "rgba(1, 2, 3, 0.5)".to_string()
            ))
        );
        // 计算值 `color(srgb …)`（45 字符、非白名单）被拒；空串/超长/非法字符被拒
        for (color, symbol) in [
            ("color(srgb 0.1 0.2 0.3 / 0.5)", "#000000"),
            ("", "#000000"),
            ("#12", "#000000"),
            ("#gggggg", "#000000"),
            ("rgb()", "#000000"),
            ("#ffffff", "url(x)"),
            ("#ffffff", "#123456789"),
        ] {
            assert_eq!(
                parse_titlebar_colors(color, symbol),
                None,
                "{color} / {symbol}"
            );
        }
        // 合法上报暂存；非法上报不改写已有值（旧回落 tokens；本实现无槽可设，只保留合法值）
        assert!(report_titlebar_colors("#112233", "#445566"));
        assert_eq!(
            titlebar_colors(),
            Some(("#112233".to_string(), "#445566".to_string()))
        );
        assert!(!report_titlebar_colors("bad", "#000000"));
        assert_eq!(
            titlebar_colors(),
            Some(("#112233".to_string(), "#445566".to_string()))
        );
    }

    /// R4-1c：诊断落盘（合法→renderer.log / 非法→main.log 坏行 / report_main→main.log / 内部行）。
    #[test]
    fn diag_reporting_writes_expected_logs() {
        let dir = TempDir::new("diag-cmd");
        let logs = dir.path().join("logs");
        // 合法条目 → renderer.log
        assert!(diag_report_at(
            &logs,
            &serde_json::json!({"level": "error", "event": "unhandledrejection", "message": "boom", "secret": "x"})
        ));
        let renderer = std::fs::read_to_string(logs.join("renderer.log")).unwrap();
        assert!(
            renderer.contains("\"event\":\"unhandledrejection\""),
            "{renderer}"
        );
        assert!(renderer.contains("\"level\":\"error\""), "{renderer}");
        assert!(
            !renderer.contains("secret"),
            "白名单外字段不得进日志：{renderer}"
        );
        // 非法条目 → 丢弃并记 main.log 坏行
        assert!(!diag_report_at(
            &logs,
            &serde_json::json!({"level": "debug", "event": "x"})
        ));
        let main_log = std::fs::read_to_string(logs.join("main.log")).unwrap();
        assert!(
            main_log.contains("\"event\":\"diag-report-invalid\""),
            "{main_log}"
        );
        // report_main 合法 → main.log；非法 → key-probe-invalid
        assert!(diag_report_main_at(
            &logs,
            &serde_json::json!({"level": "info", "event": "keyprobe", "extra": {"key": "Ctrl+0"}})
        ));
        assert!(!diag_report_main_at(
            &logs,
            &serde_json::json!({"level": "info"})
        ));
        let main_log = std::fs::read_to_string(logs.join("main.log")).unwrap();
        assert!(main_log.contains("\"event\":\"keyprobe\""), "{main_log}");
        assert!(
            main_log.contains("\"event\":\"key-probe-invalid\""),
            "{main_log}"
        );
        // 内部行（app-start 等）
        diag_main_event_at(
            &logs,
            "info",
            "app-start",
            None,
            Some(serde_json::json!({"version": "2.0.11"})),
        );
        let main_log = std::fs::read_to_string(logs.join("main.log")).unwrap();
        assert!(main_log.contains("\"event\":\"app-start\""), "{main_log}");
    }

    /// R4-1c：非产品 Linux 上日志目录/打开日志为安全空值（不碰真目录）；startup mark 白名单校验。
    #[cfg(target_os = "linux")]
    #[test]
    fn diag_and_startup_are_safe_noops_on_non_product_linux() {
        assert_eq!(diag_logs_path(), "");
        assert!(!diag_open_logs());
        assert!(!diag_report(
            &serde_json::json!({"level": "info", "event": "x"})
        ));
        assert!(!diag_report_main(
            &serde_json::json!({"level": "info", "event": "x"})
        ));
        // startup mark：只认 first-frame / interactive / document；未知静默忽略
        assert!(startup_mark_from_renderer("first-frame", None));
        assert!(startup_mark_from_renderer("interactive", None));
        assert!(startup_mark_from_renderer(
            "document",
            Some(&serde_json::json!({"kind": "file", "name": "a.md", "bytes": 3}))
        ));
        assert!(!startup_mark_from_renderer("main-log", None));
        assert!(!startup_mark_from_renderer("", None));
    }

    /// R4-1c：appmenu 入参校验（旧 `parseMenuInvokeRequest` 的 id/path 口径）。
    #[test]
    fn appmenu_request_validation() {
        assert_eq!(validate_appmenu_request("", None), Err("unknown-command"));
        assert_eq!(
            validate_appmenu_request("   ", None),
            Err("unknown-command")
        );
        assert_eq!(
            validate_appmenu_request("recent.open", None),
            Err("missing-path")
        );
        assert_eq!(
            validate_appmenu_request("recent.open", Some("  ")),
            Err("missing-path")
        );
        assert_eq!(
            validate_appmenu_request("recent.open", Some("C:\\a.md")),
            Ok(())
        );
        assert_eq!(validate_appmenu_request("file.open", None), Ok(()));
        assert_eq!(validate_appmenu_request("edit.undo", None), Ok(()));
    }

    /// R4-1c：菜单/外链/剪贴板的失败面（不碰真剪贴板/不真打开；不伪造成功）。
    #[test]
    fn menu_external_and_clipboard_failure_faces() {
        // popup：Tauri 2.11 无 Menu.popup 等价物 → 明确 Err（不冒充用户取消）
        let error = menu_popup(&[]).unwrap_err();
        assert!(error.contains("尚未接线"), "{error}");
        // copy_image：图片解码/剪贴板图片 API 未接 → 明确 Err
        let error = menu_copy_image("C:\\a.png").unwrap_err();
        assert!(error.contains("尚未接线"), "{error}");
        // open_path：空地址 / 非白名单 scheme / 不存在的本地路径 → 错误（不触发 OS 打开）
        assert_eq!(menu_open_path("").unwrap_err(), "地址为空，打不开");
        assert!(
            menu_open_path("javascript:alert(1)")
                .unwrap_err()
                .starts_with("不允许打开这个地址：")
        );
        let missing = "/definitely/not/here/feiye-r41c.md";
        assert_eq!(
            menu_open_path(missing).unwrap_err(),
            format!("路径不存在：{missing}")
        );
        // open_external 白名单：javascript/file 拒绝
        assert!(
            open_external_url("javascript:alert(1)")
                .unwrap_err()
                .starts_with("不允许打开这个链接：")
        );
        assert!(
            open_external_url("file:///C:/a.md")
                .unwrap_err()
                .starts_with("不允许打开这个链接：")
        );
        // show_item_in_folder 空路径 no-op（不 panic、不启动进程）
        menu_show_item_in_folder("   ");
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            // 非产品平台：写剪贴板/复制 HTML 明确 Err；读文本按「读不到」返回空串
            assert!(menu_copy_text("x").unwrap_err().contains("剪贴板"));
            assert!(
                menu_write_clipboard_html("<b>x</b>", "x")
                    .unwrap_err()
                    .contains("剪贴板")
            );
            assert_eq!(clipboard_read_text(), "");
        }
    }
    /// R4-2：`host_remote_image_fetch` 守卫拒绝面 + HTTP 未接线明确失败（不伪造成功）。
    #[test]
    fn remote_image_fetch_guard_and_unavailable_http() {
        // 空 → bad-request
        let result = remote_image_fetch("   ");
        assert!(!result.ok);
        assert_eq!(result.status, 0);
        assert_eq!(result.reason.as_deref(), Some("bad-request"));
        // 守卫拒绝面（status 0、无 mime/bytes）
        for (url, reason) in [
            ("http://127.0.0.1/a.png", "loopback"),
            ("http://localhost/a.png", "loopback"),
            ("http://10.0.0.1/a.png", "private-range"),
            ("http://169.254.169.254/latest", "link-local"),
            ("http://example.com:8080/a.png", "port"),
            ("ftp://example.com/a.png", "scheme"),
            ("file:///C:/a.png", "scheme"),
        ] {
            let result = remote_image_fetch(url);
            assert!(!result.ok, "{url}");
            assert_eq!(result.status, 0, "{url}");
            assert_eq!(result.reason.as_deref(), Some(reason), "{url}");
            assert!(result.mime.is_none() && result.bytes.is_none(), "{url}");
        }
        // 真实 HTTP 已接（reqwest）：测试只走「守卫拒绝」路径（不触网）；真实 200/302/404/超时/超限
        // 由 `crates/host/src/remote_image.rs` 的本地 mock 服务器单测覆盖。
        let result = remote_image_fetch("http://[::1]/a.png");
        assert!(!result.ok);
        assert_eq!(result.status, 0);
        assert_eq!(result.reason.as_deref(), Some("loopback"));
        assert!(result.mime.is_none() && result.bytes.is_none());
    }

    /// R4-2：监听运行时（轮询 + 去抖 + 自写忽略 + 降级）；真实 100ms 轮询/250ms 去抖/500ms 自写窗口。
    #[test]
    fn watch_runtime_polls_events_self_write_and_degraded() {
        let dir = TempDir::new("watch-runtime");
        let root = dir.path().to_string_lossy().into_owned();
        let a = dir.path().join("a.md");
        std::fs::write(&a, "one").unwrap();
        let a_string = a.to_string_lossy().into_owned();
        let (tx, rx) = mpsc::channel::<WatchMessage>();
        let runtime = WatchRuntime::spawn(move |message| {
            let _ = tx.send(message);
        });
        runtime.sync(WatchTargets {
            root: Some(root.clone()),
            files: vec![a_string.clone()],
        });
        // 等监听线程处理 sync 并拍完基线
        std::thread::sleep(Duration::from_millis(300));

        // 外部改文件 → 轮询 + 去抖后报 Change
        std::fs::write(&a, "two-longer").unwrap();
        let event = loop {
            match rx.recv_timeout(Duration::from_secs(5)) {
                Ok(WatchMessage::Event(event)) => break event,
                Ok(WatchMessage::Degraded(_)) => continue,
                Err(_) => panic!("未收到 watch 外部变更事件"),
            }
        };
        assert_eq!(event.path, a_string);
        assert_eq!(event.kind, WatchEventKind::Change);

        // 自写忽略：mark 后 500ms 窗口内的写盘不报外部变更
        runtime.mark_self_write(&a_string);
        std::thread::sleep(Duration::from_millis(80));
        std::fs::write(&a, "three-longer").unwrap();
        assert!(
            rx.recv_timeout(Duration::from_millis(700)).is_err(),
            "自写窗口内不应报外部变更"
        );

        // 窗口外再写 → 照报（且报的是 Change）
        std::thread::sleep(Duration::from_millis(600));
        std::fs::write(&a, "four-longer").unwrap();
        let event = loop {
            match rx.recv_timeout(Duration::from_secs(5)) {
                Ok(WatchMessage::Event(event)) => break event,
                Ok(WatchMessage::Degraded(_)) => continue,
                Err(_) => panic!("自写窗口外未收到 watch 事件"),
            }
        };
        assert_eq!(event.path, a_string);
        assert_eq!(event.kind, WatchEventKind::Change);

        // 换到不存在的根 → 降级事件（中文原因）；不抛
        runtime.sync(WatchTargets {
            root: Some(
                dir.path()
                    .join("missing-root")
                    .to_string_lossy()
                    .into_owned(),
            ),
            files: vec![],
        });
        let mut degraded = None;
        for _ in 0..10 {
            match rx.recv_timeout(Duration::from_millis(500)) {
                Ok(WatchMessage::Degraded(reason)) => {
                    degraded = Some(reason);
                    break;
                }
                Ok(WatchMessage::Event(_)) => continue,
                Err(_) => break,
            }
        }
        let reason = degraded.expect("应收到 watch 降级事件");
        assert!(reason.contains("监听降级"), "{reason}");

        // 收尾：清空监听面
        runtime.sync(WatchTargets::default());
    }
}
