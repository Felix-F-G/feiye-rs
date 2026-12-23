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
pub mod menu;
pub mod window;

#[cfg(any(target_os = "windows", target_os = "macos"))]
mod menu_runtime;
#[cfg(any(target_os = "windows", target_os = "macos"))]
mod window_runtime;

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
/// M1 探针（R1-3/R1-7 + R1-2/R1-9 前端桥）：注册 7 条最小 command（见 [`commands`]）；R3-2 加 `host_outline_build`（8 条，Rust 解析接线）；R3-7 加 `host_files_save_html`（9 条，导出 HTML 原生另存为）；R4-1a 加 settings/journal 7 条（16 条）；R4-1b 加 attachment 3 条 + assets 1 条（20 条）；R4-2b 加 search 2 条（22 条）；R4-1b2 加 workspace 9 条（31 条），其余 21 条 command 与未接的
/// event 待 R1-9 按 `docs/architecture/ipc-contract.md` 接线。R1-2 起 `host_files_open`/`host_files_save`
/// 接 `tauri-plugin-dialog` 真打开/另存为（`dialog:default` capability）。命令名/参数名与 `fye_ipc` 契约一致：
/// Tauri 2 默认把 Rust 形参 `snake_case` 映射为 JS `camelCase`（如 `expected_mtime_ms` → `expectedMtimeMs`）。
#[cfg(any(target_os = "windows", target_os = "macos"))]
mod tauri_shell {
    use fye_ipc::files::{FilesSaveHtmlInput, FilesSaveInput};
    use fye_ipc::types::{HostFileContent, HostFileRef, HostInfo, HostSaveOutcome};
    use std::path::{Path, PathBuf};
    use std::sync::Mutex;
    use tauri::{Emitter, Manager};
    use tauri_plugin_dialog::DialogExt;

    /// 启动文件槽（R1-5）：`run()` 启动时解析 argv 存一次；`host_files_initial` 消费一次。
    struct InitialDocument(Mutex<Option<PathBuf>>);

    /// R3-13：二次启动（second-instance）处理——对齐旧 `main/index.ts:670-680`：
    /// 1) 聚焦/还原已有主窗口（`unminimize` → `show` → `set_focus`；旧 `restore/show/focus`）；
    /// 2) 用二次实例的 argv + workingDirectory 解析文档（`commands::second_instance_document`，复用
    ///    R1-5 的 `extract_document_path` 口径），读盘成功则经既有事件 `host://files/open-requested`
    ///    （`HostFileContent`）推给渲染层（前端 `tauri-host-bridge.ts` 的 `files.onOpenRequested` 已订阅）。
    /// 无文档/读失败只聚焦窗口、不推空事件；冷启动 `host_files_initial` 路径不受影响。
    fn handle_second_instance(app: &tauri::AppHandle, argv: &[String], cwd: &str) {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
        if let Some(file) = crate::commands::second_instance_document(argv, Path::new(cwd)) {
            let _ = app.emit(fye_ipc::events::files::OPEN_REQUESTED, file);
        }
    }

    /// `host_describe`（旧 `host:describe`）。
    #[tauri::command]
    fn host_describe() -> HostInfo {
        crate::commands::describe()
    }

    /// `host_files_open`（旧 `host:files:open`；R1-2 接 `tauri-plugin-dialog`）：
    /// 1) `defaultDir` 指向已存在文件 → 直接读（保留 M1 探针语义，便于自动化冒烟）；
    /// 2) 否则弹系统打开框（`defaultDir` 为目录时作起始目录）；取消返回 `None`。
    /// 过滤器对齐旧 `main/file-bridge.ts`：Markdown（md/markdown/mdown/mdx/txt）+ 所有文件。
    #[tauri::command]
    async fn host_files_open(
        app: tauri::AppHandle,
        default_dir: Option<String>,
    ) -> Result<Option<HostFileContent>, String> {
        if let Some(file) = default_dir
            .as_deref()
            .map(Path::new)
            .filter(|path| path.is_file())
        {
            return crate::commands::files_read(&file.to_string_lossy()).map(Some);
        }
        let mut dialog = app
            .dialog()
            .file()
            .add_filter("Markdown", crate::commands::OPEN_FILTER_EXTENSIONS)
            .add_filter("所有文件", &["*"]);
        if let Some(dir) = default_dir
            .as_deref()
            .map(Path::new)
            .filter(|path| path.is_dir())
        {
            dialog = dialog.set_directory(dir);
        }
        let Some(picked) = dialog.blocking_pick_file() else {
            return Ok(None);
        };
        let path = picked.into_path().map_err(|error| error.to_string())?;
        crate::commands::files_read(&path.to_string_lossy()).map(Some)
    }

