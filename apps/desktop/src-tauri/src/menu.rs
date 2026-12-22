//! R3-1 原生菜单**单表**（纯数据 + 事件路由；不 import tauri，Linux 单测可跑）。
//!
//! 对齐基准：旧仓 `apps/desktop/src/shared/app-menu.ts`（`createAppMenuModel` 唯一模型）+
//! `apps/desktop/src/main/menu-template.ts`（模板/平台分流）+ `main/index.ts` 的
//! `menuHandlers`（菜单项 → 渲染层意图/事件）。
//!
//! 口径（逐字对齐旧 `menu-template.ts`）：
//! - **分组/顺序/文案/快捷键**：Windows＝文件／编辑／视图／帮助（旧 Electron 原生菜单栏隐藏，
//!   只留快捷键；可见入口是渲染层顶栏下拉）；mac＝扉页（应用菜单）／文件／编辑／格式／段落／
//!   插入／视图／窗口／帮助（原生菜单可见）。
//! - **菜单项 id** 沿用旧 `AppMenuCommandId`（如 `file.open`、`view.focus-mode`、编辑器命令
//!   `format.bold` 等），不新造；`recent.open` 用 `recent.open|<path>` 编码路径（旧模板按点击闭包
//!   带 path，Tauri 菜单项只有 id）。
//! - **role 类项**（撤销/重做/剪切/复制/粘贴/全选/退出/隐藏其他/显示全部/全部置于顶层）在 Tauri
//!   落 `PredefinedMenuItem`（原生行为）；`PredefinedMenuItem` 不接受 accelerator，旧 Electron
//!   role 的默认键位（CmdOrCtrl+Z 等）由 WebView / CM6 键位表承担（见 README §R3-1）。
//! - **旧 role 但 Tauri 无对应预定义项**（`zoomIn`/`zoomOut`/`reload`/`toggleDevTools`）落自定义
//!   菜单项，accelerator 取 Electron role 默认值：放大 `CmdOrCtrl+=`（旧 `Ctrl+=` 主路径；
//!   Tauri 的 `Accelerator` 解析不支持 `Plus` 键，见 README）、缩小 `CmdOrCtrl+-`、
//!   重新加载 `CmdOrCtrl+R`、开发者工具 `Ctrl+Shift+I`（mac `Alt+Cmd+I`）。
//! - **旧自定义项**（`view.zoom-reset`、`view.toggle-fullscreen`、`view.source-mode`、
//!   `view.focus-mode`、`view.typewriter-mode`、`view.toggle-sidebar`、`view.toggle-theme`、
//!   `edit.find-replace`、`edit.search-workspace`、`file.settings`、`help.about`、`recent.clear`、
//!   31 条编辑器命令、`file.open/save/save-as/export-html/export-pdf`）仍为自定义 `MenuItem`，
//!   点击后按旧 `menuHandlers` 发 `host://…` 事件（void 事件 payload 为 `null`）。
//! - **最近打开**：旧 `syncMenu` 从设置真值 `recentFiles` 重建菜单；真壳启动时从
//!   `settings.json` 原文解析 `recentFiles` 建一次（上限 10、Windows 大小写不敏感去重，口径同
//!   `packages/host/src/recent-files.ts`）。运行期新增/清空后的菜单重建待设置桥接线
//!   （R3-7 / R3-11），本票只做启动态。

use fye_ipc::events;
use fye_ipc::types::{HostAppMenuInvokeRequest, RecentMissingEvent};

/// 菜单「最近打开」上限（旧 `RECENT_FILES_LIMIT = 10`，单源在 `packages/host/src/recent-files.ts`）。
pub const RECENT_FILES_LIMIT: usize = 10;

/// 最近打开项 id 前缀：`recent.open|<path>`（Tauri 菜单项只有 id，路径编码进 id）。
pub const RECENT_OPEN_PREFIX: &str = "recent.open|";

/// 菜单平台轴（对齐旧 `isMacHost(process.platform)`：只认 `darwin`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MenuPlatform {
    Windows,
    Mac,
}

impl MenuPlatform {
    /// `process.platform` 原值 → 菜单平台（非 `darwin` 一律 Windows 口径）。
    pub fn from_platform_name(platform: &str) -> Self {
        if platform == "darwin" {
            Self::Mac
        } else {
            Self::Windows
        }
    }
}

/// 菜单要镜像的视图态（旧 `AppMenuState` 的主进程侧镜像）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MenuState {
    /// 专注模式（真值在渲染层设置；启动态默认 false）。
    pub focus_mode: bool,
    /// 打字机模式（同上）。
    pub typewriter_mode: bool,
    /// 源码模式（真值只在渲染层；主进程镜像恒 false，与旧 `createMenuTemplate` 缺省一致）。
    pub source_mode: bool,
    /// 全屏（真值在窗口上；菜单勾选态镜像，启动 false）。
    pub fullscreen: bool,
    /// 最近打开（已倒序/去重/截断；见 [`recent_files_from_settings`]）。
    pub recent_files: Vec<String>,
}

/// Tauri `PredefinedMenuItem` 能表达的原生项（旧 Electron role 的对应物）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Predefined {
    Undo,
    Redo,
    Cut,
    Copy,
    Paste,
    SelectAll,
    Quit,
    HideOthers,
    ShowAll,
    BringAllToFront,
}

