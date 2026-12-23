# R4-5 test-docs 门与包身份四数校验

**Status:** in-progress
**Blocked by:** —（按 r4-decisions 并行/先行）
**写区:** scripts/**、tests/manual/**
**Owner:** QA + Rust Host/Platform
**里程碑:** M4

## 目标

test-docs 门与包身份四数校验

## 验收标准

- [~] test-docs 与仓库同件：`scripts/lib/test-docs-gate.mjs` 四判据纯函数 + 11 tests（`69f1e50`）；**真实包内清单与仓库同件待 R4-3 出包/CI 验证**（不伪造）
- [~] 包身份四数落档：`scripts/lib/dist-identity.mjs`/`lib/zip.mjs`/`verify-package.mjs` + 假 bundle 单测 21 passed（`a545f8d`）；**真实产物四数/打包 HEAD 待 R4-3/CI**
- [~] 包体预算检查：未做独立门（旧脚本亦无）；待 R4-3 判口径（可加 `--budget-bytes`；记未验/延后）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 开始 M4：按 `docs/status/r4-decisions.md` ③/⑤ 开工（R4-6 2a 保留 browser/e2e 腿；R4-5 test-docs 门+四数）。
- 2026-12-23 R4-5 代码与单测落码：`69f1e50`（test-docs 门四判据 + 11 tests）+ `a545f8d`（四数/zip/verify-package + 10 tests；三文件 21 passed）；`node --test` 绿。**未做/未验**：`ci.yml`/`package.json` `test:scripts` 接入（R4-3）；真实 test-docs zip/真实产物四数/真实 HEAD（R4-3+CI）；包体预算口径。R4-5 保持 in-progress 待 R4-3 出包后 CI 实证。
