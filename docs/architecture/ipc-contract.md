# IPC 契约 · preload `window.host` → Tauri command/event（R0-2）

> **状态**：M0 产出（2026-12-21，Architect）。本文是新仓 IPC 的**契约单源**；Rust 常量已落 `crates/ipc/src/{commands,events}.rs`（R0-4，52 command + 18 event，与本表逐条一致）。
> **旧仓证据**：`HEHY/src/apps/desktop/src/preload/index.ts`（453 行，`window.host` 桥）、`apps/desktop/src/shared/api.ts`（629 行，`HostApi` 契约总表）、`packages/host/src/contracts.ts`（399 行，`FileService`/`RendererHost`）、`main/index.ts` `registerIpcHandlers`。
> **关联**：[ADR-0002](../adr/0002-ipc-contract.md)、[crate-boundaries](crate-boundaries.md)、旧仓 ADR-0006/0014/0025。

## 1. 命名规则（冻结）

1. **command**：`host_<group>_<action>`，全小写 snake_case；与旧 `host:<group>:<action>` 逐条映射。group 沿用旧 preload 分组名（`files`/`workspace`/`assets`/`remote_image`/`outline`/`watch`/`settings`/`journal`/`menu`/`search`/`attachment`/`shell`/`diag`/`startup`/`close`/`appmenu`/`window`/`app`/`clipboard`）；例外：`host_describe`、`host_open_external`（旧顶层通道）；contextMenu 组用 `menu` 组名。
2. **event**：`host://<group>/<kebab>`；与旧 `host:<group>:<kebab>` 逐条映射，group 取旧通道中段（`host:view:*` → `host://view/*`、`host:search:open-requested` → `host://search/open-requested`）。
3. **单向 send（旧 12 条）**：一律落成**无返回值 command**（异步、调用方不等回执），不另造 event。
4. **同步 sendSync（旧 2 条）**：只保留 command 名，**M0 不写同步实现**；方案见 §5（M1 探针 R1-9 待验证）。
5. **计数**：52 command（含 12 条单向、2 条旧 sendSync）+ 18 event = 70 个旧通道；`crates/ipc` 测试断言 `COMMANDS.len()==52`、`EVENTS.len()==18`、`ONE_WAY.len()==12`。
6. **Tauri 侧**：`#[tauri::command]` handler 落 `feiye-app`（M1 起）；`fye-ipc` 保持纯 serde 契约、**不依赖 tauri**（`crates/ipc/Cargo.toml` 仅 serde/serde_json）。
7. **事件 payload**：与旧 preload 透传同形；void 事件在 Tauri `emit` 时 payload 可为 `null`（待 M1 实测，见 §11）。
8. **新增 command 的边界（2026-12-22）**：**R3-2 只用既有 `host_outline_build`（#21），不新增 command**；**R3-11 不新增 command**（`host_export_render`/`host_md_parse` 未获准；export 生产切换待 Tier 2，见 ADR-0004 draft）；任何新 command 必须走 ADR-0002 修订：52→N、`crates/ipc` 新常量 + 计数测试、本表全表与 `docs/adr/README.md` 同步，且经 Lead/Architect 评审。

## 2. command 全表（52 条）

> 「方式」列：`invoke` = 旧双向 `ipcRenderer.invoke`；`one-way` = 旧 `ipcRenderer.send`（Tauri 无返回值 command）；`sync*` = 旧 `ipcRenderer.sendSync`（M1 待验证）。
> 入参/出参类型见 §4；handler 归属见 crate-boundaries §2。

