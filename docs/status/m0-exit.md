# M0 出口自检（Lead 汇总）

| 项 | 值 |
|---|---|
| 阶段 | M0 设计评审 / 基线冻结 |
| 日期 | 2026-12-21（北京） |
| Lead | 小呼 |
| 状态 | **M0 出口 1–8 已核（本地 1–7 绿；GitHub 新仓已建/已推/CI 首跑成功；分支保护私有仓无 Pro 不做）；未验证项留 M1（Tauri 真壳/真机/探针）** |

## 1. 出口清单（逐项）

| # | 出口项 | 状态 | 证据 |
|---|---|---|---|
| 1 | 设计评审通过 | ✅ | 锋哥 2026-12-21「全部同意」；12 项拍板按推荐默认值落档（单表见 `docs/status/m0-approval.md`；设计稿头表/§12 已同步「已评审通过/锋哥拍板结果」） |
| 2 | 基线冻结 | ✅ | `docs/baseline/1.12.2-baseline.md`（HEAD `ff6d0453`、1.12.2、包身份/矩阵/性能/验收清单）；`docs/baseline/README.md`（38 件 sha256）；`docs/parity/m0-acceptance-matrix.md`（142+43+122+361+121 映射）；**旧仓 `baseline-1.12.2` annotated tag 已打**（tag object `33560f2e`，指向 `ff6d0453`） |
| 3 | ADR 继承 + crate 边界 | ✅ | `docs/adr/README.md`（旧 0001–0027：继承 20 / 改写 6 / 作废 1；新 ADR 0001/0002/0003 draft）；`docs/architecture/crate-boundaries.md`（12 目标 crate，M0 落 5）；`docs/architecture/ipc-contract.md`（52 command + 18 event，与 `crates/ipc` 逐条一致） |
| 4 | 新仓骨架 | ✅ | 本地 `feiye-rs` 仓库 `rewrite` 分支（`92fd41f` 起）；保留 TS 前端基线迁入（437 件复制 + 3 件新增）属既定技术路线，不是产品功能新增；workspace 5 crate 可编译；`apps/desktop/src-tauri` 骨架；`crates/ipc` 52+18；`crates/host` 4 模块 + 23 测试；`crates/md-core` 11 模块 + 87 测试；`crates/export` 入口 + 5 测试；前端基线迁入（renderer 210 + editor-core 150 + widgets 31 + themes 26 + shared 17） |
| 5 | 工具链验证 | ✅ | `docs/status/m0-toolchain.md` + `crates/md-core/README.md` §6；rustc/cargo 1.100.1、rustfmt/clippy 已装；`cargo fmt --all -- --check` EXIT=0；`cargo clippy --workspace --all-targets -- -D warnings` EXIT=0；`cargo test --workspace` EXIT=0 **155 passed**（feiye-app 2 / export 5 / host 23 / ipc 38 / md-core 87）；`node scripts/check-tickets.mjs` EXIT=0（46 张）；`node --test scripts/check-tickets.test.mjs` EXIT=0（10 pass）；`pnpm check` EXIT=0（仅 tickets/scripts）；**crates 实测**：pulldown-cmark 0.13.6 / regex 1.13.2 / notify 9.0.1 / ureq 3.6.0(default-features=false) 成功；tauri 2 metadata 成功（lock 2.11.6，425 包），全量 fetch 未完成（Pod 慢网） |
| 6 | R 票池 | ✅ | `docs/tickets/README.md` + 46 张（R0-1..R6-3）；R0-1..R0-6 已关（done）；R0-7 待（GitHub 阻塞）、R0-8 立项已由 R1-3..R1-8 承接并关、R0-9 待（blocked by R0-7）；`docs/parity/m0-acceptance-matrix.md` 把 142/43/122/361/121 映射到 R0–R6 |
| 7 | CI 骨架 | ✅（文件落盘） | `.github/workflows/ci.yml`：Linux 快检常跑、Win/mac 出包占位仅 tag/手动；首次 run 待仓库推送后记录 run id（「推上去」≠「首跑通过」） |
| 8 | GitHub 新仓/权限/CI 首跑 | ✅ | 新仓 `Felix-F-G/feiye-rs`（私有，默认分支 `rewrite`）；`rewrite` @ `e932fed`（29 commits）；CI run `50770156720`（`fb8f36f`）**全部成功**；旧仓 `baseline-1.12.2` tag（`33560f2e` → `ff6d0453`）；分支保护 API 403（私有仓未升级 Pro）→ 不做，用 CI+本地门禁+Lead 审计兜底 |

## 2. 协作与纪律核对

- 写区：5 名起步团队成员按 `AGENTS.md` 写区分工；跨区请求（index.html/csp-meta/resources/guides/baseline/tests/fixtures）均经 Lead 授权并已入表；旧仓 `HEHY/src` 未改；无产品代码提前开工。
- 提交：一票一笔（个别一票多笔按「主笔+校订」记档，不 amend）；`[by: 角色]` 尾行齐；R0-1..R0-5 票尾已记 hash 与证据。
- 未有「伪造绿」：tauri 真壳、Windows/macOS 出包、前端 tsc/e2e、1.12.2 包身份四数、旧仓 tag、GitHub CI 首跑均明确标「未验/待回填/阻塞」。

## 3. 已知差异与待复核（不藏着）

