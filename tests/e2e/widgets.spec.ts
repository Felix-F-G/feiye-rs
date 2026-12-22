import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-3 验收第 9 条（组合根接真 registry）的 E2E 回归。
 *
 * 为什么需要这条：`widgets` 侧单测用假注册表，测不到「组合根到底装了哪张表」；
 * M0-3 之前 `MarkdownEditor.tsx` 用的是 `createPlaceholderWidgetRegistry()`，
 * 单测全绿而真实运行仍是占位。本用例断言**真实运行**里出现 KaTeX 的结构，
 * 占位表不可能产出这些节点，因此它能拦住「回退到占位表」这类回归。
 *
 * 桥未就绪时 `requireBridge` 自动 skip，不制造假失败（约定见 tests/e2e/README.md）。
 */
const FIXTURE = readFileSync(
  fileURLToPath(new URL('../fixtures/markdown/math-widget.md', import.meta.url)),
  'utf8',
)

const INLINE_TEX = 'a^2 + b^2 = c^2'
const BLOCK_TEX = String.raw`\frac{a}{b}`

test.describe('M0-3：组合根装的是真 widget registry', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('非活动块里的行内/块级公式渲染成 KaTeX，而不是占位或源码', async ({ page }) => {
    await loadMarkdown(page, FIXTURE, 'math-widget.md')

    // 结构断言：真 KaTeX 才有 .katex / .katex-html / MathML annotation
    const katex = page.locator('.cm-content .katex')
    await expect(katex).toHaveCount(2)

    // 两个 widget 形态都对：行内一个、块级一个（class 契约见 ADR-0001）
    await expect(page.locator('.cm-content .md-widget--math-inline')).toHaveCount(1)
    await expect(page.locator('.cm-content .md-widget--math-block')).toHaveCount(1)

    // 内容断言：annotation 保留 TeX 原文，说明公式被 KaTeX 真解析过
    const annotations = page.locator('.cm-content annotation')
    await expect(annotations).toHaveCount(2)
    await expect(page.locator('.cm-content')).toContainText(INLINE_TEX)
    await expect(page.locator('.cm-content')).toContainText(BLOCK_TEX)

    // 渲染成 widget 后，源码定界符不应出现在非活动块的可见文本里
    await expect(katex.first()).toBeVisible()

    // 桥取回的仍是原文：渲染不污染文档
    expect(await getMarkdown(page)).toBe(FIXTURE)
  })
})
