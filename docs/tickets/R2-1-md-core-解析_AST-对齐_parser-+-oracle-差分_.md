# R2-1 md-core 解析/AST 对齐（parser + oracle 差分）

**Status:** pending
**Blocked by:** R1-9
**写区:** crates/md-core/**
**Owner:** Rust Core
**里程碑:** M2

## 目标

md-core 解析/AST 对齐（parser + oracle 差分）

## 验收标准

- [ ] 解析/AST 公共 API 覆盖
- [ ] 旧 TS core 作 oracle 差分 0 diff
- [ ] CRLF/BOM/编码边界用例

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 同步 helper 归属：R2-1 前由 Architect 出 ADR 定案（推荐 A：整篇解析/导出/搜索/索引迁 Rust，编辑期同步 helper 留 TS 作渲染支撑）。
