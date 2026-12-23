# @md-studio/export

> **M4 定位（R4-6，2026-12-23；Architect 标注，只改文档/注释不改逻辑）**
>
> 本包是 **M1 临时 TS 基线**（R1-9 迁入，旧仓 `HEHY/src/packages/export`，行为 = 1.12.2 @ `ff6d0453`），**不改名**（`md-edit-helpers` 无此包）。当前仍承担：
>
> 1. **TS 导出生产**（**ADR-0004 A 默认**，2026-12-22 Accepted）：`apps/desktop/src/services/export-html.ts` 动态 `import('@md-studio/export')` → `exportHtml`（真实 `createKatexMathRenderer`/`createShikiHighlighter`、Mermaid 渲染器、`editorSanitize()`、资源 loader 留 TS 注入）；R3-11 不切 export 生产路径、不新增 `host_export_render`/`host_md_parse`（52 条不变）；Tier 2/生产切换归 M4 另裁（B/C/D 留 M4 评估）。
> 2. **TS 导出支撑**：`apps/desktop/src/services/copy-as-html.ts`（`renderDocument`，imageMode link）；`export-html.ts:2-8`/`export-assets.ts:1`/`widget-registry.ts:23` 的类型（`AssetLoader`/`DiagramRenderer`/`ExportArtifact`/`ExportHtmlOptions`/`ExportResult`/`ResolvedTheme`/`Sanitizer` 等）。
> 3. **oracle 载体**：`crates/export/tests/oracle/gen.oracle.test.ts` 生成 export 快照（34/34 契约输入 + 端到端 0 diff）。
>
> **不删、不改名、不裁整篇**。Rust `fye-export`（`crates/export`）Tier 1 是等价/对照能力（fake 渲染器；`export_html(markdown, &ExportOptions)` 经 trait 注入），**不接生产**；Tier 2（真实 KaTeX/Shiki/Mermaid、CSS/主题 token 归属）与生产路径切换归 M4 另裁（ADR-0004）。详见 `docs/status/r4-6-import-audit.md`。
