/**
 * M1-259 表格格内直接打字（真浏览器门）。
 *
 * 真机症状（锋哥 2026-12-01 北京 14:10 前后原话）：「点进格子的确能写，tab 也能跳格。
 * 但还是显示表格源码而非表格形状。」——能打字、不能看见表格形状。
 *
 * 为什么必须真浏览器：`table-edit.test.ts` 的装置给的是裸 `<table.md-table__grid>`，
 * 真渲染层的根是 `div.md-table`，且活动块露源码的判定在 decorations 与视口那侧——
 * jsdom 桩两边都盖住了，单测全绿而真机是源码态。
 *
 * 四条：①进格后表格仍是渲染形状且格内编辑面带着格内原文；②回车收尾写回、表格不塌；
 * ③点表格外收尾同样写回（票面 B④ 的块外守卫）；④Tab 逐格前进、末格停住不改结构；
 * ⑤格子留白环里的单击／双击／三击都不翻源码（真机 2026-12-01 回填：双击一格又变源码）；
 * ⑦长表逐格点不位移（m1-266 修法 `c3aeb19c` 已落，`test.fail()` 绊线于 #W597 摘除，
 *   现为普通用例；机理与手动装置读数见文件末 describe 的注释）。
 *
 * 起草：Chief（2026-12-01 14:30 北京代笔）；复核、补第四条与跑红绿：QA。维护：QA。
 */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  assertNoPageError,
  getContextMenuAt,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  requireContextMenuBridge,
} from './bridge'

/**
 * 带前置段落：`loadMarkdown` 后光标落在文档头，表格若在首位就是活动块、渲染成源码；
 * 先点段落让表格脱离活动态，才有「渲染形状」可点（README 同一踩坑记录）。
 */
const DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  '| 苹果 | 3 |',
  '| 香蕉 | 5 |',
  '',
].join('\n')

/** ⑦ 的夹具：13 行体部（真机「第 7 行起就跳」的形状；两行体部的 DOC 太短，测不到）。 */
const LONG_ROWS = 13
const LONG_DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  ...Array.from({ length: LONG_ROWS }, (_, i) => `| 行${i + 1} | ${i + 1} |`),
  '',
].join('\n')

const GRID = '.cm-content table.md-table__grid'
const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态的表征：分隔行 `| --- |` 出现在正文文本里（渲染态下它不在 DOM 文本中）。 */
const SOURCE_MARK = '| --- |'

/** 三面滚动读数（窗口／外壳正文／编辑器滚动面）——长表点格位移的验收面。 */
async function scrollSnapshot(
  page: Page,
): Promise<{ windowY: number; appBody: number; scroller: number }> {
  return page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
    const appBody = document.querySelector('.app__body') as HTMLElement | null
    return {
      windowY: window.scrollY,
      appBody: appBody?.scrollTop ?? 0,
      scroller: scroller?.scrollTop ?? 0,
    }
  })
}

/** 体部格（tbody 第 row 行第 col 列；tbody row 0 ＝源码第 3 行，分隔行不渲染）。 */
function bodyCell(page: Page, row: number, col: number): Locator {
  return page.locator(`${GRID} tbody tr`).nth(row).locator('td').nth(col)
}

/** 让光标离开表格：点前置段落。表格仍在渲染态是本条所有断言的前提。 */
async function leaveTable(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await expect(page.locator(GRID)).toHaveCount(1)
  await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
}

/** 点进某一格，等格内编辑面出现并带上格内原文（进态是异步物化，用轮询不用等时）。 */
async function enterCell(page: Page, row: number, col: number, text: string): Promise<Locator> {
  await bodyCell(page, row, col).click()
  // 症状面先断：真机漏网口就是「点格即整张表翻成 Markdown 源码」——先抓这个。
  // 编辑面缺失只是它的后果之一，先断症状，红的时候失败签名才指得准。
  await expect(page.locator(GRID)).toHaveCount(1)
  await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
  const editor = page.locator(CELL_EDITOR)
  await expect(editor).toHaveCount(1)
  await expect(editor).toHaveValue(text)
  return editor
}

