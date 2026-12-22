/**
 * M1-283 表格格内 `Shift+Enter` 插 `<br>`（真浏览器门）＋ m1-282 应用层键路腿。
 *
 * 票面（m1-283，Core 实现笔 `3bd9d3e9`）：格内编辑面按 `Shift+Enter` 时**不收尾、不换格**，
 * 在光标处插**字面** `<br>`（单行格前提：绝不产生真换行符），提交后渲染层按行内 HTML
 * 净化出真 `<br>` 元素，导出产物同样是元素而不是转义文本。
 *
 * 为什么必须真浏览器（这次行为面分三层，jsdom 单测只吃到第一层）：
 *   ① 编辑面 keydown 分支——`table-edit.test.ts` 已钉；
 *   ② 提交后的**渲染 DOM**——`<br>` 是否真出元素、格高是否真变两行；
 *   ③ **导出产物**——`<br>` 是元素还是 `&lt;br&gt;`（`packages/export` 的 html 节点净化路）。
 * ②③ 要真 DOM 与真导出管线才有读数；单测装置给的是裸 `<table>`，两层都盖住了。
 *
 * 另带 m1-282 的两条应用层腿（合成 keydown 直接打在 `.cm-content` 上）：
 *   ⑥ 真机不可达帧 `key='Process'`／`keyCode=229` ⇒ 仍掉标题——走 `physicalKeyFallback`
 *      的 `event.code` 通道（`event.code='Digit0'`）；
 *   ⑦ 正对照正常帧 `key=')'`／`keyCode=48` ⇒ 同样掉标题——CM6 的 `base[keyCode]` 回落
 *      接通键名路径，证明兜底没有抢跑、也没有破坏原路径。
 * 单测只覆盖 registry 层（`commandRegistry().keymap()` 的返回值），钉不住「app 层真的把
 * 这条 `domEventHandlers` 装进了 view」——本文件补这一层。
 *
 * 跑批读数（2026-12-05 三轮）：首跑 **6 passed／1 failed**——③ 导出腿真红（该格导出成
 * `苹果&lt;br&gt;派`）；`f2ae7274` 零属性 `<br>` 窄口子落地后摘壳重跑 **7 passed／0 failed**、
 * 断言一字未改直接转绿；⑥⑦ 两条应用层腿实测绿（不可达帧走 `event.code` 兜底、正常帧走
 * 键名路径，两条都在）。
 *
 * 装置事实（沿用 m1-259／m1-277 的现盘口径）：
 *   - 文档带前置段落：`loadMarkdown` 后光标在文首，表格若在首位就是活动块、渲染成源码；
 *     先点段落让表格脱离活动态，才有「渲染形状」可点（README 同一踩坑记录）。
 *   - 进格即全选（Typora 手感），所以插 `<br>` 前先把光标收到格尾——否则 `Shift+Enter`
 *     会把整格内容替换成 `<br>`，测出来的是另一件事。
 *   - 导出走 `export-html` 按钮 → FileService 下载降级（m1-70／m1-63 同款）。
 *
 * 跑法（显式 spec、先持锁；e2e 单跑道）：
 *   bash tests/e2e/lock.sh acquire QA --window "<点窗人 | 群原话 | 时刻>"
 *   export E2E_HOLDER=QA
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm e2e tests/e2e/m1-283-table-cell-shift-enter.spec.ts
 */
import { readFileSync } from 'node:fs'

import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

import {
  assertNoPageError,
  getEditorSelection,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
} from './bridge'

const DOC = [
  '前置段落。',
  '',
  '| 名称 | 数量 |',
  '| --- | --- |',
  '| 苹果 | 3 |',
  '| 香蕉 | 5 |',
  '',
].join('\n')

/** 表格渲染态根：真渲染层是 `div.md-table`，grid 是后代（m1-259 同款）。 */
const GRID = '.cm-content table.md-table__grid'
/** 格内编辑面（`table-edit.ts` 的 `TABLE_CELL_EDITOR_CLASS`）。 */
const CELL_EDITOR = 'textarea.md-table-cell-editor'
/** 源码态表征：分隔行出现即整表翻成了 Markdown 源码。 */
const SOURCE_MARK = '| --- |'

/** 体部格（tbody 第 row 行第 col 列；tbody row 0 ＝源码第 5 行）。 */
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
  // 症状面先断：点格即整表翻源码是 m1-259 的漏网口，先把症状钉住再谈编辑面。
  await expect(page.locator(GRID)).toHaveCount(1)
  await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)
  const editor = page.locator(CELL_EDITOR)
  await expect(editor).toHaveCount(1)
  await expect(editor).toHaveValue(text)
  return editor
}

