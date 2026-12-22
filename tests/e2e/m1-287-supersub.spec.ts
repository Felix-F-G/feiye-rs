/**
 * m1-287 上标／下标用户面 e2e（七条腿：S1／S2／S3 ×2／S5 守卫／转义／导出）。
 *
 * 背景：m1-287 的语法与 AST 在 1.8.0 就随包发出（`518d5ad2`），**用户面**（两条命令、
 * 命令栏两项、渲染、导出）直到 1.9.0 才落地；票面「e2e 腿数要求 ≥5」此前一条没落。
 * 本 spec 补的就是这段：命令面 → 编辑期渲染（上标／下标）→ 删除线正对照 → S3 守卫
 * → 转义 → 导出 HTML 四容器同源。
 *
 * 钉面（票面 S1／S2／S3／S4 的浏览器腿；语义矩阵在 editor-core 单测，窗内只钉端到端真路径）：
 * 1. 命令面：命令栏「格式」面板有「上标」「下标」两项、标签逐字、**不渲染键位芯片**
 *    （两条命令 `key` 为 `undefined` 是 Typora 同款零键位——不是漏做；`key` 的裸值由
 *    `format-supersub.test.ts:52-53` 钉，窗内钉的是它的可见后果：芯片节点缺席）；
 * 2. S1 编辑期：`a^b^c` → 行内出 `.cm-md-sup`（盖 `^b^` 整段），两枚 `^` 零宽隐藏，
 *    上屏文字是 `abc`；computed style 断「字号缩到 0.75 档 ＋ 基线向上移」；
 * 3. S2 编辑期：`x ~y~ z` → `.cm-md-sub` 盖 `~y~`、`~` 隐藏、上屏 `x y z`；字号 0.75 档
 *    ＋ 基线向下移；上标类零命中（两个类名不串味）；
 * 4. S3 正对照：`~~a~~b~~c~~` → 两处 `.cm-md-strike`、`.cm-md-sub` 零命中（波浪号按 run
 *    归属走删除线，不抢下标）；
 * 5. S3 守卫：`~~a~~` 里选中 `a` 点「下标」→ **doc 一字不动**、删除线保留（已知限制
 *    「删除线内不支持下标」：脱壳会变 `~a~`、叠加会成 `~~~a~~~` 被解析成代码围栏，
 *    故 `wrapMarkup` 的 run 守卫直接返 false——返值是单测口径，窗内钉可见后果）；
 * 6. 转义：`x\~y\~` → 零 `.cm-md-sub`，上屏 `x~y~`（反斜杠被 Escape 吞掉、两枚波浪号
 *    作为字面字符可见）——下标不许抢转义序列；
 * 7. S4 导出：同一份文档走真实导出入口（`[data-testid="export-html"]` → download 读字节），
 *    产物里段落／标题／列表项／表格格四处都是 `<sup class="md-sup">`／`<sub class="md-sub">`，
 *    `<body>` 内 `^`／`~` 零残留（只查 body 段：`<head>` 的 `<style>` 里可能有 CSS
 *    兄弟选择器 `~`，那是样式表不是正文）。
 *
 * 装置事实：
 *   - 混合实时预览：当前行显示源码、其余行渲染。所以渲染类断言一律先把光标移走
 *     （`Control+End` 落末行），同 `m1-275-format-highlight.spec.ts` 的移法。
 *   - 选区一律真实键序落定（`Control+Home` → `ArrowRight`×N → `Shift+ArrowRight`×N），
 *     不点坐标（m1-90 教训）。
 *   - 菜单点击不丢选区：面板在 React 侧拿 state 层选区执行命令（与 m1-275／m1-289 同一
 *     路径），`getSelection` 桥在面板持焦时仍可读。
 *   - 字号／位移只断「token 真生效」：computed `font-size` 与行字号之比 0.75、`vertical-align`
 *     符号对。**不写「与 Typora 逐像素一致」**——本容器无 Typora，值是 Designer 定的
 *     `--md-sup-size`／`--md-sup-offset`（`themes/src/tokens.ts:206-209`）。
 *   - 导出腿不另起渲染：按钮 → download → `download.path()` 读字节，与 `m0-acceptance`
 *     场景 7／`m1-286` U5 同一条链路；`suggestedFilename()` 在本容器恒为 `"download"`，不拿它断言。
 */
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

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

/** 命令栏面板点某项（上标／下标零键位，面板是唯一入口）。 */
async function runFromPanel(page: Page, name: string): Promise<void> {
  await trigger(page).click()
  await expect(panel(page)).toBeVisible()
  await panel(page).locator(`[data-format-item="${name}"]`).click()
}

