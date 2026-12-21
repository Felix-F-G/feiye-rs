# M0 出口自检（R0-6，QA / Spec 轴核对）

| 项 | 值 |
|---|---|
| 版本 | v1.0（2026-12-21，QA） |
| 范围 | `docs/spec/M0-scope.md` §2 出口判据 1–7 / §4 出口清单 1–8；R 票池核对；未验证项 |
| 方式 | 只读核对 + 复跑门禁（不改产品码、不改旧仓；`cargo` 用 USTC sparse 镜像 `--config`，未改仓库配置） |
| 口径 | 每项列「证据文件 / 命令 / EXIT / 读数 / 结论（满足 / 部分 / 阻塞 / 未验证）」；不代填、不推测 |
| 对账 | Lead 已出 `docs/status/m0-exit.md`（`0c659f2`，状态「部分完成」；R0-1..R0-5 已关 `done`；R0-6..R0-9 待）；Lead 独立复核读数（fmt/clippy/test EXIT=0；155 passed；tickets 46；10 pass）；本文件是 QA 自己的复跑 + 逐项证据核对，与 Lead 汇总对账见 §5.1 |
| 结论 | **M0 本地出口 1–7 项可核**（骨架/基线/ADR/契约/票池/CI 文件/工具链/crates 解析；1/2/5/6 带保留、7 未首跑）；**第 8 项（GitHub 新仓/权限/CI 首跑）阻塞**；**设计评审「12 项默认值落档」缺单表证据**、**Tauri 真壳/出包/前端 check 未验证** → Lead 已在 `docs/status/m0-exit.md` 记为「部分完成」，本文件供其并入/复核 |

## 0. 结论摘要

| # | 出口判据（M0-scope §2） | QA 判定 | 一句理由 |
|---|---|---|---|
| 1 | 设计评审通过（「全部同意」+ 12 项默认值落档） | **部分 / 缺单表** | M0-scope、AGENTS、票池均记「锋哥 2026-12-21 全部同意」；`总体设计.md` §12 有 12 项「推荐默认」表；Lead `m0-exit.md` §1 第 1 项记「12 项拍板按推荐默认值落档（§12）」；但 §12 仍标「待锋哥拍板」、设计稿头表仍「待锋哥评审」，新仓内无「已同意 12 项」逐条表（grep 只在 M0-scope/AGENTS/票池/m0-exit 出现）→ 建议 Lead 在 `m0-exit.md` 或 `docs/status/` 补单表/注明状态；属文档可补项，不改变评审通过记录 |
| 2 | 基线冻结 | **满足（tag 除外）** | `docs/baseline/1.12.2-baseline.md`（v1.1）+ `docs/parity/`（19 parity + keymap + 矩阵）+ `tests/manual/1.12.2-acceptance.md`；38 源文件 `cmp` 一致；**旧仓 `baseline-1.12.2` tag 未打**（`m0-github.md` 记现有 token 可做 → Lead 待执行；不是权限阻塞） |
| 3 | ADR 继承 + crate 边界 | **满足** | `docs/adr/README.md`：27 篇逐篇判定（继承 20 / 改写 6 / 作废 1）；现仓 3 篇新 ADR（draft）；`docs/architecture/crate-boundaries.md`（12 目标 crate，M0 落 5）；`ipc-contract.md`（52 command + 18 event） |
| 4 | 新仓骨架可编译 | **满足（Pod 面）** | `cargo fmt` / `clippy` / `test` EXIT=0，**155 passed**（feiye-app 2 / export 5 / host 23 / ipc 38 / md-core 87）；**Tauri 真壳编译/运行未验证**（Linux 只编占位分支；待 Win/mac runner，R1-10） |
| 5 | 工具链验证 | **满足（tauri 全量 fetch/GUI 除外）** | rustc/cargo 1.100.1、rustfmt 1.11.0、clippy 0.1.100 已装；serde/serde_json/thiserror + pulldown-cmark/regex/notify/ureq 可达；ureq 无 TLS 版、reqwest/tauri/tauri-build **只到 metadata 解析成功**（全量 fetch/GUI 编译未完成，已如实标注） |
| 6 | R 票池 | **满足（关票已启动）** | 46 张 R 票（R0 9 / R1 10 / R2 6 / R3 10 / R4 5 / R5 3 / R6 3）；`check-tickets` EXIT=0；P0 43 条全部有 R 票（本文件 §3）；**R0-1..R0-5 已关 done（`0c659f2`）；R0-6..R0-9 pending**；done 5 / pending 41 / in-progress 0 |
| 7 | CI 骨架（§4 出口 7） | **满足（未首跑）** | `.github/workflows/ci.yml` 落盘：`rust-checks` / `docs-checks` / `frontend-checks`（无 lock 时占位）/ `package-windows` / `package-macos`（仅 tag/手动、占位不冒充）；本地 `pnpm check` EXIT=0（仅 tickets/scripts）；**无 remote、未推送、未首跑**，无 run id/读数 |
| 8 | GitHub 新仓/权限（§2 判据 7 = §4 出口 8） | **阻塞** | 新仓 `Felix-F-G/feiye-rs` 未创建（`POST /user/repos` 403）；无 remote、无 push、**无 CI 首跑读数**；`baseline-1.12.2` tag 未打；token 缺 Issues/PRs → 需锋哥操作（`docs/status/m0-github.md`） |

