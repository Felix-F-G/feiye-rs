# ADR-0003: 编辑期同步 helper 的 TS 边界

- **状态**：**Accepted**（2026-12-21；Lead 2026-12-21 同意按 **A** 作为 M2 基线；Rust Core R2-1 前置评审 `01477c7` 已合入，评审记录 [`0003-review-rust-core.md`](0003-review-rust-core.md) 保留作过程档）
- **日期**：2026-12-21
- **Deciders**：Architect 起草并合入裁定；Lead（Chief）2026-12-21 同意 A 为 M2 基线；Rust Core 评审（R2-1 前置）
- **关联旧仓 ADR**：0001（包边界与两条解析路线）、0007（widget 投影引用解析）、0010（行内高亮）、0024（HTML→MD 粘贴转换）
- **相关文档**：[crate-boundaries](../architecture/crate-boundaries.md) §5.4/§5.8、[ADR README](README.md) §3.5、[oracle 差分方案](../../crates/md-core/docs/oracle-diff.md)、R2-1/R2-3/R2-4

## Context

旧 `packages/markdown-core` 是 4,633 LOC 的纯 TS 包，同时承担两类职责：

1. **整篇解析/AST/大纲/TOC/搜索索引/导出 AST**：供导出、大纲、跨文件搜索、索引使用（旧仓 `packages/markdown-core/src/{parse,outline,search,links,footnotes,table,frontmatter,html}.ts`）。
2. **编辑期同步 helper**：旧 `editor-core`/`widgets` 在**每键同步路径**上从 `@md-studio/markdown-core` 取运行时函数（非仅类型），例如：
   - `projection.ts`：`parseFragmentWithReferences`、`scanInlineMath`、`mathBlockTex`（widget 片段投影，逐键）；
   - `decorations.ts`：`parseFragment`、`imageWidthOf`、`isHtmlCommentOnly`、`isMathBlockSource`、`normalizeLinkLabel`、`scanInlineHtml`、`scanInlineMath`、`unescapeMarkdownText`、`decodeCharacterReference`（`decorations.ts:13,1345`）；
   - `scan.ts`：`parseFrontMatter`、`maskCodeRegions`、`htmlUnclosedTags`、`splitMathSegments`、`createLinkReferenceIndex`、`collectLinkDefinitionsFromTree`、`linkReferenceSignature`、`buildFootnotesFromText`；
   - `find.ts`：`parseDocument`（整篇 remark，仅查找面板触发、按 doc 串 memo，`find.ts:131-137`）、`parseTableSource`、`collectSearchTargets`、`compileMatcher`、`searchTargets`；
   - `commands.ts`：`isHtmlCommentOnly`；`context-menu.ts`/`table-edit.ts`：`parseTableSource`、`performTableSurgery`、`locateTableCell`；`supersub.ts`：`scanInlineMath`；`preview-image-resize.ts`：`parseFragment`、`imageWidthOf`、`serializeImage`；
   - `packages/widgets/src/render/html.ts`：`lines`、`scanFenceRanges`；`image.ts`：`imageWidthOf`；`widgets/registry/instance.ts` 等只取 `MdNode`/`FootnoteIndex` 类型。

**`parseDocument` 在 TS 侧不止 `find.ts`**（Rust Core 评审实测，2026-12-21；新仓 R1-9 基线）：

| 调用点 | 说明 | R2 后处置 |
|---|---|---|
| `packages/editor-core/src/find.ts:134` | 查找面板，按 doc 串 memo | 保留（编辑期同步 helper） |
| `apps/desktop/src/editor/anchor-link.ts:16,38` | 锚点跳转兜底（`headingIds`+`parseDocument`），同步、一次性 | 保留为渲染支撑 helper（R3 可改查 Rust outline 结果） |
| `apps/desktop/src/services/copy-as-html.ts:15,59` | 复制为 HTML（一次性、动态 import export） | 随 R2-4 生产路径裁决 |
| `packages/host/src/outline.ts:19,81,83` | outline worker（`buildOutline`+`parseDocument`）；**仍留 TS**（browser/worker 腿 `outline-model.ts`/`outline.worker.ts` 使用；R2-3 只迁 Rust 引擎，未删 TS 模块） | 保留（browser/e2e 腿支撑；裁剪归 R4-6，见 Decision 13） |
| `packages/export/src/index.ts:9,38`、`render-document.ts` | 导出生产路径（R2-4 前保留） | 随 R2-4 生产路径裁决 |

