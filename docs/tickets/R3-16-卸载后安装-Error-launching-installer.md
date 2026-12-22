# R3-16 卸载后安装报 Error launching installer

**Status:** in-progress
**Blocked by:** —
**写区:** apps/desktop/src-tauri/**（installer/hooks.nsh、tauri.conf、README）、scripts/**
**Owner:** Rust Host/Platform
**里程碑:** M3

## 目标

修 beta.1 真机格 1：**先卸载旧版，再运行 beta.1 安装器 → `Error launching installer`；直接覆盖安装可以**。需定位是 NSIS 卸载残留/锁/安装器路径/hooks 问题，还是旧 uninstaller 行为；给出修法或可执行诊断步骤。**不伪造**：Pod 无 Windows，无法本地复现；用 NSIS 模板/源码/日志推断 + 必要时请锋哥补信息。

## 验收标准

- [ ] 复现/定位：读 Tauri NSIS 模板 + `installer/hooks.nsh` + 旧 NSIS 卸载段；列可能原因与证据（卸载后残留目录/注册表、旧 uninstaller 进程锁、`$INSTDIR` 复用、`Error launching installer` 触发点）
- [ ] 修法（能落则落）：hooks/tauri.conf/脚本；或给出明确诊断步骤与需锋哥补充的信息（弹窗全文、卸载后 `%LOCALAPPDATA%\扉页` 是否残留、重试/重启是否可装）
- [ ] 真机复验（下一版 beta）：卸载 → 安装成功；覆盖安装不回归；卸载保留 `%APPDATA%\HEHYMD`
- [ ] 本地 fmt/clippy/test -j 2 绿；真机留 R3-10/下一版

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 1；`docs/status/m3-windows-issues.md` #1）
- 现状：`installMode:currentUser`、hooks `POSTINSTALL/POSTUNINSTALL`（`installer/hooks.nsh`）、`startMenuFolder:扉页`；旧版安装目录 `%LOCALAPPDATA%\Programs\Feiye` 与新 `%LOCALAPPDATA%\扉页` 不同（R3-8 差距表）；旧 1.12.2 升级兼容归 R4-4/R1-8。
- macOS 同步注意：NSIS 专属问题不影响 mac，但「先卸载再装」流程需在 mac 正式版真机验（Info.plist/卸载路径不同）。
- 2026-12-22 现状：Rust Host 两次中断未落码/未定位；**待锋哥补信息**（见 §待补信息）。当前**临时口径**：直接覆盖安装可用；「先卸载再装」报 Error launching installer 待定位。
