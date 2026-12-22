# M3 122 e2e 等价映射（R3-9 第一/二/三波）

| 项 | 值 |
|---|---|
| 版本 | v1.2（2026-12-22，QA；R3-9 第一波 + 第二波 + 第三波 U5 剩余 7） |
| 基线 | 旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）；`HEHY/src/tests/e2e/` **122 个 `.spec.ts`**（实测 `ls`=122、行数 28,928） |
| 旧仓登记 | `HEHY/src/tests/e2e/README.md`「当前登记清单」#W771（2026-12-09）：**514 tests / 122 files**；全量绿 #W773：514 passed / 0 failed / 0 skipped（8.7m） |
| 本仓现状 | `tests/e2e/smoke.spec.ts`（R1-2，`b71f247`；CI `browser-smoke` 1 passed / 5.1s，run 50798974202）；`tests/e2e/m3-baseline.spec.ts`（R3-9 第一波，3 条）；**U5 第一批 8 个旧 spec 等价**（R3-9 第二波，`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，21 条，run 8 已绿）；**U5 剩余 7 个旧 spec 等价**（R3-9 第三波，`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`，34 条，**待 CI 首跑**）；`tests/e2e/bridge.ts`＋`bridge-viewport.ts`（旧 QA 测试桥封装，原样迁入）；`tests/e2e/playwright.smoke.config.ts`（`testMatch` 扩为 **17 文件 59 条**）；CI job `browser-smoke` |
| 口径 | 旧 122 spec 逐文件 → 本仓 `tests/e2e/**` 等价；状态三值：**已有 / 待补 / 不适用**；「已有」＝本仓已有等价 spec（已迁入/已写；**CI 绿读数在备注列，未绿标「待 CI 首跑」**）；「待补」＝计划迁移/重写；「不适用」＝旧 Electron 专属断言，Tauri 由 R3-1/R3-8/R3-9 重做（不复用旧断言） |
| 配套 | `docs/parity/m3-visual-diff.md`（视觉差异清单）、`tests/e2e/README.md`（运行方式）、`docs/spec/M3-scope.md` |

> 旧仓 e2e 逐文件条数为**字面 `test(`/`it(` 计数（≈）**（合计 497）；登记总数是 README 的 514/122（#W771）。本 Pod 未跑旧仓 `--list`（旧仓无 `node_modules`，`@playwright/test` 不可解析）；以 CI/真机读数为准，不编造。

## 0. 结论（先看这里）

1. **旧仓 122 个 spec 已逐文件数清**：122 文件、28,928 行；登记 514 tests（#W771；字面 `test()/it()` 497）。
2. **本仓当前等价覆盖**：**已有 16 个旧 spec 等价**（`smoke` 1 + U5 第一批 8 + U5 剩余 7；对应本仓 17 文件 59 条：16 个旧 spec 等价文件 56 条 + `m3-baseline` 3 条）＋ **待补 100 文件** ＋ **不适用 6 文件**（旧 Electron WCO/Mica/菜单栏/像素基线专属，25 条字面用例；Tauri 由 R3-1/R3-8/R3-9 重做）。
3. **不把 122 全量一次倾泻进 Pod**：第一波落「冒烟 + 基线小批 + 映射/视觉文档」；第二波先做 **U5 的 8 个 browser 腿 spec**（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，原样迁入 + 旧 `bridge.ts` 测试桥封装）；第三波做 **U5 剩余 7 个**（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`，原样迁入；U5 至此全部收口）；其余域按 R3-2..R3-8 落地后分批；Pod 单 worker、CI `browser-smoke` 跑。
4. **旧 Electron 专属 6 文件不复用旧断言**（见 §3）；Tauri 的新等价（窗口/菜单/标题栏/mac 外壳/像素基线）归 R3-1/R3-8/R3-9，并在 `m3-visual-diff.md` 逐项登记。
5. **`m1-103-*` 两个 spec 不依赖预览/构建产物/Electron**：只用 `./bridge` 的 `getDecorationBuildStats`/`resetDecorationBuildStats`/`getBuildPhaseStats`/`resetBuildPhaseStats`/`getViewport`/`openDocument`（新仓 `test-bridge.ts` 已挂，`?e2e=1` 构造即 enable），故原样迁入、不标不适用。`m1-103-load-frame-readout` 是只读数不判门的装置（`QA-READOUT`）。
6. **`m0-acceptance` 八场景全部走浏览器腿**（工作区注入假 `showDirectoryPicker`、自动保存/导出走浏览器下载降级、主题用 `theme-light`/`theme-dark` 按钮）；**没有需要标「不适用」的场景**；Tauri 真机专属面（原生文件夹选择器、原生另存为对话框、重载后内容仍在/journal 恢复）不在该浏览器 spec 内，归 R3-10 真机验收 / R4-1 记账（见 §5）。

## 1. 计数与状态

| 项 | 数 | 说明 |
|---|---:|---|
| 旧仓 e2e 文件 | **122** | `ls HEHY/src/tests/e2e/*.spec.ts`（2026-12-22 实测） |
| 旧仓 e2e 行数 | 28,928 | `cat *.spec.ts \| wc -l` |
| 旧仓登记 tests | **514** | `HEHY/src/tests/e2e/README.md` #W771（2026-12-09） |
| 旧仓字面 `test()/it()` | 497 | 循环/参数化不计；与登记 514 的差 17 条待 `--list` 复核 |
| 本仓已有（旧 spec 等价） | **16 文件**（旧 spec 口径） | `smoke` 1 + U5 第一批 8 + U5 剩余 7；对应本仓 16 个旧 spec 等价文件 56 条（+ `m3-baseline` 3 条＝17 文件 59 条） |
| 本仓第一波小批 | **1 文件 / 3 tests** | `tests/e2e/m3-baseline.spec.ts`（R3-9；run 8 已绿） |
| 本仓 U5 第二波批次 | **8 文件 / 21 tests** | `tests/e2e/{tracer,widgets,m1-15-viewport-scroll,m1-229-editor-measure,m1-23-hit-region-offset,m1-23-spacing-border-box,m1-254-editor-refocus,m1-37-ctrl-multi-select}.spec.ts`（原样迁入，`cmp` 一致；run 8 已绿） |
| 本仓 U5 第三波批次 | **7 文件 / 34 tests** | `tests/e2e/{m1-288-paste-plain,m1-39-three-tab-paste-stress,m1-99-extreme-convergence,m1-99-viewport-gate,m1-103-build-scope,m1-103-load-frame-readout,m0-acceptance}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**） |
| 待补 | **100 文件** | 除 U5 16 个与不适用 6 个之外的旧 spec；见 §2 |
| 不适用 | **6 文件 / 25 条字面用例** | 旧 Electron WCO/Mica/菜单栏/像素基线；见 §3 |
| 本仓收集面（已机读） | **59 tests / 17 files** | `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts --list` → `Total: 59 tests in 17 files`，EXIT=0（2026-12-22，Pod；不启 webServer/浏览器） |

## 2. 122 文件逐条映射

**列说明**：
- **旧仓 spec**：`HEHY/src/tests/e2e/<name>.spec.ts`；**旧仓条数（≈）**＝字面 `test(`/`it(` 计数，非登记数；**U**＝功能/迁移单元（与 `docs/parity/m0-acceptance-matrix.md` 同口径）；**归属 R 票**＝M3 票池（U→R：U1/U2→R3-1、U5→R3-2、U6→R3-3、U7/U8→R3-4、U9/U18→R3-5、U10–U14→R3-6、U15/U16→R3-7、U17→R3-7/R4-1、U3→R3-7/R4-1、U4→R4-1、U19→R3-1/R3-8）。
- **本仓等价**：`tests/e2e/<name>.spec.ts` 是**计划落点**（可按域归并，以实际落地文件为准）；`smoke` 为已有；`不适用` 见 §3。**U5 第一批 8 个与剩余 7 个均已原样迁入**（`cmp` 一致，依赖旧 `bridge.ts` 测试桥封装；`?e2e=1` + `window.__mdstudioTest`，桥本体 `test-bridge.ts` 与旧仓逐字节一致）。
- **状态**：`已有` / `待补` / `不适用`。**「已有」不等于「122 全量已过」**；本仓 CI 已绿的是 run 8 `browser-smoke` 25 passed / 40.1s（10 文件：smoke 1 + `m3-baseline` 3 + U5 第一批 21）；**U5 第三批 34 条待 CI 首跑**，不写成绿。
- 旧 Electron 专属 6 文件在 §3 单列理由；其余 100 文件按旧用例迁移/重写（Tauri 浏览器腿），不把旧 Electron 内部实现当判据。

| # | 旧仓 spec | 旧仓条数（≈） | U | 归属 R 票 | 本仓等价（tests/e2e/） | 状态 | 备注 |
|---:|---|---:|---|---|---|---|---|
| 1 | `about-release-render.spec.ts` | 3 | U15 | R3-7 | `tests/e2e/about-release-render.spec.ts`（待补） | 待补 | 关于页 release notes 渲染；Tauri 重测 |
| 2 | `all-syntax.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/all-syntax.spec.ts`（待补） | 待补 | 全语法；Tauri 重测 |
| 3 | `block-markers.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/block-markers.spec.ts`（待补） | 待补 | 块级标记；Tauri 重测 |
| 4 | `context-menu.spec.ts` | 5 | U2 | R3-1 | `tests/e2e/context-menu.spec.ts`（待补） | 待补 |  |
| 5 | `find.spec.ts` | 19 | U8 | R3-4 | `tests/e2e/find.spec.ts`（待补） | 待补 | 查找替换；Tauri 重测 |
| 6 | `footnotes.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/footnotes.spec.ts`（待补） | 待补 |  |
| 7 | `frontmatter-warning.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/frontmatter-warning.spec.ts`（待补） | 待补 | front matter 告警；Tauri 重测 |
| 8 | `global-search.spec.ts` | 12 | U18 | R3-5 | `tests/e2e/global-search.spec.ts`（待补） | 待补 | 全局搜索；Tauri 搜索后端未接 |
| 9 | `html-blocks.spec.ts` | 10 | U14 | R3-6 | `tests/e2e/html-blocks.spec.ts`（待补） | 待补 | HTML 块/沙箱；Tauri 重测 |
| 10 | `i7-file-tree-crud.spec.ts` | 3 | U4 | R4-1 | `tests/e2e/i7-file-tree-crud.spec.ts`（待补） | 待补 | 文件树 CRUD；U4 归 R4-1（M4），M3 只保留源/映射 |
| 11 | `images.spec.ts` | 3 | U10 | R3-6/R4-2 | `tests/e2e/images.spec.ts`（待补） | 待补 |  |
| 12 | `m0-27-html-merge-code.spec.ts` | 4 | U14 | R3-6 | `tests/e2e/m0-27-html-merge-code.spec.ts`（待补） | 待补 | HTML 合并代码；Tauri 重测 |
| 13 | `m0-29-link-label-url.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m0-29-link-label-url.spec.ts`（待补） | 待补 | 链接引用定义；Tauri 重测 |
| 14 | `m0-30-widget-projection-refs.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m0-30-widget-projection-refs.spec.ts`（待补） | 待补 | widget 投影引用；Tauri 重测 |
| 15 | `m0-31-footnote-masking.spec.ts` | 1 | U6 | R3-3 | `tests/e2e/m0-31-footnote-masking.spec.ts`（待补） | 待补 | 脚注遮蔽；Tauri 重测 |
| 16 | `m0-33-toc-in-containers.spec.ts` | 3 | U9 | R3-5 | `tests/e2e/m0-33-toc-in-containers.spec.ts`（待补） | 待补 | 容器内 TOC；Tauri 重测 |
| 17 | `m0-35-active-table-visual.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/m0-35-active-table-visual.spec.ts`（待补） | 待补 | 活动表格视觉；Tauri 重测 |
| 18 | `m0-37-html-fence-code.spec.ts` | 4 | U14 | R3-6 | `tests/e2e/m0-37-html-fence-code.spec.ts`（待补） | 待补 | HTML 围栏代码；Tauri 重测 |
| 19 | `m0-40-blank-line-rhythm.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/m0-40-blank-line-rhythm.spec.ts`（待补） | 待补 | 空行节奏；Tauri 重测 |
| 20 | `m0-acceptance.spec.ts` | 8 | U5 | R3-9/R3-2 | `tests/e2e/m0-acceptance.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；八场景全走浏览器腿（工作区/自动保存/导出均为浏览器降级）；**待 CI 首跑**；Tauri 真机专属面见 §5 |
| 21 | `m1-0-visual-capture.spec.ts` | 11 | U15 | R3-9 | `tests/e2e/m1-0-visual-capture.spec.ts`（待补） | 待补 | 旧 11 面×明暗存证；新仓需按 Tauri/WebView 重拍（R3-9 后段）；Pod 无 Chromium |
| 22 | `m1-10-table-blank-line.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/m1-10-table-blank-line.spec.ts`（待补） | 待补 | 表格下补空行；Tauri 重测 |
| 23 | `m1-103-build-scope.spec.ts` | 13 | U5 | R3-2/R3-3 | `tests/e2e/m1-103-build-scope.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；只用桥统计/开档接口，不依赖预览/构建产物/Electron；**待 CI 首跑**；重腿（5000 档穿越，超时 180s–900s；旧仓 12 条 ~2.0m），CI 15 分钟余量需实跑复核 |
| 24 | `m1-103-load-frame-readout.spec.ts` | 1 | U5 | R3-2/R3-9 | `tests/e2e/m1-103-load-frame-readout.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；**只读数不判门**的装置（`QA-READOUT`，1200/5000 块）；**待 CI 首跑** |
| 25 | `m1-11-indented-code-search.spec.ts` | 5 | U8 | R3-4 | `tests/e2e/m1-11-indented-code-search.spec.ts`（待补） | 待补 | 缩进代码块查找；Tauri 重测 |
| 26 | `m1-125-theme-tab-restore.spec.ts` | 1 | U15 | R3-7 | `tests/e2e/m1-125-theme-tab-restore.spec.ts`（待补） | 待补 | 休眠标签回切主题；Tauri 重测 |
| 27 | `m1-125-theme-widgets.spec.ts` | 6 | U15 | R3-7 | `tests/e2e/m1-125-theme-widgets.spec.ts`（待补） | 待补 | 主题切换 widget 换肤；Tauri 设置快照/主题腿未接 |
| 28 | `m1-128-marker-click.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m1-128-marker-click.spec.ts`（待补） | 待补 | 标记点击；Tauri 重测 |
| 29 | `m1-136-task-item-inline.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/m1-136-task-item-inline.spec.ts`（待补） | 待补 | 任务项行内；Tauri 重测 |
| 30 | `m1-143-delta-invariance.spec.ts` | 1 | U5 | R3-2/R3-7 | `tests/e2e/m1-143-delta-invariance.spec.ts`（待补） | 待补 | δ 恒定性；Tauri 重测 |
| 31 | `m1-143-reload-scroll-top.spec.ts` | 1 | U5 | R3-2/R3-7 | `tests/e2e/m1-143-reload-scroll-top.spec.ts`（待补） | 待补 | 重载滚动位置；Tauri 重测 |
| 32 | `m1-143-tab-switch-large-doc.spec.ts` | 2 | U3 | R3-2/R3-7 | `tests/e2e/m1-143-tab-switch-large-doc.spec.ts`（待补） | 待补 | 大文档切标签滚动；Tauri 重测 |
| 33 | `m1-146-image-placeholder.spec.ts` | 5 | U10 | R3-6 | `tests/e2e/m1-146-image-placeholder.spec.ts`（待补） | 待补 | 图片占位；Tauri 重测 |
| 34 | `m1-147-mermaid-skeleton-height.spec.ts` | 1 | U13 | R3-6 | `tests/e2e/m1-147-mermaid-skeleton-height.spec.ts`（待补） | 待补 | Mermaid 骨架高度；Tauri 重测 |
| 35 | `m1-15-viewport-scroll.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-15-viewport-scroll.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；依赖旧 bridge 测试桥；run 8 已绿 |
| 36 | `m1-151-seed-passthrough.spec.ts` | 2 | U6 | R3-3 | `tests/e2e/m1-151-seed-passthrough.spec.ts`（待补） | 待补 | 种子直通；Tauri 重测 |
| 37 | `m1-152-close-confirm.spec.ts` | 8 | U17 | R3-7 | `tests/e2e/m1-152-close-confirm.spec.ts`（待补） | 待补 | 关闭确认；Tauri close-request 重写 |
| 38 | `m1-157-appmenu.spec.ts` | 5 | U2 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO 拖动行/`-webkit-app-region` 单入口按钮；Tauri 原生/自绘标题栏 → R3-1 重做 |
| 39 | `m1-161-table-br-reconcile.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/m1-161-table-br-reconcile.spec.ts`（待补） | 待补 | 表格 <br> 调和；Tauri 重测 |
| 40 | `m1-162-image-first-render-jump.spec.ts` | 2 | U10 | R3-6 | `tests/e2e/m1-162-image-first-render-jump.spec.ts`（待补） | 待补 | 首帧图片跳动；Tauri 重测 |
| 41 | `m1-168-tab-close.spec.ts` | 7 | U3 | R3-2/R3-7 | `tests/e2e/m1-168-tab-close.spec.ts`（待补） | 待补 | 关标签；Tauri 重测 |
| 42 | `m1-17-list-loose.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m1-17-list-loose.spec.ts`（待补） | 待补 | 列表松紧；Tauri 重测 |
| 43 | `m1-178-ctrl-alt-menubar.spec.ts` | 3 | U2 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron 菜单栏显隐机制（Ctrl+Alt）；Tauri 原生菜单 → R3-1 重做 |
| 44 | `m1-202-settings-panel-fit.spec.ts` | 2 | U15 | R3-7 | `tests/e2e/m1-202-settings-panel-fit.spec.ts`（待补） | 待补 | 设置面板适配；Tauri 重测 |
| 45 | `m1-208-in-page-anchor.spec.ts` | 4 | U9 | R3-5 | `tests/e2e/m1-208-in-page-anchor.spec.ts`（待补） | 待补 | 文内锚点；Tauri 重测 |
| 46 | `m1-221-chrome-two-tier-pixels.spec.ts` | 4 | U1 | R3-1/R3-9 | `tests/e2e/m1-221-chrome-two-tier-pixels.spec.ts`（待补） | 待补 | 旧像素主证；Tauri 像素基线需重测（R3-1/R3-9） |
| 47 | `m1-229-editor-measure.spec.ts` | 5 | U5 | R3-7/R3-9 | `tests/e2e/m1-229-editor-measure.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿；视觉像素另见 `m3-visual-diff` |
| 48 | `m1-23-hit-region-offset.spec.ts` | 2 | U5 | R3-2/R3-3 | `tests/e2e/m1-23-hit-region-offset.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 49 | `m1-23-spacing-border-box.spec.ts` | 3 | U5 | R3-2/R3-3 | `tests/e2e/m1-23-spacing-border-box.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 50 | `m1-231-settings-font-size.spec.ts` | 5 | U15 | R3-7 | `tests/e2e/m1-231-settings-font-size.spec.ts`（待补） | 待补 | 设置字号；Tauri 重测 |
| 51 | `m1-233-quick-open.spec.ts` | 7 | U18 | R3-5 | `tests/e2e/m1-233-quick-open.spec.ts`（待补） | 待补 | 快速打开；Tauri 重测 |
| 52 | `m1-234-cross-doc-anchor.spec.ts` | 5 | U9 | R3-5 | `tests/e2e/m1-234-cross-doc-anchor.spec.ts`（待补） | 待补 | 跨文档锚点；Tauri 重测 |
| 53 | `m1-236-source-mode.spec.ts` | 3 | U15 | R3-7 | `tests/e2e/m1-236-source-mode.spec.ts`（待补） | 待补 | 源码模式；Tauri 重测 |
| 54 | `m1-237-code-copy.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-237-code-copy.spec.ts`（待补） | 待补 | 代码块复制；Tauri 重测 |
| 55 | `m1-239-image-resize-persist.spec.ts` | 3 | U10 | R3-6 | `tests/e2e/m1-239-image-resize-persist.spec.ts`（待补） | 待补 | 图片缩放持久化；Tauri 重测 |
| 56 | `m1-25-beforeunload.spec.ts` | 2 | U17 | R3-7 | `tests/e2e/m1-25-beforeunload.spec.ts`（待补） | 待补 | beforeunload 兜底；Tauri 重测 |
| 57 | `m1-254-editor-refocus.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-254-editor-refocus.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 58 | `m1-259-table-inline-edit.spec.ts` | 9 | U7 | R3-4 | `tests/e2e/m1-259-table-inline-edit.spec.ts`（待补） | 待补 | 格内就地编辑；Tauri 重测 |
| 59 | `m1-264-fenced-menu.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-264-fenced-menu.spec.ts`（待补） | 待补 | 围栏菜单；Tauri 重测 |
| 60 | `m1-271-format-menu.spec.ts` | 5 | U2 | R3-1/R3-4 | `tests/e2e/m1-271-format-menu.spec.ts`（待补） | 待补 | 命令栏格式菜单；Tauri 重测 |
| 61 | `m1-272-find-entry.spec.ts` | 4 | U8 | R3-4 | `tests/e2e/m1-272-find-entry.spec.ts`（待补） | 待补 | 查找入口；Tauri 重测 |
| 62 | `m1-273-efficiency-guide.spec.ts` | 4 | U2 | R3-1/R3-7 | `tests/e2e/m1-273-efficiency-guide.spec.ts`（待补） | 待补 | 效率指南浮层；Tauri 重测 |
| 63 | `m1-275-format-highlight.spec.ts` | 3 | U2 | R3-4 | `tests/e2e/m1-275-format-highlight.spec.ts`（待补） | 待补 | 格式-高亮；Tauri 重测 |
| 64 | `m1-276-format-clear.spec.ts` | 4 | U2 | R3-4 | `tests/e2e/m1-276-format-clear.spec.ts`（待补） | 待补 | 格式-清除；Tauri 重测 |
| 65 | `m1-277-block-body.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/m1-277-block-body.spec.ts`（待补） | 待补 | 块体；Tauri 重测 |
| 66 | `m1-278-insert-image.spec.ts` | 4 | U10 | R3-6/R3-4 | `tests/e2e/m1-278-insert-image.spec.ts`（待补） | 待补 | 插入图片；Tauri 重测 |
| 67 | `m1-279-real-key-forensic.spec.ts` | 4 | U2 | R3-1 | `tests/e2e/m1-279-real-key-forensic.spec.ts`（待补） | 待补 | 真键取证；Tauri 重测 |
| 68 | `m1-279-typora-keys.spec.ts` | 2 | U2 | R3-1 | `tests/e2e/m1-279-typora-keys.spec.ts`（待补） | 待补 | Typora 键位；Tauri 重测 |
| 69 | `m1-28-math-error-no-html.spec.ts` | 2 | U12 | R3-6 | `tests/e2e/m1-28-math-error-no-html.spec.ts`（待补） | 待补 | 公式错误不吐 HTML；Tauri 重测 |
| 70 | `m1-281-code-block-key.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-281-code-block-key.spec.ts`（待补） | 待补 | 代码块键位；Tauri 重测 |
| 71 | `m1-283-table-cell-shift-enter.spec.ts` | 7 | U7 | R3-4 | `tests/e2e/m1-283-table-cell-shift-enter.spec.ts`（待补） | 待补 | 格内 Shift+Enter；Tauri 重测 |
| 72 | `m1-284-body-indented-heading.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/m1-284-body-indented-heading.spec.ts`（待补） | 待补 | 正文缩进标题；Tauri 重测 |
| 73 | `m1-285-comment.spec.ts` | 5 | U14 | R3-3 | `tests/e2e/m1-285-comment.spec.ts`（待补） | 待补 | HTML 注释；Tauri 重测 |
| 74 | `m1-286-underline.spec.ts` | 7 | U6 | R3-4 | `tests/e2e/m1-286-underline.spec.ts`（待补） | 待补 | 下划线；Tauri 重测 |
| 75 | `m1-287-supersub.spec.ts` | 7 | U6 | R3-3 | `tests/e2e/m1-287-supersub.spec.ts`（待补） | 待补 | 上下标；Tauri 重测 |
| 76 | `m1-288-paste-plain.spec.ts` | 5 | U5 | R3-2/R3-4 | `tests/e2e/m1-288-paste-plain.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；真剪贴板 `ClipboardItem` + 真键；**待 CI 首跑** |
| 77 | `m1-289-select-format-text.spec.ts` | 5 | U2 | R3-4 | `tests/e2e/m1-289-select-format-text.spec.ts`（待补） | 待补 | 选中格式化文本；Tauri 重测 |
| 78 | `m1-290-cell-edit-tab-switch.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/m1-290-cell-edit-tab-switch.spec.ts`（待补） | 待补 | 格内未提交切标签；Tauri 重测 |
| 79 | `m1-30-list-then-math-block.spec.ts` | 3 | U12 | R3-6 | `tests/e2e/m1-30-list-then-math-block.spec.ts`（待补） | 待补 | 列表后公式块；Tauri 重测 |
| 80 | `m1-306-mac-shell.spec.ts` | 7 | U19 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron mac 外壳（命令栏 DOM 摘除/顶栏菜单/标题行高 44）；Tauri mac 外壳由 R3-1/R3-8 重做（视觉见 m3-visual-diff） |
| 81 | `m1-37-ctrl-multi-select.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-37-ctrl-multi-select.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 82 | `m1-39-three-tab-paste-stress.spec.ts` | 1 | U5 | R3-2 | `tests/e2e/m1-39-three-tab-paste-stress.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；三标签×4 轮 12 次跨标签粘贴；**待 CI 首跑** |
| 83 | `m1-50-wco-inset-hotfix.spec.ts` | 2 | U1 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO `env(titlebar-area-right)` 避让；Tauri 窗口 chrome 不同 → R3-1 重做 |
| 84 | `m1-51-overflow-menu.spec.ts` | 5 | U1 | R3-1 | `tests/e2e/m1-51-overflow-menu.spec.ts`（待补） | 待补 | 命令栏溢出菜单；Tauri 外壳重测 |
| 85 | `m1-54-openlink-host-input.spec.ts` | 1 | U9 | R3-1/R3-5 | `tests/e2e/m1-54-openlink-host-input.spec.ts`（待补） | 待补 | host 输入契约；Tauri 宿主桥重写 |
| 86 | `m1-54-rendered-inline-contextmenu.spec.ts` | 2 | U2 | R3-1 | `tests/e2e/m1-54-rendered-inline-contextmenu.spec.ts`（待补） | 待补 | 渲染态右键；Tauri 重测 |
| 87 | `m1-6-titlebar-shell.spec.ts` | 5 | U1 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO/Mica 降级面（`data-mica`、44px 单源、app-region）；Tauri 无 WCO/Mica 同名机制 → R3-1 重做 |
| 88 | `m1-61-image-ctrl-open.spec.ts` | 2 | U10 | R3-6/R4-2 | `tests/e2e/m1-61-image-ctrl-open.spec.ts`（待补） | 待补 | Ctrl+点击图片；Tauri 重测 |
| 89 | `m1-63-mermaid-export-live-dom.spec.ts` | 2 | U13 | R3-6/R3-7 | `tests/e2e/m1-63-mermaid-export-live-dom.spec.ts`（待补） | 待补 | Mermaid 导出后 DOM；Tauri 重测 |
| 90 | `m1-70-image-export.spec.ts` | 1 | U10 | R3-6/R3-7 | `tests/e2e/m1-70-image-export.spec.ts`（待补） | 待补 | 图片导出；Tauri 重测 |
| 91 | `m1-72-remote-image-proxy.spec.ts` | 2 | U10 | R3-6/R4-2 | `tests/e2e/m1-72-remote-image-proxy.spec.ts`（待补） | 待补 | 远程图代取；Tauri 宿主代理未接 |
| 92 | `m1-73-export-image-spacing.spec.ts` | 1 | U16 | R3-6/R3-7 | `tests/e2e/m1-73-export-image-spacing.spec.ts`（待补） | 待补 | 导出图间距；Tauri 重测 |
| 93 | `m1-82-paste-image.spec.ts` | 4 | U10 | R3-6/R4-2 | `tests/e2e/m1-82-paste-image.spec.ts`（待补） | 待补 | 粘贴图片；Tauri 附件落盘/剪贴板未接 |
| 94 | `m1-83-drag-image.spec.ts` | 5 | U10 | R3-6/R4-2 | `tests/e2e/m1-83-drag-image.spec.ts`（待补） | 待补 | 拖拽图片；Tauri 拖放路径未接 |
| 95 | `m1-84-drop-attachment.spec.ts` | 5 | U10 | R3-6/R4-2 | `tests/e2e/m1-84-drop-attachment.spec.ts`（待补） | 待补 | 拖入附件；Tauri 拖放路径未接 |
| 96 | `m1-86-focus-mode.spec.ts` | 5 | U15 | R3-7 | `tests/e2e/m1-86-focus-mode.spec.ts`（待补） | 待补 | 专注模式；Tauri 重测 |
| 97 | `m1-87-typewriter-mode.spec.ts` | 6 | U15 | R3-7 | `tests/e2e/m1-87-typewriter-mode.spec.ts`（待补） | 待补 | 打字机模式；Tauri 重测 |
| 98 | `m1-9-mark-highlight.spec.ts` | 1 | U6 | R3-3 | `tests/e2e/m1-9-mark-highlight.spec.ts`（待补） | 待补 | 高亮 ==x==；Tauri 重测 |
| 99 | `m1-90-asset-url-docpath.spec.ts` | 4 | U10 | R3-6/R4-2 | `tests/e2e/m1-90-asset-url-docpath.spec.ts`（待补） | 待补 | 资源 URL 文档路径；Tauri md-asset 协议未接 |
| 100 | `m1-91-outline-worker-leg.spec.ts` | 1 | U9 | R3-5 | `tests/e2e/m1-91-outline-worker-leg.spec.ts`（待补） | 待补 | 大纲 worker 腿；Tauri Web Worker 待定 |
| 101 | `m1-92-image-load-fail.spec.ts` | 1 | U10 | R3-6 | `tests/e2e/m1-92-image-load-fail.spec.ts`（待补） | 待补 | 图片加载失败；Tauri 重测 |
| 102 | `m1-94-view-menu.spec.ts` | 8 | U2 | R3-1/R3-7 | `tests/e2e/m1-94-view-menu.spec.ts`（待补） | 待补 | 视图菜单；Tauri 原生/自绘菜单重做 |
| 103 | `m1-95-typewriter-margin.spec.ts` | 8 | U15 | R3-7 | `tests/e2e/m1-95-typewriter-margin.spec.ts`（待补） | 待补 | 打字机留白；Tauri 重测 |
| 104 | `m1-97-code-lang-frame-gate.spec.ts` | 2 | U11 | R3-6 | `tests/e2e/m1-97-code-lang-frame-gate.spec.ts`（待补） | 待补 | 语言徽标帧门；Tauri 重测 |
| 105 | `m1-99-extreme-convergence.spec.ts` | 2 | U5 | R3-2/R3-3 | `tests/e2e/m1-99-extreme-convergence.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；5,000 带 lang 块收敛 + 静置重调；**待 CI 首跑** |
| 106 | `m1-99-viewport-gate.spec.ts` | 4 | U5 | R3-2/R3-3 | `tests/e2e/m1-99-viewport-gate.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；J1 补色/J3 首发归因＋5 块对照（守卫语义）；**待 CI 首跑** |
| 107 | `mermaid.spec.ts` | 2 | U13 | R3-6 | `tests/e2e/mermaid.spec.ts`（待补） | 待补 | Mermaid；Tauri 重测 |
| 108 | `outline.spec.ts` | 6 | U9 | R3-5 | `tests/e2e/outline.spec.ts`（待补） | 待补 |  |
| 109 | `save-as.spec.ts` | 3 | U3 | R3-7/R4-1 | `tests/e2e/save-as.spec.ts`（待补） | 待补 | 另存为；Tauri 文件桥/dialog 重测 |
| 110 | `save-failure.spec.ts` | 3 | U3 | R3-7/R4-1 | `tests/e2e/save-failure.spec.ts`（待补） | 待补 | 保存失败注入；Tauri 文件桥重测 |
| 111 | `settings.spec.ts` | 9 | U15 | R3-7 | `tests/e2e/settings.spec.ts`（待补） | 待补 |  |
| 112 | `smoke.spec.ts` | 3 | U5 | R3-9 / R1-2 | `tests/e2e/smoke.spec.ts` + `tests/e2e/m3-baseline.spec.ts` | 已有 | R1-2 `b71f247`：CI `browser smoke` 1 passed（5.1s，run 50798974202）；旧 3 条 → 新 `smoke.spec.ts` 1 条 + `m3-baseline.spec.ts` 3 条（run 8 已绿） |
| 113 | `table-cell-format-menu.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/table-cell-format-menu.spec.ts`（待补） | 待补 | 格内命令栏格式菜单；Tauri 重测 |
| 114 | `table-cell-inline-format.spec.ts` | 4 | U7 | R3-4 | `tests/e2e/table-cell-inline-format.spec.ts`（待补） | 待补 | 格内行内格式；Tauri 重测 |
| 115 | `table-overflow.spec.ts` | 3 | U7 | R3-4 | `tests/e2e/table-overflow.spec.ts`（待补） | 待补 | 表格溢出；Tauri 重测 |
| 116 | `table-styles.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/table-styles.spec.ts`（待补） | 待补 | 表格样式；Tauri 重测 |
| 117 | `tabs.spec.ts` | 11 | U3 | R3-2/R3-7 | `tests/e2e/tabs.spec.ts`（待补） | 待补 | 多标签；Tauri 重测 |
| 118 | `task-list.spec.ts` | 7 | U6 | R3-3 | `tests/e2e/task-list.spec.ts`（待补） | 待补 |  |
| 119 | `toc.spec.ts` | 4 | U9 | R3-5 | `tests/e2e/toc.spec.ts`（待补） | 待补 |  |
| 120 | `tracer.spec.ts` | 4 | U5 | R3-2/R3-9 | `tests/e2e/tracer.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 121 | `widgets.spec.ts` | 1 | U5 | R3-6/R3-2 | `tests/e2e/widgets.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 122 | `win-invariance.spec.ts` | 3 | U1 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron 四帧逐字节/逐像素基线；Tauri WebView 渲染基线需 R3-1/R3-9 重拍，旧像素值不可直接复用 |

## 3. 不适用清单（旧 Electron 专属；Tauri 重做）

| 旧仓 spec | 旧仓条数（≈） | 不适用理由 | Tauri 新等价归属 |
|---|---:|---|---|
| `m1-6-titlebar-shell.spec.ts` | 4 | 旧 Electron WCO/Mica 降级面（`data-mica`、44px 单源、`-webkit-app-region`）；Tauri 无 WCO/Mica 同名机制 | R3-1（窗口 chrome 重做）；视觉项见 `m3-visual-diff.md` |
| `m1-50-wco-inset-hotfix.spec.ts` | 2 | 旧 Electron WCO `env(titlebar-area-right)` 避让；Tauri 窗口 chrome 不同 | R3-1 |
| `m1-157-appmenu.spec.ts` | 5 | 旧 Electron WCO 拖动行/`-webkit-app-region` 单入口按钮；Tauri 原生/自绘标题栏 | R3-1 |
| `m1-178-ctrl-alt-menubar.spec.ts` | 1 | 旧 Electron 菜单栏显隐机制（Ctrl+Alt）；Tauri 原生菜单 | R3-1 |
| `m1-306-mac-shell.spec.ts` | 7 | 旧 Electron mac 外壳（命令栏 DOM 摘除/顶栏菜单/标题行高 44）；Tauri mac 外壳由 R3-1/R3-8 重做 | R3-1、R3-8；mac 真机留正式版 |
| `win-invariance.spec.ts` | 6 | 旧 Electron 四帧逐字节/逐像素基线；Tauri WebView 渲染基线需重拍，旧像素值不可直接复用 | R3-1、R3-9（Tauri 像素基线重测） |
| **合计** | **25** | — | — |

> 说明：`m1-0-visual-capture.spec.ts`（12 条存证）**不列为不适用**：它是浏览器模式截图存证，但旧存证是 Electron/Chromium 产物级；新仓需按 Tauri/WebView 重拍（R3-9 后段），故 §2 标「待补」。
>
> `m0-acceptance.spec.ts` **不列为不适用**：八场景全部可走浏览器腿（已原样迁入，见 §2 #20）。其中 **Tauri 真机专属面**不在该浏览器 spec 内、也不算本文件的「不适用」：①原生文件夹选择器（浏览器腿注入假 `showDirectoryPicker`，Tauri 侧工作区仍是浏览器实现，无原生选择器）；②原生另存为对话框（`host_files_save_html`；浏览器腿走下载降级）；③「重载后内容仍在」/journal 崩溃恢复（旧 spec 头注已声明浏览器模式验不了，只断「停顿后交给 FileService 写盘 + 状态栏『已自动保存』」）；④自动保存对真盘的写回（浏览器腿降级成下载）。以上归 **R3-10 真机验收**（`tests/manual/`）与 **R4-1** 记账，**不代填绿**。

## 4. 运行口径与收集数

- **Pod 实测（2026-12-22）**：`pnpm exec playwright --version` → `Version 1.65.0`（EXIT=0）；`--list` → `Total: 59 tests in 17 files`（EXIT=0）；单 spec 实跑 `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts tests/e2e/m1-288-paste-plain.spec.ts` → **EXIT=1，5 failed**：`Error: browserType.launch: Executable doesn't exist at .../.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`（浏览器未安装；`node_modules/.cache/ms-playwright` 只有 `.links`；`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk）→ **Pod 起不了 Chromium，不伪造绿；跑批走 CI ubuntu `browser-smoke`**。未跑全量 59 条（无浏览器，跑也只会全红）。
- **CI（ubuntu-latest）**：`.github/workflows/ci.yml` 的 `browser-smoke` job（超时 15 分钟）：`pnpm install --frozen-lockfile` → `pnpm exec playwright install --with-deps chromium` → `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts`。单 worker、`fullyParallel: false`；不并发全量。**已绿读数**：run 50798974202 `browser smoke` 1 passed / 5.1s（R1-2 smoke）；run 8（51006618662，head `2bbf481`）**25 passed / 40.1s**（10 文件：smoke 1 + `m3-baseline` 3 + U5 第一批 21）。**U5 第三批 34 条待 CI 首跑**（`browser-smoke` 会直接收 59 条）。
- **扩档**：`playwright.smoke.config.ts` 的 `testMatch` 现收 `smoke` + `m3-baseline` + U5 第一批 8 spec + U5 剩余 7 spec（**17 文件 59 条**）；**未改 `ci.yml`**，现有 `browser-smoke` job 会直接收这 59 条（无需新 job）；后续按域新增 spec 继续用 `testMatch` 扩档/分档，避免一次收集 122 条把 Pod/CI 打爆；全量另立 config/job（需报 Lead，`ci.yml` 归 Lead/Rust Host）。
- **CI 15 分钟余量（第三批风险）**：第三批含重腿——`m1-103-build-scope` 13 条（旧仓 12 条实测 ~2.0m；单条超时 180s–900s）、`m1-99-extreme` 2 条（旧仓单条 32.5s）、`m1-103-load-frame-readout` 1200/5000 块（240s 上限）。按旧仓读数估算第三批 ~3–4 分钟、全量 59 条 ~4–6 分钟，理论在 15 分钟内；**未实跑验证**。若 CI 撞线：把重腿拆到独立 config/job 并报 Lead 改 `ci.yml`（QA 不直接改 CI job），不要靠放宽断言/超时凑绿。
- **旧仓过滤式跑批教训**：`pnpm e2e -- tests/e2e/<spec>` 的 `--` 会让 Playwright 不认路径过滤而收全量（旧 README 2026-11-21 实证）；新仓命令用 `pnpm exec playwright test -c <config> <spec>`（不带 `--`）。
- **`--list` 口径**：旧仓 514/122（#W771）为登记数；本仓当前 **59 tests / 17 files**（`--list` 机读 EXIT=0，2026-12-22）；CI 首跑后回填绿读数。
- **测试桥**：U5 旧 spec 依赖 `./bridge`（`?e2e=1` + `window.__mdstudioTest`）；`bridge.ts`（1,199 行）+ `bridge-viewport.ts` 已从旧仓原样迁入（`cmp` 一致）；新仓 `apps/desktop/src/testing/test-bridge.ts` 与旧仓**逐字节一致**（`diff -q` 0），所以桥面契约可用。第三批 `m1-99-*`/`m1-103-*` 用到 `getBuildPhaseStats`/`getDecorationBuildStats`/`getViewport`/`openDocument`，新仓 `test-bridge.ts` 均已挂载（`?e2e=1` 构造即 enable）。依赖 Electron `window.host`/WCO/像素的旧用例不在此批。

## 5. 待验证 / 阻塞（不代填）

| # | 项 | 状态 | 归属 / 下一步 |
|---|---|---|---|
| 1 | 本仓 U5 第三批 34 条（`m1-288` 5、`m1-39` 1、`m1-99-extreme` 2、`m1-99-viewport` 4、`m1-103-build-scope` 13、`m1-103-load-frame-readout` 1、`m0-acceptance` 8） | **未验证**：Pod 无 Chromium（单 spec 实跑 EXIT=1，5 failed：`browserType.launch: Executable doesn't exist ...`；系统缺 glib/nss/gbm/atk），待 CI `browser-smoke` 首跑（run 8 的 25 条已绿，第三批新增 34 条未跑） | Lead/Rust Host 推 + dispatch；回填 passed/失败原因 + 重腿耗时 |
| 2 | 本仓 100 个待补 spec（U5 已收口：16 个旧 spec 已有等价） | **待补**：其余域按 R3-2..R3-8 落地后分批迁移/重写 | R3-2..R3-8、R3-9；不一次全量倾泻 |
| 3 | 旧仓 514 vs 字面 497 | 差 17 条（循环/参数化） | CI/旧仓 `--list` 复核；本 Pod 未跑旧仓 `--list`（旧仓无 `node_modules`，`@playwright/test` 不可解析） |
| 4 | 旧仓 6 个不适用文件（25 条） | **不适用**（Electron WCO/Mica/菜单栏/像素基线） | R3-1/R3-8/R3-9 重做；不把旧断言硬搬 |
| 5 | R3-1/R3-7/R3-8/R3-9 在途（R3-2..R3-6/R3-11/R3-12 done） | 本仓 UI 等价覆盖在 R3-1/R3-7/R3-8 落地后才有可核读数 | 按 M3-scope §6 分波 |
| 6 | 视觉存证（`m1-0-visual-capture` 11 面 × 明暗） | **待补**（R3-9 后段；Pod 无 Chromium） | 按 Tauri/WebView 重拍；见 `m3-visual-diff.md` |
| 7 | 旧仓 `m0-acceptance` 八场景 | **已有等价（浏览器腿）**，8 条原样迁入、**待 CI 首跑**；**Tauri 真机专属面未覆盖**：原生文件夹选择器、原生另存为对话框（`host_files_save_html`）、重载后内容仍在/journal 恢复、自动保存真盘写回 | 浏览器腿＝CI `browser-smoke`；真机面＝R3-10 真机验收 + R4-1 记账（见 §3 末说明） |
| 8 | 第三批重腿与 CI 15 分钟余量 | **未验证**：按旧仓读数估算全量 59 条约 4–6 分钟（`m1-103-build-scope` ~2.0m 为主），理论有余量；需 CI 实跑确认 | 撞线则拆独立 config/job 并报 Lead 改 `ci.yml`（QA 不改 CI） |

## 6. 来源与证据索引

- 旧仓清单：`HEHY/src/tests/e2e/`（122 `.spec.ts`，28,928 行）；`HEHY/src/tests/e2e/README.md` #W771（514/122）、#W773（514 passed）。
- 本仓现状：`tests/e2e/smoke.spec.ts`、`tests/e2e/m3-baseline.spec.ts`、U5 第一批 8 spec（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`）、U5 剩余 7 spec（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`）、`tests/e2e/bridge.ts`＋`bridge-viewport.ts`（旧仓原样）、`tests/e2e/playwright.smoke.config.ts`、`tests/e2e/README.md`。
- 运行读数：`docs/status/m1-probes.md` §1（run 50798974202 `browser smoke` 1 passed / 5.1s）；`docs/tickets/R1-2-*.md`（已 done）。
- 视觉：`docs/parity/m3-visual-diff.md`；旧 `docs/tickets/m1-0-ued-baseline.md`、`docs/design/ued.md` §7。
- 票：`docs/tickets/R3-9-*.md`、`docs/spec/M3-scope.md`、`docs/tickets/R3-1-*.md`、`docs/tickets/R3-12-*.md`。
