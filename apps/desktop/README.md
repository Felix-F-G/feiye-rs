# 扉页桌面端（`apps/desktop`）— R0-5 前端/编辑器基线迁入说明

| 项 | 值 |
|---|---|
| 票 | R0-5 前端/编辑器基线迁入与 Tauri 适配接口 |
| 来源 | 旧仓 `Felix-F-G/HEHY` **master @ `ff6d0453`**（版本 1.12.2，快照 `HEHY/src` 无 `.git`，按任务书口径记录） |
| 写区 | `apps/desktop/src/**`、`packages/editor-core/**`、`packages/widgets/**`、`themes/**`（本轮另按 Lead 授权落 `apps/desktop/index.html`、`apps/desktop/csp-meta.test.ts`、`apps/desktop/package.json`、`apps/desktop/src/shared/**`、`apps/desktop/resources/icon-32.png`、本 README） |
| 性质 | **复制 + 仅 import 路径的机械修正 + 文档 + 1 个不接线的 Tauri 适配器占位**；不改渲染层行为、不改旧仓、不改根配置 |

## 1. 已迁入（逐文件 sha256 与旧仓一致，文件集完全相同）

| 新仓路径 | 旧仓来源 | 文件数 | 备注 |
|---|---|---|---|
| `apps/desktop/src/**` | `HEHY/src/apps/desktop/src/renderer/src/**` | 210 | 122 个测试 + 88 个非测试；相对结构原样保留（含 `editor/`、`services/`、`tree/`、`outline/`、`settings/` 等 13 个子目录） |
| `apps/desktop/index.html` | `HEHY/src/apps/desktop/src/renderer/index.html` | 1 | Vite 入口（`/src/main.tsx`、CSP meta 单源）；**Lead 授权复制** |
| `apps/desktop/csp-meta.test.ts` | `HEHY/src/apps/desktop/src/renderer/csp-meta.test.ts` | 1 | M1-18 CSP 白名单门禁测试，读同目录 `index.html`；**Lead 授权复制** |
| `packages/editor-core/**` | `HEHY/src/packages/editor-core/**` | 150 | 原样：`package.json`（`@md-studio/editor-core`）、`tsconfig.json`、`DESIGN.md`、`src/`（含 `__fixtures__`/`__snapshots__`） |
| `packages/widgets/**` | `HEHY/src/packages/widgets/**` | 31 | 原样：`package.json`（`@md-studio/widgets`）、`tsconfig.json`、`DESIGN.md`、`src/{IMPL,render,registry}` |
| `themes/**` | `HEHY/src/themes/**` | 26 | 原样落仓根：`package.json`（`@md-studio/themes`）、`src/`、`*.css`、`README.md`、`screenshots/`、`palette-compare-*.html` |
| `apps/desktop/src/shared/**` | `HEHY/src/apps/desktop/src/shared/**` | 17 | **Lead 拍板 B 后追加迁入**：`api.ts`（`HostApi` 契约总表）、`app-menu.ts`、`shell.ts` 等；其中 `api.ts` / `app-menu.ts` 引 `@md-studio/host`，`release-notes.test.ts` 用 `node:fs`（测试侧） |
| `apps/desktop/resources/icon-32.png` | `HEHY/src/apps/desktop/resources/icon-32.png` | 1 | **Lead 授权 R0-5 例外**：`App.tsx:82` 标题栏图标 `?url` 资产 |

核对方式（复制后立即执行）：对每棵树做 `find . -type f | sort | xargs sha256sum | sha256sum`，新旧两边汇总哈希逐棵相等；文件名集合 `diff` 为空；无 `node_modules`/符号链接/隐藏文件。
新增（非复制）：`apps/desktop/package.json`（按旧 `apps/desktop/package.json` 改造，见 §4）、`apps/desktop/src/services/tauri-file-service.ts`（§6）、本 README。

**仅 import 路径的机械修正（Lead 拍板 B，不改行为）**：`renderer/src` 平移为 `apps/desktop/src` 后，`shared` 落 `apps/desktop/src/shared`、icon 落 `apps/desktop/resources/icon-32.png`；72 个文件、88 行 import 路径随之调整（87 条 `shared` + 1 条 `resources`）：
- depth-1 文件 `../../shared/*` → `./shared/*`（如 `App.tsx`、`main.tsx`）；depth-2 文件 `../../../shared/*` → `../shared/*`（如 `editor/`、`services/`、`close-confirm/` 下）；
- `App.tsx:82` `../../../resources/icon-32.png?url` → `../resources/icon-32.png?url`。

核对：改后全部相对 import 解析成功（脚本逐条验证 0 断）；与旧仓逐行 diff 仅这 88 行 import 路径不同（无其它行改动）；旧仓无文件丢失、新仓仅多 `shared/`（17）+ `services/tauri-file-service.ts`。

## 2. 未迁入（不在 R0-5 写区或按票面排除）

| 旧仓路径 | 文件数 | 原因 / 现状 | 影响 |
|---|---|---|---|
| `apps/desktop/src/main/**` | 80 | Electron 主进程，Tauri 侧由 `apps/desktop/src-tauri/**` + `crates/host`、`crates/ipc` 取代（R0-4 起） | 不迁 |
| `apps/desktop/src/preload/**` | 1 | `window.host` 桥（`contextBridge` + `ipcRenderer`），由 Tauri command/event 取代（R1-9） | 不迁；见 §3 映射 |
| `packages/host/**` | 49（29 非测试） | 提供 `@md-studio/host`（`FileService`/`RendererHost` 契约 + 纯函数），不属于 R0-5 写区 | **阻塞 typecheck / install**（85 个文件 import `@md-studio/*`） |
| `packages/markdown-core/**` | 38（22 非测试） | 提供 `@md-studio/markdown-core`，被 editor-core/renderer 使用 | **阻塞 typecheck** |
| `packages/export/**` | 23（14 非测试） | 提供 `@md-studio/export`，被 `services/export-*.ts` 动态/类型 import | **阻塞 typecheck** |
| `apps/desktop/build/**`、`electron-builder.yml`、`electron.vite.config.ts`、`vite-optimize-deps.config.ts`、`vite.preview.config.mts` | 5 | Electron 构建/打包链；Vite/Tauri 配置由 rust-host 落根配置 | M1 由 Tauri 配置取代 |
| `tests/**`、`scripts/**`、`design-lab/**`、`docs/**` | — | 各属 QA/Release/Designer/Lead 写区 | 不属 R0-5 |

## 3. Electron 依赖点清单（对迁入树实测，非推测）

**结论：迁入树里没有任何 `import 'electron'` / `ipcRenderer` / `contextBridge` / `window.api` 用法，也没有任何文件 import `main/**` 或 `preload/**`。** 渲染层唯一的宿主接触面是 typed `window.host: HostApi` 桥（经 `readHostBridge()` 读取）；`ipcRenderer` 只出现在 `services/electron-file-service.ts` 的**注释**里。`window.host` 在非测试代码中只以注释/类型 doc 出现（实测），真正的读取全部经 `readHostBridge()`。

### 3.1 `window.host` 桥读取点（`readHostBridge()`，单点在 `services/electron-file-service.ts:23`）

| 文件 | 行 | 桥分组 | 说明 |
|---|---|---|---|
| `src/main.tsx` | 46, 71, 107 | `platform`、`settings`（同步 `snapshot()`）、`shell.mica` | **首帧前**同步读：键位平台、默认 EOL、`data-platform`、`data-style`、Mica 属性 —— 见 §6 风险 |
| `src/App.tsx` | 745, 770, 1017, 1093, 2778, 2966, 3004, 3018, 3230, 3238 | `journal`、`outline`、`shell`、`files`、`appInfo`、`appMenu`、`diag` 等 | 文件事件订阅、原生菜单、版本号 |
| `src/ErrorBoundary.tsx` | 39, 52, 60 | `diag` | 异常落盘桥存在性探测 |
| `src/editor/MarkdownEditor.tsx` | 599 | `clipboard.readTextSync()` | 纯文本粘贴 **同步读剪贴板** |
| `src/self-check/SelfCheckPanel.tsx` | 49 | `describe()` | 版本号 |
| `src/services/assets.ts` | 26 | `createElectronAssetRoots` | `md-asset://` 白名单根 |
| `src/services/electron-file-service.ts` | 23 | 全部（`window.host` 本体） | `readHostBridge()` / `hasNativeFiles()` / `describeHostError()` 单点 |
| `src/services/shell-platform.ts` | 16 | `platform` | 默认 `win32` |
| `src/services/workspace-service.ts` | 67-69 | `workspace` | 文件夹选择/扫描/CRUD |
| `src/services/index.ts` | 149-206 | `files`、`contextMenu`、`attachment`、`search`、`close` | 组合根 `hasNativeFiles()` 分支装配 electron 腿 |
| `src/settings/settings-runtime.ts` | 40 | `settings`（`snapshot()` 同步 + `write`/`subscribe`） | |
| `src/settings/AppVersionRow.tsx` | 14 | `describe()` | |
| 其余 `services/*`（`search-service.ts`、`menu-host.ts`、`export-assets.ts` 等） | — | 由 `index.ts` 注入 `HostApi` 子桥 | `menu-host` 不直接读 `window.host` |
| **测试（35 文件）** | — | `window.host` / `readHostBridge` | App.*.test 等装配假桥 |

