# GitHub 新仓与权限（M0 阻塞项）

> 状态：**新仓已建并推送成功**（`https://github.com/Felix-F-G/feiye-rs`，私有；默认分支已设 `rewrite`；`rewrite` @ `fb8f36f`，28 commits；description/topics 已设）；**CI 首跑 run `50770156720`（`rewrite` @ `fb8f36f`）全部成功**（rust-checks ✅ / frontend-checks ✅ / tickets-scripts ✅；Win/mac 出包占位 skipped 属预期）；第二次推送 `e932fed`（29 commits）已触发 run `50771727676`。
> 另外：Pod 内 `github.com:443` 的 git 协议仍不通（`git ls-remote` 超时、`curl github.com` 000），`api.github.com` 可用；推送走 `scripts/github-push-api.mjs`（Git Data API；bounded concurrency 4 + 递归/增量 tree + blob 复用；`--history` 28 commits / 805 blobs 已推）。

## 1. 已完成（本 Pod）

| 项 | 结果 |
|---|---|
| 本地新仓 `feiye-rs` 初始化 | `git init -b rewrite`，首提交 `92fd41f` `chore(m0): 新仓骨架与 M0 规范`；当前 `rewrite` 分支 HEAD 见 `git log` |
| 骨架 | Rust workspace 5 crate 占位；`AGENTS.md`、`docs/spec/M0-scope.md`、`docs/tickets/` 46 张 R 票 |
| CI 工作流骨架 | `.github/workflows/ci.yml`（Rust Host/Platform 产出） |
| 旧仓 `HEHY` | 只读；未改任何文件；`baseline-1.12.2` annotated tag 已打（tag object `33560f2e`，指向 `ff6d0453`，2026-12-21 05:35 UTC） |

## 2. 需要锋哥做（新仓已建，只剩 token）

**只需更新现有 fine-grained PAT（或新建一个）**，把 `Felix-F-G/feiye-rs` 加进 Repository access，并给以下权限：

| 权限 | 级别 | 用途 |
|---|---|---|
| Contents | Read and write | 推送代码/分支（Git Data API，必须） |
| Workflows | Read and write | 仓库含 `.github/workflows/ci.yml`，无此权限 Git Data API 建 tree 会被拒（必须；或允许先 `--skip-workflows` 跳过，你网页补） |
| Actions | Read and write | 触发/查看 CI 首跑（建议） |
| Issues | Read and write | 外部报障镜像（建议，M1 起） |
| Pull requests | Read and write | 里程碑 PR/review（建议，M1 起） |
| Metadata | Read（自动） | 必需 |
| Administration | Read and write（可选） | 分支保护/加 collaborator；也可你在网页做 |

- Repository access：`Felix-F-G/feiye-rs`（必须）+ `Felix-F-G/HEHY`（保留只读/现有权限）。
- 编辑现有 token 时 token 值不变，保存后我直接重试；如新建 token，把新值发我。
- 不需要 git remote；推送走 `scripts/github-push-api.mjs`（`GITHUB_TOKEN=… node scripts/github-push-api.mjs --history --meta`，默认 `GITHUB_REPO=Felix-F-G/feiye-rs`、`GITHUB_BRANCH=rewrite`）。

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

1. ~~推送 `rewrite`~~：**已完成**（API 推送，`rewrite` @ `fb8f36f`，28 commits；默认分支已设 `rewrite`；description/topics 已设）。
2. ~~旧仓打 `baseline-1.12.2` annotated tag~~：**已完成**（tag object `33560f2e1b46e96f44e3d331d085242e999a4634`，指向 `ff6d0453e04800c3ba73828532af242c2541c66e`）。
3. 分支保护：`main` 只收里程碑 PR；`rewrite` 必需检查（私有仓未升级 GitHub Pro → API 403「Upgrade to GitHub Pro or make this repository public」；**暂不可配**，用 CI + 本地门禁 + Lead 审计兜底；等锋哥决定是否升级/公开）。
4. CI 首跑：run `50770156720`（`rewrite` @ `fb8f36f`）**全部成功**；run `50771727676`（`e932fed`）已触发。
5. Gitee 镜像：默认不建，锋哥要再建。

## 5. 顺带：旧仓 CI 重启背景

旧仓 `docs/ci-restart-checklist.md` 记录 2026-11-22 锋哥原话「Github暂停使用。使用Gitee。」；Actions 主路重启前按该清单逐条核（Playwright 路径、PSI、绝对毫秒不入门槛、e2e 锁）。新仓 CI 设计已吸收：Linux 快检常跑、Win/mac 出包只在里程碑/tag。
