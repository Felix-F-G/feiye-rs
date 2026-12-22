import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { activateTab, getTabs, loadMarkdown, openApp, openTab, requireBridge } from './bridge'
import {
  collectColors,
  colorKeyOf,
  describeColors,
  extractColors,
  isUaPaintedSurface,
  mermaidStyleText,
  oldExclusiveHits,
  rgbaKey,
  switchTheme,
  themeAudit,
  tokenColors,
  unknownColorHits,
  type CollectedColor,
} from './theme-audit'

/**
 * M1-125 C5（判据 §6「休眠标签回切」，`docs/parity/m1-125-theme-switch-criteria.md`）。
 *
 * **守卫腿，不计入本票修复证据。** 按现契约（缓存命中一律用当前 options 重建 preview 扩展，
 * 切标签时 Host 显式补发 `setPreviewTheme`），这条在修复前就该绿；它守的是
 * 「主题不在重建签名里」之后的回归：休眠标签回来时若漏补发，widget 会停在休眠前那套配色。
 *
 * 真腿配方（Core 报的）：开 A（进多档缓存）→ 开 B（A 休眠）→ 在 B 上切深色 → 切回 A。
 * 断言 = 判据 §5 第二遍同款：视口内 widget 终值 ∈ 当前主题 token 集、旧主题独有色 0 次，
 * 且 A 的装饰主题与 `<html data-theme>` 一致。
 */

const REPO_ROOT = new URL('../../', import.meta.url)
const A_DOC = readFileSync(
  fileURLToPath(new URL('tests/fixtures/markdown/all-syntax.min.md', REPO_ROOT)),
  'utf8',
)
/** B 只要够简单：它的作用只是把 A 挤出活动位、并作为切主题的发生现场。 */
const B_DOC = '# 乙文档\n\n这是另一个标签，用来让 a.md 休眠。\n'

const LIGHT = tokenColors('light')
const DARK = tokenColors('dark')
const LIGHT_KEYS = new Set([...LIGHT.values()].map((value) => rgbaKey(value.rgba)))
const DARK_KEYS = new Set([...DARK.values()].map((value) => rgbaKey(value.rgba)))

function exclusiveHexes(
  from: Map<string, { hex: string; rgba: { r: number; g: number; b: number; a: number } }>,
  otherKeys: Set<string>,
): string[] {
  const hexes = new Set<string>()
  for (const value of from.values()) {
    if (!otherKeys.has(rgbaKey(value.rgba))) hexes.add(value.hex)
  }
  return [...hexes]
}

const LIGHT_ONLY_HEXES = exclusiveHexes(LIGHT, DARK_KEYS)
const DARK_ONLY_HEXES = exclusiveHexes(DARK, LIGHT_KEYS)

function hexHits(text: string, hexes: readonly string[]): string[] {
  const lowered = text.toLowerCase()
  return hexes.filter((hex) => new RegExp(`${hex}(?![0-9a-f])`).test(lowered))
}

function tokenKey(token: string): string {
  const value = DARK.get(token)
  expect(value, `token --md-${token} 在 dark 主题里不存在`).toBeTruthy()
  return rgbaKey(value!.rgba)
}

function asCollected(values: readonly string[]): CollectedColor[] {
  return values.map((value, index) => ({ element: `style[${index}]`, property: 'literal', value }))
}

