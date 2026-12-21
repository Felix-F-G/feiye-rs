# ADR-0003 评审意见与实施清单（Rust Core 草案，供 Architect 合入）

- **状态**：**评审已裁定（Architect 2026-12-21：D1–D9 除 D8 外按本草案建议采纳）**；本文件保留作过程档。
  **未改 `0003-sync-helpers-boundary.md` 原文**——合入文本（Decision 2/3/4/5/7 + Consequences + 修订记录 + 状态转 Accepted）
  与 `docs/adr/README.md`/`crate-boundaries.md` 同步由 Architect 落；以合入后的 ADR-0003 为准。
- **评审对象**：`docs/adr/0003-sync-helpers-boundary.md`（draft）、`docs/adr/README.md` §3.5、
  `docs/architecture/crate-boundaries.md` §5.4/§5.7/§5.8、`docs/tickets/R2-1..R2-6`
- **方法**：通读 ADR + 对 `packages/editor-core`、`packages/widgets`、`packages/host`、`apps/desktop`、
  `packages/export` 的 `@md-studio/markdown-core` 运行时 import 做全量扫描（2026-12-21，R1-9 临时 TS 基线），
  逐函数核对消费点；差分方案见 [`crates/md-core/docs/oracle-diff.md`](../../crates/md-core/docs/oracle-diff.md)。
- **结论**：**同意 A 作为 M2 基线**（整篇解析/导出/搜索/索引迁 Rust；编辑期同步 helper 留 TS）。
  Decision 1/4/6/8/9 同意；**Decision 2/3/5/7 需修订措辞/补清单**（§2），未决项建议决议见 §4。

## 1. 评审结论摘要

1. A 方案成立：helper 的运行时调用点在 `editor-core`/`widgets`/`apps/desktop` 的同步路径上（逐文件证据见 §3），
   不能改异步 IPC；整篇解析/导出/大纲/TOC 是 Rust 的合理边界。
2. ADR 的 helper 清单基本准确，但**有遗漏**：`decodeCharacterReference`（`decorations.ts` 运行时用）、
   `buildOutline`/`headingIds` 在 `apps/desktop/src/editor/anchor-link.ts` 与 `packages/host/src/outline.ts` 的调用、
   `normalizeLinkLabel` 在 `export/render-document.ts` 与 `parse.ts` 的调用；`apps/desktop` 直连
   `parseDocument` 的调用点不止 `find.ts`（§2.D2、§3）。
3. **M0 骨架与 ADR-0003 Decision 4（Rust 不复制编辑期 helper）有 3 处张力**：`parse.rs::parse_fragment`、
   `table.rs`（`split_table_row`/`parse_table_source`）、`search.rs`（单文件源码搜索接口）；R2-1 实施时要删/改（§2.D4、§4）。
4. **oracle 依赖 TS 基线**：R2 期间不能提前删 TS 整篇解析/导出源码（生成器要用它产快照）；TS 基线裁剪/删除
   放在 R2-5 收口（整篇解析/导出差分全绿之后），与 ADR Decision 7 的「差分 0 后删」一致，但需写明时序（§2.D7）。
5. 差分目录归属建议：生成器 + 快照归 **Rust Core 写区** `crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`；
   输入夹具仍归 QA `tests/fixtures/**`；不新建 `tests/oracle/**` 写区（§4）。

## 2. 逐条评审意见

