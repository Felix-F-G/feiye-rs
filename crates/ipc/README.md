# fye-ipc — IPC 契约（R0-4）

> 对应旧仓：`HEHY/src/apps/desktop/src/preload/index.ts`（`window.host` 桥，453 行）与
> `HEHY/src/apps/desktop/src/shared/api.ts`（契约类型，629 行）、`HEHY/src/packages/host/src/contracts.ts`。
> 命名口径以 [`docs/architecture/ipc-contract.md`](../../docs/architecture/ipc-contract.md) 为准；本文是落码映射表。
> 本 crate **不依赖 tauri**：纯 serde 类型 + 常量，M1 由 `feiye-app` 用 `tauri::command` 包装。

## 0. 已注册 command（真壳 `feiye-app` `tauri_shell`；截至 R3-7 共 9 条）

`host_describe`、`host_files_open`、`host_files_read`、`host_files_save`、`host_files_save_html`（R3-7 导出 HTML 原生另存为，既有契约 #5）、`host_files_initial`、`host_files_set_dirty`、`host_outline_build`（R3-2 Rust 解析接线，既有契约 #21）、`host_settings_snapshot`。其余 43 条待 R3-11/R4 接线；详见 `apps/desktop/src-tauri/README.md` §5 与 `commands::REGISTERED_COMMANDS`。

## 1. 命名规则

| 项 | 规则 | 示例 |
|---|---|---|
| command | `host_<group>_<action>`，snake_case；旧 `host:<group>:<action>` 逐条映射 | `host:files:open` → `host_files_open` |
| event | `host://<group>/<kebab>`；旧 `host:<group>:<kebab>` 逐条映射（18 条） | `host:files:open-requested` → `host://files/open-requested` |
| 分组 | 沿用旧 preload 对象名；contextMenu 组例外用 `menu`，`view` 事件按旧通道中段 | `host:menu:popup` → `host_menu_popup` |
| 顶层 | `host:describe` → `host_describe`；`host:open-external` → `host_open_external` | — |
| 单向 send | 旧 12 条 `send` 落成**无返回值 command**（调用方不等回执），不另造 event | `host:files:set-dirty` → `host_files_set_dirty` |
| 参数 | Rust 请求结构体字段 = 旧通道的**形参名/入参字段名**（camelCase）；Tauri `invoke` 的 args 对象 = 顶层字段即这些字段名（旧 `invoke('host:files:open', defaultDir)` → `invoke('host_files_open', { defaultDir })`）；旧通道发数组/裸值的（`assets.sync`、`menu.popup`、`journal.write`、`close.answer` 等），Tauri 侧仍要 args 对象，由前端桥包装 | `host_files_open { defaultDir }`、`host_assets_sync { docPaths }` |
| 响应 | 旧 `Promise<T>` 的 `T` 即 Rust 响应类型；`| null` → `Option<T>` | `HostSaveOutcome` 三态见 §4 |
| 字节 | 旧 `Uint8Array` 在 Rust 侧暂落 `Vec<u8>`（JSON 数字数组）；大字节传输形态待 M1 探针 | `AttachmentWriteInput.bytes`、`RemoteImageResult.bytes` |

## 2. command 映射（52 条；`crates/ipc/src/commands.rs`）

