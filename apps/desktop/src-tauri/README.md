# feiye-app — 扉页 Tauri 2 桌面壳（R0-4）

> 对应旧仓 `HEHY/src/apps/desktop/src/main/**`（5,413 LOC）+ `preload` 的宿主侧；M1 起由 `feiye-app` 装配
> 窗口/生命周期/命令注册/菜单，M4 拆出 `platform`。IPC 契约在 [`crates/ipc`](../../../crates/ipc/README.md)；
> 宿主能力在 [`crates/host`](../../../crates/host/README.md)；边界见
> [`docs/architecture/crate-boundaries.md`](../../../docs/architecture/crate-boundaries.md)。

## 1. 文件

| 文件 | 作用 |
|---|---|
| `Cargo.toml` | 包 `feiye-app`；`tauri` / `tauri-build` 按 `cfg(any(windows, macos))` 门控（见 §2） |
| `build.rs` | 仅 Windows/macOS 调 `tauri_build::build()`；Linux 为空操作 |
| `tauri.conf.json` | Tauri 2 配置：`productName: 扉页`、`mainBinaryName: Feiye`、`identifier: com.hehymd.app`、`version: 2.0.0-beta.2`、主窗口、bundle/文件关联 |
| `capabilities/default.json` | 主窗口 `main` 的最小权限面：M0 只开 `core:default`；M1 按需加插件权限 |
| `src/main.rs` | 入口：`feiye_app::run()`；Windows release 用 `windows_subsystem = "windows"` 不弹控制台 |
| `src/lib.rs` | `run()`、`descriptor()`、`APP_ID`/`PRODUCT_NAME_*`/`VERSION`；真壳分支 `tauri::Builder` 最小骨架（M1 接线） |
| `icons/*` | **M0 自研占位图标**（脚本生成的深蓝底书页图形，32/128/256/512 PNG + ico + icns）；品牌资产待 Designer 替换，不复制 Typora/旧仓资产 |

## 2. 构建门控（R0-4 定案，Lead 已同意）

- `tauri` / `tauri-build` **只对 Windows / macOS 目标启用**：
  `[target.'cfg(any(target_os = "windows", target_os = "macos"))'.dependencies]`。
- 原因：产品目标平台是 Windows 11 x64（主）与 macOS arm64（次），**Linux 不做**（AGENTS.md）；dsh Pod 无
  webkit2gtk / pkg-config / GTK 且无 root，若 Linux 上无条件编译 tauri，`cargo test --workspace` / `clippy`
  在 Pod 与 ubuntu CI 会因缺系统库而红，M0「全绿」出口与 QA 自检会被卡。
- Linux 只编占位分支：`feiye_app::run()` 打印 `ShellDescriptor` JSON 后正常退出（**不是产品行为**）。
- `cargo fetch` / `cargo metadata` 仍解析并拉取 tauri 2 依赖（跨平台）；真壳编译与运行**待 Windows/macOS runner 验证**（M1 R1-10）。
- 真壳分支（`#[cfg(any(windows, macos))]`）M0 只保留最小 `tauri::Builder::default().build(generate_context!())`；
  M1 接线 command 注册（`fye_ipc::COMMANDS` 52 条）、菜单/窗口/生命周期/单实例。

## 3. 配置要点（与旧仓基线对齐）

| 项 | 值 | 依据 / 备注 |
|---|---|---|
| `productName` | `扉页` | 显示名；`mainBinaryName: Feiye` 给可执行文件 ASCII 名（安装包文件名/进程名待 M1 runner 实测；若 Tauri 不支持 `mainBinaryName` 则改用 `productName: Feiye` + 显示名另配，**待验证**） |
| `identifier` | `com.hehymd.app` | 不动标识（AGENTS.md） |
| `version` | `2.0.0-beta.2` | 与根 `Cargo.toml` workspace version、`apps/desktop/package.json` 一致；三处一致由 M1 门禁机读核对 |
| 主窗口 | `label: main`、`title: 扉页`、1200×800、min 800×600、可缩放、居中 | 旧仓窗口尺寸/最小尺寸待 M1 对照 `main/index.ts` 回填 |
| `build.frontendDist` | `../dist` | 前端 Vite 产物目录（R0-5 的 `apps/desktop` 为 Vite root；M1 接线） |
| `build.devUrl` | `http://localhost:1420` | 占位；R1-9 定 Vite `server.port` 与 Tauri 对齐 |
| `build.beforeDevCommand` / `beforeBuildCommand` | 空 | M0 不接前端构建；R1-9 填 `pnpm --filter @md-studio/desktop dev/build`（cwd 约定待实测） |
| `app.security.csp` | `null` | M0 占位；旧仓 CSP 模板（ADR-0011）待 R1-9 探针回填，不在此处自创 |
| `bundle.targets` | `all` | M4 定稿为 Windows NSIS / macOS dmg+app；M0 不假装已出包 |
| `bundle.fileAssociations` | `md`、`markdown` | 对齐旧 `electron-builder.yml`（只这两个）；`ProgID HEHYMD.md` 与 `FriendlyAppName` 需自写 NSIS 钩子（旧 `scripts/win-install/HEHYMD-setup.nsi` 先例），Tauri `fileAssociations` 不保证同名 ProgID（**待 M4 验证**） |
| 权限 | `core:default` | 最小面；dialog/clipboard/fs 等插件权限 M1 探针后按需追加，不预开 |

## 4. 验证状态（不伪造）

| 项 | 状态 | 读数 / 说明 |
|---|---|---|
| `cargo metadata`（解析 tauri 2 依赖图） | **已实测（经 USTC 镜像）** | `tauri 2.11.6`、`tauri-build 2.6.3`、`wry 0.55.1`、`tao 0.35.3`；`Cargo.lock` 425 包、+4350 行；source 为 canonical crates.io；`index.crates.io` 直连 180s 超时（SSL 502），改用 `source.crates-io.replace-with=mirror`（`sparse+https://mirrors.ustc.edu.cn/crates.io-index/`）解析，未改仓库配置 |
| `cargo fetch`（拉取 crate） | **部分（Pod 网络受限）** | Pod 代理带宽约 25–50 KB/s 且 SSL 抖动；全量 fetch 未在收尾前拉完（详见 R0-4 报告），仅验证了依赖解析 + `Cargo.lock`；真壳编译所需 crate 由 Windows/macOS runner 首次编译时拉取，**待 runner 验证** |
| Linux 上 `cargo test --workspace` | 绿（EXIT 0） | 155 passed / 0 failed（`fye-app` 2、`fye-export` 5、`fye-host` 23、`fye-ipc` 38、`fye-md-core` 87）；只编占位分支，真壳不参与 Linux 编译（设计如此） |
| `cargo fmt --all -- --check` / `cargo clippy --workspace --all-targets -- -D warnings` | 绿（EXIT 0） | 无 diff / 无 warning |
| **Tauri 真壳编译**（`cargo check -p feiye-app` on Windows/macOS） | **待 Windows/macOS runner 验证** | Pod 无 webkit2gtk/GTK、无 Windows/macOS 主机；CI `package-windows`/`package-macos` 的非门禁探针首次跑后回填 R1-10 |
| Tauri 窗口/安装包运行 | **待锋哥真机验证** | M1 起；Pod 无 GUI |
| 菜单/打印/文件关联/单实例/同步 IPC | 未实现 | M1 探针 R1-3/R1-4/R1-5/R1-9；见 `docs/architecture/ipc-contract.md` §5/§10 |

## 5. M1 探针最小命令面（R1-3/R1-7，2026-12-21）

真壳 `tauri_shell`（仅 Windows/macOS 编译）注册 **9 条** command（R3-2 加 `host_outline_build`；R3-7 加 `host_files_save_html`；见 `crates/ipc/README.md` §0），实现落在跨平台的 `src/commands.rs`（Linux 单测可跑）；
命令名/参数名/返回形状对齐 `crates/ipc` 与 `docs/architecture/ipc-contract.md`（Tauri 2 默认把形参 `snake_case` 映射为 JS `camelCase`）：

| command | 入参（JS args） | 返回 | M1 实现 | 未接 / 后续 |
|---|---|---|---|---|
| `host_describe` | — | `HostInfo` | `{ name: 扉页, version: 2.0.0-beta.2, platform: win32\|darwin }` | 旧 `host:describe` 同形 |
| `host_files_read` | `{ path }` | `HostFileContent`（含 `mtimeMs`） | `fye_host::files::read_text`（UTF-8；非 UTF-8 报 `Unsupported`） | 编码/BOM/长路径 M4 |
| `host_files_save` | `{ path?, suggestedName, text, expectedMtimeMs? }` | `HostSaveOutcome`（`saved`/`conflict`/`canceled`） | R1-2：有 `path` → `fye_host::files::save`（原子写 + mtime 冲突，冲突不写盘）；无 `path` → 弹另存为框（建议名 `suggestedName`，过滤器同打开），取消 → `{ kind: "canceled" }`，选中路径后写盘（mtime 基线同样生效，对齐旧 `saveDocument`） | mtime 判据对齐旧 `file-bridge.ts`：`diskMtimeMs > expectedMtimeMs + 1`（`fye_host::files::save` 已改）；真对话框待真机验证 |
| `host_files_open` | `{ defaultDir? }` | `HostFileContent \| null` | R1-2：`defaultDir` 指向已存在文件 → 直接读（保留探针语义，便于自动化冒烟）；否则弹系统打开框（`defaultDir` 为目录时作起始目录；过滤器 `Markdown`（md/markdown/mdown/mdx/txt）+ `所有文件`），取消 → `null` | 对话框在 Windows/macOS 真机验证（Pod 无 GUI）；`defaultDir` 失效目录回退由插件处理 |
| `host_files_save_html` | `{ input: { suggestedName, html } }` | `HostFileRef \| null` | **R3-7 已接**：弹「导出 HTML」保存框（建议名 `suggestedName`；过滤器 `HTML 文件` html/htm，对齐旧 `file-bridge.ts` `saveHtmlDocument`），取消 → `null`；选中 → `commands::write_export_html` 原子写（派生文件**不带 `mtimeMs`**，永不参与冲突比对）。入参按 ipc-contract `{ input: HostHtmlSaveInput }`（前端 `tauri-host-bridge.ts` 已按 `{ input }` 调） | 导出渲染仍在渲染层 TS `@md-studio/export`（ADR-0004 A）；真对话框待真机；`host_files_export_pdf` **不注册**（R1-4 打印探针未做，归 R4） |
| `host_files_initial` | — | `HostFileContent \| null` | **R1-5 已接启动参数 argv**（task-14）：真壳 `run()` 启动时 `std::env::args()` + `current_dir()` → `extract_document_path` 存 `InitialDocument(Mutex<Option<PathBuf>>)` 状态槽；`host_files_initial` 消费一次并 `files_read` 返回 `HostFileContent`（读失败/无启动文件/已消费 → `null`） | macOS `open-file` Apple Event 仍未接（R1-5 后续）；Linux 占位分支 `files_initial()` 仍恒 `None` |
| `host_files_set_dirty` | `{ count }` | —（单向无返回） | 记下未保存标签计数（`AtomicU32`；`dirty_count()` 供后续关窗确认/单测） | 关窗确认消费与坏值净化 R1-2 后续 |
| `host_settings_snapshot` | — | `string \| null` | 读 `%APPDATA%\HEHYMD\settings.json`（macOS `~/Library/Application Support/HEHYMD/settings.json`）原文；没有文件/读不到返回 `null` | 旧 sendSync 同步语义 R1-9 探针（初始化脚本/异步 seam） |