`readHostBridge()` 直接消费的桥分组：`files`、`describe`、`appMenu`、`shell`、`settings`、`platform`、`outline`、`journal`、`diag`、`clipboard`、`appInfo`；经 `services/index.ts` 注入的：`contextMenu`、`attachment`、`search`、`close`、`workspace`、`remoteImage`（`export-assets.ts` 文档注释）。`HostApi`（`apps/desktop/src/shared/api.ts`，已随 B 方案迁入）的完整分组：`platform`（同步字符串）、`describe`、`appMenu`、`appInfo`、`files`、`workspace`、`assets`、`remoteImage`、`outline`、`settings`、`journal`、`contextMenu`、`watch`、`search`、`shell`、`diag`、`attachment`、`startup`、`clipboard`、`close`（其余 `shell.titlebar`、`keyprobe` 等为子分组方法）。

### 3.2 同步 IPC 点（Tauri 2 无同步 invoke，**待验证**）

| 位置 | 旧实现 | 风险 |
|---|---|---|
| `main.tsx:71` `settings.snapshot()` | `ipcRenderer.sendSync('host:settings:snapshot')` | 首帧布局/主题/皮依赖同步值，Tauri 需启动前注入（初始化脚本或 Rust 预读注入 `window.__FEIYE_BOOT__`）|
| `MarkdownEditor.tsx:599` `clipboard.readTextSync()` | `sendSync('host:clipboard:read-text')` | Ctrl+Shift+V 纯文本粘贴 |
| `main.tsx:107` `shell.mica` | 同步 argv 判定 | 需 Tauri 侧启动参数/init script 注入 |

### 3.3 其它 Electron 语义引用（非 import）

- `services/index.ts:139` `__MD_STUDIO_PREVIEW__` 编译期常量（旧 `electron.vite.config.ts` define，Tauri Vite 配置需保留定义）。
- `services/index.ts:144` `import.meta.env.DEV`。
- `App.tsx` 多处 `services.runtime === 'electron'` 文案/分支（`runtime` 类型为 `RendererHost['runtime']`，新增 `'tauri'` 需改 `packages/host` 联合类型——不属 R0-5）。
- `src/services/close-guard.ts` 的 `native: hasNativeFiles()` 关窗握手（`HostApi.close`）。

## 4. `apps/desktop/package.json` 与构建配置说明

- 新落 `apps/desktop/package.json`：name 保持 `@md-studio/desktop`（与各包 `@md-studio/*` 及根 tsconfig paths 一致，rust-host 确认不改名）；version `2.0.0-alpha.0`（对齐 `tauri.conf.json`）；scripts 改 `vite`（dev/build/preview）+ `vitest run --root ../.. apps/desktop`。
- 依赖保留旧 workspace 依赖：`@md-studio/editor-core|export|markdown-core|themes|widgets`（dependencies）、`@md-studio/host`（devDependencies，旧仓如此）；新增 **`@tauri-apps/api@2.13.0`**（npm 实测存在；`core.invoke` / `event.listen` 类型签名已核对 `InvokeArgs`、`UnlistenFn`、`EventName`）。
- 未声明 `mermaid`（旧仓也不在 desktop 依赖里，由 `@md-studio/widgets` 带入，非直引）。
- Vite 配置：根 `vite.config.*` / `tsconfig*` 属 rust-host 写区，本轮未落；本 README 记录所需条件：Vite root=`apps/desktop`、alias `@renderer`→`apps/desktop/src`、`@md-studio/*`→各包 `src/index.ts`（+ `.css?raw` 子路径）、define `__MD_STUDIO_PREVIEW__=false`、worker 入口（`outline.worker?worker`）。

## 5. 已知阻塞（R0-5 未解决，不伪造）

> 2026-12-21 更新：第 1/2 条已由 **R1-9 临时 TS 基线**解除（`packages/host`、`packages/markdown-core`、`packages/export` 已迁入，见 §8）；`pnpm install` / `tsc` / `vite build` 待 rust-host（task-8）落根配置与 `apps/desktop/vite.config.ts` 后实测。第 3 条仍成立。

1. **缺 `@md-studio/host`、`@md-studio/markdown-core`、`@md-studio/export`**（workspace 包未迁）→ `pnpm install` 对 `workspace:*` 解析失败，`tsc --noEmit` / `vitest` / `vite build` 均不可跑。**根配置（根 `package.json`、`pnpm-workspace.yaml`、`tsconfig.json`）截至提交时未落**（rust-host 在落）。
2. **`shared/**` 自身也依赖 host**：`shared/api.ts` 引 `@md-studio/host` 类型、`shared/app-menu.ts` 再导出 `RECENT_FILES_LIMIT` → host 迁入前 `shared` 也类型红（属同一阻塞）。
3. **无 GUI**：不跑 Electron/e2e/真机；`tauri dev` 需 Windows/macOS 真机（R1-1 起）。

## 6. Tauri host 适配计划（R1-9 起；本轮只落占位）

### 6.1 分层

```
webview: apps/desktop/src (React + CM6 + editor-core/widgets/themes)
   │  services/index.ts createServices()  ← 组合根选适配器（runtime: 'browser' | 'electron' → 计划增 'tauri'）
   ├─ FileService / RendererHost（@md-studio/host 契约，不变）
   │    ├─ browser-file-service.ts / renderer-host.ts（保留，e2e 浏览器腿）
   │    ├─ electron-file-service.ts（保留到 R1 切换完成，之后随 preload 一起退役）
   │    └─ tauri-file-service.ts（本轮占位，不接线）
   ├─ HostApi 等其它桥分组：设置/工作区/搜索/大纲/附件/菜单/剪贴板/诊断/事件
   │    → M1 需按 `docs/architecture/ipc-contract.md` 逐组映射为 invoke/event
   └─ @tauri-apps/api/core.invoke + @tauri-apps/api/event.listen
Rust: apps/desktop/src-tauri + crates/ipc + crates/host（R0-4 骨架）
```

### 6.2 通道映射（占位约定，以 `docs/architecture/ipc-contract.md` + `crates/ipc` 为准）

| 旧 preload 通道（`preload/index.ts`） | 占位 command / event（`tauri-file-service.ts` 常量） |
|---|---|
| `invoke host:files:open` | `host_files_open` |
| `invoke host:files:save` | `host_files_save` |
| `invoke host:files:read` | `host_files_read` |
| `invoke host:attachment:save` | `host_attachment_save` |
| `invoke host:attachment:import` | `host_attachment_import` |
| `send host:watch:sync` | `host_watch_sync`（单向 invoke，失败由降级事件兜底） |
| `on host:watch:external-change` | event `host://watch/external-change` |
| `on host:watch:degraded` | event `host://watch/degraded` |
| 其余 ~35 条（files 事件、workspace、assets、remoteImage、outline、settings 含 sendSync、journal、menu、search、shell、diag、startup、close、appMenu、appInfo、clipboard sendSync、describe） | R1-9 映射；同步两条见 §3.2 |

### 6.3 `services/tauri-file-service.ts`（已落，未接线）

- 实现 `FileService` 核心方法：`openFile`、`saveFile`、`saveFileAs`、`readText`、`saveAttachment`、`importAttachment`；可选方法 `pathForFile`（占位 `''`）、`watchDocs`/`onWatchEvent`/`onWatchDegraded`；`search` 未实现（可缺省，R1-9 补）；`invoke`/`listen` 可注入（便于单测），缺省用 `@tauri-apps/api` 真件；错误统一收成 `Error`（口径同 `describeHostError`）。
- `pathForFile()` 占位返回 `''`（Tauri 无 `webUtils.getPathForFile` 等价物，拖入路径走 `onDragDropEvent` 路径数组，**待验证**）。
- `watchDocs`/`onWatchEvent`/`onWatchDegraded` 已按 event 订阅实现（异步 `listen` + 同步取消闭包有竞态兜底）。
- **未接任何调用方**；`services/index.ts` 未改。