test.describe('M1-259 表格格内编辑', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-259-table-inline-edit.md')
  })

  test('① 点进一格：表格保持渲染形状，格内编辑面带着原文', async ({ page }) => {
    await leaveTable(page)

    await enterCell(page, 0, 0, '苹果')

    // 关键回归：进格后整张表**不得**翻成 Markdown 源码（真机症状就是翻了过去）。
    await expect(page.locator(GRID)).toHaveCount(1)
    await expect(page.locator('.md-table')).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
    // 编辑面落在被点的那一格里面，不是浮在别处。
    await expect(bodyCell(page, 0, 0).locator(CELL_EDITOR)).toHaveCount(1)
    // 表头与另一行仍在（格子没有把渲染层整块顶掉）。
    await expect(page.locator(`${GRID} thead th`)).toHaveText(['名称', '数量'])
    await expect(page.locator(`${GRID} tbody tr`).nth(1).locator('td')).toHaveText(['香蕉', '5'])

    await assertNoPageError(page, '①进格')
  })

  test('② 回车收尾：字写回文档，表格不塌成源码', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')

    await editor.fill('苹果派')
    await editor.press('Enter')

    // 收尾＝编辑面消失，且写回的是格位本身（不是整块替换）。
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    await expect
      .poll(() => getMarkdown(page), { message: '回车后格内文本写回文档' })
      .toContain('| 苹果派 | 3 |')
    // 写回后表格仍是渲染形状、仍是两行体部（结构没被冲掉）。
    await expect(page.locator(GRID)).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
    await expect(page.locator(`${GRID} tbody tr`)).toHaveCount(2)

    await assertNoPageError(page, '②回车收尾')
  })

  test('③ 点表格外收尾：字同样写回，表格不塌成源码', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 1, 1, '5')

    await editor.fill('六')
    // 块外收尾守卫（tableCellEditGuard）在 mousedown 阶段写回——点前置段落即触发。
    await page.locator('.cm-line').first().click()

    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    await expect
      .poll(() => getMarkdown(page), { message: '点表格外后格内文本写回文档' })
      .toContain('| 香蕉 | 六 |')
    await expect(page.locator(GRID)).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
    await expect(page.locator(`${GRID} tbody tr`)).toHaveCount(2)

    await assertNoPageError(page, '③点外收尾')
  })

  test('④ Tab 逐格前进：末格停住，不增行不增列', async ({ page }) => {
    await leaveTable(page)
    let editor = await enterCell(page, 0, 0, '苹果')

    // 第一跳：写回本格并停到「数量」列，编辑面带着该格原文。
    await editor.fill('红苹果')
    await editor.press('Tab')
    editor = page.locator(CELL_EDITOR)
    await expect(editor).toHaveCount(1)
    await expect(editor).toHaveValue('3')
    await expect.poll(() => getMarkdown(page)).toContain('| 红苹果 | 3 |')

    // 第二跳、第三跳：进到体部最后一行最后一格。
    await editor.press('Tab')
    await expect(editor).toHaveValue('香蕉')
    await editor.press('Tab')
    await expect(editor).toHaveValue('5')

    // 末格再按 Tab：停住——不新增行列，表格结构一字不变。
    await editor.press('Tab')
    const markdown = await getMarkdown(page)
    const tableLines = markdown.split('\n').filter((line) => line.startsWith('|'))
    expect(tableLines, '末格 Tab 后表格仍是 4 行（表头＋分隔＋两行体部）').toHaveLength(4)
    expect(tableLines[3], '末行未被改写').toBe('| 香蕉 | 5 |')
    await expect(page.locator(`${GRID} tbody tr`)).toHaveCount(2)
    await expect(page.locator(`${GRID} thead th`)).toHaveCount(2)

    await assertNoPageError(page, '④Tab 跳格')
  })

  test('⑤ 格子留白环里单击、双击、三击都不翻源码（真机 2026-12-01 回填的缺陷）', async ({
    page,
  }) => {
    // 真机症状（锋哥 2026-12-01 北京 15:0x）：「点进一格就能直接写字，但双击一格又变成源码」。
    // 复现实证（Chief 同容器真浏览器，探针读数 grid=0 source=true）：编辑面只铺格子的内容区
    // （td 517.9 宽 / 编辑面 500.9 宽），四周留一圈留白（左右各 8.5、上下各 4.5）；落点在那圈
    // 留白上时 mousedown 的 target 是 td 而不是编辑面，双击退编辑态那条分支把整张表打回源码。
    // 本格钉住：格子范围内任何一点、任何点击次数都不许露源码。
    await leaveTable(page)

    /** 格子矩形左边沿内侧一点：落在 td 留白环里，不在编辑面上。 */
    async function ringPoint(row: number, col: number): Promise<{ x: number; y: number }> {
      const box = await bodyCell(page, row, col).boundingBox()
      expect(box, '格子要有可见矩形才算得出留白点').not.toBeNull()
      return { x: box!.x + 2, y: box!.y + box!.height / 2 }
    }

    // ①静态：格里还没有编辑面，直接在留白环双击（真机第一次双击就是这个形状）。
    const fresh = await ringPoint(0, 0)
    await page.mouse.dblclick(fresh.x, fresh.y)
    await expect(page.locator(GRID), '留白环双击后表格仍是渲染形状').toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
    await expect(page.locator(CELL_EDITOR), '双击落点仍要进编辑态，不去源码面选词').toHaveCount(1)

    // ②已进编辑态后双击留白环：不许把表翻成源码。
    await page.locator('.cm-line').first().click()
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    await enterCell(page, 1, 1, '5')
    const ring = await ringPoint(1, 1)
    await page.mouse.dblclick(ring.x, ring.y)
    await expect(page.locator(GRID), '编辑态下留白环双击后表格仍是渲染形状').toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)

    // ③三击同样不许翻源码。
    const ring3 = await ringPoint(0, 0)
    await page.mouse.click(ring3.x, ring3.y, { clickCount: 3 })
    await expect(page.locator(GRID), '留白环三击后表格仍是渲染形状').toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)

    await assertNoPageError(page, '⑤留白环点击')
  })

  test('⑥ 点格子留白环进编辑态后直接打字：字进格子、文档不被改（真机 2026-12-01 焦点缺陷）', async ({
    page,
  }) => {
    // 真机缺陷（Chief 2026-12-01 北京 16:42 探针取证）：点进格子后焦点仍留在文档上，
    // 键盘打的字落到文档末尾，表格同时翻回源码、编辑面消失——点格子边缘再打字就会写错位置。
    // 本条钉三面：焦点在编辑面、打字落在格内、写回只改该格。
    await leaveTable(page)
    const box = await bodyCell(page, 0, 0).boundingBox()
    expect(box, '格子要有可见矩形才算得出留白点').not.toBeNull()
    // 落点取格子左边沿内侧 2：落在 td 留白环上，不在编辑面上（与真机点格子边缘同一形状）
    await page.mouse.click(box!.x + 2, box!.y + box!.height / 2)

    const editor = page.locator(CELL_EDITOR)
    await expect(editor).toHaveCount(1)
    await expect(editor).toHaveValue('苹果')
    expect(
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.tagName),
      '进格后焦点必须在编辑面上，否则键盘输入落进文档',
    ).toBe('TEXTAREA')

    await page.keyboard.type('梨') // 进格即全选，首字替换格内原文
    await expect(editor, '打字进编辑面而不是进文档').toHaveValue('梨')
    await page.keyboard.press('Enter')

    const markdown = await getMarkdown(page)
    const lines = markdown.split('\n')
    expect(lines[0], '前置段落未被改动').toBe('前置段落。')
    expect(lines[4], '写回只改该格').toBe('| 梨 | 3 |')
    expect(lines[5], '末行未被改写').toBe('| 香蕉 | 5 |')
    await expect(page.locator(GRID), '收尾后表格仍是渲染形状').toHaveCount(1)

    await assertNoPageError(page, '⑥留白环打字')
  })
})

