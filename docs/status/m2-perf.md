# R2-6 性能基线：Rust core vs 旧 TS 基线读数

> 日期：2026-12-22；Owner：Rust Core 2（性能半边）；写区：`tests/perf/**`、`docs/status/m2-perf.md`（+ 经 Lead 授权临时修 `crates/md-core/src/{parse,text,footnotes,toc}.rs`）
> 口径：同一大文档（300 节）+ 同一批 34 例 oracle 输入；Rust release vs 旧 TS 基线（vitest 单 worker）；只记读数、不设脆性断言；**读数不伪造**。
> 原始读数：`tests/perf/readings/rust.json`、`tests/perf/readings/ts.json`（同 commit 落盘，可复核）。
> 修复提交：`ea8583e`（parse/text 位置查询 O(n²)）、`2c9afbf`（footnotes/toc 位置查询热点）；性能读数提交：见本文件同 commit。

## 1. 结论（先看）

1. **发现并修复一个 O(n²) 回归**：`parse_document` 在大文档（87.9 KB / 300 节）上原为 **~5.1 s**（vs TS ~0.56 s，慢 ~9×），根因是逐节点位置转换从文档头扫描；改一次构建的 `SourceIndex` 后 **~0.46 s**（比 TS 快 ~18%）。同根因的 `footnotes`/`toc` 一并修复（`2c9afbf`）。
2. **修复后（N=50/warmup=10，median）**：
   - 大文档：`parse` Rust **457.9 ms** vs TS **558.3 ms**（Rust 快 1.22×）；`outline` **0.61 vs 2.04 ms**（快 3.4×）；`headingIds` **0.62 vs 1.93 ms**（快 3.1×）；`footnotesFromText` **4.99 vs 6.68 ms**（快 1.34×）；`footnotesAst` **1.94 vs 6.39 ms**（快 3.3×）；**`exportHtml` Rust 621.7 ms vs TS 568.0 ms（Rust 慢 ~9.5%）**；`buildToc` 0.97 ms（TS 无公开 API，不判）。
   - 34 例：`parse` **17.90 vs 38.24 ms**（快 2.1×）；`exportHtml` **23.20 vs 48.20 ms**（快 2.1×）；`outline`/`headingIds`/`footnotes` 快 2.6–5.5×；**`searchTargets` 5.59 vs 0.69 ms（慢 8.1×，绝对 5.6 ms / 238 查询）**。
3. **大文档 `exportHtml` 慢 ~9.5% 的定位（不掩盖）**：Rust `export_html` = `parse` 457.9 + **AST→JSON 序列化 63.9**（`serde_json::to_value(&ast)`，R2-4 JSON 视图设计）+ `render_with_input` ~86–103 + `footnotesFromText` 5.0 + `outline/headingIds` 1.2 + `compose` 0.1 ≈ 615–630 ms；TS `exportHtml` 568.0（其中单独计时的 `parseDocument` 558.3，其余 ~10–30 ms）。即 Rust 解析省下的 ~100 ms 被导出链路的 AST 序列化 + 渲染（~150 ms vs TS ~30 ms）抵消。**未改生产源码（export 写区不在本次授权）；记为「已定位待优化项」**（R3 可让 `render_document_with` 直接吃 md-core `Node`、去掉 AST→JSON 中转；或导出侧只序列化所需字段）。
4. **34 例 `searchTargets` 慢 8.1×（绝对小）**：已定位为每个查询重新编译 matcher/正则（Rust `regex` 编译开销 vs V8）；Lead 裁定不修（绝对 5.6 ms / 238 查询），记为「已定位待修项」。
5. **大文档导出 HTML 逐字节一致**：Rust 与 TS 输出 `cmp` 相同（**401,647 B / 370,189 UTF-16 code unit**；34 例 **160,041 B / 153,471 UTF-16**）。此前读数里 401,647 vs 370,189 的「字符数差」是 **Rust `String::len()` 字节 vs JS `String.length` UTF-16 单位的口径差**，不是 profile/转义/结构差（已用 `FEIYE_PERF_DUMP_HTML` 双 dump + `cmp` 核实）。
6. **不可比/不判**：`buildToc`（TS 基线无公开 API；Rust `build_toc` 读数仅记录）；TS 侧 `collectSearchTargets`（Rust 不迁，targets 由 TS 生成；只记 TS 读数）；真实 KaTeX/Shiki/Mermaid/DOMPurify/资源内联（Tier 2 留 TS 注入，本基线为 oracle 固定 profile 的 fake 渲染器）；P0 真机门/内存/RSS 与 alpha.1 出包（不在本报告）。

