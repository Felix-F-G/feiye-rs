# tests/e2e — 浏览器腿 e2e（QA 写区）

> 基线：旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）`HEHY/src/tests/e2e/`：**122 个 `.spec.ts` / 514 tests（登记 #W771）**。本仓 R3-9 第一波落「冒烟 + 基线小批 + 映射/视觉文档」；第二波落 **U5 第一批 8 个旧 spec 等价**（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`）＋旧 QA 测试桥封装；第三波落 **U5 剩余 7 个旧 spec 等价**（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`）；第四波落 U6/U7/U8/U9/U18 快腿 6 个旧 spec（`all-syntax`/`block-markers`/`table-overflow`/`m1-272-find-entry`/`outline`/`m1-233-quick-open`）；第五波落 U8/U9/U18 快腿 4 个旧 spec（`global-search`/`find`/`toc`/`m0-33-toc-in-containers`）；**第六波落 U6/U7/U8/U9 快腿 8 个旧 spec**（`m1-208-in-page-anchor`/`m1-11-indented-code-search`/`m1-234-cross-doc-anchor`/`table-styles`/`footnotes`/`task-list`/`m0-29-link-label-url`/`m0-40-blank-line-rhythm`）＋ `tests/manual/fixtures-0.30.0/` 4 件 fixture；**第七波落 U6/U7 快腿 10 个旧 spec**（`m0-30-widget-projection-refs`/`m0-31-footnote-masking`/`m1-9-mark-highlight`/`m1-17-list-loose`/`m1-128-marker-click`/`m1-136-task-item-inline`/`m1-277-block-body`/`m1-284-body-indented-heading`/`m1-10-table-blank-line`/`m1-161-table-br-reconcile`）；**第八波落 U6/U7/U9 快腿 7 个旧 spec**（`m1-151-seed-passthrough`/`m1-286-underline`/`m1-287-supersub`/`m1-259-table-inline-edit`/`m1-283-table-cell-shift-enter`/`m1-290-cell-edit-tab-switch`/`m1-91-outline-worker-leg`）＋ `tests/manual/0.21.0-checklist.md` 夹具（e2e 夹具、非验收清单）；**第九波落 R3-14/15 新写 `r3-14-15-table-cell-flush`（4 条；非旧 spec 迁移）+ U7/U10/U11 快腿 8 个旧 spec**（`m1-239-image-resize-persist`/`table-cell-format-menu`/`table-cell-inline-format`/`m0-35-active-table-visual`/`m1-264-fenced-menu`/`m1-281-code-block-key`/`m1-237-code-copy`/`m1-97-code-lang-frame-gate`）＋ `cell-editor.ts` 小工具；**第十波落 U2/U9/U10/U12/U13 快腿 10 个旧 spec**（`m1-28-math-error-no-html`/`m1-30-list-then-math-block`/`m1-147-mermaid-skeleton-height`/`m1-63-mermaid-export-live-dom`/`mermaid`/`m1-146-image-placeholder`/`m1-162-image-first-render-jump`/`m1-92-image-load-fail`/`m1-61-image-ctrl-open`/`m1-236-source-mode`）＋ `theme-audit.ts` 小工具；**第十一波落 U2/U14/U15 快腿 8 个旧 spec**（`m1-231-settings-font-size`/`m1-94-view-menu`/`m1-289-select-format-text`/`m1-275-format-highlight`/`m1-276-format-clear`/`m1-279-typora-keys`/`m0-27-html-merge-code`/`m0-37-html-fence-code`）；**CI 阻塞中（run 13/14 秒败，见 `docs/status/m3-ci-blocker.md`），先迁后验证、不伪造绿**；**不把 122 全量倾泻进 Pod**。
> 对照：`docs/parity/m3-e2e-map.md`（122 → 本仓等价映射）、`docs/parity/m3-visual-diff.md`（视觉差异清单）、`docs/spec/M3-scope.md`。

## 1. 当前文件