/// 菜单节点（纯数据；Tauri 侧按它建 `Menu`/`Submenu`/`MenuItem`/`CheckMenuItem`/`PredefinedMenuItem`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MenuNode {
    /// 自定义命令项（旧 `kind: 'command'`，无 role）。
    Item {
        id: &'static str,
        label: &'static str,
        accelerator: Option<&'static str>,
        enabled: bool,
    },
    /// 勾选项（旧 `kind: 'checkbox'`）。
    Check {
        id: &'static str,
        label: &'static str,
        accelerator: Option<&'static str>,
        checked: bool,
    },
    /// 原生预定义项（旧 `role` 在 Tauri 的对应物；不接受 accelerator）。
    Predefined {
        kind: Predefined,
        label: &'static str,
    },
    Separator,
    /// 子菜单（「最近打开」；空列表仍渲染但置灰，对齐旧模型）。
    Submenu {
        id: &'static str,
        label: &'static str,
        enabled: bool,
        children: Vec<MenuNode>,
    },
    /// 最近打开的一条（id＝`recent.open|<path>`，label＝basename）。
    Recent {
        id: String,
        label: String,
    },
}

/// 顶层菜单分组（label＝旧 `AppMenuGroup.label`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MenuGroup {
    pub label: &'static str,
    pub entries: Vec<MenuNode>,
}

