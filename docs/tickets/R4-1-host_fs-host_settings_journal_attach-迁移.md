# R4-1 host/fs-host/settings/journal/attach 迁移

**Status:** in-progress
**Blocked by:** —（R3-7 已 done）
**写区:** crates/host/**
**Owner:** Rust Host/Platform
**里程碑:** M4

## 目标

host/fs-host/settings/journal/attach 迁移

## 验收标准

- [ ] 原子写/mtime/CRLF/长路径
- [ ] 设置/最近文件/journal
- [ ] 附件/剪贴板图片

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 开始 M4：Lead 裁定 ① 同步首帧用 **A（init script 注入只读启动对象）**；按 readiness 顺序：**R4-1a（设置/journal/首帧注入）** 先做 → R4-1b（附件/剪贴板图片/工作区/assets）→ R4-1c（关窗确认/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）→ R4-1d（剩余/多窗口不判）。拆子票先在 `docs/tickets/R4-1-a-*.md`/`R4-1-b-*.md`/`R4-1-c-*.md` 记（或票面 Notes 内分节）；52 command/18 event 不变，不新增；旧 `md-studio` 迁移与 `%APPDATA%\HEHYMD` 路径归 1a。
- 2026-12-23 R4-1a 落码：Rust `4f9e340`+`6665a48`（settings 完整语义 v1/v2→v3/归一/夹取/partial/corrupt/旧 md-studio 迁移；journal 新模块；注册 7 条 9→16；boot 注入 `window.__FEIYE_BOOT__`；fye-host 45 / feiye-app 45 / workspace 全绿；fmt/clippy 绿）；TS `28f858a`（boot 消费 + settings/journal 桥；typecheck + 定向 48 + 回归 85 + build:web 绿）；**待 run 21 真壳编译 + 真机首帧/真盘验证**；R4-1a 不单独关票，随 R4-1 批次继续（1b/1c）。
