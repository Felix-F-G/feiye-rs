# R3-12 性能热点收尾：export AST→JSON 与 search matcher

**Status:** in-progress
**Blocked by:** —
**写区:** crates/export/src/**、crates/md-core/src/search.rs
**Owner:** Rust Core
**里程碑:** M3

## 目标

收掉 R2-6 性能基线里已定位但未修的两处热点（不影响 M2 出口，挂 M3 收尾）：
1. export 大文档 621.7ms vs TS 568.0ms（1.09×，Rust 慢 9.5%）：Rust export = parse 457.9 + AST→JSON 序列化 63.9 + render ~86–103 + footnotes 5.0；解析省下的 ~100ms 被序列化+渲染抵消（`crates/export/src/lib.rs` `render_markdown` 的 `serde_json::to_value(&ast)` 与 JSON 视图 walk）。
2. search `search_targets` 34 例 238 查询 5.59ms vs TS 0.69ms（8.09×；绝对 5.6ms）；每查询重编译 matcher/正则，可考虑按 query+options 缓存或复用编译结果（注意语义不变、oracle 238 条 0 diff）。

## 验收标准

- [ ] export 大文档（300 节 87,909 B）Rust ≤ TS 或 ≤1.00×（目标）；34 例 export 保持 ≤0.5×
- [ ] search 34 例 238 查询 ≤ TS 或绝对 ≤2ms（目标）；oracle 238 条 0 diff
- [ ] 全 kind 34/34 0 diff；`known-deviations` 0；workspace fmt/clippy/test -j 2 绿
- [ ] 复跑 `tests/perf` N=50 落读数（更新 `docs/status/m2-perf.md` 或新 `docs/status/m3-perf.md`）

## Notes

- 立票：2026-12-22（R2-6 收口时留的已定位待优化项；不阻塞 M2 出口；不伪造读数）
- 证据：`docs/status/m2-perf.md`、`tests/perf/readings/{rust,ts}.json`
- 2026-12-22：M3 开工；Rust Core 2 接（task-20）；export AST→JSON + search matcher 热点。