/** 光标收到格尾：进格即全选，不先收光标的话 `Shift+Enter` 会整段替换（见头注）。 */
async function caretToEnd(editor: Locator): Promise<void> {
  await editor.evaluate((el) => {
    const area = el as HTMLTextAreaElement
    area.setSelectionRange(area.value.length, area.value.length)
  })
}

/** 格子的可见高（border-box）——「两行比单行高」的唯一读数面。 */
async function cellHeight(page: Page, row: number, col: number): Promise<number> {
  const box = await bodyCell(page, row, col).boundingBox()
  expect(box, '格子要有可见矩形才量得到格高').not.toBeNull()
  return box!.height
}

/** 格子计算行高（判「高了一行」的阈值单位，不写死像素）。 */
async function cellLineHeight(page: Page, row: number, col: number): Promise<number> {
  return bodyCell(page, row, col).evaluate((el) => {
    const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight)
    return Number.isFinite(lineHeight) ? lineHeight : 0
  })
}

/** 走真实路径把 0 行 0 列做成 `苹果<br>派`：Shift+Enter 插标记、再打一个字、普通回车收尾。 */
async function makeTwoLineCell(page: Page): Promise<void> {
  await leaveTable(page)
  const editor = await enterCell(page, 0, 0, '苹果')
  await caretToEnd(editor)
  await editor.press('Shift+Enter')
  await editor.pressSequentially('派')
  await expect(editor).toHaveValue('苹果<br>派')
  await editor.press('Enter')
  await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
}

/** `### 标题` 单行文档：块命令只要 anchor 落在该行内就作用于它（m1-277 同款夹具）。 */
const HEADING_DOC = '### 标题\n'

/**
 * 在 `.cm-content` 上派发一个合成正文键 keydown（`shift` 由调用方给）。
 *
 * `keyCode` 是只读访问器，必须 `defineProperty` 盖上；`code` 走 init dict 即可，
 * 恒为 `'Digit0'`（0 键的物理位置）。修饰位由 `shift` 定：m1-282 起正文键是不带
 * Shift 的 `Ctrl-0`；旧 `Ctrl-Shift-0` 只剩主进程 `before-input-event` 别名，浏览器
 * 腿没有主进程，所以旧键在页面上不再有任何路径。
 * 返回 `event.defaultPrevented`：true ＝ 键被某条路径吞下（命令真的跑了）。
 */
