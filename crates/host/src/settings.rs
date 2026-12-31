//! 设置文件（R4-1a：完整对齐旧 `packages/host/src/{settings,settings-file}.ts` + `main/user-data-migration.ts`）。
//!
//! 旧仓行为基线（1.12.2）：
//! - `SETTINGS_VERSION = 3`；v1/v2 读入判 `migrated`，版本不认识判 `unsupported-version`；
//!   v2→v3 只把旧的正文默认字号 15 读成 16（其余字段逐项保留）；
//! - 坏字段逐项兜底（缺键＝默认，不算坏数据）；字段在但类型不对 = `partial`；
//! - 损坏文件**原样保留**、不悄悄覆盖；`problem` 供 UI 告警；
//! - 写盘 = 旧 `applySettingsPayload`：先按当前校验归一（corrupt/unsupported 拒绝），再原子写；
//!   写失败不抛（本次会话内存值照常生效——由调用方决定是否吞错）；
//! - 启动迁移：`migrated` 读入后立刻落盘（v3），避免每次启动重迁；
//! - 旧 `md-studio` 目录一次性只读复制迁移（`user-data-migration.ts`）：只复制 `settings.json`/
//!   `journal.json`，新目录已有则跳过（保留新值），旧目录只读不删。
//!
//! 纯函数（`parse_settings_report`/`serialize_settings`/夹范围/归一/`migrate_legacy_user_data`）与
//! 文件后端（[`JsonFileSettings`]）分开：前者不碰盘，渲染层/浏览器腿可共用同一份校验；
//! 本 crate 不依赖 `fye-ipc`，IPC 形状在 app 适配层映射。
//!
//! 平台轴（旧 m1-299）：`platform` 收 `win32`/`darwin`（缺省 `win32`，`linux` 与缺省同 win），
//! 只影响「缺 width / 坏宽度」的侧栏默认宽（mac 240、win 300/280）与坏值兜底。

use crate::error::{HostError, HostResult};
use crate::files;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// 当前设置 schema 版本（旧 `SETTINGS_VERSION`）。
pub const SETTINGS_VERSION: u64 = 3;

/// 侧栏宽度下限（CSS px，旧 `MIN_SIDEBAR_WIDTH`）。
pub const MIN_SIDEBAR_WIDTH: f64 = 200.0;
/// 侧栏宽度上限（CSS px，旧 `MAX_SIDEBAR_WIDTH`）。
pub const MAX_SIDEBAR_WIDTH: f64 = 560.0;
/// 历史默认侧栏宽（1.3 及更早；旧 `DEFAULT_SIDEBAR_WIDTH`，1.4 起没有取值路径，仅兼容导出）。
pub const DEFAULT_SIDEBAR_WIDTH: f64 = 260.0;
/// 正文最小字号（CSS px，旧 `MIN_EDITOR_FONT_SIZE`）。
pub const MIN_EDITOR_FONT_SIZE: f64 = 12.0;
/// 正文最大字号（CSS px，旧 `MAX_EDITOR_FONT_SIZE`）。
pub const MAX_EDITOR_FONT_SIZE: f64 = 24.0;
/// 正文默认字号（等于主题 `--md-font-size` 的默认 16px，旧 `DEFAULT_EDITOR_FONT_SIZE`）。
pub const DEFAULT_EDITOR_FONT_SIZE: f64 = 16.0;
/// v2 文件里那个「默认」字号（只对 `.cm-editor` 生效过；v2→v3 迁移读它，旧 `V2_EDITOR_FONT_SIZE`）。
const V2_EDITOR_FONT_SIZE: f64 = 15.0;
/// 自动保存间隔下限（ms，旧 `MIN_AUTOSAVE_INTERVAL_MS`）。
/// R7-6 2.1.0：字体-family 最大长度（与 TS `MAX_FONT_FAMILY_LENGTH` 同值）。
pub const MAX_FONT_FAMILY_LENGTH: usize = 200;

pub const MIN_AUTOSAVE_INTERVAL_MS: f64 = 500.0;
/// 自动保存间隔上限（ms，旧 `MAX_AUTOSAVE_INTERVAL_MS`）。
pub const MAX_AUTOSAVE_INTERVAL_MS: f64 = 60_000.0;
/// 自动保存默认间隔（ms，旧 `DEFAULT_AUTOSAVE_INTERVAL_MS`）。
pub const DEFAULT_AUTOSAVE_INTERVAL_MS: f64 = 2000.0;
/// 最近打开上限（旧 `RECENT_FILES_LIMIT`）。
pub const RECENT_FILES_LIMIT: usize = 10;

/// 数据目录名（不动标识：Windows `%APPDATA%\HEHYMD`、mac `~/Library/Application Support/HEHYMD`）。
pub const USER_DATA_DIR_NAME: &str = "HEHYMD";
/// 历史应用名（userData 曾用目录名；只加不改，顺序即优先级，旧 `LEGACY_APP_NAMES`）。
pub const LEGACY_APP_NAMES: &[&str] = &["md-studio"];
/// 跟着应用名目录走的文件（旧 `MIGRATED_FILES`）。
pub const MIGRATED_FILES: &[&str] = &["settings.json", "journal.json"];

/// 设置读取诊断（旧 `SettingsProblem`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettingsProblem {
    /// 版本正确且可解析。
    Ok,
    /// 没有配置文件（首次启动/空文件）。
    Empty,
    /// JSON 损坏或不是对象：原文件保留，回退默认值。
    Corrupt,
    /// 版本号不认识：原文件保留，回退默认值。
    UnsupportedVersion,
    /// 旧版本（v1/v2）读入，需要迁移并立刻落盘。
    Migrated,
    /// 文件合法但个别字段被手改坏，逐项兜底。
    Partial,
}

impl SettingsProblem {
    /// 旧 `SettingsProblem` 字面量（kebab-case）。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ok => "ok",
            Self::Empty => "empty",
            Self::Corrupt => "corrupt",
            Self::UnsupportedVersion => "unsupported-version",
            Self::Migrated => "migrated",
            Self::Partial => "partial",
        }
    }
}

/// 读设置的结果（旧 `{ raw, problem }`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingsRead {
    /// 配置文件原文；`None` = 没有配置文件（或非 UTF-8 不可读）。
    pub raw: Option<String>,
    pub problem: SettingsProblem,
}

/// 外观（形状轴，旧 `ShellStyle`；缺键/坏值 = `outlook`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShellStyle {
    Settings,
    Outlook,
    /// R7-6 2.1.0：mac 风格（macOS look，偏紧凑）；mac 平台默认、Windows 可选。
    Mac,
}

impl ShellStyle {
    /// 旧字面量 `'settings'` / `'outlook'`。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Settings => "settings",
            Self::Outlook => "outlook",
            Self::Mac => "mac",
        }
    }
}

/// 缺键/坏值时的外观（outlook 是 1.4 之前的形状，旧文件读回来保持原样）。
pub const DEFAULT_SHELL_STYLE: ShellStyle = ShellStyle::Outlook;

/// 主题模式（旧 `ThemeMode`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ThemeMode {
    Light,
    Dark,
    System,
}

impl ThemeMode {
    /// 旧字面量 `'light'` / `'dark'` / `'system'`。
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Light => "light",
            Self::Dark => "dark",
            Self::System => "system",
        }
    }
}

/// 侧栏设置（旧 `SidebarSettings`）。
#[derive(Debug, Clone, PartialEq)]
pub struct SidebarSettings {
    /// CSS px，已夹在 `[MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH]`。
    pub width: f64,
    pub collapsed: bool,
}

/// 自动保存设置（旧 `AutosaveSettings`）。
#[derive(Debug, Clone, PartialEq)]
pub struct AutosaveSettings {
    pub enabled: bool,
    /// 键入停止多久后写盘，已夹在 `[MIN_AUTOSAVE_INTERVAL_MS, MAX_AUTOSAVE_INTERVAL_MS]`。
    pub interval_ms: f64,
}