### 6.4 R1-9 接线步骤（建议顺序）

1. `packages/host`、`markdown-core`、`export` 落位（`shared/**` 与 `resources/icon-32.png` 已在 R0-5 落）；`pnpm install` + `tsc --noEmit` + `vitest run` 出绿基线。
2. 定 `runtime` 联合类型（`'tauri'`）与首帧同步注入方案（settings snapshot / platform / mica / clipboard）。
3. `hasTauriHost()` 分支接入 `createTauriFileService()` + `createRendererHost('tauri', …)`；其余 `HostApi` 子桥（settings/workspace/search/outline/journal/menu/clipboard/diag/appMenu/appInfo/close/watch/assets/remoteImage/attachment）另写 Tauri 桥适配器，供 `readHostBridge()` 读取（或替换其实现）。
4. 浏览器腿（e2e 122 spec）保持不动；Electron 腿保留到 R1 切换完成。
5. 真机验证：WebView2/WKWebView 下首帧、IME、菜单、打印/PDF（R1-4）、拖放路径、事件时序。

## 7. 验证读数（R0-5 当次）

- 复制核对：4 棵复制树 + 2 个授权文件（`index.html`、`csp-meta.test.ts`）+ 追加的 `shared/**`（17）+ `icon-32.png` 均 `sha256sum` 与旧仓逐字节一致（§1）。
- import 路径核对：机械修正后全部相对 import 解析成功（0 断）；与旧仓逐行 diff 仅 72 文件 / 88 行 import 路径不同（87 条 shared + 1 条 resources），无行为改动。
- `grep` Electron 依赖点：`from 'electron'`/`require('electron')`/`ipcRenderer`/`contextBridge`/`window.api` 在迁入树**0 命中**（仅注释 1 处 `ipcRenderer`）；`window.host` 非注释命中见 §3.1；`main/**`、`preload/**` import **0 条**。
- `npx tsc --noEmit`：**未跑通——阻塞**（根 `tsconfig.json` 未落 + 缺 `@md-studio/host|markdown-core|export`；`node_modules` 未安装，按要求不强行安装）。
- `pnpm install` / `vitest` / `vite build` / Electron / e2e：**未跑**（依赖未就绪；Pod 无 GUI，按约束不跑）。
- `@tauri-apps/api@2.13.0`：npm registry 可查；tarball 内 `core.d.ts`（`InvokeArgs`、`invoke<T>(cmd, args?)`）与 `event.d.ts`（`UnlistenFn`、`listen<T>(event, handler)`）签名已核对，占位文件按此编写。

## 8. M1（R1-9）临时 TS 核心基线迁入 — M1 前端运行支撑

> 状态：已迁入（2026-12-21，task-7）；来源旧仓 `ff6d0453`。
> **这是 M1 临时 TS 基线，不是最终形态**：R2 用 Rust `fye-md-core` / `fye-export` 替换 `packages/markdown-core` / `packages/export`；M4 用 Rust host 替换 `packages/host` 后**删除**这三个 TS 包。删除前不在其上新增产品功能，也不把新功能只做在 TS 侧。

### 8.1 迁入清单（原样复制；sha256 汇总与旧仓逐字节一致，文件集相同）

| 新仓路径 | 文件数 | 包名 / exports | 依赖（原样） |
|---|---|---|---|
| `packages/host/**` | 49（29 非测试 + 20 测试） | `@md-studio/host` 0.0.0；`.`→`src/index.ts`、`./node`→`src/node.ts` | `@md-studio/markdown-core: workspace:*` |
| `packages/markdown-core/**` | 38（22 非测试 + 16 测试） | `@md-studio/markdown-core` 0.0.0；`.`→`src/index.ts`、`./html-to-markdown`→`src/html-to-markdown.ts` | `@joplin/turndown-plugin-gfm` 1.0.71、`decode-named-character-reference` 1.3.0、`github-slugger` 2.0.0、`mdast-util-math` 3.0.0、`remark-gfm` 4.0.1、`remark-math` 6.0.0、`remark-parse` 11.0.0、`turndown` 7.2.5、`unified` 11.0.5、`yaml` 2.9.1 |
| `packages/export/**` | 23（14 非测试 + 9 测试） | `@md-studio/export` 0.0.0；`.`→`src/index.ts`、`./print`→`src/print.ts` | `@md-studio/markdown-core`/`themes`/`widgets: workspace:*`、`katex` 0.19.1、`shiki` 4.6.0 |

- 三包各带原 `tsconfig.json`（`extends ../../tsconfig.json`）与 vitest test script（`vitest run --root ../.. packages/<name>`）；未改任何文件内容，未复制 `node_modules`。
- 核对命令：每包 `find . -type f | sort | xargs sha256sum | sha256sum` 新旧相等；`diff` 文件名集合为空；`host=49`、`markdown-core=38`、`export=23`。
- 这三个包使 R0-5 的 §5 阻塞 1/2 解除：renderer 运行期 `@md-studio/host`（含测试 78 处）、`markdown-core`（70）、`export`（27）现在有对应 workspace 包；`shared/api.ts`、`shared/app-menu.ts` 的 `@md-studio/host` 依赖也满足。

### 8.2 为什么临时 / 替换与删除计划

- 旧仓前端（renderer + editor-core/widgets/themes）与 `host`/`markdown-core`/`export` 深度耦合（单测 461 文件、e2e 122 spec 的判据在 TS 侧）；R1 目标是先把 React/TS/CM6 在 Tauri 壳里跑起来、验证 WebView 差异，不是重写核心。
- **R2**：`crates/md-core`（`fye-md-core`）与 `crates/export`（`fye-export`）对齐后替换 `packages/markdown-core`、`packages/export`（解析/AST/块模型/大纲/搜索索引、AST→HTML/PDF 管线）；差分测试（旧 TS 作 oracle）通过再切。
- **M4**：Rust host（`crates/host` + `crates/ipc`）替换 `packages/host` 的 Node 实现与 `@md-studio/host` 契约。
- **删除条件**：renderer 及保留 TS 包不再 import `@md-studio/host|markdown-core|export`（或改走 Rust 桥/新包）；`pnpm check`（typecheck + test + boundaries）绿；相关 parity 单测通过；由对应票（R2/M4）显式删包 + 同步删 tsconfig paths / Vite alias / `pnpm-workspace.yaml` / `apps/desktop/package.json` 依赖。**本票不删旧包、不改旧仓。**

### 8.3 Vite 配置范围（`apps/desktop/vite.config.ts`）

- **归属**：按最新 `AGENTS.md` 写区表，`apps/desktop/vite.config.ts` 属 **Rust Host/Platform**；本票不落盘（避免同文件双 writer），由 rust-host（task-8）落。下面是本票按迁入源码核过的约束，供落盘/复核：
  - `root: apps/desktop`（`index.html` 在此，`/src/main.tsx` → `apps/desktop/src/main.tsx`）；`build.outDir: dist`（对齐 `apps/desktop/src-tauri/tauri.conf.json` 的 `frontendDist: "../dist"`）；`base: './'`。
  - `resolve.alias`：`@renderer`→`apps/desktop/src`；`@md-studio/*` 实际用到的 specifier：`host`、`markdown-core`、`markdown-core/html-to-markdown`、`editor-core`、`export`、`themes`、`themes/{base,widgets,print,light,dark}.css`、`widgets`、`widgets/{render,impl,registry}`（`host/node`、`export/print` 渲染层未用）。`@md-studio/themes/*.css?raw` 的 alias/查询后缀顺序需实测，或优先靠 workspace `node_modules` + 包 `exports` 解析。
  - `define.__MD_STUDIO_PREVIEW__`：**Lead 拍板 `false`**（M1 Tauri 应用构建；与旧仓 Electron 真应用一致：有 `window.host` 走 native 腿，无桥走浏览器降级但保留导出下载）。`true` 仅用于浏览器预览腿（单文件预览 / 后续 e2e），由单独配置或 `--mode preview` 给；**不要**在应用构建里用 `true`（会早于 `hasNativeFiles()` 走预览分支，prod build 下 `exportHtml=null`、Tauri 桥不生效）。
  - `plugins`：仅 `@vitejs/plugin-react`；**不搬**旧 `vite.preview.config.mts` 的 `viteSingleFile`、CSP 改写、字体裁剪、体积预算、no-shiki 插件（后续 M1 按需补）。
  - `decode-named-character-reference`：旧仓 M1-91 在 `vite-optimize-deps.config.ts` 钉了无 DOM 表版 alias（主线程与 worker 同份），本轮未搬；build/运行若报 DOM 条件错配需补。
  - worker：`@renderer/outline/outline.worker?worker` 打独立 chunk，worker 内 import `@md-studio/host` 与 `shared/*`，需继承同一 alias。
  - 特殊 import：`?raw` → `@md-studio/themes/{base,widgets,print}.css?raw`、`katex/dist/katex.min.css?raw`（export 包内）；`?url` → `../resources/icon-32.png?url`。