| Decision | 意见 | 说明 / 建议修订 |
|---|---|---|
| 1（A 为基线） | **同意** | 与 §3 扫描结果一致；B（WASM）留 M6、C 否，均同意 |
| 2（口径改写 + 「find.ts 是唯一保留调用点」） | **同意口径，需改「唯一」措辞** | `parseDocument` 在 TS 侧实际有 6 处调用：`editor-core/find.ts:134`（查找面板、按 doc 串 memo）；`apps/desktop/editor/anchor-link.ts`（锚点跳转兜底，同步、一次性）；`apps/desktop/services/copy-as-html.ts`（复制为 HTML，一次性、动态 import export）；`packages/host/outline.ts`（outline worker，R2-3 迁 Rust 后删除）；`packages/export/src/index.ts:9` 与 `render-document.ts`（R2-4 生产路径裁决前保留）。另 `packages/host/search-engine.ts` 用 `compileMatcher`（非 parseDocument）。建议改为「R2 完成后保留的整篇解析调用点清单：`find.ts`、`anchor-link.ts`（+ `copy-as-html.ts` 随 R2-4 裁决）；`outline` worker 与 `export` 生产路径迁走后删除」，删掉「唯一」 |
| 3（helper 清单 + 目录归属） | **同意清单，需补漏 + 定归属** | 补：`decorations.ts` 的 `decodeCharacterReference`；`anchor-link.ts` 的 `headingIds`/`parseDocument`；`host/outline.ts` 的 `buildOutline`/`parseDocument`（R2-3 迁走）；`export/render-document.ts` 的 `buildFootnotes`/`buildOutline`/`headingIds`/`normalizeLinkLabel`（R2-4 前保留）。**目录归属建议**：R2 期间保留 `packages/markdown-core` 整包（oracle + M1 临时基线，不裁剪）；R2-5 收口时裁剪为瘦 helper 子集（只留 helper + 类型，整篇解析/导出 AST 部分删除）；**改名 `packages/md-edit-helpers` 另立 R2-6/R3 小票**（涉及 editor-core/widgets 的 import、`vitest.config.ts`/`tsconfig.json`/dependency-cruiser 跨写区改动，不与 R2 差分混做） |
| 4（Rust 不复制 helper） | **同意，但 M0 骨架需清理** | 见 §2.D4 详述：`parse_fragment`、`table.rs` 应删；`search.rs` 改匹配半边；`normalize_link_label`/`unescape_markdown_text`/frontmatter 校验/脚注文本扫描属**双边语义原语**（Rust 内部实现，非复制编辑期 helper 调用路径），以 oracle 快照/向量钉住 |
| 5（类型单源：TS 单源 + Rust 镜像） | **同意，需补「AST JSON 形状契约源」** | `MdNode`/`BlockInfo`/`BlockKind`/`FootnoteIndex`/`LinkReference` 等编辑期类型定义权在瘦 TS 包；Rust 同形镜像、不反向生成 TS。**补充**：AST JSON（mdast）形状的契约源 = oracle 快照（旧 TS remark 输出）；Rust `ast.rs` 镜像它；`ParsedDocument` 含 `frontMatter` 字段（旧 TS 已有，Rust M0 缺，R2-1 补）；`data`（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）建议纳入镜像（0 diff 优先）；如 R2-1 裁定不纳入，须进 `known-deviations.json` 并写理由，不得默认剔除 |
| 6（语义对齐，oracle 差分到 0） | **同意** | 方案见 oracle-diff.md：TS 生成快照 → Rust 测试读快照对比；0 diff；`known-deviations.json` 默认空；`compileMatcher`/`searchTargets` 用「TS 生成 targets + 查询集 → Rust 匹配半边输出 hits」差分 |
| 7（迁移：旧 TS core 先作 oracle，差分 0 后删整篇解析部分） | **同意，需明确时序** | **R2 期间不裁剪 `packages/markdown-core`/`packages/export`**（oracle 生成器依赖它们，且 R2-4 export oracle 内部调 `parseDocument`）；R2-5 全绿后一次裁剪：`packages/markdown-core` 留 helper 子集（删 parseDocument/outline/links AST 路线/footnotes AST 路线等整篇解析部分）、`packages/export` 按 R2-4 裁决删/留；**不要**在 R2-1 一开始就删 TS 源码 |
| 8（WASM 留 M6） | **同意** | 不预设、不承诺 |
| 9（与 R1-9 临时基线的关系） | **同意** | 补充：临时基线在 R2 期间同时是 oracle 载体；删除时机 = R2-4/R2-5 完成之后（不是 R2-1 开工时）；helper 子集是长期渲染支撑面，与临时基线两件事 |

### 2.D4 M0 骨架与 Decision 4 的 3 处张力（R2-1 实施时处理）

