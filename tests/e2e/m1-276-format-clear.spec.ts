/**
 * m1-276 清除格式 `format.clear` e2e（四条腿）。
 *
 * 入库：Chief 代写并跑（`tests/**` 维护权归 QA，票面挂「代写：Chief／维护：QA」）。
 *
 * 钉面（票面验收第 4 条的浏览器腿；语义矩阵是 editor-core 单测，窗内只钉端到端真路径）：
 * 1. 命令栏「格式」面板有「清除格式」入口，键位提示逐字 `Ctrl-\`（命令表现值）；
 * 2. 选区路：整篇选中触发 → 行内标记全剥、文字保留（含链接留文字不留空括号）；
 * 3. 围栏块不碰：``` 围栏内的 `**` 原样留，围栏外的照清（票面「块级不碰」的窗口侧证据）；
 * 4. 光标路：无选区、光标落在加粗节点里触发 → 只清该节点，其余不动。
 *
 * 装置事实：
 *   - 键位按 Playwright 键名写 `Control+Backslash`（`\` 的键名），与命令表 `Ctrl-\` 同键；
 *     1.12.0（m1-294）起清除格式从 `Ctrl-Shift-\` 让回 Typora 原键 `Ctrl-\`（无 Shift，
 *     那个位置的侧栏已改 `Ctrl+Shift+L`）；
 *   - 选区一律键序落定（`Control+a`／`Control+Home`＋`ArrowRight`），不点坐标；
 *   - 围栏文档用数组拼，避免模板字符串里的反引号与围栏符打架。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const CLEAR_KEY = 'Control+Backslash'

const INLINE_DOC = '**加粗** 与 ==高亮== 和 [链接](https://x.example)\n'

const FENCE_DOC = ['```', '**围栏内不清**', '```', '普通 **粗** 段落', ''].join('\n')

const CARET_DOC = '前 **粗体** 后\n'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

test.describe('m1-276 清除格式 format.clear', () => {
  test('命令栏格式面板有「清除格式」入口，键位提示逐字 Ctrl-\\', async ({ page }) => {
    await openWithDoc(page, INLINE_DOC, 'm1-276-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="format.clear"]')
    await expect(item).toHaveCount(1)
    // 项的 textContent = 标签 + 键位芯片，标签断言取标签节点（行内键位另断）。
    await expect(item.locator('.app__format-label')).toHaveText('清除格式')
    await expect(item.locator('[data-format-key]')).toHaveText('Ctrl-\\')
  })

  test('选区路：整篇选中清后只剩纯文字，链接不留空括号', async ({ page }) => {
    await openWithDoc(page, INLINE_DOC, 'm1-276-select.md')

    await editor(page).click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press(CLEAR_KEY)

    expect(await getMarkdown(page)).toBe('加粗 与 高亮 和 链接\n')
  })

  test('围栏块不碰：围栏内 ** 原样留、围栏外照清', async ({ page }) => {
    await openWithDoc(page, FENCE_DOC, 'm1-276-fence.md')

    await editor(page).click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press(CLEAR_KEY)

    expect(await getMarkdown(page)).toBe(
      ['```', '**围栏内不清**', '```', '普通 粗 段落', ''].join('\n'),
    )
  })

  test('光标路：无选区、光标在加粗节点内，只清该节点', async ({ page }) => {
    await openWithDoc(page, CARET_DOC, 'm1-276-caret.md')

    await editor(page).click()
    await page.keyboard.press('Control+Home')
    // 「前 」2 字 + 「**」2 符 → 偏移 4 落在「粗」上，处于加粗节点内。
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight')
    await page.keyboard.press(CLEAR_KEY)

    expect(await getMarkdown(page)).toBe('前 粗体 后\n')
  })
})
