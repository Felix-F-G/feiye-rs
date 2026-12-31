/**
 * M1-125 C4／C5 共用件：主题 token 单源读取 + widget 最终色值采集 + 主题切换 UI 路径。
 *
 * 为什么读 CSS 而不是写死色值：色板单源是 `themes/src/tokens.ts` →
 * 生成的 `themes/light.css` / `themes/dark.css`（ADR-0005）。写死期望值会在下一次
 * 调色时过期，这正是 M0-37 主题钉过期三轮的旧坑（AGENTS.md「色板 / token 值
 * 变更后必须重跑全量 e2e」那一条的来源）。读 token 文件＝断言跟着单源走。
 *
 * 判据 §5 第二遍的口径（`docs/parity/m1-125-theme-switch-criteria.md`）：
 * 切到目标主题后，视口内已建 widget 的**最终计算色**必须落在当前主题 token 集里，
 * 旧主题独有色出现 0 次。这条能抓住「effect handler 死掉」——那种情况下
 * `data-theme` 照样翻转、ZR 照样 0，但 KaTeX／HTML 继承的是根 CSS 所以会跟着变，
 * **Mermaid 的 SVG 颜色是出图时烘进 `<style>` 的字面量、不认 CSS 变量**，
 * 会停在旧主题。所以 Mermaid 是本判据的真检测点，KaTeX 另钉 currentColor 继承。
 */
import { expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export type ThemeMode = 'light' | 'dark'

export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

export interface TokenColor {
  /** token 文件里的原始写法（`#rrggbb`），用于在 SVG `<style>` 文本里做正向锚点。 */
  readonly hex: string
  readonly rgba: Rgba
}

const CSS_PATH: Record<ThemeMode, URL> = {
  light: new URL('../../themes/light.css', import.meta.url),
  dark: new URL('../../themes/dark.css', import.meta.url),
}

/** 只认「`--md-name: #hex;`」形式的色 token；字体族等非色 token 自然被排除。 */
const TOKEN_RE = /--md-([a-z0-9-]+):\s*(#[0-9a-fA-F]{3,8})\s*;/g

/** hex／rgb()／rgba() 解析；其它（`transparent`／`none`／`currentcolor`／`color(srgb …)`）返回 null。 */
export function parseColor(value: string): Rgba | null {
  const text = value.trim().toLowerCase()
  if (text === '' || text === 'transparent' || text === 'none' || text === 'currentcolor') return null

  if (text.startsWith('#')) {
    const hex = text.slice(1)
    if (!/^[0-9a-f]+$/.test(hex)) return null
    if (hex.length === 3 || hex.length === 4) {
      const [r, g, b, a] = hex.split('').map((c) => Number.parseInt(c + c, 16))
      return { r: r!, g: g!, b: b!, a: hex.length === 4 ? a! / 255 : 1 }
    }
    if (hex.length === 6 || hex.length === 8) {
      return {
        r: Number.parseInt(hex.slice(0, 2), 16),
        g: Number.parseInt(hex.slice(2, 4), 16),
        b: Number.parseInt(hex.slice(4, 6), 16),
        a: hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1,
      }
    }
    return null
  }

  const match = text.match(/^rgba?\(([^)]*)\)$/)
  if (!match) return null
  const parts = match[1]!.split(/[\s,/]+/).filter((part) => part.length > 0)
  if (parts.length < 3) return null

  const channel = (raw: string, scale: number): number =>
    raw.endsWith('%') ? (Number.parseFloat(raw) / 100) * scale : Number.parseFloat(raw)
  const alpha = parts[3] === undefined ? 1 : channel(parts[3], 1)
  const rgba = {
    r: Math.round(channel(parts[0]!, 255)),
    g: Math.round(channel(parts[1]!, 255)),
    b: Math.round(channel(parts[2]!, 255)),
    a: alpha,
  }
  if ([rgba.r, rgba.g, rgba.b, rgba.a].some((n) => Number.isNaN(n))) return null
  return rgba
}

/** 比较键：十进制分量四舍五入到 3 位小数，避免 `0.5` / `0.50` 这类写法差异。 */
export function rgbaKey(color: Rgba): string {
  return `${color.r},${color.g},${color.b},${Number(color.a.toFixed(3))}`
}

export function colorKeyOf(value: string): string | null {
  const parsed = parseColor(value)
  return parsed ? rgbaKey(parsed) : null
}

/**
 * 读 token 文件 → `token 名 → 色值`。生成文件只读，不手改（文件头即此约定）。
 *
 * 读「当前主题真正生效的 token 集」= 主题 mode 段（light=` :root {`、dark=`[data-theme="dark"] {`）
 * ＋ 当前浏览器腿默认外观的交叉段（`data-style="outlook"` × 当前主题，R7-6 起浏览器腿默认
 * outlook：如 dark 下 `--md-active-line-bg: #2a2825` 来自 outlook 交叉段）——**跳过**护眼段
 * （html[data-eye-care]）与 mac 风格交叉段（html[data-style="mac"]）：它们不是默认态 token 集，
 * 此前 all-match 会把护眼/风格段的末值收进集里，把正常主题值判成「自造色」。
 *
 * 浏览器腿（e2e）＝无桥＝`resolveShellStyle(undefined)` → `DEFAULT_SHELL_STYLE='outlook'`
 * → `html[data-style="outlook"]`。故把 outlook 交叉段（与 mode 同向）并入集合。
 */
function blockTokens(text: string, start: number, end: number): Map<string, TokenColor> {
  const map = new Map<string, TokenColor>()
  const block = end < 0 ? text.slice(start) : text.slice(start, end)
  for (const token of block.matchAll(TOKEN_RE)) {
    const rgba = parseColor(token[2]!)
    if (!rgba) continue
    map.set(token[1]!, { hex: token[2]!.toLowerCase(), rgba })
  }
  return map
}

export function tokenColors(mode: ThemeMode): Map<string, TokenColor> {
  const text = readFileSync(fileURLToPath(CSS_PATH[mode]), 'utf8')
  const map = new Map<string, TokenColor>()
  // ① 主题 mode 段。
  const header = mode === 'light' ? /(?:^|\n):root \{/ : /(?:^|\n)\[data-theme="dark"\] \{/
  const match = header.exec(text)
  if (!match) return map
  const modeStart = match.index + match[0].indexOf('{') + 1
  const modeEnd = text.indexOf('\n}', modeStart)
  for (const [k, v] of blockTokens(text, modeStart, modeEnd)) map.set(k, v)
  // ② 默认外观（outlook）在当前主题下的交叉段（e2e 浏览器腿默认 outlook）。
  const styleSel =
    mode === 'light'
      ? /(?:^|\n)html\[data-style="outlook"\]:not\(\[data-theme="dark"\]\) \{/
      : /(?:^|\n)html\[data-style="outlook"\]\[data-theme="dark"\] \{/
  const styleMatch = styleSel.exec(text)
  if (styleMatch) {
    const sStart = styleMatch.index + styleMatch[0].indexOf('{') + 1
    const sEnd = text.indexOf('\n}', sStart)
    for (const [k, v] of blockTokens(text, sStart, sEnd)) map.set(k, v)
  }
  return map
}

export interface ThemeAudit {
  readonly mode: ThemeMode
  readonly previous: ThemeMode
  /** 当前主题 token 名 → 色值。 */
  readonly current: Map<string, TokenColor>
  /** 当前主题出现的全部色（rgba 键 → token 名列表；一色可被多 token 复用）。 */
  readonly currentByKey: Map<string, string[]>
  /** 旧主题独有色（旧主题里存在、当前主题里不存在的色）。 */
  readonly oldExclusiveByKey: Map<string, string[]>
}

/**
 * 算一次「当前主题 vs 旧主题」的色集差。
 *
 * 旧主题独有色＝**只在旧主题里出现**的色。新旧共用色（例如两边 `--md-fg` 恰好相同）
 * 不算旧色——否则会拿一个当前主题合法使用的色去报红。
 */
export function themeAudit(mode: ThemeMode, previous: ThemeMode): ThemeAudit {
  const current = tokenColors(mode)
  const old = tokenColors(previous)

  const currentByKey = new Map<string, string[]>()
  for (const [name, value] of current) {
    const key = rgbaKey(value.rgba)
    currentByKey.set(key, [...(currentByKey.get(key) ?? []), name])
  }

  const oldExclusiveByKey = new Map<string, string[]>()
  for (const [name, value] of old) {
    const key = rgbaKey(value.rgba)
    if (currentByKey.has(key)) continue
    oldExclusiveByKey.set(key, [...(oldExclusiveByKey.get(key) ?? []), name])
  }

  return { mode, previous, current, currentByKey, oldExclusiveByKey }
}

export interface CollectedColor {
  /** 元素标签 + class 列表，报红时能定位到具体节点。 */
  readonly element: string
  readonly property: string
  readonly value: string
}

/**
 * 采集 `rootSelector` 子树内所有最终计算色。
 *
 * 属性面按命名空间分开取：
 * - HTML 节点：`color` + 四边 `border-*-color` + `background-color`（不取 `fill`/`stroke`
 *   —— HTML 上这两个是 SVG 初始值 `rgb(0,0,0)`，和主题无关）。
 * - SVG 节点：`color` + `fill` + `stroke`；跳过仍是初始值纯黑的 fill/stroke，
 *   否则每个未显式上色的 `<g>` 都会贡献一个假「未知色」。
 *
 * 透明度 0 与 `none`/`transparent` 一律丢掉：它们不参与视觉。
 */
export async function collectColors(page: Page, rootSelector: string): Promise<CollectedColor[]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector)
    if (!root) return []
    const HTML_PROPS = [
      'color',
      'background-color',
      'border-top-color',
      'border-right-color',
      'border-bottom-color',
      'border-left-color',
    ] as const
    const SVG_PROPS = ['color', 'fill', 'stroke'] as const
    const SVG_NS = 'http://www.w3.org/2000/svg'
    const SKIP = new Set(['', 'none', 'transparent', 'currentcolor', 'rgba(0, 0, 0, 0)'])
    const collected: { element: string; property: string; value: string }[] = []

    const nodes: Element[] = [root, ...Array.from(root.querySelectorAll('*'))]
    for (const node of nodes) {
      const style = getComputedStyle(node)
      const label = node.tagName.toLowerCase() +
        (node.classList.length > 0 ? `.${Array.from(node.classList).join('.')}` : '')
      const isSvg = node.namespaceURI === SVG_NS
      const props = isSvg ? SVG_PROPS : HTML_PROPS
      for (const property of props) {
        const value = style.getPropertyValue(property).trim()
        if (SKIP.has(value.toLowerCase())) continue
        // SVG 的 fill/stroke 初始值是纯黑：未显式上色的节点不算主题决策。
        if (isSvg && (property === 'fill' || property === 'stroke') && value === 'rgb(0, 0, 0)') continue
        collected.push({ element: label, property, value })
      }
    }
    return collected
  }, rootSelector)
}

/** Mermaid 出图时把配色烘进 SVG 内的 `<style>` 字面量（不认 CSS 变量）——这里取全文。 */
export async function mermaidStyleText(page: Page): Promise<string> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.md-widget[data-md-kind="mermaid"] svg style'))
      .map((node) => node.textContent ?? '')
      .join('\n'),
  )
}

