/**
 * m1-285 注释 `<!-- … -->` 用户面 e2e（五条腿：C1／C2／C3 ×2／C5 导出／反例守卫）。
 *
 * 背景：注释的识别与编辑期隐藏早在 TY-15；1.8.0 只落了导出侧字面注释（`380cd514`）。
 * **用户面入口**（`format.comment` 命令、命令栏「格式」组末位）到 1.9.0 才落地
 * （`045d6ea6`）。票面「e2e 腿数要求 ≥4 腿＋1 反例」此前一条没落，本 spec 补这段。
 *
 * 钉面（票面 C1／C2／C3／C5 的浏览器腿；语义矩阵在 `comment-command.test.ts`，
 * 窗内只钉端到端真路径）：
 * 1. C1 有选区：`前文文字后文` 选中「文字」点「格式 ▾ → 注释」→ doc 变
 *    `前文<!--文字-->后文`、选区仍盖住原文（断 selection 区间 6..8）；再点一次复原。
 * 2. C2 无选区：光标在行尾点「注释」→ `甲<!--  -->`、光标落在两个空格之间（offset 6）；
 *    **空注释里再点一次** → 回到 `甲`（空白一并带走）——C2 票面要求「中间打字、点走后看不见」，
 *    窗内等价钉「空注释可往返」，打字后的脱壳形状由单测 `comment-command.test.ts` 钉。
 * 3. C3 整行／容器：独行 `<!-- 文字 -->` 光标在里点「注释」→ `文字`；列表项里的注释同样能脱壳。
 * 4. C5 导出 HTML：注释夹在两段之间 + 行内注释，产物里 `<!-- … -->` **原样保留**
 *    （不是 `&lt;!--`）、不落 `<pre class="md-html-source">`、不吞后段、零 `<script>`。
 * 5. 反例：行内代码里的 `<!--` 不是注释节点——按「注释」只包选中的字，
 *    **不许吃掉后面正文里的 `-->`**（断 doc 字节）。
 *
 * 装置事实：
 *   - 零键位：`format.comment` 无 `key`（Typora 无默认键，铁律「空键不加备用键」，也不复用
 *     CM 的 `Ctrl-/`），所以**面板是唯一用户入口**，五条腿全部点
 *     `[data-format-item="format.comment"]`。
 *   - 混合实时预览：当前行显示源码，所以 C1／C2／C3 的 doc 字节断言不受渲染态影响；
 *     C5 的可见性判据（浏览器不显示注释）由导出物字节＋零 `<script>` 钉，不开浏览器渲染页
 *     （本容器无 Typora，不写「与 Typora 逐像素一致」）。
 *   - 选区一律真实键序落定（`Control+Home` → `ArrowRight`×N → `Shift+ArrowRight`×M），
 *     不点坐标（m1-90 教训）；面板点击不丢选区（`runEditorCommand` 先取 state 选区再
 *     `view.focus()`，与 m1-275／m1-287 同一条路径）。
 *   - 导出腿走真实入口：`[data-testid="export-html"]` → download → `download.path()` 读字节，
 *     与 `m1-287-supersub.spec.ts` 第 ⑦ 腿同一条链路。
 *
 * 跑批状态（照实记）：**本轮（2026-12-06）只落源码、未起跑批**——Chief #W577 明令
 * Host 正在改 `apps/desktop/**`（MarkdownEditor 接线＋剪贴板 IPC），此时起跑是 HMR 假红。
 * 跑批读数回填到 `tests/e2e/README.md` 的「当前登记清单」，本文件不预称绿。
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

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

/** 从 `from` 选到 `to`（先键序落光标，再正向扩选）。 */
async function selectRange(page: Page, from: number, to: number): Promise<void> {
  await putCaret(page, from)
  for (let i = from; i < to; i += 1) await page.keyboard.press('Shift+ArrowRight')
}

/** 命令栏面板点「注释」（零键位，面板是唯一入口）。 */
async function runCommentFromPanel(page: Page): Promise<void> {
  await trigger(page).click()
  await expect(panel(page)).toBeVisible()
  const item = panel(page).locator('[data-format-item="format.comment"]')
  await expect(item).toHaveCount(1)
  await expect(item.locator('.app__format-label')).toHaveText('注释')
  // 零键位是判据：命令表 `key` 为空，面板就不渲染芯片节点（裸值由单测钉）。
  await expect(item.locator('[data-format-key]')).toHaveCount(0)
  await item.click()
  await expect(panel(page)).toHaveCount(0)
}

/** 走真实导出入口拿 HTML 字节（按钮 → download → 读产物）。 */
async function exportHtml(page: Page): Promise<string> {
  const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByTestId('export-html').click()
  const download = await downloadPromise
  const savedPath = await download.path()
  expect(savedPath, '导出必须真的交付给 FileService（浏览器适配器落成下载）').toBeTruthy()
  return readFileSync(savedPath as string, 'utf8')
}

/** 导出产物的 `<body>` 段（正文判据只查这里，`<head>` 的样式表不算）。 */
function bodyOf(html: string): string {
  const start = html.indexOf('<body')
  const end = html.indexOf('</body>')
  expect(start, '导出产物必须有 <body>').toBeGreaterThanOrEqual(0)
  expect(end, '导出产物必须有 </body>').toBeGreaterThan(start)
  return html.slice(start, end)
}

