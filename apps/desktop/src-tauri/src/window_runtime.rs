//! R3-1 真壳窗口外壳的 Tauri 运行时面（仅 Windows/macOS 编译；Linux 占位分支不编本模块）。
//!
//! 两条路径（对齐 `tauri.conf.json` 的 `create` 开关，Rust Host 维护）：
//! - `create: false`（**当前配置**，Rust Host `7b4345d` 已设）：由本模块用
//!   `WebviewWindowBuilder::from_config` 建窗，可带创建期平台 chrome：Windows
//!   `transparent(true)` + `EffectsBuilder::effect(Effect::Mica)` + 透明背景色；mac
//!   `TitleBarStyle::Overlay` + `hidden_title(true)`（旧 `hiddenInset` 口径）；config 另有全局
//!   `transparent: true`（Windows Mica 前提；mac 由 `macos-private-api` feature 生效，见 README §8.6）；
//! - `create: true`（回退路径）：Tauri 已按 `tauri.conf.json` 建好 `main` 窗，这里在 `setup`
//!   里做运行期调整（标题 `扉页`、`1280×860`、最小 `544×480`、居中），并尝试 Mica / mac Overlay。
//!
//! 已知缺口（证据见 README §R3-1「窗口外壳」）：
//! - Electron WCO `titleBarStyle:'hidden'` + `titleBarOverlay` 在 Tauri 2.11.6 **无 Windows 等价 API**
//!   （`TitleBarStyle` 仅 macOS；Windows 需 `decorations: false` + 自绘窗控/拖动区，属前端与设计裁定）；
//! - Mica 走 `window_vibrancy::apply_mica`，Tauri 文档要求窗口 transparent；当前 config 已
//!   `transparent: true`（`create: false` 路径），可见性**待 Windows 真机验证**（另需前端 `data-mica`，
//!   见 README §8.3）；
//! - 旧 `show: false` + `ready-to-show` 防白闪未搬（本模块显式 `visible(true)`，优先保证窗能出来）；
//! - mac `hiddenInset` 的 `hiddenTitle` 属创建期配置（`create: false` 路径已设）；`create: true`
//!   路径只能运行期切 `TitleBarStyle::Overlay`，标题文字是否隐藏待真机。

use tauri::Manager;

/// 在 `setup` 里装配主窗口（标题/尺寸/最小尺寸/居中 + 平台 chrome 尝试）。
pub fn setup_main_window(app: &tauri::App, boot_script: Option<&str>) -> tauri::Result<()> {
    let Some(config) = app.config().app.windows.iter().find(|w| w.label == "main") else {
        return Ok(());
    };
    if config.create {
        // 配置窗口已由 Tauri 在 setup 之前创建（tauri app::setup 先建 config windows）。
        if let Some(window) = app.get_webview_window("main") {
            apply_runtime_adjustments(&window)?;
        }
        return Ok(());
    }
    create_main_window(app, config, boot_script)?;
    Ok(())
}

/// 运行期调整（不依赖创建期选项）：标题、默认尺寸、最小尺寸、居中。
fn apply_runtime_adjustments(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.set_title(crate::window::WINDOW_TITLE)?;
    window.set_size(tauri::LogicalSize::new(
        crate::window::WINDOW_WIDTH,
        crate::window::WINDOW_HEIGHT,
    ))?;
    window.set_min_size(Some(tauri::LogicalSize::new(
        crate::window::WINDOW_MIN_WIDTH,
        crate::window::WINDOW_MIN_HEIGHT,
    )))?;
    window.center()?;
    #[cfg(target_os = "windows")]
    {
        use tauri::window::{Effect, EffectsBuilder};
        // 回退路径（create: true）窗口非 transparent：Tauri 文档要求 transparent 才可见 Mica；
        // 当前 config 已 create:false + transparent:true（README §8.6），本块只在回退路径生效。
        let _ = window.set_effects(EffectsBuilder::new().effect(Effect::Mica).build());
    }
    #[cfg(target_os = "macos")]
    {
        // 运行期只能切 title bar style；`hiddenTitle` 属创建期配置（见 create_main_window）。
        let _ = window.set_title_bar_style(tauri::TitleBarStyle::Overlay);
    }
    Ok(())
}

/// `create: false` 路径：按配置建主窗并补创建期平台 chrome。
///
/// R4-1a：`boot_script` 经 `WebviewWindowBuilder::initialization_script` 挂到创建期（Tauri 2.11.6
/// `WebviewWindowBuilder` 消费 self 返回 Self，脚本在页面脚本前执行）；`create:true` 回退路径无此入口，
/// 当前配置固定 `create:false`（README §12）。
fn create_main_window(
    app: &tauri::App,
    config: &tauri::utils::config::WindowConfig,
    boot_script: Option<&str>,
) -> tauri::Result<tauri::WebviewWindow> {
    #[allow(unused_mut)]
    let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), config)?
        .title(crate::window::WINDOW_TITLE)
        .inner_size(crate::window::WINDOW_WIDTH, crate::window::WINDOW_HEIGHT)
        .min_inner_size(
            crate::window::WINDOW_MIN_WIDTH,
            crate::window::WINDOW_MIN_HEIGHT,
        )
        .center()
        // 旧 Electron `show: false` + `ready-to-show` 防白闪：先隐藏，页面加载完成再 show；
        // 若页面加载事件没来（真机待验证）窗口会不可见——`create: true` 路径仍是配置的 visible 缺省 true。
        .visible(false)
        .on_page_load(|window, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                let _ = window.show();
            }
        });
    // R4-1a：首帧启动对象注入（页面脚本前执行；只读 `window.__FEIYE_BOOT__`）。
    if let Some(script) = boot_script {
        builder = builder.initialization_script(script);
    }
    #[cfg(target_os = "windows")]
    {
        use tauri::window::{Color, Effect, EffectsBuilder};
        // 旧 Electron Mica 前提：背景透 alpha（`backgroundColor: '#00000000'`）+ Mica；Tauri 走
        // transparent 窗口 + `window_vibrancy::apply_mica`（Effect::Mica）。不设 `decorations: false`
        // （Tauri 2.11 无 WCO 等价物；自绘窗控/拖动区归前端与设计裁定）。
        builder = builder
            .transparent(true)
            .background_color(Color(0, 0, 0, 0))
            .effects(EffectsBuilder::new().effect(Effect::Mica).build());
    }
    #[cfg(target_os = "macos")]
    {
        // 旧 mac `titleBarStyle: 'hiddenInset'`：Tauri 对应 Overlay + hiddenTitle（红黄绿灯内嵌左上）。
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }
    builder.build()
}
