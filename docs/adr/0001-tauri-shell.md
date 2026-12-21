# ADR-0001: Tauri 2 壳与宿主边界（新仓草案）

- **状态**：draft（M0 草案；随 R0-2/R0-9 评审，Accepted 需 Lead/锋哥拍板）
- **日期**：2026-12-21
- **Deciders**：Architect 起草；Lead 转呈锋哥
- **关联旧仓 ADR**：0001（包边界）、0003（单一渲染器）、0006（双运行时边界）、0011（白名单）、0012（资产纪律）、0014（远程图代理）、0025（文件树写通道）、0027（macOS 第二目标）
- **相关文档**：[crate-boundaries](../architecture/crate-boundaries.md)、[ipc-contract](../architecture/ipc-contract.md)、[ADR-0002](0002-ipc-contract.md)、`../HEHY/rust-refactor/总体设计.md` §3/§4

## Context

旧仓是 Electron 45 + React/TS/CM6（`HEHY/src/AGENTS.md` §技术栈）。换 Tauri 2 壳的收益落在包体与内存（electron-builder 安装包约 120 MB、47k 档 RSS 533 MB），而 CM6 的混合预览/表格/IME（`editor-core` 18,383 LOC）在 Rust 栈没有等价物，故**保留 React + TS + CM6 前端，Rust 只接壳与宿主/核心**（`HEHY/analysis/arch-research.md` §0/§2）。

新仓 M0 已落 5 个 workspace package：`apps/desktop/src-tauri`（`feiye-app`）+ `crates/{md-core,export,host,ipc}`（`feiye-rs/Cargo.toml`）。本 ADR 钉住「什么进 Rust、什么留 TS、宿主边界在哪」；IPC 细节见 ADR-0002。

## Decision

1. **壳**：Tauri 2（`tauri` / `tauri-build` 2.x）只在 `feiye-app` 依赖，且**按 `cfg(any(target_os = "windows", target_os = "macos"))` 门控**；Linux 编占位分支（不启动窗口），保证 Pod/ubuntu CI 的 `cargo fmt/clippy/test` 可跑，Linux 不是产品目标（`apps/desktop/src-tauri/Cargo.toml`、`src/lib.rs`）。Windows 11 x64 主、macOS arm64 次（旧 ADR-0027）。
2. **前端保留**：`packages/editor-core`、`packages/widgets`、`themes/`、`apps/desktop/src`（React 壳 + `shared`）保留 TS；`editor-core`/`widgets`/`themes` 不进 Rust。`editor-core` 的内部机制（ADR-0002/0009/0013/0016/0017/0018/0019/0020/0021/0023/0026）不变。
3. **crate 边界**：目标 12 crate（`app`/`ipc`/`fs-host`/`settings`/`search`/`outline`/`attach`/`asset-proto`/`remote-fetch`/`md-core`/`export`/`platform`），**M0 只落 5 个**（`app` + 宿主聚合 `fye-host` + `fye-md-core` + `fye-export` + `fye-ipc`）；M2 拆 `outline`、M4 拆其余 7 个并移除 `fye-host`（目标 12 不含 `host`）。依赖方向（单向、禁环、`fye-ipc` 不依赖 tauri）见 [crate-boundaries](../architecture/crate-boundaries.md) §3。 **M1 临时 TS 基线**（R1-9）：`packages/host`、`packages/markdown-core`、`packages/export` 在 M1 期间保留为临时 TS 基线（Frontend/Editor-UI 维护；`apps/desktop/vite.config.ts` 由 Rust Host/Platform 维护），让 M1 前端可跑；**R2 用 `fye-md-core`/`fye-export` 替换、M4 用 Rust host 替换后删除**；编辑期同步 helper 按 ADR-0003 长期留 TS，不属临时基线。
4. **渲染层只见接口**（继承 ADR-0006）：`FileService`/`RendererHost` 接口保留；新增 `runtime: 'tauri'` 与 `tauri-file-service.ts`/`tauri-renderer-host.ts` 适配器；`window.host` 的对象形状保留（由新桥模块装配），旧 `preload/index.ts` 不复制、按 ADR-0002 重写。
5. **安全边界不变**（继承 ADR-0011）：三套 CSP 模板不许混用；`md-asset://` 用 `register_uri_scheme_protocol` 注册、白名单算法照搬（解码→resolve→relative→拒 `..`）；`open-url` 协议白名单、DOMPurify 白名单、扩面规则（ADR-0011 §4）一字不改。**桌面 renderer CSP 的 Tauri 载体（`tauri.conf.json` `app.security.csp` 或等价物）在 M1 实测前不写死**——当前 `app.security.csp` 是 `null`（R0-4 骨架），属**待补齐的欠口**，不满足旧 ADR-0011 的安全语义。
6. **平台**：macOS 口径继承 ADR-0027（Win 主 + mac arm64、Linux 不做、两列键位单表、ad-hoc 不公证、最低 macOS 13）；mac 出包链/`open-file`/窗口 chrome 由 Tauri 重做（M1 探针 R1-4/R1-5/R1-7 回填）。
7. **签名/公证/自动更新 2.0 不做**（`AGENTS.md` §硬规则）。

## Consequences

- 安装包/内存收益待真机实测（`docs/spec/M0-scope.md`、总体设计 §9）；不承诺数字。
- 保留 CM6 意味着渲染层仍跑 V8/JS；输入延迟收益靠「解析/索引/大纲/搜索移出渲染线程」（M2/M4），M6 实测不达标再评估 WASM（不预先承诺）。
- 5 个 crate 的 M0 形态与 12 个目标 crate 之间有演进步骤；拆分动作落 `Cargo.toml` 并同步本 ADR §3 与 crate-boundaries。
- Tauri 2 能力边界（菜单/打印/剪贴板/同步 IPC/拖放/单实例）凡未实测者在 ipc-contract §10 标「待验证」，不写入承诺。
- `editor-core`/`widgets` 在同步路径上依赖 `markdown-core` 的运行时 helper（见 crate-boundaries §5.8 / ADR README §3.5）；已按 [ADR-0003](0003-sync-helpers-boundary.md) 草案取 **A**（Lead 2026-12-21）：整篇解析/导出/搜索/索引迁 Rust，编辑期同步 helper 留 TS 作渲染支撑；「M2 生产路径无 TS core」口径按 ADR-0003 §2 解释。

## Alternatives considered

- **纯 Rust 原生 UI**：`editor-core` 无可比等价物，功能对齐不可保（arch-research §2）。否。
- **Electron + napi-rs 增量**：壳成本不改善（安装包/内存大头在 Electron）。否（仅作 A 阶段 2 的备选手段）。
- **浏览器预览包单文件**：旧仓已退役为内部测试/e2e 主干（ADR-0006 定位更新），不做交付形态。否。
