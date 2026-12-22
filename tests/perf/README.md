# `tests/perf`（R2-6 性能基线：Rust core vs 旧 TS 基线）

> 写区：`tests/perf/**`（Rust Core 2 / R2-6 性能半边）；读数与结论见 [`docs/status/m2-perf.md`](../../docs/status/m2-perf.md)。
> 只记读数、不设脆性断言；不新增生产依赖（Rust 独立 crate 只用 `fye-md-core`/`fye-export` 已有依赖 + `serde_json`）。

## 文件

| 文件 | 用途 |
|---|---|
| `gen-large-doc.mjs` | 确定性大文档生成器（300 节；无时间戳/随机数） |
| `large-doc.md` | 生成物：**87,909 B**（UTF-8）/ 68,527 UTF-16；3,729 块 / 301 标题 / 300 脚注引用；Rust/TS 读同一份 |
| `rust-bench/` | Rust 侧基准（独立 crate，`[workspace]` 空表；不加入根 workspace，不改根 `Cargo.toml`）；`src/main.rs` + `Cargo.toml` + `Cargo.lock` |
| `ts-baseline.perf.test.ts` | TS 侧基准（vitest 单 worker；`@md-studio/markdown-core` + `@md-studio/export`）；`FEIYE_PERF=1` 才写基线文件 |
| `readings/rust.json` | Rust N=50/warmup=10 读数（`minMs`/`medianMs`/`meanMs` + 规模/校验） |
| `readings/ts.json` | TS N=50/warmup=10 读数（同结构；`FEIYE_PERF=1` 运行写） |
| `.gitignore` | 忽略 `rust-bench/target/`（构建产物） |

## 运行

```bash
# 工作区根 feiye-rs/

# 0) 重生成大文档（可选；已提交，逐字节确定性）
node tests/perf/gen-large-doc.mjs > tests/perf/large-doc.md

# 1) Rust（release；默认 N=50 / warmup=10）
source scripts/rust-env.sh
cargo run --release --manifest-path tests/perf/rust-bench/Cargo.toml -j 2 -- \
  --out tests/perf/readings/rust.json
# 可选：FEIYE_PERF_N / FEIYE_PERF_WARMUP 覆盖；FEIYE_PERF_PHASE=1 打印大文档各公开子步骤单次耗时
# Pod 离线/镜像：CARGO_TARGET_DIR=/tmp/r2-6-target --offline --config <mirror.toml>

# 2) TS 基线（vitest 单 worker；Pod 内存上限）
FEIYE_PERF=1 pnpm exec vitest run tests/perf/ts-baseline.perf.test.ts \
  --maxWorkers=1 --no-file-parallelism --maxConcurrency=1
```

- 不带 `FEIYE_PERF=1` 时（例如 `pnpm test:web` 全量）本 perf test 仍会被收集，但只跑 **N=3 / warmup=1** 的快速冒烟、不写 `readings/ts.json`（避免拖慢常规单测；基线以 `FEIYE_PERF=1` 为准）。
- Rust bench 默认不打印中间日志；`--out <path>` 写 JSON，否则打印到 stdout。

## 被测操作（两侧同循环）

- **大文档**（每迭代 1 次）：`parse`、`outline`（预解析 AST）、`headingIds`、`buildToc`（仅 Rust；TS 基线无公开 API）、`footnotesFromText`、`footnotesAst`、`exportHtml`（完整导出，含 parse；TS 侧另记 `exportHtmlSyncCode`：同步 fake 高亮对照）。
- **34 例**（每迭代对 34 例求和）：`parse`、`outline`、`headingIds`、`buildToc`（仅 Rust）、`footnotesFromText`、`footnotesAst`、`searchTargets`（34 例 × 7 查询 = 238 次，targets 取 `snapshots/search` 快照）、`exportHtml`。
- **TS-only**：`collectSearchTargets`（Rust 不迁；targets 由 TS 生成）只记 TS 读数，不参与对照。
- 导出 profile = oracle 固定 profile（theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN、fake math/diagram/code、无 assetLoader/sanitize）；真实 KaTeX/Shiki/Mermaid 留 TS 注入，不在本基线。

## 口径与注意

- 计时：`std::time::Instant`（Rust）/ `process.hrtime.bigint()`（TS）；先 warmup 不计时，再 N 次计时；报 `minMs`/`medianMs`/`meanMs`。
- **长度口径**：Rust `String::len()` 是 UTF-8 字节、JS `String.length` 是 UTF-16 code unit；`readings` 同时记 `exportHtmlBytes` 与 `exportHtmlUtf16`，对照时别拿字节比 UTF-16（大文档 401,647 B / 370,189 UTF-16，Rust/TS 两边一致；`FEIYE_PERF_DUMP_HTML` 双 dump + `cmp` 可逐字节核对）。
- 共享 Pod（80 vCPU 宿主）未绑核，读数有波动；结论看 min/median/mean 三值，不按单次小数位下结论。
- 本目录只跑性能读数，不做门禁断言；`cargo test --workspace` 不会收集 `rust-bench`（非 workspace 成员），`pnpm test:web` 会以快速模式跑 `ts-baseline.perf.test.ts`（不写基线）。
- R3-12（`681c9b8`）后读数：`docs/status/m3-perf.md`（export 直接吃 `&Document` 去掉 AST→JSON 中转；`search_targets` 线程本地有界 matcher 缓存）；R2-6 基线见 `docs/status/m2-perf.md`。
