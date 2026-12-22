/**
 * R3-14 / R3-15 浏览器腿：表格格内编辑未提交时，保存 / 导出 / 切源码模式先 flush。
 *
 * 来源：beta.1 真机回填（`docs/status/m3-windows-issues.md` 格 4①/4②）——
 * - R3-14：格内编辑时一次 `Ctrl+S` 不能完成保存（第一次写旧内容，第二次才含新值）；
 * - R3-15：格内编辑时 `Ctrl+/` 切源码模式，最后一行表格数据丢失。
 * 同一根因：格内编辑面（`textarea.md-table-cell-editor`）里的未提交值还不在 doc 里，
 * 保存 / 导出 / 切模式直接读旧 doc 或清编辑态丢字。修复：`c360bda`（`flushActiveTableCellEdit`
 * 写回、保持编辑态与焦点；保存前 / 模式重配前先 flush）＋ `eb9000f`（导出前也 flush）。
 * 本文件是这两笔修复的**浏览器腿行为验证**（新写，旧仓 122 spec 无对应；不是旧 spec 迁移）。
 *
 * 四条腿（对应 Lead 2026-12-22 裁定）：
 * 1. 格内输入未提交 → 一次 `Ctrl+S`：下载产物即含新值（不是第二次才含）、doc 已写回、
 *    保存后仍在格内编辑态且值不丢、标签不脏；
 * 2. 格内输入未提交 → `Ctrl+/` 切源码：源码文本含新值（修前丢最后一行）；再切回 hybrid
 *    内容一致、格内编辑态不复活；
 * 3. 格内输入未提交 → `Ctrl+Shift+E` 导出 HTML：下载产物含新值（导出读的是 flush 后的 doc）；
 * 4. 表格外 `Ctrl+S` 不回归：一次保存写入改动后的文本。
 *
 * 装置事实（浏览器腿，`?e2e=1`）：
 * - 浏览器 runtime 没有真盘 / 无句柄：`openTab(name, doc, '/docs/<name>')` 给 pathHint 后，
 *   `Ctrl+S` 走 `saveFile` → 无 handle → 降级下载（与 `save-as.spec.ts` / `m0-acceptance` 场景 6
 *   同一条链）；落盘内容用 `page.waitForEvent('download')` + `download.path()` 读回字节，
 *   状态栏文案是 `已下载到默认下载目录：<name>`。不拿 `suggestedFilename()` 断言（本容器恒报
 *   `download`，save-as 头注已记）。
 * - 导出同样走 `download` 事件读 HTML 字节（`export-html` 在浏览器 runtime 非 null，m1-286/
 *   m1-287/m0-acceptance 场景 7 同款）；`Ctrl+Shift+E` 是真键路（App 窗口 keydown），不是点按钮。
 * - 格内编辑：先点前置段落让表格脱离活动态（渲染成 `table.md-table__grid` 才点得进格），
 *   点体部格进编辑态（进态即全选；本文件再显式 `select()` 收窄，不赌时序），`keyboard.type`
 *   打字、**不按 Enter/Tab 收尾**——此刻新值只在 textarea 里，doc 仍是旧值（前置断言钉住）。
 * - 判据口径：`expect.poll` 等保存/导出/文档落定，不用固定 sleep；`download` 事件与按键用
 *   `Promise.all` 并发等（先按再等会漏事件）。
 * - 与 `m1-290-cell-edit-tab-switch.spec.ts` 同源（切 tab 不丢字）；本文件补的是 R3-14/15 的
 *   保存 / 导出 / 切源码三条路径。基线：迁移时产品码 HEAD `1b6b638`（含 `c360bda`/`eb9000f`）。
 */
import { readFileSync } from 'node:fs'

