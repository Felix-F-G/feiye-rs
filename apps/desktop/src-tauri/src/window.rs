//! R3-1 真壳窗口外壳常量与缩放数学（纯数据；Linux 单测可跑，不 import tauri）。
//!
//! 对齐基准（旧仓 1.12.2）：
//! - 窗口：标题 `扉页`、`1280×860`、最小 `544×480`（旧 `main/index.ts` 的
//!   `width: 1280, height: 860, minWidth: SHELL_MIN_WINDOW_WIDTH, minHeight: 480`；
//!   `SHELL_MIN_WINDOW_WIDTH = 544` 单源在旧 `shared/shell.ts:175`）；
//! - 缩放：Electron `webContents.getZoomLevel()` 档位 `[-8, 9]`、步长 `0.5`（旧
//!   `main/menu-invoke.ts` 的 `ZOOM_MIN_LEVEL`/`ZOOM_MAX_LEVEL`/`ZOOM_STEP`）；
//!   Tauri `Webview::set_zoom(scale_factor)` 吃的是缩放倍率，Chromium 档位 L 对应倍率
//!   `1.2^L`（Chromium 的 zoom level 定义），故 `zoom_factor_for_level` 做这一层换算。
//!
//! 未做（见 README §R3-1「窗口外壳」）：Electron WCO `titleBarStyle: 'hidden'` +
//! `titleBarOverlay` 在 Tauri 2.11.6 无 Windows 等价 API；Mica 走 `set_effects` 需要
//! transparent 窗口（`tauri.conf.json` 由 Rust Host 维护）；mac `hiddenInset` 需要
//! `titleBarStyle: "Overlay"` + `hiddenTitle: true` 的创建期配置。

/// 窗口标题（旧 `PRODUCT_DISPLAY_NAME`）。
pub const WINDOW_TITLE: &str = "扉页";

/// 默认窗口宽（旧 `main/index.ts` `width: 1280`）。
pub const WINDOW_WIDTH: f64 = 1280.0;

/// 默认窗口高（旧 `main/index.ts` `height: 860`）。
pub const WINDOW_HEIGHT: f64 = 860.0;

/// 最小窗宽（旧 `SHELL_MIN_WINDOW_WIDTH = 544`，`shared/shell.ts:175`；M1-79 定案）。
pub const WINDOW_MIN_WIDTH: f64 = 544.0;

/// 最小窗高（旧 `main/index.ts` `minHeight: 480`）。
pub const WINDOW_MIN_HEIGHT: f64 = 480.0;

/// Electron 缩放档位下限（旧 `ZOOM_MIN_LEVEL = -8`）。
pub const ZOOM_MIN_LEVEL: f64 = -8.0;

/// Electron 缩放档位上限（旧 `ZOOM_MAX_LEVEL = 9`）。
pub const ZOOM_MAX_LEVEL: f64 = 9.0;

/// Electron 缩放步长（旧 `ZOOM_STEP = 0.5`）。
pub const ZOOM_STEP: f64 = 0.5;

/// 缩放默认档位（`实际大小` 归零＝1.0 倍）。
pub const ZOOM_DEFAULT_LEVEL: f64 = 0.0;

/// 钳制缩放档位到旧 Electron 口径 `[-8, 9]`；非有限值回落默认档（不把 NaN 传进 WebView）。
pub fn clamp_zoom_level(level: f64) -> f64 {
    if !level.is_finite() {
        return ZOOM_DEFAULT_LEVEL;
    }
    level.clamp(ZOOM_MIN_LEVEL, ZOOM_MAX_LEVEL)
}

/// 放大一档（旧 role `zoomIn` 的 `applyZoomIn`：`min(9, current + 0.5)`）。
pub fn zoom_in_level(level: f64) -> f64 {
    clamp_zoom_level(clamp_zoom_level(level) + ZOOM_STEP)
}

/// 缩小一档（旧 role `zoomOut`：`max(-8, current - 0.5)`）。
pub fn zoom_out_level(level: f64) -> f64 {
    clamp_zoom_level(clamp_zoom_level(level) - ZOOM_STEP)
}

/// Electron 缩放档位 → Chromium/Tauri 缩放倍率（`1.2^level`；档位 0＝1.0 倍）。
pub fn zoom_factor_for_level(level: f64) -> f64 {
    1.2_f64.powf(clamp_zoom_level(level))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_shell_constants_match_old_main_window() {
        assert_eq!(WINDOW_TITLE, "扉页");
        assert_eq!(WINDOW_WIDTH, 1280.0);
        assert_eq!(WINDOW_HEIGHT, 860.0);
        assert_eq!(WINDOW_MIN_WIDTH, 544.0);
        assert_eq!(WINDOW_MIN_HEIGHT, 480.0);
        // 旧 Electron 窗口尺寸不是 tauri.conf.json 里的 1200×800 / 800×600（R0-4 占位，待 Rust Host 对齐）：
        // 窗口运行期调整见 window_runtime（R3-1）；常量断言只钉旧仓值，不钉配置值。
    }

    #[test]
    fn zoom_levels_match_old_menu_invoke_constants() {
        assert_eq!(ZOOM_MIN_LEVEL, -8.0);
        assert_eq!(ZOOM_MAX_LEVEL, 9.0);
        assert_eq!(ZOOM_STEP, 0.5);
        assert_eq!(ZOOM_DEFAULT_LEVEL, 0.0);
        // 放大/缩小各一档，钳在 [-8, 9]
        assert_eq!(zoom_in_level(0.0), 0.5);
        assert_eq!(zoom_out_level(0.0), -0.5);
        assert_eq!(zoom_in_level(8.5), 9.0);
        assert_eq!(zoom_in_level(9.0), 9.0);
        assert_eq!(zoom_out_level(-7.5), -8.0);
        assert_eq!(zoom_out_level(-8.0), -8.0);
        // 非有限值回落默认档
        assert_eq!(clamp_zoom_level(f64::NAN), 0.0);
        // 非有限输入先回落默认档再走一档：Infinity → 0.0 → 0.5（不把 NaN/Inf 传进 WebView）
        assert_eq!(zoom_in_level(f64::INFINITY), 0.5);
    }

    #[test]
    fn zoom_factor_is_chromium_1_2_pow_level() {
        assert!((zoom_factor_for_level(0.0) - 1.0).abs() < 1e-12);
        assert!((zoom_factor_for_level(0.5) - 1.2_f64.sqrt()).abs() < 1e-12);
        assert!((zoom_factor_for_level(-0.5) - 1.0 / 1.2_f64.sqrt()).abs() < 1e-12);
        // 档位钳制同样作用在倍率上
        assert!((zoom_factor_for_level(100.0) - 1.2_f64.powi(9)).abs() < 1e-9);
        assert!((zoom_factor_for_level(-100.0) - 1.2_f64.powi(-8)).abs() < 1e-12);
    }
}
