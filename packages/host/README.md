# @md-studio/host

> **M4 定位（R4-6，2026-12-23；Architect 标注，只改文档/注释不改逻辑）**
>
> 本包是 **M1 临时 TS 基线**（R1-9 迁入，旧仓 `HEHY/src/packages/host`，行为 = 1.12.2 @ `ff6d0453`），**不改名**（`md-edit-helpers` 无此包）。当前仍承担：
>
> 1. **纯函数消费面（browser/e2e 腿 + 编辑期/前端状态）**：被 `apps/desktop` 等 33 个非 host 文件引用——`App.tsx`（脚本/标签/settings 序列化）、`app-store.ts`（tabs）、`outline-model.ts`/`outline.worker.ts`（`buildOutlineData` → `outline.ts` → `markdown-core` 的 `parseDocument`/`buildOutline`，browser/e2e 腿）、`search-service.ts`（`scanTexts` → `search-engine.ts` → `markdown-core` 的 `compileMatcher`，browser 腿）、`services/index.ts`、`menu-host.ts`/`renderer-host.ts`（`RendererHost` 类型）、`settings/*`、`tree/*`、`virtual-workspace.ts`/`browser-file-service.ts`（附件策略）、`services/export-assets.ts`（`resolveLocalAssetUrl`）等。
> 2. **outline / 搜索引擎**：`packages/host/src/outline.ts`（`buildOutlineData`，browser/e2e 腿；Tauri 生产分支已走 Rust `host_outline_build`，R3-2）、`packages/host/src/search-engine.ts`（`scanTexts`，browser/e2e 腿；**R4-2 Rust 跨文件搜索后端**替换 Tauri 腿，语义见 `docs/status/r4-2-search-targets.md` §5 P1）。
> 3. **Node-only 子入口 `@md-studio/host/node`（`src/node.ts`）及 Node-only 模块**（`app-data-file`/`journal-file`/`settings-file`/`text-file`/`workspace-scan`/`workspace-node`/`search-node`/`serial-queue`/`asset-roots`/`watch`/`errors`）：**生产零 import**（旧 Electron main/worker 已不迁；`tsconfig.json`/`vitest.config.ts` 仅 alias），**仅单测使用**。**R4-6 D1 裁定（Lead 2026-12-23）：保留 + 本 README 标注，不删/不移**（删/移另票）。
>
> **不删整篇/不改名**（ADR-0003 Decision 13，2a 保留 browser/e2e 腿）。Tauri 生产分支的宿主能力由 Rust `fye-host`/`feiye-app` 承接（R4-1/R4-2 迁移中）；Tauri 生产分支唯一 Rust parse 消费点 = `host_outline_build`（R3-11）。详见 `docs/status/r4-6-import-audit.md`。
