/**
 * m1-272 命令栏「查找替换」e2e（四条腿）。
 *
 * 入库：Host 起草（`/tmp/m1-272-find-entry.spec.ts`），Chief 代写入库并跑；`tests/**` 维护权归 QA。
 *
 * 钉面（票面验收的浏览器腿——jsdom 拿不到真 view，只能靠窗内跑）：
 * 1. 栏上恰一颗「查找替换」（标签四字），点开 `FindPanel` **直进替换档**：
 *    替换输入框 + 「替换当前命中」+「全部替换」三件都在 DOM。这三件只在
 *    `snapshot.mode === 'replace'` 时渲染，所以「三件在」就是 replace 档的铁证；
 * 2. 只认一颗：查「查找／替换相关入口数 === 1」的浏览器侧对应面——
 *    按可访问名筛，栏上恰一个（不许并排两颗）；
 * 3. 旧键路不变：`Ctrl+F` 仍查找档（替换格不渲染）、`Ctrl+H` 仍替换档。
 *    本票没新增命令、没新增键位，两条键路还是 `packages/editor-core` 的 keymap；
 * 4. 544 窄窗：收进「更多」（可收序末位），栏上不占位、入口从「更多」菜单可达。
 *
 * 装置事实：
 *   - 收起的按钮**不渲染**（App 口径同 m1-51），所以窄窗断言是 `toHaveCount(0)`
 *     而不是 `toBeHidden()`；菜单项用 `data-overflow-item`（同 m1-51 写法）。
 *   - 浏览器腿的组合根里 `exportPdf` 为 null，可收序只有 选择文件夹／导出 HTML／
 *     查找替换 三颗，所以 544 档收 4 颗那一串数不写死，只按实测判「收进去了」。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = '查找这句里的词\n'

const entry = (page: Page) => page.getByTestId('find-replace')
const panel = (page: Page) => page.locator('.md-find-panel')
const replaceInput = (page: Page) => page.locator('.md-find-replace')

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-272-find.md')
}

test.describe('m1-272 命令栏「查找替换」', () => {
  test('栏上恰一颗、标签四字；点开直进替换档（替换格＋两钮在 DOM）', async ({ page }) => {
    await openWithDoc(page)

    // ① 恰一颗：按可访问名筛（图标 aria-hidden，名字只由文字给）。
    await expect(page.getByRole('button', { name: '查找替换', exact: true })).toHaveCount(1)
    await expect(entry(page)).toBeVisible()
    await expect(entry(page)).toHaveText('查找替换')

    // ② 未点开时面板不在。
    await expect(panel(page)).toHaveCount(0)

    await entry(page).click()
    await expect(panel(page)).toBeVisible()
    // 替换档三件套：输入框＋「替换当前命中」＋「全部替换」（查找档一律不渲染）。
    await expect(replaceInput(page)).toBeVisible()
    await expect(page.getByRole('button', { name: '替换当前命中' })).toBeVisible()
    await expect(page.getByRole('button', { name: '全部替换' })).toBeVisible()
  })

  test('替换真落地：填查询＋替换词，点「替换当前命中」后正文换成新词', async ({ page }) => {
    await openWithDoc(page)
    await entry(page).click()
    await expect(panel(page)).toBeVisible()

    await page.locator('.md-find-query').fill('词')
    await replaceInput(page).fill('字')
    await expect(page.getByRole('button', { name: '替换当前命中' })).toBeEnabled()
    await page.getByRole('button', { name: '替换当前命中' }).click()

    await expect.poll(() => getMarkdown(page)).toContain('查找这句里的字')
    expect(await getMarkdown(page)).not.toContain('查找这句里的词')
  })

  test('旧键路不变：Ctrl+F 是查找档（无替换格），Ctrl+H 是替换档', async ({ page }) => {
    await openWithDoc(page)
    await page.locator('.cm-content').click()

    // Ctrl+F：查找档——只有查找框，没有替换格。
    await page.keyboard.press('Control+f')
    await expect(panel(page)).toBeVisible()
    await expect(page.locator('.md-find-query')).toBeVisible()
    await expect(replaceInput(page)).toHaveCount(0)

    // Esc 先关，再 Ctrl+H：替换档。
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await page.keyboard.press('Control+h')
    await expect(panel(page)).toBeVisible()
    await expect(replaceInput(page)).toBeVisible()
  })

  test('544 窄窗：查找替换收进「更多」，栏上不占位、菜单可达', async ({ page }) => {
    await page.setViewportSize({ width: 544, height: 720 })
    await openWithDoc(page)

    await expect(entry(page)).toHaveCount(0)
    const more = page.getByTestId('overflow-more')
    await expect(more).toBeVisible()
    await more.click()
    await expect(page.locator('[data-overflow-item="find-replace"]')).toBeVisible()
  })
})
