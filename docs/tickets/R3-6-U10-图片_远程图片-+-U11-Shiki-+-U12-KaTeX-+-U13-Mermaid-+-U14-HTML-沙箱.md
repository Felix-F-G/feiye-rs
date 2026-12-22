# R3-6 U10 图片/远程图片 + U11 Shiki + U12 KaTeX + U13 Mermaid + U14 HTML 沙箱

**Status:** done
**Blocked by:** —
**写区:** packages/widgets/**、themes/**、packages/export/**
**Owner:** Widgets/Themes
**里程碑:** M3

## 目标

U10 图片/远程图片 + U11 Shiki + U12 KaTeX + U13 Mermaid + U14 HTML 沙箱

## 验收标准

- [x] widget 渲染与主题对齐：`packages/widgets/src` 与旧仓 diff 0；`themes/src` 仅 tokens.test.ts 路径适配；单测 34 文件/669 tests 0 failed（widgets 9/221、themes 2/78、export 9/145、app 9/89、host 4/110、markdown-core 1/26）；Rust oracle export 48（38+9+1）/md-core 7（含 all-syntax 2 例）
- [~] 图片/远程图片/HTML 沙箱安全边界：TS 层等价（DOMPurify/白名单/editorSanitize 同代码；单测绿）；**Tauri 腿真实缺口登记**：`md-asset://` 未注册（本地相对图不显示/导出不内联，warning IMAGE_NOT_EMBEDDED）→ **R4-2**；`remoteImage` 桥未接（回落 fetch，CORS 待真机）→ **R4-2**；附件/剪贴板取图未接（`host_attachment_*` 未注册，贴图/拖图 reject）→ **R4-1**；e2e U10–U14 21 spec 待补（R3-9）；真机 R3-10
- [x] 导出同源：TS `@md-studio/export` 生产（ADR-0004 A；`packages/export/src` diff 0）；Rust `fye-export` Tier 1 oracle 34/34 + HTML 与 TS 逐字节一致；R3-7 `host_files_save_html` 原生另存为（run 9 验证）；Tier 2/生产切换归 M4

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R3-2 后接。
- 2026-12-22 回归验证：`8fbfe0f`（Frontend；无产品码改动）；单 worker 分批读数全 0 failed：A 批 widgets 9/221 + themes 2/78 = 11/299；B 批 export 9/145 + app 9/89 + host 4/110 + markdown-core 1/26 = 23/370；合计 **34 文件/669 tests**；Rust oracle export 48（38+9+1）、md-core 7（含 all-syntax 2 例）。U10–U14 差异/缺口（README §13.2）：U10 Tauri 缺口 md-asset→R4-2、remoteImage→R4-2、附件/剪贴板→R4-1；U11/U12/U13/U14 无 Tauri 代码缺口（真实渲染/沙箱/高亮均 TS 同源），e2e 待 R3-9、真机 R3-10、PDF→R1-4/R4。Lead 关票（缺口逐项记 R4-1/R4-2/R3-9/R3-10，不伪造）。
