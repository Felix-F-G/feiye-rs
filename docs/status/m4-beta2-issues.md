# M4 beta.2 真机验证：问题台账（锋哥 2026-12-24 回填）

> beta.2 Release `v2.0.0-beta.2`（run 28，head `a0f4b38`；Windows）；清单 `tests/manual/2.0.0-beta.2-acceptance.md`。
> 回填结果：**对 45 格**（A1–A4/A6–A10、B1–B7、F1–F4/F7–F9、G4–G6、C1–C6、H1–H3）；**不对 4 格**（F5、F6、G3 + 追加问题）；留空/现象：A5、F10、F11、F12、G1、G2、D1。

## 一、回填表

| 格 | 结果 | 锋哥原话/备注 | 处置 |
|---|---|---|---|
| **F5** 贴图/拖图/剪贴板图片 | **不对** | 「①②可以，③没任何反应」——③ 拖文件进编辑器没反应 | **R4-7** |
| **F6** assets 同步/本地相对图 | **不对** | 「图片无法打开」 | **R4-8**（与 G1/G2 相关；md-asset 协议/URL） |
| **G3** 跨文件搜索 | **不对** | 「有的高亮，有的不高亮；无法跳转」 | **R4-9** |
| **追加** 表格编辑 | 体验问题 | 「目前版本，在表格编辑时，跳的太厉害了。落一个字就跳，体验非常差。」 | **R4-10** |
| A5 卸载「删除应用数据」勾选 | 留空（现象） | 「有勾选框，勾选后 HEHYMD 目录下好像没有什么变化，还是存在，有相应的子目录和文件」 | 现象：Tauri 默认卸载页勾选框/或旧卸载器残留；按 R4-3 模板/卸载逻辑待查（不判对错，记 R4-3/后续） |
| F10 右键菜单 | 留空（现象） | 原生 WebView 菜单：表情符号、复制、黏贴、黏贴为纯文本、全选、剪切、书写方向、更多工具、检查 | 已知：`host_menu_popup` Err → 原生 WebView 菜单；不判 |
| F11 复制为 HTML/图片 | 留空（现象） | 「没有」 | 已知：随右键菜单延后；不判 |
| F12 标题栏/外壳 | 留空（现象） | 截图 `BTL.png`（1095×150）：顶部为 Windows 原生标题栏（图标 +「扉页」；**截图内未见最小化/最大化/关闭三钮**，需确认是否被裁掉/实际是否缺失）；第二行标签条（`2.0.0-beta.2-acceptance.md`）；第三行工具栏（打开/选择文件夹/保存/格式/查找替换/导出 HTML/视图/设置）；**缺旧版外壳的「标题行」**（旧 1.12.2：标题行/命令栏/状态栏/标签条四栏；标题行含应用菜单/图标/文档名，右侧 WCO 三钮） | **R4-11**（待锋哥确认三钮是否缺失 + 选 A 接受三行 / B 自绘四行含三钮 / C 折中）；WCO 无等价 API 已登记 |
| G1 `md-asset://` | 留空 | 「不会操作，请给我示例文档。」 | **需给示例文档**（见下） |
| G2 远程图 | 留空 | 「不会操作，请给我示例文档。」 | **需给示例文档**（见下） |
| D1 打印/PDF | 留空 | — | 不判/延后（R1-4 未落） |

## 二、不对格台账

