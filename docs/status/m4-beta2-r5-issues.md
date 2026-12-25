# M4 beta.2-r5 真机复验：问题台账（锋哥 2026-12-25 回填）

> r5 Release `v2.0.0-beta.2-r5`（run 37，head `651f328`）；清单 `tests/manual/2.0.0-beta.2-r5-retest.md`。
> 回填（Windows）：**对 4 格**（R5-1 无标题行/工具栏 ⋯、R5-2 F6 本地图编辑期、R5-4 拖图、R5-5 回归）；**不对 1 格**（R5-3 F6 导出仍不内联）；R5-1 附意见「应用菜单太不明显，用户不容易发现」；mac E 组未回填。

| 格 | 结果 | 锋哥原话 | 处置 |
|---|---|---|---|
| R5-1 无标题行 + 工具栏「⋯」 | **对**（附意见） | 「对，但是『应用菜单』太不明显了，用户不容易发现」 | 去掉 `.app__bar` 生效（无 logo+文件名行）；**可见性**：工具栏最右改为 **「⋯ 菜单」**（图标+文字「菜单」；`showLabel`；CSS auto 宽 28 高、padding 0 10px）；待 r6 真机 |
| R5-2 F6 本地图编辑期 | **对** | — | `md-asset://localhost` normalize 修复生效（编辑期显示红底白边方块） |
| R5-3 F6 本地图导出 | **不对** | 「老样子」 | **根因**：`main.log` 无新的 `md-asset-404`（handler 没收到）→ 导出走页面 `fetch('http://md-asset.localhost/...')` 是跨源请求（页面 origin `http://tauri.localhost`），协议响应缺 **CORS 头** 被 WebView2 拦（`<img>` 不走 CORS 所以编辑期对）；**修**：`md-asset` 协议响应加 `Access-Control-Allow-Origin: *` + `Access-Control-Allow-Methods: GET, OPTIONS`（只读、白名单内、无凭据）；待 r6 真机 |
| R5-4 F5③ 拖图 | **对** | — | 拖图插入并显示（随 F6 编辑期修复） |
| R5-5 回归 | **对** | — | Ctrl+S 纵向/ Ctrl+Shift+P/ 图标 B/ 远程图/ 搜索/ 保存切标签 均与 r4 一致 |
| mac E 组 | 未回填 | — | 待真机（r6 mac 包） |

## 日志核对（r5 附件 main.log）

- 旧 404 行是 r4 的（00:28-00:30，`md-asset://localhost/...`）；r5 的 `assets-sync` 行（02:31 起）显示 `count=2 roots=...\fixtures-r4`，**没有新的 `md-asset-404`** → 编辑期 handler 已 200（R5-2 对）；导出失败是 **fetch 在到达 handler 前被拦**（CORS）→ 加 CORS 头。
- 若 r6 导出仍失败：请 Console 看 `fetch` 报错（CORS/blocked/404）与 `main.log` 是否出现新的 `md-asset-404`；备选：导出改走 `md-asset://localhost/...` 或读字节内联（需评估）。

## r6 计划（已落码待 run 38）

- R4-13：`md-asset` 协议响应加 CORS 头（`Access-Control-Allow-Origin: *`、`Access-Control-Allow-Methods: GET, OPTIONS`）。
- R4-16：工具栏最右应用菜单入口加文字 **「菜单」**（`AppMenuBar showLabel`；`.appmenu__trigger--kebab` auto 宽/10px padding/gap 4；App 传 `showLabel`；单测）。
- r6 同时含 macOS dmg/zip。
