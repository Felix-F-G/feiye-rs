import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-136 浏览器腿：任务项行的行内 markdown 必须被扫描（票
 * `docs/tickets/m1-136-task-item-inline-scan-skipped.md`，0.17.0 必修）。
 *
 * 缺陷面：`packages/editor-core/src/decorations.ts` 的 `collectBlockInline` 门
 * `INLINE_SCAN_KINDS`（heading/paragraph/table）不含 `listItem`；任务项内容直接挂在
 * ListItem 上、没有 Paragraph 子块，于是**整块不做行内扫描**——非活动态下粗体、
 * 行内代码、链接等源码原样外露。普通列表项有 paragraph 子块，不复发（对照组）。
 *
 * 判据（票面「验收判据」）：① 非活动任务项行 DOM 有 `cm-md-strong`／`cm-md-code-inline`、
 * 文本无字面 `**`／反引号；② 活动行行为不变（源码展开语义不回归）；③ 普通列表项对照
 * 组不回归。
 *
 * **绊线登记（已销）**：用例 ①②（未勾／已勾任务项）曾装 `test.fail()`（票号 M1-136）；
 * 实现笔 `ec04644` 入库后先实测到「Expected to fail, but passed」×2（带壳跑
 * `/tmp/qa-m1136-shell.log`，收集 4 条／2 failed／EXIT=1），随即删壳、断言一字未改。
 * 用例 ③④（活动行、普通列表对照组）**自始在壳外**，现状即绿，是守卫不是修复证据
 * （不写「修复前会红」）。
 */

const DOC = [
  '- [ ] 未勾任务项 **粗体** 与 `行内代码` 都要收起来',
  '- [x] 已勾任务项 **加粗** 与 `code` 也要收起来',
  '- 普通列表项 **粗体** 与 `行内代码` 对照组',
  '- [ ] 纯文本任务项没有行内标记',
  '',
  '光标停在这一行',
].join('\n')

/** 光标停在文末段落行，使上方所有列表行处于非活动态（M0-18 起同款做法）。 */
async function parkCursorAtEnd(page: Page): Promise<void> {
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

/** 取包含给定文本的那一行（`hasText` 命中多行时取第一条，本 doc 各行文本互不重叠）。 */
function lineOf(page: Page, text: string) {
  return page.locator('.cm-content .cm-line', { hasText: text }).first()
}

test.describe('M1-136 任务项行内扫描（非活动任务项的粗体／行内代码不许外露源码）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1000 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-136-task-inline.md')
    await parkCursorAtEnd(page)
  })

  test('① 非活动「未勾」任务项：粗体与行内代码渲染、无源码外露', async ({ page }) => {
    const line = lineOf(page, '未勾任务项')
    await expect(line.locator('.cm-md-strong')).toHaveCount(1)
    await expect(line.locator('.cm-md-code-inline')).toHaveCount(1)

    const text = await line.innerText()
    expect(text, '非活动任务项行不许出现字面 ** 定界符').not.toContain('**')
    expect(text, '非活动任务项行不许出现字面反引号').not.toContain('`')
    // 内容本身要在（隐藏的是定界符，不是整句）。
    expect(text).toContain('粗体')
    expect(text).toContain('行内代码')
  })

  test('② 非活动「已勾」任务项：同上（已勾不是豁免条件）', async ({ page }) => {
    const line = lineOf(page, '已勾任务项')
    await expect(line.locator('.cm-md-strong')).toHaveCount(1)
    await expect(line.locator('.cm-md-code-inline')).toHaveCount(1)

    const text = await line.innerText()
    expect(text).not.toContain('**')
    expect(text).not.toContain('`')
  })

  test('③ 活动行行为不变：点进任务项该行，源码展开（守卫）', async ({ page }) => {
    const line = lineOf(page, '未勾任务项')
    await line.getByText('粗体').click()

    // 活动行 = 光标所在行：源码展开语义照旧（`**` 与反引号回来）。
    await expect(line).toContainText('**粗体**')
    await expect(line).toContainText('`行内代码`')
    // 该行成为活动行后不再挂着行内装饰（源码就是源码）。
    await expect(line.locator('.cm-md-strong')).toHaveCount(0)
  })

  test('④ 对照组不回归：普通列表项（有 paragraph 子块）行内装饰照旧（守卫）', async ({ page }) => {
    const line = lineOf(page, '普通列表项')
    await expect(line.locator('.cm-md-strong')).toHaveCount(1)
    await expect(line.locator('.cm-md-code-inline')).toHaveCount(1)

    const text = await line.innerText()
    expect(text).not.toContain('**')
    expect(text).not.toContain('`')
  })
})
