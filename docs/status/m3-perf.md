# R3-12 性能热点收尾：export AST 序列化 / search matcher

> 日期：2026-12-22；Owner：Rust Core 2（M3，R3-12）；写区：`crates/export/src/**`、`crates/md-core/src/search.rs`、`tests/perf/**`、`docs/status/m3-perf.md`
> 修复提交：`681c9b8`（`R3-12: 修 export AST 序列化/搜索 matcher 热点`）；读数提交：本文件同 commit（`R3-12: 性能读数`）
> 基线：R2-6（`0062897`/`2c9afbf`，`docs/status/m2-perf.md`）；同大文档（300 节 / 87,909 B / 3,729 块）+ 同 34 例 + 同 TS 基线（vitest 单 worker）；N=50 / warmup=10；读数不伪造。
> 原始读数：`tests/perf/readings/rust.json`、`tests/perf/readings/ts.json`（同 commit 落盘）。

## 1. 结论（先看）

| 目标 | 修复前（R2-6 N=50 median） | 修复后（R3-12 N=50 median） | 同会话 TS（R3-12 N=50 median） | ratio（Rust/TS） | 判定 |
|---|---:|---:|---:|---:|---|
| export 大文档 `exportHtml` | **621.65 ms**（1.09×） | **537.36 ms**（min 521.51） | 605.41 ms（min 574.26） | **0.89×** | **达标**（≤1.00×；对 R2-6 时 TS 567.99 也是 0.95×） |
| search 34 例 238 查询 `searchTargets` | **5.59 ms**（8.09×） | **0.63 ms**（min 0.63） | 0.69 ms（min 0.68） | **0.91×** | **达标**（≤2 ms，且快于 TS；较修复前降 **8.9×**） |

- 大文档 `exportHtml`：`621.65 → 537.36 ms`（**−13.6%**）；Rust 从慢 TS 9.5% 变为**快 TS 约 11%**（同会话 TS 605.41；对 R2-6 时 TS 567.99 也快约 5%）。
- `searchTargets` 34 例 238 查询：`5.59 → 0.63 ms`（**−88.7%**）；从慢 TS 8.1× 变为与 TS 同量级略快（0.91×）。
- 语义：md-core `oracle_diff` 34/34 0 diff（含 search 238 条 0 diff）；export 契约输入 34/34 + 端到端 34/34 0 diff；大文档导出 HTML 与 TS **逐字节一致**（`cmp`：401,647 B / 370,189 UTF-16；34 例 160,041 B / 153,471 UTF-16）。
- 其余操作未回退：大文档 parse 448.14 ms（vs TS 551.82，0.81×）、outline 0.60 vs 2.14、headingIds 0.60 vs 2.02、footnotesFromText 4.32 vs 7.20、footnotesAst 1.90 vs 6.84、buildToc 0.96（TS 无公开 API，不判）；34 例 parse 17.75 vs 38.70、export 20.32 vs 42.94、outline/headingIds/footnotes 0.17–0.39×。

## 2. 改动

### 2.1 export：去掉 AST→JSON 中转（`crates/export/src/**`）

- **问题**（R2-6 定位）：`export_html` 走 `render_markdown → render_parsed`，先 `serde_json::to_value(&parsed.ast)`（88 KB 文档 **63.9 ms**，R2-6 阶段探针）把 `Document` 序列化成 `serde_json::Value`，再让 walk 按 JSON 视图渲染（Value walk ~86–103 ms）。
- **改法**：`ctx.rs` 新增 `MdNode` trait（`kind/children/get/value/data/start_offset/end_offset/is_root`，`Child` 同型递归约束），同时实现给：
  - `serde_json::Value`（oracle 契约输入 / 测试，保留 `render_with_input` 路线）；
  - `fye_md_core::Node` 与 `fye_md_core::Document`（`export_html` / `render_document` 生产路线，直接吃 AST）。
  `inline.rs` / `widgets.rs` / `walk.rs` 的节点参数全部泛型化为 `N: MdNode`（`RenderCtx<'a, 'v, N>`、`InlCtx` 不变）；`input.rs` 的 `RenderInput<'a, R: MdNode = Value>` 以 `Document` 或 `Value` 作根；`lib.rs` 的 `render_parsed`/`render_document` 直接传 `&parsed.ast` / `doc`，不再 `to_value`。
  `render_with_input`（oracle 契约输入）、`document_to_json` / `context_from_parsed`（诊断/阶段探针）保留；`export_html` 不再经过 JSON。
