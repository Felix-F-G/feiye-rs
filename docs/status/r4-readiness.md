# R4 开工前 readiness 分析（只读；QA-2，2026-12-23）

> 性质：M4 开工前的**只读分析 + 文档落档**（未改产品码/根配置/CI/发布物；未改 R4-* 票面 Status）。
> 依据：`docs/tickets/R4-{1..6}-*.md`、`docs/architecture/ipc-contract.md`、`docs/architecture/crate-boundaries.md`、`docs/adr/0002`、`0003`（含 Decision 13）、`0004`（Accepted：A 为 M3/M4 默认）、`docs/status/m3-exit.md`、`apps/desktop/src-tauri/**`、`crates/host/**`、`crates/ipc/**`、`apps/desktop/src/**`、旧仓 `HEHY/src/apps/desktop/src/main/**` / `HEHY/src/packages/host/**` / `HEHY/src/scripts/**`。
> 口径：**不与 M3 已定决定冲突**——① 52 command / 18 event 不变（新增须走 ADR-0002 修订，`crates/ipc` 常量 + 计数测试 + ipc-contract 全表）；② ADR-0004 **A**：export 生产继续 TS `@md-studio/export`，**不新增 `host_export_render`/`host_md_parse`**（Tier 2 归 M4 另裁，不预设）；③ `collectSearchTargets` 留 TS（ADR-0003 D4/D6）；④ R3-6/R3-7 已登记的 R4-1/R4-2 缺口（`src-tauri/README.md` §11.2、`apps/desktop/README.md` §9.3/§9.5、R3-6 票面）**原样承接，不重新开账**；⑤ R3-9 e2e（469 条）与 browser/e2e 腿保留是既定事实（R4-6 决策输入）。

## 0. 结论（先看这一节）

**一句话**：M4 主线是 **R4-1（host 迁移，最大块）→ R4-2（协议/搜索/监听/远程图）→ R4-3/R4-5（出包链与门禁）→ R4-4（真机/迁移）**；**R4-6 可并行但先做「browser/e2e 腿去留」裁定（建议 2a 保留）**。所有票的代码与静态验证都能在 Pod 本地做；**真壳握手/安装器/打印/文件关联/mac 真机只能 CI runner 或锋哥真机**。

| 票 | 状态/依赖 | 主线内容 | Pod 本地可做 | 必须 CI/真机 | 风险级 |
|---|---|---|---|---|---|
| R4-1 | pending / Blocked by R3-7（R3-7 已 done） | 52 条里未注册的 **43 条 command + 18 event 接线**（fs 余项/settings/journal/attachment/workspace/assets/close/appMenu/window/shell/diag/startup/clipboard/menu 等）+ `crates/host` 模块补齐 | 全部 Rust/TS 代码、单测、oracle、`cargo test --workspace`、`pnpm check`、静态门 | 真壳 `invoke` 握手/同步首帧/对话框/关窗/托盘式行为 → Windows/macOS runner 编译 + 真机 | **高**（同步 IPC、关窗确认、设置迁移） |
| R4-2 | pending / Blocked by R4-1 | `md-asset://` 协议注册 + 白名单；`host_remote_image_fetch`；`host_search_start/cancel` + `host://search/batch`；`host_watch_sync` + 2 事件 | Rust 实现 + 单测/oracle；TS 桥；静态门；离线差分 | `md-asset://` 在 WebView2/WKWebView 的真实加载、远程图网络/重定向/CSP、worker 线程、文件监听真机 | **高**（协议/CSP/scope、search targets 归属） |
| R4-3 | pending / Blocked by R1-7（in-progress，M1 残留） | NSIS 主交付、WiX、mac zip+dmg、包身份四数、签名策略 | 脚本/配置/静态门（`check-r38-installer` 已做一半）；`ci.yml` 出包 job 已有 NSIS/app+dmg 探针 | `makensis`/WiX 构建、mac 出包、安装/升级/卸载真机 | 中 |
| R4-4 | pending / Blocked by R4-1..R4-3 | 1.12.2 设置/数据迁移、安装/升级/卸载、文件关联、打印/PDF、mac 真机 | 迁移纯函数单测、清单/判据文档、静态核对 | **全部真机**（Windows 主、mac 次） | 高（真机为主） |
| R4-5 | pending / Blocked by R4-3 | test-docs 门（同版唯一/引用/白名单）、包身份四数、包体预算 | 纯函数门 + 单测 + `node --test`；脚本 | 出包产物上的四数/字节/条目数（CI 或真机） | 中 |
| R4-6 | pending / Blocked by R3-11（done）、R4-1、browser/e2e 腿裁定（ADR-0003 D13） | 先裁 browser/e2e 腿去留；按裁定裁剪/改名/标边界 | **全部可本地**（import 审计/死代码/文档/`pnpm check`/e2e 回归） | 无（唯一需 CI 的是 e2e 全量回归） | 低（2a 下） |

**M1 残留探针仍是 pending（R4-3/R4-4 的硬前置，别当已完成）**：`R1-3`（系统菜单/快捷键探针）、`R1-4`（打印/PDF WebView2/WKWebView 探针）、`R1-6`（中文 IME/高 DPI）、`R1-8`（旧版数据/设置升级兼容探针）为 pending，`R1-5`（mac open-file/文件关联）与 `R1-7`（出包链探针）为 in-progress；`docs/status/m3-exit.md` 已记「R1-5/R1-7 为 M1 残留」。**R4-4 的打印/PDF 依赖 R1-4、旧 1.12.2 升级依赖 R1-8、mac 文件关联依赖 R1-5、出包链依赖 R1-7**——开工前先确认这几张探针票的归属/收口（否则 R4-4 真机格缺前置读数）。

**三条硬判断（先定，避免返工）**：

1. **R4-1 不加 command**：用既有 52 条（`crates/ipc/src/commands.rs` 52 / `events.rs` 18，计数测试在 `crates/ipc/src/lib.rs:73/91/99`）。`lib.rs:311-321` 现在只注册 9 条（`host_describe`、`host_files_open`、`host_files_read`、`host_files_save`、`host_files_save_html`、`host_files_initial`、`host_files_set_dirty`、`host_outline_build`、`host_settings_snapshot`），**剩 43 条 + 18 事件**要接（其中 `host_open_external` 也未注册，`apps/desktop/README.md:244`）。
2. **同步首帧（R1-9 遗留）是 R4-1 的隐藏前置**：旧 `sendSync` 的 `settings.snapshot()`、`clipboard.readTextSync()`、`platform`、`shell.mica` 在 Tauri 2 没有同步 `invoke`（`ipc-contract.md` §5）；`host_settings_snapshot` 已注册但**前端未消费**（`tauri-host-bridge.ts` 的 `settings` 组 undefined → `settings-runtime` 落 localStorage 后端）。R4-1 批次 A 必须先定「init script 注入只读启动对象（platform/settings snapshot/mica）」，否则设置完整迁移做了也白做（首帧仍按默认走）。
3. **R4-2 的搜索 targets 归属是设计前置**：`crates/md-core/src/search.rs` 只迁了匹配半边（"以旧 TS 生成的 `SearchTarget[]` 为输入做 oracle 差分"），`collectSearchTargets` 在 TS（`packages/markdown-core/src/search.ts:256`），而 `crates/host/src/search.rs` 是行级最小引擎（无 targets、无 `SEARCH_MAX_*`/取消/进度/截窗）；R4-2 票面写「`collectSearchTargets` 留 TS」。**Rust 跨文件搜索后端要跑在 Tauri 里，就必须先裁定 targets 从哪来**（见 §2.3 三候选）；**不裁定就开工 = 返工风险**。

