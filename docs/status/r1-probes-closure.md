# M1 残留探针收口（R1-3 / R1-4 / R1-6 / R1-8）

> 2026-12-28；2.0.0 正式版发布前收口；口径：做到登记结论，做不到不判/延后、不硬凑（`r4-decisions.md` ④）。

| 票 | 结论 | 证据 | 去向 |
|---|---|---|---|
| **R1-3 系统菜单/快捷键** | **已落**：Windows 应用内单入口 = 工具栏最右「⋯ 菜单」（P3′，r6 加「菜单」文字；Alt 可开）；mac 原生菜单栏（文件/编辑/格式/段落/插入/视图/窗口/帮助，r6/r7 真机截图确认）+ 原设计（无命令栏）；命令面板 **Ctrl+Shift+P / Cmd+Shift+P**（Ctrl+K 仍是链接）；系统快捷键/菜单项在 r2..r9 回归抽样覆盖 | `r4-decisions.md`（R4-16 P3′）、`m4-beta2-r5/r6/r7-issues.md`、`tests/manual/2.0.0-acceptance.md` R8 | 关票（done） |
| **R1-4 打印/PDF** | **不判/延后 2.0.1**：`host_files_export_pdf` 未注册、`exportPdf=null`；Tauri WebView2 `PrintToPdf` / WKWebView `createPDF` 未探（旧 1.12.2 为 Electron `printToPDF`）；D1 不判 | `r4-decisions.md`（P4）、`m4-exit.md` §六、`docs/parity/2.0.1-candidates.md`（P1） | 关票（不判/延后，2.0.1 候选 P1） |
| **R1-6 中文 IME/高 DPI** | **未单独收口 → 不判**：无独立探针读数；中文输入/高 DPI 随 Windows 真机回归抽样（r2..r9、2.0.0 RC R3/R10）覆盖；WebView2 vs Chromium 差异清单未单列 | `m4-exit.md` §六、`2.0.0-acceptance.md` | 关票（不判；2.0.1 候选 P2） |
| **R1-8 旧版数据/设置升级兼容** | **已落/已验**：`%APPDATA%\HEHYMD` 沿用；旧 `md-studio` 一次性只读复制；设置 v1/v2→v3；旧 `HEHYMD` 注册表/ProgID/快捷方式清理；1.12.2→2.0 覆盖升级 A1 对（r8-6/r9-2/2.0.0 R1）；不勾删数据保留 A4 对；旧仓 1.12.x 数据两线共用可互切 | `r4-4-migration.md`、`m4-beta2-r8-issues.md`、`2.0.0-acceptance.md` R1/R2、`old-repo-1.12.x-maintenance.md` | 关票（done） |

## 备注

- R1-4 打印/PDF 是 2.0.0 唯一用户可见 parity 缺口（旧 1.12.2 有、2.0.0 无），已列 2.0.1 P1；实现路径需另立票（WebView2 PrintToPdf / WKWebView createPDF 或系统打印对话框兜底）。
- R1-6 如后续真机发现中文 IME/高 DPI 问题，按「不对」立票修复（不阻塞 2.0.0 收口）。
