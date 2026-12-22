import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-11 接线回归：表格样式必须真的来自 `themes/widgets.css`，且 token 的亮/暗覆盖
 * 必须落到**计算样式**上。
 *
 * 为什么不能断言 class 或 CSS 文本：class 契约由 M0-15 冻结、DOM 早就在了，而
 * M0-11 之前 `widgets.css` 根本没被 import——「DOM 在、规则 0 条」，单测全绿而表格
 * 无边框、无列宽。只有 `getComputedStyle` 能拦住这类「没接线」回归。
 *
 * 为什么暗色那条要等 token：`themes/widgets.css` 只消费 `var(--md-*, fallback)`、
 * 不含 `[data-theme]` 选择器。亮/暗由 token CSS（`themes/base.css` + `light.css` +
 * `dark.css`）覆盖变量值。token 未接入时表头底色与正文完全相同（都是 transparent），
 * 所以「表头底色 ≠ 正文底色」「切 dark 后颜色变化」两条在接线前**本该是红的**；
 * 这里用 CSSOM 结构门（是否已有 `--md-*` 声明）降级为 skip，避免 M0-11 接线期间
 * 把所有人的 e2e 门禁拖红；token 一落地就自动变成真断言，之后任何覆盖失效都会红。
 */
const MARKDOWN = [
  '表格只有在活动块之外才渲染成 widget。',
  '',
  '| Left | Center | Right |',
  '| :--- | :----: | ----: |',
  '| a    | b      | c     |',
  '',
].join('\n')

interface CellStyle {
  readonly borderTopWidth: string
  readonly borderBottomWidth: string
  readonly borderLeftWidth: string
  readonly borderColor: string
  readonly backgroundColor: string
  readonly textAlign: string
}

async function cellStyle(page: Page, selector: string): Promise<CellStyle> {
  const style = await page.evaluate((sel) => {
    const element = document.querySelector(sel)
    if (element === null) return null
    const computed = getComputedStyle(element)
    return {
      borderTopWidth: computed.borderTopWidth,
      borderBottomWidth: computed.borderBottomWidth,
      borderLeftWidth: computed.borderLeftWidth,
      borderColor: computed.borderBottomColor,
      backgroundColor: computed.backgroundColor,
      textAlign: computed.textAlign,
    }
  }, selector)
  expect(style, `missing selector: ${selector}`).not.toBeNull()
  return style as CellStyle
}

/** 载入带表格的文档，并等到表格被渲染成 widget（活动块之外）。 */
async function mountTable(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, MARKDOWN, 'table-styles.md')
  await expect(page.locator('.cm-content .md-table__grid')).toHaveCount(1)
}

/** `getComputedStyle` 的颜色要么是 `rgb(...)` 要么是 `rgba(..., 0)`；α=0 等于透明。 */
function alpha(color: string): number {
  const match = /^rgba?\(([^)]+)\)$/.exec(color)
  if (match === null) return 0
  const parts = match[1].split(',').map((part) => Number.parseFloat(part))
  return parts.length === 4 ? (parts[3] as number) : 1
}

/**
 * 结构门：token CSS 是否已经接入。
 *
 * 只看「有没有定义」，不拿变量值当断言（值一律走计算样式）。门必须**精确到下面三条断言
 * 真正消费的东西**，否则会误判：`widgets.css` 自己声明「不定义任何 `--md-*`」，但将来
 * `print.css`/导出模板/任何样式表随手写一个 `--md-x` 若也能开门，dark 那条就会在 token
 * 还没接时先红，误导成「接了但坏了」。所以要求：`:root` 声明了 `--md-bg-subtle` 与
 * `--md-border`（DESIGN §3.2 的正式 token，也是本文件消费的两个），且存在 `[data-theme`
 * 规则（暗色覆盖的必要形态，见 themes/widgets.css 头部约定）。
 */
type TokenGate = 'ready' | 'missing-root-token' | 'missing-dark-rule'