## 1. R4-1 host 迁移（fs/settings/journal/attachment/close-confirm/…）

### 1.1 现状证据（机读）

- **command 注册面**：`apps/desktop/src-tauri/src/lib.rs:311-321` 9 条；`crates/ipc` 52 command / 18 event（`commands.rs` / `events.rs` / `lib.rs` 计数测试）；`src-tauri/README.md` §11.2 已登记「不判/延后」项（设置完整迁移、首帧注入、journal、关窗确认、PDF、多窗口 `settings.changed`、DOCX 不判）。
- **Rust `crates/host`（1,154 LOC，5 模块）**（`crates/host/src/`）：
  - `files.rs`（276）：`mtime_ms`/`read_text`/`write_atomic`/`save`（原子写 + mtime 基线冲突）；`LocalFiles`/`FileStore`；**缺** `eol.ts` 规则、`windows-path.ts`（长路径）、编码/BOM 细面；
  - `settings.rs`（230）：`JsonFileSettings`、`SETTINGS_VERSION=3`、读诊断 + 整份写回；**缺** 逐字段归一/夹范围、v1/v2→v3 迁移字段、`partial` 手改检测、旧 `md-studio` 目录迁移、`%APPDATA%\HEHYMD\settings.json` 路径装配（`app_data_dir` 目前只是 `commands.rs:67` 的最小实现）；
  - `search.rs`（330）：`SearchQuery`/`SearchMatch`/`SearchError`/`search_text`/`search_file`（行级最小引擎）；**缺** `SEARCH_MAX_*`（`SEARCH_MAX_HITS=1000`/`MAX_MATCH_FILES=200`/`MAX_FILE_CHARS=10M`/`MAX_PREVIEW_CHARS=500`/进度 500/批 50）、取消/generation、进度/截断/preview 截窗、targets 匹配半边；
  - `watch.rs`（223）：`Watcher`/`PollingWatcher`（快照轮询）；**缺** `notify` 后端、自写忽略（`markSelfWrite`）、去抖、降级事件、监听面收集（根一层 + 打开文件目录，不递归）；
  - `error.rs`（27）、`lib.rs`（68）。
  - `crates/host/README.md` §1 映射表：**未建**（M4）= `eol`、`windows-path`、`journal`/`journal-file`、`recent-files`/`tabs`、`serial-queue`、`attachment-policy`、`asset-roots`/`asset-url`、`remote-image-guard`、`workspace-scan`/`workspace-mutation`/`workspace-limits`；**R4-1 的「还缺什么」= 上表未建项 + 已建四模块的完整语义**。
- **TS 侧 Tauri 腿（`apps/desktop/src/services/`）**：
  - `tauri-host-bridge.ts`：只有 `files`（open/save/saveHtml/exportPdf 未注册/readText/initialFile/setDirtyCount/openExternal + 10 条事件订阅）、`describe`、`outline`；**其余 16 组 undefined**（`settings`/`journal`/`close`/`appMenu`/`appInfo`/`platform`/`clipboard`/`contextMenu`/`search`/`attachment`/`assets`/`workspace`/`remoteImage`/`startup`/`shell`/`diag`）；
  - `tauri-file-service.ts`：`TAURI_FILE_COMMANDS` 已写 `host_files_export_pdf`（未注册）、`host_attachment_save`、`host_attachment_import`、`host_watch_sync`（**都未注册** → 现在调用会失败/静默）；`TAURI_FILE_EVENTS` 已写 `host://watch/external-change`、`host://watch/degraded`（未发）；`pathForFile` 占位返回 `''`（Tauri 2 拖放路径 `onDragDropEvent` 待 R1-9 探针，未做）；
  - `services/index.ts` `createTauriServices`：`fileService`=tauri、`exportHtml`=host sink（R3-7）、`exportPdf`=null、`rendererHost('tauri', toAssetUrl=resolveLocalAssetUrl)`、`workspace`=browser 实现、`assets`=browser 实现、`search`=null、`saveFault`=null、`closeConfirm`=`UNAVAILABLE_CLOSE_CONFIRM`；
  - `App.tsx`：`journalBridge = readHostBridge()?.journal ?? null`（Tauri null）；`installExitFlush(window, { journal: host?.journal ?? null, settings: host?.settings ?? null })`（Tauri 两 null）；`readHostBridge()?.appMenu` undefined（原生菜单事件已 emit 但**渲染层无订阅**，`src-tauri/README.md` §8/§11.2）；`readHostBridge()?.close` undefined → `hasNativeFiles()` false → 保留 `beforeunload` 兜底（`apps/desktop/README.md` §9.3）。
- **旧 Electron 主进程对应文件（`HEHY/src/apps/desktop/src/main/`，80 文件）**：
  - R4-1：`app-data.ts`（`settings.json`/`journal.json` 路径 + 多窗口广播）、`attachments.ts`（唯一附件写盘点）、`close-confirm.ts`（关窗确认单一所有者）、`file-bridge.ts`（open/save/read/save-html/initial）、`context-menu.ts`（`Menu.popup` 六通道）、`workspace-bridge.ts`、`user-data-migration.ts`（旧 `md-studio` → `HEHYMD` 一次性复制）、`diag-log.ts`/`diagnostics.ts`、`startup-timings.ts`、`clipboard-ipc.ts`、`menu-invoke.ts`（`host_appmenu_invoke`）、`open-file.ts`/`open-url.ts`/`open-target.ts`、`window-chrome.ts`/`native-theme.ts`、`file-association-wiring.ts`。
  - R4-2：`asset-protocol.ts`、`remote-image.ts`、`search-bridge.ts`/`search-worker.ts`/`search-protocol.ts`、`watch-bridge.ts`/`watch-session.ts`。
  - R4-4/R1-4：`print.ts`/`print-pipeline.ts`。
- **旧 `packages/host/src` 对应**（27 文件 4,247 LOC；`crates/host/README.md` §1）：`journal.ts`/`journal-file.ts`、`recent-files.ts`/`tabs.ts`、`attachment-policy.ts`、`workspace-scan/mutation/limits`、`asset-roots/asset-url`、`remote-image-guard.ts`、`eol.ts`、`windows-path.ts`、`serial-queue.ts`。

### 1.2 可执行拆分（建议 4 批；每批都「Rust 实现 + 单测 + Tauri 桥 + 服务装配 + 单测/静态门」，真机项单列）