/// 编辑器设置（旧 `EditorSettings`）。
#[derive(Debug, Clone, PartialEq)]
pub struct EditorSettings {
    /// 编辑器正文字号（CSS px），已夹在 `[MIN_EDITOR_FONT_SIZE, MAX_EDITOR_FONT_SIZE]`。
    pub font_size: f64,
    pub focus_mode: bool,
    pub typewriter_mode: bool,
    pub active_line_highlight: bool,
    /// R7-6 2.1.0：正文字体（CSS font-family 串；空串＝主题默认）。
    pub font_family: String,
    /// R7-6 2.1.0：代码字体（CSS font-family 串；空串＝主题默认）。
    pub code_font_family: String,
}

/// 上次确认的对话框目录（旧 `LastOpenDirs`）：两条独立记录，缺键＝没有记录。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LastOpenDirs {
    /// 「打开 Markdown」对话框：上次确认时，所选文件所在的父目录。
    pub file: Option<String>,
    /// 「选择文件夹」对话框：上次确认的目录本身。
    pub workspace: Option<String>,
}

/// 归一后的完整设置（旧 `WorkspaceSettings`）。
#[derive(Debug, Clone, PartialEq)]
pub struct WorkspaceSettings {
    pub version: u64,
    pub style: ShellStyle,
    pub sidebar: SidebarSettings,
    pub theme: ThemeMode,
    pub autosave: AutosaveSettings,
    pub editor: EditorSettings,
    pub recent_files: Vec<String>,
    /// R7-6 2.1.0：护眼模式开关（缺键默认 false）。
    pub eye_care: bool,
    pub last_open_dirs: LastOpenDirs,
}

/// 解析报告（旧 `SettingsReport`）：可用的设置 + 读取诊断。
#[derive(Debug, Clone, PartialEq)]
pub struct SettingsReport {
    pub settings: WorkspaceSettings,
    pub problem: SettingsProblem,
}

/// R7-6 2.1.0：按平台取默认外观——mac 落 `mac`，Windows 仍 `outlook`（逐值不变）。
pub fn default_style_for(platform: &str) -> ShellStyle {
    if platform == "darwin" {
        ShellStyle::Mac
    } else {
        DEFAULT_SHELL_STYLE
    }
}

/// 按皮默认侧栏宽（旧 `SIDEBAR_DEFAULT_WIDTHS`）：settings 280、outlook 300、mac 260。
pub fn sidebar_default_width_for(style: ShellStyle, platform: &str) -> f64 {
    if platform == "darwin" {
        // 旧 SIDEBAR_DEFAULT_WIDTHS_MAC：各皮同值 240
        240.0
    } else {
        match style {
            ShellStyle::Settings => 280.0,
            ShellStyle::Outlook => 300.0,
            ShellStyle::Mac => 260.0,
        }
    }
}

/// 按皮取整套出厂设置（新装、恢复出厂、缺键兜底共用同一个源；旧 `defaultSettingsFor`）。
pub fn default_settings_for(style: ShellStyle, platform: &str) -> WorkspaceSettings {
    WorkspaceSettings {
        version: SETTINGS_VERSION,
        style,
        sidebar: SidebarSettings {
            width: sidebar_default_width_for(style, platform),
            collapsed: false,
        },
        theme: ThemeMode::System,
        autosave: AutosaveSettings {
            enabled: true,
            interval_ms: DEFAULT_AUTOSAVE_INTERVAL_MS,
        },
        editor: EditorSettings {
            font_size: DEFAULT_EDITOR_FONT_SIZE,
            focus_mode: false,
            typewriter_mode: false,
            active_line_highlight: true,
            font_family: String::new(),
            code_font_family: String::new(),
        },
        recent_files: Vec::new(),
        eye_care: false,
        last_open_dirs: LastOpenDirs::default(),
    }
}

/// 出厂默认设置＝outlook 外观、win 平台的实例（旧 `DEFAULT_SETTINGS`）。
pub fn default_settings() -> WorkspaceSettings {
    default_settings_for(DEFAULT_SHELL_STYLE, "win32")
}

/// 侧栏宽度归一：取整 + 夹范围；非有限值退回**该皮、该平台**默认宽度（旧 `clampSidebarWidth`）。
pub fn clamp_sidebar_width(value: f64, style: ShellStyle, platform: &str) -> f64 {
    if !value.is_finite() {
        return sidebar_default_width_for(style, platform);
    }
    value.round().clamp(MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH)
}

/// 字号归一：取整 + 夹范围；非有限值退回默认 16（旧 `clampEditorFontSize`）。
pub fn clamp_editor_font_size(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_EDITOR_FONT_SIZE;
    }
    value
        .round()
        .clamp(MIN_EDITOR_FONT_SIZE, MAX_EDITOR_FONT_SIZE)
}

/// 自动保存间隔归一：取整 + 夹范围；非有限值退回 2000（旧 `clampAutosaveInterval`）。
pub fn clamp_autosave_interval(value: f64) -> f64 {
    if !value.is_finite() {
        return DEFAULT_AUTOSAVE_INTERVAL_MS;
    }
    value
        .round()
        .clamp(MIN_AUTOSAVE_INTERVAL_MS, MAX_AUTOSAVE_INTERVAL_MS)
}

/// 外观归一：只认 `settings`/`outlook`，其余退回默认 outlook（旧 `normalizeStyle`）。
pub fn normalize_style(value: &Value) -> ShellStyle {
    match value.as_str() {
        Some("settings") => ShellStyle::Settings,
        Some("outlook") => ShellStyle::Outlook,
        Some("mac") => ShellStyle::Mac,
        _ => DEFAULT_SHELL_STYLE,
    }
}

/// 主题归一：只认 `light`/`dark`/`system`，其余退回 `system`（旧 `normalizeThemeMode`）。
pub fn normalize_theme_mode(value: &Value) -> ThemeMode {
    match value.as_str() {
        Some("light") => ThemeMode::Light,
        Some("dark") => ThemeMode::Dark,
        Some("system") => ThemeMode::System,
        _ => ThemeMode::System,
    }
}

fn is_record(value: &Value) -> bool {
    value.is_object()
}

/// 「字符串数组」= 数组且每项都是字符串（空数组合法）。
fn is_string_array(value: &Value) -> bool {
    value
        .as_array()
        .is_some_and(|items| items.iter().all(Value::is_string))
}

/// 一条目录记录的有效值：非字符串、空串、纯空白都＝「没记录」（旧 `usableDir`）。
fn usable_dir(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(str::to_string)
}

/// 比较键：反斜杠归一成正斜杠 + 全小写（旧 `recentFileKey`；Windows 路径大小写不敏感）。
fn recent_file_key(path: &str) -> String {
    path.replace('\\', "/").to_lowercase()
}

/// 归一最近打开列表（旧 `normalizeRecentFiles`）：非数组 → `[]`；非字符串/空白项丢弃；
/// 大小写不敏感去重（留首次出现）；截到上限 `RECENT_FILES_LIMIT`。
pub fn normalize_recent_files(value: &Value) -> Vec<String> {
    let Some(items) = value.as_array() else {
        return Vec::new();
    };
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let Some(text) = item.as_str() else {
            continue;
        };
        if text.trim().is_empty() {
            continue;
        }
        if !seen.insert(recent_file_key(text)) {
            continue;
        }
        out.push(text.to_string());
        if out.len() >= RECENT_FILES_LIMIT {
            break;
        }
    }
    out
}

/// 归一「上次目录」（旧 `normalizeLastOpenDirs`）：不是对象 → `{}`；栏里空白串/非字符串 → 丢掉该栏。
fn normalize_last_open_dirs(value: Option<&Value>) -> LastOpenDirs {
    let Some(object) = value.and_then(Value::as_object) else {
        return LastOpenDirs::default();
    };
    LastOpenDirs {
        file: usable_dir(object.get("file")),
        workspace: usable_dir(object.get("workspace")),
    }
}

fn parse_sidebar(value: Option<&Value>, style: ShellStyle, platform: &str) -> SidebarSettings {
    let defaults = default_settings_for(style, platform).sidebar;
    let Some(object) = value.and_then(Value::as_object) else {
        return defaults;
    };
    SidebarSettings {
        width: object
            .get("width")
            .and_then(Value::as_f64)
            .map_or(defaults.width, |width| {
                clamp_sidebar_width(width, style, platform)
            }),
        collapsed: object
            .get("collapsed")
            .and_then(Value::as_bool)
            .unwrap_or(defaults.collapsed),
    }
}