| # | 格 | 现象 | 定性/根因（待证） | 票 | 影响 |
|---|---|---|---|---|---|
| 1 | F5③ | 拖文件进编辑器（拖入图片/附件）没任何反应 | 待查：Tauri 拖放 `onDragDropEvent` 未接 / `pathForFile` 占位 `''`；R4-1b TS 桥已做 `pathForFile` 占位与「读字节→saveAttachment」兜底，但 Tauri 下拖放事件可能未监听或 `drop` 未接；对照旧 `drag-image`/`drop-attachment` 逻辑 | **R4-7**（Frontend/Rust Host） | 拖图/拖附件不可用；贴图/粘贴 ① ② 正常 |
| 2 | F6 | 本地相对图「图片无法打开」（编辑期与导出？） | 待查：`md-asset://` 在 Windows WebView2 走 `http://md-asset.localhost` → 渲染层 CSP `img-src 'self' data: https: md-asset:` **未放行 `http://md-asset.localhost`**（`asset_protocol.rs` handler 已归一兼容）；或 `md-asset:///` 形态未加载；或白名单未同步（`host_assets_sync` 时机/`docPath`）；R4-4 裁定已预判（见 `r4-decisions.md`）；先按 CSP 放行 `http://md-asset.localhost` + 检查协议注册/白名单 | **R4-8**（Frontend/Rust Host） | 本地图不显示/导出不内联；**与 G1/G2 同族** |
| 3 | G3 | 跨文件搜索：有的高亮有的不高亮；无法跳转 | 待查：① 高亮来自 `jumpToSearchHit` 打开文件后 `pendingJump` 选中区间——跨文件路径 `match.path`（Rust 返回的相对路径/绝对路径？）与 `readFile` 的 `pathToOpen`/`pathHint` 不一致 → 高亮区间错位；② 跳转 `pathToOpen` 为 `match.path`（相对）→ `services.workspace.readFile(pathToOpen)` 需绝对路径 → 打开失败/无法跳转（运行环境 `workspace.root` 可用，但 `jumpToSearchHit` 的 `pathToOpen` 仅在 runtime==='electron' 时 join 了 root——**Tauri 未 join**，疑点）；③ 有高亮无高亮可能与 `match.from/to` UTF-16 偏移/多行有关；核对 Rust `SearchMatch` 形状与 App `jumpToSearchHit` | **R4-9**（Frontend；Rust 若偏移问题同查） | 搜索跳转不可用/高亮不一致；结果列表出现 |
| 4 | 追加 | 表格编辑时「跳得厉害，落一个字就跳」 | 待查：Tauri 真壳下表格格内编辑（textarea）每次输入触发 view 更新/measure → 滚动跳动；可能 R4-1a `applyFirstFrame`/CM6 measure 或 R3-14/15 flush 后 doc 写回重建 textarea（每字写回+重建焦点导致跳动？）或 Tauri WebView 滚动/高度图差异；需复现：表格格内连续输入看滚动；browser 腿 `m1-259`/`m1-283`/`r3-14-15` 是否也有跳动（可能 WebView 特有）；真机/浏览器对比 | **R4-10**（Frontend/Editor-UI） | 表格编辑体验差；非崩溃 |

## 三、需给锋哥的示例文档（G1/G2）

- **G1 `md-asset://` 示例**：文档 `%USERPROFILE%\Documents\feiye-demo\demo.md` + 同目录 `img\a.png`（任意 png）；`demo.md` 内容：
  ```md
  # 本地图测试

  ![本地图](img/a.png)
  ```
  打开 `demo.md`（同目录有 `img/a.png`）→ 编辑期应显示图；再导出 HTML 看内联。
- **G2 远程图示例**：`demo-remote.md`：
  ```md
  # 远程图测试

  ![远程图](https://upload.wikimedia.org/wikipedia/commons/4/47/PNG_transparency_demonstration_1.png)
  ```
  （任意公网 https 图片 URL；断网/404/超时看占位）。
- 另：示例文档与 `img/a.png` 可放 `tests/manual/fixtures-r4/`（QA 写区）或将上述两文件发给锋哥；**等 R4-8 修后一并验**。

## 四、下一步

- R4-7（拖放）、R4-8（md-asset 本地图）、R4-9（搜索高亮/跳转）、R4-10（表格编辑跳动）由 Lead 派给 Frontend/Editor-UI，Rust 侧（拖放事件/协议）配合；修复后出新包（beta.2-r2 或 beta.3）再验这 4 格 + G1/G2 示例。
- A5 现象记 R4-3/模板后续；F10/F11/F12 已知缺口照实；D1 不判。