| 项 | 状态 |
|---|---|
| 461 口径 | 461 = 339 单测 + 122 e2e；vitest 收集 361；1.12.2 门禁 359（差 2 待复核，候选 `tests/artifact`）——Lead 2026-12-21 拍板，两数并存写口径 |
| 功能现状 | 100/8/30/4 与 101/7/30/4（B19 上下标）并列，均「推算/待复核」；M1 逐条复核后定稿 |
| 性能基线 | 以 0.8.1 v2 三跑为当前正式凭据（typing p50 35.7 / p95 50.9、rss 521–527 MB 等）；历史两跑只作历史链 |
| 1.12.2 包身份四数 / 真机 3 格 | 旧仓快照内未记录/待回填（release-notes 只到 1.12.0） |
| R2 口径 | 编辑期同步 helper 留 TS（ADR-0003 Accepted（`de50bf9`），A 方案）；「生产路径无 TS core」已改写为「整篇解析/导出/搜索/索引无 TS core」 |
| 前端依赖 | `@md-studio/host|markdown-core|export` 未迁、`pnpm-lock.yaml` 未生成 → `pnpm check` 仅 tickets/scripts；tsc/e2e 未跑（已知阻塞） |
| Tauri 真壳 | Pod 无 webkit2gtk/pkg-config，Linux 只编占位分支；Windows/macOS 编译/运行/出包待 runner（R1-3..R1-8 探针） |
| GitHub | 新仓未建（403）、旧仓 tag 未打、Issues/PR 权限缺、CI 首跑未发生 |
| 文档 | `docs/adr/README.md` 统计口径（继承 20/改写 6/作废 1）与部分「继承（一处改写）」行并存，以逐行判定为准；`docs/guides/` 6 件为 R0-1 复制件（后续由 Designer/Docs-PM、Release 接管） |

## 4. 下一步（M0 剩余项）

1. **R0-7（锋哥）**：按 `docs/status/m0-github.md` 建 `Felix-F-G/feiye-rs`（空私有仓）或补 Administration 权限；补 fine-grained PAT（Contents/Issues/Pulls/Actions）；加 collaborator。
2. **R0-8**：立项已由 R1-3..R1-8 承接（六票已立）；探针结论回填归 R1-3..R1-8 验收。
3. **R0-6（QA）**：`docs/parity/m0-exit-check.md` Spec 轴独立核对（我这边已出本汇总；QA 清单出来后并入）。
4. **R0-9**：M0 出口验收与评审回填（含 M0 出口判据逐项签字）。
5. ~~旧仓打 `baseline-1.12.2` annotated tag~~：**已完成**（tag object `33560f2e1b46e96f44e3d331d085242e999a4634`，指向 `ff6d0453e04800c3ba73828532af242c2541c66e`，2026-12-21 05:35 UTC）。

## 5. 本地读数（Lead 复核，2026-12-21 13:2x 北京时间）

| 命令 | EXIT | 读数 |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | 通过 |
| `cargo clippy --workspace --all-targets -- -D warnings`（镜像 `--config` + 独立 target） | 0 | 0 warning |
| `cargo test --workspace`（同上） | 0 | 155 passed / 0 failed（feiye-app 2、fye-export 5、fye-host 23、fye-ipc 38、fye-md-core 87） |
| `node scripts/check-tickets.mjs` | 0 | files=46（pending 41 / in-progress 0 / ready-for-human 0 / done 5） |
| `node --test scripts/check-tickets.test.mjs` | 0 | 10 pass |
| `pnpm check` | 0 | tickets/scripts（根 package.json 未含前端 check；前端 `pnpm install/tsc/vitest/build` 未跑——缺 host/markdown-core/export 与 lock，已知阻塞） |

> 补充：`docs/parity/m0-exit-check.md`（QA 独立复核，`493ea29`）与本表结论一致：M0 本地出口 1–7 可核、第 8 项 GitHub 阻塞。

## 6. M1 本地先行进展（2026-12-21 13:45–13:57 北京；GitHub 待锋哥期间）

| 项 | 结果 | 证据 |
|---|---|---|
| R1-9 临时 TS 核心基线迁入 | ✅ `4e9e7c4`（Frontend）：`packages/host` 49 + `markdown-core` 38 + `export` 23，sha256 与旧仓一致；标注「M1 临时，R2/M4 替换后删除」 | `apps/desktop/README.md` §8；`docs/adr/README.md` §3.6（`69aa6b2`） |
| R1-1b 根配置接临时基线 | ✅ `69b5ed4`（Rust Host）：workspace/tsconfig paths/package.json 脚本/vite.config.ts/pnpm-lock.yaml；CI frontend job 接真实 install+check+build | `pnpm-lock.yaml`、`apps/desktop/vite.config.ts`、`.github/workflows/ci.yml` |
| 前端实测（Pod） | `pnpm install` EXIT=0（11m9s，335 包；`--store-dir ../.pnpm-store`）；`pnpm install --frozen-lockfile` EXIT=0；`pnpm exec tsc --noEmit` EXIT=0；`pnpm build:web` EXIT=0（43.7s，dist 18 MB / 470 assets，含 outline worker chunk，index.html 相对路径）；`pnpm check` EXIT=0（tickets 46 + scripts 10 + tsc） | 2026-12-21 Lead 复核 |
| 未验证 | lint/vitest/boundaries 未接线（`check:web` 目前只 typecheck）；浏览器预览腿（`__MD_STUDIO_PREVIEW__=true`）未落；Tauri 真壳/真机/CI 首跑未验 | — |
