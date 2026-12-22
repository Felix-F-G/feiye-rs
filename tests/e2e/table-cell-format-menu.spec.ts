/**
 * #W771 命令栏「格式」在格内编辑时的真浏览器手势腿（一条 test，七步串起）。
 *
 * 真机症状（锋哥 1.12.1 原话）：「在单元格选中某段文字，使用命令栏中的『格式』，
 * 光标会跳出表格」。根因链尾由本腿上一轮的红读数抓到，Core #W769 已修：
 *
 *   进格那一下 tile 重物化，`textarea.md-table-cell-editor` 正好盖在光标下 ⇒ 这枚手势的
 *   `mouseup` 打在 textarea 上、被 `table-edit.ts` 的 `swallow`（`stopPropagation()`）拦在
 *   冒泡外 ⇒ 挂在 document **冒泡**阶段的 `confirmClick` 收不到 up、残留；下一枚 mouseup
 *   （点命令栏「格式」）被这枚残留钩子拿走，拿进格坐标判 `moved=true` ⇒ `clearTableCellEdit`
 *   清格态 ⇒ 面板拿到命令时格内编辑面已死，段落组不置灰、行内命令落到正文。
 *   修法 `451de7c9`：钩子改挂 **document 捕获阶段**（先于目标的 `stopPropagation` 执行）、
 *   摘除带同一 capture 标志、新手势前先摘旧钩子、up 落在 `[data-md-cell-editor]` 或
 *   `[data-cell-edit-keep]` 内只自摘不清态。
 *
 * 为什么必须真浏览器：jsdom 腿（`App.cell-format-menu.test.tsx` 四条）盖住了判定与路由，
 * 盖不住这条——探针实测 `mousedown.prevented=true`／`editors=1`／`add confirmClick` 无对应
 * `remove`／合成 mouseup 后 `editors 1→0` 全部是「真命中」的产物：jsdom 里没有真实命中测试，
 * 合成 mouseup 的目标不是 textarea、也不会走 `swallow`。**用 jsdom 全绿推真机要靠这条腿兜底。**
 *
 * 七步（Chief #W771 §二；只断用户可见行为，不断置灰集合条数）：
 *   ① 真手势进格编辑态并显式选一段格内文字；
 *   ② 真鼠标点「格式 ▾」⇒ 面板可见、格内编辑面仍在 DOM、值未变、正文不含 `| --- |`；
 *   ③ 点面板「加粗」⇒ 格内值变 `**苹果**`、正文 doc 一字未变、焦点仍在格内；
 *   ④ 面板里「标题 1」「注释」置灰、「加粗」可点；真鼠标点置灰项什么都不许发生；
 *   ⑤ `Esc` ⇒ 面板消失、焦点回格内；
 *   ⑥ 反向腿（老契约不许松）：点表格外正文 ⇒ 写回退态、正文里出现 `**苹果**`；
 *   ⑦ 全程无页面抛错。
 *
 * 夹具复用 `./cell-editor`（与 `table-cell-inline-format.spec.ts` 同一份，spec 之间不互相 import）。
 *
 * 跑法（显式 spec、持锁、单跑道；不需要 `PWD_E2E_VISUAL_CJK=1`）：
 *   bash tests/e2e/lock.sh acquire QA --window "<点窗人 | 群原话 | 时刻>"
 *   export E2E_HOLDER=QA
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm e2e tests/e2e/table-cell-format-menu.spec.ts
 */
import { expect, test } from '@playwright/test'

import {
  assertNoPageError,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  toLf,
} from './bridge'
import {
  CELL_EDITOR,
  SOURCE_MARK,
  TABLE_GRID,
  cellFocus,
  enterCell,
  expectFocusInCell,
  leaveTable,
  selectRange,
} from './cell-editor'

const DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  '| 苹果 | 3 |',
  '| 香蕉 | 5 |',
  '',
].join('\n')

/** 点「加粗」后写回正文应有的样子：只这一格多两个星号，其余一字不动。 */
const DOC_BOLD = DOC.replace('| 苹果 | 3 |', '| **苹果** | 3 |')

const PANEL = '[data-testid="format-panel"]'
const item = (name: string): string => `[data-format-item="${name}"]`

