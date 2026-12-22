# R3-11 前端生产切 Rust core（消费点接线）

**Status:** pending
**Blocked by:** R3-2
**写区:** apps/desktop/src/**、packages/editor-core/**、packages/host/src/**、packages/widgets/**
**Owner:** Frontend + Rust Core
**里程碑:** M3

## 目标

把前端生产路径的整篇解析/导出/大纲/搜索索引从 TS 基线切到 Rust core（`fye-md-core`/`fye-export`，经 Tauri IPC 或约定的桥），不再在生产 import TS 整篇解析/导出；编辑期同步 helper 仍留 TS（ADR-0003 D2/D3）。

## 验收标准

- [ ] `apps/desktop/src/editor/anchor-link.ts`（`parseDocument`/`headingIds`）改走 Rust core
- [ ] `apps/desktop/src/services/copy-as-html.ts`（`parseDocument` + `@md-studio/export`）改走 Rust core
- [ ] `apps/desktop/src/services/export-html.ts`（动态 `@md-studio/export`）改走 Rust export
- [ ] `apps/desktop/src/editor/frontmatter-warning.ts`（`parseFrontMatter`）按 ADR 口径处理（helper 留 TS 或切 Rust）
- [ ] `packages/host/src/outline.ts`/`search-engine.ts` 消费点切 Rust（R2-3 迁走后删除 TS 整篇部分）
- [ ] 前端 build/typecheck/单测绿；生产 import 不再引用 TS 整篇解析/导出

## Notes

- 立票：2026-12-22（Architect 裁定 `328f34e`：TS 基线裁剪延后到 M3/M4 前端切 Rust core 后另票；本票是裁剪前置）
- 写区按实际改动由 Lead 在开工时确认；与 R3-2 的 Rust 解析接线合并/拆分由 Lead 定。
- 2026-12-22：R3-2 后接；生产 import 清单：anchor-link/copy-as-html/export-html/frontmatter-warning/host outline/search-engine；TS 裁剪归 R4-6。
