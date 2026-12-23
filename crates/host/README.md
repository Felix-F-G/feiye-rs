# fye-host — 宿主能力（R0-4）

> 对应旧仓：`HEHY/src/packages/host/**`（27 文件 4,247 LOC，纯函数 + Node 入口）与
> `HEHY/src/apps/desktop/src/main/**` 里必须由宿主实现的部分（对话框/协议/打印/单实例等，M1/M4）。
> 目标：M0–M3 由 `fye-host` 聚合承接宿主能力；M4 按 `docs/architecture/crate-boundaries.md` 拆成
> `fs-host`/`settings`/`search`/`attach`/`asset-proto`/`remote-fetch`/`platform` 后本 crate 退为门面。
> 本 crate **不依赖 `fye-ipc` / `tauri` / `feiye-app`**：领域类型由 app 适配层映射为 IPC 契约类型。

## 1. 旧文件 → 新模块映射

| 旧 `packages/host/src/*` | 旧职责 | 新落点 | M0 状态 |
|---|---|---|---|
| `text-file.ts`、`app-data-file.ts` | 读文本（编码/BOM）、原子写（临时文件 + rename） | `src/files.rs`（`FileStore` trait + `LocalFiles`） | **已落最小实现**：UTF-8 读 + mtime、同目录临时文件 + `sync_all` + rename、mtime 冲突判定；编码/BOM/只读重试留 M4 |
| `eol.ts` | CRLF/LF 主导换行捕获与还原 | `src/files.rs` 注释 + 测试（CRLF 透传不归一） | 未迁（M4 对齐 `eol.ts` 规则：纯 LF/纯 CRLF 保持、混合未改原样、混合已改统一主导） |
| `windows-path.ts` | Windows 长路径/路径规范化 | `src/asset_url.rs`（消费面子集：`dir_name`/`is_windows_absolute_path`/`join_windows`/`to_file_key`/`base_name`/`to_long_path`） | **部分已落（R4-1b）**：附件策略 + asset URL/白名单 + R4-2 读文件所需子集；`windows-path.ts` 其余导出与完整写侧长路径留后续 |
| `settings.ts`、`settings-file.ts` | 设置 schema v3、校验/迁移/夹范围、`problem` 诊断、损坏保留 | `src/settings.rs`（`SettingsStore` trait + `JsonFileSettings`） | **R4-1a 已落完整语义**：v1/v2→v3（v2 仅字号 15→16）、逐字段归一/夹范围、`partial`、损坏保留、`migrated` 启动落盘、平台轴、旧 `md-studio` 目录只读复制迁移、`read_report`/`write_raw`/`migrate_if_needed`；`SettingsStore` 既有 API 兼容 |
| `journal.ts`、`journal-file.ts` | 崩溃恢复日志读写/清理 | `src/journal.rs`（`JournalEntry`/`JournalState` + `JsonFileJournal`） | **R4-1a 已落**：不抛解析/坏条丢/缺省兜底/旧键序/`upsert`/`remove`/`pending_recoveries`/原子写/clear |
| `recent-files.ts`、`tabs.ts` | 最近文件、标签工具 | 未建 | M4 |
| `search-engine.ts`、`search-node.ts` | 跨文件搜索（按行、命中/文件/字符上限、进度批次、取消、截窗）+ 读盘遍历 | `src/search.rs`（`scan_texts`/`scan_workspace`/`collect_search_files` + `SearchEvent` + 既有 `search_text`/`search_file`） | **R4-2b 已落完整语义（P1=A-2 保旧，行级原文）**：`SEARCH_MAX_HITS=1000`/`MAX_MATCH_FILES=200`/`MAX_FILE_CHARS=10M`/`MAX_PREVIEW_CHARS=500`/上下文 100/进度 500/批 50/二进制嗅探 8K；取消终态 `cancelled{scanned}`、generation 回显、截断、preview 截窗（绝对 from/to 不变）、NUL/超尺寸跳过、排序、CRLF；读盘层 `collect_search_files`（忽略目录/`.md`+`.markdown`/符号链接跳过/深度 12/不排序/stat size）；不消费 `collect_search_targets`、不加 `fye-md-core` 依赖。Rust regex 与 JS RegExp 已知差异见 `search.rs` 头注 + `src-tauri/README.md` §14 |
| `watch.ts` | 监听面（根一层 + 文件目录）、归一/去抖/自写忽略、降级 | `src/watch.rs`（`Watcher` trait + `PollingWatcher` + `SelfWriteGuard`/`EventDebouncer`/`collect_watch_dirs`/`WatchSession`） | **R4-2 已落**：`WatchSession::sync/poll/mark_self_write`（自写忽略 500ms + 临时产物恒吞 → 去抖 250ms → 到期冒泡；根/文件目录读不了 → 一次性降级原因；换面不补报；close 幂等）；`notify` 后端未接（不在 lock，轮询后端由 app 层定时线程驱动） |
| `serial-queue.ts` | 串行队列 | 未建 | M4 |
| `attachment-policy.ts` | 附件命名/目录/序号规则单源 | `src/attachment.rs`（规则纯函数 + `main/attachments.ts` 写盘：`write_attachment`/`import_attachment`，`AttachmentFs` 注入） | **R4-1b 已落**：目录 `assets/`、`image-YYYYMMDD-HHmmss-n.<ext>`（本地时间，`chrono`）存在性递增、原名附件 `-2` 递增、URL 段/链接转义、三态结果、原子落盘；剪贴板读图待平台腿 |
| `asset-roots.ts`、`asset-url.ts` | `md-asset://` 白名单/URL 解析 | `src/asset_roots.rs` + `src/asset_url.rs` | **R4-1b 已落**：白名单整体替换/大小写分隔符不敏感/前缀边界、`asset_base_url`/`asset_url_to_path`/`resolve_local_asset_url`/`asset_root_key`；协议注册/读文件归 R4-2 |
| `remote-image-guard.ts` | 远程图 URL 拒绝面 | `src/remote_image.rs`（`judge_remote_image_url`/`RemoteImageJudgement`/`RemoteImageRejectReason`；纯 URL 归一 + 拒绝面） | **R4-2a 已落**：协议/loopback/link-local（含 169.254.169.254）/private-range/端口；WHATWG IPv4 数字形态（0x/八进制/短形态）与 IPv6 压缩/IPv4-mapped 归一；逐跳调用；不引 URL/HTTP 依赖（自实现最小归一） |
| `workspace-scan.ts`、`workspace-mutation.ts`、`workspace-node.ts`、`workspace-limits.ts` | 目录树扫描（只元数据）、写通道七态、根限定 | `src/workspace_scan.rs`（`scan_workspace`/`ScanOptions`/`DirEntryInfo`）、`src/workspace_mutation.rs`（`validate_entry_name`/`has_entry_name`/`unique_entry_name`/`is_within_root`/`is_workspace_root`）、`src/workspace.rs`（`WorkspaceOps` 执行器 + `trash_item`）、`src/workspace_limits.rs`（5000/12） | **R4-1b2 已落**：扫描只 `readdir` 元数据（忽略目录/`.md`+`.markdown`/符号链接跳过/自然序/上限 5000+深度 12/子目录读不了保留空节点/根读不了报错）；写通道七态（`Ok/Conflict/InvalidName/OutsideRoot/NotFound/TrashFailed/Failed`）、非法名/保留设备名/唯一命名/根内段解析（大小写按平台）、撞名不覆盖、改名纯大小写不算撞名、回收站（Win `SHFileOperationW` / mac `~/.Trash` / 其它明确 `trash-failed`）、硬删（目录递归/不加 force）；`join_path`/`IGNORED_DIRECTORIES`/`is_markdown_file` 与 `search.rs` 共用单源 |
| `outline.ts` | 大纲数据形状（`OutlineData`） | IPC 类型在 `fye-ipc::outline`；引擎 M2 落 `fye-md-core` | M2（R2-3） |
| `contracts.ts`、`errors.ts`、`index.ts`、`node.ts` | 契约类型、错误、入口 | 契约镜像在 `fye-ipc`；错误在 `src/error.rs` | 部分（`HostError` M0 最小面） |

