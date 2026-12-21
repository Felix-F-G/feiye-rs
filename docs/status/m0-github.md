# GitHub 新仓与权限（M0 阻塞项）

> 状态：**待锋哥操作**。当前 token `github_pat_11CVZ…` 身份是 `Felix-F-G`，权限只有 Contents 读写；实测 `POST /user/repos` → 403 `Resource not accessible by personal access token`；Issues/PRs → 403。

## 1. 已完成（本 Pod）

| 项 | 结果 |
|---|---|
| 本地新仓 `feiye-rs` 初始化 | `git init -b rewrite`，首提交 `92fd41f` `chore(m0): 新仓骨架与 M0 规范`；当前 `rewrite` 分支 HEAD 见 `git log` |
| 骨架 | Rust workspace 5 crate 占位；`AGENTS.md`、`docs/spec/M0-scope.md`、`docs/tickets/` 46 张 R 票 |
| CI 工作流骨架 | `.github/workflows/ci.yml`（Rust Host/Platform 产出） |
| 旧仓 `HEHY` | 只读；未改任何文件；`baseline-1.12.2` annotated tag 已打（tag object `33560f2e`，指向 `ff6d0453`，2026-12-21 05:35 UTC） |

## 2. 需要锋哥做（二选一）

**方案 A（推荐，最省事）**：在 GitHub 网页新建私有仓库 `feiye-rs`（Owner `Felix-F-G`），不要勾选任何初始化文件（空仓即可）；建好后把地址发我，我用现有 token 推送本地 `rewrite` 分支。

**方案 B**：给现有 fine-grained PAT 加 Administration: Read and write（仅建仓那一下），我自动创建 `Felix-F-G/feiye-rs`；建完把 Administration 权限去掉。

## 3. 补齐 token 权限（后续 Issues/PR/CI 需要）

新建或编辑 fine-grained PAT（`https://github.com/settings/personal-access-tokens`）：

| 权限 | 级别 | 用途 |
|---|---|---|
| Contents | Read and write | 推代码/读仓库 |
| Issues | Read and write | 外部报障镜像（可选，M0 不起就绪） |
| Pull requests | Read and write | 里程碑 PR / review |
| Actions | Read and write | 触发/查看 CI |
| Administration | Read and write（仅建仓/分支保护/加 collaborator 时） | 建仓/保护/成员，用完可收回 |
| Metadata | Read（自动） | 必需 |

- 目标仓库范围：`Felix-F-G/HEHY`（只读即可）+ `Felix-F-G/feiye-rs`（读写）。
- 成员 collaborator：`feiye-rs` 下加团队成员账号（bot 优先独立账号；做不到再共享账号 + `[by:]` 归属）。
- **安全**：本次对话已暴露过一个 PAT，建议评审后 Regenerate 换新值；token 只放环境变量/Secrets，不落票面/对话/`.git/config`。

## 4. 建仓后步骤（Lead 执行）

1. `git remote add origin https://github.com/Felix-F-G/feiye-rs.git`（或 token 方式），`git push -u origin rewrite`。
2. ~~旧仓打 `baseline-1.12.2` annotated tag~~：**已完成**（tag object `33560f2e1b46e96f44e3d331d085242e999a4634`，指向 `ff6d0453e04800c3ba73828532af242c2541c66e`）。
3. 分支保护：`main` 只收里程碑 PR；`rewrite` 必需检查 `rust-fmt`/`rust-clippy`/`rust-test`/`frontend-check`（私有仓是否可用待核实）。
4. CI 首跑记录 run id、读数、失败原因（「推上去」≠「首跑通过」）。
5. Gitee 镜像：默认不建，锋哥要再建。

## 5. 顺带：旧仓 CI 重启背景

旧仓 `docs/ci-restart-checklist.md` 记录 2026-11-22 锋哥原话「Github暂停使用。使用Gitee。」；Actions 主路重启前按该清单逐条核（Playwright 路径、PSI、绝对毫秒不入门槛、e2e 锁）。新仓 CI 设计已吸收：Linux 快检常跑、Win/mac 出包只在里程碑/tag。
