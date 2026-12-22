/**
 * m1-286 下划线 `format.underline`（`Ctrl+U` → `<u>…</u>`）e2e（七条腿）。
 *
 * 为什么补这一份：票面「e2e 腿数要求 ≥5 腿（U1–U5 各一、U6 按裁定加 1 腿）＋登记
 * `tests/e2e/README.md`」在 1.8.0 出包时**一条都没落地**（Chief 2026-12-06 对账核出，
 * 派 #W558）。全仓只有 `format-underline.test.ts`（7 passed，纯 state 层）。已发货命令
 * 零 e2e 覆盖＝下版改一行就可能静默回归——1.7.1「编辑期真、导出期转义」正是这么漏的。
 *
 * 钉面（票面「验收判据」U1–U6 逐条 ＋ 票面范围第 3 条的菜单入口）：
 * 1. 命令栏「格式」组有「下划线」入口，键位芯片逐字 `Ctrl-u`（`FormatMenu.tsx:143`
 *    直接渲染命令表的 `item.key` 原文，不做 `-`→`+` 转换——m1-276 的 `Ctrl-Shift-\`
 *    同款口径）；
 * 2. U1 编辑期：选中文字按 `Ctrl+U` → doc 出现 `<u>…</u>`；光标移出该行后编辑态真有
 *    `<u>` 元素、文字带下划线（渲染链不是「包裹成功就算完」）；
 * 3. U2 编辑期：再按一次 → 脱壳，`<u>`／`</u>` 都没了、文字还在（`wrapMarkup` 的
 *    toggle 分支：`from-3..from` 与 `to..to+4` 恰为 `<u>`／`</u>` 才脱）；
 * 4. U3 编辑期：空选区按 → 插 `<u></u>`、光标落两标签中间（`anchor=head=from+3`），
 *    接着打字落在下划线里面；
 * 5. U4 键位：`Ctrl+U` **没有**被 CM `historyKeymap` 的 `Mod-u → undoSelection`
 *    （`@codemirror/commands` 6.11.1 dist `:573`，数组声明于 `:569`）抢走。三条读数一起钉：
 *    ① doc 真被包裹；② 选区停在内容区间 `{anchor:5,head:9}`（`undoSelection` 会把选区
 *    还原成按下前的 `{2,6}`，doc 也退回未包裹）；③ 再按 `Ctrl+Z` 恰好一步撤回到未包裹
 *    状态（这一按是**一条**可撤销的文档改动，没被吃进撤销栈别处）；④ 再按 `Ctrl+Y`
 *    重做回包裹（Windows 重做正键，M1-81 实测口径）；
 * 6. U5 导出 HTML：同一份文档走真实导出入口（`[data-testid="export-html"]` → 下载产物
 *    读字节）→ 产物里是 `<u>` 元素、没有 `&lt;u&gt;` 字样；再把产物 `setContent` 进页面，
 *    浏览器里真能看见 `<u>` 元素、页面文本里看不到 `<u>` 字样；
 * 7. U6 导出 HTML：手打的行内 HTML（`<kbd>Ctrl</kbd>`）同样导出成元素、无 `&lt;kbd&gt;`
 *    ——「行内 A」装配给导出注入了与编辑期同一份 sanitizer profile 的端到端证据。
 *
 * 装置事实：
 *   - 选区一律真实键序落定（`Control+Home` → `ArrowRight`×N → `Shift+ArrowRight`×N），
 *     不点坐标（m1-90 教训）。
 *   - 混合实时预览：当前行显示源码、其余行渲染，所以 U1／U2 的渲染断言必须先把光标移走
 *     （`Control+End` 落末行）——同 `m1-275-format-highlight.spec.ts` 的移法，实测可靠。
 *   - 导出腿不自己起第二套渲染：与 `m0-acceptance.spec.ts` 场景 7 同一条链路（按钮 →
 *     download 事件 → `download.path()` 读字节）；`suggestedFilename()` 在本容器恒为
 *     `"download"`，不拿它断言。
 *   - 「手打行内 HTML」用 `loadMarkdown` 落同一份字面字节：等价于用户敲进正文的文本，
 *     但不引入输入法／自动补全变量（同 m1-283 格内 `<br>` 的口径）。
 *   - 浏览器腿看不到主进程，但导出装配在渲染层（`services/export-html.ts`），下载由浏览器
 *     适配器降级交付 ⇒ U5／U6 在窗内**可观察**，不是「到不了」；真机手感仍归锋哥清单。
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/** 「前文」2 字 + 下划线目标 4 字，目标落在句中，避免整行只剩标签（块级/行内边界变量）。 */
const DOC = '前文下划线字后文\n另一行\n'

