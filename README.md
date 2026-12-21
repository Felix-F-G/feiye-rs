# feiye-rs（扉页 · Rust 重构）

> **状态**：M0 设计评审已通过（锋哥 2026-12-21「全部同意」）；正在执行 M0（基线冻结 / 新仓骨架 / 工具链验证 / R 票池）。
> **旧仓**：`Felix-F-G/HEHY`（1.12.x 冻结维护，只修 P0）。
> **设计稿**：`../HEHY/rust-refactor/总体设计.md`；调研底账：`../HEHY/analysis/`。

## 一句话

扉页（Feiye / HEHYMD）Markdown 编辑器的 Rust 重构：**Tauri 2（Rust 壳）+ 保留 React + TypeScript + CodeMirror 6 前端**，分阶段把解析/AST/大纲/搜索索引/导出/文件系统与宿主能力迁到 Rust crate。

## 目标（2.0）

- 功能全部保留并对齐 **1.12.2 实际行为**（142 条 parity、43 条语法；含已知偏差/未支持项，不新增 Typora 未实现功能）。
- UI 观感不变（优化候选单列，不夹带）。
- 性能/资源：安装包 ≤50 MB（首选 ≤30 MB）；47k 文档 RSS <250 MB；P0 门（1MB/2 万行输入 p95<16 ms、打开<1s、p99<32ms、查找<100ms、常态内存<500MB）继承。
- 平台：Windows 11 x64 主、macOS arm64 第二（不签名、不公证）；Linux 不做。

## 目录

| 目录 | 职责 |
|---|---|
| `apps/desktop/src-tauri` | Tauri 2 Rust 壳（app/platform/ipc 入口） |
| `apps/desktop/src` | 前端壳（React + TS，保留自旧仓 renderer） |
| `crates/` | Rust workspace：`md-core`、`export`、`host`、`ipc` 等 |
| `packages/` | 保留的 TS 包：`editor-core`、`widgets`、`themes` |
| `tests/` | e2e / manual / fixtures / perf（继承旧仓基线） |
| `docs/` | `adr/`、`parity/`、`spec/`、`tickets/`、`guides/`、`architecture/`、`baseline/` |
| `scripts/` | 出包、校验、门禁脚本 |
| `.github/workflows/` | CI（Linux 快检；Windows/macOS 出包按里程碑/tag） |

## 当前阶段

**M0**：基线冻结、ADR 继承、crate 边界、工具链验证、R 票池、CI 骨架。范围与出口见 `docs/spec/M0-scope.md`；工单见 `docs/tickets/`。

## 参考

- 总体设计：`../HEHY/rust-refactor/总体设计.md`
- 旧仓基线文档：`docs/parity/`、`docs/baseline/`
- 新仓规范：`AGENTS.md`
