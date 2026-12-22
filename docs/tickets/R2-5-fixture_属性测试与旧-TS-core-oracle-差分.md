# R2-5 fixture/属性测试与旧 TS core oracle 差分

**Status:** in-progress
**Blocked by:** —
**写区:** crates/md-core/**、crates/export/**、tests/fixtures/**
**Owner:** Rust Core + QA
**里程碑:** M2

## 目标

fixture/属性测试与旧 TS core oracle 差分

## 验收标准

- [ ] 夹具/属性测试补齐
- [ ] 差分 0 diff
- [ ] 测试不依赖实现细节

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 2026-12-22：R2-1..R2-4 收口后接；TS 基线保留到 R2-5。
- 2026-12-22：R2-1..R2-4 已落（parse/outline/links/footnotes/toc/search/export 全 25/25 0 diff）；接 R2-5：属性测试/差分收口/白名单审计/TS 基线裁剪（ADR-0003 D3/D7/D9：`packages/markdown-core` 裁为瘦 helper 子集，`packages/export` 按 R2-4 生产路径裁决；改名另票；先做审计/属性测试再裁剪，裁剪需 Lead/Architect 确认）。
