# R0-2 ADR 继承、crate 边界与 IPC 契约设计

**Status:** done
**Blocked by:** —
**写区:** docs/adr/**、docs/architecture/**、docs/design/**
**Owner:** Architect
**里程碑:** M0

## 目标

ADR 继承、crate 边界与 IPC 契约设计

## 验收标准

- [x] 旧仓 0001–0027 逐篇判定继承/改写/作废
- [x] crate 边界与旧包映射表
- [x] IPC command/event 契约（对齐 preload/shared api）
- [x] 新增 ADR 草案不覆盖旧 ADR 原文

## Notes

- 立票：2026-12-21（M0 开工，设计评审已通过）
- 提交：主笔 `8b0bf22`、校订 `8ce18e2`、`5725603`、`ba88638`（ADR-0003 定案；一票多笔按主笔+校订记档）。
- 同步 helper 发现：R2-1 前出 ADR 定案（推荐 A）。
- 提交：`8b0bf22`（主笔）、`8ce18e2`/`5725603`/`ba88638`（校订/定案 A）、`80e062a`（票尾 hash 回填）；证据：docs/adr/README.md（继承 20/改写 6/作废 1）、docs/architecture/{crate-boundaries,ipc-contract}.md（52 command + 18 event）、docs/adr/0001/0002/0003。同步 helper 定案 A（编辑期同步 helper 留 TS，整篇解析/导出/搜索/索引迁 Rust），ADR-0003 draft 待 R2-1 前评审。
