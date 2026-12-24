# M4 beta.2-r2 真机复验：问题台账（锋哥 2026-12-24 回填）

> r2 Release `v2.0.0-beta.2-r2`（run 30，head `bddbafa`；Windows）；清单 `tests/manual/2.0.0-beta.2-r2-retest.md`。
> 回填：**对 3 格**（R2-4 搜索跳转、R2-7 应用菜单入口可弹、R2-8 回归）；**不对 4 格**（R2-1、R2-2、R2-3、R2-5、R2-6 中：R2-1/R2-2 本地图、R2-3 远程图 HTML、R2-5 拖入不显示、R2-6 纵向跳）+ **R2-7 设计意见**（应用菜单栏重设计、产品图标精修）。

## 一、回填表

| 格 | 结果 | 锋哥原话/备注 | 处置 |
|---|---|---|---|
| **R2-1** F6 本地图编辑期 | **不对** | 「不能显示。另外，你给的 demo.png 是个黑色块的图」 | **R4-13**（本地图仍不显示；样例） |
| **R2-2** F6 本地图导出 | **不对** | 「edge 浏览器打开，点击『本地图』，报『未找到文件』」 | **R4-13**（导出本地图 fetch 失败/相对 URL？） |
| **R2-3** G2 远程图 | **不对** | 「md 可以正常显示。html 中『百度图片』可以正常显示，『Github 图标』只显示文字，需要点击才能打开」 | **R4-14**（导出远程图：成功一张内联 data；另一张变成链接/文字——是「失败回退为 `<a>` 链接」而非占位？需查导出 render-document 对失败图片的产出；GitHub raw 可能网络不通 → 失败图应占位+warning 还是链接？锋哥看到「只显示文字，需要点击」，说明导出把未内联远程图保留成外链 `<img src>`/`<a>`？） |
| **R2-4** G3 搜索跳转 | **对** | — | 关；R4-9 可关 |
| **R2-5** F5③ 拖文件 | **不对** | 「能插入，但是不显示」 | **R4-15**（拖入图片插入了 `![](assets/...)` 但不显示——与 R4-13 同族：插入后相对图 md-asset 不显示；或拖入走 import 后 src 路径/白名单未同步；待查） |
| **R2-6** R4-10 宽表 | **不对** | 「横向不跳了。但是在单元格写入文字，Ctrl+S 时，纵向会跳（往下跳）」 | **R4-12**（横向已修；纵向 scrollTop 在 flush 重建后没保——Lead 已加 `scrollTop` 抓/还 `table-edit.ts`） |
| **R2-7** R4-11 应用菜单入口 | **对** | 「个效果。我觉得菜单栏这一行太多余了。文件名字已经在 tab 栏显示了，这一行没必要再显示文件名字。『应用菜单栏』在 rs 版本下，我觉得需要重新设计一下。你可以安排一个专业的子 agent 完成若干 html 原型方案，咱们选择一下。另外，现在你做的产品图标比 1.12 版本的好（符合扉页这个名称），1.12 的 logo 图标可以不用了。不过目前的产品图标可以再优化，以便更精致一些。」 | **R4-16**（应用菜单栏重设计原型 + 产品图标精修；子代理 `docs/design/r4-appmenu/` 出 HTML 原型/对比/推荐；锋哥选） |
| **R2-8** 回归抽样 | **对** | — | — |

## 二、问题票