| M0 骨架 | 现状 | 问题 | 建议（R2-1 实施票） |
|---|---|---|---|
| `crates/md-core/src/parse.rs::parse_fragment` | Rust 版片段解析（`Inline` 单节点） | `parseFragment`/`parseFragmentWithReferences` 是编辑期 helper（`projection.ts`/`decorations.ts`/`preview-image-resize.ts`），ADR 定留 TS；Rust 不复制 | **删除** Rust `parse_fragment` 及导出；Rust 内部行内解析保持私有 |
| `crates/md-core/src/table.rs` | `split_table_row`/`is_table_delimiter_row`/`parse_table_source`（+ 测试） | `parseTableSource`/`performTableSurgery`/`locateTableCell` 是编辑期 helper（`context-menu.ts`/`table-edit.ts`/`mode-switch-restore.ts`/`find.ts`），留 TS；Rust 没有生产消费者（AST 表格节点由解析器产出；导出表格渲染消费 AST；搜索 targets 抽取留 TS） | **删除** `table.rs` 及导出（或降为私有、只保留解析器/导出需要的表格结构辅助）；R2-2 的「表格对齐」= AST `table`/`tableRow`/`tableCell` 节点 + `BlockInfo` 表格块（`align`/`columns`）+ 导出表格 HTML（R2-4）。若 R2-3 决定 `collectSearchTargets` 迁 Rust，再恢复源码级表格扫描并同步改 ADR |
| `crates/md-core/src/search.rs` | 单文件源码级 `search(text, query, opts)`（M0 占位） | `collectSearchTargets`/`compileMatcher`/`searchTargets` 是编辑期 helper，留 TS；Rust 需要的是「匹配半边」供 R4-2 `crates/search` 复用（crate-boundaries §2「search 的匹配半边随 md-core 落地」） | R2-3 改公共 API 为 target-based（`SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult` 与 TS 同形；输入 targets JSON + query/options → hits）；不实现 `collectSearchTargets`；oracle 用 TS 生成的 targets（`search` 快照） |

**双边语义原语**（不是「复制 helper」）：`normalizeLinkLabel`（含 NFC）、`unescapeMarkdownText`（含 HTML 实体）、
front matter 块界 + YAML 校验/`data`、脚注文本扫描（引用/定义遮蔽）、行内/块内解析用的 `lines`/围栏/HTML 注释判断。
这些原语同时被 TS helper 与 Rust 整篇解析路径需要；Rust 内部实现同语义，用 oracle 向量/快照钉住（§3 表「双边原语」行）。
证据：旧 TS 的 `parse.ts` 自己也 import `normalizeLinkLabel`（`parse.ts:17`）、`parseFrontMatter`/`maskFrontMatter`
（`parse.ts:19`）、`image-width.ts` 的 `spliceImageWidths`（`parse.ts:20`）——它们不是「只给编辑期用」的纯 helper。

## 3. 可执行清单（旧仓函数/文件 → 消费点证据 → 处置）

图例：**Rust** = 迁 `fye-md-core`/`fye-export`，有 oracle 快照；**TS** = 留编辑期同步 helper（不迁 Rust）；
**双边原语** = Rust 内部实现同语义（非复制编辑期调用路径），以 oracle 向量/快照钉住；**TS 基线** = R2 期间保留作 oracle，
R2-5 后按裁决裁剪/删除。

### 3.1 `packages/markdown-core/src/parse.ts`