| 文件 | 票 | 条数 | 说明 |
|---|---|---:|---|
| `smoke.spec.ts` | R1-2（已 done） | 1 | 浏览器最小冒烟：`#root`/`.cm-editor`/`.cm-content` 可见、title 非空、pageerror 0；CI `browser-smoke` **1 passed / 5.1s**（run 50798974202） |
| `m3-baseline.spec.ts` | R3-9 第一波 | 3 | 浏览器腿基线小批：外壳/编辑器/工具栏/标题 `未命名.md — 扉页`；读数（title/#root 子节点/.cm-editor/console error/pageerror）＋ 可选截图 `/tmp/smoke.png`；产品路径不挂测试桥。**run 8 已绿** |
| `tracer.spec.ts`、`widgets.spec.ts` | R3-9 第二波（U5） | 4 + 1 | 旧仓 U5 原样迁入（`cmp` 一致）：打开/编辑/保存 tracer、组合根真 widget registry（KaTeX）。**run 8 已绿** |
| `m1-15-viewport-scroll.spec.ts`、`m1-229-editor-measure.spec.ts` | R3-9 第二波（U5） | 2 + 5 | 视口化滚动、正文 measure（42.5em/居中/窄窗/无行号槽）。**run 8 已绿** |
| `m1-23-hit-region-offset.spec.ts`、`m1-23-spacing-border-box.spec.ts` | R3-9 第二波（U5） | 2 + 3 | 命中区偏移、px 几何/行为口径。**run 8 已绿** |
| `m1-254-editor-refocus.spec.ts`、`m1-37-ctrl-multi-select.spec.ts` | R3-9 第二波（U5） | 2 + 2 | 点侧栏/空白回焦、Ctrl 多选。**run 8 已绿** |
| `m1-288-paste-plain.spec.ts` | R3-9 第三批（U5） | 5 | 粘贴为纯文本 `Ctrl+Shift+V` 五腿（P1/P2/P3+P4/P5/开关一次性）；原样迁入（`cmp` 一致）；剪贴板权限已在 config；**run 9 已绿（5.1s）** |
| `m1-39-three-tab-paste-stress.spec.ts` | R3-9 第三批（U5） | 1 | 三标签 × 4 轮 12 次跨标签粘贴压测（不崩/不串/操作面存活）；原样迁入；**run 9 已绿（3.1s）** |
| `m1-99-extreme-convergence.spec.ts` | R3-9 第三批（U5） | 2 | 5,000 带 lang 块装载收敛＋静置重调（`QA-READOUT`）；原样迁入＋**采样窗订正**（load 返回后有界等首帧 ≤10s＋500ms 沉淀；判据未放宽）；单条 `test.setTimeout(300s)`；**run 9：1 绿（7.2s）／1 红（装载腿立即快照 0 帧，见 `m3-e2e-map.md` §4.1）；run 10 转绿（④ 5.3s；immediate 0／duringLoad 1／quiet 0）** |
| `m1-99-viewport-gate.spec.ts` | R3-9 第三批（U5） | 4 | 视口门 J1 补色 ≤2 帧、J3 首发归因＋5 块对照（守卫语义）；原样迁入；**run 9 已绿（17.5s）** |
| `m1-103-build-scope.spec.ts` | R3-9 第三批（U5） | 13 | 装载期装饰构建范围判据（S1/L1/L2/L2-B/L2-C/L3/L4/L5/E2/G1G2/L7/E1-A/E1-B，含 5000 档穿越，超时 180s–900s）；原样迁入；**run 9 已绿 13/13（118.0s；L2-B 48.1s 最长）**；拆重腿后归 `playwright.heavy.config.ts` |
| `m1-103-load-frame-readout.spec.ts` | R3-9 第三批（U5） | 1 | 装载帧**读数装置**（只输出 `QA-READOUT`、不做硬门断言；1200/5000 块）；原样迁入；**run 9 已绿（4.2s；1200 档 loadMs 78／5000 档 129）**；拆重腿后归 `playwright.heavy.config.ts` |
| `m0-acceptance.spec.ts` | R3-9 第三批（U5） | 8 | M0 八场景验收（工作区→文件树→预览、标题源码/渲染、图片/公式、大纲跳转、多标签、自动保存、导出 HTML、亮暗主题）；原样迁入；**run 9 已绿 8/8（10.7s）**；浏览器腿的 Tauri 真机差异见 `m3-e2e-map.md` §5 |
| `all-syntax.spec.ts`、`block-markers.spec.ts` | R3-9 第四批（U6） | 4 + 6 | 全语法 fixture 零漂移＋已支持构造 DOM（KaTeX/Mermaid/图片/实体/引用式链接）4 条冒烟；块级标记隐藏 E2E-S02/S03/S04/S06 6 条；原样迁入（`cmp` 一致）；**run 12 已绿**；`all-syntax` 口径订正见 `m3-e2e-map.md` §4.3 |
| `table-overflow.spec.ts`、`m1-272-find-entry.spec.ts` | R3-9 第四批（U7/U8） | 3 + 4 | 表格边框/内边距/长词折行/宽内容不裁切 3 条；命令栏「查找替换」直进替换档/Ctrl+F/H/544 窄窗 4 条；原样迁入；**run 12 已绿** |
| `outline.spec.ts`、`m1-233-quick-open.spec.ts` | R3-9 第四批（U9/U18） | 6 + 7 | 大纲跳转/折叠持久化/撤钮守卫/Ctrl+\ 反向腿/空态/多标签 key 6 条；Ctrl+P 快速打开 7 条；原样迁入；**run 12 已绿** |
| `global-search.spec.ts`、`find.spec.ts` | R3-9 第五批（U18/U8） | 13 + 19 | 全局搜索（浏览器/worker 腿；虚拟表 `setSearchFiles`、慢源 `setSearchDelay`、light/dark；Tauri 搜索后端延后 R4-2）13 条（`--list` 实收 13：light/dark 循环 +1）；M1-3 查找/替换面板契约 19 条；原样迁入（`cmp` 一致）；**run 12 已绿** |
| `toc.spec.ts`、`m0-33-toc-in-containers.spec.ts` | R3-9 第五批（U9） | 4 + 3 | `[TOC]` nav/嵌套缩进/颜色 token/点击定位 4 条；容器内 `[TOC]` 不渲染 3 条；原样迁入；**run 12 已绿** |
| `m1-208-in-page-anchor.spec.ts`、`m1-234-cross-doc-anchor.spec.ts` | R3-9 第六批（U9） | 4 + 5 | 文内锚点 Ctrl+点击中文锚点滚到目标且居中/只滚不改光标/未命中/真夹具 `格6-无障碍.md` 4 条；跨文档带锚打开（`openDocumentWithFragment` 桥）/同篇再跳/脏标签/未命中/后台标签切回不被收敛循环拉回 5 条；原样迁入；**run 12 已绿** |
| `m1-11-indented-code-search.spec.ts`、`table-styles.spec.ts` | R3-9 第六批（U8/U7） | 5 + 2 | 缩进代码块查找/替换 5 条；表格样式/token 接线 2 条（`table-styles` 旧 spec 有 token gate 条件 skip，新仓 `themes` 已接应为 `ready`、**须 CI 核对 0 skipped**）；原样迁入；**run 12 已绿** |
| `footnotes.spec.ts`、`task-list.spec.ts` | R3-9 第六批（U6） | 3 + 7 | 脚注编号/定义收集/文末区 3 条；任务列表 checkbox DOM/1em 几何/accent token/点击写回与撤销/Ctrl+Enter/活动块 7 条；原样迁入；**run 12 已绿** |
| `m0-29-link-label-url.spec.ts`、`m0-40-blank-line-rhythm.spec.ts` | R3-9 第六批（U6） | 3 + 6 | 链接标签内裸 URL 不 hide 3 条；空行 12px/正文 27.2px/点击与方向键/撤销往返/代码块内空行/表格行零命中 6 条；原样迁入；**run 11 已绿** |
| `m0-30-widget-projection-refs.spec.ts`、`m0-31-footnote-masking.spec.ts` | R3-9 第七批（U6） | 3 + 1 | 表格 widget cell 内引用式链接投影 3 条；注释/缩进代码/HTML 块里的 `[^x]` 不占号 1 条；原样迁入；**run 12 已绿** |
| `m1-9-mark-highlight.spec.ts`、`m1-17-list-loose.spec.ts` | R3-9 第七批（U6） | 2 + 8 | 高亮三路 computed bg 同色 + UA 黄 tripwire（light/dark 循环，`--list` 实收 2；旧表字面 1）2 条；列表松紧 px 护栏 + S1–S6 形状（编辑期行类 ↔ 导出 `<li>` 直属 `<p>`；`--list` 实收 8；旧表字面 3）；原样迁入；**run 12 已绿** |
| `m1-128-marker-click.spec.ts`、`m1-136-task-item-inline.spec.ts` | R3-9 第七批（U6） | 3 + 4 | bullet 静态/漂移落位与引用 marker 3 条；任务项行内 `**粗**`/行内代码渲染、活动行源码、普通列表对照 4 条；原样迁入；**run 12 已绿** |
| `m1-277-block-body.spec.ts`、`m1-284-body-indented-heading.spec.ts` | R3-9 第七批（U6） | 4 + 6 | 命令栏「格式」面板「正文」入口 `Ctrl-0`/键路 `Ctrl+0`/多行选区/非 ATX 空转 4 条；缩进 1/3 空格、列表内/引用内标题、非标题空转、代码围栏内 `# 甲` 不动 6 条；原样迁入；**run 12 已绿** |
| `m1-10-table-blank-line.spec.ts`、`m1-161-table-br-reconcile.spec.ts` | R3-9 第七批（U7） | 2 + 1 | 表格下输入正文自动补空行＋一步 Ctrl+Z 2 条；cell 内 `<br>` 0→3 `|Δ实测−3×行盒| ≤0.5 行盒` 1 条（`M1-161 READOUT`）；原样迁入；**run 12 已绿** |
| `m1-151-seed-passthrough.spec.ts`、`m1-286-underline.spec.ts` | R3-9 第八批（U6） | 2 + 7 | `m1-151` 种子直通（勾选→切走→切回仍 `[x]` 且 box 仍勾；开档 `stateCreate=1`/`docMaterialize=0`；读 `tests/manual/0.21.0-checklist.md` e2e 夹具）2 条；下划线 `Ctrl+U` 七腿 7 条；原样迁入；**run 12 已绿**（`m1-151`/`m1-290`/`m1-259`/`m1-283` 在 R3-14/R3-15 修复后的产品码上首跑绿；基线 `1b6b638`，见 `m3-e2e-map.md` §4.7） |
| `m1-287-supersub.spec.ts`、`m1-259-table-inline-edit.spec.ts` | R3-9 第八批（U6/U7） | 7 + 9 | 上标/下标七腿 7 条；格内就地编辑（含右键 `getContextMenuAt`）9 条；原样迁入；**run 12 已绿** |
| `m1-283-table-cell-shift-enter.spec.ts`、`m1-290-cell-edit-tab-switch.spec.ts` | R3-9 第八批（U7） | 7 + 2 | 格内 Shift+Enter 7 条（含导出 `<br>`）；格内未提交切 tab 不丢字 2 条；原样迁入；**run 12 已绿** |
| `m1-91-outline-worker-leg.spec.ts` | R3-9 第八批（U9） | 1 | `addInitScript` 包 `window.Worker` 计数：worker 真实回包/零 error/零 `outline-worker-death`；原样迁入；**run 12 已绿** |
| `r3-14-15-table-cell-flush.spec.ts` | R3-9 第九批（新写） | 4 | **R3-14/R3-15 行为验证（非旧 spec 迁移；Lead 2026-12-22 裁定新写）**：格内输入未提交 → 一次 `Ctrl+S` 落盘含新值（download 读回）＋ flush 写回 doc＋仍格内编辑态；`Ctrl+/` 切源码含新值、切回 hybrid 一致且编辑态不复活；`Ctrl+Shift+E` 导出 HTML 含新值；表格外 `Ctrl+S` 不回归；`expect.poll`/`Promise.all` 等事件不 flaky；**run 12：2 绿 / 2 红（装置/期望问题，已订正；待 run 13 复跑）** |
| `m1-239-image-resize-persist.spec.ts`、`table-cell-format-menu.spec.ts` | R3-9 第九批（U10/U7） | 3 + 1 | 图片拖角→源码 `=W`→关闭重开仍缩放 3 条（data URI 自足）；命令栏「格式」格内编辑七步真手势腿 1 条（依赖 `./cell-editor` 原样迁入）；原样迁入；**run 12 已绿** |
| `table-cell-inline-format.spec.ts`、`m0-35-active-table-visual.spec.ts` | R3-9 第九批（U7） | 4 + 1 | 格内行内格式 4 条（3 键路 + 1 条 `appMenu` 桩菜单意图通道；`addInitScript` 只挂只带 `appMenu` 的 `window.host` 桩、不切 Electron 适配器）；活动表格 cell computed 样式 strong/code/strike + 截图 `/tmp` 存证 1 条；原样迁入；**run 12 已绿** |
| `m1-264-fenced-menu.spec.ts`、`m1-281-code-block-key.spec.ts` | R3-9 第九批（U11） | 3 + 3 | 围栏代码块右键菜单收敛 3 条（桥 `getContextMenuAt`）；`Ctrl+Shift+K` 插空围栏/包选区/不删整行 3 条；原样迁入；**run 12 已绿** |
| `m1-237-code-copy.spec.ts`、`m1-97-code-lang-frame-gate.spec.ts` | R3-9 第九批（U11） | 3 + 2 | 代码块复制键 3 条（布局不遮挡/剪贴板原文/选区不变）；code-lang 徽标帧级门 2 条；原样迁入；**待 CI 首跑** |
| `cell-editor.ts` | R3-9 第九批 | — | 旧仓格内编辑共用小工具原样迁入（`cmp` 一致；`table-cell-format-menu`/`table-cell-inline-format` 共同 import；非 spec） |
| `m1-28-math-error-no-html.spec.ts`、`m1-30-list-then-math-block.spec.ts` | R3-9 第十批（U12） | 2 + 3 | 真 KaTeX ParseError 携 `<img onerror>`/`<script>` 载荷 → 零脚本节点/零 `on*`/零 pageerror 2 条；列表项后紧跟块公式 RangeError 回归 3 条；原样迁入；**待 CI 首跑** |
| `m1-147-mermaid-skeleton-height.spec.ts`、`m1-63-mermaid-export-live-dom.spec.ts` | R3-9 第十批（U13） | 1 + 2 | 切主题时 mermaid 骨架用上一次出图尺寸 1 条（依赖 `./theme-audit` 原样迁入）；导出后原文档 Mermaid 仍活着 2 条（同 key 两图 + 导出 HTML 含 SVG/无降级；`test.setTimeout(120_000)`、mermaid 懒加载 ~3MB）；原样迁入；**待 CI 首跑** |
| `mermaid.spec.ts`、`m1-146-image-placeholder.spec.ts` | R3-9 第十批（U13/U10） | 2 + 5 | 非活动块 mermaid 围栏走真适配器出 SVG（结构断言非像素）+ 语法错误降级 2 条；未 load 占位盒/load 后重测补偿/会话内尺寸缓存/`loading="lazy"` 不变/M1-92 失败降级不破 5 条（`page.route` 假主机 `https://img.example.test`）；原样迁入；**待 CI 首跑** |
| `m1-162-image-first-render-jump.spec.ts`、`m1-92-image-load-fail.spec.ts` | R3-9 第十批（U10） | 2 + 1 | image 首开跳幅 ≤ 阈值行盒 2 条（行盒自校准；`page.route` 假主机）；同源 http 404 → `--unresolved` 占位 1 条；原样迁入；**待 CI 首跑** |
| `m1-61-image-ctrl-open.spec.ts`、`m1-236-source-mode.spec.ts` | R3-9 第十批（U10/U15） | 2 + 3 | Ctrl+单击图片=打开图片 2 条（浏览器腿 `menuHost` 为 null 吞；真鼠标/`defaultPrevented` 差分）；Ctrl+/ hybrid↔source（活动块=源码旧行为）/长文档光标与滚动位保持/视图菜单勾选态 3 条；原样迁入；**待 CI 首跑** |
| `theme-audit.ts` | R3-9 第十批 | — | 旧仓主题审计共用小工具原样迁入（`cmp` 一致；`m1-147` 依赖；读 `themes/light.css`/`dark.css` 单源；非 spec） |
| `m1-231-settings-font-size.spec.ts`、`m1-94-view-menu.spec.ts` | R3-9 第十一批（U15/U2） | 5 + 8 | 设置面板 `font-size` 控件→正文 computed font-size/版心 680/850/1020px、reload 持久化、v2→v3 迁移（15→16）、24px 夹取上界 5 条（`addInitScript` 只预置 localStorage 首启一次）；视图下拉三项 checkbox（源码/专注/打字机）/项序与勾选/F8·F9 跟随/键盘路径/窄窗 keep/持久化 reload/M1-95 守卫 8 条；原样迁入；**待 CI 首跑（run 15；CI 阻塞中）** |
| `m1-289-select-format-text.spec.ts`、`m1-275-format-highlight.spec.ts` | R3-9 第十一批（U2） | 5 + 3 | `Ctrl+E` 选中当前格式文本 5 条（含菜单入口/边界/零键高亮）；高亮入口无键位芯片、面板点选 `==` 包裹、`.cm-md-highlight` 渲染 3 条；原样迁入；**待 CI 首跑（run 15）** |
| `m1-276-format-clear.spec.ts`、`m1-279-typora-keys.spec.ts` | R3-9 第十一批（U2） | 4 + 2 | 清除格式 `Ctrl-\` 提示/整篇选区剥标记/围栏块不碰/光标路 4 条；`Ctrl-t` 插表格光标落首格、`Alt-Shift-5` 删除线 2 条；原样迁入；**待 CI 首跑（run 15）** |
| `m0-27-html-merge-code.spec.ts`、`m0-37-html-fence-code.spec.ts` | R3-9 第十一批（U14） | 4 + 4 | 块级 HTML 内同名标签代码不误当真实开标签合并 4 条（fixture 写死进用例）；块级 HTML widget 内围栏代码按 Typora 行为呈现（`<pre><code>`、未闭合吞到块尾、亮/暗主题 computed style）4 条；原样迁入；**待 CI 首跑（run 15）** |
| `bridge.ts`、`bridge-viewport.ts` | R3-9 第二波 | — | 旧仓 QA 测试桥封装原样迁入（`cmp` 一致）：`?e2e=1` + `window.__mdstudioTest`；新仓 `apps/desktop/src/testing/test-bridge.ts` 与旧仓逐字节一致 |
| `playwright.smoke.config.ts` | R1-2/R3-9 | — | 快腿档：单 worker、`fullyParallel: false`、headless Chromium；`testMatch` 收 `smoke` + `m3-baseline` + U5 第一批 8 spec + U5 第三批快腿（`m1-288`/`m1-39`/`m1-99-viewport`/`m0-acceptance`）＋ 第四批 6 spec ＋ 第五批 4 spec（`global-search`/`find`/`toc`/`m0-33-toc-in-containers`）＋ 第六批 8 spec ＋ 第七批 10 spec（`m0-30`/`m0-31`/`m1-9`/`m1-17`/`m1-128`/`m1-136`/`m1-277`/`m1-284`/`m1-10`/`m1-161`）＋ 第八批 7 spec（`m1-151`/`m1-286`/`m1-287`/`m1-259`/`m1-283`/`m1-290`/`m1-91`）＋ 第九批 `r3-14-15-table-cell-flush` + 8 个旧 spec ＋ 第十批 10 个旧 spec（`m1-28`/`m1-30`/`m1-147`/`m1-63`/`mermaid`/`m1-146`/`m1-162`/`m1-92`/`m1-61`/`m1-236`）＋ 第十一批 8 个旧 spec（`m1-231`/`m1-94`/`m1-289`/`m1-275`/`m1-276`/`m1-279-typora-keys`/`m0-27`/`m0-37`）＝ **76 文件 298 条**；`use` 对齐旧仓（1440×900、zh-CN、Asia/Shanghai、降动画、clipboard 权限）；webServer 起 `apps/desktop` Vite dev server（`__MD_STUDIO_PREVIEW__=false`，browser runtime） |
| `playwright.heavy.config.ts` | R3-9 第三批 | — | 重腿档（R3-9 第三批 CI 首跑后拆）：同一套 `use`/webServer；`testMatch` 收 `m1-99-extreme-convergence`（2）＋`m1-103-build-scope`（13）＋`m1-103-load-frame-readout`（1）＝ **3 文件 16 条**；CI job `browser-smoke-heavy`（Lead 已加 `75b04c0`，timeout 20min） |
| `README.md` | R3-9 | — | 本文件 |

## 2. 怎么跑（Pod / CI / 单 worker）

**CI（ubuntu-latest，当前主路；Pod 无 glib/Chromium）**：`.github/workflows/ci.yml` 现有 `browser-smoke` job ＋ `browser-smoke-heavy` job（Lead 已加 `75b04c0`，timeout 20min；**`ci.yml` 由 Lead 改，QA 未改**）：

```bash
# browser-smoke：快腿 76 文件 298 条（run 11 快腿 147 条 2.9m；run 12 快腿 240 条 5.5m 实测；拆后 43 条约 1.1m；第四批 30 + 第五批 39 + 第六批 35 + 第七批 34 + 第八批 35 + 第九批 24 + 第十批 23 + 第十一批 35 条）
pnpm install --frozen-lockfile
pnpm exec playwright install --with-deps chromium
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts

