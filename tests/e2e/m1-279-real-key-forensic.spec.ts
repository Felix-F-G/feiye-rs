/**
 * m1-279 两键与删除线渲染：1.7.0 真机回填的浏览器腿取证。
 *
 * 只取证不修（修复归 Core #W508）。断言钉「该有的行为」——现状红就是证据，绿就是
 * 「浏览器腿复现不了」，两种读数都照实回报，不替产品下结论。
 *
 * 锋哥 2026-12-05 北京回填原话（Chief 转达）：
 *   ① Ctrl+Shift+0（正文）不起作用，其他四键正常；
 *   ② Alt+Shift+5（删除线）不起作用，且手写 `~~文字~~` 在渲染模式下仍显示源码。
 *
 * 四条腿：
 *   A. 对照：`Ctrl+0` 打在 `### 三级标题` 上。m1-277 已有同形真键腿且容器里是绿的，
 *      这条跟着复跑；若这里也绿，说明浏览器腿复现不了真机症状，问题不在 CM6 键位链
 *      （键名直达见 m1-277 头注：m1-282 起正文键 `Ctrl-0` 无 Shift，`event.key` 就是
 *      `'0'`，不经 `base[event.keyCode]` 物理键兜底；主进程另认 Ctrl+0／Ctrl+Shift+0 别名）。
 *   B. `Alt+Shift+5` 选中文字按真键，期望 doc 变 `~~文字~~`。Playwright 若不认组合键名，
 *      回落成 down/up 串；两种走法各自读数都进日志。
 *   C. 渲染矩阵：五种形态各占一块（单独成段／行内／列表项／表格格／标题），光标停在最后的
 *      哨兵行，五处都应视为非当前行 → `~~` 收起、挂 `cm-md-strike`；表格走 `.md-table` widget，
 *      另看单元格里的 `<del>`。**一条红不挡后面四行的读数**（expect.soft），日志里五行都在。
 *   D. 补充复现：逐键打出 `~~文字~~` 后把光标移开（只有输入／选区事务）→ 期望折叠。
 *      真机「渲染模式下仍显示源码」若由「活动行退出后不重算该块」引起，这条会红；
 *      它是给 Core 定位用的原始读数，不是票面新增验收项。
 *
 * 装置口径：
 *   - 混合实时预览下**当前行本来显示源码**，所以 C 必须把光标停在第六块（哨兵）上，
 *     否则当前行那条样本会天然显示 `~~`，把「设计如此」误记成缺陷；
 *   - 采样一律 `.cm-line` 的 textContent ＋ `.cm-md-strike` 计数，表格另取 `.md-table__grid`
 *     单元格；断言不碰绝对偏移，也不点坐标（表格 mousedown 会放行进源码态）。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const editor = (page: Page) => page.locator('.cm-content')

const MATRIX_DOC = [
  '~~甲~~ 单独成段',
  '',
  '前~~乙~~后',
  '',
  '- ~~丙~~',
  '',
  '| 键 |',
  '| --- |',
  '| ~~丁~~ |',
  '',
  '## ~~戊~~',
  '',
  '哨兵',
  '',
].join('\n')

interface LineReadout {
  readonly text: string
  readonly strike: number
  readonly hasRaw: boolean
}

interface TableCellReadout {
  readonly text: string
  readonly del: number
  readonly hasRaw: boolean
}

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

/** 逐行读数：`textContent`（`~~` 收没收）＋ 行内 `cm-md-strike` 计数。 */
async function lineReadout(page: Page): Promise<LineReadout[]> {
  return editor(page)
    .locator('.cm-line')
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const text = (node as HTMLElement).textContent ?? ''
        return {
          text,
          strike: node.querySelectorAll('.cm-md-strike').length,
          hasRaw: text.includes('~~'),
        }
      }),
    )
}

/** 表格 widget 的单元格读数（`~~丁~~` 在 widget 里可能渲染成 `<del>` 而不是 cm-md-strike）。 */
async function tableReadout(page: Page): Promise<TableCellReadout[]> {
  return page
    .locator('.md-table__grid td')
    .evaluateAll((nodes) =>
      nodes.map((node) => {
        const text = (node as HTMLElement).textContent ?? ''
        return {
          text,
          del: node.querySelectorAll('del, s, .cm-md-strike').length,
          hasRaw: text.includes('~~'),
        }
      }),
    )
}