| 函数/类型 | 运行时消费点（证据） | 处置 | 差分 |
|---|---|---|---|
| `parseDocument` | `editor-core/find.ts:134`（memo）；`host/outline.ts:83`（outline worker）；`apps/desktop/editor/anchor-link.ts`；`apps/desktop/services/copy-as-html.ts:15`；`export/index.ts:9`、`export/render-document.ts` | **Rust**（`ParsedDocument { ast, blocks, version, text, frontMatter }`）；上述 TS 调用点：outline worker 随 R2-3 迁 Rust；`find`/`anchor-link`/`copy-as-html`/export 保留 TS（R2-4 裁决 copy-as-html） | `parse` 快照（ast/blocks/version/frontMatter） |
| `parseFragment` | `editor-core/decorations.ts`、`preview-image-resize.ts` | **TS**（编辑期 helper） | — |
| `parseFragmentWithReferences` | `editor-core/projection.ts` | **TS** | — |
| `parseFragment`/`parseFragmentWithReferences` 的 `FragmentDefs`/`FragmentFootnotes` 类型 | `projection.ts` | **TS**（类型单源） | — |
| `MdNode`（`Image/InlineMath/Math/Code/Html/Table`） | `widgets/render/index.ts`、`editor-core/widget-api.ts` 等（类型） | **TS 单源 + Rust 镜像** | parse 快照含节点 JSON |
| `ParsedDocument`/`ParseDocumentOptions` 类型 | `export/types.ts`、`editor-core/find.ts` 等 | **TS 单源 + Rust 镜像** | parse 快照 |
| `parseDocument` 内部：`spliceImageWidths`（`image-width.ts`）、`remarkHighlight`（`highlight.ts`）、`remarkSupersub`（`supersub.ts`）、`mergeUnclosedHtml`、`maskFrontMatter` | `parse.ts:11-20,105-108,450-465` | **Rust 必须复现**（AST 的 `highlight`/`subscript`/`superscript` 节点、`data.hName`/`hProperties`/`hChildren`、`data.mdImageWidth`、未闭合 HTML 合并、front matter 等长遮蔽） | parse 快照 |

### 3.2 `blocks.ts` / `outline.ts`

| 函数/类型 | 消费点（证据） | 处置 | 差分 |
|---|---|---|---|
| `BlockKind`/`BlockAttrs`/`BlockInfo`/`BlockAlign` 类型 | `editor-core` 多处（`code-lang.ts`、`context-menu.ts`、`edit.ts`、`find.ts`、`decorations.ts`、`scan.ts`、`preview.ts`、`mouse-selection.ts`、`preview-chunks.ts`、`table-scroll-guard.ts`） | **TS 单源 + Rust 镜像**（`blocks.rs`） | parse 快照 `blocks`；JSON 字段 `kind/from/to/depth/attrs` |
| 块扫描（`parse.ts::scan`，产 `blocks`） | 同上 | **Rust**（R2-2：全量块、容器 `depth`） | parse 快照 `blocks` |
| `buildOutline` | `export/render-document.ts`；`host/outline.ts:83`（outline worker） | **Rust**（R2-3）；TS 侧 `host/outline.ts` 随 R2-3 迁 Rust；`export` 侧 R2-4 裁决 | `outline` 快照 |
| `headingIds` | `export/render-document.ts`；`apps/desktop/editor/anchor-link.ts` | **Rust**（R2-3）；`anchor-link.ts` 兜底保留 TS helper（R3 可改查 Rust outline 结果）；export 侧 R2-4 | `outline` 快照 `headingIds` |
| `OutlineNode` 类型 | `export/walk.ts`、`host/outline.ts` | **TS 单源 + Rust 镜像** | `outline` 快照 |
| `buildOutline` 的层级归一化/空标题占位/重复 `-1`/纯标点 `section` | `outline.ts` | **Rust**（R2-3） | `outline` 快照（含合成用例） |
| `github-slugger@2.0.0` | `outline.ts` | **Rust 自实现**（R2-2 完整 Unicode 口径差分） | `outline` 快照 + 重名/中文/emoji 用例 |

### 3.3 `links.ts`

