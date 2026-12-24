# M4 beta.2-r3 真机复验：问题台账（锋哥 2026-12-24 回填 + 第二轮 DevTools 读数）

> r3 Release `v2.0.0-beta.2-r3`（run 33，head `bc1096a`）；清单 `tests/manual/2.0.0-beta.2-r3-retest.md`。
> 回填：**对 2 格**（R3-6 应用菜单 P3′、R3-9 回归）；**不对 6 格**（R3-1/R3-2 本地图、R3-3 拖图、R3-5 纵向跳、R3-7 Ctrl+K 冲突、R3-8 图标边缘）；R3-4 留空。

| 格 | 结果 | 锋哥原话 | 处置 |
|---|---|---|---|
| R3-1 F6 本地图编辑期 | **不对** | 「和上个版本没有变化」；DevTools：`Failed to load resource: 404 (Not Found)`；Network 里找不到 `md-asset` | 见下「404 定位」 |
| R3-2 F6 本地图导出 | **不对** | 同上 | 同上（导出行也 404 未内联） |
| R3-3 F5③ 拖文件 | **不对** | 「和上版本没有变化」 | 与 F6 同族（拖入 `assets/` 后相对图不显示） |
| R3-4 G2 远程图导出 | 留空 | 锋哥问「R3-4 的导出现象是什么」 | 答：打开 `远程图.md` → 导出 HTML → Edge 打开：百度 logo 那张应内联显示；GitHub 图标那张若你网络访问不了 raw.githubusercontent，应显示**占位图 + warning**（不静默、不卡死、不变成文字链接）；若看到「只显示文字/点击才能打开」= 失败图被导成链接（R4-14 待修）；请照实写你看到什么 |
| R3-5 Ctrl+S 纵向 | **不对** | 「横向没问题，纵向还是跳」 | 见下「纵向定位」 |
| R3-6 应用菜单 P3′ | **对** | — | 关 |
| R3-7 Ctrl+K 面板 | **不对** | 「快捷键与『连接』快捷键重复了」 | **已改 Ctrl+Shift+P / Cmd+Shift+P**（`isPaletteShortcut`/label/面板 foot/App 文案/单测；`format.link` 保持 Ctrl+K 不动）；锋哥已同意 |
| R3-8 图标 B | **不对** | 「图标 B 边缘是有弧度的，但是产品中的图标是直角形的。非常不好看」 | 根因：r3 生成的 icon PNG corner alpha = `ff`（不透明黑色角）→ 直角黑块；**已重生成**（抗锯齿圆角 + 透明 PNG/ICO/ICNS，16–1024 多尺寸）|
| R3-9 回归 | **对** | — | — |

## 404 定位（R3-1/R3-2/R3-3）

- 现象：`Failed to load resource: 404`；Network 里看不到 `md-asset`（WebView2 的自定义 scheme/`http://md-asset.localhost` 请求不在常规 Network 列表 → 服务器端返回 404，即 Rust `asset_protocol` handler 走 `not_found()`）。
- 最可能 404 来源（r3 仍红）：`normalize_request_url` 在 Tauri `convertFileSrc` 编码形态下解码后经 `asset_url_to_path` 的 `decode_uri_component` → 若 WebView2 把 URL 的 `%E6%9C%AC` 等**已解码成原始 UTF-8** 送进来，`asset_protocol_decode` 里 `%` 不在 → 段名含中文/空格 → `asset_url_to_path` 的 `decode_uri_component` 见非 `%` 原样收（合法）但**白名单 `to_file_key` 比较**/盘符大写不匹配 或路径含反斜杠未换成 `/` → 走 `not_found()`；**Lead 修**：`normalize_request_url` 在 localhost 形态下**总是整段解码（若含 `%`）→ `\`→`/` → 按 `md-asset` 段编码口径重编码（盘符小写 + 段 `encode_uri_component`）**，与 `asset_base_url` 输出一致；覆盖编码/原始 UTF-8/原生态三形态；单测更新。
- 若 r4 仍 404：请右键 → 检查 → **Elements** 里选中 `本地图.md` 的 `<img>` 看 `src` 属性值（右键「Copy → Copy outerHTML」发我）；Console 报错全文（含 URL）；或看 `%APPDATA%\HEHYMD\logs\renderer.log`。据此定白名单（`host_assets_sync` 是否收到 `C:\...\本地图.md`）/协议 URL 形态。
- 备用路线（若协议仍不通）：`window.__TAURI_INTERNALS__.convertFileSrc(路径, 'md-asset')`（Tauri 官方实现：`http://md-asset.localhost/{encodeURIComponent(path)}`）；或改走读字节 `host_attachment_read`?（无此命令，不新增）；或页面直接 `fetch`/`data:` 内联（导出侧可，编辑期需协议）。

## 纵向定位（R3-5 / R4-12）

- 根因候选：`flushActiveTableCellEdit` 在 Ctrl+S 前写回 doc（tile 重建）→ 同步还 `scrollTop` 之后 CM6 的 `measure` 在后续帧把高度图/滚动改掉 → 跳。**Lead 修**：flush 还 `scrollTop` 后再在 **rAF 两帧**各补还一次（`restoreTop`，仅当 `scrollTop !== top` 时设回；强拉只在差值出现时）；`m1-266` 点格（enter/clear/commit）不碰 scrollTop 照旧；typecheck + 3 表格测试通过；r4 真机复验。
- 若 r4 仍跳：请告诉我「跳的幅度/方向（往下跳多少像素）」；可改「flush 后不重建 tile（保留编辑面 DOM，只更新 doc）」的激进方案。

## 需锋哥确认

- R3-4 导出现象（见上）。
- 若 r4 的 F6 仍 404：Elements `<img src>` 的 outerHTML / Console 报错全文（拿到我继续修）。
- 图标 B 重生成后若还想微调（红把位置/门缝宽度/圆角大小）说一声。
