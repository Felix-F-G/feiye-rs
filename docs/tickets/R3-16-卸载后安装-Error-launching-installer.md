# R3-16 卸载后安装报 Error launching installer

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/**（installer/hooks.nsh、tauri.conf、README）、scripts/**
**Owner:** Rust Host/Platform
**里程碑:** M3

## 目标

修 beta.1 真机格 1：**先卸载旧版，再运行 beta.1 安装器 → `Error launching installer`；直接覆盖安装可以**。需定位是 NSIS 卸载残留/锁/安装器路径/hooks 问题，还是旧 uninstaller 行为；给出修法或可执行诊断步骤。**不伪造**：Pod 无 Windows，无法本地复现；用 NSIS 模板/源码/日志推断 + 必要时请锋哥补信息。

## 验收标准

- [~] 复现/定位：未完成（Rust Host 两次中断未落码；**锋哥 2026-12-23 确认最新安装包不复现，暂不跟进；复现再开票**；不伪造定位）
- [~] 修法：按锋哥确认「最新安装包不存在该问题」暂不修；未改安装器/hooks；复现再开票（需 4 个信息：报错时机/弹窗全文/残留目录/重试重启）
- [~] 真机复验：r2/r3 格1 直接覆盖安装 **对**；先卸载再装按锋哥确认「最新安装包不存在这个问题，暂不纠结，复现再跟进」；卸载保留 `%APPDATA%\HEHYMD` 未单独验（复现再开票）
- [~] 本地 fmt/clippy/test：未改代码（无 Rust 改动）；真机按锋哥确认关闭

## Notes

- 立票：2026-12-22（锋哥 beta.1 真机回填格 1；`docs/status/m3-windows-issues.md` #1）
- 现状：`installMode:currentUser`、hooks `POSTINSTALL/POSTUNINSTALL`（`installer/hooks.nsh`）、`startMenuFolder:扉页`；旧版安装目录 `%LOCALAPPDATA%\Programs\Feiye` 与新 `%LOCALAPPDATA%\扉页` 不同（R3-8 差距表）；旧 1.12.2 升级兼容归 R4-4/R1-8。
- macOS 同步注意：NSIS 专属问题不影响 mac，但「先卸载再装」流程需在 mac 正式版真机验（Info.plist/卸载路径不同）。
- 2026-12-22 现状：Rust Host 两次中断未落码/未定位；**待锋哥补信息**（见 §待补信息）。当前**临时口径**：直接覆盖安装可用；「先卸载再装」报 Error launching installer 待定位。
- 2026-12-23 锋哥确认：**最新的安装包不存在这个问题了；暂且不用纠结；再次复现的时候再跟进**。R3-16 按锋哥确认关闭（未定位/未修，不伪造；复现再开票，需 4 个信息：报错时机/弹窗全文/残留目录/重试重启）。