| # | 旧 preload 通道 | 新 command | 旧通道形参/入参（Rust 结构体字段） | 响应 | 备注 |
|---:|---|---|---|---|---|
| 1 | `host:describe` | `host_describe` | — | `HostInfo` | 顶层 |
| 2 | `host:open-external` | `host_open_external` | `{ url }` | `()` | 顶层 |
| 3 | `host:files:open` | `host_files_open` | `{ defaultDir? }` | `Option<HostFileContent>` | — |
| 4 | `host:files:save` | `host_files_save` | `{ path?, suggestedName, text, expectedMtimeMs? }` | `HostSaveOutcome` | — |
| 5 | `host:files:save-html` | `host_files_save_html` | `{ suggestedName, html }` | `Option<HostFileRef>` | — |
| 6 | `host:files:export-pdf` | `host_files_export_pdf` | `{ suggestedName, html, headerFooter?, mode? }` | `Option<HostFileRef>` | 打印实现 M1 探针 R1-4 |
| 7 | `host:files:read` | `host_files_read` | `{ path }` | `HostFileContent` | — |
| 8 | `host:files:initial` | `host_files_initial` | — | `Option<HostFileContent>` | 只可消费一次 |
| 9 | `host:files:set-dirty` | `host_files_set_dirty` | `{ count }` | `()` | 单向（旧 send） |
| 10 | `host:workspace:choose` | `host_workspace_choose` | `{ defaultDir? }` | `Option<String>` | 成功时宿主内部登记写通道根 |
| 11 | `host:workspace:scan` | `host_workspace_scan` | `{ root }` | `WorkspaceScan` | 只返回元数据，不读内容 |
| 12 | `host:workspace:read` | `host_workspace_read` | `{ path }` | `HostFileContent` | — |
| 13 | `host:workspace:root` | `host_workspace_set_root` | `{ root }` | `()` | 单向（旧 send） |
| 14 | `host:workspace:create-file` | `host_workspace_create_file` | `{ dir, name, unique? }` | `WorkspaceMutationResult` | — |
| 15 | `host:workspace:create-folder` | `host_workspace_create_folder` | `{ dir, name, unique? }` | `WorkspaceMutationResult` | — |
| 16 | `host:workspace:rename` | `host_workspace_rename` | `{ path, name }` | `WorkspaceMutationResult` | — |
| 17 | `host:workspace:trash` | `host_workspace_trash` | `{ path }` | `WorkspaceMutationResult` | — |
| 18 | `host:workspace:delete-hard` | `host_workspace_delete_hard` | `{ path }` | `WorkspaceMutationResult` | 仅 trash 失败后二次确认 |
| 19 | `host:assets:sync` | `host_assets_sync` | `{ docPaths }` | `()` | 单向（旧 send 数组） |
| 20 | `host:remote-image:fetch` | `host_remote_image_fetch` | `{ url }` | `RemoteImageResult` | ADR-0014 |
| 21 | `host:outline:build` | `host_outline_build` | `{ tabId, text }` | `OutlineData` | — |
| 22 | `host:watch:sync` | `host_watch_sync` | `{ root, files }` | `()` | 单向（旧 send） |
| 23 | `host:settings:snapshot` | `host_settings_snapshot` | — | `Option<String>` | 旧 sendSync；**M1 探针 R1-9 待验证** |
| 24 | `host:settings:read` | `host_settings_read` | — | `SettingsReadResult` | — |
| 25 | `host:settings:write` | `host_settings_write` | `{ raw }` | `String` | 返回归一后的原文 |
| 26 | `host:settings:flush` | `host_settings_flush` | `{ raw }` | `()` | 单向（旧 send） |
| 27 | `host:journal:read` | `host_journal_read` | — | `Vec<JournalEntry>` | — |
| 28 | `host:journal:write` | `host_journal_write` | `{ entries }` | `()` | — |
| 29 | `host:journal:clear` | `host_journal_clear` | — | `()` | — |
| 30 | `host:journal:flush` | `host_journal_flush` | `{ entries }` | `()` | 单向（旧 send） |
| 31 | `host:menu:popup` | `host_menu_popup` | `{ items }` | `Option<String>` | — |
| 32 | `host:menu:copy-text` | `host_menu_copy_text` | `{ text }` | `()` | — |
| 33 | `host:menu:open-path` | `host_menu_open_path` | `{ path }` | `()` | — |
| 34 | `host:menu:show-item-in-folder` | `host_menu_show_item_in_folder` | `{ path }` | `()` | — |
| 35 | `host:menu:copy-image` | `host_menu_copy_image` | `{ path }` | `()` | — |
| 36 | `host:menu:write-clipboard-html` | `host_menu_write_clipboard_html` | `{ html, text }` | `()` | — |
| 37 | `host:search:start` | `host_search_start` | `{ generation, query, caseSensitive?, word?, regex?, root }` | `()` | 事件走 `host://search/batch` |
| 38 | `host:search:cancel` | `host_search_cancel` | `{ generation }` | `()` | 单向（旧 send） |
| 39 | `host:attachment:save` | `host_attachment_save` | `{ docPath, bytes, mime, extension?, fileName?, nowMs? }` | `AttachmentWriteResult` | — |
| 40 | `host:attachment:import` | `host_attachment_import` | `{ docPath, sourcePath, kind?, nowMs? }` | `AttachmentWriteResult` | — |
| 41 | `host:attachment:read-clipboard-image` | `host_attachment_read_clipboard_image` | — | `Option<ClipboardImage>` | — |
| 42 | `host:shell:titlebar` | `host_shell_report_titlebar` | `{ color, symbolColor }` | `()` | 单向（旧 send） |
| 43 | `host:diag:report` | `host_diag_report` | `HostDiagEntry` 字段 | `()` | 单向（旧 send） |
| 44 | `host:keyprobe:report` | `host_diag_report_main` | `HostDiagEntry` 字段 | `()` | 单向（旧 send，写 main.log） |
| 45 | `host:diag:open-logs` | `host_diag_open_logs` | — | `bool` | — |
| 46 | `host:diag:logs-path` | `host_diag_logs_path` | — | `String` | — |
| 47 | `host:startup:mark` | `host_startup_mark` | `{ mark, doc? }` | `()` | 单向（旧 send） |
| 48 | `host:close:answer` | `host_close_answer` | `{ choice }` | `()` | 单向（旧 send；未知值按取消） |
| 49 | `host:appmenu:invoke` | `host_appmenu_invoke` | `{ id, path? }` | `HostAppMenuInvokeResult` | — |
| 50 | `host:window:is-fullscreen` | `host_window_is_fullscreen` | — | `bool` | — |
| 51 | `host:app:version` | `host_app_version` | — | `String` | 版本号唯一来源 |
| 52 | `host:clipboard:read-text` | `host_clipboard_read_text` | — | `String` | 旧 sendSync；**M1 探针 R1-9 待验证** |