| # | 旧通道 | 新 command | 入参 | 出参 | 方式 | 备注 |
|---|---|---|---|---|---|---|
| 1 | `host:describe` | `host_describe` | — | `HostInfo` | invoke | `{name, version, platform}`；`main/index.ts:460` |
| 2 | `host:open-external` | `host_open_external` | `url: string` | void | invoke | 白名单 http/https/mailto（ADR-0011） |
| 3 | `host:files:open` | `host_files_open` | `defaultDir?: string` | `HostFileContent \| null` | invoke | 取消→null |
| 4 | `host:files:save` | `host_files_save` | `HostFileSaveInput` | `HostSaveOutcome` | invoke | 三态 saved/conflict/canceled |
| 5 | `host:files:save-html` | `host_files_save_html` | `HostHtmlSaveInput` | `HostFileRef \| null` | invoke | 渲染层已产 HTML；只问路径+写盘 |
| 6 | `host:files:export-pdf` | `host_files_export_pdf` | `HostPdfSaveInput` | `HostFileRef \| null` | invoke | 打印/PDF 后端待 R1-4 验证（§6） |
| 7 | `host:files:read` | `host_files_read` | `path: string` | `HostFileContent` | invoke | 重开重读（mtime 基线） |
| 8 | `host:files:initial` | `host_files_initial` | — | `HostFileContent \| null` | invoke | 启动参数/`open-file` 文件，消费一次 |
| 9 | `host:files:set-dirty` | `host_files_set_dirty` | `count: number` | — | one-way | 关窗确认计数（M1-25） |
| 10 | `host:workspace:choose` | `host_workspace_choose` | `defaultDir?: string` | `string \| null` | invoke | 成功即登记写根 |
| 11 | `host:workspace:scan` | `host_workspace_scan` | `root: string` | `WorkspaceScan` | invoke | 只元数据，不读内容（OneDrive 占位） |
| 12 | `host:workspace:read` | `host_workspace_read` | `path: string` | `HostFileContent` | invoke | 点开标签时才调 |
| 13 | `host:workspace:root` | `host_workspace_set_root` | `root: string \| null` | — | one-way | 写通道根登记（M1-189） |
| 14 | `host:workspace:create-file` | `host_workspace_create_file` | `WorkspaceCreateInput` | `WorkspaceMutationResult` | invoke | 冲突不覆盖 |
| 15 | `host:workspace:create-folder` | `host_workspace_create_folder` | `WorkspaceCreateInput` | `WorkspaceMutationResult` | invoke | 同上 |
| 16 | `host:workspace:rename` | `host_workspace_rename` | `path: string, name: string` | `WorkspaceMutationResult` | invoke | 只改名不移动 |
| 17 | `host:workspace:trash` | `host_workspace_trash` | `path: string` | `WorkspaceMutationResult` | invoke | 回收站；失败回 `trash-failed` |
| 18 | `host:workspace:delete-hard` | `host_workspace_delete_hard` | `path: string` | `WorkspaceMutationResult` | invoke | 唯一不可恢复口，二次确认后（ADR-0025） |
| 19 | `host:assets:sync` | `host_assets_sync` | `docPaths: string[]` | — | one-way | 整体替换 `md-asset://` 白名单 |
| 20 | `host:remote-image:fetch` | `host_remote_image_fetch` | `url: string` | `RemoteImageResult` | invoke | 失败 `ok:false` 不 reject（ADR-0014） |
| 21 | `host:outline:build` | `host_outline_build` | `{tabId, text}` | `OutlineData` | invoke | 替代 outline worker；**R3-2 已接（`0a244aa`）**：handler 落 `apps/desktop/src-tauri/src/**`（`generate_handler!` 7→8，`REGISTERED_COMMANDS` 7→8）；语义照旧 `packages/host/src/outline.ts:76-85`（`document-empty`/`no-headings`/`ready`；`loading` 只由渲染层产出；`flat` DFS 前序；`from`/`to` UTF-16）；`outline_data` 有 oracle 34 例对拍（`src-tauri/src/commands.rs`）；前端桥 `outline.build` 已接（Tauri 腿），browser/e2e 腿仍 worker + TS `buildOutlineData` |
| 22 | `host:watch:sync` | `host_watch_sync` | `HostWatchTargets` | — | one-way | 整体替换监听面 |
| 23 | `host:settings:snapshot` | `host_settings_snapshot` | — | `string \| null` | sync* | 首帧同步快照；M1 待验证（§5） |
| 24 | `host:settings:read` | `host_settings_read` | — | `{raw: string \| null, problem: SettingsProblem}` | invoke | 启动诊断 |
| 25 | `host:settings:write` | `host_settings_write` | `raw: string` | `string` | invoke | 返回宿主归一后的原文 |
| 26 | `host:settings:flush` | `host_settings_flush` | `raw: string` | — | one-way | pagehide 退出 flush |
| 27 | `host:journal:read` | `host_journal_read` | — | `JournalEntry[]` | invoke | |
| 28 | `host:journal:write` | `host_journal_write` | `JournalEntry[]` | void | invoke | |
| 29 | `host:journal:clear` | `host_journal_clear` | — | void | invoke | |
| 30 | `host:journal:flush` | `host_journal_flush` | `JournalEntry[]` | — | one-way | pagehide 退出 flush |
| 31 | `host:menu:popup` | `host_menu_popup` | `HostMenuSpec[]` | `string \| null` | invoke | 返回被点项 id；Esc/失焦→null |
| 32 | `host:menu:copy-text` | `host_menu_copy_text` | `text: string` | void | invoke | |
| 33 | `host:menu:open-path` | `host_menu_open_path` | `path: string` | void | invoke | |
| 34 | `host:menu:show-item-in-folder` | `host_menu_show_item_in_folder` | `path: string` | void | invoke | |
| 35 | `host:menu:copy-image` | `host_menu_copy_image` | `path: string` | void | invoke | 本地图片写入剪贴板 |
| 36 | `host:menu:write-clipboard-html` | `host_menu_write_clipboard_html` | `html: string, text: string` | void | invoke | 双 flavor（待验证，§11） |
| 37 | `host:search:start` | `host_search_start` | `HostSearchStartInput` | void | invoke | 事件走 `host://search/batch` |
| 38 | `host:search:cancel` | `host_search_cancel` | `generation: number` | — | one-way | 幂等 |
| 39 | `host:attachment:save` | `host_attachment_save` | `AttachmentWriteInput` | `AttachmentWriteResult` | invoke | 失败走 `failed` 不 reject |
| 40 | `host:attachment:import` | `host_attachment_import` | `AttachmentImportInput` | `AttachmentWriteResult` | invoke | 拖入盘上文件复制 |
| 41 | `host:attachment:read-clipboard-image` | `host_attachment_read_clipboard_image` | — | `ClipboardImage \| null` | invoke | |
| 42 | `host:shell:titlebar` | `host_shell_report_titlebar` | `{color, symbolColor}` | — | one-way | 非法值回落并应用（M1-106） |
| 43 | `host:diag:report` | `host_diag_report` | `HostDiagEntry` | — | one-way | 坏条目丢弃并记坏行 |
| 44 | `host:keyprobe:report` | `host_diag_report_main` | `HostDiagEntry` | — | one-way | 写 main.log（#W527）；旧通道名与组名不同，按语义归 `diag` |
| 45 | `host:diag:open-logs` | `host_diag_open_logs` | — | `boolean` | invoke | |
| 46 | `host:diag:logs-path` | `host_diag_logs_path` | — | `string` | invoke | |
| 47 | `host:startup:mark` | `host_startup_mark` | `{mark, doc?}` | — | one-way | 三个时刻，main 取时间 |
| 48 | `host:close:answer` | `host_close_answer` | `HostCloseAnswer` | — | one-way | `cancel`/`discard`/`save-all` |
| 49 | `host:appmenu:invoke` | `host_appmenu_invoke` | `HostAppMenuInvokeRequest` | `HostAppMenuInvokeResult` | invoke | `{ok:true}` 或 `{ok:false, reason}` |
| 50 | `host:window:is-fullscreen` | `host_window_is_fullscreen` | — | `boolean` | invoke | |
| 51 | `host:app:version` | `host_app_version` | — | `string` | invoke | 关于弹窗版本唯一来源 |
| 52 | `host:clipboard:read-text` | `host_clipboard_read_text` | — | `string` | sync* | 右键「粘贴为纯文本」同步读；M1 待验证（§5） |

