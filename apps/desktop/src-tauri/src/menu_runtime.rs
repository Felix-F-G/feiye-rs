//! R3-1 原生菜单的 Tauri 运行时面（仅 Windows/macOS 编译；Linux 占位分支不编本模块）。
//!
//! 纯表/路由在 `menu.rs`；本文件只做两件事：
//! 1. `build_menu`：把 `menu_model()` 映射成 `tauri::menu` 对象（`Submenu`/`MenuItem`/
//!    `CheckMenuItem`/`PredefinedMenuItem`），命令/事件名取自 `fye_ipc` 常量；
//! 2. `handle_menu_event`：菜单点击 → `menu_action()` → `app.emit("host://…")` 或窗口/缩放动作。
//!
//! 与旧仓 `main/index.ts` 的 `menuHandlers` / `menu-invoke.ts` 逐条对齐：
//! - 文件/编辑/视图里的自定义项 → `host://files/*-requested`、`host://search/open-requested`、
//!   `host://view/*-requested`（void 事件，payload `null`）或 `host://appmenu/requested` `{ id }`；
//! - 预定义项（撤销/重做/剪切/复制/粘贴/全选/退出/隐藏其他/显示全部/全部置于顶层）由原生
//!   处理，不进 `on_menu_event`（muda 不派发预定义项事件）；
//! - 缩放/重载/开发者工具/全屏/隐藏/最小化/缩放窗口/最近打开在本文件执行。
//!
//! 事件订阅现状（R3-1）：`tauri-host-bridge.ts` 已订阅 files/view/search 的 10 条事件；
//! `host://appmenu/requested`、`host://appmenu/recent-missing`、`host://window/fullscreen-changed`
//! 尚未订阅（R3-11 接前端 `appMenu` 桥）；`host://files/open-requested` 已订阅（`files.onOpenRequested`）。

use std::sync::atomic::{AtomicBool, AtomicI32, Ordering};

use fye_ipc::events;
use fye_ipc::types::{FullscreenChangedEvent, HostAppMenuInvokeRequest};
use tauri::menu::{
    CheckMenuItemBuilder, IsMenuItem, Menu, MenuItemBuilder, PredefinedMenuItem, Submenu,
};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::menu::{
    MenuAction, MenuGroup, MenuNode, MenuPlatform, MenuState, Predefined, appmenu_request,
    menu_action, menu_model, recent_missing,
};

/// 全屏镜像（旧 main 在 `enter-full-screen`/`leave-full-screen` 推
/// `host://window/fullscreen-changed` `{ fullscreen }`）。
#[derive(Default)]
pub struct FullscreenState(pub AtomicBool);

/// 缩放档位×2（`AtomicI32` 存 `level * 2`，避免浮点原子；范围 [-8, 9] → [-16, 18]）。
#[derive(Default)]
pub struct ZoomState(pub AtomicI32);

/// 当前编译目标的菜单平台轴（与 `commands::platform_name()` 同一单源）。
pub fn platform() -> MenuPlatform {
    MenuPlatform::from_platform_name(crate::commands::platform_name())
}

fn build_predefined<R: Runtime>(
    app: &AppHandle<R>,
    kind: Predefined,
    label: &str,
) -> tauri::Result<PredefinedMenuItem<R>> {
    match kind {
        Predefined::Undo => PredefinedMenuItem::undo(app, Some(label)),
        Predefined::Redo => PredefinedMenuItem::redo(app, Some(label)),
        Predefined::Cut => PredefinedMenuItem::cut(app, Some(label)),
        Predefined::Copy => PredefinedMenuItem::copy(app, Some(label)),
        Predefined::Paste => PredefinedMenuItem::paste(app, Some(label)),
        Predefined::SelectAll => PredefinedMenuItem::select_all(app, Some(label)),
        Predefined::Quit => PredefinedMenuItem::quit(app, Some(label)),
        Predefined::HideOthers => PredefinedMenuItem::hide_others(app, Some(label)),
        Predefined::ShowAll => PredefinedMenuItem::show_all(app, Some(label)),
        Predefined::BringAllToFront => PredefinedMenuItem::bring_all_to_front(app, Some(label)),
    }
}

