# R4-5 test-docs 门与包身份四数校验

**Status:** done
**Blocked by:** —
**写区:** scripts/**、tests/manual/**
**Owner:** QA + Rust Host/Platform
**里程碑:** M4

## 目标

test-docs 门与包身份四数校验

## 验收标准

- [x] test-docs 与仓库同件：`scripts/lib/test-docs-gate.mjs` 四判据纯函数 + 11 tests；R4-3 `build-test-docs` 从 `tests/manual/` 最新同版清单构建，run 25/26 CI `TESTDOCS_GATE=OK`（2 条目 2288 B、版本 2.0.0-beta.1-r3、清单 r3、使用说明.txt 末行版本 OK）；`tests/manual/` 未改不删
- [x] 包身份四数落档：`dist-identity.mjs`/`zip.mjs`/`verify-package.mjs` + 单测；run 26 CI 真实产物：`PACKAGE_BYTES=7133511`、`PACKAGE_SHA256=106f10a0…789c`、`PACKAGE_ENTRIES=1`、`PACKAGE_HEAD=e0a38d5`；test-docs 四数 2288B/`789fa34b…95e5`/2/HEAD；`IDENTITY_SETUP=扉页_2.0.0-beta.1_x64-setup.exe`（修复选错旧版）
- [~] 包体预算检查：未做独立门（旧脚本亦无；setup 7.13MB/test-docs 2.3KB 远低于 30MB 首选）；记未验/延后（如需加 `--budget-bytes` 另票）

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 开始 M4：按 `docs/status/r4-decisions.md` ③/⑤ 开工（R4-6 2a 保留 browser/e2e 腿；R4-5 test-docs 门+四数）。
- 2026-12-23 R4-5 代码与单测落码：`69f1e50`（test-docs 门四判据 + 11 tests）+ `a545f8d`（四数/zip/verify-package + 10 tests；三文件 21 passed）；`node --test` 绿。**未做/未验**：`ci.yml`/`package.json` `test:scripts` 接入（R4-3）；真实 test-docs zip/真实产物四数/真实 HEAD（R4-3+CI）；包体预算口径。R4-5 保持 in-progress 待 R4-3 出包后 CI 实证。
- 2026-12-23 R4-5 关票：脚本/单测（21 tests）+ R4-3 CI 真实 test-docs 门/四数（run 25/26）通过；预算门未做（延后/另票）；`test:scripts` 46 passed 已接 CI docs-checks；Lead 关票。