## 2. 与 `apps/desktop/src/main` 的边界（M1/M4 由 `feiye-app` + `fye-host` 承接）

| 旧 `main/*` | 新落点 | 状态 |
|---|---|---|
| 对话框/文件桥（`file-bridge.ts`、`electron-services.ts`） | `feiye-app` 调 `fye-host` 的 `FileStore` + `tauri-plugin-dialog`（M1 探针） | M1 |
| 监听桥（`watch-bridge.ts`） | `fye-host::watch` + `notify`（M4） | M4 |
| 搜索桥/worker（`search-bridge.ts`、`search-worker*`） | `fye-host::search` + `feiye-app` 线程 + `generation` | M4 |
| 大纲 worker（`outline-ipc.ts`、`outline-worker*`） | `fye-md-core` 引擎 + `feiye-app` 线程 | M2 |
| 资源协议（`asset-protocol.ts`） | `feiye-app` 注册 `md-asset://` scheme + `fye-host` 白名单 | 白名单/URL 纯函数 + `host_assets_sync` 已落（R4-1b）；协议注册/读文件 R4-2 |
| 远程图（`remote-image.ts`） | `fye-host::remote_image` 纯判定（入口/重定向跳/MIME/体积/结果）+ `feiye-app` 真实代取（http 客户端选型/接线待 R4-2b/后续；`host_remote_image_fetch` 命令未接） | **R4-2a 纯模块已落**：`check_remote_image_request`/`judge_remote_image_redirect`/`judge_remote_image_response`/`judge_remote_image_body`/`RemoteImagePolicy`/`RemoteImageResult`（`ok/status/mime/bytes/reason`，失败 `ok:false` 不 reject）；`RemoteImageResult` 与 `fye-ipc` 同形（宿主领域类型，app 适配层映射）；真实 `net.request`/逐跳 manual redirect/凭据隔离（`useSessionCookies:false`、隔离 session、零 `setHeader`）与超时计时属接线层，未接 |
| 附件（`attachments.ts`） | `feiye-app` 命令 + `fye-host::attachment` 规则与写盘 | R4-1b 已落（`host_attachment_save`/`import`；`read_clipboard_image` 错误面待平台腿） |
| 菜单/窗口/单实例/打印/文件关联（`menu-*`、`window-chrome.ts`、`print.ts`、`open-file.ts`、`close-confirm.ts`） | `feiye-app` 平台门控（M1 探针 R1-3/R1-4/R1-5） | M1 |
| 日志/诊断（`shared/diag.ts`、main.log） | `fye-host`（M4）+ `feiye-app` | M4 |