/// 菜单点击后的执行动作（旧 `menuHandlers` / `menu-invoke.ts` 的路由口径）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MenuAction {
    /// 发一个 void 事件（`payload: null`；旧 `sendToRenderer(channel)` 无参）。
    EmitVoid(&'static str),
    /// 发 `host://appmenu/requested` `{ id }`（旧 `sendToRenderer('host:appmenu:requested', { id })`）。
    EmitAppMenu(&'static str),
    /// 切全屏 + 发 `host://window/fullscreen-changed` `{ fullscreen }`。
    ToggleFullscreen,
    ZoomIn,
    ZoomOut,
    ResetZoom,
    Reload,
    ToggleDevtools,
    /// mac 应用菜单「隐藏 扉页」（`AppHandle::hide`；不挂 accelerator，旧口径 `Cmd+H` 留给替换）。
    HideApp,
    /// mac 窗口菜单「最小化」（`Window::minimize`）。
    Minimize,
    /// mac 窗口菜单「缩放」（`maximize`/`unmaximize` 切换，对齐旧 role `zoom`）。
    ZoomWindow,
    /// 最近打开一条：存在则读盘发 `host://files/open-requested`，不存在发
    /// `host://appmenu/recent-missing` `{ path }`（旧 `openRecent` 口径）。
    OpenRecent {
        path: String,
    },
    /// 无动作（预定义项由原生处理；未知 id 不静默当成功）。
    None,
}

// ---------------------------------------------------------------------------
// 编辑器命令（旧 `shared/editor-command-menu.ts` 的 31 条：格式 11 + 段落 12 + 插入 7 + 粘贴为纯文本 1）
// ---------------------------------------------------------------------------

const FORMAT_COMMANDS: &[(&str, &str)] = &[
    ("format.bold", "加粗"),
    ("format.italic", "斜体"),
    ("format.strike", "删除线"),
    ("format.inlineCode", "行内代码"),
    ("format.underline", "下划线"),
    ("format.highlight", "高亮"),
    ("format.superscript", "上标"),
    ("format.subscript", "下标"),
    ("format.clear", "清除格式"),
    ("format.selectFormatText", "选中当前格式文本"),
    ("format.comment", "注释"),
];

const BLOCK_COMMANDS: &[(&str, &str)] = &[
    ("block.body", "正文"),
    ("block.heading1", "一级标题"),
    ("block.heading2", "二级标题"),
    ("block.heading3", "三级标题"),
    ("block.heading4", "四级标题"),
    ("block.heading5", "五级标题"),
    ("block.heading6", "六级标题"),
    ("block.bulletList", "无序列表"),
    ("block.orderedList", "有序列表"),
    ("block.taskList", "任务列表"),
    ("block.quote", "引用"),
    ("block.codeBlock", "代码块"),
];

const INSERT_COMMANDS: &[(&str, &str)] = &[
    ("insert.table", "表格"),
    ("format.link", "链接"),
    ("insert.image", "图片"),
    ("insert.thematicBreak", "分割线"),
    ("format.inlineMath", "行内公式"),
    ("insert.mathBlock", "公式块"),
    ("insert.mermaid", "Mermaid 图表"),
];

/// 编辑器命令全集（31 条；旧 `EDITOR_COMMAND_LABELS` 的键序＝格式 11／段落 12／插入 7／`edit.pastePlainText`）。
pub const EDITOR_COMMAND_IDS: &[&str] = &[
    "format.bold",
    "format.italic",
    "format.strike",
    "format.inlineCode",
    "format.underline",
    "format.highlight",
    "format.superscript",
    "format.subscript",
    "format.clear",
    "format.selectFormatText",
    "format.comment",
    "block.body",
    "block.heading1",
    "block.heading2",
    "block.heading3",
    "block.heading4",
    "block.heading5",
    "block.heading6",
    "block.bulletList",
    "block.orderedList",
    "block.taskList",
    "block.quote",
    "block.codeBlock",
    "insert.table",
    "format.link",
    "insert.image",
    "insert.thematicBreak",
    "format.inlineMath",
    "insert.mathBlock",
    "insert.mermaid",
    "edit.pastePlainText",
];

/// 是否是编辑器命令（旧 `isEditorCommandId`）。
pub fn is_editor_command(id: &str) -> bool {
    EDITOR_COMMAND_IDS.contains(&id)
}

// ---------------------------------------------------------------------------
// 菜单模型
// ---------------------------------------------------------------------------

fn item(id: &'static str, label: &'static str, accelerator: Option<&'static str>) -> MenuNode {
    MenuNode::Item {
        id,
        label,
        accelerator,
        enabled: true,
    }
}

fn check(
    id: &'static str,
    label: &'static str,
    accelerator: Option<&'static str>,
    checked: bool,
) -> MenuNode {
    MenuNode::Check {
        id,
        label,
        accelerator,
        checked,
    }
}

fn predefined(kind: Predefined, label: &'static str) -> MenuNode {
    MenuNode::Predefined { kind, label }
}

fn editor_group(label: &'static str, commands: &[(&'static str, &'static str)]) -> MenuGroup {
    MenuGroup {
        label,
        entries: commands
            .iter()
            .map(|(id, text)| item(id, text, None))
            .collect(),
    }
}

/// 最近打开子菜单（旧 `recentFilesSubmenu`）：空列表仍渲染、置灰；`清空最近打开` 随列表空/非空启停。
fn recent_submenu(recent_files: &[String]) -> MenuNode {
    let mut children: Vec<MenuNode> = recent_files
        .iter()
        .map(|path| MenuNode::Recent {
            id: format!("{RECENT_OPEN_PREFIX}{path}"),
            label: recent_label(path),
        })
        .collect();
    children.push(MenuNode::Separator);
    children.push(MenuNode::Item {
        id: "recent.clear",
        label: "清空最近打开",
        accelerator: None,
        enabled: !recent_files.is_empty(),
    });
    MenuNode::Submenu {
        id: "file.recent",
        label: "最近打开",
        enabled: !recent_files.is_empty(),
        children,
    }
}

fn file_menu(mac: bool, state: &MenuState) -> MenuGroup {
    let mut entries = vec![
        item("file.open", "打开…", Some("CmdOrCtrl+O")),
        item("file.save", "保存", Some("CmdOrCtrl+S")),
        item("file.save-as", "另存为…", Some("CmdOrCtrl+Shift+S")),
        item("file.export-html", "导出 HTML…", Some("CmdOrCtrl+Shift+E")),
        item("file.export-pdf", "导出 PDF…", Some("CmdOrCtrl+Shift+P")),
        MenuNode::Separator,
        recent_submenu(&state.recent_files),
    ];
    // mac 上「设置…」挪进应用菜单（`Cmd+,`）；Windows 文件菜单保留（旧 m1-306 平台分流）。
    if !mac {
        entries.push(item("file.settings", "设置…", None));
    }
    entries.push(MenuNode::Separator);
    entries.push(predefined(Predefined::Quit, "退出"));
    MenuGroup {
        label: "文件",
        entries,
    }
}

fn edit_menu(mac: bool) -> MenuGroup {
    let mut entries = vec![
        predefined(Predefined::Undo, "撤销"),
        predefined(Predefined::Redo, "重做"),
        MenuNode::Separator,
        predefined(Predefined::Cut, "剪切"),
        predefined(Predefined::Copy, "复制"),
        predefined(Predefined::Paste, "粘贴"),
    ];
    if mac {
        entries.push(item("edit.pastePlainText", "粘贴为纯文本", None));
        entries.push(MenuNode::Separator);
    }
    entries.push(predefined(Predefined::SelectAll, "全选"));
    entries.push(MenuNode::Separator);
    if mac {
        entries.push(item("edit.find-replace", "查找替换…", None));
    }
    entries.push(item("edit.search-workspace", "搜索工作区…", None));
    MenuGroup {
        label: "编辑",
        entries,
    }
}

fn view_menu(mac: bool, state: &MenuState) -> MenuGroup {
    let mut entries = Vec::new();
    if mac {
        entries.push(item("view.toggle-sidebar", "侧栏", None));
        entries.push(item("view.toggle-theme", "切换亮暗主题", None));
        entries.push(MenuNode::Separator);
    }
    entries.push(check(
        "view.source-mode",
        "源码模式",
        None,
        state.source_mode,
    ));
    entries.push(check("view.focus-mode", "专注模式", None, state.focus_mode));
    entries.push(check(
        "view.typewriter-mode",
        "打字机模式",
        None,
        state.typewriter_mode,
    ));
    entries.push(MenuNode::Separator);
    entries.push(item("view.zoom-reset", "实际大小", None));
    // 旧 Electron role zoomIn 默认键位 `CmdOrCtrl+Plus`；Tauri 的 `Accelerator` 解析没有 `Plus` 键
    // （muda `parse_code` 只认 `+`/`NUMPADADD` 等，`CmdOrCtrl++` 亦不成立），故取旧 m1-247 的主路径
    // `Ctrl+=`（`CmdOrCtrl+=`）；`Ctrl+Shift+=` 由前端 keydown 补（R3-2/R3-3，见 README §R3-1）。
    entries.push(item("view.zoom-in", "放大", Some("CmdOrCtrl+=")));
    entries.push(item("view.zoom-out", "缩小", Some("CmdOrCtrl+-")));
    entries.push(MenuNode::Separator);
    entries.push(item("view.reload", "重新加载", Some("CmdOrCtrl+R")));
    entries.push(item(
        "view.devtools",
        "开发者工具",
        Some(if mac { "Alt+Cmd+I" } else { "Ctrl+Shift+I" }),
    ));
    entries.push(MenuNode::Separator);
    entries.push(check(
        "view.toggle-fullscreen",
        "切换全屏",
        Some(if mac { "Cmd+Option+F" } else { "F11" }),
        state.fullscreen,
    ));
    MenuGroup {
        label: "视图",
        entries,
    }
}

fn help_menu() -> MenuGroup {
    MenuGroup {
        label: "帮助",
        entries: vec![item("help.about", "关于 扉页", None)],
    }
}

/// mac 应用菜单（旧 `createMacAppMenu`）：关于／设置…（Cmd+,）／隐藏 扉页（不挂 Cmd+H）／
/// 隐藏其他（Cmd+Alt+H，系统默认）／显示全部／退出 扉页（Cmd+Q，系统默认）。
fn app_menu() -> MenuGroup {
    MenuGroup {
        label: "扉页",
        entries: vec![
            item("app.about", "关于 扉页", None),
            MenuNode::Separator,
            item("app.settings", "设置…", Some("Cmd+,")),
            MenuNode::Separator,
            // 不用 Predefined::Hide：那会带系统默认 Cmd+H，而 mac 上 Cmd+H 让给「替换」
            // （旧 m1-296 口径；无快捷键的隐藏走自定义项 `app.hide`）。
            item("app.hide", "隐藏 扉页", None),
            predefined(Predefined::HideOthers, "隐藏其他"),
            predefined(Predefined::ShowAll, "显示全部"),
            MenuNode::Separator,
            predefined(Predefined::Quit, "退出 扉页"),
        ],
    }
}

/// mac 窗口菜单（旧 `createMacWindowMenu`）：中文文案，行为仍原生（最小化/缩放/全部置于顶层）。
fn window_menu() -> MenuGroup {
    MenuGroup {
        label: "窗口",
        entries: vec![
            // 最小化走自定义项挂 `Cmd+M`（旧 Electron role minimize 默认键位；Tauri 预定义项不挂键位）。
            item("window.minimize", "最小化", Some("Cmd+M")),
            // 缩放对齐旧 role zoom（Electron 无默认键位）：Tauri 侧切 maximize/unmaximize。
            item("window.zoom", "缩放", None),
            MenuNode::Separator,
            predefined(Predefined::BringAllToFront, "全部置于顶层"),
        ],
    }
}

/// 应用菜单模型（唯一表）。`state` 是主进程能镜像的视图态/最近打开。
pub fn menu_model(platform: MenuPlatform, state: &MenuState) -> Vec<MenuGroup> {
    let mac = platform == MenuPlatform::Mac;
    let mut groups = Vec::new();
    if mac {
        groups.push(app_menu());
    }
    groups.push(file_menu(mac, state));
    groups.push(edit_menu(mac));
    if mac {
        groups.push(editor_group("格式", FORMAT_COMMANDS));
        groups.push(editor_group("段落", BLOCK_COMMANDS));
        groups.push(editor_group("插入", INSERT_COMMANDS));
    }
    groups.push(view_menu(mac, state));
    if mac {
        groups.push(window_menu());
    }
    groups.push(help_menu());
    groups
}

/// 菜单里的一条文件名（旧 `recentLabel`：Windows 反斜杠与正斜杠都认，只取 basename）。
pub fn recent_label(path: &str) -> String {
    path.rsplit(['/', '\\'])
        .find(|part| !part.is_empty())
        .unwrap_or(path)
        .to_string()
}

/// 从设置文件原文取 `recentFiles`（旧 `bridges.settings.get().recentFiles`）。
///
/// 口径同 `packages/host/src/recent-files.ts` 的 `normalizeRecentFiles`：非数组→空；非字符串/空串
/// 丢弃；Windows 不区分大小写去重（保留首次出现，即更近的那条）；截到 [`RECENT_FILES_LIMIT`]。
/// 坏 JSON/缺键一律当空，不抛——设置文件被手改坏是常态。
pub fn recent_files_from_settings(raw: Option<&str>) -> Vec<String> {
    let Some(raw) = raw else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(raw) else {
        return Vec::new();
    };
    let Some(items) = value.get("recentFiles").and_then(|v| v.as_array()) else {
        return Vec::new();
    };
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let Some(path) = item.as_str().filter(|p| !p.trim().is_empty()) else {
            continue;
        };
        let key = path.replace('\\', "/").to_lowercase();
        if !seen.insert(key) {
            continue;
        }
        out.push(path.to_string());
        if out.len() >= RECENT_FILES_LIMIT {
            break;
        }
    }
    out
}