// ---------------------------------------------------------------------------
// ⑧（Chief 2026-12-01T11:47Z 群令的 E 条，真浏览器门）
//
// D 条（⑦ 长表逐格点零位移）＝票号 **m1-266**：2026-12-01 Core 判为「Playwright auto-scroll
// 装置伪影」，QA 同日用手动 mouse.move/down/up 复核，装置侧那一半成立、产品侧跳页仍真
// （读数见文件末 describe 注释）。修法 `c3aeb19c` 已落、`test.fail()` 绊线于 #W597（2026-12-06）
// 摘除，现为普通用例。点击**别改回** locator.click。
// ---------------------------------------------------------------------------

/** 表格档九项四组（与 `context-menu.spec.ts` 的 TABLE_IDS 同源）。 */
const TABLE_IDS = [
  'tableInsertRowAbove',
  'tableInsertRowBelow',
  'tableInsertColumnLeft',
  'tableInsertColumnRight',
  '---',
  'tableDeleteRow',
  'tableDeleteColumn',
  '---',
  'tableAlignLeft',
  'tableAlignCenter',
  'tableAlignRight',
  '---',
  'tableDelete',
]

/**
 * m1-308（1.12.1）起格内右键**只剩一档**：编辑面开着（有无选区都算）就出「格内档」＝
 * 撤销/重做＋剪贴板四项＋格式/段落/插入三组＋表格九项。旧「两态」（有选中→文字档四项、
 * 塌缩→表格九项）作废——落点 `context-menu.ts:744` 是 `cellEditorOpen || cellEditorSelection`
 * 同一分支，jsdom 逐位钉在 `context-menu.test.ts:1128`；本腿在真浏览器复核同一契约。
 */
