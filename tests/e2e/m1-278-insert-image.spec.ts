/**
 * m1-278 插入图片 `insert.image` e2e（四条腿）。
 *
 * 入库：Chief 代写并跑（`tests/**` 维护权归 QA，票面挂「代写：Chief／维护：QA」）。
 *
 * 钉面（票面「可机读断言」的浏览器腿；语义矩阵是 editor-core 单测，窗内只钉端到端真路径）：
 * 1. 命令栏「格式」面板插入组有「图片」入口，键位提示逐字 `Ctrl-Shift-i`，且紧接「链接」之后
 *    （票面：插入组图片于链接之后）；
 * 2. 键路·无选区：`Ctrl-Shift-i` 后 doc 为 `![]()`，光标落 URL 括号内（往框里打 URL 验位）；
 * 3. 键路·有选区：选区文字进 alt 位 `![选区]()`，光标仍落 URL 括号内；
 * 4. 菜单入口：点面板「图片」与键路等价（`![]()` 在、光标位对）。
 *
 * 装置事实：
 *   - 键位必须按硬件真值写 `Control+Shift+I`（大写）。实测 2026-12-04 北京 13:58：
 *     合成 `Control+Shift+i`（小写键名）发出的是 `{key:'i',shift:true}`，CM6
 *     `runHandlers` 首查对单字符键会摘掉 Shift，落到 `Ctrl-i`＝斜体（doc 变 `**`／包 `*…*`）；
 *     真键盘 Ctrl+Shift+I 给出的是 `{key:'I'}`，才是产品里该走的路径。小写键名是
 *     Playwright 特有形态，写它会测出假红。
 *   - 光标位不靠推断：在插入点直接键入 `https://x` 再看 doc，位错就会露在括号外。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const IMAGE_KEY = 'Control+Shift+I'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

test.describe('m1-278 插入图片 insert.image', () => {
  test('命令栏格式面板有「图片」入口，键位提示逐字 Ctrl-Shift-i，且紧接「链接」之后', async ({
    page,
  }) => {
    await openWithDoc(page, '甲\n', 'm1-278-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="insert.image"]')
    await expect(item).toHaveCount(1)
    // 项的 textContent = 标签 + 键位芯片，标签断言取标签节点（行内键位另断）。
    await expect(item.locator('.app__format-label')).toHaveText('图片')
    await expect(item.locator('[data-format-key]')).toHaveText('Ctrl-Shift-i')

    // 组内序位：图片紧跟链接（票面「插入组图片于链接之后」）。
    const names = await panel(page)
      .locator('[data-format-item]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.formatItem ?? ''))
    expect(names.indexOf('insert.image')).toBe(names.indexOf('format.link') + 1)
  })

  test('键路·无选区：Ctrl-Shift-i 插 ![]()，光标落 URL 括号内', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-278-key.md')

    await editor(page).click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('乙')
    await page.keyboard.press(IMAGE_KEY)

    expect(await getMarkdown(page)).toBe('甲\n乙![]()')

    // 光标位实证：直接在这格打字，落在括号里才是 `乙![](https://x.example)`
    await page.keyboard.type('https://x.example')
    expect(await getMarkdown(page)).toBe('甲\n乙![](https://x.example)')
  })

  test('键路·有选区：选区文字进 alt 位，光标仍落 URL 括号内', async ({ page }) => {
    await openWithDoc(page, '图注文字\n', 'm1-278-alt.md')

    await editor(page).click()
    await page.keyboard.press('Control+Home')
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press(IMAGE_KEY)

    expect(await getMarkdown(page)).toBe('![图注文字]()\n')

    await page.keyboard.type('https://x.example')
    expect(await getMarkdown(page)).toBe('![图注文字](https://x.example)\n')
  })

  test('菜单入口：点面板「图片」与键路等价', async ({ page }) => {
    await openWithDoc(page, '甲\n', 'm1-278-menu.md')

    await editor(page).click()
    await page.keyboard.press('Control+End')
    await trigger(page).click()
    await panel(page).locator('[data-format-item="insert.image"]').click()

    expect(await getMarkdown(page)).toBe('甲\n![]()')
    await page.keyboard.type('u')
    expect(await getMarkdown(page)).toBe('甲\n![](u)')
  })
})
