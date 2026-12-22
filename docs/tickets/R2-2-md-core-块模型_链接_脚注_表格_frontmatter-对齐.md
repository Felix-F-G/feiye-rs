# R2-2 md-core 块模型/链接/脚注/表格/frontmatter 对齐

**Status:** in-progress
**Blocked by:** —
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

md-core 块模型/链接/脚注/表格/frontmatter 对齐

## 验收标准

- [ ] 块模型与旧实现等价
- [ ] 链接/脚注/表格/frontmatter 对齐
- [ ] all-syntax 夹具对照

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：`crates/md-core/tests/oracle/**` 差分目录；`known-deviations.json` 默认 `[]`，新增需 `ticket`+`approvedBy`；AST JSON 契约源 = oracle 快照（D5/D12）。
- 2026-12-22：R2-1 后接。
- 2026-12-22：R2-1 已落（parse/outline 25/25 0 diff）；R2-2 可开工。
