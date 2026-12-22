/**
 * M0-19：坏 front matter YAML 只进状态栏，不挡正文（QA 写区 `tests/**`）。
 *
 * 票面验收有一条只能在这一层证明：*「YAML 非法仍整段隐藏；warning 进状态栏」*。
 * 纯函数 `frontMatterWarning()` 的单测已覆盖「该不该显示、文案带不带行号」
 * （`apps/desktop/src/renderer/src/editor/frontmatter-warning.test.ts`），
 * 这里补的是**接线**：那段结论真的被 `App.tsx` 渲染到 `.app__meta` 里，
 * 并且切标签时跟着激活标签走、完好标签上不残留。
 *
 * 断言口径：
 * - 行号是 **1 基文件行号**，开头那条 `---` 是第 1 行，所以 `title: [unclosed`
 *   在第 2 行 → 标签文案固定为 `front matter YAML 第 2 行有误`；`title` 属性里是库原话。
 * - 「整段隐藏」只在 front matter **非活动块**时成立：光标在文首时它是活动块、显示源码。
 *   所以先 `Control+End` 把光标移出该块，再断言可见文本里没有 `title:` 与 `---`。
 * - 坏 YAML 不是文档坏了：桥取回的 Markdown 必须与载入原文逐字节相等（不挡编辑与保存）。
 */
import { expect, test, type Page } from '@playwright/test'

import {
  activateTab,
  assertNoPageError,
  editorText,
  getMarkdown,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

const WARN = '[data-testid="frontmatter-warning"]'

const BAD_YAML = '---\ntitle: [unclosed\n---\n\n# 正文标题\n\n正文段落。\n'
const GOOD_YAML = '---\ntitle: 合法标题\ntags:\n  - a\n---\n\n# 正文标题\n\n正文段落。\n'

/** 把光标移出 front matter 块：它变成非活动块才会被整段隐藏。 */
async function moveCaretToEnd(page: Page): Promise<void> {
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+End')
}

test.describe('M0-19：front matter YAML 错误进状态栏、正文照常', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('非法 YAML：状态栏点名 1 基行号，正文照常渲染，取回文本逐字节不变', async ({ page }) => {
    await loadMarkdown(page, BAD_YAML, 'bad.md')
    await moveCaretToEnd(page)

    const warn = page.locator(WARN)
    await expect(warn).toBeVisible()
    await expect(warn).toHaveText('front matter YAML 第 2 行有误')
    await expect(warn).toHaveAttribute('title', /front matter YAML 非法/)

    // 正文照常：标题渲染出来；front matter 整段隐藏（源码里的 `title:` 与两条 `---` 都不可见）
    await expect(editorText(page)).toContainText('正文标题')
    await expect(editorText(page)).toContainText('正文段落。')
    await expect(editorText(page)).not.toContainText('title:')
    await expect(page.locator('.cm-md-hr')).toHaveCount(0)

    // 坏 YAML 不挡保存：桥取回的 Markdown 与载入原文逐字节相等
    expect(await getMarkdown(page)).toBe(BAD_YAML)
    await assertNoPageError(page, 'M0-19 非法 YAML')
  })

  test('合法 YAML：不显示警告，front matter 仍整段隐藏', async ({ page }) => {
    await loadMarkdown(page, GOOD_YAML, 'good.md')
    await moveCaretToEnd(page)

    await expect(page.locator(WARN)).toHaveCount(0)
    await expect(editorText(page)).toContainText('正文标题')
    await expect(editorText(page)).not.toContainText('title:')
    await expect(editorText(page)).not.toContainText('tags:')
    expect(await getMarkdown(page)).toBe(GOOD_YAML)
    await assertNoPageError(page, 'M0-19 合法 YAML')
  })

  test('`---` 不在第 0 偏移：只是分隔线，不报 YAML 错', async ({ page }) => {
    // 正文在前 → 按票面歧义裁定第 3 条，这是 hr，不是坏 front matter。
    // 报错会把正常文档点成红的，所以这条必须为 0 条警告。
    const text = '段落在前。\n\n---\n\n后面正文。\n'
    await loadMarkdown(page, text, 'hr.md')

    await expect(page.locator(WARN)).toHaveCount(0)
    await expect(editorText(page)).toContainText('段落在前。')
    await assertNoPageError(page, 'M0-19 文首 hr')
  })

  test('切标签：警告跟着激活标签走，完好标签上不残留', async ({ page }) => {
    await openTab(page, 'good.md', GOOD_YAML)
    await openTab(page, 'bad.md', BAD_YAML)
    await expect(page.locator(WARN)).toBeVisible()

    await activateTab(page, 'good.md')
    await expect(page.locator(WARN)).toHaveCount(0)

    await activateTab(page, 'bad.md')
    await expect(page.locator(WARN)).toHaveText('front matter YAML 第 2 行有误')
    await assertNoPageError(page, 'M0-19 切换标签')
  })
})
