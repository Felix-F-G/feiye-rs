/**
 * m1-281 代码块键 `Ctrl-Shift-K` 被 CodeMirror 内建 `Shift-Mod-k`（deleteLine）影子覆盖。
 *
 * 入库：Chief 代写并跑（`tests/**` 维护权归 QA，票面挂「代写：Chief／维护：QA」）。
 *
 * 钉面（票面「可机读断言」的浏览器腿；键位查找机制由 editor-core 单测钉，窗内只钉端到端真路径）：
 * 1. 键路：`甲` 尾光标按 `Control+Shift+K` → 插出空围栏（两个 ```），光标落在围栏之间那行；
 * 2. 键路：有选区按 `Control+Shift+K` → 选区被包进围栏；
 * 3. 回归：该键不再删整行（两行文档按下去两行都还在）——修前实测按 K 会把末行整行删掉。
 *
 * 装置事实：
 *   - 键名一律硬件真值大写 `Control+Shift+K`；小写 `Control+Shift+k` 是 Playwright 特有形态，
 *     会走 CM 的 `Ctrl-k` 分支（删到行尾），与真机不同。
 *   - `getMarkdown` 不含尾换行，断言按 `trimEnd()` 后取。
 */
import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const editor = (page: Page) => page.locator('.cm-content')
const fenceCount = (markdown: string) => markdown.split('```').length - 1

test.describe('m1-281 代码块键', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('键路：无选区按 Control+Shift+K → 插出空围栏，光标落在中间空行', async ({ page }) => {
    await loadMarkdown(page, '甲\n', 'm1-281-empty.md')
    await editor(page).click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Control+Shift+K')

    const markdown = (await getMarkdown(page)).trimEnd()
    expect(markdown.startsWith('甲')).toBe(true)
    expect(fenceCount(markdown)).toBe(2)
    // 光标落点在 `甲\n```\n` 之后（围栏之间的空行行首）：from=2，anchor=from+3+1。
    const selection = await getEditorSelection(page)
    expect(selection?.anchor).toBe(6)
  })

  test('键路：有选区按 Control+Shift+K → 选区被包进围栏', async ({ page }) => {
    await loadMarkdown(page, '甲\n', 'm1-281-selection.md')
    await editor(page).click()
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+Shift+K')

    const markdown = (await getMarkdown(page)).trimEnd()
    expect(fenceCount(markdown)).toBe(2)
    expect(markdown).toContain('甲')
  })

  test('回归：该键不再删整行（两行文档按下去两行都还在）', async ({ page }) => {
    await loadMarkdown(page, '甲\n乙\n', 'm1-281-no-delete.md')
    await editor(page).click()
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Control+Shift+K')

    const markdown = await getMarkdown(page)
    expect(markdown).toContain('甲')
    expect(markdown).toContain('乙')
    expect(fenceCount(markdown)).toBe(2)
  })
})