**`parse.ts` 自身也 import 编辑期 helper 同名函数**：`normalizeLinkLabel`（`parse.ts:17`）、`htmlUnclosedTags`/`maskCodeRegions`（`:18`）、`parseFrontMatter`/`maskFrontMatter`（`:19`）、`spliceImageWidths`（`:20`）——它们不是「只给编辑期用」的纯 helper，是**双边语义原语**（Rust 整篇解析路径内部也要同语义实现，见 Decision 4）。

这些调用不能改走异步 Tauri `invoke`（逐键跨进程会改行为与延迟；widget 片段投影逐块发 IPC 不可行）。因此 `markdown-core` 迁 Rust 时必须拆开两类职责，不能整包删 TS。

## Decision

1. **A 方案为 M2 基线**（Lead 2026-12-21 裁定）：**整篇解析/AST/大纲/TOC/搜索索引/导出 AST 迁 Rust**（`fye-md-core`/`fye-export`）；**编辑期同步 helper 与 widget 片段投影留 TS**，作为「渲染支撑面」。
2. **「M2 生产路径无 TS core」口径改写为**：**整篇解析（导出/大纲/TOC/搜索索引/跨文件搜索）与导出/搜索/索引无 TS core；编辑期同步 helper 允许 TS（本 ADR 定案）**。TS 侧保留的整篇 `parseDocument` 调用点**清单**：`editor-core/find.ts`（查找面板，按 doc 串 memo）、`apps/desktop/src/editor/anchor-link.ts`（锚点跳转兜底，同步、一次性）、`apps/desktop/src/services/copy-as-html.ts`（复制为 HTML）；**`packages/export` 的导出生产路径（`services/export-html.ts` 动态 import `@md-studio/export`）在 M3/M4 前端切 Rust core 之前也属 TS 渲染支撑面**；`packages/host/src/outline.ts` **仍留 TS**（浏览器/worker 腿 `outline-model.ts`/`outline.worker.ts` 使用；R2-3 只迁 Rust 引擎，未删 TS 模块）。以上均登记为渲染支撑面，**不计入「生产路径 TS core」**；M2 出口「整篇解析/导出/搜索/索引无 TS core」按 ADR 口径指**Rust core 已具备并经 oracle 差分 0 证明的等价能力**（R2-1..R2-4），不指前端生产路径已切换（切换归 M3/M4）。**R3-11 口径（2026-12-22）**：「生产 import 不再引用 TS 整篇解析/导出」= **Tauri 真壳生产分支**不再调用；**browser/e2e 腿（内部测试腿，ADR-0006 定位更新）与编辑期同步 helper（本清单 + D3）保留 TS，不计入生产 import**。`find.ts`/`anchor-link.ts` 兜底/`frontmatter-warning.ts` 按本 ADR 留 TS。
3. **编辑期同步 helper 清单（留 TS）**：`parseFragment`、`parseFragmentWithReferences`、`mathBlockTex`、`scanInlineMath`、`scanInlineHtml`、`isHtmlCommentOnly`、`isMathBlockSource`、`normalizeLinkLabel`、`unescapeMarkdownText`、`decodeCharacterReference`、`imageWidthOf`、`serializeImage`、`parseFrontMatter`、`maskCodeRegions`、`htmlUnclosedTags`、`splitMathSegments`、`createLinkReferenceIndex`、`collectLinkDefinitionsFromTree`、`linkReferenceSignature`、`buildFootnotesFromText`、`parseTableSource`、`performTableSurgery`、`locateTableCell`、`collectSearchTargets`、`compileMatcher`、`searchTargets`、`lines`、`scanFenceRanges`、`parseDocument`（调用点见 Decision 2）、`buildOutline`/`headingIds`（`anchor-link.ts` 兜底与 `host/outline.ts`，后者 R2-3 迁走；`export/render-document.ts` R2-4 前保留）、`buildFootnotes`（`export/render-document.ts`，R2-4 前保留）；类型 `MdNode`/`BlockInfo`/`BlockKind`/`FootnoteIndex`/`LinkReference` 等。**归属**：R2 期间保留 `packages/markdown-core` 整包（M1 临时 TS 基线 + oracle 载体，**不裁剪**）；**裁剪（瘦 helper 子集）延后到 M3/M4 前端切 Rust core 之后另票**（2026-12-22 裁定，见 Decision 7：此刻前端生产路径仍 import `@md-studio/markdown-core`，R2-5 裁剪会直接破前端 build/单测）；届时只留 helper + 类型（整篇解析/导出 AST 部分删除）；改名归 R4-6（重定，见 Decision 13：browser/e2e 腿保留时 `md-edit-helpers` 名不副实；涉及 `editor-core`/`widgets` 的 import、`vitest.config.ts`/`tsconfig.json`/dependency-cruiser 跨写区改动，**不与 R2 差分混做**）。**函数/类型单源仍在 TS**。
4. **Rust 不复制编辑期 helper 的调用路径；M0 骨架清理（R2-1 实施）**：
   - `crates/md-core/src/parse.rs::parse_fragment`：**删除**（`parseFragment`/`parseFragmentWithReferences` 留 TS）；Rust 内部行内解析保持私有。
   - `crates/md-core/src/table.rs`：`split_table_row`/`is_table_delimiter_row`/`parse_table_source` **删除**（或降为私有、只保留解析器/导出需要的表格结构辅助）；`parseTableSource`/`performTableSurgery`/`locateTableCell` 是编辑期 helper，留 TS；Rust 没有生产消费者（AST 表格节点由解析器产出；导出表格渲染消费 AST；搜索 targets 抽取留 TS）。若 R2-3 决定 `collectSearchTargets` 迁 Rust，再恢复源码级表格扫描并同步改本 ADR。
   - `crates/md-core/src/search.rs`：单文件源码级 `search(text, query, opts)` 改为 **target-based 匹配半边**（`SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult` 与 TS 同形；输入 targets JSON + query/options → hits；**不实现 `collectSearchTargets`**；oracle 用 TS 生成的 targets）。
   - **双边语义原语**（不是「复制 helper」）：`normalizeLinkLabel`（含 NFC）、`unescapeMarkdownText`（含 HTML 实体）、`decodeCharacterReference`（R2-2；Rust 候选依赖未实测）、front matter 块界 + YAML 校验/`data`、脚注文本扫描（引用/定义遮蔽）、行切分/围栏/HTML 注释判断。它们同时被 TS helper 与 Rust 整篇解析路径需要；Rust 内部实现同语义，以 oracle 向量/快照钉住（`primitives/vectors.json` 等）。
   - `html-to-markdown.ts`（turndown）按 ADR-0024 优先留 TS；R2 不迁。
