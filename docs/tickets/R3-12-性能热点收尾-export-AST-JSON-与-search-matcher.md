# R3-12 性能热点收尾：export AST→JSON 与 search matcher

**Status:** done
**Blocked by:** —
**写区:** crates/export/src/**、crates/md-core/src/search.rs
**Owner:** Rust Core
**里程碑:** M3

## 目标

收掉 R2-6 性能基线里已定位但未修的两处热点（不影响 M2 出口，挂 M3 收尾）：
1. export 大文档 621.7ms vs TS 568.0ms（1.09×，Rust 慢 9.5%）：Rust export = parse 457.9 + AST→JSON 序列化 63.9 + render ~86–103 + footnotes 5.0；解析省下的 ~100ms 被序列化+渲染抵消（`crates/export/src/lib.rs` `render_markdown` 的 `serde_json::to_value(&ast)` 与 JSON 视图 walk）。
2. search `search_targets` 34 例 238 查询 5.59ms vs TS 0.69ms（8.09×；绝对 5.6ms）；每查询重编译 matcher/正则，可考虑按 query+options 缓存或复用编译结果（注意语义不变、oracle 238 条 0 diff）。

## 验收标准

- [x] export 大文档 621.65→537.36ms（−13.6%）；同会话 TS 605.41ms → **0.89×**（对 R2-6 时 TS 567.99 也 0.95×）→ 达标；34 例 export 20.32 vs 42.94（0.47×）
- [x] search 34 例 238 查询 5.59→0.63ms（−88.7%）；同会话 TS 0.69ms → 0.91×（R2-6 为 8.09×）→ 达标；oracle 238 条 0 diff
- [x] 全 kind 34/34 0 diff；`known-deviations` 0；workspace **225 passed**；fmt/clippy 绿
- [x] 复跑 `tests/perf` N=50 落读数 `docs/status/m3-perf.md` + `tests/perf/readings/{rust,ts}.json`

## Notes

- 立票：2026-12-22（R2-6 收口时留的已定位待优化项；不阻塞 M2 出口；不伪造读数）
- 证据：`docs/status/m2-perf.md`、`tests/perf/readings/{rust,ts}.json`
- 2026-12-22：M3 开工；Rust Core 2 接（task-20）；export AST→JSON + search matcher 热点。
- 2026-12-22 完成：`681c9b8`（`MdNode` trait 双实现，export 直接吃 `&Document`/`&Node`，去掉 `serde_json::to_value(&ast)`；search 线程本地有界 LRU 容量 64 复用编译 matcher，非法正则也缓存、无锁；`compile_matcher` 公开函数保持每次编译）+ `8519ba2`（读数 `docs/status/m3-perf.md`）；export 大文档 0.89×（对 R2-6 TS 0.95×）、search 0.91×；HTML 与 TS 逐字节一致；md-core 89+7+3、export 38+9+1、workspace 225 passed；fmt/clippy 绿。未验证：P0 门/真机 RSS/WebView2/真实 KaTeX-Shiki-Mermaid/fake profile；共享宿主噪声；search 跨线程并发未测（R4-2 可评估）。Lead 关票。
