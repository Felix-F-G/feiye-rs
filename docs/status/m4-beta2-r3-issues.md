# M4 beta.2-r3 真机复验：问题台账（锋哥 2026-12-24 回填）

> r3 Release `v2.0.0-beta.2-r3`（run 33，head `bc1096a`）；清单 `tests/manual/2.0.0-beta.2-r3-retest.md`。
> 回填：**对 2 格**（R3-6 应用菜单 P3′、R3-9 回归）；**不对 6 格**（R3-1/R3-2 本地图、R3-3 拖图、R3-5 纵向跳、R3-7 Ctrl+K 冲突、R3-8 图标边缘）；R3-4 留空。

| 格 | 结果 | 锋哥原话 | 处置 |
|---|---|---|---|
| R3-1 F6 本地图编辑期 | **不对** | 「和上个版本没有变化」 | 仍不显示（r3 编码路径/红 demo 改了仍红 → 协议/白名单/DOM 层真因未定位；需 DevTools 信息） |
| R3-2 F6 本地图导出 | **不对** | 「和上个版本没有变化」 | 同上（导出行未内联） |
| R3-3 F5③ 拖文件 | **不对** | 「和上版本没有变化」 | 拖入图片仍不显示（同 F6 族） |
| R3-4 G2 远程图导出 | 留空 | — | 待补（或按 r2 已知：百度内联、GitHub 文字链接） |
| R3-5 Ctrl+S 纵向 | **不对** | 「横向没问题，纵向还是跳」 | scrollTop 只 flush 还仍跳（maybe measure 异步覆盖 / flush 时机） |
| R3-6 应用菜单 P3′ | **对** | — | 工具栏最右 ⋯ / 标签条只 tabs → 关 |
| R3-7 Ctrl+K 面板 | **不对** | 「快捷键与『连接』快捷键重复了」 | `format.link` 键位是 `Ctrl-k`/`Cmd-k`（`packages/editor-core/src/commands.ts:905`）→ **Ctrl+K 冲突**！需换键（见下） |
| R3-8 图标 B | **不对** | 「图标 B 边缘是有弧度的，但是产品中的图标是直角形的。非常不好看」 | 图标 B 替换后产品中显示**直角**（圆角丢失/ICO 渲染问题）→ 检查生成 PNG 圆角/ico 是否 alpha 丢失/安装器用不同图标；重新生成圆角正确 |
| R3-9 回归 | **对** | — | — |

## 需定

- **Ctrl+K 冲突**：`format.link` 用 Ctrl+K/Cmd+K（旧产品快捷键）。命令面板不能抢→选新键：**Ctrl+Shift+P**（VS Code 风格；建议，且不冲突）或 `Ctrl+/`? 查表：`Ctrl-Shift-k` 已用（deleteLine?）、`Ctrl-Shift-p` 未用。**Lead 拟改 Ctrl+Shift+P**（`isPaletteShortcut` 改；UI 文案改；mac `Cmd+Shift+P`），请锋哥确认。
- **F6 仍不显示**：需锋哥 DevTools（右键 → 检查 → Console/Network）`md-asset` 请求的 URL 与状态，或 F12 → 看 `<img src>`；没有读数难定位（r3 已试编码路径）。备选方案：改用 `convertFileSrc(path, 'md-asset')` 生成 URL（Tauri 官方推荐；`window.__TAURI_INTERNALS__.convertFileSrc` 在）或改用 `data:` 内联/命令读图（不新增命令）；**真机读数优先**。
- **R3-5 纵向仍跳**：flush 的 scrollTop 还原是同步设置，CM6 测量可能稍后覆盖 → 改 `requestAnimationFrame`/`view.requestMeasure` 后还；或 tile 重建后高度变化没及时还；也可「flush 写回后不重建 tile」（保留编辑态 DOM）——待查。
- **R3-8 图标直角**：生成 PNG 时圆角未生效/ICO 图像缺 alpha/Windows 用 16px 不同资源；检查 `apps/desktop/src-tauri/icons/*.png` alpha 与圆角，重新生成。
- R3-1/R3-2/R3-3 与 F6 同族；R3-7 冲突独立。
