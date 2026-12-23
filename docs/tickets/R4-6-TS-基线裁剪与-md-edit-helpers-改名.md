# R4-6 TS 基线裁剪与 md-edit-helpers 改名

**Status:** done
**Blocked by:** —
**写区:** packages/markdown-core/**、packages/export/**、packages/host/**、apps/desktop/src/**、vitest.config.ts、tsconfig.json、dependency-cruiser 配置
**Owner:** Frontend + Rust Core
**里程碑:** M4

## 目标

前端生产切 Rust core（R3-11）与 host 迁 Rust（R4-1）之后，裁剪 TS 基线：`packages/markdown-core` 留瘦 helper 子集、`packages/export` 按 R2-4 生产路径裁决删除/保留；`packages/md-edit-helpers` 改名另票（本票含改名）。

## 验收标准

- [x] browser/e2e 腿去留裁定落档：**2a 保留**（R3-9 469 条 e2e 在 browser 腿；Tauri 集成腿未建；ADR-0004 A + ADR-0003 D2 调用点仍消费 TS）；见 `docs/status/r4-6-import-audit.md`
- [x] 逐函数 import 实况审计（`b745f95`）：`parseDocument`/`collectSearchTargets`/`compileMatcher`/`parseTableSource` 消费面；**不删整篇解析/导出**（A 下保留）；死代码候选 D1–D3 只列不改
- [x] 改名：**不改名**（新仓无 `md-edit-helpers`；保留 `markdown-core` 名 + README 定位；D2 裁定）
- [~] `pnpm check` 绿：`pnpm typecheck` EXIT 0（只改 README/注释）；**全量 vitest/e2e 未跑**（无逻辑改动；run 21 CI 复跑，不伪造）
- [x] 旧 TS 基线删除/裁剪清单与证据落档（`r4-6-import-audit.md`）；**不判/延后**：删整篇解析/导出 AST（2a + ADR-0004 A 下永久不判，记理由）；删/移 D1 另票；不改名

## Notes

- 立票：2026-12-22（Architect 裁定 `328f34e`：R2-5 不裁剪；裁剪延后 M3/M4 前端切 Rust core 后另票；ADR-0003 D3/D7/D9 已修订）
- 依赖 R3-11（前端生产切 Rust）与 R4-1（host 迁 Rust）；开工前复核前端生产 import 实况。
- 2026-12-22 Architect 裁定 `70d2c00`：browser/e2e 腿保留 ⇒ TS 整篇解析/导出不删；「瘦 helper 子集」口径需重定（或先裁 browser 腿去留）；R4-6 以 browser/e2e 腿去留 + Tier 2 裁决（ADR-0004）为前提，开工前重评。
- 2026-12-22 Architect `6f52042`（ADR-0003 Decision 13）：R4-6 重定为「browser/e2e 腿去留裁定 + 按裁定的 TS 基线裁剪/改名（不预设裁剪量）」；前提事实：即使 browser 腿退役，`parseDocument` 仍被 `find.ts`/`anchor-link.ts` 兜底/`frontmatter-warning.ts`/`copy-as-html.ts` 使用，`packages/export` 在 ADR-0004 A 下仍是生产导出 → 「瘦 helper 子集（删整篇）」当前不可达；2a 保留腿（推荐，R3-9 依赖）→ 不删整篇、只标边界/删死代码/不改名；2b 退役腿 → 可删仅 browser 腿消费模块，整篇仍不删；`md-edit-helpers` 名仅在真正只剩 helper 时成立。票面验收已按此改。
- 2026-12-23 开始 M4：按 `docs/status/r4-decisions.md` ③/⑤ 开工（R4-6 2a 保留 browser/e2e 腿；R4-5 test-docs 门+四数）。
- 2026-12-23 R4-6 完成：`b745f95`（import 审计 + 搜索 targets 设计 + ADR-0003 M4 修订）+ `dac1445`（3 包 README + outline/search-engine 头注 + D1–D4 裁定 + ADR README 索引）；D1 保留+标注、D2 保留名、D3 计入候选、D4 不改 boundaries；不判：删整篇解析/导出 AST、改名 md-edit-helpers、删/移 D1；`pnpm typecheck` EXIT 0；Lead 关票。