fn parse_autosave(value: Option<&Value>) -> AutosaveSettings {
    let defaults = default_settings().autosave;
    let Some(object) = value.and_then(Value::as_object) else {
        return defaults;
    };
    AutosaveSettings {
        enabled: object
            .get("enabled")
            .and_then(Value::as_bool)
            .unwrap_or(defaults.enabled),
        interval_ms: object
            .get("intervalMs")
            .and_then(Value::as_f64)
            .map_or(defaults.interval_ms, clamp_autosave_interval),
    }
}

fn parse_editor(value: Option<&Value>) -> EditorSettings {
    let defaults = default_settings().editor;
    let Some(object) = value.and_then(Value::as_object) else {
        return defaults;
    };
    EditorSettings {
        font_size: object
            .get("fontSize")
            .and_then(Value::as_f64)
            .map_or(defaults.font_size, clamp_editor_font_size),
        focus_mode: object
            .get("focusMode")
            .and_then(Value::as_bool)
            .unwrap_or(defaults.focus_mode),
        typewriter_mode: object
            .get("typewriterMode")
            .and_then(Value::as_bool)
            .unwrap_or(defaults.typewriter_mode),
        active_line_highlight: object
            .get("activeLineHighlight")
            .and_then(Value::as_bool)
            .unwrap_or(defaults.active_line_highlight),
        font_family: object
            .get("fontFamily")
            .and_then(Value::as_str)
            .map(normalize_font_family)
            .unwrap_or(defaults.font_family),
        code_font_family: object
            .get("codeFontFamily")
            .and_then(Value::as_str)
            .map(normalize_font_family)
            .unwrap_or(defaults.code_font_family),
    }
}

/// R7-6 2.1.0：字体-family 归一（与 TS `normalizeFontFamily` 同口径：去 `;{}<>`、trim、限长）。
pub fn normalize_font_family(value: &str) -> String {
    value
        .chars()
        .filter(|c| !matches!(c, ';' | '{' | '}' | '<' | '>'))
        .collect::<String>()
        .trim()
        .chars()
        .take(MAX_FONT_FAMILY_LENGTH)
        .collect()
}

/// 按当前格式构造设置对象：逐项兜底，坏字段落默认值（旧 `buildSettings`）。
fn build_settings(object: &Map<String, Value>, platform: &str) -> WorkspaceSettings {
    let style = object
        .get("style")
        .map(normalize_style)
        .unwrap_or_else(|| default_style_for(platform));
    WorkspaceSettings {
        version: SETTINGS_VERSION,
        style,
        sidebar: parse_sidebar(object.get("sidebar"), style, platform),
        theme: object
            .get("theme")
            .map_or(ThemeMode::System, normalize_theme_mode),
        autosave: parse_autosave(object.get("autosave")),
        editor: parse_editor(object.get("editor")),
        recent_files: object
            .get("recentFiles")
            .map(normalize_recent_files)
            .unwrap_or_default(),
        eye_care: object
            .get("eyeCare")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        last_open_dirs: normalize_last_open_dirs(object.get("lastOpenDirs")),
    }
}

/// 逐项兜底过的文件要能被识别成 `partial`：字段在但类型不对，说明被人手改过（旧 `hasHandEditedFields`）。
///
/// 缺键**不算**坏数据（旧文件本来就没这个键，缺键取默认值是正常路径）；`style`/`recentFiles`/
/// `lastOpenDirs`/`activeLineHighlight` 等新键只在「键在场」时判。
fn has_hand_edited_fields(object: &Map<String, Value>) -> bool {
    let editor = object.get("editor");
    let editor_object = editor.and_then(Value::as_object);
    let focus_mode_bad = editor_object.is_some_and(|editor| {
        editor.contains_key("focusMode") && !editor["focusMode"].is_boolean()
    });
    let typewriter_mode_bad = editor_object.is_some_and(|editor| {
        editor.contains_key("typewriterMode") && !editor["typewriterMode"].is_boolean()
    });
    let active_line_highlight_bad = editor_object.is_some_and(|editor| {
        editor.contains_key("activeLineHighlight") && !editor["activeLineHighlight"].is_boolean()
    });
    let font_family_bad = editor_object.is_some_and(|editor| {
        editor.contains_key("fontFamily") && !editor["fontFamily"].is_string()
    });
    let code_font_family_bad = editor_object.is_some_and(|editor| {
        editor.contains_key("codeFontFamily") && !editor["codeFontFamily"].is_string()
    });
    let eye_care_bad = object
        .get("eyeCare")
        .is_some_and(|value| !value.is_boolean());
    let recent_files_bad = object
        .get("recentFiles")
        .is_some_and(|value| !is_string_array(value));
    let last_open_dirs_bad = object.get("lastOpenDirs").is_some_and(|dirs| {
        let Some(dirs) = dirs.as_object() else {
            return true;
        };
        (dirs.contains_key("file") && !dirs["file"].is_string())
            || (dirs.contains_key("workspace") && !dirs["workspace"].is_string())
    });
    // 外观键：必须先判「键在场」——1.3 及更早落盘的文件没有这个键（缺键＝默认 outlook）。
    let style_bad = object
        .get("style")
        .is_some_and(|value| value.as_str() != Some(normalize_style(value).as_str()));
    // 旧：normalizeThemeMode(value['theme']) !== value['theme']（缺键也会被当成坏——theme 是 v0 就有）
    let theme_raw = object.get("theme");
    let theme_bad = theme_raw.and_then(Value::as_str)
        != Some(normalize_theme_mode(theme_raw.unwrap_or(&Value::Null)).as_str());

    let autosave = object.get("autosave").and_then(Value::as_object);
    let editor_object = object.get("editor").and_then(Value::as_object);

    !object.get("sidebar").is_some_and(is_record)
        || !object.get("autosave").is_some_and(is_record)
        || !object.get("editor").is_some_and(is_record)
        || theme_bad
        || !autosave
            .and_then(|autosave| autosave.get("enabled"))
            .is_some_and(Value::is_boolean)
        || !autosave
            .and_then(|autosave| autosave.get("intervalMs"))
            .is_some_and(Value::is_number)
        || !editor_object
            .and_then(|editor| editor.get("fontSize"))
            .is_some_and(Value::is_number)
        || focus_mode_bad
        || typewriter_mode_bad
        || active_line_highlight_bad
        || font_family_bad
        || code_font_family_bad
        || eye_care_bad
        || recent_files_bad
        || last_open_dirs_bad
        || style_bad
}

fn number_equals(value: Option<&Value>, expected: f64) -> bool {
    value
        .and_then(Value::as_f64)
        .is_some_and(|actual| actual == expected)
}

/// 解析设置原文（旧 `parseSettingsReport`）：**全程不抛**，任何读不懂的输入都变成
/// 「默认值 + 原因」；`platform` 只影响侧栏默认宽与坏值兜底。
///
/// `raw` 为 `None` 或空串 → `empty`；非对象/坏 JSON → `corrupt`；版本不认识 →
/// `unsupported-version`；v1/v2 → `migrated`（v2 带坏字段时 `partial` 优先）；v3 带坏字段 →
/// `partial`，否则 `ok`。
pub fn parse_settings_report(raw: Option<&str>, platform: &str) -> SettingsReport {
    let fallback = default_settings_for(default_style_for(platform), platform);
    let Some(raw) = raw.filter(|text| !text.is_empty()) else {
        return SettingsReport {
            settings: fallback,
            problem: SettingsProblem::Empty,
        };
    };
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return SettingsReport {
            settings: fallback,
            problem: SettingsProblem::Corrupt,
        };
    };
    let Some(object) = value.as_object() else {
        return SettingsReport {
            settings: fallback,
            problem: SettingsProblem::Corrupt,
        };
    };

    let version = object.get("version");
    if number_equals(version, 1.0) {
        // v1 只有侧栏：升级后新增项取默认值，侧栏原样保留（外观键从没有过，按默认皮兜底）。
        let style = object
            .get("style")
            .map(normalize_style)
            .unwrap_or_else(|| default_style_for(platform));
        let mut settings = default_settings_for(style, platform);
        settings.sidebar = parse_sidebar(object.get("sidebar"), style, platform);
        return SettingsReport {
            settings,
            problem: SettingsProblem::Migrated,
        };
    }
    if number_equals(version, 2.0) {
        // v2→v3：只把旧的正文默认字号 15 读成 16，其余字段原样保留。
        // `partial` 优先于 `migrated`：字段被手改坏是可操作信息，不能埋进「旧版升级」。
        let mut settings = build_settings(object, platform);
        if settings.editor.font_size == V2_EDITOR_FONT_SIZE {
            settings.editor.font_size = DEFAULT_EDITOR_FONT_SIZE;
        }
        let problem = if has_hand_edited_fields(object) {
            SettingsProblem::Partial
        } else {
            SettingsProblem::Migrated
        };
        return SettingsReport { settings, problem };
    }
    if !number_equals(version, SETTINGS_VERSION as f64) {
        return SettingsReport {
            settings: fallback,
            problem: SettingsProblem::UnsupportedVersion,
        };
    }

    let problem = if has_hand_edited_fields(object) {
        SettingsProblem::Partial
    } else {
        SettingsProblem::Ok
    };
    SettingsReport {
        settings: build_settings(object, platform),
        problem,
    }
}

