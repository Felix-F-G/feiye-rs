# R2-2 md-core 块模型/链接/脚注/表格/frontmatter 对齐

**Status:** done
**Blocked by:** —
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

md-core 块模型/链接/脚注/表格/frontmatter 对齐

## 验收标准

- [x] 块模型与旧实现等价（parse 25/25 0 diff；blocks 含容器 depth/table align/frontmatter）
- [x] 链接/脚注/表格/frontmatter 对齐（links 25/25、footnotes ast+text 25/25、primitives 10+8、known-deviations 0）
- [x] all-syntax 夹具对照（25 例含 all-syntax 0 diff）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：`crates/md-core/tests/oracle/**` 差分目录；`known-deviations.json` 默认 `[]`，新增需 `ticket`+`approvedBy`；AST JSON 契约源 = oracle 快照（D5/D12）。
- 2026-12-22：R2-1 后接。
- 2026-12-22：R2-1 已落（parse/outline 25/25 0 diff）；R2-2 可开工。
- 2026-12-22 完成：提交 `d8fa684`；links 25/25 0 diff；footnotes ast+text 两路线 25/25 0 diff；primitives 向量全过；known-deviations 0；md-core lib 89 + oracle_diff 5 passed / 1 ignored（search 归 R2-3）；fmt/clippy 绿；依赖 unicode-normalization/html-escape 已落（`0054b1c`）。Lead 关票。
