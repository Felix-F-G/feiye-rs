# R4-6 导入实况审计与边界标注建议（Architect，2026-12-23）

> 性质：**只读分析 + 文档**（未改产品码/根配置/CI/票面 Status；未跑 e2e）。
> 依据：`docs/status/r4-decisions.md` ③（2a 保留 browser/e2e 腿；R4-6 = import 实况审计 + 边界标注 + 死代码候选；不改名 `md-edit-helpers`；删整篇解析/导出不判/延后）、`docs/status/r4-readiness.md` §6、ADR-0003 Decision 2/3/7/13、ADR-0004（Accepted，A 为 M3/M4 默认）、`apps/desktop/README.md` §10（Frontend 的 R3-11 审计，可作对照）。
> 口径：**Tauri 真壳生产分支** vs **browser/e2e 腿（内部测试腿）** vs **编辑期同步 helper** vs **TS 导出（ADR-0004 A）** 分开计；`packages/markdown-core`/`packages/export`/`packages/host` 是 R1-9 临时 TS 基线（现 M4 仍保留）。

## 0. 结论（先看）

1. **2a 保留 browser/e2e 腿**（Lead 裁定 ③）：**不删整篇解析/导出**，**不改名**（新仓 `packages/` 实际包名是 `@md-studio/editor-core|export|host|markdown-core|widgets|themes`，**不存在 `md-edit-helpers` 包**——那是 R2 提案/旧仓叫法的临时名，2a 下无改名对象）。
2. **无「整篇删」空间**（逐函数 import 实况）：`markdown-core` 的 `parseDocument`（remark 版）被 `editor-core/find.ts` + `apps/desktop/src/editor/anchor-link.ts` + `services/copy-as-html.ts` + `packages/export/src/index.ts` + `packages/host/src/outline.ts` + oracle 生成器消费（**注意：editor-core 其余文件用的是 `editor-core/scan.ts` 的 lezer 版 `parseDocument`，不是 markdown-core 的**）；`markdown-core` 的运行时 helper 被 `editor-core` **18 个模块**（10 个运行时 import + 8 个仅类型）消费；`collectSearchTargets`/`compileMatcher`/`searchTargets` 被 `editor-core/find.ts` + `host/search-engine.ts`（browser 腿）消费；`parseTableSource` 被 `editor-core` 的 4 个模块消费（`context-menu`/`find`/`mode-switch-restore`/`table-edit`）；`performTableSurgery` 2 个；`buildOutline`/`headingIds` 被 export/anchor/outline 消费；`parseFrontMatter` 被 `scan.ts`/`frontmatter-warning` 消费；`packages/export` 在 ADR-0004 A 下仍是生产导出。**任何「把 markdown-core/export 裁成瘦 helper 子集」都会破 browser/e2e 腿或生产导出**（逐条证据见 §2）。
3. **真正可列为「死代码候选」的只有 `packages/host/src/node.ts` 这条 Node-only 子入口及其导出的 Node-only 模块**（`app-data-file`/`journal-file`/`settings-file`/`text-file`/`workspace-scan`/`workspace-node`/`search-node`/`serialize-queue`/`asset-roots`/`watch` 等）——**M4 当前无任何生产代码 import `@md-studio/host/node`**（旧 Electron main/worker 已消失）；但**测试直接有单测**（`search-node.test.ts`/`text-file.test.ts`/`workspace-node.test.ts`/`workspace-scan.test.ts`/`watch.test.ts`/`serial-queue.test.ts`/`asset-roots.test.ts`/`app-data.test.ts` 等）。**Lead 裁定（2026-12-23）：D1 保留 + README/头注标注，不删/不移（删/移另票）**；见 §4/§5。
4. **边界标注**：建议给 `packages/markdown-core`/`packages/export`/`packages/host` 的 README 与 3 处文件头加「M1 临时 TS 基线 / 测试-渲染支撑」定位句；具体文件与文案见 §5。全部为**文档/注释**级、不碰逻辑。
5. **不判/延后**：删整篇解析/导出 AST（ADR-0003 D13：前置 = browser 腿退役 + Tier 2 切 Rust 导出 + `find.ts`/anchor 兜底切 Rust；现状 2a 下永久不判，记理由）。