> 总判定（QA 视角）：**M0 出口 1–7 项在本地仓库可核（1/2/5/6 带文档或票面保留；7 已落盘未首跑）；第 8 项（GitHub）阻塞**。§2 判据 7（GitHub）与 §4 出口 8 同；§4 出口 7（CI 骨架）本地可核。Lead 已出 `docs/status/m0-exit.md`（`0c659f2`，状态「部分完成」；1–7 ✅、8 阻塞），与 QA 结论一致；R0-1..R0-5 已关 done（`0c659f2`），R0-6..R0-9 待。M1 可开工（R1-1 的 Blocked by 含 R0-7，需 Lead 裁定是否先放行本地工作）。

## 1. 逐项证据核对

### 1.1 设计评审通过（出口 1）

| 核验点 | 证据 | 结论 |
|---|---|---|
| 评审结论记录 | `docs/spec/M0-scope.md`（状态「进行中（锋哥 2026-12-21『全部同意』）」；§2.1「锋哥 2026-12-21『全部同意』；12 项拍板全部按推荐默认值落档」）；`AGENTS.md` 页首；`docs/tickets/README.md`「立票：2026-12-21（M0 开工，设计评审已通过，锋哥『全部同意』）」；`docs/status/m0-exit.md` §1 第 1 项「锋哥 2026-12-21『全部同意』；12 项拍板按推荐默认值落档（§12）」 | 有记录（转述）；可作为评审通过的记录证据 |
| 「12 项默认值落档」 | `HEHY/rust-refactor/总体设计.md` §12 有 12 项「推荐默认」表；M0-scope 与 Lead `docs/status/m0-exit.md` §1 第 1 项记「全部同意、按推荐默认值落档」；但 §12 仍标「待锋哥拍板事项」、设计稿头表仍「v1.0（评审稿）/ 状态：待锋哥评审」；新仓内**没有**「已拍板 12 项」逐条落档表（grep `全部同意\|12 项\|推荐默认\|拍板` 只在 M0-scope/AGENTS/票池/m0-exit） | **部分**：12 项默认值有出处（§12），「已同意/已落档」只有转述；建议 Lead 在 `m0-exit.md` 或 `docs/status/` 补「12 项 × 推荐默认 × 已同意」表，并注明设计稿状态未同步（旧仓只读，不能改）；属文档可补项，不改变评审通过记录 |
| 12 项在新仓的落点（QA 逐项核对） | 见下表 12 行：每项在 `AGENTS.md` / `README.md` / `M0-scope.md` / 票池 / `docs/status/` 均有落点；**无单表** | 逐项有落点；单表待 R0-9 补 |

**12 项拍板默认值 → 新仓落点（QA 逐项核对）**

| # | 事项 | 推荐默认（§12） | 新仓落点（可核） | 核对 |
|---|---|---|---|---|
| 1 | 仓库形态 | B 新仓 `feiye-rs` | 本地仓 `feiye-rs`、分支 `rewrite`；`docs/status/m0-github.md` §1 | 已落（远端待建） |
| 2 | 技术路线与前端 | A（Tauri 2 + 保留 React/TS/CM6） | `AGENTS.md` §技术栈；`README.md` §一句话；`docs/adr/0001-tauri-shell.md`；`apps/desktop/src-tauri`；`packages/editor-core` | 已落 |
| 3 | 团队形态 | B 新 Pod 团队（最小 6、满编 10） | `docs/tickets/README.md`（Owner 角色）；`AGENTS.md` §写区；`docs/status/m0-toolchain.md`（执行：Lead/小呼） | 已落（无单独团队文档） |
| 4 | 工单真相源 | 本地为主，Issues 只镜像 | `docs/tickets/README.md`；`docs/status/m0-github.md` §3 | 已落 |
| 5 | CI 平台 | GitHub Actions（分钟数可接受时） | `.github/workflows/ci.yml`；`docs/status/m0-github.md` §5 | 已落（未首跑） |
| 6 | 分支/PR | 里程碑 PR + `rewrite` 直提 | 当前分支 `rewrite`；`AGENTS.md` §硬规则/票；`docs/status/m0-github.md` §4.3 | 已落 |
| 7 | 签名/公证/自动更新 | 2.0 不做签名与自动更新；M5 再定签名，2.1 再谈更新 | `AGENTS.md` §硬规则「签名、公证、自动更新 2.0 out of scope」；`README.md` §目标 | 已落 |
| 8 | 性能/包体目标 | P0 线继承；包体 ≤50MB（首选 ≤30MB） | `AGENTS.md` §技术栈；`README.md` §目标；`docs/baseline/1.12.2-baseline.md` §4.2 | 已落（目标未实测） |
| 9 | mac 范围 | arm64 不签名、不公证 | `AGENTS.md` §技术栈/硬规则；`docs/adr/README.md`（旧 ADR-0027 改写）；`apps/desktop/src-tauri/README.md` §3 | 已落 |
| 10 | 发版节奏 | M2 alpha、M3 beta、M5 rc、M6 2.0.0；旧仓 1.12.x 只修 P0 | 票池 `R3-10`（beta.1）、`R5-2`（2.0.0）、`R6-1`；`docs/tickets/README.md` M5/M6 行 | 已落（新仓 2.0 release notes 未建，M2 起） |
| 11 | 双远端 | GitHub 主，Gitee 可选镜像 | `docs/status/m0-github.md` §4.5（Gitee 镜像默认不建） | 已落 |
| 12 | Token | 补 fine-grained PAT | `docs/status/m0-github.md` §3（权限表 + 安全提醒） | 已落（待锋哥补） |