### 8.4 Electron 依赖残留点（迁入 TS 基线后复核）

- 渲染层 Electron 面**同 §3 未变**：`from 'electron'` / `require('electron')` / `contextBridge` / `ipcRenderer(` / `window.api` **0 命中**；唯一宿主面仍是 `window.host`（`readHostBridge()`）；`services/tauri-file-service.ts` 仍**未接线**，`services/index.ts` 未改。
- 新增三个 TS 包**无 Electron import**（grep 0；`host/contracts.ts` 的 `runtime: 'electron' | 'browser'` 是类型联合；`asset-url.ts`/`remote-image-guard.ts`/`contracts.ts` 仅注释提到 electron）。
- `packages/host` 的 Node 实现（`app-data-file.ts`、`search-node.ts`、`text-file.ts`、`watch.ts`、`workspace-node.ts`、`workspace-scan.ts`，用 `node:fs`/`node:path`/`node:crypto`）只从 `./node` 入口导出；renderer 不 import `@md-studio/host/node`（仅注释/单测），不应进浏览器 bundle——**待 `vite build` 实测确认**。
- `packages/markdown-core` 的 `html-to-markdown` 子路径（turndown 需 DOM）由 renderer 在浏览器侧 import（7 处）；`packages/export` 的 `shiki` 由 `services/export-html.ts` 动态 import，首屏不应加载——**待 build 产物实测确认**。

### 8.5 验证读数 / 未验证项

- 复制核对：`host` 49、`markdown-core` 38、`export` 23，sha256 与旧仓 `ff6d0453` 逐字节一致、文件集相同；旧仓未改。
- `pnpm install` / `tsc --noEmit` / `vite build` / `vitest`：**本票未跑**（根 `pnpm-workspace.yaml` 尚未含三个新包、无 `pnpm-lock.yaml`/`node_modules`；`apps/desktop/vite.config.ts` 归 rust-host）。由 rust-host（task-8）落根配置后实测并报读数；失败项按实际错误记录，不伪造绿。
- 已知缺口：根 `package.json` 目前仅 `typescript`，未声明 `vitest`/`@types/node` 等测试/类型依赖；单测需根 `vitest.config.ts` + `vitest`；`@tauri-apps/api@2.13.0` 已在 `apps/desktop/package.json` 声明，待 install 验证。
- 真机 / Tauri / Electron 运行未验证（Pod 无 GUI）；WebView2/WKWebView 差异仍按 §6 与 R1 探针票执行。

## 9. M1 续（R1-2 / R1-9）Tauri 宿主腿接线 — window.host → Tauri invoke

> 状态：已接线（2026-12-21，task-10）；`apps/desktop/vite.config.ts` 由 rust-host 落（`__MD_STUDIO_PREVIEW__=false`）；根配置/Rust 未改。**Pod 无 GUI：单测/typecheck/build 已跑，真 Tauri 壳加载未验（R1-3/R1-10 真机）。**

### 9.1 改动清单

| 文件 | 改动 |
|---|---|
| `services/tauri-file-service.ts` | 占位转接线：命令常量补齐 `saveHtml`/`exportPdf`/`initial`/`setDirty`（与 `crates/ipc/src/commands.rs` 逐字一致）；本地 wire 类型改用 `shared/api.ts`（同形单源）；`hasTauriHost()` 保留；`createTauriFileService` 主体未变 |
| `services/tauri-host-bridge.ts`（新） | Tauri 最小 `HostApi` 桥：`files`（`HostFileBridge` 全部 18 方法：open/save/saveHtml/exportPdf/readText/initialFile + 10 条事件订阅 + setDirtyCount + openExternal）+ `describe` + **`outline`（R3-2：`host_outline_build` → Rust 解析）**；其余分组 **undefined**；`getTauriHostBridge()` 单例（`main.tsx`/`App.tsx` 多次 `readHostBridge()` 同份）；`resetTauriHostBridge()` 仅单测 |
| `services/electron-file-service.ts` | `readHostBridge()` 三腿：**Tauri 优先** → `window.host`（Electron）→ undefined；`hasNativeFiles()` **只认 Electron 的 `window.host.files`**（Tauri 下 false → 见 9.4） |
| `services/index.ts` | `createServices(showMessage, deps?)`：`hasTauriHost()` 分支**先于** `hasNativeFiles()`；`createTauriServices()` 装配 Tauri 腿；`CreateServicesDeps.tauri` 仅单测注入 invoke/listen 假件 |
| `packages/host/src/contracts.ts` | `RendererHost['runtime']` 扩为 `'electron' \| 'browser' \| 'tauri'`（M1 临时 TS 基线，Frontend 维护）；`MenuRuntime`（editor-core）仍 `electron \| browser`——Tauri 下 `menuHost` 为 null，`'tauri'` 不会进 context-menu |
| `App.tsx` | 状态栏运行时标签：`browser`→「浏览器预览」、`tauri`→「Tauri」、`electron`→「Electron」（electron/browser 文案与分支不变） |

Tauri 腿 `createServices` 装配：`runtime: 'tauri'`、`fileService: createTauriFileService`、`rendererHost: createRendererHost('tauri', { showMessage, toAssetUrl: resolveLocalAssetUrl })`、`workspace: createBrowserWorkspaceService()`、`assets: createBrowserAssetRoots()`、`exportHtml: createBrowserExportHtml()`（下载降级）、`exportPdf: null`、`search: null`、`saveFault: null`、`closeConfirm: UNAVAILABLE_CLOSE_CONFIRM`。

### 9.2 命令 / 事件映射（与 `crates/ipc` 一致；入参形状对齐 `src-tauri/src/lib.rs` 的 M1 探针 handler）

| 用途 | command / event | 入参 |
|---|---|---|
| 打开 | `host_files_open` | `{ defaultDir: string \| null }`（Rust `default_dir: Option<String>`） |
| 保存 / 另存为 | `host_files_save` | **平铺** `{ path?, suggestedName, text, expectedMtimeMs? }`（Rust `host_files_save(path, suggested_name, text, expected_mtime_ms)`；Tauri 2 默认 camelCase→snake_case；`toTauriSaveArgs` 单点生成） |
| 读文本 | `host_files_read` | `{ path }`（Rust `path: String`） |
| 大纲（R3-2 Rust 解析接线） | `host_outline_build` | `{ tabId, text }`（Rust `host_outline_build(tab_id, text)` → `OutlineData`；契约 #21 既有，不新增 command 名） |
| 启动自带文件 | `host_files_initial` | `{}`（未注册时 `initialFile()` 吞错返 null） |
| 脏计数（单向） | `host_files_set_dirty` | `{ count }`（失败静默） |
| 导出 HTML（R3-7） | `host_files_save_html` | `{ input: { suggestedName, html } }`（Rust 已注册；Tauri 导出走原生另存为，取消 → `null` → `cancelled`） |
| 导出 PDF（不判/延后） | `host_files_export_pdf` | `{ input }`（桥已实现；Rust 未注册、Tauri 腿未接；PDF 不判/延后） |
| 版本/平台 | `host_describe` | `{}` |
| 外链 | `host_open_external` | `{ url }` |
| 文件事件（10 条） | `host://files/{open-requested,open-dialog-requested,save-requested,save-as-requested,export-requested,export-pdf-requested,close-discarded}`、`host://search/open-requested`、`host://view/{focus-mode-requested,typewriter-mode-requested}` | void 事件 payload 按 `null` 转调（待真机实测） |

