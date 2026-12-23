# @md-studio/markdown-core

> **M4 定位（R4-6，2026-12-23；Architect 标注，只改文档/注释不改逻辑）**
>
> 本包是 **M1 临时 TS 基线**（R1-9 迁入，旧仓 `HEHY/src/packages/markdown-core`，行为 = 1.12.2 @ `ff6d0453`），**不是**「瘦 helper 子集」，**不改名**（`md-edit-helpers` 只是 R2 提案/旧仓叫法的临时名，新仓无此包）。当前仍承担：
>
> 1. **编辑期同步 helper**（每键同步路径，ADR-0003 D3；`editor-core` 18 个模块 + `editor-core/find.ts` 的 `parseDocument`/`collectSearchTargets`/`compileMatcher`/`searchTargets`）：`parseFragment`、`parseFragmentWithReferences`、`scanInlineMath`、`mathBlockTex`、`scanInlineHtml`、`isHtmlCommentOnly`、`isMathBlockSource`、`normalizeLinkLabel`、`unescapeMarkdownText`、`decodeCharacterReference`、`imageWidthOf`、`serializeImage`、`parseFrontMatter`、`maskCodeRegions`、`htmlUnclosedTags`、`splitMathSegments`、`createLinkReferenceIndex`、`collectLinkDefinitionsFromTree`、`linkReferenceSignature`、`buildFootnotesFromText`、`parseTableSource`、`performTableSurgery`、`locateTableCell`、`collectSearchTargets`、`compileMatcher`、`searchTargets`、`lines`、`scanFenceRanges` 等。
> 2. **browser/e2e 腿与 TS 导出的整篇解析**：`outline.worker.ts` → `packages/host/src/outline.ts`（`parseDocument`+`buildOutline`）；`packages/export`（**ADR-0004 A 默认**：export 生产继续 TS `@md-studio/export`，真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS）；`apps/desktop/src/editor/anchor-link.ts` 兜底（`headingIds`，`OutlineData.flat` 不含空标题 `#section` id）；`apps/desktop/src/services/copy-as-html.ts`；`apps/desktop/src/editor/frontmatter-warning.ts`（`parseFrontMatter`）。
> 3. **oracle 载体**：`crates/md-core/tests/oracle/gen.oracle.test.ts` 以本包生成 `parse`/`outline`/`links`/`footnotes`/`search` 等 34 例快照；`primitives` 向量。
>
> **不删整篇解析/导出 AST**（ADR-0003 Decision 13，2a 保留 browser/e2e 腿：browser/e2e 腿 + ADR-0004 A 的 TS 导出 + D2 保留调用点仍消费 `parseDocument`/`collectSearchTargets`/`parseTableSource`/`buildOutline` 等；删整篇的前置 = browser 腿退役 + Tier 2 切 Rust 导出 + `find.ts`/anchor 兜底切 Rust，现状不成立 → 不判/延后）。Rust 侧 `fye-md-core` 是等价镜像（R2-1..R2-4 oracle 0 diff），**不复制编辑期 helper**。
>
> **M4 修订（ADR-0003，2026-12-23）**：`collectSearchTargets` 由留 TS 改为**迁 Rust**（R4-2 选 A：`crates/md-core` 新增同语义 `collect_search_targets`，旧 TS 生成 targets 作 oracle 34 例 0 diff；**TS `collectSearchTargets` 仍留 TS**——`find.ts` 编辑期查找 + browser 腿 + oracle 生成器）。R4-2 跨文件搜索引擎语义（targets vs 旧行级 `scanTexts`）待 Lead 拍板（`docs/status/r4-2-search-targets.md` §5 P1）；**本包不删任何函数**。详见 `docs/status/r4-6-import-audit.md`。
