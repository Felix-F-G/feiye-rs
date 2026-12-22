import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-31 验证探针（QA 预埋，票 `docs/tickets/m0-31-footnote-refs-in-nonrendered-blocks.md`）：
 * `scanFootnoteRefs` 只跳过围栏/行内代码，HTML 注释、缩进代码块、HTML 块这三类
 * 「源码可见但渲染态不产出内容」的区域里的 `[^x]` 仍被收进编号 → 正文真正的引用
 * 整体偏移（QA 在 M0-26 双轴实测：正文第一个引用显示 2）。
 *
 * 票面复现文档逐字内联（三区域 + 正文一个真引用）；断言「修复后应有状态」：
 * 正文引用编 1、文末区只有它。编号与导出侧共用同一索引，导出侧钉在
 * `tests/unit/footnotes-export.test.ts` 的 `it.fails`（M0-31 一条，本票一起删壳）。
 *
 * **绊线登记（QA 2026-11-13）→ 删壳（QA 2026-11-13，实现 `3611a13`）**：e2e 一条原 `test.fail()`
 * 绊线，干净 HEAD `7f236aa` 实测「expected to fail, but passed」，删壳断言一字不改；导出侧那条
 * `it.fails`（`tests/unit/footnotes-export.test.ts`）实测仍真红——根因是 QA 断言比票面严
 * （`not.toContain('缩进代码块里的定义')` 查整页 HTML，误伤缩进代码块的合法 `<pre><code>`
 * 渲染产物），编号面本身已修对（探针实证：全 HTML 无 fnref-2/fn-2、区里只有 fn-1），
 * 按 M0-26 先例待 Lead 裁定口径修正后另笔删壳。
 */
const DOC = [
  '<!-- 注释里的 [^x] -->',
  '',
  '    [^y]: 缩进代码块里的定义',
  '',
  '<div>[^z]</div>',
  '',
  '正文引用 [^a]，应编 1。',
  '',
  '[^a]: 正文脚注。',
  '',
  '光标停在这一行',
].join('\n')

async function loadDoc(page: Page): Promise<void> {
  await loadMarkdown(page, DOC, 'm0-31-masking.md')
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

test.describe('m0-31: 非渲染区域里的脚注引用不占号', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('注释 / 缩进代码 / HTML 块里的 [^x] 不进编号：正文引用仍是 1，文末区只有它', async ({
    page,
  }) => {
    await loadDoc(page)
    const content = page.locator('.cm-content')

    // 编号不被三区域顶掉：正文唯一的引用就是 1 号（QA 实测当前显示 2）。
    const refs = content.locator('sup.md-footnote-ref')
    await expect(refs).toHaveCount(1)
    await expect(refs).toHaveText('1')
    await expect(refs).toHaveAttribute('data-md-footnote-index', '1')

    // 文末区也只有一个条目，就是正文的那个定义。
    const section = page.locator('section.md-footnotes')
    await expect(section).toBeVisible()
    await expect(section.locator('ol > li')).toHaveCount(1)
    await expect(section.locator('ol > li').first()).toHaveAttribute('data-md-footnote-index', '1')
    await expect(section).toContainText('正文脚注')
  })
})
