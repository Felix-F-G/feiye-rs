# R0-7 GitHub 新仓 feiye-rs 创建与权限/CI 启用

**Status:** done
**Blocked by:** —
**写区:** docs/status/**
**Owner:** Lead
**里程碑:** M0

## 目标

GitHub 新仓 feiye-rs 创建与权限/CI 启用

## 验收标准

- [x] 新仓 Felix-F-G/feiye-rs 创建（锋哥 2026-12-21；默认分支 rewrite）
- [x] token 补 Contents/Workflows/Issues/Pulls/Actions（锋哥已更新；repo 可见、admin/push 权限已确认）
- [ ] branch protection/required checks 配置：不做——私有仓未升级 GitHub Pro（API 403），以 CI+本地门禁+Lead 审计兜底
- [x] CI 首跑读数落档（推上去≠首跑通过）：run 50770156720（`rewrite` @ `fb8f36f`）全部成功；run 50771727676（`e932fed`）已触发（29 commits）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 旧仓 `baseline-1.12.2` annotated tag 已由 Lead 完成（tag object `33560f2e` → `ff6d0453`），不属于本票阻塞；本票剩余：新仓创建、token 权限、分支保护、CI 首跑。
- 2026-12-21：`rewrite` 已推送（`fb8f36f`，28 commits，API 推送）；默认分支已设 `rewrite`；description/topics 已设；CI 首跑 run `50770156720` 进行中。
- 2026-12-21 16:2x–17:3x：`rewrite` 已推（`e932fed`，29 commits）；CI run `50770156720` 成功（rust/frontend/tickets 三 job）；分支保护 API 403（私有仓需 GitHub Pro），记录为不做。