| 函数/类型 | 消费点（证据） | 处置 | 差分 |
|---|---|---|---|
| `normalizeLinkLabel` | `editor-core/decorations.ts`（运行时）；`export/render-document.ts:105`（脚注定义）；`parse.ts:17,362,370`（引用解析） | **TS helper + Rust 双边原语**（Rust 内部需要；含 NFC） | `primitives/vectors.json`（`normalizeLinkLabel`） |
| `unescapeMarkdownText` | `editor-core/decorations.ts`（运行时） | **TS helper + Rust 双边原语**（Rust 解析链接定义时可能需要；含 HTML 实体） | `primitives/vectors.json`（`unescapeMarkdownText`） |
| `decodeCharacterReference`（`char-ref.ts`） | `editor-core/decorations.ts`（运行时）；`links.ts` 内部 | **TS helper + Rust 双边原语**（R2-2；Rust 候选依赖未实测） | `primitives` 向量可扩展 |
| `buildLinkReferences` / `collectLinkDefinitions`（AST 路线） | 目前仅测试/`links.test.ts`、`parse.test.ts`、`scan.test.ts` 对照；生产无直接调用（export 用 AST 节点直接渲染；`normalizeLinkLabel` 用于脚注） | **Rust**（R2-2 全文档链接模型对齐；export/搜索可复用）；TS 保留 `buildLinkReferencesFromTree` 路线 | `links` 快照（`definitions`/`references`） |
| `buildLinkReferencesFromTree` / `collectLinkDefinitionsFromTree` / `createLinkReferenceIndex` / `linkReferenceSignature` | `editor-core/scan.ts:15,18,121,131,736`；`editor-core/projection.ts`（`createLinkReferenceIndex`? 见 import 列表） | **TS**（编辑期 lezer 路线） | — |
| `LinkDefinition`/`LinkReference`/`LinkReferenceOptions` 类型 | `editor-core/scan.ts`、`decorations.ts`、`projection.ts`；`export`（`LinkReference` 类型） | **TS 单源 + Rust 镜像** | `links` 快照 |

### 3.4 `footnotes.ts`

| 函数/类型 | 消费点（证据） | 处置 | 差分 |
|---|---|---|---|
| `buildFootnotes(ast, { text, onWarning })`（AST 路线） | `export/render-document.ts:8,211`（脚注索引/编号/告警） | **Rust**（R2-2；AST 路线 + 内部文本扫描） | `footnotes` 快照 `ast` 路线 |
| `buildFootnotesFromText` / `scanFootnoteRefs`（文本路线） | `editor-core/scan.ts:14,108,722`（编辑期逐键） | **TS**（编辑期 helper）；Rust 内部文本扫描为双边原语 | `footnotes` 快照 `text` 路线（可选交叉核验） |
| `FootnoteDef`/`FootnoteRef`/`FootnoteIndex`/`FootnoteWarning`/`FootnoteOptions` 类型 | `editor-core/scan.ts`、`decorations.ts`、`preview.ts`；`widgets/render/footnotes.ts`；`export/render-document.ts` | **TS 单源 + Rust 镜像** | `footnotes` 快照 |

### 3.5 `frontmatter.ts` / `table.ts` / `search.ts`

| 函数/类型 | 消费点（证据） | 处置 | 差分 |
|---|---|---|---|
| `parseFrontMatter` | `editor-core/scan.ts:22`（逐键）；`apps/desktop/editor/frontmatter-warning.ts:16` | **TS helper + Rust 双边原语**（Rust `parse_document` 返回 `frontMatter`：块界 + YAML `valid`/`data`/`error`） | `parse` 快照 `frontMatter`；Rust YAML 候选库未实测 |
| `maskFrontMatter` | `parse.ts` 内部 | **TS**；Rust 解析器内部等长遮蔽/跳过 | `parse` 快照 |
| `splitTableRow` / `isTableDelimiterRow` / `parseTableSource` / `locateTableCell` / `performTableSurgery` | `editor-core/context-menu.ts`、`table-edit.ts:28`、`mode-switch-restore.ts:35`、`find.ts` | **TS**（全部编辑期 helper） | 不迁 Rust（`table.rs` 删除，见 §2.D4） |
| `collectSearchTargets` / `searchTargets` / `compileMatcher` / `escapeRegExp` | `editor-core/find.ts`（targets/targets）；`host/search-engine.ts:24`（`compileMatcher`，跨文件搜索，R4-2 迁 Rust）；`editor-core/scan.ts` 等 | **TS**（编辑期 helper）；Rust 只做匹配半边（R2-3） | `search` 快照（TS targets + 查询集 → Rust hits） |

### 3.6 其余 `markdown-core` 文件