| 批次 | 范围（command / 事件 / 模块） | 旧对应 | 前置/注意 | 可本地验证 | 必须 CI/真机 |
|---|---|---|---|---|---|
| **R4-1a 设置/journal/首帧注入** | `host_settings_read`/`write`/`flush`、`host_journal_read`/`write`/`clear`/`flush`、`host://settings/changed`（多窗口，单窗口可延后）；`settings` 完整语义（v1/v2→v3、逐字段归一/夹范围/`partial`、损坏保留、旧 `md-studio` 目录迁移、`%APPDATA%\HEHYMD` 路径）；`journal.json` + 恢复横幅 + exit-flush；**init script 注入 `platform`/`settings` 首帧快照/`mica`**（`host_settings_snapshot` 改消费面） | `main/app-data.ts`、`user-data-migration.ts`、`packages/host/src/{settings,settings-file,journal,journal-file,app-data-file}.ts`、`preload/index.ts` `settings`/`journal` 组、`main.tsx:46-107` | **先做**（其余批次都依赖首帧注入/设置桥）；`initialization_script` 本 Pod 未实测（R1-9 遗留） | Rust/TS 单测、`cargo test`、`pnpm check`；`settings` 迁移差分用旧 TS 纯函数生成期望 | 真壳首帧（`data-theme`/`data-style`/`data-platform` 不闪）、`%APPDATA%\HEHYMD\settings.json` 读写、旧 `md-studio` 目录迁移 → runner/真机 |
| **R4-1b 附件/剪贴板图片/工作区/assets** | `host_attachment_save`/`import`/`read_clipboard_image`（`AttachmentWriteInput.bytes` 二进制往返）；`host_workspace_choose`/`scan`/`read`/`set_root`/`create_file`/`create_folder`/`rename`/`trash`/`delete_hard`（七态判别联合）；`host_assets_sync`（白名单，R4-2 协议共用）；`pathForFile` 替代（拖放路径，R1-9 探针） | `main/attachments.ts`、`workspace-bridge.ts`、`packages/host/src/{attachment-policy,workspace-*,asset-roots,asset-url}.ts` | 二进制 `Uint8Array` 往返（Tauri 2 序列化待验证，R1-9）；`tauri-plugin-dialog` 目录选择（`host_workspace_choose`）；`pathForFile` 无 `webUtils` 等价物 → `onDragDropEvent` 待验证 | Rust 单测（附件命名/重名递增/转义、workspace 七态、白名单）、TS 桥单测 | 真拖放路径、真实目录选择/扫描（OneDrive 占位）、附件真落盘 → 真机 |
| **R4-1c 关窗确认 + 菜单/窗口/外壳/诊断/启动/剪贴板** | `host://close/prompt` + `host_close_answer` + `RunEvent::WindowEvent::CloseRequested`（旧 `main/close-confirm.ts` 单一所有者；接后 `hasNativeFiles()`/close guard 腿按 Tauri 调）；`host_menu_*` 6 条（`popup`/`copy-text`/`open-path`/`show-item-in-folder`/`copy-image`/`write-clipboard-html`，旧 `context-menu.ts`）；`host_appmenu_invoke` + 订阅 `host://appmenu/requested`/`recent-missing`/`window/fullscreen-changed`（旧 `menu-invoke.ts`；`src-tauri/menu_runtime.rs` 已 emit，前端未订阅）；`host_shell_report_titlebar`（`shell.mica` 注入同 1a）；`host_diag_report`/`report_main`/`open-logs`/`logs-path`、`host_startup_mark`、`host_app_version`、`host_open_external`（白名单 http/https/mailto）、`host_clipboard_read_text`（同步 reader seam 替代） | `main/close-confirm.ts`、`context-menu.ts`、`menu-invoke.ts`、`diag-log.ts`/`diagnostics.ts`、`startup-timings.ts`、`clipboard-ipc.ts`、`open-url.ts`/`open-target.ts`、`native-theme.ts`、`preload/index.ts` | 关窗确认是**行为面最大**一项：Tauri 关窗拦截 + 渲染层自绘 alertdialog（`close-confirm` 三选一 + 保存序列）；`clipboard.readTextSync` 同步 seam 需改异步或缓存（`ipc-contract.md` §5 B 候选，跨 `editor-core` 写区）；`menu` 6 条在 Tauri 下需自绘右键菜单（`tauri-plugin-menu` 的 `popup` 或窗口内菜单——待验证） | Rust/TS 单测 + 桥单测；`close-confirm` 状态机单测沿用旧 | 关窗真行为、原生右键菜单、剪贴板/图片写剪贴板、诊断落盘、标题栏上报 → 真机 |
| **R4-1d 剩余小项/多窗口** | 多窗口 `host://settings/changed`（当前单窗口 → 可**不判/延后**，票面已记）；`host_menu_*` 若 1c 未含则并此；`serial-queue`/`recent-files`/`tabs` 等纯逻辑 | `app-data.ts` 多窗口广播、`recent-files.ts`、`tabs.ts` | 单窗口下 `settings.changed` 无消费者；最近文件/标签工具多数已被 TS 层/菜单模型覆盖（`menu.rs` 已读 `recentFiles`） | 单测 | 无（或真机复核） |

> **不做的项（按票面/M3 已定）**：DOCX 导出（旧基线无）、PDF 导出（R1-4 探针未做，归 R4-4/真机；`host_files_export_pdf` 不注册）、多窗口 `settings.changed`（单窗口，不判/延后）。**新增 command 一律不做**（52 条不变）。

### 1.3 R4-1 风险

- **同步 IPC 首帧**：`settings.snapshot`/`platform`/`mica` 首帧前必须拿到（旧 `sendSync`），Tauri `invoke` 异步。**必须在 1a 先定方案并真机验证**（`initialization_script` 注入只读启动对象：`window.__FEIYE_BOOT__` 或等价；CSP `script-src 'self'` 对 inline script 的影响见 `ipc-contract.md` §5 C）。若不定，设置迁移/主题/键位（mac 两列）会「做了但不生效」。
- **关窗确认**：Tauri 关窗拦截要 `RunEvent::WindowEvent::CloseRequested` + `api.prevent_close()`；`close-confirm` 三选一里「全部保存」要逐个 `saveById`，失败态/重试/取消都要与旧 `main/close-confirm.ts` 同语义；`hasNativeFiles()` 腿（Tauri 下当前 false → beforeunload 兜底）接后要重新裁定（Tauri 也走自绘框，不再 beforeunload）。
- **二进制载荷**：`Uint8Array`（附件/剪贴板图片/远程图）在 Tauri 2 的 `invoke` 往返方式（JSON number[] vs `tauri::ipc::Response`）**未实测**（R1-9 遗留）；附件单测可先在 Rust 侧用字节数组，真壳往返待 runner。
- **`pathForFile`**：Tauri 2 无 `webUtils.getPathForFile` 等价物，拖入文件路径靠 `onDragDropEvent`（**待验证**）；未接前拖入附件走「读字节 → `saveAttachment`」兜底（R4-1b 可先做字节路）。
- **剪贴板同步读**：`clipboard.readTextSync` 同步 reader seam（`MarkdownEditor.tsx:599` `setPlainTextClipboardReader`）在 Tauri 下无同步 `invoke`；候选 B（渲染侧缓存最近剪贴板文本）需实测覆盖菜单路径，或改异步（跨写区）。
- **写区边界**：R4-1 写区 `crates/host/**`（Rust Host/Platform），但 TS 桥/服务在 `apps/desktop/src/**`（Frontend/Editor-UI）——**跨写区**；每批需 Lead 协调或由同一人落，避免「Rust 已注册、TS 未接」或反之（当前 `tauri-file-service.ts` 已写 `attachmentSave`/`import`/`watchSync` 但 command 未注册，正是半接形态）。
- **不重开 M3 决定**：不新增 command；`crates/host` 拆分（`fs-host`/`settings`/`search`/`attach`/`asset-proto`/`remote-fetch`/`platform`）按 `crate-boundaries.md` §2，属 R4 内部分层，不是新写区。

