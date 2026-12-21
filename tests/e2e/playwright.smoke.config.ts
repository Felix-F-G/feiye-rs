import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * R1-2 浏览器最小冒烟配置（2026-12-21；Lead 代写，QA 维护）。
 * - 单 worker、单浏览器进程；内存轻，适合 Pod/CI；
 * - webServer 起 apps/desktop 的 Vite dev server（__MD_STUDIO_PREVIEW__=false，走浏览器降级腿）；
 * - 只跑 tests/e2e/smoke.spec.ts，不跑 122 个旧 e2e。
 */
export default defineConfig({
  testDir: '.',
  testMatch: /smoke\.spec\.ts/,
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:1420',
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'pnpm exec vite --config apps/desktop/vite.config.ts --host 127.0.0.1',
    url: 'http://127.0.0.1:1420',
    cwd: repoRoot,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  reporter: 'list',
})