/// 读设置（旧 `parseSettings`）：任何解析失败都返回默认值（**不抛**）。
pub fn parse_settings(raw: Option<&str>, platform: &str) -> WorkspaceSettings {
    parse_settings_report(raw, platform).settings
}

fn push_json_string(out: &mut String, value: &str) {
    match serde_json::to_string(value) {
        Ok(encoded) => out.push_str(&encoded),
        Err(_) => out.push_str("\"\""),
    }
}

/// 数字按旧 `JSON.stringify` 口径输出：整数值不带 `.0`，非有限值写 `null`。
fn push_json_number(out: &mut String, value: f64) {
    if !value.is_finite() {
        out.push_str("null");
    } else if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        out.push_str(&(value as i64).to_string());
    } else if let Ok(encoded) = serde_json::to_string(&value) {
        out.push_str(&encoded);
    } else {
        out.push_str("null");
    }
}

/// 序列化设置（旧 `serializeSettings` = `JSON.stringify`）：键序与旧落盘一致
/// `version, style, sidebar{width,collapsed}, theme, autosave{enabled,intervalMs},
/// editor{fontSize,focusMode,typewriterMode,activeLineHighlight}, recentFiles,
/// lastOpenDirs{file?,workspace?}`（`lastOpenDirs` 只写有值的栏）。
pub fn serialize_settings(settings: &WorkspaceSettings) -> String {
    let mut out = String::with_capacity(256);
    out.push_str("{\"version\":");
    push_json_number(&mut out, settings.version as f64);
    out.push_str(",\"style\":");
    push_json_string(&mut out, settings.style.as_str());
    out.push_str(",\"sidebar\":{\"width\":");
    push_json_number(&mut out, settings.sidebar.width);
    out.push_str(",\"collapsed\":");
    out.push_str(if settings.sidebar.collapsed {
        "true"
    } else {
        "false"
    });
    out.push_str("},\"theme\":");
    push_json_string(&mut out, settings.theme.as_str());
    out.push_str(",\"autosave\":{\"enabled\":");
    out.push_str(if settings.autosave.enabled {
        "true"
    } else {
        "false"
    });
    out.push_str(",\"intervalMs\":");
    push_json_number(&mut out, settings.autosave.interval_ms);
    out.push_str("},\"editor\":{\"fontSize\":");
    push_json_number(&mut out, settings.editor.font_size);
    out.push_str(",\"focusMode\":");
    out.push_str(if settings.editor.focus_mode {
        "true"
    } else {
        "false"
    });
    out.push_str(",\"typewriterMode\":");
    out.push_str(if settings.editor.typewriter_mode {
        "true"
    } else {
        "false"
    });
    out.push_str(",\"activeLineHighlight\":");
    out.push_str(if settings.editor.active_line_highlight {
        "true"
    } else {
        "false"
    });
    out.push_str(",\"fontFamily\":");
    push_json_string(&mut out, &settings.editor.font_family);
    out.push_str(",\"codeFontFamily\":");
    push_json_string(&mut out, &settings.editor.code_font_family);
    out.push_str("},\"recentFiles\":[");
    for (index, item) in settings.recent_files.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        push_json_string(&mut out, item);
    }
    out.push_str("],\"eyeCare\":");
    out.push_str(if settings.eye_care { "true" } else { "false" });
    out.push_str(",\"lastOpenDirs\":{");
    let mut first = true;
    if let Some(file) = settings.last_open_dirs.file.as_deref() {
        out.push_str("\"file\":");
        push_json_string(&mut out, file);
        first = false;
    }
    if let Some(workspace) = settings.last_open_dirs.workspace.as_deref() {
        if !first {
            out.push(',');
        }
        out.push_str("\"workspace\":");
        push_json_string(&mut out, workspace);
    }
    out.push_str("}}");
    out
}

/// 设置存储抽象（M0 起既有 API，保持兼容）：`read_raw` 读文件原文 + 诊断；
/// `write_raw` = 旧 `applySettingsPayload`（校验归一后原子写）；`snapshot` = 启动原文快照。
pub trait SettingsStore {
    /// 读原文 + 诊断（任何解析失败都返回 problem，不抛）。
    fn read_raw(&self) -> HostResult<SettingsRead>;
    /// 旧 `applySettingsPayload`：校验 → 归一（版本恒为当前）→ 原子写；返回归一后的原文。
    /// 损坏/版本不认识的载荷拒绝（保留磁盘原值），错误消息对齐旧 `设置内容无法解析，已保留原设置`。
    fn write_raw(&self, raw: &str) -> HostResult<String>;
    /// 启动瞬间的原文快照（旧 `snapshot()`；`None` = 没有配置文件或读不到）。
    fn snapshot(&self) -> Option<String>;
}

/// 落在磁盘 `settings.json` 的设置后端（旧 `settings-file.ts` 的落点）。
#[derive(Debug, Clone)]
pub struct JsonFileSettings {
    path: PathBuf,
    platform: String,
}

impl JsonFileSettings {
    /// 指定设置文件绝对路径（旧 main 用 `userData/settings.json`）；平台轴缺省 `win32`。
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            platform: "win32".to_string(),
        }
    }

    /// 平台轴（旧 m1-299）：`win32`/`darwin`，只影响侧栏默认宽与坏值兜底。
    pub fn with_platform(mut self, platform: impl Into<String>) -> Self {
        self.platform = platform.into();
        self
    }

    /// 设置文件路径。
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// 当前平台轴。
    pub fn platform(&self) -> &str {
        &self.platform
    }

    /// 旧 `host:settings:read` 语义：`raw` = 归一后序列化（恒 `Some`），`problem` = 本次读诊断。
    ///
    /// 旧 main 的 `read` 返回 `serializeSettings(settings.get())` + 启动时捕获的 `problem`；
    /// 文件后端无内存态时，用「读盘 + 按本后端平台归一」得到同一结果（写盘成功后与旧一致）。
    pub fn read_report(&self) -> HostResult<SettingsRead> {
        let read = self.read_raw()?;
        let report = parse_settings_report(read.raw.as_deref(), &self.platform);
        Ok(SettingsRead {
            raw: Some(serialize_settings(&report.settings)),
            problem: read.problem,
        })
    }

    /// 启动迁移（旧 `createSettingsFileStore`）：`migrated` 读入后立刻落盘 v3，避免每次启动重迁。
    /// 返回本次读诊断（`migrated` 仍原样返回给调用方告警）；迁移写失败不抛（旧只 warn）。
    pub fn migrate_if_needed(&self) -> HostResult<SettingsProblem> {
        let read = self.read_raw()?;
        if read.problem == SettingsProblem::Migrated {
            let report = parse_settings_report(read.raw.as_deref(), &self.platform);
            let normalized = serialize_settings(&report.settings);
            if let Some(parent) = self.path.parent().filter(|p| !p.as_os_str().is_empty()) {
                let _ = fs::create_dir_all(parent);
            }
            let _ = files::write_atomic(&self.path, &normalized);
        }
        Ok(read.problem)
    }
}

