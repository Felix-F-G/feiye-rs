import { expect, test } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { loadMarkdown, openApp, requireBridge } from './bridge'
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
  type ThemeMode,
} from './theme-audit'

/**
 * M1-125 C4（判据 §5「两遍法」，`docs/parity/m1-125-theme-switch-criteria.md`）。
 *
 * 病根：M1-125 之前主题切换只翻 `<html data-theme>`，widget 的配色是**渲染时烘进产物**的
 * ——KaTeX 靠 `currentColor` 继承（能跟着根 CSS 变），Mermaid 的 SVG 颜色是出图时写进
 * `<style>` 的字面量（不认 CSS 变量，不重画就停在旧主题）。effect handler 死掉时
 * `data-theme` 照样翻转、ZR 照样 0、探针照样全绿，所以浏览器面必须直接量终值。
 *
 * 两遍：
 * ① 静态遍——widget 渲染路径里不许出现内联硬色，三条契约各钉一句；
 * ② 真机遍——切到深色后，视口内已建的四类 widget（KaTeX／Mermaid SVG／Shiki 同源的
 *    编辑期 token span／行内 HTML widget）终值 ∈ 当前主题 token 集，旧主题独有色 0 次；
 *    KaTeX 另钉 `currentColor` 真继承（computed color 与宿主相等）。
 */

const REPO_ROOT = new URL('../../', import.meta.url)

function readRepo(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, REPO_ROOT)), 'utf8')
}

const FIXTURE = readRepo('tests/fixtures/markdown/all-syntax.min.md')

/** 内联硬色识别：`#rgb(a)` / `rgb(a)(` / `hsl(a)(`。命中的每一行都要能解释，否则红。 */
const HARD_COLOR_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/

/** 渲染路径清单：widget 产物 + 主题 CSS（不含 light/dark 色板本身——那是单源）。 */
const RENDER_PATHS: readonly string[] = [
  ...readdirSync(fileURLToPath(new URL('packages/widgets/src/render', REPO_ROOT)))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => `packages/widgets/src/render/${name}`),
  ...readdirSync(fileURLToPath(new URL('packages/widgets/src/impl', REPO_ROOT)))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => `packages/widgets/src/impl/${name}`),
  'packages/export/src/shiki.ts',
  'themes/base.css',
  'themes/widgets.css',
]

const LIGHT = tokenColors('light')
const DARK = tokenColors('dark')

function keysOf(colors: Map<string, { rgba: { r: number; g: number; b: number; a: number } }>): Set<string> {
  return new Set([...colors.values()].map((value) => rgbaKey(value.rgba)))
}

const LIGHT_KEYS = keysOf(LIGHT)
const DARK_KEYS = keysOf(DARK)

/** 只见于某套主题的色（判定 `#hex` 是否「旧主题独有」）。 */
function exclusiveHexes(from: Map<string, { hex: string; rgba: { r: number; g: number; b: number; a: number } }>, otherKeys: Set<string>): string[] {
  const hexes = new Set<string>()
  for (const value of from.values()) {
    if (!otherKeys.has(rgbaKey(value.rgba))) hexes.add(value.hex)
  }
  return [...hexes]
}

const LIGHT_ONLY_HEXES = exclusiveHexes(LIGHT, DARK_KEYS)
const DARK_ONLY_HEXES = exclusiveHexes(DARK, LIGHT_KEYS)

/** 文本（SVG `<style>` 等）里命中某组 hex 的次数，边界匹配避免 `#f1efeb` 撞 `#f1efe`。 */
function hexHits(text: string, hexes: readonly string[]): string[] {
  const hits: string[] = []
  const lowered = text.toLowerCase()
  for (const hex of hexes) {
    if (new RegExp(`${hex}(?![0-9a-f])`).test(lowered)) hits.push(hex)
  }
  return hits
}

function asCollected(values: readonly string[]): CollectedColor[] {
  return values.map((value, index) => ({ element: `style[${index}]`, property: 'literal', value }))
}

/** 取某个 token 在当前主题下的计算色键（token 值与 computed 值同键比较）。 */
function tokenKey(mode: ThemeMode, token: string): string {
  const value = (mode === 'dark' ? DARK : LIGHT).get(token)
  expect(value, `token --md-${token} 在 ${mode} 主题里不存在`).toBeTruthy()
  return rgbaKey(value!.rgba)
}

