# M3 视觉差异清单（R3-9 第一波）

> **2026-12-23 关闭记录（锋哥确认）**：锋哥回填——「至于③视觉清单（截图/确认）：最新的安装包不存在这个问题了。就暂且不用纠结这个事了。再次复现的时候我们再跟进。」据此：**视觉清单按锋哥确认关闭**（不代填像素/截图；`m1-0`/`m1-221` 视觉存证暂不跟进）；若问题再次复现，另开票跟进。R3-9 已关票（e2e 466 条全绿，run 18）。下文 v1.1 为关闭前的逐项登记，保留作历史。


| 项 | 值 |
|---|---|
| 版本 | v1.1（2026-12-22，QA；R3-9 第一波 + 第二波 U5 批次迁入） |
| 基线 | 旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）的视觉验收点/存证位；旧仓 `HEHY/src` 只读 |
| 旧视觉判据 | `HEHY/src/docs/tickets/m1-0-ued-baseline.md`（明暗两套 × 11 面，每面「看什么/合格判据」）；`docs/design/ued.md` §7.1（观感项必须像素级断言；CSSOM 只作辅证）；`tests/e2e/m1-0-visual-capture.spec.ts`、`m1-221-chrome-two-tier-pixels.spec.ts`、`win-invariance.spec.ts`、`m1-306-mac-shell.spec.ts`、`m1-6-titlebar-shell.spec.ts`、`m1-50-wco-inset-hotfix.spec.ts`、`m1-157-appmenu.spec.ts`、`m1-229-editor-measure.spec.ts`、`m1-125-theme-*.spec.ts` |
| 旧真机格 | `tests/manual/1.12.2-acceptance.md`（3 格：Win 1 格内命令栏格式 + mac 2 格外壳/设置）；`tests/manual/1.12.0-acceptance.md`（5 格：Win 3 键位 + mac 2 外壳/设置） |
| 本仓现状 | R0-5 前端源码基线已迁（`8ebafc7`）；R1-2 浏览器冒烟 `smoke.spec.ts` CI `browser-smoke` **1 passed / 5.1s**（run 50798974202）；R1-2/R1-9 Tauri 宿主腿已接（`aa43fd4` 等）；Windows 真机 alpha.0 格 1/2/3、r2 格 1/2/3 **对**（`docs/status/m1-windows-issues.md`）；R3-1 **in-progress**；R3-12 **done**；R3-11 **done**（`ab89baa`）；R3-2 **in-progress**；R3-3..R3-8 **pending**；R3-9 第一/二波（U5 批次 8 spec 已迁入，待 CI 首跑） |
| 状态定义 | **已对齐**＝本仓有可核证据（CI/真机回填/像素/源码级）且不依赖未落 R3 改动；**待 R3-x**＝依赖 R3-1..R3-12 未落/在途的改动或需新证据；**未验**＝容器/Pod 无法验或本轮未跑（真机观感、像素级、DPI/IME/字体、mac 等）。**源码已迁 ≠ 视觉已对齐**（`ued.md` §7.1：观感项必须有像素级断言）。 |
| 结论 | **视觉差异清单未关闭**：本轮只落「逐项清单 + 旧存证位对照 + 未验登记」；已对齐仅 2 项（启动/渲染/编辑器挂载、窗口标题「扉页」）；其余 **待 R3-1..R3-8 / 未验**。真机视觉/像素证据待 R3-10 与 R3-9 后段，不编造。 |
| 配套 | `docs/parity/m3-e2e-map.md`（122 e2e 映射）、`tests/e2e/README.md`、`docs/spec/M3-scope.md |
| R3-9 第二波（U5 批次） | `tests/e2e/` 已迁入 8 个 U5 旧 spec（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，21 条，**待 CI 首跑**）；均为 browser 腿机读/几何断言，**不替代视觉像素/真机**；视觉状态未因迁入而改为「已对齐」 |
| R3-10 真机格提醒（Architect） | anchor 跳转 + `#section` 兜底、outline 高亮/跳转需进 R3-10 真机清单；browser 腿（U9/R3-5）只作机读辅证 |

