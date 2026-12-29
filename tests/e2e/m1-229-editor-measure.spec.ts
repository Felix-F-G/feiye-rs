import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-229 正文 measure（`--editor-measure` ＋ 水平居中）的 e2e 面 = C7。倍数按皮取值：
 * 默认皮 outlook 42.5em（设置风 41.25em，见 `themes/src/tokens.ts` 的 `STYLE_TOKENS`）。
 * 判据字面在 `docs/parity/m1-229-editor-measure-criteria.md`（唯一真相源），这里只落实读数。
 *
 * 断的是**相对量**：期望值一律由当场读到的 `.cm-content` computed font-size 乘 token 倍数算出，
 * 不写像素常量。理由有实证（2026-11-28 headless 探针）：
 * - 正文 `.cm-content` 的 font-size 来自 `var(--md-font-size)`（`packages/editor-core/src/theme.ts`），
 *   设置面板的「正文字号」只写 `.app` 的 `--editor-font-size`、只被 `.cm-editor` 消费，
 *   所以拿设置值或 `.cm-editor` 字号算期望会得出 20×42.5=850 而实收 680 —— 假红；
 * - 反过来，若只按默认字号断一档，倍数写死、`var()` 写死、token 写死三种错法读数完全一样，
 *   等于没断（假绿）。所以 7.1 必须造出真实字号差异（覆写 `--md-font-size`），7.2 必须让 token 变一次。
 */

const CONTENT = '.cm-content'
const SCROLLER = '.cm-scroller'

interface Box {
  fontSize: number
  maxWidth: number
  /** `--editor-measure` 的 computed 值（token 原样，如 `42.5em`）。 */
  measureToken: string
  contentWidth: number
  scrollWidth: number
  clientWidth: number
  marginLeft: number
  marginRight: number
}

/** 一次取全：正文计算字号、计算 max-width、居中的左右余量、以及窄窗要看的滚动量。 */
function box(page: Page): Promise<Box> {
  return page.evaluate(
    ([contentSel, scrollerSel]) => {
      const content = document.querySelector(contentSel) as HTMLElement | null
      const scroller = document.querySelector(scrollerSel) as HTMLElement | null
      if (content === null || scroller === null) throw new Error('编辑器未挂载（缺 .cm-content/.cm-scroller）')
      const style = getComputedStyle(content)
      const contentRect = content.getBoundingClientRect()
      const scrollerRect = scroller.getBoundingClientRect()
      return {
        fontSize: Number.parseFloat(style.fontSize),
        maxWidth: Number.parseFloat(style.maxWidth),
        measureToken: style.getPropertyValue('--editor-measure').trim(),
        contentWidth: contentRect.width,
        scrollWidth: scroller.scrollWidth,
        clientWidth: scroller.clientWidth,
        // 2.0.7：`.cm-scroller` 钉 `scrollbar-gutter: stable`（录入跳动修）——右侧槽位是
        // 滚动条 chrome，不属于正文可用区；左右余量按 client 区量（排除槽位/滚动条），
        // 否则右余量含 15px 槽位 → 对称判据假红（run 62 实测 15px）。
        marginLeft: contentRect.left - (scrollerRect.left + scroller.clientLeft),
        marginRight:
          scrollerRect.left + scroller.clientLeft + scroller.clientWidth - contentRect.right,
      }
    },
    [CONTENT, SCROLLER] as const,
  )
}

/** 覆写主题 token（`:root` 内联变量，压过 light/dark 两套 CSS 的值）。 */
function setToken(page: Page, name: string, value: string): Promise<void> {
  return page.evaluate(
    ([property, next]) => {
      document.documentElement.style.setProperty(property as string, next as string)
    },
    [name, value] as const,
  )
}

function clearToken(page: Page, name: string): Promise<void> {
  return page.evaluate((property) => {
    document.documentElement.style.removeProperty(property)
  }, name)
}

/** 等到覆写真的生效再读值，别拿「设置前一帧」的读数下结论。 */
async function expectFontSize(page: Page, expected: number): Promise<void> {
  await expect.poll(async () => (await box(page)).fontSize).toBeCloseTo(expected, 1)
}

/** 等 max-width 解析值落到期望（容差 0.5px，按判据）。 */
async function expectMaxWidth(page: Page, expected: number): Promise<void> {
  await expect
    .poll(async () => Math.abs((await box(page)).maxWidth - expected), { timeout: 5_000 })
    .toBeLessThanOrEqual(0.5)
}

