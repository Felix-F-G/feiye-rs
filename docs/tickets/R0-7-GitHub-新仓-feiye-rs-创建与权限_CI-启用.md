# R0-7 GitHub 新仓 feiye-rs 创建与权限/CI 启用

**Status:** in-progress
**Blocked by:** —
**写区:** docs/status/**
**Owner:** Lead
**里程碑:** M0

## 目标

GitHub 新仓 feiye-rs 创建与权限/CI 启用

## 验收标准

- [x] 新仓 Felix-F-G/feiye-rs 创建（锋哥 2026-12-21；默认分支 rewrite）
- [x] token 补 Contents/Workflows/Issues/Pulls/Actions（锋哥已更新；repo 可见、admin/push 权限已确认）
- [ ] branch protection/required checks 配置：未做——待 CI 首跑后配
- [ ] CI 首跑读数落档（推上去≠首跑通过）：run 50770156720 已触发，进行中

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 旧仓 `baseline-1.12.2` annotated tag 已由 Lead 完成（tag object `33560f2e` → `ff6d0453`），不属于本票阻塞；本票剩余：新仓创建、token 权限、分支保护、CI 首跑。
- 2026-12-21：`rewrite` 已推送（`fb8f36f`，28 commits，API 推送）；默认分支已设 `rewrite`；description/topics 已设；CI 首跑 run `50770156720` 进行中。