| 文件/函数 | 消费点（证据） | 处置 |
|---|---|---|
| `math.ts`：`isMathBlockSource`/`mathBlockTex`/`scanInlineMath`/`splitMathSegments` | `editor-core/decorations.ts`、`projection.ts`、`supersub.ts`、`scan.ts` | **TS**（编辑期 helper）；Rust 不复制（AST math 节点由解析器产出） |
| `html.ts`：`htmlUnclosedTags`/`isHtmlCommentOnly`/`maskCodeRegions`/`scanInlineHtml` | `editor-core/commands.ts:17`、`decorations.ts`、`scan.ts` | **TS**；Rust 解析器内部处理 HTML 块/注释，不导出同名 helper |
| `regions.ts`：`lines`/`scanFenceRanges`/`scanHtmlBlockRegions` | `widgets/render/html.ts:15`（`lines`/`scanFenceRanges`）；`footnotes.ts` 文本路线用 `scanHtmlBlockRegions` | **TS**；Rust 内部行切分 `text.rs::lines` 为私有实现 |
| `image-width.ts`：`imageWidthOf`/`serializeImage` | `editor-core/decorations.ts`、`preview-image-resize.ts:26`；`widgets/render/image.ts:8` | **TS**；`spliceImageWidths` 的 AST 效果由 Rust 解析器复现（`parse` 快照） |
| `highlight.ts`：`remarkHighlight` | `parse.ts` 内部（AST 解析管线） | **Rust 解析器复现**（`highlight` 节点 + `data.hName:"mark"`）；不是编辑期 helper |
| `supersub.ts`（markdown-core）：`remarkSupersub` | `parse.ts` 内部（AST 解析管线） | **Rust 解析器复现**（`subscript`/`superscript` + `data.hName`）；编辑期 `scanInlineMath` 留 TS |
| `html-to-markdown.ts`（turndown） | `packages/markdown-core/html-to-markdown` 子路径（ADR-0024） | **TS**（优先留 TS；R2 不迁） |
| `micromark-shim.ts`、`joplin-turndown-plugin-gfm.d.ts` | 包内实现细节 | **TS** |

### 3.7 `packages/export`（R2-4）

| 函数/文件 | 消费点（证据） | 处置 |
|---|---|---|
| `exportHtml`/`renderDocument`/`walk`/`composeHtml`/`assets`/`print`/`katex`/`shiki`/`errors`/`types` | `apps/desktop/services/export-html.ts`（动态 import）；`apps/desktop/services/copy-as-html.ts`（动态 import） | **R2-4 裁定生产路径**；R2 期间 TS 基线保留作 oracle；Rust `fye-export` 以 export 快照对齐（Tier 1 profile；Tier 2 待 R2-4 spec） |
| `copy-as-html.ts` 的 `parseDocument` + TS export | `apps/desktop/services/copy-as-html.ts:15` | 随 R2-4 生产路径裁决：若 Rust 成为唯一生产路径，同步改走 Rust；否则留 TS 渲染支撑 |
| widget 渲染（`widgets/render`：KaTeX/Mermaid/DOMPurify/HTML 沙箱） | `export/walk.ts`、`render-document.ts` | **TS 保留**（§5.5）；Rust export 不复制；Tier 1 用 fake 渲染器，Tier 2 待 R2-4 |

### 3.8 其他 TS 消费点（`apps/desktop` / `packages/host`）

| 调用点 | 函数 | 处置 |
|---|---|---|
| `apps/desktop/src/editor/anchor-link.ts:16` | `headingIds`、`parseDocument`（锚点跳转兜底） | R2 后保留为 TS 渲染支撑 helper（一次性、同步）；R3 可改为查 Rust outline 结果，不阻塞 R2；登记进 ADR「保留调用点」 |
| `apps/desktop/src/editor/frontmatter-warning.ts:16` | `parseFrontMatter` | **TS helper**（状态栏提示） |
| `packages/host/src/outline.ts:19` | `buildOutline`、`parseDocument`（outline worker） | **R2-3 迁 Rust**（worker 改调 Rust outline；TS 实现删除） |
| `packages/host/src/search-engine.ts:24` | `compileMatcher`（跨文件搜索） | **R4-2 迁 Rust**（`crates/search`）；R2-3 落 Rust 匹配半边；R2 期间 TS 保留 |

## 4. 未决项与建议决议（请 Lead/Architect 拍板）

