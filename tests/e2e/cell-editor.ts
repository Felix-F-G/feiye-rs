/**
 * 表格格内编辑面的共用 e2e 小工具（m1-308／#W767）。
 *
 * 从 `table-cell-inline-format.spec.ts` 原样提出：进格、选格内区间、离开表格、
 * 判焦点归宿四个动作在格内腿里反复用，抄第二份必然与第一份漂移。放这里由两条
 * spec 共同 import（spec 之间不许互相 import——那会把对方的 test 注册一起带进来）。
 *
 * 装置事实（同 README／m1-259 记录，勿重复踩）：
 *   - 表格若在文档首位就是活动块、渲染成源码；先点前置段落让它脱离活动态，
 *     才有「渲染形状」可点。
 *   - 进格即全选（Typora 手感），凡断言区间都必须显式 `setSelectionRange`，
 *     不依赖「恰好全选」的时序。
 */
import type { Locator, Page } from '@playwright/test'
import { expect } from '@playwright/test'

/** 渲染态表格网格（源码态下它整块不在）。 */
export const TABLE_GRID = '.cm-content table.md-table__grid'
/** 格内编辑面（Core `TABLE_CELL_EDITOR_CLASS` 的 DOM 契约）。 */
export const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态表征：分隔行 `| --- |` 出现在正文文本里（渲染态下它不在 DOM 文本中）。 */
export const SOURCE_MARK = '| --- |'

/** 体部格（tbody 第 row 行第 col 列；tbody row 0 ＝源码表格第 5 行）。 */
export function bodyCell(page: Page, row: number, col: number): Locator {
  return page.locator(`${TABLE_GRID} tbody tr`).nth(row).locator('td').nth(col)
}

/** 让焦点离开表格：点前置段落。表格仍在渲染态是本条一切断言的前提。 */
export async function leaveTable(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await expect(page.locator(TABLE_GRID), '点前置段落后表格应仍在渲染态').toHaveCount(1)
  await expect(page.locator('.cm-content'), '正文不应翻成源码态').not.toContainText(SOURCE_MARK)
}

/** 点进某一格，等格内编辑面出现并带上格内原文（进态是异步物化，用轮询不用等时）。 */
export async function enterCell(
  page: Page,
  row: number,
  col: number,
  text: string,
): Promise<Locator> {
  await bodyCell(page, row, col).click()
  // 症状面先断：点格即整表翻源码是 m1-259 的漏网口，先把症状钉住再谈编辑面。
  await expect(page.locator(TABLE_GRID), '点进格子后表格应仍在渲染态').toHaveCount(1)
  await expect(page.locator('.cm-content'), '点进格子后正文不应翻成源码态').not.toContainText(
    SOURCE_MARK,
  )
  const editor = page.locator(CELL_EDITOR)
  await expect(editor, '点进格子后应出现格内编辑面').toHaveCount(1)
  await expect(editor, `格内编辑面应带着该格原文「${text}」`).toHaveValue(text)
  return editor
}

/** 指定格内选区（进格即全选，这里显式收窄到目标区间）。 */
export async function selectRange(editor: Locator, from: number, to: number): Promise<void> {
  await editor.evaluate(
    (el, [start, end]) => {
      const area = el as HTMLTextAreaElement
      area.focus()
      area.setSelectionRange(start, end)
    },
    [from, to] as const,
  )
}

/** 焦点仍在格内编辑面（不是被 `view.focus()` 抢回正文）。 */
export async function expectFocusInCell(page: Page): Promise<void> {
  const focused = await page.evaluate(() => {
    const el = document.activeElement
    return {
      inCell: el instanceof HTMLTextAreaElement && el.classList.contains('md-table-cell-editor'),
      inEditor: el instanceof Element && el.closest('.cm-editor') !== null,
      tag: el?.tagName ?? null,
    }
  })
  expect(focused.inCell, `焦点应仍在格内编辑面，实际 ${focused.tag}`).toBe(true)
  expect(focused.inEditor, '焦点应仍在编辑器子树里').toBe(true)
}

/** 焦点归宿快照：给「焦点不许跑到正文」这类断言用（不能只看 activeElement 是不是 textarea）。 */
export interface CellFocusSnapshot {
  /** 焦点在格内 textarea 上。 */
  inCell: boolean
  /** 焦点在命令栏「格式」面板内（开面板时面板会首项获焦，属正常归宿）。 */
  inPanel: boolean
  /** 焦点落进正文 `.cm-content`（＝被命令体抢走了，本条红线）。 */
  inContent: boolean
  tag: string | null
}

export async function cellFocus(page: Page): Promise<CellFocusSnapshot> {
  return page.evaluate(() => {
    const el = document.activeElement
    return {
      inCell: el instanceof HTMLTextAreaElement && el.classList.contains('md-table-cell-editor'),
      inPanel: el instanceof Element && el.closest('[data-testid="format-panel"]') !== null,
      inContent: el instanceof Element && el.closest('.cm-content') !== null,
      tag: el?.tagName ?? null,
    }
  })
}
