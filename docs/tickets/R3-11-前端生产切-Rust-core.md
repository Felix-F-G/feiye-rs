# R3-11 前端生产切 Rust core（消费点接线）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/**、packages/editor-core/**、packages/host/src/**、packages/widgets/**
**Owner:** Frontend + Rust Core
**里程碑:** M3

## 目标

把前端生产路径的整篇解析/导出/大纲/搜索索引从 TS 基线切到 Rust core（`fye-md-core`/`fye-export`，经 Tauri IPC 或约定的桥），不再在生产 import TS 整篇解析/导出；编辑期同步 helper 仍留 TS（ADR-0003 D2/D3）。

## 验收标准

- [x] `anchor-link.ts` 快路径用 Rust outline 数据（R3-2 后链路已通：`host_outline_build`→`outline.build`→`App`→`outline.flat`；`ab89baa` 加 3 条对拍单测证明不触 TS parse；兜底 `headingIds`/`parseDocument` 留 TS）
- [x] `copy-as-html.ts`：**不判/延后**（ADR-0004 A；Tier 2 归 M4；已登记 README §10）
- [x] `export-html.ts`：**不判/延后**（ADR-0004 A；Tier 2 归 M4；已登记 README §10）
- [x] `frontmatter-warning.ts`：**不判/留 TS helper**（ADR-0003 D3；已登记 README §10）
- [x] `packages/host/src/outline.ts`：browser/worker 腿保留 TS（不计入）；Tauri 生产分支经 `host_outline_build`（R3-2）；`search-engine.ts`：**不判/延后**（R4-2）
- [x] 前端 build/typecheck/单测绿：`pnpm typecheck` EXIT 0、`pnpm build:web` EXIT 0（24.37s）、定向 11 文件 132 passed；Tauri 生产分支 import 清单逐项结论落 `apps/desktop/README.md` §10；不新增 command、52 条不变；browser/e2e 腿与 helper 保留 TS；TS 整篇不删

## Notes

- 立票：2026-12-22（Architect 裁定 `328f34e`：TS 基线裁剪延后到 M3/M4 前端切 Rust core 后另票；本票是裁剪前置）
- 写区按实际改动由 Lead 在开工时确认；与 R3-2 的 Rust 解析接线合并/拆分由 Lead 定。
- 2026-12-22：R3-2 后接；生产 import 清单：anchor-link/copy-as-html/export-html/frontmatter-warning/host outline/search-engine；TS 裁剪归 R4-6。
- 2026-12-22 Architect 裁定 `70d2c00` + ADR-0004 draft：R3-11 不新增 command、52 条不变；export 生产切换归 M4 Tier 2（ADR-0004 A 推荐：保持 TS 生产）；anchor 快路径切 Rust、兜底留 TS；frontmatter helper 留 TS；search-engine 归 R4-2；browser/e2e 腿保留；TS 整篇不删（R4-6 口径重定）。票面验收已按此重写；Lead 评审 ADR-0004 同意 A 作为 M3/M4 默认（待 Architect 转 Accepted）。
- 2026-12-22 完成：`ab89baa`（anchor-link.ts 仅补口径注释 + 3 条对拍单测；快路径数据源 R3-2 已切 Rust outline；兜底留 TS）；Tauri 生产分支唯一 Rust parse 消费点=`host_outline_build`；不判/延后项（export/copy-as-html/搜索/frontmatter/helper/browser 腿）逐条登记 README §10；typecheck/build/定向 132 passed；未验证：真机 anchor 跳转/`#section` 兜底（R3-10）、e2e U5（R3-9）、Tier 2（M4）、search Rust（R4-2）。Lead 关票。
