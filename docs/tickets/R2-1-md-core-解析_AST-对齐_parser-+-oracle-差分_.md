# R2-1 md-core 解析/AST 对齐（parser + oracle 差分）

**Status:** in-progress
**Blocked by:** —
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

md-core 解析/AST 对齐（parser + oracle 差分）

## 验收标准

- [ ] 解析/AST 公共 API 覆盖
- [ ] 旧 TS core 作 oracle 差分 0 diff
- [ ] CRLF/BOM/编码边界用例

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 同步 helper 归属：R2-1 前由 Architect 出 ADR 定案（推荐 A：整篇解析/导出/搜索/索引迁 Rust，编辑期同步 helper 留 TS 作渲染支撑）。
- 2026-12-21 ADR-0003 评审已 Accepted（`de50bf9`）：整篇解析/导出/搜索/索引迁 Rust；编辑期同步 helper 留 TS（清单见 ADR-0003）；差分目录 `crates/md-core/tests/oracle/**`；`known-deviations.json` 默认 `[]`，新增需 `ticket`+`approvedBy`；R2-1 先删 `parse_fragment`、`table.rs`（或降私有），`search.rs` 改匹配半边。oracle 方案见 `crates/md-core/docs/oracle-diff.md`。
- 2026-12-22：M2 开工；Rust Core 接 R2-1（`markdown` crate 1.x = wooorm/markdown-rs；根 Cargo.toml 加 workspace dep；oracle_diff.rs 由 Lead 起头/Rust Core 接管；先 fixture-basic 再扩 25 例）。