import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import {
  assertNoPageError,
  getMarkdown,
  getTabs,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

const TABLE_TAB = '格内保存.md'
const TABLE_PATH = '/docs/格内保存.md'

/** 前置段落让表格脱离活动态；表格体部 2 行，首格「苹果」是编辑目标。 */
const DOC = ['前置段落。', '', '| 名称 | 数量 |', '| --- | --- |', '| 苹果 | 1 |', '| 香蕉 | 2 |', ''].join(
  '\n',
)

const GRID = '.cm-content table.md-table__grid'
const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态表征：渲染态下分隔行不在 DOM 文本里（m1-290 / cell-editor 同口径）。 */
const SOURCE_MARK = '| --- |'
/** 新值不与旧值「苹果」互含，导出产物「不含旧值」的断言才有判别力。 */
const NEW_VALUE = '新值甲'
const EDITED = DOC.replace('| 苹果 | 1 |', `| ${NEW_VALUE} | 1 |`)

/** 体部格（tbody 第 row 行第 col 列；tbody row 0 ＝源码表格第 5 行）。 */
function bodyCell(page: Page, row: number, col: number): Locator {
  return page.locator(`${GRID} tbody tr`).nth(row).locator('td').nth(col)
}

/** 点前置段落：表格脱离活动态、渲染成可点的格子（渲染态前提）。 */
async function leaveTable(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await expect(page.locator(GRID), '点前置段落后表格应渲染成 widget').toHaveCount(1)
  await expect(page.locator('.cm-content'), '表格不应翻成源码态').not.toContainText(SOURCE_MARK)
}

/** 点进首格并显式全选，输入新值（不按 Enter/Tab，保持未提交态）。 */
async function typeIntoFirstCell(page: Page): Promise<Locator> {
  await bodyCell(page, 0, 0).click()
  const editor = page.locator(CELL_EDITOR)
  await expect(editor, '点格后应出现格内编辑面').toHaveCount(1)
  await expect(editor, '格内编辑面应带着该格原文').toHaveValue('苹果')
  await editor.evaluate((el) => {
    const area = el as HTMLTextAreaElement
    area.focus()
    area.select()
  })
  await page.keyboard.type(NEW_VALUE)
  await expect(editor, '新值应落在格内编辑面里').toHaveValue(NEW_VALUE)
  // 关键前提：此刻新值只在格内编辑面里、doc 还是旧值（R3-14/15 的现场）。
  expect(await getMarkdown(page), '打字还没提交（仍在格内编辑态）').toBe(DOC)
  return editor
}

/** 读回一次下载的字节（`download.path()` 落临时文件；空路径视为装置红）。 */
async function readDownload(download: import('@playwright/test').Download): Promise<string> {
  const path = await download.path()
  expect(path, '下载必须真的落到临时目录才能读回内容').toBeTruthy()
  return readFileSync(path as string, 'utf8')
}

test.describe('R3-14/R3-15 表格格内编辑 flush（保存 / 导出 / 切源码）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await openTab(page, TABLE_TAB, DOC, TABLE_PATH)
    await leaveTable(page)
  })

  test('R3-14：格内输入未提交 → 一次 Ctrl+S 落盘即含新值（不丢字、仍格内编辑态）', async ({ page }) => {
    await typeIntoFirstCell(page)

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+s'),
    ])
    const saved = await readDownload(download)

    // ① 一次保存就带新值（不是第一次旧值、第二次才新值）
    expect(saved, 'Ctrl+S 一次落盘内容应含格内新值').toContain(NEW_VALUE)
    expect(saved, '落盘内容不应还是旧值').not.toContain('苹果')
    // ② flush 已写回 doc：保存后 doc 即新值
    expect(await getMarkdown(page), '保存后 doc 已含格内新值').toBe(EDITED)
    // ③ 保存成功：标签不脏、状态栏是浏览器下载降级文案
    await expect
      .poll(async () => (await getTabs(page)).find((tab) => tab.name === TABLE_TAB)?.dirty)
      .toBe(false)
    await expect(page.locator('.app__meta')).toContainText(`已下载到默认下载目录：${TABLE_TAB}`)
    // ④ 保存后仍在格内编辑态、值不丢（flush 只写回、不退出编辑；真机手感：保存后继续填表）
    await expect(page.locator(CELL_EDITOR), '保存后格内编辑面仍在').toHaveValue(NEW_VALUE)
    await expect(page.locator(CELL_EDITOR), '保存后焦点仍在格内').toBeFocused()
    await assertNoPageError(page, 'R3-14 一次 Ctrl+S')
  })

  test('R3-15：格内输入未提交 → Ctrl+/ 切源码含新值，切回 hybrid 一致且编辑态不复活', async ({
    page,
  }) => {
    await typeIntoFirstCell(page)

    await page.keyboard.press('Control+/')

    // 源码态：doc 已含新值（修前丢最后一行），原文回到 DOM、表格 widget 退场。
    await expect.poll(() => getMarkdown(page), { message: 'Ctrl+/ 后 doc 必须含格内新值' }).toBe(EDITED)
    await expect(page.locator('.cm-content'), '源码态应露出表格源码').toContainText(SOURCE_MARK)
    await expect(page.locator(GRID), '源码态表格 widget 应退场').toHaveCount(0)
    await expect(page.locator(CELL_EDITOR), '源码态格内编辑面应已收尾').toHaveCount(0)

    // 切回 hybrid：内容一致、表格恢复渲染、编辑态不复活。
    // 光标必须先落在**表格外**的正文行（前置段落）：hybrid 下活动块显示源码，光标若在
    // 表格块里，表格按活动块源码态显示、不出 `.md-table__grid`——这是旧行为（m1-236 的
    // 「光标放尾段」、m1-290/cell-editor 的 `leaveTable` 同一口径），不是切回后不恢复。
    // 本文件 run 12 首跑正是在 `.cm-content` 中心点击（落进表格块）读到 grid=0；
    // 改为点首行前置段落后再切回，表格是非活动块 → 恢复 widget 渲染。
    await page.locator('.cm-content .cm-line').first().click()
    await page.keyboard.press('Control+/')
    await expect(page.locator(GRID), '切回 hybrid 表格恢复渲染').toHaveCount(1)
    await expect(page.locator(CELL_EDITOR), '切回后编辑态不应复活').toHaveCount(0)
    expect(await getMarkdown(page), '往返后 doc 仍是新值').toBe(EDITED)
    await expect(page.locator('.cm-content'), 'hybrid 下分隔行不可见').not.toContainText(SOURCE_MARK)
    await assertNoPageError(page, 'R3-15 Ctrl+/ 切源码往返')
  })

  test('R3-14 导出：格内输入未提交 → Ctrl+Shift+E 导出 HTML 含新值', async ({ page }) => {
    await typeIntoFirstCell(page)

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+Shift+E'),
    ])
    const html = await readDownload(download)

    // ① 导出产物含新值（导出读的是 flush 后的 doc，不是旧 doc）
    expect(html, '导出 HTML 应含格内新值').toContain(NEW_VALUE)
    expect(html, '导出 HTML 不应还是旧值').not.toContain('苹果')
    // ② flush 写回 doc；导出后仍在格内编辑态、值不丢
    expect(await getMarkdown(page), '导出后 doc 已含格内新值').toBe(EDITED)
    await expect(page.locator(CELL_EDITOR), '导出后格内编辑面仍在').toHaveValue(NEW_VALUE)
    await assertNoPageError(page, 'R3-14 导出 HTML')
  })

  test('R3-14 不回归：表格外 Ctrl+S 一次保存改动后的文本', async ({ page }) => {
    // 光标放正文行、不点格子（格内编辑面不在场），末尾键入一行。
    await page.locator('.cm-line').first().click()
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    await page.keyboard.press('Control+End')
    await page.keyboard.type('尾注')
    // M1-10 旧行为：光标落在表末行下方紧贴空行时，输入正文首字符前自动补一个空行
    // （`table-blank-line.ts`：GFM 下紧贴表格的正文行会被吸成 tableRow；补行防粘连）。
    // `Control+End` 落在文末空行（`DOC` 以 `\n` 结尾、紧贴表格末行），故 doc = DOC + `\n尾注`，
    // 不是 DOC + `尾注`。run 12 首跑实测 Received = DOC + `\n尾注`（与 m1-10 的
    // `DOC + '\n\n正文'` 同型）。保存断言不放宽：仍断「保存内容 = 当前正文」。
    const expected = `${DOC}\n尾注`
    expect(await getMarkdown(page), '键入应进 doc（表格下自动补空行，M1-10 旧行为）').toBe(expected)

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.keyboard.press('Control+s'),
    ])
    const saved = await readDownload(download)

    expect(saved, '表格外 Ctrl+S 一次保存内容 = 当前正文').toBe(expected)
    expect(await getMarkdown(page), '保存后 doc 不变').toBe(expected)
    await expect
      .poll(async () => (await getTabs(page)).find((tab) => tab.name === TABLE_TAB)?.dirty)
      .toBe(false)
    await assertNoPageError(page, '表格外 Ctrl+S')
  })
})
