import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * 浏览器冒烟配置（R1-2 起；QA 维护；R3-9 第一波扩档）。
 * - 单 worker、单浏览器进程、`fullyParallel: false`；内存轻，适合 Pod/CI；
 * - webServer 起 apps/desktop 的 Vite dev server（`__MD_STUDIO_PREVIEW__=false`，
 *   无 Tauri/Electron 桥时走 browser runtime；不启动 Electron/Tauri 窗口）；
 * - `testMatch` 分档：当前只收 `smoke.spec.ts`（R1-2）＋ `m3-baseline.spec.ts`
 *   （R3-9 第一波，3 条）＝ 2 文件 4 条；**不跑旧仓 122 个 e2e 全量**（全量另立
 *   config/job，需报 Lead；Pod 无 Chromium，跑批走 CI ubuntu `browser-smoke`）；
 * - 浏览器二进制：Pod 用 `PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright`
 *   装 `chromium-headless-shell`（Pod 缺 glib 时不可用，以 CI 为准）；
 * - 过滤式跑批不要带 `--` 分隔符（旧仓 2026-11-21 实证会收全量）：
 *   `pnpm exec playwright test -c tests/e2e/playwright.smoke.config.ts tests/e2e/smoke.spec.ts`。
 */
export default defineConfig({
  testDir: '.',
  testMatch: /(smoke|m3-baseline)\.spec\.ts$/,
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:1420',
    headless: true,
    viewport: { width: 1280, height: 800 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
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