// ---------------------------------------------------------------------------
// 点击路由（旧 menuHandlers / menu-invoke.ts）
// ---------------------------------------------------------------------------

/// 菜单项 id → 执行动作。纯函数；真壳 `menu_runtime.rs` 按它 emit / 操作窗口。
pub fn menu_action(id: &str) -> MenuAction {
    if let Some(path) = id.strip_prefix(RECENT_OPEN_PREFIX) {
        return MenuAction::OpenRecent {
            path: path.to_string(),
        };
    }
    if let Some(editor_id) = EDITOR_COMMAND_IDS.iter().copied().find(|c| *c == id) {
        return MenuAction::EmitAppMenu(editor_id);
    }
    match id {
        "file.open" => MenuAction::EmitVoid(events::files::OPEN_DIALOG_REQUESTED),
        "file.save" => MenuAction::EmitVoid(events::files::SAVE_REQUESTED),
        "file.save-as" => MenuAction::EmitVoid(events::files::SAVE_AS_REQUESTED),
        "file.export-html" => MenuAction::EmitVoid(events::files::EXPORT_REQUESTED),
        "file.export-pdf" => MenuAction::EmitVoid(events::files::EXPORT_PDF_REQUESTED),
        "edit.search-workspace" => MenuAction::EmitVoid(events::search::OPEN_REQUESTED),
        "view.focus-mode" => MenuAction::EmitVoid(events::view::FOCUS_MODE_REQUESTED),
        "view.typewriter-mode" => MenuAction::EmitVoid(events::view::TYPEWRITER_MODE_REQUESTED),
        "view.source-mode" => MenuAction::EmitAppMenu("view.source-mode"),
        "view.toggle-sidebar" => MenuAction::EmitAppMenu("view.toggle-sidebar"),
        "view.toggle-theme" => MenuAction::EmitAppMenu("view.toggle-theme"),
        "edit.find-replace" => MenuAction::EmitAppMenu("edit.find-replace"),
        "file.settings" => MenuAction::EmitAppMenu("file.settings"),
        "app.settings" => MenuAction::EmitAppMenu("file.settings"),
        "help.about" => MenuAction::EmitAppMenu("help.about"),
        "app.about" => MenuAction::EmitAppMenu("help.about"),
        "recent.clear" => MenuAction::EmitAppMenu("recent.clear"),
        "view.zoom-in" => MenuAction::ZoomIn,
        "view.zoom-out" => MenuAction::ZoomOut,
        "view.zoom-reset" => MenuAction::ResetZoom,
        "view.reload" => MenuAction::Reload,
        "view.devtools" => MenuAction::ToggleDevtools,
        "view.toggle-fullscreen" => MenuAction::ToggleFullscreen,
        "app.hide" => MenuAction::HideApp,
        "window.minimize" => MenuAction::Minimize,
        "window.zoom" => MenuAction::ZoomWindow,
        _ => MenuAction::None,
    }
}

