/**
 * m1-289 选中当前格式文本 `format.selectFormatText`（`Ctrl+E`）e2e（五条腿）。
 *
 * 为什么补这一份：票面「e2e 腿数要求 ≥4 腿（E1／E2／E3／E4 各一；E5 并入 E2 边界；
 * E6 用既有导出回归腿兜底）＋登记 `tests/e2e/README.md`」在 1.8.0 出包时**一条都没落地**
 * （Chief 2026-12-06 对账核出，派 #W558）。全仓只有 `format-select-format-text.test.ts`
 * （17 passed，纯 state 层）。这枚键还同时改写了高亮的键位归属（`Ctrl-E` 收回、高亮零键），
 * 没有 e2e 兜着，下版一动就是静默回归。
 *
 * 钉面（票面「验收判据」E1–E5 ＋ 票面范围第 3 条的菜单入口）：
 * 1. E1 编辑期：光标停在加粗文字中间按 Ctrl+E → 选区恰为该段文字（`{3,7}`），
 *    **不含**两侧 `**`（按 doc 切片断言「选中的文字」，不只看偏移）；
 * 2. E2 编辑期（含 E5 边界）：行内代码／链接文字／下划线三种载体各一次——选中的都是**内容**
 *    （链接选的是文字、不含 `[](…)`）；边界：跨行选区按 Ctrl+E **不动、不报错**
 *    （`selectFormatText` 见 `doc.lineAt(from).number !== lineAt(to).number` 直接返 false）；
 * 3. E3 编辑期：普通正文里按 Ctrl+E → 选区不动、doc 一字不变、**不吞键**
 *    （合成 `ctrl+e` 帧 `defaultPrevented === false`，且随后字符仍能正常输入）；
 * 4. E4 键位回收：① 按 Ctrl+E **不再**插入 `==`；② 命令栏「格式 ▾」点「高亮」仍插
 *    `==高亮这句==`；③ 右键「格式」→「高亮」仍可点（`runContextMenuItemAt` 执行面
 *    `executed === true` 且 doc 真被包裹）；
 * 5. 命令栏「格式」组有「选中当前格式文本」入口，键位芯片逐字 `Ctrl-e`
 *    （票面范围第 3 条；`FormatMenu.tsx:143` 直接渲染命令表的 `item.key` 原文）。
 *
 * E6（导出不适用）：本票只动编辑期选区，导出 HTML 无对应变化 —— 用既有导出回归腿兜底
 * （`m0-acceptance.spec.ts` 场景 7 的导出链路），本文件**不新增**导出腿，不重复造第二套。
 *
 * 装置事实：
 *   - 选区/光标一律真实键序落定（`Control+Home` → `ArrowRight`×N），不点坐标（m1-90 教训）。
 *   - 「选中的是内容」用两读数交叉钉：`state.selection` 的 `{anchor,head}` **加**
 *     `doc.slice(from,to)` 的实际文字——只看偏移会在 doc 变形时假绿。
 *   - 右键腿走菜单桥（`getContextMenuAt`／`runContextMenuItemAt`）：浏览器 runtime 不建
 *     MenuHost、真实 contextmenu 监听不挂，这是 m1-1 起就写明的容器侧形态；桥按坐标走
 *     与真实路径同一批产品函数（`resolveMenuTargetAt → buildContextMenu → executeMenuItem`），
 *     只执行不弹菜单。能力缺失＝接线缺失，硬红不退化成 skip（M1-5 口径）。
 *   - 高亮零键、命令栏只剩菜单入口这一件由 `m1-275-format-highlight.spec.ts` 腿①钉住；
 *     本文件只钉「键位回收后 Ctrl+E 不再等于高亮、而高亮的两条菜单路仍通」。
 */
import { expect, test, type Page } from '@playwright/test'

import {
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
  runContextMenuItemAt,
} from './bridge'

const BOLD_DOC = '前**加粗文字**后\n其它行\n'
const CODE_DOC = '前`代码文字`后\n其它行\n'
const LINK_DOC = '前[链接文字](https://e.example)后\n其它行\n'
const UNDERLINE_DOC = '甲<u>划线字</u>乙\n其它行\n'
const PLAIN_DOC = '普通正文\n其它行\n'
const MULTILINE_DOC = '第一行文字\n第二行文字\n'
const HIGHLIGHT_DOC = '高亮这句\n另一行\n'
const MENU_DOC = '右键高亮\n另一行\n'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