## 2. R4-2 搜索/监听/资源协议/远程图

### 2.1 `md-asset://` 协议（未注册 → 本地相对图不显示/导出不内联）

- **旧实现**：`main/asset-protocol.ts`（`registerSchemesAsPrivileged` standard+secure+supportFetchAPI+corsEnabled+stream；`protocol.handle(ASSET_SCHEME, …)`；白名单 `createAssetWhitelist` 由 `host:assets:sync` 同步 docPaths）；纯函数在 `packages/host/src/asset-url.ts`/`asset-roots.ts`（`resolveAssetRequest`）；渲染层 `resolveLocalAssetUrl`（`renderer-host.ts` / `toAssetUrl`）。
- **新仓现状**：`src-tauri` 无 `md-asset` 注册（grep 0 命中）；`apps/desktop/index.html:13` CSP 已写 `img-src 'self' data: https: md-asset:`（**渲染层 CSP 已放行 scheme**）；`tauri.conf.json` `app.security.csp: null`（Tauri 载体未写 CSP）；`host_assets_sync` 未注册；`asset-roots`/`asset-url` 未迁 Rust；Tauri 腿 `rendererHost.toAssetUrl = resolveLocalAssetUrl` 已在（`services/index.ts`），但协议不存在 → 图落 `md-image--unresolved`（R3-6 已登记缺口）。
- **实现路径**：① Tauri 2 自定义 scheme 注册（`Builder::register_uri_scheme_protocol("md-asset", …)` 或内置 asset 协议 `app.security.assetProtocol`——**两者 API 细节待真壳实测/查 Tauri 2 文档，本 Pod 无 WebView**）；② `host_assets_sync`（单向）同步白名单（Rust 侧 `asset-roots` 白名单 + 归一/前缀判定，照旧 `asset-url.ts`）；③ 请求处理读文件（`fye-host` 读文本/字节，长路径/编码同旧）；④ CSP：`img-src md-asset:` 已在 meta；若改用 Tauri 内置 `asset://` 或 `http://asset.localhost`，CSP 与 `resolveLocalAssetUrl` 都要同步；⑤ `capabilities`：协议/文件 scope 最小授权（Tauri 2 权限模型，旧 preload 无此概念）。
- **风险**：自定义 scheme 的 `standard/secure/fetch` 语义在 WebView2/WKWebView 与 Chromium 不同（**待验证**）；`<img src>` 与 `fetch()`（导出 `createHostAssetLoader` 读本地图）两条路径都要放行；CSP 若从 meta 迁到 `tauri.conf.json`（R1-9 遗留），`md-asset:` 需同步进 Tauri CSP 载体。

### 2.2 远程图代取（`host_remote_image_fetch` 未注册；`remoteImage` 桥未接）

- **旧实现**：`main/remote-image.ts`（`net.request` 逐跳 `redirect: 'manual'`；每跳 `judgeRemoteImageUrl`（`packages/host/src/remote-image-guard.ts`）；MIME `image/*`/体积/跳数/超时/非 2xx 拒绝面）；返回 `RemoteImageResult`（`ok/status/mime/bytes/reason`，失败 `ok:false` 不 reject）。
- **新仓现状**：`crates/ipc/src/remote_image.rs` 只有类型；`remote-image-guard` 未迁 Rust；`remoteImage` 桥 undefined → 渲染层回退 `fetch`（CSP `connect-src 'self'` 会拦 → R3-6 已登记「CORS 待真机」）；导出远程图内联也走 `createHostAssetLoader`（`export-assets.ts`）→ 同缺口。
- **实现路径**：Rust `host_remote_image_fetch`（HTTP 客户端 + 手动重定向逐跳 guard + MIME/大小/超时/状态码护栏；`bytes` 二进制往返待验证）+ 渲染层桥接 `remoteImage.fetch`；**guard 必须留在可信侧**（Rust 移植 `remote-image-guard.ts` + oracle 差分，或至少 Rust 侧二次校验——不能只信渲染层传的 URL）。
- **风险**：网络出口在 runner/真机才有意义（Pod 可做 mock/本地 HTTP 单测）；重定向/DNS/超时/体积上限口径要逐条对齐旧票面拒绝面清单；`RemoteImageResult.bytes` 二进制往返同 R4-1b。

### 2.3 跨文件搜索（`host_search_start/cancel` + `host://search/batch` 未注册；Tauri 腿 `search: null`）

- **旧实现**：`main/search-bridge.ts`（start/cancel → worker）+ `main/search-worker.ts`（worker_threads，单例懒起，串行队列，按 generation 取消）+ `main/search-protocol.ts` + `packages/host/src/search-engine.ts`（`scanTexts`：`SEARCH_MAX_HITS=1000`/`MAX_MATCH_FILES=200`/`MAX_FILE_CHARS=10M`/`MAX_PREVIEW_CHARS=500`、进度/批次/取消/截窗/`invalid-query`）+ `search-node.ts`（读盘/跳过判定）+ `packages/markdown-core/src/search.ts`（`collectSearchTargets` / `compileMatcher` / `searchTargets`）。
- **新仓现状**：`crates/host/src/search.rs` 行级最小引擎（无 `SEARCH_MAX_*`/取消/进度/截窗）；`crates/md-core/src/search.rs` 只迁匹配半边（targets 输入）；`collectSearchTargets` 在 TS（`packages/markdown-core/src/search.ts:256`）；TS 引擎 `packages/host/src/search-engine.ts` 仍被 browser 腿 `search-service.ts` 使用；Tauri 腿 `search: null`（入口不出现，R3-5 U18 已登记）。
- **设计前置（需 Lead/Architect 裁定，开工前定）**：Rust 后端要匹配，必须先有每文件的 targets（或等价的语义）。候选：
  - **A（推荐，与 ADR-0003 一致性最好）**：`collectSearchTargets` 语义**也迁 Rust**（`crates/md-core` 或 `crates/host`），旧 TS 生成 targets 做 oracle 差分；同步改 ADR-0003 D4/D6「`collectSearchTargets` 留 TS」的口径（属 M4 修订，不是 M3 决定）——这样 Rust 侧只读盘 + targets + 匹配，Tauri 全链路可做，且与 `crates/md-core::search` 匹配半边复用；
  - **B**：TS 侧算 targets，按文件经 IPC 传 targets JSON 给 Rust 匹配——渲染层要读全部文件/算 targets，等于把「读盘」又搬回渲染层，且大文件 IPC 成本（R3-12 记录 AST 序列化 ~64ms 量级），不推荐；
  - **C**：Rust 行级引擎（现有 `crates/host::search`）扩展 `SEARCH_MAX_*`/取消/进度/截窗，并证明与旧 `search-engine.ts` 语义等价（行/UTF-16 偏移/preview 截窗/跳过判定）；**不**用 targets → 与「markdown-core `compileMatcher` 单源」的口径有偏离，需先做语义差分证明等价（风险：旧引擎的 `compileMatcher` 语义含 Unicode/整词/正则细节）。
  - 三候选都要求：`host_search_start`/`cancel` + `host://search/batch` 事件接线；Tauri 侧后台线程（`std::thread`/async + 取消令牌，不阻塞 UI 线程）；`SEARCH_MAX_*` 全部语义（票面已列：1000 命中/200 文件/500 进度/50 批/500 字 preview/10M 字符上限 + 取消/generation/进度/截断/preview 截窗）。
