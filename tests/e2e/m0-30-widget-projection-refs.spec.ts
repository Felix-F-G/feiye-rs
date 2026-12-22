import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-30 验证探针（QA 预埋，票 `docs/tickets/m0-30-widget-projection-references.md`，
 * 契约 ADR-0007）：整块 widget（表格）内的引用式链接要与正文同语义——
 * 现状 `projectWidgetNode` 只跑 `parseFragment(source)`，片段内没有定义表，
 * 表格单元格里 `[a]` / `[a][ref]` / `[ref][]` 显示字面量，同一语法在正文里是可点的。
 *
 * **票面矛盾点（QA 2026-11-13 记录；Chief 2026-11-13 终裁）**：验收 1 原文
 * 「`| [a] | [a][ref] | [ref][] |` 配 `[ref]: https://e.com "t"`，三个单元格都渲染成
 * `<a … href="https://e.com">`」看似与验收 2 冲突。终裁：**不冲突，同一规则**——`[a]`
 * 是 shortcut 引用，没有 `[a]:` 定义时保持字面量（= 验收 2「未定义引用保持字面量」）；
 * 票面看着该成链接，是把 fixture 里的 `[ref]:` 错当成了 `[a]` 的定义。处置：
 * **验收 1 的 fixture 补 `[a]: https://a.example`**，三格都断成链接；未定义情形归
 * 验收 2（`[nope]`，普通钉，现状即绿，不留 `.fail`）。探针形态：
 *   - 用例 1 `test.fail()`：三格都断成 `<a class="md-link">`（格 1 shortcut 命中
 *     `[a]: https://a.example`；格 2/3 full / collapsed 命中 `[ref]`，title `t`）；
 *   - 用例 2 普通断言：未定义引用保持字面量（验收 2，现状即绿）；
 *   - 用例 3 普通断言：表格内行内链接（验收 4，现状已对）。
 * 缓存键 / 签名 / 性能口径是 Core 单测层（票面验收 3/7），不进 e2e。
 *
 * **绊线登记（QA 2026-11-13）→ 删壳（QA 2026-11-13，实现 `b190fa0`）**：用例 1 原 `test.fail()`
 * 绊线，干净 HEAD 实测「expected to fail, but passed」，删壳断言一字不改（提交消息引实现
 * hash）；用例 2/3 现状就该绿，是普通断言。
 */

/** 票面验收 1 fixture（Chief 终裁：补 `[a]` 的定义，三格都该成链接）+ 光标行。 */
const DOC = [
  '[a]: https://a.example',
  '[ref]: https://e.com "t"',
  '',
  '| [a] | [a][ref] | [ref][] |',
  '| --- | --- | --- |',
  '',
  '光标停在这一行',
].join('\n')

/** 票面验收 2：未定义引用与导出侧同语义——字面量、不吞字符、不抛错。 */
const UNDEFINED_REF = [
  '| [nope] |',
  '| --- |',
  '',
  '光标停在这一行',
].join('\n')

/** 票面验收 4（表格部分）：行内 `[a](url)` 不需要定义表，现状就该是链接。 */
const INLINE_LINK = [
  '| 行内链接 |',
  '| --- |',
  '| [a](https://inline.example) |',
  '',
  '光标停在这一行',
].join('\n')

async function loadDoc(page: Page, doc: string, name: string): Promise<void> {
  await loadMarkdown(page, doc, name)
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

test.describe('m0-30: widget 区块内的引用式链接投影', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('三格引用式链接按文档定义解析成链接（票面验收 1，fixture 补 [a] 定义）', async ({ page }) => {
    await loadDoc(page, DOC, 'm0-30-projection.md')

    const grid = page.locator('.cm-content .md-table__grid')
    await expect(grid).toHaveCount(1)

    // 表头三格：`[a]`（shortcut，命中 `[a]: https://a.example`）、`[a][ref]`（full）、`[ref][]`（collapsed，后两者命中 `[ref]`）。
    const head = page.locator('.cm-content .md-table th.md-table__cell--head')
    await expect(head).toHaveCount(3)

    const shortcut = head.nth(0).locator('a.md-link')
    await expect(shortcut).toHaveCount(1)
    await expect(shortcut).toHaveAttribute('href', 'https://a.example')
    await expect(shortcut).not.toHaveAttribute('title') // shortcut 定义无 title，不得串用 `[ref]` 的
    await expect(shortcut).toHaveText('a')

    for (const cell of [head.nth(1), head.nth(2)]) {
      const link = cell.locator('a.md-link')
      await expect(link).toHaveCount(1)
      await expect(link).toHaveAttribute('href', 'https://e.com')
      await expect(link).toHaveAttribute('title', 't')
      await expect(link).toHaveText(/[a-z]+/i) // 链接文本保留，不是空壳
    }
  })

  test('未定义引用保持字面量，不生成链接、不吞字符（票面验收 2）', async ({ page }) => {
    await loadDoc(page, UNDEFINED_REF, 'm0-30-undefined.md')

    const cell = page.locator('.cm-content .md-table th.md-table__cell--head').first()
    await expect(cell).toHaveText('[nope]')
    await expect(cell.locator('a')).toHaveCount(0)
  })

  test('回归钉：行内 `[a](url)` 在表格单元格里照常成链接（票面验收 4，表格部分）', async ({
    page,
  }) => {
    await loadDoc(page, INLINE_LINK, 'm0-30-inline.md')

    const cell = page.locator('.cm-content .md-table td.md-table__cell').first()
    const link = cell.locator('a.md-link')
    await expect(link).toHaveCount(1)
    await expect(link).toHaveAttribute('href', 'https://inline.example')
    await expect(link).toHaveText('a')
  })
})