### 非 IPC 项（不设 command）

| 旧 preload 成员 | 为什么不是 IPC | 新落点 |
|---|---|---|
| `attachment.pathForFile(file)` | 旧实现是 preload 里 `webUtils.getPathForFile(file)`；Tauri 拖放走 `onDragDropEvent` 的路径数组 | M1 探针确认前不保留该方法名（`docs/architecture/ipc-contract.md`） |
| `shell.mica` | 启动握手值（`MICA_ARGV_FLAG`），不是 IPC | 候选：WebView 初始化脚本注入只读启动对象（M1 探针 R1-9） |
| `api.platform` | 旧 preload 同步读 `process.platform`，不是 IPC | 候选：初始化脚本注入启动对象（M1 探针 R1-9） |

## 3. event 映射（18 条；`crates/ipc/src/events.rs`）

| # | 旧通道 | 新 event | payload |
|---:|---|---|---|
| 1 | `host:files:open-requested` | `host://files/open-requested` | `HostFileContent` |
| 2 | `host:files:open-dialog-requested` | `host://files/open-dialog-requested` | void |
| 3 | `host:files:save-requested` | `host://files/save-requested` | void |
| 4 | `host:files:save-as-requested` | `host://files/save-as-requested` | void |
| 5 | `host:files:export-requested` | `host://files/export-requested` | void |
| 6 | `host:files:export-pdf-requested` | `host://files/export-pdf-requested` | void |
| 7 | `host:search:open-requested` | `host://search/open-requested` | void |
| 8 | `host:view:focus-mode-requested` | `host://view/focus-mode-requested` | void |
| 9 | `host:view:typewriter-mode-requested` | `host://view/typewriter-mode-requested` | void |
| 10 | `host:files:close-discarded` | `host://files/close-discarded` | void |
| 11 | `host:watch:external-change` | `host://watch/external-change` | `HostWatchEvent` |
| 12 | `host:watch:degraded` | `host://watch/degraded` | `string`（中文原因） |
| 13 | `host:settings:changed` | `host://settings/changed` | `string`（原文） |
| 14 | `host:search:batch` | `host://search/batch` | `SearchEvent`（含 generation） |
| 15 | `host:close:prompt` | `host://close/prompt` | `{ unsaved: number }` |
| 16 | `host:appmenu:requested` | `host://appmenu/requested` | `HostAppMenuInvokeRequest` |
| 17 | `host:appmenu:recent-missing` | `host://appmenu/recent-missing` | `{ path }`（渲染层只解 path） |
| 18 | `host:window:fullscreen-changed` | `host://window/fullscreen-changed` | `{ fullscreen: boolean }` |

## 4. 类型映射（`shared/api.ts` / `packages/host/src/contracts.ts` → `crates/ipc/src/*.rs`）

