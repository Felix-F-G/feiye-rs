# M2 进度（md-core / export 迁 Rust）

> 2026-12-22 起；范围/出口见 `docs/spec/M2-scope.md`。读数只记已提交的；WIP 不冒充。

## 已落

| R2-6 性能 | `ea8583e` + `2c9afbf` + `0062897` | 修复 parse O(n²) 与 footnotes/toc 热点；300 节 87,909 B：parse 5108→**457.9ms**（TS 558.3，0.82×）、exportHtml 5312→**621.7ms**（TS 568.0，1.09×）、buildToc 64.4→0.97ms、footnotes 98.2→4.99ms / 104.8→1.94ms；34 例 parse 17.9 vs 38.2、export 23.2 vs 48.2；export HTML 逐字节一致；search 5.59 vs 0.69ms（绝对小，已定位待修）；报告 `docs/status/m2-perf.md` |
| R2-6 alpha.1 | `ff083f2` + `c488139` + `9671afb` | 版本升 2.0.0-alpha.1；release notes 表首 alpha.1（历史 37 组）；jsdom Range polyfill 修 CI frontend flaky；run 50961203712 六 job 全 success；Windows setup **6,351,020 B** sha `0118e89a…faef5`；mac dmg 7,243,968 B；Release `v2.0.0-alpha.1`（id 492202223） |

| R2-5 属性测试/差分收口 | `030ae8b` | 边界夹具 9 个（`edge-*`）；快照 25→34 例；全 kind 34/34 0 diff（search 34×7=238 条）；md-core property 3 + export property 1；workspace **223 passed**；fmt/clippy 绿；known-deviations 0；TS 基线不裁剪（Architect `328f34e`；R3-11/R4-6） |

| R2-3 TOC/搜索匹配半边 | `4f2c140` | search 25 例×7 查询=175 条 0 diff；toc 25/25 0 diff；known-deviations 0；md-core lib 87 + oracle_diff 7 passed / 0 ignored；workspace 219 passed；fmt/clippy 绿；regex 1.13.2 落根（`694db25`） |
| R2-2 块模型/链接/脚注/frontmatter | `d8fa684` | links 25/25 0 diff；footnotes ast+text 25/25 0 diff；primitives 向量全过；known-deviations 0；md-core lib 89 + oracle_diff 5 passed / 1 ignored；fmt/clippy 绿 |
| R2-4 export | `7051603` + `5fbade5` | 契约输入 25/25 0 diff + 端到端 25/25 0 diff；export lib 38 + oracle_diff 9 passed；known-deviations 0；Tier 1 固定 profile；Tier 2/生产路径留 TS 注入；fmt/clippy 绿 |
| R2-2 依赖 | `0054b1c` | 根 Cargo.toml 加 unicode-normalization 0.1 / html-escape 0.3；lock 444 包 |

| 票 | 提交 | 读数 |
|---|---|---|
| R2-1 parse/AST | `91cc52e` | **parse 25/25 0 diff**（AST 逐字段+blocks+version+frontMatter）；**outline 25/25 0 diff**；`known-deviations` 0 条；md-core lib 89 + oracle_diff 2 passed / 4 ignored；fmt/clippy 绿；删 parse_fragment/table.rs/oracle_diff_smoke.rs；解析器 `markdown 1.0.0`（woorm/markdown-rs，serde） |
| R2-1 依赖 | `e8af24b` | 根 Cargo.toml `markdown = { version = "1", features = ["serde"] }`；Cargo.lock 441 包（markdown 1.0.0 / unicode-id 0.3.7） |
| 范围/票务 | `f956900`、`2f6ab9f` | M2-scope；R2-1 关票；R2-2/R2-3 解锁 |

## 进行中（WIP，未提交）

| 票 | Owner | 状态 |
|---|---|---|
| R2-6 性能基线 + 2.0.0-alpha.1 | **已收口** | 见上；M2 R2-1..R2-6 全 done |

## 待办

- rust-core-2 提交 R2-4 后：复跑 workspace fmt/clippy/test -j 2；R2-4 25 例 diff 数落档。
- M2 出口：R2-1..R2-6 全 done；TS 基线裁剪延后 M3/M4（R3-11/R4-6）；M1 剩余探针 ①–④⑥ 挂票；下一步 M3（见总体设计）。
- 旧 TS 基线保留到 R2-5；快照不可改；`known-deviations.json` 默认空，新增需 `ticket`+`approvedBy`。
- M1 剩余：R1-5 mac open-file（留正式版）、R1-7 出包链 M4 项、探针 ①–④⑥ 挂票。