## 1. 包名与既有现状

| 包（目录） | `package.json` `name` | 定位（ADR/现状） |
|---|---|---|
| `packages/editor-core` | `@md-studio/editor-core` | 保留 TS（编辑期装饰/命令/查找/表格编辑） |
| `packages/widgets` | `@md-studio/widgets` | 保留 TS（KaTeX/Mermaid/Shiki/DOMPurify 渲染） |
| `packages/export` | `@md-studio/export` | **TS 导出生产**（ADR-0004 A）+ 编辑期/复制为 HTML 支撑 + oracle 载体 |
| `packages/host` | `@md-studio/host`（`exports`：`.` → `src/index.ts`，`./node` → `src/node.ts`） | 纯函数（设置/工作区/tabs/附件策略/路径/大纲/搜索引擎）；**browser/e2e 腿 + 编辑期/前端状态支撑**；`./node` 子入口无生产消费者（候选） |
| `packages/markdown-core` | `@md-studio/markdown-core`（`exports` 仅 `.`；子路径 `./html-to-markdown` 见 `paste-html.ts:28`） | **编辑期同步 helper + 整篇解析/大纲/链接/脚注/搜索 targets**；browser/e2e 腿 + TS 导出 + oracle 载体 |
| `themes/` | `@md-studio/themes` | 保留 TS（token 单源，ADR-0005） |
| `packages/md-edit-helpers` | — | **不存在**（R2 提案的改名目标/旧仓叫法；2a 下不改名） |

- 证据：`packages/*/package.json` 的 `name` 字段；`ls packages` = `editor-core export host markdown-core themes widgets`；`grep -rn "md-edit-helpers" packages apps --include=*.json` 0 命中（仅文档/ADR 提及）。

## 2. TS 基线消费面（逐函数，文件:行；非测试、非注释）

### 2.1 `@md-studio/markdown-core`（运行时 + 类型）