fn build_node<R: Runtime>(
    app: &AppHandle<R>,
    node: &MenuNode,
) -> tauri::Result<Box<dyn IsMenuItem<R>>> {
    match node {
        MenuNode::Item {
            id,
            label,
            accelerator,
            enabled,
        } => {
            let mut builder = MenuItemBuilder::with_id(*id, *label).enabled(*enabled);
            if let Some(accelerator) = accelerator {
                builder = builder.accelerator(*accelerator);
            }
            Ok(Box::new(builder.build(app)?))
        }
        MenuNode::Check {
            id,
            label,
            accelerator,
            checked,
        } => {
            let mut builder = CheckMenuItemBuilder::with_id(*id, *label).checked(*checked);
            if let Some(accelerator) = accelerator {
                builder = builder.accelerator(*accelerator);
            }
            Ok(Box::new(builder.build(app)?))
        }
        MenuNode::Predefined { kind, label } => Ok(Box::new(build_predefined(app, *kind, label)?)),
        MenuNode::Separator => Ok(Box::new(PredefinedMenuItem::separator(app)?)),
        MenuNode::Submenu {
            id,
            label,
            enabled,
            children,
        } => {
            let items: Vec<Box<dyn IsMenuItem<R>>> = children
                .iter()
                .map(|child| build_node(app, child))
                .collect::<tauri::Result<Vec<_>>>()?;
            let refs: Vec<&dyn IsMenuItem<R>> = items.iter().map(|item| item.as_ref()).collect();
            Ok(Box::new(Submenu::with_id_and_items(
                app, *id, *label, *enabled, &refs,
            )?))
        }
        MenuNode::Recent { id, label } => {
            let builder = MenuItemBuilder::with_id(id.as_str(), label.as_str());
            Ok(Box::new(builder.build(app)?))
        }
    }
}

fn build_group<R: Runtime>(app: &AppHandle<R>, group: &MenuGroup) -> tauri::Result<Submenu<R>> {
    let items: Vec<Box<dyn IsMenuItem<R>>> = group
        .entries
        .iter()
        .map(|entry| build_node(app, entry))
        .collect::<tauri::Result<Vec<_>>>()?;
    let refs: Vec<&dyn IsMenuItem<R>> = items.iter().map(|item| item.as_ref()).collect();
    Submenu::with_items(app, group.label, true, &refs)
}

/// 按 `menu_model` 建 Tauri 菜单（Windows：文件/编辑/视图/帮助；mac：应用/文件/编辑/格式/段落/插入/视图/窗口/帮助）。
pub fn build_menu<R: Runtime>(app: &AppHandle<R>, state: &MenuState) -> tauri::Result<Menu<R>> {
    let groups = menu_model(platform(), state);
    let submenus: Vec<Box<dyn IsMenuItem<R>>> = groups
        .iter()
        .map(|group| {
            build_group(app, group).map(|submenu| Box::new(submenu) as Box<dyn IsMenuItem<R>>)
        })
        .collect::<tauri::Result<Vec<_>>>()?;
    let refs: Vec<&dyn IsMenuItem<R>> = submenus.iter().map(|item| item.as_ref()).collect();
    Menu::with_items(app, &refs)
}

/// 全屏变化去重后发 `host://window/fullscreen-changed`（旧 `pushFullscreenState`）。
pub fn sync_fullscreen<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(fullscreen) = window.is_fullscreen() else {
        return;
    };
    let state = app.state::<FullscreenState>();
    let previous = state.0.swap(fullscreen, Ordering::SeqCst);
    if previous != fullscreen {
        let _ = app.emit(
            events::window::FULLSCREEN_CHANGED,
            FullscreenChangedEvent { fullscreen },
        );
    }
}

fn toggle_fullscreen<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let next = !window.is_fullscreen().unwrap_or(false);
    let _ = window.set_fullscreen(next);
    app.state::<FullscreenState>()
        .0
        .store(next, Ordering::SeqCst);
    let _ = app.emit(
        events::window::FULLSCREEN_CHANGED,
        FullscreenChangedEvent { fullscreen: next },
    );
}

fn current_zoom_level<R: Runtime>(app: &AppHandle<R>) -> f64 {
    app.state::<ZoomState>().0.load(Ordering::SeqCst) as f64 / 2.0
}

fn apply_zoom<R: Runtime>(app: &AppHandle<R>, level: f64) {
    let level = crate::window::clamp_zoom_level(level);
    app.state::<ZoomState>()
        .0
        .store((level * 2.0).round() as i32, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_zoom(crate::window::zoom_factor_for_level(level));
    }
}

/// 最近打开一条（旧 `openRecent`）：路径不存在 → `host://appmenu/recent-missing` `{ path }`；
/// 存在 → 读盘并推 `host://files/open-requested`（`HostFileContent`）；读失败按失效处理。
pub(crate) fn open_recent<R: Runtime>(app: &AppHandle<R>, path: &str) {
    if !std::path::Path::new(path).is_file() {
        let _ = app.emit(events::appmenu::RECENT_MISSING, recent_missing(path));
        return;
    }
    match crate::commands::files_read(path) {
        Ok(file) => {
            let _ = app.emit(events::files::OPEN_REQUESTED, file);
        }
        Err(_) => {
            let _ = app.emit(events::appmenu::RECENT_MISSING, recent_missing(path));
        }
    }
}

fn emit_app_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    let request: HostAppMenuInvokeRequest = appmenu_request(id);
    let _ = app.emit(events::appmenu::REQUESTED, request);
}

