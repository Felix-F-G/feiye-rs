/**
 * m1-284 正文 `block.body` 对缩进标题与容器内标题 e2e（六条腿）。
 *
 * 背景：`block.body` 原先只看「行首第 0 列有没有 `#`」，于是三种合法 ATX 标题全被漏掉
 * （1–3 空格缩进、列表项内、引用内），而代码围栏里的 `# 甲` 反被误删。m1-284 把判据从
 * 「按列正则」换成「语法树里有没有 `ATXHeading1-6`」——缩进空格与 `- `／`> ` 标记都在
 * 节点之外，天然不动；围栏内、`#tag`、七个井号树里没有该节点，故一字不碰。
 *
 * 钉面（票面验收判据逐条；语义矩阵在 `commands.test.ts` 的 m1-284 组，窗内钉端到端真路径）：
 * 1. 1 空格缩进：` ### 甲` → ` 甲`（缩进原样保留，只删 `### `）。走**命令栏面板**——
 *    1.9.0 真机验收就是点菜单，键路是同一命令的第二入口；
 * 2. 3 空格缩进：`   ### 甲` → `   甲`（不 trim、不回排）；
 * 3. 列表项内标题：`- ### 甲` → `- 甲`（列表标记与标记后空格不动）；
 * 4. 引用内标题：`> ### 甲` → `> 甲`（引用标记与标记后空格不动）；
 * 5. 非标题三形状仍空转：`#tag`／`- [ ] ### 甲`／裸 `###` → doc 一字不动，且键位链下落
 *    （按完 `Ctrl-0` 再打 `X`，字正常落进去——命令返 false 没把按键吞掉）；
 * 6. 代码围栏内的 `# 甲` 不动（这是本轮顺带修掉的旧误伤，不是新功能，腿要钉住）。
 *
 * 装置事实：
 *   - 第 1 条走真面板（`格式 ▾` → `[data-format-item="block.body"]`），第 2–6 条走真键
 *     `Control+0`：两条入口是同一条命令，面板路在 m1-277 已钉过「项在、键位芯片 Ctrl-0」，
 *     这里补的是「缩进标题点菜单也真生效」。
 *   - 键位按 Playwright 键名写 `Control+0`（m1-282 起正文键回到 Typora 原键，无 Shift）。
 *   - 第 5 条三种形状各自重载一次文档（`loadMarkdown` 替换当前标签内容），互不污染；
 *     「键位链下落」用 `keyboard.type('X')` 观察：`Ctrl-0` 若吞键，X 不会落。
 *   - 判据一律看 doc 字节（`getMarkdown`），不点坐标、不拿行类当主证据；行类只在
 *     第 1 条补一句「删完不再挂 `cm-md-h3`」。
 */
import { expect, test, type Page } from '@playwright/test'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const BODY_KEY = 'Control+0'

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')
const editor = (page: Page) => page.locator('.cm-content')

async function openWithDoc(page: Page, doc: string, name: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, doc, name)
}

/** 光标落 doc 第 `offset` 个字符之前（键序，不点坐标）。 */
async function putCaret(page: Page, offset: number): Promise<void> {
  await editor(page).click()
  await page.keyboard.press('Control+Home')
  for (let i = 0; i < offset; i += 1) await page.keyboard.press('ArrowRight')
}

test.describe('m1-284 正文对缩进标题与容器内标题', () => {
  test('① 1 空格缩进：点「正文」→ ` ### 甲` 变 ` 甲`，行上不再挂 cm-md-h3', async ({ page }) => {
    await openWithDoc(page, ' ### 甲\n尾行\n', 'm1-284-indent1.md')

    await putCaret(page, 3)
    await trigger(page).click()
    await expect(panel(page)).toBeVisible()
    await panel(page).locator('[data-format-item="block.body"]').click()

    // 缩进那一个空格保留，只删 `### `（含井号后的空格）。
    expect(await getMarkdown(page)).toBe(' 甲\n尾行\n')
    await expect(editor(page).locator('.cm-md-h3')).toHaveCount(0)
  })

  test('② 3 空格缩进：`   ### 甲` → `   甲`（不 trim、不回排）', async ({ page }) => {
    await openWithDoc(page, '   ### 甲\n尾行\n', 'm1-284-indent3.md')

    await putCaret(page, 5)
    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe('   甲\n尾行\n')
  })

  test('③ 列表项内标题：`- ### 甲` → `- 甲`（列表标记不动）', async ({ page }) => {
    await openWithDoc(page, '- ### 甲\n尾行\n', 'm1-284-list.md')

    await putCaret(page, 4)
    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe('- 甲\n尾行\n')
  })

  test('④ 引用内标题：`> ### 甲` → `> 甲`（引用标记不动）', async ({ page }) => {
    await openWithDoc(page, '> ### 甲\n尾行\n', 'm1-284-quote.md')

    await putCaret(page, 4)
    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe('> 甲\n尾行\n')
  })

  test('⑤ 非标题三形状空转：doc 不动，键位链下落（再打 X 正常落字）', async ({ page }) => {
    await openWithDoc(page, '#tag 不是标题\n尾行\n', 'm1-284-probe.md')
    await putCaret(page, 0)
    await page.keyboard.press(BODY_KEY)
    // `#tag` 无空格不是 ATX 前缀：命令返 false，文档一字不动。
    expect(await getMarkdown(page)).toBe('#tag 不是标题\n尾行\n')
    // 键位链下落：命令没吞键，普通字符照常插入。
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('X#tag 不是标题\n尾行\n')

    await loadMarkdown(page, '- [ ] ### 甲\n尾行\n', 'm1-284-task.md')
    await putCaret(page, 0)
    await page.keyboard.press(BODY_KEY)
    // 任务列表项里 `###` 不在行首、树里没有 ATXHeading：仍空转。
    expect(await getMarkdown(page)).toBe('- [ ] ### 甲\n尾行\n')
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('X- [ ] ### 甲\n尾行\n')

    await loadMarkdown(page, '###\n尾行\n', 'm1-284-bare.md')
    await putCaret(page, 0)
    await page.keyboard.press(BODY_KEY)
    // 裸 `###` 无尾随空白：删完只剩空行，不是本命令语义，跳过。
    expect(await getMarkdown(page)).toBe('###\n尾行\n')
    await page.keyboard.type('X')
    expect(await getMarkdown(page)).toBe('X###\n尾行\n')
  })

  test('⑥ 代码围栏内的 `# 甲` 不动（旧正则只看第 0 列会误删）', async ({ page }) => {
    const doc = '```\n# 甲\n```\n'
    await openWithDoc(page, doc, 'm1-284-fence.md')

    // 光标落围栏内容行（offset 4 = 第二行行首），按正文键。
    await putCaret(page, 4)
    await page.keyboard.press(BODY_KEY)

    expect(await getMarkdown(page)).toBe(doc)
    await expect(editor(page).locator('[class*="cm-md-h"]')).toHaveCount(0)
  })
})