## 3. 已知差异 / 未验证（不伪造）

| 项 | 说明 | 何时对齐 |
|---|---|---|
| 编码/BOM/换行 | 当前 `files::read_text` 只认 UTF-8，非 UTF-8 返回 `Unsupported`；不归一换行 | M4 对齐旧 `text-file.ts` / `eol.ts` 并补夹具差分 |
| mtime 语义 | `f64` 毫秒（`SystemTime` → UNIX_EPOCH）；文件不存在时保存不判冲突 | M4 对照旧 `file-bridge.ts` 精确边界（含 stat 失败给 0 的安全方向） |
| 设置字段归一 | **R4-1a 已对齐**（见 §1 `settings` 行）；`write_raw` 的 parse 用缺省 win32 + 本后端平台夹一次宽度（旧 `applySettingsPayload` → `store.update` 口径） | 已对齐 |
| 剪贴板读图 | `host_attachment_read_clipboard_image` 平台 API（Win32 剪贴板 DIB→PNG / macOS NSPasteboard+NSImage→PNG）未接；当前返回明确错误面，不返回 `null` 冒充「没有图片」 | R4-1b 后续/真机 |
| `md-asset://` 协议 | 白名单/URL 纯函数与 `host_assets_sync` 已落；协议注册/读文件/`to_long_path` 接线归 R4-2（本 Pod 无 WebView） | R4-2 |
| 附件真盘写 | 单测用 `AttachmentFs` 内存假盘（规则只认 Windows 绝对路径，Linux Pod 不能拿真路径跑）；真实 `assets/` 落盘/长路径/权限/磁盘满待 Windows/macOS 真机 | 真机 |
| 附件时间戳本地时区 | 引入 `chrono`（`clock`+`std`，仅 `crates/host/Cargo.toml` 一行 + `Cargo.lock` fye-host 一行；根 `Cargo.toml` 未改）按本地时间命名，与旧 `new Date()` 本地口径一致 | 已对齐（真机时区复核） |
| 搜索 | 无命中上限/文件上限/进度/批次/取消/500 字截窗；`regex` crate 无 lookbehind（旧 JS 正则有）；`word` 边界为 ASCII（与旧 `WORD_CHAR` 一致）；`from/to` 为 UTF-16 码元（与 JS 索引一致） | M4 对齐旧 `search-engine.ts` 定数并与 TS oracle 差分 |
| 监听 | 轮询快照（非事件驱动）；无去抖、无自写忽略、无 `degraded`；`Unknown` 未用 | M4 换 `notify`，补自写忽略/去抖/降级 |
| 关窗确认 / 菜单 / 外壳 / 诊断 / 启动 / 剪贴板（R4-1c） | `src/close_confirm.rs`（`CloseController` 单飞/超时/三选一净化）、`src/diag.rs`（`sanitize_diag_entry` + `DiagLogger` 1MB×3 轮转）、`src/startup.rs`（`StartupTimings` + `startup-timings.log` 滚动 20）、`src/open_target.rs`（`classify_open_target`/外链白名单/`open_*`/`show_item_in_folder`）、`src/clipboard.rs`（读写纯文本；非产品平台读 `""`/写 Err） | **R4-1c 已落**（旧 `close-confirm.ts`/`diag.ts`+`diag-log.ts`/`startup-timings.ts`/`open-target.ts`+`open-url.ts`/`clipboard-ipc.ts`/`native-theme.ts` 的纯逻辑面）；`menu_popup`/`copy_image` 由 app 层明确 Err；`write_clipboard_html` 只写 text/plain；`iana-time-zone` 新直接依赖（startup timezone，已在 lock） |
| `fye-host → fye-md-core/export` 依赖边 | 未加（M0 保持零内部依赖）；加前需 Architect review（crate-boundaries §3） | M4 前 |
| 真壳编译 | `cargo test --workspace` 在 Pod/Linux 只编 `feiye-app` 占位分支；Tauri 真壳与宿主接线待 Windows/macOS runner 验证 | M1（R1-1/R1-10） |