## 2. 环境（dsh Pod，2026-12-22）

| 项 | 值 |
|---|---|
| 主机 / 内核 | Linux x86_64，`6.8.0-71-generic`（容器内） |
| CPU | Intel(R) Xeon(R) Gold 6230 @ 2.10 GHz；`nproc` = 80（共享宿主，未绑核/未隔离） |
| 内存 | 宿主 `MemTotal` 196,638,764 kB（~192 GB）；cgroup 上限未读到；测试按 `-j 2` / 单 worker 限制 |
| 运行负载 | 基准时 `/proc/loadavg` ≈ 5.45（共享宿主，有其它负载；故同时报 min/median/mean） |
| Rust | `rustc 1.100.1` / `cargo 1.100.1`；`--release`（opt-level 3）；独立 target `/tmp/r2-6-target`；离线 + 清华镜像 `--config` |
| Node / pnpm / vitest | Node v24.21.0 / pnpm 11.25.0 / vitest 5.1.0；`--maxWorkers=1 --no-file-parallelism --maxConcurrency=1` |
| 版本 | workspace 2.0.0-alpha.1 |

## 3. 文档与数据集

| 项 | 值 |
|---|---|
| 大文档 | `tests/perf/large-doc.md`：300 节；**87,909 B**（UTF-8）/ **68,527** UTF-16 code unit；**3,729** 块；**301** 标题；**300** 脚注引用 / 300 定义；1 个 `[TOC]`；300 代码块（其中 30 个 mermaid）、300 表格、300 引用块、300 列表、15 个任务列表、20 个图片、20 个 HTML 块 |
| 生成器 | `tests/perf/gen-large-doc.mjs`（确定性、无时间戳/随机数；`node tests/perf/gen-large-doc.mjs > tests/perf/large-doc.md`） |
| 34 例 | `crates/md-core/tests/oracle/snapshots/inputs/*.json`（R2-5 收口的 25+9 例；合计 **14,491 B**） |
| search | `crates/md-core/tests/oracle/snapshots/search/*.json` 的 `expected.targets` + `expected.queries`（34 例 × 7 查询 = **238** 次；命中 98） |
| 导出 profile | oracle 固定 profile：theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN、fake math/diagram/code、无 assetLoader/sanitize（`ExportOptions::oracle_base()` + fake） |
| 校验 | 大文档 `export_html` ok、401,647 B、321 告警；34 例 `export_html` 34/34 ok、160,041 B、37 告警；search 命中 98 |

## 4. 口径

- **循环**：每个操作先 `warmup=10` 次不计时，再 `N=50` 次计时（`FEIYE_PERF_N` / `FEIYE_PERF_WARMUP` 可覆盖）；报 min / median / mean（ms）。
- **Rust**：`tests/perf/rust-bench`（独立 crate，release；`std::time::Instant`，`black_box` 防优化）；大文档每迭代 1 次，34 例每迭代对 34 例求和；`outline`/`headingIds`/`buildToc`/`footnotes` 用预解析的 AST（`parse` 单独计），`exportHtml` 走完整 `fye_export::export_html`（内含 parse + 装配 + render + compose）。
- **TS**：`tests/perf/ts-baseline.perf.test.ts`（vitest，单 worker；`process.hrtime.bigint()`）；同文档、同循环、同操作；`exportHtml` 是 async API（`await`），fake 代码高亮返回空串时 walk 仍会排一次微任务（TS 侧多记一个 `exportHtmlSyncCode`：同步 fake，仅作对照，~577 ms，说明微任务开销不是大文档差异主因）。
- **长度口径**：Rust `String::len()` 是 UTF-8 字节；JS `String.length` 是 UTF-16 code unit。报告同时记 `exportHtmlBytes` 与 `exportHtmlUtf16`（大文档 401,647 B / 370,189；34 例 160,041 B / 153,471），Rust/TS 两边两口径都相等。
- **对照表**：`ratio = Rust median / TS median`；**< 1 = Rust 更快**；`不判` = 无同口径 TS 对照（附理由）。
- **修复前后**：修复前是单次（N=1）读数量级，仅用于证明回归与修复幅度；最终对照一律用第 6/7 节 N=50 读数。

## 5. 修复前后（O(n²) 回归 → 修复）