- 注册清单常量 `commands::REGISTERED_COMMANDS` 与 `generate_handler!` 一一对应；Linux 单测断言 9 条都在 `fye_ipc::COMMANDS` 里。
- **R1-5 启动参数 argv（task-14）**：`extract_document_path(args, cwd)` 对齐旧 `shared/argv.ts`——跳过 `args[0]`（可执行文件）、空串、`.`、`-` 开头（`--inspect`/macOS `-psn_*` 等）；扩展名按旧 `DOCUMENT_OPEN`（md/markdown/mdown/mdx/txt，大小写不敏感）；只认第一个文档；绝对路径认 Windows 盘符（`C:\`/`C:/`）、UNC（`\\`）与 POSIX（`/` 开头）并原样返回，相对路径按旧 `joinPath` 拼 cwd（分隔符跟 cwd 走）。真机格 6（`Feiye.exe <path.md>` 能起但没打开文件）修复：真壳启动时解析 argv 存槽、`host_files_initial` 消费一次读盘；**待第 5 次 run 编译验证 + 真机复验**。
- **R1-2 对话框接线（task-13）**：`tauri-plugin-dialog = "~2.7.3"`（Windows/macOS target 依赖；2.7.3 要求 tauri `^2.10`、rust 1.77.2；2.9.0 会把 tauri 顶到 2.13 并要 rust 1.94，故 `~` 钉在 2.7.3；plugin name `dialog`）；`tauri::Builder::default().plugin(tauri_plugin_dialog::init())`；capabilities `default.json` 加 `dialog:default`（= allow-message/allow-save/allow-open）。`Cargo.lock` 更新：+14 包（439），`tauri-plugin-dialog 2.7.3`、`tauri-plugin-fs 2.5.2`、`tauri-plugin 2.6.3`、`rfd 0.16.1`，tauri 仍 2.11.6 / tauri-build 2.6.3。打开/另存为用 `app.dialog().file().blocking_pick_file()/blocking_save_file()`（`async fn` 命令由 Tauri 丢到线程池执行，不阻塞主线程）；`FilePath::into_path()` 转 `PathBuf`。
- 前端 `services/tauri-host-bridge.ts`（R1-2/R1-9，`aa43fd4`+`70dc44f`）已按 `{defaultDir}` / `{path}` / 平铺 `{path?, suggestedName, text, expectedMtimeMs?}` 调 files 组；`host_files_save_html` 按 `{ input }` 调（R3-7）；`host_open_external` 未注册（前端走 `window.open` 兜底）。
- 数据目录显式钉在 `HEHYMD`（不用 Tauri `app_data_dir()` 的 `com.hehymd.app`，对齐 AGENTS 不动标识）。
- 未注册的 43 条 command / 18 条 event：R1-9/R3-11/R4 按契约表接线；PDF/打印（R1-4 未做）、settings 完整迁移/journal（R4-1）、mac open-file（R1-5）等见 §11。
- `tauri.conf.json` 的 `beforeBuildCommand` 保持空：CI 的 `package-*` job 先 `pnpm install --frozen-lockfile && pnpm build:web` 出 `apps/desktop/dist`（`frontendDist: ../dist`），再 `tauri build`；不强制 runner 在 Tauri CLI 钩子里再跑 pnpm。

## 6. CI runner 探针（R1-3/R1-7；`package-windows` / `package-macos`）

- 触发：仅 `v*` tag 或 `workflow_dispatch`（手动）；push/PR 不跑（省分钟）。
- 步骤：checkout → pnpm/node → Rust 工具链 → cargo 缓存 → `pnpm install --frozen-lockfile` → `pnpm build:web` →
  **`cargo check -p feiye-app --all-targets`（非门禁，`continue-on-error`，退出码/耗时写日志 `TAURI_CHECK_EXIT=`）** →
  **`pnpm dlx @tauri-apps/cli@2.11.5 build --bundles nsis`（Windows）/ `--bundles app,dmg`（macOS）**（真实门禁：失败即红，不伪造绿）→
  产物清单（`ARTIFACT <path> bytes=… sha256=…`）+ `upload-artifact`（`feiye-windows-probe` / `feiye-macos-probe`，7 天）。
- Tauri CLI 走 npm 预编译二进制（`@tauri-apps/cli@2.11.5`，对齐 tauri crate 2.11.x），不 `cargo install tauri-cli`（省 5–10 分钟源码编译）；未用 `cargo tauri build` 是因为 Pod 无 tauri-cli。
- 并发：job env `CARGO_BUILD_JOBS: '2'`；job timeout 45 分钟（首跑冷缓存）。
- 产物目录同时探测 `apps/desktop/src-tauri/target/release/bundle` 与工作区 `target/release/bundle`（workspace target 在仓根；以实际日志为准）。
- 实测产物目录：**仓库根 `target/release/bundle`**（workspace target 在仓根，不是 `src-tauri/target`）；job 的产物清单/upload 已同时覆盖两处。

### 6.1 首次 run 读数（run `50785675332`，event `workflow_dispatch`，head `f7a1210`，2026-12-21）

**macOS job `156723130958`：success**（Tauri CLI `tauri-cli 2.11.5`）

| 步骤 | 读数 |
|---|---|
| `cargo check -p feiye-app --all-targets`（非门禁探针） | `TAURI_CHECK_EXIT=0`，57.72s |
| `pnpm dlx @tauri-apps/cli@2.11.5 --version` | `TAURI_CLI_EXIT=0` |
| `pnpm dlx @tauri-apps/cli@2.11.5 build --bundles app,dmg` | `TAURI_BUILD_EXIT=0`；release 2m00s，bundle 143s |
| 产物 1 | `target/release/bundle/macos/扉页.app/Contents/MacOS/Feiye`：14,187,248 B，SHA-256 `3ed647f74690e1d9eafaa0a0eee093eb2505b4ae3198cda4871a16c526a0341d` |
| 产物 2 | `target/release/bundle/dmg/扉页_2.0.0-alpha.0_aarch64.dmg`：7,083,507 B，SHA-256 `26f0758a0db96b2572572c3ec2a0a6c09c9cc4e5be83bf1d85bbf626d926c0bb` |
| 结论 | macOS arm64 真壳可编译、可出 `.app` + `.dmg`（不签名不公证）；`mainBinaryName: Feiye` 生效（`Feiye` 可执行文件）；**非 ASCII `productName: 扉页` 产物名在 macOS 上正常**；`Info.plist` 1427 B、`icon.icns` 4411 B 均入包 |

**Windows job `156723131466`：success**（Tauri CLI `tauri-cli 2.11.5`）

| 步骤 | 读数 |
|---|---|
| `cargo check -p feiye-app --all-targets`（非门禁探针） | `TAURI_CHECK_EXIT=0`，219.2s |
| `pnpm dlx @tauri-apps/cli@2.11.5 --version` | `TAURI_CLI_EXIT=0` |
| `pnpm dlx @tauri-apps/cli@2.11.5 build --bundles nsis` | `TAURI_BUILD_EXIT=0`，411.7s；`Finished 1 bundle at: target/release/bundle/nsis/扉页_2.0.0-alpha.0_x64-setup.exe` |
| 产物 | NSIS setup `target/release/bundle/nsis/扉页_2.0.0-alpha.0_x64-setup.exe`；artifact `feiye-windows-probe` zip 6,234,524 B（artifact id 17431871790）已上传 |
| 结论 | Windows x64 真壳可编译、可出 NSIS 安装包（中文 `productName` 进文件名正常）；`mainBinaryName: Feiye` 的 Windows 可执行文件名待第 2 次 run 的 `ARTIFACT` 行确认 |

**首跑 bug（已修）**：Windows「产物清单（大小 / SHA-256）」步骤输出 `ARTIFACT_NONE t 不存在`——PowerShell 单元素管道结果被当 string，`$dirs[0]` 取了首字符 `t`；已改 `$bundleCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1`（`$bundleDir`）并用 `-LiteralPath` 处理中文路径。因此首次 run **没拿到 setup.exe 的 bytes/SHA-256**（不编造），由第 2 次 run 的 `ARTIFACT` 行回填。`upload-artifact` 路径已含 `target/release/bundle/**`，首次 run 上传成功。

**整 run 结论**：run `50785675332`（head `f7a1210`）5 个 job **全部 success**：rust-checks ✅、docs-checks ✅、frontend-checks ✅（此前 push run `50772652348` 为 vitest 286/286 文件通过后 1 个 jsdom/CM6 `getClientRects` unhandled error，属基线 flaky，非产品红）、package-windows ✅、package-macos ✅。

### 6.2 第 2 次 run 读数（run `50790080104`，head `36b7523`，7 条 command + 产物清单修复）——**五 job 全 success**

| job | 读数 |
|---|---|
| Windows job `156737981589` | `TAURI_CHECK_EXIT=0` 16.9s（缓存命中，首跑 219.2s）；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 91.7s（首跑 411.7s）；`ARTIFACT D:\a\feiye-rs\feiye-rs\target\release\bundle\nsis\扉页_2.0.0-alpha.0_x64-setup.exe bytes=6255737 sha256=5FDDECC86345A1BD40EF6BD0EC9D8AE00DE3BE5E7D88435DFC97B8E8CB10E978`（PowerShell `Get-FileHash` 输出大写；小写 `5fddecc86345a1bd40ef6bd0ec9d8ae00de3be5e7d88435dfc97b8e8cb10e978`） |
| macOS job `156737981315` | `TAURI_CHECK_EXIT=0` 3s（首跑 57.72s）；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 50s（首跑 143s）；`ARTIFACT target/release/bundle/macos/扉页.app/Contents/MacOS/Feiye bytes=14197312 sha256=ff07ab29cdaa0279420e083a684b5aa2332945de38d82ffecab9fe1fd2cd6975`；`ARTIFACT target/release/bundle/dmg/扉页_2.0.0-alpha.0_aarch64.dmg bytes=7090586 sha256=71392e69c753e4acda889e07f09cad4b3639b86bb5527da1e804142840245300` |
| 其余 job | rust-checks ✅、docs-checks ✅、frontend-checks ✅；push 触发的 run `50790013428` 被并发组取消（正常，以 dispatch run 为准） |

- **结论**：7 条 command（含 `host_files_initial`/`host_files_set_dirty`）在 Windows/macOS 真壳上编译通过（`cargo check` + release build + 出包均 EXIT 0）；产物清单修复生效（Windows `ARTIFACT` 行正常打印 setup.exe 字节/SHA-256）。
- **注意**：Windows 首跑（f7a1210）产物 zip 6,234,524 B 是 artifact 压缩包；setup.exe 本体 6,255,737 B（第 2 次 run 的 `ARTIFACT` 行）。两次 run 的产物字节/SHA-256 不同（构建不可复现：时间戳/打包元数据；**不当作同一产物**，包身份四数待 M4 门禁固定）。
- 真壳加载 `dist` 后的真实 invoke 握手与窗口启动仍待 Windows/macOS 真机/runner（Pod 无 GUI；本轮只验证编译 + 出包，未跑窗口；`beforeBuildCommand` 空、由 job 先 `pnpm build:web`）。
- 文件关联 ProgID `HEHYMD.md` / 右键菜单 / 覆盖升级 / test-docs 门 / 包身份四数：M4（R4-3/R4-5）自写 NSIS 钩子与门禁。
- `cargo check` 非门禁：失败不拦 job；build 步骤是真实门禁（失败即红，不伪造绿）。
- **R1-2（task-13）已落并第 3 次 run 验证**：`tauri-plugin-dialog` 2.7.3 接真打开/另存为（见 §5）；第 3 次 run 五 job 全 success（见 §6.3）；真对话框行为、取消语义、过滤器、中文路径、另存为覆盖确认待 Windows/macOS 真机验证（Pod 无 GUI）。
- 前端另存为对话框路径：`tauri-host-bridge.ts` 的 `save()` 在无 path 时传 `{ suggestedName, text, ... }`（不传 path）→ 真壳弹另存为框；返回 `saved` 时带新 `path`/`mtimeMs`。

### 6.3 第 3 次 run 读数（run `50793609398`，head `48ab867`，dialog 插件 + 7 条 command）——**五 job 全 success**

| job | 读数 |
|---|---|
| Windows job `156749803250` | `TAURI_CHECK_EXIT=0` 38.5s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 142.8s；`ARTIFACT ...\target\release\bundle\nsis\扉页_2.0.0-alpha.0_x64-setup.exe bytes=6357353 sha256=FE5201A6024249E8EAE19FEBF97730930DB30FBEB907CABCFAA49B38D26F5FF1`（小写 `fe5201a6024249e8eae19febf97730930db30fbeb907cabcfaa49b38d26f5ff1`） |
| macOS job `156749803681` | `TAURI_CHECK_EXIT=0` 9s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 74s；`ARTIFACT .../macos/扉页.app/Contents/MacOS/Feiye bytes=14716608 sha256=0360f192ecc067c4753b198dc6006a85eb35581fde4437648c19b00ed12db0cd`；`ARTIFACT .../dmg/扉页_2.0.0-alpha.0_aarch64.dmg bytes=7244017 sha256=585246c7a22bdb1aba175f6d1689890ef021db8a737470d3e0359b39debb4deb` |
| 其余 job | rust-checks ✅、docs-checks ✅、frontend-checks ✅ |

- **结论**：`tauri-plugin-dialog 2.7.3` + `tauri-plugin-fs 2.5.2` + `rfd 0.16.1` + `dialog:default` capability 在 Windows/macOS 真壳编译通过（`cargo check` + release build + 出包均 EXIT 0）；与 tauri 2.11.6 / tauri-build 2.6.3 兼容（Cargo.lock 439 包）。
- **未验证（真机）**：打开框/另存为框实际弹出与取消语义、`defaultDir` 起始目录、过滤器（Markdown + 所有文件）、中文/长路径、另存为覆盖已有文件确认、`blocking_pick_file/save_file` 在 Tauri async command 线程上的真实行为（插件文档示例同形；Pod 无 GUI）。
- 产物字节随代码变化（run 2 setup 6,255,737 B → run 3 6,357,353 B；含 dialog 插件）；仍不可复现（不当作同一产物）。

### 6.4 R1-5 argv 修复读数（task-14，run `50812407179`，head `162b80b`，含 `d7656b9`）——**六 job 全 success**

- 改动：`commands::extract_document_path`（纯逻辑）+ `take_initial_document`/`read_initial_document`（消费一次语义）；`tauri_shell::run` 启动时解析 argv 存 `InitialDocument` 状态槽；`host_files_initial(state)` 消费一次读盘（读失败 `None`）；Linux 占位分支 `files_initial()` 仍 `None`。
- 单测（`cargo test -p feiye-app`）：17 passed，覆盖 argv 各形态（Windows 绝对/正斜杠/UNC、POSIX 绝对、相对 join cwd、带空格/中文、大小写扩展名、非文档扩展名、`-flag`/空/`.`、无参数、只认首个文档）与槽消费一次/读失败清槽。
- 第 5 次 run **`50812407179`**（`workflow_dispatch`，head `162b80b`，含 `d7656b9` argv 修复）**六 job 全 success**（rust-checks / docs-checks / frontend-checks / browser-smoke / package-windows / package-macos）；r2 Release `v2.0.0-alpha.0-r2` tag 指向 `162b80b`，Windows setup 6,351,004 B sha256 `9f5ced09…b391` 待锋哥真机复验格 6：

| job | 读数 |
|---|---|
| Windows `156813680597` | `TAURI_CHECK_EXIT=0` 35.5s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 104.8s；`ARTIFACT ...\target\release\bundle\nsis\扉页_2.0.0-alpha.0_x64-setup.exe bytes=6351004 sha256=9F5CED093154CE749DAA2A069C07EB243A5A2956961F6E8A847559774078B391`（小写 `9f5ced093154ce749daa2a069c07eb243a5a2956961f6e8a847559774078b391`） |
| macOS `156813681401` | `TAURI_CHECK_EXIT=0` 3s；`TAURI_CLI_EXIT=0`；`TAURI_BUILD_EXIT=0` 61s；`ARTIFACT .../macos/扉页.app/Contents/MacOS/Feiye bytes=14727984 sha256=c388b943321ed7bcd49e8c8c4aacab19160f9d4137c56aeb6b7caf9b47bad9dd`；`ARTIFACT .../dmg/扉页_2.0.0-alpha.0_aarch64.dmg bytes=7243980 sha256=95a4b84a6317b8d83500bc479255a5b7fec66ed32cb3c8db5e71b84c237f0432` |

- **结论**：`tauri::State` / `Builder::manage(InitialDocument)` / `std::env::args()` argv 解析在 Windows/macOS 真壳编译通过（`cargo check` + release build + 出包均 EXIT 0）。
- **未验证（真机）**：`Feiye.exe <某个.md 路径>` → 打开该文档（真机格 6 复验，待锋哥回填）；`host_files_initial` 前端 `initialFile()` 真实握手；相对路径 argv、带空格/中文路径、仅 `-flag` 无文件、读失败等真机边界；macOS `open-file` Apple Event 仍未接（R1-5 后续）。

## 7. Windows/macOS 首次验证步骤（M1 用；当前未执行）

```powershell
# Windows runner / 真机（需 Rust stable + WebView2；WebView2 运行时 Win11 内置）
pnpm install --frozen-lockfile
pnpm build:web
cargo check -p feiye-app --all-targets
pnpm dlx @tauri-apps/cli@2.11.5 build --bundles nsis   # 等价 cargo tauri build（NSIS 最小链）
```

```bash
# macOS arm64
pnpm install --frozen-lockfile
pnpm build:web
cargo check -p feiye-app --all-targets
pnpm dlx @tauri-apps/cli@2.11.5 build --bundles app,dmg
```

> 首次读数（run id / 版本 / 失败原因）必须落 `docs/status/` 或 R1-10 票面，不能把「推上去」当「通过」。

## 8. R3-1 真壳窗口外壳与原生菜单（M3，2026-12-22）

> 对齐基准：旧 `main/index.ts`（窗口选项/menuHandlers）、`main/window-chrome.ts`（WCO/Mica/mac hiddenInset）、
> `shared/app-menu.ts`（菜单唯一模型）、`main/menu-template.ts`（模板/平台分流）、`main/menu-invoke.ts`（role/handler 执行）、
> `shared/editor-command-menu.ts`（31 条编辑器命令）。**菜单/快捷键单表逐字对齐；编辑区 CM6 键位归 R3-2/R3-3/R3-4，不重复。**

### 8.1 文件与接线

| 文件 | 作用 |
|---|---|
| `src/menu.rs`（新，跨平台纯数据） | 菜单单表：`menu_model(platform, state)`（分组/顺序/文案/id/accelerator/勾选态）、`menu_action(id)`（点击 → 事件/动作）、`EDITOR_COMMAND_IDS`（31 条）、`recent_files_from_settings`/`recent_label`、`appmenu_request`/`recent_missing`；单测 11 个（Linux 可跑） |
| `src/menu_runtime.rs`（新，仅 Windows/macOS 编译） | `build_menu`（`tauri::menu` 建 `Submenu`/`MenuItem`/`CheckMenuItem`/`PredefinedMenuItem`）、`handle_menu_event`（`app.emit` 或窗口/缩放动作）、`FullscreenState`/`ZoomState`、`sync_fullscreen` |
| `src/window.rs`（新，跨平台纯常量/数学） | 窗口标题/尺寸/最小尺寸（`扉页`、`1280×860`、最小 `544×480`）与缩放档位 `[-8, 9]`/步长 `0.5`/倍率 `1.2^L`；单测 3 个 |
| `src/window_runtime.rs`（新，仅 Windows/macOS 编译） | `setup_main_window`：`create:false`（当前 config，Rust Host `7b4345d`）走 `WebviewWindowBuilder::from_config` 创建期 chrome（Windows `transparent`+`Mica`；mac `Overlay`+`hiddenTitle`）；`create:true` 回退走运行期调整（标题/尺寸/最小尺寸/居中 + 平台 chrome 尝试） |
| `src/lib.rs` | `run()` 接线：`.setup` 装窗口+菜单、`set_menu`、Windows `hide_menu`、`Resized`→全屏去重；`.on_menu_event` 路由；command 数随票增（R3-2 8 条、R3-7 9 条） |

### 8.2 菜单单表（逐字对齐旧 `shared/app-menu.ts` + `menu-template.ts`）

- **Windows 顶层**：文件／编辑／视图／帮助（与旧 `createAppMenuModel` 非 mac 分支一致；旧 Electron 原生菜单栏隐藏、只留快捷键，可见入口仍是渲染层顶栏下拉）。
- **mac 顶层**：扉页（应用菜单）／文件／编辑／格式／段落／插入／视图／窗口／帮助（旧 `createMacAppMenu` + `EDITOR_MENU_GROUPS` + `createMacWindowMenu`；原生菜单在系统顶栏可见）。
- **分组/条目/顺序/文案**：与旧模型逐条一致（测试 `windows_menu_items_match_old_menu_template_verbatim` / `mac_menu_items_include_app_window_and_editor_groups` 钉住）；mac 文件菜单无「设置…」（挪进应用菜单 `Cmd+,`）；mac 编辑菜单补「粘贴为纯文本」「查找替换…」；mac 视图补「侧栏」「切换亮暗主题」；格式 11 + 段落 12 + 插入 7 条编辑器命令 + `edit.pastePlainText`＝31 条。
- **显式键位（逐字）**：`file.open` `CmdOrCtrl+O`、`file.save` `CmdOrCtrl+S`、`file.save-as` `CmdOrCtrl+Shift+S`、`file.export-html` `CmdOrCtrl+Shift+E`、`file.export-pdf` `CmdOrCtrl+Shift+P`、`view.toggle-fullscreen` win `F11` / mac `Cmd+Option+F`、`app.settings` mac `Cmd+,`、`window.minimize` mac `Cmd+M`；旧模型里无键位的项不自造（设置/搜索工作区/源码/专注/打字机/实际大小/关于/清空最近打开/编辑器命令/侧栏/主题/查找替换/隐藏）。
- **旧 role 项在 Tauri 的落法**：
  - `undo/redo/cut/copy/paste/selectAll/quit/hideOthers/showAll/bringAllToFront` → `PredefinedMenuItem`（原生行为；`PredefinedMenuItem` 不接受 accelerator，旧 Electron role 的默认键位 `CmdOrCtrl+Z`/`Shift+CmdOrCtrl+Z`/`CmdOrCtrl+X/C/V/A`、mac `Cmd+Q`/`Cmd+Alt+H` 由 WebView/CM6 键位表承担；mac 窗口菜单「最小化」改自定义项挂 `Cmd+M`、「缩放」改自定义项切 `maximize/unmaximize`）。
  - `zoomIn/zoomOut/reload/toggleDevTools` Tauri 无预定义项 → 自定义项 + Electron role 默认键位：`view.zoom-in` `CmdOrCtrl+=`、`view.zoom-out` `CmdOrCtrl+-`、`view.reload` `CmdOrCtrl+R`、`view.devtools` `Ctrl+Shift+I`（mac `Alt+Cmd+I`）。
  - **`view.zoom-in` 为何是 `CmdOrCtrl+=`**：旧 Electron role `zoomIn` 默认 `CmdOrCtrl+Plus`，但 Tauri 2.11.6 的 `MenuItem::with_id` 解析的是 `muda::accelerator::Accelerator`（`parse_code` 无 `PLUS`/`+` 键；`CmdOrCtrl++` 也失败），而 `KeyAccelerator` 才支持 `+`，Tauri 未暴露其 setter；故取旧 m1-247 的主路径 `Ctrl+=`（旧 `main/index.ts` 的 `isZoomInInput` before-input-event 兜底）。`Ctrl+Shift+=` 未挂，由 R3-2/R3-3 前端 keydown 补（**待验证**）。
  - `app.hide`（隐藏 扉页）：自定义项、**不挂 `Cmd+H`**（旧 m1-296：Cmd+H 让给「替换」）；点击 `AppHandle::hide()`（macOS-only）。
  - `view.devtools`：`open_devtools`/`close_devtools` 在 tauri 2.11.6 仅 `debug_assertions` 或 `feature = "devtools"` 存在；Rust Host `7b4345d` 已加 `devtools` feature → release 可用（待真机）；未加时 release 为空操作（代码有 cfg 守卫，加不加都能编）。
- **最近打开**：启动时 `commands::settings_snapshot()` 读 `settings.json` 原文 → `recent_files_from_settings` 解析 `recentFiles`（上限 10、非字符串/空串丢弃、Windows 大小写不敏感去重，口径同旧 `packages/host/src/recent-files.ts`）；子菜单空时置灰、「清空最近打开」置灰（旧模型同口径）；条目 id 编码为 `recent.open|<path>`、label 取 basename。**运行期**新增/清空后的菜单重建待设置桥接线（R3-7/R3-11）——本票只做启动态。

**菜单项 id → 事件/动作（旧 `main/index.ts` `menuHandlers` 逐条）**

| 菜单项 id | 点击结果 |
|---|---|
| `file.open` | emit `host://files/open-dialog-requested`（void/null） |
| `file.save` / `file.save-as` | emit `host://files/save-requested` / `host://files/save-as-requested` |
| `file.export-html` / `file.export-pdf` | emit `host://files/export-requested` / `host://files/export-pdf-requested` |
| `edit.search-workspace` | emit `host://search/open-requested` |
| `view.focus-mode` / `view.typewriter-mode` | emit `host://view/focus-mode-requested` / `host://view/typewriter-mode-requested` |
| `file.settings`、`app.settings`、`help.about`、`app.about`、`recent.clear`、`view.source-mode`、`view.toggle-sidebar`、`view.toggle-theme`、`edit.find-replace`、31 条编辑器命令 | emit `host://appmenu/requested` `{ id }`（`app.about`→`help.about`、`app.settings`→`file.settings`，旧 `createMacAppMenu` 复用 `showAbout`/`openSettings`） |
| `recent.open|<path>` | 路径存在 → 读盘 emit `host://files/open-requested`（`HostFileContent`）；不存在/读失败 → emit `host://appmenu/recent-missing` `{ path }` |
| `view.zoom-in` / `view.zoom-out` / `view.zoom-reset` | `Webview::set_zoom`（档位 `[-8,9]` 步长 `0.5` → 倍率 `1.2^L`，钳制同旧 `menu-invoke.ts`） |
| `view.reload` / `view.devtools` | `Webview::reload` / `open_devtools`↔`close_devtools`（`devtools` feature 已由 Rust Host `7b4345d` 加，release 可用；待真机） |
| `view.toggle-fullscreen` | `Window::set_fullscreen(!is_fullscreen)` + emit `host://window/fullscreen-changed` `{ fullscreen }` |
| `app.hide` | `AppHandle::hide()`（macOS；不挂键位） |
| `window.minimize` / `window.zoom` | `Window::minimize` / `maximize`↔`unmaximize`（mac 窗口菜单） |
| 预定义项（撤销/重做/剪切/复制/粘贴/全选/退出/隐藏其他/显示全部/全部置于顶层） | 原生处理（muda 不派发预定义项事件） |

### 8.3 窗口外壳：已对齐项与缺口（Tauri 2.11.6 源码实测）

- **已对齐**：标题 `扉页`；默认 `1280×860`、最小 `544×480`（旧 `SHELL_MIN_WINDOW_WIDTH = 544`）、居中——`window_runtime::create_main_window`（`create:false`，Rust Host `7b4345d` 起）按 `tauri.conf.json` 的 1280×860 / min 544×480 建窗；`create:true` 回退路径在 `setup` 运行期覆盖 1200×800/800×600 占位值。
- **Windows WCO 标题栏缺口**：旧 Electron `titleBarStyle:'hidden'` + `titleBarOverlay`（系统三钮叠在自绘顶栏上，`window-chrome.ts`）；**Tauri 2.11.6 无 Windows 等价 API**——`TitleBarStyle` 仅 macOS（`window/mod.rs` builder `#[cfg(target_os="macos")]`；`set_title_bar_style` 文档「macOS only」；`tauri-utils` 的 `title_bar_style` 文档「The style of the macOS title bar」）。当前保留系统原生标题栏（`decorations` 缺省 true），与旧自绘 WCO 顶栏有可见差异；完全对齐需 `decorations:false` + 渲染层自绘最小化/最大化/关闭按钮 + `data-tauri-drag-region`（旧 CSS 的 `-webkit-app-region` 是 Electron 能力，WebView2/WKWebView 不认）或引入 WCO 插件/升级 Tauri——**属前端 UI + 设计裁定，R3-1 不做，已列 R3-9 视觉差异**。
- **Mica**：旧 `backgroundMaterial:'mica'`（Win11 22H2+ 自判）+ `backgroundColor:'#00000000'`；Tauri 2.11.6 走 `window_vibrancy::apply_mica`（`Effect::Mica`），文档要求窗口 transparent。`create:false`（当前 config，Rust Host `7b4345d`：`transparent: true` + `tauri` feature `macos-private-api`）→ Windows 走 `transparent(true)`+`background_color(Color(0,0,0,0))`+`effects(Effect::Mica)`；mac 由 config 的 `transparent: true` 生效（`tauri-runtime-wry 2.11.4` `with_config` 仅在 `cfg(any(not(macos), feature="macos-private-api"))` 应用；未开 feature 时 mac 忽略且仅 debug `eprintln!`、**不报错**——原 §8.5「mac 会运行时报错」的判断已按源码更正，证据见 §8.6）。`create:true` 回退路径窗口非透明，`set_effects` 尝试应用但可见性**待 Windows 真机验证**。且旧渲染层 Mica 可见还依赖 `readHostBridge()?.shell?.mica === true` 置 `data-mica='on'`（`main.tsx:107`）——Tauri 最小桥 `shell` 仍 undefined（R3-11 接 `shell.mica`/标题栏上报），故即使窗口透明，Mica 样式当前不会生效。
- **mac hiddenInset**：旧 `titleBarStyle:'hiddenInset'`；Tauri 创建期 `TitleBarStyle::Overlay` + `hidden_title(true)`（`create:false` 路径已设）；`create:true` 路径仅运行期 `set_title_bar_style(Overlay)`（`hiddenTitle` 属创建期配置，标题文字隐藏待真机）。
- **Windows 隐藏菜单栏**：`window.hide_menu()`（muda `SetMenu(hwnd, null)`）；Tauri 2.11.6 的 Windows 快捷键走 `msg_hook` 里 `TranslateAcceleratorW(hwnd, menu.inner().haccel(), msg)`，HACCEL 来自 manager 的菜单表、不依赖 `SetMenu` 可见性（`tauri-2.11.6/src/app.rs:2300`）→ 隐藏后快捷键仍生效（**源码推断，待真机**）。Tauri 2.11 无 Electron `autoHideMenuBar`，Alt 不会唤出原生菜单栏（与旧口径一致）。
- **旧 `show:false` + `ready-to-show`**：`create:false` 路径用 `visible(false)` + `on_page_load(Finished)` 时 `show()`（防白闪）；若页面加载事件未到窗口不可见（**待真机**）；`create:true` 路径保持配置的 visible 缺省 true。
- `tauri.conf.json` / `Cargo.toml` 已由 Rust Host 按 R3-1 协调项对齐（见 §8.6）：主窗口 `create:false` + 1280×860 / min 544×480 / `titleBarStyle: Overlay` + `hiddenTitle: true` + `transparent: true`；`tauri` features = `["devtools", "macos-private-api"]`。

### 8.4 前端订阅现状（R3-11 待接；本票只发事件）

- **已能触达**（`tauri-host-bridge.ts` 已订阅）：`host://files/open-dialog-requested`、`save-requested`、`save-as-requested`、`export-requested`、`export-pdf-requested`、`host://search/open-requested`、`host://view/focus-mode-requested`、`typewriter-mode-requested`、`host://files/close-discarded`、`host://files/open-requested`（`files.onOpenRequested`，最近打开一条用）→ 菜单的打开/保存/另存为/导出/搜索/专注/打字机/最近打开可用。
- **尚未订阅**（R3-11 接前端 `appMenu` 桥）：`host://appmenu/requested`（设置/关于/源码模式/侧栏/主题/查找替换/清空最近打开/31 条编辑器命令）、`host://appmenu/recent-missing`、`host://window/fullscreen-changed`。这些菜单点击**已发事件但渲染层当前无监听**（不是假成功，是前端订阅未接）；`host_appmenu_invoke` command 亦未注册（顶栏下拉的 role 类项在 Tauri 下走 `appMenu.invoke`，当前 no-op）。
- 全屏变化：菜单切换 + `Resized` 事件去重后发 `host://window/fullscreen-changed`（Tauri 2.11 无 fullscreen 事件；`WindowEvent::Resized` 触发时机**待真机**）。

### 8.5 验证读数 / 未验证 / 需协调

- **Pod（Linux）实测**：`cargo test -p feiye-app -j 2` → **31 passed**（menu 11、window 3、commands 17；真壳模块不编）；`cargo clippy -p feiye-app --all-targets -j 2 -- -D warnings` → **EXIT 0**；我的 5 个文件 `rustfmt --edition 2024 --check` 全 OK。
- **未编译验证**：`menu_runtime.rs`/`window_runtime.rs` 仅 Windows/macOS 编译；已按 `tauri 2.11.6`、`tauri-utils 2.9.3`、`tauri-runtime 2.11.3`、`muda 0.19.3` 源码逐 API 核对（`MenuItemBuilder`/`CheckMenuItemBuilder`/`PredefinedMenuItem`/`Submenu::with_id_and_items`/`Menu::with_items`/`Emitter::emit`/`WindowEvent::Resized`/`Window::hide_menu`/`set_zoom`/`reload`/`open_devtools`/`set_fullscreen`/`set_effects`/`set_title_bar_style`/`WebviewWindowBuilder::from_config`+`transparent`/`effects`/`title_bar_style`/`hidden_title`/`on_page_load`），真壳编译待第 6 次 run；真机待 R3-10。
- **需 rust-host / Lead 决定**：
  1. ~~`tauri.conf.json` 主窗口~~ **已落**（Rust Host `7b4345d`，§8.6）：`create:false` + `width: 1280` / `height: 860` / `minWidth: 544` / `minHeight: 480` + `titleBarStyle: "Overlay"` + `hiddenTitle: true` + `transparent: true`；`tauri` features = `["devtools", "macos-private-api"]`。**更正**：我原判断「mac 无 `macos-private-api` 加 `transparent: true` 会运行时报错」不成立——`tauri-runtime-wry 2.11.4` 仅 `debug_assertions` 打 `eprintln!`、不报错；开了 `macos-private-api` 后 mac 也真正应用 `transparent: true`（与旧 Electron `#00000000` 同位；未设 `tauri > macosPrivateApi` 配置项）。回退方案：若 mac 真机透明外观不符，删 config `transparent` + 去 `macos-private-api` feature，Windows 仍由 `window_runtime` 的 `#[cfg(target_os="windows")]` 路径设。
  2. ~~`Cargo.toml` 的 `tauri` 加 `features = ["devtools"]`~~ **已落**（Rust Host `7b4345d`）：release 的「开发者工具」菜单项可用（待真机）。
  3. WCO 标题栏方案（8.3）：接受原生标题栏（列 R3-9 视觉差异）或排 R3-2/R3-8 做自绘窗控 + `data-tauri-drag-region` 或引入 WCO 插件（新依赖需裁定）。
  4. R3-11：前端 `appMenu` 桥（`host://appmenu/requested`/`recent-missing`/`fullscreen-changed` 订阅 + `host_appmenu_invoke` command）；R3-7/R3-11：设置写回后重建最近打开菜单；`host_settings_snapshot` 同步注入（首帧 settings/style/platform/mica）。
- **未验证（真机）**：Windows 隐藏菜单栏后快捷键（源码推断 HACCEL 独立）；Mica 可见性（transparent 前提 + `data-mica` 未接）；WCO 差异；mac 原生菜单/红绿灯/标题隐藏；`Resized` 与全屏状态时序；`set_zoom` 倍率换算手感；`on_page_load` show 时序；`recentFiles` 实际设置文件格式；`PredefinedMenuItem` 中文文案与原生行为（撤销/剪切/复制/粘贴/全选/退出/隐藏其他/显示全部/全部置于顶层）；`CmdOrCtrl+=` 与 `Ctrl+Shift+=`；`devtools` release 实际可用（feature 已开）。
- **已知限制**：最近打开运行期不重建（启动态）；`view.source-mode` 等 checkbox 勾选态主进程镜像恒 false（真值在渲染层；Windows 菜单栏隐藏、mac 可见勾选态滞后，R3-11 重建）；顶栏下拉 role 项在 Tauri 下 no-op（R3-11）；`create:false` 路径 `on_page_load` 未触发时窗口不可见（待真机）。

### 8.6 Rust Host 落地：tauri.conf 窗口值 + tauri features（R3-1 协调项）

> 2026-12-22，Rust Host/Platform。写区：`apps/desktop/src-tauri/{tauri.conf.json,Cargo.toml}`；未改 `src-tauri/src/**`。

- `tauri.conf.json` 主窗口：`"create": false`、`width: 1280`、`height: 860`、`minWidth: 544`、`minHeight: 480`、`center: true`、`title: "扉页"`、`titleBarStyle: "Overlay"`、`hiddenTitle: true`、`transparent: true`；未加 `decorations: false`（WCO 缺口仍按 §8.3，留 R3-9/后续裁定）。字段已按 `tauri-utils 2.9.3` `WindowConfig` 核对（`create`、`titleBarStyle`/`overlay`、`hiddenTitle`、`transparent` 均在 schema 内；`titleBarStyle`/`hiddenTitle` 文档为 macOS-only，Windows 忽略）。
- `Cargo.toml`（仅 Windows/macOS target 依赖）：`tauri = { version = "2", features = ["devtools", "macos-private-api"] }`。
  - `devtools`：release 的「开发者工具」菜单项 `open_devtools/close_devtools` 才存在（否则空操作）。
  - `macos-private-api`：**实测证据**（`tauri-runtime-wry 2.11.4` `src/lib.rs:880-895` `WindowBuilder::with_config`）：`#[cfg(any(not(target_os = "macos"), feature = "macos-private-api"))] window = window.transparent(config.transparent);`，且 `#[cfg(all(target_os = "macos", not(feature = "macos-private-api"), debug_assertions))] if config.transparent { eprintln!("The window is set to be transparent but the `macos-private-api` is not enabled...") }`——**未开 feature 时 mac 忽略 transparent、仅 debug 打提示，不报错**；开了才真正把 `transparent: true` 应用到 mac 窗口（旧 Electron `backgroundColor:'#00000000'` 同位）。故与 §8.5 原「不要全局加 transparent」的判断不同：全局 `transparent: true` 在 mac 上不报错，且开了 `macos-private-api` 后两平台共用同一份配置。
  - **`app.macOSPrivateApi: true` 必配**（第 6 次 run 50995122092 实测）：`tauri-build 2.6.3` `manifest.rs` 的 allowlist 检查要求 `Cargo.toml` 的 CLI 托管 feature 与 `tauri.conf.json` 的 `app.features()` 一致——`tauri` 带 `macos-private-api` 而 config 未设 `app.macOSPrivateApi: true` 会报 `The tauri dependency features ... does not match the allowlist defined under tauri.conf.json`。已在 `app` 下补 `"macOSPrivateApi": true`（`tauri-utils 2.9.3` `AppConfig.macos_private_api`，serde `rename = "macOSPrivateApi"`；副作用：`fullScreenEnabled` 偏好为 true，与旧 Electron 透明/Mica 口径一致）。`devtools` 不在 CLI 托管 feature 列表（`AppConfig::all_features()` = tray-icon/macos-private-api/protocol-asset/isolation），不参与 allowlist 比对，无需 config 键。回退方案：删 config `transparent` + `app.macOSPrivateApi` + `Cargo.toml` 的 `macos-private-api`，仅 Windows 由 `window_runtime` 的 cfg 路径设。
- 验证（Pod，-j 2，RUST_TEST_THREADS=2，离线 + USTC 镜像）：`cargo metadata --offline --filter-platform x86_64-unknown-linux-gnu` EXIT 0；`cargo check -p feiye-app -j 2` EXIT 0；`Cargo.lock` 无变化（features 不改 lock）；`cargo fmt --all -- --check` EXIT 0；`cargo clippy --workspace --all-targets -- -D warnings` EXIT 0；`cargo test --workspace` EXIT 0（**239 passed / 0 failed / 0 ignored**：feiye-app 31、export 38 + integration 9、host 23、ipc 38、md-core 89 + 7、browser smoke 1、export 属性 3）。
- 未验证：`create:false` 路径 Windows `transparent(true)`+Mica / mac Overlay+hiddenTitle 的创建期行为与 `on_page_load` show 时序、`hide_menu` 后快捷键、Mica 可见性、WCO 差异——均待第 6 次 run 编译 + R3-10 真机。


## 9. R3-8 文件关联 / 安装 / 卸载 / 升级 / macOS 外壳对齐（M3，2026-12-22，Rust Host/Platform）

> 只读调研：旧 `scripts/win-install/HEHYMD-setup.nsi`（493 行）、`apps/desktop/src/main/index.ts`（单实例/`second-instance`/`open-file`）、
> `main/open-file.ts`、`main/user-data-migration.ts`、`electron-builder.yml` mac 段；Tauri 侧核对 `tauri-utils 2.9.3`、
> `tauri-bundler 2.11.1`（`installer.nsi`、`includes/FileAssociation.nsh`、`macos/app.rs`）、`tauri-build 2.6.3`、`tauri-cli 2.11.5` 源码。
> 写区：`apps/desktop/src-tauri/{tauri.conf.json,Info.plist,installer/hooks.nsh,README.md}`、`scripts/check-r38-installer.*`、`crates/ipc/README.md`；
> **未改 `src-tauri/src/**`**（单实例/`open-file`/`second-instance` 转发是 Rust 代码，待 Frontend R3-2 落码后或本票后续单独提交）。

### 9.1 差距表（旧行为 → Tauri 2 对应 → 状态）

| # | 旧行为（1.12.2 证据） | Tauri 2 对应 | 本票状态 |
|---:|---|---|---|
| 1 | per-user 安装、不提权、`InstallDir = %LOCALAPPDATA%\Programs\Feiye`、允许改目录（NSIS 15-17、98） | `bundle.windows.nsis.installMode: "currentUser"`（Tauri 默认即 currentUser；`RequestExecutionLevel user`） | **已对齐**；**默认目录为 `$LOCALAPPDATA\扉页`**（Tauri 模板 `$LOCALAPPDATA\${PRODUCTNAME}`）≠ 旧 `Programs\Feiye` —— 需自定义模板/目录才有 `installDir` 配置项（Tauri 2.11 无），**未对齐，留后续票**；升级旧 Electron 版不读旧 `InstallDir`（`Software\HEHYMD`）→ 会另装一份（hooks 只写 `Software\HEHYMD\InstallDir` 为新目录） |
| 2 | 不注册开机自启、不写系统级注册表、卸载保留 `%APPDATA%\HEHYMD`（NSIS 15-17、52） | 未写 Run 键；`installMode=currentUser` 只写 HKCU；Tauri 模板卸载仅当用户勾「删除应用数据」才删 `$APPDATA\${BUNDLEID}`（= `$APPDATA\com.hehymd.app`），`HEHYMD` 不删；**无 `deleteAppDataOnUninstall`** | **已对齐**（不动 `%APPDATA%\HEHYMD`）；Tauri 卸载勾选框的 `$APPDATA\com.hehymd.app` 是另一目录（app 不写它），可接受 |
| 3 | Uninstall 注册表键 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\HEHYMD`，DisplayName 扉页 / Publisher 扉页 / DisplayIcon / InstallLocation / UninstallString / QuietUninstallString / NoModify / NoRepair / EstimatedSize（NSIS 218-233） | Tauri 模板 `${UNINSTKEY}` = `...\Uninstall\扉页`（`installer.nsi:78`）；DisplayName/DisplayIcon/DisplayVersion/Publisher/InstallLocation/UninstallString/NoModify/NoRepair/EstimatedSize 由模板写 | **部分**：Publisher=扉页（`bundle.publisher`）、QuietUninstallString 由 hooks 补；**键名 `...\Uninstall\扉页` ≠ 旧 `...\Uninstall\HEHYMD`**（升级同键覆盖依赖此名），`DisplayIcon` 无 `,0`、`InstallLocation` 带引号 —— 需自定义模板，**未对齐，留后续票** |
| 4 | `HKCU\Software\HEHYMD`：`InstallDir`、`Version`（NSIS 222-223；升级链读） | hooks POSTINSTALL 写 `InstallDir`/`Version`；POSTUNINSTALL 整键删 | **已对齐**（新目录值） |
| 5 | 文件关联 ProgID `HEHYMD.md`：`.md` 默认值、ProgID 键 `""`=「扉页 Markdown 文档」`FriendlyTypeName`、`DefaultIcon`、`shell\open\command`；`HEHYMD.md_backup` 备份旧默认（NSIS 237-245、308-350） | `bundle.fileAssociations`：`ext ["md"]`、`name "HEHYMD.md"`、`description "扉页 Markdown 文档"`、`role Editor`、`mimeType text/markdown` → `APP_ASSOCIATE "md" "HEHYMD.md" ...` 写 `.md` 默认 + `HEHYMD.md_backup` + ProgID 键（**无 FriendlyTypeName**） | **已对齐主体**（ProgID/描述/Icon/command）；FriendlyTypeName 未写（Tauri 宏无此项，影响小） |
| 6 | 不抢默认程序：`.md` 默认只在「空或本来就是 HEHYMD.md」时写；否则保留旧默认，只进「打开方式」（NSIS 322-328） | Tauri `APP_ASSOCIATE` **无条件**写 `.md` 默认 | **hooks 修正**：POSTINSTALL 读 `HEHYMD.md_backup`，非空且非本 ProgID → 写回旧默认；卸载 `APP_UNASSOCIATE` 把备份写回 |
| 7 | 「打开方式」显示名：`Software\Classes\Applications\Feiye.exe\FriendlyAppName`=扉页、DefaultIcon、`shell\open\command`、`SupportedTypes .md`；`.md\OpenWithProgids\HEHYMD.md`；MuiCache 清理（NSIS 247-271） | Tauri 无 | **hooks 补全**（POSTINSTALL 写；POSTUNINSTALL 摘 `OpenWithProgids` 值 + 删 `Applications\Feiye.exe` 整键） |
| 8 | `.md\Content Type` = `text/markdown`，旧值备份到 ProgID 下 `ContentTypePrev/PrevSet`（哨兵 `!md-none`），卸载还原（NSIS 273-320、362-410） | Tauri 无 | **hooks 补全**（换用 `.md\HEHYMD.ContentTypePrev*` 值名，因 Tauri 安装段无 ProgID 钩子、卸载 `APP_UNASSOCIATE` 已先删 ProgID 键；语义同旧：只记一次、只在当前值仍为 `text/markdown` 时还原、哨兵→删值） |
| 9 | `SHChangeNotify(SHCNE_ASSOCCHANGED)` 安装与卸载各一次（NSIS 331、418） | Tauri 宏无通知 | **hooks 补全**（`System::Call 'shell32::SHChangeNotify(134217728,0,0,0)'`） |
| 10 | 快捷方式：桌面 `扉页.lnk`、开始菜单 `扉页\扉页.lnk` + `卸载 扉页.lnk`（NSIS 217-220） | Tauri：开始菜单 `startMenuFolder`（已设 `扉页`）+ 主入口；桌面入口默认完成页勾选 | **hooks 补**：POSTINSTALL 建桌面 `扉页.lnk` 与开始菜单 `卸载 扉页.lnk`；POSTUNINSTALL 删 `卸载 扉页.lnk` |
| 11 | 旧名 HEHYMD（1.9.1 及更早）入口清理：`HEHYMD.lnk`、`HEHYMD.exe`、`uninstall-HEHYMD.exe`（NSIS 199-204） | hooks POSTINSTALL 删（只删确指路径） | **已对齐**（仅同 `$INSTDIR`/桌面/开始菜单；旧用户目录 `Programs\HEHYMD` 不迁移，与旧 NSIS 一致） |
| 12 | 装前探测旧版是否在运行（写权限试开 + 错误码 32/33 拦、其他问用户）、探测日志 `%TEMP%\HEHYMD-setup-probe.log`（NSIS 420-493） | Tauri 模板 `CheckIfAppIsRunning`（nsis_tauri_utils） | **未对齐**（行为不同：Tauri 直接提示关闭；探测日志无）—— 留后续票或接受差异 |
| 13 | 卸载删目录守卫：路径长度 ≥4 且目录内仍有 `Feiye.exe`/`HEHYMD.exe` 才 `RMDir /r`（NSIS 329-341） | Tauri 模板 `RMDir "$INSTDIR"`（非递归，只删空目录） | **接受差异**（Tauri 不递归删用户自选目录，更安全）；用户自选目录内安装文件保留 |
| 14 | 卸载器文件名 `uninstall-Feiye.exe`（NSIS 44） | Tauri `uninstall.exe` | **接受差异**（Tauri 模板固定名；无配置项） |
| 15 | 安装器界面简体中文（NSIS 129 `MUI_LANGUAGE "SimpChinese"`） | `bundle.windows.nsis.languages: ["SimpChinese"]`（`displayLanguageSelector` 缺省 false → 不弹语言选择，与旧单语言一致） | **已对齐** |
| 16 | 安装器 PE 版本信息 ProductName=Feiye、Publisher/CompanyName=扉页、Copyright（NSIS 40-51、104-109） | `bundle.publisher`=扉页、`bundle.copyright`；Tauri 模板 VIProductVersion/ProductName 取 productName | **部分**（ProductName 为「扉页」非旧「Feiye」；不阻塞安装） |
| 17 | Windows 单实例锁 + `second-instance`：聚焦已有窗口并打开第二个实例 argv 的文档（`main/index.ts:649-680`，`openPathInWindow`） | **R3-13 已落**：`tauri-plugin-single-instance ~2.4.5`（兼容 tauri ^2.10 / 2.11.6；2.5.x 需 tauri ^2.12 会顶版，故 `~` 钉 2.4.x）；回调 `(app, argv, cwd)` → `unminimize/show/set_focus` 主窗 + `commands::second_instance_document(argv, cwd)`（复用 R1-5 `extract_document_path`）读盘 → `emit host://files/open-requested`（前端 `files.onOpenRequested` 已订阅）；无文档/读失败只聚焦不推空事件；冷启动 `host_files_initial` 不变 | **已实现（见 §10）**；真机二次启动行为待 R3-10 |
| 18 | `RequestSingleInstanceLock` 失败退出；`open-file`（mac，冷启动排队进 `initial`、已就绪直接打开、`preventDefault`）；冷启动初始文件与 argv 共用 `pendingInitialPath`（`main/index.ts:652-668`、`open-file.ts`） | Tauri 2.11 无 `open-file` 事件 API（macOS Apple Event 需 objc/`tauri-plugin-deep-link` 或 `RunEvent::Opened`）；argv 冷启动已由 R1-5 处理 | **macOS `open-file` 未接**（R1-5 后续，本轮不做）；`builder.run` → `app.run` + `RunEvent::Opened` 接线需 `src-tauri/src/**` |
| 19 | 任务栏身份 `app.setAppUserModelId('com.hehymd.app')`（`main/index.ts:695`） | Tauri NSIS 模板 `DeleteAppUserModelId`/`SetAppUserModelId`（BUNDLEID=com.hehymd.app）；可执行文件直接启动时任务栏图标/固定可能按 exe 路径 | **部分**（安装快捷键路径有 AUMID；直接运行 exe 未显式设）—— 留真机观察 |
| 20 | mac 显示名三层：CFBundleDisplayName 扉页、CFBundleName/可执行 Feiye（`electron-builder.yml` extendInfo + 三层名字口径） | `Info.plist` 覆盖：`CFBundleDisplayName=扉页`、`CFBundleName=Feiye`（Tauri 默认即 productName/扉页，显式钉住） | **已对齐**（`src-tauri/Info.plist`，Tauri CLI 自动合并且覆盖默认；`CFBundleExecutable` 仍 `mainBinaryName=Feiye`） |
| 21 | mac 文件关联：`CFBundleDocumentTypes` md + markdown、name Markdown、role Editor（旧 `electron-builder.yml`） | Tauri 由 `bundle.fileAssociations` 生成 `CFBundleDocumentTypes`（ext 为 md 时 `LSItemContentTypes` 推 `net.daringfireball.markdown`）；**本票用 `Info.plist` 显式覆盖为旧两条**（md / markdown、Markdown、Editor、`LSHandlerRank Default`），Windows 仍走 `fileAssociations` 的 NSIS 关联 | **已对齐**（旧口径逐字；注意 `Info.plist` 合并项最后写入，覆盖 `fileAssociations` 派生的同名键——mac 上 `HEHYMD.md` ProgID 名无意义，故 mac 与 win 不同名是刻意） |
| 22 | mac `open-file`：双击 .md/拖 Dock → kAEOpenDocuments（冷启动排队 / 已运行直开） | 见 #18 | **未实现**（同 #18） |
| 23 | mac 最低系统 macOS 13（旧 Electron 45 支持线） | `bundle.macOS.minimumSystemVersion: "13.0"` | **已对齐** |
| 24 | mac 不签名不公证（旧 `identity: null`，ADR-0027） | 未设 `signingIdentity`/`hardenedRuntime`（Tauri 默认 ad-hoc） | **已对齐**（不签名不公证） |
| 25 | mac 标题栏 hiddenInset / Windows WCO/Mica | R3-1（`window_runtime` + tauri.conf `create:false`/`transparent`/`Overlay`/`hiddenTitle` + `macOSPrivateApi`） | 已由 R3-1 落；WCO 缺口仍在（R3-9） |
| 26 | 旧 Electron 安装包不识别 Tauri 安装包（`HEHYMD-setup.nsi` 的探测/卸载器） | 两个安装器并存：同一 `HEHYMD.md` ProgID 后装者覆盖关联；`%APPDATA%\HEHYMD` 共用 | **升级链未对齐**：旧版残留（`Programs\Feiye`、旧 Uninstall 键、旧快捷方式 `扉页.lnk` 同目标/Tauri 同位置可覆盖）由 R4-4 真机升级矩阵验证；需在 R4 决定卸载旧版/共存策略 |

### 9.2 本票落盘

- `tauri.conf.json`：`bundle.publisher: 扉页`、`bundle.copyright`、`bundle.fileAssociations` = `[{ext:["md"], name:"HEHYMD.md", description:"扉页 Markdown 文档", role:"Editor", mimeType:"text/markdown"}]`、`bundle.windows.nsis` = `{installMode:"currentUser", installerHooks:"installer/hooks.nsh", languages:["SimpChinese"], startMenuFolder:"扉页"}`、`bundle.macOS.minimumSystemVersion:"13.0"`。
- `installer/hooks.nsh`（新，NSIS `NSIS_HOOK_POSTINSTALL`/`NSIS_HOOK_POSTUNINSTALL`）：见 §9.1 #4/#6-#11。
- `Info.plist`（新，`src-tauri/Info.plist`，Tauri CLI 自动合并）：见 §9.1 #20/#21。
- `scripts/check-r38-installer.mjs` + `.test.mjs`：静态门禁（tauri.conf/hooks/Info.plist 关键项），防三处漂移。
- `crates/ipc/README.md` §0：已注册 command 清单（R3-2 起 8 条含 `host_outline_build`；R3-7 起 9 条含 `host_files_save_html`）。

### 9.3 验证 / 未验证

- **Pod 静态验证（2026-12-22）**：`node scripts/check-r38-installer.mjs` EXIT 0（`R38_INSTALLER_OK`）；`node --test scripts/check-r38-installer.test.mjs` 2 passed；`peer`/键名按 `tauri-utils 2.9.3` `NsisConfig`（`installMode`/`installerHooks`/`languages`/`displayLanguageSelector`/`startMenuFolder`）、`BundleConfig`（`publisher`/`copyright`/`fileAssociations`）、`MacConfig`（`minimumSystemVersion`）字段逐项核对；hooks 按 `tauri-bundler 2.11.1` `installer.nsi` 的 `NSIS_HOOK_*` 插入点（`!ifmacrodef`）与 `${UNINSTKEY}`/`${VERSION}`/`$INSTDIR` 变量核对；`Info.plist` 合并逻辑按 `tauri-cli 2.11.5` `tauri_config_to_bundle_settings`（`tauri_dir/Info.plist` + `config.macos.info_plist` → `merge_plist`，bundler `create_info_plist` 最后写入覆盖）。
- **未验证（需 runner/真机）**：`makensis` 编译 hooks（第 7 次 run Windows 出包，失败即红）；mac 出包后 `Info.plist` 合并结果与 Finder 关联/冲突（R3-10）；安装/升级/卸载注册表逐项（用 `reg query` 对照 §9.1）、「打开方式」显示扉页、双击 .md 冷启动打开、已有默认程序不被抢、重置默认后卸载还原、`Applications\Feiye.exe` 清账、快捷方式、卸载保留 `%APPDATA%\HEHYMD`、中文界面/中文安装目录（`$LOCALAPPDATA\扉页`）、WebView2 bootstrapper 下载（离线环境行为）。
- **留给后续票**：#1 默认目录/升级读旧目录、#3 卸载键名、#12 装前运行探测、#16 PE 版本信息、#17 Windows 单实例、#18/#22 mac `open-file`、#26 旧版升级策略 —— 需自定义 NSIS 模板（`bundle.windows.nsis.template`）或 `src-tauri/src/**` 代码 + 依赖（`tauri-plugin-single-instance` 评估结论见 #17）。


## 10. R3-13 Windows 单实例与 second-instance argv 转发（M3，2026-12-22，Rust Host/Platform）

> 对齐旧 `main/index.ts:649-680`：`app.requestSingleInstanceLock()` 失败退出；`second-instance` 里恢复/显示/聚焦已有窗口，并用 `extractDocumentPath(argv, workingDirectory)` 取文档 → `openPathInWindow`。

### 10.1 选版与依赖

- **`tauri-plugin-single-instance = "~2.4.5"`**（crates.io 实测）：2.4.5 需 `tauri ^2.10` / rust 1.77.2，兼容当前 `tauri 2.11.6` / `tauri-build 2.6.3`；2.5.x 需 `tauri ^2.12`（会顶版）且 rust 1.90，故 `~` 钉在 2.4.x。2.4.5 的传递依赖：`tokio`/`tracing`（已在 lock）、Windows `windows-sys ^0.60`（已在 lock）、Linux `zbus ^5.9`（仅 Linux 目标；其 `zvariant_derive 5.9.2` 等要 rust 1.87——**仅解析进 lock、本仓 Linux 占位分支不编 tauri/插件**；runner 用 stable 1.100+ 不受影响；若将来在 Linux 编 tauri 需 ≥1.87）。
- 根 `Cargo.toml` `[workspace.dependencies]` 加 `tauri-plugin-single-instance = "~2.4.5"`；`apps/desktop/src-tauri/Cargo.toml` 的 `[target.'cfg(any(target_os = "windows", target_os = "macos"))'.dependencies]` 用 `tauri-plugin-single-instance.workspace = true`。
- `Cargo.lock`：444→**481 包**（+`tauri-plugin-single-instance 2.4.5` 与 zbus/async-* 等 36 个 Linux 传递包；`tauri 2.11.6`、`tauri-build 2.6.3`、`tauri-plugin-dialog 2.7.3` 不变；source 全 canonical crates.io）。

### 10.2 实现

- `src/commands.rs`：新增纯逻辑 `second_instance_document(args, cwd)` = `extract_document_path(args, cwd)` + `files_read`（读失败/无文档 `None`）；单测 `second_instance_document_parses_argv_with_cwd_and_reads`（相对路径按 workingDirectory、绝对路径、带空格/中文、无文档、不存在、`--inspect`/`a.png` 跳过）。
- `src/lib.rs` `tauri_shell`：
  - `handle_second_instance(app, argv, cwd)`：`app.get_webview_window("main")` → `unminimize()` → `show()` → `set_focus()`（旧 `restore/show/focus`）；`second_instance_document` 成功 → `app.emit("host://files/open-requested", HostFileContent)`（既有事件，前端 `tauri-host-bridge.ts` `files.onOpenRequested` 已订阅；不新增事件/command）。
  - `run()` 先注册 `.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| handle_second_instance(app, &argv, &cwd)))`（插件在二次实例 setup 里通知单例后 `exit(0)`；Windows 走命名互斥体 + `WM_COPYDATA` 传 `cwd|args`，macOS 走 Unix socket + `RunEvent::Exit` 清理；插件源码 2.4.5 `platform_impl/{windows,macos}.rs` 核对）。
  - 冷启动路径不变：`std::env::args()` + `current_dir()` → `InitialDocument` → `host_files_initial` 消费一次（R1-5）。
- 未新增/修改 52 条 command 与 18 条 event 常量；R3-13 时 `REGISTERED_COMMANDS` 仍 8 条（R3-7 后为 9 条，见 §11）。

### 10.3 验证 / 未验证

- **Pod（2026-12-22，-j 2，RUST_TEST_THREADS=2，USTC 镜像离线）**：`cargo check -p feiye-app -j 2` EXIT 0（Linux 占位分支不编插件；lock 解析成功）；`cargo metadata --offline --filter-platform x86_64-unknown-linux-gnu` EXIT 0；`cargo fmt --all -- --check` EXIT 0；`cargo clippy --workspace --all-targets -- -D warnings` EXIT 0；`cargo test --workspace` EXIT 0（**246 passed / 0 failed / 0 ignored**：feiye-app 38、export 38+9、host 23、ipc 38、md-core 89+7、browser smoke 1、export 属性 3）。
- **未验证（真壳/真机，不伪造）**：第 8 次 run 的 Windows/macOS 真壳编译与出包（插件 + 回调代码仅 Win/mac 编译；插件源码 API 已核对：`init(|&AppHandle, Vec<String>, String|)`、`Emitter::emit`、`Manager::get_webview_window`、`Window::unminimize/show/set_focus`）；真机二次启动：不新开窗、已有窗口从最小化恢复并聚焦、argv 文档被打开（`host://files/open-requested` 前端已订阅）；无参数二次启动只聚焦；冷启动 `Feiye.exe <path.md>` 不回归；macOS 二次启动（Unix socket）与 `open`/Finder 的 `open-file`（R1-5 仍不接，`RunEvent::Opened` 待后续）；插件 `WM_COPYDATA` 传参 `cwd|args` 对含 `|` 路径（Windows 文件名非法字符，实际不会出现）与超长 argv 的边界。


## 11. R3-7 裁定与落盘（M3，2026-12-22，Rust Host/Platform）

> 依据：R3-7 差距分析（Lead 2026-12-22 裁定）。写区：`src-tauri/src/**`、`README`、`crates/ipc/README`；未动 PDF/DOCX/journal/close/settings。

### 11.1 做 (d)：`host_files_save_html`（导出 HTML 原生另存为）

- 旧口径（`main/file-bridge.ts:108-129` `saveHtmlDocument`）：标题「导出 HTML」、建议名 `suggestedName`、过滤器 `HTML 文件 (*.html, *.htm)`、取消 → `null`、选中 → `writeTextAtomic`、返回 `{ name, path }`（派生文件不带 `mtimeMs`）。
- Rust：`commands::write_export_html(path, html)`（`fye_host::files::write_atomic` 原子写 + `HostFileRef { name, path, mtime_ms: None }`，单测覆盖写盘/覆盖/无 mtime/父目录缺失报错）；`tauri_shell::host_files_save_html(app, input: FilesSaveHtmlInput)` 弹保存框（`set_file_name(suggestedName)` + `add_filter("HTML 文件", &["html","htm"])`）→ `into_path` → `write_export_html`；入参走 ipc-contract `{ input: HostHtmlSaveInput }`（前端 `tauri-host-bridge.ts` 的 `files.saveHtml` 已按 `{ input }` 调，R3-2 前已备）。`generate_handler!` 8→9；`REGISTERED_COMMANDS` 8→9（`host_files_save_html` = 既有契约 #5，不新增 52 之外 command）；`host_files_export_pdf` **不注册**。
- TS 侧：`services/index.ts` Tauri 分支 `exportHtml` 从 `createBrowserExportHtml()`（下载降级）切 `createHostExportSink(files)`（Frontend 落，另票/本轮由 Lead 转）；导出渲染仍 TS `@md-studio/export`（ADR-0004 A），Rust 只问路径+写字节。
- 验证（Pod，-j 2，RUST_TEST_THREADS=2，USTC 镜像离线）：`cargo test -p feiye-app`（38→39？以实际读数为准）、workspace fmt/clippy/test 绿（见提交信息/Lead 回填）；真对话框（保存/取消/HTML 过滤/中文名/覆盖确认）待 R3-10 真机。

### 11.2 R3-7 不判/延后（Lead 2026-12-22 裁定，beta.1 用 localStorage 后端）

| 项 | 结论 | 理由 / 归属 |
|---|---|---|
| 设置完整迁移（v1/v2→v3、逐字段归一/夹范围/`partial`、旧 `md-studio` 目录迁移、`%APPDATA%\HEHYMD\settings.json`） | **不判/延后 R4-1** | `crates/host/settings.rs` 仅 M0 最小版；M3 beta 用 localStorage 后端（`createSettingsRuntime` 无 settings 桥 → backend=localStorage），可用但位置/迁移不符旧 |
| 首帧同步注入（settings snapshot / platform / mica） | **不判/延后 R1-9 + R4-1** | 旧 `sendSync`；Tauri invoke 异步；`host_settings_snapshot` 已注册但前端未用；候选 `initialization_script` 只读启动对象未做；`shell.mica` 未接 |
| 崩溃恢复 journal（`%APPDATA%\HEHYMD\journal.json`、read/write/clear/flush、恢复横幅、exit-flush、丢弃） | **不判/延后 R4-1** | Tauri `journalBridge=null`；4 条 journal command 未注册；`crates/host` 无 journal 模块；旧 `journal.json` 不读；M3 只回归 renderer 侧投影/exit-flush 单测 + 浏览器腿 |
| 关窗未保存确认（`host://close/prompt`/`host_close_answer`/close-confirm 三选一） | **不判/延后**（R3-7 后续/R3-11 或单列） | Tauri `closeConfirm=UNAVAILABLE_CLOSE_CONFIRM`；`host_close_answer` 未注册；需 `RunEvent::WindowEvent::CloseRequested` + 事件/命令 + 前端 close 桥 |
| 导出 PDF/打印（WebView2 `PrintToPdf` / WKWebView `createPDF`） | **不判/延后 R1-4 + R4** | R1-4 打印探针未做；`exportPdf=null`；`host_files_export_pdf` 不注册；打印/分页/字体/宽表未验证 |
| 导出 DOCX | **不判** | 旧 1.12.2 无 DOCX 导出（旧 `packages/export/src`、`renderer/src/services` grep `docx` 0 命中）；票面「HTML/PDF/DOCX」的 DOCX 项按「不判：旧基线无此能力」 |
| 多窗口 `host://settings/changed` | **不判** | 当前单窗口，无多窗口需求 |
| 导出 HTML 内容对齐 | **M3 可验** | TS `@md-studio/export` 生产（ADR-0004 A）；R3-9 视觉/导出等价 + 真机样张；Tier 2 归 M4 |
| 自动保存（有路径文档） | **M3 可验** | renderer `createAutosave` + `host_files_save`（已注册）；未命名不自动存（与旧一致） |
| 主题 token 单源/亮暗/排版/设置运行时 | **M3 可验** | TS `themes` 未改；设置运行时 localStorage 后端；R3-6/R3-9 浏览器+e2e + R3-10 真机 |

> **R4-1a（2026-12-23）已落**：设置完整迁移、首帧同步注入、journal 四项（上表前三行）——见 §12；多窗口 `settings.changed` 仍不判/延后（单窗口），关窗确认/PDF/DOCX 不变。

### 11.3 未验证

- 第 9 次 run 的 Windows/macOS 真壳编译（`host_files_save_html` 仅 Win/mac 编；`FilesSaveHtmlInput` 反序列化 + `blocking_save_file` + `write_export_html`）；真机：导出 HTML 弹保存框/取消/HTML 过滤/中文名/覆盖确认/导出文件内容与旧一致（R3-10）；`exportHtml` 切 `createHostExportSink` 后的 Tauri 端到端（Frontend 落 TS 后一起验）。
- 未落：settings 最小桥 (e)（Lead 裁定暂不做）、journal/close/PDF/DOCX（见 §11.2）。

## 12. R4-1a settings/journal Rust 完整语义 + 首帧 boot 注入（M4，2026-12-23，Rust Host/Platform）

> 依据：M4 开工裁定 ①（`docs/status/r4-decisions.md`）与 `R4-1a` 拆分（`docs/status/r4-readiness.md` §1.2）。写区：`crates/host/src/{settings,journal,lib}.rs`、`apps/desktop/src-tauri/src/{commands,lib,window_runtime}.rs`、本 README。**未动** `crates/ipc/**`（52 command / 18 event 不变）、`apps/desktop/src/**`（Frontend 落 TS 桥）、`tests/**`、`docs/tickets/**`、根配置/CI。
> 说明：`window_runtime.rs` 只加 `setup_main_window(app, boot_script)` 参数与建窗链 `initialization_script`（Tauri 2.11.6 的 `initialization_script` 只存在于 `WebviewWindowBuilder`，无运行期 setter；`create:false` 主窗由本模块在 `setup` 里建）。

### 12.1 `crates/host/src/settings.rs`（对齐旧 `packages/host/src/{settings,settings-file}.ts` + `main/user-data-migration.ts`）

- **纯函数**：`parse_settings_report(raw, platform)` / `parse_settings` / `serialize_settings` / `default_settings_for` / 夹范围（`clamp_sidebar_width`/`clamp_editor_font_size`/`clamp_autosave_interval`）/ `normalize_style`/`normalize_theme_mode`/`normalize_recent_files` / `SettingsProblem`（`ok|empty|corrupt|unsupported-version|migrated|partial`，`as_str()` 同旧字面量）。`serialize_settings` 键序与旧 `JSON.stringify` 一致（整数值不带 `.0`；`lastOpenDirs` 只写有值的栏）。
- **版本迁移**：`SETTINGS_VERSION=3`；v1 → 侧栏保留、新增项默认；v2 → 只把 `editor.fontSize=15` 读成 16（其余逐项保留）；v2 带坏字段 `partial` 优先于 `migrated`；v3 的 15 合法；`version` 缺失/不认识 → `unsupported-version`。
- **逐字段归一/夹范围**：侧栏宽 `[200,560]`（非有限/缺 width 按皮+平台默认：win settings 280 / outlook 300、mac 240）；字号 `[12,24]`；自动保存间隔 `[500,60000]`；`theme` 只认 light/dark/system；`style` 只认 settings/outlook；`recentFiles` 去重（`\`→`/`+小写）丢空/非字符串、截 10；`lastOpenDirs` 空白串/非字符串丢该栏。缺键＝默认（不算坏数据），键在场且类型不对＝`partial`（含缺整组/缺 `theme` 的旧 `!isRecord`/`normalizeThemeMode !== value` 口径）。
- **损坏保留**：`read_raw` 不写盘；坏 JSON/非对象 → `corrupt` + 默认值；非 UTF-8 → `raw=None` + `corrupt`；读不了的路径（目录/无权限，旧 `readTextFileSync` 吞错）→ `empty` + 默认值，不抛、不挡启动。
- **启动迁移**：`JsonFileSettings::migrate_if_needed()`（旧 `createSettingsFileStore`）——`migrated` 读入后立刻原子写 v3，迁移写失败不抛；v3 缺新键读入不回写（保留旧字节）。
- **读诊断**：`read_report()` = 旧 `host:settings:read`：`raw` = 归一后序列化（恒 `Some`，含损坏/无文件时回退默认值），`problem` = 本次读诊断（非 UTF-8 → corrupt；无文件/空文件 → empty）。
- **写**：`SettingsStore::write_raw` = 旧 `applySettingsPayload`：`corrupt`/`unsupported-version` 拒绝（错误文案 `设置内容无法解析，已保留原设置`，磁盘原值不动）；其余（含 empty/migrated/partial）归一后原子写，返回归一后原文。`write_raw` 的 parse 用缺省 win32（旧 `applySettingsPayload` 不传 platform），再按本后端平台夹一次宽度（旧 `store.update` 合并链；incoming 已有限，正常路径逐值不变）。
- **平台轴**：`JsonFileSettings::with_platform("darwin"|"win32")`（缺省 win32，`linux` 同 win）；app 层 `settings_store()` 传 `platform_name()`。
- **旧 `md-studio` 目录迁移**：`migrate_legacy_user_data(app_data_root)`（默认 `HEHYMD`/`["md-studio"]`/`["settings.json","journal.json"]`）：只复制白名单两文件；旧有新没有才复制；两边都有保留新值（`skipped`）；旧目录只读不删不改名；单文件失败记 `failed` 不抛；幂等。`app_data_root()` = Windows `%APPDATA%`、mac `~/Library/Application Support`；`app_data_dir()` = 根下 `HEHYMD`（数据目录不变）。
- **API 兼容**：`SettingsStore` trait（`read_raw`/`write_raw`/`snapshot`）与 `JsonFileSettings::new/path` 保留；新增 `with_platform`/`platform`/`read_report`/`migrate_if_needed`。`snapshot()` 仍返回文件**原文**（`host_settings_snapshot` 不坏；boot.settings 取的就是它）。
- 单测（`cargo test -p fye-host`）：45 passed（settings 19 + journal 8 + 既有 files/search/watch/lib 18）；覆盖默认/键序往返/夹取/归一/v1/v2→v3/partial 各坏字段/损坏保留/迁移落盘/平台轴/读诊断/写拒绝/非 UTF-8/目录路径/旧目录迁移幂等与自复制防御。

### 12.2 `crates/host/src/journal.rs`（对齐旧 `journal.ts` + `journal-file.ts`）

- `JOURNAL_VERSION=1`、`JOURNAL_FILE_NAME="journal.json"`；`JournalEntry{id,name,pathHint?,text,savedText,updatedAt}` 与 `crates/ipc/src/types.rs::JournalEntry` 同形（app 层映射）；`to_json_value`/`from_json_value` camelCase、`pathHint` 缺省不写。
- `parse_journal` 不抛：空/坏 JSON/非对象/版本不认识 → 空 journal；单条坏只丢那条；`id` 非空字符串、`text` 字符串是硬条件；`name` 空 → `未命名.md`、`pathHint` 空省略、`savedText` 非字符串 → `""`、`updatedAt` 非有限/非数字 → 0。
- `serialize_journal` 键序 `version,entries`、条目 `id,name,pathHint?,text,savedText,updatedAt`（整数值不带 `.0`，同旧 `JSON.stringify`）；`upsert_journal_entry`/`remove_journal_entry`/`pending_recoveries` 同旧。
- `JsonFileJournal::{read,write,write_entries,clear}`：读失败/损坏当空；写 = 父目录自建 + `files::write_atomic` 原子写；`write_entries` 走旧 `writeJournalPayload` 同一份 parse 归一（坏条丢、缺省兜底）；`clear` 写空状态 `{"version":1,"entries":[]}`；写失败只丢兜底（app 层吞错，不抛给渲染层）。
- 单测（`cargo test -p fye-host`）：8 个（形状/空与坏输入/坏条逐条/序列化键序往返/增删与恢复名单/文件读写无临时文件/损坏与 clear/entries 归一）。

### 12.3 注册 7 条 command（9→16，不新增 52 之外 command）

| command | 入参（Tauri 按名） | 返回 | 语义 |
|---|---|---|---|
| `host_settings_read` | — | `{ raw: string\|null, problem }` | 旧 `host:settings:read`：raw=归一后原文，problem=读诊断 |
| `host_settings_write` | `{ raw: string }` | `string` | 旧 `applySettingsPayload`：归一原子写、返回归一原文；坏载荷 reject（磁盘保留原值） |
| `host_settings_flush` | `{ raw: string }` | `()` | 退出兜底写；坏载荷/写失败吞掉（旧 send 无回执） |
| `host_journal_read` | — | `JournalEntry[]` | 旧 `journal.read()`；损坏/空 → `[]` |
| `host_journal_write` | `{ entries: JournalEntry[] }` | `()` | 旧 `writeJournalPayload`：坏条丢、写失败只丢兜底 |
| `host_journal_clear` | — | `()` | 旧 `journal.clear()`：写空 journal |
| `host_journal_flush` | `{ entries: JournalEntry[] }` | `()` | 与 write 同一份归一/落盘（单向退出兜底） |

- `REGISTERED_COMMANDS` 9→16；`generate_handler!` 同步 16 条；`crates/ipc` 未改（52/18 不变）。`host_shell_report_titlebar` 未注册（R4-1c）。
- 入参与 Frontend `28f858a` 桥对齐：`host_settings_write/flush` 用 `{ raw }`、`host_journal_write/flush` 用 `{ entries }`。
- `host_settings_snapshot` 保留（既有契约；boot.settings 与之同源）。

### 12.4 同步首帧注入（M4 裁定 ①）

- 形状：只读 `window.__FEIYE_BOOT__ = { platform: 'win32'|'darwin'|'linux', settings: string|null, mica: boolean }`；`platform` 用 `std::env::consts::OS` 映射（`windows`→`win32`、`macos`→`darwin`、其余→`linux`，与 `platform_name()` 同一处）；`settings` = 启动瞬间 `settings_snapshot()` **原文**（`null` = 没有配置文件；前端 `parseSettings` 归一后消费）；`mica` 见下。
- 注入：`run()` 先做旧目录迁移 → 取启动快照 → 生成脚本；`setup` 调 `window_runtime::setup_main_window(app, Some(&boot_script))`，`create:false` 建窗时链 `WebviewWindowBuilder::initialization_script(script)`（Tauri 2.11.6 源码 `webview_window.rs:945`；`init.js` 之外无运行期 setter）。脚本在页面脚本前执行，形状 `Object.defineProperty(window, "__FEIYE_BOOT__", { value: Object.freeze({...}), writable: false, configurable: false, enumerable: true })`（只读；值由 `serde_json::to_string` 转义，`settings` 原文里的引号/反斜杠/控制字符/中文安全）。
- `mica` 口径：**先恒 `false`**。旧 `MICA_ARGV_FLAG` = `win32 && Windows build >= 22621`（`main/window-chrome.ts`）；Rust `window_runtime` 当前对 Windows 无条件尝试 `Effect::Mica`（无 build 判定，且 Mica 可见性依赖前端 `data-mica='on'`，未真机验证）——不等价，不冒充「Mica 实际生效」，故 boot.mica 恒 false；真机确认后按实际回填（R4-1c/真机格）。
- `create:true` 回退路径（当前配置固定 `create:false`）窗口由 Tauri 按配置创建、无创建期 builder 挂脚本，不注入 boot；切回 `create:true` 前须另找注入点。
- 启动顺序：旧 `md-studio` 目录迁移（幂等）→ 取 `settings_snapshot()` 原文 → 生成 boot 脚本 → 建窗注入；`host_settings_snapshot` 仍可读同一原文。
- 单测（`cargo test -p feiye-app`）：`boot_payload_and_script_are_json_safe_and_read_only` 覆盖形状、`Object.defineProperty`/`Object.freeze`、`settings` 含引号/反斜杠/换行/中文的 JSON 往返、`settings=None`、`mica=false`、Linux 无数据目录时 `initial_boot_script()` 的 null 快照；`legacy_user_data_migration_from_app_root` 覆盖旧目录迁移；`settings_*`/`journal_*` 覆盖命令面。

### 12.5 验证读数（Pod，-j 2，RUST_TEST_THREADS=2）

- `cargo test -p fye-host -j 2`：**45 passed / 0 failed**（0 ignored；另 0 个 doctest）。
- `cargo test -p feiye-app -j 2`：**45 passed / 0 failed**（0 ignored；另 0 个 doctest）。
- workspace 全量 `cargo test --workspace -j 2`、`cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings` 读数见提交后回填/Lead 记录（本 Pod 无 tauri 目标编译；`window_runtime.rs`/`lib.rs` 的 Win/mac 分支仅静态核对 Tauri 2.11.6 源码 API）。
- 未验证（不伪造）：真壳首帧（`initialization_script` 是否在页面脚本前执行、`data-theme`/`data-style`/`data-platform` 不闪）→ Windows/macOS runner + 真机；`%APPDATA%\HEHYMD` 真盘读写与旧 `md-studio` 真目录迁移 → 真机；Windows `Effect::Mica` 与 `build>=22621` 判定 → 真机；`host_settings_read/write/flush`、`host_journal_*` 的真壳 invoke 握手与退出 flush → runner/真机；mac `~/Library/Application Support/HEHYMD` → 真机。
- 未落/待办：`crates/host/README.md` 映射表（R4-1a 行）与 `crates/ipc/README.md` 注册表未改（不在本票 Rust 写区）；票面 Notes/遗留由 Lead 回填（`docs/tickets/**` 为 Lead 写区）。

## 13. R4-1b 第一批：附件 + asset 白名单/URL Rust + 4 命令（M4，2026-12-23，Rust Host/Platform）

> 依据：Lead R4-1b 第一批派工（附件 + assets 白名单/asset-url，为 R4-2 `md-asset://` 铺路）。写区：新 `crates/host/src/{attachment,asset_roots,asset_url}.rs`（+`lib.rs` mod）、`apps/desktop/src-tauri/src/{commands,lib}.rs`、本 README、`crates/host/README.md`；另 `crates/host/Cargo.toml` 加 `chrono`（+`Cargo.lock` 仅 fye-host 依赖行 +1；根 `Cargo.toml` 未改）。**未动** `crates/ipc/**`（52/18 不变）、`apps/desktop/src/**`（TS 桥归 R4-1b TS）、`tests/**`、`docs/tickets/**`、根配置/CI。**`md-asset://` 协议注册/读文件不在本批（R4-2）**。

### 13.1 `crates/host/src/attachment.rs`（旧 `attachment-policy.ts` + `main/attachments.ts`）

- **纯规则**：`attachment_directory_of`（文档同目录 `assets/`；未保存/非 Windows 绝对路径 → `None`，不落游离文件）、`attachment_extension_from_mime`（png/jpeg|jpg/webp/gif，判不出一律 png）、`attachment_extension_from_file_name`（拖拽腿严格：认不出 `None`，不套兜底）、`is_attachment_file_name`、`attachment_timestamp`/`attachment_base_name`/`attachment_file_name`（`image-YYYYMMDD-HHmmss-n.<ext>`，**本地时间**，非法时间/序号 `None`）、`escape_attachment_path_segment`（`% # ? ( ) [ ] < > " ' ` | \ ^ { }`、空白、控制字符百分号编码；中文原样）、`attachment_link_syntax`（`[原名](assets/转义)`；方括号转义；`src` 可传实际落盘名）、`plan_attachment`（存在性递增绝不覆盖、试满 `DEFAULT_MAX_ATTEMPTS=1000` 放弃、显式 `extension` 优先于 MIME）、`plan_named_attachment`（保留原名、重名 `-2` 起递增、无扩展名 `LICENSE-2`、空/`..`/含分隔符 → `None`）。
- **写盘**（旧 main/attachments.ts 的 Rust 对应，host 侧唯一写盘点）：`write_attachment`（字节腿：`file_name` 非空走原名附件腿，否则图片腿）、`import_attachment`（拖入复制：图片腿扩展名从源文件名取、认不出 `Failed`；附件腿保留原名；源文件不移动）、`AttachmentOutcome` 三态 `Written{path,src,byteLength}`/`Unsaved`/`Failed{reason}`（文案逐条对齐旧 `failed` 原因：空字节、未保存、目录建不出来、写/复制失败、源读不到、空源、扩展名不支持等）；附件腿「临时名 → 改名」原子落盘、失败清理临时文件，图片腿直接写（同旧）。**fs 经 `AttachmentFs` 抽象**（生产 `RealAttachmentFs`；单测注入内存假盘——规则只认 Windows 绝对路径，Linux Pod 不能拿真路径跑；旧仓同样依赖注入单测）。
- **剪贴板读图**：`read_clipboard_image()` 明确返回 `Err`（平台 Win32 DIB→PNG / macOS NSPasteboard+NSImage→PNG 未接；不返回 `Ok(None)` 冒充「剪贴板里没有图片」；前端 `App.tsx` 已对 rejection 静默降级）。

### 13.2 `crates/host/src/asset_url.rs` + `asset_roots.rs`（旧 `asset-url.ts` + `asset-roots.ts` + `windows-path.ts` 消费面子集）

- `asset_url`：`ASSET_SCHEME="md-asset"`；`asset_base_url`（盘符小写/反斜杠转 `/`/逐段 `encodeURIComponent`/目录尾 `/`/盘根不吞分隔符；UNC、设备路径、相对路径 → `None`）；`asset_url_to_path`（严格反解：`%2e%2e`/`%2F`/`%5C`/空段/非法 `%` → `None`；query/fragment 忽略；盘符大写）；`resolve_local_asset_url`（`http(s):`/`data:`/`blob:` 透传；`file:`/其它 scheme → `None`；相对地址按 `new URL(relative, base)` 口径解析：逐段 URL 路径编码、`.`/`..` 归一、越出文档目录 → `None`；未保存文档 → `None`）；`asset_root_key`（文档目录比较键）。
- `windows-path.ts` 子集（`pub`）：`dir_name`/`base_name`/`is_windows_absolute_path`/`is_long_path`/`join_windows`/`to_file_key`/`to_long_path`（≥260 UTF-16 码元加 `\\?\`、UNC 转 `\\?\UNC\`）；其余导出留后续。
- `asset_roots`：`AssetWhitelist::{new(const),sync,roots,allows}`（整体替换；按文档目录去重；大小写/分隔符不敏感；子目录放行、同前缀兄弟目录不放行；盘根文档只开该盘；未保存/UNC 不产生根；空列表全 404）；`resolve_asset_request`（`asset_url_to_path` + 白名单 → 绝对路径，否则 `None`=404）。

### 13.3 注册 4 条 command（16→20，不新增 52 之外 command）

| command | 入参（Tauri 按名） | 返回 | 语义 |
|---|---|---|---|
| `host_attachment_save` | `{ input: AttachmentWriteInput }`（`bytes: number[]`，前端 `Array.from(bytes)`） | `AttachmentWriteResult` | 字节/附件落盘三态；失败走 `failed` 不 reject |
| `host_attachment_import` | `{ input: AttachmentImportInput }` | `AttachmentWriteResult` | 拖入盘上文件复制成附件（源留在原地） |
| `host_attachment_read_clipboard_image` | — | `ClipboardImage \| null`（当前 reject 明确错误面） | 平台剪贴板读图未接线；不冒充 `null` |
| `host_assets_sync` | `{ docPaths: string[] }`（平铺，对齐契约 #19 `docPaths: string[]`） | `()` | 单向整体替换 `md-asset://` 白名单（`Mutex<AssetWhitelist>` 常驻；R4-2 协议读） |

- `REGISTERED_COMMANDS` 16→20、`generate_handler!` 同步 20 条；`host_attachment_save/import` 入参 `{ input }` 与 Frontend `tauri-file-service.ts` 已写调用一致；`host_attachment_read_clipboard_image` / `host_assets_sync` 的 TS 桥由 R4-1b TS 接（当前 `tauri-host-bridge.ts` 的 attachment/assets 组仍 undefined）。`host_shell_report_titlebar` 仍未注册（R4-1c）。
- app 层 `commands::{attachment_save, attachment_import, attachment_read_clipboard_image, assets_sync, asset_whitelist_roots, resolve_asset_request_now}`；host 三态/扩展名/kind 映射到 `fye_ipc` 类型（`attachment_write_result` 单测逐字段核 `kind`/`byteLength` 等）。

### 13.4 验证读数（Pod，-j 2）

- `cargo test -p fye-host -j 2`：**69 passed / 0 failed**（`asset_url` 5 + `asset_roots` 8 + `attachment` 11 + 既有 45）。
- `cargo test -p feiye-app -j 2`：**50 passed / 0 failed**（新增 `attachment_outcomes_map_to_ipc_shape`、`attachment_save_failure_faces_without_touching_disk`、`attachment_import_failure_faces`、`attachment_read_clipboard_image_is_explicit_error`、`assets_sync_rebuilds_global_whitelist_and_resolves_requests`）。
- `cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。**未跑 workspace 全量**（Lead 口径：Rust Core 2 在跑 md-core；本批只跑 fye-host/feiye-app）。
- 依赖：`crates/host/Cargo.toml` 加 `chrono = { version = "0.4", default-features = false, features = ["clock", "std"] }`（本地时间文件名；`Cargo.lock` 仅 fye-host 依赖行 +1；根 `Cargo.toml` 未改）。

### 13.5 未验证 / 票尾（不伪造）

- 真壳 `Vec<u8>` / `Array.from(bytes)` 二进制往返（Tauri 2 序列化形态）→ runner/真机；`host_attachment_save/import` 真壳 invoke 握手。
- 真实 `assets/` 落盘、原子 rename、权限/磁盘满/只读目录、长路径（`to_long_path` 未接进附件写盘；旧 main 同样直接 `writeFile(absolutePath)`）→ 真机；单测只在 `AttachmentFs` 假盘上验规则/字节往返。
- 拖入路径（`pathForFile`/`onDragDropEvent`）→ R4-1b TS/真机；`host_attachment_read_clipboard_image` 平台腿（Win32/macOS）→ R4-1b 后续/真机。
- `host_assets_sync` 的 TS 桥（`tauri-file-service.ts` 目前未发）→ R4-1b TS；`md-asset://` 协议注册/真机 `<img>`/导出 fetch → R4-2。
- `chrono` 为新增直接依赖（已在 lock 中，经网络拉取成功）；若 CI 离线缓存缺 `chrono`/`iana-time-zone`/`num-traits` 需预热（本 Pod 实测联网可拉取）。
- 票尾 Notes 由 Lead 回填（`docs/tickets/**` 为 Lead 写区）；`host_attachment_read_clipboard_image` 的「未接线错误面」与 `host_assets_sync` 的 TS 桥登记见本节。

## 14. R4-2b 行级搜索后端 + `host_search_start/cancel` + `host://search/batch`（M4，2026-12-23，Rust Host/Platform）

> 依据：P1 裁定 **A-2 保旧**（`docs/status/r4-2-search-targets.md` §5）——Tauri 跨文件搜索保持旧 1.12.2 行级原文（`scanTexts`），不消费 `collect_search_targets`、不读 `fye-md-core`、不加 `fye-md-core` 依赖；browser/e2e 腿仍走 TS `scanTexts`。写区：`crates/host/src/search.rs`、`apps/desktop/src-tauri/src/{commands,lib}.rs`、本 README、`crates/host/README.md`；**未动** `crates/md-core/**`、`apps/desktop/src/**`、`crates/ipc/**`（52 command / 18 event 不变）、`tests/**`、`docs/tickets/**`、根配置/CI。

### 14.1 `crates/host/src/search.rs`（旧 `search-engine.ts` + `search-node.ts` + `compileMatcher` 语义）

- **定数**：`SEARCH_MAX_HITS=1000`、`SEARCH_MAX_MATCH_FILES=200`、`SEARCH_PROGRESS_EVERY=500`、`SEARCH_BATCH_SIZE=50`、`SEARCH_BINARY_SNIFF_CHARS=8000`、`SEARCH_MAX_FILE_CHARS=10_000_000`、`SEARCH_MAX_PREVIEW_CHARS=500`、`SEARCH_PREVIEW_CONTEXT=100`、`MAX_SEARCH_DEPTH=12`、`IGNORED_DIRECTORIES`（旧 15 项）。
- **引擎入口**：`scan_texts(files, query, &ScanTextsOptions, emit)`（旧 `scanTexts`；同步、`emit: impl FnMut(SearchEvent)`）；`scan_workspace(root, query, &options, emit)` = `collect_search_files` + `scan_texts`；`SearchFileInput { path, size, read }`（`read` 惰性闭包，失败 = 跳过该文件）；`ScanTextsOptions`（缺省 = 上述定数；`generation`、`should_continue` 可注入）；`SearchEvent`（`Batch`/`Progress`/`InvalidQuery`/`Cancelled`/`Done`，与 `fye_ipc::search::SearchEvent` 同形，app 层映射）；`SearchInvalidQueryReason`。旧 `SearchQuery`/`SearchMatch`/`SearchError`/`search_text`/`search_file` 保留兼容（同一套匹配/CRLF/截窗口径；`compile` 改为换行优先于空，对齐旧 `scanTexts`）。
- **语义**：查询校验顺序 newline→empty→非法正则（`done{0,0,false}` 不读文件）；按行（行号 1 基、`from/to` 行内 UTF-16 绝对偏移、preview 截窗 500/上下文 100、行尾 `\r` 剥、跨行不匹配）；`word` ASCII `[A-Za-z0-9_]` 边界；`caseSensitive` 缺省不敏感；`regex` 透传；跳过（size 已知 > 10M 短路不读；无 size 读后按 UTF-16 长度兜底；前 8000 UTF-16 码元含 NUL 跳过；read 失败跳过；跳过也计 `scanned`）；上限（hits 1000 / matchFiles 200 → `truncated` 即停；批次 50 且文件边界 flush；进度每 500 文件）；取消（每文件前问 `should_continue` → `cancelled{scanned}` 终态、不 flush 半批、不发 done）；排序（文件表序 + 行升序）；终态后无事件；`generation` 回显。
- **读盘层**：`collect_search_files(root)`（旧 `collectNodeSearchFiles`）——`IGNORED_DIRECTORIES`（小写）+ `is_markdown_file`（只 `.md`/`.markdown`）+ 符号链接跳过 + 深度 12 + 不排序；读不了的目录/stat 失败跳过（stat 失败不带 size）；`read` 闭包用 `to_long_path` 读（UTF-8，失败 = 引擎跳过）；`path` 为相对路径（POSIX 斜杠）、`size` 为字节数。跳过判定单源在引擎（读盘层不做 NUL/超尺寸决策）。
- **已知差异（不假装等价；Rust `regex` 非 JS RegExp）**：① lookahead/lookbehind/反向引用在 Rust 是非法正则 → `done{0,0,0,false}`（旧会匹配）；反向：Rust 接受而 JS 拒绝的语法会匹配、旧判非法 → 0 命中；② `\d`/`\w`/`\s` 与 `(?i)` 的 Unicode 语义与 JS 不完全一致；③ 零宽匹配推进按字符边界（JS 按 UTF-16 码元）；④ preview 截窗在星外字符代理对边界回退到字符边界（JS 切孤立代理项），仅展示串、`from`/`to` 不变。详见 `search.rs` 头注。

### 14.2 命令 / 事件（20→22，不新增 command/event）

| command | 入参（Tauri 按名） | 返回 | 语义 |
|---|---|---|---|
| `host_search_start` | 平铺 `{ generation, query, caseSensitive?, word?, regex?, root }` | `()` | 旧 `host:search:start`（preload `invoke(cmd, input)` 平铺）；`root` 为空 → 静默丢弃（不产事件、不 reject）；入队后台线程立即返回 |
| `host_search_cancel` | `{ generation }` | `()` | 旧 `host:search:cancel`（单向、幂等）；写共享取消集合，文件边界生效 |

- **事件**：`host://search/batch` **既有**（`crates/ipc/src/events.rs` `events::search::BATCH`，payload `SearchEvent`，带 generation）；**未新增 event**。每批/进度/终态都经 `app.emit(host://search/batch, event)` 广播（单窗口；旧 worker→main 全窗口广播）。
- **后台线程**：`commands::SearchRuntime`（旧 `search-worker.ts` 的 Rust 对应）——`feiye-search` 线程（`std::thread`，懒起 `OnceLock<Mutex<Option<SearchRuntime>>>`，首次 start/cancel 建）；**串行**（新 `start` 先把在跑 generation 标记取消再入队，两轮事件不交错）；取消/顶替经共享 `HashSet<u32>` 在**文件边界**生效（命令线程直接写集合，不等待 worker）；排队未开跑即被取消的轮次跳过、不产事件（旧 worker 同口径）；终态后清理 generation。`collect_search_files` 也在搜索线程上跑（不阻塞 UI）。
- **TS 侧约定（R4-2b TS/Frontend 后续）**：`invoke('host_search_start', { generation, query, caseSensitive?, word?, regex?, root })`（平铺，对齐旧 preload `invoke(cmd, input)`）、`invoke('host_search_cancel', { generation })`（旧 `send` 是裸 number，Tauri 须包对象）、订阅 `listen('host://search/batch', handler)`。当前 `tauri-host-bridge.ts` 的 `search` 组仍 undefined（`createTauriSearchService` 由 Frontend 后续）；若 TS 约定不同只改桥或本表。
- `REGISTERED_COMMANDS` 20→22、`generate_handler!` 同步 22 条；`crates/ipc` 未改（52/18 不变）。

### 14.3 验证读数（Pod，-j 2；按 Lead 口径未跑 workspace 全量）

- `cargo test -p fye-host -j 2`：**88 passed / 0 failed**（`search` 27 条：旧 `search-engine.test.ts` 语义逐条搬运 + 读盘层/组合入口/零宽/字面量/星外字符）。
- `cargo test -p fye-app -j 2`：**56 passed / 0 failed**（新增 6 条：事件映射、运行时 batch/done/generation、取消文件边界、新轮顶替、空 root 静默、全局入口/取消幂等）。
- `cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。

### 14.4 未验证 / 票尾（不伪造）

- 真壳 `host_search_start`/`host_search_cancel` 的 invoke 握手与 `host://search/batch` 事件经 `app.emit` 到渲染层的真实时序、后台线程不阻塞 UI、大工作区取消延迟 → Windows/macOS runner + 真机；本 Pod 仅以 `SearchRuntime` + 通道回调验证线程/串行/取消/顶替语义。
- 前端 `createTauriSearchService`（`search` 桥/事件订阅）→ R4-2b TS/Frontend；`global-search.spec.ts` e2e 走 browser 腿（TS `scanTexts` 不变）。
- Rust `regex` 与 JS RegExp 差异（§14.1）为已知差异，**不声称等价**；若真机/QA 需要逐条等价，另立票评估换引擎/预校验/转译。
- 读盘遍历不排序（`readdir` 序）与旧一致；Windows 长路径读走 `to_long_path`；符号链接在 Unix 有单测，Windows junction/符号链接行为待真机。
- 票尾 Notes 由 Lead 回填（`docs/tickets/**` 为 Lead 写区）；`crates/host/README.md` 已同步映射表与 §4.2 读数。

## 15. R4-1b2 workspace 9 命令（M4，2026-12-23，Rust Host/Platform）

> 写区：新 `crates/host/src/{workspace,workspace_scan,workspace_mutation,workspace_limits}.rs`（+`lib.rs` mod）、`crates/host/src/{search,asset_url}.rs`（仅 `search` 共用 `workspace_scan` 的 `join_path`/`IGNORED_DIRECTORIES`/`is_markdown_file` 单源 + `split_long_prefix` 设 `pub(crate)`）、`apps/desktop/src-tauri/src/{commands,lib}.rs`、本 README、`crates/host/README.md`；**未动** `apps/desktop/src/**`、`crates/ipc/**`（52/18 不变）、`crates/md-core/**`、`tests/**`、`docs/tickets/**`、根配置/CI。无新依赖。

### 15.1 host 模块（旧 `workspace-{scan,mutation,node,limits}.ts` + `main/workspace-bridge.ts`）

- **`workspace_limits.rs`**：`WORKSPACE_SCAN_MAX_ENTRIES=5000`、`WORKSPACE_SCAN_MAX_DEPTH=12`。
- **`workspace_scan.rs`**（旧 `workspace-scan.ts`）：`scan_workspace(root, &ScanOptions) -> Result<WorkspaceScan, String>`——只 `readdir` 元数据（不 stat/open/read；OneDrive 占位不触发下载）、忽略目录 15 项、只 `.md`/`.markdown`、符号链接跳过、自然序（目录在前；大小写不敏感；数字段按数值比较）、上限截断 `truncated=true`、深度 12（更深目录节点保留、子项不列、不置标志）、子目录读不了保留空 `children`、根读不了 `Err("无法读取文件夹：{root}")`、每次 `readdir` 走 `to_long_path`。`ScanOptions { max_entries, max_depth, readdir: Option<ReadDirectory> }`（注入假 dirent/失败）；`DirEntryInfo { name, is_dir, is_file, is_symlink }`；共享导出 `IGNORED_DIRECTORIES`/`is_markdown_file`/`join_path`（`search.rs` 复用同一份）。
- **`workspace_mutation.rs`**（旧 `workspace-mutation.ts`，纯函数）：`validate_entry_name`（空/控制字符/八非法字符/./.. /结尾空格句点/保留设备名；`COM0`/`LPT10`/`conifer.md` 放行；原因文案逐字照旧）、`has_entry_name`（大小写不敏感）、`unique_entry_name`（`未命名 2.md`/`notes 2`；`.md` 隐藏名整段主干）、`is_within_root`/`is_workspace_root(root, target, case_fold)`（段解析吃 `.`/`..`/长路径/UNC；`C:\docs` 非 `C:\docs2` 前缀；`case_fold=true` 为 Win32 口径，执行器在 mac/Linux 按 `target_os` 传 `false`）。
- **`workspace.rs`**（旧 `workspace-node.ts` 执行器）：`WorkspaceOps { trash_item: Option<TrashItemFn>, before_write: Option<BeforeWriteFn> }` + 方法 `create_file`/`create_folder`/`rename`/`trash`/`delete_hard(root: Option<&str>, …) -> WorkspaceMutationOutcome`（七态 `Ok{path}`/`Conflict`/`InvalidName{reason}`/`OutsideRoot`/`NotFound`/`TrashFailed{reason}`/`Failed{reason}`）。闸门：根未登记 → `OutsideRoot`（不解析路径）；先 `before_write` 标自写再碰盘（rename 标源+目标两条）；根自身/根外 → `OutsideRoot`；`create_new` 独占创建/`create_dir` 不覆盖；撞名（大小写不敏感、跨类型）=`Conflict`（`unique=true` 自动序号）；改名纯大小写不算撞名、源不存在 `NotFound`；`trash` 失败单独 `TrashFailed`；`delete_hard` 目录 `remove_dir_all`/文件 `remove_file`、不加 force。`trash_item(path)`：Windows `SHFileOperationW(FO_DELETE, FOF_ALLOWUNDO|NOCONFIRMATION|SILENT|NOERRORUI)`；macOS `HOME/.Trash` 同卷改名（撞名 `name 2.ext`）；其它平台 `Err("回收站不可用：…")`。

### 15.2 命令（22→31，不新增契约外 command）

| command | 入参（Tauri 按名） | 返回 | 语义 |
|---|---|---|---|
| `host_workspace_choose` | `{ defaultDir? }` | `string \| null` | `tauri-plugin-dialog` 目录框（标题「打开文件夹」；`defaultDir` 是目录则作起始）；取消 `null`；成功同笔登记写根 |
| `host_workspace_scan` | `{ root }` | `WorkspaceScan` | 只读树；根读不了 reject 可读错误 |
| `host_workspace_read` | `{ path }` | `HostFileContent` | = `files_read`（`mtimeMs` 基线） |
| `host_workspace_set_root` | `{ root: string \| null }` | `()` | 单向；登记/清空写根（`null` 收回写权限） |
| `host_workspace_create_file` | 平铺 `{ dir, name, unique? }` | `WorkspaceMutationResult` | 串行；根=已登记根 |
| `host_workspace_create_folder` | 平铺 `{ dir, name, unique? }` | `WorkspaceMutationResult` | 同上 |
| `host_workspace_rename` | `{ path, name }` | `WorkspaceMutationResult` | 只改名不移动 |
| `host_workspace_trash` | `{ path }` | `WorkspaceMutationResult` | 回收站；失败 `trash-failed` |
| `host_workspace_delete_hard` | `{ path }` | `WorkspaceMutationResult` | 唯一不可恢复口（二次确认在渲染层） |

- `REGISTERED_COMMANDS` 22→31、`generate_handler!` 同步 31 条；`crates/ipc` 未改（52/18 不变）。入参形状对齐旧 preload（`choose(invoke(cmd, defaultDir)`) 用 `{ defaultDir? }`、`scan/read/trash/delete_hard` 的 `{ root }/{ path }`、`createFile/createFolder` 平铺 `{ dir, name, unique? }`、`rename` `{ path, name }`、`setRoot` `{ root }`）；若 TS 桥采用 `{ input }` 包一层，只改 TS 或说一声改 Rust。
- 全局状态：`WORKSPACE_ROOT: RwLock<Option<String>>`（旧 `currentRoot`；`choose` 成功/`set_root` 写）；`WORKSPACE_MUTATION_LOCK: Mutex<()>` 串行执行 mutation（旧 `createSerialQueue`；不引 tokio）。app 层 `workspace_*` 函数与 `ipc_workspace_mutation` 映射七态。
- 前端 workspace TS 桥（`host_workspace_*` / `createTauriWorkspace`）由 Frontend 后续接（当前 `tauri-host-bridge.ts` workspace 组 undefined）。

### 15.3 验证读数（Pod，-j 2；按 Lead 口径未跑 workspace 全量）

- `cargo test -p fye-host -j 2`：**126 passed / 0 failed**（本批新增 `workspace` 9 + `workspace_mutation` 5 + `workspace_scan` 10 = 24；另有 Rust Core 2 的 `remote_image` 14；`search` 27 不变）。
- `cargo test -p feiye-app -j 2`：**60 passed / 0 failed**（新增 4：七态→IPC 映射、scan 映射、read、9 命令端到端 + 根闸门/串行/回收站失败面/硬删/choose 收尾）。
- `cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。

### 15.4 未验证 / 票尾（不伪造）

- 真壳 `host_workspace_choose` 目录框（`blocking_pick_folder` + `set_directory` + 标题）与 9 条 invoke 握手 → Windows/macOS runner + 真机。
- `trash_item`：Windows `SHFileOperationW`（`FOF_ALLOWUNDO`；结构体布局/ABI 按 Win32 文档，**未在真机验证**、Pod 不编 tauri/Windows 分支）、macOS `~/.Trash` 改名（撞名 ` 2`；跨卷/权限失败 → `trash-failed`）→ 真机；Linux Pod 平台 trash 明确 `trash-failed`（单测注入假 trash 验成功/失败/`trash-failed` 分支）。
- 真实盘写：只读目录/磁盘满/文件占用、Windows 长路径（`to_long_path`）/UNC/符号链接/junction、OneDrive 占位不读 → 真机。
- `before_write` 自写标记钩子已留（`WorkspaceOps.before_write`），app 当前传 `None`；R4-2 监听接 `markSelfWrite` 时接入。
- 自然序对非 ASCII 名字按 Unicode 码点序而非 zh-Hans-CN 拼音序（树内容不变、仅展示顺序；ASCII 数字自然序 `file2.md` < `file10.md` 已对齐）。
- 前端 workspace TS 桥 → Frontend；票尾 Notes 由 Lead 回填（`docs/tickets/**` 为 Lead 写区）。

## 16. R4-1c Rust 第一批：关窗/菜单/外壳/诊断/启动/剪贴板/外链（M4，2026-12-23，Rust Host/Platform）

> 写区：新 `crates/host/src/{close_confirm,diag,startup,open_target,clipboard}.rs`（+`lib.rs` mod）、`crates/host/src/asset_url.rs`（`decode_uri_component` 设 `pub(crate)`）、`crates/host/Cargo.toml`（+`iana-time-zone = "0.1"`，已在 lock）、`apps/desktop/src-tauri/src/{commands,lib,menu_runtime}.rs`、本 README、`crates/host/README.md`；**未动** `apps/desktop/src/**`（Frontend `ebaf943` 桥签名对齐）、`crates/ipc/**`（52/18 不变）、`crates/md-core/**`、`tests/**`、`docs/tickets/**`、根配置/CI。

### 16.1 host 模块（旧 `close-confirm` / `diag.ts`+`diag-log` / `startup-timings` / `open-target`+`open-url` / `clipboard-ipc` / `native-theme` 的纯逻辑面）

- **`close_confirm.rs`**：`CloseController`（单飞：在途时 `begin` 返回 `None`；`answer` 无在途/迟到 → `Ignored`，`cancel` → `Stay`，`discard`/`save-all` → `Close`；`expire(request_id, now)` 10s 超时按取消且旧定时器不误伤新一轮）；`should_confirm_close`/`decide_close_choice`（未知一律 cancel）/`sanitize_dirty_count`（坏值当 1）/`unsaved_dialog_copy`。
- **`diag.rs`**：`sanitize_diag_entry`（字段白名单 level/event/message/stack/extra、长度上限 64/64/2000/4000/500/10 键、截断标记 `…(+N 字符截断)`、extra 只收标量）；`DiagLogger`（`<dir>/<base>.log` JSONL 追加 `{ts, ...entry}`、1MB×3 轮转 `base.1.log`…、写失败吞掉）；`iso_from_epoch_ms`。
- **`startup.rs`**：`StartupTimings`（`startup-timings.log` 一行 JSON：version/mode(cold|warm)/totalMs/五段 segments（缺段 `null`）/firstDoc（kind/name/bytes，名字剥控制字符截 80）/timezone/tzOffsetMinutes；滚动 20；`document` mark 收笔写盘、幂等；`sanitize_doc_identity`/`trim_startup_lines`/`persist_startup_entry`/`read_startup_log_count`；整数值输出不带 `.0` 对齐旧 `JSON.stringify`）。
- **`open_target.rs`**：`classify_open_target`（盘符/UNC 先于 scheme；`file:`→file-url；http/https/mailto→external；其余 scheme→reject；无 scheme→local-path）；`validate_external_url`（http/https/mailto 白名单）；`file_url_to_path`；`open_external`/`open_path`/`open_path_or_external`/`show_item_in_folder`/`open_logs_dir`（OS 命令：`cmd /C start`、`open`、`explorer /select`、`xdg-open`）。
- **`clipboard.rs`**：`read_clipboard_text`（空/失败 `""`，不 reject）、`write_clipboard_text`（Windows PowerShell `Set-Clipboard` base64 传文本 / macOS `pbcopy` / 其它 Err）、`write_clipboard_html`（**只写 text/plain 兜底**，HTML flavor 未接）、`base64_encode`。

### 16.2 命令（31→49，不新增契约外 command/event）

| command | 入参（Tauri 按名） | 返回 | 语义 |
|---|---|---|---|
| `host_close_answer` | `{ choice }` | `()` | 关窗三选一回话；`discard`/`save-all` → 清脏计数+清 journal+`host://files/close-discarded`+`destroy()`；`cancel` 留窗；无在途忽略 |
| `host_appmenu_invoke` | 平铺 `{ id, path? }` | `HostAppMenuInvokeResult` | `recent.open` 需 path（`missing-path`）；`file.quit` → 关主窗走关窗确认；`edit.undo/redo/cut/copy/paste/select-all` → `window.eval(document.execCommand)` best-effort；其余按 `menu_action` 路由；未知 `unknown-command` |
| `host_window_is_fullscreen` | — | `bool` | 读主窗全屏状态（`Resized` 去重推 `host://window/fullscreen-changed` 既有链路不变） |
| `host_shell_report_titlebar` | `{ color, symbolColor }` | `()` | 色值门（`#hex`/`rgb()`/`rgba()`，trim 后 1..=32）校验后暂存；**不应用**（Tauri 2.11 无 Windows WCO 等价 API）；diag 记 `titlebar-overlay` |
| `host_menu_popup` | `{ items }` | `string \| null` | Tauri 2.11 无 `Menu.popup` 等价物 → 明确 `Err`（不冒充用户取消） |
| `host_menu_copy_text` | `{ text }` | `()` | 写剪贴板纯文本 |
| `host_menu_open_path` | `{ path }` | `()` | 外链白名单 / `file:` / 本地路径（存在性检查） |
| `host_menu_show_item_in_folder` | `{ path }` | `()` | 文件管理器定位（空 no-op；失败静默） |
| `host_menu_copy_image` | `{ path }` | `()` | 图片解码/剪贴板图片 API 未接 → 明确 `Err` |
| `host_menu_write_clipboard_html` | `{ html, text }` | `()` | 只写 text/plain 兜底（HTML flavor 未接） |
| `host_diag_report` | 平铺 `HostDiagEntry` | `()` | 白名单净化 → `logs/renderer.log`；非法记 `diag-report-invalid` 于 main.log |
| `host_diag_report_main` | 平铺 `HostDiagEntry` | `()` | 净化 → `logs/main.log`；非法记 `key-probe-invalid` |
| `host_diag_open_logs` | — | `bool` | 打开 `HEHYMD/logs`（旧 `shell.openPath` 空串=成功） |
| `host_diag_logs_path` | — | `string` | `%APPDATA%\HEHYMD\logs`（mac `~/Library/Application Support/HEHYMD/logs`）；非产品平台 `""` |
| `host_startup_mark` | `{ mark, doc? }` | `()` | 只认 `first-frame`/`interactive`/`document`（未知静默）；`document` 收笔写 `startup-timings.log` |
| `host_app_version` | — | `string` | `CARGO_PKG_VERSION` |
| `host_open_external` | `{ url }` | `()` | http/https/mailto 白名单后交系统默认程序 |
| `host_clipboard_read_text` | — | `string` | 读剪贴板纯文本；空/失败 `""`（不 reject） |

- **关窗确认（`lib.rs` `CloseRequested`）**：`dirty_count() == 0` 直接关；`> 0` → `api.prevent_close()` → `close_begin(unsaved)` 单飞登记 → 发既有 `host://close/prompt` `{unsaved}` → 起 10s 超时线程（到点 `expire` 按取消）；`host_close_answer` 放行 → `close_finalize()`（脏计数清零 + journal 清空）+ 发 `host://files/close-discarded` + `window.destroy()`（destroy 不再触发 CloseRequested）；`cancel` 留窗。`host_files_set_dirty` 已有计数。
- **启动**：`run()` 开头 `startup_init()`（进程起点≈此刻；冷/热按日志是否已存在）+ `diag_main_event("app-start")` + `startup_mark_main(MainLog)`；`setup` 建窗后 `startup_mark_main(Window)` + 60s 兜底线程 `startup_finish()`。
- `REGISTERED_COMMANDS` 31→49、`generate_handler!` 同步 49 条；**未新增 command/event**（`host://close/prompt`、`host://files/close-discarded`、`host://appmenu/requested`、`host://appmenu/recent-missing`、`host://window/fullscreen-changed` 均为既有事件）。`menu_runtime.rs` 新增 `invoke_app_menu`（`open_recent` 设 `pub(crate)`）。
- 入参与 Frontend `ebaf943` `tauri-host-bridge.ts` 对齐：`close.answer { choice }`、`appmenu.invoke { ...request }`、`menu.* { items }/{ text }/{ path }/{ html, text }`、`diag.report* { ...entry }`、`startup.mark { mark, doc? }`、`shell.reportTitlebarColors { color, symbolColor }`、`openExternal { url }`。

### 16.3 验证读数（Pod，-j 2；未跑 workspace 全量）

- `cargo test -p fye-host -j 2`：**145 passed / 0 failed**（新增 `close_confirm` 5 + `diag` 3 + `startup` 4 + `open_target` 4 + `clipboard` 3 = 19）。
- `cargo test -p feiye-app -j 2`：**66 passed / 0 failed**（新增 6：关窗状态机、标题栏色值门、诊断落盘、启动 mark 白名单 + Linux 安全空值、appmenu 校验、菜单/外链/剪贴板失败面）。
- `cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。
- 依赖：`crates/host/Cargo.toml` 加 `iana-time-zone = "0.1"`（启动日志 timezone；已在 lock 无需联网；未改根配置）。

### 16.4 未验证 / 票尾（不伪造）

- **真机关窗确认**：`CloseRequested` 拦截 → `host://close/prompt` → 渲染层自绘弹窗 → `host_close_answer` → `destroy()`；10s 超时；`dirty=0` 直接关；`save-all` 语义（渲染层保存序列全部成功后才发）→ Windows/macOS 真机（Pod 只测纯状态机 + 命令路由）。
- **`host_appmenu_invoke`**：`edit.*` role 的 `window.eval` + `document.execCommand` 为 best-effort（原生 Predefined 项才是权威路径，下拉点击真机手感待验证）；`file.quit` 走关主窗 → 关窗确认链路待真机；`recent.open` 存在/失效事件推给渲染层已有链路。
- **`host_menu_popup`**：Tauri 2.11 无 `Menu.popup` 等价物（需自绘菜单/插件）→ 明确 `Err`；**`host_menu_copy_image`**：图片解码/剪贴板图片 API 未接 → 明确 `Err`；**`host_menu_write_clipboard_html`**：只写 text/plain（HTML flavor 未接，不声称双 flavor）。
- **`host_shell_report_titlebar`**：只校验暂存、不应用（Tauri 2.11 无 Windows WCO 等价 API；`data-mica` 相关仍按 boot.mica=false 口径）。
- **平台命令**：Windows PowerShell `Get-Clipboard`/`Set-Clipboard`（base64 传文本）、mac `pbpaste`/`pbcopy`、`cmd /C start`、`open`、`explorer /select`、`xdg-open` 未真机验证；`host_diag_*` 真机落盘（`%APPDATA%\HEHYMD\logs\main.log`/`renderer.log` 1MB×3 轮转）；`host_startup_mark` 真机启动日志（`startup-timings.log` 滚动 20 / 冷热 / 60s 兜底；本实现 `document` 时同步写而非旧异步，文件几 KB）。
- 前端 `menuHost` 条件（`App.tsx` 仅 electron 挂载）由 Lead/Frontend 切；`host_files_export_pdf`/`host_remote_image_fetch`/`host_watch_sync` 仍不注册（R4-4/R4-2）。
- 票尾 Notes 由 Lead 回填（`docs/tickets/**` 为 Lead 写区）。

## 17. R4-2 余项：md-asset 协议 + remote_image_fetch + watch_sync/事件（M4，2026-12-23，Rust Host/Platform）

> 写区：新 `apps/desktop/src-tauri/src/asset_protocol.rs`、`apps/desktop/src-tauri/src/{lib,commands}.rs`、`crates/host/src/{watch,remote_image}.rs`、`crates/host/README.md`、本 README；**未动** `apps/desktop/src/**`、`crates/ipc/**`（52/18 不变）、`crates/md-core/**`、`tests/**`、`docs/tickets/**`、根配置/CI；**无新依赖/Cargo 改动**（`reqwest` 在 lock 但源码/特性不在 Pod 缓存，按「不硬加」不引入；`notify` 不在 lock，不硬加）。

### 17.1 `md-asset://` 协议（旧 `main/asset-protocol.ts`）

- `asset_protocol.rs`：`handle_asset_request(url)` = `handle_asset_request_with(url, &commands::asset_whitelist_snapshot(), &真盘读 to_long_path)`；`mime_of(path)`（旧 `MIME_BY_EXTENSION`：avif/bmp/gif/ico/jpeg|jpg/png/svg/webp，缺省 `application/octet-stream`）；`normalize_request_url(url)`（Windows WebView2 的 `http(s)://md-asset.localhost/…` → `md-asset:///…`；macOS `md-asset:///…` 原样）。越界/未白名单/非法 URL/读不到文件 → 404（空 body）；合法 → 200 + Content-Type + 字节。
- 注册：`lib.rs` `tauri::Builder::register_uri_scheme_protocol("md-asset", |_ctx, request| …)`（Tauri 2.11.6 `src/app.rs:2130`；handler 收 `UriSchemeContext` + `http::Request<Vec<u8>>` → `http::Response<Vec<u8>>`；`tauri::http` 为 re-export），在 `.plugin(...)` 之前链上；白名单 = `host_assets_sync` 已接的 `Mutex<AssetWhitelist>`（`asset_whitelist_snapshot()` 新增只读快照）；**不新增命令/事件**；`tauri.conf` `csp:null` 未动、`index.html` CSP `img-src md-asset:` 由 Frontend 维护。
- **平台语义（静态核对，真机 R4-4）**：Tauri 2 在 Windows WebView2 把自定义 scheme 映射为 `http://<scheme>.localhost/…`（`useHttpsScheme` 未设 → http），macOS WKWebView 走 `<scheme>:///…`。前端 `resolveLocalAssetUrl` 产出 `md-asset:///c:/…`：mac 可直接命中；Windows 上若 WebView2 不直接路由 `md-asset://`，需 `convertFileSrc` 或 CSP 放行 `http://md-asset.localhost`（Frontend/R4-4 真机裁定，handler 已兼容两形态）。真机 `<img>`/导出 fetch 加载未验证。

### 17.2 `host_remote_image_fetch`（旧 `main/remote-image.ts` + `remote-image-guard.ts`）

- `crates/host/src/remote_image.rs` 增：`RemoteImageHttp`（可注入：`get(url, timeout_ms) -> Result<RemoteImageHttpResponse{status, location?, content_type?, body}, RemoteImageHttpError{Timeout|Network}>`）、`fetch_remote_image(input, &http, &policy)`——首跳 `check_remote_image_request`（空 → `bad-request`；守卫拒绝面）→ 逐跳：3xx+location 先 `judge_remote_image_redirect`（目标守卫 + 跳数≤5，超限 `too-many-redirects`）→ 响应 `judge_remote_image_response`（非 2xx `http-status`；MIME 非 `image/*` `mime`）→ `judge_remote_image_body`（>20MiB `too-large`）→ `success`；`Timeout` → `timeout`、`Network` → `network: <msg>`；失败一律 `ok:false`（无 mime/bytes），不 reject。凭据隔离是接线层职责（`RemoteImageHttp` 实现不得带 cookies/自定义 header）。
- app：`host_remote_image_fetch { url }` → `RemoteImageResult`（IPC 同形映射）。**真实 HTTP 已接（R4-2 收尾，Lead 裁定）**：`ReqwestRemoteImageHttp`（`reqwest = { version = "0.13", default-features = false, features = ["rustls", "blocking"] }`；`redirect::Policy::none()` 禁自动重定向、无 cookies/默认 header、`no_proxy`、单次请求超时=剩余预算、响应体封顶 20MiB+1）；`fetch_remote_image_with_judge` 可注入守卫（本地 mock 服务器用放行替身，生产用真实 `judge_remote_image_url`）；整链超时由 `Instant` 计已耗时并逐跳递减预算。
- 注册 1 条（49→50）。

### 17.3 `host_watch_sync` + watch 事件（旧 `watch-bridge.ts`/`watch-session.ts`/`packages/host/watch.ts`）

- `crates/host/src/watch.rs` 增：`SelfWriteGuard`（`mark(path, now)`；`should_ignore(path, now)`：500ms 窗口含边界 + 临时产物恒吞 `is_temp_artifact`：`.tmp` 且主干含点 / `.tmp-` 前缀）、`EventDebouncer`（同路径合并、250ms 到期 `take_due`）、`collect_watch_dirs`（根 + 已打开文件目录，按 `to_file_key` 去重）、`WatchSession`（`sync` 整体替换/面没变只更新基线；`poll(now)` 轮询→自写忽略→去抖→到期事件；根/文件目录读不了 → 一次性降级原因；`mark_self_write`；`close` 幂等）。
- app：`WatchRuntime`（`feiye-watch` 线程，懒起 `OnceLock<Mutex<Option<WatchRuntime>>>`；每 100ms `recv_timeout` 收 `sync`/`mark_self_write` + `session.poll`；事件经回调 → `app.emit`）；`host_watch_sync { targets: { root, files } }`（对齐 `tauri-file-service.ts` `watchDocs` 的 `{ targets }`；旧 `parseWatchTargets` 形状校验由 Tauri 反序列化保证）→ `WatchTargets`；`host://watch/external-change` payload `HostWatchEvent {path, kind: change|rename|unknown}`、`host://watch/degraded` payload 中文原因（既有事件，不新增）。**`notify` 事件驱动后端未接**（不在 lock）——轮询后端已接（100ms 轮询 + 250ms 去抖 + 500ms 自写窗口）。
- **自写忽略同源**：`commands::mark_self_write(path)` 在 `files_save`（`SaveOutcome::Saved` 后）与 `write_export_html` 写盘成功后调；`host_watch_sync` 运行时未起时 no-op（旧 `markSelfWrite` 同口径）。附件写盘/工作区写通道未接 `mark_self_write`（旧 `markSelfWrite` 也只接 file-bridge 保存/导出；如需扩展记后续）。
- 注册 1 条（50→51）；`REGISTERED_COMMANDS`/`generate_handler!` 同步 51 条；`host_files_export_pdf` 仍不注册。

### 17.4 验证读数（Pod，-j 2；未跑 workspace 全量）

- `cargo test -p fye-host -j 2`：**156 passed / 0 failed**（R4-2 余项新增 `watch` 会话 5 + `remote_image` 代取编排 5；收尾 +1 真实 HTTP mock 服务器）。
- `cargo test -p feiye-app -j 2`：**73 passed / 0 failed**（新增 `asset_protocol` 5 + remote fetch 1 + watch 运行时 1）。
- `cargo clippy -p fye-host -p feiye-app --all-targets -- -D warnings` EXIT 0；`cargo fmt --all -- --check` EXIT 0。无依赖/Cargo 改动。

### 17.5 未验证 / 票尾（不伪造）

- `md-asset://` 真机加载（WebView2/WKWebView 自定义 scheme、`<img src>` 与导出 `fetch`、Windows `http://md-asset.localhost` 与 CSP 的配合、`useHttpsScheme`）→ R4-4 真机；本 Pod 只单测 handler 纯逻辑（白名单/越界/404/MIME/两种 URL 形态）。
- 远程图真实 HTTP：本 Pod 用本地 std mock 服务器单测 200/302/404/MIME/超限/超时/loopback 拒绝（`reqwest` 真联网拉取一次：新增 reqwest 传递依赖树写入 `Cargo.lock`；`rustls` + `blocking` feature）；真实网络/DNS/CORS/系统代理/证书/20MiB 大响应 → R4-4 真机；`RemoteImageResult.bytes` 二进制往返 → 真机。
- 监听：`notify` 事件驱动后端未接（轮询后端 100ms 已接）；真机外部改文件/OneDrive 占位/自写忽略时序/降级提示 → R4-4 真机；Windows `fs.watch` 不可靠为旧仓已知。
- 票尾 Notes 由 Lead 回填（`docs/tickets/**` 为 Lead 写区）；`crates/host/README.md` 已同步 watch/remote_image 行与 §4.5 读数。