## 4. 本地验证（R0-4 实测，2026-12-21，dsh Pod）

环境：rustc/cargo 1.100.1（`source scripts/rust-env.sh`）；Pod 内 `index.crates.io` 抖动，门禁用 USTC
sparse 镜像 + `--offline` 跑（见 `crates/ipc/README.md` §6），`Cargo.lock` source 保持 canonical。

| 命令 | EXIT | 读数 |
|---|---:|---|
| `cargo fmt --all -- --check` | 0 | 无 diff |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | 无 warning |
| `cargo test --workspace` | 0 | 155 passed / 0 failed |
| `cargo test -p fye-host` | 0 | 23 passed / 0 failed（R0-4 当时） |

测试（`cargo test -p fye-host`）：`files` 7 条（往返/原子无残留临时文件/缺失 `NotFound`/冲突不写/基线一致写/无基线跳过/非 UTF-8 `Unsupported`）、
`settings` 5 条（缺失 Empty/写回建目录并强制版本/损坏保留/Migrated·UnsupportedVersion·Ok/非法写不落盘）、
`search` 8 条（大小写/敏感+整词/正则与非法正则/空与换行拒绝/UTF-16 偏移/CRLF/读盘/整词重叠候选）、
`watch` 2 条（Change·Rename·基线推进/换监听面不补报）。测试临时目录只写系统 temp 并用毕即删。