    /// `host_files_read`（旧 `host:files:read`）。
    #[tauri::command]
    fn host_files_read(path: String) -> Result<HostFileContent, String> {
        crate::commands::files_read(&path)
    }

    /// `host_files_save_html`（旧 `host:files:save-html`；R3-7）：导出 HTML 原生另存为——
    /// 弹「导出 HTML」保存框（建议名 `suggestedName`；过滤器 `HTML 文件` html/htm，对齐旧
    /// `file-bridge.ts` `saveHtmlDocument`），取消 → `None`；选中 → [`crate::commands::write_export_html`]
    /// 原子写（派生文件不带 mtime 基线）。导出渲染仍在渲染层（TS `@md-studio/export`，ADR-0004 A）。
    /// 入参走 ipc-contract 的 `{ input: HostHtmlSaveInput }`（前端 `tauri-host-bridge.ts` 已按 `{ input }` 调）。
    #[tauri::command]
    async fn host_files_save_html(
        app: tauri::AppHandle,
        input: FilesSaveHtmlInput,
    ) -> Result<Option<HostFileRef>, String> {
        let picked = app
            .dialog()
            .file()
            .set_file_name(input.suggested_name.as_str())
            .add_filter("HTML 文件", &["html", "htm"])
            .blocking_save_file();
        let Some(file) = picked else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|error| error.to_string())?;
        crate::commands::write_export_html(&path, &input.html).map(Some)
    }

    /// `host_files_initial`（旧 `host:files:initial`；R1-5 接启动参数 argv）：
    /// 消费启动时解析出的文档路径并 `files_read`（只消费一次；读失败返回 `None`）。
    /// macOS `open-file` Apple Event 仍未接（R1-5 后续）。
    #[tauri::command]
    fn host_files_initial(state: tauri::State<'_, InitialDocument>) -> Option<HostFileContent> {
        crate::commands::read_initial_document(&state.0)
    }

    /// `host_files_set_dirty`（旧 `host:files:set-dirty`；单向无返回）。
    #[tauri::command]
    fn host_files_set_dirty(count: u32) {
        crate::commands::files_set_dirty(count);
    }

    /// `host_files_save`（旧 `host:files:save`；参数对象 `{ path?, suggestedName, text, expectedMtimeMs? }`）：
    /// 有 `path` → 原子写 + mtime 冲突；无 `path` → 弹另存为框（建议名 `suggestedName`，过滤器同旧
    /// `FILTERS`），取消 → `{ kind: "canceled" }`，选中路径后写盘。mtime 基线在另存为路径同样生效
    /// （对齐旧 `saveDocument`：先定 target 再比对）。
    #[tauri::command]
    async fn host_files_save(
        app: tauri::AppHandle,
        path: Option<String>,
        suggested_name: String,
        text: String,
        expected_mtime_ms: Option<f64>,
    ) -> Result<HostSaveOutcome, String> {
        let target = match path {
            Some(target) => target,
            None => {
                let picked = app
                    .dialog()
                    .file()
                    .set_file_name(suggested_name.as_str())
                    .add_filter("Markdown", crate::commands::OPEN_FILTER_EXTENSIONS)
                    .add_filter("所有文件", &["*"])
                    .blocking_save_file();
                let Some(file) = picked else {
                    return Ok(HostSaveOutcome::Canceled);
                };
                let path = file.into_path().map_err(|error| error.to_string())?;
                path.to_string_lossy().into_owned()
            }
        };
        crate::commands::files_save(&FilesSaveInput {
            path: Some(target),
            suggested_name,
            text,
            expected_mtime_ms,
        })
    }

    /// `host_outline_build`（旧 `host:outline:build`；R3-2 Rust 解析接线）：
    /// JS `{ tabId, text }` → `fye_md_core` 整篇解析 + `build_outline` → `OutlineData`
    /// （key=`tabId:id`、from/to UTF-16、empty=document-empty/no-headings/ready，对齐旧
    /// `packages/host/src/outline.ts`；命令名/形状沿用既有契约 #21，不新增 command 名）。
    #[tauri::command]
    fn host_outline_build(tab_id: String, text: String) -> fye_ipc::outline::OutlineData {
        crate::commands::outline_data(&tab_id, &text)
    }

    /// `host_settings_snapshot`（旧 `host:settings:snapshot`；R4-1a 起首帧值由 `window.__FEIYE_BOOT__`
    /// 注入，本 command 保留为既有契约）。
    #[tauri::command]
    fn host_settings_snapshot() -> Option<String> {
        crate::commands::settings_snapshot()
    }

    /// `host_settings_read`（旧 `host:settings:read`；R4-1a）：`{ raw, problem }`（raw = 归一后原文）。
    #[tauri::command]
    fn host_settings_read() -> Result<fye_ipc::settings::SettingsReadResult, String> {
        crate::commands::settings_read()
    }

    /// `host_settings_write`（旧 `host:settings:write`；R4-1a）：`{ raw }` → 归一后的原文；
    /// 坏载荷返回错误（磁盘保留原值）。
    #[tauri::command]
    fn host_settings_write(raw: String) -> Result<String, String> {
        crate::commands::settings_write(&raw)
    }

    /// `host_settings_flush`（旧 `host:settings:flush`；R4-1a 单向退出兜底）：坏载荷/写失败只吞掉。
    #[tauri::command]
    fn host_settings_flush(raw: String) {
        crate::commands::settings_flush(&raw);
    }

    /// `host_journal_read`（旧 `host:journal:read`；R4-1a）：`JournalEntry[]`。
    #[tauri::command]
    fn host_journal_read() -> Vec<fye_ipc::types::JournalEntry> {
        crate::commands::journal_read()
    }

    /// `host_journal_write`（旧 `host:journal:write`；R4-1a）：`{ entries }`；坏条丢、写失败只丢兜底。
    #[tauri::command]
    fn host_journal_write(entries: Vec<fye_ipc::types::JournalEntry>) {
        crate::commands::journal_write(&entries);
    }

    /// `host_journal_clear`（旧 `host:journal:clear`；R4-1a）：写空 journal。
    #[tauri::command]
    fn host_journal_clear() {
        crate::commands::journal_clear();
    }

    /// `host_journal_flush`（旧 `host:journal:flush`；R4-1a 单向退出兜底）：与 write 同一份归一/落盘。
    #[tauri::command]
    fn host_journal_flush(entries: Vec<fye_ipc::types::JournalEntry>) {
        crate::commands::journal_flush(&entries);
    }

    /// `host_attachment_save`（旧 `host:attachment:save`；R4-1b）：`{ input: AttachmentWriteInput }`
    /// → `AttachmentWriteResult` 三态；失败走 `failed` 不 reject。`bytes` 为 `Vec<u8>`（前端
    /// `Array.from(bytes)` 数字数组；Tauri 2 二进制往返待真机验证）。
    #[tauri::command]
    fn host_attachment_save(
        input: fye_ipc::attachment::AttachmentWriteInput,
    ) -> fye_ipc::attachment::AttachmentWriteResult {
        crate::commands::attachment_save(input)
    }

    /// `host_attachment_import`（旧 `host:attachment:import`；R4-1b）：`{ input: AttachmentImportInput }`
    /// → `AttachmentWriteResult`；拖入盘上文件复制成附件（源文件留在原地）。
    #[tauri::command]
    fn host_attachment_import(
        input: fye_ipc::attachment::AttachmentImportInput,
    ) -> fye_ipc::attachment::AttachmentWriteResult {
        crate::commands::attachment_import(input)
    }

    /// `host_attachment_read_clipboard_image`（旧 `host:attachment:read-clipboard-image`；R4-1b）：
    /// 平台剪贴板读图尚未接线 → 明确错误面（不返回 `null` 冒充「剪贴板里没有图片」）。
    #[tauri::command]
    fn host_attachment_read_clipboard_image()
    -> Result<Option<fye_ipc::types::ClipboardImage>, String> {
        crate::commands::attachment_read_clipboard_image()
    }

    /// `host_assets_sync`（旧 `host:assets:sync`；R4-1b 单向）：`{ docPaths: string[] }` 整体替换
    /// `md-asset://` 白名单；R4-2 协议处理器读同一份白名单。
    #[tauri::command]
    fn host_assets_sync(doc_paths: Vec<String>) {
        crate::commands::assets_sync(&doc_paths);
    }

    /// `host_search_start`（旧 `host:search:start`；R4-2b）：平铺入参 `{ generation, query,
    /// caseSensitive?, word?, regex?, root }`（对齐旧 preload `invoke('host:search:start', input)`）。
    /// 校验 `root` 非空后交后台搜索线程（`feiye-search`，不阻塞 UI）；事件经既有
    /// `host://search/batch`（`SearchEvent`，带 generation）广播。返回 `()`。
    #[tauri::command]
    fn host_search_start(
        app: tauri::AppHandle,
        generation: u32,
        query: String,
        case_sensitive: Option<bool>,
        word: Option<bool>,
        regex: Option<bool>,
        root: String,
    ) {
        let input = fye_ipc::search::SearchStartInput {
            generation,
            query,
            case_sensitive,
            word,
            regex,
            root,
        };
        let emit = move |event: fye_ipc::search::SearchEvent| {
            let _ = app.emit(fye_ipc::events::search::BATCH, event);
        };
        crate::commands::search_start(input, emit);
    }

    /// `host_search_cancel`（旧 `host:search:cancel`；R4-2b 单向、幂等）：`{ generation }`。
    /// 写共享取消集合，在跑轮次下个文件边界以 `cancelled{scanned}` 终态收口；未开跑的排队轮次跳过。
    #[tauri::command]
    fn host_search_cancel(app: tauri::AppHandle, generation: u32) {
        let emit = move |event: fye_ipc::search::SearchEvent| {
            let _ = app.emit(fye_ipc::events::search::BATCH, event);
        };
        crate::commands::search_cancel(generation, emit);
    }

    /// `host_workspace_choose`（旧 `host:workspace:choose`；R4-1b2）：弹「打开文件夹」目录选择框
    /// （`defaultDir` 指向已存在目录时作起始目录）；取消 → `None`；成功即同笔登记写根并返回路径
    /// （旧 `chooseWorkspace`：`setWorkspaceRoot(root)`）。入参 `{ defaultDir? }`。
    #[tauri::command]
    async fn host_workspace_choose(
        app: tauri::AppHandle,
        default_dir: Option<String>,
    ) -> Option<String> {
        let mut dialog = app.dialog().file().set_title("打开文件夹");
        if let Some(dir) = default_dir
            .as_deref()
            .map(Path::new)
            .filter(|path| path.is_dir())
        {
            dialog = dialog.set_directory(dir);
        }
        let picked = dialog.blocking_pick_folder()?;
        let path = picked.into_path().ok()?;
        crate::commands::workspace_choose_finish(Some(path))
    }

    /// `host_workspace_scan`（旧 `host:workspace:scan`；R4-1b2）：`{ root }` → `WorkspaceScan`；
    /// 只读元数据（`readdir`），不读内容（OneDrive 占位）；根读不了 → reject 可读错误。
    #[tauri::command]
    fn host_workspace_scan(root: String) -> Result<fye_ipc::workspace::WorkspaceScan, String> {
        crate::commands::workspace_scan(&root)
    }

    /// `host_workspace_read`（旧 `host:workspace:read`；R4-1b2）：`{ path }` → `HostFileContent`
    /// （点开标签时才调；与 `host_files_read` 同一读盘/`mtimeMs` 口径）。
    #[tauri::command]
    fn host_workspace_read(path: String) -> Result<fye_ipc::types::HostFileContent, String> {
        crate::commands::workspace_read(&path)
    }

    /// `host_workspace_set_root`（旧 `host:workspace:root`；R4-1b2 单向）：`{ root: string | null }`
    /// 登记/清空写通道根（`null` = 收回写权限）。
    #[tauri::command]
    fn host_workspace_set_root(root: Option<String>) {
        crate::commands::workspace_set_root(root.as_deref());
    }

    /// `host_workspace_create_file`（旧 `host:workspace:create-file`；R4-1b2）：平铺 `{ dir, name, unique? }`
    /// → 七态；串行；根 = 已登记根；撞名 `conflict`（`unique=true` 自动序号）。
    #[tauri::command]
    fn host_workspace_create_file(
        dir: String,
        name: String,
        unique: Option<bool>,
    ) -> fye_ipc::types::WorkspaceMutationResult {
        crate::commands::workspace_create_file(&fye_ipc::workspace::WorkspaceCreateInput {
            dir,
            name,
            unique,
        })
    }

    /// `host_workspace_create_folder`（旧 `host:workspace:create-folder`；R4-1b2）：同 `create_file`。
    #[tauri::command]
    fn host_workspace_create_folder(
        dir: String,
        name: String,
        unique: Option<bool>,
    ) -> fye_ipc::types::WorkspaceMutationResult {
        crate::commands::workspace_create_folder(&fye_ipc::workspace::WorkspaceCreateInput {
            dir,
            name,
            unique,
        })
    }

    /// `host_workspace_rename`（旧 `host:workspace:rename`；R4-1b2）：`{ path, name }` → 七态；
    /// 只改名不移动；纯大小写改名不算撞名；根自身/根外 `outside-root`。
    #[tauri::command]
    fn host_workspace_rename(
        path: String,
        name: String,
    ) -> fye_ipc::types::WorkspaceMutationResult {
        crate::commands::workspace_rename(&path, &name)
    }

    /// `host_workspace_trash`（旧 `host:workspace:trash`；R4-1b2）：`{ path }` → 七态；移回收站
    /// （Windows `SHFileOperationW` / macOS `~/.Trash`；失败回 `trash-failed`，不假装成功）。
    #[tauri::command]
    fn host_workspace_trash(path: String) -> fye_ipc::types::WorkspaceMutationResult {
        crate::commands::workspace_trash(&path)
    }

    /// `host_workspace_delete_hard`（旧 `host:workspace:delete-hard`；R4-1b2）：`{ path }` → 七态；
    /// 唯一不可恢复口（二次确认在渲染层/编排层，ADR-0025）；根自身/根外 `outside-root`。
    #[tauri::command]
    fn host_workspace_delete_hard(path: String) -> fye_ipc::types::WorkspaceMutationResult {
        crate::commands::workspace_delete_hard(&path)
    }

    /// Tauri 2 真壳入口：注册 dialog 插件 + 最小 command + 窗口外壳/原生菜单并运行事件循环。
    ///
    /// R1-5：启动时用 `std::env::args()` + `current_dir()` 解析文档路径（Windows 双击/命令行
    /// `Feiye.exe <path.md>`），存进 [`InitialDocument`] 状态槽；`host_files_initial` 消费一次。
    ///
    /// R3-13：注册 `tauri-plugin-single-instance`（`~2.4.5`）——二次启动不新开窗；回调里聚焦已有窗口，
    /// 并把二次实例 argv 的文档经 `host://files/open-requested` 推给渲染层（`handle_second_instance`）。
    ///
    /// R3-1：`setup` 里装窗口外壳（`window_runtime`：标题/尺寸/最小尺寸/居中 + 平台 chrome 尝试）
    /// 与原生菜单（`menu_runtime`：菜单/快捷键单表对齐旧 `menu-template.ts`；点击 → `app.emit`）；
    /// Windows 隐藏菜单栏（只留快捷键，可见入口仍是渲染层顶栏下拉）；全屏变化经 Resized 去重后
    /// 发 `host://window/fullscreen-changed`。
    ///
    /// R4-1a：首帧同步注入（M4 裁定 ①）——`setup` 里对 `main` 窗口调
    /// `WebviewWindow::initialization_script`（`app/webview/webview_window.rs`；页面脚本前执行），
    /// 注入只读 `window.__FEIYE_BOOT__ = { platform, settings, mica }`（[`crate::commands::boot_script`]，
    /// `settings` = 启动瞬间 `settings_snapshot()` 原文；注入前做旧 `md-studio` 目录只读复制迁移）。
    /// 本 Pod（Linux）不编 tauri，真壳首帧时序待 Windows/macOS runner + 真机验证。
    pub fn run() {
        let args: Vec<String> = std::env::args().collect();
        let cwd = std::env::current_dir().unwrap_or_default();
        let initial = crate::commands::extract_document_path(&args, &cwd);
        // R4-1a：先做旧 `md-studio` → `HEHYMD` 目录一次性只读复制迁移（幂等），再取启动快照与 boot 脚本。
        let _ = crate::commands::migrate_legacy_user_data_if_needed();
        let snapshot = crate::commands::settings_snapshot();
        let boot_script = crate::commands::boot_script(
            crate::commands::platform_name(),
            snapshot.as_deref(),
            crate::commands::boot_mica(),
        );
        // R3-1：菜单启动态——最近打开取设置文件原文（旧 `syncMenu` 的启动态；运行期新增/清空后的
        // 菜单重建待设置桥接线 R3-7/R3-11）。其余视图开关主进程镜像恒 false（与旧 createMenuTemplate 缺省一致）。
        let recent_files = crate::menu::recent_files_from_settings(snapshot.as_deref());
        let menu_state = crate::menu::MenuState {
            recent_files,
            ..Default::default()
        };
        tauri::Builder::default()
            // R3-13：单实例插件须尽早注册（二次实例在其 setup 里通知单例后 exit(0)）；
            // 回调 = 聚焦已有窗口 + argv 文档经 host://files/open-requested 转发。
            .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
                handle_second_instance(app, &argv, &cwd);
            }))
            .plugin(tauri_plugin_dialog::init())
            .manage(InitialDocument(Mutex::new(initial)))
            .manage(crate::menu_runtime::FullscreenState::default())
            .manage(crate::menu_runtime::ZoomState::default())
            .setup(move |app| {
                // R3-1 窗口外壳：标题「扉页」、1280×860、最小 544×480、居中；平台 chrome 尝试见 window_runtime。
                // R4-1a 首帧注入：`initialization_script` 只存在于窗口 builder（Tauri 2.11.6
                // `WebviewWindowBuilder::initialization_script`，无运行期 setter），当前 `create:false`
                // 路径由 `window_runtime::create_main_window` 建窗时链上；脚本在页面脚本前执行。
                crate::window_runtime::setup_main_window(app, Some(boot_script.as_str()))?;
                // R3-1 原生菜单：单表见 menu.rs（与旧 shared/app-menu.ts + menu-template.ts 逐字对齐）。
                let menu = crate::menu_runtime::build_menu(app.handle(), &menu_state)?;
                app.handle().set_menu(menu)?;
                if let Some(window) = app.get_webview_window("main") {
                    #[cfg(target_os = "windows")]
                    {
                        // 旧 Electron `setMenuBarVisibility(false)`：菜单照旧注册（快捷键靠 HACCEL 生效，
                        // Tauri 的 Windows msg_hook 用 TranslateAcceleratorW，与 SetMenu 可见性无关），
                        // 只是窗口内不显示菜单栏（Tauri 2.11 无 autoHideMenuBar；Alt 不会唤出原生菜单栏）。
                        let _ = window.hide_menu();
                    }
                    // 全屏变化镜像（旧 enter/leave-full-screen → host://window/fullscreen-changed）：
                    // Tauri 2.11 无 fullscreen 事件，用 Resized 事件 + 状态去重（待真机验证）。
                    let handle = app.handle().clone();
                    window.on_window_event(move |event| {
                        if matches!(event, tauri::WindowEvent::Resized(_)) {
                            crate::menu_runtime::sync_fullscreen(&handle);
                        }
                    });
                }
                Ok(())
            })
            .on_menu_event(|app, event| {
                crate::menu_runtime::handle_menu_event(app, event.id().as_ref());
            })
            .invoke_handler(tauri::generate_handler![
                host_describe,
                host_files_open,
                host_files_read,
                host_files_save,
                host_files_save_html,
                host_files_initial,
                host_files_set_dirty,
                host_outline_build,
                host_settings_snapshot,
                host_settings_read,
                host_settings_write,
                host_settings_flush,
                host_journal_read,
                host_journal_write,
                host_journal_clear,
                host_journal_flush,
                host_attachment_save,
                host_attachment_import,
                host_attachment_read_clipboard_image,
                host_assets_sync,
                host_search_start,
                host_search_cancel,
                host_workspace_choose,
                host_workspace_scan,
                host_workspace_read,
                host_workspace_set_root,
                host_workspace_create_file,
                host_workspace_create_folder,
                host_workspace_rename,
                host_workspace_trash,
                host_workspace_delete_hard,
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
        assert_eq!(VERSION, "2.0.0-beta.1");
    }
}