| # | 现象 | 根因（待证）/修法 | 票 |
|---|---|---|---|
| 1 | R2-1/R2-2 本地图编辑期不显示、导出点击「本地图」报「未找到文件」；R2-5 拖入「能插入但不显示」 | **同族：`md-asset` Windows 协议仍不通**——csp 已放行 `http://md-asset.localhost`、Windows URL 已归一；但真机仍不显示。疑点：① `host_assets_sync` 白名单未含 `本地图.md` 目录（打开文档 `pathHint` 是否绝对/`store.tabs.tabs.pathHint` 是否填；`assets.sync` effect 触发时机）；② Rust `asset_protocol` 请求形态/路径解析（`http://md-asset.localhost/c:/...` → `normalize_request_url` → `asset_url_to_path` 的盘符/编码/大小写；中文路径 `本地图.md`/`assets`？）；③ `<img src>` 在 WebView2 走自定义协议需要什么（Tauri 文档：Windows scheme 默认 `http://<scheme>.localhost`，handler 收到的是 `http://md-asset.localhost/...`；`register_uri_scheme_protocol` 的 request URI 是否 base64/特殊编码？）；④ 导出报「未找到文件」= 页面 `fetch('http://md-asset.localhost/...')` 失败（CSP connect-src 已放行；fetch 自定义 scheme 需 `supportFetchAPI`；Tauri 的 `register_uri_scheme_protocol` 是否支持 fetch？文档说 `register_asynchronous_uri_scheme_protocol` 支持；或 Windows 上 fetch `http://md-asset.localhost` 被 WebView2 当普通 http → 需 handler 响应 CORS/或 Tauri 拦截？）；⑤ 样例 `demo.png` 是 16×16 红色但锋哥看到「黑色块」——可能是 `data:image/png` 生成错误/预览显示？核对 `tests/manual/fixtures-r4/assets/demo.png`（79 B，base64 解码是否合法 PNG；用 file/PIL 验；或换一张真实 64×64 红/蓝方块 PNG）。 | **R4-13/R4-15**（Rust Host 2 + Frontend；真机 F6/拖放复验） |
| 2 | R2-3 远程图导出：百度图内联成功；GitHub 图「只显示文字，需要点击才能打开」 | 导出 `render-document.ts` 对失败图片来源：失败 → 占位 + warning 还是保留 `<img src>`/链接？锋哥看到「只显示文字，需要点击」→ 可能失败回退成链接/纯文字；核对 `packages/export/src/render-document.ts`/`compose-html.ts` 的图片节点处理与 `IMAGE_NOT_EMBEDDED` 语义（旧行为：失败占位+warning，还是保留原 URL `<img>`？）；若旧行为是占位+warning，修导出（不变成可点链接）；若旧行为保留外链，则记「网络不通的 GitHub 图保留原 URL/文字（旧行为）」并明示预期；同时 `host_remote_image_fetch` 对 raw.githubusercontent 的网络（TLS/SNI/证书/系统代理；reqwest `no_proxy` 不走系统代理——若公司代理则失败；旧 Electron 是 direct）——给锋哥说明「GitHub 不通属网络/代理，百度显示证明代取成功」。 | **R4-14**（Frontend/导出；Rust 若代理问题） |
| 3 | R2-6 Ctrl+S 纵向跳 | Lead 已修 `table-edit.ts` `captureTableScroll` 增 `top`（`view.scrollDOM.scrollTop`）在 flush/重建前后还原；待 r2-r2 真机复验；若仍跳再查 CM6 heightmap measure 顺序（`restore` 在 dispatch 后同步，但 CM6 measure 可能异步覆盖 → 需 `requestAnimationFrame` 或 `view.requestMeasure`；先看 r2-r2 结果）。 | **R4-12**（Lead 落 + 真机） |
| 4 | R2-7 应用菜单栏重设计 + 图标精修 | 子代理设计 HTML 原型（`docs/design/r4-appmenu/`：P1–P4 方案 + 推荐 + `icon-concepts.html`/`icon-*.svg`）；锋哥选后 Frontend 落码；图标精修不直接替换产品 icon 等选。 | **R4-16** |

## 三、备注

- 锋哥说「本地图.md 红方块看不到」→ 现在 r2 仍看不到；样例 `demo.png`「黑色块」需核（`tests/manual/fixtures-r4/assets/demo.png` 79 B：base64 `iVBORw0KGgo...` 解码后 PNG 16×16 红色？用 `file`/`python PIL` 无法装 PIL 的话读 PNG IHDR；可能颜色/alpha 问题；换一张真实生成的红色 PNG）。
- 搜索跳转（R2-4）已对→ R4-9 关票；回归对。
- 本轮之后：R4-13/14/15/12 修复 + R4-16 设计 → 出 **beta.2-r3**（或 r2-r2）再验本地图/拖图/导出/纵向跳 + 应用菜单新设计 + 图标。