async function pressSyntheticBodyKey(
  page: Page,
  frame: { readonly key: string; readonly keyCode: number; readonly shift: boolean },
): Promise<boolean> {
  return page.evaluate(({ key, keyCode, shift }) => {
    const content = document.querySelector('.cm-content')
    if (content == null) throw new Error('编辑器内容层缺席：.cm-content 不在 DOM 里')
    const event = new KeyboardEvent('keydown', {
      key,
      code: 'Digit0',
      ctrlKey: true,
      shiftKey: shift,
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(event, 'keyCode', { get: () => keyCode })
    return !content.dispatchEvent(event)
  }, frame)
}

test.describe('M1-283 表格格内 Shift+Enter 插 <br>', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-283-table-cell-shift-enter.md')
  })

  test('① 格内 Shift+Enter：插字面 <br>，不提交不换格，源文档仍是单行', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')

    await caretToEnd(editor)
    await editor.press('Shift+Enter')

    // 三条一起断：编辑面还在（没收尾）、还停在这一格、值里是字面标记。
    await expect(page.locator(CELL_EDITOR)).toHaveCount(1)
    await expect(editor).toHaveValue('苹果<br>')
    await expect(bodyCell(page, 0, 0).locator(CELL_EDITOR)).toHaveCount(1)
    expect(await editor.inputValue(), '格内编辑面不得出现真换行符').not.toContain('\n')

    // 光标停在标记之后：接着打的字落在 <br> 后面，不是标记之前。
    await editor.pressSequentially('派')
    await expect(editor).toHaveValue('苹果<br>派')

    await editor.press('Enter')
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)

    // 源文档：该格单行、行内是**字面** `<br>`（不是真换行）。
    const markdown = await getMarkdown(page)
    const cellLine = markdown.split('\n').find((line) => line.includes('苹果'))
    expect(cellLine, '源文档该格应是单行、行内带字面 <br>').toBe('| 苹果<br>派 | 3 |')
    expect(markdown, '提交后该行不得被真换行拆开').not.toContain('| 苹果<br>派\n')
    // 表格结构没被冲掉：表头＋分隔＋两行体部仍是 4 行。
    expect(markdown.split('\n').filter((line) => line.startsWith('|'))).toHaveLength(4)
    await expect(page.locator(GRID)).toHaveCount(1)

    // 收尾后光标回到正文（表格之后），不在表格里。
    const selection = await getEditorSelection(page)
    expect(selection, '收尾后编辑器选区应可读').not.toBeNull()
    expect(selection!.head, '普通 Enter 收尾后光标应落回正文').toBeGreaterThan(0)

    await assertNoPageError(page, '①Shift+Enter 插标记')
  })

  test('② 收尾后渲染 DOM：该格真有 <br> 元素、两段拼接、格高高于单行', async ({ page }) => {
    await leaveTable(page)
    const singleLineHeight = await cellHeight(page, 0, 0)
    const lineHeight = await cellLineHeight(page, 0, 0)
    expect(lineHeight, '格子行高要读得到数，否则「两行」没有判据单位').toBeGreaterThan(0)

    await makeTwoLineCell(page)

    const cell = bodyCell(page, 0, 0)
    await expect(cell.locator('br'), '提交后该格应渲染出真 <br> 元素').toHaveCount(1)
    // textContent 是两段直接拼接（br 自身没有文本）；innerText 才带换行。
    expect(await cell.evaluate((el) => el.textContent), '两段文本按原序拼接').toBe('苹果派')
    expect(await cell.innerText(), '渲染后应读成两行').toBe('苹果\n派')

    const twoLineHeight = await cellHeight(page, 0, 0)
    expect(
      twoLineHeight,
      `格高应比单行至少高半行（单行 ${singleLineHeight} → 两行 ${twoLineHeight}，行高 ${lineHeight}）`,
    ).toBeGreaterThan(singleLineHeight + lineHeight * 0.5)

    // 渲染态仍在：这一格变两行不许把整表打回源码。
    await expect(page.locator(GRID)).toHaveCount(1)
    await expect(page.locator('.cm-content')).not.toContainText(SOURCE_MARK)

    await assertNoPageError(page, '②渲染 DOM')
  })

  test('③ 导出 HTML：该格是 <br> 元素，不是转义文本 &lt;br&gt;', async ({ page }) => {
    // 转绿记录（QA 2026-12-05）：本票验收标准③原先真红——导出产物是
    // `<td class="md-table__cell">苹果&lt;br&gt;派</td>`，`<br>` 落成了转义文本。
    // 机制读数（机读可复现，不是猜测）：导出管线没注入净化器，`render-document.ts:244`
    // 用 `DROP_HTML_BLOCK`（恒 `''`）⇒ `inline.ts` 的 html 分支 `sanitize` 得空串后走
    // `escapeHtml(raw)` 回落 ⇒ 尖括号原样转义。所以这条红在导出面、不在格内
    // Shift+Enter（①②绿即为证）。修在 `f2ae7274`：`packages/widgets/src/render/inline.ts`
    // 给零属性 `<br>` 开窄口子（`BARE_BR_RE`）后摘掉 `test.fail()` 壳，本断言一字未改即转绿。
    await makeTwoLineCell(page)

    // 真导出链路：点按钮 → 导出管线 → FileService 下载降级（m1-70 同款）。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    expect(savedPath, '导出必须真的交付给 FileService（这里落成下载）').toBeTruthy()

    const html = readFileSync(savedPath!, 'utf8')

    expect(html, '导出产物不得把 <br> 转义成文本').not.toContain('&lt;br')
    expect(html, '导出产物里该格应带真 <br> 元素（不是源码文本）').toMatch(
      /<td[^>]*>苹果<br\s*\/?>派<\/td>/,
    )
    expect(html, '两段文本不得被拆进两个块级元素').not.toMatch(/<td[^>]*>苹果<\/td>/)

    await assertNoPageError(page, '③导出 HTML')
  })
})