impl SettingsStore for JsonFileSettings {
    fn read_raw(&self) -> HostResult<SettingsRead> {
        // 旧 `readTextFileSync`：文件不存在、读不了（含路径是目录/无权限）都返回 null，
        // 调用方按「没有文件」处理（empty + 默认值），不抛、不挡启动。
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(_) => {
                return Ok(SettingsRead {
                    raw: None,
                    problem: SettingsProblem::Empty,
                });
            }
        };
        let Ok(text) = String::from_utf8(bytes) else {
            // 非 UTF-8：原文不可作为字符串返回；按损坏处理并保留磁盘原文件。
            return Ok(SettingsRead {
                raw: None,
                problem: SettingsProblem::Corrupt,
            });
        };
        if text.is_empty() {
            return Ok(SettingsRead {
                raw: Some(text),
                problem: SettingsProblem::Empty,
            });
        }
        let problem = parse_settings_report(Some(&text), &self.platform).problem;
        Ok(SettingsRead {
            raw: Some(text),
            problem,
        })
    }

    fn write_raw(&self, raw: &str) -> HostResult<String> {
        // 旧 `applySettingsPayload`：解析用缺省平台（win32），与 store 平台无关；
        // 损坏/版本不认识 → 拒绝（保留磁盘原值）；其余（含 empty/migrated/partial）→ 归一写盘。
        let report = parse_settings_report(Some(raw), "win32");
        if matches!(
            report.problem,
            SettingsProblem::Corrupt | SettingsProblem::UnsupportedVersion
        ) {
            return Err(HostError::InvalidInput(
                "设置内容无法解析，已保留原设置".to_string(),
            ));
        }
        // 旧 `applySettingsPayload` = `parseSettingsReport(raw)` → `store.update(incoming)`：
        // `update` 的合并链会再按 store 平台夹一次（只影响非有限宽度回落到哪档默认；正常载荷
        // 宽度已有限，逐值不变），这里补同一道平台收口，保持写回与旧 store.update 一致。
        let mut settings = report.settings;
        settings.sidebar.width =
            clamp_sidebar_width(settings.sidebar.width, settings.style, &self.platform);
        let normalized = serialize_settings(&settings);
        if let Some(parent) = self.path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        files::write_atomic(&self.path, &normalized)?;
        Ok(normalized)
    }

    fn snapshot(&self) -> Option<String> {
        fs::read_to_string(&self.path).ok()
    }
}

/// 旧 `md-studio` 目录一次性只读复制迁移的结果（旧 `LegacyUserDataMigration`）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LegacyMigration {
    /// 已复制的文件，元素形如 `md-studio/settings.json`。
    pub copied: Vec<String>,
    /// 旧有新也有、保留新值的文件，元素形如 `md-studio/settings.json`。
    pub skipped: Vec<String>,
    /// 复制失败的文件（旧 warn；不挡启动）。
    pub failed: Vec<String>,
}

/// 旧 `md-studio` 目录一次性只读复制迁移（旧 `migrateLegacyUserData`，默认参数）。
///
/// 规则：逐文件复制（只 `settings.json`/`journal.json`）；旧有新没有才复制；
/// 两边都有保留新值（记 skipped）；旧目录**只读**（不写、不删、不改名）；
/// 单个文件失败只记 `failed` 不抛。
pub fn migrate_legacy_user_data(app_data_root: &Path) -> LegacyMigration {
    migrate_legacy_user_data_with(app_data_root, USER_DATA_DIR_NAME, LEGACY_APP_NAMES)
}