- **效果**：大文档 `exportHtml` 621.65 → 537.36 ms；其中去掉 AST 序列化 ~64 ms，Node 直接渲染（含脚注定义收集/落点/图片扫描/HTML 渲染/compose）约 **83.5 ms**（`537.36 − parse 448.14 − footnotesFromText 4.32 − outline 0.60 − headingIds 0.60 − compose 0.25 ≈ 83.5`），替代了原「序列化 63.9 + Value walk ~95」。
- 兼容性：`RenderInput` 默认类型参数 `R = Value`，`tests/oracle_diff.rs` 契约输入路线（`ast: &Value`）与 `render_with_input` 调用零改动；`export_html`/`export_body`/`render_document`/`export_html` 公开签名不变。

### 2.2 search：按 (query, options) 复用编译后 matcher（`crates/md-core/src/search.rs`）

- **问题**（R2-6 定位）：`search_targets` 每次调用都 `compile_matcher(query, opts)` 重新编译正则；34 例 × 7 查询 = 238 次调用里同一组 7 个查询被编译 34 次；Rust `regex` 编译开销 ~20 µs/次 vs V8 ~3 µs → 5.59 ms vs 0.69 ms。
- **改法**：新增 `cached_matcher`：线程本地（`thread_local!` + `RefCell<VecDeque<...>>`）**有界 LRU（容量 64）**，键 = `(query, regex, word, caseSensitive)`（含全部选项），值为 `Option<Matcher>`（`None` = 非法正则也缓存，避免反复失败编译）；命中时把条目移到队尾并 `clone` 出 `Regex`（`regex::Regex` 内部是 `Arc`，clone 廉价）；超容量淘汰队首（最久未用）。
- **语义不变**：`Matcher` 仍由同一 `compile_matcher` 生成；`regex::Regex` 不可变、`word` 边界在匹配时判定；`compile_matcher` 公开函数保持每次编译；`search_targets` 的 `SearchResult` 逐字段不变（oracle 238 条 0 diff）。
- **跨调用状态权衡**：缓存是线程本地、有界、键含全部选项、只缓存不可变编译产物；不跨线程共享、无锁、无全局可变状态竞争；不改变任何查询结果，只省正则编译。代价：每线程最多 64 个正则的内存（极小）与命中时 O(64) 线性查找（远小于编译）；编辑器每键输入新查询时旧条目被 LRU 淘汰，不无限增长。`search_targets` 之外（如未来跨文件搜索批处理）如需批量复用，可再暴露显式 matcher 句柄（本轮未做，R4-2 可评估）。
- **效果**：34 例 238 查询 5.59 → **0.63 ms**（−88.7%）；大文档无 targets 快照（search 只测 34 例口径，与 R2-6 一致）。

## 3. 修复前后读数（同大文档 87,909 B / 300 节 / 3,729 块；N=50 warmup=10；ms = min / median / mean）

### 3.1 大文档

| 操作 | R2-6（修复前，Rust） | R3-12（修复后，Rust） | R3-12 TS 同会话 | ratio（Rust/TS） |
|---|---:|---:|---:|---:|
| `parse` | 442.85 / 457.85 / 459.48 | 432.96 / **448.14** / 451.37 | 520.42 / 551.82 / 557.82 | 0.81× |
| `outline` | 0.60 / 0.61 / 0.61 | 0.59 / **0.60** / 0.60 | 2.10 / 2.14 / 2.37 | 0.28× |
| `headingIds` | 0.61 / 0.62 / 0.62 | 0.59 / **0.60** / 0.62 | 2.00 / 2.02 / 2.03 | 0.30× |
| `buildToc` | 0.96 / 0.97 / 0.97 | 0.95 / **0.96** / 1.01 | — | 不判（TS 无公开 API） |
| `footnotesFromText` | 4.97 / 4.99 / 5.03 | 4.29 / **4.32** / 4.32 | 7.09 / 7.20 / 7.90 | 0.60× |
| `footnotesAst` | 1.93 / 1.94 / 1.94 | 1.89 / **1.90** / 1.91 | 6.74 / 6.84 / 7.20 | 0.28× |
| `exportHtml` | 597.24 / 621.65 / 623.86 | 521.51 / **537.36** / 540.03 | 574.26 / 605.41 / 616.73 | **0.89×** |
| `exportHtmlSyncCode` | — | — | 560.36 / 606.71 / 609.19 | 不判（TS 侧对照；与 `exportHtml` 差 ~0.2%，微任务非主因） |