**单向 12 条**：`host_files_set_dirty`、`host_workspace_set_root`、`host_assets_sync`、`host_watch_sync`、`host_settings_flush`、`host_journal_flush`、`host_search_cancel`、`host_shell_report_titlebar`、`host_diag_report`、`host_diag_report_main`、`host_startup_mark`、`host_close_answer`。

## 3. event 全表（18 条）

> 顺序与 `crates/ipc/src/events.rs` 的 `EVENTS` 注册顺序一致（R0-4）。

| # | 旧通道 | 新 event | payload | 备注 |
|---|---|---|---|---|
| 1 | `host:files:open-requested` | `host://files/open-requested` | `HostFileContent` | 第二实例/启动参数/`open-file` 推文件 |
| 2 | `host:files:open-dialog-requested` | `host://files/open-dialog-requested` | void | 菜单「打开…」意图 |
| 3 | `host:files:save-requested` | `host://files/save-requested` | void | 菜单「保存」 |
| 4 | `host:files:save-as-requested` | `host://files/save-as-requested` | void | 菜单「另存为…」 |
| 5 | `host:files:export-requested` | `host://files/export-requested` | void | 菜单「导出 HTML…」 |
| 6 | `host:files:export-pdf-requested` | `host://files/export-pdf-requested` | void | 菜单「导出 PDF…」 |
| 7 | `host:files:close-discarded` | `host://files/close-discarded` | void | 关窗「不保存」握手（M1-25） |
| 8 | `host:search:open-requested` | `host://search/open-requested` | void | 菜单「搜索工作区…」 |
| 9 | `host:search:batch` | `host://search/batch` | `SearchEvent`（含 generation） | 渲染层按 generation 过滤旧轮 |
| 10 | `host:view:focus-mode-requested` | `host://view/focus-mode-requested` | void | 菜单「专注模式」 |
| 11 | `host:view:typewriter-mode-requested` | `host://view/typewriter-mode-requested` | void | 菜单「打字机模式」 |
| 12 | `host:watch:external-change` | `host://watch/external-change` | `HostWatchEvent` | 自写已过滤 |
| 13 | `host:watch:degraded` | `host://watch/degraded` | `string`（中文原因） | 监听降级 |
| 14 | `host:settings:changed` | `host://settings/changed` | `string`（原文） | 多窗口同步 |
| 15 | `host:close:prompt` | `host://close/prompt` | `{unsaved: number}` | 关窗自绘弹窗 |
| 16 | `host:appmenu:requested` | `host://appmenu/requested` | `HostAppMenuInvokeRequest` | 原生菜单/顶栏下拉同一通道 |
| 17 | `host:appmenu:recent-missing` | `host://appmenu/recent-missing` | `{path: string}` | 渲染层只解 path |
| 18 | `host:window:fullscreen-changed` | `host://window/fullscreen-changed` | `{fullscreen: boolean}` | 顶栏下拉勾选态镜像 |