/// 发 `host://appmenu/requested` 的载荷（旧 `HostAppMenuInvokeRequest { id, path? }`）。
pub fn appmenu_request(id: &str) -> HostAppMenuInvokeRequest {
    HostAppMenuInvokeRequest {
        id: id.to_string(),
        path: None,
    }
}

/// 发 `host://appmenu/recent-missing` 的载荷（旧 `{ path }`）。
pub fn recent_missing(path: &str) -> RecentMissingEvent {
    RecentMissingEvent {
        path: path.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn flatten(nodes: &[MenuNode], out: &mut Vec<(String, String, String)>) {
        for node in nodes {
            match node {
                MenuNode::Item {
                    id,
                    label,
                    accelerator,
                    ..
                }
                | MenuNode::Check {
                    id,
                    label,
                    accelerator,
                    ..
                } => out.push((
                    (*id).to_string(),
                    (*label).to_string(),
                    accelerator.unwrap_or("").to_string(),
                )),
                MenuNode::Predefined { label, .. } => {
                    out.push(("-".into(), (*label).to_string(), String::new()))
                }
                MenuNode::Separator => out.push(("-".into(), "（分隔线）".into(), String::new())),
                MenuNode::Submenu {
                    id,
                    label,
                    children,
                    ..
                } => {
                    out.push(((*id).to_string(), (*label).to_string(), String::new()));
                    flatten(children, out);
                }
                MenuNode::Recent { id, label } => {
                    out.push((id.clone(), label.clone(), String::new()))
                }
            }
        }
    }

    fn ids(groups: &[MenuGroup]) -> Vec<String> {
        let mut rows = Vec::new();
        for group in groups {
            flatten(&group.entries, &mut rows);
        }
        rows.into_iter().map(|(id, _, _)| id).collect()
    }

    fn accelerators(groups: &[MenuGroup]) -> Vec<(String, String)> {
        let mut rows = Vec::new();
        for group in groups {
            flatten(&group.entries, &mut rows);
        }
        rows.into_iter()
            .filter(|(_, _, accel)| !accel.is_empty())
            .map(|(id, _, accel)| (id, accel))
            .collect()
    }

    #[test]
    fn windows_top_level_groups_and_order_match_old_model() {
        let groups = menu_model(MenuPlatform::Windows, &MenuState::default());
        let labels: Vec<&str> = groups.iter().map(|g| g.label).collect();
        assert_eq!(labels, ["文件", "编辑", "视图", "帮助"]);
    }

    #[test]
    fn mac_top_level_groups_and_order_match_old_template() {
        let groups = menu_model(MenuPlatform::Mac, &MenuState::default());
        let labels: Vec<&str> = groups.iter().map(|g| g.label).collect();
        assert_eq!(
            labels,
            [
                "扉页", "文件", "编辑", "格式", "段落", "插入", "视图", "窗口", "帮助"
            ]
        );
    }

    #[test]
    fn windows_menu_items_match_old_menu_template_verbatim() {
        let groups = menu_model(MenuPlatform::Windows, &MenuState::default());
        let mut rows = Vec::new();
        for group in &groups {
            flatten(&group.entries, &mut rows);
        }
        let labels: Vec<&str> = rows.iter().map(|(_, label, _)| label.as_str()).collect();
        assert_eq!(
            labels,
            [
                // 文件
                "打开…",
                "保存",
                "另存为…",
                "导出 HTML…",
                "导出 PDF…",
                "（分隔线）",
                "最近打开",
                "（分隔线）",
                "清空最近打开",
                "设置…",
                "（分隔线）",
                "退出",
                // 编辑
                "撤销",
                "重做",
                "（分隔线）",
                "剪切",
                "复制",
                "粘贴",
                "全选",
                "（分隔线）",
                "搜索工作区…",
                // 视图
                "源码模式",
                "专注模式",
                "打字机模式",
                "（分隔线）",
                "实际大小",
                "放大",
                "缩小",
                "（分隔线）",
                "重新加载",
                "开发者工具",
                "（分隔线）",
                "切换全屏",
                // 帮助
                "关于 扉页",
            ]
        );
    }

    #[test]
    fn mac_menu_items_include_app_window_and_editor_groups() {
        let groups = menu_model(MenuPlatform::Mac, &MenuState::default());
        let ids = ids(&groups);
        // 应用菜单（旧 createMacAppMenu）
        for id in ["app.about", "app.settings", "app.hide"] {
            assert!(ids.iter().any(|x| x == id), "缺 {id}");
        }
        // 窗口菜单（旧 createMacWindowMenu）
        for id in ["window.minimize", "window.zoom"] {
            assert!(ids.iter().any(|x| x == id), "缺 {id}");
        }
        // 格式／段落／插入三组：11 + 12 + 7 = 30 条编辑器命令，id 逐条来自旧 EDITOR_MENU_GROUPS
        let format = groups.iter().find(|g| g.label == "格式").unwrap();
        let block = groups.iter().find(|g| g.label == "段落").unwrap();
        let insert = groups.iter().find(|g| g.label == "插入").unwrap();
        assert_eq!(format.entries.len(), 11);
        assert_eq!(block.entries.len(), 12);
        assert_eq!(insert.entries.len(), 7);
        // 编辑器命令全集 31 条：三组 30 条 + 编辑菜单里的 pastePlainText
        assert_eq!(EDITOR_COMMAND_IDS.len(), 31);
        assert!(ids.iter().any(|x| x == "edit.pastePlainText"));
        // mac 文件菜单不再有「设置…」（挪进应用菜单，旧 m1-306 平台分流）
        let file = groups.iter().find(|g| g.label == "文件").unwrap();
        let file_ids: Vec<String> = {
            let mut rows = Vec::new();
            flatten(&file.entries, &mut rows);
            rows.into_iter().map(|(id, _, _)| id).collect()
        };
        assert!(!file_ids.iter().any(|x| x == "file.settings"));
        // mac 编辑菜单补「粘贴为纯文本」「查找替换…」
        let edit = groups.iter().find(|g| g.label == "编辑").unwrap();
        let mut edit_rows = Vec::new();
        flatten(&edit.entries, &mut edit_rows);
        let edit_ids: Vec<String> = edit_rows.into_iter().map(|(id, _, _)| id).collect();
        assert!(edit_ids.iter().any(|x| x == "edit.pastePlainText"));
        assert!(edit_ids.iter().any(|x| x == "edit.find-replace"));
        // mac 视图菜单补「侧栏」「切换亮暗主题」
        let view = groups.iter().find(|g| g.label == "视图").unwrap();
        let mut view_rows = Vec::new();
        flatten(&view.entries, &mut view_rows);
        let view_ids: Vec<String> = view_rows.into_iter().map(|(id, _, _)| id).collect();
        assert!(view_ids.iter().any(|x| x == "view.toggle-sidebar"));
        assert!(view_ids.iter().any(|x| x == "view.toggle-theme"));
    }

    #[test]
    fn explicit_and_electron_role_default_accelerators_match() {
        let win = accelerators(&menu_model(MenuPlatform::Windows, &MenuState::default()));
        let win_map: std::collections::HashMap<_, _> = win.into_iter().collect();
        // 旧模型 explicit 键位（逐字）
        assert_eq!(
            win_map.get("file.open").map(String::as_str),
            Some("CmdOrCtrl+O")
        );
        assert_eq!(
            win_map.get("file.save").map(String::as_str),
            Some("CmdOrCtrl+S")
        );
        assert_eq!(
            win_map.get("file.save-as").map(String::as_str),
            Some("CmdOrCtrl+Shift+S")
        );
        assert_eq!(
            win_map.get("file.export-html").map(String::as_str),
            Some("CmdOrCtrl+Shift+E")
        );
        assert_eq!(
            win_map.get("file.export-pdf").map(String::as_str),
            Some("CmdOrCtrl+Shift+P")
        );
        assert_eq!(
            win_map.get("view.toggle-fullscreen").map(String::as_str),
            Some("F11")
        );
        // 旧 role 默认键位（Tauri 侧由自定义项承担，取 Electron 默认）
        assert_eq!(
            win_map.get("view.zoom-in").map(String::as_str),
            Some("CmdOrCtrl+=")
        );
        assert_eq!(
            win_map.get("view.zoom-out").map(String::as_str),
            Some("CmdOrCtrl+-")
        );
        assert_eq!(
            win_map.get("view.reload").map(String::as_str),
            Some("CmdOrCtrl+R")
        );
        assert_eq!(
            win_map.get("view.devtools").map(String::as_str),
            Some("Ctrl+Shift+I")
        );
        // 旧模型里「无 accelerator」的项不许自造键位
        for id in [
            "file.settings",
            "edit.search-workspace",
            "view.source-mode",
            "view.focus-mode",
            "view.typewriter-mode",
            "view.zoom-reset",
            "help.about",
            "recent.clear",
            "format.bold",
            "block.body",
            "insert.table",
        ] {
            assert!(!win_map.contains_key(id), "{id} 不该有 accelerator");
        }

        let mac = accelerators(&menu_model(MenuPlatform::Mac, &MenuState::default()));
        let mac_map: std::collections::HashMap<_, _> = mac.into_iter().collect();
        assert_eq!(
            mac_map.get("view.toggle-fullscreen").map(String::as_str),
            Some("Cmd+Option+F")
        );
        assert_eq!(
            mac_map.get("view.devtools").map(String::as_str),
            Some("Alt+Cmd+I")
        );
        assert_eq!(
            mac_map.get("app.settings").map(String::as_str),
            Some("Cmd+,")
        );
        assert_eq!(
            mac_map.get("window.minimize").map(String::as_str),
            Some("Cmd+M")
        );
        // mac 隐藏不挂 Cmd+H（让给替换）
        assert!(!mac_map.contains_key("app.hide"));
        // mac 视图/编辑/格式组不挂键位（键位归渲染层）
        for id in [
            "view.source-mode",
            "view.focus-mode",
            "view.typewriter-mode",
            "view.toggle-sidebar",
            "view.toggle-theme",
            "edit.find-replace",
            "format.bold",
        ] {
            assert!(!mac_map.contains_key(id), "{id} 不该有 accelerator");
        }
    }

    #[test]
    fn recent_submenu_mirrors_settings_recent_files() {
        let state = MenuState {
            recent_files: vec!["C:\\docs\\a.md".into(), "/tmp/b.md".into()],
            ..Default::default()
        };
        let groups = menu_model(MenuPlatform::Windows, &state);
        let file = groups.iter().find(|g| g.label == "文件").unwrap();
        let submenu = file
            .entries
            .iter()
            .find_map(|node| match node {
                MenuNode::Submenu {
                    id,
                    label,
                    enabled,
                    children,
                } if *id == "file.recent" => Some((label, enabled, children)),
                _ => None,
            })
            .expect("文件菜单应有最近打开子菜单");
        assert_eq!(*submenu.0, "最近打开");
        assert!(*submenu.1);
        let recent: Vec<(&str, &str)> = submenu
            .2
            .iter()
            .filter_map(|node| match node {
                MenuNode::Recent { id, label } => Some((id.as_str(), label.as_str())),
                _ => None,
            })
            .collect();
        assert_eq!(
            recent,
            [
                ("recent.open|C:\\docs\\a.md", "a.md"),
                ("recent.open|/tmp/b.md", "b.md")
            ]
        );
        // 空列表：子菜单与「清空最近打开」都置灰（不可用与不存在要能分开看）
        let empty = menu_model(MenuPlatform::Windows, &MenuState::default());
        let file = empty.iter().find(|g| g.label == "文件").unwrap();
        let submenu = file
            .entries
            .iter()
            .find_map(|node| match node {
                MenuNode::Submenu {
                    id,
                    enabled,
                    children,
                    ..
                } if *id == "file.recent" => Some((*enabled, children)),
                _ => None,
            })
            .unwrap();
        assert!(!submenu.0);
        assert!(submenu.1.iter().any(|node| matches!(
            node,
            MenuNode::Item {
                id: "recent.clear",
                enabled: false,
                ..
            }
        )));
    }

    #[test]
    fn recent_files_from_settings_normalizes_like_old_host() {
        // 非数组/缺键/坏 JSON → 空
        assert!(recent_files_from_settings(None).is_empty());
        assert!(recent_files_from_settings(Some("not json")).is_empty());
        assert!(recent_files_from_settings(Some("{}")).is_empty());
        assert!(recent_files_from_settings(Some(r#"{"recentFiles":"x"}"#)).is_empty());
        // 非字符串/空串丢弃；Windows 大小写不敏感去重（留首次）；截到上限 10
        let raw =
            r#"{"recentFiles":["C:\\a\\B.md","  ","c:/A/b.md","D:\\c.md",1,null,"E:\\d.md"]}"#;
        assert_eq!(
            recent_files_from_settings(Some(raw)),
            vec![
                "C:\\a\\B.md".to_string(),
                "D:\\c.md".to_string(),
                "E:\\d.md".to_string()
            ]
        );
        let mut items = Vec::new();
        for i in 0..15 {
            items.push(format!(r#""C:\\{i}.md""#));
        }
        let raw = format!(r#"{{"recentFiles":[{}]}}"#, items.join(","));
        assert_eq!(
            recent_files_from_settings(Some(&raw)).len(),
            RECENT_FILES_LIMIT
        );
    }

    #[test]
    fn recent_label_takes_basename_of_windows_and_posix_paths() {
        assert_eq!(recent_label(r"C:\docs\a.md"), "a.md");
        assert_eq!(recent_label("/tmp/b.md"), "b.md");
        assert_eq!(recent_label("C:/docs/c.md"), "c.md");
        assert_eq!(recent_label("no-slash.md"), "no-slash.md");
        assert_eq!(recent_label("C:\\docs\\"), "docs");
    }

    #[test]
    fn menu_actions_match_old_handlers() {
        use fye_ipc::events;
        assert_eq!(
            menu_action("file.open"),
            MenuAction::EmitVoid(events::files::OPEN_DIALOG_REQUESTED)
        );
        assert_eq!(
            menu_action("file.save"),
            MenuAction::EmitVoid(events::files::SAVE_REQUESTED)
        );
        assert_eq!(
            menu_action("file.save-as"),
            MenuAction::EmitVoid(events::files::SAVE_AS_REQUESTED)
        );
        assert_eq!(
            menu_action("file.export-html"),
            MenuAction::EmitVoid(events::files::EXPORT_REQUESTED)
        );
        assert_eq!(
            menu_action("file.export-pdf"),
            MenuAction::EmitVoid(events::files::EXPORT_PDF_REQUESTED)
        );
        assert_eq!(
            menu_action("edit.search-workspace"),
            MenuAction::EmitVoid(events::search::OPEN_REQUESTED)
        );
        assert_eq!(
            menu_action("view.focus-mode"),
            MenuAction::EmitVoid(events::view::FOCUS_MODE_REQUESTED)
        );
        assert_eq!(
            menu_action("view.typewriter-mode"),
            MenuAction::EmitVoid(events::view::TYPEWRITER_MODE_REQUESTED)
        );
        // 走 appmenu 意图通道的（旧 menuHandlers 的 sendToRenderer('host:appmenu:requested', …)）
        for (id, expected) in [
            ("view.source-mode", "view.source-mode"),
            ("view.toggle-sidebar", "view.toggle-sidebar"),
            ("view.toggle-theme", "view.toggle-theme"),
            ("edit.find-replace", "edit.find-replace"),
            ("file.settings", "file.settings"),
            ("app.settings", "file.settings"),
            ("help.about", "help.about"),
            ("app.about", "help.about"),
            ("recent.clear", "recent.clear"),
            ("format.bold", "format.bold"),
            ("block.heading1", "block.heading1"),
            ("insert.table", "insert.table"),
            ("edit.pastePlainText", "edit.pastePlainText"),
        ] {
            assert_eq!(menu_action(id), MenuAction::EmitAppMenu(expected), "{id}");
        }
        // 窗口/缩放/开发工具类走真壳动作（旧 role 或 menuHandlers 的窗口操作）
        assert_eq!(menu_action("view.zoom-in"), MenuAction::ZoomIn);
        assert_eq!(menu_action("view.zoom-out"), MenuAction::ZoomOut);
        assert_eq!(menu_action("view.zoom-reset"), MenuAction::ResetZoom);
        assert_eq!(menu_action("view.reload"), MenuAction::Reload);
        assert_eq!(menu_action("view.devtools"), MenuAction::ToggleDevtools);
        assert_eq!(
            menu_action("view.toggle-fullscreen"),
            MenuAction::ToggleFullscreen
        );
        assert_eq!(menu_action("app.hide"), MenuAction::HideApp);
        assert_eq!(menu_action("window.minimize"), MenuAction::Minimize);
        assert_eq!(menu_action("window.zoom"), MenuAction::ZoomWindow);
        // 最近打开一条：路径编进 id；旧 openRecent 口径
        assert_eq!(
            menu_action("recent.open|C:\\docs\\a.md"),
            MenuAction::OpenRecent {
                path: "C:\\docs\\a.md".into()
            }
        );
        // 预定义项/未知 id 不发假事件
        assert_eq!(menu_action("edit.undo"), MenuAction::None);
        assert_eq!(menu_action("does.not.exist"), MenuAction::None);
        // 载荷形状
        assert_eq!(appmenu_request("help.about").id, "help.about");
        assert!(appmenu_request("help.about").path.is_none());
        assert_eq!(recent_missing("C:\\gone.md").path, "C:\\gone.md");
    }

    #[test]
    fn editor_command_ids_match_shared_table() {
        assert_eq!(FORMAT_COMMANDS.len(), 11);
        assert_eq!(BLOCK_COMMANDS.len(), 12);
        assert_eq!(INSERT_COMMANDS.len(), 7);
        // 顺序＝旧 EDITOR_COMMAND_LABELS 书写顺序（id 集合逐个相等）
        assert_eq!(
            EDITOR_COMMAND_IDS,
            [
                "format.bold",
                "format.italic",
                "format.strike",
                "format.inlineCode",
                "format.underline",
                "format.highlight",
                "format.superscript",
                "format.subscript",
                "format.clear",
                "format.selectFormatText",
                "format.comment",
                "block.body",
                "block.heading1",
                "block.heading2",
                "block.heading3",
                "block.heading4",
                "block.heading5",
                "block.heading6",
                "block.bulletList",
                "block.orderedList",
                "block.taskList",
                "block.quote",
                "block.codeBlock",
                "insert.table",
                "format.link",
                "insert.image",
                "insert.thematicBreak",
                "format.inlineMath",
                "insert.mathBlock",
                "insert.mermaid",
                "edit.pastePlainText",
            ]
        );
        assert!(is_editor_command("format.bold"));
        assert!(!is_editor_command("edit.undo"));
    }

    #[test]
    fn checkboxes_mirror_view_state() {
        let state = MenuState {
            focus_mode: true,
            typewriter_mode: false,
            source_mode: true,
            fullscreen: true,
            recent_files: Vec::new(),
        };
        let groups = menu_model(MenuPlatform::Windows, &state);
        let view = groups.iter().find(|g| g.label == "视图").unwrap();
        let checks: Vec<(&str, bool)> = view
            .entries
            .iter()
            .filter_map(|node| match node {
                MenuNode::Check { id, checked, .. } => Some((*id, *checked)),
                _ => None,
            })
            .collect();
        assert_eq!(
            checks,
            [
                ("view.source-mode", true),
                ("view.focus-mode", true),
                ("view.typewriter-mode", false),
                ("view.toggle-fullscreen", true)
            ]
        );
    }
}