test.describe('m1-279 真机两键与删除线渲染取证', () => {
  test('A 对照：Ctrl+0 在三级标题上按真键 → 变正文（容器是否仍绿）', async ({ page }) => {
    await openWithDoc(page, '### 三级标题\n', 'm1-279-forensic-body.md')
    await editor(page).click()
    await page.keyboard.press('Control+Home')
    await expect(editor(page).locator('.cm-line').first()).toHaveClass(/cm-md-h3/)

    await page.keyboard.press('Control+0')

    const doc = await getMarkdown(page)
    console.log(`BODY_KEY doc=${JSON.stringify(doc)}`)
    expect(doc, 'Ctrl+0 没有把标题行清成正文').toBe('三级标题\n')
    await expect(editor(page).locator('.cm-md-h3')).toHaveCount(0)
  })

  test('B 键路：Alt+Shift+5 选中文字 → 包成 ~~文字~~（组合键名／down-up 串两走法）', async ({
    page,
  }) => {
    await openWithDoc(page, '文字', 'm1-279-forensic-strike-key.md')
    await editor(page).focus()
    await page.keyboard.press('Control+a')
    expect(await getMarkdown(page)).toBe('文字')

    await page.keyboard.press('Alt+Shift+5')
    const afterPress = await getMarkdown(page)
    console.log(`STRIKE_KEY press Alt+Shift+5 → ${JSON.stringify(afterPress)}`)

    if (afterPress !== '~~文字~~') {
      // 组合键名没生效时按原令回落成按下／抬起串，两段读数都记。
      await page.keyboard.down('Alt')
      await page.keyboard.down('Shift')
      await page.keyboard.press('5')
      await page.keyboard.up('Shift')
      await page.keyboard.up('Alt')
      const afterSequence = await getMarkdown(page)
      console.log(`STRIKE_KEY down/up Alt+Shift+5 → ${JSON.stringify(afterSequence)}`)
      expect(afterSequence, 'Alt+Shift+5 两种真键走法都没插出 ~~ 包裹').toBe('~~文字~~')
      return
    }

    expect(afterPress).toBe('~~文字~~')
  })

  test('C 渲染矩阵：五种形态逐行读数（光标停哨兵行）', async ({ page }) => {
    await openWithDoc(page, MATRIX_DOC, 'm1-279-forensic-strike-matrix.md')
    await editor(page).focus()
    await page.keyboard.press('Control+End')
    // 表格块非当前行才发 widget；等它挂上再采样，避免抢在 reflow 前读空。
    await expect(page.locator('.md-table__grid')).toHaveCount(1)

    const lines = await lineReadout(page)
    const cells = await tableReadout(page)
    console.log(`MATRIX_LINES ${JSON.stringify(lines)}`)
    console.log(`MATRIX_TABLE ${JSON.stringify(cells)}`)

    // 全局硬读数：五行样本都该收掉 `~~`（哨兵行没有 `~~`，不干扰）。
    const contentText = await editor(page).innerText()
    expect.soft(contentText, '正文里仍有可见的 ~~ 源码').not.toContain('~~')

    for (const sample of [
      { char: '甲', where: '单独成段' },
      { char: '乙', where: '行内' },
      { char: '丙', where: '列表项' },
      { char: '戊', where: '标题' },
    ] as const) {
      const line = lines.find((item) => item.text.includes(sample.char))
      expect.soft(line, `找不到${sample.where}样本「${sample.char}」的行读数`).toBeTruthy()
      if (!line) continue
      expect
        .soft(line.hasRaw, `${sample.where}「${sample.char}」仍显示 ~~ 源码：${JSON.stringify(line.text)}`)
        .toBe(false)
      expect
        .soft(line.strike, `${sample.where}「${sample.char}」没有 cm-md-strike：${JSON.stringify(line.text)}`)
        .toBeGreaterThan(0)
    }

    const cell = cells[0]
    expect.soft(cell, '找不到表格单元格读数（表格 widget 没挂上）').toBeTruthy()
    if (cell) {
      expect.soft(cell.text.trim(), '表格格里的「丁」没渲染出来').toBe('丁')
      expect.soft(cell.hasRaw, `表格格仍显示 ~~ 源码：${JSON.stringify(cell.text)}`).toBe(false)
      expect.soft(cell.del, '表格格里的删除线没渲染成 del／strike').toBeGreaterThan(0)
    }
  })

  test('D 补充：逐键打出 ~~文字~~ 后移开光标 → 应折叠', async ({ page }) => {
    await openWithDoc(page, '起点\n\n尾行\n', 'm1-279-forensic-strike-typed.md')
    await editor(page).focus()
    await page.keyboard.press('Control+End')
    await page.keyboard.type('~~文字~~')
    // 移开光标：两次 Enter 落到新行，只有输入／选区事务，不碰刚打的那段文本。
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')

    const lines = await lineReadout(page)
    console.log(`TYPED_LINES ${JSON.stringify(lines)}`)
    const line = lines.find((item) => item.text.includes('文字'))
    expect.soft(line, '找不到刚打出的「文字」行读数').toBeTruthy()
    if (!line) return
    expect.soft(line.hasRaw, `移开光标后仍显示 ~~ 源码：${JSON.stringify(line.text)}`).toBe(false)
    expect.soft(line.strike, '移开光标后没有 cm-md-strike').toBeGreaterThan(0)
  })
})