# browser-smoke-heavy（Lead 已加 75b04c0，timeout 20min）：重腿 3 文件 16 条（run 10/11 实测 2.4m）
pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts
```

**本地/Pod（有浏览器缓存时）**：Playwright 1.65.0 已装（根 devDependencies；`pnpm exec playwright --version`）；Pod 缺 glib/Chromium，装浏览器可能失败，失败就记录错误、**不伪造绿**，以 CI 为准：

```bash
# 只装 headless shell（约比整包小）；缓存指工作区（node_modules 已 gitignore）
PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright" \
  pnpm exec playwright install chromium-headless-shell
PLAYWRIGHT_BROWSERS_PATH="$PWD/node_modules/.cache/ms-playwright" \
  pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts
```

**只收集不跑（不启 webServer/浏览器）**：

```bash
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts --list   # → 298 tests / 76 files
pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts --list  # → 16 tests / 3 files
```

**单 spec 过滤**：不带 `--` 分隔符（旧仓 2026-11-21 实证：`pnpm e2e -- tests/e2e/<spec>` 会收全量）：

```bash
pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts tests/e2e/smoke.spec.ts
```

**并发与内存**（AGENTS.md 2026-12-21 OOM 后立）：`workers: 1`、`fullyParallel: false`；**禁止并发全量**；不要同时跑多个全量套件/构建；Pod 只跑单 spec/小批或 `--list`，全量走 CI。

**读数记录**：R1-2 smoke = CI run 50798974202 `browser smoke` **1 passed / 5.1s**；R3-9 第一波 `m3-baseline` 3 条 + 第二波 U5 第一批 21 条在 run 8（51006618662）`browser-smoke` **25 passed / 40.1s**（10 文件）；**第三批 34 条在 run 9（51016122336，head `095f9f1`）`browser-smoke` 首跑：58 passed / 1 failed / 3.3m**——唯一红 `m1-99-extreme-convergence.spec.ts` 装载腿（立即快照 `syntaxReadyFrames=0`，采样窗竞态；诊断/订正见 `m3-e2e-map.md` §4.1）；**run 10（51022181479，head `f915069`，含采样窗订正 `df110e4` + 重腿 job `75b04c0`）：fast 43 passed（1.0m）＋ heavy 16 passed（2.4m）＝ 59 条全绿**；**run 11（51030188802，head `6c0f038`）：browser-smoke 147 passed（2.9m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 163 条全绿（第四/五/六批 104 条首跑全绿、0 skipped；`table-styles` 条件门绿）**；**run 12（51043398803，head `0d13352`）：browser-smoke 238 passed / 2 failed（5.5m）＋ heavy 16 passed**——两红均在新写 `r3-14-15-table-cell-flush`（装置/期望问题，非产品回归；已订正，见 `m3-e2e-map.md` §4.8）；第七/八批 69 条 + 第九批旧 spec 20 条首跑绿；**run 13/14 因 CI 阻塞（全部 job 秒败、`runner_id 0`，见 `docs/status/m3-ci-blocker.md`）未执行**；**run 15 待 CI 恢复回填（第十批 23 条 + 第十一批 35 条 + 订正后 256 条）**；`m1-99` ④ 读数 immediate 0／duringLoad 1／quiet 0，loadMs 262，run 9 红转绿；其余 58 条绿（`m1-103-build-scope` 13/13 118.0s、`m0-acceptance` 8/8 10.7s、`m1-288` 5/5 5.1s、`m1-39` 1/1 3.1s、`m1-99-viewport` 4/4 17.5s、`m1-103-load-frame-readout` 1/1 4.2s）。**run 9 的 59 条逐条读数/耗时见 `docs/parity/m3-e2e-map.md` §4.1**；拆重腿后 `--list` 机读 **smoke 43 tests / 14 files** ＋ **heavy 16 tests / 3 files**；第四批扩档后 `--list` 机读 **smoke 73 tests / 20 files** ＋ **heavy 16 tests / 3 files**；第五批扩档后 **smoke 112 tests / 24 files** ＋ **heavy 16 tests / 3 files**；第六批扩档后 **smoke 147 tests / 32 files** ＋ **heavy 16 tests / 3 files**；第七批扩档后 **smoke 181 tests / 42 files** ＋ **heavy 16 tests / 3 files**；第八批扩档后 **smoke 216 tests / 49 files** ＋ **heavy 16 tests / 3 files**；第九批扩档后 **smoke 240 tests / 58 files** ＋ **heavy 16 tests / 3 files**；第十批扩档后 **smoke 263 tests / 68 files** ＋ **heavy 16 tests / 3 files**；第十一批扩档后 **smoke 298 tests / 76 files** ＋ **heavy 16 tests / 3 files**（均 EXIT=0，2026-12-22）；第四/五/六批 104 条 run 11 已绿；**run 12（51043398803，head `0d13352`）：browser-smoke 238 passed / 2 failed（5.5m）＋ heavy 16 passed**（第七/八批 69 条 + 第九批旧 spec 20 条首跑绿；2 红＝`r3-14-15` 装置/期望问题，已订正）；**run 13/14 因 CI 阻塞未执行（全部 job 秒败、`runner_id 0`，见 `docs/status/m3-ci-blocker.md`）**；**run 15 待 CI 恢复回填**。

**Pod 实测（2026-12-22，不伪造绿）**：`pnpm exec playwright --version` → `Version 1.65.0`（EXIT=0）；`--list` 拆分前 `Total: 59 tests in 17 files`、拆分后 smoke `Total: 43 tests in 14 files`／heavy `Total: 16 tests in 3 files`、第四批后 smoke `Total: 73 tests in 20 files`／heavy `Total: 16 tests in 3 files`、第五批后 smoke `Total: 112 tests in 24 files`／heavy `Total: 16 tests in 3 files`、第六批后 smoke `Total: 147 tests in 32 files`／heavy `Total: 16 tests in 3 files`、第七批后 smoke `Total: 181 tests in 42 files`／heavy `Total: 16 tests in 3 files`、第八批后 smoke `Total: 216 tests in 49 files`／heavy `Total: 16 tests in 3 files`、第九批后 smoke `Total: 240 tests in 58 files`／heavy `Total: 16 tests in 3 files`、第十批后 smoke `Total: 263 tests in 68 files`／heavy `Total: 16 tests in 3 files`、第十一批后 smoke `Total: 298 tests in 76 files`／heavy `Total: 16 tests in 3 files`（均 EXIT=0）；单 spec 实跑 `m1-288-paste-plain.spec.ts` → **EXIT=1，5 failed**、`all-syntax.spec.ts` → **EXIT=1，4 failed**、`global-search.spec.ts` → **EXIT=1，13 failed**、`m1-208-in-page-anchor.spec.ts` → **EXIT=1，4 failed**、`m1-9-mark-highlight.spec.ts` → **EXIT=1，2 failed**、`m1-91-outline-worker-leg.spec.ts` → **EXIT=1，1 failed**、`r3-14-15-table-cell-flush.spec.ts` → **EXIT=1，4 failed**、`m1-28-math-error-no-html.spec.ts` → **EXIT=1，2 failed**、`m1-94-view-menu.spec.ts` → **EXIT=1，8 failed**：`Error: browserType.launch: Executable doesn't exist at .../.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`；`node_modules/.cache/ms-playwright` 只有 `.links`（无浏览器二进制），`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk → Pod 起不了 Chromium。**未跑全量**（无浏览器，跑也只会全红）；**以 CI ubuntu `browser-smoke`/`browser-smoke-heavy` 为准**。单 spec 实跑 `all-syntax.spec.ts` → **EXIT=1，4 failed**（第四/五/六批 run 11 已绿；run 12：238 绿 / 2 红＝`r3-14-15` 装置/期望问题，已订正；**run 13/14 因 CI 阻塞未执行**；**run 15 待 CI 恢复回填**；未验证累积、不伪造绿）。

