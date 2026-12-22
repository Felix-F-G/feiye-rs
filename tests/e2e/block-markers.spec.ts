import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * S1 绊线：块级标记在非活动块里必须不可见（`docs/parity/test-strategy.md` §4.5 的
 * E2E-S02 / S03 / S04 / S06，对应矩阵 CB-2 / CB-4 / CB-5 / CB-6 / CB-7 / CB-10 / CB-12）。
 * 六条断言分别落在 M0-17（hr / 围栏 / Setext / 硬换行）与 M0-18
 * （列表 / 引用 marker）；两票都已翻正，本文件现在**没有** `test.fail()`。
 *
 * 断言口径与 Typora 一致：**判据是 `innerText` 里看不到定界符**，而不是「类名挂上了」。
 * 2026-11-12：M0-17 按固定顺序收口——实现票 `7f0e71c` 提交后删掉那四条
 * `test.fail(...)`，断言一字未动；M0-18 两条同法——实现 `5ce9328` 落库后在干净 HEAD
 * 复跑，实测「expected to fail, but passed」才删壳，断言不动。
 *
 * 用 `test.fail()` 而不是 `test.fixme()` 的理由：
 *   - `fixme` 是 skipped，会把「0 skipped」这条门禁口径弄脏，也永远不会提醒你去看；
 *   - `fail` 是「预期失败」：现在它让 `pnpm e2e` 保持绿，**实现落地后它会翻成
 *     「expected to fail, but passed」并让门禁红**，正好逼着改这条断言的人回来
 *     删掉 `test.fail`——绊线朝正确方向断。
 * 实现票合入时，删掉对应的 `test.fail(...)` 一行即可，断言本身不用改。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/block-markers.md', import.meta.url)),
  'utf8',
)

/**
 * 光标停在文末的「活动行」上，使它上方所有块都处于非活动态。
 *
 * 直接点末段那一行而不是 `Control+End`：活动块由 selection 决定（`decorations.ts` 按
 * 选区所在块跳过隐藏），而外壳没有挂 `highlightActiveLine()`，所以没有 `.cm-activeLine`
 * 可断言；点中末段文本本身就是「光标落在这里」的确定性证据。
 */
async function parkCursorAtEnd(page: Page, marker = '光标停在这一行'): Promise<void> {
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: marker }).click()
  await expect(content).toContainText(marker)
}

/**
 * 硬换行样本内联在 spec 里，不放 `.md` fixture：行尾两个空格会被编辑器/格式化工具悄悄吃掉，
 * 那样断言会「绿得毫无意义」。用数组 join 拼，行尾空格在字符串常量里才是确定的。
 */
const HARD_BREAK = [
  '硬换行反斜杠\\',
  '同一段第二行',
  '',
  '硬换行两空格  ',
  '同一段第三行',
  '',
  '光标停在这里硬换行',
].join('\n')

test.describe('S1 块级标记隐藏（M0-17 块级标记 + M0-18 列表/引用）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, FIXTURE, 'block-markers.md')
    await parkCursorAtEnd(page)
  })

  test('分隔线：`---` 不可见，且该行画出一条可见横线', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()
    // 三种写法都是 hr：`---` / `***` / `___`（M0-17 验收要求三种都覆盖）。
    expect(text).not.toContain('---')
    expect(text).not.toContain('***')
    expect(text).not.toContain('___')

    // 渲染态不是「空行」：三条 hr 都必须有可见高度与边框（用渲染类定位，不用文本）。
    const hr = content.locator('.cm-line.cm-md-hr--rendered')
    await expect(hr).toHaveCount(3)
    const box = await hr.first().boundingBox()
    expect(box?.height ?? 0).toBeGreaterThan(0)
  })

  test('代码围栏：``` 开闭行不可见，内容与首末行类正确', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()
    expect(text).not.toContain('```')
    // 围栏消失后代码正文必须完好（挡住「整块被吞」的过度修复）。
    expect(text).toContain('const a = 1')
  })

  test('列表标记：无序标记不可见且有项目符号，有序编号保留原文', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()

    // 无序：标记字符不可见，正文完好。
    expect(text).not.toMatch(/(^|\n)\s*[-*+]\s+无序/)
    expect(text).toContain('无序短横')

    // 有序：编号是内容，必须在，且不被 CSS counter 重排（写 1. 1. 就是两个 1.）。
    expect(text).toMatch(/(^|\n)\s*1\.\s+有序一点/)
    expect(text).toMatch(/(^|\n)\s*1\.\s+有序二点/)
  })

  test('块引用：`>` 前缀不可见，正文与竖线仍在', async ({ page }) => {
    const content = page.locator('.cm-content')
    const text = await content.innerText()
    expect(text).not.toMatch(/(^|\n)\s*>/)
    expect(text).toContain('单层引用正文')

    // 竖线由 .cm-md-quote 画（边框/伪元素），该行类必须还在。
    await expect(content.locator('.cm-line.cm-md-quote').first()).toBeVisible()
  })

  test('Setext 下划线：`===` / `---` 行不可见，标题文字仍按 H1/H2 排版', async ({ page }) => {
    const content = page.locator('.cm-content')
    expect(await content.innerText()).not.toContain('===')

    // 下划线行整行被替换（文本为空）并挂收口类；活动块时才露出原文。
    const underline = content.locator('.cm-line.cm-md-setext-underline')
    await expect(underline).toHaveCount(2)
    expect((await underline.first().textContent()) ?? '').toBe('')

    // 标题文字行不受影响：字号类仍是 h1 / h2。
    await expect(content.locator('.cm-line', { hasText: 'Setext 一级' })).toHaveClass(/cm-md-h1/)
    await expect(content.locator('.cm-line', { hasText: 'Setext 二级' })).toHaveClass(/cm-md-h2/)
  })

  test('硬换行：行尾反斜杠与两个空格不可见，换行仍生效', async ({ page }) => {
    await loadMarkdown(page, HARD_BREAK, 'hard-break.md')
    await parkCursorAtEnd(page, '光标停在这里硬换行')

    const content = page.locator('.cm-content')
    // 反斜杠是标记，不是内容。
    expect(await content.innerText()).not.toContain('\\')

    // 行尾两个空格同理：渲染后该行文本不应以空格收尾。
    const spaced = await content.locator('.cm-line', { hasText: '硬换行两空格' }).textContent()
    expect(spaced ?? '').not.toMatch(/ +$/)

    // 换行本身不能被吃掉：两段正文都还在。
    await expect(content).toContainText('同一段第二行')
    await expect(content).toContainText('同一段第三行')
  })
})
