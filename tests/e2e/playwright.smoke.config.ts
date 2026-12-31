import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * 浏览器腿配置（R1-2 起；QA 维护；R3-9 第一/二/三波扩档 + 重腿拆分）。
 * - 单 worker、单浏览器进程、`fullyParallel: false`；内存轻，适合 Pod/CI；
 * - webServer 起 apps/desktop 的 Vite dev server（`__MD_STUDIO_PREVIEW__=false`，
 *   无 Tauri/Electron 桥时走 browser runtime；不启动 Electron/Tauri 窗口）；
 * - `testMatch` 分档（**R3-9 第三批 CI 首跑后拆重腿**，2026-12-22；**第四批加 U6/U7/U8/U9/U18
 *   快腿 24 条**）：本 config 收快腿
 *   `smoke`（R1-2，1 条）＋ `m3-baseline`（R3-9 第一波，3 条）＋ U5 第一批 8 个旧 spec
 *   等价（R3-9 第二波，21 条：tracer/widgets/m1-15/m1-229/m1-23-hit/m1-23-spacing/
 *   m1-254/m1-37）＋ U5 第三批快腿（m1-288/m1-39/m1-99-viewport/m0-acceptance，18 条）
 *   ＋ 第四批 U6/U7/U8/U9/U18 快腿（all-syntax/block-markers/table-overflow/m1-272-find-entry/
 *   outline/m1-233-quick-open，30 条）＝ **20 文件 73 条**；**第五批 U8/U9/U18 快腿**
 *   （global-search 13、find 19、toc 4、m0-33-toc-in-containers 3，39 条）＝ **24 文件 112 条**；
 *   **第六批 U6/U7/U9 快腿**（m1-208-in-page-anchor 4、m1-11-indented-code-search 5、
 *   m1-234-cross-doc-anchor 5、table-styles 2、footnotes 3、task-list 7、m0-29-link-label-url 3、
 *   m0-40-blank-line-rhythm 6，35 条）＝ **32 文件 147 条**；**第七批 U6/U7 快腿**
 *   （m0-30 3、m0-31 1、m1-9 2、m1-17 8、m1-128 3、m1-136 4、m1-277 4、m1-284 6、
 *   m1-10 2、m1-161 1，34 条）＝ **42 文件 181 条**；**第八批 U6/U7/U9 快腿**
 *   （m1-151-seed-passthrough 2、m1-286-underline 7、m1-287-supersub 7、
 *   m1-259-table-inline-edit 9、m1-283-table-cell-shift-enter 7、m1-290-cell-edit-tab-switch 2、
 *   m1-91-outline-worker-leg 1，35 条）＝ **49 文件 216 条**；**第九批（R3-14/15 新写 4 条 +
 *   U7/U10/U11 旧 spec 8 个 20 条）**：`r3-14-15-table-cell-flush` 4、`m1-239-image-resize-persist` 3、
 *   `table-cell-format-menu` 1、`table-cell-inline-format` 4、`m0-35-active-table-visual` 1、
 *   `m1-264-fenced-menu` 3、`m1-281-code-block-key` 3、`m1-237-code-copy` 3、
 *   `m1-97-code-lang-frame-gate` 2 ＝ **58 文件 240 条**；**第十批 U2/U9/U10/U12/U13 快腿**
 *   （m1-28-math-error-no-html 2、m1-30-list-then-math-block 3、m1-147-mermaid-skeleton-height 1、
 *   m1-63-mermaid-export-live-dom 2、mermaid 2、m1-146-image-placeholder 5、
 *   m1-162-image-first-render-jump 2、m1-92-image-load-fail 1、m1-61-image-ctrl-open 2、
 *   m1-236-source-mode 3，23 条）＝ **68 文件 263 条**；**第十一批 U2/U14/U15 快腿**
 *   （m1-231-settings-font-size 5、m1-94-view-menu 8、m1-289-select-format-text 5、
 *   m1-275-format-highlight 3、m1-276-format-clear 4、m1-279-typora-keys 2、
 *   m0-27-html-merge-code 4、m0-37-html-fence-code 4，35 条）＝ **76 文件 298 条**；**第十二批
 *   U2/U3/U10/U14/U15/U17 快腿**（m1-285-comment 5、html-blocks 10、m1-86-focus-mode 5、
 *   m1-87-typewriter-mode 6、m1-152-close-confirm 8、m1-168-tab-close 7、images 3、
 *   m1-90-asset-url-docpath 4、m1-271-format-menu 5（仅 import 路径适配）、
 *   m1-125-theme-widgets 6、m1-202-settings-panel-fit 2、m1-125-theme-tab-restore 1，62 条）
 *   ＝ **88 文件 360 条**；**第十三批 U2/U3/U9/U10/U14/U16/U17 快腿**
 *   （m1-83-drag-image 5、m1-84-drop-attachment 5、m1-82-paste-image 4、
 *   m1-279-real-key-forensic 4、m1-25-beforeunload 2、context-menu 5、
 *   m1-54-rendered-inline-contextmenu 2、m1-54-openlink-host-input 1、
 *   m1-273-efficiency-guide 4、m1-51-overflow-menu 5、save-as 3、save-failure 3、
 *   settings 9、frontmatter-warning 4、about-release-render 3、
 *   m1-72-remote-image-proxy 2、m1-70-image-export 1、m1-73-export-image-spacing 1、
 *   m1-278-insert-image 4，67 条）＝ **107 文件 427 条**；**R3-18 新写**（导出 HTML 屏幕态版心，
 *   `r3-18-export-measure` 3 条）＝ **108 文件 430 条**；
 *   重腿（`m1-99-extreme-convergence`、`m1-103-build-scope`、`m1-103-load-frame-readout`、
 *   m1-143-delta-invariance、m1-143-reload-scroll-top、m1-143-tab-switch-large-doc、
 *   **第十三批** tabs、m1-95-typewriter-margin，39 条）拆到 `playwright.heavy.config.ts`
 *   （独立 CI job `browser-smoke-heavy`，需 Lead 改 `ci.yml`）；两档合计 **116 文件 469 条**；
 *   **不跑旧仓 122 全量**（全量另立 config/job，需报 Lead；Pod 无 Chromium，跑批走 CI）；
 * - 拆重腿理由（run 9，51016122336）：全量 59 条在单 job 里 3.3m、`loadavg` 3.06；重腿
 *   占约 2.1m（m1-103-build-scope 13 条 ~118s 为主），且 `m1-99-extreme` ④ 的异步
 *   syntaxReady 采样在负载下更易抖动（采样窗已订正，见该 spec 与 `m3-e2e-map.md` §4.1）；
 *   拆开后快腿 job 不再被重腿拖长、重腿 job 独立可重跑，CI 仍要求两档都绿；
 * - 旧 U5 spec 依赖 `./bridge`（`?e2e=1` + `window.__mdstudioTest`；桥本体与旧仓逐字节
 *   一致，已迁入 `tests/e2e/bridge.ts`/`bridge-viewport.ts`）；依赖 Electron `window.host`
 *   或 WCO/像素的旧用例不在此批（见 `docs/parity/m3-e2e-map.md`）；
 * - 浏览器二进制：Pod 用 `PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright`
 *   装 `chromium-headless-shell`（Pod 缺 glib 时不可用，以 CI 为准）；
 * - 过滤式跑批不要带 `--` 分隔符（旧仓 2026-11-21 实证会收全量）：
 *   `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts tests/e2e/tracer.spec.ts`。
 */