/**
 * 位移类的实测读数：元素字号、所在行字号、`vertical-align` 原值。
 * `vertical-align` 的 computed 值按规格「as specified」给长度，Chromium 可能回 `0.5em`
 * 也可能回解析后的 px——两种都折算成 px 再判符号，别把实现细节写成判据。
 */
async function supSubMetrics(
  page: Page,
  className: string,
): Promise<{ fontSize: number; lineFontSize: number; offsetPx: number; raw: string }> {
  const handle = editor(page).locator(className).first()
  await expect(handle).toHaveCount(1)
  return handle.evaluate((el: Element) => {
    const style = getComputedStyle(el)
    const line = el.closest('.cm-line')
    const lineFontSize = line ? parseFloat(getComputedStyle(line).fontSize) : NaN
    const fontSize = parseFloat(style.fontSize)
    const raw = style.verticalAlign
    const value = parseFloat(raw)
    const offsetPx = raw.trim().endsWith('em')
      ? value * fontSize
      : raw.trim().endsWith('px')
        ? value
        : NaN
    return { fontSize, lineFontSize, offsetPx, raw }
  })
}

/**
 * 走真实导出入口拿 HTML 字节（按钮 → download → 读产物）。
 * 与 `m0-acceptance` 场景 7／`m1-286` U5 同一条链路，不另起一套渲染。
 */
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

