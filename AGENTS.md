# feiye-rs — 扉页 Rust 重构工程规范

> 产品名：**扉页**（显示名）/ `Feiye`（ASCII 面）/ `HEHYMD`（不动标识：appId `com.hehymd.app`、`%APPDATA%\HEHYMD`、注册表、ProgID `HEHYMD.md`）。
> 对齐基准：旧仓 `Felix-F-G/HEHY` 的 **1.12.2 实际行为**（`docs/baseline/`）。不新增 Typora 未实现功能。
> 设计稿：`../HEHY/rust-refactor/总体设计.md`。本文件是写区/流程的唯一规则。

## 技术栈（已定；要改先出 ADR 并经锋哥拍板）

- **Tauri 2（Rust 壳）** + 保留 **React + TypeScript + CodeMirror 6** 前端；Rust workspace 承接核心/宿主。
- 目标平台：Windows 11 x64 主、macOS arm64 第二（不签名、不公证）；Linux 不做。
- 包体/性能目标：安装包 ≤50 MB（首选 ≤30 MB）；47k RSS <250 MB；P0 门（1MB/2 万行 p95<16 ms、打开<1 s、p99<32 ms、查找<100 ms、常态内存<500 MB）继承。

## 写区（硬规则：只写属于你的目录；同一写区同一时刻只一个 writer）

| 角色 | 写区 |
|---|---|
| **Lead/Chief** | `docs/spec/**`、`docs/tickets/**`、`docs/status/**` |
| **Architect** | `docs/adr/**`、`docs/design/**`、`docs/architecture/**`、`docs/retro/**`、`AGENTS.md` |
| **Rust Core** | `crates/md-core/**`、`crates/export/**` |
| **Rust Host/Platform** | `crates/host/**`、`crates/ipc/**`、`apps/desktop/src-tauri/**`、根配置（`Cargo.toml`、`Cargo.lock`、`rust-toolchain.toml`、`pnpm-workspace.yaml`、`package.json`、`tsconfig*`、`vitest.config.*`、`apps/desktop/vite.config.ts`、`.gitignore`） |
| **Frontend/Editor-UI** | `apps/desktop/src/**`、`apps/desktop/resources/**`、`packages/editor-core/**` |
| **M1 临时 TS 基线（R2/M4 替换后删除）** | `packages/host/**`、`packages/markdown-core/**`、`packages/export/**`（由 Frontend/Editor-UI 维护） |
| **Widgets/Themes** | `packages/widgets/**`、`themes/**` |
| **QA** | `tests/e2e/**`、`tests/manual/**`、`tests/integration/**`、`tests/fixtures/**`、`docs/parity/**`、`docs/baseline/**` |
| **Perf** | `tests/perf/**`、`crates/bench/**` |
| **Release/Packager** | `scripts/**`、`.github/**`、`release/**`、`docs/guides/release-notes.md` |
| **Designer/Docs-PM** | `design-lab/**`、`docs/guides/user-manual.md`、`docs/guides/faq.md` |

- 跨区先 @ 对方并报 Lead 同意；依赖变更由 Rust Host/Platform 统一落 `Cargo.toml`/lockfile。
- **旧仓 `HEHY` 只读参考**：任何人不改旧仓产品码；需要旧仓修复由锋哥另派。

## 工作流（两档）

- **大改/功能版**：一页 spec → 立票（判据+引令出处）→ 红测 → 绿实现 → 全量门禁 → 两轴 review（Spec 轴 QA + Standards 轴 Architect）→ owner 提交 → Lead 关票 → 真机验收 → 当天复盘。
- **小改/修复版**：立票 → 红测 → 修 → 定向单跑 → 提交；不做 spec、不做双轴、不跑全量。
- **触发**：≤3 个文件且不碰 `crates/md-core/**`、`crates/export/**`、`apps/desktop/src-tauri/**`、用户可见 UI/键位/菜单/主题 token/安装器/数据迁移 → 小改；否则大改。**Rust core 任何改动一律大改**。

