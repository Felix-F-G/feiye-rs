/**
 * R7-6 2.1.1：字体设置改为 `<select>`（预设 + 自定义…）＋ 选中文字后改正文字体只作用于选区。
 *
 * 背景（2.1.0 真机 E-2 不对）：
 * ① 选中文本设置字体 → 通篇生效而不是只对选中文字生效；
 * ② 设置一个字体后再次打开字体下拉列表，只能显示当前选项、无法选别的（WebView2 的 datalist 行为）。
 *
 * 本 spec 钉：
 * 1. 设置面板「正文字体 / 代码字体」是 `<select>`，选项 ≥ 6 且能切到别的预设（不再只显示当前项）；
 * 2. 无选区选正文字体 → 整篇 `--md-font-family` 生效 + 落盘；
 * 3. 选中正文文字后选正文字体 → 只给选区包 `<span style="font-family: '…'">`（正文 doc 里出现 span），
 *    全局 `--md-font-family` 与设置里的整篇字体不变；选「默认」清除选区字体 span；
 * 4. 自定义… → 出现输入框，输入后生效；
 * 5. 右键「格式 → 字体」子菜单出现（选区字体另一入口）。
 */
import { expect, test } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = '第一段普通文本，用来验证选区字体。\n\n第二段。\n'

test.describe('R7-6 2.1.1：字体下拉（select + 自定义）与选区字体', () => {
  test('无选区选正文字体 → 整篇生效并落盘；下拉选项可切换到别的字体', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'font.md')

    await page.getByTestId('open-settings').click()
    const body = page.getByTestId('font-family')
    await expect(body).toBeVisible()
    // 是 <select> 且选项多（不是只显示当前项）。
    expect(await body.evaluate((el) => el.tagName)).toBe('SELECT')
    const optionCount = await body.locator('option').count()
    expect(optionCount).toBeGreaterThan(5)
    expect(await body.locator('option').allTextContents()).toContain('自定义…')

    await body.selectOption('Microsoft YaHei')
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
      )
      .toBe('Microsoft YaHei')
    // 再切到另一个字体：下拉里能选别的（E-2 第二条）。
    await body.selectOption('SimSun')
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
      )
      .toBe('SimSun')
    const stored = await page.evaluate(() => {
      const raw = window.localStorage.getItem('hehymd:settings:v1')
      return raw ? (JSON.parse(raw) as { editor?: { fontFamily?: string } }) : null
    })
    expect(stored?.editor?.fontFamily).toBe('SimSun')

    // 代码字体也是 <select>，能切到 Consolas。
    const code = page.getByTestId('code-font-family')
    expect(await code.evaluate((el) => el.tagName)).toBe('SELECT')
    await code.selectOption('Consolas')
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.documentElement.style.getPropertyValue('--md-mono-font-family').trim(),
        ),
      )
      .toBe('Consolas')

    // 自定义… → 出现输入框，输入即生效。
    await body.selectOption('__custom__')
    const custom = page.getByTestId('font-family-custom')
    await expect(custom).toBeVisible()
    await custom.fill('思源宋体')
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
      )
      .toBe('思源宋体')

    // 关掉设置，重置回默认。
    await page.getByRole('button', { name: '关闭设置' }).click()
    await page.getByTestId('open-settings').click()
    await page.getByTestId('font-family').selectOption('')
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
      )
      .toBe('')
  })

  test('选中正文文字后选正文字体 → 只包选区 span；不改整篇设置；选默认清除', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'font-select.md')

    // 在编辑器里选中「第一段」三个字（键盘：Home + 右×3 + Shift+右×3 → CM6 state 选区 0..3）。
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+Home')
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowRight')
    await expect
      .poll(() => page.evaluate(() => window.__mdstudioTest?.getSelection?.() ?? null))
      .toEqual({ anchor: 0, head: 3 })

    const before = await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')
    expect(before).not.toContain('<span')

    await page.getByTestId('open-settings').click()
    await page.getByTestId('font-family').selectOption('Microsoft YaHei')
    // 选区被包成行内字体 span（只包选中的「第一段」）。
    await expect
      .poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? ''))
      .toContain(`<span style="font-family: 'Microsoft YaHei'">第一段</span>`)
    const after = await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')
    expect(after).toContain(`<span style="font-family: 'Microsoft YaHei'">第一段</span>普通文本`)
    // 整篇设置没被改。
    expect(
      await page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
    ).toBe('')
    // 光标移到第二段（让第一行不再活动）→ 行内 HTML 投影成 widget，渲染出带 font-family 的 span。
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await expect
      .poll(() =>
        page.evaluate(() => {
          const spans = Array.from(document.querySelectorAll('.cm-content span[style*="font-family"]'))
          return spans.length
        }),
      )
      .toBeGreaterThan(0)
    const family = await page.evaluate(() => {
      const el = document.querySelector('.cm-content span[style*="font-family"]')
      return el ? getComputedStyle(el).fontFamily : ''
    })
    expect(family).toContain('Microsoft YaHei')
    const stored = await page.evaluate(() => {
      const raw = window.localStorage.getItem('hehymd:settings:v1')
      return raw ? (JSON.parse(raw) as { editor?: { fontFamily?: string } }) : null
    })
    expect(stored?.editor?.fontFamily ?? '').toBe('')

    // 重新选中「第一段」→ 选「默认」→ 清除选区字体 span（留文字）。
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+Home')
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('Shift+ArrowRight')
    await page.getByTestId('font-family').selectOption('')
    await expect
      .poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? ''))
      .not.toContain('<span')
    expect(await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')).toContain('第一段普通文本')
  })

  test('表格格内选中文字（真路径：点格进编辑面 → 选中 → 设置里改正文字体）只改格内选中文字', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, '第一段普通文本。\n\n| 甲一 bar | 乙二 |\n| --- | --- |\n| 丙三 | 丁四 |\n', 'font-cell.md')

    // 真路径点格（同 m1-259/m1-283 口径）：点段落让表格脱离活动块（渲染态），再点表格第一格进编辑面。
    await page.locator('.cm-line', { hasText: '第一段' }).click()
    const cell = page.locator('.md-table__grid td, .md-table__grid th').filter({ hasText: '甲一' }).first()
    await expect(cell).toBeVisible()
    await cell.click()
    const editorArea = page.locator('textarea.md-table-cell-editor')
    await expect(editorArea).toBeVisible()
    await expect(editorArea).toHaveValue('甲一 bar')
    // 选格内前两个字「甲一」。
    await editorArea.evaluate((el) => {
      const area = el as HTMLTextAreaElement
      area.focus()
      area.setSelectionRange(0, 2)
    })
    const beforeDoc = await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')

    await page.getByTestId('open-settings').click()
    await page.getByTestId('font-family').selectOption('Microsoft YaHei')
    await expect
      .poll(() => editorArea.inputValue())
      .toBe(`<span style="font-family: 'Microsoft YaHei'">甲一</span> bar`)
    // 正文 doc 未变；整篇设置未变。
    expect(await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')).toBe(beforeDoc)
    expect(
      await page.evaluate(() => document.documentElement.style.getPropertyValue('--md-font-family').trim()),
    ).toBe('')
    await page.getByRole('button', { name: '关闭设置' }).click()
    // Enter 收尾 → 格文本写回 doc（带 span）；其余格不动。
    await editorArea.press('Enter')
    await expect
      .poll(() => page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? ''))
      .toContain(`<span style="font-family: 'Microsoft YaHei'">甲一</span> bar`)
    expect(await page.evaluate(() => window.__mdstudioTest?.getMarkdown() ?? '')).toContain('丙三')
  })

  test('右键「格式」子菜单里有「字体」（选区字体入口）', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'font-menu.md')

    // 右键菜单在浏览器腿不弹（contextmenu browser runtime 保留原生）；这里只验模型/子菜单
    // 由 context-menu.test.ts 钉。e2e 只确认设置面板里的字体入口存在（主路径在上面两条）。
    await page.getByTestId('open-settings').click()
    await expect(page.getByTestId('font-family')).toBeVisible()
  })
})