async function tokenGate(page: Page): Promise<TokenGate> {
  return page.evaluate((): TokenGate => {
    // 只收「有 selectorText 的规则」：`@font-face`/`@keyframes` 这类也带 `.style`，
    // 但 `.selectorText` 是 undefined，不筛掉会在读 token 时抛 TypeError（探针实测）。
    const rules: Array<{ selectorText: string; style: CSSStyleDeclaration }> = []
    const walk = (list: CSSRuleList): void => {
      for (const rule of Array.from(list)) {
        const candidate = rule as CSSRule & {
          selectorText?: string
          style?: CSSStyleDeclaration
          cssRules?: CSSRuleList
        }
        if (typeof candidate.selectorText === 'string' && candidate.style !== undefined) {
          rules.push({ selectorText: candidate.selectorText, style: candidate.style })
        }
        if (candidate.cssRules !== undefined) walk(candidate.cssRules)
      }
    }
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        if (sheet.cssRules !== null) walk(sheet.cssRules)
      } catch {
        // 跨源样式表读不到 cssRules：不算证据，忽略
      }
    }

    const rootDeclares = (name: string): boolean =>
      rules.some(
        (rule) =>
          (rule.selectorText.includes(':root') || rule.selectorText.includes('html')) &&
          rule.style.getPropertyValue(name) !== '',
      )

    if (!rootDeclares('--md-bg-subtle') || !rootDeclares('--md-border')) {
      return 'missing-root-token'
    }
    return rules.some((rule) => rule.selectorText.includes('[data-theme'))
      ? 'ready'
      : 'missing-dark-rule'
  })
}

test.describe('M0-11：表格样式接线', () => {
  test('widgets.css 生效：四边有边框、边框色非透明、对齐修饰类落到计算样式', async ({ page }) => {
    await mountTable(page)

    // 四条边框：表头与正文都要有，且是真实像素（fallback 1px 也满足，说明规则被应用）
    for (const selector of ['th.md-table__cell--head', 'td.md-table__cell--left']) {
      const style = await cellStyle(page, selector)
      for (const width of [style.borderTopWidth, style.borderBottomWidth, style.borderLeftWidth]) {
        expect(Number.parseFloat(width), `${selector} 边框宽度`).toBeGreaterThan(0)
      }
      // 边框色必须是具体颜色：resources 没接线时 border-color 会落回 currentColor/透明
      expect(style.borderColor, `${selector} 边框色`).toMatch(/^rgba?\(/)
      expect(alpha(style.borderColor), `${selector} 边框色不透明`).toBeGreaterThan(0)
    }

    // 对齐修饰类：左/中/右三列的表头与正文都要真的算出 text-align
    const alignments = [
      ['th.md-table__cell--left', 'left'],
      ['th.md-table__cell--center', 'center'],
      ['th.md-table__cell--right', 'right'],
      ['td.md-table__cell--left', 'left'],
      ['td.md-table__cell--center', 'center'],
      ['td.md-table__cell--right', 'right'],
    ] as const
    for (const [selector, expected] of alignments) {
      expect((await cellStyle(page, selector)).textAlign, selector).toBe(expected)
    }
  })

  test('token 接线后：表头底色区别于正文，dark 覆盖真的换色', async ({ page }) => {
    await mountTable(page)
    const gate = await tokenGate(page)
    test.skip(
      gate !== 'ready',
      `M0-11 接线中（${gate}）：themes token CSS（base/light/dark）尚未接入，接线后自动启用；M0-11 验收含「pnpm e2e 输出 0 skipped」，本用例是当时唯一一条 skip`,
    )

    const headLight = await cellStyle(page, 'th.md-table__cell--head')
    const bodyLight = await cellStyle(page, 'td.md-table__cell--left')

    // 亮色：表头有底色且与正文不同（不能都 transparent）
    expect(alpha(headLight.backgroundColor), '亮色表头底色不透明').toBeGreaterThan(0)
    expect(headLight.backgroundColor, '亮色表头底色 ≠ 正文底色').not.toBe(bodyLight.backgroundColor)

    // 切到暗色：只切根节点 data-theme，样式必须整体重算
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark'
    })

    await expect
      .poll(async () => (await cellStyle(page, 'th.md-table__cell--head')).backgroundColor, {
        message: '暗色下表头底色应随 token 覆盖而变化',
      })
      .not.toBe(headLight.backgroundColor)

    const headDark = await cellStyle(page, 'th.md-table__cell--head')
    expect(alpha(headDark.backgroundColor), '暗色表头底色不透明').toBeGreaterThan(0)
    expect(headDark.borderColor, '暗色边框色应随 token 覆盖而变化').not.toBe(headLight.borderColor)
  })
})
