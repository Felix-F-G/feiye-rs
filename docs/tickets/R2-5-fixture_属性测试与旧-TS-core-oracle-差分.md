# R2-5 fixture/属性测试与旧 TS core oracle 差分

**Status:** done
**Blocked by:** —
**写区:** crates/md-core/**、crates/export/**、tests/fixtures/**
**Owner:** Rust Core + QA
**里程碑:** M2

## 目标

fixture/属性测试与旧 TS core oracle 差分

## 验收标准

- [x] 夹具/属性测试补齐：9 个 edge-* 边界夹具；md-core property 3 条（120+40 篇 + 大文档 300 节 + known 审计）；export property 1 条（80 篇）
- [x] 差分 0 diff：34 例（25 基线 + 9 边界）；parse/outline/links/footnotes/toc 34/34；search 34×7=238 条；export 契约+端到端 34/34；known-deviations 0
- [x] 测试不依赖实现细节：属性测试只断言位置/区间/自洽/零脚本/CSP 不变量；确定性种子可复现；无新增依赖

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-1..R2-4 收口后接；TS 基线保留到 R2-5。
- 2026-12-22 Architect 裁定 `328f34e`：**R2-5 不裁剪 TS 基线**（前端生产仍 import；Rust core 未接前端生产，归 M3/M4）；R2-5 只做属性测试/全量 oracle 收口/白名单审计；裁剪与 `md-edit-helpers` 改名延后，另票 **R3-11**（前端生产切 Rust core）与 **R4-6**（TS 基线裁剪/改名）。票面「TS 基线裁剪」记 **不判/延后**。
- 2026-12-22：R2-1..R2-4 已落（parse/outline/links/footnotes/toc/search/export 全 25/25 0 diff）；接 R2-5：属性测试/差分收口/白名单审计/TS 基线裁剪（ADR-0003 D3/D7/D9：`packages/markdown-core` 裁为瘦 helper 子集，`packages/export` 按 R2-4 生产路径裁决；改名另票；先做审计/属性测试再裁剪，裁剪需 Lead/Architect 确认）。
- 2026-12-22 完成：`030ae8b`（Rust Core WIP + Lead 收口）；9 个 edge-* 夹具/快照（34 例）；md-core property 3 + export property 1；workspace 223 passed / 0 failed / 0 ignored；fmt/clippy 绿；known-deviations 0。TS 基线不裁剪（R3-11/R4-6）。Lead 关票。