> 事件订阅返回取消函数（旧 preload `subscribe`）：Tauri 侧 `listen(event, handler)` 返回 `UnlistenFn`，封装为同样「订阅即返回取消函数」的桥（M1）。**同一 event 可被多监听器订阅**（旧行为：`ipcRenderer.on` 多次）；Tauri `listen` 每次注册独立监听，语义待 M1 验证。

## 4. 类型对齐（TS 单源 → Rust 镜像）

**单源**：`apps/desktop/src/shared/api.ts`（629 行）+ `packages/host/src/contracts.ts`（399 行）+ 少量分散定义（`shared/diag.ts`、`shared/shell.ts`、`shared/app-menu.ts`、`packages/host/src/{outline,settings,journal}.ts`）。Rust `fye-ipc` 的结构体为**同形镜像**；M0 不引入代码生成，M1 可评估 `ts-rs`/`specta` 一类工具（**待验证**，不进 M0）。

**序列化约定**（Rust 侧）：

- 字段名 camelCase：结构体用 `#[serde(rename_all = "camelCase")]`；带字段的判别联合用 `#[serde(tag = "kind", rename_all = "kebab-case", rename_all_fields = "camelCase")]`（与 `crates/ipc/src/types.rs` 一致）。可选字段 `Option<T>` 用 `skip_serializing_if = "Option::is_none"`（对应 TS `?`），反序列化缺省 `None`。
- 判别联合：internally-tagged，`kind` 值与旧 TS 逐字一致（`invalid-name`/`outside-root`/`not-found`/`trash-failed` 等）；无载荷态是单元变体（只出 `{"kind": ...}`）。
- 旧 `HostSaveOutcome` 的 `saved` 载荷是 `file`：`{kind:'saved', file: HostFileRef}`，Rust 侧保持同形（`file` 字段），**不要**改成 `HostFileRef` 平铺。
- `Uint8Array` 载荷（`AttachmentWriteInput.bytes`、`ClipboardImage.bytes`、`RemoteImageResult.bytes`）：TS 侧 `Uint8Array<ArrayBuffer>`；Tauri 2 的 `invoke` 参数/返回值对二进制数组的序列化方式（JSON 数字数组 vs `tauri::ipc::Response`/ArrayBuffer）**待 M1 探针实测**；M0 契约只钉语义形状，不钉线格式。
- `mtimeMs`：旧 TS 为 number（Node `stat` 浮点毫秒）；Rust 用 `f64`（`crates/ipc/src/types.rs` 已按此落）。