**Rust 侧现状（`apps/desktop/src-tauri/src/lib.rs` / `commands.rs`）**：已注册 **9 条**——`host_describe`、`host_files_open`、`host_files_read`、`host_files_save`、`host_files_initial`、`host_files_set_dirty`、`host_outline_build`（R3-2 接）、`host_files_save_html`（R3-7 接）、`host_settings_snapshot`（`host_files_initial`/`host_files_set_dirty` 由 rust-host `287b044` 补齐；R3-2 `0a244aa` 加 `host_outline_build`；R3-7 rust-host 加 `host_files_save_html`）。
- `host_files_save` 是**平铺实参**（`path` / `suggested_name` / `text` / `expected_mtime_ms`），不是 `{ input }` 包装；前端 `toTauriSaveArgs` 已按真壳签名对齐（`tauri-file-service.ts` 与 `tauri-host-bridge.ts` 共用）。
- `host_files_open` 的 M1 探针语义：`defaultDir` 指向**已存在文件**时直接读它返回，否则返回 `None`（未接 `tauri-plugin-dialog`）→ App 的「打开」对话框在 M1 真机上还不能弹，待 R1-2 接 dialog 插件。
- `host_files_save` 无 `path`（另存为）→ Rust 返回错误「另存为对话框尚未接线」，前端按真实错误上抛（不伪装成功）。
- `host_files_initial`：M1 最小实现恒 `None`（argv/open-file 待 R1-5）→ 前端 `initialFile()` 得 `null`，启动按「无自带文件」继续；前端仍保留 catch→null 兜底（命令缺失/读失败不炸启动链路）。
- `host_files_set_dirty`：单向 `{ count }`，Rust 侧 `AtomicU32` 记账（真壳关窗确认接线前的计数就位）；前端失败静默。
- `host_outline_build`（R3-2）：`fye_md_core::parse_document` + `build_outline` → `OutlineData`（key=`tabId:id`、depth、flat DFS 前序、from/to UTF-16；empty=document-empty（trim 空不解析）/no-headings/ready，**永不 loading**；照旧 `packages/host/src/outline.ts`；oracle 34 例对拍 + 旧 `outline.test.ts` 期望搬运 4 条单测）。
- `host_files_save_html`（R3-7）：Rust 真壳弹「导出 HTML」保存框（建议名 `suggestedName`、过滤器 HTML 文件 html/htm），取消 → `None`，选中 → 原子写（派生文件不带 mtime 基线）；前端 `createHostExportSink(files)` → `files.saveHtml({ suggestedName, html })`，取消 → `cancelled`（App 显示「已取消导出」不报红），失败 → `导出失败：…`。渲染仍在渲染层 TS `@md-studio/export`（ADR-0004 A）。
- `host_open_external` 仍未注册（Tauri 腿当前用默认 `window.open` 兜底，未走该 command）；`host_files_export_pdf` 未注册（Tauri 腿未接；PDF 不判/延后）；`host_search_start`/`host_search_cancel` 未注册（Tauri 跨文件搜索归 R4-2，不伪造）。

未注册/失败时的表现：open/save/read → 打开/保存失败提示（真实错误，不伪装成功）；`host_describe` reject → 设置面板版本行/自检版本隐藏；`initialFile`/`setDirtyCount` 吞错不阻塞启动。

### 9.3 Tauri 下未接能力的降级矩阵（其余 `HostApi` 分组 undefined → 走既有「无桥」分支）

| 能力 | Tauri 最小桥 | 行为 / 限制 |
|---|---|---|
| `files` 打开/保存/读文本/初始文件/事件订阅 | ✅ 已接 | 走 `host_files_*`；打开/保存对话框在 Rust 侧（task-9 handler） |
| `describe` | ✅ 已接 | 版本行/自检面板可用（依赖 `host_describe`） |
| `outline` | ✅ 已接（R3-2） | `App.tsx` 的 `readHostBridge()?.outline ?? null` 自动在 Tauri 腿选 Rust `host_outline_build`（`fye_md_core` 解析 + 大纲）；bridge reject → `outline-async` 同步 TS 兜底；browser/e2e 腿仍 `outline.worker.ts` + TS `buildOutlineData`（不删） |
| `platform` | ❌ undefined | `main.tsx` 键位/EOL/`data-platform` 落 **win32 默认**；**macOS Tauri 键位/版式会按 win 走**（待 init script 注入 platform，R1-9 后续） |
| `settings` | ❌ undefined | `settings-runtime` 落 localStorage 后端（**不落** `userData/settings.json`）；首帧用默认 style |
| `journal` / `close` / `shell` / `diag` / `appMenu` / `appInfo` / `clipboard` / `contextMenu` / `search` / `attachment` / `assets` / `workspace` / `remoteImage` / `startup` | ❌ undefined | 崩溃恢复关闭；无原生菜单/关于版本占位/标题栏上报/落盘诊断；纯文本粘贴 reader=null（不插不抛）；无右键原生菜单；全局搜索入口不出现（Tauri 搜索归 R4-2）；附件落盘走失败提示；`md-asset://` 协议未注册 → 本地图片不显示；工作区走浏览器实现（无文件夹选择器）；启动计时无落盘 |
| `hasNativeFiles()` | Tauri 下 **false** | `App.tsx` 关窗守卫 `native=false` → **保留 beforeunload 兜底**（未接 `host://close/prompt` 前不丢未保存内容；与 Electron 原生确认框体验不同） |
| 导出 HTML | ✅ 已接（R3-7） | `createHostExportSink(files)` → `files.saveHtml` → `host_files_save_html` 原生另存为；取消 → `cancelled`（状态栏「已取消导出」不报红）；渲染仍 TS `@md-studio/export`（ADR-0004 A）；资产/图块走 `createHostAssetLoader`+`createExportDiagram`（`md-asset://` 未注册 → 本地相对图仍不显示，待后续）；失败 → `导出失败：…` |
| 导出 PDF | null | WebView2 `PrintToPdf` / WKWebView `createPDF` 后端待 R1-4 探针 |

### 9.4 验证读数（2026-12-21，Pod 单 worker）

- 新增单测 3 文件 / **33 tests passed**：`services/tauri-file-service.test.ts`（13）、`services/tauri-host-bridge.test.ts`（14）、`services/services-tauri.test.ts`（6）；命令 `pnpm exec vitest run --maxWorkers=1 --no-file-parallelism --maxConcurrency=1 <三文件>`。
- 相邻回归 5 文件 / **36 tests passed**（`services-assembly` 13、`electron-file-service` 8、`AppVersionRow` 2、`SelfCheckPanel` 8、`ErrorBoundary` 5；8 文件（含新 3 文件）/ 69 tests passed）。
- App 抽样回归：`App.empty-states.test.tsx`（15）+ `App.action-trace.test.tsx`（5）= 20 tests passed。
- `pnpm typecheck`（`tsc -p tsconfig.json --noEmit`）：**EXIT 0**。
- `pnpm build:web`（`vite build`，`__MD_STUDIO_PREVIEW__=false`）：**EXIT 0**（30.85s；index chunk 1,490.15 kB，Vite 有 >500 kB 警告；无 Tauri API 解析/打包错误）。
- 未跑：真 Tauri 壳加载 dist、真实 `invoke` 握手、Windows/macOS 真机（Pod 无 GUI；R1-3/R1-10）；e2e 全量。
- **对齐修正**：首笔提交后核对 `apps/desktop/src-tauri/src/lib.rs`，发现真壳 `host_files_save` 是平铺实参（非 `{ input }` 包装）；已把 `saveFile`/`saveFileAs`/桥 `files.save` 改为平铺（`toTauriSaveArgs` 单点），并补「另存为不下传 path 键」用例；第二笔提交记录该修正。

### 9.5 未验证 / 下一步

- **真机**：WebView2/WKWebView 下 `invoke('host_files_open'|'save'|'read')` 实际握手、Rust handler 入参签名（平铺 vs `input` 包装）是否与本桥约定一致；`host_files_initial`（恒 `None`，argv/open-file 待 R1-5）与 `host_files_set_dirty` 已在真壳注册（`287b044`），行为待真机/runner 验证（`287b044` 推送 + dispatch 后才会在 Windows/macOS runner 上编译）。
- **待接**：init script 注入 `platform`/`settings` snapshot/`mica`（首帧同步）；`host://close/prompt` 关窗握手（接后 `hasNativeFiles`/close guard 再按腿调整）；`settings`/`journal` 持久化桥；`md-asset://` 协议；`appMenu` 前端桥（`host://appmenu/requested`/`recent-missing`/`fullscreen-changed` 订阅 + `host_appmenu_invoke`；原生菜单已在 R3-1 建，见 `src-tauri/README.md` §8）；`host_files_export_pdf`（PDF 不判/延后）；Tauri 跨文件搜索（R4-2）；Tauri 集成腿 e2e。导出 HTML 的宿主落盘已接（R3-7）。
- **macOS**：`platform` 未注入前键位/版式按 win 默认，属已知限制；真机验证时先确认平台注入再评 mac 两列键位。

