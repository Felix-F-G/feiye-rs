# M2 范围与出口：md-core / export 迁 Rust，oracle 差分到 0 diff

| 项 | 值 |
|---|---|
| 版本 | v1.0（2026-12-22 立） |
| 状态 | 进行中（M1 Windows 真机已闭环；mac 真机留正式版；锋哥选 A：进 M2） |
| 唯一真相 | 本文；判据引用 `../HEHY/rust-refactor/总体设计.md` §7 M2 |
| 前置 | ADR-0003 Accepted（`de50bf9`）；oracle 差分方案与 176 快照（`crates/md-core/docs/oracle-diff.md`）；旧 TS core 基线保留到 R2-5 |

## 1. 目标（一句话）

把 `packages/markdown-core` 的整篇解析/AST/块模型/链接/脚注/表格/frontmatter、outline/TOC/搜索匹配，以及 `packages/export` 的 AST→HTML 导出迁到 Rust；以旧 TS core 作 oracle，**差分到 0 diff**（差异只能进经批准的 `known-deviations.json`）。

## 2. 必须做到（出口判据）

1. **R2-1 parse/AST**：`fye_md_core::parse_document` 对齐 `parse` 快照 25 例（AST JSON 逐字段：type/children/position/data/自定义节点；`blocks`/`version`/`frontMatter`）；删/降 `parse_fragment`、`table.rs`（ADR-0003 D4）；`tests/support` + `oracle_diff.rs` 落盘。
2. **R2-2 块模型/链接/脚注/表格/frontmatter**：`links`/`footnotes`/`parse` 的 blocks/table/frontmatter 对齐；`outline`/`headingIds`（含容器内标题、github-slugger 口径）对齐。
3. **R2-3 outline/TOC/搜索匹配**：`outline`/`toc` 对齐；搜索只迁匹配半边（target-based；`collectSearchTargets` 留 TS）；`search` 快照对齐；`crates/outline` M2 不建（`fye-md-core::outline/toc`）。
4. **R2-4 export**：`fye-export` 对齐 `export` 快照 25 例（固定 profile：theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN、fake math/diagram/code；HTML/CSP/资源内联/print/告警/ExportResult）；KaTeX/Shiki/Mermaid 留 TS；Tier 1 必过，Tier 2/生产路径由 R2-4 spec 裁定。
5. **R2-5 fixture/属性测试与 oracle 差分**：`known-deviations.json` 默认 `[]`，新增需 `ticket`+`approvedBy`；属性测试；全量 oracle 收口。**TS 基线裁剪时机（2026-12-22 Architect 裁定 `328f34e`）**：R2-5 只做属性/审计/收口；`packages/markdown-core`/`packages/export` 仍被前端生产 import（`anchor-link.ts`/`copy-as-html.ts`/`export-html.ts`），Rust core 未接进前端生产（归 M3/M4）——裁剪延后到 M3/M4 前端切 Rust 后另票；R2 期间整包保留。
6. **R2-6 性能不退化与 alpha.1**：Rust core 性能读数（相对 TS 不退化/更好）；`2.0.0-alpha.1` 出包与读数；前端/真壳接线归 M3/M4，不要求本阶段换生产路径。
7. **门禁**：`cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace -j 2`（`RUST_TEST_THREADS=2`，Pod 内存上限）；oracle 快照不可改；旧 TS 基线保留。

## 3. 明确不做（M2 不做）

- 不改前端/真壳生产路径（Rust core 替换 TS core 的接线归 M3/M4）；不跑 122 e2e 全量（R3-9）；不做 mac 真机验证（留正式版）；不做新功能/新语法。
- 不裁剪 TS 基线（R2-5 收口后再删）；不改旧仓 `HEHY`。

## 4. 票与分工

| 票 | 主题 | Owner | 写区 |
|---|---|---|---|
| R2-1 | parse/AST oracle 对齐 | Rust Core | `crates/md-core/**`（+ 经批准的 `crates/export/**`） |
| R2-2 | 块模型/链接/脚注/表格/frontmatter | Rust Core | `crates/md-core/**` |
| R2-3 | outline/TOC/搜索匹配 | Rust Core（R2-1 后） | `crates/md-core/**` |
| R2-4 | export oracle 对齐 | Rust Core 2 | `crates/export/**` |
| R2-5 | fixture/属性测试与差分收口 | Rust Core + QA | `crates/*/tests/**`、`tests/fixtures/**` |
| R2-6 | 性能不退化与 2.0.0-alpha.1 | Rust Core + Perf | `crates/**`、`tests/perf/**`、`docs/status/**` |

## 5. 出口清单

| # | 出口项 | 证据 |
|---|---|---|
| 1 | parse 25/25 0 diff（或 known-deviations 经批准） | `oracle_diff.rs` 读数 + 票尾 |
| 2 | outline/links/footnotes/search 25/25 0 diff | 同上 |
| 3 | export 25/25 0 diff（Tier 1） | `crates/export/tests/oracle_diff.rs` |
| 4 | 属性测试 + known-deviations 校验 | R2-5 票尾 |
| 5 | 性能不退化读数 + alpha.1 出包 | R2-6 + `docs/status/m2-perf.md` |
| 6 | TS 基线裁剪（延后到 M3/M4 前端切 Rust 后另票；R2-5 不裁） | Architect 裁定 `328f34e`；另票 R3-11/R4-6 |
| 7 | M2 复盘/关票 | Lead |