/// 顶栏下拉命令（旧 `createMenuInvoker` 的 Tauri 对应；`host_appmenu_invoke` 调用）：
/// - `recent.open` + path → 最近打开（存在则推 `host://files/open-requested`，失效则 `host://appmenu/recent-missing`）；
/// - role 类：`file.quit` → 关主窗（走 `CloseRequested` → 关窗确认，不绕过）；`edit.undo/redo/cut/copy/paste/select-all`
///   → WebView `document.execCommand`（**best-effort**：原生菜单的 Predefined 项才是权威路径；下拉点击的真机手感待验证）；
/// - 其余按 `menu_action(id)` 路由（`host://…` 事件 / 缩放 / 全屏 / 重载 / devtools / 窗口动作）；未知 → `unknown-command`。
pub fn invoke_app_menu<R: Runtime>(
    app: &AppHandle<R>,
    id: &str,
    path: Option<&str>,
) -> fye_ipc::types::HostAppMenuInvokeResult {
    use fye_ipc::types::HostAppMenuInvokeResult;
    if id.trim().is_empty() {
        return HostAppMenuInvokeResult::failed("unknown-command");
    }
    if id == "recent.open" {
        let Some(path) = path.map(str::trim).filter(|value| !value.is_empty()) else {
            return HostAppMenuInvokeResult::failed("missing-path");
        };
        open_recent(app, path);
        return HostAppMenuInvokeResult::ok();
    }
    match id {
        "file.quit" => {
            // 旧 `app.quit()`：单窗口应用关主窗（触发 CloseRequested → 关窗确认；不直接 exit 绕过）。
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
            HostAppMenuInvokeResult::ok()
        }
        "edit.undo" | "edit.redo" | "edit.cut" | "edit.copy" | "edit.paste" | "edit.select-all" => {
            let command = match id {
                "edit.undo" => "undo",
                "edit.redo" => "redo",
                "edit.cut" => "cut",
                "edit.copy" => "copy",
                "edit.paste" => "paste",
                _ => "selectAll",
            };
            match app.get_webview_window("main") {
                Some(window) => {
                    let script = format!("document.execCommand('{command}')");
                    if window.eval(script.as_str()).is_ok() {
                        HostAppMenuInvokeResult::ok()
                    } else {
                        HostAppMenuInvokeResult::failed("no-window")
                    }
                }
                None => HostAppMenuInvokeResult::failed("no-window"),
            }
        }
        _ => {
            if matches!(menu_action(id), MenuAction::None) {
                HostAppMenuInvokeResult::failed("unknown-command")
            } else {
                handle_menu_event(app, id);
                HostAppMenuInvokeResult::ok()
            }
        }
    }
}

/// 菜单点击路由：`on_menu_event` 的唯一入口（纯路由，不自己改文档状态）。
pub fn handle_menu_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    match menu_action(id) {
        MenuAction::EmitVoid(event) => {
            // void 事件 payload 为 `null`（旧 `sendToRenderer(channel)` 无参）
            let _ = app.emit(event, ());
        }
        MenuAction::EmitAppMenu(command) => emit_app_menu(app, command),
        MenuAction::ToggleFullscreen => toggle_fullscreen(app),
        MenuAction::ZoomIn => {
            let next = crate::window::zoom_in_level(current_zoom_level(app));
            apply_zoom(app, next);
        }
        MenuAction::ZoomOut => {
            let next = crate::window::zoom_out_level(current_zoom_level(app));
            apply_zoom(app, next);
        }
        MenuAction::ResetZoom => apply_zoom(app, crate::window::ZOOM_DEFAULT_LEVEL),
        MenuAction::Reload => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.reload();
            }
        }
        MenuAction::ToggleDevtools => {
            // `open_devtools`/`close_devtools` 在 tauri 2.11 的可用性由 **tauri 依赖 crate 的 feature**
            // 决定（`tauri` 侧 `#[cfg(any(debug_assertions, feature = "devtools"))]`），不是本 crate 的
            // cfg：Rust Host `7b4345d` 已给 `tauri` 加 `devtools` feature → release 也有这两个方法，
            // 直接调用即可（此前写 `feature = "devtools"` 会触发 unexpected_cfgs；第 6 次 run 实证）。
            if let Some(window) = app.get_webview_window("main") {
                if window.is_devtools_open() {
                    window.close_devtools();
                } else {
                    window.open_devtools();
                }
            }
        }
        MenuAction::HideApp => {
            // 只在 mac 应用菜单出现；`AppHandle::hide` 本身是 macOS-only API。
            #[cfg(target_os = "macos")]
            {
                let _ = app.hide();
            }
        }
        MenuAction::Minimize => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.minimize();
            }
        }
        MenuAction::ZoomWindow => {
            if let Some(window) = app.get_webview_window("main") {
                if window.is_maximized().unwrap_or(false) {
                    let _ = window.unmaximize();
                } else {
                    let _ = window.maximize();
                }
            }
        }
        MenuAction::OpenRecent { path } => open_recent(app, &path),
        MenuAction::None => {}
    }
}