- **风险**：搜索在 Tauri 下是「Rust 后端 + 渲染层 UI（`search-service.ts` 适配）」，适配器要把 `host_search_start`/事件映射成 `SearchService`；取消/generation 竞态（旧 `search-bridge` 单例串行）；跳过判定（二进制 NUL/10M 字符）必须与旧单源一致（旧 `search-engine.ts` 头注：跳过判定只在引擎做）。

### 2.4 文件监听（`host_watch_sync` + `host://watch/external-change` + `host://watch/degraded` 未注册）

- **旧实现**：`main/watch-bridge.ts` + `watch-session.ts` + `packages/host/src/watch.ts`（监听面 = 工作区根一层 + 已打开文件目录，**不递归**；归一/去抖/自写忽略 `markSelfWrite` 500ms；降级事件）。
- **新仓现状**：`crates/host/src/watch.rs` 只有 `PollingWatcher` 快照轮询（`notify` 后端 M4 再接）；`host_watch_sync` 未注册（但 `tauri-file-service.ts` 已发 `watchSync` + 订阅 2 事件）；TS 侧 `watchDocs`/`onWatchEvent`/`onWatchDegraded` 已在（`electron-file-service.ts` 同形）。
- **实现路径**：`notify` crate 后端（或 `notify-debouncer`）+ 自写忽略（写入口 `markSelfWrite` 同 R4-1b 的 save 路径）+ 降级事件 + 非递归收集；`host_watch_sync` 单向 command + 2 事件；`tauri-plugin-fs` 的 watch 能力评估（若用插件，注意 scope/权限）。
- **风险**：Windows `fs.watch` 不可靠（旧仓已记）；OneDrive 占位文件不预读；自写忽略漏 → 自己保存触发外部变更（假 stale 横幅）；与 R4-1b 的 save 入口必须同源（唯一写入口）。

## 3. R4-3 出包链（NSIS/WiX + mac zip/dmg + test-docs + 四数 + 签名）

- **现状**：`ci.yml` 有 `package-windows`（`tauri build --bundles nsis`，仅 tag/手动）与 `package-macos`（`--bundles app,dmg`，仅 tag/手动；run 19 首次 success，run 20 也绿）；产物清单只打 `bytes` + `sha256`（`ci.yml` `ARTIFACT …` 行）；`tauri.conf.json`：`bundle.targets: "all"`、`bundle.windows.nsis`（currentUser + `installer/hooks.nsh` + SimpChinese + startMenuFolder 扉页）、`bundle.fileAssociations`（`HEHYMD.md`）、`bundle.macOS.minimumSystemVersion: 13.0`、`app.macOSPrivateApi: true`；`Info.plist` 在；`scripts/check-r38-installer.mjs` 只做静态一致性（tauri.conf/hooks.nsh/Info.plist 三处）；**没有 WiX、没有 mac zip、没有 test-docs、没有包身份四数（只有 bytes+sha256）、没有签名（ADR-0027 未签名策略）**。
- **目标差距**：
  - NSIS 主交付：已有 NSIS 探针；**差距** = 自定义 NSIS 模板（`bundle.windows.nsis.template`）以对齐旧 `scripts/win-install/HEHYMD-setup.nsi` 的默认安装目录 `%LOCALAPPDATA%\Programs\Feiye`、卸载器文件名 `uninstall-HEHYMD.exe`、Uninstall 键 `HEHYMD`、开始菜单卸载快捷方式、卸载「删除应用数据」勾选框（`hooks.nsh` 头注已列未覆盖项）；WiX（MSI）**未建**（票面「Windows NSIS/WiX」；需定是否 MSI 主交付还是 NSIS 主交付——R4-3 票面写「Win setup 主交付」；旧仓 1.12.2 交付 = setup + test-docs，zip 自 0.21.0 停出）；
  - mac zip+dmg：CI 只 `--bundles app,dmg`，**zip 未出**；旧 `scripts/dist-mac-dmg.mjs`/`lib/mac-dmg.mjs` 的命名/卷名/签名策略需对照；
  - test-docs：旧 `scripts/lib/test-docs-gate.mjs` + `verify-package.mjs --test-docs`；新仓无（R4-5 做）；
  - 包身份四数：旧 `scripts/lib/dist-identity.mjs`（kind `md-studio-dist-identity`、`files`/hash 清单）+ `verify-dist-provenance.mjs`；新仓只有 `ARTIFACT bytes= sha256=`，**缺条目数/打包 HEAD**；
  - 签名：ADR-0027 未签名策略（不签名、不公证）；macOS 出包探针也是未签名；R4-3 只需落「未签名策略」文档 + 验证。
- **实现路径**：R4-3 写区 `scripts/**`、`.github/**`（Rust Host/Platform）——**QA 不改**；建议顺序：① 四数脚本（从 bundle 目录算 bytes/SHA-256/条目数/打包 HEAD）→ ② test-docs 构建 + 门（R4-5）→ ③ WiX 或明确不做（票面要「NSIS/WiX」——需 Lead 定是否 WiX 主交付；若不做，记「不判 + 理由」）→ ④ mac zip（补 `--bundles app,dmg,zip` 或脚本 zip）→ ⑤ NSIS 模板/hooks 对齐旧安装器（R4-4 依赖）。
- **风险**：Pod 无 makensis/无 macOS 工具链 → 本地只能静态/脚本单测；真构建/安装/升级/卸载只能 runner + 真机（R4-4）；Tauri CLI 版本钉法（`pnpm dlx @tauri-apps/cli@$TAURI_CLI_VERSION`，run 9/12/17/19/20 已验证）；NSIS 模板定制易踩 Tauri bundler 版本差异（`hooks.nsh` 已按 2.11.1 口径写）。

## 4. R4-4 真机/迁移（1.12.2 升级兼容、文件关联、打印/PDF、mac 真机）

- **1.12.2 设置/数据迁移**：
  - 数据目录不变：`%APPDATA%\HEHYMD`（旧 `user-data-migration.ts` `USER_DATA_DIR_NAME='HEHYMD'`；`LEGACY_APP_NAMES=['md-studio']`）；旧目录只读、逐文件复制（settings.json/journal.json）、两边都有保留新值；R4-1a 的 Rust `settings` 迁移必须与旧 `settings.ts` 的 `SETTINGS_VERSION=3`/v2 迁移（fontSize 15→16）/`partial` 等价（R3-7 已登记「设置完整迁移」不判/延后 R4-1）。
  - 安装/升级/卸载：旧 NSIS `scripts/win-install/HEHYMD-setup.nsi`：per-user、默认 `%LOCALAPPDATA%\Programs\Feiye`、允许改目录、`InstallDirRegKey HKCU Software\HEHYMD InstallDir`、Uninstall 键 `Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD`、卸载保留 `%APPDATA%\HEHYMD`、升级清理旧名（`HEHYMD.exe`/`uninstall-HEHYMD.exe`）。新 `hooks.nsh` 只覆盖文件关联/注册表清理，**未覆盖**：默认安装目录/卸载器文件名/Uninstall 键名/开始菜单卸载快捷方式/卸载「删除应用数据」勾选框（头注已列）。→ R4-4 真机格必须逐条验（1.12.2 → 2.0 覆盖安装/先卸后装/升级清理旧名/卸载保留数据）。
  - 已知问题：beta.1 真机格 1「先卸载再装 Error launching installer」→ 锋哥 2026-12-23 确认「最新安装包不存在这个问题，暂不跟进，复现再跟进」（`m3-exit.md` / `m3-windows-issues.md` R3-16）；R4-4 复验时再观察，不预设已修。
