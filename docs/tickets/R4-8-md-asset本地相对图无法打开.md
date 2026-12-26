# R4-8 `md-asset://` 本地相对图无法打开（F6）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src/**、apps/desktop/index.html（CSP）、apps/desktop/src-tauri/**（协议/白名单）
**Owner:** Frontend/Editor-UI + Rust Host
**里程碑:** M4

## 目标

修 beta.2 真机 F6：本地相对图「图片无法打开」（编辑期与导出？）。G1/G2 待示例文档；F6 是本地相对图核心。

## 疑点（按 `r4-decisions.md` R4-2 裁定）

1. Windows WebView2 自定义 scheme 实际请求 `http://md-asset.localhost/...`（`asset_protocol.rs` handler 已归一兼容），但 `apps/desktop/index.html` CSP `img-src 'self' data: https: md-asset:` **未放行 `http://md-asset.localhost`** → 图片被 CSP 拦（最可能）；放行 `http://md-asset.localhost`（与 `md-asset:` 并列；`connect-src` 若导出 fetch 用 `md-asset://` 走页面 fetch 也需 `md-asset:`/`http://md-asset.localhost`；导出 `createIpcProxyFetch` 对 `/^md-asset:/i` 直接 `fetch(url)` → 也走页面 fetch/CSP）。
2. 白名单同步时机：`host_assets_sync` 在打开/切标签时由 `createElectronAssetRoots(bridge)` 发；确认 Tauri 下 `docPath` 绝对路径/白名单含文档目录；`asset_url` 解析；`md-asset:///` vs `http://md-asset.localhost` 请求路径编码。
3. 导出 HTML 内联：`createHostAssetLoader` 对 `md-asset:` 走 `fetch(url)`（页面 fetch）→ CSP 同样；若 `fetch` 对 `md-asset://` 在 WebView2 被拦，需走 Tauri 的 `convertFileSrc` 或 Rust 读字节命令（不可新增命令；可让 `fetch` 走 `host_attachment?` 不行；或 `md-asset` 协议 `supportFetchAPI` 已注册？Tauri `register_uri_scheme_protocol` 默认支持 fetch？需真机/文档确认）。
4. 修后需真机复验编辑期显示 + 导出内联 + G1 示例文档。

## 验收

- [ ] Windows 真机本地相对图编辑期显示（`md-asset://` 或 `http://md-asset.localhost` 均可，CSP 放行）；越界路径 404；未保存文档占位；切文档白名单替换
- [ ] 导出 HTML 本地图内联（同协议/fetch 路径）
- [ ] `index.html` CSP 最小放行（不加 `*`）；单测（CSP 字符串/协议解析）；真机复验；G1 示例文档给锋哥

## Notes

- 立票：2026-12-24 锋哥 beta.2 回填 F6「图片无法打开」；G1/G2 待示例文档（`m4-beta2-issues.md` §三）；R4-2 裁定已预判 CSP（`http://md-asset.localhost`）。与 R4-9/R4-7 同批修。
- 2026-12-24 Frontend `49606a6`：`index.html` CSP `img-src` 加 `http://md-asset.localhost`、`connect-src` 加 `md-asset:`/`http://md-asset.localhost`（不加 `*`）；`services/tauri-asset-url.ts` Windows 归一 `md-asset:///c:/...`→`http://md-asset.localhost/c:/...`（mac 保持）；`rendererHost.toAssetUrl` + 导出 `createHostAssetLoader` 同路径；`createIpcProxyFetch` 对 md-asset/localhost 直取；定向 6 文件 75 passed；typecheck/build 绿；**待 run 29 真壳编译 + 真机 F6/导出内联复验**；Rust Host 2 协议核对失败（无 WIP）——若 run 29 真机仍红再查 Rust 侧。
- 2026-12-24 run 29（51503527249，head db646e5）：Windows/macOS 真壳出包 success；browser smoke + heavy 39 success；rust/tickets success；**frontend 唯一红**：`apps/desktop/csp-meta.test.ts` 旧断言 `connect-src === ['self']` 与 R4-8 新 CSP 不一致（不是产品 bug）→ Lead 修 `ac52823`（connect-src 期望 `['self','md-asset:','http://md-asset.localhost']`；img-src 加 `http://md-asset.localhost` 且断言无 `*`；csp-meta 8 passed）；待 run 30 复验 + r2 真机 F6。
- 2026-12-24 run 30 全绿 + **`v2.0.0-beta.2-r2` 已发**（id 495703928；exe 8,439,048 B sha `3558370c…8d3d`；`2.0.0-beta.2-r2-retest.md`）；待锋哥 r2 真机复验本格（R2-1..R2-7）。
- 2026-12-24 r3 复验仍「不对/无变化」：F6/R4-13 编辑期+导出仍不显示、拖图 R4-15 仍不显示；r3 编码路径/demo 修复未解决 → 需真机 DevTools 读数（`md-asset` 请求 URL/状态/`<img src>`）再定位；待续。
- 2026-12-26 收口（qa-2 审计）：r5 R5-1/R5-2 对、r6 R6-1 对：`md-asset://` 本地图编辑期/导出修复（`md-asset://localhost` normalize + CORS）；关票。
