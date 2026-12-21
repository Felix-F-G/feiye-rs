# ADR-0003: 编辑期同步 helper 的 TS 边界（新仓草案）

- **状态**：draft（M0 草案；Lead 2026-12-21 同意按 **A** 作为 M2 基线；Accepted 待 R2-1 前评审）
- **日期**：2026-12-21
- **Deciders**：Architect 起草；Lead（Chief）2026-12-21 裁定「按 A 作为 M2 基线」
- **关联旧仓 ADR**：0001（包边界与两条解析路线）、0007（widget 投影引用解析）、0010（行内高亮）、0024（HTML→MD 粘贴转换）
- **相关文档**：[crate-boundaries](../architecture/crate-boundaries.md) §5.4/§5.8、[ADR README](README.md) §3.5、R2-1/R2-3/R2-4

## Context

旧 `packages/markdown-core` 是 4,633 LOC 的纯 TS 包，同时承担两类职责：

1. **整篇解析/AST/大纲/TOC/搜索索引/导出 AST**：供导出、大纲、跨文件搜索、索引使用（旧仓 `packages/markdown-core/src/{parse,outline,search,links,footnotes,table,frontmatter,html}.ts`）。
2. **编辑期同步 helper**：旧 `editor-core`/`widgets` 在**每键同步路径**上从 `@md-studio/markdown-core` 取运行时函数（非仅类型），例如：
   - `projection.ts`：`parseFragmentWithReferences`、`scanInlineMath`、`mathBlockTex`（widget 片段投影，逐键）；
   - `decorations.ts`：`parseFragment`、`imageWidthOf`、`isHtmlCommentOnly`、`isMathBlockSource`、`normalizeLinkLabel`、`scanInlineHtml`、`scanInlineMath`、`unescapeMarkdownText`；
   - `scan.ts`：`parseFrontMatter`、`maskCodeRegions`、`htmlUnclosedTags`、`splitMathSegments`、`createLinkReferenceIndex`、`collectLinkDefinitionsFromTree`、`linkReferenceSignature`、`buildFootnotesFromText`；
   - `find.ts`：`parseDocument`（整篇 remark，仅查找面板触发、按 doc 串 memo，`find.ts:131-137`）、`parseTableSource`、`collectSearchTargets`、`compileMatcher`、`searchTargets`；
   - `commands.ts`：`isHtmlCommentOnly`；`context-menu.ts`/`table-edit.ts`：`parseTableSource`、`performTableSurgery`、`locateTableCell`；`supersub.ts`：`scanInlineMath`；`preview-image-resize.ts`：`parseFragment`、`imageWidthOf`、`serializeImage`；
   - `packages/widgets/src/render/html.ts`：`lines`、`scanFenceRanges`；`image.ts`：`imageWidthOf`；`widgets/registry/instance.ts` 等只取 `MdNode`/`FootnoteIndex` 类型。

这些调用不能改走异步 Tauri `invoke`（逐键跨进程会改行为与延迟；widget 片段投影逐块发 IPC 不可行）。因此 `markdown-core` 迁 Rust 时必须拆开两类职责，不能整包删 TS。

## Decision