**未验证/阻塞**：无外部评审记录可查（Pod 无对话留存）；以 Lead 记录为准，QA 只标注证据缺口。

### 1.2 基线冻结（出口 2）

| 核验点 | 证据 | 命令 / 读数 | 结论 |
|---|---|---|---|
| 基线底账 | `docs/baseline/1.12.2-baseline.md`（v1.1）：HEAD `ff6d0453`、版本 1.12.2、包身份（1.12.0 可核 + 1.12.2 未记录）、矩阵计数、性能（v2 三跑）、验收清单、待复核 | 文件存在；`package.json` version=1.12.2（旧仓快照） | 满足 |
| parity / manual / 夹具 / guides / keymap | `docs/parity/`（19 parity + `typora-keymap-parity.md` + 矩阵/README）、`tests/manual/1.12.2-acceptance.md`、`tests/fixtures/**`（11）、`docs/guides/**`（6）、`docs/baseline/source/guides/`（6 快照） | 38 源文件 `cmp -s` 全部 0 diff（R0-1 复跑，`a4cb364`） | 满足 |
| 验收矩阵 | `docs/parity/m0-acceptance-matrix.md`（v1.1）：142 功能 / 43 语法 / 122 e2e / 361 单测 / 121 manual → U1–U19 → R0–R6；表行数复核 142/43/122 | 本文件 §2 复核 | 满足 |
| 旧仓 tag | `baseline-1.12.2` **未打**（旧仓快照无 `.git` 无法核 tag；本地新仓 `git tag -l` 空；`m0-github.md` §4.2 列为待办，并记「需旧仓 Contents 写权限，现有 token 可做」） | — | **未完成（Lead 待执行；不是权限阻塞）** |
| 未验证 | 旧仓 1.12.2 包身份四数「未记录」（验收附录 A 全为「出包时回填」；release-notes 只到 1.12.0）；1.12.2 真机 3 格待回填；359 vs 361 差 2 待复核 | 见基线 §2/§8、矩阵 §9.1/§9.3 | 已登记 |

### 1.3 ADR 继承 + crate 边界（出口 3）

| 核验点 | 证据 | 读数 | 结论 |
|---|---|---|---|
| 27 篇逐篇判定 | `docs/adr/README.md` §2（27 行）；§5 计数 | 逐行解析：继承 20 / 改写 6 / 作废 1（0015，标「待验证」）；含 4 篇「继承 + 一处改写面」已在 §3 写明 | 满足 |
| 新仓 ADR | `docs/adr/0001-tauri-shell.md`、`0002-ipc-contract.md`、`0003-sync-helpers-boundary.md` | 3 篇均为 **draft**（Accepted 待 R0-9 / R2-1 前评审） | 已落，状态 draft |
| crate 边界图 | `docs/architecture/crate-boundaries.md`：12 目标 crate、M0 落 5（`feiye-app`/`fye-md-core`/`fye-export`/`fye-host`/`fye-ipc`）、依赖方向、旧包→新落点、TS 保留包边界、§5.8 同步 helper 定案 A、§7 待验证 | 根 `Cargo.toml` members 与文档一致（5 个） | 满足 |
| IPC 契约 | `docs/architecture/ipc-contract.md` §2/§3：52 command + 18 event；`crates/ipc/src/{commands,events}.rs` | 实测常量数：command **52**、event **18**（与契约一致）；`crates/ipc` 38 测试含 `COMMANDS.len()==52`/`EVENTS.len()==18`/`ONE_WAY.len()==12` | 满足 |
| 未验证 | 同步 IPC 2 条（`host_settings_snapshot`、`host_clipboard_read_text`）只留名字/类型，M0 不写同步实现（ipc-contract §5，R1-9 待验证）；4 条同步启动读同上；`ts-rs` 代码生成、`fye-ipc` 对拍机检未做 | `ipc-contract.md` §5/§10、`crate-boundaries.md` §7 | 已登记 |

### 1.4 新仓骨架可编译（出口 4）