test.describe('m1-287 上标／下标 format.superscript／format.subscript', () => {
  test('① 命令面：格式面板有「上标」「下标」，零键位（不渲染键位芯片）', async ({ page }) => {
    await openWithDoc(page, '示例\n', 'm1-287-panel.md')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    for (const [name, label] of [
      ['format.superscript', '上标'],
      ['format.subscript', '下标'],
    ] as const) {
      const item = panel(page).locator(`[data-format-item="${name}"]`)
      await expect(item).toHaveCount(1)
      await expect(item.locator('.app__format-label')).toHaveText(label)
      // 零键位是判据：命令表 `key` 为空，面板就不渲染芯片节点（不是渲染了空芯片）。
      await expect(item.locator('[data-format-key]')).toHaveCount(0)
    }

    // 位置：按 Typora 的格式组序落在「高亮」与「清除格式」之间（command-groups.ts:45-48）。
    const names = await panel(page)
      .locator('[data-format-item]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.formatItem ?? ''))
    expect(names.indexOf('format.superscript')).toBeGreaterThan(names.indexOf('format.highlight'))
    expect(names.indexOf('format.superscript')).toBeLessThan(names.indexOf('format.clear'))
    expect(names.indexOf('format.subscript')).toBe(names.indexOf('format.superscript') + 1)
  })

  test('② S1 编辑期：`a^b^c` 出 cm-md-sup、两枚 ^ 隐藏、字号 0.75 档且上移', async ({ page }) => {
    await openWithDoc(page, 'a^b^c\n尾行\n', 'm1-287-sup.md')

    // 当前行显示源码、其余行渲染：光标落末行，第一行才走渲染态。
    await editor(page).click()
    await page.keyboard.press('Control+End')

    const line = editor(page).locator('.cm-line').first()
    await expect(line).toHaveText('abc')
    const sup = editor(page).locator('.cm-md-sup')
    await expect(sup).toHaveCount(1)
    await expect(sup).toHaveText('b')

    const metrics = await supSubMetrics(page, '.cm-md-sup')
    // 字号：token `--md-sup-size: 0.75em` 真生效（相对所在行字号）。
    expect(metrics.fontSize / metrics.lineFontSize).toBeCloseTo(0.75, 2)
    // 位移：`--md-sup-offset: 0.5em` → 正值（往上抬）。符号是判据，绝对值归 Designer。
    expect(Number.isNaN(metrics.offsetPx)).toBe(false)
    expect(metrics.offsetPx).toBeGreaterThan(0)
  })

  test('③ S2 编辑期：`x ~y~ z` 出 cm-md-sub、两枚 ~ 隐藏、字号 0.75 档且下移', async ({
    page,
  }) => {
    await openWithDoc(page, 'x ~y~ z\n尾行\n', 'm1-287-sub.md')

    await editor(page).click()
    await page.keyboard.press('Control+End')

    const line = editor(page).locator('.cm-line').first()
    await expect(line).toHaveText('x y z')
    const sub = editor(page).locator('.cm-md-sub')
    await expect(sub).toHaveCount(1)
    await expect(sub).toHaveText('y')
    // 两个类名各管各的，不许串味。
    await expect(editor(page).locator('.cm-md-sup')).toHaveCount(0)

    const metrics = await supSubMetrics(page, '.cm-md-sub')
    expect(metrics.fontSize / metrics.lineFontSize).toBeCloseTo(0.75, 2)
    expect(Number.isNaN(metrics.offsetPx)).toBe(false)
    // `--md-sub-offset: -0.2em` → 负值（往下压）。
    expect(metrics.offsetPx).toBeLessThan(0)
  })

  test('④ S3 正对照：`~~a~~b~~c~~` 两处删除线、零下标', async ({ page }) => {
    await openWithDoc(page, '~~a~~b~~c~~\n尾行\n', 'm1-287-strike.md')

    await editor(page).click()
    await page.keyboard.press('Control+End')

    const line = editor(page).locator('.cm-line').first()
    await expect(line).toHaveText('abc')
    await expect(editor(page).locator('.cm-md-strike')).toHaveCount(2)
    await expect(editor(page).locator('.cm-md-sub')).toHaveCount(0)
  })

  test('⑤ S3 守卫：`~~a~~` 里选 a 点「下标」→ doc 一字不动、删除线保留', async ({ page }) => {
    const doc = '~~a~~\n尾行\n'
    await openWithDoc(page, doc, 'm1-287-guard.md')

    // 选中删除线里的 `a`（offset 2..3），点面板「下标」。
    await selectRange(page, 2, 3)
    await runFromPanel(page, 'format.subscript')

    // `wrapMarkup` 的 run 守卫返 false：文档一个字节都不动（返值是单测口径，
    // 这里钉可见后果——没叠成 `~~~a~~~`、也没脱成 `~a~`）。
    expect(await getMarkdown(page)).toBe(doc)

    // 删除线本体还在：`~~a~~` 仍是 `.cm-md-strike`，且没有多出下标记。
    await page.keyboard.press('Control+End')
    await expect(editor(page).locator('.cm-md-strike')).toHaveCount(1)
    await expect(editor(page).locator('.cm-md-sub')).toHaveCount(0)
    await expect(editor(page).locator('.cm-line').first()).toHaveText('a')
  })

  test('⑥ 转义：`x\\~y\\~` 零下标 mark、上屏是字面 `x~y~`', async ({ page }) => {
    await openWithDoc(page, 'x\\~y\\~ z\n尾行\n', 'm1-287-escape.md')

    await editor(page).click()
    await page.keyboard.press('Control+End')

    // 反斜杠被 Escape 吞掉、两枚波浪号作为字面字符可见，且不成下标节点。
    await expect(editor(page).locator('.cm-line').first()).toHaveText('x~y~ z')
    await expect(editor(page).locator('.cm-md-sub')).toHaveCount(0)
    await expect(editor(page).locator('.cm-md-sup')).toHaveCount(0)
  })

  test('⑦ S4 导出 HTML：四容器都是原生 sup/sub，body 内 ^／~ 零残留', async ({ page }) => {
    const doc = [
      '段 a^2^ 尾',
      '',
      '## 标题 x^2^',
      '',
      '- 项 H~2~O',
      '',
      '| 列 | 值 |',
      '| --- | --- |',
      '| a^2^ | H~2~O |',
      '',
    ].join('\n')
    await openWithDoc(page, doc, 'm1-287-export.md')

    const html = await exportHtml(page)

    // 四容器同源：段落／标题／列表项／表格格各断一处，不靠「全文含一次」蒙混。
    expect(html).toMatch(/<p[^>]*>段 a<sup class="md-sup">2<\/sup> 尾<\/p>/)
    expect(html).toMatch(/<h2[^>]*>标题 x<sup class="md-sup">2<\/sup><\/h2>/)
    expect(html).toMatch(/<li[^>]*>项 H<sub class="md-sub">2<\/sub>O<\/li>/)
    expect(html).toMatch(/<td[^>]*>a<sup class="md-sup">2<\/sup><\/td>/)
    expect(html).toMatch(/<td[^>]*>H<sub class="md-sub">2<\/sub>O<\/td>/)

    // 正文零残留：定界符在导出期必须吃掉（编辑期隐藏、导出期也不能漏字面 ^／~）。
    const body = bodyOf(html)
    expect(body).not.toContain('^')
    expect(body).not.toContain('~')
    // 不是转义文本冒充元素。
    expect(body).not.toContain('&lt;sup')
    expect(body).not.toContain('&lt;sub')
    // 零脚本口径不因这笔改动松动。
    expect(html).not.toMatch(/<script\b/i)
  })
})