**关键 DTO 清单**（字段集，旧仓出处）：

| DTO | 字段 | 出处 |
|---|---|---|
| `HostInfo` | `name, version, platform` | `shared/api.ts:23` |
| `HostFileRef` | `name, path, mtimeMs?` | `shared/api.ts:30` |
| `HostFileContent` | `name, path, mtimeMs?, text` | `shared/api.ts:41` |
| `HostFileSaveInput` | `path?, suggestedName, text, expectedMtimeMs?` | `shared/api.ts:45` |
| `HostSaveOutcome` | `{kind:'saved', file}` / `{kind:'conflict', diskMtimeMs}` / `{kind:'canceled'}` | `shared/api.ts:61` |
| `HostHtmlSaveInput` | `suggestedName, html` | `shared/api.ts:72` |
| `HostPdfSaveInput` | `suggestedName, html, headerFooter?, mode?: 'light'\|'dark'` | `shared/api.ts:84` |
| `WorkspaceScan` | `root, entries: WorkspaceEntry[], truncated` | `contracts.ts:244` |
| `WorkspaceEntry` | `name, path, kind:'file'\|'directory', children?` | `contracts.ts:235` |
| `WorkspaceCreateInput` | `dir, name, unique?` | `contracts.ts:275` |
| `WorkspaceMutationResult` | `ok{path}` / `conflict` / `invalid-name{reason}` / `outside-root` / `not-found` / `trash-failed{reason}` / `failed{reason}` | `contracts.ts:259` |
| `AttachmentWriteInput` | `docPath, bytes, mime, extension?, fileName?, nowMs?` | `contracts.ts:125` |
| `AttachmentImportInput` | `docPath, sourcePath, kind?:'image'\|'attachment', nowMs?` | `contracts.ts:183` |
| `AttachmentWriteResult` | `written{path,src,byteLength}` / `unsaved` / `failed{reason}` | `contracts.ts:154` |
| `ClipboardImage` | `bytes, mime` | `contracts.ts:171` |
| `SettingsProblem` | `'ok'\|'empty'\|'corrupt'\|'unsupported-version'\|'migrated'\|'partial'` | `host/settings.ts:334` |
| `JournalEntry` | `id, name, pathHint?, text, savedText, updatedAt` | `host/journal.ts:16` |
| `OutlineData` | `tabId, roots: OutlineEntry[], flat: OutlineEntry[], empty` | `host/outline.ts:43` |
| `OutlineEntry` | `key, id, level, text, from, to, depth, children` | `host/outline.ts:27` |
| `SearchEvent` | `batch{matches}` / `progress{scanned,total}` / `invalid-query{reason}` / `cancelled{scanned}` / `done{matchCount,fileCount,truncated}` + `generation?` | `contracts.ts:314` |
| `SearchMatch` | `path, line, from, to, preview, previewFrom, previewTo` | `contracts.ts:304` |
| `HostSearchStartInput` | `generation, query, caseSensitive?, word?, regex?, root` | `shared/api.ts:436` |
| `HostWatchEvent` | `path, kind:'change'\|'rename'\|'unknown'` | `shared/api.ts:476` |
| `HostWatchTargets` | `root: string\|null, files: string[]` | `shared/api.ts:483` |
| `HostMenuSpec` | `HostMenuItem{kind:'item',id,label,shortcut?,disabled?}` / `HostMenuSeparator{kind:'separator'}` / `HostMenuSubmenu{kind:'submenu',id,label,items}` | `contracts.ts:338-361` |
| `HostClosePromptEvent` | `unsaved: number` | `shared/api.ts:283` |
| `HostCloseAnswer` | `'cancel'\|'discard'\|'save-all'` | `shared/api.ts:293` |
| `HostAppMenuInvokeRequest` | `id, path?` | `shared/api.ts:336` |
| `HostAppMenuInvokeResult` | `{ok:true}` / `{ok:false, reason}` | `shared/api.ts:343` |
| `RemoteImageResult` | `ok, status, mime?, bytes?, reason?` | `shared/api.ts:547` |
| `HostDiagEntry` | `level, event, message?, stack?, extra?` | `shared/diag.ts:13` |