/** 把一段任意文本（如 SVG `<style>`）里的颜色字面量抠出来。 */
export function extractColors(text: string): string[] {
  const found: string[] = []
  for (const match of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\([^)]*\)/g)) {
    found.push(match[0])
  }
  return found
}

/** 命中旧主题独有色的条目（判据要求 0 次）。 */
export function oldExclusiveHits(colors: readonly CollectedColor[], audit: ThemeAudit): CollectedColor[] {
  return colors.filter((color) => {
    const key = colorKeyOf(color.value)
    if (key === null) return false
    return audit.oldExclusiveByKey.has(key)
  })
}

/** 既不属于当前主题 token 集、也不在允许例外表里的色（判据要求 0 次，例外须逐条写理由）。 */
export function unknownColorHits(
  colors: readonly CollectedColor[],
  audit: ThemeAudit,
  allowlistKeys: ReadonlySet<string> = new Set(),
): CollectedColor[] {
  return colors.filter((color) => {
    const key = colorKeyOf(color.value)
    if (key === null) return false
    return !audit.currentByKey.has(key) && !allowlistKeys.has(key)
  })
}

/**
 * 浏览器原生绘制面（UA 样式画的色，不是渲染层的主题决策）。判定「计算色 ∈ 当前主题
 * token 集」时排除，但调用方必须对它们的**主题决策属性**另行单钉：
 * - 任务列表 checkbox：`appearance: auto` 的原生控件，`color`／四边 border 由 UA 画
 *   （实测恒为 `rgb(255,255,255)`，两套主题一样）。主题决策是 `accent-color`
 *   （`themes/widgets.css` 已接 `--md-accent`）。
 * - `<hr>`：UA 样式给了 `color: gray`，而 `themes/base.css` 只把 `border-top-color`
 *   绑到 `--md-border`。另外三边宽度为 0，继承那个 UA 灰但不参与视觉。
 */
export function isUaPaintedSurface(color: CollectedColor): boolean {
  if (color.element === 'input.md-task-checkbox') return true
  if (color.element === 'hr') return color.property !== 'border-top-color'
  return false
}

/** 一行读数的简短描述，便于失败信息与群报引用。 */
export function describeColors(colors: readonly CollectedColor[], limit = 8): string {
  return colors
    .slice(0, limit)
    .map((color) => `${color.element} { ${color.property}: ${color.value} }`)
    .join('; ')
}

/**
 * 切主题走真实 UI 路径（与 `settings.spec.ts` / `m1-0-visual-capture.spec.ts` 同源）：
 * 设置面板 → 主题按钮 → 断言根节点翻转 → 关闭面板。
 *
 * 不用 `reloadApp`：本判据测的是**活着的页面**上 effect 是否把新主题送到 widget；
 * 刷新会重新挂载整棵树，恰好把「handler 没接」的病遮成绿。
 */
export async function switchTheme(page: Page, mode: ThemeMode): Promise<void> {
  await page.getByTestId('open-settings').click()
  await expect(page.getByTestId('settings-panel')).toBeVisible()
  await page.getByTestId(`theme-${mode}`).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', mode)
  await page.getByRole('button', { name: '关闭设置' }).click()
  await expect(page.getByTestId('settings-panel')).toHaveCount(0)
}
