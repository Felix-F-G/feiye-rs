// Tauri 2 构建脚本：只在 Windows / macOS 目标上执行；Linux（Pod / CI 快检）只编占位分支。
fn main() {
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    tauri_build::build();
}
