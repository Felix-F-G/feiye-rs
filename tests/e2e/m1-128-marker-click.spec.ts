import { expect, test } from '@playwright/test'
import {
  assertNoPageError,
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  toLf,
} from './bridge'

/**
 * M1-128：`MarkerWidget.eq` 放宽为视觉字段判等后，marker widget DOM 跨编辑复用，
 * 点击的源位置必须点击时动态解析（`markerRangeAt`），不能读构造期缓存——
 * 缓存在复用后必过期。
 *
 * 断言口径与 `preview.test.ts` M0-18 组两条
 * M1-128 单测一致：
 *   - 静态落位：点 bullet 标记 → 光标落标记区间终点、该行源码露出、文档不变；
 *   - 漂移落位：编辑点后方标记源坐标漂移（[4,5]→[6,7]）且 DOM 被判等复用后，
 *     点击仍落**当前**源位置。守卫语义（QA 审核条件①）：若放宽 eq 却改回读构造
 *     期缓存，会落 5、进第 1 行 `ab` 中间——该中间态从未作为提交存在过，本用例
 *     只作防「缓存化回潮」的守卫；修复证据＝`preview.viewport-rewrite-audit.test.ts`
 *     的稳态 eq 断言（旧 eq 含源坐标、漂移必判不等必重建、点击同样落 7）；
 *   - 引用腿＝渲染守卫（**不是可点目标**）：quote marker `display: none`
 *     （`themes/widgets.css:442-446`），真机上点不到。本 spec **不用 `force: true`、
 *     不派发合成事件**；第三条点的是该行**正文文本**，只钉 `>` 源码不外露与行展开。
 *     引用 marker 的点击落位语义只有程序化腿＝单测直接 `dispatchEvent('mousedown')`
 *     （`preview.test.ts:397-408`），e2e 不冒充真机可点。
 *
 * 坐标（归一化 doc）：两个 `- ` marker = [0,1]/[4,5]（marker 只覆盖 `-` 单字符），
 * `> ` quote marker = [9,11]（覆盖两字符）；第 1 行行中插 2 字符后第二个 bullet
 * 漂到 [6,7]。
 *
 * 断言面：只断 **选区坐标（`getSelection`）＋marker 计数＋行文本**；不读 marker 的
 * `textContent` 与 `dataset`——`eq` 已放宽为视觉字段判等，DOM 会跨键复用，那些值
 * 正是会随键入漂移的面，断它们等于把过期值写进期望。
 */

const DOC = '- 甲\n- 乙\n\n> 引用\n\n尾行\n'

test.describe('M1-128 标记点击落位（动态解析）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-128-marker-click.md')
    // 载入后光标在文档开头、第 1 行是活动块（无 marker）；先点尾行让全部标记出现。
    await page.locator('.cm-content .cm-line').filter({ hasText: '尾行' }).click()
    await expect(page.locator('.cm-content .md-marker--bullet')).toHaveCount(2)
    await expect(page.locator('.cm-content .md-marker--quote')).toHaveCount(1)
  })

  test('静态落位：点 bullet 标记光标落区间终点、该行源码露出、文档不变', async ({ page }) => {
    const bullets = page.locator('.cm-content .md-marker--bullet')
    await bullets.nth(1).click()

    expect(await getEditorSelection(page)).toEqual({ anchor: 5, head: 5 })
    // 第 2 行变活动块：源码 `- 乙` 露出、该行 marker 撤销；第 1 行 marker 不受影响。
    const line2 = page.locator('.cm-content .cm-line').filter({ hasText: '乙' })
    await expect(line2).toContainText('- 乙')
    await expect(line2.locator('.md-marker--bullet')).toHaveCount(0)
    await expect(bullets).toHaveCount(1)
    expect(await getMarkdown(page)).toBe(toLf(DOC))
    await assertNoPageError(page, '静态点击')
  })

  test('漂移落位：编辑使后方标记源坐标漂移、DOM 复用后点击仍落当前源位置', async ({ page }) => {
    const bullets = page.locator('.cm-content .md-marker--bullet')
    // QA 审核条件②：把「DOM 复用」从前提变成机读断言——漂移前抓第 2 行 marker
    // 节点，漂移后与现存唯一 bullet 比同一体。eq 放宽后 CM6 应复用同一 widget DOM；
    // 若未来行为变化导致重建，这条先红，提示坐标守卫失去前提（改走纯行为守卫）。
    const markerBefore = await bullets.nth(1).elementHandle()
    expect(markerBefore, '漂移前第 2 行 marker 应在 DOM').toBeTruthy()

    // 点第 1 行 marker（head=1）→ 右移一格到 `- ` 之后 → 键入 `ab`：
    // 第 1 行变 `- ab甲`，第 2 行 marker 源坐标 [4,5]→[6,7]，其 DOM 被判等复用。
    await bullets.nth(0).click()
    expect(await getEditorSelection(page)).toEqual({ anchor: 1, head: 1 })
    await page.keyboard.press('ArrowRight')
    await page.keyboard.type('ab')
    await expect.poll(() => getMarkdown(page)).toBe('- ab甲\n- 乙\n\n> 引用\n\n尾行\n')

    // 第 1 行活动、其 marker 已撤销；剩下的唯一 bullet 就是第 2 行的复用 DOM。
    await expect(bullets).toHaveCount(1)
    const markerAfter = await bullets.nth(0).elementHandle()
    expect(markerAfter, '漂移后复用 marker 应在 DOM').toBeTruthy()
    expect(
      await page.evaluate(([a, b]) => a === b, [markerBefore, markerAfter]),
    ).toBe(true)
    await bullets.nth(0).click()
    // 若放宽 eq 却仍读构造期缓存，这里会落 5（第 1 行 `ab` 中间）——守卫点。
    expect(await getEditorSelection(page)).toEqual({ anchor: 7, head: 7 })
    await assertNoPageError(page, '漂移点击')
  })

  test('引用标记：无字形不可点，`>` 源码不外露、点行文本源码展开', async ({ page }) => {
    // quote marker `display: none`（themes/widgets.css:442-446），不可作为点击目标：
    // Core 首轮（2026-11-20 21:42Z）对它直接 click 实测 30s 超时——这是「不可点」的
    // 旁证，不是本卷判据。引用落位语义由单测程序化 mousedown 钉住
    // （preview.test.ts:397-408）；本 spec 不设 force、不派发合成事件，只钉渲染与展开。
    const quotes = page.locator('.cm-content .md-marker--quote')
    await expect(quotes).toHaveCount(1)
    const quoteLine = page.locator('.cm-content .cm-line').filter({ hasText: '引用' })
    const text = await quoteLine.innerText()
    expect(text).not.toContain('>')

    await quoteLine.click()
    await expect(quoteLine).toContainText('> 引用')
    expect(await getMarkdown(page)).toBe(toLf(DOC))
    await assertNoPageError(page, '引用行')
  })
})
