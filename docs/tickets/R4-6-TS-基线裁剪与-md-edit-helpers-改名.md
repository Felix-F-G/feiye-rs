# R4-6 TS 基线裁剪与 md-edit-helpers 改名

**Status:** pending
**Blocked by:** R3-11、R4-1
**写区:** packages/markdown-core/**、packages/export/**、packages/host/**、apps/desktop/src/**、vitest.config.ts、tsconfig.json、dependency-cruiser 配置
**Owner:** Frontend + Rust Core
**里程碑:** M4

## 目标

前端生产切 Rust core（R3-11）与 host 迁 Rust（R4-1）之后，裁剪 TS 基线：`packages/markdown-core` 留瘦 helper 子集、`packages/export` 按 R2-4 生产路径裁决删除/保留；`packages/md-edit-helpers` 改名另票（本票含改名）。

## 验收标准

- [ ] `packages/markdown-core` 只留编辑期同步 helper + 类型（删整篇解析/导出 AST 部分）
- [ ] `packages/export` 按生产路径裁决（已切 Rust 则删；未切则记不判+理由）
- [ ] `packages/md-edit-helpers` 改名完成（import/alias/tsconfig/vitest/dependency-cruiser 同步）
- [ ] `pnpm check` 绿（typecheck + 单 worker vitest + build）；e2e 全量按 R3-9 口径
- [ ] 旧 TS 基线删除/裁剪清单与证据落档

## Notes

- 立票：2026-12-22（Architect 裁定 `328f34e`：R2-5 不裁剪；裁剪延后 M3/M4 前端切 Rust core 后另票；ADR-0003 D3/D7/D9 已修订）
- 依赖 R3-11（前端生产切 Rust）与 R4-1（host 迁 Rust）；开工前复核前端生产 import 实况。
- 2026-12-22 Architect 裁定 `70d2c00`：browser/e2e 腿保留 ⇒ TS 整篇解析/导出不删；「瘦 helper 子集」口径需重定（或先裁 browser 腿去留）；R4-6 以 browser/e2e 腿去留 + Tier 2 裁决（ADR-0004）为前提，开工前重评。
