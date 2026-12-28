# R4-20 macOS 窗口无法拖动（无拖动区）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/App.tsx、apps/desktop/src-tauri/capabilities/default.json
**Owner:** Lead
**里程碑:** M4

## 现象（锋哥 2026-12-25 mac 真机）

「macOS 版本：鼠标左键无法拖动扉页的窗体移动。」

## 根因

- r6 去掉了 Tauri 的 `.app__bar` 标题行（`tauriShell` 不渲染），mac 只剩原生标题栏（红黄绿）+ 标签条+正文；原 `.app__bar` 是 `-webkit-app-region: drag` 拖动区（Electron 的 WCO 拖动）；mac 没有命令栏（原设计）。
- mac 走 WKWebView：**不吃 `-webkit-app-region: drag`**；mac Tauri 标题栏为 `Overlay + hiddenTitle`，标题栏区域几乎全被内容/红黄绿占用 → 没有可拖区域。

## 修法（r7）

- 标签条 `.tabs` 加 **`data-tauri-drag-region`**（仅 mac Tauri：`tauriShell && macShell`；Tauri 2 WebView 的窗口拖动命中元素本身——标签/按钮是子元素，不被命中；空区=标签条剩余空段可拖）；
- `capabilities/default.json` 加 `core:window:allow-start-dragging`（`data-tauri-drag-region` 的 `mousedown` 需要 window.startDragging 权限）；
- 不改 mac 原设计（无命令栏/应用菜单在系统菜单栏）。

## 验收

- [x] mac 真机：按住标签条空区可拖动窗口；点标签/按钮仍正常；Windows 不受影响
- [x] r7 真机（或 r8 若 mac 包未含）

## Notes

- 2026-12-25 锋哥 mac 真机；r7 改（若 r7 mac 包已出则 r8 含）。
- 2026-12-26 r7 已发（id 497948511）；待真机复验。
- 2026-12-26 r7 回填：R7-2 留空「稍后验证，不影响下一步计划」；待真机复验。
- 2026-12-28 锋哥指示：不等 mac 回填、假设 mac 无问题；R7-2（标签条拖动）按通过处理；如有问题锋哥另发；关票。
- 2026-12-28 **2.0.0 RC mac 抽样 M-1..M-4 全部「对」**（锋哥回填：dmg 安装启动、状态栏「扉页」/图标 B/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计、导出 HTML/本地图/拖图/宽表、**双击 .md 冷/热 open-file**）；R4-24/R4-20/R1-5/R4-4 的 mac 项由「假设通过」升级为「已对（抽样）」。