## 5. 同步 IPC 与启动握手（**待验证，M0 不写实现**）

旧仓两条 `sendSync` 与两条同步启动读，**Tauri 2 的 `invoke` 是异步的**，不能照搬：

| 旧行为 | 旧实现证据 | 影响 | 候选方案（M1 探针 R1-9 定案） |
|---|---|---|---|
| `settings.snapshot()` 同步返回原文 | `preload/index.ts:202-210`；`renderer/src/main.tsx:71` 首帧前读 `style`、`settings-runtime.ts:54` | 首帧按用户 `style`/主题/宽度渲染，异步取会闪默认布局 | A：Rust 在 WebView 创建时用**初始化脚本**注入只读首帧对象（`initialization_script`，Tauri 2 有该方法，**本 Pod 未实测**）；B：启动前先 `invoke` 一次再挂载 React（多一次异步往返，首帧时序待测）；C：保留 `index.html` 内联脚本读 `window.__FEIYE_BOOT__`（与 CSP 的 `script-src 'self'` 冲突，需评估） |
| `clipboard.readTextSync()` 同步读剪贴板 | `preload/index.ts:416-425`；`MarkdownEditor.tsx:599` 的 `setPlainTextClipboardReader`（Core 同步 reader seam）；`api.ts:356-374` | 右键「粘贴为纯文本」在同步回调里取文本（250ms 兜底） | A：把 reader seam 改异步（需 Core/editor-core 配合，跨写区）；B：初始化脚本注入的桥在渲染侧维护一份「最近剪贴板文本」缓存，由 `paste`/`copy` 事件更新（**待验证**能否覆盖菜单路径）；C：M1 实测 Tauri 是否有同步通道（**不预设**） |
| `host.platform` 同步读（preload `process.platform`） | `preload/index.ts:431`；`main.tsx:46` 设键位 seam / `line-endings` | 首帧前定键位表与默认换行（CRLF/LF） | 启动时由 Rust 注入 `platform`（同 `settings` 初始化脚本）；**不允许**读 `navigator.platform` 二次判断（旧 m1-296 口径） |
| `shell.mica` 同步读（preload `process.argv` 的 `MICA_ARGV_FLAG`） | `preload/index.ts:306-314`；`main.tsx:107` 首渲染前置 `data-mica` | Mica 一次性握手，晚一帧会闪底色 | 启动时注入布尔值（初始化脚本）；或经 `additionalBrowserArgs` 一类窗口参数下发（**待验证**） |

> **M0 边界**：`host_settings_snapshot` / `host_clipboard_read_text` 只保留名字与类型，**不落同步实现**；M1 探针 R1-9 出结论后回填本节并改 `docs/adr/0002`。

## 6. 导出与打印路径（保持旧分工）

- 旧路径：渲染层动态 `import('@md-studio/export')` 生成 HTML → `host:files:save-html`（只弹保存框 + 原子写）或 `host:files:export-pdf`（打印版 HTML → 隐窗 `printToPDF` → 保存框 → 写盘）。证据：`services/export-html.ts`、`main/print.ts`、`api.ts:72-91`、ADR-0003 修订。
- 新路径：**不变**；`host_files_save_html` / `host_files_export_pdf` 的入参仍是整份 `html`（`HostHtmlSaveInput`/`HostPdfSaveInput`），Rust 只做「问路径 + 写字节 + 打印」。**渲染层不手拼 HTML**（旧票面纪律）。
- PDF 后端：WebView2 `PrintToPdf` / WKWebView `createPDF` 的选项面、分页/页眉页脚/字体/宽表**待 R1-4 探针**；失败兜底保留「渲染层生成打印 HTML」路径（arch-research §6）。`fye-export` 不参与第一阶段生产路径（见 crate-boundaries §5.7）。
- 零脚本/CSP：导出物模板与 `default-src 'none'` 等约束一字不改（ADR-0004）；改模板走 ADR-0004 修订 + ADR-0011 §4。