### 9.6 M3 续（R3-1 / R3-2）

- **R3-1 窗口外壳与原生菜单**（`8d090a5` + `7b4345d` + `14296ed` + `ffa04eb`；详见 `src-tauri/README.md` §8）：窗口标题/尺寸/最小尺寸/居中（1280×860 / min 544×480）、Windows `hide_menu`、原生菜单单表（Windows 文件/编辑/视图/帮助；mac 扉页/文件/编辑/格式/段落/插入/视图/窗口/帮助）、点击 → `host://…` 事件/窗口动作、全屏去重事件；**Windows WCO 标题栏缺口**（Tauri 2.11.6 无 `titleBarOverlay` 等价 API）已登记 R3-9/待裁定；Mica/`transparent`/mac `Overlay`+`hiddenTitle` 由 `tauri.conf.json`（`7b4345d`/`2cd5568`）与 `window_runtime` 共同承载，真机待 R3-10。
- **R3-2 混合预览 + Rust 解析接线**（`0a244aa`）：混合预览与 1.12.2 已等价（`packages/editor-core` 仅 2 个测试路径适配；`App.tsx`/`MarkdownEditor.tsx` 功能 diff 0；未改装饰/预览实现）；Rust 真壳接 `host_outline_build`（8 条 command；`outline_data` 纯映射 + oracle 34 例对拍）；Tauri 桥加 `outline.build`；browser/e2e 腿仍 worker + TS（不删）；search 归 R4-2。
- **读数**：`cargo test -p feiye-app -j 2` → 37 passed（R3-2 加 6 条 outline 单测）；`cargo test --workspace -j 2` → 244 passed / 0 failed；clippy `-D warnings` EXIT 0；`pnpm typecheck` EXIT 0；定向 TS 5 文件 54 passed；混合预览基线重跑 80 文件 / 1138 tests passed（67+13 文件、1078+60 tests，与 R3-2 前一致）；未验证：第 7 次 run 真壳 Win/mac 编译、R3-10 真机 outline 跳转/高亮、e2e U5（R3-9 待补）。

## 10. R3-11 Tauri 生产分支 import 清单审计（M3，2026-12-22）

> 口径：**Tauri 真壳生产分支**的「整篇解析/导出/大纲/搜索」TS import 逐项结论；依据 Architect `70d2c00` + ADR-0004（Accepted，A 为 M3/M4 默认）+ ADR-0003 D2/D3；**不新增 command、52 条不变；TS 整篇不删（R4-6 口径重定）**。browser/e2e 腿与编辑期同步 helper 保留 TS、**不计入**生产 import；export 生产在 Tier 2 前为**登记例外**（ADR-0004）。

| 文件 | TS core import（非测试） | Tauri 生产分支实际路径 | 结论 / 理由 |
|---|---|---|---|
| `src/editor/anchor-link.ts` | `headingIds, parseDocument`（`@md-studio/markdown-core`） | **快路径** `outline.flat`（Tauri＝Rust `host_outline_build`，R3-2 `0a244aa`；`App.tsx:770` `readHostBridge()?.outline` → `outline` state → `anchorTargetFrom`）；兜底 `headingIds`/`parseDocument` 留 TS | **可切点已切（R3-2 接线 + R3-11 对拍）**；兜底按 ADR-0003 D2/D3 留 TS——`OutlineData.flat` 不含空标题 `#section` id（`buildOutline` 设计），且兜底覆盖 worker 滞后/新标题未进快照 |
| `src/editor/frontmatter-warning.ts` | `parseFrontMatter` | TS helper（纯函数，状态栏提示） | **不判 / 留 TS**（ADR-0003 D3：编辑期 helper；不新增 command） |
| `src/services/copy-as-html.ts` | `parseDocument` + 动态 `@md-studio/export` | TS export（`renderDocument`，真实 KaTeX/Shiki/Mermaid/DOMPurify/资源） | **不判 / 延后**（ADR-0004 A：Tier 1 仅 fake 渲染器；现在切会降级渲染；Tier 2 归 M4 另裁） |
| `src/services/export-html.ts` | 动态 `@md-studio/export` + type imports | TS export（`exportHtml`，`editorSanitize()`、`export-assets` Mermaid/资源）；**R3-7 只切宿主落盘**（`createHostExportSink(files)` → `host_files_save_html`），渲染仍 TS | **不判 / 延后**（渲染；ADR-0004 A；落盘已接） |
| `src/services/export-assets.ts` / `src/editor/widget-registry.ts` | type imports `@md-studio/export`（`AssetData`/`AssetLoader`/`DiagramRenderer`/`Sanitizer`） | TS export 装配 / 编辑期净化器 | **不判 / 延后**（export 渲染支撑；随 ADR-0004 A 留 TS；无运行时整篇解析） |
| `src/outline/outline-model.ts` | `buildOutlineData`（`@md-studio/host` → TS `markdown-core`） | Tauri 主路径＝Rust `host_outline_build`；`buildOutlineView` 仅作 bridge reject/首屏同步兜底 + browser/e2e | **主路径已切 Rust（R3-2）；TS 留 fallback + browser/e2e（不计入生产主路径；ADR-0003 D2 渲染支撑）** |
| `src/outline/outline.worker.ts` + `packages/host/src/outline.ts` | `buildOutlineData` / `parseDocument` + `buildOutline`（TS） | browser/e2e worker 腿（`outline.worker?worker`）；Tauri 腿不执行（有 bridge 即走 Rust；仅失败时同步 fallback 同上一行） | **browser/e2e 腿保留 TS（不计入）；不删（R4-6 重定）** |
| `src/services/search-service.ts` + `packages/host/src/search-engine.ts` | `scanTexts`（`@md-studio/host` → `compileMatcher`） | Tauri 腿 `search: null`（未接，不伪造）；browser/Electron 腿 TS worker/虚拟表 | **不判 / 延后**：Rust 搜索接线归 **R4-2**（`fye_host::search` 缺上限/批次/进度/取消/截窗语义；`collectSearchTargets` 留 TS）；beta.1 记延后/未验 |
| `packages/editor-core/src/{decorations,scan,projection,find,commands,context-menu,table-edit,supersub,preview-image-resize}.ts` | markdown-core 编辑期 helper（`parseFragment`/`parseDocument`/`parseTableSource`/`scanInlineMath` 等） | 编辑期同步路径（Tauri 与 browser 共用；不跨 IPC） | **留 TS**（ADR-0003 D2/D3；crate-boundaries §5.2：R3-2 只接既有 `outline.build`，`editor-core` lezer/装饰管线不变；`find.ts` 的 `parseDocument` 明确保留） |
| `packages/widgets/src/{render/html,render/image}.ts` | `lines`/`scanFenceRanges`/`imageWidthOf` | widget 渲染（编辑/导出共用） | **留 TS**（crate-boundaries §5.5：widgets 渲染契约不变） |
| `packages/export/**` | TS 导出管线（`render-document`/`walk`/`compose-html`） | export 生产（Tauri + browser） | **保留**（ADR-0004 A；Tier 2 归 M4；R4-6 不删 TS 渲染） |
| `packages/markdown-core/**` | TS 整篇解析/大纲/搜索/表格/脚注等 | 编辑期 helper / browser-e2e 腿 / TS export / oracle 载体 | **保留**（R4-6 口径重定：browser/e2e 腿保留 + A 默认下 `parseDocument`/TS 导出仍被消费，不删整篇解析/导出） |

**结论**：Tauri 生产分支的 Rust parse 消费点＝`host_outline_build`（R3-2 已接；anchor 快路径 + outline 面板）；search 归 R4-2；export 生产按 ADR-0004 A 留 TS（Tier 2 归 M4）；frontmatter helper/编辑期 helper/browser-e2e 腿留 TS；**本票不新增 command、52 条不变、TS 整篇不删**。