const CELL_MENU_IDS = [
  'undo',
  'redo',
  '---',
  'cut',
  'copy',
  'paste',
  'selectAll',
  '---',
  'format',
  'paragraph',
  'insert',
  '---',
  ...TABLE_IDS,
]

/** 「格式」组＝行内 10 条（12 条减 link／inlineMath，后两条进「插入」组），全部可用。 */
const CELL_FORMAT_IDS = [
  'format.bold',
  'format.italic',
  'format.strike',
  'format.inlineCode',
  'format.underline',
  'format.highlight',
  'format.superscript',
  'format.subscript',
  'format.clear',
  'format.selectFormatText',
]

/** 「插入」组：前两条是行内命令（可用），其后七条块级/格内容不下的项逐条置灰。 */
const CELL_INSERT_ENABLED_IDS = ['format.link', 'format.inlineMath']
const CELL_INSERT_DISABLED_IDS = [
  'insert.image',
  'insert.table',
  'insert.thematicBreak',
  'insert.mathBlock',
  'insert.mermaid',
  'block.codeBlock',
  'block.quote',
]

/** 顶层 id 序列（分隔线记 '---'）。 */
function idsOf(items: { kind: string; id?: string }[]): string[] {
  return items.map((item) => (item.kind === 'separator' ? '---' : (item.id ?? '')))
}

/** 桥面菜单项的最小结构（只取本腿要比的三个字段；子菜单递归展开）。 */
interface AnyMenuItem {
  kind: string
  id?: string
  disabled?: boolean
  items?: AnyMenuItem[]
}

/** 取一组子菜单，拆成「可用项 id／置灰项 id」两列，供置灰口径逐条比对。 */
function cellSubmenu(items: AnyMenuItem[], id: string) {
  const sub = items.find((item) => item.kind === 'submenu' && item.id === id)
  expect(sub, `「${id}」子菜单要在格内档里`).toBeTruthy()
  const entries = (sub?.items ?? []).filter((entry) => entry.kind === 'item')
  return {
    ids: entries.map((entry) => entry.id ?? ''),
    enabled: entries.filter((entry) => !entry.disabled).map((entry) => entry.id ?? ''),
    disabled: entries.filter((entry) => entry.disabled).map((entry) => entry.id ?? ''),
  }
}

