import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-37 e2e（QA，票 docs/tickets/m0-37-html-block-fenced-code-rendering.md，ADR-0008）：
 * 块级 HTML widget 内的围栏代码按 Typora 行为呈现——围栏标记不外露、内容以
 * `<pre><code>` 呈现、未闭合围栏吞到块尾、亮/暗主题 computed style 落到视觉层。
 *
 * **M0-27 移出断言的落回**（Lead 2026-11-13 裁定，票面验收第 2/11 条）：按新口径
 * 「**代码区之外无游离标签、代码区内 `</div>` 是文本**」断言。旧的成对断言
 * （innerText 不含 ``` 且不含 `</div>`）在忠实渲染下自相矛盾，不再使用：
 * 围栏内容里的 `</div>` 以代码文本露出是本票的**期望行为**。
 *
 * fixture 复用 m0-27 票面复现（FENCE_CLOSING 原文）。分工：m0-27-html-merge-code.spec.ts
 * 管块界（widget 计数、合并区间），本文件管渲染契约（code 元素、标记外露、样式）。
 * 冲突降级路径由 widgets 单测钉（票面验收 4 无 e2e 要求）；导出同构由 export 包
 * 既有测试盖（编辑期与导出期同一个 `renderHtmlBlock`，ADR-0003/0004 管线）。
 *
 * 块界语义注意（QA dump 实证）：围栏行必须与 `<div>` 隔一个空行——CommonMark type-6
 * 块内部不解析围栏，`~~~` 紧贴 `<div>` 会整个吞进 HTML 块、行 3 的 `</div>` 直接真闭合
 * （merge 无事可做），块界与 ``` 版不同构。围栏遮罩吃 Lezer FencedCode 节点（scan.ts:608），
 * 与渲染侧 scanFenceRanges 不同源（ADR-0008 有意不对称），语义都是 ``` 与 ~~~ 双认。
 */
const BLOCK_WIDGET = '.md-widget--block[data-md-kind="html"]'

/** M0-27 票面验收 5 原文：围栏里出现**闭合**标签 `</div>`。落回主场景。 */
const FENCE_CLOSING = [
  '<div>',
  '',
  '```',
  '</div>',
  '```',
  '',
  '围栏后的正文',
  '',
  '</div>',
  '',
  '光标停在这一行',
].join('\n')

/** 未闭合围栏：块内无空行（type-6 块到行 4 止），开围栏吞到块尾（ADR-0008 Decision 1）。 */
const FENCE_UNCLOSED = ['<div>', '```html', '<div class="warn">', '</div>', '', '光标停在这一行'].join('\n')

/** `~~~` 变体：票面验收 1 要求 ``` 与 ~~~ 都不外露。与主场景同构（`<div>` 后空行 + 行 9 收尾 `</div>`）。 */
const FENCE_TILDE = [
  '<div>',
  '',
  '~~~',
  '</div>',
  '~~~',
  '',
  '围栏后的正文',
  '',
  '</div>',
  '',
  '光标停在这一行',
].join('\n')

async function loadDoc(page: Page, doc: string, name: string): Promise<void> {
  await loadMarkdown(page, doc, name)
  const content = page.locator('.cm-content')
  await content.locator('.cm-line', { hasText: '光标停在这一行' }).click()
  await expect(content).toContainText('光标停在这一行')
}

/** 代码区之外的文本：克隆 widget、摘掉全部 pre 后取 textContent（不受隐藏影响）。 */
function textOutsideCode(page: Page): Promise<string | null> {
  return page.evaluate((sel) => {
    const widget = document.querySelector(sel)
    if (!widget) return null
    const clone = widget.cloneNode(true) as HTMLElement
    clone.querySelectorAll('pre').forEach((el) => el.remove())
    return clone.textContent ?? ''
  }, BLOCK_WIDGET)
}