test.describe('M1-125 C5：休眠标签回切后 widget 终值跟当前主题（守卫腿）', () => {
  test('A 休眠 → 在 B 上切深色 → 回切 A，A 的 widget 不许停在旧主题', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1600 })
    await openApp(page)
    await requireBridge(page)

    // 起点钉浅色（容器默认 color-scheme 不确定）。
    await switchTheme(page, 'light')
    await loadMarkdown(page, A_DOC, 'a.md')

    await expect(page.locator('.cm-content .katex')).not.toHaveCount(0)
    const mermaid = page.locator('.cm-content .md-diagram[data-md-state="ready"] svg')
    await expect(mermaid).toHaveCount(1, { timeout: 30_000 })

    // A 的基线必须是浅色（否则后面「回切后是深色」没有区分力）。
    const lightStyle = await mermaidStyleText(page)
    expect(
      hexHits(lightStyle, LIGHT_ONLY_HEXES).length,
      `a.md 浅色基线没取到浅色独有色，观测面无效：${lightStyle.slice(0, 400)}`,
    ).toBeGreaterThan(0)
    expect(hexHits(lightStyle, DARK_ONLY_HEXES), 'a.md 浅色基线已含深色独有色').toEqual([])

    // 开 B：A 转入休眠（同一个 EditorView 换 EditorState，DOM 由缓存 state 重建）。
    await openTab(page, 'b.md', B_DOC)
    await expect.poll(async () => (await getTabs(page)).find((tab) => tab.active)?.name).toBe('b.md')

    // 在 B 上切深色——A 此刻不在场，没人替它更新。
    await switchTheme(page, 'dark')
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

    // 回切 A：Host 必须在缓存命中路径上补发一次 setPreviewTheme。
    expect(await activateTab(page, 'a.md'), 'activateTab("a.md") 返回 false').toBe(true)
    await expect.poll(async () => (await getTabs(page)).find((tab) => tab.active)?.name).toBe('a.md')

    // widget 由缓存 state 重建：等观测面回来。
    await expect(page.locator('.cm-content .katex')).not.toHaveCount(0)
    await expect(page.locator('.cm-content .md-diagram[data-md-state="ready"] svg')).toHaveCount(1, {
      timeout: 30_000,
    })

    // 关键点：Mermaid 的 SVG 是烘进 <style> 的字面量，A 休眠期间不会自己变。
    await expect
      .poll(async () => hexHits(await mermaidStyleText(page), DARK_ONLY_HEXES).length, {
        timeout: 10_000,
        message: '回切后 Mermaid SVG 仍是休眠前那套配色（setPreviewTheme 没补发）',
      })
      .toBeGreaterThan(0)

    const restoredStyle = await mermaidStyleText(page)
    expect(
      hexHits(restoredStyle, LIGHT_ONLY_HEXES),
      `回切后 Mermaid SVG 仍含浅色独有色：${restoredStyle.slice(0, 400)}`,
    ).toEqual([])

    // 判据 §5 第二遍同款：DOM 计算色里旧主题独有色 0 次、且全部落在当前 token 集。
    const audit = themeAudit('dark', 'light')
    const colors = await collectColors(page, '.cm-content')
    const stale = oldExclusiveHits(colors, audit)
    expect(stale, `回切后仍有旧主题独有色：${describeColors(stale)}`).toEqual([])

    const staleInStyle = oldExclusiveHits(asCollected(extractColors(restoredStyle)), audit)
    expect(staleInStyle, `回切后 Mermaid style 仍含旧主题独有色：${describeColors(staleInStyle)}`).toEqual([])

    // UA 原生绘制面排除出集合判断，主题决策属性另行单钉（与 C4 同口径）。
    const unknown = unknownColorHits(colors.filter((color) => !isUaPaintedSurface(color)), audit)
    expect(unknown, `回切后出现不属于当前主题 token 集的计算色：${describeColors(unknown)}`).toEqual([])

    const checkbox = page.locator('.cm-content input.md-task-checkbox').first()
    await expect(checkbox).toHaveCount(1)
    const accentColor = await checkbox.evaluate((element) => getComputedStyle(element).accentColor)
    expect(colorKeyOf(accentColor), 'checkbox accent-color 不是深色 --md-accent').toBe(tokenKey('accent'))
    // M1-150：主题画线是非活动 thematic break 的**行装饰**（`.cm-md-hr--rendered` 的
    // `background-image`，theme.ts:191），不是 `<hr>` 元素——全仓 `.cm-content` 里唯一的
    // `<hr>` 来自挂在 `doc.length` 的文末脚注 block widget（preview.ts:2909-2916／:397），
    // 只有 CM6 渲染窗口覆盖到文末时才 materialize，回切帧窗口短一截就断成 0。旧定位器断的
    // 是「窗口盖到文末」，与主题色无关（QA 口径）。改用行装饰后与视口无关，语义不变。
    const rule = page.locator('.cm-content .cm-line.cm-md-hr--rendered').first()
    await expect(rule).toHaveCount(1)
    const ruleBackground = await rule.evaluate((element) => getComputedStyle(element).backgroundImage)
    const ruleColorKeys = extractColors(ruleBackground).map((value) => colorKeyOf(value))
    expect(
      ruleColorKeys.length,
      `主题画线 background-image 抠不到颜色：${ruleBackground}`,
    ).toBeGreaterThan(0)
    expect(
      ruleColorKeys.filter((key) => key !== tokenKey('divider')),
      `主题画线不是深色 --md-divider（实际 ${ruleBackground}）`,
    ).toEqual([])

    // 装饰主题与 <html data-theme> 一致：编辑期高亮 token 跟着当前主题走。
    const keyword = page.locator('.cm-content .cm-md-syn-keyword').first()
    await expect(keyword).toHaveCount(1)
    const keywordColor = await keyword.evaluate((element) => getComputedStyle(element).color)
    expect(colorKeyOf(keywordColor), '回切后编辑期 keyword 色不是深色 --md-syn-keyword').toBe(
      tokenKey('syn-keyword'),
    )

    // KaTeX 走 currentColor：computed 必须等于宿主，且等于深色 --md-fg。
    const katex = page.locator('.cm-content .katex').first()
    const katexColor = await katex.evaluate((element) => getComputedStyle(element).color)
    const hostColor = await katex.evaluate((element) => {
      const host = element.closest('.cm-line') ?? element.parentElement ?? element
      return getComputedStyle(host).color
    })
    expect(katexColor, 'KaTeX 没继承宿主 currentColor').toBe(hostColor)
    expect(colorKeyOf(katexColor), 'KaTeX 颜色不是当前主题的 --md-fg').toBe(tokenKey('fg'))

    console.log(
      '[C5] 回切后：Mermaid 深色独有色命中 %d、浅色独有色命中 %d；DOM 采样 %d 条，旧色 %d 条，未知色 %d 条',
      hexHits(restoredStyle, DARK_ONLY_HEXES).length,
      hexHits(restoredStyle, LIGHT_ONLY_HEXES).length,
      colors.length,
      stale.length,
      unknown.length,
    )
  })
})