- **文件关联**：R3-8 已做（ProgID `HEHYMD.md`、hooks.nsh、Info.plist）；**R1-5 残留**（mac open-file 冷/热启动时序、Win ProgID/FriendlyAppName/MuiCache 迁移路径 = 未做/M4）；R4-4 真机格（双击 .md 冷启/热启、打开方式、默认程序、卸载清理、SHChangeNotify）。
- **打印/PDF**：R1-4 探针未做；`host_files_export_pdf` 未注册；`exportPdf=null`；WebView2 `PrintToPdf`/WKWebView `createPDF` 选项面/分页/页眉页脚/宽表/字体**全部待验证**；旧 `main/print.ts`/`print-pipeline.ts`；R4-4 真机格（打印预览/页边距/中文/宽表/分页/另存 PDF/取消/失败）。
- **mac 真机**：R1-5 残留（open-file）、R3-1 的 `platform` 注入未接前键位/版式按 win 默认（`apps/desktop/README.md` §9.3/§9.5）；R3-8 macOS 外壳/Info.plist 已落但真机未验（mac 真机留正式版）；R4-4 需 mac 真机格（安装 dmg/打开/文件关联/打印/PDF/设置迁移）。
- **可本地做**：迁移纯函数（旧 `user-data-migration.ts`/`settings.ts` 的期望可生成单测向量）、清单/判据文档（`tests/manual/**` 写区归 QA，但 R4-4 写区为 `tests/manual/**`、`docs/status/**`——**R4-4 的 Owner 是 QA + Rust Host/Platform**）；静态核对 `check-r38-installer.mjs` 扩展。
- **必须真机/CI**：Windows 安装/升级/卸载/文件关联/打印/PDF/卸载数据保留；mac 真机全部；旧 1.12.2 实机升级（先装 1.12.2 → 覆盖装 2.0 → 设置/最近/标签迁移 → 卸载）。

## 5. R4-5 test-docs 门与包身份四数

- **旧实现**：
  - test-docs 门：`scripts/lib/test-docs-gate.mjs`（`auditTestDocs`；判据四条：① 包内清单同版唯一/夹具豁免（低版本清单当夹具须被同包清单按 basename 引用）/白名单 `使用说明.txt` + `README*`；② 其余每条（含夹具）在同包清单正文按 basename 引用 ≥1；③ 白名单件末行「版本 x.y.z」= 包版本；④ 非 `--test-docs` 模式行为不变）；`scripts/verify-package.mjs --test-docs <zip>` 解包取证；`scripts/test-docs-gate.test.mjs` 单测；
  - 包身份四数：旧 `scripts/lib/dist-identity.mjs`（`IDENTITY_KIND='md-studio-dist-identity'`、`files`/hash 清单、`verifyAsarDist`）+ `scripts/dist-identity.mjs` + `scripts/verify-dist-provenance.mjs`（导出 dist 来源）；`scripts/dist-win-nsis.mjs`/`dist-win-zip.mjs` 出包 + 保留策略（`dist-artifact-retention.mjs`：主包留最近两版、test-docs 同集、fixtures 零接触）。
- **新仓现状**：`scripts/` 只有 `check-tickets.mjs`、`check-r38-installer.mjs`、`github-push-api.mjs`、`rust-env.sh`、`vitest-electron-guard.ts`；**无 test-docs 构建/门、无 verify-package、无 dist-identity、无保留策略**；`ci.yml` `docs-checks` 只跑 `check-tickets` + `check-r38-installer`；`package-windows`/`package-macos` 只打 `ARTIFACT bytes sha256`；`test-docs` 包不存在（`tests/manual/` 有 2.0.0-beta.1-r3-acceptance 等清单 + `README` + `fixtures-0.30.0/` + `0.21.0-checklist.md` 夹具）。
- **建议**：R4-5 做（写区 `scripts/**`、`tests/manual/**`，Owner QA + Rust Host/Platform）：① 移植 `test-docs-gate` 纯函数（TS 单测，Pod 可做）＋ `verify-package --test-docs`（zip 读取在 Node，Pod 可做）；② test-docs 包构建（旧 `dist-win-zip.mjs` 的 test-docs 面——选哪些 `tests/manual/` 清单/夹具入包：同版唯一 2.0.0-beta.1-r3 清单 + README + `使用说明.txt` 末行版本 + 低版本夹具（`0.21.0-checklist.md`/`fixtures-0.30.0`）按 basename 引用；**须与 QA 的 `tests/manual/**` 实际文件核对**；③ 四数脚本（bytes/SHA-256/条目数/打包 HEAD）在 `package-*` job 出包后算（CI）；④ 包体预算（AGENTS.md：≤50MB 首选 ≤30MB；旧票面/当前读数对照）；⑤ 门接入 `ci.yml` 由 Rust Host/Platform 落（QA 不改 CI）；**不预设裁剪**。
- **风险**：旧 test-docs 判据 #W391 放宽（低版本清单当夹具）要照搬；新仓 `tests/manual/` 含多个 beta/alpha 清单（`2.0.0-alpha.*`/`2.0.0-beta.1*`/`0.21.0-checklist.md`/`fixtures-0.30.0/`）→ 打包清单/夹具选择与「同版唯一」判定要逐条核对（QA 可本地预演）；zip 打包工具（旧 `lib/zip.mjs`）在 Pod 可做。

## 6. R4-6 TS 基线裁剪与 `md-edit-helpers` 改名