test.describe('M1-125 C4 第一遍：widget 渲染路径无内联硬色，三条契约各钉一句', () => {
  test('渲染路径无硬色字面量', () => {
    const offenders: string[] = []
    for (const path of RENDER_PATHS) {
      const lines = readRepo(path).split('\n')
      lines.forEach((line, index) => {
        if (HARD_COLOR_RE.test(line)) offenders.push(`${path}:${index + 1}: ${line.trim()}`)
      })
    }
    expect(offenders, '渲染路径出现内联硬色（应走 token 或 currentColor）').toEqual([])
  })

  test('KaTeX：适配器不设色，靠 currentColor 继承', () => {
    const renderer = readRepo('packages/widgets/src/render/math.ts')
    // 只钉「不写色」这一件事：写死了颜色就等于把主题判断搬回渲染层。
    expect(renderer).not.toMatch(/\bcolor\s*:/)
    expect(renderer).not.toMatch(/\bfill\s*:/)
    // 容器 class 必须在（currentColor 的继承面就是它）。
    expect(renderer).toContain('md-math--')
  })

  test('Mermaid：缓存键与渲染都走 themeId（不重画就复用旧配色 SVG）', () => {
    const renderer = readRepo('packages/widgets/src/render/mermaid.ts')
    expect(renderer).toContain('mermaidCacheKey(code, view.env.theme.id)')
    expect(renderer).toContain('`mermaid:${themeId}:')
    // Mermaid 配色只经注入的 themeVariables，渲染层不自己判断明暗。
    expect(readRepo('themes/src/to-mermaid.ts')).toContain('--md-mermaid-')
  })

  test('Shiki（导出侧）：主题由 token 生成，不写死 GitHub 配色', () => {
    const shiki = readRepo('packages/export/src/shiki.ts')
    expect(shiki).toContain('tokensToShikiTheme')
    expect(shiki).toContain('@md-studio/themes')
  })
})

/**
 * 检测力自证（负控）：不碰产品码，只把根节点 `data-theme` 翻成 dark、**不走主题路径**
 * ——这正是「effect handler 死掉」的形态（根 CSS 变了、widget 产物没变）。C4 的判定口径
 * 必须在形态下真的红，否则「0 次」只是碰巧。
 *
 * 判据要求「旧主题独有色 0 次」；本用例断言它是 **>0**，等于机测算出这条断言有牙。
 */
test.describe('M1-125 C4 检测力自证：只翻根 data-theme 不重画 widget，口径必须红', () => {
  test('根翻转而 widget 停旧色时，旧色检测器命中 >0', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1600 })
    await openApp(page)
    await requireBridge(page)
    await switchTheme(page, 'light')
    await loadMarkdown(page, FIXTURE, 'all-syntax.min.md')
    await expect(page.locator('.cm-content .md-diagram[data-md-state="ready"] svg')).toHaveCount(1, {
      timeout: 30_000,
    })

    const lightStyle = await mermaidStyleText(page)
    expect(hexHits(lightStyle, LIGHT_ONLY_HEXES).length).toBeGreaterThan(0)

    // 只翻根属性：页面其余部分（含 React state）完全不参与，等价于「handler 没消费」。
    await page.evaluate(() => {
      document.documentElement.dataset['theme'] = 'dark'
    })

    // 根 CSS 确实换了一套（正文色已是深色 token）——证明「DOM 跟着变」不等于 widget 变了。
    const katexColor = await page
      .locator('.cm-content .katex')
      .first()
      .evaluate((el) => getComputedStyle(el).color)
    expect(colorKeyOf(katexColor)).toBe(tokenKey('dark', 'fg'))

    // 但 Mermaid 的 SVG 配色烘在 <style> 里：仍是浅色独有色，深色独有色 0 次。
    const staleStyle = await mermaidStyleText(page)
    expect(hexHits(staleStyle, LIGHT_ONLY_HEXES).length, '负控失效：widget 居然跟着根属性变了').toBeGreaterThan(0)
    expect(hexHits(staleStyle, DARK_ONLY_HEXES)).toEqual([])

    // 同一口径（themeAudit + oldExclusiveHits）在负控下必须命中，量出「检测器有牙」。
    const hits = oldExclusiveHits(
      asCollected(extractColors(staleStyle)),
      themeAudit('dark', 'light'),
    )
    expect(hits.length, '负控失效：旧主题独有色检测器没有命中停旧色的 widget').toBeGreaterThan(0)

    console.log(
      '[C4-负控] 根翻 dark、widget 未重画：Mermaid 浅色独有色命中 %d、深色独有色命中 %d，旧色检测命中 %d 条',
      hexHits(staleStyle, LIGHT_ONLY_HEXES).length,
      hexHits(staleStyle, DARK_ONLY_HEXES).length,
      hits.length,
    )
  })
})