/** U4 用：目标前后各留一个字，脱壳/撤销的边界都不在行首行尾。 */
const U4_DOC = '甲下划线乙\n其它行\n'

/** U6 用：手打的行内 HTML（字面尖括号进正文）。 */
const KBD_DOC = '按 <kbd>Ctrl</kbd> 键导出\n另一行\n'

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

/** 从 `from` 选到 `to`（`offset` 键序落光标，再正向扩选）。 */
async function selectRange(page: Page, from: number, to: number): Promise<void> {
  await putCaret(page, from)
  for (let i = from; i < to; i += 1) await page.keyboard.press('Shift+ArrowRight')
}

/** 选区读数（归一化为 from≤to ＋ 选区文字），用于「选中的是内容、不含定界符」。 */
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

/**
 * 走真实导出入口拿 HTML 字节：点 `export-html` → 等 download → 读产物。
 * 与 `m0-acceptance.spec.ts` 场景 7 同一链路，不另起一套渲染。
 */
async function exportHtml(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-html').click()
  const download = await downloadPromise
  const savedPath = await download.path()
  expect(savedPath, '导出必须真的交付给 FileService（浏览器适配器落成下载）').toBeTruthy()
  return readFileSync(savedPath as string, 'utf8')
}

test.describe('m1-286 下划线 format.underline', () => {
  test('① 命令栏「格式」组有「下划线」入口，键位芯片逐字 Ctrl-u', async ({ page }) => {
    await openWithDoc(page, DOC, 'm1-286-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const item = panel(page).locator('[data-format-item="format.underline"]')
    await expect(item).toHaveCount(1)
    // 项的 textContent = 标签 + 键位芯片，标签断言取标签节点（行内键位另断）。
    await expect(item.locator('.app__format-label')).toHaveText('下划线')
    // 命令表 `{ key: 'Ctrl-u' }` 原样渲染（不加备用键、不做格式化转换）。
    await expect(item.locator('[data-format-key]')).toHaveText('Ctrl-u')
  })

  test('② U1 编辑期：选中文字按 Ctrl+U → <u>…</u>，光标移开后真渲染出下划线', async ({
    page,
  }) => {
    await openWithDoc(page, DOC, 'm1-286-u1.md')

    // 选中「下划线字」（offset 2..6），按真键 Ctrl+U。
    await selectRange(page, 2, 6)
    await page.keyboard.press('Control+u')

    expect(await getMarkdown(page)).toBe('前文<u>下划线字</u>后文\n另一行\n')
    // 包裹后选区仍在内容区间（from+3..to+3），用户看得见「选中了那几个字」。
    expect(await selectionOf(page)).toMatchObject({ anchor: 5, head: 9, text: '下划线字' })

    // 当前行显示源码：先把光标移出该行，才会走渲染态。
    await page.keyboard.press('Control+End')
    const underline = editor(page).locator('u')
    await expect(underline).toHaveCount(1)
    await expect(underline).toHaveText('下划线字')
    // 「文字下面出现一条线」的可机读形态：<u> 默认带下划线，且没有被主题重置掉。
    expect(
      await underline.evaluate((el) => getComputedStyle(el).textDecorationLine),
      '<u> 必须真的画出下划线（DOM 正确但样式没渲染出来不算做完）',
    ).toContain('underline')
    // 当前行之外的渲染态里不该再看见尖括号定界符。
    const rendered = await editor(page).innerText()
    expect(rendered).toContain('下划线字')
    expect(rendered).not.toContain('<u>')
  })

  test('③ U2 编辑期：再按一次 Ctrl+U → 脱壳，下划线消失、文字还在', async ({ page }) => {
    await openWithDoc(page, DOC, 'm1-286-u2.md')

    await selectRange(page, 2, 6)
    await page.keyboard.press('Control+u')
    expect(await getMarkdown(page)).toBe('前文<u>下划线字</u>后文\n另一行\n')

    // toggle：选区恰好被 `<u>`／`</u>` 夹住时，再按一次去掉两层标记。
    await page.keyboard.press('Control+u')
    expect(await getMarkdown(page)).toBe(DOC)
    expect(await selectionOf(page)).toMatchObject({ anchor: 2, head: 6, text: '下划线字' })

    // 文字仍在，且渲染态里已经没有 <u> 元素了。
    await page.keyboard.press('Control+End')
    await expect(editor(page).locator('u')).toHaveCount(0)
    expect(await editor(page).innerText()).toContain('下划线字')
  })

  test('④ U3 编辑期：空选区按 Ctrl+U → 插 <u></u>、光标居中，接着打字落在里面', async ({
    page,
  }) => {
    await openWithDoc(page, '甲乙\n', 'm1-286-u3.md')

    // 光标落「甲」「乙」之间（offset 1），空选区。
    await putCaret(page, 1)
    expect(await selectionOf(page)).toMatchObject({ anchor: 1, head: 1 })
    await page.keyboard.press('Control+u')

    expect(await getMarkdown(page)).toBe('甲<u></u>乙\n')
    // 光标在 `<u>` 与 `</u>` 之间：1 + '<u>'.length = 4。
    expect(await selectionOf(page)).toMatchObject({ anchor: 4, head: 4 })

    // 接着打字就落在下划线里（U3 的后半句）。
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('甲<u>X</u>乙\n')
  })

  test('⑤ U4 键位：Ctrl+U 没被 historyKeymap 的 Mod-u → undoSelection 抢走', async ({
    page,
  }) => {
    await openWithDoc(page, U4_DOC, 'm1-286-u4.md')

    await selectRange(page, 1, 4)
    expect(await selectionOf(page)).toMatchObject({ anchor: 1, head: 4, text: '下划线' })
    await page.keyboard.press('Control+u')

    // ① doc 真被包裹：若 undoSelection 先跑，doc 会退回未包裹。
    expect(await getMarkdown(page)).toBe('甲<u>下划线</u>乙\n其它行\n')
    // ② 选区停在内容区间（1+3 .. 4+3）；undoSelection 会把选区还原成按下前的 {1,4}。
    expect(await selectionOf(page)).toMatchObject({ anchor: 4, head: 7, text: '下划线' })

    // ③ 这一按是撤销栈上的一步：Ctrl+Z 恰好撤回包裹本身，文字回到未包裹形态。
    await page.keyboard.press('Control+z')
    expect(await getMarkdown(page)).toBe(U4_DOC)
    // ④ 重做再回去，证明撤的是「包裹」这一条、而不是把别的历史条目吃掉。
    //    重做键用 Ctrl+Y：目标平台是 Windows 11，M1-81 已把 Windows 真机重做落到 Ctrl+Y
    //    （`MarkdownEditor.tsx:527` 另补了平台中立 `Mod-Shift-z`，但见下）。
    //    装置面留档（2026-12-06 探针，非本判据）：本容器里**真键** `Ctrl+Shift+z` 不落 redo，
    //    而是又走了一步 undo——而桥的 `loadMarkdown` 把「载入」也留在撤销栈上（探针直证：
    //    刚载入就按 Ctrl+Z，doc 变空串），于是那一步把 doc 打成 ''；同参数的合成帧与真键
    //    `Ctrl+Y` 都是正确 redo。两层成因都只在测试装置（桥的文档替换 + Chromium 原生重做
    //    交错），没定位到产品码，因此这里不拿它做断言、也不据此报缺陷。
    await page.keyboard.press('Control+y')
    expect(await getMarkdown(page)).toBe('甲<u>下划线</u>乙\n其它行\n')
  })

  test('⑥ U5 导出 HTML：<u> 真出元素、页面无 &lt;u&gt; 字样', async ({ page }) => {
    await openWithDoc(page, DOC, 'm1-286-u5.md')

    // 与 U1 同一份文档：真键包裹，再导出。
    await selectRange(page, 2, 6)
    await page.keyboard.press('Control+u')
    expect(await getMarkdown(page)).toBe('前文<u>下划线字</u>后文\n另一行\n')

    const html = await exportHtml(page)
    // 产物层：是元素，不是转义文本（1.7.1「编辑期真、导出期转义」的反面钉）。
    expect(html).toMatch(/<u[^>]*>下划线字<\/u>/)
    expect(html).not.toContain('&lt;u&gt;')
    // 零脚本口径不因注入 sanitizer 而松动。
    expect(html).not.toMatch(/<script\b/i)

    // 页面层：把导出文件当页面打开，浏览器里真能看见 <u>、看不见字面标签。
    await page.setContent(html)
    const underline = page.locator('u')
    await expect(underline).toHaveCount(1)
    await expect(underline).toHaveText('下划线字')
    expect(await page.locator('body').innerText()).not.toContain('<u>')
  })

  test('⑦ U6 导出 HTML：手打行内 HTML（<kbd>）导出成元素、无 &lt;kbd&gt;', async ({ page }) => {
    await openWithDoc(page, KBD_DOC, 'm1-286-u6.md')

    const html = await exportHtml(page)
    expect(html).toMatch(/<kbd[^>]*>Ctrl<\/kbd>/)
    expect(html).not.toContain('&lt;kbd&gt;')

    await page.setContent(html)
    const kbd = page.locator('kbd')
    await expect(kbd).toHaveCount(1)
    await expect(kbd).toHaveText('Ctrl')
    expect(await page.locator('body').innerText()).not.toContain('<kbd>')
  })
})