**大文档 `exportHtml` 分解（R3-12）**：`parse` 448.14 + `footnotesFromText` 4.32 + `outline`/`headingIds` 1.20 + Node 直接渲染（脚注定义收集/落点/图片扫描/HTML 生成）≈ 83.5 + `compose` 0.25 ≈ 537.4 ms（实测 537.36）。修复前：`parse` 457.85 + AST→JSON 63.9 + Value walk ~95 + `footnotes` 5.0 + 其它 ≈ 622（实测 621.65）。TS `exportHtml` 605.41 中单独 `parseDocument` 551.82、其余 ~50 ms。

### 3.2 34 例（合计 14,491 B；34 例求和；ms = min / median / mean）

| 操作 | R2-6（修复前，Rust） | R3-12（修复后，Rust） | R3-12 TS 同会话 | ratio（Rust/TS） |
|---|---:|---:|---:|---:|
| `parse` | 17.84 / 17.90 / 17.91 | 17.65 / **17.75** / 17.79 | 36.20 / 38.70 / 42.18 | 0.46× |
| `outline` | 0.10 / 0.10 / 0.10 | 0.10 / **0.10** / 0.10 | 0.25 / 0.26 / 0.27 | 0.38× |
| `headingIds` | 0.10 / 0.10 / 0.10 | 0.10 / **0.10** / 0.10 | 0.24 / 0.25 / 0.25 | 0.39× |
| `buildToc` | 0.17 / 0.17 / 0.18 | 0.17 / **0.18** / 0.18 | — | 不判（TS 无公开 API） |
| `footnotesFromText` | 0.34 / 0.34 / 0.34 | 0.33 / **0.34** / 0.34 | 1.19 / 1.26 / 1.45 | 0.27× |
| `footnotesAst` | 0.29 / 0.29 / 0.29 | 0.28 / **0.29** / 0.29 | 1.59 / 1.68 / 1.81 | 0.17× |
| `searchTargets` | 5.56 / 5.59 / 5.60 | 0.63 / **0.63** / 0.63 | 0.68 / 0.69 / 0.70 | **0.91×** |
| `exportHtml` | 23.02 / 23.20 / 23.50 | 20.19 / **20.32** / 20.40 | 40.84 / 42.94 / 43.32 | 0.47× |
| `exportHtmlSyncCode` | — | — | 40.50 / 43.00 / 43.40 | 不判（TS 侧对照） |

**TS-only**：`collectSearchTargets`（Rust 不迁，targets 由 TS 生成；R2-3 口径）大文档 8.93 ms / 34 例 0.35 ms（median）——只记 TS 读数，不与 Rust 对照。

## 4. 环境与口径

- 环境同 R2-6（`docs/status/m2-perf.md` §2）：Linux x86_64 容器、Intel Xeon Gold 6230 @ 2.10 GHz、`nproc` 80（共享宿主）、rustc/cargo 1.100.1、Node v24.21.0 / pnpm 11.25.0 / vitest 5.1.0、release（opt-level 3）、独立 target `/tmp/r2-6-target`、离线 + 清华镜像 config。
- **本次负载**：Rust N=50 运行前 `/proc/loadavg` ≈ 19.7（共享宿主，较高）；TS N=50 运行前 ≈ 6.5–10。两边同会话先后串行跑（未并发），单 worker；读数有波动，结论看 min/median/mean 三值。
- 文档/数据集/口径同 R2-6：`tests/perf/large-doc.md`（87,909 B / 68,527 UTF-16 / 3,729 块 / 301 标题 / 300 脚注引用 / 1 `[TOC]`）；34 例 = `crates/md-core/tests/oracle/snapshots/inputs`；search = `snapshots/search` 的 targets + 7 查询 × 34 例 = 238 次；oracle 固定 profile（light、`C:\docs\oracle.md`、zh-CN、fake math/diagram/code、无 assetLoader/sanitize）。
- **长度口径**：Rust `String::len()` 字节 vs JS `String.length` UTF-16；两边 HTML 两口径都相等（大文档 401,647 B / 370,189 UTF-16；34 例 160,041 B / 153,471 UTF-16），且 `FEIYE_PERF_DUMP_HTML` 双 dump + `cmp` 逐字节一致。