5. **类型单源**：`MdNode`/`BlockInfo`/`BlockKind`/`FootnoteIndex`/`LinkReference` 等编辑期类型定义权在瘦 TS 包（旧 ADR-0001「定义权在 markdown-core」由保留的 TS 子集承接）；Rust `fye-md-core` 为**同形镜像**，不反向生成 TS。**补充**：AST JSON（mdast）形状的契约源 = **oracle 快照**（旧 TS remark 输出，`crates/md-core/tests/oracle/snapshots/parse`）；Rust `ast.rs` 镜像它。`ParsedDocument` 含 `frontMatter` 字段（旧 TS `parse.ts:40-57` 已有；Rust M0 `ParsedDocument` 缺 `frontMatter` 与 `version`，R2-1 补）。`data` 字段（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）**默认纳入镜像**；如 R2-1 裁定不纳入，逐条进 `known-deviations.json` 并写理由，**不得默认剔除**。若 R2-1 实测证明 TS 子集无法承载（或 WASM 方案胜出），再改本 ADR。
6. **语义对齐（oracle 差分到 0）**：方案见 [`crates/md-core/docs/oracle-diff.md`](../../crates/md-core/docs/oracle-diff.md)——TS 生成快照 → Rust 测试读快照结构深比较；**容差 0**；`known-deviations.json` 默认 `[]`，新增条目须 `{kind, case, jsonPath?, reason, ticket, approvedBy}`（`approvedBy` = Lead/Architect 评审），无「跳过」；`compileMatcher`/`searchTargets` 用「TS 生成 targets + 查询集 → Rust 匹配半边输出 hits」差分。**搜索口径**：Rust 只承接**匹配半边**（`compileMatcher`/`searchTargets` 语义，供 R4-2 `crates/search` 复用）；`collectSearchTargets` 不迁 Rust（R2-3 票面写清，Lead 落票）。**不允许**整篇解析在 TS 与 Rust 长期双实现而不差分。
7. **迁移时序（2026-12-22 修订）**：**R2 期间不裁剪/不删 `packages/markdown-core`/`packages/export` 整包**（M1 临时 TS 基线 + oracle 载体；oracle 生成器依赖它们，R2-4 export oracle 内部调 `parseDocument`）；R2-1..R2-4 只把生产调用点切到 Rust；**R2-5 全量差分 0 后不裁剪**——截至 R2-4 收口（parse/outline/links/footnotes/toc/search/export 全 25/25 0 diff），前端生产路径仍 import TS `@md-studio/markdown-core`（`anchor-link.ts`、`copy-as-html.ts`，与编辑期 helper 同一包）和 `@md-studio/export`（`services/export-html.ts`、`copy-as-html.ts` 动态 import），**R2-5 裁剪会直接破前端 build/单测**；Rust core 尚未接进前端生产（归 M3/M4）。故 **R2-5 只做属性测试/全量 oracle 收口/白名单审计；TS 基线裁剪延后到 M3/M4 前端切 Rust core 之后另票**，届时 `packages/markdown-core` 裁为瘦 helper 子集、`packages/export` 是否保留按 M3/M4 生产路径裁决；**M2 出口「TS 基线裁剪」项记为「延后（M3/M4 另票，不判）」**（不谎称已做，也不阻塞 M2 关票）。**不得在 R2-1 开工时提前删 TS 源码**；**不允许**整篇解析在 TS 与 Rust 长期双实现而不差分（oracle 只作测试；前端切 Rust 前，TS 与 Rust 并存属过渡，须在 M3/M4 切换票内收口）。**browser/e2e 腿保留 TS 基线作测试支撑**（2026-12-22）：`outline-model.ts`/`outline.worker.ts` 用 `packages/host/src/outline.ts`、`search-service.ts` 用 `search-engine.ts`、`packages/markdown-core` 的 `parseDocument`/`buildOutline`/`headingIds`/links/footnotes/search targets 与 `packages/export` TS 渲染在 browser/e2e 腿仍被使用；**R4-6 裁剪以 browser/e2e 腿去留为前提**——保留（推荐；R3-9 122 e2e 依赖）则整篇解析/导出不删、R4-6「瘦 helper 子集」口径需重定；要删须先让 browser/e2e 腿退役或改走非 TS 路径（另行裁定）。
8. **演进**：若 M6 性能实测显示 WASM 更优，另立 ADR 评估把编辑期 helper 迁 WASM；本 ADR 不预设、不承诺。
9. **与 M1 临时 TS 基线（R1-9）的关系**：M1 期间 `packages/host`、`packages/markdown-core`、`packages/export` 作为临时 TS 基线存在（Frontend/Editor-UI 维护；`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护），**R2 用 `fye-md-core`/`fye-export` 替换、M4 用 Rust host 替换后删除**；**R2 期间临时基线同时是 oracle 载体**，删除时机 = **M3/M4 前端切 Rust core 之后另票**（2026-12-22 修订；不是 R2-1 开工时，也不是 R2-5 收口时——R2-5 不裁剪）；本 ADR 的「编辑期同步 helper 留 TS」是长期渲染支撑面，与 R1 临时基线不是同一件事（临时基线删掉后，helper 仍按本 ADR 留 TS）。
10. **`crates/outline`**：M2 不建；`outline`/`toc` 先落 `fye-md-core`（R2-3，票面写区保持 `crates/md-core/**`），M4 再拆（crate-boundaries §2）。
11. **export 生产路径 / Tier 2（2026-12-22 定）**：R2-4 已按固定 profile 完成 Tier 1（R2-4 25/25；R2-5 扩例 34/34，契约输入 + 端到端 0 diff；KaTeX/Shiki/Mermaid 留 TS 注入）；**生产路径仍由 TS 生成**（`services/export-html.ts` 动态 import `@md-studio/export`；`copy-as-html.ts` 同），`fye-export` 作为已验证等价能力保留、**不接生产**。**R3-11 不切 export 生产路径、不新增 `host_export_render`/`host_md_parse`（52 条不变）**（2026-12-22 裁定，见 [ADR-0004](0004-export-production-tier2.md) draft）：`fye-export` 只交付 Tier 1，真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS（`crates/export/README.md` §1/§5）；现在切会让渲染降级，违反「不降级渲染」。**export 生产切换的前置 = Tier 2 定案，归 M4 另裁**；R3-11 的 export 两项记「不判/延后（Tier 2 ADR 后另票）」。
12. **差分目录归属**：生成器/快照/白名单归 **Rust Core 写区** `crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`；输入夹具仍归 **QA** `tests/fixtures/**`；**不新建 `tests/oracle/**` 写区**（无需改 `AGENTS.md` 写区表）。
13. **R4-6 重定（2026-12-22 评审；Lead 提请；R4-6 票面由 Lead 落）**：在 **browser/e2e 腿保留**（推荐；R3-9 依赖）、**ADR-0004 A（export 生产仍 TS）**、**D2 保留调用点（`find.ts`/`anchor-link.ts` 兜底/`copy-as-html.ts`）** 前提下，`packages/markdown-core` 的 `parseDocument` 与 TS 导出仍被消费，**「只留编辑期 helper + 类型、删整篇解析/导出 AST 部分」不可达**。R4-6 改为「**browser/e2e 腿去留裁定 + 按裁定的 TS 基线裁剪/改名（不预设裁剪量）**，开工前重评 import 实况」：
    - **步骤 1：browser/e2e 腿去留裁定**（Lead/Architect/QA；输入：R3-9 122 e2e 等价覆盖是否仍依赖 browser 腿、Tauri 集成腿自动化能力）：保留（推荐）→ 2a；退役/改走非 TS 路径 → 2b。
    - **2a（browser/e2e 腿保留，推荐）**：`packages/markdown-core`/`packages/export` **不删整篇解析/导出**（browser/e2e 腿 + ADR-0004 A 的 TS 导出生产 + 本 ADR D2 的 `find.ts`/anchor 兜底/copy-as-html 仍消费）；R4-6 只做：① 标注「测试/渲染支撑」边界（README/注释/依赖规则；`packages/markdown-core` 不再称「瘦 helper 子集」）；② 删确无消费死代码（开工前逐函数 import 审计列清单；无则记 0）；③ **不改名 `md-edit-helpers`**（名不副实；保留 `markdown-core` 或改 `md-ts-baseline`；改名须同步 import/alias/tsconfig/vitest/dependency-cruiser；`md-edit-helpers` 仅在 2b 裁掉整篇后适用）。
    - **2b（browser/e2e 腿退役/改走非 TS 路径）**：先确认 e2e 等价覆盖由 Tauri 集成腿等承担（R3-9/R4 另票）；可删仅 browser 腿消费的 `packages/host/src/outline.ts`/`search-engine.ts` 等；`packages/markdown-core` 仍须保留 `find.ts`/anchor 兜底/`frontmatter-warning`/TS 导出（ADR-0004 A）所需函数；**「删整篇解析/导出 AST 部分」只在 Tier 2 切 Rust 导出 + `find.ts`/anchor 兜底也切 Rust 后才成立**（否则不删）；改名 `md-edit-helpers` 仅在真正只剩 helper 时。
    - **R4-6 验收（建议，票面由 Lead 改）**：① browser/e2e 腿去留裁定落档（含理由/输入）；② 按裁定的裁剪/改名清单 + import 实况审计；③ 不删仍被消费的整篇解析/导出（删前逐函数证明无消费）；④ `packages/export` 按 ADR-0004/Tier 2 结果处置（A 下保留）；⑤ 若改名：import/alias/tsconfig/vitest/dependency-cruiser 同步；⑥ `pnpm check` 绿；⑦ 清单与证据落档。
    - **不判/延后**：删整篇解析/导出 AST 部分（前置：browser 腿退役 + Tier 2 切 Rust 导出 + `find.ts`/anchor 兜底切 Rust；不满足则记「不判 + 理由」）。

## Consequences

- R2-1/R2-2/R2-3/R2-4 验收口径：整篇解析/导出/搜索/索引与旧 TS 差分 0；编辑期 helper 单测保留在 TS 侧。
- 「M2 生产路径无 TS core」按 Decision 2 解释（Lead 2026-12-21 同意；2026-12-22 修订为：Rust core 具备等价能力并经 oracle 34/34（R2-5 扩例）证明，不指前端生产路径已切换）；R2-6 关票时按此口径。
- **M2 出口「TS 基线裁剪」= 延后（M3/M4 另票，不判）**（2026-12-22 裁定；M2-scope §5 出口项 6 同步）；TS 基线在 M2 结束时不裁剪，M3/M4 前端切 Rust core 后另票裁剪/删除。
- **待定/另票**：helper 最终目录归属 = 瘦 `packages/markdown-core`（**R2 期间与 M2 后整包保留；裁剪延后到 M3/M4 前端切 Rust core 之后另票**，2026-12-22 裁定）；**R4-6 重定（Decision 13）**：browser/e2e 腿保留 + ADR-0004 A 下整篇解析/导出不删，R4-6 = browser 腿去留裁定 + 按裁定裁剪/改名（不预设裁剪量）；`md-edit-helpers` 改名仅在真正只剩 helper 时适用（2b），否则保留 `markdown-core` 或改 `md-ts-baseline`；写区表届时由 Architect 更新（`AGENTS.md`）。
- `MdNode`/`BlockInfo` 的 TS 类型定义权随 helper 留 TS；Rust 镜像 + oracle 快照差分（R2-5）。若 R2-1 需要迁移类型定义权，先改本 ADR。
- 旧仓 ADR-0001「两条解析路线」在本仓的对应：lezer（编辑期块扫描/装饰）+ TS remark 子集（编辑期 find/投影）+ Rust md-core（导出/大纲/TOC/搜索索引/跨文件搜索）。三者的块模型语义对齐由 R2-5 差分钉住。
- **搜索**：Rust 只承接匹配半边（`compileMatcher`/`searchTargets` 语义）；`collectSearchTargets` 留 TS；R2-3 票面按此写清（Lead 写区）。
- **`crates/outline`**：M2 不建，先落 `fye-md-core::outline`/`toc`；M4 再拆（crate-boundaries §2）。
- **export**：Tier 1 已在 R2-4 完成（34/34 0 diff，R2-5 扩例）；**R3-11 不切 export 生产路径**（真实 KaTeX/Shiki/Mermaid/DOMPurify/asset loader 留 TS；Tier 2 未定，现在切会降级渲染）；不新增 `host_export_render`/`host_md_parse`；生产路径切换与 Tier 2 归 M4 另裁（ADR-0004 draft）；R3-11 的 `export-html.ts`/`copy-as-html.ts` 两项记「不判/延后」。
- **R3-11 口径（2026-12-22）**：`anchor-link.ts` 快路径用 outline 数据（R3-2 后即 Rust `host_outline_build`）；**兜底 `headingIds`/`parseDocument` 留 TS**（`OutlineData.flat` 不含空标题/纯标点标题的 `#section` id，`buildOutline` 按设计不进树；`anchor-link.ts:37-44` 用 `headingIds` 兜底）；`frontmatter-warning.ts` 的 `parseFrontMatter` 留 TS helper；`packages/host/src/outline.ts`/`search-engine.ts` 仍被 browser/e2e 腿使用，**R3-11 不删 TS 整篇部分**；`search-engine.ts` 消费点切 Rust 归 R4-2（跨文件搜索 Rust 接线归 R4-2；R3-2 不接 `search.*`，R3-5 U18 先回归浏览器/worker 腿）。
- **差分目录**：`crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`（Rust Core）；输入夹具 `tests/fixtures/**`（QA）；不新建 `tests/oracle/**`。
- **风险**：R2 期间 TS 基线同时是 oracle，任何对 TS 基线的「顺手修复」会改 oracle 口径——改基线必须重生成快照并在同票说明；helper 裁剪/改名若与 R2 差分混做会放大 diff 噪声，故另票。
- **风险**：`parse` 快照体积（`all-syntax` 单文件 179 KB；总计 1.3 MB/176 文件）；若后续增长影响审阅，可改紧凑 JSON（需同步改规范与生成器）。

## Alternatives considered

- **B：`md-core` 编 WASM 供渲染层同步调用**：单一实现，但引入 WASM 构建/体积/性能不确定性；M6 再评估（**待验证**），M2 不采用。
- **C：在 lezer 侧重写投影/表格手术**：改行为（投影与表格手术的 remark 语义必须逐项复刻），不可取。
- **保持旧仓整包 TS**：`md-core` 不迁，M2 的「整篇解析/导出/搜索/索引迁 Rust」目标落空。否。

## 修订记录

- **2026-12-21 初版 draft**：A 方案为 M2 基线（Lead 2026-12-21 同意）；`MdNode`/`BlockInfo` 类型单源、helper 目录归属、差分目录为未决项。
- **2026-12-21 Accepted（合入 Rust Core R2-1 前置评审 `01477c7`；评审记录 `0003-review-rust-core.md`）**：D1–D9 除 D8 外采纳——D2 改为「保留调用点清单」（删「唯一」）；D3 补漏 `decodeCharacterReference`/`buildOutline`/`headingIds`/`normalizeLinkLabel`/`buildFootnotes` + 目录归属（R2 期间整包保留；**「R2-5 裁剪为瘦 helper 子集」已被下方 2026-12-22 修订取代为延后 M3/M4 另票**；改名另票）；D4 补 M0 骨架清理（删 `parse_fragment`/`table.rs`、`search.rs` 改匹配半边）+ 双边语义原语；D5 补 AST JSON 契约源 = oracle 快照、`ParsedDocument.frontMatter`（及 `version`）补进 Rust 镜像、`data` 默认纳入镜像；D6 补搜索匹配半边口径；D7 补时序（R2 期间不裁剪 TS 基线，R2-5 全绿后一次裁剪——**裁剪时机已被 2026-12-22 修订取代**）；D9 补临时基线 = oracle 载体、删除时机 R2-4/R2-5 之后（**同上被取代**）；D10 补 `crates/outline` M2 不建；D11 补 export Tier 1/Tier 2 与 `copy-as-html` 随 R2-4；D12 补差分目录归属。D8（WASM）维持 M6 评估。差分方案见 `crates/md-core/docs/oracle-diff.md`（原型已实测：25 例 176 快照、两次生成逐字节一致、`oracle_diff_smoke` 2 passed）。
- **2026-12-22 修订（R2-5 收口前，Lead 提请）**：**TS 基线裁剪从 R2-5 延后到 M3/M4 前端切 Rust core 之后另票**。依据：R2-1..R2-4 已完成（parse/outline/links/footnotes/toc/search/export 全 25/25 0 diff；workspace 219 passed），但前端生产路径仍 import `@md-studio/markdown-core`（`anchor-link.ts`、`copy-as-html.ts`）与 `@md-studio/export`（`export-html.ts`、`copy-as-html.ts` 动态 import），R2-5 裁剪会破前端 build/单测；Rust core 未接进前端生产（归 M3/M4）。改 Decision 3/7/9/11 与 Consequences：R2-5 只做属性测试/全量 oracle 收口/白名单审计；裁剪与 `packages/md-edit-helpers` 改名另票（M3/M4）；M2 出口「TS 基线裁剪」记「延后（不判）」；「M2 生产路径无 TS core」按「Rust core 具备等价能力并经 oracle 证明」口径；export 生产路径暂仍 TS（R2-4 Tier 1 已过，Tier 2/切换归 M3/M4）。
- **2026-12-22 修订（R3-2/R3-11 口径，Frontend 提请）**：① **R3-11 口径**：「生产 import 不再引用 TS 整篇解析/导出」= Tauri 真壳生产分支；browser/e2e 腿（内部测试）与编辑期同步 helper 保留 TS，不计入；② `anchor-link.ts` 快路径走 Rust outline、**兜底留 TS `headingIds`/`parseDocument`**（`OutlineData.flat` 不含空标题 `#section` id）；`frontmatter-warning.ts` 留 TS helper；③ `packages/host/src/outline.ts`/`search-engine.ts` 仍被 browser/e2e 腿使用，R3-11 不删 TS 整篇部分，删除/裁剪归 R4-6 且以 browser/e2e 腿去留为前提；④ **R3-11 不切 export 生产路径、不新增 command**（Tier 2 未定，真实渲染器留 TS；见 ADR-0004 draft），R3-11 的 export 两项记「不判/延后」；⑤ 搜索 Rust 接线归 R4-2（R3-2 不接 `search.*`）。
- **2026-12-22 修订（R4-6 重定，Lead 提请）**：R4-6 改为「browser/e2e 腿去留裁定 + 按裁定的 TS 基线裁剪/改名（不预设裁剪量），开工前重评 import 实况」；在 browser/e2e 腿保留 + ADR-0004 A（export 生产 TS）+ D2 保留调用点前提下，`parseDocument`/TS 导出仍被消费，**「只留编辑期 helper + 类型、删整篇解析/导出 AST 部分」不可达**；2a（保留）只做测试/渲染支撑边界标注、死代码审计、改名（不改 `md-edit-helpers`）；2b（退役）可删仅 browser 腿消费的 `outline.ts`/`search-engine.ts` 等，整篇解析/导出仍须保留（除非 Tier 2 切 Rust 导出 + find/anchor 兜底也切 Rust）；详见 Decision 13。
- **2026-12-22 R3-11 落码（`ab89baa`）**：anchor 快路径数据源 = Rust `host_outline_build`（R3-2 接线：`host_outline_build` → `outline.build` → `App.tsx:770` → `outline.flat`）；兜底 `headingIds`/`parseDocument` 留 TS；3 条对拍单测（Rust `OutlineData` 直喂快路径且 `text` 空仍命中；Rust `flat` 不含空标题 `#section` → TS `headingIds` 兜底；大纲滞后 → TS 兜底不变）；Tauri 生产分支唯一 Rust parse 消费点 = `host_outline_build`；不判/延后项（export/copy-as-html、search、frontmatter、helper、browser 腿）逐条登记 `apps/desktop/README.md` §10；无新增 command、52 条不变、TS 整篇不删。

## M4 修订（2026-12-23）

> 依据：`docs/status/r4-decisions.md` ②（R4-2 搜索 targets：**A**）③（R4-6：**2a 保留 browser/e2e 腿**）；分析/设计见 `docs/status/r4-2-search-targets.md`、`docs/status/r4-6-import-audit.md`。**原 Decision 1–13 与 Consequences 原文一字不改；本节为追加修订，冲突处以本节为准。**

1. **D4 修订（搜索 targets 迁 Rust）**：`collectSearchTargets` 由「留 TS、Rust 不实现」改为——
   - **Rust 在 `crates/md-core` 实现同语义 `collect_search_targets(text, &ParsedDocument) -> Vec<SearchTarget>`**（R4-2 选 A；与 `search_targets` 匹配半边同模块/同类型）；旧 TS 生成 targets 作 oracle（现有 34 例 `search` 快照 `expected.targets`，0 diff；`known-deviations` 0）；R2-1 删掉的**源码级表格扫描**在 `crates/md-core` 内部恢复（仅服务 targets 抽取，不作为编辑期 helper 导出；即 D4 第 2 条预留的「若迁 Rust 再恢复」）。
   - **TS `collectSearchTargets` 仍留 TS、不删**：`editor-core/find.ts`（编辑期同步查找，D2 保留调用点不变）+ browser/e2e 腿（`host/search-engine.ts` 的 `scanTexts` 用 `compileMatcher`，不用 targets）+ oracle 生成器（`gen.oracle.test.ts:204`）。D2/D3 的清单与「编辑期同步 helper 留 TS」不变。
   - `search_targets` 匹配半边不变（输入 targets 仍可是 TS 或 Rust 生成）；Rust 侧 `collect_search_targets` 不新增 command、不经 IPC 暴露（**纯能力/未来 in-doc find 用；R4-2 跨文件搜索不调用它**）。
   - **跨文件搜索语义（P1 裁定，Lead 2026-12-23）：A-2 保旧**——Tauri 跨文件搜索**保持旧 `scanTexts` 行级原文**（不改为 targets；与 browser/e2e 腿一致）：`crates/host/src/search.rs` 行级引擎补 `SEARCH_MAX_*`/取消/generation/进度/批/截窗；Rust `collect_search_targets` 仍落（oracle 34 例 0 diff）但 **R4-2 生产消费者 = 无**（仅纯能力/oracle/未来 in-doc find）；A-1（targets 渲染文本）不改；详见 `r4-2-search-targets.md` §5。
2. **D6 修订（搜索口径）**：`collectSearchTargets` 由「不迁 Rust（R2-3 票面写清）」改为「**迁 Rust（R4-2 选 A）**：`crates/md-core` 的 `collect_search_targets` 提供 targets 抽取能力（旧 TS 生成 targets 作 oracle 34 例 0 diff；**R4-2 跨文件搜索按 P1=A-2 保旧行级，不使用它**，留作未来 in-doc find 能力）；TS 保留调用点（`find.ts`/browser 腿/oracle 生成器）按 D2/D3；R2-3 票面『不迁』由本 M4 修订取代（R2-3 已关票，历史不改）」。匹配半边、oracle 差分、`known-deviations` 口径不变。**R4-2 的 `SEARCH_MAX_*`/取消/进度/批/截窗在跨文件引擎层（`crates/host` 行级引擎），与 targets 抽取正交**（`r4-2-search-targets.md` §4）。
3. **D13 落定（R4-6：2a 保留 browser/e2e 腿）**：按 `r4-decisions` ③，**2a 保留**——R4-6 范围 = **import 实况审计 + 边界标注（README/注释）+ 死代码候选（只列不改）**；**不改名 `md-edit-helpers`**（新仓 `packages/` 实际包名 `@md-studio/{editor-core,export,host,markdown-core,widgets,themes}`，无此包/无改名对象）；**不删整篇解析/导出**（browser/e2e 腿 + ADR-0004 A 的 TS 导出 + D2 保留调用点仍消费 `parseDocument`/`collectSearchTargets`/`parseTableSource`/`buildOutline` 等；删整篇不判/延后）。审计结论/证据/后续见 `docs/status/r4-6-import-audit.md`；**死代码候选 D1（`packages/host/src/node.ts` 及 Node-only 模块：无生产消费者、单测在用）需 Lead 裁定去留（建议保留 + README 标注）**。
4. **P1 落档（2026-12-23，Lead 裁定）**：跨文件搜索语义 = **A-2 保旧**（行级原文；与 browser/e2e 腿一致；`collect_search_targets` 仅纯能力/oracle；A-1 不改）。
5. **不变项**：D1（A 为基线）、D2（`parseDocument` 保留调用点清单）、D3（helper 清单）、D5（类型单源/AST JSON 契约源=oracle 快照/`ParsedDocument.frontMatter`/`version`/`data` 默认纳入）、D7/D9（TS 基线保留/裁剪延后）、D10（`crates/outline` M2 不建）、D11（export 生产按 ADR-0004 A）、D12（差分目录）均不变。

**修订记录（M4）**：2026-12-23 追加本节（R4-6/R4-2 设计，Architect）；依据 `r4-decisions.md` ②③。
- **2026-12-23 P1 落档**：Lead 裁定 **A-2 保旧**（Tauri 跨文件搜索保持旧 `scanTexts` 行级原文；`collect_search_targets` 仍落为纯能力/oracle，R4-2 生产消费者=无；引擎=`crates/host::search` 补 `SEARCH_MAX_*`/取消/generation/进度/截窗；A-1 不改）；同步 `docs/status/r4-2-search-targets.md` §5 与 `docs/adr/README.md` 索引。