1. **A 方案为 M2 基线**（Lead 2026-12-21 裁定）：**整篇解析/AST/大纲/TOC/搜索索引/导出 AST 迁 Rust**（`fye-md-core`/`fye-export`）；**编辑期同步 helper 与 widget 片段投影留 TS**，作为「渲染支撑面」。
2. **「M2 生产路径无 TS core」口径改写为**：**整篇解析（导出/大纲/TOC/搜索索引/跨文件搜索）与导出/搜索/索引无 TS core；编辑期同步 helper 允许 TS（本 ADR 定案）**。编辑期 find 的 `parseDocument`（`find.ts:131-137`，按 doc 串 memo、仅查找面板触发）归「编辑期同步 helper」，是 TS 侧唯一保留的整篇 remark 解析调用点，登记为渲染支撑面，**不计入「生产路径 TS core」**。
3. **编辑期同步 helper 清单（留 TS）**：`parseFragment`、`parseFragmentWithReferences`、`mathBlockTex`、`scanInlineMath`、`scanInlineHtml`、`isHtmlCommentOnly`、`isMathBlockSource`、`normalizeLinkLabel`、`unescapeMarkdownText`、`imageWidthOf`、`serializeImage`、`parseFrontMatter`、`maskCodeRegions`、`htmlUnclosedTags`、`splitMathSegments`、`createLinkReferenceIndex`、`collectLinkDefinitionsFromTree`、`linkReferenceSignature`、`buildFootnotesFromText`、`parseTableSource`、`performTableSurgery`、`locateTableCell`、`collectSearchTargets`、`compileMatcher`、`searchTargets`、`lines`、`scanFenceRanges`、`parseDocument`（编辑期 find 用）；类型 `MdNode`/`BlockInfo`/`BlockKind`/`FootnoteIndex`/`LinkReference` 等。**归属**：留在 `packages/editor-core`/`packages/widgets` 或保留一个瘦 `packages/markdown-core` 子集——目录归属由 R2-1 实施票定，但**函数/类型单源仍在 TS**。
4. **Rust 不复制这些 helper**：`fye-md-core` 不复制编辑期同步 helper；TS 不新增整篇解析的第三份实现。`html-to-markdown.ts`（turndown）按 ADR-0024 优先留 TS。
5. **类型单源（草案）**：`MdNode`/`BlockInfo`/`BlockKind` 等编辑期类型定义权仍在 TS 侧（旧 ADR-0001「定义权在 markdown-core」由保留的 TS 子集承接）；Rust `fye-md-core` 的对应类型为**同形镜像**，不反向生成 TS。若 R2-1 实测证明 TS 子集无法承载（或 WASM 方案胜出），再改本 ADR。
6. **语义对齐**：TS 侧保留的 remark 解析/helper 与 Rust `fye-md-core` 是两份实现，必须以旧 TS 作 oracle 差分到 0（R2-5：fixture/属性测试，含 CRLF/BOM/编码边界）；**不允许**整篇解析在 TS 与 Rust 长期双实现而不差分。TS 侧的 `compileMatcher`/`searchTargets` 与 Rust 跨文件搜索匹配同语义、差分钉住。
7. **迁移**：M2 后旧 `packages/markdown-core` 保留为编辑期同步 helper 子集（或把 helper 移入 `editor-core`/`widgets`，由 R2-1 票面定），整篇解析/AST/大纲/TOC/搜索索引/导出 AST 部分由 Rust 接管后删除；旧 TS core 先作 oracle，差分 0 后删对应整篇解析部分。**不允许**整篇解析在 TS 与 Rust 双实现长期并存（oracle 只作测试）。
8. **演进**：若 M6 性能实测显示 WASM 更优，另立 ADR 评估把编辑期 helper 迁 WASM；本 ADR 不预设、不承诺。
9. **与 M1 临时 TS 基线（R1-9）的关系**：M1 期间 `packages/host`、`packages/markdown-core`、`packages/export` 作为临时 TS 基线存在（Frontend/Editor-UI 维护；`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护），**R2 用 `fye-md-core`/`fye-export` 替换、M4 用 Rust host 替换后删除**；本 ADR 的「编辑期同步 helper 留 TS」是长期渲染支撑面，与 R1 临时基线不是同一件事，不要混为一谈（临时基线删掉后，helper 仍按本 ADR 留 TS）。

## Consequences

- R2-1/R2-2/R2-3/R2-4 验收口径：整篇解析/导出/搜索/索引与旧 TS 差分 0；编辑期 helper 单测保留在 TS 侧。
- 「M2 生产路径无 TS core」按 Decision 2 解释（Lead 2026-12-21 同意）；R2-6 关票时按此口径。
- 待定：helper 的最终目录归属（`packages/editor-core` vs 保留瘦 `packages/markdown-core`），R2-1 票面定；写区表届时由 Architect 更新（`AGENTS.md`）。
- `MdNode`/`BlockInfo` 的 TS 类型定义权随 helper 留 TS；Rust 镜像 + 差分测试（R2-5）。若 R2-1 需要迁移类型定义权，先改本 ADR。
- 旧仓 ADR-0001「两条解析路线」在本仓的对应：lezer（编辑期块扫描/装饰）+ TS remark 子集（编辑期 find/投影）+ Rust md-core（导出/大纲/TOC/搜索索引/跨文件搜索）。三者的块模型语义对齐由 R2-5 差分钉住。

## Alternatives considered

- **B：`md-core` 编 WASM 供渲染层同步调用**：单一实现，但引入 WASM 构建/体积/性能不确定性；M6 再评估（**待验证**），M2 不采用。
- **C：在 lezer 侧重写投影/表格手术**：改行为（投影与表格手术的 remark 语义必须逐项复刻），不可取。
- **保持旧仓整包 TS**：`md-core` 不迁，M2 的「整篇解析/导出/搜索/索引迁 Rust」目标落空。否。