| # | 未决项 | 选项 | 建议 | 需谁 |
|---|---|---|---|---|
| 1 | helper 最终目录归属 | (a) 保留瘦 `packages/markdown-core`；(b) 移入 `editor-core`/`widgets`；(c) 改名 `packages/md-edit-helpers` | **(a) 瘦 `packages/markdown-core`**（R2 期间不裁剪，R2-5 收口裁剪为 helper 子集）；改名 (c) 另立 R2-6/R3 小票，不与 R2 差分混做 | Architect/Lead |
| 2 | `MdNode`/`BlockInfo` 类型单源 | (a) TS 单源 + Rust 镜像；(b) Rust 单源 + 生成 TS；(c) 双份手写 | **(a)**；补充：AST JSON 形状契约源 = oracle 快照；`ParsedDocument.frontMatter` 补进 Rust 镜像；`data` 字段默认纳入镜像（不纳入须进白名单） | Architect/Lead |
| 3 | 差分目录归属 | (a) `crates/*/tests/oracle/**`；(b) `tests/fixtures/oracle/**`；(c) `tests/oracle/**` 新写区 | **(a)**（Rust Core 写区；输入夹具仍 `tests/fixtures/**` QA；不新建写区） | Architect/Lead |
| 4 | `crates/outline` 是否 M2 建 | (a) 建 `crates/outline`；(b) 先落 `fye-md-core::outline`，M4 拆 | **(b)**（crate-boundaries §2 已允许；R2-3 票面写区保持 `crates/md-core/**`，避免 Cargo.toml/写区协调） | Lead |
| 5 | R2-3「搜索索引」口径 | (a) 迁 `collectSearchTargets`+`searchTargets`+`compileMatcher` 全部；(b) 只迁匹配半边（`compileMatcher`/`searchTargets` 语义），targets 抽取留 TS | **(b)**（与 ADR-0003 Decision 3/6、crate-boundaries「匹配半边随 md-core 落地」一致）；请 Lead 在 R2-3 票面写清 | Lead/Architect |
| 6 | M0 骨架的 `parse_fragment`/`table.rs`/`search.rs` | (a) 删/改（§2.D4）；(b) 保留并改 ADR | **(a)**；R2-1 删 `parse_fragment`、`table.rs`，`search.rs` 改匹配半边；R2-2「表格对齐」按 AST/块/导出表格口径 | Rust Core + Lead |
| 7 | R2 期间 TS 基线删除时机 | (a) R2-1 立即裁剪；(b) 保留到 R2-5 收口 | **(b)**（oracle 生成器依赖；R2-4 export oracle 内部调 `parseDocument`） | Lead/Architect |
| 8 | export 生产路径 / Tier 2 | (a) TS 生成（Rust 只做对齐/可选）；(b) Rust 生成（widget HTML 从哪来待解） | **R2-4 spec 裁定**；本轮只冻结 Tier 1 profile（fake 渲染器） | Lead/Architect/Rust Core |
| 9 | `copy-as-html.ts` 调用点 | (a) 留 TS export；(b) 随生产路径迁 Rust | **随 R2-4 裁决**；R2 期间留 TS 渲染支撑 | Lead/Architect |
| 10 | ADR-0003 Accepted 时机 | — | 本评审草案提交后，Architect 合入 §2 修订（D2/D3/D5/D7）+ 把状态改 Accepted；R2-1 开工前完成 | Architect/Lead |

## 5. 建议 ADR-0003 修订文本（供 Architect 合入，不直接改原文）

> 以下为对 `0003-sync-helpers-boundary.md` 的**建议替换/追加**，不是已生效文本。

**Decision 2 建议替换为**：

> 2. **「M2 生产路径无 TS core」口径**：整篇解析（导出/大纲/TOC/搜索索引/跨文件搜索）与导出/搜索/索引无 TS core；编辑期同步 helper 允许 TS（本 ADR 定案）。TS 侧保留的整篇 `parseDocument` 调用点**清单**（R2 完成后）：`editor-core/find.ts`（查找面板，按 doc 串 memo）、`apps/desktop/editor/anchor-link.ts`（锚点跳转兜底，同步、一次性）；`apps/desktop/services/copy-as-html.ts` 随 R2-4 生产路径裁决；`packages/host/outline.ts`（outline worker）与 `packages/export` 的导出生产路径在 R2-3/R2-4 迁走后删除。以上均登记为渲染支撑面，不计入「生产路径 TS core」。