### 5.1 根因与修法

- `crates/md-core/src/parse.rs`：`convert_positions` 对每个 position 点（3,729 节点 × 2 点）调 `byte_to_utf16`（`utf16_len(&s[..byte])` 从头扫）与 `line_col_at`（从头逐字符扫）→ O(n²)；`extend_text_positions`/`trim_block_end_newlines` 及同管线的 `merge_inline_html`/`splice_inline_ext`/`merge_unclosed_html`/`splice_image_widths` 也逐节点调 `slice_utf16`/`point_at`。
- `crates/md-core/src/text.rs`：新增 `pub(crate) SourceIndex`——一次扫描建「字符起点 → (字节, UTF-16)」表 + 行起点表；`byte_to_utf16`/`utf16_to_byte`/`line_col_at`/`slice_utf16` 改 O(log n) 查询，语义与同名公开 O(n) 函数逐值一致（含代理对中间、越界、`\r\n` 里的 `\n` 归下一行第 1 列）；新增单测 `source_index_matches_public_offset_helpers` 对 12 个样本（空串/CJK/emoji/CRLF/CR/混合/尾换行/越界）逐偏移全组合比对。
- `crates/md-core/src/footnotes.rs`：`build_footnotes_from_text`/`scan_footnote_refs`/`build_footnotes` 复用 `SourceIndex`；`scan_refs` 的遮蔽/豁免区间判定改递增游标（原逐字节 `in_ranges` 线性扫区间表）。
- `crates/md-core/src/toc.rs`：`collect_toc_blocks` 复用 `SourceIndex`（原逐顶层段落 `slice_utf16` 从头扫）。

### 5.2 读数（大文档；修复前 N=1 单次 → 修复后 N=50 median；阶段探针为单次）

| 操作 | 修复前（N=1） | 修复后（N=50 median） | 幅度 |
|---|---:|---:|---:|
| `parse` | 5,108 ms | **457.9 ms**（min 442.8） | ~11× |
| `exportHtml` | 5,312.5 ms | **621.7 ms**（min 597.2） | ~8.5× |
| `buildToc` | 64.35 ms（阶段：`collect_toc_blocks` 66.7） | **0.97 ms**（阶段 0.39） | ~66× |
| `footnotesFromText` | 98.2 ms（阶段 79.4） | **4.99 ms**（阶段 5.1） | ~20× |
| `footnotesAst` | 104.8 ms（阶段 99.1） | **1.94 ms**（阶段 2.1） | ~54× |
| `outline` | 1.96 ms | **0.61 ms** | ~3× |
| `headingIds` | 0.76 ms | **0.62 ms** | ~1.2× |

34 例（修复前 N=1 → 修复后 N=50 median）：`parse` 27.56 → **17.90 ms**；`exportHtml` 32.26 → **23.20 ms**；`footnotesFromText` 0.49 → **0.34 ms**；`footnotesAst` 0.41 → **0.29 ms**；`buildToc` 0.378 → **0.175 ms**；`outline` 0.182 → **0.098 ms**；`headingIds` 0.109 → **0.096 ms**；`searchTargets` 5.61 → **5.59 ms**（未改）。

### 5.3 门禁（修复提交）

- `ea8583e`（parse/text）：`cargo test -p fye-md-core` → lib **88**（含新 1 个）+ `oracle_diff` **7**（parse 34/34 0 diff）+ `property` **3**；`cargo test --workspace -j 2` **224 passed**；`cargo fmt --all -- --check` / `cargo clippy --workspace --all-targets -D warnings` EXIT 0。
- `2c9afbf`（footnotes/toc）：同上全绿（`cargo test -p fye-md-core` 88+7+3；workspace 224 passed；fmt/clippy EXIT 0；oracle 34/34 0 diff）。

## 6. 最终对照：大文档（300 节 / 87,909 B；N=50，warmup=10；ms = min / median / mean）