test('#W771 格内点命令栏「格式」：面板不掉格态、行内命令只改本格、块级置灰、Esc 回格内、点正文才写回', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 900 })
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-308-cell-format-menu.md')

  // ① 真手势进格（点 td）＋ 显式选「苹果」两字（进格即全选，不依赖那个时序）。
  await leaveTable(page)
  const editor = await enterCell(page, 0, 0, '苹果')
  await selectRange(editor, 0, 2)

  // ② 真鼠标点「格式 ▾」。这一下在修前会被残留钩子判成「格外拖选」，格内编辑面当场摘除
  //    并写回——面板拿到的就是一条落正文的命令。先钉编辑面还活着（改前这里收 0）。
  await page.getByTestId('format-menu').click()
  const panel = page.locator(PANEL)
  await expect(panel, '点「格式 ▾」后面板应打开').toBeVisible()
  await expect(editor, '点开面板后格内编辑面应仍在 DOM（不许写回退态）').toHaveCount(1)
  await expect(editor, '点开面板本身不许改动格内文字').toHaveValue('苹果')
  await expect(page.locator('.cm-content'), '表格不许翻回源码 `| --- |` 的样子').not.toContainText(
    SOURCE_MARK,
  )
  await expect(page.locator(TABLE_GRID), '点开面板后表格应仍在渲染态').toHaveCount(1)
  const afterOpen = await cellFocus(page)
  expect(afterOpen.inContent, `点开面板后焦点不许落进正文，实际 ${afterOpen.tag}`).toBe(false)
  expect(await getMarkdown(page), '点开面板不许改动正文 doc').toBe(toLf(DOC))
  await assertNoPageError(page, '格内点开命令栏「格式」')

  // ③ 点面板「加粗」⇒ 只改本格。正文 doc 必须一字不动（红线：格内的字活在本格 textarea
  //    里，命令只许打在它身上），焦点跟着回到格内。
  await panel.locator(item('format.bold')).click()
  await expect(editor, '点「加粗」后格内值应变成 **苹果**（不换格、不退出）').toHaveValue(
    '**苹果**',
  )
  expect(await getMarkdown(page), '点「加粗」只许改本格，正文 doc 一字不许动').toBe(toLf(DOC))
  await expect(panel, '点完面板项后面板应关闭').toBeHidden()
  await expectFocusInCell(page)
  await assertNoPageError(page, '格内点面板「加粗」')

  // ④ 再开一次面板：块级命令（标题 1）与命令栏独有的注释在格内编辑时应置灰，行内命令可点。
  await page.getByTestId('format-menu').click()
  await expect(panel, '第二次点「格式 ▾」面板应再次打开').toBeVisible()
  await expect(editor, '第二次开面板时格内编辑面应仍在').toHaveCount(1)
  const heading = panel.locator(item('block.heading1'))
  const comment = panel.locator(item('format.comment'))
  await expect(heading, '格内编辑时「标题 1」应置灰、点不动').toBeDisabled()
  await expect(comment, '格内编辑时「注释」应置灰、点不动').toBeDisabled()
  await expect(panel.locator(item('format.bold')), '格内编辑时「加粗」仍应可点').toBeEnabled()

  // ④b 真鼠标点那颗置灰钮（按坐标点，绕开 Playwright 对 disabled 的等 enabled 检查，走的是
  //     用户真点的那条路）⇒ 什么都不许发生。
  const box = await comment.boundingBox()
  expect(box, '置灰的「注释」仍应占据可见矩形').not.toBeNull()
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2)
  await expect(editor, '点置灰的「注释」不许改格内文字').toHaveValue('**苹果**')
  expect(await getMarkdown(page), '点置灰的「注释」不许改正文 doc').toBe(toLf(DOC))
  await expect(page.locator(CELL_EDITOR), '点置灰项后格内编辑面应仍在').toHaveCount(1)

  // ⑤ Esc 关面板 ⇒ 面板消失、格内编辑面仍在、焦点回格内 textarea。
  await page.keyboard.press('Escape')
  await expect(panel, 'Esc 后面板应关闭').toBeHidden()
  await expect(editor, 'Esc 后格内编辑面应仍在').toHaveCount(1)
  await expect(editor, 'Esc 不许改格内文字').toHaveValue('**苹果**')
  await expectFocusInCell(page)
  await assertNoPageError(page, '格内 Esc 关面板')

  // ⑥ 反向腿（老契约不许松）：点表格外面的正文（不带 keep 标记）⇒ 写回并退态。这一下走的
  //    是与进格同一条 Core 手势路径，用来证明「格内不误清」的修法没有把「该退态」也一起焊死。
  await page.locator('.cm-line').first().click()
  await expect(page.locator(CELL_EDITOR), '点表格外正文后格内编辑面应消失（写回退态）').toHaveCount(
    0,
  )
  await expect
    .poll(() => getMarkdown(page), { message: '点表格外正文后正文里应出现 **苹果**' })
    .toBe(toLf(DOC_BOLD))
  await expect(page.locator(TABLE_GRID), '写回退态后表格应仍在渲染态').toHaveCount(1)
  await assertNoPageError(page, '点表格外正文写回退态')
})
