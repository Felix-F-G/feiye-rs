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

## 5. Windows/macOS 首次验证步骤（M1 用；当前未执行）

```powershell
# Windows runner / 真机（需 Rust stable + WebView2；WebView2 运行时 Win11 内置）
cargo metadata --format-version 1 --no-deps
cargo check -p feiye-app --all-targets
# M1 接线后：
# pnpm install --frozen-lockfile && pnpm --filter @md-studio/desktop build
# pnpm tauri build  （或 cargo tauri build；产物 NSIS setup + test-docs，M4 完整出包链）
```

```bash
# macOS arm64
cargo metadata --format-version 1 --no-deps
cargo check -p feiye-app --all-targets
```

> 首次读数（run id / 版本 / 失败原因）必须落 `docs/status/` 或 R1-10 票面，不能把「推上去」当「通过」。
