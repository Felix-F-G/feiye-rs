# M3 122 e2e 等价映射（R3-9 第一/二/三/四/五/六/七/八/九/十/十一/十二波）

| 项 | 值 |
|---|---|
| 版本 | v1.13（2026-12-22，QA；R3-9 第一..十一波 + 第十二批 U2/U3/U10/U14/U15/U17 快腿 12 文件 68 条 + 3 个 m1-143 heavy 4 条；**CI 阻塞中，未验证累积**） |
| 基线 | 旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（1.12.2）；`HEHY/src/tests/e2e/` **122 个 `.spec.ts`**（实测 `ls`=122、行数 28,928） |
| 旧仓登记 | `HEHY/src/tests/e2e/README.md`「当前登记清单」#W771（2026-12-09）：**514 tests / 122 files**；全量绿 #W773：514 passed / 0 failed / 0 skipped（8.7m） |
| 本仓现状 | `tests/e2e/smoke.spec.ts`（R1-2，`b71f247`；CI `browser-smoke` 1 passed / 5.1s，run 50798974202）；`tests/e2e/m3-baseline.spec.ts`（R3-9 第一波，3 条）；**U5 第一批 8 个旧 spec 等价**（R3-9 第二波，`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，21 条，run 8 已绿）；**U5 剩余 7 个旧 spec 等价**（R3-9 第三波，`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`，34 条，**run 9 首跑 33 绿 / 1 红；run 10 已全绿**）；**U6/U7/U8/U9/U18 第四批 6 个旧 spec 等价**（R3-9 第四批，`all-syntax`/`block-markers`/`table-overflow`/`m1-272-find-entry`/`outline`/`m1-233-quick-open`，30 条，**待 CI 首跑**）；**U8/U9/U18 第五批 4 个旧 spec 等价**（R3-9 第五批，`find`/`global-search`/`toc`/`m0-33-toc-in-containers`，39 条，**待 CI 首跑**）；**第六批 8 个旧 spec 等价**（R3-9 第六批，`m1-208-in-page-anchor`/`m1-11-indented-code-search`/`m1-234-cross-doc-anchor`/`table-styles`/`footnotes`/`task-list`/`m0-29-link-label-url`/`m0-40-blank-line-rhythm`，35 条，**run 11 首跑已绿**）；**第七批 10 个旧 spec 等价**（R3-9 第七批，`m0-30-widget-projection-refs`/`m0-31-footnote-masking`/`m1-9-mark-highlight`/`m1-17-list-loose`/`m1-128-marker-click`/`m1-136-task-item-inline`/`m1-277-block-body`/`m1-284-body-indented-heading`/`m1-10-table-blank-line`/`m1-161-table-br-reconcile`，34 条，**待 CI 首跑（run 12）**）；**第八批 7 个旧 spec 等价**（R3-9 第八批，`m1-151-seed-passthrough`/`m1-286-underline`/`m1-287-supersub`/`m1-259-table-inline-edit`/`m1-283-table-cell-shift-enter`/`m1-290-cell-edit-tab-switch`/`m1-91-outline-worker-leg`，35 条，**待 CI 首跑（run 13）**）；**第九批：R3-14/15 新写 `r3-14-15-table-cell-flush`（4 条；非旧 spec 迁移）＋ 8 个旧 spec 等价**（`m1-239-image-resize-persist` 3、`table-cell-format-menu` 1、`table-cell-inline-format` 4、`m0-35-active-table-visual` 1、`m1-264-fenced-menu` 3、`m1-281-code-block-key` 3、`m1-237-code-copy` 3、`m1-97-code-lang-frame-gate` 2，20 条，**run 12 已绿**）；**第十批 U2/U9/U10/U12/U13 快腿 10 个旧 spec 等价**（`m1-28-math-error-no-html` 2、`m1-30-list-then-math-block` 3、`m1-147-mermaid-skeleton-height` 1、`m1-63-mermaid-export-live-dom` 2、`mermaid` 2、`m1-146-image-placeholder` 5、`m1-162-image-first-render-jump` 2、`m1-92-image-load-fail` 1、`m1-61-image-ctrl-open` 2、`m1-236-source-mode` 3，23 条，**待 CI 首跑（run 14；CI 阻塞中，见 `docs/status/m3-ci-blocker.md`）**）；**第十一批 U2/U14/U15 快腿 8 个旧 spec 等价**（`m1-231-settings-font-size` 5、`m1-94-view-menu` 8、`m1-289-select-format-text` 5、`m1-275-format-highlight` 3、`m1-276-format-clear` 4、`m1-279-typora-keys` 2、`m0-27-html-merge-code` 4、`m0-37-html-fence-code` 4，35 条，**待 CI 首跑（run 15；CI 阻塞未执行）**）；**第十二批快腿 12 个旧 spec 等价**（`m1-285-comment` 5、`html-blocks` 10、`m1-86-focus-mode` 5、`m1-87-typewriter-mode` 6、`m1-152-close-confirm` 8、`m1-168-tab-close` 7、`images` 3、`m1-90-asset-url-docpath` 4、`m1-271-format-menu` 5（**仅 import 路径适配，非原样 cmp**）、`m1-125-theme-widgets` 6、`m1-202-settings-panel-fit` 2、`m1-125-theme-tab-restore` 1，62 条；＋ 3 个 `m1-143-*` 大文档腿 4 条进 **heavy**，**待 CI 首跑（run 16）**）；`tests/e2e/bridge.ts`＋`bridge-viewport.ts`＋`cell-editor.ts`＋`theme-audit.ts`（旧 QA 测试桥/小工具封装，原样迁入）；**两个 config**：`tests/e2e/playwright.smoke.config.ts`（快腿 **88 文件 360 条**）＋ `tests/e2e/playwright.heavy.config.ts`（重腿 **6 文件 20 条**），合计 **94 文件 380 条**；CI job `browser-smoke`（360 条）＋ `browser-smoke-heavy`（20 条） |
| 口径 | 旧 122 spec 逐文件 → 本仓 `tests/e2e/**` 等价；状态三值：**已有 / 待补 / 不适用**；「已有」＝本仓已有等价 spec（已迁入/已写；**CI 绿读数在备注列，未绿标「待 CI 首跑」**）；「待补」＝计划迁移/重写；「不适用」＝旧 Electron 专属断言，Tauri 由 R3-1/R3-8/R3-9 重做（不复用旧断言） |
| 配套 | `docs/parity/m3-visual-diff.md`（视觉差异清单）、`tests/e2e/README.md`（运行方式）、`docs/spec/M3-scope.md` |

> 旧仓 e2e 逐文件条数为**字面 `test(`/`it(` 计数（≈）**（合计 497）；登记总数是 README 的 514/122（#W771）。本 Pod 未跑旧仓 `--list`（旧仓无 `node_modules`，`@playwright/test` 不可解析）；以 CI/真机读数为准，不编造。

## 0. 结论（先看这里）

1. **旧仓 122 个 spec 已逐文件数清**：122 文件、28,928 行；登记 514 tests（#W771；字面 `test()/it()` 497）。
2. **本仓当前等价覆盖**：**已有 92 个旧 spec 等价**（`smoke` 1 + U5 第一批 8 + U5 剩余 7 + 第四批 6 + 第五批 4 + 第六批 8 + 第七批 10 + 第八批 7 + 第九批旧 spec 8 + 第十批 10 + 第十一批 8 + 第十二批 15〔12 快腿 + 3 个 m1-143 heavy〕；对应本仓 93 文件 378 条：92 个旧 spec 等价文件 375 条 + `m3-baseline` 3 条 ＋ R3-14/15 新写 4 条＝总 94 文件 380 条）＋ **待补 24 文件** ＋ **不适用 6 文件**（旧 Electron WCO/Mica/菜单栏/像素基线专属，25 条字面用例；Tauri 由 R3-1/R3-8/R3-9 重做）。**run 9（51016122336，head `095f9f1`）首跑 58 passed / 1 failed / 3.3m**；唯一红 `m1-99-extreme-convergence` 装载腿是采样窗竞态（见 §4.1），不是产品回归；**run 10（51022181479，head `f915069`，含采样窗订正 `df110e4` + 重腿 job `75b04c0`）：browser-smoke 43 passed（1.0m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 59 条全绿**，run 9 红已转绿（§4.1）。**run 11（51030188802，head `6c0f038`）browser-smoke 147 passed（2.9m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 163 条全绿**（第四/五/六批 104 条首跑全绿、0 skipped；`table-styles` 条件门绿）；**第七批 34 条待 CI 首跑（run 12）**；**第八批 35 条待 CI 首跑（run 13）**；**第九批 24 条（R3-14/15 新写 4 + 旧 spec 20）待 CI 首跑**。
3. **不把 122 全量一次倾泻进 Pod**：第一波落「冒烟 + 基线小批 + 映射/视觉文档」；第二波先做 **U5 的 8 个 browser 腿 spec**（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`，原样迁入 + 旧 `bridge.ts` 测试桥封装）；第三波做 **U5 剩余 7 个**（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`，原样迁入；U5 至此全部收口）；**run 9 首跑后按耗时/抖动把重腿拆到 `playwright.heavy.config.ts` + 建议 job `browser-smoke-heavy`**（§4.2；快腿 43 条留 `browser-smoke`）；**第四批做 U6/U7/U8/U9/U18 快腿 6 个旧 spec**（`all-syntax`/`block-markers`/`table-overflow`/`m1-272-find-entry`/`outline`/`m1-233-quick-open`，原样迁入，30 条；§4.3）；**第五批做 U8/U9/U18 快腿 4 个旧 spec**（`find`/`global-search`/`toc`/`m0-33-toc-in-containers`，原样迁入，39 条；§4.4）；**第六批做 U6/U7/U8/U9 快腿 8 个旧 spec + `tests/manual/fixtures-0.30.0/` 4 件 fixture**（`m1-208-in-page-anchor`/`m1-11-indented-code-search`/`m1-234-cross-doc-anchor`/`table-styles`/`footnotes`/`task-list`/`m0-29-link-label-url`/`m0-40-blank-line-rhythm`，原样迁入，35 条；§4.5）；**第七批做 U6/U7 快腿 10 个旧 spec**（`m0-30`/`m0-31`/`m1-9`/`m1-17`/`m1-128`/`m1-136`/`m1-277`/`m1-284`/`m1-10`/`m1-161`，原样迁入，34 条；§4.6）；**第八批做 U6/U7/U9 快腿 7 个旧 spec + `tests/manual/0.21.0-checklist.md` 夹具**（`m1-151`/`m1-286`/`m1-287`/`m1-259`/`m1-283`/`m1-290`/`m1-91`，原样迁入，35 条；§4.7）；**第九批做 R3-14/15 新写 `r3-14-15-table-cell-flush` 4 条 + U7/U10/U11 快腿 8 个旧 spec 20 条**（`m1-239`/`table-cell-format-menu`/`table-cell-inline-format`/`m0-35`/`m1-264`/`m1-281`/`m1-237`/`m1-97`，原样迁入；§4.8）；**第十批做 U2/U9/U10/U12/U13 快腿 10 个旧 spec 23 条**（`m1-28`/`m1-30`/`m1-147`/`m1-63`/`mermaid`/`m1-146`/`m1-162`/`m1-92`/`m1-61`/`m1-236`，原样迁入；§4.9）；**第十一批做 U2/U14/U15 快腿 8 个旧 spec 35 条**（`m1-231`/`m1-94`/`m1-289`/`m1-275`/`m1-276`/`m1-279-typora-keys`/`m0-27`/`m0-37`，原样迁入；§4.10）；**第十二批做 15 个旧 spec**（12 快腿 62 条原样迁入 + `m1-271` 仅 import 路径适配；3 个 `m1-143-*` 4 条进 heavy；§4.11）；其余域按 R3-2..R3-8 落地后分批；Pod 单 worker、CI 跑。
4. **旧 Electron 专属 6 文件不复用旧断言**（见 §3）；Tauri 的新等价（窗口/菜单/标题栏/mac 外壳/像素基线）归 R3-1/R3-8/R3-9，并在 `m3-visual-diff.md` 逐项登记。
5. **`m1-103-*` 两个 spec 不依赖预览/构建产物/Electron**：只用 `./bridge` 的 `getDecorationBuildStats`/`resetDecorationBuildStats`/`getBuildPhaseStats`/`resetBuildPhaseStats`/`getViewport`/`openDocument`（新仓 `test-bridge.ts` 已挂，`?e2e=1` 构造即 enable），故原样迁入、不标不适用。`m1-103-load-frame-readout` 是只读数不判门的装置（`QA-READOUT`）。
6. **`m0-acceptance` 八场景全部走浏览器腿**（工作区注入假 `showDirectoryPicker`、自动保存/导出走浏览器下载降级、主题用 `theme-light`/`theme-dark` 按钮）；**没有需要标「不适用」的场景**；Tauri 真机专属面（原生文件夹选择器、原生另存为对话框、重载后内容仍在/journal 恢复）不在该浏览器 spec 内，归 R3-10 真机验收 / R4-1 记账（见 §5）。
7. **`m1-99-extreme-convergence` ④ run 9 红＝采样窗竞态（设备侧），不是新仓产品回归**：`syntaxReady` 帧是语言包动态 import 完成后的微任务派发，旧仓同档 `loadMs` 699–735ms 时立即快照读到 1 帧；新仓 run 9 同文件 ⑤ `loadMs` 266ms（快约 2.6×、`loadavg` 3.06）时立即快照读到 0 帧，而 `highlightInitiated` 证装载期已发起高亮、`m1-99-viewport-gate` J1 两条绿证语言加载后染色到位。订正只动采样窗（load 返回后有界等首帧 ≤10s＋500ms 沉淀）；**判据 1/2/3 一条未放宽**（详见 §4.1）。

## 1. 计数与状态

| 项 | 数 | 说明 |
|---|---:|---|
| 旧仓 e2e 文件 | **122** | `ls HEHY/src/tests/e2e/*.spec.ts`（2026-12-22 实测） |
| 旧仓 e2e 行数 | 28,928 | `cat *.spec.ts \| wc -l` |
| 旧仓登记 tests | **514** | `HEHY/src/tests/e2e/README.md` #W771（2026-12-09） |
| 旧仓字面 `test()/it()` | 497 | 循环/参数化不计；与登记 514 的差 17 条待 `--list` 复核 |
| 本仓已有（旧 spec 等价） | **92 文件**（旧 spec 口径） | `smoke` 1 + U5 第一批 8 + U5 剩余 7 + 第四批 6 + 第五批 4 + 第六批 8 + 第七批 10 + 第八批 7 + 第九批旧 spec 8 + 第十批 10 + 第十一批 8 + 第十二批 15；对应本仓 92 个旧 spec 等价文件 375 条（+ `m3-baseline` 3 条＝93 文件 378 条；+ R3-14/15 新写 4 条＝94 文件 380 条） |
| 本仓第一波小批 | **1 文件 / 3 tests** | `tests/e2e/m3-baseline.spec.ts`（R3-9；run 8 已绿） |
| 本仓 U5 第二波批次 | **8 文件 / 21 tests** | `tests/e2e/{tracer,widgets,m1-15-viewport-scroll,m1-229-editor-measure,m1-23-hit-region-offset,m1-23-spacing-border-box,m1-254-editor-refocus,m1-37-ctrl-multi-select}.spec.ts`（原样迁入，`cmp` 一致；run 8 已绿） |
| 本仓 U5 第三波批次 | **7 文件 / 34 tests** | `tests/e2e/{m1-288-paste-plain,m1-39-three-tab-paste-stress,m1-99-extreme-convergence,m1-99-viewport-gate,m1-103-build-scope,m1-103-load-frame-readout,m0-acceptance}.spec.ts`（原样迁入，`cmp` 一致；**run 9 首跑 33 绿 / 1 红**；红腿采样窗订正后 **run 10 全绿**） |
| 本仓 U6/U7/U8/U9/U18 第四批 | **6 文件 / 30 tests** | `tests/e2e/{all-syntax,block-markers,table-overflow,m1-272-find-entry,outline,m1-233-quick-open}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.3） |
| 本仓 U8/U9/U18 第五批 | **4 文件 / 39 tests** | `tests/e2e/{find,global-search,toc,m0-33-toc-in-containers}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.4） |
| 本仓 U6/U7/U8/U9 第六批 | **8 文件 / 35 tests** | `tests/e2e/{m1-208-in-page-anchor,m1-11-indented-code-search,m1-234-cross-doc-anchor,table-styles,footnotes,task-list,m0-29-link-label-url,m0-40-blank-line-rhythm}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.5）；fixture `tests/manual/fixtures-0.30.0/` 4 件原样迁入 |
| 本仓 U6/U7 第七批 | **10 文件 / 34 tests** | `tests/e2e/{m0-30-widget-projection-refs,m0-31-footnote-masking,m1-9-mark-highlight,m1-17-list-loose,m1-128-marker-click,m1-136-task-item-inline,m1-277-block-body,m1-284-body-indented-heading,m1-10-table-blank-line,m1-161-table-br-reconcile}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.6） |
| 本仓 U6/U7/U9 第八批 | **7 文件 / 35 tests** | `tests/e2e/{m1-151-seed-passthrough,m1-286-underline,m1-287-supersub,m1-259-table-inline-edit,m1-283-table-cell-shift-enter,m1-290-cell-edit-tab-switch,m1-91-outline-worker-leg}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.7）；`tests/manual/0.21.0-checklist.md` 夹具原样迁入（`cmp` 一致；e2e 夹具、非验收清单） |
| 本仓 R3-14/15 新写 | **1 文件 / 4 tests** | `tests/e2e/r3-14-15-table-cell-flush.spec.ts`（R3-9 第九批；**非旧 122 spec 迁移**；Lead 2026-12-22 裁定新写；**待 CI 首跑**；§4.8）＋ `tests/e2e/cell-editor.ts`（旧仓原样迁入的格内小工具） |
| 本仓 U7/U10/U11 第九批 | **8 文件 / 20 tests** | `tests/e2e/{m1-239-image-resize-persist,table-cell-format-menu,table-cell-inline-format,m0-35-active-table-visual,m1-264-fenced-menu,m1-281-code-block-key,m1-237-code-copy,m1-97-code-lang-frame-gate}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.8） |
| 本仓 U2/U9/U10/U12/U13 第十批 | **10 文件 / 23 tests** | `tests/e2e/{m1-28-math-error-no-html,m1-30-list-then-math-block,m1-147-mermaid-skeleton-height,m1-63-mermaid-export-live-dom,mermaid,m1-146-image-placeholder,m1-162-image-first-render-jump,m1-92-image-load-fail,m1-61-image-ctrl-open,m1-236-source-mode}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.9）＋ `tests/e2e/theme-audit.ts`（旧仓原样迁入的 `m1-147` 依赖小工具） |
| 本仓 U2/U14/U15 第十一批 | **8 文件 / 35 tests** | `tests/e2e/{m1-231-settings-font-size,m1-94-view-menu,m1-289-select-format-text,m1-275-format-highlight,m1-276-format-clear,m1-279-typora-keys,m0-27-html-merge-code,m0-37-html-fence-code}.spec.ts`（原样迁入，`cmp` 一致；**待 CI 首跑**；§4.10） |
| 本仓 第十二批 | **15 文件 / 66 tests** | 快腿 12 文件 62 条：`tests/e2e/{m1-285-comment,html-blocks,m1-86-focus-mode,m1-87-typewriter-mode,m1-152-close-confirm,m1-168-tab-close,images,m1-90-asset-url-docpath,m1-271-format-menu,m1-125-theme-widgets,m1-202-settings-panel-fit,m1-125-theme-tab-restore}.spec.ts`（原样迁入 `cmp` 一致，`m1-271` 仅 import 路径适配；**待 CI 首跑**；§4.11）；heavy 3 文件 4 条：`tests/e2e/{m1-143-delta-invariance,m1-143-reload-scroll-top,m1-143-tab-switch-large-doc}.spec.ts`（原样迁入；**待 CI 首跑**） |
| 待补 | **24 文件** | 除已有 92 个与不适用 6 个之外的旧 spec；见 §2 |
| 不适用 | **6 文件 / 25 条字面用例** | 旧 Electron WCO/Mica/菜单栏/像素基线；见 §3 |
| 本仓收集面（已机读） | **380 tests / 94 files**（smoke 360/88 + heavy 20/6） | `--list`：第三批时 `59/17`；第四批后 `smoke 73/20`；第五批后 `smoke 112/24`；第六批后 `smoke 147/32`；第七批后 `smoke 181/42`；第八批后 `smoke 216/49`；第九批后 `smoke 240/58`；第十批后 `smoke 263/68`；第十一批后 `smoke 298/76`、heavy 16/3；第十二批后 `playwright.smoke.config.ts` → `Total: 360 tests in 88 files`、`playwright.heavy.config.ts` → `Total: 20 tests in 6 files`，均 EXIT=0（2026-12-22，Pod；不启 webServer/浏览器） |

## 2. 122 文件逐条映射

**列说明**：
- **旧仓 spec**：`HEHY/src/tests/e2e/<name>.spec.ts`；**旧仓条数（≈）**＝字面 `test(`/`it(` 计数，非登记数；**U**＝功能/迁移单元（与 `docs/parity/m0-acceptance-matrix.md` 同口径）；**归属 R 票**＝M3 票池（U→R：U1/U2→R3-1、U5→R3-2、U6→R3-3、U7/U8→R3-4、U9/U18→R3-5、U10–U14→R3-6、U15/U16→R3-7、U17→R3-7/R4-1、U3→R3-7/R4-1、U4→R4-1、U19→R3-1/R3-8）。
- **本仓等价**：`tests/e2e/<name>.spec.ts` 是**计划落点**（可按域归并，以实际落地文件为准）；`smoke` 为已有；`不适用` 见 §3。**U5 第一批 8 个与剩余 7 个、第四批 6 个、第五批 4 个、第六批 8 个、第七批 10 个、第八批 7 个、第九批 8 个、第十批 10 个、第十一批 8 个、第十二批 15 个均已原样迁入**（`cmp` 一致；**例外：`m1-271-format-menu` 仅 import 路径适配**（旧 `renderer/src/services/command-groups` → 新 `apps/desktop/src/shared/editor-command-menu`），其余逻辑/断言未改、非原样 `cmp`；依赖旧 `bridge.ts` 测试桥封装；`?e2e=1` + `window.__mdstudioTest`，桥本体 `test-bridge.ts` 与旧仓逐字节一致；`cell-editor.ts`、`theme-audit.ts` 为旧仓共用小工具原样迁入）。
- **状态**：`已有` / `待补` / `不适用`。**「已有」不等于「122 全量已过」**；本仓 CI 已绿：run 8 `browser-smoke` 25 passed / 40.1s（10 文件：smoke 1 + `m3-baseline` 3 + U5 第一批 21）；**run 9 `browser-smoke` 58 passed / 1 failed / 3.3m（59 条）**；**run 10（51022181479，head `f915069`）browser-smoke 43 passed（1.0m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 59 条全绿**；**run 11（51030188802，head `6c0f038`）browser-smoke 147 passed（2.9m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 163 条全绿（第四/五/六批 104 条首跑全绿、0 skipped；`table-styles` 条件门绿）**；**run 12（51043398803，head `0d13352`）：browser-smoke 238 passed / 2 failed（5.5m）＋ heavy 16 passed**——两红均在 `r3-14-15-table-cell-flush`（装置/期望问题，非产品回归；见 §4.8「run 12 首跑与装置订正」），已订正、待 run 13 复跑 256 条；**第十批 23 条待 CI 首跑（run 14）**；**第十一批 35 条待 CI 首跑（run 15）**；**第十二批 66 条（快腿 62 + heavy 4；详见 §4.11）待 CI 首跑（run 16）**；**CI 阻塞**：run 13/14/15 全部 job 秒败（`runner_id 0`、无 steps；疑 GitHub Actions 账单/额度，见 `docs/status/m3-ci-blocker.md`），run 13/14/15 未执行、run 16 待 CI 恢复；**未验证累积（第七批起 69+ 条未跑/待复跑）**，红不写成绿、未跑不写成绿。
- 旧 Electron 专属 6 文件在 §3 单列理由；其余 24 文件按旧用例迁移/重写（Tauri 浏览器腿），不把旧 Electron 内部实现当判据。

| # | 旧仓 spec | 旧仓条数（≈） | U | 归属 R 票 | 本仓等价（tests/e2e/） | 状态 | 备注 |
|---:|---|---:|---|---|---|---|---|
| 1 | `about-release-render.spec.ts` | 3 | U15 | R3-7 | `tests/e2e/about-release-render.spec.ts`（待补） | 待补 | 关于页 release notes 渲染；Tauri 重测 |
| 2 | `all-syntax.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/all-syntax.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；**4 条冒烟**（非 43 条 per-entry；43 是 fixture 矩阵，逐条状态在 `syntax-coverage.md`）；无 fixme/skip；**待 CI 首跑** |
| 3 | `block-markers.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/block-markers.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；E2E-S02/S03/S04/S06 逐条面（分隔线/围栏/列表/引用/Setext/硬换行）；**待 CI 首跑** |
| 4 | `context-menu.spec.ts` | 5 | U2 | R3-1 | `tests/e2e/context-menu.spec.ts`（待补） | 待补 |  |
| 5 | `find.spec.ts` | 19 | U8 | R3-4 | `tests/e2e/find.spec.ts`（已迁入） | 已有 | R3-9 第五批：原样复制（`cmp` 一致）；M1-3 查找/替换面板 v1/v1.1 契约 19 条（键盘路径/计数/开关/块内可达/替换组/焦点钉）；**待 CI 首跑** |
| 6 | `footnotes.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/footnotes.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；脚注编号排序/定义收集/文末脚注区 3 条；**待 CI 首跑** |
| 7 | `frontmatter-warning.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/frontmatter-warning.spec.ts`（待补） | 待补 | front matter 告警；Tauri 重测 |
| 8 | `global-search.spec.ts` | 13 | U18 | R3-5 | `tests/e2e/global-search.spec.ts`（已迁入） | 已有 | R3-9 第五批：原样复制（`cmp` 一致）；**`--list` 实收 13 条**（循环 light/dark 参数化 2 条；旧表条数≈12 为字面计数）；**浏览器/worker 腿回归**；Tauri 搜索后端延后 R4-2；**待 CI 首跑** |
| 9 | `html-blocks.spec.ts` | 10 | U14 | R3-6 | `tests/e2e/html-blocks.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；HTML 块渲染/沙箱/主题 10 条（fixture `html-blocks.md` 新仓已有且逐字节一致）；**待 CI 首跑** |
| 10 | `i7-file-tree-crud.spec.ts` | 3 | U4 | R4-1 | `tests/e2e/i7-file-tree-crud.spec.ts`（待补） | 待补 | 文件树 CRUD；U4 归 R4-1（M4），M3 只保留源/映射 |
| 11 | `images.spec.ts` | 3 | U10 | R3-6/R4-2 | `tests/e2e/images.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；图片 widget/占位/`data-md-src` 3 条；**待 CI 首跑** |
| 12 | `m0-27-html-merge-code.spec.ts` | 4 | U14 | R3-6 | `tests/e2e/m0-27-html-merge-code.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；块级 HTML 内同名标签代码（行内/围栏）不误当真实开标签合并 4 条（fixture 写死进用例）；**待 CI 首跑** |
| 13 | `m0-29-link-label-url.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m0-29-link-label-url.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；链接标签内裸 URL 不 hide（3 条）；**待 CI 首跑** |
| 14 | `m0-30-widget-projection-refs.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m0-30-widget-projection-refs.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；表格 widget cell 内引用式链接投影 3 条；**待 CI 首跑** |
| 15 | `m0-31-footnote-masking.spec.ts` | 1 | U6 | R3-3 | `tests/e2e/m0-31-footnote-masking.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；注释/缩进代码/HTML 块里的 `[^x]` 不占号 1 条；**待 CI 首跑** |
| 16 | `m0-33-toc-in-containers.spec.ts` | 3 | U9 | R3-5 | `tests/e2e/m0-33-toc-in-containers.spec.ts`（已迁入） | 已有 | R3-9 第五批：原样复制（`cmp` 一致）；容器内 `[TOC]` 不渲染 nav（引用/列表/混合 3 条）；**待 CI 首跑** |
| 17 | `m0-35-active-table-visual.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/m0-35-active-table-visual.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；活动表格 cell 形态类 computed 样式（strong/code/strike）+ 截图存 `/tmp`；**待 CI 首跑** |
| 18 | `m0-37-html-fence-code.spec.ts` | 4 | U14 | R3-6 | `tests/e2e/m0-37-html-fence-code.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；块级 HTML widget 内围栏代码按 Typora 行为呈现（`<pre><code>`、未闭合吞到块尾、亮/暗主题 computed style）4 条；**待 CI 首跑** |
| 19 | `m0-40-blank-line-rhythm.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/m0-40-blank-line-rhythm.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；空行 12px/正文 27.2px/H1-H2/点击与方向键/撤销往返/代码块内空行 6 条；**待 CI 首跑** |
| 20 | `m0-acceptance.spec.ts` | 8 | U5 | R3-9/R3-2 | `tests/e2e/m0-acceptance.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；八场景全走浏览器腿（工作区/自动保存/导出均为浏览器降级）；**run 9 已绿 8/8（10.7s）**；Tauri 真机专属面见 §5 |
| 21 | `m1-0-visual-capture.spec.ts` | 11 | U15 | R3-9 | `tests/e2e/m1-0-visual-capture.spec.ts`（待补） | 待补 | 旧 11 面×明暗存证；新仓需按 Tauri/WebView 重拍（R3-9 后段）；Pod 无 Chromium |
| 22 | `m1-10-table-blank-line.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/m1-10-table-blank-line.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；表格下输入正文自动补空行＋一步 Ctrl+Z 2 条；**待 CI 首跑** |
| 23 | `m1-103-build-scope.spec.ts` | 13 | U5 | R3-2/R3-3 | `tests/e2e/m1-103-build-scope.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；只用桥统计/开档接口，不依赖预览/构建产物/Electron；**run 9 已绿 13/13（118.0s；L2-B 48.1s 最长）**；拆重腿后归 `playwright.heavy.config.ts`（§4.2） |
| 24 | `m1-103-load-frame-readout.spec.ts` | 1 | U5 | R3-2/R3-9 | `tests/e2e/m1-103-load-frame-readout.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；**只读数不判门**的装置（`QA-READOUT`，1200/5000 块）；**run 9 已绿（4.2s；1200 档 loadMs 78／5000 档 loadMs 129）**；拆重腿后归 `playwright.heavy.config.ts` |
| 25 | `m1-11-indented-code-search.spec.ts` | 5 | U8 | R3-4 | `tests/e2e/m1-11-indented-code-search.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；缩进代码块查找/替换 5 条（块外/围栏对照/块内态/替换撤销/tab 伪围栏）；**待 CI 首跑** |
| 26 | `m1-125-theme-tab-restore.spec.ts` | 1 | U15 | R3-7 | `tests/e2e/m1-125-theme-tab-restore.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；休眠标签回切主题 1 条（依赖 `./theme-audit` 已迁；读 `tests/fixtures/markdown/all-syntax.min.md`，新仓已有且逐字节一致）；**待 CI 首跑** |
| 27 | `m1-125-theme-widgets.spec.ts` | 6 | U15 | R3-7 | `tests/e2e/m1-125-theme-widgets.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；C4 主题切换 widget 换肤 6 条（读 `packages/widgets/src/render/{math,mermaid}.ts`/`themes/src/to-mermaid.ts`/`packages/export/src/shiki.ts` 源码断言，四文件与旧仓 `cmp` 一致；检测力自证负控）；**待 CI 首跑** |
| 28 | `m1-128-marker-click.spec.ts` | 3 | U6 | R3-3 | `tests/e2e/m1-128-marker-click.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；bullet 静态落位/漂移落位（DOM 复用）/引用 marker 不可点 3 条；**待 CI 首跑** |
| 29 | `m1-136-task-item-inline.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/m1-136-task-item-inline.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；任务项行内 `**粗**`/行内代码渲染、活动行源码、普通列表对照 4 条；**待 CI 首跑** |
| 30 | `m1-143-delta-invariance.spec.ts` | 1 | U5 | R3-2/R3-7 | `tests/e2e/m1-143-delta-invariance.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；δ 恒定性（四类锚各两条采样）1 条；**进 heavy**（大文档/滚动装置）；**待 CI 首跑** |
| 31 | `m1-143-reload-scroll-top.spec.ts` | 1 | U5 | R3-2/R3-7 | `tests/e2e/m1-143-reload-scroll-top.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；reload 回顶部（桥 `reloadFromDisk`，不用 `reloadApp`）1 条；**进 heavy**；**待 CI 首跑** |
| 32 | `m1-143-tab-switch-large-doc.spec.ts` | 2 | U3 | R3-2/R3-7 | `tests/e2e/m1-143-tab-switch-large-doc.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；5000 块大文档切标签回滚光标块 2 条（`test.setTimeout(300_000)` 原样保留）；**进 heavy**；**待 CI 首跑** |
| 33 | `m1-146-image-placeholder.spec.ts` | 5 | U10 | R3-6 | `tests/e2e/m1-146-image-placeholder.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；未 load 占位盒/load 后重测补偿/会话内尺寸缓存/`loading="lazy"` 不变/M1-92 失败降级不破 5 条（`page.route` 假主机 `https://img.example.test`，CSP `img-src` 放行 https）；**待 CI 首跑** |
| 34 | `m1-147-mermaid-skeleton-height.spec.ts` | 1 | U13 | R3-6 | `tests/e2e/m1-147-mermaid-skeleton-height.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；切主题时 mermaid 骨架用上一次出图尺寸 1 条（依赖 `./theme-audit` 原样迁入；`theme-audit` 读 `themes/light.css`/`dark.css` 单源）；**待 CI 首跑** |
| 35 | `m1-15-viewport-scroll.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-15-viewport-scroll.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；依赖旧 bridge 测试桥；run 8 已绿 |
| 36 | `m1-151-seed-passthrough.spec.ts` | 2 | U6 | R3-3 | `tests/e2e/m1-151-seed-passthrough.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；夹具 `tests/manual/0.21.0-checklist.md` 原样迁入（`cmp` 一致；**e2e 夹具、非验收清单**，Lead 2026-12-22 裁定）；勾选→切走→切回仍 `[x]` 且 box 仍勾；开档 `stateCreate=1`/`docMaterialize=0`；**待 CI 首跑** |
| 37 | `m1-152-close-confirm.spec.ts` | 8 | U17 | R3-7 | `tests/e2e/m1-152-close-confirm.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；自绘 `close-confirm` alertdialog 关闭确认 8 条（新仓 `close-confirm*` testid/`alertdialog` 在）；**待 CI 首跑** |
| 38 | `m1-157-appmenu.spec.ts` | 5 | U2 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO 拖动行/`-webkit-app-region` 单入口按钮；Tauri 原生/自绘标题栏 → R3-1 重做 |
| 39 | `m1-161-table-br-reconcile.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/m1-161-table-br-reconcile.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；cell 内 `<br>` 0→3 |Δ实测−3×行盒| ≤0.5 行盒 1 条（`M1-161 READOUT`）；**待 CI 首跑** |
| 40 | `m1-162-image-first-render-jump.spec.ts` | 2 | U10 | R3-6 | `tests/e2e/m1-162-image-first-render-jump.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；image 首开跳幅 ≤ 阈值行盒 2 条（行盒自校准；`page.route` 假主机）；**待 CI 首跑** |
| 41 | `m1-168-tab-close.spec.ts` | 7 | U3 | R3-2/R3-7 | `tests/e2e/m1-168-tab-close.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；脏标签点 × 自绘 alertdialog/标签不关 7 条；**待 CI 首跑** |
| 42 | `m1-17-list-loose.spec.ts` | 8 | U6 | R3-3 | `tests/e2e/m1-17-list-loose.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；**`--list` 实收 8 条**（旧表字面 3：2 条 px 护栏 + 6 条形状循环 S1–S6；每个形状含编辑期行类 + 导出下载 `export-html` + `DOMParser` 判 `<li>` 直属 `<p>`）；**待 CI 首跑** |
| 43 | `m1-178-ctrl-alt-menubar.spec.ts` | 3 | U2 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron 菜单栏显隐机制（Ctrl+Alt）；Tauri 原生菜单 → R3-1 重做 |
| 44 | `m1-202-settings-panel-fit.spec.ts` | 2 | U15 | R3-7 | `tests/e2e/m1-202-settings-panel-fit.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；设置面板适配（窄窗不溢出）2 条；**待 CI 首跑** |
| 45 | `m1-208-in-page-anchor.spec.ts` | 4 | U9 | R3-5 | `tests/e2e/m1-208-in-page-anchor.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；fixture `tests/manual/fixtures-0.30.0/` 4 件已从旧仓原样迁入（`cmp` 一致）；Ctrl+点击中文锚点滚到目标且居中/只滚不改光标/未命中状态栏/真夹具 `格6-无障碍.md` 4 条；**待 CI 首跑** |
| 46 | `m1-221-chrome-two-tier-pixels.spec.ts` | 4 | U1 | R3-1/R3-9 | `tests/e2e/m1-221-chrome-two-tier-pixels.spec.ts`（待补） | 待补 | 旧像素主证；Tauri 像素基线需重测（R3-1/R3-9） |
| 47 | `m1-229-editor-measure.spec.ts` | 5 | U5 | R3-7/R3-9 | `tests/e2e/m1-229-editor-measure.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿；视觉像素另见 `m3-visual-diff` |
| 48 | `m1-23-hit-region-offset.spec.ts` | 2 | U5 | R3-2/R3-3 | `tests/e2e/m1-23-hit-region-offset.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 49 | `m1-23-spacing-border-box.spec.ts` | 3 | U5 | R3-2/R3-3 | `tests/e2e/m1-23-spacing-border-box.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 50 | `m1-231-settings-font-size.spec.ts` | 5 | U15 | R3-7 | `tests/e2e/m1-231-settings-font-size.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；设置面板 `font-size` 控件→正文 computed font-size/版心 680/850/1020px、reload 持久化、v2→v3 迁移（15→16）、24px 夹取上界 5 条；`addInitScript` 只预置 localStorage（`hehymd:settings:v1`）首启一次；**待 CI 首跑** |
| 51 | `m1-233-quick-open.spec.ts` | 7 | U18 | R3-5 | `tests/e2e/m1-233-quick-open.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；Ctrl+P 面板/过滤/↑↓/最近打开/焦点 Esc 7 条；**待 CI 首跑** |
| 52 | `m1-234-cross-doc-anchor.spec.ts` | 5 | U9 | R3-5 | `tests/e2e/m1-234-cross-doc-anchor.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；跨文档带锚打开（`openDocumentWithFragment` 桥）/同篇再跳只滚不改光标/脏标签不覆盖不滚/未命中/后台标签切回不被收敛循环拉回 5 条；**待 CI 首跑** |
| 53 | `m1-236-source-mode.spec.ts` | 3 | U15 | R3-7 | `tests/e2e/m1-236-source-mode.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；Ctrl+/ hybrid↔source（含活动块=源码旧行为：光标放尾段才断 `#` 隐藏）、长文档光标/滚动位保持、视图菜单「源码模式」勾选态 3 条；**待 CI 首跑** |
| 54 | `m1-237-code-copy.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-237-code-copy.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；代码块复制键 3 条（布局不遮挡/剪贴板原文/选区不变）；**待 CI 首跑** |
| 55 | `m1-239-image-resize-persist.spec.ts` | 3 | U10 | R3-6 | `tests/e2e/m1-239-image-resize-persist.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；图片拖角→源码含 `=W`→关闭重开仍缩放 3 条（data URI 自足）；**待 CI 首跑** |
| 56 | `m1-25-beforeunload.spec.ts` | 2 | U17 | R3-7 | `tests/e2e/m1-25-beforeunload.spec.ts`（待补） | 待补 | beforeunload 兜底；Tauri 重测 |
| 57 | `m1-254-editor-refocus.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-254-editor-refocus.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 58 | `m1-259-table-inline-edit.spec.ts` | 9 | U7 | R3-4 | `tests/e2e/m1-259-table-inline-edit.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；格内就地编辑 9 条（含右键 `getContextMenuAt` 面）；**需在新仓 R3-14/R3-15 之后的 product 码上复跑**（见 §4.7 基线）；**待 CI 首跑** |
| 59 | `m1-264-fenced-menu.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-264-fenced-menu.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；围栏代码块内右键菜单收敛 3 条（桥 `getContextMenuAt` 真通道）；**待 CI 首跑** |
| 60 | `m1-271-format-menu.spec.ts` | 5 | U2 | R3-1/R3-4 | `tests/e2e/m1-271-format-menu.spec.ts`（已迁入） | 已有 | R3-9 第十二批：**仅 import 路径适配**（旧 `../../apps/desktop/src/renderer/src/services/command-groups` → 新 `../../apps/desktop/src/shared/editor-command-menu`；Lead 2026-12-22 裁定；diff 仅此一行，其余逻辑/断言未改、非原样 `cmp`）；命令栏格式菜单 5 条；**待 CI 首跑** |
| 61 | `m1-272-find-entry.spec.ts` | 4 | U8 | R3-4 | `tests/e2e/m1-272-find-entry.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；命令栏「查找替换」直进替换档/Ctrl+F/H/544 窄窗 4 条；**待 CI 首跑** |
| 62 | `m1-273-efficiency-guide.spec.ts` | 4 | U2 | R3-1/R3-7 | `tests/e2e/m1-273-efficiency-guide.spec.ts`（待补） | 待补 | 效率指南浮层；Tauri 重测 |
| 63 | `m1-275-format-highlight.spec.ts` | 3 | U2 | R3-4 | `tests/e2e/m1-275-format-highlight.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；高亮入口无键位芯片、面板点选 `==` 包裹、`.cm-md-highlight` 渲染 3 条；**待 CI 首跑** |
| 64 | `m1-276-format-clear.spec.ts` | 4 | U2 | R3-4 | `tests/e2e/m1-276-format-clear.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；清除格式 `Ctrl-\` 提示、整篇选区剥标记、围栏块不碰、光标路 4 条；**待 CI 首跑** |
| 65 | `m1-277-block-body.spec.ts` | 4 | U6 | R3-3 | `tests/e2e/m1-277-block-body.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；命令栏「格式」面板「正文」入口 `Ctrl-0`、键路 `Ctrl+0`、多行选区、非 ATX 空转 4 条；**待 CI 首跑** |
| 66 | `m1-278-insert-image.spec.ts` | 4 | U10 | R3-6/R3-4 | `tests/e2e/m1-278-insert-image.spec.ts`（待补） | 待补 | 插入图片；Tauri 重测 |
| 67 | `m1-279-real-key-forensic.spec.ts` | 4 | U2 | R3-1 | `tests/e2e/m1-279-real-key-forensic.spec.ts`（待补） | 待补 | 真键取证；Tauri 重测 |
| 68 | `m1-279-typora-keys.spec.ts` | 2 | U2 | R3-1 | `tests/e2e/m1-279-typora-keys.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；`Ctrl-t` 插表格光标落首格、`Alt-Shift-5` 删除线 2 条；**待 CI 首跑** |
| 69 | `m1-28-math-error-no-html.spec.ts` | 2 | U12 | R3-6 | `tests/e2e/m1-28-math-error-no-html.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；真 ParseError 携 `<img onerror>`/`<script>` 载荷 → 面板零脚本节点/零 `on*`/零 pageerror 2 条（真实 KaTeX 路径）；**待 CI 首跑** |
| 70 | `m1-281-code-block-key.spec.ts` | 3 | U11 | R3-6 | `tests/e2e/m1-281-code-block-key.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；`Ctrl+Shift+K` 插空围栏/包选区/不删整行 3 条；**待 CI 首跑** |
| 71 | `m1-283-table-cell-shift-enter.spec.ts` | 7 | U7 | R3-4 | `tests/e2e/m1-283-table-cell-shift-enter.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；格内 Shift+Enter 7 条（含导出 `<br>`）；**待 CI 首跑** |
| 72 | `m1-284-body-indented-heading.spec.ts` | 6 | U6 | R3-3 | `tests/e2e/m1-284-body-indented-heading.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；缩进 1/3 空格、列表内/引用内标题、非标题空转、代码围栏内 `# 甲` 不动 6 条；**待 CI 首跑** |
| 73 | `m1-285-comment.spec.ts` | 5 | U14 | R3-3 | `tests/e2e/m1-285-comment.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；注释 `<!-- … -->` 用户面 5 条（C1/C2/C3×2/C5 导出/反例守卫）；**待 CI 首跑** |
| 74 | `m1-286-underline.spec.ts` | 7 | U6 | R3-4 | `tests/e2e/m1-286-underline.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；下划线 `Ctrl+U` 七腿（命令/渲染/toggle/空选区/键位/导出 `<u>`/手打 `<kbd>`）；**待 CI 首跑** |
| 75 | `m1-287-supersub.spec.ts` | 7 | U6 | R3-3 | `tests/e2e/m1-287-supersub.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；上标/下标七腿（零键位菜单/S1/S2/S3 正对照/S3 守卫/转义/导出四容器）；**待 CI 首跑** |
| 76 | `m1-288-paste-plain.spec.ts` | 5 | U5 | R3-2/R3-4 | `tests/e2e/m1-288-paste-plain.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；真剪贴板 `ClipboardItem` + 真键；**run 9 已绿 5/5（5.1s）** |
| 77 | `m1-289-select-format-text.spec.ts` | 5 | U2 | R3-4 | `tests/e2e/m1-289-select-format-text.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；`Ctrl+E` 选中当前格式文本 5 条（含菜单入口/边界/零键高亮）；**待 CI 首跑** |
| 78 | `m1-290-cell-edit-tab-switch.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/m1-290-cell-edit-tab-switch.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；格内编辑未提交切 tab 不丢字/无改动不写回；**需在新仓 R3-14/R3-15 之后的 product 码上复跑**（见 §4.7 基线）；**待 CI 首跑** |
| 79 | `m1-30-list-then-math-block.spec.ts` | 3 | U12 | R3-6 | `tests/e2e/m1-30-list-then-math-block.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；列表项后紧跟块公式 RangeError 回归 3 条（打字 + 装载）；**待 CI 首跑** |
| 80 | `m1-306-mac-shell.spec.ts` | 7 | U19 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron mac 外壳（命令栏 DOM 摘除/顶栏菜单/标题行高 44）；Tauri mac 外壳由 R3-1/R3-8 重做（视觉见 m3-visual-diff） |
| 81 | `m1-37-ctrl-multi-select.spec.ts` | 2 | U5 | R3-2 | `tests/e2e/m1-37-ctrl-multi-select.spec.ts`（已迁入） | 已有 | R3-9 第二波：原样复制（`cmp` 一致）；run 8 已绿 |
| 82 | `m1-39-three-tab-paste-stress.spec.ts` | 1 | U5 | R3-2 | `tests/e2e/m1-39-three-tab-paste-stress.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；三标签×4 轮 12 次跨标签粘贴；**run 9 已绿 1/1（3.1s）** |
| 83 | `m1-50-wco-inset-hotfix.spec.ts` | 2 | U1 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO `env(titlebar-area-right)` 避让；Tauri 窗口 chrome 不同 → R3-1 重做 |
| 84 | `m1-51-overflow-menu.spec.ts` | 5 | U1 | R3-1 | `tests/e2e/m1-51-overflow-menu.spec.ts`（待补） | 待补 | 命令栏溢出菜单；Tauri 外壳重测 |
| 85 | `m1-54-openlink-host-input.spec.ts` | 1 | U9 | R3-1/R3-5 | `tests/e2e/m1-54-openlink-host-input.spec.ts`（待补） | 待补 | host 输入契约；Tauri 宿主桥重写 |
| 86 | `m1-54-rendered-inline-contextmenu.spec.ts` | 2 | U2 | R3-1 | `tests/e2e/m1-54-rendered-inline-contextmenu.spec.ts`（待补） | 待补 | 渲染态右键；Tauri 重测 |
| 87 | `m1-6-titlebar-shell.spec.ts` | 5 | U1 | R3-1/R3-8（Tauri 重做） | — | 不适用 | 旧 Electron WCO/Mica 降级面（`data-mica`、44px 单源、app-region）；Tauri 无 WCO/Mica 同名机制 → R3-1 重做 |
| 88 | `m1-61-image-ctrl-open.spec.ts` | 2 | U10 | R3-6/R4-2 | `tests/e2e/m1-61-image-ctrl-open.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；Ctrl+单击图片=打开图片 2 条（浏览器腿 `menuHost` 为 null 吞；真鼠标/`defaultPrevented` 差分）；**待 CI 首跑** |
| 89 | `m1-63-mermaid-export-live-dom.spec.ts` | 2 | U13 | R3-6/R3-7 | `tests/e2e/m1-63-mermaid-export-live-dom.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；导出后原文档 Mermaid 仍活着 2 条（同 key 两图 + 导出 HTML 含 SVG/无降级；`test.setTimeout(120_000)`、mermaid 懒加载 ~3MB）；**待 CI 首跑** |
| 90 | `m1-70-image-export.spec.ts` | 1 | U10 | R3-6/R3-7 | `tests/e2e/m1-70-image-export.spec.ts`（待补） | 待补 | 图片导出；Tauri 重测 |
| 91 | `m1-72-remote-image-proxy.spec.ts` | 2 | U10 | R3-6/R4-2 | `tests/e2e/m1-72-remote-image-proxy.spec.ts`（待补） | 待补 | 远程图代取；Tauri 宿主代理未接 |
| 92 | `m1-73-export-image-spacing.spec.ts` | 1 | U16 | R3-6/R3-7 | `tests/e2e/m1-73-export-image-spacing.spec.ts`（待补） | 待补 | 导出图间距；Tauri 重测 |
| 93 | `m1-82-paste-image.spec.ts` | 4 | U10 | R3-6/R4-2 | `tests/e2e/m1-82-paste-image.spec.ts`（待补） | 待补 | 粘贴图片；Tauri 附件落盘/剪贴板未接 |
| 94 | `m1-83-drag-image.spec.ts` | 5 | U10 | R3-6/R4-2 | `tests/e2e/m1-83-drag-image.spec.ts`（待补） | 待补 | 拖拽图片；Tauri 拖放路径未接 |
| 95 | `m1-84-drop-attachment.spec.ts` | 5 | U10 | R3-6/R4-2 | `tests/e2e/m1-84-drop-attachment.spec.ts`（待补） | 待补 | 拖入附件；Tauri 拖放路径未接 |
| 96 | `m1-86-focus-mode.spec.ts` | 5 | U15 | R3-7 | `tests/e2e/m1-86-focus-mode.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；专注模式 F8 入口/`.md-focus-dim` 开关行为/老键不认 5 条；**待 CI 首跑** |
| 97 | `m1-87-typewriter-mode.spec.ts` | 6 | U15 | R3-7 | `tests/e2e/m1-87-typewriter-mode.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；打字机模式 F9 真键序/真布局 rect 6 条；**待 CI 首跑** |
| 98 | `m1-9-mark-highlight.spec.ts` | 2 | U6 | R3-3 | `tests/e2e/m1-9-mark-highlight.spec.ts`（已迁入） | 已有 | R3-9 第七批：原样复制（`cmp` 一致）；**`--list` 实收 2 条**（旧表字面 1：light/dark 循环）；编辑态三路高亮 computed bg 同色 + UA 黄 tripwire；**待 CI 首跑** |
| 99 | `m1-90-asset-url-docpath.spec.ts` | 4 | U10 | R3-6/R4-2 | `tests/e2e/m1-90-asset-url-docpath.spec.ts`（已迁入） | 已有 | R3-9 第十二批：原样复制（`cmp` 一致）；资源 URL 文档路径 4 条；**待 CI 首跑** |
| 100 | `m1-91-outline-worker-leg.spec.ts` | 1 | U9 | R3-5 | `tests/e2e/m1-91-outline-worker-leg.spec.ts`（已迁入） | 已有 | R3-9 第八批：原样复制（`cmp` 一致）；`addInitScript` 包 `window.Worker` 计数，worker 真实回包/零 error/零 `outline-worker-death`；**待 CI 首跑** |
| 101 | `m1-92-image-load-fail.spec.ts` | 1 | U10 | R3-6 | `tests/e2e/m1-92-image-load-fail.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；同源 http 404 → `--unresolved` 占位、无残留 `img.md-image`、`data-md-src` 保留 1 条；**待 CI 首跑** |
| 102 | `m1-94-view-menu.spec.ts` | 8 | U2 | R3-1/R3-7 | `tests/e2e/m1-94-view-menu.spec.ts`（已迁入） | 已有 | R3-9 第十一批：原样复制（`cmp` 一致）；视图下拉三项 checkbox（源码/专注/打字机）、项序与勾选、F8/F9 跟随、键盘路径、窄窗 keep、持久化 reload、M1-95 守卫 8 条（新仓 `view-menu`/`view-source-mode`/`view-focus-mode`/`view-typewriter-mode`/`overflow-more` 在）；**待 CI 首跑** |
| 103 | `m1-95-typewriter-margin.spec.ts` | 8 | U15 | R3-7 | `tests/e2e/m1-95-typewriter-margin.spec.ts`（待补） | 待补 | 打字机留白；Tauri 重测 |
| 104 | `m1-97-code-lang-frame-gate.spec.ts` | 2 | U11 | R3-6 | `tests/e2e/m1-97-code-lang-frame-gate.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；code-lang 徽标帧级门 2 条（几何贴随/真变化护栏）；**待 CI 首跑** |
| 105 | `m1-99-extreme-convergence.spec.ts` | 2 | U5 | R3-2/R3-3 | `tests/e2e/m1-99-extreme-convergence.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；5,000 带 lang 块收敛 + 静置重调；**run 9：1 绿（⑤ 7.2s）／1 红（④ 装载腿 1.2s，立即快照 0 帧，采样窗竞态；§4.1）**；采样窗订正后 **run 10 转绿（④ 5.3s；immediate 0 → duringLoad 1 → quiet 0）**；拆重腿后归 `playwright.heavy.config.ts` |
| 106 | `m1-99-viewport-gate.spec.ts` | 4 | U5 | R3-2/R3-3 | `tests/e2e/m1-99-viewport-gate.spec.ts`（已迁入） | 已有 | R3-9 第三波：原样复制（`cmp` 一致）；J1 补色/J3 首发归因＋5 块对照（守卫语义）；**run 9 已绿 4/4（17.5s）** |
| 107 | `mermaid.spec.ts` | 2 | U13 | R3-6 | `tests/e2e/mermaid.spec.ts`（已迁入） | 已有 | R3-9 第十批：原样复制（`cmp` 一致）；非活动块 mermaid 围栏走真适配器出 SVG（结构断言非像素）+ 语法错误降级 2 条（读 fixture `mermaid-widget.md`，新仓已有且与旧仓逐字节一致）；**待 CI 首跑** |
| 108 | `outline.spec.ts` | 6 | U9 | R3-5 | `tests/e2e/outline.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；跳转/折叠持久化/撤钮守卫/Ctrl+\\ 反向腿/空态/多标签 key 6 条；**待 CI 首跑** |
| 109 | `save-as.spec.ts` | 3 | U3 | R3-7/R4-1 | `tests/e2e/save-as.spec.ts`（待补） | 待补 | 另存为；Tauri 文件桥/dialog 重测 |
| 110 | `save-failure.spec.ts` | 3 | U3 | R3-7/R4-1 | `tests/e2e/save-failure.spec.ts`（待补） | 待补 | 保存失败注入；Tauri 文件桥重测 |
| 111 | `settings.spec.ts` | 9 | U15 | R3-7 | `tests/e2e/settings.spec.ts`（待补） | 待补 |  |
| 112 | `smoke.spec.ts` | 3 | U5 | R3-9 / R1-2 | `tests/e2e/smoke.spec.ts` + `tests/e2e/m3-baseline.spec.ts` | 已有 | R1-2 `b71f247`：CI `browser smoke` 1 passed（5.1s，run 50798974202）；旧 3 条 → 新 `smoke.spec.ts` 1 条 + `m3-baseline.spec.ts` 3 条（run 8 已绿） |
| 113 | `table-cell-format-menu.spec.ts` | 1 | U7 | R3-4 | `tests/e2e/table-cell-format-menu.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；命令栏「格式」在格内编辑时七步真手势腿（依赖 `./cell-editor` 原样迁入）；**待 CI 首跑** |
| 114 | `table-cell-inline-format.spec.ts` | 4 | U7 | R3-4 | `tests/e2e/table-cell-inline-format.spec.ts`（已迁入） | 已有 | R3-9 第九批：原样复制（`cmp` 一致）；格内行内格式 4 条（3 条键路 + 1 条 `appMenu` 桩菜单意图通道，`addInitScript` 只挂只带 `appMenu` 的 `window.host` 桩、不切 Electron 适配器）；**待 CI 首跑** |
| 115 | `table-overflow.spec.ts` | 3 | U7 | R3-4 | `tests/e2e/table-overflow.spec.ts`（已迁入） | 已有 | R3-9 第四批：原样复制（`cmp` 一致）；表头边框/内边距/长词折行/宽内容不裁切/宽图缩放 3 条；**待 CI 首跑** |
| 116 | `table-styles.spec.ts` | 2 | U7 | R3-4 | `tests/e2e/table-styles.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；表格边框/对齐/表头底色 dark 覆盖 2 条（token gate 新仓 `themes` 已接 → 无 skip）；**待 CI 首跑** |
| 117 | `tabs.spec.ts` | 11 | U3 | R3-2/R3-7 | `tests/e2e/tabs.spec.ts`（待补） | 待补 | 多标签；Tauri 重测 |
| 118 | `task-list.spec.ts` | 7 | U6 | R3-3 | `tests/e2e/task-list.spec.ts`（已迁入） | 已有 | R3-9 第六批：原样复制（`cmp` 一致）；checkbox DOM/1em 几何与正文中线 ≤1px/亮暗 accent token/点击写回与 Ctrl+Z 按步/Ctrl+Enter/活动块 7 条；**待 CI 首跑** |
| 119 | `toc.spec.ts` | 4 | U9 | R3-5 | `tests/e2e/toc.spec.ts`（已迁入） | 已有 | R3-9 第五批：原样复制（`cmp` 一致）；`[TOC]` nav/嵌套缩进/链接与文字颜色 token/点击定位 4 条；**待 CI 首跑** |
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

### 4.1 run 9 首跑（51016122336，head `095f9f1`）：59 条逐条读数 + `m1-99` ④ 采样窗诊断

**读数**：`browser-smoke`（当时 `playwright.smoke.config.ts` 收 17 文件 59 条）**58 passed / 1 failed / 3.3m**；日志 `/tmp/run9-smoke.log`（CI job 08:56:53Z 起，08:57:32Z 开跑，09:00:49Z 结束）；逐条耗时合计 **193.8s ≈ 3.23m**。**run 9 红不写成绿**：`m1-99-extreme-convergence` ④ 红；**run 10（§4.1 第 7 条）已转绿**。

**逐条读数（59 条；`#`＝run 9 执行顺序；耗时＝日志括号读数）**：

| # | 文件 | 用例 | 结果 | 耗时 |
|---:|---|---|---|---:|
| 1 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 1：打开工作区 → 文件树选文件 → 混合预览渲染标题/段落/列表 | 绿（✓） | 2.0s |
| 2 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 2：光标进标题显示源码，修改后非活动块重新渲染 | 绿（✓） | 1.0s |
| 3 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 3：图片与公式在非活动块渲染，活动块回到源码 | 绿（✓） | 998ms |
| 4 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 4：大纲点击跳转到对应标题 | 绿（✓） | 1.2s |
| 5 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 5：多标签切换后各自内容与光标独立 | 绿（✓） | 1.4s |
| 6 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 6：改动触发自动保存 → 停顿后真的写盘，状态栏报「已自动保存」 | 绿（✓） | 1.7s |
| 7 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 7：导出 HTML → 下载产物含标题/表格/公式/高亮，零脚本且无 front matter 泄漏 | 绿（✓） | 1.3s |
| 8 | `m0-acceptance.spec.ts` | M0-14 验收场景包 › 场景 8：亮/暗主题切换 → 关键颜色变量变化且无布局崩坏 | 绿（✓） | 1.1s |
| 9 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › S1 装置形状自证：resetVerified／stats 非 null／doc 长度／pageErrors 0 | 绿（✓） | 4.1s |
| 10 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L1 首屏可见块全有装饰标记（无源码形态标题） | 绿（✓） | 2.2s |
| 11 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L2 逐屏穿越后每块均已构建（判据 v1.6 穿越协议） | 绿（✓） | 13.5s |
| 12 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L2-B 5000 档 B 腿（真开档）：先证视口化 → 逐屏滚到底每块建过、无源码标题行 | 绿（✓） | 48.1s |
| 13 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L2-C 同文块（dup）腿：distinct 建过、dup 可见时不露源码行、同文块与首块同形 | 绿（✓） | 3.4s |
| 14 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L3 滚入远块 ≤2 帧补色、零跌（J1 同形逐帧观测） | 绿（✓） | 2.4s |
| 15 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L4 稳定后 2s 静置构建增量 0 | 绿（✓） | 4.3s |
| 16 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › L5 计数器自洽（total＝sum(perBlock)、max 派生、null 不当绿） | 绿（✓） | 2.3s |
| 17 | `m1-103-build-scope.spec.ts` | M1-103 装置与守卫（壳外含现行验收项） › E2 装载＋穿越两窗三数同报（防只移位；无阈值，只锁「三数必须同时给」） | 绿（✓） | 13.5s |
| 18 | `m1-103-build-scope.spec.ts` | M1-103 装载期装饰构建范围（按块数 vs 按可见区） › G1/G2 标度门：120 vs 1200，10× 块数只变 N | 绿（✓） | 11.3s |
| 19 | `m1-103-build-scope.spec.ts` | M1-103 装载期装饰构建范围（按块数 vs 按可见区） › L7 A/B 两腿同形：B 腿（openDocument）1200 档 k ≤ 4 | 绿（✓） | 6.0s |
| 20 | `m1-103-build-scope.spec.ts` | M1-103 装载期装饰构建范围（按块数 vs 按可见区） › E1-A 两档：A 腿 twice→0（M1-126 裸条目原位升级） | 绿（✓） | 4.4s |
| 21 | `m1-103-build-scope.spec.ts` | M1-103 装载期装饰构建范围（按块数 vs 按可见区） › E1-B 对照腿：B 腿 5000 档 twice ≤ 2133 不恶化（壳外） | 绿（✓） | 2.5s |
| 22 | `m1-103-load-frame-readout.spec.ts` | M1-103 读数装置：首次装载长帧（1200 / 5000 块） | 绿（✓） | 4.2s |
| 23 | `m1-15-viewport-scroll.spec.ts` | M1-15 视口化滚动（验收 4 e2e 腿） › 滚动到文末渲染正确：装饰齐全（widget 投影＋定界符隐藏），零错误态零 pageerror | 绿（✓） | 1.7s |
| 24 | `m1-15-viewport-scroll.spec.ts` | M1-15 视口化滚动（验收 4 e2e 腿） › 停帧稳定：25%/50%/75% 停住后视口首行 rect.top 漂移 ≤2px（无闪白量化） | 绿（✓） | 2.8s |
| 25 | `m1-229-editor-measure.spec.ts` | M1-229 正文 measure（C7） › 7.1 measure ＝ 42.5em × 正文计算字号（三档字号各一次，覆写 --md-font-size 造真实差异） | 绿（✓） | 821ms |
| 26 | `m1-229-editor-measure.spec.ts` | M1-229 正文 measure（C7） › 7.2 敏感度：覆写 --editor-measure: 30em 跟着变，撤销后复原 42.5em × 字号 | 绿（✓） | 844ms |
| 27 | `m1-229-editor-measure.spec.ts` | M1-229 正文 measure（C7） › 7.3 居中：1440 与 1920 两档窗宽下正文等宽，左右余量对称 | 绿（✓） | 816ms |
| 28 | `m1-229-editor-measure.spec.ts` | M1-229 正文 measure（C7） › 7.4 544px 窄窗不出横向滚动条（正文收缩而不是顶破滚动区） | 绿（✓） | 827ms |
| 29 | `m1-229-editor-measure.spec.ts` | M1-229 正文 measure（C7） › 7.5 无行号槽（DOM 里不出现 .cm-gutters） | 绿（✓） | 801ms |
| 30 | `m1-23-hit-region-offset.spec.ts` | M1-23 命中区偏移（绊线：点视觉中心必须落到该块） › M1-23: 单击段落行视觉中心，光标落点必须在视觉行内 | 绿（✓） | 1.0s |
| 31 | `m1-23-hit-region-offset.spec.ts` | M1-23 命中区偏移（绊线：点视觉中心必须落到该块） › M1-23: 滚动后单击表格行视觉中心，光标落点必须在该表格行内 | 绿（✓） | 1.2s |
| 32 | `m1-23-spacing-border-box.spec.ts` | M1-23 px 断言新口径：几何层 widget↔line + 行为层 › 几何层：全部相邻 rect 缝固定 0；widget padding 16/margin 0 computed 归位 | 绿（✓） | 1.0s |
| 33 | `m1-23-spacing-border-box.spec.ts` | M1-23 px 断言新口径：几何层 widget↔line + 行为层 › 几何层：20px 已知边界（表格↔宽松列表）+ 围栏行 padding 机制钉 | 绿（✓） | 1.0s |
| 34 | `m1-23-spacing-border-box.spec.ts` | M1-23 px 断言新口径：几何层 widget↔line + 行为层 › 行为层：非 widget 行视觉中心单击，落点行差全 0 | 绿（✓） | 1.9s |
| 35 | `m1-254-editor-refocus.spec.ts` | M1-254 点侧栏再点正文下方空白，直接打字能落进文档 | 绿（✓） | 1.1s |
| 36 | `m1-254-editor-refocus.spec.ts` | M1-254 组字计数卡住时点回正文，光标与键入都不丢 | 绿（✓） | 1.1s |
| 37 | `m1-288-paste-plain.spec.ts` | m1-288 粘贴为纯文本 edit.pastePlainText › ① P1 键路：Ctrl+Shift+V 后同一份剪贴板只取 text/plain 原文，产物零 ** | 绿（✓） | 1.3s |
| 38 | `m1-288-paste-plain.spec.ts` | m1-288 粘贴为纯文本 edit.pastePlainText › ② P2 正对照：同一份剪贴板走普通粘贴（Ctrl+V）仍 html→Markdown，得 **粗** | 绿（✓） | 925ms |
| 39 | `m1-288-paste-plain.spec.ts` | m1-288 粘贴为纯文本 edit.pastePlainText › ③ P3 多行纯文本换行与缩进原样；P4 图片-only 不吞不插不报错 | 绿（✓） | 1.0s |
| 40 | `m1-288-paste-plain.spec.ts` | m1-288 粘贴为纯文本 edit.pastePlainText › ④ P5 导出 HTML：纯文本一路贴进来的字是普通正文，无加粗、无链接 | 绿（✓） | 1.0s |
| 41 | `m1-288-paste-plain.spec.ts` | m1-288 粘贴为纯文本 edit.pastePlainText › ⑤ 开关一次性：消费后再走普通粘贴回到 html 腿 | 绿（✓） | 911ms |
| 42 | `m1-37-ctrl-multi-select.spec.ts` | M1-37：ctrl 加选产品接线（真实鼠标路径） › 纯文本两段加选：ctrl 点击追加第二 range，单字符输入两处同时落 X | 绿（✓） | 905ms |
| 43 | `m1-37-ctrl-multi-select.spec.ts` | M1-37：ctrl 加选产品接线（真实鼠标路径） › 表格 cell 加选（#W338／#W339 新口径）：ctrl 点格不进源码面，改走格内编辑态 | 绿（✓） | 935ms |
| 44 | `m1-39-three-tab-paste-stress.spec.ts` | M1-39 三标签跨标签粘贴压测（白屏线常驻防回归） › M1-39: 三标签建立＋12 次跨标签粘贴大文本——不崩、无错误边界卡、内容不串、操作面存活 | 绿（✓） | 3.1s |
| 45 | `m1-99-extreme-convergence.spec.ts` | M1-99 ④：5,000 带lang块装载收敛——无 hang、无持续空转——**装置红：装载期 syntaxReady 帧为 0（立即快照，采样窗订正见 §4.1）** | **红（✘）** | 1.2s |
| 46 | `m1-99-extreme-convergence.spec.ts` | M1-99 ④：静置后手动重调——稳态重算轮数 ≤2、已缓存块重调增量 = 0 | 绿（✓） | 7.2s |
| 47 | `m1-99-viewport-gate.spec.ts` | M1-99 J1：滚入新块 ≤2 帧补色（语言已预热；守卫语义） | 绿（✓） | 2.5s |
| 48 | `m1-99-viewport-gate.spec.ts` | M1-99 J1：未预热语言只断 ≤1s 最终补色（不进帧数判据） | 绿（✓） | 2.1s |
| 49 | `m1-99-viewport-gate.spec.ts` | M1-99 J3：首发归因腿（装载期一次性构建，已知行为；守卫语义，300 块） | 绿（✓） | 6.5s |
| 50 | `m1-99-viewport-gate.spec.ts` | M1-99 J3：5 块对照腿（噪声守卫，排除装置自身造 longtask） | 绿（✓） | 6.4s |
| 51 | `m3-baseline.spec.ts` | R3-9 第一波：浏览器腿基线 › 外壳、编辑器、工具栏与标题 | 绿（✓） | 773ms |
| 52 | `m3-baseline.spec.ts` | R3-9 第一波：浏览器腿基线 › 基线读数：title / #root 子节点 / .cm-editor / console error | 绿（✓） | 801ms |
| 53 | `m3-baseline.spec.ts` | R3-9 第一波：浏览器腿基线 › 产品路径不挂测试桥 | 绿（✓） | 777ms |
| 54 | `smoke.spec.ts` | smoke: app boots and renders editor | 绿（✓） | 755ms |
| 55 | `tracer.spec.ts` | W0-7 tracer：渲染 → 展开 → 编辑 → 保存 › 用例 1：载入 fixture 后非活动块不显示源码，标题与文本可见 | 绿（✓） | 815ms |
| 56 | `tracer.spec.ts` | W0-7 tracer：渲染 → 展开 → 编辑 → 保存 › 用例 2：聚焦标题块后 `#` 可见，输入后取回的 Markdown 含新文本 | 绿（✓） | 889ms |
| 57 | `tracer.spec.ts` | W0-7 tracer：渲染 → 展开 → 编辑 → 保存 › 用例 3：编辑后触发保存，桥收到的内容等于当前 Markdown（round-trip） | 绿（✓） | 969ms |
| 58 | `tracer.spec.ts` | W0-7 tracer：渲染 → 展开 → 编辑 → 保存 › 用例 4（可选）：刷新后重新载入同一文本，渲染结果一致 | 绿（✓） | 1.4s |
| 59 | `widgets.spec.ts` | M0-3：组合根装的是真 widget registry › 非活动块里的行内/块级公式渲染成 KaTeX，而不是占位或源码 | 绿（✓） | 818ms |

**`m1-99-extreme-convergence` ④ 红诊断（行 119；失败 1.2s；`Expected >= 1, Received 0`）**

1. **失败原文**：`Error: 装置红：装载期 syntaxReady 帧为 0——采样窗没观察到高亮活动，后面的「静置零活动」会是假绿`，断言在 spec 行 162 `expect(loaded.syntaxReadyFrames).toBeGreaterThanOrEqual(1)`。失败腿在 1.2s 结束；它在 `QA-READOUT` 之前就红了，**因此失败腿自身没有 `QA-READOUT`**。
2. **读数归属订正**：run 9 日志里那条 `QA-READOUT`（`spec: m1-99-extreme-convergence-rounds`，`blocks 5000`、`loadMs 266`、`highlightInitiatedDuringLoad 2`、`roundEnd.totalBuilds 13`、`loadavg 3.06`）是**同文件 ⑤（行 240，7.2s，绿）**的读数，不是失败腿 ④ 的；④ 的 `loadMs` 未打印。旧仓同 spec 登记 `loadMs 699`（2026-11-21，1 条，README 行 525）／`735`（2 条，行 524）。
3. **采样窗机理**（旧仓同款 spec 设计，非新仓改动）：
   - `syntaxReady` 帧不是 `loadMarkdown` 同步返回的一部分：它由语言包动态 `import()` 完成后的 `onSyntaxUpdate` 监听派发（`preview.ts`：`this.view.dispatch({ effects: syntaxReady.of(null) })`），随后 `PreviewPlugin.update` 在 `syntaxReady/syntaxRecover` 分支里调 `syntaxDirtyRanges()` 才把 `phases.syntaxDirtyRanges.count` +1。
   - 旧 spec 在 `loadMarkdown` 返回后**立即** `snapshot(page)` 取 `loaded.syntaxReadyFrames` 并断 `>= 1`。旧仓同档 `loadMs` 699–735ms（较慢），帧在返回前已到；新仓 run 9 同文件 ⑤ `loadMs` 266ms（快约 2.6×，`loadavg 3.06`），立即快照读到 0——帧落在返回之后。
   - **不是新仓产品差异**：`diff -rq HEHY/src/packages/editor-core/src feiye-rs/packages/editor-core/src` 非测试源文件无差异（仅 2 个 `.test.ts` 路径/内容有差异；`syntax.ts`/`preview.ts`/`languages.ts`/`decorations.ts`/`build-phase-stats.ts` 同源）；`MarkdownEditor.tsx` 仅 import 路径不同；`bridge.ts` 的 `loadMarkdown` 逐字相同；`m1-99-viewport-gate` J1 预热/未预热两条绿（2.5s/2.1s，语言加载后 `cm-md-syn-*` 到位）；`m1-103-build-scope` 13/13 绿（统计桥/视口/构建正常）；`m1-103-load-frame-readout` 绿（1200 档 loadMs 78／5000 档 129）。**没有 hang、没有持续空转**；`highlightInitiated`（同文件 ⑤＝2）证装载期已发起高亮，只是异步完成帧晚于立即快照。
4. **结论**：**负载下采样窗太短/设备侧脆弱**（旧 spec 同款设计），不是新仓真实回归；`loadMs 266` 与 `loadavg 3.06` 是触发条件，不是判据失败的原因。判据 1/2/3 本身未坏。
5. **订正（只动采样窗/等待条件；判据一条未放宽）**：`tests/e2e/m1-99-extreme-convergence.spec.ts` ④ 在 `loadMarkdown` 返回后先取 `immediate` 快照（记读数），再 `expect.poll` **有界等首帧**（`SYNTAX_READY_WAIT_MS = 10_000`，等不到仍按装置红失败），首帧后 `SYNTAX_READY_SETTLE_MS = 500` 沉淀，再取 `loaded` 快照；`loaded.syntaxReadyFrames` 仍断 `∈ [1, 8]`、`loadMs ≤ 30s` 无 hang、静置 1500ms 清零后 2000ms 确认窗 `=== 0` 无持续空转（`QUIET_MS`/`CONFIRM_MS`/`LOAD_CAP_MS`/`SYNTAX_READY_FRAME_CAP` 均未改）。`QA-READOUT` 增记 `immediateSyntaxReadyFrames`／`immediateHighlightInitiated`／`syntaxReadyWaitMs`／`syntaxReadySettleMs`，旧字段 `syntaxReadyFramesDuringLoad`／`highlightInitiatedDuringLoad` 保留。
6. **未验证 / 仍红（run 9 时点）**：Pod 无 Chromium（单 spec 实跑 EXIT=1，5 failed：`browserType.launch: Executable doesn't exist ...`），run 9 的红在订正后保持为红、待 run 10 实跑；若 run 10 仍红（10s 内等不到首帧），按真实产品差异/新装置问题重查，不继续放宽判据或超时凑绿。
7. **run 10 验证（51022181479，head `f915069`；含采样窗订正 `df110e4` + 重腿 job `75b04c0`）**：`browser-smoke` **43 passed（1.0m）** ＋ `browser-smoke-heavy` **16 passed（2.4m）** ＝ **59 条全绿**；run 9 红转绿。`m1-99-extreme` ④ `QA-READOUT`：`loadMs 262`、`immediateSyntaxReadyFrames 0`、`immediateHighlightInitiated 2`、`syntaxReadyFramesDuringLoad 1`、`highlightInitiatedDuringLoad 4`、`syntaxReadyFramesInQuietWindow 0`——**立即快照 0 帧（与 run 9 失败同形）→ 有界等首帧后读到 1 帧 → 500ms 沉淀后 loaded=1 → 静置 1500ms 清零 + 2000ms 确认窗 0 帧**；采样窗诊断被 run 10 直接验证，判据 1/2/3 未改。重腿 16 条耗时合计 139.6s：`m1-103-build-scope` 13 条 122.5s（L2-B 48.2s 最长）、`m1-99-extreme` 2 条 12.6s、`m1-103-load-frame-readout` 1 条 4.5s；快腿 43 条 1.0m（逐条耗时见 `/tmp/run10-fast.log`；run 9 的 59 条逐条读数见上表）。

### 4.2 重腿拆分（`playwright.heavy.config.ts` + 建议 job `browser-smoke-heavy`）

- **拆分（2026-12-22，run 9 后；QA 只改 `tests/e2e/**`，未改 `ci.yml`）**：`playwright.smoke.config.ts` → 快腿 **14 文件 43 条**（`smoke` 1、`m3-baseline` 3、U5 第一批 21、`m1-288` 5、`m1-39` 1、`m1-99-viewport` 4、`m0-acceptance` 8）；`playwright.heavy.config.ts` → 重腿 **3 文件 16 条**（`m1-99-extreme-convergence` 2、`m1-103-build-scope` 13、`m1-103-load-frame-readout` 1）；两档合计 17 文件 59 条。
- **`--list` 机读**：smoke `Total: 43 tests in 14 files`（EXIT=0）；heavy `Total: 16 tests in 3 files`（EXIT=0）。
- **拆分理由**：run 9 全量 59 条 3.3m、`loadavg` 3.06；重腿占约 2.1m（`m1-103-build-scope` 118.0s、`m1-99-extreme` 8.4s、`m1-103-load-frame-readout` 4.2s），快腿约 1.1m。拆开后：快腿 job 不被重腿拖长；重腿 job 独立可重跑/单 spec 复现；`m1-99-extreme` ④ 的异步采样在负载下更易抖动（采样窗订正见 §4.1，判据未放宽）；**两档都须绿**才等价于 59 条全绿，不能只跑快腿就宣称 59 条绿。
- **建议 job（待 Lead 落 `ci.yml`；QA 未改）**：

```yaml
  browser-smoke-heavy:
    name: browser smoke heavy（Playwright headless，单 worker）
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
      - name: 安装依赖（锁文件必须一致）
        run: pnpm install --frozen-lockfile
      - name: 安装 Chromium
        run: pnpm exec playwright install --with-deps chromium
      - name: 重腿浏览器 smoke（单 worker）
        run: pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts
```

  超时建议 **20 分钟**：run 9 重腿实测 ~2.1m，加 checkout/install/chromium ~1.5m，合计 ~4m；15 分钟也够，20 留余量。快腿 job `browser-smoke` 保持现有 15 分钟（43 条约 1.1m）。
- **旧仓过滤式跑批教训**：`pnpm e2e -- tests/e2e/<spec>` 的 `--` 会让 Playwright 不认路径过滤而收全量（旧 README 2026-11-21 实证）；新仓命令用 `pnpm exec playwright test -c <config> <spec>`（不带 `--`）。
- **`--list` 口径**：旧仓 514/122（#W771）为登记数；本仓拆分前 **59 tests / 17 files**、拆分后 smoke **43 tests / 14 files** ＋ heavy **16 tests / 3 files**（`--list` 机读均 EXIT=0，2026-12-22）；run 9 后回填绿/红读数如上。
- **测试桥**：U5 旧 spec 依赖 `./bridge`（`?e2e=1` + `window.__mdstudioTest`）；`bridge.ts`（1,199 行）+ `bridge-viewport.ts` 已从旧仓原样迁入（`cmp` 一致）；新仓 `apps/desktop/src/testing/test-bridge.ts` 与旧仓**逐字节一致**（`diff -q` 0），所以桥面契约可用。第三批 `m1-99-*`/`m1-103-*` 用到 `getBuildPhaseStats`/`getDecorationBuildStats`/`getViewport`/`openDocument`，新仓 `test-bridge.ts` 均已挂载（`?e2e=1` 构造即 enable）。依赖 Electron `window.host`/WCO/像素的旧用例不在此批。
- **Pod 实测（2026-12-22，不伪造绿）**：`pnpm exec playwright --version` → `Version 1.65.0`（EXIT=0）；`--list` 拆分前 `Total: 59 tests in 17 files`、拆分后 smoke `Total: 43 tests in 14 files`／heavy `Total: 16 tests in 3 files`（均 EXIT=0）；单 spec 实跑 `m1-288-paste-plain.spec.ts` → **EXIT=1，5 failed**：`Error: browserType.launch: Executable doesn't exist at .../.cache/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-linux64/chrome-headless-shell`（浏览器未安装；`node_modules/.cache/ms-playwright` 只有 `.links`；`ldconfig -p` 无 libglib-2.0/libnss3/libgbm/libatk）→ **Pod 起不了 Chromium，不伪造绿；跑批走 CI ubuntu `browser-smoke`/`browser-smoke-heavy`**。未跑全量 59 条（无浏览器，跑也只会全红）。
- **CI（ubuntu-latest）**：`.github/workflows/ci.yml` 现有 `browser-smoke` job（超时 15 分钟）：`pnpm install --frozen-lockfile` → `pnpm exec playwright install --with-deps chromium` → `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts`；**`browser-smoke-heavy` 待 Lead 加**（§4.2）。单 worker、`fullyParallel: false`；不并发全量。**已绿读数**：run 50798974202 `browser smoke` 1 passed / 5.1s（R1-2 smoke）；run 8（51006618662，head `2bbf481`）**25 passed / 40.1s**（10 文件：smoke 1 + `m3-baseline` 3 + U5 第一批 21）；**run 9（51016122336，head `095f9f1`）58 passed / 1 failed / 3.3m**（59 条：`m1-99-extreme` ④ 红；逐条见 §4.1）。**run 10（51022181479，head `f915069`）已绿：browser-smoke 43 passed（1.0m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 59 条全绿**（采样窗订正 + 重腿拆分后；§4.1 第 7 条）。

### 4.3 第四批（U6/U7/U8/U9/U18 快腿 6 文件 30 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第四批）**：`all-syntax`（U6，4）、`block-markers`（U6，6）、`table-overflow`（U7，3）、`m1-272-find-entry`（U8，4）、`outline`（U9，6）、`m1-233-quick-open`（U18，7）＝ **6 文件 30 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（＋`node:fs` 读 fixture）；**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。fixture `all-syntax.md`/`all-syntax.min.md`/`block-markers.md` 新仓已有且与旧仓逐字节一致。
- **`all-syntax` 口径订正（重要）**：旧仓 `all-syntax.spec.ts` 是 **4 条冒烟**（不是 43 条 per-entry 断言）：① 全量 fixture（5,249 B，43 条语法矩阵）载入零漂移＋滚到底无 `.md-widget-error`；② `all-syntax.min.md` 已支持构造出 DOM（`.md-table`／`.katex`／`.md-diagram[data-md-state="ready"]`／`img.md-image`，`**粗**`/`~~删~~` 定界符不可见）；③ M0-20 实体（`.md-entity`）；④ M0-21 引用式链接（`.cm-md-link-def--hidden`／`.cm-md-link[data-href]`）。**无 `test.fixme`/`test.skip`**（旧 README 行 993 明确「不放 fixme/skip，0 skipped」）；43 条逐条状态在 `docs/parity/syntax-coverage.md` v0.4：已支持 38／未支持 3（TY-4 flow、TY-5 sequence、TY-12 emoji）／已知偏差 1（CB-3）／out 1（TY-14）。**未支持 3 条不是本 spec 的 fixme，是矩阵文档的「未支持」状态**。
- **43 条 per-entry 的 e2e 补证落点**：`block-markers.spec.ts`（E2E-S02/S03/S04/S06：分隔线/围栏/列表/引用/Setext/硬换行）＋ `all-syntax`（全量零漂移＋已支持构造 DOM＋实体/引用式链接）；其余 E2E-S01/S05/S07–S15 的逐条面分布在 `footnotes`/`m0-*`/`m1-*` 等后续批（本批先落 `block-markers` 6 条；`syntax-coverage.md` 的 43 条是矩阵条目数，不是 e2e 条数）。
- **配置**：`playwright.smoke.config.ts` 扩为 **20 文件 73 条**（43＋30）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **23 文件 89 条**。`--list`：smoke `Total: 73 tests in 20 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **为何进快腿**：6 个 spec 都不重（无 5,000 块/长循环/长等待）；按旧仓同类 spec 单条约 1–2s 估，30 条约 0.5–1m；快腿 73 条约 2m，仍远低于 15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 73 条；`browser-smoke-heavy` 仍待 Lead 加）。
- **静态核对（只证选择器/桥/键位在新仓存在，不等于绿）**：`all-syntax` 的 `.md-table`/`.katex`/`.md-diagram[data-md-state="ready"]`/`img.md-image`/`.md-entity`/`.cm-md-link-def--hidden`；`table-overflow` 的 `.md-table--scroll`/`.md-table__grid`/`.app__body`/`.cm-scroller`；`m1-272` 的 `find-replace`/`.md-find-panel`/`.md-find-replace`/`.md-find-query`/`overflow-more`/`data-overflow-item`；`outline` 的 `aside.app__sidebar`/`sidebar-collapse`/`sidebar-reveal`/`outline-empty`/`.outline__tree`/`data-outline-key`＋`Ctrl+Shift+L` 侧栏键（`Ctrl+\` 已让给清除格式）；`m1-233` 的 `quick-open*` testid/`data-selected`/`data-path`/`ul[role="tree"]`/`getWorkspaceTable`/`setSearchFiles`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `all-syntax.spec.ts` → **EXIT=1，4 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 73 条。**run 11 待回填**；run 10 已由 Lead 回填并在 §4.1 第 7 条/§5 #1 记录（fast 43 + heavy 16 全绿）。
- **未验证**：本批 30 条未实跑；`all-syntax` 的 Mermaid/KaTeX/图片/DOM 断言、`table-overflow` 的几何断言、`m1-272` 的 544 窄窗、`outline` 的 localStorage 持久化与 `Ctrl+Shift+L`、`m1-233` 的最近打开/焦点 Esc 均只做了静态核对。

### 4.4 第五批（U8/U9/U18 快腿 4 文件 39 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第五批）**：`global-search`（U18，**13**）、`find`（U8，19）、`toc`（U9，4）、`m0-33-toc-in-containers`（U9，3）＝ **4 文件 39 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（＋`node:fs` 读 fixture）；**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。fixture `find-replace.md` 新仓已有且与旧仓逐字节一致。
- **`global-search` 条数订正**：旧表「旧仓条数（≈）」是字面 `test(` 计数 12；`--list` 实收 **13** 条（`for (const mode of ['light', 'dark'])` 循环参数化两条）。本仓 `--list` 也收 13 条；旧仓登记 514 vs 字面 497 的 17 条差同源（循环/参数化）。
- **`global-search` 定位**：浏览器/worker 腿回归（虚拟工作区经 `setSearchFiles` 注入；用 `setSearchDelay` 慢源测流式/取消；主题 light/dark 走设置面板 `theme-light`/`theme-dark` + `reloadApp`；跳转按路径打开 + 选区落命中区间）。**Tauri 搜索后端延后 R4-2**——本批只回归浏览器/worker 腿，不声称 Tauri 搜索已等价。
- **`find` 19 条**：M1-3 查找/替换面板契约 v1/v1.1（Ctrl+F/H、计数 x/y、全词/正则开关、非法正则 `.md-find-invalid`、渲染文本命中、表格/代码块/KaTeX 块内可达、滚动定位、焦点圈 2px、替换组 5 条 + 焦点钉）。
- **`toc` 4 条 + `m0-33` 3 条**：`[TOC]` 块替换为 `nav.md-toc`、嵌套缩进只由 padding 提供、链接颜色取 `--md-link-fg`/`--md-fg` token、点击定位；容器内 `[TOC]` 不渲染 nav（引用/列表/顶层+容器混合）。
- **配置**：`playwright.smoke.config.ts` 扩为 **24 文件 112 条**（73＋39）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **27 文件 128 条**。`--list`：smoke `Total: 112 tests in 24 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：`find` / `toc` / `m0-33` 按旧仓同类 spec 单条约 1–2s；`global-search` 含慢源 `setSearchDelay(300)`（8 文件 × 60 行 ≈ 3s 流式 + 400ms 冻结等待）与 1001 行截断档，单条约 2–4s，13 条约 30–50s。39 条约 1.0–1.5m；快腿 112 条约 3.0–3.5m，仍远低于 15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 112 条；`browser-smoke-heavy` 保持 16 条）。
- **静态核对（只证选择器/桥/键位在新仓存在，不等于绿）**：`find` 的 `.md-find-panel`/`md-find-query`/`md-find-replace`/`md-find-count`（`aria-live=polite`）/`md-find-opt`（`aria-label` 正则表达式/全词匹配、`aria-pressed`）/`md-find-prev`/`md-find-next`/`md-find-replace-one`/`md-find-replace-all`/`md-find-close`/`md-find-invalid`/`md-find-hit`/`md-find-current`；`global-search` 的 `global-search-panel`/`-input`/`-status[data-state]`/`-cancel`/`-hit[data-line]`/`-results`/`-empty`/`-truncated`/`global-search-case`/`-word`/`-regex`/`gs-group`/`gs-mark`/`Ctrl+Shift+F`；`toc` 的 `nav.md-toc[data-md-toc][data-md-toc-source]`/`.md-toc__list`/`.md-toc__link`；`m0-33` 的 `nav.md-toc`/`.cm-md-quote`/`[TOC]` 文本。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `global-search.spec.ts` → **EXIT=1，13 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 112 条。**run 11 待回填**（与第四批 30 条同批首跑；若 CI 超时/失败按日志再判）。
- **未验证**：本批 39 条未实跑；`global-search` 的 light/dark 高亮同色（依赖 `mark, .cm-md-highlight` 全局规则与 `reloadApp` 后主题保持）、慢源取消时序（旧仓曾因并行跑抖动改成 300ms 慢源）、1000 截断上限、长行截窗选区落真实 doc 偏移、`find` 的焦点圈 2px（CSSOM 辅证）与焦点钉只做了静态核对；`toc` 的 computed 颜色与嵌套 padding 同理。

### 4.5 第六批（m1-208 + U6/U7/U8/U9 快腿 8 文件 35 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第六批）**：`m1-208-in-page-anchor`（U9，4）、`m1-11-indented-code-search`（U8，5）、`m1-234-cross-doc-anchor`（U9，5）、`table-styles`（U7，2）、`footnotes`（U6，3）、`task-list`（U6，7）、`m0-29-link-label-url`（U6，3）、`m0-40-blank-line-rhythm`（U6，6）＝ **8 文件 35 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（＋`node:fs` 读 fixture）；**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。
- **fixture 迁入（`tests/manual/fixtures-0.30.0/`）**：旧仓 `HEHY/src/tests/manual/fixtures-0.30.0/` 4 件原样迁入（`cmp` 一致）：`格1-文件关联.md`、`格4-IME组合.md`、`格5-PDF导出.md`、`格6-无障碍.md`；新仓此前无 `fixtures-0.30.0/`（`tests/manual/README.md` 原只迁 1.12.2 清单）；本次按旧仓目录形状原样落 4 件，`m1-208` 判据④ 读 `../manual/fixtures-0.30.0/格6-无障碍.md`；其余 3 件本批 e2e 未用，留作后续真机/手工夹具（不删、不改）。fixture 本体零改动，`tests/e2e/m1-208-in-page-anchor.spec.ts` 原样迁入（`cmp` 一致）。
- **`m1-208` 4 条**：Ctrl+点击中文锚点 → 滚到目标标题且大致居中（`revealAnchor`）；只滚不改光标（selection/activeElement 不变）；未命中 → 状态栏「没有找到这一节：「…」」；真夹具 `格6-无障碍.md` 中文锚点 `#一级标题本篇的起点`（目标在链接上方 → 向上滚，粗滚 + 顶到上沿搭台，搭台三读数不满足报「搭台塌了」）。
- **`m1-234` 5 条**：`openDocumentWithFragment(path, fragment)` 桥（新仓 `test-bridge.ts` 已挂 `createOpenDocumentWithFragmentBridge`）；等首屏就绪再滚 + 居中；同篇再带锚只滚不改光标；脏标签只激活不覆盖、状态栏「已打开 dirty.md（这个标签有未保存的修改，先不跳到「…」）」；未命中状态栏；后台标签切回不被 M1-143 收敛循环拉回（`getScrollRestoreCounters` 装置前提）。
- **`m1-11` 5 条**：缩进代码块查找/替换（块外/围栏对照/块内活动态分母恒等/替换保缩进一步撤销/tab 伪围栏行）；fixture `indented-code-find.md` 新仓已有且与旧仓逐字节一致。
- **`table-styles` 2 条**：表格四边/对齐 computed；token 接线后表头底色 ≠ 正文、dark 覆盖换色（新仓 `themes/light.css`/`dark.css`/`widgets.css` 已接、`--md-bg-subtle`/`--md-border` 在 `:root`、`[data-theme]` 规则在 → token gate 应为 `ready`、**不 skip**；若 gate 非 ready 会按旧 spec 的 `test.skip` 条件门跳过，须在 CI 日志核对 0 skipped）。
- **`footnotes` 3 条**：编号排序（首次引用序）/定义收集（重复取首、未引用不进区、缺失定义不吞字）/文末脚注区（`section.md-footnotes`、`hr`、`ol > li`、`a.md-footnote-back`）；fixture `footnotes.md` 新仓已有且与旧仓逐字节一致。
- **`task-list` 7 条**：`.md-task-checkbox` DOM/1em 几何与正文文字中线 ≤1px/`•` 不重叠；亮暗 `accent-color` = `--md-accent`（新仓 `light #3d6a8f` / `dark #7fa5c4`）；点击写回与两步 Ctrl+Z；`[X]` 大小写往返；`Ctrl+Enter` 真键位；活动块源码态。
- **`m0-29` 3 条**：链接标签内裸 URL 不 hide、目标仍 hide、普通回归钉；**`m0-40` 6 条**：空行 12px/正文 27.2px/H1-H2 不动、点击与方向键进出、空行打字变正文高、撤销回 12px、代码块内空行 23.8px、表格行零命中（新仓 `themes` 与旧仓无差异，CSS token 同源）。
- **配置**：`playwright.smoke.config.ts` 扩为 **32 文件 147 条**（112＋35）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **35 文件 163 条**。`--list`：smoke `Total: 147 tests in 32 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：8 个 spec 均无长等待/重循环；按旧仓同类单条约 1–2s，35 条约 0.5–1m；快腿 147 条约 4–5m（当前 112 条约 3–3.5m），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 147 条；`browser-smoke-heavy` 保持 16 条）。
- **静态核对（只证选择器/桥/键位/文案在新仓存在，不等于绿）**：`m1-208` 的 `.app__statusbar`/`.cm-md-link[data-href]`/`revealAnchor`/「没有找到这一节：「…」」/`getEditorFocusDom`/`getEditorSelection`；`m1-234` 的 `openDocumentWithFragment`/`getScrollRestoreCounters`/「已打开 …（这个标签有未保存的修改，先不跳到「…」）」；`m1-11` 的 `.md-find-panel`/`.md-find-hit`/`.md-find-count`/`button.md-find-replace-one`；`table-styles` 的 `--md-bg-subtle`/`--md-border`/`[data-theme`；`footnotes` 的 `sup.md-footnote-ref`/`section.md-footnotes`/`a.md-footnote-back`；`task-list` 的 `.md-task-checkbox`/`--md-accent`/`Ctrl+Enter`；`m0-29` 的 `.cm-md-link`；`m0-40` 的 `--md-blank-line-height`/`--md-line-height`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-208-in-page-anchor.spec.ts` → **EXIT=1，4 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 147 条。**run 12 待回填**（第四/五批 69 条在 run 11 首跑；本批 35 条 run 12）。
- **未验证**：本批 35 条未实跑；`m1-208` 的 Ctrl+点击滚动/搭台三读数/只滚不改光标、`m1-234` 的 `openDocumentWithFragment` 与收敛循环、`task-list` 的 1px 几何与 accent token、`m0-40` 的空行高度、`table-styles` 的 token gate 是否 `ready`（决定是否出现旧 spec 的 `test.skip`）均只做了静态核对；`table-styles` 若 CI 出现 skipped 须按 0 skipped 门禁核对。

### 4.6 第七批（U6/U7 快腿 10 文件 34 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第七批）**：`m0-30-widget-projection-refs`（U6，3）、`m0-31-footnote-masking`（U6，1）、`m1-9-mark-highlight`（U6，**2**）、`m1-17-list-loose`（U6，**8**）、`m1-128-marker-click`（U6，3）、`m1-136-task-item-inline`（U6，4）、`m1-277-block-body`（U6，4）、`m1-284-body-indented-heading`（U6，6）、`m1-10-table-blank-line`（U7，2）、`m1-161-table-br-reconcile`（U7，1）＝ **10 文件 34 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-17` 另用 `export-html` 下载 + `DOMParser`；`m1-9` 用 `reloadApp`）；**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。
- **条数订正**：`m1-9` 旧表字面 1 → `--list` 实收 **2**（`for (const mode of [light, dark])` 循环）；`m1-17` 旧表字面 3 → `--list` 实收 **8**（2 条 px 护栏 + `for (const s of SHAPES)` 6 个形状 S1–S6，每个形状同时断编辑期行类与导出 HTML `<li>` 直属 `<p>`）；其余 8 个 spec 与字面一致。与旧仓 514 vs 字面 497 的 17 条差同源（循环/参数化）。
- **`m1-17` 依赖面**：`export-html` 下载 + 页面内 `DOMParser` 解析（浏览器 runtime `exportHtml` 非 null，已由 `m0-acceptance` 场景 7 与 `m1-288` P5 绿证）；`m1-9` 走设置面板 `theme-light`/`theme-dark` + `reloadApp`（同 `global-search` light/dark 腿）；`m1-161` 读 `.md-widget[data-md-widget="table"][data-md-widget-block]`（`widget-adapter.ts` 盖标）与行盒自校准；`m1-277`/`m1-284` 走 `format-menu`/`format-panel`/`data-format-item`/`data-format-key`（`block.body` 键位芯片 `Ctrl-0`）与 `Control+0` 真键；`m1-128` 的 `.md-marker--bullet`/`--quote` 由 `preview.ts` 按 kind 动态拼类。
- **配置**：`playwright.smoke.config.ts` 扩为 **42 文件 181 条**（147＋34）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **45 文件 197 条**。`--list`：smoke `Total: 181 tests in 42 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：10 个 spec 均无长等待/重循环（`m1-17` 6 形状含 6 次导出下载，单形状约 1–2s；`m1-9` 2 条含 2 次 reload）；34 条约 0.5–1m；快腿 181 条约 3.5–4.5m（run 11 快腿 147 条 2.9m 实测），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 181 条；`browser-smoke-heavy` 保持 16 条）。
- **静态核对（只证选择器/桥/键位/文案在新仓存在，不等于绿）**：`m0-30` `.md-table__grid`/`th.md-table__cell--head`/`a.md-link`/`title`；`m0-31` `sup.md-footnote-ref`/`section.md-footnotes`/`data-md-footnote-index`；`m1-9` `.cm-md-highlight`/`.md-table__cell mark`/`.md-html--inline mark`/`--md-highlight-bg`；`m1-17` `cm-md-list--loose`/`--tight`（`decorations.ts`）/`export-html`/`DOMParser`/`md-list-item`；`m1-128` `.md-marker--bullet`/`.md-marker--quote`（`preview.ts` 按 kind 动态拼类）/`getEditorSelection`；`m1-136` `.cm-md-strong`/`.cm-md-code-inline`；`m1-277`/`m1-284` `format-menu`/`format-panel`/`data-format-item`/`data-format-key`/`app__format-label`/`block.body` `Ctrl-0`；`m1-10` `.md-table__grid`/`tbody td`；`m1-161` `.md-widget[data-md-widget="table"][data-md-widget-block]`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-9-mark-highlight.spec.ts` → **EXIT=1，2 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 181 条。**run 12 待回填**。
- **未验证**：本批 34 条未实跑；`m1-17` 的 6 次导出 HTML 形状判定、`m1-9` 的 light/dark 三路 computed bg、`m1-161` 的行盒自校准（`|Δ实测−3×行盒| ≤0.5` 几何敏感）、`m1-284` 的 `Control+0` 键路与缩进保留、`m1-128` 的 DOM 复用断言均只做了静态核对。
- **暂缓（非不适用）**：`m1-151-seed-passthrough`（U6，2）读 `tests/manual/0.21.0-checklist.md`（旧仓历史清单，13,114 B）；新仓 `tests/manual/` 无该件，且 `tests/manual/README.md` 规则「历史版本清单（1.12.1 及以前）不迁入」；本批未越规则补历史清单，需 Lead 裁定「是否作为 e2e 夹具迁入」后再迁（§5 #13）。

### 4.7 第八批（m1-151 + U6/U7/U9 快腿 7 文件 35 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第八批）**：`m1-151-seed-passthrough`（U6，2）、`m1-286-underline`（U6，7）、`m1-287-supersub`（U6，7）、`m1-259-table-inline-edit`（U7，9）、`m1-283-table-cell-shift-enter`（U7，7）、`m1-290-cell-edit-tab-switch`（U7，2）、`m1-91-outline-worker-leg`（U9，1）＝ **7 文件 35 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-151` 另 `readFileSync('tests/manual/0.21.0-checklist.md')`；`m1-286`/`m1-287`/`m1-283` 另读 `export-html` 下载产物；`m1-259` 用 `getContextMenuAt`/`requireContextMenuBridge`；`m1-91` 用 `addInitScript` 包 `window.Worker` 做 trace，非 Electron 依赖）；**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。
- **夹具 `tests/manual/0.21.0-checklist.md`**：从旧仓 `HEHY/src/tests/manual/0.21.0-checklist.md` 原样迁入（13,114 B，`cmp` 一致）；**Lead 2026-12-22 裁定**：作为 `m1-151` 的 **e2e 夹具**原样迁入，**非验收清单**；`tests/manual/README.md` 的「历史版本清单（1.12.1 及以前）不迁入」指不另立验收清单，不禁止作为测试夹具只读引用；`tests/manual/README.md` 已按此更新。
- **基线 commit（产品码在变，必须记）**：本批 7 个 spec 与 `0.21.0-checklist.md` 从旧仓 `HEHY` @ `ff6d0453`（1.12.2）原样复制；迁移时新仓产品码 HEAD＝`1b6b638`（含 R3-14/R3-15 修复 `c360bda`/`eb9000f`：表格格内 Ctrl+S 一次保存、Ctrl+/ 切源码不丢最后一行；以及 R3-16 票面）。**run 13 实际跑的基线以 Lead dispatch 的 head 为准**；若之后 `packages/editor-core`/`apps/desktop/src` 继续变化，读数归因以该 head 为界（不把不同产品码的绿混记）。
- **与 R3-14/R3-15 的潜在冲突面（不改产品码、旧断言原样）**：`m1-259`/`m1-283`/`m1-290` 涉及表格格内编辑；R3-14/R3-15 只**新增**保存前/Ctrl+/ 前 `flushActiveTableCellEdit`（无未提交编辑时 no-op；旧断言路径未改）。静态核对未见与旧断言冲突；**须 run 13 实跑确认**；若 run 13 红，按「新行为 vs 旧断言」报告 Lead 复判，不放宽断言、不改产品码。R3-14/R3-15 自身的浏览器腿 e2e（格内 Ctrl+S 一次落盘、格内 Ctrl+/ 切源码不丢字）是**新写**（旧 122 spec 无对应），不在本批迁移范围，见 §5 #15。
- **配置**：`playwright.smoke.config.ts` 扩为 **49 文件 216 条**（181＋35）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **52 文件 232 条**。`--list`：smoke `Total: 216 tests in 49 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：35 条按旧仓同类单条约 1–2s；`m1-259` 9 条含右键菜单坐标交互、`m1-283` 7 条含导出下载、`m1-286`/`m1-287` 各含导出下载，估合计 0.6–1.2m；快腿 216 条约 4.5–5.5m（run 11 快腿 147 条 2.9m 实测），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 216 条；`browser-smoke-heavy` 保持 16 条）。
- **静态核对（只证选择器/桥/键位/文案在新仓存在，不等于绿）**：`m1-151` `md-task-checkbox`/`data-md-marker-checked`/`getBuildPhaseStats`/`stateCreate`/`docMaterialize`（`document-sessions.ts`/`preview.ts`）；`m1-286`/`m1-287` `format-menu`/`format-panel`/`data-format-item`/`format.underline`/`format.superscript`/`format.subscript`/`.cm-md-sup`/`.cm-md-sub`/`.cm-md-strike`/`export-html`/`md-sup`/`md-sub`；`m1-259` `getContextMenuAt`/`requireContextMenuBridge`/`table.md-table__grid`/`textarea.md-table-cell-editor`；`m1-283` 同格内面 + `export-html` + `.cm-content` 合成 keydown；`m1-290` `.tab__label`/`.tab--active`/`tabButton`/`table.md-table__grid`/`textarea.md-table-cell-editor`；`m1-91` `OutlineWorker`（`App.tsx` `new OutlineWorker()`，`createWorker` 仅 `typeof Worker !== 'undefined'`）/`outline-worker-death`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-91-outline-worker-leg.spec.ts` → **EXIT=1，1 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 216 条。**run 13 待回填**。
- **未验证**：本批 35 条未实跑；`m1-259`/`m1-283`/`m1-290` 在 R3-14/R3-15 修复后的行为兼容性（待 run 13 复跑）；`m1-286`/`m1-287` 的导出 HTML 断言、`m1-259` 的右键坐标面、`m1-151` 的 `stateCreate=1`/`docMaterialize=0` 装置窗口、`m1-91` 的 worker 回包（dev 腿，Vite worker 解析条件）均只做了静态核对。

### 4.8 第九批（R3-14/15 新写 4 条 + U7/U10/U11 旧 spec 8 个 20 条；待 CI 首跑）

- **A. 新写 `tests/e2e/r3-14-15-table-cell-flush.spec.ts`（4 条；非旧 122 spec 迁移；Lead 2026-12-22 裁定同意新写）**：
  - 腿① R3-14：格内输入未提交 → **一次** `Ctrl+S` 落盘即含新值（`download` 读回字节不含旧值）＋ flush 写回 doc＋标签不脏＋状态栏「已下载到默认下载目录：格内保存.md」＋保存后仍在格内编辑态且焦点在格内；
  - 腿② R3-15：格内输入未提交 → `Ctrl+/` 切源码：doc 含新值、DOM 露出 `| --- |`、表格 widget 退场、格内编辑面摘除；再 `Ctrl+/` 切回 hybrid：表格恢复渲染、编辑态不复活、doc 一致、分隔行不可见；
  - 腿③ R3-14 导出：格内输入未提交 → `Ctrl+Shift+E` 导出 HTML 含新值（不含旧值）＋ flush 写回 doc＋导出后仍在格内编辑态；
  - 腿④ R3-14 不回归：表格外 `Ctrl+S` 一次保存改动后的文本。
  - 装置：`?e2e=1` 浏览器 runtime；`openTab(name, doc, '/docs/<name>')` 给 pathHint 后 `Ctrl+S` 走 `saveFile` 无 handle → 降级下载（与 `save-as.spec.ts`/`m0-acceptance` 场景 6 同链）；导出 `download` 读 HTML 字节（m1-286/m1-287 同款）；`expect.poll` 等落定、`Promise.all` 并发等 download 事件、无固定 sleep；前置断言钉住「输入后 doc 仍是旧值」才是真现场；`suggestedFilename()` 不参与断言（本容器恒报 `download`）。
  - 对照 Frontend 单测 `apps/desktop/src/App.table-edit-save.test.tsx`（R3-14/R3-15 jsdom 腿，4 条）语义一致；本文件是其在真浏览器的行为验证。
  - **基线**：修复 `c360bda`（flush＋保存/模式重配前 flush）/`eb9000f`（导出前 flush）；迁移/新写时产品码 HEAD `1b6b638`（含 `c360bda`/`eb9000f`）。run 13/14 实际基线以 Lead dispatch 的 head 为准。
- **B. 原样迁入 8 个旧 spec（20 条，`cmp` 一致，只依赖 `./bridge`；`table-cell-*` 另依赖 `./cell-editor` 原样迁入）**：
  - `m1-239-image-resize-persist`（U10，3；data URI 自足，拖角→`=W`→重开仍缩放，`[data-md-resize-handle]` 在 `preview-image-resize.ts`）；
  - `table-cell-format-menu`（U7，1；命令栏「格式」在格内编辑时七步真手势腿）；
  - `table-cell-inline-format`（U7，4；3 条键路 + 1 条菜单意图通道：`addInitScript` 只挂只带 `appMenu` 的 `window.host` 桩把 `onRequested` 监听器存 `window.__e2eMenuPush`，`hasNativeFiles()` 只看 `files` 不因此切 Electron 适配器——与 m1-208 判定相同：**非 Electron 依赖**）；
  - `m0-35-active-table-visual`（U7，1；活动表格 cell computed 样式 strong/code/strike + `page.screenshot('/tmp/...')` 存证——截图存 `/tmp` 与报告 attach，非像素基线，CI 可跑）；
  - `m1-264-fenced-menu`（U11，3；围栏代码块右键菜单收敛，桥 `getContextMenuAt` 真通道）；
  - `m1-281-code-block-key`（U11，3；`Ctrl+Shift+K` 插空围栏/包选区/不删整行）；
  - `m1-237-code-copy`（U11，3；代码块复制键布局/剪贴板/选区不变；用 `navigator.clipboard.readText()`，config 已授 `clipboard-read`/`clipboard-write`）；
  - `m1-97-code-lang-frame-gate`（U11，2；code-lang 徽标帧级门）。
  - 合并 4 文件同时迁入：`tests/e2e/cell-editor.ts`（旧仓 `HEHY/src/tests/e2e/cell-editor.ts` 原样复制，`cmp` 一致；`table-cell-format-menu`/`table-cell-inline-format` 共同 import）。
- **静态核对（只证选择器/桥/键位/文案存在，不等于绿）**：`r3-14-15` 的 `table.md-table__grid`/`textarea.md-table-cell-editor`/`.app__meta`/`download` 事件/`Control+s`/`Control+Shift+E`（App 窗口 keydown `key==='e' && shiftKey`）/`Control+/`（App 窗口 keydown `key==='/'`；CM 无 `Mod-/` 键绑定）/`flushActiveTableCellEdit`（`App.tsx` saveById/exportActive + `MarkdownEditor.tsx` reconfigure；`getText()` 读 CM6 真值）；`m1-239` `[data-md-resize-handle]`/`img.md-image`/`=W` 注记（`preview-image-resize.ts`）；`table-cell-*` `./cell-editor` 存在、`data-testid="format-panel"`/`format-menu`/`appMenu` 桥（`readHostBridge()?.appMenu`）；`m0-35` `.cm-md-strong`/`.cm-md-code-inline`/`.cm-md-strike`；`m1-264`/`m1-259` 同款 `getContextMenuAt`；`m1-281` `Ctrl-Shift-k`（`commands.ts:963`）；`m1-237` `navigator.clipboard.readText` + `clipboard-read` 权限；`m1-97` code-lang 徽标（`md-code-block`/`cm-md-code-block`）。
- **配置**：`playwright.smoke.config.ts` 扩为 **58 文件 240 条**（216＋24：R3-14/15 4 + 旧 spec 20）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **61 文件 256 条**。`--list`：smoke `Total: 240 tests in 58 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：24 条约 0.4–1.0m（`r3-14-15` 4 条各含 1 次下载/切换、`table-cell-*` 真手势、`m1-239` 拖拽、`m1-264` 右键坐标）；快腿 240 条约 5.5–6.5m（run 11 快腿 147 条 2.9m 实测），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 240 条；`browser-smoke-heavy` 保持 16 条）。
- **run 12 首跑与装置订正（51043398803，head `0d13352`；`browser-smoke` 238 passed / 2 failed（5.5m）＋ `browser-smoke-heavy` 16 passed）**：
  - 238 绿含：第七批 34、第八批 35（`m1-259`/`m1-283`/`m1-290` 在 R3-14/R3-15 修复后的产品码上首跑绿，无旧断言冲突）、第九批旧 spec 20、以及此前各批；**两红都在新写 `r3-14-15-table-cell-flush`（4 条中 2 条：R3-14 Ctrl+S 1.2s 绿、R3-14 导出 1.7s 绿；R3-15 16.4s 红、表格外 Ctrl+S 1.3s 红）**。
  - **红① R3-15 行 153「切回 hybrid 表格恢复渲染」：`.cm-content table.md-table__grid` 15s 为 0**——**装置问题（非产品回归）**：测试切回前 `click('.cm-content')` 把光标点进表格块；hybrid 下**活动块显示源码**，表格块活动时按源码态显示、不出 widget，这是旧行为（`m1-236` 的「光标放尾段」、`m1-290`/`cell-editor` 的 `leaveTable` 同口径；`preview.source-mode-cell-edit` 只钉重配契约）。**订正**：切回前先点表格外首行（前置段落 `.cm-line` first）再 `Ctrl+/`，表格是非活动块 → 恢复 widget。断言未放宽：仍断 `grid=1`、`CELL_EDITOR=0`（编辑态不复活）、`doc=EDITED`、`SOURCE_MARK` 不在 `.cm-content`。
  - **红② R3-14 行 185「键入应进 doc」：Expected `${DOC}尾注`，实际 `${DOC}\n尾注`**——**期望没算 M1-10 旧行为**：`Control+End` 落在表末行下方紧贴空行（`DOC` 以 `\n` 结尾），输入正文首字符前 `table-blank-line.ts` 自动补一个空行（防 GFM 把紧贴表格的正文行吸成 tableRow；与 `m1-10` 的 `DOC + '\n\n正文'` 同型）。**订正**：期望改为 `DOC + '\n尾注'`；**保存断言未放宽**（仍断 `saved === 当前正文 === expected`、`doc` 保存后不变、标签不脏）。
  - 结论：两红均为新写 spec 的装置/期望问题，**不改产品码**、不放宽保存/渲染断言；订正后待 **run 13 复跑 256 条**（240 smoke + 16 heavy）。run 12 日志 `/tmp/run12-fast.log`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `r3-14-15-table-cell-flush.spec.ts` → **EXIT=1，4 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 240 条。**run 12 已回填（238 绿 / 2 红，装置订正）；run 13 复跑 256 条待回填**。
- **未验证**：本批 24 条未实跑；`r3-14-15` 的下载事件/状态栏文案/焦点保持、`table-cell-format-menu` 七步真手势、`table-cell-inline-format` 的 `appMenu` 桩通道、`m1-239` 拖拽几何、`m1-237` 剪贴板读回、`m1-264` 右键坐标面均只做了静态核对；`r3-14-15` 与 `m1-259`/`m1-283`/`m1-290` 同一表格格内编辑面，按同一基线与 run 13/14 复跑口径登记。

### 4.9 第十批（U2/U9/U10/U12/U13 快腿 10 文件 23 条；待 CI 首跑）

- **范围（2026-12-22，R3-9 第十批）**：`m1-28-math-error-no-html`（U12，2）、`m1-30-list-then-math-block`（U12，3）、`m1-147-mermaid-skeleton-height`（U13，1）、`m1-63-mermaid-export-live-dom`（U13，2）、`mermaid`（U13，2）、`m1-146-image-placeholder`（U10，5）、`m1-162-image-first-render-jump`（U10，2）、`m1-92-image-load-fail`（U10，1）、`m1-61-image-ctrl-open`（U10，2）、`m1-236-source-mode`（U15，**3**）＝ **10 文件 23 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-147` 另依赖 `./theme-audit` 原样迁入；`mermaid` 读 fixture `tests/fixtures/markdown/mermaid-widget.md`，新仓已有且与旧仓逐字节一致；`m1-146`/`m1-162` 用 `page.route` 假主机 `https://img.example.test`，新仓 `index.html` CSP `img-src 'self' data: https: md-asset:` 已放行 https；`m1-63`/`mermaid` 读导出下载/file fixture；`m1-28`/`m1-30` 不涉 host）＝ **无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。
- **条数订正**：`m1-236` 旧表字面 3 → `--list` 实收 **3**，一致（表已写 3；§5 #2 候选列表曾把 5 条写混，以 `--list` 实收 3 为准）；其余 9 个与字面一致。
- **基线**：迁移时 HEAD `76ede24`（产品码最新为 R3-14/R3-15 修复 `eb9000f`/`c360bda`；与第八/九批同基线；R3-10 的 `v2.0.0-beta.1-r2` 为 run 12 产物，其发布物未碰）；run 14 实际基线以 Lead dispatch 的 head 为准。
- **`m1-236` 与活动块=源码语义（旧行为，勿误判）**：`openWithDoc` 把光标放尾段（`尾段。` 行）再断 hybrid 下 `# 源码模式标题` 不可见与 `.cm-md-h1`/`.cm-md-strong` 在场——因为**活动块显示源码**、非活动块才渲染；切回 hybrid 时用 `page.locator('.cm-md-h2').count() > 0`（长文档视口内非活动 h2）判恢复，并非「切回后表格不恢复」的形态。与 r3-14-15 行 153 的误判同源，本次已按旧行为原样迁入、**未改断言**。
- **静态核对（只证选择器/桥/属性存在，不等于绿）**：`m1-28` `.md-math--error`/`.md-math-error__source`/`.md-math-error__summary`/`data-md-state`；`m1-30` `.katex-display`/`.cm-content`；`m1-146` `.md-widget[data-md-widget="image"][data-md-widget-block]`（`widget-adapter.ts` 盖 `data-md-widget=kind`/`data-md-widget-block`）/`.md-image--unresolved`/`a.md-image-src`/`img.md-image`/`loading="lazy"`；`m1-162` 同款 + 行盒自校准；`m1-92` 同源 404；`m1-61` `data-md-src`/`img.md-image`/`data-md-kind`；`mermaid`/`m1-147`/`m1-63` `.md-widget--mermaid`/`.md-diagram[data-md-state="ready"]`/`.md-diagram--error`/`.md-diagram__skeleton`/`svg style`/`data-md-key`；`m1-236` `view-menu`/`view-source-mode`/`role="menu"`/`aria-checked`（`OverflowMenu.tsx` `role="menuitemcheckbox"`）。
- **配置**：`playwright.smoke.config.ts` 扩为 **68 文件 263 条**（240＋23）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **71 文件 279 条**。`--list`：smoke `Total: 263 tests in 68 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：23 条含 mermaid 懒加载（`m1-63` 2 条 + `mermaid` 2 条 + `m1-147` 1 条 ≈ 0.6–1.2m；`m1-63` 仍留 fast 并受 120s test timeout 保护）、图片占位/跳幅几何（`m1-146` 5 条 + `m1-162` 2 条 ≈ 0.3–0.6m）、其余 ≈ 0.2–0.4m；快腿 263 条约 6–7.5m（run 12 快腿 240 条 5.5m 实测），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 263 条；`browser-smoke-heavy` 保持 16 条）。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-28-math-error-no-html.spec.ts` → **EXIT=1，2 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 263 条。**run 13 先验订正后 256 条（上一批）；第十批 23 条待 run 14 回填**。
- **未验证**：本批 23 条未实跑；`m1-63`/`mermaid` 的真 mermaid 出图与导出内联 SVG、`m1-146`/`m1-162` 几何与 `page.route` 闸门、`m1-61` 的 `defaultPrevented` 差分、`m1-236` 的长文档滚动锚定（±1 段）与菜单勾选态、`m1-28` 的真 KaTeX ParseError 路径均只做了静态核对。

### 4.10 第十一批（U2/U14/U15 快腿 8 文件 35 条；待 CI 首跑；CI 阻塞中）

- **CI 阻塞（2026-12-22，Lead 记录 `docs/status/m3-ci-blocker.md`）**：run 13（`51049432312`）与 run 14（`51050601488`）**全部 job 秒败**（`runner_id 0`、`steps: []`、无日志 `BlobNotFound`；疑 GitHub Actions 账单/额度或账号级限制，非代码/工作流问题——同一 `ci.yml` 在 run 12 正常）。**run 13（订正后 256 条）与 run 14（279 条）未执行**；**run 15 待 CI 恢复回填**；**未验证累积**：第七批 34 条（run 12 已绿）、第八/九批（run 12 部分绿）、`r3-14-15` 订正 2 条、第十批 23 条、第十一批 35 条均待 CI；**不伪造 CI 绿**。
- **范围（2026-12-22，R3-9 第十一批）**：`m1-231-settings-font-size`（U15，5）、`m1-94-view-menu`（U2，8）、`m1-289-select-format-text`（U2，5）、`m1-275-format-highlight`（U2，3）、`m1-276-format-clear`（U2，4）、`m1-279-typora-keys`（U2，2）、`m0-27-html-merge-code`（U14，4）、`m0-37-html-fence-code`（U14，4）＝ **8 文件 35 条**；均原样迁入（`cmp` 一致），只依赖 `./bridge`（`m1-231` 另用 `addInitScript` 预置 localStorage `hehymd:settings:v1` 首启一次，非 Electron 依赖；`m1-231` 的 `stored()` 读设置 localStorage；其余不涉 host/`readFileSync`/`page.route`）。**无 Electron/`window.host`/WCO/像素依赖**，本批无新增「不适用」。
- **`m1-231` 与设置/主题/Tauri 桥语义**：走设置面板 `font-size` 控件与 `theme-dark`/`theme-light` 按钮（`?e2e=1` 浏览器 runtime 的 localStorage 后端）；断言落在 `.cm-content` computed `font-size` 与版心 `--editor-measure` 42.5em（默认皮 outlook 16px/680px、20px/850px、24px/1020px）；v2 旧文件迁移（fontSize 15 → 16、版本 2→3）按旧口径；**浏览器后端迁移不回写原始字节**（`expect((await stored(page)).version).toBe(2)` 后再触发一次设置写入才升 3）——与旧 spec 一致，未改断言。新仓 `local-settings.ts` `SETTINGS_STORAGE_KEY = 'hehymd:settings:v1'`、`packages/host/src/settings.ts` `SETTINGS_VERSION = 3`/`DEFAULT_EDITOR_FONT_SIZE` 已对齐。
- **`m1-94` 与视图菜单/主题**：新仓 `view-menu`/`view-source-mode`/`view-focus-mode`/`view-typewriter-mode` 在 `App.tsx` 的 `viewMenuEntries`（源码/专注/打字机三项，`OverflowMenu.tsx` `role="menuitemcheckbox"`+`aria-checked`+`.app__overflow-check`）；`F8`/`F9` 在 App 窗口 keydown 早退前接；按钮本体无模式镜像（`aria-checked` 不挂、`.app__overflow-check` 0 个）——旧行为原样，未改断言。
- **`m1-275`/`m1-276`/`m1-289`/`m1-279-typora-keys` 与命令面**：新仓 `editor-command-menu.ts` 有 `format.highlight`/`format.clear`/`format.selectFormatText`/`format.comment`/`insert.table` 与 `block.body` 等；`commands.ts` 对应命令在；`format.clear` 键位 `Ctrl-\`（旧 spec 逐字）、`Ctrl-t`/`Alt-Shift-5` 键路按旧行为。
- **`m0-27`/`m0-37` 与 HTML 块**：新仓有 `md-html`/`html-block` 相关渲染（`packages/editor-core`/`widgets`）；两 spec 不读 fixture 文件（m0-27 fixture 写死进用例；m0-37 自备文档），`README` 口径七步/主题 computed 按旧行为；`md-html`/`data-md-kind` 在。
- **配置**：`playwright.smoke.config.ts` 扩为 **76 文件 298 条**（263＋35）；`playwright.heavy.config.ts` 保持 **3 文件 16 条**；两档合计 **79 文件 314 条**。`--list`：smoke `Total: 298 tests in 76 files`、heavy `Total: 16 tests in 3 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：35 条按旧仓同类单条约 1–2s，`m1-94` 8 条含 3 次 reload/窄窗量测、`m1-231` 5 条含 3 次 reload、其余为菜单/键路/HTML 块；35 条约 0.7–1.4m；快腿 298 条约 6.5–8.5m（run 12 快腿 240 条 5.5m 实测），仍 <15 分钟。**未改 `ci.yml`**（`browser-smoke` 直接收 298 条；`browser-smoke-heavy` 保持 16 条）。
- **静态核对（只证选择器/桥/键位/文案存在，不等于绿）**：`m1-231` `data-testid="font-size"`/`settings-panel`/`theme-dark`/`local-settings.ts`/`SETTINGS_VERSION`；`m1-94` `view-menu`/`view-source-mode`/`view-focus-mode`/`view-typewriter-mode`/`overflow-more`/`role="menuitemcheckbox"`/`aria-checked`/`.app__overflow-check`；`m1-289`/`m1-275`/`m1-276`/`m1-279-typora-keys` `format-menu`/`format-panel`/`format.highlight`/`format.clear`/`format.selectFormatText`/`insert.table`/`.cm-md-highlight`/`.cm-md-strong`；`m0-27`/`m0-37` `md-html`/`data-md-kind`/`export-html`/`theme-dark`/`theme-light`。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-94-view-menu.spec.ts` → **EXIT=1，8 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 298 条。**run 15 待回填**（run 13/14 因 CI 阻塞未执行）。
- **未验证**：本批 35 条未实跑；`m1-231` 的版心绝对量/迁移/reload、`m1-94` 的窄窗 keep 与 3 次 reload 持久化、`m1-289`/`m1-275`/`m1-276`/`m1-279` 的命令面与键路、`m0-27`/`m0-37` 的 HTML 块呈现均只做了静态核对；**CI 恢复后 run 15 先验第十一批 35 条并回填 run 13/14**。

### 4.11 第十二批（U2/U3/U10/U14/U15/U17 快腿 12 文件 62 条 + m1-143 heavy 3 文件 4 条；待 CI 首跑；CI 阻塞中）

- **CI 阻塞（2026-12-22，`docs/status/m3-ci-blocker.md`）**：run 13/14/15 均**全部 job 秒败**（`runner_id 0`、无 steps；疑 GitHub Actions 账单/额度），**run 13/14/15 未执行**；**run 16 待 CI 恢复回填**；**未验证累积**（第七批起 69+ 条未跑/待复跑）；不伪造 CI 绿。
- **范围（2026-12-22，R3-9 第十二批）**：快腿 **12 文件 62 条**：`m1-285-comment`（U14，5）、`html-blocks`（U14，10）、`m1-86-focus-mode`（U15，5）、`m1-87-typewriter-mode`（U15，6）、`m1-152-close-confirm`（U17，8）、`m1-168-tab-close`（U3，7）、`images`（U10，3）、`m1-90-asset-url-docpath`（U10，4）、`m1-271-format-menu`（U2，5）、`m1-125-theme-widgets`（U15，6）、`m1-202-settings-panel-fit`（U15，2）、`m1-125-theme-tab-restore`（U15，1）；heavy **3 文件 4 条**：`m1-143-delta-invariance`（1）、`m1-143-reload-scroll-top`（1）、`m1-143-tab-switch-large-doc`（2）。
- **`m1-271` 仅 import 路径适配（Lead 2026-12-22 裁定；非原样 `cmp`）**：旧 `import { COMMAND_MENU_GROUPS } from '../../apps/desktop/src/renderer/src/services/command-groups'` → 新 `from '../../apps/desktop/src/shared/editor-command-menu'`（旧文件在新仓不存在；新仓同名导出 `COMMAND_MENU_GROUPS` 在 `editor-command-menu.ts:157`）。diff 仅此一行（已用 sed 回代验证），其余逻辑/断言一字未改。
- **m1-143 进 heavy 的理由**：`m1-143-tab-switch-large-doc` 用真实 5000 块档、单条 `test.setTimeout(300_000)`；`m1-143-delta-invariance`/`reload-scroll-top` 同族大文档/滚动装置（同一 `scroll-restore` 契约），按 heavy 档同跑（`browser-smoke-heavy` 现 6 文件 20 条）；快腿 88 文件 360 条仍 <15 分钟（估 7–9m）。
- **静态核对（只证选择器/桥/键位/文案存在，不等于绿）**：`m1-285` `format-menu`/`format-panel`/`format.comment`/`<!--`/`export-html`；`html-blocks` `.md-html`/`data-md-kind`/`export-html`（fixture `html-blocks.md` 新仓已有且逐字节一致）；`m1-86` `.md-focus-dim`/F8/`view-focus-mode`；`m1-87` F9/`.cm-line`/`.cm-content`；`m1-152`/`m1-168` `close-confirm`/`close-confirm-*`/`[role="alertdialog"]`（新仓 9/5 处命中）；`images`/`m1-90` `img.md-image`/`.md-image-src`/`.md-image--unresolved`/`data-md-src`；`m1-271` `COMMAND_MENU_GROUPS`（`editor-command-menu.ts`）；`m1-125-theme-widgets` 读的 4 个源码文件与旧仓 `cmp` 一致、`theme-audit.ts` 已迁；`m1-202` `settings-panel`；`m1-125-theme-tab-restore` `all-syntax.min.md` fixture 一致。
- **配置**：`playwright.smoke.config.ts` 扩为 **88 文件 360 条**（298＋62）；`playwright.heavy.config.ts` 扩为 **6 文件 20 条**（16＋4：`m1-143-*` 3 文件 4 条）；两档合计 **94 文件 380 条**。`--list`：smoke `Total: 360 tests in 88 files`、heavy `Total: 20 tests in 6 files`（均 EXIT=0）；`tsc -p tsconfig.json --noEmit` EXIT=0。
- **耗时估**：快腿 62 条按 run 12 实测均 1.34s/条 ≈ 85–100s，加 `m1-87`/`m1-152`/`m1-168`/`m1-125-theme-widgets` 的 reload/主题/交互余量 ≈ 1.8–2.8m；快腿 360 条约 7.5–9.5m（run 12 快腿 240 条 5.5m 实测），仍 <15 分钟；heavy 20 条 ≈ 2.4m + m1-143 大文档（300s 单条上限）估 3–6m，仍 <20 分钟 job timeout。**未改 `ci.yml`**。
- **Pod 实测（不伪造绿）**：Pod 无 Chromium；单 spec 实跑 `m1-271-format-menu.spec.ts` → **EXIT=1，5 failed**（`browserType.launch: Executable doesn't exist ...`）；未跑全量 360 条。**run 16 待回填**。
- **未验证**：本批 66 条（快腿 62 + heavy 4）未实跑；`m1-271` 仅 import 路径适配后是否与旧断言完全等价（其余 4 条同文件）、`m1-152`/`m1-168` 的 alertdialog 面、`m1-125-theme-widgets` 的源码断言与负控、`m1-143` 的 5000 块大文档滚动、`html-blocks` 10 条、`m1-87` 布局 rect 均只做了静态核对。

## 5. 待验证 / 阻塞（不代填）

| # | 项 | 状态 | 归属 / 下一步 |
|---|---|---|---|
| 1 | 本仓 U5 第三批 34 条（`m1-288` 5、`m1-39` 1、`m1-99-extreme` 2、`m1-99-viewport` 4、`m1-103-build-scope` 13、`m1-103-load-frame-readout` 1、`m0-acceptance` 8） | **run 9：33 绿 / 1 红**（红＝`m1-99-extreme` ④ 装载腿，立即快照 0 帧，采样窗竞态 §4.1）；**run 10（51022181479，head `f915069`）订正后转绿：fast 43 passed（1.0m）＋ heavy 16 passed（2.4m）；`m1-99` ④ 读数 immediate 0／duringLoad 1／quiet 0，loadMs 262**；Pod 无 Chromium（单 spec 实跑 EXIT=1，5 failed：`browserType.launch: Executable doesn't exist ...`） | 已闭环（run 10 全绿）；回填逐条耗时见 §4.1 |
| 2 | 本仓 24 个待补 spec（U5 已收口：16 个旧 spec 已有等价；第四批 6、第五批 4、第六批 8、第七批 10、第八批 7、第九批 8、第十批 10、第十一批 8、第十二批 15 已落） | **待补**：其余域按 R3-2..R3-8 落地后分批迁移/重写；下一批候选＝U10 `m1-83-drag-image`（5）/`m1-84-drop-attachment`（5）/`m1-82-paste-image`（4）/`m1-278-insert-image`（4）/`m1-72-remote-image-proxy`（2）/`m1-70-image-export`（1）/`m1-73-export-image-spacing`（1）、U2 `context-menu`（5）/`m1-54-rendered-inline-contextmenu`（2）/`m1-54-openlink-host-input`（1）/`m1-273-efficiency-guide`（4）/`m1-51-overflow-menu`（5）/`m1-279-real-key-forensic`（4，取证腿可能红）、U15 `m1-95-typewriter-margin`（8）/`settings`（9）、U3 `tabs`（11）/`save-as`（3）/`save-failure`（3）、U17 `m1-25-beforeunload`（2）、U6 `frontmatter-warning`（4）、U15 `about-release-render`（3，import 新仓 `shared/release-notes` 在但内容为 2.0.0-beta.1 发布说明，旧断言可能需核对）、U4 `i7-file-tree-crud`（3，归 R4-1）、像素 `m1-0-visual-capture`（11）/`m1-221-chrome-two-tier-pixels`（4，像素/视觉清单单独收口候选） | R3-2..R3-8、R3-9；不一次全量倾泻；**CI 阻塞中，先迁后验证** |
| 3 | 旧仓 514 vs 字面 497 | 差 17 条（循环/参数化） | CI/旧仓 `--list` 复核；本 Pod 未跑旧仓 `--list`（旧仓无 `node_modules`，`@playwright/test` 不可解析） |
| 4 | 旧仓 6 个不适用文件（25 条） | **不适用**（Electron WCO/Mica/菜单栏/像素基线） | R3-1/R3-8/R3-9 重做；不把旧断言硬搬 |
| 5 | R3-1/R3-7/R3-8/R3-9 在途（R3-2..R3-6/R3-11/R3-12 done） | 本仓 UI 等价覆盖在 R3-1/R3-7/R3-8 落地后才有可核读数 | 按 M3-scope §6 分波 |
| 6 | 视觉存证（`m1-0-visual-capture` 11 面 × 明暗） | **待补**（R3-9 后段；Pod 无 Chromium） | 按 Tauri/WebView 重拍；见 `m3-visual-diff.md` |
| 7 | 旧仓 `m0-acceptance` 八场景 | **已有等价（浏览器腿）**，8 条原样迁入、**run 9 已绿 8/8（10.7s）**；**Tauri 真机专属面未覆盖**：原生文件夹选择器、原生另存为对话框（`host_files_save_html`）、重载后内容仍在/journal 恢复、自动保存真盘写回 | 浏览器腿＝CI `browser-smoke`；真机面＝R3-10 真机验收 + R4-1 记账（见 §3 末说明） |
| 8 | 第三批重腿与 CI 15 分钟余量 | **run 9 实测**：59 条 3.3m（重腿 ~2.1m：`m1-103-build-scope` 118.0s、`m1-99-extreme` 8.4s、`m1-103-load-frame-readout` 4.2s；快腿 ~1.1m）；**已拆重腿**到 `playwright.heavy.config.ts`；**run 10 实测**：fast 43 passed（1.0m）＋ heavy 16 passed（2.4m），`browser-smoke-heavy` job 已由 Lead 加 `75b04c0`；第四批后 smoke 73/20 + heavy 16/3＝89/23；**第五批后 112/24 + 16/3＝128/27**；**第六批后 147/32 + 16/3＝163/35**；**第七批后 181/42 + 16/3＝197/45**；**第八批后 216/49 + 16/3＝232/52**；**第九批后 240/58 + 16/3＝256/61**；**run 12（51043398803，head `0d13352`）实测**：browser-smoke **238 passed / 2 failed（5.5m）** ＋ heavy **16 passed**；**第十批后 smoke 263/68 + heavy 16/3＝279/71**；**第十一批后 smoke 298/76 + heavy 16/3＝314/79**；**第十二批后 smoke 360/88 + heavy 20/6＝380/94**（估快腿 360 条约 7.5–9.5m，仍 <15 分钟；heavy 20 条约 3–6m） | run 10/11 已闭环；run 12 首跑 238 绿 / 2 红（装置已订正）；**run 13/14/15 因 CI 阻塞未执行；run 16 验证第十二批 66 条** |
| 9 | `m1-99-extreme` ④ 采样窗订正后的实跑 | **run 10 已验证绿**：`m1-99-extreme` ④ 5.3s；`QA-READOUT`：`immediateSyntaxReadyFrames 0`／`immediateHighlightInitiated 2`／`syntaxReadyFramesDuringLoad 1`／`highlightInitiatedDuringLoad 4`／`syntaxReadyFramesInQuietWindow 0`／`loadMs 262`——立即快照 0 帧、等待后 1 帧、静置 0 帧，采样窗诊断被 run 10 直接验证；判据 1/2/3 未改 | 已闭环；见 §4.1 第 7 条 |
| 10 | 第四批 U6/U7/U8/U9/U18 快腿 6 文件 30 条 ＋ 第五批 U8/U9/U18 快腿 4 文件 39 条 ＋ 第六批 U6/U7/U8/U9 快腿 8 文件 35 条 | **run 11（51030188802，head `6c0f038`）已全绿**：browser-smoke 147 passed（2.9m）＋ browser-smoke-heavy 16 passed（2.4m）＝ 163 条；第四/五/六批 104 条首跑全绿、0 skipped；`table-styles` 条件门绿 | 已闭环（run 11）；逐条读数见 §4.1/§4.3–§4.5 与 run 11 日志 |
| 11 | `m1-208-in-page-anchor`（U9，4 条）+ `tests/manual/fixtures-0.30.0/` | **已迁入并转绿**：fixture 4 件原样迁入（`cmp` 一致）；spec 原样迁入（`cmp` 一致）；run 11 随第六批全绿 | 已闭环 |
| 12 | 第七批 U6/U7 快腿 10 文件 34 条（`m0-30` 3、`m0-31` 1、`m1-9` 2、`m1-17` 8、`m1-128` 3、`m1-136` 4、`m1-277` 4、`m1-284` 6、`m1-10` 2、`m1-161` 1） | **run 12（51043398803，head `0d13352`）已绿**（含在 238 passed 中） | 已闭环 |
| 13 | `m1-151-seed-passthrough`（U6，2 条）+ `tests/manual/0.21.0-checklist.md` | **已迁入（run 13 待首跑）**：Lead 2026-12-22 裁定「作为 e2e 夹具原样迁入、非验收清单」；夹具 13,114 B 从旧仓原样迁入（`cmp` 一致）；spec 原样迁入（`cmp` 一致）；`tests/manual/README.md` 已注明；Pod 无 Chromium 未实跑 | run 13 回填 |
| 14 | 第八批 U6/U7/U9 快腿 7 文件 35 条（`m1-151` 2、`m1-286` 7、`m1-287` 7、`m1-259` 9、`m1-283` 7、`m1-290` 2、`m1-91` 1） | **run 12（51043398803，head `0d13352`）已绿**（含在 238 passed 中；`m1-259`/`m1-283`/`m1-290` 在 R3-14/R3-15 修复后的产品码上首跑绿，无旧断言冲突） | 已闭环；基线 `1b6b638`（§4.7） |
| 15 | R3-14/R3-15 的浏览器腿 e2e（格内 Ctrl+S 一次落盘、格内 Ctrl+/ 切源码不丢字） | **run 12 首跑：2 绿 / 2 红（装置/期望问题，非产品回归）**；已订正 spec（本笔 `R3-9: r3-14/15 e2e 装置订正`）：R3-15 行 153 切回 hybrid 前点表格外首行（活动块=源码旧行为）；R3-14 行 185 期望改 `DOC + "\n尾注"`（M1-10 表下自动补空行）；**保存/渲染断言未放宽**；待 run 13 复跑 | run 13 回填；基线 `1b6b638`（含 `c360bda`/`eb9000f`） |
| 16 | 第九批 U7/U10/U11 快腿 8 文件 20 条（`m1-239` 3、`table-cell-format-menu` 1、`table-cell-inline-format` 4、`m0-35` 1、`m1-264` 3、`m1-281` 3、`m1-237` 3、`m1-97` 2） | **run 12 已绿**（含在 238 passed 中）；`cell-editor.ts` 原样迁入；**待 run 13 随 256 条复跑确认** | 已闭环（run 12）；run 13 复跑确认 |
| 17 | 第十批 U2/U9/U10/U12/U13 快腿 10 文件 23 条（`m1-28` 2、`m1-30` 3、`m1-147` 1、`m1-63` 2、`mermaid` 2、`m1-146` 5、`m1-162` 2、`m1-92` 1、`m1-61` 2、`m1-236` 3） | **未验证**：Pod 无 Chromium（单 spec 实跑 `m1-28` EXIT=1，2 failed）；`--list` smoke 263/68、heavy 16/3（EXIT=0）；`tsc` EXIT=0；**待 CI 首跑（run 14；CI 阻塞中未执行）**；`theme-audit.ts` 原样迁入；`m1-63` 2 条含 mermaid 懒加载 ~3MB（fast 内，120s test timeout 原样保留） | run 15 随 CI 恢复回填 23 条读数/耗时；`m1-63`/`mermaid` 若超时按 heavy 候选报 Lead |
| 18 | 第十一批 U2/U14/U15 快腿 8 文件 35 条（`m1-231` 5、`m1-94` 8、`m1-289` 5、`m1-275` 3、`m1-276` 4、`m1-279-typora-keys` 2、`m0-27` 4、`m0-37` 4） | **未验证**：Pod 无 Chromium（单 spec 实跑 `m1-94` EXIT=1，8 failed）；`--list` smoke 298/76、heavy 16/3（EXIT=0）；`tsc` EXIT=0；**待 CI 首跑（run 15，快腿 298 + 重腿 16 = 314 条）**；**CI 阻塞中（run 13/14 秒败，`docs/status/m3-ci-blocker.md`）**；`m1-231` 的 `addInitScript` 只预置 localStorage 首启一次 | CI 恢复后 run 15 回填 35 条读数/耗时；若 `m1-94`/`m1-231` 与主题/设置旧行为有冲突按真实原因报告，不改产品码、不放宽断言 |
| 19 | 第十二批 15 文件 66 条（快腿 12 文件 62 条：`m1-285` 5、`html-blocks` 10、`m1-86` 5、`m1-87` 6、`m1-152` 8、`m1-168` 7、`images` 3、`m1-90` 4、`m1-271` 5（仅 import 适配）、`m1-125-theme-widgets` 6、`m1-202` 2、`m1-125-theme-tab-restore` 1；heavy 3 文件 4 条：`m1-143-delta-invariance` 1、`m1-143-reload-scroll-top` 1、`m1-143-tab-switch-large-doc` 2） | **未验证**：Pod 无 Chromium（单 spec 实跑 `m1-271` EXIT=1，5 failed）；`--list` smoke 360/88、heavy 20/6（EXIT=0）；`tsc` EXIT=0；**待 CI 首跑（run 16，快腿 360 + 重腿 20 = 380 条）**；**CI 阻塞中（run 13/14/15 秒败，`docs/status/m3-ci-blocker.md`）** | CI 恢复后 run 16 回填 66 条读数/耗时；`m1-271` 仅 import 路径适配（已用 sed 回代验证仅一行 diff）；若 `m1-143`/`m1-152` 等与旧行为有冲突按真实原因报告 |

## 6. 来源与证据索引

- 旧仓清单：`HEHY/src/tests/e2e/`（122 `.spec.ts`，28,928 行）；`HEHY/src/tests/e2e/README.md` #W771（514/122）、#W773（514 passed）。
- 本仓现状：`tests/e2e/smoke.spec.ts`、`tests/e2e/m3-baseline.spec.ts`、U5 第一批 8 spec（`tracer`/`widgets`/`m1-15`/`m1-229`/`m1-23-hit`/`m1-23-spacing`/`m1-254`/`m1-37`）、U5 剩余 7 spec（`m1-288`/`m1-39`/`m1-99-extreme`/`m1-99-viewport`/`m1-103-build-scope`/`m1-103-load-frame-readout`/`m0-acceptance`）、第四批 U6/U7/U8/U9/U18 6 spec（`all-syntax`/`block-markers`/`table-overflow`/`m1-272-find-entry`/`outline`/`m1-233-quick-open`）、`tests/e2e/bridge.ts`＋`bridge-viewport.ts`（旧仓原样）、`tests/e2e/playwright.smoke.config.ts`（快腿 73/20）、`tests/e2e/playwright.heavy.config.ts`（重腿 16/3）、`tests/e2e/README.md`。
- run 9 读数与诊断：`/tmp/run9-smoke.log`（CI run 51016122336，head `095f9f1`：58 passed / 1 failed / 3.3m；逐条见 §4.1）；`m1-99-extreme` ④ 采样窗订正见该 spec 头注/常量注与 §4.1。
- 第四批：`tests/e2e/{all-syntax,block-markers,table-overflow,m1-272-find-entry,outline,m1-233-quick-open}.spec.ts`（原样迁入，`cmp` 一致）；`all-syntax` 口径订正与 43 条 per-entry 落点见 §4.3。
- 第五批：`tests/e2e/{find,global-search,toc,m0-33-toc-in-containers}.spec.ts`（原样迁入，`cmp` 一致）；`global-search` 实收 13 条（循环参数化）与浏览器/worker 腿定位见 §4.4。
- 第六批：`tests/e2e/{m1-208-in-page-anchor,m1-11-indented-code-search,m1-234-cross-doc-anchor,table-styles,footnotes,task-list,m0-29-link-label-url,m0-40-blank-line-rhythm}.spec.ts`（原样迁入，`cmp` 一致）；`tests/manual/fixtures-0.30.0/` 4 件 fixture 原样迁入（`cmp` 一致）；`m1-208` 夹具搭台与静态核对见 §4.5。
- 第七批：`tests/e2e/{m0-30-widget-projection-refs,m0-31-footnote-masking,m1-9-mark-highlight,m1-17-list-loose,m1-128-marker-click,m1-136-task-item-inline,m1-277-block-body,m1-284-body-indented-heading,m1-10-table-blank-line,m1-161-table-br-reconcile}.spec.ts`（原样迁入，`cmp` 一致）；条数订正（`m1-9` 1→2、`m1-17` 3→8）见 §4.6。
- 第八批：`tests/e2e/{m1-151-seed-passthrough,m1-286-underline,m1-287-supersub,m1-259-table-inline-edit,m1-283-table-cell-shift-enter,m1-290-cell-edit-tab-switch,m1-91-outline-worker-leg}.spec.ts`（原样迁入，`cmp` 一致）；`tests/manual/0.21.0-checklist.md`（13,114 B，e2e 夹具、非验收清单；`cmp` 一致）；迁移时产品码 HEAD `1b6b638`（含 R3-14/R3-15 修复）见 §4.7。
- 第九批：`tests/e2e/r3-14-15-table-cell-flush.spec.ts`（新写 4 条，Lead 2026-12-22 裁定）；`tests/e2e/{m1-239-image-resize-persist,table-cell-format-menu,table-cell-inline-format,m0-35-active-table-visual,m1-264-fenced-menu,m1-281-code-block-key,m1-237-code-copy,m1-97-code-lang-frame-gate}.spec.ts` ＋ `tests/e2e/cell-editor.ts`（原样迁入，`cmp` 一致）；基线 `1b6b638` 见 §4.8。
- 第十批：`tests/e2e/{m1-28-math-error-no-html,m1-30-list-then-math-block,m1-147-mermaid-skeleton-height,m1-63-mermaid-export-live-dom,mermaid,m1-146-image-placeholder,m1-162-image-first-render-jump,m1-92-image-load-fail,m1-61-image-ctrl-open,m1-236-source-mode}.spec.ts`（原样迁入，`cmp` 一致）；`tests/e2e/theme-audit.ts`（旧仓原样迁入的 `m1-147` 依赖小工具）；`m1-236` 活动块=源码旧行为见 §4.9。
- 第十一批：`tests/e2e/{m1-231-settings-font-size,m1-94-view-menu,m1-289-select-format-text,m1-275-format-highlight,m1-276-format-clear,m1-279-typora-keys,m0-27-html-merge-code,m0-37-html-fence-code}.spec.ts`（原样迁入，`cmp` 一致）；CI 阻塞与累积未验证见 §4.10。
- 第十二批：`tests/e2e/{m1-285-comment,html-blocks,m1-86-focus-mode,m1-87-typewriter-mode,m1-152-close-confirm,m1-168-tab-close,images,m1-90-asset-url-docpath,m1-271-format-menu,m1-125-theme-widgets,m1-202-settings-panel-fit,m1-125-theme-tab-restore}.spec.ts`（原样迁入 `cmp` 一致；`m1-271` **仅 import 路径适配**，非原样 `cmp`）；heavy：`tests/e2e/{m1-143-delta-invariance,m1-143-reload-scroll-top,m1-143-tab-switch-large-doc}.spec.ts`（原样迁入）；CI 阻塞与累积未验证见 §4.11。
- 运行读数：`docs/status/m1-probes.md` §1（run 50798974202 `browser smoke` 1 passed / 5.1s）；run 8（51006618662）25 passed / 40.1s；run 9（51016122336）58 passed / 1 failed / 3.3m（§4.1）；`docs/tickets/R1-2-*.md`（已 done）。
- 视觉：`docs/parity/m3-visual-diff.md`；旧 `docs/tickets/m1-0-ued-baseline.md`、`docs/design/ued.md` §7。
- 票：`docs/tickets/R3-9-*.md`、`docs/spec/M3-scope.md`、`docs/tickets/R3-1-*.md`、`docs/tickets/R3-12-*.md`。
