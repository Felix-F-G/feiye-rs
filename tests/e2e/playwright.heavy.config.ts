import { fileURLToPath } from 'node:url'
import { defineConfig } from '@playwright/test'

const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

/**
 * 浏览器腿重配置（R3-9 第三批 CI 首跑后拆重腿；QA 维护；2026-12-22）。
 *
 * 与 `playwright.smoke.config.ts` 共用同一套 `use` / webServer（单 worker、
 * `fullyParallel: false`、1440×900、zh-CN、降噪动画、clipboard 权限、Vite dev
 * server），只换 `testMatch` 到 3 个重腿 spec：
 * - `m1-99-extreme-convergence`（2 条）：5,000 带 lang 块装载收敛＋静置重调
 *   （单条 `test.setTimeout(300_000)`；run 9 全量跑 1.2s + 7.2s）；
 * - `m1-103-build-scope`（13 条）：装载期装饰构建范围判据（含 5000 档穿越；
 *   单条超时 180s–900s；run 9 全量跑 ~118s，L2-B 一条 48.1s）；
 * - `m1-103-load-frame-readout`（1 条）：只读数不判门的装置（1200/5000 块）。
 * 第十二批并入大文档腿（`m1-143`，R3-9 第十二批；单条 `test.setTimeout(300_000)`）：
 * - `m1-143-delta-invariance`（1 条）：δ 恒定性（四类锚各两条采样）；
 * - `m1-143-reload-scroll-top`（1 条）：reload 回顶部（桥 `reloadFromDisk`）；
 * - `m1-143-tab-switch-large-doc`（2 条）：5000 块大文档切标签回滚光标块。
 * 第十三批并入长交互/布局量测腿（R3-9 第十三批）：
 * - `tabs`（11 条，731 行）：多标签/脏标记/关闭/切换长交互；
 * - `m1-95-typewriter-margin`（8 条，789 行）：打字机模式边距量测。
 * 合计 **8 文件 39 条**；快腿 107 文件 427 条留在 `playwright.smoke.config.ts`；
 * 两档合计 115 文件 466 条。
 *
 * 拆开理由（run 9，51016122336，2026-12-22）：
 * - 全量 59 条单 job 3.3m、`loadavg` 3.06；重腿占 ~2.1m；`m1-99-extreme` ④ 的
 *   `syntaxReady` 帧为异步语言加载后微任务派发，在负载下更易落在 load 返回之后
 *   （采样窗已订正：load 返回后有界等首帧 ≤10s + 500ms 沉淀；判据未放宽，见该 spec 与
 *   `docs/parity/m3-e2e-map.md` §4.1）；
 * - 拆开后快腿 job 不被重腿拖长、重腿 job 独立可重跑；CI 仍要求两档都绿。
 *
 * 跑法（CI `browser-smoke-heavy` job，需 Lead 改 `ci.yml`）：
 *   pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts
 * 只收集不跑：
 *   pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts --list
 *   → 期望 `Total: 16 tests in 3 files`。
 * 单 spec 过滤同样不带 `--` 分隔符（旧仓 2026-11-21 实证 `--` 会收全量）：
 *   pnpm exec playwright test -c tests/e2e/playwright.heavy.config.ts tests/e2e/m1-99-extreme-convergence.spec.ts
 */
export default defineConfig({
  testDir: '.',
  testMatch: /(m1-99-extreme-convergence|m1-103-build-scope|m1-103-load-frame-readout|m1-143-delta-invariance|m1-143-reload-scroll-top|m1-143-tab-switch-large-doc|tabs|m1-95-typewriter-margin)\.spec\.ts$/,
  workers: 1,
  fullyParallel: false,
  // 对齐旧仓 tests/playwright.config.ts：CI 下 1 次重试（仅掩盖时序 flake；真实回归两次都红）；本地 0。
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:1420',
    headless: true,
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