test.describe('M1-125 C4 第二遍：切深色后四类 widget 终值走当前 token、旧主题独有色 0 次', () => {
  test('真机验收', async ({ page }) => {
    // CM6 会虚拟化视口外的行：把视口拉高，四类 widget 才同时「已建」可量。
    await page.setViewportSize({ width: 1400, height: 1600 })
    await openApp(page)
    await requireBridge(page)

    // 先钉浅色起点：容器默认 color-scheme 可能是 dark，不钉就会把「本来就没变」当通过。
    await switchTheme(page, 'light')
    await loadMarkdown(page, FIXTURE, 'all-syntax.min.md')

    // 四类观测面各至少一个：少于这个数说明 fixture 没渲染到，后面全是空断言。
    await expect(page.locator('.cm-content .katex')).not.toHaveCount(0)
    await expect(page.locator('.cm-content .md-widget[data-md-kind="html"]')).not.toHaveCount(0)
    await expect(page.locator('.cm-content .cm-md-code-block')).not.toHaveCount(0)
    const mermaid = page.locator('.cm-content .md-diagram[data-md-state="ready"] svg')
    await expect(mermaid).toHaveCount(1, { timeout: 30_000 })

    // 浅色起点必须真的取到「浅色独有色」：Mermaid 配色烘在 SVG <style> 里，
    // 起点若已是深色，后面的「深色独有 >0 / 浅色独有 == 0」就没有区分力。
    const lightStyle = await mermaidStyleText(page)
    const lightOnlyAtStart = hexHits(lightStyle, LIGHT_ONLY_HEXES)
    const darkOnlyAtStart = hexHits(lightStyle, DARK_ONLY_HEXES)
    expect(
      lightOnlyAtStart.length,
      `浅色起点没取到浅色独有色，观测面无效。style 片段：${lightStyle.slice(0, 400)}`,
    ).toBeGreaterThan(0)
    expect(darkOnlyAtStart, '浅色起点已含深色独有色，起点不纯').toEqual([])

    // 基线 DOM 色：记下来做对照（深色后必须整体换掉）。
    const lightColors = await collectColors(page, '.cm-content')
    const darkOnlyBefore = oldExclusiveHits(lightColors, themeAudit('light', 'dark'))
    expect(darkOnlyBefore, `浅色基线已含深色独有色，基线不纯：${describeColors(darkOnlyBefore)}`).toEqual([])

    await switchTheme(page, 'dark')

    // Mermaid 是唯一「不重画就必停旧色」的对象：等到 style 里出现深色独有色。
    await expect
      .poll(async () => hexHits(await mermaidStyleText(page), DARK_ONLY_HEXES).length, {
        timeout: 10_000,
        message: '切深色后 Mermaid SVG 未重画（style 里没有深色独有色）',
      })
      .toBeGreaterThan(0)

    const darkStyle = await mermaidStyleText(page)
    expect(hexHits(darkStyle, LIGHT_ONLY_HEXES), `Mermaid SVG 仍含浅色独有色：${darkStyle.slice(0, 400)}`).toEqual([])

    // ① 旧主题独有色 0 次（DOM 计算色，四类对象都在 .cm-content 子树里）。
    const darkAudit = themeAudit('dark', 'light')
    const darkColors = await collectColors(page, '.cm-content')
    const stale = oldExclusiveHits(darkColors, darkAudit)
    expect(stale, `切深色后仍有旧主题独有色：${describeColors(stale)}`).toEqual([])

    // ② SVG <style> 字面量同样 0 次（烘进产物的色不在 DOM computed 里时也能抓）。
    const staleInStyle = oldExclusiveHits(asCollected(extractColors(darkStyle)), darkAudit)
    expect(staleInStyle, `Mermaid SVG style 仍含旧主题独有色：${describeColors(staleInStyle)}`).toEqual([])

    // ③ 所有计算色必须落在当前主题 token 集里（例外表为空：渲染层不许自造色）。
    // UA 原生绘制面（任务 checkbox、<hr> 的 UA 灰）不是渲染层的主题决策，排除出集合判断；
    // 它们各自的主题决策属性在下面 ⑤ 单钉——排除集合不等于放行不查。
    const unknown = unknownColorHits(darkColors.filter((color) => !isUaPaintedSurface(color)), darkAudit)
    expect(
      unknown,
      `切深色后出现不属于当前主题 token 集的计算色（渲染层自造色）：${describeColors(unknown)}`,
    ).toEqual([])

    // ⑤ UA 绘制面的主题决策属性：checkbox 的 accent-color、分隔线画线的 `--md-divider`。
    const checkbox = page.locator('.cm-content input.md-task-checkbox').first()
    await expect(checkbox).toHaveCount(1)
    const accentColor = await checkbox.evaluate((el) => getComputedStyle(el).accentColor)
    expect(colorKeyOf(accentColor), 'checkbox accent-color 不是深色 --md-accent').toBe(
      tokenKey('dark', 'accent'),
    )
    // M1-150：分隔线是非活动 thematic break 的行装饰（`.cm-md-hr--rendered` 的
    // `background-image: linear-gradient(var(--md-divider), var(--md-divider))`，theme.ts:202），
    // 不是 `<hr>` 元素——唯一的 `<hr>` 来自挂在 `doc.length` 的文末脚注 block widget，只在渲染
    // 窗口盖到文末时 materialize；旧定位器断的是「窗口覆盖」，与主题色无关（QA 口径）。
    const rule = page.locator('.cm-content .cm-line.cm-md-hr--rendered').first()
    await expect(rule).toHaveCount(1)
    const ruleBackground = await rule.evaluate((el) => getComputedStyle(el).backgroundImage)
    const ruleColorKeys = extractColors(ruleBackground).map((value) => colorKeyOf(value))
    expect(ruleColorKeys.length, `主题画线 background-image 抠不到颜色：${ruleBackground}`).toBeGreaterThan(0)
    expect(
      ruleColorKeys.filter((key) => key !== tokenKey('dark', 'divider')),
      `主题画线不是深色 --md-divider（实际 ${ruleBackground}）`,
    ).toEqual([])

    // ④ KaTeX：颜色来自 currentColor 继承，computed color 必须等于宿主行。
    const katexColor = await page
      .locator('.cm-content .katex')
      .first()
      .evaluate((el) => getComputedStyle(el).color)
    const hostColor = await page
      .locator('.cm-content .katex')
      .first()
      .evaluate((el) => {
        const host = el.closest('.cm-line') ?? el.parentElement ?? el
        return getComputedStyle(host).color
      })
    expect(katexColor, 'KaTeX 没继承宿主 currentColor（被写死了颜色）').toBe(hostColor)
    expect(colorKeyOf(katexColor), 'KaTeX 颜色不是当前主题的 --md-fg').toBe(tokenKey('dark', 'fg'))

    // ⑥ 编辑期高亮（与导出侧 Shiki 共用 token）：keyword 必须等于深色 --md-syn-keyword。
    const keyword = page.locator('.cm-content .cm-md-syn-keyword').first()
    await expect(keyword).toHaveCount(1)
    const keywordColor = await keyword.evaluate((el) => getComputedStyle(el).color)
    expect(colorKeyOf(keywordColor), '编辑期 keyword 色不是深色 --md-syn-keyword').toBe(
      tokenKey('dark', 'syn-keyword'),
    )

    // ⑦ 行内 HTML widget：终值也必须是当前主题 token（它是真 DOM，继承得到但要钉住）。
    const htmlColor = await page
      .locator('.cm-content .md-widget[data-md-kind="html"]')
      .first()
      .evaluate((el) => getComputedStyle(el).color)
    expect(colorKeyOf(htmlColor), 'HTML widget 颜色不是深色 --md-fg').toBe(tokenKey('dark', 'fg'))

    // 读数留在日志里，便于群报引用（不影响判定）。
    console.log(
      '[C4] 浅→深：Mermaid 浅色独有色命中 %d→%d，深色独有色命中 %d→%d；DOM 采样 %d 条，旧色 %d 条，未知色 %d 条',
      lightOnlyAtStart.length,
      hexHits(darkStyle, LIGHT_ONLY_HEXES).length,
      darkOnlyAtStart.length,
      hexHits(darkStyle, DARK_ONLY_HEXES).length,
      darkColors.length,
      stale.length,
      unknown.length,
    )
  })
})
