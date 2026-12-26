# R4-13 本地图仍不显示（R2-1/R2-2；md-asset Windows）

**Status:** done
**Blocked by:** —
**写区:** apps/desktop/src-tauri/src/asset_protocol.rs、apps/desktop/src/**、tests/manual/fixtures-r4/**
**Owner:** Lead + Rust Host/Frontend
**里程碑:** M4

## 目标

r2 仍：`本地图.md` 红方块看不到（编辑期）；导出 HTML 点击「本地图」报「未找到文件」（导出未内联）。样例 `demo.png` 被锋哥看到「黑色块」——**实际文件损坏**（79 B；IDAT CRC 错、zlib 截断；旧 base64 生成坏 PNG）。

## 疑点/已修

1. **样例 PNG 坏**：已重生成 32×32 红底白边合法 PNG（111 B，IDAT 可解、CRC 正确）；`本地图.md` 文案更新；`r4-samples.zip` 重建（r3）。
2. **Tauri `convertFileSrc` 整段 encodeURIComponent**：`C:\a\b.png` → `C%3A%5Ca%5Cb.png`；WebView2 自定义协议可能以编码路径送进 handler；旧 `normalize_request_url` 只处理原生态 `c:/...` → `asset_url_to_path` 拒（`%3A` 非 `:`）→ 404。**Lead 修 `asset_protocol.rs`**：localhost 形态若含 `%3A`/`%5C` 先整段解码 + `\`→`/` 再交 `asset_url_to_path`（原生态仍保留编码逐段解）；新增单测（编码 Windows 路径/中文文件名/原生态）；**待 run 31 真壳编译 + r3 真机**。
3. 导出「点击本地图报未找到文件」：若页面 `fetch('http://md-asset.localhost/...')` 也因同一 404 → loader 返回 null → 导出保留相对 `src`（`assets/demo.png`）→ Edge 点击相对路径报未找到；R4-13 修后应内联。若仍失败，查导出 `createIpcProxyFetch` 对 localhost 形态走页面 fetch（CSP connect-src 已放行）与 Tauri fetch 自定义 scheme 支持。
4. 若 r3 仍不显示：请锋哥右键 → 检查 → Network 看 `md-asset` 请求 URL/状态 + Console 报错（或 `renderer.log`）；据此定位白名单（`host_assets_sync` 是否收到绝对 docPath）/协议。

## 验收

- [ ] 真机 `本地图.md` 编辑期显示红底白边方块；导出 HTML 内联 data URI；越界 404；未保存占位；切文档白名单
- [ ] run 31 编译；r3 真机；样例 zip 更新（demo 合法）

## Notes

- 2026-12-24 r2 回填 R2-1/R2-2（`m4-beta2-r2-issues.md`）；`normalize_request_url` 编码路径修 + demo.png 重生成；待 run 31/r3。
- 2026-12-24 run 33 全绿 + **`v2.0.0-beta.2-r3` 已发**（id 495826426；exe 8,446,026 B sha `5b36b80d…208c`；r3-retest R3-1..R3-9）；待锋哥真机复验。
- 2026-12-24 r3 复验仍「不对/无变化」：F6/R4-13 编辑期+导出仍不显示、拖图 R4-15 仍不显示；r3 编码路径/demo 修复未解决 → 需真机 DevTools 读数（`md-asset` 请求 URL/状态/`<img src>`）再定位；待续。
- 2026-12-24 锋哥 DevTools：`Failed to load resource: 404`（Network 无 md-asset）→ 仍 404；Lead 改 `normalize_request_url`（localhost 形态一律解码→`\`→`/`→段编码重编码，盘符小写；与原生态/编码/原始 UTF-8 三形态兼容）；单测更新；待 run 34/r4。若 r4 仍 404 需 `<img src>` outerHTML/Console 全文。
- 2026-12-24 真机 Console URL 定位：`md-asset.localhost/c:/Users/guofengbj/Desktop/Feiye/fixtures-r4/assets/demo.png`（盘符小写、正斜杠、原始 UTF-8，无 %3A/%5C；`<img src>` 被 `data-md-state=unresolved` 替换=图片 error → 404）。R4-13 修二：`normalize_request_url` 对 localhost 形态**一律**解码→`\`→`/`→段重编码（不再按 %3a/%5c 分支）；单测加真机形态；`host_assets_sync` 兼容 camelCase/snake_case 参数（原生 docPaths；snake 兜底）；`handle_asset_request` 404 写 main.log `md-asset-404`（url/normalized/path/roots/reason）；待 run 34/r4 真机；若仍 404 看 `%APPDATA%\HEHYMD\logs\main.log`。
- 2026-12-25 run 35 全绿 + **`v2.0.0-beta.2-r4` 已发**（id 496755336；Windows + macOS；r4-retest）；待锋哥真机复验。
- 2026-12-25 r4 仍 404：r4 已写 `main.log` `md-asset-404`；r5 加 `assets-sync` 日志 + 恢复 `host_assets_sync(doc_paths: Vec<String>)` 单参数（r4 双可选参数有反序列化风险）；待锋哥 `%APPDATA%\HEHYMD\logs\main.log` 行 + r5。
- 2026-12-25 真机 main.log 定因：handler 收到 `md-asset://localhost/c:/...`（不是 http://md-asset.localhost）；`normalize_request_url` 加该形态（`0a350ce`）；单测加真实 URL；**r5 已发**（id 496832937）待真机复验。
- 2026-12-25 r5：编辑期/拖图 **对**（`md-asset://localhost` 修复生效）；**导出仍不内联**：main.log 无新 `md-asset-404` → 页面 `fetch('http://md-asset.localhost/...')` 跨源被 CORS 拦（`<img>` 不走 CORS）；**修**：协议响应加 `Access-Control-Allow-Origin: *` + `Access-Control-Allow-Methods: GET, OPTIONS`；待 r6。
- 2026-12-26 收口（qa-2 审计）：r5 R5-2 对（编辑期）+ r6 R6-1 对（导出）+ R6-3 回归：本地图 `md-asset://localhost` normalize + CORS；关票。