- **ADR-0003 Decision 13（2026-12-22）**：R4-6 = 「browser/e2e 腿去留裁定 + 按裁定的 TS 基线裁剪/改名（不预设裁剪量），开工前重评 import 实况」；2a（保留腿，推荐）下不删整篇、只标边界/删死代码/不改名；`md-edit-helpers` 名只在 2b 裁掉整篇后才成立；**browser/e2e 腿保留**是 R3-9 的依赖（469 条 e2e 全绿在 browser 腿跑；Tauri 集成腿 e2e 尚未建）。
- **建议（QA 读票面 + import 实况）**：**选 2a（browser/e2e 腿保留）**，理由：① R3-9 469 条 e2e 全在 browser 腿（Vite dev server），R4 内没有 Tauri 集成腿自动化替代品（Pod 无 GUI；runner 上 Tauri 集成腿未建）；② ADR-0004 A（export 生产 TS）+ ADR-0003 D2 调用点（`find.ts`/`anchor-link.ts` 兜底/`copy-as-html.ts`）仍消费 `parseDocument`/TS 导出 → 整篇不可删；③ 2b（退役腿）前置是「e2e 等价覆盖由 Tauri 集成腿承担」——R4 没有这张票，提前退役会让 R3-9 覆盖归零。
- **2a 下 R4-6 实际可做**：
  - ① **import 实况审计**（开工前逐函数，Pod 可做）：`collectSearchTargets`/`compileMatcher`/`searchTargets` 仍被 `editor-core/src/find.ts`（+ browser 腿 `host/src/search-engine.ts`）消费；`parseDocument` 被 `editor-core` 多文件（decorations/commands/context-menu/edit/…）与 `anchor-link.ts`/`copy-as-html.ts`/`build-phase-stats`/`code-lang` 消费；`buildOutline`/`headingIds` 被 `outline-model`/`outline.worker`/`anchor-link`/`menu-host`/`export` 消费；`parseFrontMatter` 被 `frontmatter-warning.ts`/`scan.ts`/`footnotes.ts` 消费；`parseTableSource` 被 `context-menu`/`find`/`mode-switch-restore`/`mouse-selection`/`table-edit` 消费；`performTableSurgery` 被 `context-menu`/`table-edit` 消费 → **无「整篇删」空间**；
  - ② 标注边界：`packages/markdown-core`/`packages/export` 的 README/注释标「测试/渲染支撑（browser/e2e 腿 + ADR-0004 A 的 TS 导出生产 + D2 调用点）」，不再称「瘦 helper 子集」；`packages/host` 的 `outline.ts`/`search-engine.ts` 标「browser/e2e 腿支撑」；`apps/desktop/README.md` §10 已有一版清单可扩展；
  - ③ 死代码候选（须逐函数 import 审计后列清单，**不预设**）：`packages/markdown-core` 的 `parse.ts`/`outline.ts` 等是否还有未消费导出；`packages/export` 的 `render-document`/`walk`/`compose-html` 全被生产导出消费；`packages/host` 的 `node.ts`/`index.ts` 出口核对；`crates/*` 的 oracle 生成器是否还 import TS 基线（R2 差分工具仍用）；
  - ④ **不改名 `md-edit-helpers`**：新仓 `packages/` 只有 `editor-core`/`export`/`host`/`markdown-core`/`themes`/`widgets`——**`md-edit-helpers` 不存在**（旧仓/R2 提案的临时名），2a 下无改名对象；若改名（`markdown-core` → `md-ts-baseline`），须同步 import/alias/tsconfig/vitest/dependency-cruiser + 跨写区（Frontend + Rust Core），**收益低、风险高，建议保留 `markdown-core` 并在 README 写清定位**；
  - ⑤ `pnpm check` + e2e 全量回归（CI，run 20 后 469 条）；**不判/延后**：删整篇解析/导出 AST（前置：腿退役 + Tier 2 切 Rust 导出 + find/anchor 兜底切 Rust；不满足记「不判 + 理由」——按现状 2a 下永久不判）。
- **风险**：browser/e2e 腿保留 → `packages/host/src/outline.ts`/`search-engine.ts`、`packages/markdown-core`/`packages/export` 整篇留；若未来要 2b（Tauri 集成腿替代），要先另立票建 Tauri 集成腿自动化（R4 无此票）；改名跨写区，不与 R4-1 混做。

## 7. 顺序建议（M4 批次，3–5 批；不预设工期）

| 顺序 | 批次 | 票 | 内容 | 前置/门 | 出口读数 |
|---|---|---|---|---|---|
| 1 | M4-1 | **R4-1a** | 设置/journal/首帧注入（含 settings 完整迁移、init script） | 先定 init script 方案（R1-9 遗留）；R4-1 写区 | Rust 单测 + TS 桥单测 + `pnpm check`；runner 编译；真机首帧/设置文件 |
| 2 | M4-2 | **R4-1b** | 附件/剪贴板图片/工作区/assets | R4-1a 的 `app_data_dir`/写入口 | 单测 + 桥单测；runner；真机拖放/目录选择 |
| 3 | M4-3 | **R4-1c** | 关窗确认 + 菜单/窗口/外壳/诊断/启动/剪贴板 + `host_appmenu_invoke` | R4-1a（`shell.mica`）；close-confirm 状态机沿用旧 | 单测 + 桥单测；runner；真机关窗/右键/剪贴板 |
| 4 | M4-4 | **R4-2** | `md-asset://` + 远程图 + 搜索 + 监听 | R4-1b（assets 白名单）；**搜索 targets 归属先裁**；R4-1c 的 `host_menu` 不需要 | Rust/TS 单测 + 离线 oracle（搜索）；runner（WebView 协议）；真机（图片显示/远程图/搜索/外部变更） |
| 5 | M4-5 | **R4-3 + R4-5** | 出包链（NSIS/WiX/mac zip+dmg/test-docs/四数/签名策略） | R4-3 写区 `scripts/**`/`.github/**`；R4-5 写区 `scripts/**`/`tests/manual/**` | 脚本单测（Pod）+ runner 出包 + 真机安装/升级/卸载 |
| 6 | M4-6 | **R4-4** | 1.12.2 升级/迁移、文件关联、打印/PDF、mac 真机 | R4-1..R4-3 全落 + R1-4/R1-5 探针 | 真机格（锋哥 Windows 主、mac 次） |
| 并行 | — | **R4-6** | browser/e2e 腿裁定（建议 2a）+ TS 基线边界标注/死代码审计 | R3-11 done；R4-1 的 host 迁移不阻塞 2a 的文档/审计（但若 R4-1 改 `apps/desktop/src/**` 服务装配，注意同写区串行） | `pnpm check` + e2e 全量（CI） |

> 顺序理由：R4-1a 是其余全部的前提（设置/首帧/路径）；R4-2 依赖 R4-1b 的 `host_assets_sync` 与写入口；R4-3/R4-5 与 R4-1/R4-2 可并行（不同写区：`scripts/**`/`.github/**` vs `crates/host/**`）；R4-4 必须等前三者落 + 真机排期；R4-6 可与 R4-1 并行但先做 2a 裁定（半天文档量）。

## 8. 风险表（按影响排序）

| # | 风险 | 影响票 | 缓解 |
|---|---|---|---|
| 1 | Tauri 2 同步 IPC 缺失（settings snapshot/clipboard readTextSync/platform/mica） | R4-1a/R4-1c/R4-4 | 先做 init script 注入只读启动对象（`ipc-contract.md` §5 A）；clipboard 改异步/缓存（§5 B）；真机首帧验证；**未实测前不写「已接」** |
| 2 | 搜索 targets 归属未裁（`collectSearchTargets` 留 TS vs Rust 后端需 targets） | R4-2 | 开工前 Lead/Architect 裁定 A/B/C（§2.3）；A 需修订 ADR-0003 D4/D6 口径 + oracle 差分 |
| 3 | `md-asset://` 自定义 scheme 在 WebView2/WKWebView 的 standard/secure/fetch 语义 + CSP 载体（meta vs tauri.conf `csp:null`） | R4-2 | 先做最小协议探针（真机/runner）；`img-src` 已放行；导出 fetch 也要测 |
| 4 | 二进制载荷（`Uint8Array` 附件/剪贴板/远程图）在 Tauri 2 `invoke` 往返未实测 | R4-1b/R4-2 | R1-9 遗留探针；`tauri::ipc::Response`/number[] 二选一待验证 |
| 5 | 关窗确认与 `hasNativeFiles`/beforeunload 腿切换；close 事件与保存序列/取消/失败 | R4-1c/R4-4 | 先写状态机/桥单测；真机验「不保存/取消/全部保存」 |
| 6 | 跨写区（`crates/host/**` Rust Host vs `apps/desktop/src/**` Frontend vs `scripts/**`/`.github/**` R4-3/5） | 全部 | 每批先定写区/协调；避免「半接」形态（如 `tauri-file-service.ts` 已发未注册 command） |
| 7 | 安装器差距（默认目录/卸载键/卸载器名/删除数据/旧名清理）与 R3-16 复现 | R4-3/R4-4 | 真机安装/升级/卸载格；`hooks.nsh` 未覆盖项已列；R3-16 先观察 |
| 8 | 打印/PDF 后端（WebView2 `PrintToPdf`/WKWebView `createPDF`）未探 | R4-4 | R1-4 探针先做（真机/runner），再做 `host_files_export_pdf` |
| 9 | mac 真机排期（键位/版式/文件关联/出包） | R4-4 | `platform` 注入先落（R4-1a）；mac 真机留正式版，验收单列 |
| 10 | 旧 1.12.2 升级路径/数据迁移兼容（`%APPDATA%\HEHYMD`、`md-studio` 旧目录、设置 v2→v3、卸载保留数据） | R4-1a/R4-4 | 迁移纯函数单测（Pod）；真机「先装 1.12.2 → 覆盖装 2.0」格 |
| 11 | 新增 command / 改契约越界（R4-2 若走 B/C 或 R4-3 加命令） | R4-2/R4-3 | 不新增（52 不变）；若确需 → ADR-0002 修订 + `crates/ipc` 计数测试 + ipc-contract 同步 + Lead/Architect 评审 |
| 12 | R4-6 误删仍被消费的整篇解析/导出（2b 误选/提前删） | R4-6 | 2a 保留腿；删前逐函数 import 证明无消费；`pnpm check` + e2e 全量 |