> 本 Pod 无 glib/Chromium（Lead 2026-12-22 口径；实测 `pnpm exec playwright --version` 1.65.0、`--list` 25 tests/10 files EXIT=0、实跑 EXIT=1 25 failed：`browserType.launch: Executable doesn't exist .../chromium_headless_shell-1254/...`；`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk）：**视觉像素/截图/真机观感本轮均未跑**；「已对齐」只列有 CI/真机回填证据的项；其余标「待 R3-x」或「未验」，不把源码迁移当视觉验收。

## 0. 结论（先看这里）

1. **已对齐 2 项**：① 应用启动/渲染/编辑器挂载（CI `browser-smoke` 1 passed / 5.1s，run 50798974202；Windows 真机 alpha.0 格 1/2/3 对、r2 格 1/2/3 对）；② 窗口标题「扉页」（Windows 真机 alpha.0 格 1 对、r2 格 1 对）。
2. **待 R3-x**：标题栏/菜单/命令栏/WCO/Mica/mac 外壳 → **R3-1/R3-8**；混合预览 → **R3-2**；43 语法/装饰 → **R3-3**；表格/查找 → **R3-4**；大纲/TOC/锚点/搜索 → **R3-5**；图片/Shiki/KaTeX/Mermaid/HTML → **R3-6**；主题/设置/排版/导出/打印/自动保存/关闭确认/错误态 → **R3-7**；前端生产切 Rust core → **R3-11**；性能 → **R3-12**；视觉存证重拍/像素基线 → **R3-9 后段**。
3. **未验**：侧栏/文件树视觉（U4 归 **R4-1**，M4）；焦点圈/色板对比度/长文件名溢出/横栏两档像素/Windows 不变总证（需像素级）；mac 外观（留正式版）；1.12.2 三格、1.12.0 五格真机视觉/键位（旧清单待回填）；打印/PDF/高 DPI/IME/字体渲染（真机）。
4. **已登记的有意差异**：Tauri 状态栏 runtime 文案为「Tauri」（旧 1.12.2 只有「浏览器预览」/「Electron」）；见 §2 第 4 项，R3-1 定稿/锋哥确认，不写成缺陷。Tauri WebView 与 Electron 的字体/滚动条/DPI/IME 差异属风险 #1（总体设计 §11），M1 探针与真机逐项验。

## 1. 视觉验收点逐项清单（菜单/标题栏/编辑器/预览/侧栏/状态栏/主题）

| # | 面 | 视觉验收点 | 旧仓 1.12.2 判据/证据 | 新仓状态 | 本仓证据/依据 | 未验/差异/待办 |
|---:|---|---|---|---|---|---|
| 1 | 启动 | 应用启动、窗口出现、编辑器渲染、无 pageerror | 旧 `smoke.spec.ts`（挂载/标题/产品路径）；旧 1.12.2 真机格 1/2/3 | **已对齐** | CI `browser-smoke` 1 passed/5.1s（run 50798974202，`tests/e2e/smoke.spec.ts`）；Windows 真机 alpha.0 格 1/2/3 对、r2 格 1/2/3 对 | 仅容器/真机基础；视觉像素未拍 |
| 2 | 标题栏 | 窗口标题「扉页」 | 旧 1.12.2 真机格 1「启动后出现窗口（标题「扉页」）」；`m1-291` 改名为「扉页」 | **已对齐** | Windows 真机 alpha.0 格 1 对；r2 格 1 对 | 仅窗口标题；标题栏像素/原生衔接见 #5–#9 |
| 3 | 菜单 | 应用内单入口菜单（Windows，`Alt` 开关）；右键四档；入口不增减 | 旧 `m1-157-appmenu`、`context-menu.spec.ts`、`m1-271-format-menu`；旧 1.12.2 真机格 1 命令栏「格式」；1.12.0 格 1–3 键位 | **待 R3-1** | Tauri 真壳当前仅 7 条 command，无原生菜单/右键（`apps/desktop/src-tauri/src/lib.rs`、`docs/status/m1-probes.md` §2）；R3-1 in-progress | 菜单逐字单表/原生菜单/右键四档未落；真机未验 |
| 4 | 状态栏 | 字号梯度、自动保存/脏标记配色；单行省略不换行；只用外壳令牌色 | 旧 `m1-0` 面 4；`m1-202`/`m1-221`；旧 1.12.2 真机格 1 状态栏 | **待 R3-1/R3-7** | 渲染层状态栏源码在（R0-5 复制）；Tauri 状态栏 runtime 文案为「Tauri」（旧仅「浏览器预览」/「Electron」） | **有意文本差异**（`App.tsx:5141` 起）：Tauri 新值，需 R3-1/锋哥确认；视觉像素未验 |
| 5 | 标题栏 | 原生标题栏与外壳顶栏衔接；无双标题感 | 旧 `m1-0` 面 1；`m1-6-titlebar-shell`（WCO/Mica 降级面）；`m1-50-wco-inset-hotfix` | **待 R3-1** | Tauri 真壳最小窗口；无自绘标题栏/Mica（`apps/desktop/src-tauri/src/lib.rs`）；R3-1 in-progress | 旧 Electron WCO 断言不适用；Tauri 重做；真机未验 |
| 6 | 标题栏 | 横栏两档像素：标题行最深、按钮栏/标签条/状态栏同浅一档（亮/暗/Mica/侧栏两态） | 旧 `m1-221-chrome-two-tier-pixels`（4 组）；旧 `win-invariance` 四帧逐像素 | **待 R3-1/R3-9** | 旧像素主证；Tauri WebView 需重拍基线；Pod 无 Chromium | 像素级未验；旧 Electron 像素值不直接复用 |
| 7 | 标题栏 | 标题行 44px 单源、切皮（settings/outlook）、drag/no-drag 归属、Mica 激活/降级 | 旧 `m1-6-titlebar-shell`（4 条）；`m1-0` 面 1 | **待 R3-1** | R3-1 in-progress；Tauri 无 WCO/Mica 同名机制 | 旧断言不适用；Tauri 重做；真机未验 |
| 8 | 标题栏 | 单入口菜单按钮在 WCO 拖动行可点、Esc 焦点回编辑器、app-region 计算样式 | 旧 `m1-157-appmenu`（5 条）；旧 1.12.0 格 3（Ctrl+Shift+T 主题切换状态栏键帽） | **待 R3-1** | R3-1 in-progress | 旧 Electron WCO/app-region 断言不适用；Tauri 重做；真机未验 |
| 9 | 菜单 | mac 原生全局菜单（应用/文件/编辑…）、`⌘,` 进设置、文件菜单无「设置」；mac 1.12.0 起无命令栏 | 旧 1.12.2 真机格 2/3；旧 `m1-306-mac-shell`（7 条）；`m1-0` 面 1/3 | **待 R3-1/R3-8** | Tauri mac 外壳未落（R3-1/R3-8 pending）；mac 真机留正式版 | 旧 Electron mac 外壳断言不适用；Tauri 重做；mac 未验 |
| 10 | 菜单 | Windows 命令栏按钮排/溢出菜单/格式菜单；命令入口不增减 | 旧 `m1-51-overflow-menu`、`m1-271-format-menu`、`m1-94-view-menu`、`m1-273-efficiency-guide` | **待 R3-1** | 渲染层源码在（R0-5）；Tauri 壳/菜单未接；R3-1 in-progress | 视觉像素/真机未验 |
| 11 | 菜单 | 右键四档（编辑区/表格/图片/链接）、菜单五态/快捷键列/禁用项；每项有键盘等价 | 旧 `context-menu.spec.ts`、`m1-54-rendered-inline-contextmenu`、`m1-54-openlink-host-input`；旧 `m1-0` 面 7 | **待 R3-1** | 渲染层源码在；Tauri 宿主菜单桥/右键未接 | 旧 host stub 输入契约需按 Tauri 重写；视觉/真机未验 |
| 12 | 编辑器 | 混合实时预览（当前行源码、其余行渲染）；光标定位不跳；撤销/重做；选区降级源码；IME 组合不重排 | 旧 `preview`/`caret`/`inline-preview`/`blocks`/`typing-format`/`undo`/`selection`/`ime`；旧 1.12.2 真机格 1 表格格内编辑 | **待 R3-2** | editor-core/renderer 源码基线在（R0-5；themes CSS 与旧仓一致）；R3-2 pending；Rust 解析接线未落 | 真机 IME/选区/高 DPI 未验 |
| 13 | 编辑器 | 43 条语法与装饰（CB/CI/GF/TY；CB-3 软换行偏差保留；TY-4/5/12 未支持；TY-14 out） | 旧 `all-syntax.spec.ts`、`block-markers.spec.ts`、`syntax-coverage.md` v0.4 | **待 R3-3** | 源码基线在；R3-3 pending | 视觉/真机未验 |
| 14 | 编辑器 | 表格编辑、格内行内格式、格内命令栏「格式」置灰/不掉格态；查找替换条（不遮正文/全键盘可达） | 旧 `table-cell-format-menu`、`table-cell-inline-format`、`m1-259`、`m1-290`、`find`、`m1-272`；旧 1.12.2 真机格 1；旧 `m1-0` 面 8 | **待 R3-4** | 源码基线在；R3-4 pending | 1.12.2 格 1 真机待回填；视觉未验 |
| 15 | 编辑器 | 大纲/TOC/锚点、全局搜索/快速打开 | 旧 `outline`、`toc`、`m1-208`、`m1-234`、`global-search`、`m1-233` | **待 R3-5** | 源码基线在；R3-5 pending | 视觉/真机未验 |
| 16 | 预览 | 图片/KaTeX/Mermaid/Shiki/HTML 沙箱（明暗/主题换肤/失败降级） | 旧 `images`、`mermaid`、`html-blocks`、`m1-125-theme-widgets`、`m1-147`、`m1-28` | **待 R3-6** | widgets 源码 31 件与旧仓一致；R3-6 pending | 视觉/真机未验；Mermaid/KaTeX 字体/渲染待真机 |
| 17 | 主题 | 明暗/跟随系统主题切换；widget 同步换肤；主题 token 单源、零硬编码色 | 旧 `m1-125-theme-widgets`、`m1-125-theme-tab-restore`；`m1-0` 面 4/11；旧 `ued.md` §7.1 | **待 R3-7** | themes 源码/CSS 与旧仓一致（仅 `tokens.test.ts` 测试适配差异）；Tauri 设置快照/主题腿未接；R3-7 pending | 视觉像素/真机未验；Tauri WebView 主题切换待 R3-7 |
| 18 | 主题 | 设置面板（弹层 radius-lg + shadow-2、控件五态、零硬编码色） | 旧 `settings.spec.ts`、`m1-202`、`m1-231`；旧 `m1-0` 面 5 | **待 R3-7** | 源码基线在；Tauri settings 仅 localStorage 最小面（`docs/status/m1-probes.md` §3）；R3-7 pending | 视觉/真机未验 |
| 19 | 编辑器 | 专注/打字机/源码模式（J5/J6/J7）；字号/行宽/行高（J4） | 旧 `m1-86`、`m1-87`、`m1-95`、`m1-236`、`m1-231`、`m1-229` | **待 R3-7** | 源码基线在；R3-7 pending | 视觉/真机未验 |
| 20 | 侧栏 | 侧栏 + 文件树（4px 栅格、hover/选中/焦点三态、拖拽把手、命中区 ≥32px） | 旧 `m1-0` 面 2；`m1-195-tree-manual-refresh-criteria.md`；旧 `i7-file-tree-crud` | **未验** | 渲染层/文件树源码基线在（R0-5）；U4 归 R4-1（M4），R3 阶段未落 Tauri 文件树 | 视觉/真机未验；R4-1 |
| 21 | 侧栏 | 多标签（tab 圆角/态、脏标记、关闭钮 ≥32px） | 旧 `m1-0` 面 3；`tabs.spec.ts`、`m1-168-tab-close` | **待 R3-2/R3-7** | 源码基线在；R3-2/R3-7 pending | 视觉/真机未验 |
| 22 | 状态栏 | 状态栏字号梯度/自动保存与脏标记配色；单行省略；只用外壳令牌色 | 旧 `m1-0` 面 4；`m1-221` | **待 R3-1/R3-7** | 源码基线在；Tauri 状态栏 runtime 文本「Tauri」差异（见 #4）；R3-1/R3-7 pending | 视觉/真机未验 |
| 23 | 编辑器 | 空态（空文档/空目录页；外壳字号梯度、无文档面字体混入） | 旧 `m1-0` 面 9 | **待 R3-7/R3-9** | 源码基线在；R3-7 pending；m3-baseline 覆盖空态? 未断言空态 | 视觉/真机未验 |
| 24 | 编辑器 | 错误态（front matter 告警、恢复横幅、保存失败；语义色只用令牌、可操作项键盘可达） | 旧 `m1-0` 面 10；`frontmatter-warning.spec.ts`、`save-failure.spec.ts` | **待 R3-7** | 源码基线在；R3-7 pending | 视觉/真机未验；恢复横幅/保存失败真机未验 |
| 25 | 菜单 | 关闭确认对话框（圆角、按钮排布、焦点落点；焦点圈 2px；Enter=确认、Esc=取消） | 旧 `m1-0` 面 6；`m1-152-close-confirm`；`m1-25-beforeunload` | **待 R3-7** | 源码基线在；Tauri close-request 未接；R3-7 pending | 视觉/真机未验 |
| 26 | 导出 | 导出 HTML 明暗各一：文档主题独立生效；**外壳 Fluent 令牌零泄漏** | 旧 `m1-0` 面 11；`packages/export` 单测；旧 `m1-63`/`m1-70`/`m1-73` | **待 R3-7** | export 源码与旧仓一致（23 件）；Tauri 导出暂走浏览器下载降级（`services/index.ts`）；R3-7 pending | 视觉/真机未验；零泄漏需新仓断言（R3-7/R3-9） |
| 27 | 导出 | 打印/PDF（分页、字体、页眉页脚、宽表右缘不切；WebView2 PrintToPdf / WKWebView createPDF） | 旧 `K2`/`K8`、`D6`/`D7`；旧 1.12.2 真机格 1（表格格式） | **待 R3-7/R1-4** | Tauri 打印/PDF 未实现（`exportPdf: null`，`docs/status/m1-probes.md` §2）；R1-4 探针未跑 | 真机未验（分页/字体/宽表） |
| 28 | 其他 | 焦点圈 2px（`:focus-visible`）与色板对比度（正文 ≥7:1、弱化 ≥4.5:1、焦点圈/相邻 ≥3:1） | 旧 `m1-0` D 档存证；`ued.md` §7.1（像素级断言） | **未验** | Pod 无 Chromium；新仓无视觉存证 | 需像素级；R3-9 后段/真机 |
| 29 | 其他 | 顶栏长文件名防溢出（title/tab 省略号、不撑爆顶栏） | 旧 `m1-0` 补拍（`007cd32`） | **待 R3-1/R3-9** | 源码基线在；Tauri 顶栏未落 | 视觉/真机未验 |
| 30 | 其他 | 正文 measure 42.5em/居中/窄窗不出横向滚动/无行号槽 | 旧 `m1-229-editor-measure`（5 条） | **待 R3-7/R3-9** | 源码基线在；Tauri 重测 | 视觉/真机未验 |
| 31 | 其他 | Windows 观感逐像素不变（总证 A/B 四帧） | 旧 `win-invariance`（6 条） | **待 R3-1/R3-9** | 旧 Electron 像素基线不适用；Tauri 需重拍 | 未验；旧像素值不直接复用 |
| 32 | 其他 | 旧仓 1.12.2 真机 3 格（Win 表格格内命令栏；mac 外壳/设置） | `tests/manual/1.12.2-acceptance.md`（3 格结果全空） | **未验** | 旧 1.12.2 真机 3 格待回填；新仓 R3-10 真机 3–5 格待出包 | 旧清单待回填；不代填 |
| 33 | 其他 | 旧仓 1.12.0 真机 5 格（Win F8/F9、Ctrl+Shift+L/Ctrl+\、Ctrl+Shift+T；mac 外壳/设置） | `tests/manual/1.12.0-acceptance.md`（5 格） | **未验** | 新仓 R3-1 快捷键单表 + R3-10 真机 | 旧清单待回填；不代填 |
| 34 | 其他 | 旧仓视觉存证 11 面 × 明暗（标题栏/侧栏/多标签/状态栏/设置/关闭确认/右键/查找/空态/错误态/导出 HTML） | `m1-0-visual-capture.spec.ts`（12 条，含色板对照/焦点圈/长文件名） | **待 R3-9 后段** | 新仓无视觉存证 spec；Pod 无 Chromium | 需按 Tauri/WebView 重拍；旧存证不直接复用 |

## 2. 旧仓 11 面视觉验收清单（`m1-0-ued-baseline.md`）→ 新仓状态

| # | 界面 | 旧「看什么 / 合格判据」 | 新仓状态 | 未验/待办 |
|---:|---|---|---|---|
| 1 | 标题栏（原生） | 原生标题栏与外壳顶栏衔接：同一底色无缝、无双标题感；Wave 1 不动系统按钮区 | **待 R3-1** | Tauri 无 WCO/Mica 同名机制；真机未验 |
| 2 | 侧栏 + 文件树 | 4px 栅格、hover/选中/焦点三态、拖拽把手；间距落 space 栅格；命中区 ≥32px | **未验** | U4 归 R4-1（M4）；视觉/真机未验 |
| 3 | 多标签 | tab 圆角与态、脏标记、关闭钮；tab 用 radius-sm；active 一眼可辨；关闭钮 ≥32px | **待 R3-2/R3-7** | 源码基线在；视觉未验 |
| 4 | 状态栏 | 字号梯度、自动保存/脏标记配色；单行省略不换行；只用外壳令牌色 | **待 R3-1/R3-7** | runtime 文本「Tauri」差异登记；视觉未验 |
| 5 | 设置页 | 弹层 radius-lg + shadow-2、控件五态；零硬编码色 | **待 R3-7** | 源码基线在；视觉未验 |
| 6 | 对话框（关闭确认） | 圆角、按钮排布、焦点落点；焦点圈 2px；Enter=确认、Esc=取消 | **待 R3-7** | Tauri close-request 未接；视觉未验 |
| 7 | 右键菜单 | 菜单五态、快捷键列、禁用项；每项有键盘等价；禁用置灰不消失 | **待 R3-1** | 旧 host stub/输入契约需按 Tauri 重写；视觉未验 |
| 8 | 查找替换条 | 输入框态、计数、嵌入方式；不遮正文；全键盘可达 | **待 R3-4** | 源码基线在；视觉未验 |
| 9 | 空态 | 空文档/空目录页；外壳字号梯度；无文档面字体混入 | **待 R3-7/R3-9** | 源码基线在；视觉未验 |
| 10 | 错误态 | front matter 告警、恢复横幅、保存失败；语义色只用令牌；可操作项键盘可达 | **待 R3-7** | 源码基线在；视觉未验 |
| 11 | 导出 HTML | 明暗各一：文档主题独立生效；**外壳 Fluent 令牌零泄漏**进导出物 | **待 R3-7** | export 源与旧仓一致；Tauri 导出降级；零泄漏需新仓断言；视觉未验 |

## 3. 源码/样式基线核对（供视觉差异定位；不等于视觉验收）

| 项 | 旧仓 1.12.2 | 本仓现状（2026-12-22 实测） | 结论 |
|---|---|---|---|
| 主题 token/CSS | `themes/` 26 件 | 26 件；**仅 `src/tokens.test.ts` 不同**（测试适配）；生成 CSS/令牌值一致 | 已对齐（源码级；视觉未验） |
| editor-core | 150 件 | 150 件；**仅 2 个测试文件不同**（`active-line-highlight.test.ts`、`scan.alignment.test.ts`）；源码一致 | 已对齐（源码级） |
| widgets | 31 件 | 31 件，**逐文件一致** | 已对齐（源码级） |
| markdown-core | 38 件 | 38 件，**逐文件一致** | 已对齐（源码级） |
| export | 23 件 | 23 件，**逐文件一致** | 已对齐（源码级） |
| host（M1 临时 TS 基线） | 49 件 | 49 件；**仅 `src/contracts.ts` 不同**（`RendererHost.runtime` 增 `'tauri'`） | 已对齐（源码级；非视觉） |
| renderer | 210 件 | 232 件（新增 22：shared 17 + Tauri 桥/测试 5）；共同 210 件中 73 文件/80 行不同；**3 处非 import**：`App.tsx`（状态栏 runtime 文本加 Tauri 分支）、`services/electron-file-service.ts`/`services/index.ts`（Tauri 宿主腿） | 源码基线在；Tauri 宿主腿差异非视觉；视觉未验 |

> 结论：**源码/样式基线基本对齐（非视觉证据）**；视觉验收仍需像素级/真机（`ued.md` §7.1）。本表不把源码一致写成视觉已对齐。

## 4. 旧仓视觉存证位对照（`tests/e2e/m1-0-visual-capture.spec.ts` 等）

| 存证位 | 旧仓内容 | 新仓状态 | 待办 |
|---|---|---|---|
| 面 1/4 外壳顶栏 + 状态栏 | 明暗两套截图；面 1 原生标题栏容器侧只验 `app__bar`；面 4 状态栏 | **未验** | R3-1/R3-9 后段重拍；真机验原生标题栏 |
| 面 2 侧栏与文件树 | 明暗两套截图 | **未验** | R4-1（U4）视觉/真机 |
| 面 3 多标签与脏标记 | 明暗两套截图 | **未验** | R3-2/R3-7 后段 |
| 面 5 设置面板 | 明暗两套截图 | **未验** | R3-7 后段 |
| 面 9 空态 | 明暗两套截图 | **未验** | R3-7/R3-9 后段 |
| 面 10 front matter 告警（容器可验部分） | 明暗两套截图 | **未验** | R3-7 后段 |
| 面 11 导出 HTML 明暗与零外壳泄漏 | 截图 + 硬断言（零 `--shell-*`） | **未验** | R3-7/R3-9 后段；需新仓断言 |
| 面 6 关闭确认 / 面 7 右键 / 面 8 查找 | 旧存证时未落/落地后复验 | **未验** | R3-7/R3-1/R3-4 后段 |
| D 档焦点圈（`:focus-visible` 2px） | 2 条；像素断言（环厚/间隙） | **未验** | Pod 无 Chromium；需像素级 |
| 色板对比度（正文 ≥7、弱化 ≥4.5、焦点圈/相邻 ≥3） | 2 条数值断言 | **未验** | 需像素级/新仓复验 |
| palette-compare 明暗对照页 | 2 页静态落图 | **未验** | 新仓有源文件（themes 复制）；未落图 |
| 顶栏长文件名防溢出（`007cd32`） | 1 条；title/tab 省略号不撑爆 | **未验** | R3-1/R3-9 后段 |
| `m1-221` 横栏两档像素主证 | 4 条（亮/暗/Mica/侧栏两态） | **未验** | R3-1/R3-9 重拍 |
| `win-invariance` 总证 A/B + mac 档 | 6 条（computed 值 + 四帧逐像素） | **未验** | 旧 Electron 基线不适用；Tauri 重拍 |
| `m1-306` mac 外壳 | 7 条（命令栏/菜单/标题行高/Windows 反向腿） | **未验** | 旧 Electron 断言不适用；Tauri R3-1/R3-8 重做 |
| `m1-229` 正文 measure | 5 条（42.5em/居中/窄窗/无行号槽） | **未验** | R3-7/R3-9 后段 |
| `m1-125` 主题切换/widget 换肤 | 2 文件（C4/C5） | **未验** | R3-7 后段 |

> 旧仓 `m1-0-visual-capture.spec.ts` 是**存证用例不是回归断言**（不做 toHaveScreenshot 基线比对；跨机器字体渲染差异会假红）；新仓同理：视觉存证与像素断言分开，不把旧截图当 2.0 基线。

## 5. 真机验收格对照（旧 1.12.2 / 1.12.0 → 新仓 2.0.0-alpha.0/r2）

| 旧清单格 | 验什么 | 旧结果 | 新仓对应 | 新仓状态 |
|---|---|---|---|---|
| 1.12.2 格 1（Win） | 表格格内选字 → 命令栏「格式」：不掉格态/只改本格/块级置灰/Esc 回格内/Tab 收尾/Ctrl+Z | 待回填 | R3-4（表格/命令栏）+ R3-10 真机 | **未验**（新仓真机未跑此格；旧 1.12.2 清单待回填） |
| 1.12.2 格 2（mac） | 标题一行、文件名一次、红黄绿灯同行左侧、无按钮排；菜单「格式」加粗生效 | 待回填 | R3-1/R3-8；mac 留正式版 | **未验**（mac 不判/留正式版） |
| 1.12.2 格 3（mac） | `⌘,` 打开设置；「文件」菜单无「设置」 | 待回填 | R3-1/R3-8 | **未验**（mac 不判/留正式版） |
| 1.12.0 格 1–3（Win） | F8/F9 专注/打字机；Ctrl+Shift+L 侧栏、Ctrl+\ 清格式；Ctrl+Shift+T 亮暗切换 | 待回填 | R3-1（快捷键单表）+ R3-10 真机 | **未验**（新仓快捷键单表未落；真机未跑） |
| 1.12.0 格 4–5（mac） | mac 标题一行/无按钮排/菜单加粗；⌘, 打开设置、文件菜单无设置 | 待回填 | R3-1/R3-8 | **未验**（mac 留正式版） |
| 新 2.0.0-alpha.0 格 1/2/3（Win） | 安装/启动/打开；编辑/保存/重开；退出/卸载 | **对** | R1-2 真机基础（非视觉） | 已验（基础闭环；不含视觉细节） |
| 新 2.0.0-alpha.0 格 6（Win） | 命令行打开 | **不对** → r2 复验 **对** | R1-5 已修（`d7656b9`） | 已验（r2 格 2 对） |
| 新 2.0.0-alpha.0 格 4/5（mac） | mac 启动/打开、编辑/保存/重开 | 不判 | 留正式版 | 未验 |

## 6. 视觉差异清单关闭条件与当前缺口

**关闭条件（R3-9 / M3-scope §2.9）**：
1. 上表每一项「待 R3-x / 未验」都转为「已对齐」，或有本仓可核的像素级/真机证据 + 已登记的差异（含理由与拍板）；
2. 旧 1.12.2 三格、1.12.0 五格的真机回填（不代填）与 R3-10 真机 3–5 格完成；
3. 全量 e2e 0 failed / 0 skipped（或逐条登记绊线）；
4. 无未声明的新视觉差异；已知有意差异（Tauri 状态栏 runtime 文本）经 Lead/锋哥确认。

**当前缺口（未关闭）**：
- 视觉像素/截图/真机观感证据 **0 项**（Pod 无 Chromium；新仓尚无视觉存证 spec）；仅 2 项「已对齐」是启动/挂载与窗口标题（CI `browser-smoke` 1 passed/5.1s，run 50798974202；Windows 真机 alpha.0/r2 格 1/2/3 对）。
- 标题栏/菜单/命令栏/mac 外壳/WCO → R3-1/R3-8 未落；编辑/预览/语法/表格/查找/大纲/搜索/widget/主题/设置/导出/打印 → R3-2..R3-7 未落。
- 侧栏/文件树视觉 → U4/R4-1（M4）未落。
- 真机 1.12.2 三格/1.12.0 五格仍待回填；新仓 R3-10 真机 3–5 格未出包。
- 旧视觉存证 11 面 × 明暗 + 像素主证 + Windows 不变总证未按 Tauri 重拍。

## 7. 来源与证据索引

- 旧视觉判据：`HEHY/src/docs/tickets/m1-0-ued-baseline.md`（11 面清单）；`HEHY/src/docs/design/ued.md` §7/§7.1；`HEHY/src/tests/e2e/m1-0-visual-capture.spec.ts`、`m1-221-chrome-two-tier-pixels.spec.ts`、`win-invariance.spec.ts`、`m1-306-mac-shell.spec.ts`、`m1-6-titlebar-shell.spec.ts`、`m1-50-wco-inset-hotfix.spec.ts`、`m1-157-appmenu.spec.ts`、`m1-229-editor-measure.spec.ts`、`m1-125-theme-widgets.spec.ts`、`m1-125-theme-tab-restore.spec.ts`。
- 旧真机格：`tests/manual/1.12.2-acceptance.md`、`tests/manual/1.12.0-acceptance.md`。
- 新仓读数：`docs/status/m1-probes.md` §1（run 50798974202 browser smoke 1 passed/5.1s）、§3.1（r2 真机格 1/2/3 对）、`docs/status/m1-windows-issues.md`、`docs/tickets/R1-2-*.md`（done）、`tests/e2e/smoke.spec.ts`、`tests/e2e/m3-baseline.spec.ts`、`tests/e2e/playwright.smoke.config.ts`。
- 新仓票：`docs/tickets/R3-9-*.md`（in-progress）、`docs/spec/M3-scope.md`、R3-1（in-progress）、R3-2..R3-8（pending）、R3-11（pending）、R3-12（in-progress）。
- 配套：`docs/parity/m3-e2e-map.md`、`docs/parity/m0-acceptance-matrix.md`、`docs/baseline/1.12.2-baseline.md`。