| 操作 | Rust（fye-md-core / fye-export release） | TS 基线（vitest，单 worker） | ratio（Rust/TS median） |
|---|---|---|---:|
| `parse` | 442.85 / **457.85** / 459.48 | 525.35 / **558.26** / 567.59 | 0.82×（Rust 快 ~18%） |
| `outline` | 0.60 / **0.61** / 0.61 | 1.98 / **2.04** / 2.04 | 0.30×（快 3.4×） |
| `headingIds` | 0.61 / **0.62** / 0.62 | 1.92 / **1.93** / 2.04 | 0.32×（快 3.1×） |
| `buildToc` | 0.96 / **0.97** / 0.97 | — | **不判**：TS 基线无公开 `buildToc` 导出（旧 TS 的 TOC 识别在 editor-core；R2-3 的 toc 快照由旧规则现算） |
| `footnotesFromText` | 4.97 / **4.99** / 5.03 | 6.56 / **6.68** / 7.14 | 0.75×（快 1.34×） |
| `footnotesAst` | 1.93 / **1.94** / 1.94 | 6.31 / **6.39** / 6.90 | 0.30×（快 3.3×） |
| `exportHtml` | 597.24 / **621.65** / 623.86 | 550.49 / **567.99** / 576.91 | **1.09×（Rust 慢 ~9.5%）** |
| `exportHtmlSyncCode` | — | 556.08 / **576.88** / 585.62 | 不判（TS 侧对照：同步 fake 高亮，仅去微任务抖动；与 `exportHtml` 差 ~1.6%） |
| `searchTargets` | —（大文档无 targets 快照；Rust 不迁 `collectSearchTargets`） | — | 不判（34 例口径为准） |

**大文档 `exportHtml` 分解**（单次阶段探针，量级）：`parse_document` 457.9（N=50 median）+ `document_to_json`（`serde_json::to_value(&ast)`）**63.9** + `render_with_input` **~86–103** + `build_footnotes_from_text` 5.0 + `outline`/`heading_ids` 1.2 + `compose_html` 0.1 ≈ 615–630 ms（实测 621.7）。TS `exportHtml` 568.0 中单独 `parseDocument` 558.3、其余约 10–30 ms（`buildFootnotes` 6.7 + 渲染 + compose）。

## 7. 最终对照：34 例 oracle 输入（合计 14,491 B；N=50，warmup=10；ms = min / median / mean）

| 操作 | Rust | TS 基线 | ratio（Rust/TS median） |
|---|---|---|---:|
| `parse`（34 例求和） | 17.84 / **17.90** / 17.91 | 36.64 / **38.24** / 42.00 | 0.47×（快 2.1×） |
| `outline` | 0.10 / **0.10** / 0.10 | 0.25 / **0.28** / 0.29 | 0.35×（快 2.9×） |
| `headingIds` | 0.10 / **0.10** / 0.10 | 0.24 / **0.25** / 0.25 | 0.39×（快 2.6×） |
| `buildToc` | 0.17 / **0.17** / 0.18 | — | 不判（TS 无公开 `buildToc`） |
| `footnotesFromText` | 0.34 / **0.34** / 0.34 | 1.12 / **1.19** / 1.40 | 0.29×（快 3.5×） |
| `footnotesAst` | 0.29 / **0.29** / 0.29 | 1.51 / **1.60** / 1.71 | 0.18×（快 5.5×） |
| `searchTargets`（34×7=238 查询） | 5.56 / **5.59** / 5.60 | 0.67 / **0.69** / 0.69 | **8.09×（Rust 慢 ~8.1×；绝对 5.6 ms）** |
| `exportHtml`（34 例求和） | 23.02 / **23.20** / 23.50 | 42.25 / **48.20** / 48.77 | 0.48×（快 2.1×） |
| `exportHtmlSyncCode` | — | 42.16 / **46.13** / 47.56 | 不判（TS 侧对照） |

**TS-only**：`collectSearchTargets`（Rust 不迁，targets 由 TS 生成；R2-3 口径）大文档 median **8.50 ms**、34 例 median **0.27 ms**——只记 TS 读数，不与 Rust 对照。

## 8. 结论与待优化项