test.describe('M1-283 不回归：收尾、换格、组合输入', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-283-table-cell-regression.md')
  })

  test('④ 普通 Enter 仍收尾、Tab／Shift+Tab 仍换格，<br> 跟着格走', async ({ page }) => {
    await leaveTable(page)
    let editor = await enterCell(page, 0, 0, '苹果')
    await caretToEnd(editor)

    // Tab 前进：本格写回时 <br> 跟着走（不是被吞掉、也不是把光标带跑）。
    await editor.press('Shift+Enter')
    await editor.press('Tab')
    editor = page.locator(CELL_EDITOR)
    await expect(editor).toHaveCount(1)
    await expect(editor).toHaveValue('3')
    expect(await getMarkdown(page), 'Tab 换格后上一格写回带字面 <br>').toContain('| 苹果<br> | 3 |')

    // Shift+Tab 回退：回到 0 行 0 列，编辑面带着标记原文。
    await editor.press('Shift+Tab')
    editor = page.locator(CELL_EDITOR)
    await expect(editor).toHaveCount(1)
    await expect(editor).toHaveValue('苹果<br>')

    // 普通 Enter 仍是收尾（不是插 <br>）：编辑面消失、文档不被再改。
    await editor.press('Enter')
    await expect(page.locator(CELL_EDITOR)).toHaveCount(0)
    expect(await getMarkdown(page), '普通 Enter 收尾后文档应保持原样').toContain('| 苹果<br> | 3 |')
    await expect(bodyCell(page, 0, 0).locator('br'), '写回后渲染层应有真 <br>').toHaveCount(1)
    // 光标回到正文，不在表格里。
    const selection = await getEditorSelection(page)
    expect(selection!.head, '收尾后光标应落回正文').toBeGreaterThan(0)

    await assertNoPageError(page, '④收尾与换格')
  })

  test('⑤ IME 组合期的 Shift+Enter 不插、不提交（只挡默认）', async ({ page }) => {
    await leaveTable(page)
    const editor = await enterCell(page, 0, 0, '苹果')
    await caretToEnd(editor)

    // 合成组合帧：`isComposing=true` 与 `keyCode=229` 两条判据各盖一次（真机两条都走同一道挡板）。
    await editor.evaluate((el) => {
      for (const frame of [
        { isComposing: true, keyCode: 0 },
        { isComposing: false, keyCode: 229 },
      ]) {
        const event = new KeyboardEvent('keydown', {
          key: 'Enter',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        })
        Object.defineProperty(event, 'isComposing', { get: () => frame.isComposing })
        Object.defineProperty(event, 'keyCode', { get: () => frame.keyCode })
        el.dispatchEvent(event)
      }
    })

    // 不插、不提交：值原样、编辑面还在、文档里没有 <br>。
    await expect(editor).toHaveValue('苹果')
    await expect(page.locator(CELL_EDITOR)).toHaveCount(1)
    expect(await getMarkdown(page), '组合期不得把 <br> 写回文档').not.toContain('<br>')

    await assertNoPageError(page, '⑤组合期')
  })
})

test.describe('m1-282 键位翻牌：页面只认 Ctrl-0，旧 Ctrl-Shift-0 不再由页面兜底', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, HEADING_DOC, 'm1-282-body-key-flip.md')
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+Home')
    await expect(page.locator('.cm-content .cm-line').first()).toHaveClass(/cm-md-h3/)
  })

  test('⑥ 旧键 Ctrl+Shift+0 两帧（key=Process／key=)）在页面上都不掉标题——别名归主进程，页面不抢跑', async ({
    page,
  }) => {
    // 光标在标题行内（`### 标题` 长度 7；Control+Home 后 head=0）。
    const before = await getEditorSelection(page)
    expect(before, '编辑器选区应可读').not.toBeNull()
    expect(before!.head, '光标应落在标题行内').toBeLessThan(HEADING_DOC.length)

    // 输入法帧（key=Process／keyCode=229）与正常移位帧（key=)`／keyCode=48）各一发。
    const ime = await pressSyntheticBodyKey(page, { key: 'Process', keyCode: 229, shift: true })
    const shifted = await pressSyntheticBodyKey(page, { key: ')', keyCode: 48, shift: true })

    expect(ime, '输入法帧不该被页面吞下（页面已退出物理键兜底）').toBe(false)
    expect(shifted, '移位帧也不该被页面吞下（绑定是 Ctrl-0，不含 Shift）').toBe(false)
    expect(await getMarkdown(page), '旧键不得再改文档').toBe(HEADING_DOC)
    await expect(page.locator('.cm-content .cm-md-h3'), '标题类名应原样留着').toHaveCount(1)
  })

  test('⑦ 新键 Ctrl+0（key=0／keyCode=48，无 Shift）掉标题——页面键名路径直达', async ({ page }) => {
    const prevented = await pressSyntheticBodyKey(page, { key: '0', keyCode: 48, shift: false })
    expect(prevented, '新键应由键名路径吞下事件').toBe(true)

    await expect.poll(() => getMarkdown(page), { message: 'Ctrl+0 应掉标题' }).toBe('标题\n')
    await expect(page.locator('.cm-content .cm-md-h3'), '标题类名应摘掉').toHaveCount(0)

    await assertNoPageError(page, '⑦新键')
  })
})
