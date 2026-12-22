# R2-3 outline/TOC/搜索索引迁 Rust

**Status:** done
**Blocked by:** —
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

outline/TOC/搜索索引迁 Rust

## 验收标准

- [x] 大纲/TOC/搜索索引输出与旧实现一致：search 25 例×7 查询=175 条 0 diff；toc 25/25 0 diff；outline 25/25（R2-1）
- [x] 重名标题/中文 slug 边界（25 例含重名/空标题/容器内标题/中文 slug）
- [ ] 性能不退化：不判——归 R2-6（性能基线）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-21：搜索只承接匹配半边（`collectSearchTargets` 留 TS）；`outline`/`toc` 落 `fye-md-core`，**不建 `crates/outline`**（M4 再拆）；差分目录 `crates/md-core/tests/oracle/**`；`known-deviations.json` 需 `ticket`+`approvedBy`。
- 2026-12-22：R2-1 后接；`outline`/`toc` 落 fye-md-core，不建 crates/outline；搜索只承接匹配半边。
- 2026-12-22：R2-1 已落（parse/outline 25/25 0 diff）；R2-3 可开工。
- 2026-12-22：R2-1/R2-2 已落（outline 25/25、links/footnotes 25/25）；剩 TOC + search target-based 匹配半边（`oracle_diff` 的 `search_progress` ignored 测试）；Rust Core 接。
- 2026-12-22 完成：提交 `4f2c140`；search 匹配半边 target-based（`search_targets`，与 TS 同形；`collectSearchTargets` 留 TS）；search 175 条 0 diff；toc 25/25 0 diff；known-deviations 0；md-core lib 87 + oracle_diff 7 passed / 0 ignored；workspace 219 passed；fmt/clippy 绿。已知限制：Rust regex 非 JS RegExp（反向引用/lookaround 未暴露）；跨文件遍历/取消归 R4-2。Lead 关票。