| 符号 | 消费点（文件:行） | 分支/性质 |
|---|---|---|
| `parseDocument`（remark 版） | `packages/editor-core/src/find.ts:14,134`（查找面板，doc 串 memo）；`packages/export/src/index.ts:9,38`；`packages/host/src/outline.ts:19,81`；`apps/desktop/src/editor/anchor-link.ts:23,38`；`apps/desktop/src/services/copy-as-html.ts:15,59`；oracle 生成器 `crates/md-core/tests/oracle/gen.oracle.test.ts` | 编辑期 helper（find）+ TS 导出 + browser/e2e 腿（outline） + D2 保留调用点 + oracle。**editor-core 其余 `parseDocument` 调用来自 `editor-core/scan.ts` 的 lezer 版（同名的另一函数），不消费 markdown-core** |
| `parseFragment` / `parseFragmentWithReferences` | `editor-core/decorations.ts:12`、`projection.ts:8`、`preview-image-resize.ts:26` | 编辑期 helper（每键） |
| `scanInlineMath` / `mathBlockTex` / `splitMathSegments` / `isMathBlockSource` | `decorations.ts:12`、`projection.ts:8`、`scan.ts:13`、`supersub.ts:17` | 编辑期 helper |
| `scanInlineHtml` / `isHtmlCommentOnly` / `maskCodeRegions` / `htmlUnclosedTags` | `decorations.ts:12`、`commands.ts:17`、`scan.ts:13` | 编辑期 helper |
| `normalizeLinkLabel` / `unescapeMarkdownText` / `decodeCharacterReference` | `decorations.ts:12`（运行时）；`export/render-document.ts:7`（`normalizeLinkLabel`）；`links.ts`/`parse.ts` 内部 | TS helper + TS 导出 + 双边原语 |
| `imageWidthOf` / `serializeImage` | `decorations.ts:12`、`preview-image-resize.ts:26`、`widgets/src/render/image.ts:8` | 编辑期 helper + widgets 渲染 |
| `lines` / `scanFenceRanges` | `widgets/src/render/html.ts:15` | widgets 渲染（HTML 沙箱） |
| `parseFrontMatter` / `maskCodeRegions` 等 | `scan.ts:13`；`apps/desktop/src/editor/frontmatter-warning.ts:16`（`parseFrontMatter`） | 编辑期 helper（R3-11 已记留 TS） |
| `parseTableSource` | `editor-core/context-menu.ts:20`、`find.ts:11`、`mode-switch-restore.ts:35`、`table-edit.ts:28` | 编辑期 helper |
| `performTableSurgery` / `locateTableCell` | `context-menu.ts:20`、`table-edit.ts:28` | 编辑期 helper |
| `collectSearchTargets` / `compileMatcher` / `searchTargets` | `editor-core/find.ts:11,134,204,219`；`packages/host/src/search-engine.ts:24,98`（browser/e2e 腿）；oracle `gen.oracle.test.ts:20,204,215` | 编辑期 find + browser 腿搜索 + oracle；**M4 修订：`collectSearchTargets` 迁 Rust（R4-2 选 A），TS 仍留（browser 腿 + oracle 生成器）；见 `r4-2-search-targets.md`** |
| `buildOutline` / `headingIds` | `export/render-document.ts:7,208,210`、`host/outline.ts:19,83`、`anchor-link.ts:23,38` | TS 导出 + browser 腿 outline + anchor 兜底 |
| `buildFootnotes` / `buildFootnotesFromText` / `scanFootnoteRefs` | `export/render-document.ts:7,215`、`scan.ts:13` | TS 导出 + 编辑期 helper |
| `buildLinkReferences` / `collectLinkDefinitions` / `buildLinkReferencesFromTree` / `collectLinkDefinitionsFromTree` / `createLinkReferenceIndex` / `linkReferenceSignature` | `editor-core/scan.ts:15,121`（`collectLinkDefinitionsFromTree`、`createLinkReferenceIndex`、`linkReferenceSignature`）；`buildLinkReferences`/`collectLinkDefinitions` 仅测试 + oracle 内部 | 编辑期 lezer 路线 + 测试/oracle；`buildLinkReferences`/`buildLinkReferencesFromTree` 非测试零外部调用（见 §4 D2） |
| 类型 `BlockInfo`/`BlockKind`/`BlockAttrs`/`BlockAlign`/`FootnoteIndex`/`LinkReference`/`MdNode`/`OutlineNode` 等 | `editor-core` 多模块、`widgets`、`export`、`host` | TS 类型单源（ADR-0003 Decision 5） |
| `html-to-markdown`（子路径） | `editor-core/src/paste-html.ts:28`（动态 import） | 编辑期粘贴（turndown，ADR-0024 留 TS） |

### 2.2 `@md-studio/export`

| 消费点 | 内容 | 性质 |
|---|---|---|
| `apps/desktop/src/services/export-html.ts:146` | 动态 `import('@md-studio/export')` → `exportHtml`（真实 KaTeX/Shiki/Mermaid/DOMPurify/资源） | **TS 生产导出（ADR-0004 A）** |
| `apps/desktop/src/services/copy-as-html.ts:58` | 动态 `import('@md-studio/export')` → `renderDocument` | TS 导出支撑（R3-11 不判/延后） |
| `apps/desktop/src/services/export-assets.ts:1`、`editor/widget-registry.ts:23` | 类型 `AssetData`/`AssetLoader`/`DiagramRenderer`/`Sanitizer` | 类型 |
| `apps/desktop/src/services/export-html.ts:2-8` | 类型 `AssetLoader`/`DiagramRenderer`/`ExportArtifact`/`ExportHtmlOptions`/`ExportResult`/`ResolvedTheme` 等 | 类型 |
| `crates/export/tests/oracle/gen.oracle.test.ts`（见 `crates/export/tests/oracle/`） | oracle 生成器 | 测试 |
| 生产内部 | `export/index.ts` → `render-document.ts`/`walk.ts`/`compose-html.ts`/`print.ts`/`katex.ts`/`shiki.ts` 全部被 `exportHtml` 消费 | 内部 |

### 2.3 `@md-studio/host`