test.describe('M1-259 表格：格内右键一档（m1-308 契约）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 720 })
    await openApp(page)
    await requireBridge(page)
    await requireContextMenuBridge(page)
  })

  /**
   * E：格内右键一档——有选中与塌缩**同出格内档**（m1-308 起两态并档），行内命令可用、
   * 块级项逐条置灰、表格手术项照旧可用。命中证据仍分两态（`cellEditorSelection` 有无），
   * 模型不再分档——这正是 1.12.1 的置灰口径（票面 §1.3a）。
   */
  test('⑧ 格内右键：有选中与塌缩同出格内档（块级置灰、表格项照旧）', async ({ page }) => {
    await loadMarkdown(page, DOC, 'm1-259-cell-menu.md')
    await leaveTable(page)

    // 进格即全选（M1-259 ⑥ 已钉：进格时编辑面内容全选）。
    const editor = await enterCell(page, 0, 0, '苹果')
    const selected = await editor.evaluate((el) => {
      const area = el as HTMLTextAreaElement
      return { start: area.selectionStart, end: area.selectionEnd }
    })
    expect(selected.end, '进格即全选，先核选中态非空（装置前提）').toBeGreaterThan(selected.start)

    const cellBox = await bodyCell(page, 0, 0).boundingBox()
    expect(cellBox, '格子要有矩形').not.toBeNull()
    const at = { x: cellBox!.x + cellBox!.width / 2, y: cellBox!.y + cellBox!.height / 2 }

    const withSelection = await getContextMenuAt(page, at.x, at.y)
    expect(withSelection?.hit).toMatchObject({ tier: 'table', cellEditorSelection: true })
    const withItems: AnyMenuItem[] = withSelection?.items ?? []
    // 顶层 25 项：撤销/重做＋剪贴板四项＋三组＋表格九项（顺序一并钉）。
    expect(idsOf(withItems)).toEqual(CELL_MENU_IDS)

    // 「格式」组＝行内 10 条，逐条可用（有选中时正是就地包裹的入口）。
    const formatGroup = cellSubmenu(withItems, 'format')
    expect(formatGroup.ids).toEqual(CELL_FORMAT_IDS)
    expect(formatGroup.disabled, '格内不置灰任何行内格式命令').toEqual([])

    // 「段落」组＝12 条块级命令，逐条置灰（单元格装不下块结构）。
    const paragraphGroup = cellSubmenu(withItems, 'paragraph')
    expect(paragraphGroup.ids, '段落组条数').toHaveLength(12)
    expect(paragraphGroup.enabled, '段落组整组置灰').toEqual([])

    // 「插入」组：前两条行内（链接／行内公式）可用，其后七条块级/格内容不下的项置灰。
    const insertGroup = cellSubmenu(withItems, 'insert')
    expect(insertGroup.enabled).toEqual(CELL_INSERT_ENABLED_IDS)
    expect(insertGroup.disabled).toEqual(CELL_INSERT_DISABLED_IDS)

    // 表格手术项照旧可用（行列与对齐是合法格内动作；删行按行位可灰，不在此钉）。
    for (const id of ['tableInsertRowAbove', 'tableAlignLeft', 'tableDelete']) {
      expect(
        withItems.find((item) => item.kind === 'item' && item.id === id),
        `表格项 ${id} 要在档且可用`,
      ).toMatchObject({ disabled: false })
    }

    // 塌缩选区（同格，光标点一下即退全选）：同一位置右键仍是同一档（旧「表格九项」作废）。
    await editor.press('ArrowLeft')
    const collapsed = await editor.evaluate((el) => {
      const area = el as HTMLTextAreaElement
      return area.selectionStart === area.selectionEnd
    })
    expect(collapsed, 'ArrowLeft 后选区应塌缩（另一态的前提）').toBe(true)

    const withoutSelection = await getContextMenuAt(page, at.x, at.y)
    expect(withoutSelection?.hit).toMatchObject({ tier: 'table' })
    expect(withoutSelection?.hit).not.toHaveProperty('cellEditorSelection')
    expect(idsOf(withoutSelection?.items ?? []), '塌缩后与有选中同一档').toEqual(CELL_MENU_IDS)

    // 两态都不断言文档变动（右键只读模型），表格仍是渲染形状。
    await expect(page.locator(GRID)).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
    await assertNoPageError(page, '⑧格内右键一档')
  })
})