## 5. 门禁（修复提交 `681c9b8`）

- `cargo test -p fye-md-core`：lib **89**（含新 `matcher_cache_preserves_semantics_across_calls`）+ `oracle_diff` **7**（parse/outline/links/footnotes/toc/search 34/34 0 diff，search 238 条 0 diff）+ `property` **3**。
- `cargo test -p fye-export`：lib **38** + `oracle_diff` **9**（契约输入 34/34 0 diff + 端到端 34/34 0 diff + known-deviations 0）+ `property` **1**。
- `cargo test --workspace -j 2`（`RUST_TEST_THREADS=2`）：**225 passed** / 0 failed。
- `cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -j 2 -- -D warnings`：EXIT 0。
- 大文档导出 HTML 与 TS 逐字节一致：`cmp /tmp/big-rust-r312.html /tmp/big-ts.html` → 401,647 B 相同（`FEIYE_PERF_DUMP_HTML`）。

## 6. 未验证项与限制

1. **P0 性能门 / 真机内存 / RSS**（1MB/2 万行 p95<16 ms、打开<1 s、p99<32 ms、常态内存<500 MB、47k RSS）未测：本报告只测 87.9 KB 大文档 + 34 例；P0 门按既有口径由锋哥真机判定。
2. **共享宿主噪声**：80 vCPU 共享宿主未绑核；本次 Rust 运行 loadavg ≈ 19.7、TS ≈ 6.5–10；TS `exportHtml` 两次会话 median 567.99 → 605.41 ms（~6% 波动），Rust export 同会话 537.36（对两次 TS 分别 0.95× / 0.89×，均 ≤1.00×）。结论按 min/median/mean 与量级看，不按单次小数位。
3. **TS 侧是临时 TS 基线**（`packages/markdown-core`、`packages/export`，Node 24 / V8），不是旧 Electron 真机 / WebView2；引擎差异未计。
4. **真实 widget / 资源内联**（KaTeX/Shiki/Mermaid/DOMPurify/assetLoader）未测：oracle profile 为 fake 渲染器；Tier 2 留 TS 注入。
5. **search 缓存**：只优化了 `search_targets` 的 matcher 编译；`map_to_source`/`byte_to_utf16` 等命中后映射未动（34 例总耗时已 0.63 ms，未再拆）；未测跨线程并发场景（线程本地缓存各线程一份，语义无共享）；未做显式 matcher 句柄批处理 API（R4-2 跨文件搜索可评估）。
6. **`buildToc`** 无 TS 公开 API，不判（Rust 0.96 ms）；`is_toc_node` 单节点 API 仍为 O(n)（单次调用口径，不在热点）。
7. **未做统计显著性/置信区间**；单 Pod、单会话读数。
8. 未改其它生产源码/旧仓；未裁剪 TS 基线；未新增依赖。

## 7. 复现命令（工作区根 `feiye-rs/`）

```bash
# Rust（release；N=50/warmup=10；独立 crate，不加入根 workspace）
source scripts/rust-env.sh
cargo run --release --manifest-path tests/perf/rust-bench/Cargo.toml -j 2 -- \
  --out tests/perf/readings/rust.json
# 阶段探针（可选）：加 FEIYE_PERF_PHASE=1；N/warmup 可用 FEIYE_PERF_N / FEIYE_PERF_WARMUP 覆盖
# Pod 离线/镜像：CARGO_TARGET_DIR=/tmp/r2-6-target --offline --config <mirror.toml>

# TS 基线（vitest 单 worker；FEIYE_PERF=1 才写 readings/ts.json）
FEIYE_PERF=1 pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
  --maxWorkers=1 --no-file-parallelism --maxConcurrency=1

# 导出 HTML 逐字节核对
FEIYE_PERF_DUMP_HTML=/tmp/big-rust.html /tmp/r2-6-target/release/feiye-perf --out /tmp/rust-n1.json
FEIYE_PERF_DUMP_HTML=/tmp/big-ts.html pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
  --maxWorkers=1 --no-file-parallelism --maxConcurrency=1
cmp /tmp/big-rust.html /tmp/big-ts.html && echo IDENTICAL

# 门禁
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -j 2 -- -D warnings
RUST_TEST_THREADS=2 cargo test --workspace -j 2
```
