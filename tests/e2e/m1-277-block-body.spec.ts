/**
 * m1-277 正文 `block.body` e2e（四条腿）。
 *
 * 入库：Chief 代写并跑（`tests/**` 维护权归 QA，票面挂「代写：Chief／维护：QA」）。
 *
 * 钉面（票面「可机读断言」的浏览器腿；语义矩阵是 editor-core 单测，窗内只钉端到端真路径）：
 * 1. 命令栏「格式」面板有「正文」入口，键位提示逐字 `Ctrl-0`，且排在「一级标题」之前
 *    （票面：段落组首项、标题 1–6 之前）；
 * 2. 键路：`### 三级标题` 上按 `Ctrl-0` → doc 行为 `三级标题`，行上不再挂 `cm-md-h3`；
 * 3. 多行选区：1／2／6 级各清、非标题行跳过；
 * 4. 非 ATX 行：普通段落上按了无变化（`#tag` 无空格不误判由单测钉，窗内只钉不崩不改文）。
 *
 * 装置事实：
 *   - 键位按 Playwright 键名写 `Control+0`（m1-282 起正文键回到 Typora 原键 `Ctrl-0`，无 Shift）：
 *     `event.key` 就是 `'0'`、`keyCode` 48，CM6 键名路径直达命令表那条 `Ctrl-0`，不经
 *     `base[event.keyCode]` 物理键兜底——这条由本 spec 真键路实测，不靠推断；
 *   - 主进程 `before-input-event` 另认 `Ctrl+0`／`Ctrl+Shift+0` 作兼容别名（Ctrl+Shift-0 仍可达），
 *     浏览器腿没有主进程，所以这里真按 `Control+0` 直接走页面键位；
 *   - 选区一律键序落定（`Control+a`／`Control+Home`），不点坐标。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const BODY_KEY = 'Control+0'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

test.describe('m1-277 正文 block.body', () => {
  test('命令栏格式面板有「正文」入口，键位提示 Ctrl-0，且排在「一级标题」之前', async ({
    page,
  }) => {
    await openWithDoc(page, '### 三级标题\n', 'm1-277-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="block.body"]')
    await expect(item).toHaveCount(1)
    // 项的 textContent = 标签 + 键位芯片，标签断言取标签节点（行内键位另断）。
    await expect(item.locator('.app__format-label')).toHaveText('正文')
    await expect(item.locator('[data-format-key]')).toHaveText('Ctrl-0')

    // 组内序位：正文在标题 1 之前（票面「段落组首项」；不写死两栏布局的绝对下标）。
    const names = await panel(page)
      .locator('[data-format-item]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.formatItem ?? ''))
    expect(names.indexOf('block.body')).toBeGreaterThanOrEqual(0)
    expect(names.indexOf('block.body')).toBeLessThan(names.indexOf('block.heading1'))
  })

  test('键路：三级标题按 Ctrl-0 → 变纯文字行，行上不再挂 cm-md-h3', async ({ page }) => {
    await openWithDoc(page, '### 三级标题\n', 'm1-277-key.md')

    await editor(page).click()
    await page.keyboard.press('Control+Home')
    await expect(editor(page).locator('.cm-line').first()).toHaveClass(/cm-md-h3/)

    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe('三级标题\n')
    await expect(editor(page).locator('.cm-md-h3')).toHaveCount(0)
  })

  test('多行选区：1／2／6 级各清、非标题行跳过', async ({ page }) => {
    await openWithDoc(page, '# 一\n## 二\n三\n###### 六\n', 'm1-277-multi.md')

    await editor(page).click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe('一\n二\n三\n六\n')
    await expect(editor(page).locator('[class*="cm-md-h"]')).toHaveCount(0)
  })

  test('非 ATX 行：普通段落上按了无变化（不崩、不改文）', async ({ page }) => {
    await openWithDoc(page, '#tag 不是标题\n', 'm1-277-plain.md')

    await editor(page).click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press(BODY_KEY)

    // `#tag` 无空格不是 ATX 前缀：命令返 false，键位链下落、文档一字不动。
    expect(await getMarkdown(page)).toBe('#tag 不是标题\n')
    await expect(editor(page).locator('[class*="cm-md-h"]')).toHaveCount(0)
  })
})