### 4.1 R4-1a / R4-1b 读数（2026-12-23，Pod，-j 2）

- **R4-1a**：`cargo test -p fye-host -j 2` 45 passed（settings 19 + journal 8 + 既有 18）；`cargo test -p feiye-app -j 2` 45 passed；workspace 全绿；fmt/clippy 绿。
- **R4-1b 第一批**（附件 + asset 白名单/URL + 4 命令）：`cargo test -p fye-host -j 2` **69 passed**（新增 `asset_url` 5 + `asset_roots` 8 + `attachment` 11）；`cargo test -p feiye-app -j 2` **50 passed**（新增 attachment/assets 命令面 5 条）；`cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 新增文件：`src/attachment.rs`、`src/asset_roots.rs`、`src/asset_url.rs`；`crates/host/Cargo.toml` 加 `chrono`（本地时间命名；`Cargo.lock` 仅 fye-host 依赖行 +1）。
- 未验证（不伪造）：真壳 `Vec<u8>`/`Array.from(bytes)` 二进制往返、真实 `assets/` 落盘与原子 rename、拖入路径（`pathForFile`/`onDragDropEvent`）、平台剪贴板读图、`md-asset://` 协议真加载 → Windows/macOS runner + 真机。

### 4.2 R4-2b 读数（2026-12-23，Pod，-j 2）

- **R4-2b（行级搜索后端）**：`cargo test -p fye-host -j 2` **88 passed**（`search` 由 8→27：旧 `search-engine.test.ts` 语义搬运 + 读盘层/组合入口/零宽/字面量/星外字符）；`cargo test -p feiye-app -j 2` **56 passed**（新增 search 命令/运行时 6 条）；`cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 新增常量/入口：`SEARCH_MAX_HITS=1000`、`SEARCH_MAX_MATCH_FILES=200`、`SEARCH_PROGRESS_EVERY=500`、`SEARCH_BATCH_SIZE=50`、`SEARCH_BINARY_SNIFF_CHARS=8000`、`SEARCH_MAX_FILE_CHARS=10_000_000`、`SEARCH_MAX_PREVIEW_CHARS=500`、`SEARCH_PREVIEW_CONTEXT=100`、`MAX_SEARCH_DEPTH=12`、`IGNORED_DIRECTORIES`；`scan_texts`/`scan_workspace`/`collect_search_files`/`SearchFileInput`/`ScanTextsOptions`/`SearchEvent`。
- 已知差异（不假装等价）：Rust `regex` 无 lookahead/lookbehind/反向引用（JS 合法 → 本引擎 `done{0,0,false}`）；Rust 接受而 JS 拒绝的语法会匹配；`\d`/`\w`/`\s` 与 `(?i)` 的 Unicode 语义与 JS 不完全一致；零宽推进按字符边界（JS 按 UTF-16 码元）；preview 截窗在星外字符代理对边界回退字符边界（仅展示串，from/to 不变）。详见 `src/search.rs` 头注。
- 未验证（不伪造）：真壳 `host_search_start/cancel` invoke 握手与 `host://search/batch` 事件到渲染层的真实时序（后台线程不阻塞 UI、大批量/取消延迟）→ Windows/macOS runner + 真机；前端 `createTauriSearchService` 由 Frontend 后续接（当前 `tauri-host-bridge.ts` 的 `search` 组仍 undefined）；大工作区真性能读数待真机；browser/e2e 腿仍走 TS `scanTexts`。

### 4.3 R4-1b2 读数（2026-12-23，Pod，-j 2）

