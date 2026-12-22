/**
 * m1-275 高亮 `format.highlight` e2e（三条腿）。
 *
 * 入库：Chief 代写并跑（`tests/**` 维护权归 QA，同 m1-271／272 先例：票面挂「代写：Chief／维护：QA」）。
 *
 * 钉面（票面验收第 4 条的浏览器腿；前三条是 editor-core 单测，不在窗内跑）：
 * 1. 命令栏「格式」面板有「高亮」入口，**不渲染键位芯片**——m1-289 让出 `Ctrl-e`（改归
 *    「选中当前格式文本」）后高亮零键，命令表 `key` 为空即芯片节点缺席；
 * 2. 命令栏入口：选中一段文字点「高亮」→ 正文被 `==` 包住（`wrapMarkup('==')` 的选区分支）；
 * 3. 渲染链真出高亮：光标移出该行后，编辑态出现 `.cm-md-highlight` 节点（票面 e2e 断言原话）。
 *    高亮是渲染链既有能力（m1-255 起），本票一行没动它——这条腿防的是「命令包了符但渲染不出」。
 *
 * 装置事实：
 *   - 选区一律用真实键序落定（`Control+Home` → `Shift+ArrowRight`×4），不点坐标（m1-90 教训）；
 *     正向扩选 4 次正好覆盖第一行 4 字，不会把换行包进 `==`。
 *   - 入口统一走命令栏面板（`[data-format-item="format.highlight"]`）：高亮自 m1-289 起零键，
 *     真键路已不存在，留一条 `Ctrl-e` 腿只会测到「选中当前格式文本」这条别的命令。
 *   - 当前行显示源码、其余行渲染，所以第③条必须先把光标移走，否则 `.cm-md-highlight` 不出现；
 *     移法用 `Control+End`（落到末行）。实测 2026-12-04 北京 14:16：包裹之后
 *     `ArrowDown`／`End` 不移动光标（activeLine 不动、mark 仍 0），`Control+End` 一动即出
 *     `<span class="cm-md-highlight">高亮这句</span>`——本条腿验的是渲染链，移法取可靠的那条。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/** 两行：第一行给包裹与渲染，第二行用来把光标移出（触发渲染态）。 */
const DOC = '高亮这句\n另一行\n'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-275-highlight.md')
}

/** 选中第一行整行文字（4 字，不含换行）：`Control+Home` 后正向扩选 4 次。 */
async function selectFirstLine(page: Page): Promise<void> {
  await editor(page).click()
  await page.keyboard.press('Control+Home')
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowRight')
}

/** 命令栏面板点「高亮」：高亮零键后这是唯一入口（等价于旧真键路的覆盖面）。 */
async function runHighlightFromPanel(page: Page): Promise<void> {
  await trigger(page).click()
  await expect(panel(page)).toBeVisible()
  await panel(page).locator('[data-format-item="format.highlight"]').click()
  await expect(panel(page)).toHaveCount(0)
}

test.describe('m1-275 高亮 format.highlight', () => {
  test('命令栏格式面板有「高亮」入口，零键不渲染键位芯片', async ({ page }) => {
    await openWithDoc(page)

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="format.highlight"]')
    await expect(item).toHaveCount(1)
    // 项的 textContent = 标签 + 键位芯片，标签断言取标签节点（行内键位另断）。
    await expect(item.locator('.app__format-label')).toHaveText('高亮')
    // m1-289 让出 Ctrl-e 后 commandByName('format.highlight').key 为空 ⇒ 芯片节点缺席。
    await expect(item.locator('[data-format-key]')).toHaveCount(0)
  })

  test('命令栏入口：选中文字点「高亮」→ 被 == 包住', async ({ page }) => {
    await openWithDoc(page)

    await selectFirstLine(page)
    await runHighlightFromPanel(page)

    expect(await getMarkdown(page)).toBe('==高亮这句==\n另一行\n')
  })

  test('渲染链：光标移出该行后编辑态出现 .cm-md-highlight', async ({ page }) => {
    await openWithDoc(page)

    await selectFirstLine(page)
    await runHighlightFromPanel(page)
    // 把光标移到末行——当前行显示源码，只有移开才会渲染成高亮节点。
    await page.keyboard.press('Control+End')

    await expect(page.locator('.cm-md-highlight')).toHaveCount(1)
    await expect(page.locator('.cm-md-highlight')).toHaveText('高亮这句')
    expect(await getMarkdown(page)).toBe('==高亮这句==\n另一行\n')
  })
})
