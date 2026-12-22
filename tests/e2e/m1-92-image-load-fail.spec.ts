import { expect, test } from '@playwright/test'
import { getMarkdown, openApp, openTab, requireBridge } from './bridge'

/**
 * M1-92 e2e 腿（Chief 2026-11-17 派令）：单测三条的 error 事件是 jsdom 里手打的，
 * 真浏览器里「img 挂载 → 加载失败 → 降级占位」这条路径要一份独立证据。
 * 不挡 M1-92 关票；0.9.0 出包前必须在（Chief 原话：「故意放一个不存在的资产，
 * 断言它落 `--unresolved` 占位且无 `img.md-image`」）。
 *
 * 为什么用同源 http 404 而不是相对路径资产：浏览器腿相对资产在 resolveAsset 处
 * 同步返 null（M1-90 契约），渲染时直接落占位、img 根本不挂载，走不到 error 事件——
 * 只有「src 解析成功、加载失败」才踩 M1-92 的降级路径。同源 URL 不触 CSP
 * （img-src 'self'），404 来自 dev server 本身，失败原因干净；绝对 URL 也不经
 * docPath 契约（M1-90 修复前后行为相同），故本腿不依赖 M1-90/M1-91。
 */
test.describe('M1-92：img 加载失败降级（真浏览器 e2e 腿）', () => {
  test('不存在的资产：img error 后落 unresolved 占位、无残留 img、data-md-src 原文保留', async ({
    page,
  }) => {
    await openApp(page)
    await requireBridge(page)
    const origin = new URL(page.url()).origin
    const ghostUrl = `${origin}/assets/definitely-missing-9f2c.png`
    await openTab(page, 'm1-92.md', `# 幽灵图\n\n![幽灵](${ghostUrl})\n`, 'C:\\docs\\m1-92.md')
    await expect(page.locator('.cm-content')).toBeVisible()
    // 光标移到文首：图片行落非活动行，渲染成 widget（img 先挂载，404 后降级）
    await page.keyboard.press('ControlOrMeta+Home')

    // 降级完成点：占位出现（img 挂载 → 404 → error → 降级，单向不回头）
    const placeholder = page.locator('.cm-content .md-image--unresolved')
    await expect(placeholder).toHaveCount(1)
    await expect(placeholder).toHaveAttribute('data-md-state', 'unresolved')
    // M1-92 验收①（真浏览器版）：降级后不留破图
    await expect(page.locator('.cm-content img.md-image')).toHaveCount(0)
    // 占位保住「点开看源」：open-link 指向原文 URL
    await expect(placeholder.locator('a.md-image-src')).toHaveAttribute('href', ghostUrl)
    // M1-92 验收②（真浏览器版）：tile root 原文戳不动
    await expect(page.locator('.cm-content [data-md-src]')).toHaveAttribute('data-md-src', ghostUrl)
    // M1-92 验收③：文档行不删，markdown 原文原样
    expect(await getMarkdown(page)).toBe(`# 幽灵图\n\n![幽灵](${ghostUrl})\n`)
  })
})