## 7. 非 IPC 面（不走 command/event）

| 旧 preload 面 | 旧实现 | 新方案 | 状态 |
|---|---|---|---|
| `attachment.pathForFile(file)` | `webUtils.getPathForFile(file)`（Electron 45 起 `File.path` 废） | Tauri 2 拖放事件提供路径数组（`onDragDropEvent` 一类，**待验证**）；渲染层从事件取路径，不再调 `pathForFile` | M1 探针 |
| `shell.mica` | `process.argv` 含 `MICA_ARGV_FLAG` | Rust 启动注入布尔（初始化脚本）或启动参数 | M1 探针 |
| `host.platform` | `process.platform` 原值 | Rust 注入（同上） | M1 探针 |
| `window.__mdstudioTest` 测试桥 | 渲染层测试桥（`App.action-trace.test.tsx:33` 等） | 保留（e2e 浏览器腿）；Tauri 集成腿的测试桥待 M1 | M1 |

## 8. 错误与失败语义（照旧）

- **不 reject 的失败**：`host_remote_image_fetch` 失败返回 `{ok:false, reason}`；`host_attachment_save/import` 返回 `failed{reason}`/`unsaved`；`host_workspace_*` 返回七态判别联合；`host_files_save` 返回 `conflict`（不是异常也不是取消）。Rust handler 必须返回这些 DTO，**不得**把它们改成 `Err`/reject。
- **允许 reject 的**：`host_files_read` 等 IO 读失败（旧 preload 直接 `invoke`，异常经 promise reject 到渲染层）；Tauri 侧 `Result<T, String>` 的 `Err` 会 reject，错误文案/形状需在 M1 对齐（旧 `errors.ts`）。
- **单向 command**：无返回值，调用方不等回执；坏载荷由宿主净化（如 `set-dirty` 坏值按「有脏」当 1，旧 `close-confirm.ts` `sanitizeDirtyCount`），**不得**改成静默放行。
- **入参防御**：旧 main 侧对跨进程载荷做白名单/类型净化（如 `host:files:open` 只认字符串、`host:shell:titlebar` 非法色值回落）；Rust handler 保留同语义（serde 反序列化 + 显式校验），不得因「TS 类型保证了」省略。

## 9. TS 侧适配（`window.host` → Tauri 桥）

- **M1 临时 TS 基线**（R1-9）：M1 期间 `packages/host` 等三包作为临时 TS 基线保留（Frontend/Editor-UI 维护；R2/M4 替换后删除，见 ADR README §3.6 / crate-boundaries §5.9），`shared/api.ts` 契约单源不变。
- **保留 `window.host` 对象形状**：`apps/desktop/src` 的 `readHostBridge()` 仍读 `window.host`；由新的桥模块（建议 `services/tauri-host-bridge.ts`）在启动时 `contextBridge` 等价物——WebView 内直接 `invoke`/`listen`——装配出同形对象。旧 `preload/index.ts` 的 453 行**不复制**，按本表重写。
- **`FileService` / `RendererHost`（ADR-0006）**：接口保留；新增 `tauri-file-service.ts` 与 `tauri-renderer-host.ts` 实现，组合根 `services/index.ts` 按运行时注入（`runtime: 'tauri'`）；`browser-file-service.ts` 保留供 e2e 浏览器腿（ADR-0006 定位更新）。
- **映射**：`FileService.openFile → host_files_open`；`saveFile → host_files_save`；`saveFileAs → host_files_save`（无 `path`）；`readText → host_files_read`；`saveAttachment → host_attachment_save`；`importAttachment → host_attachment_import`；`watchDocs → host_watch_sync`；`onWatchEvent/onWatchDegraded → host://watch/*`；`search → host_search_start/cancel + host://search/batch`。
- **`RendererHost`**：`openExternal → host_open_external`；`toAssetUrl` 纯 TS 拼 `md-asset://` URL（白名单校验在 Rust）；`popupMenu/copyText/openPath/showItemInFolder/copyImageToClipboard/writeClipboardHtml → host_menu_*`；`readClipboardImage → host_attachment_read_clipboard_image`；`onBeforeClose` → `host://close/prompt` + `host_close_answer`。
- **`platform`**：桥模块首帧前从启动对象读，设 `setKeymapPlatform` / `setPlatformDefaultEol`（旧 `main.tsx:46-56` 口径不变）。

