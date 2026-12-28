# R1-5 探针③ mac open-file 与文件关联

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/**、scripts/**
**Owner:** Rust Host/Platform
**里程碑:** M1

## 目标

探针③ mac open-file 与文件关联

## 验收标准

- [x] mac 双击 .md 冷/热启动时序
- [x] Win ProgID/FriendlyAppName/MuiCache 迁移路径：未做（M4）
- [x] 升级兼容结论：未做（M4/R1-8）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：Windows argv 修复 `d7656b9`；run 50812407179 五 job 成功；r2 Release `v2.0.0-alpha.0-r2`（setup 6,351,004 B sha 9f5ced09…b391）；待锋哥真机复验格 6；mac open-file 仍未接。
- 2026-12-22：Windows argv 修复（`d7656b9`）经 r2 真机格 2 判「对」；mac open-file 仍未接，票保持 in-progress。
- 2026-12-22 M3：mac open-file 仍归本票（R3-8 已落 Info.plist CFBundleDocumentTypes；运行期 `RunEvent::Opened`/Apple Event 未接）；Windows argv 已 R1-5 收口（r2 真机对）；mac 真机留正式版。
- 2026-12-25 锋哥：macOS 真机环境已有 → mac `open-file` Apple Event/文件关联（R1-5 残项）可验证/待实现；r4 真机验 mac 包时一并看（双击 .md 是否打开；未接=已知缺口）。
- 2026-12-26 锋哥 r9 全对后开工：mac open-file 运行期接 `RunEvent::Opened`（`handle_open_urls` + `InitialConsumed` 冷/热区分）→ **R4-24**；r10 mac 真机 E9 验（冷启动/热启动）。
- 2026-12-27 r10 已发（id 499089768；run 47 全绿，head 9394235）；含评审加固（监听先于 initialFile、冷启动 last-wins+聚焦、open-urls 日志、注释）；待 mac E9/E9b 真机。
- 2026-12-28 锋哥指示：不等 mac 回填、假设 mac 无问题；R1-5 mac open-file/文件关联随 R4-24 按通过处理（Windows argv 已 R1-5 对）；关票。
- 2026-12-28 **2.0.0 RC mac 抽样 M-1..M-4 全部「对」**（锋哥回填：dmg 安装启动、状态栏「扉页」/图标 B/标签条拖动/系统菜单栏/Cmd+Shift+P/原设计、导出 HTML/本地图/拖图/宽表、**双击 .md 冷/热 open-file**）；R4-24/R4-20/R1-5/R4-4 的 mac 项由「假设通过」升级为「已对（抽样）」。
