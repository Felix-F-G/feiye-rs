//! M1 最小 command 实现（R1-3/R1-7 真壳探针；逻辑跨平台可单测，真壳注册在 `lib.rs::tauri_shell`）。
//!
//! 已接 8 条（与 `crates/ipc` + `docs/architecture/ipc-contract.md` 同名同形；R3-2 加 `host_outline_build`）：
//! - `host_describe`：`{ name: 扉页, version, platform }`（旧 `host:describe`）；
//! - `host_files_read`：`fye_host::files::read_text` → `HostFileContent`（含 mtimeMs 基线）；
//! - `host_files_save`：**已有路径**原地保存（`fye_host::files::save`：原子写 + mtime 冲突判定）→ `HostSaveOutcome`；
//! - `host_files_open`：**M1 探针最小语义**（见下）；
//! - `host_settings_snapshot`：读 `%APPDATA%\HEHYMD\settings.json`（macOS `~/Library/Application Support/HEHYMD/settings.json`）
//!   原文（旧 `settings.snapshot()`；M1 探针 R1-9 的同步注入方案待定，这里只做 command 侧读文件）；
//! - `host_files_initial`：启动参数/`open-file` 文件（旧 `files.initialFile()`；R1-5 已接 argv：启动时
//!   `extract_document_path` 解析并存槽，`read_initial_document` 消费一次；macOS `open-file` 仍未接）；
//! - `host_files_set_dirty`：未保存标签计数（旧 `send('host:files:set-dirty', count)`，单向无返回；关窗确认 R1-2 前只记账）；
//! - `host_outline_build`：R3-2 Rust 解析接线——`fye_md_core::parse_document` + `build_outline` →
//!   `OutlineData`（旧 `packages/host/src/outline.ts` 的 `buildOutlineData` 同形；outline 引擎已 25/25 oracle 0 diff）。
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
//! 其余 43 条 command 与 18 条 event 待 R1-9/R3-x/R4-x 按 `docs/architecture/ipc-contract.md` 接线。

use fye_host::files::{self, SaveOutcome};
use fye_host::settings::{JsonFileSettings, SettingsStore};
use fye_ipc::files::FilesSaveInput;
use fye_ipc::outline::{OutlineData, OutlineEmptyState, OutlineEntry};
use fye_ipc::types::{HostFileContent, HostFileRef, HostInfo, HostSaveOutcome};
use fye_md_core::{OutlineNode, build_outline, parse_document};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

/// 产品显示名（旧 `PRODUCT_DISPLAY_NAME`；`host_describe.name`）。
pub const PRODUCT_DISPLAY_NAME: &str = "扉页";

/// 打开/另存为对话框的文件过滤器扩展名（对齐旧 `shared/documents.ts` 的
/// `DOCUMENT_OPEN_EXTENSIONS = ['md','markdown','mdown','mdx','txt']`；另配「所有文件」`*`）。
pub const OPEN_FILTER_EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mdx", "txt"];

/// 平台名（旧 preload `process.platform` 原值：`win32` / `darwin`；其它为 `linux`）。
pub fn platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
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

/// 平台数据目录下的 `HEHYMD`（数据目录不改：Windows `%APPDATA%\HEHYMD`、
/// macOS `~/Library/Application Support/HEHYMD`；Linux 非产品目标，返回 `None`）。
pub fn app_data_dir() -> Option<PathBuf> {
    if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join("HEHYMD"))
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|base| {
            PathBuf::from(base)
                .join("Library")
                .join("Application Support")
                .join("HEHYMD")
        })
    } else {
        None
    }
}

/// 设置文件路径（旧 `userData/settings.json`；`userData` 显式钉在 `HEHYMD`）。
pub fn settings_path() -> Option<PathBuf> {
    app_data_dir().map(|dir| dir.join("settings.json"))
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
        SaveOutcome::Saved { mtime_ms } => Ok(HostSaveOutcome::Saved {
            file: HostFileRef {
                name: file_name_of(target_path),
                path: target.to_string(),
                mtime_ms: Some(mtime_ms),
            },
        }),
        SaveOutcome::Conflict { disk_mtime_ms } => Ok(HostSaveOutcome::Conflict { disk_mtime_ms }),
    }
}

/// 导出 HTML 的写盘（R3-7）：原子写整份 HTML，返回 `HostFileRef { name, path }`。
///
/// 导出产物是派生文件：**不带 `mtimeMs`**（旧 `saveHtmlDocument` 只回 `{ name, path }`；旧 `api.ts`
/// 注释：导出产物永不参与冲突比对），也不走 `files::save` 的 mtime 基线（永远另存为，绝不原地覆盖打开的 .md）。
pub fn write_export_html(path: &Path, html: &str) -> Result<HostFileRef, String> {
    files::write_atomic(path, html).map_err(|error| error.to_string())?;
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

/// `host_settings_snapshot`：启动瞬间设置原文（旧同步快照；Tauri invoke 异步，M1 探针 R1-9 待验证同步注入方案）。
pub fn settings_snapshot() -> Option<String> {
    settings_path().and_then(|path| settings_snapshot_at(&path))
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

/// M1 探针已注册的 command 名（与 `lib.rs::tauri_shell` 的 `generate_handler!` 一一对应；
/// Linux 单测核对它们在 `fye_ipc::COMMANDS` 里）。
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
];

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::{AtomicU64, Ordering};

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
        assert_eq!(info.version, "2.0.0-alpha.1");
        assert_eq!(info.platform, platform_name());
        assert!(["win32", "darwin", "linux"].contains(&info.platform.as_str()));
    }

    #[test]
    fn registered_commands_are_contract_names() {
        assert_eq!(REGISTERED_COMMANDS.len(), 9);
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
}
