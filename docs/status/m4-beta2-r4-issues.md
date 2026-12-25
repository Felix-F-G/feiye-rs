# M4 beta.2-r4 真机复验：问题台账（锋哥 2026-12-25 回填）

> r4 Release `v2.0.0-beta.2-r4`（run 35，head `9872ff1`）；清单 `tests/manual/2.0.0-beta.2-r4-retest.md`（Windows R4-1..R4-8 + macOS E1..E10）。
> 回填（Windows）：**对 4 格**（R4-4 Ctrl+S 纵向、R4-5 Ctrl+Shift+P、R4-6 图标 B 圆角、R4-7 远程图导出）；**不对 4 格**（R4-1/R4-2 F6 本地图仍 404、R4-3 拖图仍不显示、R4-8 多出一层标题行）；mac E 组未回填（待真机）。

| 格 | 结果 | 锋哥原话/截图 | 处置 |
|---|---|---|---|
| R4-1 F6 本地图编辑期 | **不对** | 「还是老样子，如果需要日志文件，请告诉我路径」 | 仍 404；r4 已把 404 写 `main.log` 的 `md-asset-404`（url/normalized/path/roots/reason）+ r5 加 `assets-sync`（count/roots）；**日志路径 `%APPDATA%\HEHYMD\logs\main.log`**（`C:\Users\guofengbj\AppData\Roaming\HEHYMD\logs\main.log`）；请发 `md-asset-404` / `assets-sync` 行 |
| R4-2 F6 本地图导出 | **不对** | 「还是老样子」 | 同 R4-1（导出走同一 404） |
| R4-3 F5③ 拖图 | **不对** | 「还是老样子」 | 同 R4-1（拖入后图片相对 src 走 md-asset 404） |
| R4-4 Ctrl+S 纵向 | **对** | — | R4-12 关（待真机其他表/自动保存抽样） |
| R4-5 Ctrl+Shift+P | **对** | — | R4-16 Ctrl+Shift+P 关（Ctrl+K 仍链接） |
| R4-6 图标 B 圆角 | **对** | — | 图标 B 关（圆角/透明） |
| R4-7 远程图导出 | **对** | — | R4-14 已关 |
| R4-8 应用菜单 P3′/回归 | **不对** | 截图 `应用菜单.png`：原生标题栏「扉页」下**又多了一行**（logo 图标 + `2.0.0-beta.2-r4-retest.md`），再工具栏/标签条；「咱们之前定的是放在工具栏最右侧三个点；你现在做的是又加了一层标题栏，用图标表示应用菜单栏」 | **根因**：`.app__bar`（旧标题行，含 AppMenuBar logo + `.app__doc` 文件名）在 Tauri Windows 仍渲染（r2/r3 被原生标题栏遮住/不明显，r4 可见）→ 多一行；**Lead 修**：Tauri Windows（`!macShell && hasTauriHost()`）**不渲染 `.app__bar`**（浏览器/Electron 保留旧标题行；mac 保留）；应用菜单只留工具栏最右「⋯」（P3′）；待 r5 真机 |

## F6 仍 404：待锋哥日志（r4 已写）

- **日志路径**：`%APPDATA%\HEHYMD\logs\main.log`（即 `C:\Users\guofengbj\AppData\Roaming\HEHYMD\logs\main.log`；也可在应用里「帮助/诊断 → 打开日志目录」）。
- 请搜索 `md-asset-404` 与 `assets-sync` 两行（各复制一行即可；含 `roots=` 与 `reason=`）；r4 的 `md-asset-404` 有 `url/normalized/path/roots/reason`，r5 的 `assets-sync` 有 `count/roots`。
- 若 `roots=` 为空 → `host_assets_sync` 没收到/没调用（白名单空 → 一切 404）；若 roots 有 `fixtures-r4` 而 path 对不上 → `asset_url_to_path`/路径大小写；若 `reason=read-failed` → 读盘（文件不存在/长路径/权限）。
- r5 已加 `assets-sync` 日志 + 恢复 `host_assets_sync(doc_paths: Vec<String>)` 单参数（避免 r4 双可选参数在 Tauri 反序列化上的风险）；r4 的 `md-asset-404` 行仍可用于先定位。

## r5 计划（已落码待 run 36）

- R4-8：Tauri Windows 不渲染 `.app__bar`（去掉多出的标题行；标签条 + 工具栏 + 工具栏最右「⋯」；无 logo/文件名行）；浏览器/Electron 保持旧标题行；mac 保留系统标题行占位。
- R4-13：`host_assets_sync` 恢复单参数 `doc_paths`（camelCase `docPaths`，与 `suggested_name` 同口径）；`assets-sync` 日志（count/roots）；`md-asset-404` 日志保留。
- r5 同时含 macOS dmg/zip（新要求：每次打包带 macOS）。