## 10. 待验证清单（M1 探针 R1-9 为主）

| 项 | 为什么 | 验证方式 |
|---|---|---|
| 同步 IPC 两条的替代（§5） | `invoke` 异步，首帧/同步粘贴会闪/失效 | R1-9 最小探针；结论回填 §5 与 ADR-0002 |
| 启动注入（platform/mica/settings 首帧值） | 首帧前必须拿到，不能等 invoke | 初始化脚本/启动参数实测 |
| 二进制载荷（`Uint8Array` 往返） | 附件/剪贴板图片/远程图 bytes | 实测 `invoke` 序列化与性能 |
| 事件 `void` payload | `emit` 无载荷时的 JS 侧收到什么 | 实测 `listen` 回调参数 |
| 多监听器与取消 | 旧 `subscribe` 多次注册、取消函数语义 | 实测 `listen`/`UnlistenFn` |
| 拖放路径 | `webUtils.getPathForFile` 的替代 | `onDragDropEvent` 实测（文件/非文件/多文件） |
| 剪贴板 HTML 写入 | `writeClipboardHtml`（text/html + text/plain） | `tauri-plugin-clipboard-manager` 能力实测 |
| 单实例 argv 转发 | `second-instance` → `host://files/open-requested` | `tauri-plugin-single-instance` 实测 |
| mac `open-file` 时序 | 冷启动/已有实例两态（旧 ADR-0027 §9 仍待回填） | R1-5 探针 |
| 菜单 role/accelerator/隐藏菜单栏 | 旧 `menu-template.ts`/`menu-electron.ts` 行为 | R1-3 探针 |
| 打印/PDF 后端 | WebView2/WKWebView 分页/字体/页眉页脚 | R1-4 探针 |
| CSP 载体 | `tauri.conf.json` `app.security.csp` 现为 `null`（R0-4 骨架）；旧 meta 策略须落到 Tauri 载体 | R1-9/R1-3 实测；语义集合见 §5 与旧 ADR-0011 §2 |
| 对话框默认目录/过滤器 | `open(defaultDir)`、保存 HTML 过滤器等 | `tauri-plugin-dialog` 实测 |
| 权限/capabilities | Tauri 2 capabilities 最小授权；旧 preload 无此概念 | R1-9 实测并落 `capabilities/*.json` |

## 11. 证据索引

- 旧 preload：`HEHY/src/apps/desktop/src/preload/index.ts`（`files` 69-125、`workspace` 127-156、`assets` 158-162、`remoteImage` 168-171、`outline` 177-180、`watch` 186-196、`settings` 202-224、`journal` 226-240、`contextMenu` 242-260、`search` 266-276、`attachment` 286-304、`shell` 316-321、`diag` 327-338、`startup` 344-348、`close` 364-372、`appMenu` 378-398、`appInfo` 404-406、`clipboard` 416-425、`api` 427-451）。
- 旧 main handler：`apps/desktop/src/main/index.ts` `registerIpcHandlers`（450-645 区段）、`app-data.ts`、`diagnostics.ts`、`context-menu.ts`、`menu-electron.ts`、`outline-ipc.ts`、`search-bridge.ts`、`watch-bridge.ts`。
- 新仓常量：`feiye-rs/crates/ipc/src/commands.rs`、`events.rs`（R0-4 落；与本表逐条一致）。
- 架构依据：`HEHY/analysis/arch-research.md` §1.3/§3.2/§3.4；`HEHY/rust-refactor/总体设计.md` §4.3/§4.5。
