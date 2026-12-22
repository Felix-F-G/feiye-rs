import { expect, test } from '@playwright/test'

/**
 * R3-9 第一波：浏览器腿基线小批（3 条；单 worker，产品路径，不依赖测试桥）。
 *
 * 只断言旧仓 1.12.2 已证明、且本仓浏览器腿（`__MD_STUDIO_PREVIEW__=false` 下走
 * browser runtime）稳定可见的 DOM；Tauri 真壳/原生菜单/标题栏/像素视觉由
 * R3-1..R3-8 + R3-9 后段 + 真机验，不在本批。
 *
 * 与 `smoke.spec.ts`（R1-2）的分工：smoke 只断「能挂载」；本批补「标题格式 /
 * 工具栏入口 / 产品路径不挂测试桥 / 读数记录」。由 `playwright.smoke.config.ts`
 * 收集（CI `browser-smoke` job；Pod 无 Chromium，不在 Pod 跑）。
 */
test.describe('R3-9 第一波：浏览器腿基线', () => {
  test('外壳、编辑器、工具栏与标题', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))

    await page.goto('/')

    await expect(page.locator('.app')).toBeVisible()
    await expect(page.locator('.cm-editor')).toBeVisible()
    await expect(page.locator('.cm-content')).toBeVisible()
    // 旧 smoke（1.12.2）同款：工具栏「打开」「保存」在启动时可见
    await expect(page.getByRole('button', { name: '打开', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '保存' })).toBeVisible()
    // 旧 smoke（1.12.2）：启动自带 `未命名.md`，标题格式「文件名 — 扉页」
    await expect(page).toHaveTitle('未命名.md — 扉页')

    expect(pageErrors).toEqual([])
  })

  test('基线读数：title / #root 子节点 / .cm-editor / console error', async ({ page }) => {
    const pageErrors: string[] = []
    const consoleErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text())
    })

    await page.goto('/')
    await expect(page.locator('.cm-editor')).toBeVisible()

    const reading = {
      title: await page.title(),
      rootChildren: await page.locator('#root > *').count(),
      cmEditor: await page.locator('.cm-editor').count(),
      consoleErrors: consoleErrors.length,
      pageErrors: pageErrors.length,
    }
    // 读数进报告（test-results 的 annotation）与 stdout，便于 CI 日志回填。
    test.info().annotations.push({ type: 'r3-9-baseline-reading', description: JSON.stringify(reading) })
    console.log(`[R3-9-READING] ${JSON.stringify(reading)}`)

    // 可选截图：默认 /tmp/smoke.png（可用 SMOKE_SCREENSHOT 覆盖）。
    await page.screenshot({ path: process.env.SMOKE_SCREENSHOT ?? '/tmp/smoke.png' })

    expect(reading.title).toBe('未命名.md — 扉页')
    expect(reading.rootChildren).toBeGreaterThan(0)
    expect(reading.cmEditor).toBe(1)
    expect(pageErrors).toEqual([])
    // console error 只记录、不在本批判红（是否致命由 CI 首跑/真机读数后定；
    // 旧 1.12.2 smoke 只断 pageerror，避免把良性 console error 误判成红）。
  })

  test('产品路径不挂测试桥', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.cm-editor')).toBeVisible()
    const bridgeType = await page.evaluate(
      () => typeof (window as { __mdstudioTest?: unknown }).__mdstudioTest,
    )
    // 旧 smoke 同款护栏：测试桥只在 `?e2e=1` 挂；产品路径不得泄漏。
    expect(bridgeType).toBe('undefined')
  })
})