/** 光标落到 doc 第 `offset` 个字符之前（键序，不点坐标）。 */
async function putCaret(page: Page, offset: number): Promise<void> {
  await editor(page).click()
  await page.keyboard.press('Control+Home')
  for (let i = 0; i < offset; i += 1) await page.keyboard.press('ArrowRight')
}

/** 选区读数（归一化为 from≤to ＋ 选区文字）。 */
async function selectionOf(
  page: Page,
): Promise<{ from: number; to: number; text: string; anchor: number; head: number }> {
  const sel = await getEditorSelection(page)
  expect(sel, '编辑器视图必须能给出选区快照（getSelection 桥能力自 M1-3 常驻）').not.toBeNull()
  const doc = await getMarkdown(page)
  const from = Math.min(sel!.anchor, sel!.head)
  const to = Math.max(sel!.anchor, sel!.head)
  return { from, to, text: doc.slice(from, to), anchor: sel!.anchor, head: sel!.head }
}

/** 元素中心（viewport 坐标＝clientX/clientY；config 里 dsf=1）。 */
async function centerOf(page: Page): Promise<{ x: number; y: number }> {
  const box = await editor(page).boundingBox()
  expect(box, '编辑器内容层必须有布局盒').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/**
 * 合成一帧 `ctrl+e` 打到 `.cm-content`，返回是否被 `preventDefault`（吞键）。
 * 形态照 `m1-283-table-cell-shift-enter.spec.ts` 的合成帧：`dispatchEvent` 返回 false
 * 即某层 handler 调了 preventDefault。命令返 false 时键位链继续下落 ⇒ 不该被吞。
 */
async function syntheticCtrlE(page: Page): Promise<{ prevented: boolean }> {
  const prevented = await page.evaluate(() => {
    const content = document.querySelector('.cm-content')
    if (content == null) throw new Error('编辑器内容层缺席：.cm-content 不在 DOM 里')
    const event = new KeyboardEvent('keydown', {
      key: 'e',
      code: 'KeyE',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'keyCode', { get: () => 69 })
    return !content.dispatchEvent(event)
  })
  return { prevented }
}

test.describe('m1-289 选中当前格式文本 format.selectFormatText', () => {
  test('① E1 编辑期：加粗文字中间按 Ctrl+E，选中的是文字、不含 **', async ({ page }) => {
    await openWithDoc(page, BOLD_DOC, 'm1-289-e1.md')

    // `前**加粗文字**后`：`**` 在 1..3，文字在 3..7。光标落 5（文字中间）。
    await putCaret(page, 5)
    expect(await selectionOf(page)).toMatchObject({ anchor: 5, head: 5 })
    await page.keyboard.press('Control+e')

    // 两读数交叉：偏移是内容区间，切片文字也恰是那四个字（好挡住「偏移对了但边界偏一格」）。
    expect(await selectionOf(page)).toMatchObject({
      anchor: 3,
      head: 7,
      text: '加粗文字',
    })
    // doc 一字不变：本命令只动选区。
    expect(await getMarkdown(page)).toBe(BOLD_DOC)
  })

  test('② E2 编辑期：行内代码／链接文字／下划线各选内容；E5 边界跨行不动不报错', async ({
    page,
  }) => {
    // —— 行内代码：`前`代码文字`后`，反引号在 1 与 6，文字在 2..6。
    await openWithDoc(page, CODE_DOC, 'm1-289-e2-code.md')
    await putCaret(page, 3)
    await page.keyboard.press('Control+e')
    expect(await selectionOf(page)).toMatchObject({ anchor: 2, head: 6, text: '代码文字' })
    expect(await getMarkdown(page)).toBe(CODE_DOC)

    // —— 链接文字：`前[链接文字](url)后`，方括号在 1 与 6，文字在 2..6；选中的不含 `[](…)`。
    await loadMarkdown(page, LINK_DOC, 'm1-289-e2-link.md')
    await putCaret(page, 3)
    await page.keyboard.press('Control+e')
    const link = await selectionOf(page)
    expect(link).toMatchObject({ anchor: 2, head: 6, text: '链接文字' })
    expect(link.text).not.toContain('[')
    expect(link.text).not.toContain('](')
    expect(await getMarkdown(page)).toBe(LINK_DOC)

    // —— 下划线：`甲<u>划线字</u>乙`，`<u>` 在 1..4、内容在 4..7。
    await loadMarkdown(page, UNDERLINE_DOC, 'm1-289-e2-underline.md')
    await putCaret(page, 6)
    await page.keyboard.press('Control+e')
    expect(await selectionOf(page)).toMatchObject({ anchor: 4, head: 7, text: '划线字' })
    expect(await getMarkdown(page)).toBe(UNDERLINE_DOC)

    // —— E5 边界（并入本腿，不另立）：跨行选区按 Ctrl+E 不动、不报错。
    await loadMarkdown(page, MULTILINE_DOC, 'm1-289-e5.md')
    await putCaret(page, 0)
    await page.keyboard.press('Shift+ArrowDown')
    const before = await selectionOf(page)
    expect(before.from, '压测前置：选区必须真的跨了行').toBe(0)
    expect(before.to).toBeGreaterThan(MULTILINE_DOC.indexOf('\n'))
    await page.keyboard.press('Control+e')
    expect(await selectionOf(page)).toMatchObject({
      anchor: before.anchor,
      head: before.head,
      text: before.text,
    })
    expect(await getMarkdown(page)).toBe(MULTILINE_DOC)
  })

  test('③ E3 编辑期：普通正文按 Ctrl+E 选区不动、doc 不变、不吞键', async ({ page }) => {
    await openWithDoc(page, PLAIN_DOC, 'm1-289-e3.md')

    await putCaret(page, 2)
    await page.keyboard.press('Control+e')

    // 不动选区、不改 doc。
    expect(await selectionOf(page)).toMatchObject({ anchor: 2, head: 2 })
    expect(await getMarkdown(page)).toBe(PLAIN_DOC)

    // 不吞键：返回 false ⇒ 键位链继续下落，不该有 handler preventDefault。
    expect(await syntheticCtrlE(page)).toEqual({ prevented: false })

    // 后续字符仍能正常输入（落在光标处，说明焦点与编辑面都没被吃掉）。
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('普通X正文\n其它行\n')
  })

  test('④ E4 键位回收：Ctrl+E 不再插 ==，高亮的命令栏／右键两条路仍能插', async ({ page }) => {
    await openWithDoc(page, HIGHLIGHT_DOC, 'm1-289-e4.md')

    // ① 选中文字按 Ctrl+E：不再插入 `==`（1.8.0 之前这枚键就是高亮）。
    await putCaret(page, 0)
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowRight')
    expect(await selectionOf(page)).toMatchObject({ anchor: 0, head: 4, text: '高亮这句' })
    await page.keyboard.press('Control+e')
    expect(await getMarkdown(page)).toBe(HIGHLIGHT_DOC)
    expect(await getMarkdown(page)).not.toContain('==')
    // 普通正文里 Ctrl+E 识别不出格式 ⇒ 选区原样（高亮让键后没有别的命令接这枚键）。
    expect(await selectionOf(page)).toMatchObject({ anchor: 0, head: 4, text: '高亮这句' })

    // ② 命令栏「格式 ▾」→「高亮」：仍能插 `==高亮这句==`（零键不等于无入口）。
    await trigger(page).click()
    await expect(panel(page)).toBeVisible()
    await panel(page).locator('[data-format-item="format.highlight"]').click()
    await expect(panel(page)).toHaveCount(0)
    expect(await getMarkdown(page)).toBe('==高亮这句==\n另一行\n')

    // ③ 右键「格式」→「高亮」：执行面真跑、doc 真变（菜单桥走产品同一批函数）。
    await loadMarkdown(page, MENU_DOC, 'm1-289-e4-menu.md')
    await putCaret(page, 0)
    for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowRight')
    const pos = await centerOf(page)
    const exec = await runContextMenuItemAt(page, pos.x, pos.y, 'format.highlight')
    expect(exec, '菜单桥能力必须挂（M1-1 起常驻，缺席＝接线缺失，硬红不 skip）').not.toBeNull()
    expect(exec?.executed).toBe(true)
    expect(await getMarkdown(page)).toBe('==右键高亮==\n另一行\n')
  })

  test('⑤ 命令栏「格式」组有「选中当前格式文本」入口，键位芯片逐字 Ctrl-e', async ({
    page,
  }) => {
    await openWithDoc(page, BOLD_DOC, 'm1-289-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="format.selectFormatText"]')
    await expect(item).toHaveCount(1)
    await expect(item.locator('.app__format-label')).toHaveText('选中当前格式文本')
    await expect(item.locator('[data-format-key]')).toHaveText('Ctrl-e')
  })
})
