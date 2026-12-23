# feiye-rs · ADR 目录与继承判定（R0-2）

> **状态**：M0 产出（2026-12-21，Architect）。本文是「旧仓 27 篇 ADR → 新仓」的**唯一继承清单**。
> **旧仓原文只读**：判定不改写 `HEHY/src/docs/adr/0001–0027` 一字；需要改写/作废的，在新仓以「新 ADR / 新仓文档」落位。
> **旧仓出处**：`Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）；`HEHY/src/docs/adr/*.md`（27 篇，2,023 行）。
> **新仓落位**：`docs/architecture/crate-boundaries.md`、`docs/architecture/ipc-contract.md`、`docs/adr/0001-tauri-shell.md`、`docs/adr/0002-ipc-contract.md`。

## 1. 判定口径

| 判定 | 含义 |
|---|---|
| **继承** | 规则的**意图与约束**原样成立，新仓照此执行；落位=原 ADR 号（在新仓文档里引用）+ 承接位置（若 `crates/` 或 TS 包改名） |
| **改写** | 规则意图保留，但**载体/宿主换了**（Electron → Tauri、TS 包 → Rust crate、`main` → `app`），必须以新 ADR 或新仓文档重述，删去 Electron 专属字面 |
| **作废** | 规则依赖 Electron 专属实现细节（如 `executeJavaScript`、`webContents`、`BrowserWindow`），新栈下无对应物，或前提已不成立 |

**编号规则**（新仓，4 位数字，从 `0001` 起）：

1. 新仓 ADR 独立编号，**不续旧仓编号**（旧 0001–0027 只作引用，不占用新号）。
2. 新 ADR 首行写「关联旧仓 ADR-XXXX」；改写旧规则时，新 ADR 是裁定源，旧 ADR 留作史实。
3. 状态沿用旧仓口径：`draft`（草案，未裁定）/ `accepted`（已定）/ `superseded`（被取代，留档不改）。
4. 文件名 `NNNN-<kebab-slug>.md`；`README.md` 只维护索引表，不承载决策正文。
5. 只在「旧规则载体会变」或「新增跨包/跨 crate 约束」时立新 ADR；照抄旧规则不立新号。

## 2. 逐篇判定（0001–0027）

| # | 旧仓 ADR | 判定 | 一句理由 | 新仓落点 |
|---|---|---|---|---|
| 0001 | 包边界与 widget 契约（依赖方向、`WidgetDescriptor` 四名、两条解析路线、降级路径、块模型 `BlockInfo`/`BlockKind`） | **改写** | 拓扑（单向依赖、契约归属、两条解析路线）保留；载体从 pnpm 包改为 Rust workspace crate + 保留 TS 包，须重述为 crate 边界图与 TS 保留包边界。 | `docs/architecture/crate-boundaries.md` §2/§3/§5/§5.8；新 ADR-0001 §3；新 ADR-0003 |
| 0002 | 混合实时预览：唯一状态是 `EditorState`，预览是视图层纯派生，块级展开 | **继承** | 核心交互模型不变；全在 `editor-core`（TS 保留），无宿主依赖。 | TS 保留包（`packages/editor-core`），本仓不改 |
| 0003 | 单一 HTML 渲染器：`export` 依赖 `@md-studio/widgets/render`，`/render` 零 DOM 零 CM6 | **改写** | 依赖方向语义保留，但 `packages/export` 在 2.0 换成 Rust `fye-export` crate 后不再依赖 widgets 的 TS 入口；**单一渲染器原则与「render 入口零 DOM」必须由新文档重述**。 | `docs/architecture/crate-boundaries.md` §5（TS 保留包部分不变）；`fye-export` 揭开时在 R2-4 前补 ADR |
| 0004 | 导出 HTML 零脚本 + 严格 CSP（固定 meta；`allowScripts` 默认永不为真；`<br>`/整串注释窄例外） | **继承**（一处改写） | 安全契约原样成立；仅「PDF 就绪握手由 main `executeJavaScript` 轮询」失去载体，改由目标 WebView 后端（WebView2 `PrintToPdf` / WKWebView `createPDF`）承接，需在 `fye-export` 揭开时声明。 | `docs/architecture/crate-boundaries.md` §5；ADR-0004 Decision 5 标「待重述」 |
| 0005 | 主题 token 单源（`themes/src/tokens.ts` → CSS / Shiki / Mermaid；零 fallback 裸引用） | **继承** | 主题仍走 token→CSS；`themes` 保留 TS 叶包，Rust 侧不另起一套。 | TS 保留包（`packages/themes`） |
| 0006 | 双运行时边界：渲染层只依赖 `FileService`/`RendererHost`；`md-asset://` 白名单 | **改写**（宿主实现）+ **继承**（意图） | 接口边界与 `md-asset://` 白名单语义保留；`RendererHost.runtime` 增 `'tauri'`、Electron 适配器换 Tauri 适配器，由新 ADR-0002 承接。 | `docs/adr/0002-ipc-contract.md` §2/§9；`docs/architecture/crate-boundaries.md` §5；`docs/architecture/ipc-contract.md` §9 |
| 0007 | widget 投影的引用解析：定义索引随投影传入，缓存按定义内容分桶 | **继承** | 纯 `editor-core` + `markdown-core` 机制，与宿主无关。 | TS 保留包 |
| 0008 | HTML 块内围栏代码先渲染（1.8.0 起） | **继承** | 纯 `markdown-core`/`widgets` 渲染契约，与宿主无关。 | TS 保留包 |
| 0009 | lezer 增量解析 fragment 复用的 fail-safe 宽门 | **继承** | 全在 `editor-core/scan.ts` + `@lezer/markdown@1.8.1`；CM6 前端保留，问题原样存在。 | TS 保留包 |
| 0010 | 行内高亮 `==x==` 自研双解析器；`<br>`/上标下标修订 | **继承** | AST 形状/渲染契约与宿主无关。 | TS 保留包（`markdown-core` 若在 M2 迁 Rust，`highlight` 节点形状须随 `md-core` 差分测试保留，见 R2-2） |
| 0011 | 白名单策略与裁决：CSP 分套、`md-asset://` 根白名单、`open-url` 协议白名单、DOMPurify 白名单、扩面规则 | **继承**（桌面 renderer CSP 条目改写） | 三套模板不许混用的原则保留；**桌面 renderer 的 CSP 从 Electron `index.html` meta 换到 Tauri（WebView2/WKWebView 载体）**，且 `md-asset://` 注册换 `register_uri_scheme_protocol`；扩面规则原样沿用。 | `docs/adr/0001-tauri-shell.md` §5；`docs/architecture/ipc-contract.md` §10；`docs/architecture/crate-boundaries.md` §6 |
| 0012 | 主进程资产纪律：只引无重资产的包子入口 | **改写**（TS 部分继承） | Electron main/preload chunk 图的概念在新栈不存在；**保留的 TS 包仍有「包入口 re-export 面=资产面」纪律**（`export`/`widgets` 的入口不许把重资产拖进入口图），Rust 侧以 workspace 依赖与 `Cargo.toml` 评审替代，需重述。 | `docs/architecture/crate-boundaries.md` §5/§7 |
| 0013 | 块级 widget 事件放行权归 `editor-core`（三张具名表、鼠标放行面） | **继承** | 纯 `editor-core` 机制。 | TS 保留包 |
| 0014 | 远程图导出内联走主进程代取（渲染页 CSP 零改动） | **改写**（载体）+ **继承**（语义） | 代取语义、URL 白名单、失败形状保留；Electron main 代取器换 Rust 宿主（`fye-host`/`remote-fetch` 能力）+ `tauri-plugin-http` 一类能力，须在新 ADR-0002 后按 IPC 契约落 command。 | `docs/architecture/ipc-contract.md` §2（`host_remote_image_fetch`）；`docs/architecture/crate-boundaries.md` §3 |
| 0015 | worker bundle 按 worker 环境语义解析依赖（Electron worker） | **作废**（待验证） | 该规则针对 Electron `worker_threads` + rolldown-vite 的 DOM 变体解析问题；Tauri 2 下 worker 载体变化，暂无直接对应物。若前端仍有 Web Worker（大纲/搜索）则另评估。**标注待验证**，不在 M0 下断言消失。 | `docs/architecture/crate-boundaries.md` §7（待验证项） |
| 0016 | 高亮视口拉取门：拉取集=与 `visibleRanges` 相交的块 | **继承** | 纯 `editor-core`。 | TS 保留包 |
| 0017 | 切主题重配通道：theme 变化不触发 preview 整体重配 | **继承** | 纯 editor-core/Host 面；`preview-reconfigure.ts` 属保留前端。 | TS 保留包 |
| 0018 | CM6 6.43.15 每键 `updateInner` 副作用面（pnpm 补丁主线＋并行报上游） | **继承** | 渲染层仍是 CM6，补丁机制照旧；本地补丁仍走 `pnpm-workspace.yaml` `patchedDependencies`。 | TS 保留包 + 根配置（Host 写区） |
| 0019 | 高亮通知定域：syntaxReady 重算面收窄（spans 引用缓存）+ 收敛不变量 | **继承** | 纯 `editor-core`。 | TS 保留包 |
| 0020 | 高亮通知不收敛根治：淘汰登记+重填静默（cappedOut） | **继承** | 纯 `editor-core`。 | TS 保留包 |
| 0021 | 大文档标签切换滚动恢复：锚点行恢复+收敛循环 | **继承** | 纯 `editor-core` 导出 + 前端接线。 | TS 保留包 |
| 0022 | 图片尺寸缓存跨会话持久化（LRU 4096、schemaVersion、mtime 校验） | **继承**（端口）+ **改写**（落盘实现） | 端口/seam/键/CAP 语义保留；`userData/image-size-cache.json` 由 Rust 宿主 `fye-host`/`settings` 持有并落盘（数据目录仍 `%APPDATA%\HEHYMD`）。 | `docs/architecture/crate-boundaries.md` §3；`docs/architecture/ipc-contract.md`（IPC 如需要则新开 command） |
| 0023 | focus/typewriter 模式初值烘入（facet 载初值，field create 读 facet） | **继承** | 纯 `editor-core` + 前端装配。 | TS 保留包 |
| 0024 | HTML→MD 粘贴转换：引 turndown + Joplin gfm 插件，不自研 | **继承**（优先留 TS） | 粘贴在渲染层触发，`markdown-core/src/html-to-markdown.ts` 深模块保留；若 M2 迁 Rust 再评估（低优先级，长尾规则表不适合重写）。 | TS 保留包；`docs/architecture/crate-boundaries.md` §5（标注留 TS） |
| 0025 | 文件树 CRUD 变更通道：写盘独占 main 进程，冲突不覆盖，删除两段式 | **继承**（语义）+ **改写**（载体） | 语义（root 限定、conflict、trash→deleteHard 两段）原样保留；「写盘独占 main」在新栈为「写盘独占 Rust 宿主」，校验算法与 `WorkspaceMutationResult` 判别联合保留。 | `docs/architecture/crate-boundaries.md` §3；`docs/architecture/ipc-contract.md` §2（`host_workspace_*`） |
| 0026 | A 宽门邻域存活判定收窄（部分采纳） | **继承** | 纯 `editor-core/scan.ts`。 | TS 保留包 |
| 0027 | macOS 作为第二目标平台（arm64、ad-hoc 签名、不公证、两列键位表） | **改写**（出包/窗口）+ **继承**（口径） | 平台口径（Win 主 + mac arm64 次、Linux 不做、两列键位单表、ad-hoc 不公证）保留；mac 出包链/首个窗口 chrome 由 Tauri 重做（`tauri.conf.json` `CFBundleDocumentTypes`、Tauri macOS 菜单、WKWebView PDF），须在 M1 探针（R1-4/R1-5/R1-7）回填。 | `docs/adr/0001-tauri-shell.md` §6；`docs/architecture/ipc-contract.md` §10（R1-3/R1-5/R1-7） |

## 3. 重点判定说明

### 3.1 ADR-0006（FileService / RendererHost）——继承意图，改写宿主

旧仓把「渲染层只见接口」定为双运行时边界（`docs/adr/0006-dual-runtime-boundary.md`），落实为 `packages/host/src/contracts.ts` 的 `FileService`/`RendererHost` 与 `renderer/src/services/index.ts` 的组合根。新仓**保留这两个接口**（它们是换壳成本被隔离的根因），只做三处改写：

1. `RendererHost.runtime` 增加 `'tauri'`；组合根按运行时注入 `tauri-file-service.ts`（新）替代 `electron-file-service.ts`。
2. `window.host`（preload）→ Tauri `invoke`/`listen` 的窄桥，方法面与 `HostApi`（`shared/api.ts` 629 行）逐条对应。契约见 `docs/architecture/ipc-contract.md`。
3. `md-asset://` 用 `register_uri_scheme_protocol` 注册，白名单算法（解码→resolve→relative→拒 `..`）照搬 `asset-roots.ts`。

细节裁定见新仓 [ADR-0002](0002-ipc-contract.md) §2/§9。

### 3.2 ADR-0003 / ADR-0004（单渲染器 / 零脚本导出）——原则继承，载体等 `fye-export` 揭开

- 0003 的「编辑期与导出共用同一渲染器」在 2.0 前半段仍是 TS `packages/export`（保留），原则不动；当 `fye-export` 在 M2 揭开、TS `packages/export` 退场时，须以新 ADR 声明 Rust 侧如何继续保证「编辑期/导出同构」（当前设计：导出物料仍在渲染层生成，Rust 只负责「问路径+写字节+打印」，对齐旧 `services/export-html.ts` 分工，见 `docs/architecture/ipc-contract.md` §6）。
- 0004 的零脚本 + CSP 模板是安全契约，Rust/TS 两侧都不可放宽；唯一失去载体的是 Decision 5（`executeJavaScript` 轮询就绪握手），在 `fye-export` 揭开时由 WebView 目标后端承接，M1 探针 R1-4 出样张前不定案。

### 3.3 ADR-0011（HTML 白名单）——继承，桌面 CSP 改写

- 三套 CSP 模板不许混用、`md-asset://` 根白名单、`open-url` 协议表、DOMPurify 白名单、扩面规则全部继承。
- **桌面 renderer CSP** 从 `apps/desktop/src/renderer/index.html` 的 meta 迁到 Tauri 载体上；`csp` 在 Tauri 的载体形式（`tauri.conf.json` 的 `app.security.csp` 或 WebView 注入）**M1 实测前不写死**，`docs/adr/0001-tauri-shell.md` §5 与 `docs/architecture/ipc-contract.md` §10 只记「须保留：`default-src 'self'`、`script-src 'self' 'wasm-unsafe-eval'`、`style-src 'self' 'unsafe-inline'`、`img-src 'self' data: https: md-asset:`、`font-src 'self' data:`、`connect-src 'self'`、继承面四条 `'none'`、不写 `worker-src`」的语义集合，形式待探针回填。
- `object-src`/`base-uri`/`frame-src`/`form-action` 的 `'none'` 继承面一字不改。

### 3.4 ADR-0027（macOS 第二目标）——口径继承，mac 载体重做

- 保留：Windows 11 x64 一等、macOS arm64 第二、Linux 不做；`apple-platform` 门控 + 两列键位单表；ad-hoc 签名（不公证）；最低 macOS 13（旧仓 1.10.2 实测回填）。
- 重做：mac 出包链（旧仓 `scripts/dist-mac-*` 是 Electron 专用）→ Tauri bundler；`open-file` 事件（旧仓 `app.on('open-file')`）→ Tauri macOS 打开事件；窗口 chrome（旧仓 `window-chrome.ts` 非 win32 早退）→ Tauri 窗口 API；`tauri.conf.json` 的 `CFBundleDocumentTypes`；WKWebView PDF 分页/字体（探针 R1-4）。
- mac 原生菜单栏：旧仓「mac 一定有全局菜单栏、`setMenuBarVisibility(false)` 无效」，Tauri 2 下原生菜单 API 能力**待验证**（R1-3）。

### 3.5 边界定案：`editor-core`/`widgets` 对 `markdown-core` 的同步依赖——A 方案（Lead 2026-12-21；ADR-0003 Accepted）

旧 `editor-core` 在每键同步路径上从 `@md-studio/markdown-core` 取**运行时**函数（不只是类型）：`parseFragmentWithReferences`/`parseFragment`/`scanInlineMath`/`maskCodeRegions`/`parseFrontMatter`/`parseDocument`/`parseTableSource`/`performTableSurgery`/`locateTableCell`/`imageWidthOf`/`isHtmlCommentOnly`/`scanFenceRanges`/`lines`/`collectSearchTargets`/`compileMatcher`/`searchTargets`/`decodeCharacterReference` 等（逐文件见 `crate-boundaries.md` §5.8 与 ADR-0003）。`packages/widgets/src/render/html.ts` 也取 `lines`/`scanFenceRanges`、`image.ts` 取 `imageWidthOf`。这些调用不能改走异步 Tauri IPC。

**Lead 2026-12-21 裁定：按 A 作为 M2 基线**——整篇解析/导出/搜索/索引迁 Rust（`fye-md-core`/`fye-export`），**编辑期同步 helper 与 widget 片段投影留 TS** 作渲染支撑面；「M2 生产路径无 TS core」口径改为「整篇解析（导出/大纲/TOC/搜索索引/跨文件搜索）与导出/搜索/索引无 TS core；编辑期同步 helper 允许 TS」。**`parseDocument` 的 TS 保留调用点清单**（Rust Core 评审补正，不止 `find.ts`）：`editor-core/find.ts`（查找面板）、`apps/desktop/src/editor/anchor-link.ts`（锚点跳转兜底）、`apps/desktop/src/services/copy-as-html.ts`（复制为 HTML）；`packages/host/src/outline.ts` 随 R2-3 迁走已删（2026-12-22）；**`packages/export` 生产路径（`services/export-html.ts` 动态 import）在前端切 Rust core 前也属 TS 渲染支撑面**。**R2 期间与 M2 后整包保留 `packages/markdown-core`/`packages/export`（M1 临时基线 + oracle 载体）；裁剪（瘦 helper 子集）延后到 M3/M4 前端切 Rust core 之后另票（2026-12-22 裁定，R2-5 不裁剪）**；改名 `packages/md-edit-helpers` 另票。「M2 生产路径无 TS core」按 ADR-0003 Decision 2：指 **Rust core 具备等价能力并经 oracle 34/34 0 diff 证明**，不指前端生产路径已切换（切换归 M3/M4）。B（`md-core` 编 WASM）留 M6 评估（待验证）；C（lezer 重写投影）否。`MdNode`/`BlockInfo` 类型单源在 TS、Rust 同形镜像；AST JSON 契约源 = oracle 快照；`ParsedDocument.frontMatter` 补进 Rust 镜像；`data` 默认纳入镜像。**R3-11 口径（2026-12-22）**：「生产 import 不再引用 TS 整篇解析/导出」= **Tauri 真壳生产分支**；browser/e2e 腿（内部测试腿）与编辑期同步 helper（`find.ts`/`anchor-link.ts` 兜底/`frontmatter-warning.ts` 等）保留 TS、不计入；`anchor-link.ts` 快路径走 Rust outline、兜底留 TS `headingIds`（`OutlineData.flat` 不含空标题 `#section` id）；`packages/host/src/outline.ts`/`search-engine.ts` 仍被 browser/e2e 腿使用，R3-11 不删 TS 整篇部分；搜索 Rust 接线归 R4-2；**R3-11 不切 export 生产路径、不新增 `host_export_render`/`host_md_parse`**（Tier 2 未定，真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取留 TS；见 [ADR-0004](0004-export-production-tier2.md) draft，export 两项记「不判/延后」）。细则见新仓 [ADR-0003](0003-sync-helpers-boundary.md)（**Accepted 2026-12-21**，2026-12-22 修订 R3-11 口径；评审记录 `0003-review-rust-core.md`）。**R3-11 落码 `ab89baa`**：anchor 快路径数据源 = Rust `host_outline_build`（R3-2 接线），兜底 `headingIds`/`parseDocument` 留 TS；3 条对拍单测；Tauri 生产分支唯一 Rust parse 消费点 = `host_outline_build`；不判/延后项逐条登记 `apps/desktop/README.md` §10；无新增 command、52 条不变、TS 整篇不删。详见 `crate-boundaries.md` §5.8。

### 3.6 M1 临时 TS 基线（R1-9）

M1 期间 `packages/host`、`packages/markdown-core`、`packages/export` 作为**临时 TS 基线**存在（R1-9；由 Frontend/Editor-UI 维护，`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护；见 `AGENTS.md` 写区表新增行「M1 临时 TS 基线（R2/M4 替换后删除）」），目的是让 M1 的前端/编辑器能跑起来。**R2 用 `fye-md-core`/`fye-export` 替换，M4 用 Rust host（`fye-host` 及子 crate）替换后删除**；**R2 期间与 M2 后整包保留作 oracle 载体、不裁剪**；裁剪延后到 M3/M4 前端切 Rust core 之后另票（ADR-0003 Decision 7/9，2026-12-22 修订）。它们不是长期双实现，不改变 §3.5/ADR-0003 的 A 方案：编辑期同步 helper 按 ADR-0003 留 TS 作渲染支撑（长期保留），与「R1 临时基线」是两件事——后者到 R2/M4 替换后删除。**browser/e2e 腿（内部测试腿）保留 TS 基线作测试支撑**（`outline-model.ts`/`outline.worker.ts`/`search-service.ts`/`export-html.ts` 的浏览器分支）；**R4-6 裁剪以 browser/e2e 腿去留为前提**——保留则整篇解析/导出不删、R4-6「瘦 helper 子集」口径需重定（2026-12-22）。详见 `crate-boundaries.md` §5.9。

## 4. 新仓 ADR 索引

| 新号 | 标题 | 状态 | 关联旧 ADR | 落点 |
|---|---|---|---|---|
| [0001](0001-tauri-shell.md) | Tauri 2 壳与宿主边界（`fye-app`/`fye-ipc`/`fye-host`/`fye-platform`） | draft（M0 草案，随 R0-9 评审） | 0001/0006/0011/0025/0027 | `docs/architecture/crate-boundaries.md` |
| [0002](0002-ipc-contract.md) | IPC 契约：command/event 命名、类型对齐、同步 IPC 待验方案 | draft（M0 草案，随 R0-9 评审） | 0006/0014/0018/0022/0025 | `docs/architecture/ipc-contract.md` |
| [0003](0003-sync-helpers-boundary.md) | 编辑期同步 helper 的 TS 边界（A：整篇解析/导出/搜索/索引迁 Rust，helper 留 TS） | **Accepted**（2026-12-21；Lead 同意 A + R2-1 前置评审 `01477c7` 已合入；评审记录 `0003-review-rust-core.md` 留档）；**M4 修订（2026-12-23，`b745f95`）**：D4/D6 `collectSearchTargets` 迁 Rust（R4-2 选 A；TS 仍留 find/browser 腿/oracle）；**P1=A-2 保旧**（跨文件搜索行级原文，targets 仅纯能力/oracle）；D13 2a 保留 browser/e2e 腿；R4-6=import 审计/边界/死代码候选（不改名不删整篇） | 0001/0007/0010/0024 | `docs/architecture/crate-boundaries.md` §5.8；`crates/md-core/docs/oracle-diff.md`；`docs/status/r4-6-import-audit.md`、`docs/status/r4-2-search-targets.md` |
| [0004](0004-export-production-tier2.md) | export 生产路径与 Tier 2：R3-11 不切 export、不新增 command；A 为 M3/M4 默认；Tier 2/生产切换归 M4 另裁 | **Accepted**（2026-12-22；Lead 同意草案：A 默认，B/C/D 留 M4 评估；R4-6 重定见 ADR-0003 Decision 13） | 0003/0004/0011 | `crates/export/README.md` §5；`oracle-diff.md` §7.7；R3-11/R4-6；关联新 0003/0001/0002 |

## 5. 计数与待补

| 判定 | 篇数 | 编号 |
|---|---:|---|
| 继承 | 20 | 0002/0004/0005/0007/0008/0009/0010/0011/0013/0016/0017/0018/0019/0020/0021/0022/0023/0024/0025/0026 |
| 改写 | 6 | 0001/0003/0006/0012/0014/0027 |
| 作废 | 1 | 0015（待验证，不作最终断言） |

> 计数按「主判定」归一行。主判定=改写 的 6 篇：0001/0003/0006/0012/0014/0027；主判定=继承但**含一处改写面**的 4 篇：0004（Decision 5 待重述）、0011（桌面 renderer CSP 载体）、0022（落盘实现）、0025（写盘载体）。改写面已在上表与 §3 逐条写明。

**待补（M0 后）**：

- ADR-0004 Decisions 5 的 WebView 目标后端承接声明（R1-4 探针结论后）。
- ADR-0003 的 Rust `fye-export` 单一渲染器声明：R2-4 Tier 1 已过（34/34 0 diff，R2-5 扩例），Rust 作为已验证等价能力；**R3-11 不切 export 生产路径，生产路径切换/Tier 2 归 M4**（2026-12-22，ADR-0004 draft）。
- ADR-0011 的桌面 CSP 载体形式回填（R1-3/R1-9 探针后）。
- ADR-0015 的作废/继承最终判定（Tauri 2 worker 载体实测后）。
- `editor-core`/`widgets` 同步 helper 归属：**A 已定并 Accepted**（ADR-0003，2026-12-21；R2-1 前置评审已合入）；helper 目录归属 = 瘦 `packages/markdown-core`（R2 期间与 M2 后整包保留；**裁剪延后到 M3/M4 前端切 Rust core 之后另票**）；改名 `packages/md-edit-helpers` 另立小票。
- **export 生产路径/Tier 2**：**ADR-0004 Accepted**（2026-12-22；A 为 M3/M4 默认，B/C/D 留 M4 评估；R3-11 不切 export、不新增 command）；**R4-6 重定**（ADR-0003 Decision 13）：browser/e2e 腿去留裁定 + 按裁定裁剪/改名，不预设裁剪量；browser 腿保留 + A 默认下整篇解析/导出不删（2026-12-22）。
- **M4 修订（2026-12-23，`b745f95`）**：R4-6 2a 保留 browser/e2e 腿（D13 落定；R4-6 = import 审计/边界标注/死代码候选，不改名不删整篇；D1 `host/node` 保留+标注）；R4-2 选 A：`collectSearchTargets` 迁 Rust（D4/D6 修订；TS 仍留 find/browser 腿/oracle）；**P1 落档（Lead 2026-12-23）：A-2 保旧**——Tauri 跨文件搜索保持旧 `scanTexts` 行级原文（与 browser/e2e 腿一致）；`collect_search_targets` 仅纯能力/oracle（R4-2 生产消费者=无）；A-1 不改（见 `docs/status/r4-2-search-targets.md` §5）。

## 6. 旧仓证据索引

- 旧 ADR 原文：`HEHY/src/docs/adr/0001–0027`（`HEHY/analysis/facts.md` §3 有 27 篇主题表）。
- 契约与桥：`apps/desktop/src/preload/index.ts`（453 行，`window.host`）、`apps/desktop/src/shared/api.ts`（629 行，`HostApi` 总表）、`packages/host/src/contracts.ts`（399 行，`FileService`/`RendererHost`）。
- 主进程：`apps/desktop/src/main/index.ts`（`registerIpcHandlers`）、`main/file-bridge.ts`、`main/asset-protocol.ts`、`main/search-bridge.ts`、`main/outline-ipc.ts`、`main/watch-bridge.ts`、`main/menu-electron.ts`、`main/close-confirm.ts`。
- 架构调研：`HEHY/analysis/arch-research.md` §1.1–1.5、§3.1–3.4；总体设计：`HEHY/rust-refactor/总体设计.md` §4。