| 项 | 结论 | 依据 |
|---|---|---|
| 大文档 parse/outline/headingIds/footnotes | **不慢于 TS，更快**（1.2–3.4×） | 第 6 节；O(n²) 修复后 |
| 34 例 parse/export/outline/headingIds/footnotes | **更快**（2.1–5.5×） | 第 7 节 |
| 大文档 `exportHtml` | **Rust 慢 ~9.5%**（621.7 vs 568.0 ms；min 597.2 vs 550.5） | 已定位：AST→JSON 序列化 ~64 ms + 渲染 ~86–103 ms（TS 渲染 ~10–30 ms）；解析仍快 ~100 ms。**已定位待优化**：导出侧直接消费 md-core `Node`（去 JSON 中转）或只序列化渲染所需字段；不在本次授权写区（export 生产源码不改）。 |
| 34 例 `searchTargets` | **Rust 慢 8.1×**（5.59 vs 0.69 ms；绝对 5.6 ms / 238 查询） | 已定位：每查询重编译 matcher/正则（`compile_matcher`）；Lead 裁定不修（绝对小，记待修项）。 |
| `buildToc` | 不判（无 TS 公开 API） | 仅记 Rust 0.97 ms（大文档）/ 0.17 ms（34 例） |
| 大文档导出 HTML 内容 | **逐字节一致** | `FEIYE_PERF_DUMP_HTML` 双 dump + `cmp`：401,647 B / 370,189 UTF-16；34 例 160,041 B / 153,471 UTF-16 |
| 修复前回归 | 已修 | 第 5 节（`ea8583e`、`2c9afbf`） |

## 9. 未验证项与限制

1. **P0 性能门**（1MB/2 万行 p95<16 ms、打开<1 s、p99<32 ms、常态内存<500 MB）与 **47k RSS** 未测：本基线只测 87.9 KB 大文档 + 34 例；P0 门按既有口径由锋哥真机判定（R2-6 不冒充）。
2. **共享宿主噪声**：Pod 为 80 vCPU 共享宿主（基准时 loadavg ≈ 5.45），未绑核/未隔离；同一操作两次 N=50 读数有波动（如 Rust 大文档 `exportHtml` median 688.9 → 621.7 ms；`parse` 484.5 → 457.9 ms）。结论用 min/median/mean 三值并看量级，不按单次小数位下结论。
3. **TS 侧是临时 TS 基线**（`packages/markdown-core`、`packages/export`，Node 24 / V8），不是旧 Electron 真机/WebView2；Node 与 WebView2 的引擎差异未计。
4. **真实 widget/资源**：KaTeX/Shiki/Mermaid/DOMPurify/资源读取为 oracle profile 的 fake 渲染器（Tier 2 留 TS 注入）；真实 Shiki 动态 import/KaTeX 渲染/Mermaid 出图/图片 data URI 内联耗时未测。
5. **未做统计显著性/置信区间**；单 Pod、单会话读数。
6. **`alpha.1` 出包与安装包读数**不在本报告（R2-6 另一半）；本报告只覆盖性能基线半边。
7. **`searchTargets` 慢 8.1×** 已定位待修（每查询重编译 matcher；Lead 裁定本次不修）；`collectSearchTargets` 不迁 Rust（R2-3 口径），只记 TS 读数。
8. **`buildToc`** 无 TS 公开 API，不判；Rust 读数已含 O(n²) 修复后的 0.97 ms。

## 10. 复现命令（工作区根 `feiye-rs/`）

```bash
# 0) 大文档（确定性；已提交 tests/perf/large-doc.md，可重生成核对）
node tests/perf/gen-large-doc.mjs > tests/perf/large-doc.md

# 1) Rust（release；N=50/warmup=10；独立 crate，不加入根 workspace）
source scripts/rust-env.sh
cargo run --release --manifest-path tests/perf/rust-bench/Cargo.toml -j 2 -- \
  --out tests/perf/readings/rust.json
# 阶段探针（定位瓶颈，可选）：加 FEIYE_PERF_PHASE=1；N/warmup 可用 FEIYE_PERF_N / FEIYE_PERF_WARMUP 覆盖
# Pod 离线/镜像：CARGO_TARGET_DIR=/tmp/r2-6-target --offline --config <mirror.toml>

# 2) TS 基线（vitest 单 worker；FEIYE_PERF=1 才写 readings/ts.json；不带时 pnpm test:web 只跑 N=3 快速冒烟、不写基线）
FEIYE_PERF=1 pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
  --maxWorkers=1 --no-file-parallelism --maxConcurrency=1

# 3) 导出 HTML 逐字节核对（双 dump + cmp）
FEIYE_PERF_DUMP_HTML=/tmp/big-rust.html /tmp/r2-6-target/release/feiye-perf --out /tmp/rust-n1.json
FEIYE_PERF_DUMP_HTML=/tmp/big-ts.html pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
  --maxWorkers=1 --no-file-parallelism --maxConcurrency=1
cmp /tmp/big-rust.html /tmp/big-ts.html && echo IDENTICAL

# 4) 门禁
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -j 2 -- -D warnings
RUST_TEST_THREADS=2 cargo test --workspace -j 2
```
