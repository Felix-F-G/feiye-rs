# 从 1.12.2 升级到 2.0.0（迁移指南）

> 适用：旧仓 `HEHY` 1.12.2（Electron）→ `feiye-rs` 2.0.0（Tauri 2 + Rust）；Windows 为主，macOS 按 2026-12-28 指示假设通过（未公证，首次右键打开/`xattr -dr com.apple.quarantine`）。

## 一、升级前

1. 完全退出「扉页」（含托盘/后台）；保存未保存文档。
2. 备份（可选）：复制 `%APPDATA%\HEHYMD`（mac `~/Library/Application Support/HEHYMD`）到安全位置；两线共用同一数据目录，可随时回滚 1.12.2。
3. 记下旧版安装目录（1.12.2 默认 `%LOCALAPPDATA%\Programs\Feiye`）。

## 二、升级步骤（Windows）

1. 运行 `Feiye-2.0.0-setup-x64.exe`（不改目录）：若旧版仍装着（旧文件在）→ 沿用原目录覆盖升级；若旧版已卸载 → 默认装到 `%LOCALAPPDATA%\Programs\Feiye`。
2. 安装器会清旧名入口（`HEHYMD.exe`/旧快捷方式/旧开始菜单），注册新卸载器 `uninstall-HEHYMD.exe`、Uninstall 键 `HEHYMD`、开始菜单「卸载 扉页」。
3. 启动 2.0.0：设置/最近/标签/崩溃恢复日志沿用 `%APPDATA%\HEHYMD`；旧 `md-studio` 目录一次性只读复制迁移；设置 v1/v2→v3 自动升级。
4. 验证：打开旧文档/最近列表/设置（字号/主题/风格）/导出 HTML/本地图/拖图/搜索；对照 `tests/manual/2.0.0-acceptance.md` R1/R3/R10。

## 三、回滚到 1.12.2

1. 退出 2.0.0；卸载 2.0.0（**不要勾选「删除应用数据」**，保留 `%APPDATA%\HEHYMD`）。
2. 安装旧 1.12.2 包（旧仓 `HEHY` 1.12.x 维护线只修 P0）；启动后读同一 `%APPDATA%\HEHYMD`（设置 v3 兼容；v1/v2→v3 升级后的文件旧版能否读：回滚前先备份 `%APPDATA%\HEHYMD`；如旧版读不了 v3，用备份恢复）。
3. 旧仓只修 P0、不加功能；新功能只进 2.0（见 [old-repo-1.12.x-maintenance.md](old-repo-1.12.x-maintenance.md)）。

## 四、差异与已知缺口（2.0.0）

- 包体：Win setup 8.45 MB、mac dmg 11.08 MB/zip 10.40 MB（旧 ~120/127 MB）。
- 界面：Windows 无旧标题行（原生标题栏→标签条→工具栏「⋯ 菜单」→状态栏）；mac 保持原设计（系统菜单栏、无命令栏、应用名 Feiye）；状态栏首段「扉页」；命令面板 Ctrl+Shift+P/Cmd+Shift+P（Ctrl+K 仍是链接）；图标 B。
- 安装器：`%LOCALAPPDATA%\Programs\Feiye`、`uninstall-HEHYMD.exe`、Uninstall 键 `HEHYMD`、删数据勾选删 `%APPDATA%\HEHYMD`+`%LOCALAPPDATA%\HEHYMD`、不勾选保留。
- **已知缺口（不判/延后 2.0.1）**：打印/PDF（R1-4）、右键菜单弹层/复制图片、`notify` 轮询、Windows 未签名、mac 未公证、DOCX、WiX；详见 `docs/parity/2.0.1-candidates.md` 与 `docs/guides/release-notes.md` 2.0.0。