- **R4-1b2（workspace 9 命令）**：`cargo test -p fye-host -j 2` **126 passed**（新增 `workspace` 9 + `workspace_mutation` 5 + `workspace_scan` 10 = 24；另有 Rust Core 2 的 `remote_image` 14；`search` 仍 27）；`cargo test -p feiye-app -j 2` **60 passed**（新增 4：七态映射、scan 映射、read、9 命令端到端 + 根闸门）；`cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 已知差异/未验证：自然序对非 ASCII 名字按 Unicode 码点而非 zh-Hans-CN 拼音序（树内容不变、仅展示顺序；ASCII 数字自然序已对齐 `file2.md` < `file10.md`）；`trash_item` Windows `SHFileOperationW`（`FOF_ALLOWUNDO`）与 macOS `~/.Trash` 改名（撞名追加 ` 2`）**未在真机验证**；Linux Pod 上平台 trash 明确 `trash-failed`（单测注入假 trash）；回收站失败/跨卷/权限/占用、Windows 长路径/UNC/符号链接/junction、真实盘写（只读/磁盘满/占用）→ 真机；`before_write` 钩子已留（R4-2 监听接 `markSelfWrite`，当前 app 传 `None`）；前端 workspace TS 桥（`createTauriWorkspace`/`host_workspace_*`）由 Frontend 后续接（当前 `tauri-host-bridge.ts` workspace 组 undefined）。

### 4.3 R4-2a 读数（2026-12-23，Pod，-j 2）

- **R4-2a（远程图 guard/逐跳纯模块）**：`cargo test -p fye-host -j 2` **102 passed**（新增 `remote_image` 14 条：放行面 11 例 + scheme 8 例 + 解析失败 8 例 + loopback 13 例 + link-local 5 例 + private 8 例 + 端口 4 例 + judgement JSON 形状 + 入口校验 + 重定向跳（守卫先于跳数/上限可注入）+ 响应头（状态/MIME/参数归一/缺失/伪装）+ 体积（严格大于上限、无 bytes/mime 泄漏）+ 结果形状（成功/拒绝/网络/超时/非 2xx）+ 策略常量默认值）；`cargo clippy -p fye-host --all-targets -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 新增文件：`src/remote_image.rs`；`crates/host/Cargo.toml` 加 `serde.workspace = true`（workspace 已有依赖，非新第三方 crate；`Cargo.lock` 仅 fye-host 依赖行 +1）。**未加 HTTP/URL 依赖**：`url`/`reqwest`/`hyper` 虽在 `Cargo.lock`（传递依赖）但未给 `fye-host` 加直接依赖；URL 归一自实现（WHATWG IPv4 数字形态/IPv6 压缩/IPv4-mapped/小写/尾点/默认端口）。
- 旧测试搬运：`remote-image-guard.test.ts` 全部拒绝/放行例逐条搬为 Rust 单测；`main/remote-image.test.ts` 的 handler 层职责（入参/首跳/重定向逐跳/跳数/MIME/非 2xx/体积/网络/结果形状）搬为纯函数单测；真实 `net.request` 事件面/凭据头 spy/隔离 session 透传属接线层，未搬。
- 未验证（不伪造）：真实网络 `net.request`/`host_remote_image_fetch` 命令与 `remoteImage` 桥（R4-2b/后续；`crates/host` 不碰 `apps/desktop/src-tauri/**`）；超时计时（纯模块只透传 `timeout_ms`）；`useSessionCookies:false`/隔离 session/零 `setHeader` 凭据隔离（接线层）；DNS 重绑定不在守卫防御面（旧口径）；自实现 URL 归一与 WHATWG 边缘语义（如 IDNA/百分号编码/反斜杠归一）未逐字节对照（34 例守卫旧测试 + 额外怪异 IPv4 例已过；如需严格 WHATWG 可换 `url` crate，需 Lead 批准）；Linux Pod 无真机 WebView/网络。

### 4.4 R4-1c 读数（2026-12-23，Pod，-j 2）

