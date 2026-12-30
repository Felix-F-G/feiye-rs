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
- **「对」不等于全对**（2.0.1–2.0.9 教训）：回填「对」只覆盖主路径；回填后追问边界——撤销、剪贴板、图片（本地/远程）、下一行、正文、多页、取消；修复后补边界回归；不把「对」当「全部完成」。
- **证据优先**：截图 / 错误原文（如 `os error 786`）/ 附件（PDF 看 `/Subtype /Image` 计数）/ 日志（`md-asset-404`、`assets-sync`、`open-urls`）先于猜；同族路径（档位 × 事件 × 坐标 × 焦点）一次列全。
- **最终版口径**：真机回填前只叫「候选」；能合批不拆版；真机全对才宣布最终；「假设通过」不写成绿。

### 发布/热修 runbook（2.0.1–2.0.9 复盘；可执行清单见 `docs/guides/release-runbook.md`）

- **顺序**：bump（版本 11 文件：根 `Cargo.toml`/`Cargo.lock` 5 个 fye-*、`tauri.conf.json`、根/`apps/desktop` `package.json`、`src-tauri/README.md`、`lib.rs`/`commands.rs`/`crates/host/src/lib.rs` 断言）→ release-notes + 测试 → `about-release` 文案预检 → typecheck/build → push → **核对远端 head** → dispatch run → 等全绿 → 下载 artifact（校验大小/`testzip`；损坏重下）→ 填清单四数 → 重建 test-docs → tag/release → 上传 11 项 → 更新 `docs/guides/release-notes.md`/票/回填 → 收口 push。
- **release-notes 文案规则**（`about-release` e2e 按子串判历史条目）：当前条**不带版本前缀**；**当前条不得包含任何历史版本条目的整句/子串**；「已知缺口」条逐版区分措辞；当前条与历史条不同字面；发布前本地跑 `release-notes.test` + 预检（`scripts/check-release-notes.mjs` 或临时脚本：当前条对历史条 `includes` 全 false）。
- **CI/推送/下载**：push 脚本 `--history` 每次重写全历史（10–20 分钟）；不边推边 kill/重启；失败（`ensureBlob`/`updateTree` 201 空体、限流）退避重试并核对远端 head；**取消 ≠ 失败 ≠ 绿**；mac job 排队 10+ 分钟可能被取消 → 同 head 重跑，发布取同 head 的 Windows + macOS 包并记各自 run id；artifact 因 `target/release/bundle` 累积旧版到 55–144 MB → 上传前清旧版（或只收当前版本）；下载后 `testzip`/大小核对，`curl -C -` 续传损坏要重下。
- **已知缺口/不判**：照实写；不把未验/假设通过写成绿；Release notes 与资产 SHA/四数/版本一致。

### Tauri 平台差异与已踩坑（2.0.1–2.0.9）

- **打印/PDF**：Tauri 2.11 无 Electron `printToPDF` 等价 API（wry `print()` 仅 macOS 弹对话框；`window.print()` 全平台可用）；A 路线 = 隐藏 iframe 加载打印版 HTML（`createHtmlExporter` print 管线）→ `window.print()` 系统打印对话框（Windows 选 Microsoft Print to PDF / macOS 存储为 PDF）；Electron 仍 `files.exportPdf` 直存 `.pdf`；浏览器 `exportPdf=null`；**不加命令/依赖**（`host_files_export_pdf` 仍不注册）。
- **打印 iframe 图片**：导出 HTML 的 `<img>` 带 `loading="lazy"`；iframe 放视口外（`left:-10000px`）→ 懒加载不触发 → PDF 0 图。修法：视口内透明层（`left:0; top:0; opacity:0; pointer-events:none; z-index:-1`）+ `load` 后全部 `loading="eager"` + 等图片（3s 兜底）/字体（4s 兜底）再 `print()`。
- **右键菜单（A 方案）**：Tauri 走渲染层自绘 `ContextMenu`（复用 `buildContextMenu` 模型）；`host_menu_popup`/`host_menu_copy_image` 仍 Err；自绘菜单根/子菜单必须带 `data-cell-edit-keep`（否则 `tableCellEditGuard`/`flushOnFocusOut` 在点菜单时把格编辑态写回退出 → 整格/下一行/正文打错）；菜单根限高可滚 + 子菜单 `position: fixed` 按锚点定位（贴右翻左/贴底上收）；`overflow: auto` 的父容器会裁 `left:100%` 子菜单。
- **剪贴板**：Windows 组策略可能禁 PowerShell（`写剪贴板失败…os error 786`）；`copyText` 宿主失败回落 `navigator.clipboard.writeText`；复制图片（`host_menu_copy_image`）仍 Err（置灰）。
- **滚动条槽位**：录入跳动用 `scrollbar-gutter: stable`（只右侧；`both-edges` 会动窄窗重排几何 → `m1-97` 徽标漂移 25.89px）；`m1-229` 余量按 client 区量（排除滚动条 chrome）。
- **NSIS**：`bundle.windows.nsis.installerIcon`/`uninstallerIcon = icons/icon.ico`；`hooks.nsh` 不做与用户开关冲突的无条件动作（桌面快捷方式由完成页勾选/静默安装创建；不勾选不建）；模板对齐实际 tauri-bundler 版本（2.9.4 模板，非 CLI 2.11.x）；hooks 与模板同名旧名清理冲突检查（`uninstall-HEHYMD.exe`）。
- **能力矩阵**：Electron 有 / Tauri 无/替代的项（打印、原生菜单、剪贴板图片、`host_menu_popup`）在票面/文档显式维护；用户可见 parity 缺口（旧有/新无）不得留到最后；新增能力先做最小探针。

### 测试契约（2.0.1–2.0.9 教训）

- `about-release` e2e：主区不得出现历史条目（按子串/整行）；当前条不得含历史条原文；改 release notes 后跑它；「已知缺口」逐版区分。
- `m1-229` 7.3：左右余量按 **client 区**（排除滚动条槽位/滚动条 chrome）量；`scrollbar-gutter` 改动跑 `m1-229`/`m1-97`。
- `services-tauri.test` 等能力断言随能力矩阵更新（`exportPdf` 2.0.8 起非 null；`host_files_export_pdf` 仍不注册）。
- 测试改动写理由（产品契约变更）；每修补单测/回归（`App.tab-rename.test.tsx`、`export-pdf.test.ts`、`ContextMenu.test.tsx` 等）；不把测试改成「跟着实现走」。
- 热修版（小改）也要：立票/回填/清单/Release notes/回归，不跳过 `about-release`/能力断言/`check-tickets`。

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
