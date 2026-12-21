# ADR-0002: IPC 契约——command/event 命名、类型对齐与同步 IPC 待验方案（新仓草案）

- **状态**：draft（M0 草案；随 R0-2/R0-9 评审，Accepted 需 Lead/锋哥拍板）
- **日期**：2026-12-21
- **Deciders**：Architect 起草；Lead 转呈锋哥；Rust Host/Platform（R0-4）已按本文落 `crates/ipc` 常量
- **关联旧仓 ADR**：0006（双运行时边界：`FileService`/`RendererHost`、`md-asset://`）、0011（白名单）、0014（远程图代理）、0022（图片尺寸缓存）、0025（文件树写通道）
- **相关文档**：[ipc-contract](../architecture/ipc-contract.md)（全表）、[crate-boundaries](../architecture/crate-boundaries.md)、[ADR-0001](0001-tauri-shell.md)

## Context

旧仓的唯一 IPC 面是 `preload/index.ts` 的 `window.host`（453 行），契约类型在 `shared/api.ts`（629 行）与 `packages/host/src/contracts.ts`（399 行）。换壳后 `ipcRenderer`/`contextBridge` 消失，Tauri command/event 是异步模型；渲染层 `services/electron-file-service.ts` 与 `main/*` handler 都要换。`arch-research.md` §1.3 把这条接口面称为「重构最大资产」——逐条映射才能保住行为对齐。

## Decision

1. **命名冻结**：command `host_<group>_<action>`（snake_case），event `host://<group>/<kebab>`，与旧 `host:<group>:<action>`/`host:<group>:<kebab>` 逐条映射；全表 52 command + 18 event（含 12 条单向 send 落成无返回值 command、2 条旧 sendSync 只留名）。见 ipc-contract §1–§3。
2. **接口边界**（继承 ADR-0006）：`FileService`/`RendererHost` 保留，`RendererHost.runtime` 增 `'tauri'`；`window.host` 对象形状保留，由新桥模块装配；`browser-file-service.ts` 保留供 e2e 浏览器腿；组合根 `services/index.ts` 按运行时注入。
3. **契约单源在 TS**：`shared/api.ts` + `contracts.ts` 仍是 TS 侧唯一契约源；Rust `fye-ipc` 是同形镜像（字段 camelCase、`Option` 对应 `?`、判别联合 `#[serde(tag="kind", rename_all="kebab-case")]`，`kind` 值与旧 TS 逐字一致）。不引入代码生成（M1 可评估 `ts-rs`/`specta`，**待验证**，不进 M0）。
4. **`fye-ipc` 不依赖 `tauri`**：纯 serde 类型 + 常量，`#[tauri::command]` 包装在 `feiye-app`；`tauri` 只在 `feiye-app` 依赖（ADR-0001 第 1 条）。
5. **同步 IPC 不照搬**：`settings.snapshot()`（`preload/index.ts:202-210`，首帧前读 `style`/主题/宽度，`main.tsx:71`）与 `clipboard.readTextSync()`（`preload/index.ts:416-425`，Core 同步 reader seam，`MarkdownEditor.tsx:599`）在 Tauri 无同步 invoke；**M0 只保留 command 名与类型，不落实现**。候选方案（ipc-contract §5）：启动时用初始化脚本/启动参数注入首屏只读对象（含 `platform`、`mica`、settings 原文）；剪贴板同步读在「改 reader seam 为异步」与「初始化脚本注入 + 事件回填」之间由 M1 探针 R1-9 定案。**不许**把 `snapshot` 改成异步 invoke 假装等价（会闪默认布局，旧注释已说明）。
6. **失败语义照旧**：不 reject 的 DTO（`RemoteImageResult`、`AttachmentWriteResult`、`WorkspaceMutationResult` 七态、`HostSaveOutcome` 三态）在 Rust 侧原样返回，不得改 `Err`/reject；单向 command 的坏载荷由宿主净化（如 `set-dirty` 坏值按「有脏」当 1）；入参防御保留（不因 TS 类型省略校验）。见 ipc-contract §8。
7. **非 IPC 面**：`attachment.pathForFile`（旧 `webUtils.getPathForFile`）、`shell.mica`、`host.platform` 不走 command——拖放走 Tauri 事件路径数组、启动握手走初始化脚本/启动参数，**M1 探针实测前不保留同名方法**（ipc-contract §7）。
8. **导出路径保持旧分工**：渲染层动态 `import('@md-studio/export')` 产 HTML，Rust 只做 `host_files_save_html`/`host_files_export_pdf` 的「问路径+写字节+打印」；渲染层不手拼 HTML；PDF 后端待 R1-4（ipc-contract §6）。
9. **安全语义不变**：`md-asset://` 白名单（ADR-0006/0011/0025 算法）、`open-url` 协议白名单、CSP 三套模板不混用；桌面 renderer CSP 的 Tauri 载体**待 M1 探针回填**，`tauri.conf.json` `csp: null` 现状记为欠口而非定案。

## Consequences

- R0-4 已按本文落 `crates/ipc` 常量（`COMMANDS` 52 / `EVENTS` 18 / `ONE_WAY` 12）；后续改名 = 契约变更，须改本 ADR + 文档 + `crates/ipc` 同步。
- 前端 `services/electron-file-service.ts` 与 `main/*` 逐一替换为 Tauri 适配器；`shared/api.ts` 类型不动（仅在 Tauri 实测需要时增可选项）。
- M1 探针 R1-9 的结论（同步 IPC、二进制载荷、事件载荷、拖放、剪贴板 HTML 等）要回填 ipc-contract §10 并必要时修订本 ADR。
- 旧 `main/ipc-pairing.test.ts` 的静态配对扫描（`ipcMain.handle` ↔ `invoke`）失去对象；Rust 侧以 `is_command`/`is_event` 注册表 + 调用点对拍替代（`crates/ipc/src/lib.rs` 已有唯一性/前缀测试）。

## Alternatives considered

- **沿用 Electron 通道名（`host:files:open`）**：Tauri command 名是 Rust 标识符（snake_case），event 名带 `:` 与 Tauri/URI 习惯不一致；映射表一目了然反而利于对账。否。
- **Rust → TS 代码生成（specta/ts-rs）作为契约单源**：M0 引入新工具链成本与「待验证」；先保持 TS 单源 + Rust 镜像，M1 再评估。否（推迟）。
- **同步阻塞桥（自造同步 invoke / 轮询）**：Tauri 2 无公开同步 invoke 保证；启动注入更接近旧 `additionalArguments` 语义。否（不预设）。