## 3. 分档与扩档（不一次全量）

- **当前档（R3-9 第十一批扩档 + CI 阻塞，2026-12-22）**：`playwright.smoke.config.ts` 收快腿 **76 文件 298 条**（`smoke` + `m3-baseline` + U5 第一批 8 spec + U5 第三批快腿 `m1-288`/`m1-39`/`m1-99-viewport`/`m0-acceptance` + 第四批 6 spec + 第五批 `global-search`/`find`/`toc`/`m0-33-toc-in-containers` + 第六批 `m1-208`/`m1-11`/`m1-234`/`table-styles`/`footnotes`/`task-list`/`m0-29`/`m0-40` + 第七批 `m0-30`/`m0-31`/`m1-9`/`m1-17`/`m1-128`/`m1-136`/`m1-277`/`m1-284`/`m1-10`/`m1-161` + 第八批 `m1-151`/`m1-286`/`m1-287`/`m1-259`/`m1-283`/`m1-290`/`m1-91` + 第九批 `r3-14-15-table-cell-flush`/`m1-239`/`table-cell-format-menu`/`table-cell-inline-format`/`m0-35`/`m1-264`/`m1-281`/`m1-237`/`m1-97`）；`playwright.heavy.config.ts` 收重腿 **3 文件 16 条**（`m1-99-extreme-convergence`、`m1-103-build-scope`、`m1-103-load-frame-readout`）；两档合计 **79 文件 314 条**。**未改 `ci.yml`**：现有 `browser-smoke` job 直接收快腿 298 条；`browser-smoke-heavy` 已由 Lead 加（16 条）。拆重腿理由：run 9 全量 59 条 3.3m（`loadavg` 3.06），重腿占约 2.1m（`m1-103-build-scope` 13 条 118.0s 为主）；拆开后快腿 ~1.1m、重腿 ~2.1m，两档独立可重跑、**都须绿**。第四批 30 条约 0.5–1m；第五批 39 条约 1.0–1.5m；第六批 35 条约 0.5–1m；第七批 34 条约 0.5–1m（`m1-17` 6 形状含 6 次导出下载）；第八批 35 条约 0.6–1.2m；第九批 24 条约 0.4–1.0m（`r3-14-15` 4 条下载/切换、`table-cell-*` 真手势、`m1-239` 拖拽、`m1-264` 右键坐标）；第十批 23 条约 1.1–2.2m；第十一批 35 条约 0.7–1.4m（`m1-94` 8 条含 3 次 reload/窄窗量测、`m1-231` 5 条含 3 次 reload、其余菜单/键路/HTML 块）；快腿 298 条约 6.5–8.5m（run 12 实测 5.5m 含 2 红等待），仍 <15 分钟。
- **U5 已收口（16 个旧 spec 全部迁入/等价）**：`smoke`（1）＋第一批 8 个（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，run 8 已绿 21 条）＋剩余 7 个（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`，run 9 首跑 33 绿 1 红；红腿采样窗订正后 run 10 全绿）。`m1-103-*` 两个 spec **不依赖预览/构建产物/Electron**（只用 `./bridge` 的统计/开档接口，新仓桥已挂），故原样迁入、不标不适用；其中 `m1-103-load-frame-readout` 是**只读数不判门**的装置（进 CI 只作读数，不作硬门）。
- **第四批（U6/U7/U8/U9/U18 快腿 6 文件 30 条；待 CI 首跑）**：`all-syntax`（U6 4，全语法 fixture 零漂移＋已支持构造 DOM；**4 条冒烟，不是 43 条 per-entry**）、`block-markers`（U6 6，E2E-S02/S03/S04/S06 逐条面）、`table-overflow`（U7 3）、`m1-272-find-entry`（U8 4）、`outline`（U9 6）、`m1-233-quick-open`（U18 7）；均原样迁入（`cmp` 一致），只依赖 `./bridge`，无 Electron/`window.host`/WCO/像素依赖，**无新增不适用**。`all-syntax` 的 43 条逐条状态在 `docs/parity/syntax-coverage.md` v0.4（已支持 38 / 未支持 3 flow/sequence/emoji / 已知偏差 1 / out 1），**不是 43 条 e2e 断言**；per-entry e2e 补证＝`block-markers`（本批）＋后续 `footnotes`/`m0-*`/`m1-*`。详见 `m3-e2e-map.md` §4.3。
- **第五批（U8/U9/U18 快腿 4 文件 39 条；待 CI 首跑）**：`global-search`（U18，**`--list` 实收 13**；旧表字面 12；浏览器/worker 腿回归，Tauri 搜索后端延后 R4-2）、`find`（U8，19）、`toc`（U9，4）、`m0-33-toc-in-containers`（U9，3）；均原样迁入（`cmp` 一致），只依赖 `./bridge`，无 Electron/`window.host`/WCO/像素依赖，**无新增不适用**。详见 `m3-e2e-map.md` §4.4。
- **第六批（m1-208 + U6/U7/U8/U9 快腿 8 文件 35 条；待 CI 首跑）**：`m1-208-in-page-anchor`（U9 4，fixture `tests/manual/fixtures-0.30.0/` 4 件已从旧仓原样迁入，`cmp` 一致）、`m1-11-indented-code-search`（U8 5）、`m1-234-cross-doc-anchor`（U9 5）、`table-styles`（U7 2，旧 spec 有 token gate 条件 skip，新仓 themes 已接应为 `ready`，**须 CI 核对 0 skipped**）、`footnotes`（U6 3）、`task-list`（U6 7）、`m0-29-link-label-url`（U6 3）、`m0-40-blank-line-rhythm`（U6 6）；均原样迁入（`cmp` 一致），只依赖 `./bridge`，无 Electron/`window.host`/WCO/像素依赖，**无新增不适用**。详见 `m3-e2e-map.md` §4.5。
- **第七批（U6/U7 快腿 10 文件 34 条；待 CI 首跑）**：`m0-30`（3）、`m0-31`（1）、`m1-9`（**`--list` 实收 2**；旧表字面 1）、`m1-17`（**`--list` 实收 8**；旧表字面 3）、`m1-128`（3）、`m1-136`（4）、`m1-277`（4）、`m1-284`（6）、`m1-10`（2）、`m1-161`（1）；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-17` 另用 `export-html` 下载 + `DOMParser`；`m1-9` 用 `reloadApp`），无 Electron/`window.host`/WCO/像素依赖，**无新增不适用**。详见 `m3-e2e-map.md` §4.6。
- **`m1-151-seed-passthrough`（U6，2）暂缓（非不适用）**：旧 spec 读 `tests/manual/0.21.0-checklist.md`（历史清单）；新仓无该件，且 `tests/manual/README.md` 规则「历史版本清单不迁入」；需 Lead 裁定是否作为 e2e 夹具迁入后再迁（`m3-e2e-map.md` §5 #13）。
- **第八批（m1-151 + U6/U7/U9 快腿 7 文件 35 条；待 CI 首跑）**：`m1-151-seed-passthrough`（U6 2；读 `tests/manual/0.21.0-checklist.md` e2e 夹具——非验收清单，Lead 2026-12-22 裁定）、`m1-286-underline`（U6 7）、`m1-287-supersub`（U6 7）、`m1-259-table-inline-edit`（U7 9）、`m1-283-table-cell-shift-enter`（U7 7）、`m1-290-cell-edit-tab-switch`（U7 2）、`m1-91-outline-worker-leg`（U9 1）；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-91` 用 `addInitScript` 包 `window.Worker` 做 trace，非 Electron 依赖），无新增不适用。**基线**：迁移时产品码 HEAD `1b6b638`（含 R3-14/R3-15 修复 `c360bda`/`eb9000f`）；run 13 基线以 Lead dispatch 的 head 为准；`m1-259`/`m1-283`/`m1-290` 若与新行为冲突按「待复跑」报告，不放宽断言、不改产品码。详见 `m3-e2e-map.md` §4.7。
- **第九批（R3-14/15 新写 4 条 + U7/U10/U11 旧 spec 8 个 20 条；run 12 首跑 2 红已订正）**：`r3-14-15-table-cell-flush`（新写 4；Lead 2026-12-22 裁定；非旧 122 spec 迁移；不计入旧 spec 等价口径）——**run 12 首跑 2 绿 / 2 红**：R3-15 行 153 切回 hybrid 前 `click(.cm-content)` 把光标点进表格块（hybrid 活动块=源码旧行为），改点表格外首行；R3-14 行 185 `Control+End` 后键入落在表末行下方紧贴空行，M1-10 自动补空行使 doc = `DOC + "\n尾注"`，期望按真实 doc 订正；**保存/渲染断言未放宽**；待 run 13 复跑。`m1-239-image-resize-persist`（U10 3）、`table-cell-format-menu`（U7 1）、`table-cell-inline-format`（U7 4）、`m0-35-active-table-visual`（U7 1）、`m1-264-fenced-menu`（U11 3）、`m1-281-code-block-key`（U11 3）、`m1-237-code-copy`（U11 3）、`m1-97-code-lang-frame-gate`（U11 2）**run 12 已绿**；`cell-editor.ts` 原样迁入。基线：`1b6b638`（含 R3-14/R3-15 修复 `c360bda`/`eb9000f`）。详见 `m3-e2e-map.md` §4.8。
- **第十批（U2/U9/U10/U12/U13 快腿 10 文件 23 条；待 CI 首跑）**：`m1-28-math-error-no-html`（U12 2）、`m1-30-list-then-math-block`（U12 3）、`m1-147-mermaid-skeleton-height`（U13 1，依赖 `./theme-audit` 原样迁入）、`m1-63-mermaid-export-live-dom`（U13 2，120s test timeout 原样保留）、`mermaid`（U13 2）、`m1-146-image-placeholder`（U10 5）、`m1-162-image-first-render-jump`（U10 2）、`m1-92-image-load-fail`（U10 1）、`m1-61-image-ctrl-open`（U10 2）、`m1-236-source-mode`（U15 3）；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-146`/`m1-162` 用 `page.route` 假主机 `https://img.example.test`，CSP 已放行 https），无 Electron 依赖；`m1-236` 活动块=源码旧行为（不照 r3-14-15 误判）；详见 `m3-e2e-map.md` §4.9。
- **第十一批（U2/U14/U15 快腿 8 文件 35 条；待 CI 首跑）**：`m1-231-settings-font-size`（U15 5）、`m1-94-view-menu`（U2 8）、`m1-289-select-format-text`（U2 5）、`m1-275-format-highlight`（U2 3）、`m1-276-format-clear`（U2 4）、`m1-279-typora-keys`（U2 2）、`m0-27-html-merge-code`（U14 4）、`m0-37-html-fence-code`（U14 4）；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-231` 另用 `addInitScript` 预置 localStorage 首启一次，非 Electron 依赖）；**CI 阻塞中（run 13/14 秒败，`runner_id 0`），未验证累积、不伪造绿**。详见 `m3-e2e-map.md` §4.10。
- **后续档**：R3-2..R3-8 落地后按域新增 spec；用 `testMatch` 扩档/分档，每档单 worker 小批跑；**122 全量**另立 config/job（R3-9 后段），需报 Lead（`ci.yml` 归 Lead/Rust Host，QA 不直接改 CI job）。下一批候选见 `m3-e2e-map.md` §5 #2。
- **不适用 6 文件**：旧 Electron WCO/Mica/菜单栏/像素基线（`m1-6`、`m1-50`、`m1-157`、`m1-178`、`m1-306`、`win-invariance`）不复用旧断言；Tauri 新等价归 R3-1/R3-8/R3-9（详见 `m3-e2e-map.md` §3）。
- **m0-acceptance 八场景**：8 条全部走浏览器腿（工作区注入假 `showDirectoryPicker`、自动保存走浏览器下载降级、导出走下载降级、主题用 `theme-light`/`theme-dark` 按钮），**无需拆出「不适用」**；Tauri 真机专属面（原生文件夹选择器、原生另存为对话框、重载后内容仍在/journal 恢复）不在这条浏览器 spec 内，归 R3-10 真机验收 / R4-1 记账（见 `m3-e2e-map.md` §5）。
- **测试桥**：U5 旧 spec 依赖 `./bridge`（`?e2e=1` + `window.__mdstudioTest`）；`bridge.ts`（1,199 行）+ `bridge-viewport.ts` 已原样迁入（`cmp` 一致）；新仓 `test-bridge.ts` 与旧仓逐字节一致（`diff -q` 0）。产品路径基线（`smoke`/`m3-baseline`）仍不带桥；依赖 Electron `window.host`/WCO/像素的旧用例不在此批（见 `m3-e2e-map.md` §3）。

## 4. 新增用例规范（R3-9）

- **单条断言可判**：每条只断「可见/计数/文本/无 pageerror」之一类；读数写 `test.info().annotations` + `console.log('[R3-9-READING] ...')`，便于 CI 日志回填。
- **产品路径优先**：新增基线用例不依赖 `?e2e=1` 测试桥；U5 旧 spec 等价按旧仓用 `./bridge`（`?e2e=1`），不改旧断言；确需桥的另立档并注明。
- **不伪造绿**：Pod 跑不了就写「未验证/待 CI」；失败保留错误/截图（`test-results/` 已 gitignore）；不把 `--list` 当绿。
- **视觉项另计**：像素/截图/真机观感按 `m3-visual-diff.md` 与 `ued.md` §7.1（观感项必须有像素级断言；CSSOM 只作辅证）；本目录的浏览器断言只作机读辅证。
- **不碰旧仓**：旧 `HEHY/src/tests/e2e/**` 只读参考；旧 `tests/e2e/README.md` 的 `--` 过滤教训沿用。

## 5. 相关

- 映射：`docs/parity/m3-e2e-map.md`（122 文件 → 已有/待补/不适用）
- 视觉：`docs/parity/m3-visual-diff.md`（逐项「已对齐/待 R3-x/未验」）
- 旧仓 e2e：`HEHY/src/tests/e2e/`（只读；122 spec / 514 tests 登记 #W771）
- 测试桥：`tests/e2e/bridge.ts`、`tests/e2e/bridge-viewport.ts`（旧仓原样）；新仓 `apps/desktop/src/testing/test-bridge.ts`（与旧仓逐字节一致）
- CI：`.github/workflows/ci.yml` 的 `browser-smoke` job；`docs/status/m1-probes.md` §1
- R3-10 真机格提醒（Architect）：anchor 跳转 + `#section` 兜底、outline 高亮/跳转需进 R3-10 真机清单（browser 腿只作机读辅证）