/// 可注入当前目录名/历史名表的迁移实现（单测用；`app_data_root` 是 `%APPDATA%` 级根目录，不含应用名段）。
pub fn migrate_legacy_user_data_with(
    app_data_root: &Path,
    current_app_name: &str,
    legacy_names: &[&str],
) -> LegacyMigration {
    let target_dir = app_data_root.join(current_app_name);
    let mut migration = LegacyMigration::default();
    for legacy_name in legacy_names {
        // 防御：表里混进当前名等于把自己复制给自己，跳过。
        if *legacy_name == current_app_name {
            continue;
        }
        let legacy_dir = app_data_root.join(legacy_name);
        if !legacy_dir.is_dir() {
            continue;
        }
        for file_name in MIGRATED_FILES {
            let source = legacy_dir.join(file_name);
            if !source.is_file() {
                continue;
            }
            let target = target_dir.join(file_name);
            if target.exists() {
                migration.skipped.push(format!("{legacy_name}/{file_name}"));
                continue;
            }
            let result = fs::create_dir_all(&target_dir).and_then(|_| fs::copy(&source, &target));
            match result {
                Ok(_) => migration.copied.push(format!("{legacy_name}/{file_name}")),
                Err(_) => migration.failed.push(format!("{legacy_name}/{file_name}")),
            }
        }
    }
    migration
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use serde_json::json;
    use std::fs;

    fn store_in(dir: &TempDir) -> JsonFileSettings {
        JsonFileSettings::new(dir.path().join("userData").join("settings.json"))
    }

    #[test]
    fn missing_file_reads_as_empty_and_snapshot_none() {
        let dir = TempDir::new("settings-missing");
        let store = store_in(&dir);
        let read = store.read_raw().unwrap();
        assert_eq!(read.raw, None);
        assert_eq!(read.problem, SettingsProblem::Empty);
        assert_eq!(store.snapshot(), None);
    }

    #[test]
    fn defaults_match_old_factory() {
        let settings = default_settings();
        assert_eq!(settings.version, 3);
        assert_eq!(settings.style, ShellStyle::Outlook);
        assert_eq!(settings.sidebar.width, 300.0);
        assert!(!settings.sidebar.collapsed);
        assert_eq!(settings.theme, ThemeMode::System);
        assert!(settings.autosave.enabled);
        assert_eq!(settings.autosave.interval_ms, 2000.0);
        assert_eq!(settings.editor.font_size, 16.0);
        assert!(!settings.editor.focus_mode);
        assert!(!settings.editor.typewriter_mode);
        assert!(settings.editor.active_line_highlight);
        assert!(settings.recent_files.is_empty());
        assert_eq!(settings.last_open_dirs, LastOpenDirs::default());
        // 两套皮默认宽：settings 280、outlook 300、mac 260；mac 平台各皮同 240
        assert_eq!(
            sidebar_default_width_for(ShellStyle::Settings, "win32"),
            280.0
        );
        assert_eq!(sidebar_default_width_for(ShellStyle::Mac, "win32"), 260.0);
        assert_eq!(default_style_for("darwin"), ShellStyle::Mac);
        assert_eq!(default_style_for("win32"), ShellStyle::Outlook);
        assert_eq!(
            default_settings_for(ShellStyle::Mac, "darwin")
                .sidebar
                .width,
            240.0
        );
        assert_eq!(
            sidebar_default_width_for(ShellStyle::Outlook, "win32"),
            300.0
        );
        assert_eq!(
            sidebar_default_width_for(ShellStyle::Settings, "darwin"),
            240.0
        );
        assert_eq!(
            sidebar_default_width_for(ShellStyle::Outlook, "darwin"),
            240.0
        );
        assert_eq!(
            default_settings_for(ShellStyle::Settings, "win32")
                .sidebar
                .width,
            280.0
        );
        assert_eq!(
            default_settings_for(ShellStyle::Outlook, "darwin")
                .sidebar
                .width,
            240.0
        );
    }

    #[test]
    fn serialize_matches_old_key_order_and_roundtrips() {
        let mut settings = default_settings();
        settings.style = ShellStyle::Settings;
        settings.sidebar = SidebarSettings {
            width: 333.0,
            collapsed: true,
        };
        settings.theme = ThemeMode::Dark;
        settings.autosave = AutosaveSettings {
            enabled: false,
            interval_ms: 3000.0,
        };
        settings.editor = EditorSettings {
            font_size: 18.0,
            focus_mode: true,
            typewriter_mode: false,
            active_line_highlight: false,
            font_family: String::new(),
            code_font_family: String::new(),
        };
        settings.eye_care = false;
        settings.recent_files = vec!["C:\\a\\x.md".into(), "C:\\b\\y.md".into()];
        settings.last_open_dirs = LastOpenDirs {
            file: Some("C:\\a\\docs".into()),
            workspace: Some("C:\\a\\work".into()),
        };
        let raw = serialize_settings(&settings);
        assert_eq!(
            raw,
            r#"{"version":3,"style":"settings","sidebar":{"width":333,"collapsed":true},"theme":"dark","autosave":{"enabled":false,"intervalMs":3000},"editor":{"fontSize":18,"focusMode":true,"typewriterMode":false,"activeLineHighlight":false,"fontFamily":"","codeFontFamily":""},"recentFiles":["C:\\a\\x.md","C:\\b\\y.md"],"eyeCare":false,"lastOpenDirs":{"file":"C:\\a\\docs","workspace":"C:\\a\\work"}}"#
        );
        assert_eq!(parse_settings(Some(&raw), "win32"), settings);
        // lastOpenDirs 只写有值的栏
        let mut empty_dirs = settings.clone();
        empty_dirs.last_open_dirs = LastOpenDirs {
            file: None,
            workspace: Some("C:\\w".into()),
        };
        let raw = serialize_settings(&empty_dirs);
        assert!(
            raw.ends_with(r#""lastOpenDirs":{"workspace":"C:\\w"}}"#),
            "{raw}"
        );
        empty_dirs.last_open_dirs = LastOpenDirs::default();
        assert!(serialize_settings(&empty_dirs).ends_with(r#""lastOpenDirs":{}}"#));
    }

    #[test]
    fn empty_and_corrupt_inputs_fall_back_to_defaults_with_problem() {
        assert_eq!(
            parse_settings_report(None, "win32").problem,
            SettingsProblem::Empty
        );
        assert_eq!(
            parse_settings_report(Some(""), "win32").problem,
            SettingsProblem::Empty
        );
        assert_eq!(
            parse_settings_report(Some("   "), "win32").problem,
            SettingsProblem::Corrupt
        );
        for raw in ["{", "[]", "\"nope\"", "42", "null"] {
            let report = parse_settings_report(Some(raw), "win32");
            assert_eq!(report.problem, SettingsProblem::Corrupt, "raw={raw}");
            assert_eq!(report.settings, default_settings(), "raw={raw}");
        }
        assert_eq!(
            parse_settings_report(Some(r#"{"version":99,"sidebar":{"width":400}}"#), "win32")
                .problem,
            SettingsProblem::UnsupportedVersion
        );
        // 缺 version → unsupported-version（旧 `version !== SETTINGS_VERSION`）
        assert_eq!(
            parse_settings_report(Some(r#"{"theme":"dark"}"#), "win32").problem,
            SettingsProblem::UnsupportedVersion
        );
    }

    #[test]
    fn clamps_and_normalizes_field_by_field() {
        assert_eq!(
            clamp_sidebar_width(10.0, ShellStyle::Outlook, "win32"),
            200.0
        );
        assert_eq!(
            clamp_sidebar_width(10_000.0, ShellStyle::Outlook, "win32"),
            560.0
        );
        assert_eq!(
            clamp_sidebar_width(300.7, ShellStyle::Outlook, "win32"),
            301.0
        );
        assert_eq!(
            clamp_sidebar_width(f64::NAN, ShellStyle::Outlook, "win32"),
            300.0
        );
        assert_eq!(
            clamp_sidebar_width(f64::NAN, ShellStyle::Settings, "win32"),
            280.0
        );
        assert_eq!(
            clamp_sidebar_width(f64::INFINITY, ShellStyle::Outlook, "darwin"),
            240.0
        );
        assert_eq!(clamp_editor_font_size(2.0), 12.0);
        assert_eq!(clamp_editor_font_size(80.0), 24.0);
        assert_eq!(clamp_editor_font_size(15.4), 15.0);
        assert_eq!(clamp_editor_font_size(f64::INFINITY), 16.0);
        assert_eq!(clamp_autosave_interval(1.0), 500.0);
        assert_eq!(clamp_autosave_interval(1e9), 60_000.0);
        assert_eq!(clamp_autosave_interval(1500.6), 1501.0);
        assert_eq!(clamp_autosave_interval(f64::NAN), 2000.0);

        assert_eq!(normalize_theme_mode(&json!("light")), ThemeMode::Light);
        assert_eq!(normalize_theme_mode(&json!("dark")), ThemeMode::Dark);
        assert_eq!(normalize_theme_mode(&json!("system")), ThemeMode::System);
        assert_eq!(normalize_theme_mode(&json!("solarized")), ThemeMode::System);
        assert_eq!(normalize_theme_mode(&json!("Dark")), ThemeMode::System);
        assert_eq!(normalize_theme_mode(&json!(7)), ThemeMode::System);
        assert_eq!(normalize_style(&json!("settings")), ShellStyle::Settings);
        assert_eq!(normalize_style(&json!("outlook")), ShellStyle::Outlook);
        assert_eq!(normalize_style(&json!("mac")), ShellStyle::Mac);
        assert_eq!(normalize_style(&json!("fancy")), ShellStyle::Outlook);
        assert_eq!(normalize_style(&json!(7)), ShellStyle::Outlook);

        let parsed = parse_settings(
            Some(
                r#"{"version":3,"sidebar":{"width":"400"},"theme":"solarized","autosave":{"enabled":"yes","intervalMs":1},"editor":{"fontSize":80}}"#,
            ),
            "win32",
        );
        assert_eq!(parsed.sidebar.width, 300.0);
        assert!(!parsed.sidebar.collapsed);
        assert_eq!(parsed.theme, ThemeMode::System);
        assert!(parsed.autosave.enabled);
        assert_eq!(parsed.autosave.interval_ms, 500.0);
        assert_eq!(parsed.editor.font_size, 24.0);
    }

    #[test]
    fn v1_migrates_to_v3_preserving_sidebar() {
        let report = parse_settings_report(
            Some(r#"{"version":1,"sidebar":{"width":412,"collapsed":true}}"#),
            "win32",
        );
        assert_eq!(report.problem, SettingsProblem::Migrated);
        assert_eq!(report.settings.version, 3);
        assert_eq!(
            report.settings.sidebar,
            SidebarSettings {
                width: 412.0,
                collapsed: true,
            }
        );
        assert_eq!(report.settings.style, ShellStyle::Outlook);
        assert_eq!(report.settings.theme, ThemeMode::System);
        assert_eq!(report.settings.autosave, default_settings().autosave);
        assert_eq!(report.settings.editor, default_settings().editor);
        // v1 侧栏越界照样夹
        let clamped = parse_settings(Some(r#"{"version":1,"sidebar":{"width":9999}}"#), "win32");
        assert_eq!(clamped.sidebar.width, 560.0);
        // v1 里缺 width → 按皮/平台默认（mac 240）
        let mac = parse_settings(Some(r#"{"version":1}"#), "darwin");
        assert_eq!(mac.sidebar.width, 240.0);
    }

    #[test]
    fn v2_migrates_font_size_15_to_16_only() {
        let raw = r#"{"version":2,"sidebar":{"width":412,"collapsed":true},"theme":"dark","autosave":{"enabled":false,"intervalMs":3000},"editor":{"fontSize":15,"focusMode":true,"typewriterMode":false},"recentFiles":["C:\\a\\x.md"]}"#;
        let report = parse_settings_report(Some(raw), "win32");
        assert_eq!(report.problem, SettingsProblem::Migrated);
        assert_eq!(report.settings.version, 3);
        assert_eq!(report.settings.editor.font_size, 16.0);
        assert_eq!(
            report.settings.editor,
            EditorSettings {
                font_size: 16.0,
                focus_mode: true,
                typewriter_mode: false,
                active_line_highlight: true,
                font_family: String::new(),
                code_font_family: String::new(),
            }
        );
        assert_eq!(report.settings.sidebar.width, 412.0);
        assert_eq!(report.settings.theme, ThemeMode::Dark);
        assert_eq!(report.settings.recent_files, vec!["C:\\a\\x.md"]);
        // v2 非 15 字号原样保留
        let raw = r#"{"version":2,"sidebar":{"width":300,"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":20}}"#;
        let report = parse_settings_report(Some(raw), "win32");
        assert_eq!(report.problem, SettingsProblem::Migrated);
        assert_eq!(report.settings.editor.font_size, 20.0);
        // v2 带坏字段：partial 优先于 migrated
        let raw = r#"{"version":2,"sidebar":{"width":300,"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":15,"typewriterMode":"yes"}}"#;
        let report = parse_settings_report(Some(raw), "win32");
        assert_eq!(report.problem, SettingsProblem::Partial);
        assert!(!report.settings.editor.typewriter_mode);
        assert_eq!(report.settings.editor.font_size, 16.0);
        // v3 的 15 是合法选择，不迁移
        let raw = r#"{"version":3,"sidebar":{"width":300,"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":15}}"#;
        let report = parse_settings_report(Some(raw), "win32");
        assert_eq!(report.problem, SettingsProblem::Ok);
        assert_eq!(report.settings.editor.font_size, 15.0);
    }

    #[test]
    fn partial_detection_matches_old_rules() {
        // 缺键不算坏数据（旧文件没有 style/recentFiles/lastOpenDirs/activeLineHighlight 等新键）
        let report = parse_settings_report(Some(&serialize_settings(&default_settings())), "win32");
        assert_eq!(report.problem, SettingsProblem::Ok);

        // 坏 theme / style / autosave / editor 字段
        let bad_cases = [
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"solarized","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}),
                "theme",
            ),
            (
                json!({"version":3,"style":"fancy","sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}),
                "style",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":"yes","intervalMs":2000},"editor":{"fontSize":16}}),
                "autosave.enabled",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":"fast"},"editor":{"fontSize":16}}),
                "autosave.intervalMs",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":"huge"}}),
                "editor.fontSize",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16,"focusMode":"on"}}),
                "focusMode",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16,"typewriterMode":"on"}}),
                "typewriterMode",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16,"activeLineHighlight":"on"}}),
                "activeLineHighlight",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"recentFiles":"C:\\a.md"}),
                "recentFiles",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"recentFiles":["a",1]}),
                "recentFiles item",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"lastOpenDirs":["C:\\docs"]}),
                "lastOpenDirs array",
            ),
            (
                json!({"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"lastOpenDirs":{"file":7}}),
                "lastOpenDirs.file",
            ),
        ];
        for (value, label) in bad_cases {
            let raw = serde_json::to_string(&value).unwrap();
            assert_eq!(
                parse_settings_report(Some(&raw), "win32").problem,
                SettingsProblem::Partial,
                "case {label}"
            );
        }
        // 缺整组 / 缺 theme 也是 partial（旧 `!isRecord` / `normalizeThemeMode !== value`）
        for (value, label) in [
            (json!({"version":3,"theme":"system"}), "missing sidebar"),
            (
                json!({"version":3,"sidebar":{"width":300},"autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}),
                "missing theme",
            ),
        ] {
            let raw = serde_json::to_string(&value).unwrap();
            assert_eq!(
                parse_settings_report(Some(&raw), "win32").problem,
                SettingsProblem::Partial,
                "case {label}"
            );
        }
    }

    #[test]
    fn recent_files_and_last_open_dirs_normalize() {
        let report = parse_settings_report(
            Some(
                r#"{"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"recentFiles":["C:\\A\\x.md","c:/a/X.md","","C:\\b.md"],"lastOpenDirs":{"file":"C:\\a\\docs","workspace":"   "}}"#,
            ),
            "win32",
        );
        assert_eq!(report.problem, SettingsProblem::Ok);
        assert_eq!(
            report.settings.recent_files,
            vec!["C:\\A\\x.md", "C:\\b.md"]
        );
        assert_eq!(
            report.settings.last_open_dirs,
            LastOpenDirs {
                file: Some("C:\\a\\docs".into()),
                workspace: None,
            }
        );
        // 数组里夹非字符串：归一照丢，但报 partial（旧 `isStringArray` 口径）
        let report = parse_settings_report(
            Some(
                r#"{"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"recentFiles":["C:\\A\\x.md",7,"C:\\b.md"]}"#,
            ),
            "win32",
        );
        assert_eq!(report.problem, SettingsProblem::Partial);
        assert_eq!(
            report.settings.recent_files,
            vec!["C:\\A\\x.md", "C:\\b.md"]
        );
        // 上限 10
        let many: Vec<String> = (0..20).map(|i| format!("C:\\{i}.md")).collect();
        let normalized = normalize_recent_files(&json!(many));
        assert_eq!(normalized.len(), 10);
        assert_eq!(normalized[0], "C:\\0.md");
        // 只有一栏也照收；两栏都空 → {}
        let only_ws = parse_settings(
            Some(
                r#"{"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16},"lastOpenDirs":{"workspace":"C:\\w"}}"#,
            ),
            "win32",
        );
        assert_eq!(
            only_ws.last_open_dirs,
            LastOpenDirs {
                file: None,
                workspace: Some("C:\\w".into()),
            }
        );
    }

    #[test]
    fn platform_axis_defaults_apply_through_parse_chain() {
        for raw in [
            None,
            Some(""),
            Some("not json"),
            Some("[]"),
            Some(r#"{"version":99}"#),
        ] {
            let report = parse_settings_report(raw, "darwin");
            assert_eq!(report.settings.sidebar.width, 240.0);
        }
        assert_eq!(
            parse_settings(Some(r#"{"version":2,"style":"settings"}"#), "darwin")
                .sidebar
                .width,
            240.0
        );
        assert_eq!(
            parse_settings(
                Some(r#"{"version":3,"style":"outlook","sidebar":{"collapsed":false}}"#),
                "darwin"
            )
            .sidebar
            .width,
            240.0
        );
        // 盘上有宽度就照盘上走
        assert_eq!(
            parse_settings(Some(r#"{"version":3,"sidebar":{"width":411}}"#), "darwin")
                .sidebar
                .width,
            411.0
        );
        assert_eq!(
            parse_settings(Some(r#"{"version":3,"sidebar":{"width":411}}"#), "win32")
                .sidebar
                .width,
            411.0
        );
    }

    #[test]
    fn write_normalizes_and_forces_current_version() {
        let dir = TempDir::new("settings-write");
        let store = store_in(&dir);
        let written = store
            .write_raw(r#"{"version":3,"theme":"dark","editor":{"fontSize":999}}"#)
            .unwrap();
        assert!(written.starts_with(r#"{"version":3,"style":"outlook","sidebar":{"width":300,"collapsed":false},"theme":"dark""#), "{written}");
        assert!(written.contains(r#""editor":{"fontSize":24,"focusMode":false,"typewriterMode":false,"activeLineHighlight":true,"fontFamily":"","codeFontFamily":""}"#), "{written}");
        let read = store.read_raw().unwrap();
        assert_eq!(read.problem, SettingsProblem::Ok);
        assert_eq!(read.raw.as_deref(), Some(written.as_str()));
        assert_eq!(store.snapshot().as_deref(), Some(written.as_str()));
    }

    #[test]
    fn write_rejects_corrupt_or_unknown_version_without_touching_disk() {
        let dir = TempDir::new("settings-invalid-write");
        let store = store_in(&dir);
        store.write_raw(r#"{"version":3,"theme":"dark"}"#).unwrap();
        let before = fs::read_to_string(store.path()).unwrap();
        for bad in [
            "not json",
            "[1,2,3]",
            r#"{"theme":"dark"}"#,
            r#"{"version":99}"#,
        ] {
            let error = store.write_raw(bad).unwrap_err();
            assert!(matches!(error, HostError::InvalidInput(_)), "{bad}");
            assert!(
                error.to_string().contains("设置内容无法解析，已保留原设置"),
                "{error}"
            );
            assert_eq!(fs::read_to_string(store.path()).unwrap(), before);
        }
    }

    #[test]
    fn corrupt_file_is_kept_and_reported() {
        let dir = TempDir::new("settings-corrupt");
        let store = store_in(&dir);
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), "{not json").unwrap();
        let read = store.read_raw().unwrap();
        assert_eq!(read.problem, SettingsProblem::Corrupt);
        assert_eq!(read.raw.as_deref(), Some("{not json"));
        // 损坏文件原样保留：读取不覆盖它。
        assert_eq!(fs::read_to_string(store.path()).unwrap(), "{not json");
        // snapshot 仍返回原文（旧启动同步快照语义）。
        assert_eq!(store.snapshot().as_deref(), Some("{not json"));
        // read_report 回退默认值并报 corrupt（旧 main `read`）
        let report = store.read_report().unwrap();
        assert_eq!(report.problem, SettingsProblem::Corrupt);
        let defaults = serialize_settings(&default_settings());
        assert_eq!(report.raw.as_deref(), Some(defaults.as_str()));
        // 未迁移/损坏读取不写盘
        assert_eq!(fs::read_to_string(store.path()).unwrap(), "{not json");
    }

    #[test]
    fn legacy_versions_report_migrated_and_unknown_version_is_unsupported() {
        let dir = TempDir::new("settings-version");
        let store = store_in(&dir);
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), r#"{"version":2}"#).unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Partial);
        fs::write(
            store.path(),
            r#"{"version":2,"sidebar":{"width":300,"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":15}}"#,
        )
        .unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Migrated);
        fs::write(store.path(), r#"{"version":99}"#).unwrap();
        assert_eq!(
            store.read_raw().unwrap().problem,
            SettingsProblem::UnsupportedVersion
        );
        fs::write(store.path(), r#"{"version":3}"#).unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Partial);
        fs::write(store.path(), r#"{"version":3,"sidebar":{"width":300},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}"#).unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Ok);
    }

    #[test]
    fn migrate_if_needed_writes_v3_once_and_keeps_other_problems() {
        let dir = TempDir::new("settings-migrate");
        let store = store_in(&dir);
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(
            store.path(),
            r#"{"version":1,"sidebar":{"width":400,"collapsed":true}}"#,
        )
        .unwrap();
        assert_eq!(
            store.migrate_if_needed().unwrap(),
            SettingsProblem::Migrated
        );
        let written = fs::read_to_string(store.path()).unwrap();
        assert!(written.contains(r#""version":3"#), "{written}");
        assert!(written.contains(r#""width":400"#), "{written}");
        // 第二次读已迁移 → ok
        assert_eq!(store.migrate_if_needed().unwrap(), SettingsProblem::Ok);
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Ok);
        // 损坏文件不被迁移写覆盖
        fs::write(store.path(), "{bad").unwrap();
        assert_eq!(store.migrate_if_needed().unwrap(), SettingsProblem::Corrupt);
        assert_eq!(fs::read_to_string(store.path()).unwrap(), "{bad");
        // v3 缺 style 键：ok 且读入不回写
        let raw = r#"{"version":3,"sidebar":{"width":260,"collapsed":false},"theme":"system","autosave":{"enabled":true,"intervalMs":2000},"editor":{"fontSize":16}}"#;
        fs::write(store.path(), raw).unwrap();
        assert_eq!(store.migrate_if_needed().unwrap(), SettingsProblem::Ok);
        assert_eq!(fs::read_to_string(store.path()).unwrap(), raw);
    }

    #[test]
    fn legacy_user_data_migration_copies_only_whitelisted_files_once() {
        let dir = TempDir::new("legacy-userdata");
        let root = dir.path();
        let legacy = root.join("md-studio");
        fs::create_dir_all(legacy.join("Cache")).unwrap();
        fs::write(legacy.join("settings.json"), "{\"theme\":\"dark\"}").unwrap();
        fs::write(
            legacy.join("journal.json"),
            "{\"version\":1,\"entries\":[]}",
        )
        .unwrap();
        fs::write(legacy.join("extra-cache.bin"), "not-migrated").unwrap();

        let first = migrate_legacy_user_data(root);
        assert_eq!(
            first.copied,
            vec!["md-studio/settings.json", "md-studio/journal.json"]
        );
        assert!(first.skipped.is_empty());
        assert!(first.failed.is_empty());
        let target = root.join("HEHYMD");
        assert_eq!(
            fs::read_to_string(target.join("settings.json")).unwrap(),
            "{\"theme\":\"dark\"}"
        );
        assert_eq!(
            fs::read_to_string(target.join("journal.json")).unwrap(),
            "{\"version\":1,\"entries\":[]}"
        );
        // 白名单外的旧文件不带；旧目录原样只读
        assert!(!target.join("extra-cache.bin").exists());
        assert!(legacy.join("Cache").is_dir());
        assert_eq!(
            fs::read_to_string(legacy.join("extra-cache.bin")).unwrap(),
            "not-migrated"
        );
        // 幂等：第二次全 skipped，新值不被旧值重写
        fs::write(target.join("settings.json"), "{\"new\":1}").unwrap();
        let second = migrate_legacy_user_data(root);
        assert!(second.copied.is_empty());
        assert_eq!(
            second.skipped,
            vec!["md-studio/settings.json", "md-studio/journal.json"]
        );
        assert_eq!(
            fs::read_to_string(target.join("settings.json")).unwrap(),
            "{\"new\":1}"
        );
        // 坏 JSON 字节照抄，迁移层不解析
        let dir2 = TempDir::new("legacy-userdata-badjson");
        fs::create_dir_all(dir2.path().join("md-studio")).unwrap();
        fs::write(
            dir2.path().join("md-studio").join("settings.json"),
            "{\"theme\": dark",
        )
        .unwrap();
        let result = migrate_legacy_user_data(dir2.path());
        assert_eq!(result.copied, vec!["md-studio/settings.json"]);
        assert_eq!(
            fs::read_to_string(dir2.path().join("HEHYMD").join("settings.json")).unwrap(),
            "{\"theme\": dark"
        );
    }

    #[test]
    fn legacy_migration_defends_against_self_copy_and_missing_legacy() {
        let dir = TempDir::new("legacy-userdata-defense");
        let root = dir.path();
        fs::create_dir_all(root.join("md-studio")).unwrap();
        fs::write(root.join("md-studio").join("settings.json"), "{}").unwrap();
        // 当前名混进历史名表：不能把自己复制给自己
        let result = migrate_legacy_user_data_with(root, "md-studio", &["md-studio"]);
        assert!(result.copied.is_empty());
        assert!(result.skipped.is_empty());
        // 旧目录不存在：什么也不做
        let result = migrate_legacy_user_data_with(root, "HEHYMD", &["missing-dir"]);
        assert!(result.copied.is_empty());
        assert!(result.skipped.is_empty());
        // 缺 settings.json 的旧目录：不复制 journal 之外不存在的文件
        let dir2 = TempDir::new("legacy-userdata-missing-file");
        fs::create_dir_all(dir2.path().join("md-studio")).unwrap();
        let result = migrate_legacy_user_data(dir2.path());
        assert!(result.copied.is_empty());
    }

    #[test]
    fn read_report_returns_normalized_raw_with_problem() {
        let dir = TempDir::new("settings-read-report");
        let store = store_in(&dir);
        // 没有文件：默认值 + empty
        let report = store.read_report().unwrap();
        assert_eq!(report.problem, SettingsProblem::Empty);
        assert_eq!(
            report.raw.as_deref(),
            Some(serialize_settings(&default_settings()).as_str())
        );
        // v1 文件：归一为 v3 + migrated
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(
            store.path(),
            r#"{"version":1,"sidebar":{"width":400,"collapsed":true}}"#,
        )
        .unwrap();
        let report = store.read_report().unwrap();
        assert_eq!(report.problem, SettingsProblem::Migrated);
        assert!(report.raw.unwrap().contains(r#""version":3"#));
    }

    #[test]
    fn non_utf8_and_directory_paths_do_not_panic() {
        let dir = TempDir::new("settings-io");
        let store = store_in(&dir);
        fs::create_dir_all(store.path()).unwrap();
        // 路径是目录：旧 readTextFileSync 吞掉错误 → null → empty + 默认值（不抛、不挡启动）。
        let read = store.read_raw().unwrap();
        assert_eq!(read.raw, None);
        assert_eq!(read.problem, SettingsProblem::Empty);
        assert_eq!(store.snapshot(), None);
        let report = store.read_report().unwrap();
        assert_eq!(report.problem, SettingsProblem::Empty);
        assert_eq!(
            report.raw.as_deref(),
            Some(serialize_settings(&default_settings()).as_str())
        );
        // 非 UTF-8 文件：raw None + Corrupt，read_report 回退默认值
        let dir2 = TempDir::new("settings-nonutf8");
        let store2 = store_in(&dir2);
        fs::create_dir_all(store2.path().parent().unwrap()).unwrap();
        fs::write(store2.path(), [0xff, 0xfe, 0x00]).unwrap();
        let read = store2.read_raw().unwrap();
        assert_eq!(read.raw, None);
        assert_eq!(read.problem, SettingsProblem::Corrupt);
        let report = store2.read_report().unwrap();
        assert_eq!(report.problem, SettingsProblem::Corrupt);
        assert_eq!(
            report.raw.as_deref(),
            Some(serialize_settings(&default_settings()).as_str())
        );
    }
}