- **纯函数消费面（browser/e2e 腿 + 编辑期/前端状态）**：`App.tsx:12,23`（脚本/标签/settings 序列化）、`app-store.ts:8,9`（tabs）、`outline-model.ts:12`/`outline.worker.ts:12`（`buildOutlineData`，browser 腿）、`search-service.ts:1`（`scanTexts`，browser 腿）、`search-engine.ts:24`（→ markdown-core `compileMatcher`）、`services/index.ts`、`menu-host.ts`/`renderer-host.ts`（`RendererHost` 类型）、`settings/*`、`tree/*`、`virtual-workspace.ts`/`browser-file-service.ts`（附件策略）、`services/export-assets.ts:2`（`resolveLocalAssetUrl`）等（45 个文件引用 `@md-studio/host`）。
- **`@md-studio/host/node`（`packages/host/src/node.ts`）**：**生产零 import**（`grep -rn "host/node" apps packages --include=*.ts` 只命中 `packages/host/src/index.ts:28` 注释、`node.ts:2` 自述、`apps/desktop/src/shared/argv.ts:7` 注释一句「刻意不 import」；`tsconfig.json:33`/`vitest.config.ts:24` 只有 alias/路径）。Node-only 模块（`app-data-file.ts`/`journal-file.ts`/`settings-file.ts`/`text-file.ts`/`workspace-scan.ts`/`workspace-node.ts`/`search-node.ts`/`serial-queue.ts`/`asset-roots.ts`/`watch.ts`/`errors.ts`）**只有单测直接 import**（`search-node.test.ts`/`text-file.test.ts`/`workspace-node.test.ts`/`workspace-scan.test.ts`/`watch.test.ts`/`serial-queue.test.ts`/`asset-roots.test.ts`/`app-data.test.ts`/`workspace-mutation.test.ts` 等）。→ **死代码候选 D1**。

## 3. 分类：保留 / 边界标注 / 死代码候选 / 不改名不删整篇

### 3.1 保留（browser/e2e 腿 + TS 导出 + ADR-0004 A）——**不删、不改逻辑**

- `packages/markdown-core/**` 整包：`editor-core` 13 模块 + `find.ts`/`anchor-link.ts` 兜底/`frontmatter-warning.ts`/`copy-as-html.ts` + `packages/export` + `packages/host/outline.ts`（browser 腿）+ oracle 生成器 + 编辑期 helper。
- `packages/export/**` 整包：ADR-0004 A 的 TS 生产导出 + copy-as-html + widget-registry/export-assets 类型 + oracle。
- `packages/host/**` 除 §3.3 D1 外的全部：纯函数被 `apps/desktop` 等 33 个非 host 文件引用（`grep -rln "@md-studio/host"` 非测试、排除 `packages/host/src`）；`outline.ts`（browser 腿）、`search-engine.ts`（browser 腿搜索）、`settings.ts`/`tabs.ts`/`contracts.ts` 等。
- `packages/editor-core/**`、`packages/widgets/**`、`themes/**`：保留 TS（ADR-0001/0002/0005；非本审计对象）。

### 3.2 边界标注建议（文档/注释级，不改逻辑）——具体文件与文案

