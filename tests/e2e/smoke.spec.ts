import { expect, test } from '@playwright/test'

/**
 * R1-2 浏览器最小冒烟（2026-12-21）：页面能渲染、编辑器挂载、无未捕获异常。
 * 不依赖 window.host / Electron；Tauri 真壳的真实 invoke 另由真机验。
 */
test('smoke: app boots and renders editor', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(String(error)))
  await page.goto('/')
  await expect(page.locator('#root')).toBeVisible()
  await expect(page.locator('.cm-editor')).toBeVisible()
  await expect(page.locator('.cm-content')).toBeVisible()
  const title = await page.title()
  expect(title.length).toBeGreaterThan(0)
  expect(pageErrors).toEqual([])
})
