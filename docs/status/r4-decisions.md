# M4 开工裁定（锋哥 2026-12-23「开始 M4」+ Lead 按推荐落定）

> 依据 `docs/status/r4-readiness.md`（QA-2 `f022b57`）；锋哥回复「开始 M4」；Lead 按推荐落定 5 项，开工后如有偏差再报锋哥。

| # | 决定 | 内容 |
|---|---|---|
| ① | **同步首帧：A** | Tauri `initialization_script` 在页面脚本前注入只读 `window.__FEIYE_BOOT__ = { platform: 'win32'|'darwin'|'linux', settings: string|null, mica: boolean }`；前端 `main.tsx` 首帧前消费（`settings.snapshot`/`platform`/`shell.mica`），不再落 localStorage 兜底；`host_settings_snapshot` 既有 command 保留。 |
| ② | **R4-2 搜索 targets：A** | `collectSearchTargets` 语义迁 Rust（`crates/md-core` 或 `crates/host`）+ 旧 TS 生成 targets 做 oracle 差分；修订 ADR-0003 D4/D6 口径（M4 修订）；搜索引擎补 `SEARCH_MAX_*`/取消/进度/截窗；`host_search_start/cancel` + `host://search/batch` 接线；Tauri 后台线程不阻塞 UI。 |
| ③ | **R4-6：2a 保留 browser/e2e 腿** | R3-9 469 条 e2e 在 browser 腿；R4-6 = import 实况审计 + 边界标注 + 死代码候选；**不改名 `md-edit-helpers`**（新仓无此包）；删整篇解析/导出不判/延后；全部 Pod 本地可做。 |
| ④ | **M1 残留探针按依赖并入** | R1-7（出包链）/R1-8（旧版升级）→ R4-3；R1-4（打印/PDF）/R1-5（mac open-file）→ R4-4；R1-3（菜单/快捷键）/R1-6（IME/高 DPI）→ R4-1c/R4-2 真机项；做不到登记延后/不判，不硬凑。 |
| ⑤ | **R4-3：NSIS 为主，WiX 不判/延后** | 旧 1.12.2 交付 = setup + test-docs（无 WiX）；NSIS 主交付；mac zip+dmg；test-docs 门（R4-5）；包身份四数；未签名策略（ADR-0027）；WiX 记「不判/延后（旧交付无；如锋哥要求再做）」。 |

## 批次顺序

R4-1a（设置/journal/首帧注入）→ R4-1b（附件/剪贴板图片/工作区/assets）→ R4-1c（关窗确认/菜单/窗口/外壳/诊断/启动/剪贴板/appMenu）→ R4-2（搜索/监听/md-asset/远程图）→ R4-3+R4-5（出包链/test-docs/四数）→ R4-4（真机/迁移/打印/PDF/mac）；R4-6 并行。

## 写区（本波）

- Rust Host：`crates/host/**`（settings/journal）、`apps/desktop/src-tauri/**`（commands/lib 注入）——R4-1a Rust。
- Frontend：`apps/desktop/src/**`——R4-1a TS（boot 消费/settings/journal 桥/测试）。
- QA-2：`scripts/lib/test-docs-gate.mjs`、`scripts/lib/dist-identity.mjs`、`scripts/verify-package.mjs`、`tests/**`、`docs/**`——R4-5。
- Architect：`docs/adr/0003*`、`docs/status/r4-6-import-audit.md`、`docs/status/r4-2-search-targets.md`——R4-6 + ADR 修订（只读分析/文档；不改产品码）。

## P1 搜索语义裁定（2026-12-23，Lead）

- **A-2 保旧**：Tauri 跨文件搜索保持旧 1.12.2 `scanTexts` **行级原文**语义（与 browser/e2e 腿一致，严格 parity；不改为 targets 渲染文本）；`collect_search_targets` Rust + oracle 仍落（纯能力/未来 in-doc find；R4-2 生产消费者=无，票尾记）；引擎补 `SEARCH_MAX_*`/取消/generation/进度/截窗。Architect 在 ADR-0003 / `r4-2-search-targets.md` 记 P1=A-2。