| 旧 TS 类型 | Rust 落点 | serde 口径 |
|---|---|---|
| `HostInfo` | `types::HostInfo` | camelCase |
| `HostFileRef` / `HostFileContent` | `types::{HostFileRef, HostFileContent}` | camelCase；`mtimeMs` 用 `f64`（JS number 同形） |
| `HostFileSaveInput` | `files::FilesSaveInput` | camelCase；`path`/`expectedMtimeMs` 缺省省略 |
| `HostSaveOutcome` | `types::HostSaveOutcome` | `tag = "kind"`，`saved` / `conflict` / `canceled` |
| `HostHtmlSaveInput` / `HostPdfSaveInput` | `files::{FilesSaveHtmlInput, FilesExportPdfInput}` | camelCase |
| `HostWorkspaceBridge` 入参/响应 | `workspace::*` | `WorkspaceMutationResult` 用 `tag = "kind"`，`invalid-name`/`outside-root`/`not-found`/`trash-failed` 保持连字符 |
| `WorkspaceScan` / `WorkspaceEntry` / `WorkspaceCreateInput` | `workspace::*` | camelCase；`children` 仅目录带 |
| `HostSearchStartInput` / `SearchEvent` / `SearchMatch` | `search::{SearchStartInput, SearchEvent, SearchMatch}` | `SearchEvent` 用 `tag = "type"`，`generation` 可选回显；`invalid-query`/`cancelled`/`done` |
| `OutlineData` / `OutlineEntry` / `OutlineEmptyState` | `outline::*` | camelCase；空态 kebab-case |
| `AttachmentWriteInput` / `AttachmentImportInput` / `AttachmentWriteResult` | `attachment::*` | `kind` = `written` / `unsaved` / `failed`；`byteLength` camelCase |
| `RemoteImageResult` | `types::RemoteImageResult` | camelCase；`bytes` 暂为 `Vec<u8>` |
| `HostDiagEntry` / `DiagLevel` | `diag::{HostDiagEntry, DiagLevel}` | camelCase；`extra` 标量值 |
| `HostMenuSpec`（item/separator/submenu） | `types::HostMenuSpec` | `tag = "kind"` 递归 |
| `HostAppMenuInvokeRequest` / `HostAppMenuInvokeResult` | `types::*` | `{ ok: true } \| { ok: false, reason }` |
| `HostWatchEvent` / `HostWatchTargets` | `types::{HostWatchEvent, HostWatchTargets}` | camelCase；`kind` = `change`/`rename`/`unknown` |
| `HostClosePromptEvent` / `HostCloseAnswer` | `types::{HostClosePromptEvent, HostCloseAnswer}` | `save-all` 保持连字符 |
| `JournalEntry` | `types::JournalEntry` | camelCase；`updatedAt` 用 `f64` |
| `SettingsProblem` | `types::SettingsProblem` | `unsupported-version` 等 kebab-case |
| `ClipboardImage` | `types::ClipboardImage` | `bytes` 暂为 `Vec<u8>` |

## 5. 已知差异 / 待验证（不伪造）

| 项 | 现状 | 何时定 |
|---|---|---|
| 同步 IPC 两条 | `settings.snapshot` / `clipboard.readTextSync` 在 Tauri 是异步 invoke；M0 只留 command 名，不写同步实现 | M1 探针 R1-9（候选：WebView 初始化脚本注入只读启动对象；剪贴板改异步 reader seam 或事件回填） |
| `Uint8Array` 传输 | 附件字节 / 远程图字节 / 剪贴板图片字节在 Rust 侧为 `Vec<u8>`；JSON 数字数组体积/性能未验证 | M1 探针（base64 / raw / `tauri::ipc::Response` 候选） |
| 正则语义 | `regex` crate 无 lookaround；旧 JS 正则的 lookbehind 等在本实现里是非法正则（`search` 模块注释已标） | M4 对齐旧 `compileMatcher` 时评估 |
| 前端 `invoke` 桥 | `window.host` 尚未替换；`apps/desktop/src/services/tauri-file-service.ts` 占位由 R0-5 落 | R1-9 |
| `fye-ipc` ↔ `shared/api.ts` 机检 | 字段集合对拍未落 | M1（R1-1 / R1-9） |

## 6. 本地验证（R0-4 实测，2026-12-21，dsh Pod）

环境：rustc/cargo 1.100.1（`source scripts/rust-env.sh`）。Pod 内 `index.crates.io` 抖动（SSL 502/超时），
门禁命令用 USTC sparse 镜像 + `--offline` 跑（`--config 'source.crates-io.replace-with="mirror"' --config
'source.mirror.registry="sparse+https://mirrors.ustc.edu.cn/crates.io-index/"'`）；`Cargo.lock` 的 source 仍是
canonical `registry+https://github.com/rust-lang/crates.io-index`。

| 命令 | EXIT | 读数 |
|---|---:|---|
| `cargo fmt --all -- --check` | 0 | 无 diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | 无 warning |
| `cargo test --workspace` | 0 | 155 passed / 0 failed（`fye-app` 2、`fye-export` 5、`fye-host` 23、`fye-ipc` 38、`fye-md-core` 87） |
| `cargo test -p fye-ipc` | 0 | 38 passed / 0 failed |
| `cargo metadata`（解析 tauri 2 依赖图） | 0（经 USTC 镜像） | 425 包；`tauri 2.11.6`、`tauri-build 2.6.3`、`wry 0.55.1`、`tao 0.35.3`；`Cargo.lock` 4350 insertions |

测试覆盖：command 52 / event 18 / 单向 12 的登记唯一性与前缀；各分组请求/响应类型的 serde 形状
（`kind`/`type` 判别、camelCase 字段、可选字段省略、`Vec<u8>` 字节、UTF-16 偏移在 `fye-host`）。
