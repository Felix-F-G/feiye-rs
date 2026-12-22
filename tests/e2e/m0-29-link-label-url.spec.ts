import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-29 验证探针（QA 预埋，票 `docs/tickets/m0-29-link-label-url-hidden.md`）：
 * 链接**标签文本**里的裸 URL 被当成链接目标 hide 掉——
 * `[see https://x.example](https://y.example)` 渲染成 `see `，`https://x.example` 不见了。
 * 根因：`decorations.ts` 的 `case 'URL'` 只看「有没有 Link 祖先」，目标和标签内的
 * URL 都挂在 `Link` 下面，一个判断误伤两个节点。
 *
 * 票面验收 ↔ 探针对应：
 *   验收 1（文本完整 + 目标仍隐藏）→ 用例 1（`test.fail()`）
 *   验收 2（标签内裸 URL 按裸 URL 样式处理，不 hide）→ 用例 2（`test.fail()`）
 *   验收 3（不回归既有行为）→ 用例 3（普通回归钉：行内链接目标隐藏 / 行内代码不解码 /
 *     autolink 只藏尖括号；`![a](url)` 图片目标隐藏与正文裸 URL 由 all-syntax fixture
 *     冒烟与 Core 单测覆盖，不在这里重复）
 *   验收 4（hide/mark 区间单测）→ Core 写区 `decorations.test.ts`，不进 e2e
 *   验收 5（活动块 0 装饰）→ all-syntax「进出活动态文档零改动」既有形态，不重复
 *
 * **绊线登记（QA 2026-11-13）→ 删壳（QA 2026-11-13，实现 `6300836`）**：用例 1/2 原 `test.fail()`
 * 绊线，干净 HEAD 实测两条均「expected to fail, but passed」，删壳断言一字不改（提交消息引实现
 * hash）；用例 3 现状就该绿，是普通断言。
 */

/** 票面复现文档（验收 1/2 用）：目标 y 隐藏，标签内 x 完整可见。 */
const REPRO = '[see https://x.example](https://y.example)\n\n光标停在这一行\n'

/** 验收 3 的回归钉文档：现状就该全绿，Core 修 M0-29 时不得碰坏。 */
const REGRESSION = [
  '行内链接 [t](https://y.example) 在句中。',
  '',
  '代码内 `[c](https://c.example)` 不装饰。',
  '',
  '自动链接 <https://a.example> 只藏尖括号。',
  '',
  '光标停在这一行',
].join('\n')

async function loadDoc(page: Page, doc: string, name: string): Promise<void> {
  await loadMarkdown(page, doc, name)
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

test.describe('m0-29: 链接文本里的裸 URL 不被隐藏', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('标签文本完整可见，链接目标仍隐藏（票面验收 1）', async ({ page }) => {
    await loadDoc(page, REPRO, 'm0-29-label-url.md')
    const content = page.locator('.cm-content')

    // 链接文本一字不少（修复前标签 URL 被 hide，整行只剩 `see `）。
    await expect(content.locator('.cm-line', { hasText: 'see' })).toHaveText(
      'see https://x.example',
    )
    // 目标该藏照藏：真正的 URL（括号里那个）不露源码。
    await expect(content).not.toContainText('https://y.example')
  })

  test('标签内裸 URL 按裸 URL 样式处理：挂 cm-md-link、指向自身、字符不 hide（票面验收 2）', async ({
    page,
  }) => {
    await loadDoc(page, REPRO, 'm0-29-label-url.md')
    const content = page.locator('.cm-content')

    // 修复前该 URL 被整段 hide，DOM 里没有这个元素；修复后按裸 URL 装饰。
    const url = content.locator('.cm-md-link[data-href="https://x.example"]')
    await expect(url).toHaveCount(1)
    await expect(url).toHaveText('https://x.example')
  })

  test('回归钉：行内链接目标隐藏、行内代码不解码、autolink 只藏尖括号（票面验收 3）', async ({
    page,
  }) => {
    await loadDoc(page, REGRESSION, 'm0-29-regression.md')
    const content = page.locator('.cm-content')

    // 行内链接：文字保留，目标隐藏。
    await expect(content.locator('.cm-line', { hasText: '行内链接' })).toHaveText(
      '行内链接 t 在句中。',
    )
    await expect(content).not.toContainText('https://y.example')
    // 行内代码：反引号是 marker（M0-2 起渲染态隐藏），「不解码/不装饰」指链接装饰
    // 不进代码区——内容原样保留为纯文本，行内不生成任何 a 元素。
    const codeLine = content.locator('.cm-line', { hasText: '代码内' })
    await expect(codeLine).toHaveText('代码内 [c](https://c.example) 不装饰。')
    await expect(codeLine.locator('a')).toHaveCount(0)
    // autolink：尖括号是标记（隐藏），URL 是内容（可见）。
    await expect(content.locator('.cm-line', { hasText: '自动链接' })).toHaveText(
      '自动链接 https://a.example 只藏尖括号。',
    )
  })
})