## R4-3/R4-4 设计稿裁定（2026-12-23，Lead；Architect `5ff48be`）

- **R4-3**：P1 **做自定义 NSIS 模板**（R4-4 前；先 CI/四数/test-docs/mac zip，再 NSIS 模板对齐旧安装器：默认目录 `%LOCALAPPDATA%\Programs\Feiye`/卸载器名/Uninstall 键 `HEHYMD`/开始菜单卸载/卸载删除数据勾选/旧名清理；模板 runner 编译失败则降级记录并另票，不阻塞四数）；P2 mac **dmg 主 + zip 备**；P3 包体报告不阻断；P4 `release/` 保留最近两版；P5 R4-3 出包实跑后关 R4-5。`package.json` `test:scripts` 与 CI docs-checks 改 `node --test scripts/*.test.mjs`（纳入 R4-5 三测试）；`verify-package` 仅 `--test-docs <zip>`；setup.exe 四数用 `computeArtifactFourNumbers` 薄 CLI；mac `--bundles app,dmg,zip` 待 runner 实测否则 `ditto`。
- **R4-4**：P1 真机 3 批（A+B / F+G / C+D+E）；P2 1.12.2→2.0 实机升级必做；P3 mac 真机留正式版（R4-4 mac 格不判/延后，R1-5 挂）；P4 打印/PDF 等 R1-4（未落→不判/延后）；P5 文件关联 C1–C5 必做；P6 关票引用 R1-4/R1-5/R1-8 读数或「不判+理由」；R4-4 清单交 QA 按 `r4-4-migration.md` §2 落 `tests/manual/<新版本>-r4-acceptance.md`（待 R4-3 出新包）。

## R4-1c Rust 落码后裁定（2026-12-23，Lead；Rust `802a995` 31→49 条）

- **关窗确认**：Tauri `CloseRequested` 状态机已有（dirty=0 直关；dirty>0 `prevent_close`+`host://close/prompt`+`host_close_answer` discard/save-all/cancel；10s 超时取消；`host://files/close-discarded`）；**两行 App 切换由 Lead 直接改**（`hasNativeFiles()` 由 Tauri close 桥在场判定；`menuHost` 装配条件加 `runtime === 'tauri'` 且 `rendererHost.popupMenu !== undefined`）——Rust 部分已落，切换非投机。
- **`host_menu_popup`**：Tauri 2.11 无 `Menu.popup` 等价物 → **保持明确 Err**，右键菜单待 R4-1c 后续（自绘/插件）另票；**`host_menu_copy_image`** 图片解码/剪贴板图片 API 未接 → 保持 Err。其余 `host_menu_*` 已落。
- **`write_clipboard_html`**：只写 text/plain 兜底；HTML flavor 双写另票/后续。
- **`edit.*` role**：`document.execCommand` best-effort（原生 Predefined 项权威）；真机手感 R4-4。
- **标题栏色值**：`host_shell_report_titlebar` 校验暂存不应用（Tauri 2.11 无 Windows WCO 等价 API；`data-mica` 仍恒 false；R3-1 已登记）。
- **`host_remote_image_fetch` / `host_watch_sync`**：仍不注册（R4-2 后续：远程图纯 guard 已落 `bf9f9be`；监听 Rust Core-2 中断待重试；`md-asset://` 协议注册未落）。

## R4-2 余项裁定（2026-12-23，Lead；Rust `84bef3f` 49→51 条）