| 文件 | 建议文案（可放文件头/README 首节） |
|---|---|
| `packages/markdown-core/README.md`（若不存在则 `index.ts` 头注） | 「**定位（R4-6，2026-12-23）**：本包是 M1 临时 TS 基线（R1-9），G 不称『瘦 helper 子集』。当前仍承担：① `editor-core` 编辑期同步 helper（`parseFragment`/`parseTableSource`/`collectSearchTargets` 等，ADR-0003 D3）；② browser/e2e 腿（`outline.worker.ts`/`search-engine.ts`）与 TS 导出（`packages/export`，ADR-0004 A）的整篇解析；③ oracle 载体（`crates/*/tests/oracle`）。**整篇解析/导出 AST 不删**（ADR-0003 Decision 13，2a）；`md-edit-helpers` 改名**不做**（新仓无此包）。」 |
| `packages/export/README.md`（或 `index.ts` 头注） | 「**定位（R4-6）**：TS 导出管线是 ADR-0004 **A 默认**的生产导出（真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS）；Rust `fye-export` Tier 1 作等价/对照，不接生产。不删、不改名。」 |
| `packages/host/README.md`（或 `index.ts` 头注） | 「**定位（R4-6）**：纯函数被 `apps/desktop`（browser/e2e 腿 + 编辑期状态）与 `outline.worker`/`search-engine` 消费；`@md-studio/host/node` 子入口无生产消费者（候选死代码，见 `docs/status/r4-6-import-audit.md` §4 D1），暂保留（单测在用）。」 |
| `packages/host/src/outline.ts`、`packages/host/src/search-engine.ts` 头注 | 各加一句「browser/e2e 腿支撑（Tauri 生产分支：outline=host_outline_build；搜索归 R4-2 Rust 后端）；不删（R4-6 2a）。」 |
| `apps/desktop/README.md` §10 | 已存在 R3-11 审计；R4-6 后可补一行「R4-6 复核：`collectSearchTargets` 迁 Rust（R4-2 A）后 TS 仍留（browser 腿 + oracle）；`host/node` 无生产消费者（候选 D1）」——**不必须**。 |
| `docs/architecture/crate-boundaries.md` §5.9 / ADR-0003 D13 | 已写 2a 口径；无需再改（可引本审计）。 |

> 注：以上只是**建议**；R4-6 的 Owner 是 Frontend + Rust Core（写区 `packages/**`/`apps/desktop/src/**` 等），Architect 未改任何产品码/README。

### 3.3 死代码候选（只列不改，需 Lead 决定）

| # | 候选 | 证据 | 建议 |
|---|---|---|---|
| D1 | `packages/host/src/node.ts`（`@md-studio/host/node` 子入口）及其导出的 Node-only 模块：`app-data-file.ts`、`journal-file.ts`、`settings-file.ts`、`text-file.ts`、`workspace-scan.ts`、`workspace-node.ts`、`search-node.ts`、`serial-queue.ts`、`asset-roots.ts`、`watch.ts`、`errors.ts` | 生产零 import（§2.3）；`tsconfig.json:33`/`vitest.config.ts:24` 仅 alias；`apps/desktop/vite.config.ts:10` 仅注释；单测直接 import（`*.test.ts`） | **不直接删**（测试在用；旧 Electron main/worker 已不迁）。选项：① 保留 + 在 `packages/host/README.md` 标「Node-only 单测支撑」（推荐，零风险）；② 删 node.ts/Node-only 模块 + 对应单测（须同步 `exports`/tsconfig/vitest/依赖规则；收益低）；③ 移 `crates/host` 由 Rust 单测覆盖（属 R4-1 可选）。**建议 ①**，Lead 定。 |
| D2 | `markdown-core` 导出 `buildLinkReferences`/`buildLinkReferencesFromTree`（`links.ts:145,252`）的非测试零外部调用 | 非测试外部 0；`buildLinkReferences` 只被 `editor-core/*.test.ts` 与 `markdown-core/links.test.ts` + oracle `gen.oracle.test.ts` 使用；`buildLinkReferencesFromTree` 只被 `index.ts` re-export | 不删：oracle/测试在用（`buildLinkReferences` 是 `links` 差分测试的基线函数之一）；不动。 |
| D3 | `export` 导出 `createShikiHighlighter`/`EXPORT_CSP`/`printPageDefaults`/`ExportError`/`toExportError` 等非测试零外部调用 | 非测试外部 0，但被 export 内部（`render-document.ts`/`index.ts`）与测试引用 | 不删（内部/测试在用）；不动。 |
| D4 | `markdown-core/src/links.ts` 的 `buildLinkReferences` 相关注释/导出是否属「旧 AST 路线」 | 仅为编辑期 lezer 路线的对照/测试夹具 | 不删（oracle 对照需要）；不动。 |

**结论**：除 D1 外无真正死代码；D1 也建议先保留+标注（Lead 可裁删/不删）。

### 3.4 不改名 `md-edit-helpers` / 不删整篇的理由

