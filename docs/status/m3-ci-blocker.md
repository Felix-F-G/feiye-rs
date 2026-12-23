# M3 CI 阻塞记录：GitHub Actions 全部 job 秒败（runner_id 0 / steps 空）

> 2026-12-22 19:46–19:54（北京）；Lead 记录。

## 现象

- run `51049432312`（workflow_dispatch，head `d41b832`，11:46:53Z 触发）：**7 个 job 全部 failure**，11:47:14Z 开始、11:47:17–23Z 结束（数秒），`runner_id 0`、`runner_name` 空、`steps: []`；日志 API `BlobNotFound`（无日志）。
- run `51050601488`（再次 dispatch，head 同）：同样秒败。
- 对比：run `51043398803`（11:15Z，head `0d13352`）7 job 正常执行（Windows/macOS 出包 success；browser-smoke 238/240；heavy 16/16）；run `51049019563`（push，11:44Z）被 dispatch 取消。
- `https://www.githubstatus.com/api/v2/status.json`：indicator none / All Systems Operational（非全站故障）。

## 判断（未证实，需锋哥/账号侧确认）

- job 在 runner 分配前即失败、无 steps/日志，常见原因：**GitHub Actions 账单/额度（free minutes 用尽、spending limit、付款失败）** 或账号级 Actions 限制；也可能是 GitHub 侧暂时性问题。
- **不是代码/工作流语法**：同一 `ci.yml` 在 run 12 正常；run 13/14 的 head 只多 QA 的 spec/docs（未改 `ci.yml`）。

## 影响

- run 13（复跑订正后的 256 条 e2e）、run 14（279 条）未执行；R3-9 的 `r3-14-15` 2 条订正、第十批 23 条均待 CI 验证（Pod 无 Chromium，不能本地代跑）。
- **已交付物不受影响**：`v2.0.0-beta.1`（run 9）与 `v2.0.0-beta.1-r2`（run 12，含 R3-14/15 修复）均已出包并发布；r2 真机复验不依赖 CI。
- 新提交（`f63e80f` 第十批、QA 订正 `e7fbd13`、`76ede24` 文档）已推/在推；CI 恢复后 dispatch 即可回填。

## 需要锋哥看

1. GitHub → Settings → Billing and plans → **Actions / spending limit / 付款方式**（私有仓 Actions 分钟数/额度）；或
2. GitHub → 该仓库 Settings → Actions → General（是否被禁用/限制）；或
3. 稍后重试（若为 GitHub 侧暂时性问题）。

恢复后我立即 dispatch 回填 run 13/14；无需改代码。**不伪造 CI 绿**。

## 更新（20:00 北京）

- run `51051985818`（第三次 dispatch，head 仍 `d41b832`）：仍全部秒败；CI 未恢复。
- 已提交待推：`06335a1`（第十一批）、`29d2675`/`d24036b`（R3-7/R3-13 关票）、`34a7dd6`（阻塞记录）；远端 `d41b832`；本地 push 在途（限流/网络慢）。
- 待 CI 恢复后 dispatch 回填：r3-14/15 订正 + 第十批 23 + 第十一批 35（合计 314 条）；R3-9 剩余 39 待补 + 视觉清单。

## 更新（20:10 北京）

- run `51052809857`（push，head `dcb6a28`）与 `51054241317`（dispatch）：仍全部秒败；CI 未恢复。
- QA 第十二/十三批已迁完：快 427 + heavy 39 = **466 条**（旧 122 spec：113 等价 / 3 待补视觉或 R4-1 / 6 不适用）；全部待 CI 恢复后回填（run 17+）。
- 本机推送在途；远端 `dcb6a28`。

## 已解除（2026-12-23 08:56 北京）

- 仓库改为 public（`private:false`，API 改；公开前已扫无完整密钥）；Actions 恢复：run 17 正常分配 runner，Windows/rust/frontend/tickets/heavy 成功；browser-smoke 424/427（3 红为装置时序，QA 订正 `db92c4c`）；macOS job 排队 15min 后 cancelled（runner 0，未执行）。
- 公开后标准 runner 免费；Actions permissions 保持 Allow all；workflow permissions read、approve PR false；建议外部 fork PR 审批设 Require approval for all outside collaborators。
