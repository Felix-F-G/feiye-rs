# R4-4 数据/设置迁移、安装/升级/卸载、文件关联、打印/PDF 真机

**Status:** pending
**Blocked by:** R4-1..R4-3
**写区:** tests/manual/**、docs/status/**
**Owner:** QA + Rust Host/Platform
**里程碑:** M4

## 目标

数据/设置迁移、安装/升级/卸载、文件关联、打印/PDF 真机

## 验收标准

- [ ] 1.12.2 设置/数据可迁移
- [ ] 安装/升级/卸载通过
- [ ] 文件关联/打印/PDF 真机格

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-23 设计稿 `docs/status/r4-4-migration.md`（Architect `5ff48be`）；Lead 裁定见 `r4-decisions.md`（3 批真机；1.12.2 升级必做；mac 真机留正式版；打印/PDF 等 R1-4；文件关联必做；清单待 R4-3 新包后落 `tests/manual/`）。
- 2026-12-24 清单 `tests/manual/2.0.0-beta.2-acceptance.md`（`874762b`）已落：3 批 A+B / F+G / C+D+H；1.12.2→beta.2 覆盖必做；mac 留正式版；打印/PDF 不判/延后；已知缺口（popup/copy_image Err、notify 轮询、PDF、NSIS 模板待落、md-asset Windows CSP）照实；待 beta.2 出包后填产物/SHA/run 再发锋哥。
