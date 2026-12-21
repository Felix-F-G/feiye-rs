# M0 工具链与 crates 可达性实测

> 采集：2026-12-21（dsh Pod，Linux x86_64）；执行：Lead（小呼）；状态：**部分完成**（Tauri 2 编译/Windows/macOS 出包待验证）。

## 1. Rust 工具链

| 项 | 值 | 备注 |
|---|---|---|
| rustup | 1.29.4 | 装在 `FeiYe/.rustup`，二进制在 `FeiYe/.cargo/bin` |
| rustc | 1.100.1（2026-11-25） | `stable-x86_64-unknown-linux-gnu` |
| cargo | 1.100.1（2026-11-05） | 同上 |
| rustfmt | 已装（`rustup component add rustfmt`） | `cargo fmt --version` 可用 |
| clippy | 已装（`rustup component add clippy`） | `cargo clippy --version` 可用 |
| 安装路径 | `CARGO_HOME=/workspaces/.../FeiYe/.cargo`、`RUSTUP_HOME=.../FeiYe/.rustup` | 用 `source feiye-rs/scripts/rust-env.sh` |
| 安装源 | `static.rust-lang.org` 直连慢（21 MB 下 180s 只到 3.5 MB）；改 `mirrors.ustc.edu.cn/rust-static`（720 KB/s，30s 下完） | 组件安装也走 USTC |

## 2. Workspace 门禁（M0 骨架）

| 命令 | EXIT | 读数 |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | 通过 |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | 通过；有 7 条 `unused_dependencies`（cargo manifest 级提示，非 clippy lint，后续随实现消除） |
| `cargo test --workspace` | 0 | **155 passed / 0 failed**（feiye-app 2、export 5、host 23、ipc 38、md-core 87；R0-3/R0-4 落盘后） |
| `cargo metadata` | 0 | workspace 解析通过；5 packages；lock 425 包（tauri 2.11.6 / tauri-build 2.6.3） |

## 3. crates 可达性

| crate | 版本 | 结果 | 说明 |
|---|---|---|---|
| serde | 1.0.230 | ✅ 拉取+编译 | workspace 依赖 |
| serde_json | 1.0.157 | ✅ 拉取+编译 | workspace 依赖 |
| thiserror | 2.0.21 | ✅ 拉取+编译 | workspace 依赖 |
| pulldown-cmark 0.13.6 / regex 1.13.2 / notify 9.0.1 | 已拉取 | 直连 fetch 成功（28.6s / 39.8s / 586.7s） |
| ureq 3.6.0 | 已拉取（default-features=false） | 无 TLS；TLS 特性未验证 |
| reqwest 0.12.28/0.13.5、tauri 2.11.6/tauri-build 2.6.3 | metadata 解析成功 | lock 425 包；全量 fetch 未完成（Pod 慢网，待 runner） |

## 4. 环境限制（已实测，不是假设）

| 项 | 事实 | 影响 |
|---|---|---|
| 无 `pkg-config` | `command -v pkg-config` 空；`/usr/lib/x86_64-linux-gnu` 无 webkit/gtk/soup | 本 Pod 不能编译 Tauri 2 Linux 壳；Tauri 真壳走 Windows/macOS runner（待验证） |
| 无 root | `id` 非 root；`apt-get` 不可装系统库 | 同上 |
| 无 DISPLAY/GTK | 不能运行 GUI/Electron/Tauri 窗口 | 真机由锋哥验证；容器只跑无头门禁 |
| GitHub 新仓 | `POST /user/repos` → 403（token 只有 Contents 读写） | 新仓 `Felix-F-G/feiye-rs` 待锋哥创建/授权；详见 `docs/status/m0-github.md` |
| Issues/PRs | API 403 | M0 不依赖 Issues/PRs；后续补 token 权限 |

## 5. 未验证清单（M1 前必须补）

- Tauri 2 在 Windows 11 / macOS arm64 的编译与运行（WebView2/WKWebView）。
- 6 个探针：系统菜单/快捷键、打印/PDF、mac open-file/文件关联、中文 IME/高 DPI、出包链（NSIS/WiX、mac zip/dmg）、旧版数据/设置升级兼容。
- 候选 crates 的拉取与版本（Rust Core / Rust Host 实测后回填）。
- GitHub Actions runner 能力与私有仓分钟数（待核实）。
- ~~旧仓 `baseline-1.12.2` tag~~：已完成（`33560f2e` → `ff6d0453`）。

## 6. M1 前端门禁实测（2026-12-21 13:56 北京，Pod）

| 命令 | EXIT | 读数 |
|---|---|---|
| `pnpm install` | 0 | 335 包，11m9s（registry 抖动重试；`--store-dir ../.pnpm-store` 绕过只读 store） |
| `pnpm install --frozen-lockfile` | 0 | lock 一致 |
| `pnpm exec tsc --noEmit` | 0 | 0 error |
| `pnpm build:web`（vite build apps/desktop） | 0 | 43.7s；dist 18 MB / 470 assets；含 `outline.worker-*.js`；`__MD_STUDIO_PREVIEW__=false` |
| `pnpm check` | 0 | tickets 46 + scripts 10 + tsc |

未验证：lint、vitest 单测、boundaries 未接线；浏览器预览腿（true）未落；Tauri 真壳/真机/CI 首跑未验。