**R3-11 验证读数（2026-12-22，Pod 单 worker）**
- `apps/desktop/src/editor/anchor-link.test.ts`：**15 tests passed**（12→15；新增 3 条：`host_outline_build` Rust `OutlineData` 直喂快路径且 `text` 空仍命中；Rust `flat` 不含空标题 `section` id → TS `headingIds` 兜底；Rust 大纲滞后 → TS 兜底与 R3-11 前一致）。
- `pnpm typecheck`：**EXIT 0**；`pnpm build:web`：**EXIT 0**（见票尾/报告读数）；定向单测（anchor-link + frontmatter-warning + copy-as-html + export-html + search-service + outline + tauri-host-bridge + services-tauri）见 commit 报告。
- 未验证：真机（R3-10）anchor 跳转/`#section` 兜底；e2e U5 待补（R3-9）；export Tier 2 归 M4；search Rust 归 R4-2。

## 11. R3-3 / R3-4 / R3-5 回归验证读数（M3 第二波，2026-12-22）

> 口径：旧代码 1:1 迁入（R0-5 `8ebafc7`），本轮**只跑本仓对应单测 + 对照旧仓 diff 证等价**，不改装饰实现；真机/e2e 留 R3-9/R3-10。**单 worker**（`--maxWorkers=1 --no-file-parallelism --maxConcurrency=1`），分批跑，未跑全量 vitest 并发。旧仓对照：`HEHY/src`（基线 `ff6d0453`）。

**等价前提（先证代码无漂移）**
- `packages/{widgets,markdown-core,export,host}/src` 与旧仓逐文件 diff：**widgets/markdown-core/export 0 差异**；host 仅 `contracts.ts`（`RendererHost['runtime']` 加 `'tauri'`，R1-9）；`packages/editor-core/src` 仅 2 个测试文件路径适配（`active-line-highlight.test.ts`、`scan.alignment.test.ts`，`6da895c`）；`apps/desktop/src/{outline,search,quick-open}` 与 `editor/` 仅 R1-9/R3-2/R3-11 的桥/注释差异（`outline-async*`/`outline.worker.ts`/`anchor-link*`/`MarkdownEditor.tsx`〔Tauri 状态标签〕/`key-probe*`），无功能改动。
- 旧 U5/U6/U7/U8/U11 的 e2e spec 在本仓仍「待补」（`docs/parity/m3-e2e-map.md`；新仓 `tests/e2e` 仅 smoke+m3-baseline）→ 本票只给**单测层**回归；e2e 层归 R3-9。

### 11.1 R3-3 语法/装饰（43 条 syntax-coverage）

| 域 | 文件数 | 用例数 | 失败 | 备注 |
|---|---|---|---|---|
| `packages/editor-core`（全 100 个测试文件：U5 期已跑 67 + 本轮余 33） | 100 | 673+405+310＝**1388** | 0 | preview*/decorations*/scan*/table*/format*/syntax*/code-lang*/comment-command/focus-mode/typewriter-mode/measure/task/top-spans 等 |
| `packages/widgets`（impl/mermaid/registry/render 全 9 文件） | 9 | **221** | 0 | 表格/脚注/HTML/Mermaid/图片尺寸/widget 注册 |
| `packages/markdown-core`（全 16 文件） | 16 | **399** | 0 | parse/outline/links/footnotes/toc/frontmatter/highlight/supersub/table/search/html/char-ref/… |
| `packages/export`（全 9 文件） | 9 | **145** | 0 | export/footnotes/highlight/katex/print/toc/inline-html/assets |
| Rust oracle（all-syntax 夹具 + 全量） | — | md-core `oracle_diff` **7 passed**（34 例含 `all-syntax`/`all-syntax.min`）、export `oracle_diff` **9 passed**（含 all-syntax 2 例） | 0 | R2-1/R2-4 既有；本轮重跑确认未回退 |

- **43 条语法**：per-entry 的旧 e2e 探针不在本轮；以单测覆盖 + 旧 diff 0 证等价。`docs/parity/syntax-coverage.md` 状态保持：38 已支持 / 3 未支持（TY-4 `flow`、TY-5 `sequence`、TY-12 Emoji）/ 1 已知偏差（**CB-3 软换行**，有意保留）；TY-14 定义列表 out。**CB-3 偏差保留**（未改；`packages/markdown-core/src/parse.test.ts`「软换行不拆块，切片保留原样」、`highlight.test.ts`「soft break 内仍成节点」仍绿）。
- **差距/未验证**：旧 `all-syntax.spec.ts` 的浏览器/真机冒烟（文本零漂移、DOM 断言、flow/sequence/emoji fixme）待 R3-9 移植；TY-1/TY-2 KaTeX、TY-13 Shiki 高亮在真机 WebView 的渲染/字体未验（R3-10）。

### 11.2 R3-4 表格编辑 + 查找替换 + 格内命令栏

| 域 | 文件数 | 用例数 | 失败 |
|---|---|---|---|
| `packages/editor-core`（table-edit/table-mouse-selection/table-scroll-guard/table-blank-line/table-cell-format/find/context-menu/commands/edit/keymap/shortcuts/shortcuts.ime-keys/input-rules/autoclose/paste-html/paste-plain/supersub*/format-supersub/format-select-format-text/format-underline/comment-command） | 22 | **611** | 0 |
| `apps/desktop/src`（App.cell-format-menu/cell-inline-command/commandbar-caret/commandbar-find-entry/format-menu/body-shortcut + FormatMenu + services/find-entry/command-groups/command-layout） | 10 | **73** | 0 |

- 无真实差距；表格 GUI 编辑、Tab 导航、Enter 不续行、鼠标选区、查找/替换、格内命令栏/格式命令/命令栏 caret 全部绿；e2e 表格/查找（旧 `m1-*` 表格 spec）待 R3-9。

### 11.3 R3-5 大纲/TOC/锚点 + 全局搜索/快速打开

| 域 | 文件数 | 用例数 | 失败 |
|---|---|---|---|
| `apps/desktop/src`（outline/OutlinePanel/outline-async/outline-model + editor/anchor-link + App.quick-open/quick-open/QuickOpenPanel/filter + services/search-service/services-tauri/tauri-host-bridge） | 10 | **122** | 0 |
| `packages/host`（outline/search-engine/search-node） | 3 | **49** | 0 |
| `packages/editor-core`（anchor/toc/footnotes） | 3 | **45** | 0 |
| `packages/markdown-core`（outline/search） | 2 | **45** | 0 |
| `packages/export`（toc） | 1 | **14** | 0 |

- **与旧 1.12.2 差异**：outline 腿 Tauri＝Rust `host_outline_build`（R3-2，oracle 34 例对拍）；browser/worker 腿仍 TS（保留）；anchor 快路径 Rust outline + `#section` TS 兜底（R3-11）；**Tauri 跨文件搜索未接**（`search: null`，R4-2，beta.1 记延后/未验）；Tauri 搜索面板入口不出现（与 R1-9 降级矩阵一致）。其余无差异。
- 未验证：R3-10 真机 outline 高亮/跳转、anchor 跳转 + `#section` 兜底；R3-9 e2e 大纲/搜索/快速打开 spec（旧 `m1-*` 待移植）。

### 11.4 汇总读数

- **R3-3**：editor-core 100 文件 1388 tests；widgets 9 文件 221；markdown-core 16 文件 399；export 9 文件 145；Rust oracle 重跑 16 passed（md-core 7 + export 9）→ **0 failed**。
- **R3-4**：32 文件 684 tests → **0 failed**。
- **R3-5**：19 文件 275 tests → **0 failed**。
- 本轮**未改产品代码/未改装饰实现/未加测试**（既有单测已覆盖；缺的是 e2e/真机，归 R3-9/R3-10）；**未验证**：43 条逐条 e2e 探针、WebView 渲染/IME/字体、Tauri 搜索（R4-2）。缺口如实列：43 条语法目前只有单测层覆盖 + 旧仓 diff 0 等价证据，无 per-entry 浏览器断言。

## 12. R3-7 Tauri 导出 HTML 切原生另存为（2026-12-22）