export default defineConfig({
  testDir: '.',
  testMatch:
    /(smoke|m3-baseline|tracer|widgets|m1-15-viewport-scroll|m1-229-editor-measure|m1-23-hit-region-offset|m1-23-spacing-border-box|m1-254-editor-refocus|m1-37-ctrl-multi-select|m1-288-paste-plain|m1-39-three-tab-paste-stress|m1-99-viewport-gate|m0-acceptance|all-syntax|block-markers|table-overflow|m1-272-find-entry|outline|m1-233-quick-open|global-search|find|toc|m0-33-toc-in-containers|m1-208-in-page-anchor|m1-11-indented-code-search|m1-234-cross-doc-anchor|table-styles|footnotes|task-list|m0-29-link-label-url|m0-40-blank-line-rhythm|m0-30-widget-projection-refs|m0-31-footnote-masking|m1-9-mark-highlight|m1-17-list-loose|m1-128-marker-click|m1-136-task-item-inline|m1-277-block-body|m1-284-body-indented-heading|m1-10-table-blank-line|m1-161-table-br-reconcile|m1-151-seed-passthrough|m1-286-underline|m1-287-supersub|m1-259-table-inline-edit|m1-283-table-cell-shift-enter|m1-290-cell-edit-tab-switch|m1-91-outline-worker-leg|r3-14-15-table-cell-flush|m1-239-image-resize-persist|table-cell-format-menu|table-cell-inline-format|m0-35-active-table-visual|m1-264-fenced-menu|m1-281-code-block-key|m1-237-code-copy|m1-97-code-lang-frame-gate|m1-28-math-error-no-html|m1-30-list-then-math-block|m1-147-mermaid-skeleton-height|m1-63-mermaid-export-live-dom|mermaid|m1-146-image-placeholder|m1-162-image-first-render-jump|m1-92-image-load-fail|m1-61-image-ctrl-open|m1-236-source-mode|m1-231-settings-font-size|m1-94-view-menu|m1-289-select-format-text|m1-275-format-highlight|m1-276-format-clear|m1-279-typora-keys|m0-27-html-merge-code|m0-37-html-fence-code|m1-285-comment|html-blocks|m1-86-focus-mode|m1-87-typewriter-mode|m1-152-close-confirm|m1-168-tab-close|images|m1-90-asset-url-docpath|m1-271-format-menu|m1-125-theme-widgets|m1-202-settings-panel-fit|m1-125-theme-tab-restore|m1-83-drag-image|m1-84-drop-attachment|m1-82-paste-image|m1-279-real-key-forensic|m1-25-beforeunload|context-menu|m1-54-rendered-inline-contextmenu|m1-54-openlink-host-input|m1-273-efficiency-guide|m1-51-overflow-menu|save-as|save-failure|settings|frontmatter-warning|about-release-render|m1-72-remote-image-proxy|m1-70-image-export|m1-73-export-image-spacing|m1-278-insert-image|r3-18-export-measure|r7-5-delete-scroll-jump|r7-6-font-select|r7-6-split-layout)\.spec\.ts$/,
  workers: 1,
  fullyParallel: false,
  // 对齐旧仓 tests/playwright.config.ts：CI 下 1 次重试（仅掩盖时序 flake；真实回归两次都红）；本地 0。
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:1420',
    headless: true,
    // 对齐旧仓 `tests/playwright.config.ts`：1440×900、zh-CN、Asia/Shanghai、降动画、剪贴板权限
    // （m1-288/m1-39 后续批要用；当前批不依赖）。
    viewport: { width: 1440, height: 900 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  webServer: {
    command: 'pnpm exec vite --config apps/desktop/vite.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:1420',
    cwd: repoRoot,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
  reporter: 'list',
})