test.describe('M1-229 正文 measure（C7）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, '# 标题\n\n正文一行用来量行盒与 measure 的宽度。\n', 'm1-229-measure.md')
  })

  test('7.1 measure ＝ 42.5em × 正文计算字号（三档字号各一次，覆写 --md-font-size 造真实差异）', async ({
    page,
  }) => {
    // 三档：默认 16px 只是其中一档，另两档必须由 token 覆写造出——否则三档读数一样，
    // 「倍数写死」与「读 token」分不开。目标字号是本用例的输入，期望 max-width 一律由读数算。
    for (const size of [16, 20, 24]) {
      await setToken(page, '--md-font-size', `${size}px`)
      await expectFontSize(page, size)

      const read = await box(page)
      // 防空转：覆写若没落到 `.cm-content`，这一档读到的仍是上一档字号，后面的等式会假绿。
      expect(read.fontSize, `覆写 --md-font-size: ${size}px 后正文计算字号没变`).toBeCloseTo(size, 1)
      await expectMaxWidth(page, read.fontSize * Number.parseFloat(read.measureToken))
    }

    // 收尾还原，避免把内联变量留给同 worker 的后续用例。
    await clearToken(page, '--md-font-size')
  })

  test('7.2 敏感度：覆写 --editor-measure: 30em 跟着变，撤销后复原 42.5em × 字号', async ({ page }) => {
    const before = await box(page)
    await expectMaxWidth(page, before.fontSize * Number.parseFloat(before.measureToken))

    await setToken(page, '--editor-measure', '30em')
    const shrunk = await box(page)
    await expectMaxWidth(page, shrunk.fontSize * 30)

    await clearToken(page, '--editor-measure')
    const restored = await box(page)
    await expectMaxWidth(page, restored.fontSize * Number.parseFloat(restored.measureToken))
  })

  test('7.3 居中：1440 与 1920 两档窗宽下正文等宽，左右余量对称', async ({ page }) => {
    const NARROW_VIEW = 1440
    const WIDE_VIEW = 1920
    await page.setViewportSize({ width: NARROW_VIEW, height: 900 })
    const narrow = await box(page)

    await page.setViewportSize({ width: WIDE_VIEW, height: 900 })
    // 窗宽变大后正文宽度必须不变（measure 只吃字号），否则是「跟着窗口伸缩」而不是 measure。
    await expect
      .poll(async () => Math.abs((await box(page)).contentWidth - narrow.contentWidth))
      .toBeLessThanOrEqual(0.5)

    const wide = await box(page)
    expect(Math.abs(wide.contentWidth - narrow.contentWidth)).toBeLessThanOrEqual(0.5)
    // 居中：两档下左右余量各自对称（只断「窄了宽了」不断对称，会放过贴左边的实现）；
    // 且窗宽多出来的量应该由左右余量**均分**（期望值从两次窗宽算出，不写像素常量）。
    expect(Math.abs(wide.marginLeft - wide.marginRight)).toBeLessThanOrEqual(1)
    expect(Math.abs(narrow.marginLeft - narrow.marginRight)).toBeLessThanOrEqual(1)
    expect(Math.abs(wide.marginLeft - narrow.marginLeft - (WIDE_VIEW - NARROW_VIEW) / 2)).toBeLessThanOrEqual(1)

    await assertNoPageError(page, '7.3 两档窗宽量居中')
  })

  test('7.4 544px 窄窗不出横向滚动条（正文收缩而不是顶破滚动区）', async ({ page }) => {
    await page.setViewportSize({ width: 544, height: 900 })
    const narrow = await box(page)

    expect(narrow.scrollWidth).toBeLessThanOrEqual(narrow.clientWidth + 1)
    expect(narrow.contentWidth).toBeLessThanOrEqual(narrow.clientWidth + 1)

    await assertNoPageError(page, '7.4 窄窗量横向溢出')
  })

  test('7.5 无行号槽（DOM 里不出现 .cm-gutters）', async ({ page }) => {
    await expect(page.locator('.cm-gutters')).toHaveCount(0)
    await expect(page.locator('.cm-lineNumbers')).toHaveCount(0)
    await assertNoPageError(page, '7.5 量行号槽')
  })
})
