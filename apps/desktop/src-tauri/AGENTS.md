# feiye-rs / apps/desktop/src-tauri — Rust 壳 / NSIS / 平台能力（子系统规范）

> 上级：`../../../AGENTS.md`（项目规范，优先）；本文只记本目录的坑与取证口径。写区：`apps/desktop/src-tauri/**`、`crates/host/**`、`crates/ipc/**`（Rust Host/Platform）。

## 平台能力（Electron vs Tauri，2.0.1–2.0.9 实测）

| 能力 | Electron | Tauri 2.11 | 现行口径 |
|---|---|---|---|
| 导出 PDF | 主进程隐窗 `printToPDF` 直存 `.pdf` | **无 `printToPDF` 等价**（wry `print()` 仅 macOS 弹对话框；`window.print()` 全平台） | A 路线：渲染层隐藏 iframe 打印版 HTML → `window.print()` 系统打印对话框（Win 选 Microsoft Print to PDF / mac 存储为 PDF）；`host_files_export_pdf` 仍不注册；Electron 不变 |
| 右键菜单 | 原生 `Menu.popup` | `host_menu_popup` Err（无原生弹层） | 渲染层自绘 `ContextMenu`（复用 `buildContextMenu` 模型；`data-cell-edit-keep`；根限高可滚 + 子菜单 fixed） |
| 复制图片 | `clipboard.read`/nativeImage | `host_menu_copy_image` Err | 菜单项置灰（不假装成功） |
| 写剪贴板文本 | `clipboard.writeText` | `host_menu_copy_text` 走 PowerShell `Set-Clipboard`，**企业策略可禁**（`os error 786`） | `copyText` 失败回落 `navigator.clipboard.writeText`；长期可改 Win32 剪贴板 API（不依赖 PowerShell） |
| 本地图 URL | `md-asset://` | Win 归一 `http://md-asset.localhost/...`（R4-8）；mac `md-asset://` | `toTauriAssetUrl`；导出/编辑同源；CORS 头 `Access-Control-Allow-Origin: *` |
| 文件监听 | 主进程 watch | 轮询后端（100ms+250ms 去抖+500ms 自写忽略） | notify 未做（已知缺口） |

## 打印/PDF（A 路线，2.0.8/2.0.9）

- `printHtmlDocument`（`apps/desktop/src/services/export-pdf.ts`）：隐藏 iframe **视口内透明层**（`left:0; top:0; opacity:0; pointer-events:none; z-index:-1`）——**不能放 `left:-10000px`**（导出 HTML 的 `<img loading="lazy">` 在视口外不加载 → PDF 0 图，T-4b 根因）。
- `load` 后：全部图片 `loading="eager"` → 等图片加载（3s 兜底）→ 等 `document.fonts.ready`（4s 兜底）→ `requestAnimationFrame` → `win.focus()` + `win.print()`；`print` 返回后清理 iframe。
- 验收必须含：本地图/远程图进 PDF（看 `/Subtype /Image` 或目视）、多页图文/代码/Mermaid/表格、取消不报错；T-4b 附件 PDF 实测 `/Subtype /Image = 0` 是「没加载」不是「图裂」。

## NSIS / 安装器

- 模板 `installer/installer.nsi` 对齐 **实际 tauri-bundler 版本**（当前 2.9.4 模板；CLI 2.11.x）；`installerIcon`/`uninstallerIcon` 显式配 `icons/icon.ico`（否则是 NSIS 原生图标）。
- `hooks.nsh` `NSIS_HOOK_POSTINSTALL` **不做与用户开关冲突的无条件动作**：桌面快捷方式由完成页「$(createDesktop)」勾选（或静默/被动安装）创建；不勾选不建（2.0.7 修）；开始菜单「卸载 扉页」照旧；卸载段兜底删桌面 `扉页.lnk`。
- 默认目录 `%LOCALAPPDATA%\Programs\Feiye`；`RestorePreviousInstallLocation` 仅旧目录存在时沿用；Uninstall 键 `HEHYMD`；`uninstall-HEHYMD.exe`；删数据（`$DeleteAppDataCheckboxState`/`$UpdateMode`）模板 + `POSTUNINSTALL` 兜底；hooks 与模板同名旧名清理冲突检查（别删刚写的新卸载器）。
- 安装器/升级/卸载/勾选删数据 两向（勾/不勾）真机验；模板改动先小样/单 job 编译（`makensis` 报错先看 bundler 版本）。

## 日志与取证

- 本地图/远程图/协议：`md-asset-404`（url/normalized/path/roots/reason）、`assets-sync`（count/roots）、`open-urls`（冷/热 open-file 分诊）；日志路径 `%APPDATA%\HEHYMD\logs\main.log`；导出缺图看状态栏「降级条数」+ 产物 `<img src>`。
- 用户可见错误原文（如 `os error 786`）直接进台账/截图；先加日志再修，不靠猜。
- 真机失败先要：原话/截图/附件/日志；mac 冷/热 open-file 按 `open-urls` 行分诊；取消 ≠ 失败。
