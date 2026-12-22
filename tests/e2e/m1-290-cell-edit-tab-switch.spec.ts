/**
 * M1-290 表格格内编辑态未提交时切 tab，末尾格输入丢失（1.9.0 真机）。
 *
 * 真机症状（锋哥 2026-12-06 北京下午回填，逐字）：「在回填表某一行写入文字（例如第九行），
 * 切换tab再回来，写入的文字丢失。」（1.5.3 那次是整表全丢，这次只丢末尾的输入。）
 *
 * 判据（票面验收标准第一条）：格内打字、焦点不离开格子 → 点标签条切走 → 点回来 →
 * 前面各行留存、末尾格输入不丢。修法 `9d1d0460`（focusout 提交点 + document 级
 * mousedown 守卫）落地前本条红在「切回后 doc 里没有刚打的字」，落地后转绿；本文件
 * 不带 `test.fail()` 壳，修好即绿。红绿两段读数见 `tests/e2e/README.md` 的 m1-290 段。
 *
 * 装置：全真键路径——点格进编辑态（进态即全选）、`page.keyboard.type` 打字、**不按
 * Enter／Tab 收尾**，直接点另一标签的 `.tab__label`（真 mousedown／click，不是桥调用）；
 * 切回同样点标签条。零 mock、零合成 paste／mousedown。
 *
 * 为什么必须真浏览器：丢字发生在「视图切走时缓存拿的是未写回的 host.state」——
 * `table-edit.test.ts` 的 jsdom 装置没有第二条标签，也没有应用层 switchTo 的缓存时序。
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  assertNoPageError,
  getMarkdown,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
  tabButton,
} from './bridge'

/** 表格档所在标签（真机「回填表」形状：前置段落 + 9 行体部，第 9 行就是末尾行）。 */
const TABLE_TAB = '回填表.md'
const OTHER_TAB = '旁注.md'
const OTHER_DOC = '# 旁注\n\n另一份文档。\n'

const BODY_ROWS = 9
const DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  ...Array.from({ length: BODY_ROWS }, (_, i) => `| 行${i + 1} | ${i + 1} |`),
  '',
].join('\n')

const GRID = '.cm-content table.md-table__grid'
const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态的表征：渲染态下分隔行不在 DOM 文本里。 */
const SOURCE_MARK = '| --- |'

/** 体部格（tbody 第 row 行第 col 列）：row 8 ＝第 9 行＝末尾行。 */
function bodyCell(page: Page, row: number, col: number): Locator {
  return page.locator(`${GRID} tbody tr`).nth(row).locator('td').nth(col)
}

/** 点前置段落让表格脱离活动态——渲染成表格形状才有点得进去的格子。 */
async function leaveTable(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await expect(page.locator(GRID)).toHaveCount(1)
  await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
}

/**
 * 开第二份文档再点回表格档：两条标签都在标签条上，之后的切走／切回全走真实点击。
 * 返回后断言当前是表格档、doc 与载入时一致。
 */
async function twoTabsReady(page: Page): Promise<void> {
  await openTab(page, OTHER_TAB, OTHER_DOC)
  await expect(page.locator('.tab--active')).toContainText(OTHER_TAB)
  await tabButton(page, TABLE_TAB).click()
  await expect(page.locator('.tab--active')).toContainText(TABLE_TAB)
  await expect.poll(() => getMarkdown(page)).toBe(DOC)
  await leaveTable(page)
}

/** 点进第 9 行第一格，等格内编辑面出现并带着原文（进态即全选）。 */
async function enterLastRowCell(page: Page): Promise<Locator> {
  await bodyCell(page, BODY_ROWS - 1, 0).click()
  const editor = page.locator(CELL_EDITOR)
  await expect(editor).toHaveCount(1)
  await expect(editor).toHaveValue(`行${BODY_ROWS}`)
  await expect(editor).toBeFocused()
  return editor
}

test.describe('M1-290 表格格内编辑切 tab 不丢字', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, TABLE_TAB)
  })

  test('第 9 行格内打字、不离开格子直接点标签条切走再切回：字还在（m1-290）', async ({ page }) => {
    await twoTabsReady(page)

    const editor = await enterLastRowCell(page)
    await page.keyboard.type('末行补字')
    await expect(editor).toHaveValue('末行补字')
    // 关键前提：此刻字**只在格内编辑面**里，doc 还没提交——这正是丢字的现场。
    expect(await getMarkdown(page), '打字还没提交（仍在格内编辑态）').toBe(DOC)

    // 焦点不离开格子：不按 Enter／Tab，也不点表格外，直接点另一份文档的标签条。
    await tabButton(page, OTHER_TAB).click()
    await expect(page.locator('.tab--active')).toContainText(OTHER_TAB)
    await expect.poll(() => getMarkdown(page)).toBe(OTHER_DOC)

    // 点回表格档：刚打的字必须在 doc 里，前面的行也不许被连带丢。
    await tabButton(page, TABLE_TAB).click()
    await expect(page.locator('.tab--active')).toContainText(TABLE_TAB)
    const back = await getMarkdown(page)
    expect(back, 'M1-290：切回后第 9 行刚打的字必须还在 doc 里').toContain('末行补字')
    expect(back, '前面各行不许被连带丢').toContain('| 行8 | 8 |')
    expect(back.split('\n'), '行数不变（不收尾也不多派空行）').toHaveLength(DOC.split('\n').length)
    expect(back, '写回只改该格').toBe(DOC.replace('| 行9 | 9 |', '| 末行补字 | 9 |'))

    // 表格仍以渲染形状回来（不是翻成源码）。
    await expect(page.locator(GRID)).toHaveCount(1)
    await assertNoPageError(page, 'm1-290 切 tab 回来')
  })

  test('进格不打字就点标签条切走再切回：doc 一字不动（写回闸「值真改过」）', async ({ page }) => {
    await twoTabsReady(page)

    await enterLastRowCell(page)
    await tabButton(page, OTHER_TAB).click()
    await expect(page.locator('.tab--active')).toContainText(OTHER_TAB)
    await tabButton(page, TABLE_TAB).click()
    await expect(page.locator('.tab--active')).toContainText(TABLE_TAB)

    expect(await getMarkdown(page), '没改字就切走，不许物化写回（doc 必须一字不动）').toBe(DOC)
    await assertNoPageError(page, 'm1-290 无改动切 tab')
  })
})
