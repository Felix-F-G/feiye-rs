# R2-1 md-core 解析/AST 对齐（parser + oracle 差分）

**Status:** done
**Blocked by:** —
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

md-core 解析/AST 对齐（parser + oracle 差分）

## 验收标准

- [x] 解析/AST 公共 API 覆盖（markdown 1.0.0 + serde mdast 镜像；position/data/自定义节点）
- [x] 旧 TS core 作 oracle 差分 0 diff：parse 25/25、outline 25/25；known-deviations 0 条
- [x] CRLF/BOM/编码边界用例（synthetic-crlf/mixed-eol/bom/bom-frontmatter-crlf 等 0 diff）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 同步 helper 归属：R2-1 前由 Architect 出 ADR 定案（推荐 A：整篇解析/导出/搜索/索引迁 Rust，编辑期同步 helper 留 TS 作渲染支撑）。
- 2026-12-21 ADR-0003 评审已 Accepted（`de50bf9`）：整篇解析/导出/搜索/索引迁 Rust；编辑期同步 helper 留 TS（清单见 ADR-0003）；差分目录 `crates/md-core/tests/oracle/**`；`known-deviations.json` 默认 `[]`，新增需 `ticket`+`approvedBy`；R2-1 先删 `parse_fragment`、`table.rs`（或降私有），`search.rs` 改匹配半边。oracle 方案见 `crates/md-core/docs/oracle-diff.md`。
- 2026-12-22：M2 开工；Rust Core 接 R2-1（`markdown` crate 1.x = wooorm/markdown-rs；根 Cargo.toml 加 workspace dep；oracle_diff.rs 由 Lead 起头/Rust Core 接管；先 fixture-basic 再扩 25 例）。
- 2026-12-22 完成：提交 `91cc52e`；parse 25/25 0 diff（AST 逐字段+blocks+version+frontMatter）；outline 25/25 0 diff；known-deviations 0；md-core lib 89 + oracle_diff 2 passed / 4 ignored（primitives/links/footnotes/search 归 R2-2/R2-3）；删 parse_fragment/table.rs/oracle_diff_smoke.rs；README §5.2.1 记已知限制（highlight/上下标单 text 节点、图片宽度解码、YAML 最小子集）。Lead 关票。
