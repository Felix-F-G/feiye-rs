import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * 浏览器腿配置（R1-2 起；QA 维护；R3-9 第一/二波扩档）。
 * - 单 worker、单浏览器进程、`fullyParallel: false`；内存轻，适合 Pod/CI；
 * - webServer 起 apps/desktop 的 Vite dev server（`__MD_STUDIO_PREVIEW__=false`，
 *   无 Tauri/Electron 桥时走 browser runtime；不启动 Electron/Tauri 窗口）；
 * - `testMatch` 分档：当前收 `smoke`（R1-2，1 条）＋ `m3-baseline`（R3-9 第一波，3 条）
 *   ＋ U5 第一批 8 个旧 spec 等价（R3-9 第二波，21 条：tracer/widgets/m1-15/m1-229/
 *   m1-23-hit/m1-23-spacing/m1-254/m1-37）＋ U5 剩余 7 个旧 spec（R3-9 第三批，34 条：
 *   m1-288/m1-39/m1-99-extreme/m1-99-viewport/m1-103-build-scope/m1-103-load-frame-readout/
 *   m0-acceptance）＝ **17 文件 59 条**；**不跑旧仓 122 全量**（全量另立 config/job，
 *   需报 Lead；Pod 无 Chromium，跑批走 CI ubuntu `browser-smoke`）；
 * - 第三批里 `m1-99-*`／`m1-103-*` 是重腿（5,000 块 / 5000 档穿越 / 300s–900s 单测超时，
 *   旧仓 m1-103-build-scope 12 条实测 ~2.0m、m1-99-extreme 单条 32.5s），CI `browser-smoke`
 *   job 超时 15 分钟；若实跑撞线，把重腿拆到独立 config/job 须报 Lead 改 `ci.yml`（QA 不改）；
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
    /(smoke|m3-baseline|tracer|widgets|m1-15-viewport-scroll|m1-229-editor-measure|m1-23-hit-region-offset|m1-23-spacing-border-box|m1-254-editor-refocus|m1-37-ctrl-multi-select|m1-288-paste-plain|m1-39-three-tab-paste-stress|m1-99-extreme-convergence|m1-99-viewport-gate|m1-103-build-scope|m1-103-load-frame-readout|m0-acceptance)\.spec\.ts$/,
  workers: 1,
  fullyParallel: false,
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
