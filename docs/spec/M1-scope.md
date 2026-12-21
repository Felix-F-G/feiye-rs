# M1 范围与出口：Tauri 2 空壳 + 最小打开/保存/渲染冒烟 + 6 个探针

| 项 | 值 |
|---|---|
| 版本 | v1.0（2026-12-21 立） |
| 状态 | 进行中（M0 已收口；M1 开工） |
| 唯一真相 | 本文；判据引用 `../HEHY/rust-refactor/总体设计.md` §7 M1 |
| 前置 | M0 出口 1–8 已核（`docs/status/m0-exit.md`）；GitHub 新仓已建/已推/CI 首跑成功 |

## 1. 目标（一句话）

把 Tauri 2 真壳立起来、前端走 Tauri 宿主腿跑通「打开 md → 编辑 → 保存」最小闭环；把 6 个平台风险探针跑出结论（能跑 runner 的跑 runner，跑不了的记录未验证）；不追求 1.12.2 全功能对齐（那是 M2/M3）。

## 2. 必须做到（出口判据）

1. **R1-1 工程骨架与 CI matrix**：Rust workspace 5 crate 可编译；Tauri 2 真壳在 Windows/macOS runner 上编译通过（`cargo check -p feiye-app --all-targets`）；CI matrix 首跑读数落档（Linux 快检 + frontend + tickets；Win/mac 出包占位按 tag/手动）。
2. **R1-9 前端接入**：`window.host`/Tauri 适配层接线（`services/index.ts` 的 Tauri 分支 + `tauri-file-service.ts`）；Electron/浏览器腿不破坏；前端单测（单 worker）与 `pnpm check` 绿。
3. **R1-2 最小冒烟**：
   - 浏览器腿：Playwright headless 最小渲染冒烟（`#root`、`.cm-editor`、无致命 console error）；
   - Tauri 真壳：Windows runner 编译通过 + 最小打开/保存/读取 command 可用（真机格 1–2 格：安装/启动/打开/退出，待锋哥）。
4. **6 个探针（R1-3..R1-8）**：各有一票一判据，能 runner 跑的在 runner 跑；不能跑的（IME/真机手感/文件关联/升级）给真机格与备选；结论回填 `docs/status/m1-probes.md`（Lead 汇总）与架构文档。
5. **R1-10 试出包**：Windows runner 上尝试最小出包（不对外发布）；记录产物/EXIT/失败原因；不冒充正式交付包。
6. **CI**：`pnpm check` 含单 worker vitest；`package-windows`/`package-macos` 在 workflow_dispatch 下有读数（含 Tauri check probe）。
7. **M1 出口**：上述 1–5 有证据；未验证项显式登记；锋哥评审回填（如需要）。

## 3. 明确不做（M1 不做）

- 不追求 1.12.2 全功能对齐（M2/M3）；不跑 122 e2e 全量（M3/R3-9）；不做正式签名/公证/自动更新；不发布对外安装包；不改旧仓 `HEHY`。
- 6 个探针里需要真机手感的（IME/文件关联/打印）由锋哥真机验证；M1 只把可机读/可 runner 的部分跑到并给真机格。

## 4. 出口清单

| # | 出口项 | 证据 |
|---|---|---|
| 1 | Tauri 真壳编译通过（Windows/macOS runner） | run id + 日志摘要 + `docs/status/m1-probes.md` |
| 2 | 前端 Tauri 宿主腿接线 + 单测 | 提交 hash + 单 worker vitest 读数 + `pnpm check` |
| 3 | 最小打开/保存/渲染冒烟 | 浏览器冒烟读数 + Tauri 真机格（待锋哥） |
| 4 | 6 个探针结论 | R1-3..R1-8 票尾 + `docs/status/m1-probes.md` |
| 5 | 试出包 | Windows runner 产物/EXIT/失败原因 |
| 6 | CI matrix 首跑/复跑 | run id + 各 job 结论 |
| 7 | 真机验收清单 | `tests/manual/2.0.0-alpha.0-acceptance.md`（≤10 格） |
| 8 | M1 复盘/关票 | Lead 关票 + 当天复盘（R1-10/R5-3） |