test.describe('m0-37: HTML 块内围栏代码先渲染（围栏标记不外露、内容以 code 呈现）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
  })

  test('围栏标记不外露，`</div>` 以代码文本呈现在 code 元素里（M0-27 移出断言落回）', async ({ page }) => {
    await loadDoc(page, FENCE_CLOSING, 'm0-37-fence-closing.md')
    const content = page.locator('.cm-content')

    // 块界前提（m0-27 那边已证，这里只作前提非断言目标）：单 widget、含「围栏后的正文」。
    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    const widget = content.locator(BLOCK_WIDGET)
    await expect(widget).toContainText('围栏后的正文')

    // 围栏内容以 code 元素呈现：`</div>` 是文本（Lead 口径后半句）。
    const code = widget.locator('pre code')
    await expect(code).toHaveCount(1)
    await expect(code).toContainText('</div>')

    // 围栏标记不外露（新口径前半句：标记行不得出现在可见文本）。
    const widgetText = await widget.innerText()
    expect(widgetText).not.toContain('```')
    expect(widgetText).not.toContain('~~~')

    // 代码区之外无游离标签：摘掉 pre 后，剩余文本不得含 `</div>`（开/闭标签被净化消费）。
    const outside = await textOutsideCode(page)
    expect(outside).toContain('围栏后的正文')
    expect(outside).not.toContain('</div>')
  })

  test('未闭合围栏：开围栏到块尾整段按代码呈现，不外露半个标记', async ({ page }) => {
    await loadDoc(page, FENCE_UNCLOSED, 'm0-37-fence-unclosed.md')
    const content = page.locator('.cm-content')

    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    const widget = content.locator(BLOCK_WIDGET)

    // 整段按代码呈现：`class="warn"` 与行 4 的 `</div>` 都进同一个 code 元素。
    const code = widget.locator('pre code')
    await expect(code).toHaveCount(1)
    await expect(code).toContainText('class="warn"')
    await expect(code).toContainText('</div>')

    // 不外露半个标记：``` 与 ```html 都不许出现在可见文本。
    const widgetText = await widget.innerText()
    expect(widgetText).not.toContain('```')
    expect(widgetText).not.toContain('~~~')
  })

  test('~~~ 变体：波浪号围栏同样不外露，内容以 code 元素呈现', async ({ page }) => {
    await loadDoc(page, FENCE_TILDE, 'm0-37-fence-tilde.md')
    const content = page.locator('.cm-content')

    await expect(content.locator(BLOCK_WIDGET)).toHaveCount(1)
    const widget = content.locator(BLOCK_WIDGET)

    const code = widget.locator('pre code')
    await expect(code).toHaveCount(1)
    await expect(code).toContainText('</div>')

    const widgetText = await widget.innerText()
    expect(widgetText).not.toContain('~~~')
    expect(widgetText).not.toContain('```')

    const outside = await textOutsideCode(page)
    expect(outside).toContain('围栏后的正文')
    expect(outside).not.toContain('</div>')
  })

  test('视觉层：亮/暗主题下块内 pre 的 computed style 是等宽字体 + 代码底色', async ({ page }) => {
    await loadDoc(page, FENCE_CLOSING, 'm0-37-theme.md')
    const pre = page.locator(`${BLOCK_WIDGET} pre`).first()
    await expect(pre).toBeVisible()

    const readStyle = () =>
      page.evaluate((sel) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const cs = getComputedStyle(el)
        return { font: cs.fontFamily, bg: cs.backgroundColor }
      }, `${BLOCK_WIDGET} pre`)

    // light：--md-code-block-bg = #f1efeb（themes/light.css:48），等宽首选 Cascadia Code。
    // 期望值随 M1-0 色板切换同步（b6967f6/cded6c6，Chief 2026-11-14 裁定中性候选，旧值 #f6f8fa）；
    // 钉的语义不变：pre 消费 --md-code-block-bg token。全量 e2e 复跑暴露（QA 2026-11-14）。
    // 主题按钮在设置面板里（M0-8），先开面板再点。
    await page.getByTestId('open-settings').click()
    await page.getByTestId('theme-light').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
    const light = await readStyle()
    expect(light).not.toBeNull()
    expect(light!.font).toContain('Cascadia Code')
    expect(light!.bg).toBe('rgb(241, 239, 235)')

    // dark：--md-code-block-bg = #242320（themes/dark.css:48，同上色板切换，旧值 #161b22），等宽不变。
    await page.getByTestId('theme-dark').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const dark = await readStyle()
    expect(dark).not.toBeNull()
    expect(dark!.font).toContain('Cascadia Code')
    expect(dark!.bg).toBe('rgb(36, 35, 32)')
  })
})