// ---------------------------------------------------------------------------
// ⑦ 长表逐格点零位移：票号 m1-266（2026-12-01 立票、同日定性、同日关票）。
//
// 装置：点击一律手动 page.mouse.move/down/up，滚动只用一次 JS 赋值（不用
// scrollIntoViewIfNeeded ／ locator.click——那套自带 auto-scroll，会把读数放大）。
//
// 2026-12-01 复核（QA，手动装置三面对照）：Playwright auto-scroll 确实会放大读数，但底下的
// 跳页**不是装置伪影**，真实鼠标链照样复现——同一位点（scroller=95）不点击等 800ms 零写入、
// 点正文段落零写入、点第 4 行格子写入 `scrollTop=638.7`（＝滚到文档底）被 max 232 夹住，
// 肉眼从 95 甩到 229；第 4–7 行各写 `+=543.7`（＝这张 13 行表格的渲染高度），第 8–13 行
// 写 `scrollTop=scrollHeight`（已在底故看不出位移）；锚行在前置段落时（scrollTop 0–56）不触发。
// 机理初判：点格进编辑态时表格 widget 重挂、那一轮 measure 里这块高度塌了 ⇒ CM6 贴底锚定
// 分支补偿。写手栈恒为 `EditorView.measure`。**修法已落**（`c3aeb19c`：守卫自己派出的
// scrollTarget 用 `EditorView.scrollHandler` 认领吞掉，不真滚）；#W597（2026-12-06）摘掉
// `test.fail()` 壳，本条转为普通用例——读数清单见 `tests/e2e/README.md` 的 m1-266 段。
//
// 夹具必须让文档**刚好超出视口**（1400×720、13 行体部 → max 229）：900 高能整篇放下，
// 无滚动区间，位移恒 0，会把这条钉洗成假绿（首跑实测「expected to fail, but passed」）。
// ---------------------------------------------------------------------------
test.describe('M1-259 表格：长表点格不位移（m1-266）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 720 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, LONG_DOC, 'm1-259-long-table-scroll.md')
  })

  /** 用一次 JS 赋值把某格挪到滚动面上部（不用 scrollIntoViewIfNeeded：那套自带 auto-scroll）。 */
  async function scrollCellIntoView(page: Page, row: number, col: number): Promise<void> {
    await bodyCell(page, row, col).evaluate((el) => {
      const scroller = el.closest('.cm-scroller') as HTMLElement | null
      if (!scroller) throw new Error('找不到 .cm-scroller')
      const elRect = el.getBoundingClientRect()
      const scRect = scroller.getBoundingClientRect()
      const max = scroller.scrollHeight - scroller.clientHeight
      const target = scroller.scrollTop + (elRect.top - scRect.top) - scRect.height * 0.3
      scroller.scrollTop = Math.max(0, Math.min(max, Math.round(target)))
    })
    await settleScroller(page)
  }

  /** 等滚动面停住（连续 3 帧不变）——把 CM6 那一轮 measure 让完，再取 before 基线。 */
  async function settleScroller(page: Page): Promise<void> {
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
          let prev = -1
          let stable = 0
          let frames = 0
          const tick = () => {
            const v = scroller ? Math.round(scroller.scrollTop) : 0
            stable = v === prev ? stable + 1 : 0
            prev = v
            frames += 1
            if (stable >= 3 || frames > 120) resolve()
            else requestAnimationFrame(tick)
          }
          requestAnimationFrame(tick)
        }),
    )
  }

  test('⑦ 长表逐格点：三面 scrollTop 均不位移（m1-266）', async ({ page }) => {
    await leaveTable(page)
    await expect(page.locator(`${GRID} tbody tr`)).toHaveCount(LONG_ROWS)
    const viewport = page.viewportSize()
    expect(viewport, '视口读数缺失').not.toBeNull()

    for (let row = 0; row < LONG_ROWS; row += 1) {
      // 与真机同一形状：先让这一格进入视口，再用手点（点击路径里不许有任何 auto-scroll）。
      await scrollCellIntoView(page, row, 0)
      const cell = bodyCell(page, row, 0)
      const box = await cell.boundingBox()
      expect(box, `第 ${row + 1} 行格子要有矩形`).not.toBeNull()
      const x = Math.round(box!.x + box!.width / 2)
      const y = Math.round(box!.y + box!.height / 2)
      expect(x, `第 ${row + 1} 行落点得在视口里（x=${x}）`).toBeGreaterThan(0)
      expect(x, `第 ${row + 1} 行落点得在视口里（x=${x}）`).toBeLessThan(viewport!.width)
      expect(y, `第 ${row + 1} 行落点得在视口里（y=${y}）`).toBeGreaterThan(0)
      expect(y, `第 ${row + 1} 行落点得在视口里（y=${y}）`).toBeLessThan(viewport!.height)

      const before = await scrollSnapshot(page)
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.up()
      await expect(page.locator(CELL_EDITOR)).toHaveCount(1)
      const after = await scrollSnapshot(page)

      for (const surface of ['windowY', 'appBody', 'scroller'] as const) {
        expect(
          after[surface] - before[surface],
          `第 ${row + 1} 行点格后 ${surface} 位移必须为 0（m1-266）`,
        ).toBe(0)
      }
    }

    await assertNoPageError(page, '⑦长表逐格点')
  })

  // ⑦b：真机同态——正文中段（非贴底）点格。⑦ 是「逐格先把这个格挪进视口」（第 4 行以后
  // 必然已贴底，写 scrollHeight 被 max 夹住＝同值），这一条把滚动面钉死在中间位置 **不做任何
  // 逐格挪动**，落点坐标由 `document.elementFromPoint` 现取，点击路径里零 auto-scroll。
  test('⑦b 中间位置（非贴底）点第 4 行格子：三面位移为 0（m1-266，真机同态）', async ({ page }) => {
    await leaveTable(page)
    await expect(page.locator(`${GRID} tbody tr`)).toHaveCount(LONG_ROWS)

    // 一次 JS 赋值滚到 95（非贴底、非文首）。此后不再碰 scrollTop。
    await page.evaluate(() => {
      const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
      if (!scroller) throw new Error('找不到 .cm-scroller')
      scroller.scrollTop = 95
    })
    await settleScroller(page)
    const start = await scrollSnapshot(page)
    expect(start.scroller, '起始位点必须是 95（中间位置，非贴底）').toBe(95)

    // 现取第 4 行格子的屏幕坐标，并用 elementFromPoint 复核落点确实是这一格。
    const point = await page.evaluate(() => {
      const grid = document.querySelector('.cm-content table.md-table__grid')
      const cell = grid?.querySelectorAll('tbody tr')[3]?.querySelector('td')
      if (!cell) throw new Error('找不到第 4 行格子')
      const rect = cell.getBoundingClientRect()
      const cands: Array<[number, number]> = []
      const cx = rect.x + rect.width / 2
      const cy = rect.y + rect.height / 2
      for (const dy of [0, -4, 4, -8, 8]) cands.push([Math.round(cx), Math.round(cy + dy)])
      for (const [x, y] of cands) {
        const hit = document.elementFromPoint(x, y)
        if (hit && hit.closest('td') === cell) return { x, y, cellTop: Math.round(rect.top) }
      }
      throw new Error(`elementFromPoint 落不到第 4 行格子（rect.top=${rect.top}）`)
    })
    const viewport = page.viewportSize()
    expect(point.y, `落点得在视口里（y=${point.y}）`).toBeGreaterThan(0)
    expect(point.y, `落点得在视口里（y=${point.y}）`).toBeLessThan(viewport!.height)

    const before = await scrollSnapshot(page)
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    await page.mouse.up()
    await expect(page.locator(CELL_EDITOR)).toHaveCount(1)
    const after = await scrollSnapshot(page)

    for (const surface of ['windowY', 'appBody', 'scroller'] as const) {
      expect(
        after[surface] - before[surface],
        `中间位置点格后 ${surface} 位移必须为 0（m1-266）`,
      ).toBe(0)
    }

    await assertNoPageError(page, '⑦b中间位置点格')
  })
})