- **改动**：`services/index.ts` 的 Tauri 分支 `exportHtml` 从 `createBrowserExportHtml()`（下载降级）切到 `createHostExportSink(files)`（`getTauriHostBridge(tauriDeps).files` → `files.saveHtml({ suggestedName, html })` → `host_files_save_html`）；资产/图块装配改为与 Electron 腿同源（`createHostAssetLoader` + `createExportDiagram`；`md-asset://` 协议未注册 → 本地相对图仍不显示，与 R1-9 降级矩阵一致）；渲染仍 TS `@md-studio/export`（ADR-0004 A，不判/延后）；`exportPdf` 仍 `null`（PDF 不判/延后）；`createBrowserExportHtml` 保留给浏览器/预览腿。
- **取消/成功/失败**：`host_files_save_html` 取消 → `null` → sink 返回 `null` → `ExportOutcome = cancelled`（App 显示「已取消导出」不报红）；成功 → `HostFileRef` → `saved`（`write.name`）；失败 → `failed`（`导出失败：<宿主短句>`，不抛）。
- **单测**：`services/services-tauri.test.ts` 7→10 tests（新增 3 条：成功走 `host_files_save_html` `{ input: { suggestedName, html } }` 且不触发 `anchor.click` 浏览器下载；取消 → `cancelled`；reject → `failed`；用 `vi.mock('@md-studio/export')` 固定产物，避免 jsdom 跑 KaTeX/Shiki/Mermaid）。
- **读数**：`pnpm typecheck` EXIT 0；`pnpm build:web` EXIT 0（25.56s）；定向单测 11 文件 **134 passed**（services-tauri 10、services-assembly 13、export-html 10、export-html-assets 6、export-html-inline-html 3、export-assets 26、export-pdf 11、tauri-host-bridge 15、tauri-file-service 13、preview-export-stub 3、command-layout 24）；未改 Rust/crates/根配置。
- **未验证**：真壳 `host_files_save_html` 实际弹框/写盘（第 8 次 run 编译 + R3-10 真机）；取消/成功/失败三态在真机状态栏的文案；`md-asset://` 未注册下导出本地图片仍不内联（R3-7 未碰，记 R3-9/后续）；e2e 导出 spec 待 R3-9。

## 13. R3-6 Widgets/Themes/Export 回归验证（M3 第三波，2026-12-22）

> 口径：旧代码 1:1 迁入，先证等价、找真实差距；**未改产品码/未加测试**（既有单测已覆盖；真实缺口在 Tauri 接线，归票见下）；e2e 归 R3-9、真机 R3-10。单 worker 分批跑，未跑全量 vitest 并发。

**等价前提（旧仓 diff）**
- `packages/widgets/src` 与旧仓 **0 差异**；`packages/export/src` **0 差异**；`themes/src` 仅 `tokens.test.ts` 路径适配（`styles.css` 路径，`6da895c`）；产品码未改。
- 旧 U10–U14 的 21 个 e2e spec（`html-blocks`/`images`/`mermaid`/`widgets`/`m0-27`/`m0-37`/`m1-146`/`m1-147`/`m1-162`/`m1-237`/`m1-281`/`m1-63`/`m1-70`/`m1-73`/`m1-97`/`m1-125`×2/`m0-30`/`m1-28`/`m1-30`/`m1-11` 等）在新仓仍「待补」（`m3-e2e-map`；新仓 tests/e2e 仅 smoke+m3-baseline）→ 本轮只给**单测层**回归。

### 13.1 读数（单 worker，全 0 failed）

| 批次 | 文件数 | 用例数 | 明细 |
|---|---|---|---|
| A：`packages/widgets` 全 9 + `themes` 全 2 | 11 | **299** | widgets 9/221（impl/mermaid*/registry/image-size/render: footnotes/html/render/table）；themes 2/78（tokens/to-shiki） |
| B：`packages/export` 9 + app 9 + host 4 + markdown-core 1 | 23 | **370** | export 9/145（assets/export/export-inline-html/footnotes/highlight/katex-css×2/print/toc）；app 9/89（export-html*、export-assets、export-pdf、preview-export-stub、App.style、App.sidebar-theme、markdown-editor-drop-image）；host 4/110（attachment-policy/remote-image-guard/asset-url/asset-roots）；markdown-core 1/26（html） |
| **合计** | **34** | **669** | 0 failed；A 16.9s / B 27.3s |
| Rust oracle 重跑 | — | **48 passed** | `fye-export`：38 unit + 9 oracle_diff（含 `all-syntax`/`all-syntax.min` 2 例）+ 1 property；`fye-md-core` oracle_diff 7 passed（含 all-syntax 2 例，R3-3 轮已跑） |

- `all-syntax` 夹具：TS `packages/{widgets,export,markdown-core}` 无 all-syntax 单测（旧 `all-syntax.spec.ts` 是 e2e，待 R3-9）；Rust oracle 侧 2 例（`fixture-markdown-all-syntax`/`.min`）已随 export/md-core oracle 重跑通过。

### 13.2 U10–U14 差异/缺口清单（`docs/parity/m0-acceptance-matrix.md`）

| 域 | 单测层 | Tauri 腿真实缺口 / 归票 |
|---|---|---|
| **U10 图片/远程图片**（F1–F10、CI-9/10、F8） | 绿：widgets 图片尺寸/渲染、export `assets`、app `export-assets`/`export-html-assets`/`drop-image`、host `attachment-policy`/`asset-url`/`asset-roots`/`remote-image-guard` | ① **`md-asset://` 协议未注册**（Rust Host）→ 编辑器内本地相对图不显示；导出时本地相对图不内联（warning `IMAGE_NOT_EMBEDDED`，R3-7 已注明）→ **归 R4-2**（`md-asset://` 白名单）；② **`remoteImage` 桥 Tauri 未接** → `createIpcProxyFetch` 回落页面 `fetch`（Tauri CSP null；跨源/CORS 行为待真机）→ **归 R4-2**（远程图代取/缓存）；③ **附件落盘/剪贴板取图未接**：`attachment` 桥 undefined + `host_attachment_save`/`host_attachment_import` 未注册 → 贴图/拖图 `saveAttachment` reject（App 显示失败，不丢字节）；`pathForFile` 占位空串 → 拖入退字节路径 → **归 R4-1**（附件/剪贴板图片）。基线 F4/F5/F9 未实现、F10 拖入非图片链接按基线保留；F1/F2/F3/F6/F8 单测层绿 |
| **U11 Shiki**（E1–E6） | 绿：editor-core `syntax*`/`code-lang*`/`highlight`（R3-3 已跑 100 文件/1388）；export `highlight.test.ts`/`export.test.ts`；app `export-assets`/`export-html`；themes `to-shiki.test.ts` | 无 Tauri 代码缺口（编辑/导出高亮均 TS，同 Electron）；**未验证**：E3 高亮主题真机、E4 代码块复制（2.0 已实现，旧 e2e `m1-237` 待 R3-9）、E6 部分（基线即部分，缺的半边不补）、E5 不判（R6-2） |
| **U12 KaTeX**（C1–C6） | 绿：widgets `impl.test.ts`、export `katex-css*`/`export-html-assets`、markdown-core `math.test.ts`、editor-core `preview-math-split`/`preview` | 无 Tauri 代码缺口（KaTeX 在 TS，导出/编辑同源）；C4 `\tag`/C5 mhchem out；**未验证**：C6 导出 HTML/PDF 字体一致性（真机）、`math.spec.ts`/`m1-28`/`m1-30` e2e 待 R3-9 |
| **U13 Mermaid**（D1–D9） | 绿：widgets `impl/mermaid*`、export `export.test.ts`（D6 SVG）、app `export-assets`（`createMermaidRenderer`）；D3 部分基线、D8/D9 未实现（R6-2 不排期） | 无 Tauri 代码缺口（Mermaid 在 TS；`createExportDiagram` 同源）；**未验证**：D7 PDF 分页不切图（真机）、`mermaid.spec.ts`/`m1-147`/`m1-63` e2e 待 R3-9 |
| **U14 HTML 沙箱**（B16/L5/CI-6/TY-15） | 绿：widgets `render/html.test.ts`、markdown-core `html.test.ts`、export `export-inline-html.test.ts`、app `export-html-inline-html.test.ts`（`editorSanitize` 同实例） | 无 Tauri 代码缺口（DOMPurify/白名单/`editorSanitize` 均 TS，Tauri 与 Electron 同代码）；**未验证**：XSS/脚本不执行/`<details>`/`<video>` 的 e2e（`inline-html.spec.ts`/`html-blocks.spec.ts`/`m0-27`/`m0-37` 待 R3-9）与真机（R3-10） |

**结论**：TS 侧 widgets/themes/export 与 1.12.2 **代码等价、单测全绿（34 文件 669 tests + Rust export/md-core oracle 48/7）**；真实缺口集中在 **Tauri 腿的宿主接线**（md-asset 协议/远程图代取 → R4-2；附件落盘/剪贴板取图 → R4-1；PDF → R1-4/R4），不是 widget/主题/导出渲染逻辑的差异；e2e/真机未验归 R3-9/R3-10。
