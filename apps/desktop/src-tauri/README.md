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
| `tauri.conf.json` | Tauri 2 配置：`productName: 扉页`、`mainBinaryName: Feiye`、`identifier: com.hehymd.app`、`version: 2.0.0-alpha.0`、主窗口、bundle/文件关联 |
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
| `version` | `2.0.0-alpha.0` | 与根 `Cargo.toml` workspace version、`apps/desktop/package.json` 一致；三处一致由 M1 门禁机读核对 |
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

真壳 `tauri_shell`（仅 Windows/macOS 编译）注册 **7 条** command，实现落在跨平台的 `src/commands.rs`（Linux 单测可跑）；
命令名/参数名/返回形状对齐 `crates/ipc` 与 `docs/architecture/ipc-contract.md`（Tauri 2 默认把形参 `snake_case` 映射为 JS `camelCase`）：

| command | 入参（JS args） | 返回 | M1 实现 | 未接 / 后续 |
|---|---|---|---|---|
| `host_describe` | — | `HostInfo` | `{ name: 扉页, version: 2.0.0-alpha.0, platform: win32\|darwin }` | 旧 `host:describe` 同形 |
| `host_files_read` | `{ path }` | `HostFileContent`（含 `mtimeMs`） | `fye_host::files::read_text`（UTF-8；非 UTF-8 报 `Unsupported`） | 编码/BOM/长路径 M4 |
| `host_files_save` | `{ path?, suggestedName, text, expectedMtimeMs? }` | `HostSaveOutcome`（`saved`/`conflict`/`canceled`） | R1-2：有 `path` → `fye_host::files::save`（原子写 + mtime 冲突，冲突不写盘）；无 `path` → 弹另存为框（建议名 `suggestedName`，过滤器同打开），取消 → `{ kind: "canceled" }`，选中路径后写盘（mtime 基线同样生效，对齐旧 `saveDocument`） | mtime 判据对齐旧 `file-bridge.ts`：`diskMtimeMs > expectedMtimeMs + 1`（`fye_host::files::save` 已改）；真对话框待真机验证 |
| `host_files_open` | `{ defaultDir? }` | `HostFileContent \| null` | R1-2：`defaultDir` 指向已存在文件 → 直接读（保留探针语义，便于自动化冒烟）；否则弹系统打开框（`defaultDir` 为目录时作起始目录；过滤器 `Markdown`（md/markdown/mdown/mdx/txt）+ `所有文件`），取消 → `null` | 对话框在 Windows/macOS 真机验证（Pod 无 GUI）；`defaultDir` 失效目录回退由插件处理 |
| `host_files_initial` | — | `HostFileContent \| null` | **R1-5 已接启动参数 argv**（task-14）：真壳 `run()` 启动时 `std::env::args()` + `current_dir()` → `extract_document_path` 存 `InitialDocument(Mutex<Option<PathBuf>>)` 状态槽；`host_files_initial` 消费一次并 `files_read` 返回 `HostFileContent`（读失败/无启动文件/已消费 → `null`） | macOS `open-file` Apple Event 仍未接（R1-5 后续）；Linux 占位分支 `files_initial()` 仍恒 `None` |
| `host_files_set_dirty` | `{ count }` | —（单向无返回） | 记下未保存标签计数（`AtomicU32`；`dirty_count()` 供后续关窗确认/单测） | 关窗确认消费与坏值净化 R1-2 后续 |
| `host_settings_snapshot` | — | `string \| null` | 读 `%APPDATA%\HEHYMD\settings.json`（macOS `~/Library/Application Support/HEHYMD/settings.json`）原文；没有文件/读不到返回 `null` | 旧 sendSync 同步语义 R1-9 探针（初始化脚本/异步 seam） |

- 注册清单常量 `commands::REGISTERED_COMMANDS` 与 `generate_handler!` 一一对应；Linux 单测断言 7 条都在 `fye_ipc::COMMANDS` 里。
- **R1-5 启动参数 argv（task-14）**：`extract_document_path(args, cwd)` 对齐旧 `shared/argv.ts`——跳过 `args[0]`（可执行文件）、空串、`.`、`-` 开头（`--inspect`/macOS `-psn_*` 等）；扩展名按旧 `DOCUMENT_OPEN`（md/markdown/mdown/mdx/txt，大小写不敏感）；只认第一个文档；绝对路径认 Windows 盘符（`C:\`/`C:/`）、UNC（`\\`）与 POSIX（`/` 开头）并原样返回，相对路径按旧 `joinPath` 拼 cwd（分隔符跟 cwd 走）。真机格 6（`Feiye.exe <path.md>` 能起但没打开文件）修复：真壳启动时解析 argv 存槽、`host_files_initial` 消费一次读盘；**待第 5 次 run 编译验证 + 真机复验**。
- **R1-2 对话框接线（task-13）**：`tauri-plugin-dialog = "~2.7.3"`（Windows/macOS target 依赖；2.7.3 要求 tauri `^2.10`、rust 1.77.2；2.9.0 会把 tauri 顶到 2.13 并要 rust 1.94，故 `~` 钉在 2.7.3；plugin name `dialog`）；`tauri::Builder::default().plugin(tauri_plugin_dialog::init())`；capabilities `default.json` 加 `dialog:default`（= allow-message/allow-save/allow-open）。`Cargo.lock` 更新：+14 包（439），`tauri-plugin-dialog 2.7.3`、`tauri-plugin-fs 2.5.2`、`tauri-plugin 2.6.3`、`rfd 0.16.1`，tauri 仍 2.11.6 / tauri-build 2.6.3。打开/另存为用 `app.dialog().file().blocking_pick_file()/blocking_save_file()`（`async fn` 命令由 Tauri 丢到线程池执行，不阻塞主线程）；`FilePath::into_path()` 转 `PathBuf`。
- 前端 `services/tauri-host-bridge.ts`（R1-2/R1-9，`aa43fd4`+`70dc44f`）已按 `{defaultDir}` / `{path}` / 平铺 `{path?, suggestedName, text, expectedMtimeMs?}` 调这 7 条；`host_open_external` 未注册（前端走 `window.open` 兜底）。
- 数据目录显式钉在 `HEHYMD`（不用 Tauri `app_data_dir()` 的 `com.hehymd.app`，对齐 AGENTS 不动标识）。
- 未注册的 47 条 command / 18 条 event：R1-9 按契约表接线；菜单/窗口/单实例/打印/协议在 R1-3/R1-4/R1-5 探针后落。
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