**Decision 3 建议追加**：

> 清单补充：`decodeCharacterReference`（`char-ref.ts`，`decorations.ts` 用）、`buildOutline`/`headingIds`（`anchor-link.ts` 兜底与 `host/outline.ts`，后者 R2-3 迁走）、`normalizeLinkLabel`（`export/render-document.ts`、`parse.ts` 内部）、`buildFootnotes`（`export/render-document.ts`，R2-4 前保留）。目录归属：R2 期间保留 `packages/markdown-core` 整包（oracle 载体）；R2-5 收口裁剪为瘦 helper 子集（helper + 类型，整篇解析/导出 AST 部分删除）；改名 `packages/md-edit-helpers` 另立 R2-6/R3 小票，不与 R2 差分混做。

**Decision 4 建议追加**：

> Rust `fye-md-core` 不复制编辑期 helper 的调用路径；M0 骨架中 `parse_fragment`、`table.rs` 的源码级表格扫描与 `search.rs` 的单文件源码搜索在 R2-1 删除/改为匹配半边（见 R2-1 实施票）。共享语义原语（`normalizeLinkLabel` 含 NFC、`unescapeMarkdownText` 含 HTML 实体、front matter 块界 + YAML 校验、脚注文本扫描、行切分/围栏判断）在 Rust 整篇解析路径内部实现，属双边语义原语，不算复制编辑期 helper；以 oracle 向量/快照差分钉住。

**Decision 5 建议追加**：

> AST JSON（mdast）形状的契约源是 oracle 快照（旧 TS remark 输出，`crates/md-core/tests/oracle/snapshots/parse`）；Rust `ast.rs` 为同形镜像，`ParsedDocument` 含 `frontMatter` 字段；`data` 字段（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）默认纳入镜像；如 R2-1 裁定不纳入，逐条进 `known-deviations.json`，不得默认剔除。

**Decision 7 建议追加时序**：

> R2 期间 `packages/markdown-core`/`packages/export` 整包保留（M1 临时 TS 基线 + oracle 载体；oracle 生成器依赖它们）；R2-1..R2-4 只把生产调用点切到 Rust；R2-5 全量差分 0 后再裁剪/删除 TS 整篇解析/导出部分（`packages/markdown-core` 留瘦 helper 子集；`packages/export` 按 R2-4 生产路径裁决）。**不得在 R2-1 开工时提前删 TS 源码**。

**Consequences 建议追加**：

- 差分目录：生成器/快照/白名单归 Rust Core 写区 `crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`；输入夹具归 QA `tests/fixtures/**`；方案见 `crates/md-core/docs/oracle-diff.md`。
- 搜索：Rust 只承接匹配半边（`compileMatcher`/`searchTargets` 语义）；`collectSearchTargets` 留 TS；R2-3 票面按此写清。
- `crates/outline`：M2 不建，先落 `fye-md-core::outline`/`toc`；M4 再拆（crate-boundaries §2）。
- export 生产路径与 Tier 2（真实 KaTeX/Shiki/Mermaid、CSS/主题 token）由 R2-4 spec 裁定；`copy-as-html.ts` 随该裁决。

## 6. 风险与未验证

- **未验证**：oracle 全量 Rust 对齐（R2-1..R2-4）；Rust 侧 YAML/NFC/HTML 实体库选型（均未实测）；export Tier 2 与生产路径（R2-4 裁定）。
- **已实测**（本轮，见 oracle-diff.md §10）：oracle 生成器 25 例 176 快照、两次生成逐字节一致；`oracle_diff_smoke` 2 passed（`fixture-basic` 已建模子集 `mismatches=[]`，`known_gaps=["[UNMODELED_NODE:html]"]`）。
- **风险**：R2 期间 TS 基线同时是 oracle，任何对 TS 基线的「顺手修复」会改 oracle 口径——改基线必须重生成快照并在同票说明；helper 裁剪/改名若与 R2 差分混做会放大 diff 噪声，故建议另票。
- **风险**：`parse` 快照体积（`all-syntax` 单文件 179 KB；总计 1.3 MB/176 文件）；若后续增长影响审阅，可改紧凑 JSON（需同步改规范与生成器）。
