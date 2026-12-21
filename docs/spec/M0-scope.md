# M0 范围与出口：设计评审 / 基线冻结

| 项 | 值 |
|---|---|
| 版本 | v1.0（2026-12-21 立） |
| 状态 | 进行中（锋哥 2026-12-21「全部同意」） |
| 唯一真相 | 本文；与旧仓 `docs/` 冲突时以旧仓 1.12.2 实物为准 |
| 设计稿 | `../HEHY/rust-refactor/总体设计.md` |

## 1. 目标（一句话）

冻结 1.12.2 行为基线、架构与范围，建好新仓骨架与写区，验证 Rust 工具链与 crates 可达，产出 R 票池，为 M1 开工扫清前置。

## 2. 必须做到（出口判据）

1. **设计评审通过**：锋哥 2026-12-21「全部同意」；12 项拍板全部按推荐默认值落档（见 `../HEHY/rust-refactor/总体设计.md` §12）。
2. **基线冻结**：旧仓 `master` @ `ff6d0453`、版本 `1.12.2`；`docs/baseline/1.12.2-baseline.md` 记齐版本/HEAD/包身份/矩阵计数/性能基线/验收清单；旧仓打 `baseline-1.12.2` tag（已完成：`33560f2e` → `ff6d0453`）。
3. **ADR 继承**：`docs/adr/` 落继承清单（27 篇 ADR 的沿用/改写/作废判定）与 crate 边界图。
4. **新仓骨架**：`feiye-rs` 本地仓库建立；Rust workspace + 5 个 crate 占位可编译；`AGENTS.md`、写区、票池、CI 骨架就位。
5. **工具链验证**：Rust 工具链装好（rustc/cargo/rustfmt/clippy）；`cargo fmt --check`、`cargo clippy -D warnings`、`cargo test --workspace` 全绿；crates 拉取实测（serde/serde_json/thiserror 已通；tauri 2 待验）。
6. **R 票池**：`docs/tickets/` 至少覆盖 M0–M6 全部工作项（R0 当前 + R1–R6 映射），P0 条条有票。
7. **GitHub**：新仓创建/权限/CI 待锋哥操作或补 token；本仓 CI 工作流文件先落盘。

## 3. 明确不做（M0 不做）

- 不写产品功能代码；**不迁移 1.12.2 的 Electron 产品源码**（只复制基线文档/夹具/清单）；保留 TS 前端基线（renderer/editor-core/widgets/themes/shared）属既定技术路线（ADR-0001/0006），不是新增产品功能；不做 Tauri 窗口、不做安装包。
- 不改旧仓 `HEHY` 任何文件；不在 GitHub 上建 Issue/PR/Release。
- 不做签名、公证、自动更新。

## 4. 出口清单

| # | 出口项 | 证据 |
|---|---|---|
| 1 | 设计评审通过 | 锋哥「全部同意」+ 12 项默认值落档 |
| 2 | 基线冻结 | `docs/baseline/1.12.2-baseline.md`、`docs/parity/`、`tests/manual/` |
| 3 | ADR 继承 + crate 边界 | `docs/adr/README.md`、`docs/architecture/crate-boundaries.md` |
| 4 | 新仓骨架可编译 | `cargo fmt/clippy/test` 绿（M0 读数落档） |
| 5 | 工具链验证 | `docs/status/m0-toolchain.md` |
| 6 | R 票池 | `docs/tickets/R0-*`、`R1-*`… |
| 7 | CI 骨架 | `.github/workflows/ci.yml` |
| 8 | GitHub 新仓/权限 | 阻塞项与操作步骤记录在 `docs/status/m0-github.md` |
