# M0 设计评审与 12 项拍板结果

| 项 | 值 |
|---|---|
| 评审日期 | 2026-12-21（北京） |
| 锋哥结论 | **全部同意**（原话「收到。** 待锋哥拍板**：全部同意。开始工作吧。」） |
| 设计稿 | `../HEHY/rust-refactor/总体设计.md` v1.0（评审通过） |
| 执行 | 12 项按推荐默认值落档；M0 开工 |

## 12 项 × 推荐默认 × 已同意 × 新仓落点

| # | 事项 | 推荐默认 | 锋哥结论 | 新仓落点 |
|---|---|---|---|---|
| 1 | 仓库形态 | B 新仓 `Felix-F-G/feiye-rs`（暂定名） | 同意 | 本地 `feiye-rs` 仓已建（`rewrite` 分支）；远端待建（R0-7，见 `docs/status/m0-github.md`） |
| 2 | 技术路线与前端 | A：Tauri 2 + 保留 React/TS/CM6 | 同意 | `AGENTS.md` §技术栈；`docs/adr/0001-tauri-shell.md`；`apps/desktop/src-tauri`；`packages/editor-core` |
| 3 | 团队形态 | B：dsh Pod 新团队（最小 6、满编 10+2 兼职） | 同意 | 本仓写区表（`AGENTS.md`）；R 票 Owner；Lead=小呼 |
| 4 | 工单真相源 | 本地 `docs/tickets/` 为主，Issues 只镜像 | 同意 | `docs/tickets/` 46 张；`docs/status/m0-github.md` §3 |
| 5 | CI 平台 | GitHub Actions（分钟数可接受时） | 同意 | `.github/workflows/ci.yml`（Linux 快检常跑、Win/mac 出包占位）；首跑待 R0-7 |
| 6 | 分支/PR | `rewrite` 直提 + 里程碑 PR | 同意 | 当前分支 `rewrite`；`AGENTS.md` §票/提交；里程碑 PR 待推送后启用 |
| 7 | 签名/公证/自动更新 | 2.0 不做签名与自动更新；M5 再定签名，2.1 再谈更新 | 同意 | `AGENTS.md` §硬规则；`README.md` §目标 |
| 8 | 性能/包体目标 | P0 线继承；包体 ≤50MB（首选 ≤30MB） | 同意 | `AGENTS.md` §技术栈；`docs/baseline/1.12.2-baseline.md` §4.2 |
| 9 | mac 范围 | arm64 不签名、不公证 | 同意 | `AGENTS.md` §技术栈；`docs/adr/README.md`（旧 ADR-0027 改写）；`apps/desktop/src-tauri/README.md` §3 |
| 10 | 发版节奏 | M2 alpha、M3 beta、M5 rc、M6 2.0.0；旧仓 1.12.x 只修 P0 | 同意 | R3-10（beta.1）、R5-2（2.0.0）、R6-1；旧仓维护口径待 M5 落 |
| 11 | 双远端 | GitHub 主，Gitee 可选镜像 | 同意 | `docs/status/m0-github.md` §4.5（Gitee 镜像默认不建） |
| 12 | Token | 补 Contents+Issues+Pulls+Actions；成员加 collaborator | 同意 | `docs/status/m0-github.md` §3（待锋哥补） |

## 备注

- 设计稿头表与 §12 标题已同步为「已评审通过 / 锋哥拍板结果」；旧仓 `HEHY/src` 未改。
- 评审前「不动仓库」的约定已解除；按批准设计进入 M0 实施。