| 核验点 | 证据 | 命令 / EXIT / 读数（QA 2026-12-21 复跑） | 结论 |
|---|---|---|---|
| workspace | 根 `Cargo.toml`：members = `apps/desktop/src-tauri` + `crates/{md-core,export,host,ipc}`；version `2.0.0-alpha.0`；edition 2024；rust-version 1.85 | `cargo metadata --offline --no-deps` EXIT=0（5 个 package） | 满足 |
| fmt | — | `source scripts/rust-env.sh && cargo fmt --all -- --check` → **EXIT=0**（无 diff） | 满足 |
| clippy | — | `cargo clippy --config source.crates-io.replace-with="ustc" --config source.ustc.registry="sparse+https://mirrors.ustc.edu.cn/crates.io-index/" --workspace --all-targets -- -D warnings` → **EXIT=0**（无 warning） | 满足 |
| test | — | 同上镜像 `cargo test --workspace` → **EXIT=0**；**155 passed / 0 failed**：feiye-app 2、fye-export 5、fye-host 23、fye-ipc 38、fye-md-core 87；doc-test 0 | 满足 |
| 0 收集闸门 | 155 > 0；5 个 crate 均有真实测试（按 `#[test]` 静态数：2/5/23/38/87） | 与读数一致 | 满足 |
| Tauri 壳骨架 | `apps/desktop/src-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/default.json,src/{main,lib}.rs,icons/*}`；`productName: 扉页`、`identifier: com.hehymd.app`、`version: 2.0.0-alpha.0` | `tauri`/`tauri-build` 仅 `cfg(any(windows, macos))` 启用（Lead 同意）；Linux 只编占位分支；`Cargo.lock` 425 包（tauri 2.11.6 / tauri-build 2.6.3） | 已落 |
| **未验证** | 真壳编译/运行：`cargo check -p feiye-app` on Windows/macOS **未跑**（Pod 无 webkit2gtk/GTK/无 Win/mac 主机）；`cargo fetch` 全量未完成 | CI `package-windows/package-macos` 非门禁探针待首跑（R1-10） | **未验证** |
| `.gitignore` | 排除 `target/`、`node_modules/` 等（`git status` 无 target 噪声） | — | 满足 |

> 备注：Pod 内直连 `index.crates.io` 的 `cargo clippy` 会卡在 `Updating crates.io index`（无输出）；加 USTC 镜像 `--config` 后 7.81s 完成。属环境网络，不是代码问题。

### 1.5 工具链与 crates 可达（出口 5）

