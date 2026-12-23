# R4-3 Windows NSIS/WiX + mac zip/dmg 出包链

**Status:** pending
**Blocked by:** R1-7
**写区:** scripts/**、.github/**
**Owner:** Rust Host/Platform
**里程碑:** M4

## 目标

Windows NSIS/WiX + mac zip/dmg 出包链

## 验收标准

- [ ] Win setup 主交付
- [ ] mac zip/dmg 第二目标
- [ ] 包身份四数/SHA-256

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 设计稿 `docs/status/r4-3-packaging.md`（Architect `5ff48be`）；Lead 裁定见 `r4-decisions.md`（自定义 NSIS 模板做；dmg主+zip备；test-docs 同版清单+使用说明.txt；test:scripts 改 node --test scripts/*.test.mjs；四数/verify-package 接 CI）；待 Rust Host/Platform 落 CI/脚本（先 CI/四数/test-docs/mac zip，再 NSIS 模板）。
- 2026-12-23 R4-3 本地可测部分：`55ed581`（`package.json` test:scripts → `node --test scripts/*.test.mjs`；`ci.yml` docs-checks 同步；`scripts/build-test-docs.mjs`+9 tests、`compute-identity.mjs`+4 tests；`ci.yml` package-windows 加 test-docs 构建/verify/四数/上传，package-macos 加 ditto zip；`pnpm test:scripts` 46 passed；本地真实 test-docs 构建 2 条目 2281 B + verify-package OK）；**待 run 25 验 CI Windows test-docs/四数 + macOS ditto zip**；自定义 NSIS 模板/真机 R4-4 后续。