- **不改名**：`packages/` 实际包名列表无 `md-edit-helpers`（不存在该包/无 `packages/md-edit-helpers` 目录）；2a 下 `markdown-core` 仍是整篇解析 + helper 混合体，叫 `md-edit-helpers`「名不副实」（ADR-0003 D13 已记）；改名需同步 import/alias/tsconfig/vitest/dependency-cruiser（`tsconfig.json:33`、`vitest.config.ts:24`、`apps/desktop/vite.config.ts` 等）+ 跨写区 + e2e 全量回归，收益低、风险高。**建议保留 `markdown-core` 名字 + README 写清定位**（若要个性化名 `md-ts-baseline` 另票，非 R4-6）。
- **不删整篇解析/导出 AST**：`parseDocument`（remark 版）消费点见 §2.1（`editor-core/find.ts`/`anchor-link` 兜底/`copy-as-html`/`export`/`host/outline`/oracle）；`markdown-core` 的运行时 helper 被 `editor-core` 18 个模块（10 运行时 + 8 类型）消费；`collectSearchTargets`/`compileMatcher`/`searchTargets` 被 `editor-core/find.ts`（查找面板，编辑期同步）+ `host/search-engine.ts`（browser 腿）消费；`parseTableSource` 被 `editor-core` 4 模块消费（`context-menu`/`find`/`mode-switch-restore`/`table-edit`）；`buildOutline`/`headingIds`/`buildFootnotes` 被 `export` + `host/outline` + `anchor-link` 消费；`packages/export` 是 ADR-0004 A 的生产导出。**删任何一块都会破 browser/e2e 腿（R3-9 469 条 e2e）或 TS 导出生产或编辑期查找/表格编辑**。ADR-0003 D13 已写：删整篇的前置 = browser 腿退役 + Tier 2 切 Rust 导出 + `find.ts`/anchor 兜底切 Rust；三者当前均不成立 → **不判/延后**。

## 4. 需 Lead 决定项

| # | 事项 | 选项 | 建议 |
|---|---|---|---|
| D1 | `packages/host/src/node.ts` 与 Node-only 模块（无生产消费、单测在用） | ① 保留 + README 标注（零风险）；② 删模块+单测+exports/alias；③ 移 Rust 单测 | **①**（R4-6 只需文档标注；删/移另票） |
| D2 | `markdown-core` 定位文字与是否改 `md-ts-baseline` | 保留 `markdown-core` 名 + README 定位句；或改名另票 | **保留 + 定位句**（改名另票，非 R4-6） |
| D3 | R4-6 验收里「死代码审计清单」是否把 D1 计入 | 计入候选（不改）或按建议 ① 标「不删」 | 计入候选 + 理由，R4-6 不删 |
| D4 | R4-6 是否需要在 `docs/architecture/crate-boundaries.md`/ADR 记「2a 落定」 | 我已在 ADR-0003 追加 M4 修订节（本提交）；crate-boundaries 可不动 | 不改 crate-boundaries（§5.9 已写 2a 机制），ADR 记档即可 |

**Lead 裁定（2026-12-23，已回填）**：**D1 保留 + README/头注标注**（不删/不移，零风险；删/移另票）；**D2 保留 `markdown-core` 名 + 定位句**（不改名）；**D3 计入 R4-6 候选（不删）**；**D4 不改 `crate-boundaries`，ADR 已记**。`docs/adr/README.md` 索引补「0003 M4 修订（`b745f95`）」已授权。

## 4.1 已落文件（R4-6 边界标注，2026-12-23，Architect；只改文档/注释）