- **R4-1c（关窗/菜单/外壳/诊断/启动/剪贴板）**：`cargo test -p fye-host -j 2` **145 passed / 0 failed**（新增 `close_confirm` 5 + `diag` 3 + `startup` 4 + `open_target` 4 + `clipboard` 3 = 19）；`cargo test -p feiye-app -j 2` **66 passed / 0 failed**（新增 6：关窗状态机/标题栏色值门/诊断落盘/启动 mark 白名单与 Linux 安全空值/appmenu 校验/菜单失败面）；`cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 新依赖：`crates/host/Cargo.toml` 加 `iana-time-zone = "0.1"`（启动日志 `timezone` 字段；已在 `Cargo.lock`，本 Pod 离线编译通过；无根配置改动）。
- 未验证（不伪造）：真关窗确认（`CloseRequested` → 渲染层自绘弹窗 → answer → `destroy()`；10s 超时）、`host_appmenu_invoke` 的 `edit.*` role（`window.eval` + `document.execCommand` best-effort；原生 Predefined 项才是权威）、`file.quit` 关窗确认链路 → Windows/macOS 真机；`host_menu_popup`（Tauri 2.11 无 `Menu.popup` 等价物，明确 `Err`）、`host_menu_copy_image`（图片解码/剪贴板图片 API 未接，明确 `Err`）、`host_menu_write_clipboard_html` 只写 text/plain（HTML flavor 未接）→ 后续/真机；`host_shell_report_titlebar` 只校验暂存不应用（Tauri 2.11 无 Windows WCO 等价 API）；Windows PowerShell `Get-Clipboard`/`Set-Clipboard` 与 mac `pbpaste`/`pbcopy`、`cmd /C start`/`open`/`explorer /select`/`xdg-open` 未真机验证；`host_diag_*` 真机落盘（`%APPDATA%\HEHYMD\logs\main.log`/`renderer.log` 轮转）；`host_startup_mark` 真机启动日志（`startup-timings.log` 滚动 20/冷热/60s 兜底）。前端 `menuHost` 条件（`App.tsx` 仅 electron）由 Lead/Frontend 切。

### 4.5 R4-2 读数（2026-12-23，Pod，-j 2）

- **R4-2（md-asset 协议 + 远程图编排 + 监听会话）**：`cargo test -p fye-host -j 2` **155 passed / 0 failed**（新增 `watch` 会话 5、`remote_image` 代取编排 5）；`cargo test -p feiye-app -j 2` **73 passed / 0 failed**（新增 md-asset 协议 5、remote fetch 守卫/未接 1、watch 运行时 1）；`cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。无依赖/Cargo 改动。
- `md-asset`：`apps/desktop/src-tauri/src/asset_protocol.rs`（`handle_asset_request*`/`mime_of`/`normalize_request_url`）；`lib.rs` `Builder::register_uri_scheme_protocol("md-asset", …)` 读 `asset_whitelist_snapshot()`（`host_assets_sync` 现成白名单）+ 真盘 `to_long_path`；Windows WebView2 `http://md-asset.localhost/…` 与 macOS `md-asset:///…` 两形态归一。
- 未验证（不伪造）：`md-asset://` 真机加载（WebView2/WKWebView 自定义 scheme 语义、`<img>`/导出 fetch、CSP 交互）→ R4-4 真机；真实网络/DNS/CORS/重定向/二进制往返 → R4-4 真机（Pod 仅本地 mock 服务器）；`notify` 事件驱动后端 → 后续（轮询 100ms 后端已接）；监听自写忽略在真机保存路径的时序 → 真机。
- **R4-2 收尾（reqwest 真实 HTTP）**：`crates/host/Cargo.toml` 加 `reqwest = { version = "0.13", default-features = false, features = ["rustls", "blocking"] }`（联网拉取一次；`Cargo.lock` 增 reqwest 传递依赖树；无根配置改动）；`ReqwestRemoteImageHttp`（禁自动重定向/无 cookies/无系统代理/剩余超时预算/读体封顶 20MiB+1）；`fetch_remote_image_with_judge` 可注入守卫（本地 mock 用放行替身；生产 `fetch_remote_image` 用真实守卫）。读数：`cargo test -p fye-host -j 2` **156 passed**（remote_image 19→20）、`cargo test -p feiye-app -j 2` **73 passed**；clippy/fmt 绿。