test.describe('m1-285 注释 format.comment', () => {
  test('① C1 有选区：选中「文字」点注释 → `前文<!--文字-->后文`，选区仍盖住原文；再点复原', async ({
    page,
  }) => {
    await openWithDoc(page, '前文文字后文\n', 'm1-285-c1.md')

    await selectRange(page, 2, 4)
    expect(await getEditorSelection(page)).toEqual({ anchor: 2, head: 4 })

    await runCommentFromPanel(page)
    expect(await getMarkdown(page)).toBe('前文<!--文字-->后文\n')
    // 选区仍盖住原文「文字」（`<!--` 占 4 字 → 6..8），不是落在注释标记上。
    expect(await getEditorSelection(page)).toEqual({ anchor: 6, head: 8 })

    // 再点一次：toggle 脱壳，文字回正文、选区回到 2..4。
    await runCommentFromPanel(page)
    expect(await getMarkdown(page)).toBe('前文文字后文\n')
    expect(await getEditorSelection(page)).toEqual({ anchor: 2, head: 4 })
  })

  test('② C2 无选区：行尾点注释 → `<!--  -->` 且光标在中间；空注释里再点一次回到原样', async ({
    page,
  }) => {
    await openWithDoc(page, '甲\n', 'm1-285-c2.md')

    await putCaret(page, 1)
    await runCommentFromPanel(page)
    expect(await getMarkdown(page)).toBe('甲<!--  -->\n')
    // 光标落在两个空格之间（`<!-- ` 5 字符 → offset 1+5=6）。
    expect(await getEditorSelection(page)).toEqual({ anchor: 6, head: 6 })

    await runCommentFromPanel(page)
    // 空注释连空白一并带走，不留 `<!--  -->` 壳、不多出空格。
    expect(await getMarkdown(page)).toBe('甲\n')
    expect(await getEditorSelection(page)).toEqual({ anchor: 1, head: 1 })
  })

  test('③ C3 整行与容器：独行注释 / 列表项内注释，光标在里点注释都能脱壳', async ({ page }) => {
    await openWithDoc(page, '甲\n<!-- 文字 -->\n乙\n', 'm1-285-c3-block.md')

    // 光标在注释内部（offset 7 = 「文字」的第一个字）。
    await putCaret(page, 7)
    await runCommentFromPanel(page)
    expect(await getMarkdown(page)).toBe('甲\n文字\n乙\n')

    // 列表项里的注释（Lezer 同样给 CommentBlock）：脱壳后只剩「说明」，列表标记与缩进不动。
    await loadMarkdown(page, '- 项\n  <!-- 说明 -->\n', 'm1-285-c3-list.md')
    await putCaret(page, 8)
    await runCommentFromPanel(page)
    expect(await getMarkdown(page)).toBe('- 项\n  说明\n')
  })

  test('④ C5 导出 HTML：注释夹在两段之间与行内注释都字面保留、不吞后段、零脚本', async ({
    page,
  }) => {
    const doc = ['前段', '', '<!-- 藏 -->', '', '后段<!-- 乙 -->尾', ''].join('\n')
    await openWithDoc(page, doc, 'm1-285-export.md')

    const html = await exportHtml(page)
    const body = bodyOf(html)

    // 字面注释原样保留：不是 `&lt;!--`（转义成可见文字），也不是 `<pre class="md-html-source">`
    // （块级 HTML 的降级路）。这是 Typora 兼容主判据：浏览器不显示、源码可回读。
    expect(body).toContain('<!-- 藏 -->')
    expect(body).toContain('<p>后段<!-- 乙 -->尾</p>')
    expect(body).not.toContain('&lt;!--')
    expect(body).not.toContain('md-html-source')
    expect(body).not.toContain('<pre')

    // C5：注释夹在两段之间不吞后段——两段都在，且顺序是 前段 → 注释 → 后段。
    const before = body.indexOf('<p>前段</p>')
    const comment = body.indexOf('<!-- 藏 -->')
    const after = body.indexOf('<p>后段')
    expect(before).toBeGreaterThanOrEqual(0)
    expect(comment).toBeGreaterThan(before)
    expect(after).toBeGreaterThan(comment)

    // 零脚本口径不因「保留字面注释」松动。
    expect(html).not.toMatch(/<script\b/i)
  })

  test('⑤ 反例：行内代码里的 `<!--` 不是注释节点，包注释不许吃掉后面的 `-->`', async ({
    page,
  }) => {
    // 行内代码里的 `<!--` 是字面字符，不是注释节点；`乙 -->` 是正文里落单的 `-->`。
    const doc = '甲 `<!--` 乙 -->丙\n'
    await openWithDoc(page, doc, 'm1-285-stray.md')

    const start = doc.indexOf('丙')
    expect(start).toBeGreaterThan(0)
    await selectRange(page, start, start + 1)
    await runCommentFromPanel(page)

    // 断 doc 字节：只把选中的「丙」包进注释；`<!--` 与 `乙 -->` 一字不动，
    // 尤其**后面的 `-->` 不许被当成配对标记吃掉**。
    const markdown = await getMarkdown(page)
    expect(markdown).toBe('甲 `<!--` 乙 --><!--丙-->\n')
    expect(markdown).toContain('乙 -->')
  })
})
