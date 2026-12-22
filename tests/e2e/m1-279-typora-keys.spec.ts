/**
 * m1-279 补齐 Typora 键位 e2e（两条浏览器腿）。
 *
 * 入库：Chief 代写（`tests/**` 写区归 QA，本轮 QA 未接令）；维护权归 QA。
 *
 * 钉面（票面验收⑥的两条浏览器腿）：
 * 1. `Ctrl-t`（插入表格）按下去 → 正文出现表格语法，光标落在**第一个单元格内**。
 *    jsdom 只能断言 `key` 字段在命令表里，按下去真会不会走这条命令得窗内验；
 *    m1-281 已经证明「命令表有 key」不等于「按下去执行它」（默认键位表会抢键），
 *    所以这条腿是键位的真实生效证明，不是装饰。
 * 2. `Ctrl-h`（替换）按下去 → `FindPanel` 挂载、替换格可见。
 *
 * 口径订正（Chief 2026-12-05 北京，票面 Notes 同款）：
 * 票面验收②写「焦点落在替换输入格」，与现盘实现不符，也不该改——
 * `FindPanel` 开面板时统一把焦点放**查找框**（`FindPanel.tsx:45-48`，键盘路径第一落点），
 * 与 `Ctrl-F` 同一落点。理由：先说要找什么、再去填替换词，是查找替换的自然顺序；
 * 让 `Ctrl-H` 直接跳进替换格，用户反而得 Shift-Tab 回去填查询词。
 * 所以本腿钉的是真实行为：面板开、替换格在 DOM 里可见、`document.activeElement` 是查找框；
 * 替换格一次点击或 Tab 可达（同面板同组件，不出现第二个查找 UI）。
 */
import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = '甲\n'

const panel = (page: Page) => page.locator('.md-find-panel')
const queryInput = (page: Page) => page.locator('.md-find-query')
const replaceInput = (page: Page) => page.locator('.md-find-replace')

/** 当前焦点元素的 class（面板输入框靠 class 认；无焦点给空串）。 */
async function activeClass(page: Page): Promise<string> {
  return page.evaluate(() => (document.activeElement as HTMLElement | null)?.className ?? '')
}

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-279-keys.md')
  await page.locator('.cm-content').click()
}

test.describe('m1-279 补齐 Typora 键位', () => {
  test('键路：Control+T 插出表格语法，光标落在第一个单元格内', async ({ page }) => {
    await openWithDoc(page)

    await page.keyboard.press('Control+t')

    // 表格模板三段（表头／分隔行／数据行）都进正文。用轮询等 dispatch 落地。
    await expect.poll(() => getMarkdown(page)).toContain('| --- | --- | --- |')
    const md = await getMarkdown(page)
    expect(md).toContain('|  |  |  |')
    // 原文档还在（是插入，不是替换）。
    expect(md).toContain('甲')

    // 光标落第一个单元格内：锚点前两个字符恰是行首分隔符 `| `。
    // 不写死绝对偏移——blockInsertSlot 会给前后加空行，偏移随文档变化，绝对值一改就过期。
    const selection = await getEditorSelection(page)
    if (selection === null) throw new Error('取不到编辑器选区（test bridge 未就绪）')
    expect(md.slice(selection.anchor - 2, selection.anchor)).toBe('| ')
  })

  test('键路：Control+H 打开替换档（面板挂载、替换格在，焦点按现盘落查找框）', async ({ page }) => {
    await openWithDoc(page)

    await page.keyboard.press('Control+h')

    await expect(panel(page)).toBeVisible()
    // 替换档三件套里最关键的一件：替换格只在 mode==='replace' 时渲染。
    await expect(replaceInput(page)).toBeVisible()
    await expect(queryInput(page)).toBeVisible()

    // 焦点落查找框（现盘实现，见文件头「口径订正」）；替换格不在焦点上但可达。
    await expect.poll(() => activeClass(page)).toContain('md-find-query')
    expect(await activeClass(page)).not.toContain('md-find-replace')
  })
})