- **`md-asset://` 协议**：已注册（Tauri `register_uri_scheme_protocol`，白名单/长路径/MIME/404；兼容 `http(s)://md-asset.localhost` 归一）；**Windows WebView2 若走 `http://md-asset.localhost`**：R4-4 真机若证实需放行该源，Frontend 在 `index.html` CSP 加 `http://md-asset.localhost`（与 `img-src 'self' data: https: md-asset:` 并列）或改用 `convertFileSrc`；禁止为绕过放宽到 `*`。
- **远程图真实 HTTP**：**引入 `reqwest`**（lock 已有 0.13.5；需联网拉源码/TLS feature 一次：`reqwest = { version = "0.13", default-features = false, features = ["rustls-tls", "http2"?] }` 或最小 `["rustls-tls"]`；Rust Host 2 接入 `RemoteImageHttp` 真实实现；Pod 可联网（cargo 镜像）；若拉不到则保持明确 `network:` 错误并记票尾，不伪造成功）。
- **监听**：轮询后端（100ms + 250ms 去抖 + 500ms 自写忽略 + 降级事件）已接 `host_watch_sync`（51 条）；`notify` 事件驱动后端**不在 lock、不硬加** → 记「轮询后端替代，notify 后续/另票」；`mark_self_write` 已接 `files_save`/`write_export_html`；附件/工作区写通道不接（旧同口径）。
- **`host_files_export_pdf`** 仍不注册（PDF 不判/延后 R1-4/R4-4）；51 条 = 52 − PDF。
- R4-4 真机项：`md-asset` 加载/远程图/监听外部改文件/自写时序/降级。

## 2026-12-25 锋哥新要求：每次打包必须带 macOS 包；macOS 真机环境已就绪

- **打包口径（即日起，所有后续 Release）**：每次打包/Release 必须同时发布 **Windows 安装包（exe）+ macOS 包（dmg + zip 备件）**，并附 test-docs、包身份四数（Windows + macOS）、验收清单、示例 zip、SHA256SUMS；不再只发 Windows。CI 的 `package-macos` 已产出 dmg + zip（artifact `feiye-macos-probe`），发布时须下载并上传到 Release。
- **macOS 真机验收纳入 R4-4**（不再「留正式版」）：E 组（mac）真机可验：dmg 安装/挂载、未签名 Gatekeeper 打开方式、启动/窗口、图标 B、主题/编辑/保存/打开对话框、导出 HTML、本地图 `md-asset://`（mac WKWebView 保持 `md-asset://`）、远程图、搜索、Ctrl+Shift+P（Cmd+Shift+P）、关闭确认、菜单（mac 系统菜单栏，无命令栏/无 AppMenuBar）。**已知缺口（不判/待 R1-5）**：mac `open-file` Apple Event（双击 `.md`/文件关联）R1-5 未接；R4-11 mac 外壳走系统菜单栏；dmg 未签名/未公证（Gatekeeper 需右键打开）；`Cmd+Q`/`Cmd+M` 由系统菜单。
- **R1-5/R1-7**：mac 真机环境就绪后可验证/收口（R1-5 mac open-file 仍待实现；R1-7 出包链 mac dmg/zip 已产）。
- r4 Release 资产：Windows exe + macOS dmg + macOS zip + test-docs + `DIST-IDENTITY.json`（Win）+ `DIST-IDENTITY-macos.json`（dmg/zip 四数）+ acceptance/r4-retest + r4-samples + SHA256SUMS。

## 2026-12-25 锋哥：Windows 代码签名暂不做

- 锋哥：「Windows 签名那就先不用做了。」→ **Windows 包保持未签名**（SmartScreen「未知发布者/Windows 已保护你的电脑」→ 点「更多信息 → 仍要运行」属预期）；不采购证书/不接 Azure Trusted Signing；后续需要再开票（OV/EV/Azure 方案已给：证书类型/成本/SmartScreen 信誉差异）。
- macOS：r6 起 ad-hoc 签名（未公证；首次右键打开/`xattr -dr com.apple.quarantine`）；正式分发如需 Developer ID + notarization 另议。
- r6（`v2.0.0-beta.2-r6`，run 39，head `9f827a4`）已发：Windows 未签名 + macOS ad-hoc 签名 + CORS 导出修复 + 「⋯ 菜单」；待 r6 真机回填（Win R6-1..R6-3 + mac E 组）。