## 9. Pod 本地可做 vs 必须 CI / 真机

| 事项 | Pod 本地（只读/代码/单测/静态门） | 必须 CI runner | 必须真机（锋哥 Windows 主 / mac 次） |
|---|---|---|---|
| R4-1 Rust host 模块 + 单测（files/settings/journal/attachment/workspace/watch/…） | ✅ `cargo test --workspace -j 2`（Linux 快检；tauri 目标门控在 `apps/desktop/src-tauri/Cargo.toml`） | 真壳编译（`package-windows`/`package-macos` job） | `invoke` 真握手、对话框、关窗、剪贴板、拖放路径 |
| R4-1 TS 桥/服务 + 单测（`tauri-host-bridge`/`tauri-file-service`/`services`） | ✅ vitest 单 worker + `pnpm check` | `pnpm build:web` | 真壳加载 dist 后桥行为 |
| R4-1a init script 首帧注入 | 方案/代码/单测（jsdom 可验对象存在） | 真壳编译 | **首帧不闪/主题/键位（真机）** |
| R4-2 md-asset 协议 | Rust 单测（白名单/路径解析）；旧 TS oracle 差分 | 真壳编译 | **WebView2/WKWebView 真加载 `<img>`/导出 fetch（真机）** |
| R4-2 远程图 | guard 移植 + 本地 HTTP mock 单测 | 真壳编译 | 真网络/重定向/CORS/超时（真机） |
| R4-2 搜索 | Rust 引擎单测 + 旧 TS oracle 差分（Pod 可做，需先定 targets 归属） | 真壳编译 | 大工作区真搜索/取消/进度（真机） |
| R4-2 监听 | `notify` 后端单测（Pod 可做） | 真壳编译 | 外部改文件/OneDrive/自写忽略（真机） |
| R4-3 出包链 | 脚本/配置/静态门（`check-r38-installer`、四数脚本单测） | **makensis/WiX/mac 出包（runner）** | 安装/升级/卸载/文件关联/打印/PDF（真机） |
| R4-4 迁移/真机 | 迁移纯函数单测/清单文档 | — | **全部真机格**（1.12.2→2.0 覆盖安装、卸载保留数据、mac 真机） |
| R4-5 test-docs 门 | 纯函数门 + 单测 + `verify-package --test-docs`（Node，Pod 可做） | 出包后 zip 门（CI） | — |
| R4-5 四数 | 脚本单测（Pod） | 出包产物上算 bytes/SHA-256/条目数/HEAD（CI） | — |
| R4-6 | **全部可本地**（import 审计/死代码/文档/`pnpm check`） | e2e 全量回归（CI） | — |

## 10. 证据索引（本文件引用）

- 票面：`docs/tickets/R4-1..R4-6-*.md`；`docs/status/m3-exit.md` §六；`docs/status/m3-windows-issues.md`；`docs/tickets/R1-5-*.md`、`R1-7-*.md`（M1 残留 in-progress）；`R3-6` 票面「Tauri 腿真实缺口登记」；`R3-7` 票面「不判/延后」段。
- 契约：`docs/architecture/ipc-contract.md`（52 command/18 event、§5 同步、§6 导出/打印、§7 非 IPC 面、§9 TS 适配、§10 待验证）；`docs/architecture/crate-boundaries.md` §2；`docs/adr/0002-ipc-contract.md`；`docs/adr/0003-sync-helpers-boundary.md` D2/D3/D4/D6/D13；`docs/adr/0004-export-production-tier2.md`（A）。
- 新仓现状：`apps/desktop/src-tauri/src/lib.rs:311-321`（9 条注册）、`src-tauri/src/commands.rs`（900 行）、`src-tauri/README.md` §8/§11.2（R3-7 不判/延后表）、`apps/desktop/README.md` §9.3/§9.5（Tauri 降级矩阵/待接）、`apps/desktop/src/services/{tauri-host-bridge,tauri-file-service,index}.ts`、`crates/host/src/*.rs`（1,154 LOC）、`crates/host/README.md` §1（旧→新映射）、`crates/ipc/src/{commands,events}.rs`、`crates/md-core/src/search.rs`、`packages/markdown-core/src/search.ts:256`、`packages/host/src/search-engine.ts`、`apps/desktop/index.html:13`（CSP meta）、`apps/desktop/src-tauri/tauri.conf.json`、`installer/hooks.nsh`、`Info.plist`、`.github/workflows/ci.yml`（`package-windows`/`package-macos`/`docs-checks`）、`scripts/check-r38-installer.mjs`、`tests/manual/`（2.0.0-beta.1-r3-acceptance 等 + `README.md` + `fixtures-0.30.0/` + `0.21.0-checklist.md`）。
- 旧仓对应：`HEHY/src/apps/desktop/src/main/**`（87 文件；`asset-protocol.ts`/`remote-image.ts`/`search-bridge.ts`/`search-worker.ts`/`search-protocol.ts`/`watch-bridge.ts`/`watch-session.ts`/`attachments.ts`/`close-confirm.ts`/`app-data.ts`/`user-data-migration.ts`/`context-menu.ts`/`menu-invoke.ts`/`print.ts`/`print-pipeline.ts` 等）、`HEHY/src/packages/host/src/**`（27 文件 4,247 LOC）、`HEHY/src/scripts/**`（`lib/test-docs-gate.mjs`、`lib/dist-identity.mjs`、`verify-package.mjs`、`dist-win-nsis.mjs`、`dist-win-zip.mjs`、`dist-mac-dmg.mjs`、`win-install/HEHYMD-setup.nsi` 等）。
- 本轮只读：未改产品码/根配置/CI/发布物/R4-* 票面 Status；未跑真机/未改 `tests/e2e/**`。

---

> 备注（口径）：本文件是 QA-2 的只读 readiness 分析，供 Lead/Architect 排 M4 批次与裁定；R4-* 票面 Status 仍由 Lead 改。文中「待验证」项均未实测（Pod 无 WebView/makensis/真机）；凡引用旧仓行号均以 `HEHY/src` 只读副本为准。
