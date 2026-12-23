# R3-8 U19 文件关联/安装/macOS 外壳

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/**、scripts/**
**Owner:** Rust Host/Platform
**里程碑:** M3

## 目标

U19 文件关联/安装/macOS 外壳

## 验收标准

- [~] Win 文件关联/右键/打开方式：hooks/tauri.conf 已落；run 7 makensis 编译通过（`970e7ca`）；r2/r3 格1 安装/启动 **对**；**真机文件关联/右键/打开方式未逐项验（锋哥未报问题；复现再开票）**
- [~] mac 标题栏/菜单/文件关联：Info.plist 已落；mac open-file 归 R1-5；mac 真机留正式版（未验）
- [x] 安装/卸载/升级真机格：r2/r3 格1 直接覆盖安装/启动 **对**；先卸载再装 R3-16 按锋哥确认关闭（最新安装包不复现，复现再开票）；旧 1.12.2 升级兼容归 R4-4/R1-8

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R3-1 后接（Rust Host/Platform）。
- 2026-12-22 第一波：`970e7ca`（差距表 README §9.1 26 行 + tauri.conf publisher/copyright/fileAssociations/nsis currentUser+hooks+SimpChinese+startMenuFolder 扉页/macOS min 13.0 + installer/hooks.nsh + Info.plist + scripts/check-r38-installer.mjs 静态门禁 + crates/ipc/README 8 条）；`node scripts/check-r38-installer.mjs` EXIT 0/test 2 passed；`pnpm check` EXIT 0（全量 vitest 472.96s）；fmt/clippy/test workspace 245 passed；**未验证**：makensis 编译 hooks（第 7 次 run）、Info.plist 合并/Finder 关联、安装/升级/卸载注册表逐项、打开方式、双击冷启动、卸载保留 `%APPDATA%\HEHYMD`、中文界面、WebView2 bootstrapper（R3-10 真机）。缺口：Windows 单实例/second-instance → 新立 **R3-13**；mac open-file → R1-5；旧 1.12.2 升级模板 → R4-4/R1-8；WCO → R3-9。
- 2026-12-22 第 7 次 run 实证：Windows NSIS 出包 **success**（`TAURI_BUILD_EXIT=0` 161.3s；setup 6,615,039 B sha `55C58C52…A303`，较 R3-8 前 6,351,020 B 增大，含 hooks/文件关联/语言等）；macOS app/dmg **success**（Info.plist 1749 B 合并成功；dmg 7,598,393 B sha `27aaa4ca…9870`）。即 **makensis 编译 hooks 通过、Info.plist 合并通过**；安装/卸载/注册表/打开方式/双击/默认程序/中文界面/WebView2 仍待 R3-10 真机。
- 2026-12-22 run 9（51016122336，head 095f9f1）beta.1 出包 success（Windows setup 6,628,500 B sha `ad96d5bc…1ec5`；mac dmg 7,680,616 B）；真机待 R3-10/锋哥（R3-10 清单 8 格已发 Release）。
- 2026-12-23 锋哥 r2 真机：格1 直接覆盖安装/启动 **对**；先卸载再装 `Error launching installer` 归 R3-16（待 4 个信息）；文件关联/右键/打开方式未单独真机验；mac 真机留正式版；保持 in-progress。
- 2026-12-23 锋哥确认最新安装包无 R3-16 安装问题；R3-8 按「覆盖安装已验、文件关联静态/hooks 已落、真机逐项未验（未报问题，复现再开票）」关票；mac open-file R1-5、mac 真机正式版、旧升级 R4-4/R1-8。
