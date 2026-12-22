# crate 边界 · feiye-rs 目标划分（R0-2）

> **状态**：M0 产出（2026-12-21，Architect）。本文是新仓 Rust workspace 与保留 TS 包的**边界单源**；新 ADR 见 [ADR-0001](../adr/0001-tauri-shell.md)、[ADR-0002](../adr/0002-ipc-contract.md)。
> **旧仓证据**：`HEHY/src/docs/adr/0001`（包边界）、`0003`（单一渲染器）、`0006`（双运行时边界）、`0011`（白名单）、`0012`（资产纪律）、`0025`（文件树写通道）、`0027`（macOS）；`HEHY/analysis/arch-research.md` §1.1/§3.1；`HEHY/rust-refactor/总体设计.md` §4.2；`HEHY/analysis/facts.md` §2。

## 1. 结论与现状

- **目标**：**12 个 crate**（含 `app`：落 `apps/desktop/src-tauri`，包名 `feiye-app`；其余 11 个在 `crates/`）；**M0 先落 5 个**（`feiye-app` + `fye-md-core`/`fye-export`/`fye-host`/`fye-ipc`，见根 `Cargo.toml`）。
- **现状**（2026-12-21，`feiye-rs/Cargo.toml`）：`members = ["apps/desktop/src-tauri", "crates/md-core", "crates/export", "crates/host", "crates/ipc"]`，crate 名 `feiye-app` / `fye-md-core` / `fye-export` / `fye-host` / `fye-ipc`。其余 crate 在 `crates/` 下**尚无目录**，禁止文档把它们当已存在。
- **保留 TS**：`packages/editor-core`、`packages/widgets`、`themes/`（旧仓的 `themes` 包，新仓同位置保留）、`apps/desktop/src`（React 壳 + `shared`）。`editor-core`/`widgets`/`themes` **不进 Rust**（CM6 混合预览 18,383 LOC、KaTeX/Mermaid/DOMPurify、主题 token 无 Rust 等价物；ADR-0001/0002/0005）。
- **M1 临时 TS 基线**：`packages/host`、`packages/markdown-core`、`packages/export` 在 M1 期间作为临时 TS 基线保留（R1-9；Frontend/Editor-UI 维护，`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护）；**R2 用 `fye-md-core`/`fye-export` 替换，M4 用 Rust host 替换后删除**（§5.9）。
- **写区对齐**（`AGENTS.md`）：Rust Core = `crates/md-core/**`、`crates/export/**`；Rust Host/Platform = `crates/host/**`、`crates/ipc/**`、`apps/desktop/src-tauri/**`、根配置；其余 crate 落地前写区不变，落地时由 Lead 立票定 owner。

## 2. 目标 12 crate 划分（M0 先落 5 个，其余 M2/M4 再拆）

设计稿 `HEHY/rust-refactor/总体设计.md` §4.2 列 **12 个 crate**：`app`、`ipc`、`fs-host`、`settings`、`search`、`outline`、`attach`、`asset-proto`、`remote-fetch`、`md-core`、`export`、`platform`。新仓把 `app` 放在 `apps/desktop/src-tauri`（包名 `feiye-app`），其余 11 个是「目标 crate」。

**M0 现状**（根 `Cargo.toml` 的 `members`，共 5 个 package）：`feiye-app` + `fye-md-core`、`fye-export`、`fye-host`、`fye-ipc`。`fye-host` 是宿主**聚合 crate**（设计稿 12 个里没有它）：M0–M3 承接全部宿主能力，M4 拆成 7 个目标 crate（`fs-host`/`settings`/`search`/`attach`/`asset-proto`/`remote-fetch`/`platform`）后从 workspace 移除。未建的 crate 在 `crates/` 下**没有目录**，不得当已存在。

| # | 目标 crate | 包名 / 目录（规划） | 职责 | 旧仓映射 | 落地 | M0 状态 |
|---|---|---|---|---|---|---|
| 1 | `app` | `feiye-app` / `apps/desktop/src-tauri` | Tauri 入口：窗口/生命周期/单实例/菜单接线/命令注册/托盘/文件关联 | `apps/desktop/src/main/{index,menu-electron,menu-template,window-chrome,open-file,close-confirm}.ts` | M1 | **已落**（占位 + 平台门控骨架） |
| 2 | `ipc` | `fye-ipc` / `crates/ipc` | command/event 常量与 serde 类型；**不依赖 tauri** | `preload/index.ts`、`shared/api.ts` | M1 | **已落**（52 command + 18 event 常量 + 类型骨架） |
| 3 | `md-core` | `fye-md-core` / `crates/md-core` | 整篇解析/AST/块模型/链接/脚注/表格/frontmatter/大纲/TOC/搜索索引/导出 AST（旧 TS 作 oracle；**编辑期同步 helper 留 TS**，见 §5.8/ADR-0003） | `packages/markdown-core/**`（4,633 LOC，19 文件） | M2（R2-1…R2-3） | **已落**（占位） |
| 4 | `export` | `fye-export` / `crates/export` | AST→HTML、CSP 模板、资源内联、打印编排 | `packages/export/**`（1,542 LOC，12 文件） | M2（R2-4） | **已落**（占位） |
| 5 | `outline` | 目标名 `fye-outline` / `crates/outline` | 大纲构建（`tabId:id` 键、`from` 偏移、空态词表），替代 `outline-worker` | `packages/host/outline.ts` + `md-core` outline + `main/{outline-ipc,outline-worker*}.ts` | M4（R2-3 先落 `fye-md-core::outline`/`toc`） | 未建；**M2 不建 `crates/outline`**（R2-1 前置评审裁定，R2-3 票面写区保持 `crates/md-core/**`）；M4 再拆 |
| 6 | `fs-host` | 目标名 `fye-fs-host` / `crates/fs-host` | 原子写、mtime 冲突、CRLF 保持、长路径、文件树扫描/CRUD、监听（`notify`） | `packages/host/{text-file,eol,windows-path,workspace-scan,workspace-mutation,workspace-node,workspace-limits,watch}.ts`、`main/file-bridge.ts` | M4（R4-1） | 未建（M0–M3 在 `fye-host`） |
| 7 | `settings` | 目标名 `fye-settings` / `crates/settings` | 设置 schema/校验/迁移、journal、最近文件；图片尺寸缓存落盘（ADR-0022） | `packages/host/{settings,settings-file,app-data-file,journal,journal-file,recent-files}.ts`、`main/app-data.ts` | M4（R4-1） | 未建（同上） |
| 8 | `search` | 目标名 `fye-search` / `crates/search` | 跨文件搜索（遍历 + 匹配 + 取消 + generation），替代 `search-worker` | `packages/host/{search-engine,search-node}.ts` + `md-core` 匹配 + `main/{search-bridge,search-worker}.ts` | M4（R4-2） | 未建（同上） |
| 9 | `attach` | 目标名 `fye-attach` / `crates/attach` | 附件命名/落盘/复制/剪贴板图片（`assets/` 命名规则单源） | `packages/host/attachment-policy.ts`、`main/attachments.ts` | M4（R4-1） | 未建（同上） |
| 10 | `asset-proto` | 目标名 `fye-asset-proto` / `crates/asset-proto` | `md-asset://` 协议处理与路径白名单 | `main/asset-protocol.ts`、`packages/host/{asset-roots,asset-url}.ts` | M4（R4-2） | 未建（同上） |
| 11 | `remote-fetch` | 目标名 `fye-remote-fetch` / `crates/remote-fetch` | 远程图代取（http/https 白名单、跳数/大小/超时；ADR-0014） | `main/remote-image.ts`、`packages/host/remote-image-guard.ts` | M4（R4-2） | 未建（同上） |
| 12 | `platform` | 目标名 `fye-platform` / `crates/platform` | 平台门控：Windows/macOS 差异（菜单、`open-file`、标题栏/Mica、路径判定） | `main/{native-theme,open-file,window-chrome}.ts`、`shared/argv.ts`（路径判定） | M1/M4 | 未建；M0–M3 落 `feiye-app` 内 `#[cfg]` 门控 |

**M0 → M4 数量演进**：M0 = `app` + `ipc` + `host`（聚合）+ `md-core` + `export` = 5；**M2 不新建 crate**（`outline`/`toc` 与搜索匹配半边落 `fye-md-core`，R2-3；`export` 在 `crates/export` 变实，R2-4）= 5；**M4 拆出 8 个**（`outline` + `fs-host`/`settings`/`search`/`attach`/`asset-proto`/`remote-fetch`/`platform`）并移除 `host`（5 − 1 + 8 = 12）。

**为什么先 `fye-host` 聚合**：M0–M3 宿主能力以占位为主；先落 5 个（`Cargo.toml` 现状）避免维护一堆空 crate，并让 `cargo test --workspace` 在 Pod 上可跑。拆分动作由 Rust Host/Platform 落 `Cargo.toml`（写区规则）；Architect 在拆出时同步本表与 ADR-0001 §3。**`crates/outline` M2 不建**（R2-1 前置评审裁定 b；R2-3 先落 `fye-md-core::outline`/`toc`，票面写区保持 `crates/md-core/**`）；M4 拆 `crates/outline` 时由 Architect 同步写区表（owner 仍 Rust Core）。

## 3. 依赖方向（目标 + 现状）

**规则（硬）**：

1. 禁止环；仅允许下述方向（M4 拆出前，`fye-host` 内部子模块按同一方向组织并通过 `#[cfg(feature)]` 或模块可见性约束）。
2. **M0–M3 现状**（已写入各 `Cargo.toml`，勿改方向）：`feiye-app → fye-ipc / fye-host / fye-md-core / fye-export`；`fye-export → fye-md-core`；`fye-ipc`/`fye-host`/`fye-md-core` 目前零内部依赖。**`fye-host → fye-md-core` + `fye-export` 的边是目标方向**，待 `fye-host` 真正实现宿主能力（搜索匹配、大纲、导出编排）时由 Rust Host/Platform 按票添加；添加前须过 Architect review（防反向边/环）。
3. **`fye-ipc` 不依赖 `tauri`**：保持纯 serde 类型 + 常量，可被 `tauri::command` 宏包装成命令；这是 M0 既定形态（`crates/ipc/Cargo.toml` 仅 serde/serde_json）。`tauri` 只在 `feiye-app` 依赖，且按平台门控（Linux 占位分支，见 `apps/desktop/src-tauri/Cargo.toml`）。
4. `fye-host` 不依赖 `feiye-app`、不依赖 `tauri`（除 M1 前的最小探针外；如需要 tauri 能力应经 `feiye-app` 注入回调）。
5. 拆出宿主子 crate 后的分层（M4；M2 的 `fye-outline` 同规）：
   - **叶层**（零内部依赖）：`fye-ipc`（纯 DTO/常量）、`fye-md-core`、`fye-platform`。
   - **只依赖叶**：`fye-export → fye-md-core`；`fye-fs-host → fye-platform + fye-ipc`；`fye-asset-proto → fye-platform + fye-ipc`；`fye-remote-fetch → fye-ipc`；`fye-outline → fye-md-core + fye-ipc`。
   - **可依赖 `fye-fs-host`**（原子写/遍历/读盘复用，不重复造 IO）：`fye-settings`、`fye-attach`、`fye-search`（另可依赖 `fye-md-core` 的搜索匹配）。
   - 宿主子 crate 之间除「`→ fye-fs-host`」外不互依赖；**不得依赖 `feiye-app`/`tauri`**。拆分过渡期 `fye-host` 可暂作门面重导出，拆完即移除（目标 12 不含 `host`）。

**目标依赖图**（M4 后，箭头=依赖）：

```
apps/desktop/src-tauri (feiye-app)
  ├─► fye-ipc              （常量/类型，纯 serde，叶）
  ├─► fye-md-core          （解析/块模型/大纲/搜索索引，叶）
  ├─► fye-export ──► fye-md-core
  ├─► fye-platform         （平台门控，叶；仅 app 用）
  └─► 宿主子 crate（M4 拆出后 app 直接依赖；M0–M3 由 fye-host 聚合承载）
        ├─► fye-fs-host ──► fye-platform, fye-ipc
        ├─► fye-settings ──► fye-fs-host, fye-platform, fye-ipc
        ├─► fye-search ──► fye-fs-host, fye-md-core, fye-ipc
        ├─► fye-outline ──► fye-md-core, fye-ipc
        ├─► fye-attach ──► fye-fs-host, fye-platform, fye-ipc
        ├─► fye-asset-proto ──► fye-platform, fye-ipc
        └─► fye-remote-fetch ──► fye-ipc

依赖图不可有：ipc→任何内部 crate、md-core→任何内部 crate、platform→任何内部 crate、host 子 crate→app、任意 →tauri（除 app）
```

**门禁**：M0 暂无自动 crate 边界检查；建议 M1 加 `cargo tree` 快照/脚本或在 CI 里断言 `Cargo.toml` 依赖集合 ⊆ 本图。**待落**。

## 4. 旧包 → 新落点映射（含 TS 保留包）

| 旧包/目录 | LOC（facts §2） | 新落点 | 说明 |
|---|---:|---|---|
| `apps/desktop/src/main` | 5,413 | `feiye-app` + `fye-ipc` + `fye-host`（M4 子 crate）+ `fye-platform` | 窗口/生命周期/单实例/菜单/对话框转发/打印/协议/文件关联/诊断 |
| `apps/desktop/src/preload` | 453 | `fye-ipc`（常量/类型）+ 前端 `invoke` 桥 | 预加载脚本消失；`window.host` 语义由 `tauri-file-service.ts` 等适配器承接（ADR-0006 改写） |
| `apps/desktop/src/renderer` | 21,930 | **保留 TS**（`apps/desktop/src`） | React 壳 + `MarkdownEditor.tsx` + `services/*`；只改适配层 |
| `apps/desktop/src/shared` | 2,114 | **保留 TS**（`apps/desktop/src/shared`） | `api.ts` 契约类型**单源仍在 TS**；Rust `fye-ipc` 与其同形（见 ADR-0002 §9 选型） |
| `packages/markdown-core` | 4,633 | `fye-md-core`（M2） | 旧 TS 作 oracle，差分到 0；`html-to-markdown.ts`（turndown）**优先留 TS**（ADR-0024），M2 再评估 |
| `packages/editor-core` | 18,383 | **保留 TS**（`packages/editor-core`） | ADR-0001/0002/0009/0013/0016/0017/0018/0019/0020/0021/0023/0026 的载体 |
| `packages/widgets` | 2,212 | **保留 TS**（`packages/widgets`） | KaTeX/Mermaid/Shiki/DOMPurify/`renderToHtml` |
| `packages/export` | 1,542 | 过渡：保留 TS；M2 起 `fye-export` | 见 §5「导出双轨」 |
| `packages/host` | 4,247 | `fye-host`（+ M4 子 crate） | 纯函数先迁（fs/settings/search/attach/asset/remote），Node 入口对应 Tauri 侧（`fs-host`/`search`/`outline`） |
| `themes/` | 2,445 | **保留 TS**（`themes/` 包） | token 单源；Rust 不另起一套 |
| `scripts/`（59 文件） | — | Release/Packager 重写 | Electron 打包链（electron-builder/asar/PE 图标 patch）不迁；Tauri bundler/NSIS 钩子新建 |
| `tests/` | — | 保留基线 + 新增 Rust 测试 | 461 单测、122 e2e、142 parity、43 语法为行为基线；e2e 浏览器腿继续跑 |

> **M1 临时 TS 基线（R1-9）**：上表 `packages/host`/`packages/markdown-core`/`packages/export` 三行在 M1 期间以临时 TS 基线形式存在（Frontend/Editor-UI 维护，`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护）；**R2 用 `fye-md-core`/`fye-export` 替换、M4 用 Rust host 替换后删除**（§5.9）。它们不是长期双实现；编辑期同步 helper 按 ADR-0003 长期留 TS，不属临时基线。

## 5. 与 TS 保留包的边界（硬约束）

5.1 **所有权**：`editor-core`/`widgets`/`themes`/`apps/desktop/src` 的写区在 `AGENTS.md`（Frontend/Editor-UI、Widgets/Themes）；Rust crate 写区在 Rust Core / Rust Host/Platform。跨边界 interface 变更（`shared/api.ts` 类型、`HostApi` 方法面、IPC 事件名）由 **Architect 文档裁定 + 双方协同**。

5.2 **`editor-core` 不依赖 Rust 命令行行为**：M3 新增的「Rust 解析接线」（R3-2）只走 `HostApi` 的 `outline.build`/`search.*` 等既有桥；`editor-core` 内部的 lezer 扫描/装饰管线（ADR-0002/0016/0019/0020/0021）不变。**不允许**前端直接 `import` Rust 侧生成的类型文件或调用 Tauri `invoke` 以外的通道。

5.3 **`shared/api.ts` 仍是 TS 侧契约单源**；Rust `fye-ipc` 的结构体与它同形（字段 camelCase，判别联合 `kind` 值 kebab-case 见 ipc-contract §4）。两边一致性由契约测试钉：M1 加「TS 字段集 ⊆ Rust serde 字段集（或反之）」的机检，**待落**。

5.4 **`md-core` 与 `editor-core` 的边界（解析路线，ADR-0001 + ADR-0003）**：`editor-core` 用 `@lezer/markdown` 增量树做块扫描/装饰；编辑期同步 helper 与 widget 片段投影留 TS（§5.8 / ADR-0003）；Rust `fye-md-core` 承接整篇解析/大纲/TOC/搜索索引/导出 AST。块模型（`BlockInfo`/`BlockKind`）语义两边对齐；**TS 类型单源 + Rust 同形镜像**，AST JSON 契约源 = oracle 快照（ADR-0003 Decision 5，Accepted；若需迁移先改 ADR）。

5.5 **`widgets` 渲染契约不变**：`renderToHtml(node, view)`、`WidgetDescriptor/Context/Instance/Env` 四名与 `mode: 'editor' | 'export'` 的三处白名单差异（ADR-0003）继续由 TS 持有；Rust `fye-export` 不复制 widget 渲染，导出物料仍由渲染层生成（见 ipc-contract §6）。

5.6 **`themes` 零颜色字面量、零 fallback**（ADR-0005 修订）：Rust 不介入；导出 HTML 的 token 内联仍由 TS `export` 或 `fye-export` 消费 `themes` 构建产物（`tokensToCss` 的 Rust 镜像只在 `fye-export` 需自包含时才做，M2 裁定）。

5.7 **导出双轨**（如实标注，避免契约漂移成双实现）：
- 旧分工：渲染层动态 `import('@md-studio/export')` 产出 HTML → `host:files:save-html` / `export-pdf` 交宿主写盘/打印（`services/export-html.ts`、ADR-0003 修订）。
- 2.0 第一阶段：保持该分工，Rust 只做「问路径 + 写字节 + 打印」；`fye-export` 占位不参与生产路径。
- M2 后期（R2-4）：`fye-export` 的 Tier 1（固定 profile，34/34 0 diff）已完成（2026-12-22，`7051603`/`5fbade5`/R2-5 扩例）；**生产路径仍由 TS 生成**（`services/export-html.ts` 动态 import `@md-studio/export`；`copy-as-html.ts` 同；真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS）。**R3-11 不切 export 生产路径、不新增 `host_export_render`/`host_md_parse`（2026-12-22 裁定，[ADR-0004](../adr/0004-export-production-tier2.md) draft）**：`fye-export` 只有 Tier 1（fake 渲染器），现在切会让渲染降级；**Tier 2 与生产路径切换归 M4 另裁**。本文只钉「不双轨并行进生产」；R3-11 的 export 两项记「不判/延后」。

5.8 **定案（A 方案，ADR-0003 Accepted 2026-12-21）：编辑期同步 helper 留 TS，整篇解析/导出/搜索/索引迁 Rust**（Lead 2026-12-21 裁定按 A 作为 M2 基线；Rust Core R2-1 前置评审已合入；细则见 [ADR-0003](../adr/0003-sync-helpers-boundary.md)、评审记录 `docs/adr/0003-review-rust-core.md`、差分方案 `crates/md-core/docs/oracle-diff.md`）：

- **事实**（旧仓 `packages/editor-core/src/*.ts`）：`editor-core` 在**每键同步路径**上从 `@md-studio/markdown-core` 取运行时函数（非仅类型）：`projection.ts` 的 `parseFragmentWithReferences`/`scanInlineMath`/`mathBlockTex`；`decorations.ts` 的 `parseFragment`/`imageWidthOf`/`isHtmlCommentOnly`/`isMathBlockSource`/`normalizeLinkLabel`/`scanInlineHtml`/`scanInlineMath`/`unescapeMarkdownText`；`scan.ts` 的 `parseFrontMatter`/`maskCodeRegions`/`htmlUnclosedTags`/`splitMathSegments`/`createLinkReferenceIndex`/`collectLinkDefinitionsFromTree`/`linkReferenceSignature`/`buildFootnotesFromText`；`find.ts` 的 `parseDocument`（整篇 remark，仅查找面板触发、按 doc 串 memo，`find.ts:131-137`）/`parseTableSource`/`collectSearchTargets`/`compileMatcher`/`searchTargets`；`commands.ts` 的 `isHtmlCommentOnly`；`context-menu.ts`/`table-edit.ts` 的 `parseTableSource`/`performTableSurgery`/`locateTableCell`；`supersub.ts` 的 `scanInlineMath`；`preview-image-resize.ts` 的 `parseFragment`/`imageWidthOf`/`serializeImage`。`packages/widgets/src/render/html.ts` 取 `lines`/`scanFenceRanges`，`image.ts` 取 `imageWidthOf`；`widgets/registry/instance.ts` 等只取 `MdNode`/`FootnoteIndex` 类型。
- **为什么不能直接走 IPC**：这些调用在装饰构建/投影/表格编辑的**同步**路径里，Tauri `invoke` 是异步的，逐键跨进程会改行为与延迟；不能把 widget 投影 `parseFragment` 逐块发 IPC。
- **定案（A）**：`fye-md-core`/`fye-export` 承接**整篇解析/AST/大纲/TOC/搜索索引/导出 AST**（搜索只承接匹配半边 `compileMatcher`/`searchTargets` 语义；`collectSearchTargets` 留 TS）；**编辑期同步 helper 与 widget 片段投影留 TS**——R2 期间与 M2 后整包保留 `packages/markdown-core`（oracle 载体），**裁剪（瘦 helper 子集）延后到 M3/M4 前端切 Rust core 之后另票**（2026-12-22 裁定，R2-5 不裁剪；改名 `packages/md-edit-helpers` 另立小票），登记为「渲染支撑面」；Rust **不复制**这些 helper（M0 骨架 `parse_fragment`/`table.rs` 删除、`search.rs` 改匹配半边，见 ADR-0003 Decision 4），TS 不新增第三份整篇解析；两边语义以旧 TS 作 oracle 差分到 0（R2-5）。
- **「M2 生产路径无 TS core」口径**：整篇解析（导出/大纲/TOC/搜索索引/跨文件搜索）与导出/搜索/索引无 TS core；**编辑期同步 helper 允许 TS**。TS 侧保留的 `parseDocument` 调用点**清单**：`editor-core/find.ts`（查找面板）、`apps/desktop/src/editor/anchor-link.ts`（锚点跳转兜底）、`apps/desktop/src/services/copy-as-html.ts`（复制为 HTML）；`packages/host/src/outline.ts` 随 R2-3 迁走已删、`packages/export` 生产路径（`services/export-html.ts`）在 M3/M4 前端切 Rust core 前也属 TS 渲染支撑面。以上均登记为渲染支撑面，不计入「生产路径 TS core」；**M2 出口「整篇解析/导出/搜索/索引无 TS core」按「Rust core 具备等价能力并经 oracle 25/25 0 diff 证明」口径（不指前端生产路径已切换）**。
- **类型**：`MdNode`/`BlockInfo`/`BlockKind`/`FootnoteIndex`/`LinkReference` 等编辑期类型定义权仍在 TS 侧（旧 ADR-0001「定义权在 markdown-core」由保留的 TS 子集承接）；Rust `fye-md-core` 为同形镜像；**AST JSON（mdast）形状契约源 = oracle 快照**（`crates/md-core/tests/oracle/snapshots/parse`）；`ParsedDocument` 的 `frontMatter`/`version` 补进 Rust 镜像；`data`（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）默认纳入镜像，不纳入须逐条进 `known-deviations.json`（ADR-0003 Decision 5）。
- **演进**：B（`md-core` 编 WASM 供渲染层同步调用）留作 M6 评估项（待验证）；本 ADR 不预设、不承诺。
- **差分目录**：生成器/快照/白名单归 Rust Core 写区 `crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`；输入夹具仍 QA `tests/fixtures/**`；**不新建 `tests/oracle/**` 写区**。`known-deviations.json` 默认 `[]`，新增须 `ticket`+`approvedBy`（Lead/Architect 评审）。
- **`crates/outline`**：M2 不建，先落 `fye-md-core::outline`/`toc`（R2-3 票面写区保持 `crates/md-core/**`），M4 再拆。
- **export 生产路径 / Tier 2**：R2-4 Tier 1 已过（34/34 0 diff，R2-5 扩例；KaTeX/Shiki/Mermaid 留 TS 注入）；**生产路径仍 TS**（真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS）；**R3-11 不切 export 生产路径、不新增 command**（2026-12-22，**ADR-0004 Accepted**：A 为 M3/M4 默认，B/C/D 留 M4 评估）；**Tier 2 与生产路径切换归 M4 另裁**；`copy-as-html.ts` 随该裁决。
- **R2 期间与 M2 后不裁剪 TS 基线**：`packages/markdown-core`/`packages/export` 整包保留（M1 临时基线 + oracle 载体）；**R2-5 不裁剪**（前端生产路径仍 import 两者，裁剪会破 build/单测），裁剪延后到 M3/M4 前端切 Rust core 之后另票（2026-12-22 裁定）；**不得在 R2-1 开工时删 TS 源码**。**browser/e2e 腿（内部测试腿，ADR-0006 定位更新）保留 TS 基线作测试支撑**：`outline-model.ts`/`outline.worker.ts` 用 `packages/host/src/outline.ts`、`search-service.ts` 用 `search-engine.ts`、`packages/markdown-core` 的 `parseDocument`/`buildOutline`/`headingIds`/links/footnotes/search targets 与 `packages/export` TS 渲染仍被使用；**R4-6 已重定（ADR-0003 Decision 13）**：browser/e2e 腿去留裁定 + 按裁定裁剪/改名（不预设裁剪量）；保留（推荐；R3-9 122 e2e 依赖）则整篇解析/导出不删、只做测试/渲染支撑边界标注+死代码审计、不改名 `md-edit-helpers`；退役则仅可删仅 browser 腿消费的 `outline.ts`/`search-engine.ts` 等，整篇仍须保留（find/anchor 兜底/TS 导出）；「删整篇」须 Tier 2 切 Rust 导出 + find/anchor 兜底切 Rust 后才成立。
- **R3-11 口径（2026-12-22）**：「生产 import 不再引用 TS 整篇解析/导出」= **Tauri 真壳生产分支**；browser/e2e 腿与编辑期同步 helper 保留 TS、不计入。逐点：`anchor-link.ts` 快路径用 outline 数据（R3-2 后即 Rust `host_outline_build`）、**兜底 `headingIds`/`parseDocument` 留 TS**（`OutlineData.flat` 不含空标题/纯标点标题的 `#section` id，`buildOutline` 按设计不进树）；`frontmatter-warning.ts` 的 `parseFrontMatter` 留 TS helper；`packages/host/src/outline.ts`/`search-engine.ts` 仍被 browser/e2e 腿使用，**R3-11 不删 TS 整篇部分**；`search-engine.ts` 消费点切 Rust 归 **R4-2**（R3-2 不接 `search.*`，R3-5 U18 先回归浏览器/worker 腿）；`export-html.ts`/`copy-as-html.ts` 按 ADR-0004 不切（Tier 2 未定）。

5.9 **M1 临时 TS 基线（R1-9）**：M1 期间 `packages/host`、`packages/markdown-core`、`packages/export` 作为**临时 TS 基线**存在（R1-9；由 Frontend/Editor-UI 维护，`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护；写区表见 `AGENTS.md` 新增行「M1 临时 TS 基线（R2/M4 替换后删除）」），目的是让 M1 前端/编辑器能跑。**R2 用 `fye-md-core`/`fye-export` 替换生产调用点，M4 用 Rust host（`fye-host` 及子 crate）替换后删除**；**R2 期间与 M2 后整包保留作 oracle 载体、不裁剪**；裁剪延后到 M3/M4 前端切 Rust core 之后另票（ADR-0003 Decision 7/9，2026-12-22 修订）。**browser/e2e 腿保留 TS 基线作测试支撑**（R3-11 不删 TS 整篇部分；R4-6 裁剪以 browser/e2e 腿去留为前提——保留则整篇解析/导出不删、R4-6「瘦 helper 子集」口径需重定）。它们不是长期双实现，不改变 §5.8/ADR-0003 的 A 方案边界——编辑期同步 helper 按 ADR-0003 长期留 TS 作渲染支撑，与 R1 临时基线是两件事。

## 6. 安全边界落点（继承 ADR-0006/0011/0014/0025）

| 边界 | 旧仓落点 | 新仓落点 | 约束 |
|---|---|---|---|
| `md-asset://` 根白名单 | `main/asset-protocol.ts`、`packages/host/asset-roots.ts` | `fye-host`（M4 `asset-proto`） | 只服务已打开文档目录/工作区根；解码→resolve→relative→拒 `..`；整体替换语义 |
| 远程图代取 | `main/remote-image.ts`、`remote-image-guard.ts` | `fye-host`（M4 `remote-fetch`）+ `host_remote_image_fetch` | 只 http/https；拒 `file:`/`blob:`/`md-asset:`；渲染页 CSP 零改（ADR-0014） |
| `open-url` 协议白名单 | `main/open-url.ts` | `feiye-app`（`host_open_external`） | http/https/mailto → 系统浏览器；`file:` → 系统打开；其余拒 |
| 工作区写通道根限定 | `packages/host/workspace-mutation.ts` | `fye-host`（M4 `fs-host`） | root 由宿主登记（`host_workspace_set_root`），不信渲染层转述（ADR-0025） |
| CSP | `apps/desktop/src/renderer/index.html` | Tauri 载体（待 M1 探针回填，ipc-contract §5） | 三套模板不许混用；扩面走 ADR-0011 §4 |
| 导出零脚本 | `packages/export` CSP 模板 | TS 保留 / `fye-export` | `default-src 'none'` 等模板一字不改 |

## 7. 待验证与未决

| 项 | 说明 | 何时定 |
|---|---|---|
| `fye-host → fye-md-core/fye-export` 依赖边 | 目标方向但当前未加；加之前 Architect review | M4 开工前 |
| 块模型单源（Rust `BlockInfo` vs TS `BlockInfo`） | 两条解析路线对齐；ADR-0001 块模型契约 | R2-1 前 |
| `editor-core`/`widgets` 同步 helper 归属（§5.8） | **ADR-0003 Accepted**（2026-12-21；2026-12-22 修订）：helper 留 TS；**TS 基线裁剪延后到 M3/M4 前端切 Rust core 之后另票（R2-5 不裁剪）**；改名另票；`crates/outline` M2 不建；export 生产路径暂 TS、切换归 M3/M4 | M2 出口记「延后（不判）」 |
| `fye-export` 生产路径切换 | Tier 1 已过（R2-4）；生产路径暂 TS；**R3-11 不切 export、不新增 command**；切换/Tier 2 归 M4（ADR-0004 draft）；不允许双轨并行进生产、不降级渲染 | M4 |
| M1 临时 TS 基线（R1-9） | `packages/host`/`packages/markdown-core`/`packages/export`；**R2 期间与 M2 后整包保留作 oracle 载体、不裁剪**；**裁剪延后到 M3/M4 前端切 Rust core 之后另票**；Rust core 能力已由 oracle 25/25 0 diff 证明，前端生产路径切换归 M3/M4；M4 用 Rust host 替换后删除；编辑期 helper 按 ADR-0003 留 TS | M3/M4 切换票时核对 |
| export 生产路径 / Tier 2（ADR-0004 Accepted） | R3-11 不切 export、不新增 command；生产仍 TS（真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取）；**A 为 M3/M4 默认**，B/C/D 留 M4 评估；不允许降级渲染换「无 TS core」 | M4 评估 B/C/D |
| R3-11 口径（§5.8） | Tauri 生产分支切 Rust；browser/e2e 腿与编辑期 helper 保留 TS；anchor-link 兜底/`frontmatter-warning`/`outline.ts`/`search-engine.ts` 留 TS；搜索切 Rust 归 R4-2；export 不切（ADR-0004） | R3-11 开工前 Lead 同步票面/M3-scope |
| R4-6 TS 基线裁剪（重定，ADR-0003 Decision 13） | 改为「browser/e2e 腿去留裁定 + 按裁定的裁剪/改名（不预设裁剪量）」：保留（推荐）→ 整篇解析/导出不删、只做测试/渲染支撑边界标注+死代码审计、不改名 `md-edit-helpers`；退役 → 可删仅 browser 腿消费的 `outline.ts`/`search-engine.ts` 等，整篇仍留（find/anchor 兜底/TS 导出）；「删整篇」须 Tier 2 切 Rust 导出 + find/anchor 兜底切 Rust | R4-6 开工前裁定/重评 |
| ADR-0012 资产纪律在 TS 保留包的重述 | 「入口即资产面」纪律对 `export`/`widgets` 入口仍适用 | R0-5 前端迁入时 |
| ADR-0015 worker 解析条件 | Tauri 2 下 worker 载体变；若仍保留 Web Worker 需重评 | M1 探针后 |
| `tauri` 在 Linux 的编译门控 | 现用 `cfg(any(windows, macos))` 门控 + 占位分支；真壳只在 Win/mac runner 编译验证 | M1 出包占位 |
| crate 边界自动门禁 | 现无；建议 M1 加 `cargo tree` 断言 | M1 CI |
| `fye-ipc` 与 `shared/api.ts` 一致性机检 | 字段集合对拍测试 | M1 |

## 8. 与 AGENTS.md 写区表的对齐

- `crates/md-core/**`、`crates/export/**` → Rust Core；`crates/host/**`、`crates/ipc/**`、`apps/desktop/src-tauri/**`、根配置 → Rust Host/Platform；`apps/desktop/src/**`、`packages/editor-core/**` → Frontend/Editor-UI；`packages/widgets/**`、`themes/**` → Widgets/Themes。
- **M2 不新建 crate**：`outline`/`toc` 与搜索匹配半边落 `crates/md-core/**`（Rust Core，R2-3）；`crates/export/**` 变实（R2-4）。无需改 `AGENTS.md` 写区表。
- **M4 拆出的 8 个 crate**：`crates/outline/**` 归 Rust Core（R2-3 owner；M4 拆出时 Architect 同步 `AGENTS.md` 写区表），`crates/fs-host`/`settings`/`search`/`attach`/`asset-proto`/`remote-fetch`/`platform` 归 Rust Host/Platform（落地票里由 Lead 写入 `AGENTS.md` 写区表；在此之前按 `crates/host/**` 归 Rust Host/Platform，因拆出动作由 Host/Platform 落 `Cargo.toml`）。
- **旧仓 `HEHY` 只读**：本文所有旧仓路径仅作证据，不改。
- **TS 保留包边界**的定案源：[ADR-0003](../adr/0003-sync-helpers-boundary.md)（编辑期同步 helper 留 TS）与 [ADR-0001](../adr/0001-tauri-shell.md)（Tauri 壳/crate 边界）。