| 核验点 | 证据 | 读数 | 结论 |
|---|---|---|---|
| 工具链版本 | `docs/status/m0-toolchain.md` §1；QA 复跑 | rustup 1.29.4、rustc 1.100.1 (20ddd0171)、cargo 1.100.1、rustfmt 1.11.0-stable、clippy 0.1.100；装在 `FeiYe/.cargo\|.rustup` | 满足 |
| workspace 依赖 | `Cargo.toml` [workspace.dependencies]：serde 1 / serde_json 1 / thiserror 2 | 已拉取并参与编译（155 测试） | 满足 |
| 候选 crates 实测 | `crates/md-core/README.md` §6.2：pulldown-cmark 0.13.6 直连 fetch 成功；regex 1.13.2 成功；notify 9.0.1 成功（586.7s）；ureq 3.6.0 成功但 **默认 features 无 TLS 版**（HTTPS 未验证）；reqwest 0.12.28/0.13.5、tauri 2.11.6/2.13.1、tauri-build 2.6.3/2.8.1 **仅镜像 metadata 解析成功**（全量 fetch 未完成） | 根 `Cargo.lock` 425 包，tauri 2.11.6 / tauri-build 2.6.3（工作区锁定版本） | **部分**：可达性有证据；全量 fetch 与 GUI 编译未完成 |
| 环境限制 | `m0-toolchain.md` §4：无 pkg-config/webkit/GTK、无 root、无 DISPLAY；`crates/host/README.md` §4 记 R0-4 用 USTC 镜像 + `--offline` 跑门禁；QA 复跑：纯 `--offline` 报 `no matching package named web-sys`（与 `crates/md-core/README.md` §6.4 一致），带 USTC 镜像 config（不带 `--offline`）成功 | 与 QA 复跑一致 | 满足 |
| **文档时效** | `docs/status/m0-toolchain.md` 仍写「5 个占位 crate 测试 0 个（真实测试由 R0-3 补）」「候选 crates 待测」——**R0-3/R0-4 已落 155 测试、候选 crates 已有实测** | 属 Lead 写区（docs/status/**），QA 不改；建议 Lead 在 m0-exit 中更新或注明以 `crates/*/README.md` 为准 | 需 Lead 处理 |

### 1.6 R 票池核对（出口 6）

| 核验点 | 证据 | 命令 / 读数 | 结论 |
|---|---|---|---|
| 票数 | `docs/tickets/`：R 票 46 张 + README；R0 9 / R1 10 / R2 6 / R3 10 / R4 5 / R5 3 / R6 3 | `node scripts/check-tickets.mjs` → **EXIT=0**；`TICKETS_OK files=46 debt_tickets=0`；pending 41 / in-progress 5 / ready-for-human 0 / done 0 | 满足 |
| 票头格式 | 每票有 Status / Blocked by / 写区 / Owner / 里程碑 | `check-tickets` 通过 | 满足 |
| 回归样例 | `scripts/check-tickets.test.mjs` | `node --test scripts/check-tickets.test.mjs` → **EXIT=0**，10 pass / 0 fail | 满足 |
| M0–M6 覆盖 | 46 票 = R0 9（R0-1..R0-9）+ R1 10 + R2 6 + R3 10 + R4 5 + R5 3 + R6 3；与 `docs/tickets/README.md` 总表 R0 9 行 + R1–R6 汇总行一致 | 票文件 `ls docs/tickets/R*.md \| wc -l` = 46 | 满足 |
| **P0 条条有票** | 本文件 §3：142 条 parity 中 P0 43 条，R 列**全部非空**（R3-3 15、R3-2 9、R3-6 5、R3-7/R4-1 3、R3-6/R4-2 2、R3-4 2、R3-5 2、R3-7 2、R1-2/R4-1 1、R3-7/R1-4 1、R6-1/R2-6 1；无 `—`、无 `R6-2`）；矩阵引用的 R 票号全部存在于票池 | 本文件 §3 | 满足（映射底账 = `m0-acceptance-matrix.md`） |
| P0 验收方式分布 | P0 43：机读 36 / 机读+真机 6 / 真机 1（纯真机 1 条＝I4 关闭未保存提示/退出前落盘，见矩阵 §2 的 I4 行） | 矩阵 §2 | 机读为主、真机为辅，符合口径 |
| **状态账** | 票面 Status：R0-1..R0-5 **done**（`0c659f2` 已关；各票验收框已勾 `- [x]`）、R0-6..R0-9 **pending**、M1–M6 全 pending；done 5 / pending 41 / in-progress 0；done 票无裸未勾框（`check-tickets` `debt_tickets=0`；`done` 票的未勾框检查见 `scripts/check-tickets.mjs`） | `check-tickets` 输出 + 逐票 `- [x]` 核对 | **关票已启动**；R0-6 本票待 Lead 关票；R0-7..R0-9 待；QA 不代勾 |
| 备注 | R0-1..R0-5 票尾已记提交 hash 与证据（`0c659f2` 关票时补齐）：R0-1 `ab5700a`/`a4cb364`、R0-2 `8b0bf22`/`8ce18e2`/`5725603`/`ba88638`/`80e062a`、R0-3 `aec90c6`/`002291d`、R0-4 `bf46aec`、R0-5 `8ebafc7`；R0-6 票面 pending（QA 已领取 task-6；票面更新归 Lead） | — | 满足 |

### 1.7 CI 骨架（§4 出口 7）与 GitHub 阻塞（§4 出口 8 = §2 判据 7）

| 核验点 | 证据 | 结论 |
|---|---|---|
| CI 文件 | `.github/workflows/ci.yml`（180 行）：`rust-checks`（ubuntu：fmt/clippy/test + cargo cache）、`docs-checks`（node 24：check-tickets + test）、`frontend-checks`（无 `pnpm-lock.yaml` 时打印 `FRONTEND_CHECK_PENDING` 并只跑 `pnpm check`）、`package-windows`/`package-macos`（仅 `v*` tag 或 `workflow_dispatch`；非门禁 `cargo check -p feiye-app` 探针 + 占位，不冒充出包） | 文件落盘；结构符合「Linux 快检常跑、Win/mac 只在里程碑/tag」 |
| 本地等价 | `pnpm check` = `pnpm check:tickets && pnpm test:scripts` → **EXIT=0**（tickets 46 + 10 pass）；根 `package.json` **无前端 check**（无 lint/typecheck/test/boundaries 脚本；根 devDependencies 仅 typescript；`pnpm-lock.yaml` **未生成**） | **部分**：前端门禁未接线（R0-5 README §5 已记为已知阻塞：缺 `@md-studio/host\|markdown-core\|export` 包，`pnpm install` 不可跑） |
| GitHub | 无 remote、无 tag、无 push；`POST /user/repos` 403；CI **未首跑**（无 run id/读数）；`baseline-1.12.2` tag 未打；token 缺 Issues/PRs | **阻塞**（R0-7，待锋哥操作） |

## 2. 未验证项 / 阻塞项汇总（不代填，不推测）

| # | 项 | 状态 | 归属 / 下一步 |
|---|---|---|---|
| 1 | GitHub 新仓 `Felix-F-G/feiye-rs` 创建 | **阻塞**：`POST /user/repos` 403（token 只有 Contents 读写） | 锋哥操作（方案 A/B 见 `docs/status/m0-github.md`）或补 admin token；随后 push `rewrite`、首跑 CI 落读数（R0-7） |
| 2 | 旧仓 `baseline-1.12.2` tag | **未完成**：旧仓 tag 待打（`m0-github.md` §4.2 列为待办，记「需旧仓 Contents 写权限，现有 token 可做」） | Lead 执行并记 tag object hash；不是权限阻塞 |
| 3 | token 缺 Issues / Pull requests 权限（403） | **阻塞**（不影响 M0 本地；影响后续 PR/review 流程） | 建议补 fine-grained PAT（Contents/Issues/Pulls/Actions） |
| 4 | Tauri 真壳编译/运行（Windows/macOS） | **未验证**：Pod 无 webkit2gtk/GTK/无 Win/mac 主机；Linux 只编占位分支 | CI `package-windows/package-macos` 非门禁探针首跑后回填 R1-10；M1 探针 |
| 5 | 出包链（NSIS/WiX、mac zip/dmg）+ 安装/升级/卸载 | **未验证**：M0 明确不做；CI 为占位（不冒充） | R1-7 / R4-3 / R4-4（M1/M4） |
| 6 | `tauri`/`tauri-build`/`reqwest` 全量 `cargo fetch` | **未完成**：Pod 带宽 25–50 KB/s；仅 `cargo metadata` 解析成功 + `Cargo.lock` 425 包 | 由 Win/mac runner 首次编译时拉取；R1-10 回填 |
| 7 | `ureq` 带 TLS 特性（远程图 HTTPS） | **未验证**：默认 features 卡慢网；无 TLS 版已 fetch 成功 | R2-4 前补测（md-core README §6.2） |
| 8 | 同步 IPC 2 条 + 同步启动读（`settings.snapshot`、`clipboard.readTextSync`、`platform`、`mica`） | **未验证**：M0 只留 command 名/类型，不写同步实现 | R1-9 探针定案后回填 `ipc-contract.md` §5 与 ADR-0002 |
| 9 | 前端 `pnpm install` / `tsc --noEmit` / `vitest` / `vite build` | **阻塞**：`@md-studio/host\|markdown-core\|export` 未迁、根 `pnpm-lock.yaml` 未生成（根 package.json 未含前端 check） | R0-5 README §5 / R1-9；前端门禁在 R1-9 接线后启用 |
| 10 | e2e 122 spec 等价覆盖 / 单测 361 / e2e 514 收集数 | **未验证**：本仓尚无 `tests/e2e/` 资产（R3-9 重建）；本 Pod 未跑 `--list` | R3-9 逐条复核 + 收集数闸门；`pnpm e2e --list` 当场机读 |
| 11 | 旧仓 1.12.2 包身份四数 | **未记录**：旧仓快照内为空（`release/` 不进库；release-notes 只到 1.12.0） | 待锋哥/旧仓出包记录补；不编造（R0-1 已登记） |
| 12 | 旧仓 1.12.2 真机 3 格 | **待回填**：`tests/manual/1.12.2-acceptance.md` 结果列全空 | 锋哥真机回填；不代填（R0-1/基线 §5） |
| 13 | 功能现状推算 100/8/30/4 与 101/7/30/4 | **推算 / 待复核**（Lead 已拍板并列） | M1 起逐条复核后定稿 |
| 14 | 359 vs 361 单测文件差 2 | **待复核**（候选 `tests/artifact` 2 文件） | R0-6 后/CI 首跑时用 `vitest list` 机读 |
| 15 | `docs/status/m0-toolchain.md` 读数过期（「0 测试」「候选 crates 待测」） | **文档时效**（Lead 写区） | Lead 在 `m0-exit.md` 更新或注明以 `crates/*/README.md` 为准 |
| 16 | 2.0 性能/包体/内存目标（RSS<250MB、包体 ≤50MB、P0 门） | **未验证**：M0 无实测 | R6-1 / R2-6 真机 P0 门 |
| 17 | 设计评审「12 项默认值落档」 | **部分**：§12 有 12 项推荐默认；缺「已同意」逐条单表（见 §1.1） | Lead 在 `docs/status/m0-exit.md` 或 `docs/status/` 补单表/注明状态 |
| 18 | ADR-0001/0002/0003 仅 draft | **待评审**（R0-9 / R2-1 前） | R0-9 评审 |

## 3. R 票池逐项核对（P0 条条有票）

**底账**：`docs/parity/m0-acceptance-matrix.md` §2 的 142 行（逐行解析），P0 43 行。**复核命令/方法**：解析矩阵 §2 表 → 筛 `tier=P0` → 取 `R 票` 列 → 与 `docs/tickets/R*.md` 的 ID 集合比对。

| 核验点 | 读数 | 结论 |
|---|---|---|
| parity 行数 | 142（逐行） | 与基线一致 |
| P0 行数 | 43 | 与 `typora-parity.md` 一致 |
| P0 的 R 列空/`—`/`R6-2` 的行 | **0** | P0 无未映射项 |
| P0 映射到的 R 票 | R1-2、R1-4、R2-1、R2-2、R2-3、R2-6、R3-1、R3-2、R3-3、R3-4、R3-5、R3-6、R3-7、R4-1、R4-2、R6-1（16 个不同票号） | 全部存在于票池；票池 46 张无缺失 |
| P0 验收方式 | 机读 36 / 机读+真机 6 / 真机 1 | 与矩阵 §8 口径一致 |
| 矩阵引用的全部 R 票 | 20 个不同票号（含 P1/P2 的 R1-5、R3-8、R4-3、R6-2 等），全部在票池 | 满足 |
| 票面状态 | pending 41 / in-progress 5（R0-1..R0-5）/ done 0 | 待 Lead 关票令；QA 不代勾 |

**U1–U19 → R 票**（`docs/tickets/README.md` 映射表与矩阵 §7 一致）：U1/U2→R3-1、R3-8；U3→R1-2、R4-1；U4→R4-1；U5→R3-2；U6→R3-3；U7/U8→R3-4；U9→R3-5；U10→R3-6、R4-2；U11–U14→R3-6；U15→R3-7；U16→R3-7、R1-4；U17→R3-7、R4-1；U18→R3-5；U19→R3-8、R1-5、R4-3。

**R0-8 六个探针**：R1-3（菜单/快捷键）、R1-4（PDF/打印）、R1-5（mac open-file/文件关联）、R1-6（中文 IME/高 DPI）、R1-7（出包链）、R1-8（数据/设置升级兼容）——**6 票已立（pending，Blocked by R1-1）**，结论回填待 M1 探针执行（R0-8 本身 pending；三格验收均未勾）。

## 4. 命令与读数（QA 2026-12-21 复跑）

| # | 命令 | EXIT | 读数 | 备注 |
|---|---|---|---:|---|
| 1 | `source scripts/rust-env.sh && cargo fmt --all -- --check` | **0** | 无 diff | 直连可用 |
| 2 | `source scripts/rust-env.sh && cargo clippy --config source.crates-io.replace-with="ustc" --config source.ustc.registry="sparse+https://mirrors.ustc.edu.cn/crates.io-index/" --workspace --all-targets -- -D warnings` | **0** | 无 warning；7.81s | 需镜像（直连卡 index） |
| 3 | 同上镜像 `cargo test --workspace` | **0** | **155 passed / 0 failed**：feiye-app 2、fye-export 5、fye-host 23、fye-ipc 38、fye-md-core 87；doc-test 0 | 与 Lead 独立读数逐项一致 |
| 4 | `cargo metadata --offline --no-deps --format-version 1` | **0** | 5 packages（feiye-app/fye-export/fye-host/fye-ipc/fye-md-core） | — |
| 5 | 纯 `--offline` clippy/test（无镜像） | **101** | `no matching package named web-sys`（crates.io 索引缓存缺包） | 环境限制，非代码问题；带镜像 config 即正 |
| 6 | `node scripts/check-tickets.mjs` | **0** | `TICKETS_OK files=46 debt_tickets=0`；pending 41 / in-progress 5 / ready-for-human 0 / done 0 | 与 Lead 读数一致 |
| 7 | `node --test scripts/check-tickets.test.mjs` | **0** | 10 pass / 0 fail | — |
| 8 | `pnpm check` | **0** | 只跑 `check:tickets` + `test:scripts`（根 package.json 无前端 check） | 前端门禁未接线（已知阻塞） |
| 9 | 静态复核：command/event 常量 | — | commands.rs 52 / events.rs 18 | 与 ipc-contract 一致 |
| 10 | 静态复核：`#[test]` 数 | — | 2/5/23/38/87 = 155 | 与 test 读数一致 |
| 11 | 静态复核：前端 4 棵树 sha256 汇总 | — | editor-core 150（`e6142a84…`）、widgets 31（`92f0c214…`）、themes 26（`fa1871b2…`）、shared 17（`b24175ce…`）与旧仓快照逐棵相等 | R0-5 复制可核 |
| 12 | 静态复核：renderer 平移 diff | — | 210 个共同文件；72 文件 / 88 行不同，**全为 import 路径**（`../../shared/*`→`./shared/*`、`resources` 1 条），0 非 import 差异；新增 18 件（shared 17 + `tauri-file-service.ts`） | 行为未改 |
| 13 | `git status`（复跑后） | — | 干净（无未提交改动） | 门禁未污染树 |

## 5. GitHub 阻塞项（出口 8 详列）

| 项 | 事实 | 需要谁 / 下一步 |
|---|---|---|
| 新仓创建 | `POST /user/repos` → 403 `Resource not accessible by personal access token`（token 只有 Contents 读写）；本地仓库已初始化（`rewrite`），**无 remote、无 push** | 锋哥：GitHub 网页建私有仓 `feiye-rs`（空仓）并告知地址，或给 PAT 加 Administration（建完收回）；或补 admin token |
| 旧仓 tag | `baseline-1.12.2` 未打；`m0-github.md` §4.2 记「需旧仓 Contents 写权限，现有 token 可做」；`m0-exit.md` §4.5 写「待权限」→ **两处口径不一致** | Lead 执行 annotated tag 并记 tag object hash，统一口径为「待执行（现有 token 可做）」；不是权限阻塞 |
| 文档时效 | `docs/status/m0-github.md` §1「首提交 …（待查 hash）」→ 首提交 `92fd41f`；`docs/status/m0-toolchain.md` 仍写「0 测试 / 候选待测」（`m0-exit.md` 已引用 md-core README §6） | Lead 更新 `docs/status/`（归 Lead 写区）；以 `crates/*/README.md` 与 `docs/baseline/` 为准 |
| 票面状态 | R0-1..R0-5 已关 done（`0c659f2`，Notes 已补 hash/证据、验收框已勾、无裸框）；R0-6..R0-9 pending；done 5 / pending 41 / in-progress 0 | 已同步（Lead 关票）；R0-6 本票与 R0-7..R0-9 待 Lead 后续关票 |
| CI 首跑 | `.github/workflows/ci.yml` 已落盘但**未在 GitHub 跑过**（无 run id / 读数 / 失败原因） | 建仓 push 后首跑，读记录落 `docs/status/`（「推上去」≠「首跑通过」） |
| token 权限 | Issues/PRs 403；后续 PR/review 流程需要 | 补 fine-grained PAT：Contents / Issues / Pull requests / Actions / Metadata |
| 前端门禁占位 | `pnpm install --frozen-lockfile` 未做（根无 lock）；前端 check 占位 | R1-9 接线后启用；CI `frontend-checks` 已在无 lock 时打印 PENDING 并退出 0 |
| 远端/分支 | 无 remote；分支保护/required checks 未配 | 建仓后配（私有仓是否可用待核实） |

> 本文件不替 Lead 下「M0 正式出口结论」；R0-1..R0-5 已由 Lead 关票（`0c659f2`）；是否放行 R1-1（Blocked by 含 R0-7）由 Lead 在 `docs/status/m0-exit.md` 裁定。

### 5.1 与 Lead `docs/status/m0-exit.md`（`0c659f2`）对账

| # | Lead 汇总口径 | QA 复核 | 结论 |
|---|---|---|---|
| 1 | 出口 1–7 ✅、出口 8 ❌ 阻塞；状态「部分完成」 | 与 QA 一致（QA：1–7 可核带保留、8 阻塞） | 一致 |
| 2 | 出口 1 记「12 项拍板按推荐默认值落档（§12）」 | §12 仍是「待锋哥拍板」表、设计稿头表「待锋哥评审」；新仓无「已同意 12 项」单表 | **建议补**：在 `m0-exit.md` 注明「§12 推荐默认值经锋哥 2026-12-21 全部同意」或补单表；属文档可补项 |
| 3 | 出口 2 记「基线冻结 ✅」；§4.5 记旧仓 tag「待权限」 | 旧仓 tag 未打；`m0-github.md` §4.2 记「现有 token 可做」 | **口径不一致**：建议统一为「待执行（现有 token 可做）」；不是权限阻塞 |
| 4 | 出口 4 记「16 笔提交（`92fd41f` 起）」；前端基线迁入 | QA 独立复核：`git log` 16 笔（`0c659f2` 为第 16 笔）、`cargo` 155 passed、4 树 sha256 一致、renderer 72 文件/88 行仅 import | 一致（QA 用 `git log` 计数与 Lead 一致） |
| 5 | 出口 5 记「`cargo clippy ...` EXIT=0」未写镜像；crates 实测 | QA 复跑需 USTC 镜像 config（直连卡 index；纯 `--offline` 缺 web-sys）；crates 实测与 `md-core` README §6.2 一致 | 一致（补记镜像条件） |
| 6 | 出口 6 记「R0-1..R0-5 已关 done；R0-6..R0-9 待」 | `check-tickets`：done 5 / pending 41 / in-progress 0；R0-6 本票待关、R0-7..R0-9 待 | 一致 |
| 7 | 出口 7 记「文件落盘；首次 run 待推送后记录」 | `.github/workflows/ci.yml` 已落盘；无 remote/tag/push，未首跑 | 一致 |
| 8 | 出口 8 记「❌ 阻塞（待锋哥）」 | 与 QA 一致；`POST /user/repos` 403、无 remote/push/tag、token 缺 Issues/PRs | 一致 |
| 9 | §4.2 列「R0-8：6 个探针立项（R1-3..R1-8）」为下一步 | 六探针票 R1-3..R1-8 已在票池（pending，Blocked by R1-1）；R0-8 本身 pending | **建议核对**：R0-8「立项」是否已可由 R1-3..R1-8 承接并关票；R0-8 票面三格验收未勾 |
| 10 | §2 记「无产品代码提前开工」 | R0-5 按 Lead 授权迁入保留 TS 前端基线（437 件复制 + 3 件新增），未写新功能；与 M0-scope §3「不迁移 1.12.2 源码（只复制基线文档/夹具/清单）」字面有张力 | **口径说明**：建议 `m0-exit.md` 写明「保留 TS 前端基线迁入属既定技术路线，非产品功能新增」；不阻塞 |
| 11 | §3 文档条记 `docs/guides/` 6 件为 R0-1 复制件（后续 Designer/Docs-PM、Release 接管） | 与 QA 一致（`docs/guides/` 6 件 `cmp` 一致；`docs/baseline/source/guides/` 6 件只读快照） | 一致 |

## 6. R0-6 自身的边界（我不做的）

- 不改产品码（`crates/`、`apps/`、`packages/`、`themes/`、`scripts/`、根配置）；不改旧仓；不改 `docs/status/`、`docs/tickets/`（Lead 写区）——只写 `docs/parity/**` 本文件。
- 不替票面勾选验收框、不翻票状态；不代填真机格；不把未验证写成通过。
- 本文件是 Spec 轴核对清单；Standards 轴（Architect）结论另计（`docs/status/m0-exit.md` 或 Lead 汇总）。

## 7. 证据索引

| 主题 | 文件 |
|---|---|
| M0 出口判据 | `docs/spec/M0-scope.md` §2/§4 |
| 基线 | `docs/baseline/1.12.2-baseline.md`、`docs/baseline/README.md`、`docs/parity/` |
| 验收矩阵 | `docs/parity/m0-acceptance-matrix.md` |
| ADR 继承 / 边界 / IPC | `docs/adr/README.md`、`docs/adr/000{1,2,3}-*.md`、`docs/architecture/crate-boundaries.md`、`docs/architecture/ipc-contract.md` |
| crate 证据 | `crates/md-core/README.md`、`crates/export/README.md`、`crates/host/README.md`、`crates/ipc/README.md`、`apps/desktop/src-tauri/README.md`、`apps/desktop/README.md` |
| 工具链/GitHub | `docs/status/m0-toolchain.md`、`docs/status/m0-github.md`、`docs/status/m0-exit.md`（Lead 汇总，`0c659f2`） |
| 票池 | `docs/tickets/README.md`、`docs/tickets/R*.md`（46） |
| CI | `.github/workflows/ci.yml`、`package.json`、`scripts/check-tickets.mjs` |
| 旧仓（只读） | `HEHY/src/**`（`ff6d0453`）、`HEHY/analysis/*`、`HEHY/rust-refactor/总体设计.md` |

> 复核状态：QA 已完成 Spec 轴逐项核对；结论「本地出口 1–7 可核（1/2/5/6 带保留；7 已落盘未首跑）/ 8（GitHub）阻塞」与 Lead `docs/status/m0-exit.md`（`0c659f2`，「部分完成」）一致；R0-1..R0-5 已关 done；R0-6 本清单待 Lead 关票并入；R0-7..R0-9 待。
