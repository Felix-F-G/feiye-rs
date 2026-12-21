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
| `windows-path.ts` | Windows 长路径/路径规范化 | 未建 | M4 |
| `settings.ts`、`settings-file.ts` | 设置 schema v3、校验/迁移/夹范围、`problem` 诊断、损坏保留 | `src/settings.rs`（`SettingsStore` trait + `JsonFileSettings`） | **已落最小实现**：`SETTINGS_VERSION=3`、读取诊断 `Ok/Empty/Corrupt/UnsupportedVersion/Migrated`、损坏原样保留、整份写回强制 `version:3` 原子落盘、非法输入不落盘；逐字段归一/夹范围/v2→v3/`partial` 留 M4 |
| `journal.ts`、`journal-file.ts` | 崩溃恢复日志读写/清理 | 未建（IPC 类型 `JournalEntry` 在 `fye-ipc`） | M4 |
| `recent-files.ts`、`tabs.ts` | 最近文件、标签工具 | 未建 | M4 |
| `search-engine.ts`、`search-node.ts` | 跨文件搜索（按行、命中/文件/字符上限、进度批次、取消、截窗）+ Node 读盘 | `src/search.rs`（`SearchQuery`/`SearchMatch`/`SearchError`/`search_text`/`search_file`） | **已落最小实现**：字面量/正则、大小写、整词（`A-Za-z0-9_` 边界）、空/换行查询拒绝、非法正则、UTF-16 码元偏移、按行不跨行、CRLF 行切分、读盘报 `NotFound`/`Unsupported`；上限/批次/进度/取消/500 字截窗留 M4 |
| `watch.ts` | 监听面（根一层 + 文件目录）、归一/去抖/自写忽略 | `src/watch.rs`（`Watcher` trait + `PollingWatcher`） | **已落最小实现**：`sync` 快照、`poll` 对比出 `Change`/`Rename`、基线推进、替换不补报；去抖/自写忽略/降级事件/`notify` 后端留 M4 |
| `serial-queue.ts` | 串行队列 | 未建 | M4 |
| `attachment-policy.ts` | 附件命名/目录/序号规则单源 | 未建（IPC 类型在 `fye-ipc::attachment`） | M4（R4-1） |
| `asset-roots.ts`、`asset-url.ts` | `md-asset://` 白名单/URL 解析 | 未建 | M4（R4-2） |
| `remote-image-guard.ts` | 远程图 URL 拒绝面 | 未建（IPC 类型 `RemoteImageResult`） | M4（R4-2） |
| `workspace-scan.ts`、`workspace-mutation.ts`、`workspace-node.ts`、`workspace-limits.ts` | 目录树扫描（只元数据）、写通道七态、根限定 | 未建（IPC 类型在 `fye-ipc::workspace`） | M4（R4-1） |
| `outline.ts` | 大纲数据形状（`OutlineData`） | IPC 类型在 `fye-ipc::outline`；引擎 M2 落 `fye-md-core` | M2（R2-3） |
| `contracts.ts`、`errors.ts`、`index.ts`、`node.ts` | 契约类型、错误、入口 | 契约镜像在 `fye-ipc`；错误在 `src/error.rs` | 部分（`HostError` M0 最小面） |

## 2. 与 `apps/desktop/src/main` 的边界（M1/M4 由 `feiye-app` + `fye-host` 承接）

| 旧 `main/*` | 新落点 | 状态 |
|---|---|---|
| 对话框/文件桥（`file-bridge.ts`、`electron-services.ts`） | `feiye-app` 调 `fye-host` 的 `FileStore` + `tauri-plugin-dialog`（M1 探针） | M1 |
| 监听桥（`watch-bridge.ts`） | `fye-host::watch` + `notify`（M4） | M4 |
| 搜索桥/worker（`search-bridge.ts`、`search-worker*`） | `fye-host::search` + `feiye-app` 线程 + `generation` | M4 |
| 大纲 worker（`outline-ipc.ts`、`outline-worker*`） | `fye-md-core` 引擎 + `feiye-app` 线程 | M2 |
| 资源协议（`asset-protocol.ts`） | `feiye-app` 注册 `md-asset://` scheme + `fye-host` 白名单 | M4 |
| 远程图（`remote-image.ts`） | `feiye-app` 代取（http 客户端选型 M4 定）+ `fye-host` 守卫 | M4 |
| 附件（`attachments.ts`） | `feiye-app` 落盘 + `fye-host` 命名策略 | M4 |
| 菜单/窗口/单实例/打印/文件关联（`menu-*`、`window-chrome.ts`、`print.ts`、`open-file.ts`、`close-confirm.ts`） | `feiye-app` 平台门控（M1 探针 R1-3/R1-4/R1-5） | M1 |
| 日志/诊断（`shared/diag.ts`、main.log） | `fye-host`（M4）+ `feiye-app` | M4 |

## 3. 已知差异 / 未验证（不伪造）

| 项 | 说明 | 何时对齐 |
|---|---|---|
| 编码/BOM/换行 | 当前 `files::read_text` 只认 UTF-8，非 UTF-8 返回 `Unsupported`；不归一换行 | M4 对齐旧 `text-file.ts` / `eol.ts` 并补夹具差分 |
| mtime 语义 | `f64` 毫秒（`SystemTime` → UNIX_EPOCH）；文件不存在时保存不判冲突 | M4 对照旧 `file-bridge.ts` 精确边界（含 stat 失败给 0 的安全方向） |
| 设置字段归一 | 写回只强制 `version:3` 并保留未知字段；不夹侧栏宽度/字号/自动保存间隔，不做 v2→v3 字号迁移，不检测 `partial` | M4 对齐旧 `settings.ts` |
| 搜索 | 无命中上限/文件上限/进度/批次/取消/500 字截窗；`regex` crate 无 lookbehind（旧 JS 正则有）；`word` 边界为 ASCII（与旧 `WORD_CHAR` 一致）；`from/to` 为 UTF-16 码元（与 JS 索引一致） | M4 对齐旧 `search-engine.ts` 定数并与 TS oracle 差分 |
| 监听 | 轮询快照（非事件驱动）；无去抖、无自写忽略、无 `degraded`；`Unknown` 未用 | M4 换 `notify`，补自写忽略/去抖/降级 |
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
| `cargo test -p fye-host` | 0 | 23 passed / 0 failed |

测试（`cargo test -p fye-host`）：`files` 7 条（往返/原子无残留临时文件/缺失 `NotFound`/冲突不写/基线一致写/无基线跳过/非 UTF-8 `Unsupported`）、
`settings` 5 条（缺失 Empty/写回建目录并强制版本/损坏保留/Migrated·UnsupportedVersion·Ok/非法写不落盘）、
`search` 8 条（大小写/敏感+整词/正则与非法正则/空与换行拒绝/UTF-16 偏移/CRLF/读盘/整词重叠候选）、
`watch` 2 条（Change·Rename·基线推进/换监听面不补报）。测试临时目录只写系统 temp 并用毕即删。