### 票

- `docs/tickets/` 一票一文件，票号 `R<里程碑>-<序号>`（如 `R0-1`、`R2-3`）；票头必备 `**Status:**` / `**Blocked by:**` / `**写区:**`。
- Status 四值：`pending` / `in-progress` / `ready-for-human` / `done`；`done` 只由 Lead/Chief 关票令或锋哥拍板；关票不留裸框（留框必须写「不做/不判/跳过＋理由」）。
- 一票一笔：`git commit -o <显式路径>`，message `<ticket-id>: 摘要`，尾行 `[by: 角色]`；不 amend、不 force push。

### 门禁

- Rust：`cargo fmt --all -- --check`、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo test --workspace`（0 收集即红）。
- 前端：`pnpm install --frozen-lockfile && pnpm check`（lint + typecheck + test + boundaries）。
- e2e：`pnpm e2e` 浏览器腿 + Tauri 集成腿；0 failed / 0 skipped，收集数闸门。
- 性能：CI 只跑结构/不退化对照；绝对毫秒不入门槛（沿用旧仓 M1-132 口径），P0 门由锋哥真机判定。
- 包/安装器：包身份四数（字节/SHA-256/条目数/打包 HEAD）、test-docs 门、安装/卸载/升级静态审。
- 文档/票：`node scripts/check-tickets.mjs`；验收清单同版唯一；release notes 与实物一致。

### 真机验收

- `tests/manual/<ver>-acceptance.md`：每格含「你要先有什么 / 怎么点 / 你会看到 / 判据」；结果只写「对 / 不对 / 留空」；留空=未验，不代填不推测。
- **Lead 是唯一对锋哥的接口**；其他角色不直接向锋哥提问。
- 已验收定版包字节不重打；同类修法连两次不过转诊断包。

## 硬规则

- **体验优先**；不砍功能、不降级渲染；性能护栏只防退化。
- 不复制 Typora 的代码、图标、内置主题文件；资产全部自研。
- **评审通过前不动旧仓**；本仓 `main` 只收里程碑 PR，`rewrite` 集成分支直提。
- 数据目录/注册表/ProgID 不变；升级兼容是硬约束。
- 签名、公证、自动更新 **2.0 out of scope**。
- 不编造 Rust/Tauri 能力与性能数字；不确定标「待验证」。

## 环境事实（dsh Pod）

- Linux x86_64，无 DISPLAY/GTK/webkit2gtk；Tauri 窗口与安装包不能在 Pod 内原生运行，真机由锋哥验证；Windows/macOS 出包走 GitHub Actions runner（待核实）或真机出包。
- Rust 工具链在 `../.cargo`、`../.rustup`；使用 `source scripts/rust-env.sh` 设好 `CARGO_HOME`/`RUSTUP_HOME`/`PATH`。
- crates 拉取走 `index.crates.io`（已验证 serde/serde_json/thiserror 可拉取）；`static.rust-lang.org` 直连慢，镜像可用 `mirrors.ustc.edu.cn/rust-static`。
- 旧仓 `Felix-F-G/HEHY` 私有；当前 token 只有 Contents 读写，**Issues/PRs 403**、**不能创建新仓**；新仓 `Felix-F-G/feiye-rs` 待锋哥创建/授权。
- **测试/构建并发上限（2026-12-21 OOM kill 事件后立）**：Pod 内存有上限；vitest 必须单 worker 串行（`vitest.config.ts` 已设 `maxWorkers: 1` / `fileParallelism: false` / `maxConcurrency: 1`，`test:web` 脚本带同样 CLI 旗标）；cargo 用 `-j 2` / `RUST_TEST_THREADS=2`（`.cargo/config.toml` 默认）；禁止无上限并发跑测试/构建，禁止同时跑多个全量套件。详见 `docs/status/m0-concurrency.md`。