| 文件 | 改动 | 备注 |
|---|---|---|
| `packages/markdown-core/README.md` | **新建**：M1 临时 TS 基线 / M4 定位（编辑期 helper、browser/e2e 腿、TS 导出、oracle 载体；不改名/不删整篇；M4 修订 `collectSearchTargets` 迁 Rust、TS 仍留） | 无逻辑改动 |
| `packages/export/README.md` | **新建**：M1 临时 TS 基线 / M4 定位（ADR-0004 A 的 TS 生产导出；`export-html`/`copy-as-html`；不删不改名；Rust Tier 1 不接生产） | 无逻辑改动 |
| `packages/host/README.md` | **新建**：M1 临时 TS 基线 / M4 定位（纯函数消费面；`outline.ts`/`search-engine.ts` browser/e2e 腿；**D1 Node-only 模块保留 + 仅测试用**；不改名/不删整篇） | 无逻辑改动 |
| `packages/host/src/outline.ts` | 头注追加「M4 定位（R4-6）」段（browser/e2e 腿 + Tauri 走 `host_outline_build`；不删） | **仅注释**，不改逻辑 |
| `packages/host/src/search-engine.ts` | 头注追加「M4 定位（R4-6）」段（browser/e2e 腿 `scanTexts`；Tauri 搜索归 R4-2；保留不删；P1 待拍板） | **仅注释**，不改逻辑 |
| `docs/adr/README.md` | §4 索引 0003 行补「M4 修订（2026-12-23，`b745f95`）」；§5 补索引指引 | 文档 |
| `docs/adr/0003-sync-helpers-boundary.md` | 「M4 修订（2026-12-23）」节（`b745f95`） | 已落 |

> 验证：`pnpm typecheck`（见票尾/commit 读数）；R4-6 只改 README/头注，无逻辑改动，`pnpm check`/e2e 回归由 Lead 排（CI，R3-9 口径）。**不判/延后**：删整篇解析/导出 AST；改名 `md-edit-helpers`；删/移 D1。

## 5. R4-6 可执行的后续（2a 下；文档/README/注释级，写区属 Owner 决定）

1. **README 定位句**（§3.2 表 5 处；`packages/markdown-core`/`export`/`host` 的 README 若缺则建；`packages/host/src/outline.ts`/`search-engine.ts` 头注 2 处）。Owner：Frontend（`packages/markdown-core`/`export`/`host` 是「M1 临时 TS 基线」写区行，Frontend/Editor-UI 维护）；**跨到 Rust Core 的 `crates/*/tests/oracle` 不动**。
2. **死代码候选清单落档**（本文件 §3.3；R4-6 票尾引用）；**D1 按 Lead 裁定**（建议 ① 保留+标注，不删）。
3. **import 实况复核脚本**（可选，不新增写区）：R4-6 票尾附 `grep` 命令与结果（本文件 §2 已给证据）；**可以**加一个 `scripts/`/文档级检查，但属 Release/Packager 写区且非必需——建议不做，只落文档。
4. **`pnpm check` + e2e 全量回归**（CI，R3-9 口径；Pod 不跑）：R4-6 只改 README/注释时无逻辑变更，回归应绿；由 Lead 排 CI。
5. **不判/延后项**（票面已列）：删整篇解析/导出 AST（理由见 §3.4）；改名 `md-edit-helpers`（不存在此包；改名另票）。

## 6. 证据索引

- `docs/status/r4-decisions.md` ③（2a）；`docs/status/r4-readiness.md` §6；ADR-0003 Decision 2/3/7/13；ADR-0004（Accepted A）。
- 包名：`packages/*/package.json`；`packages/host/package.json` `exports`（`.` / `./node`）；`tsconfig.json:33`、`vitest.config.ts:24`、`apps/desktop/vite.config.ts:10`。
- 符号/消费点：`packages/markdown-core/src/index.ts`（导出清单）、`search.ts:256,288,292,319`；`packages/editor-core/src/{find,decorations,scan,projection,commands,context-menu,table-edit,supersub,preview-image-resize,mode-switch-restore}.ts` 的 import 行；`packages/export/src/{index,render-document,types,walk}.ts`；`packages/host/src/{index,node,outline,search-engine,search-node}.ts`；`apps/desktop/src/{App.tsx,editor/anchor-link.ts,editor/frontmatter-warning.ts,services/copy-as-html.ts,services/export-html.ts,services/export-assets.ts,editor/widget-registry.ts,outline/outline-model.ts,outline/outline.worker.ts,services/search-service.ts}`；`apps/desktop/README.md` §10。
- 旧仓对照：`HEHY/src/packages/markdown-core/src/search.ts`（`collectSearchTargets` 出处）；`HEHY/src/AGENTS.md` 包名 `@md-studio/*`。
