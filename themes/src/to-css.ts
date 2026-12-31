/**
 * token → CSS 文本（`light.css` / `dark.css` 的生成器）。
 *
 * 两个文件都是**生成物**，由 `themes/src/tokens.test.ts` 钉住同步；
 * 手改会在测试里变红，改 token 请改 `tokens.ts` 再重跑。
 */
import {
  SHELL_PLATFORM_TOKENS,
  SHELL_TOKEN_NAMES,
  SHELL_TOKENS,
  STYLE_MODE_TOKENS,
  EYE_CARE_TOKENS,
  STYLE_TOKEN_NAMES,
  STYLE_TOKENS,
  TOKEN_NAMES,
  TOKENS,
  type ThemeMode,
  type ThemeTokens,
} from './tokens'

/** 生成文件头：让手改的人第一眼看到来源。 */
export const GENERATED_HEADER =
  '/*\n * 生成文件，勿手改。\n' +
  ' * 源：themes/src/tokens.ts\n' +
  ' * 重写：UPDATE_THEME_CSS=1 pnpm --filter @md-studio/themes check:tokens\n' +
  ' */'

export interface TokensToCssOptions {
  /** 只产出其中一套：`light` → `:root{…}`，`dark` → `[data-theme="dark"]{…}`。 */
  readonly only?: 'light' | 'dark'
  /** 是否带生成文件头注释（默认带）。 */
  readonly header?: boolean
  /**
   * 是否把外壳令牌组（`--shell-*`，M1-0）追加进每个段的键尾。
   * **默认 false**：导出侧内联保持纯文档面，外壳键构造性进不了导出变量闭环；
   * 只有编辑期生成物 `light.css`/`dark.css` 以 `includeShell: true` 重出。
   */
  readonly includeShell?: boolean
  /**
   * 是否在明暗 mode 段之后追加风格段（M1-248 形状两段＋M1-255 交叉段）。
   * **默认 false**：默认输出（含导出内联）与不含风格段的形态逐字节相同；
   * 只有编辑期生成物 `light.css`/`dark.css` 以 `includeStyle: true` 重出。
   * 形状两段与 mode 无关，`only` 下照常追加；交叉段（模式×风格颜色单元格）按皮
   * 裁半——`only:'light'` 只出明格、`only:'dark'` 只出暗格，空格不产出段。
   */
  readonly includeStyle?: boolean
  /**
   * R7-6 2.1.0：是否追加护眼模式段（`html[data-eye-care]` 亮/暗两段）。**默认 false**——
   * 导出侧不消费（导出仍按亮/暗，不把 PDF 发黄）；只有编辑期生成物以 true 重出。
   */
  readonly includeEyeCare?: boolean
  /**
   * 是否追加平台段（m1-300：`html[data-platform="mac"]` 亮／暗两段）。
   * **默认 false**：默认输出（含导出内联）逐字节不变；只有编辑期生成物
   * `light.css`/`dark.css` 以 `includePlatform: true` 重出。win 是缺省、不产段，
   * 故「Windows 逐值不变」由构造保证。`only` 下按明暗裁半。
   */
  readonly includePlatform?: boolean
}

type TokenPair = { readonly light: ThemeTokens; readonly dark: ThemeTokens }

function block(selector: string, names: readonly string[], tokens: Readonly<Record<string, string>>): string {
  const body = names.map((name) => `  ${name}: ${tokens[name]};`).join('\n')
  return `${selector} {\n${body}\n}`
}

/**
 * 把一对 token 套转成 CSS 文本。
 *
 * 默认产出两段：`:root`（亮色，同时是缺省值）与 `[data-theme="dark"]`（暗色覆盖）。
 * 暗色段靠属性选择器覆盖 `:root`，所以外壳只需在 `<html>` 上切 `data-theme`，
 * 不需要任何 JS 重算样式。
 *
 * `includeShell: true` 时把 `SHELL_TOKENS` 对应套的键**追加在段尾**（文档键在前，
 * diff 上外壳键全是新增行），亮暗各自取 `SHELL_TOKENS[mode]` 的值。
 */
export function tokensToCss(
  tokens: TokenPair = TOKENS,
  options: TokensToCssOptions = {},
): string {
  const { only, header = true, includeShell = false, includeStyle = false, includePlatform = false, includeEyeCare = false } = options
  const names: readonly string[] = includeShell ? [...TOKEN_NAMES, ...SHELL_TOKEN_NAMES] : TOKEN_NAMES
  const pair: Readonly<Record<ThemeMode, Readonly<Record<string, string>>>> = includeShell
    ? {
        light: { ...tokens.light, ...SHELL_TOKENS.light },
        dark: { ...tokens.dark, ...SHELL_TOKENS.dark },
      }
    : { light: tokens.light, dark: tokens.dark }
  const sections: string[] = []
  if (only !== 'dark') sections.push(block(':root', names, pair.light))
  if (only !== 'light') sections.push(block('[data-theme="dark"]', names, pair.dark))
  if (includeStyle) {
    // 形状段选择器带元素（html[attr]，特异性 0,1,1），压过 :root 与 [data-theme="dark"]（0,1,0）：
    // 无 data-style 属性时两段不命中，mode 段原样生效（默认态零视觉变化）。
    sections.push(block('html[data-style="settings"]', STYLE_TOKEN_NAMES, STYLE_TOKENS.settings))
    sections.push(block('html[data-style="outlook"]', STYLE_TOKEN_NAMES, STYLE_TOKENS.outlook))
    sections.push(block('html[data-style="mac"]', STYLE_TOKEN_NAMES, STYLE_TOKENS.mac))
    // 交叉段（M1-255 阶段二：模式×风格颜色单元格）：明暗限定把特异性抬到 0,2,1，
    // 压过形状段（0,1,1）与 mode 段（0,1,0）；明段 `:not([data-theme="dark"])` 与暗段
    // 互斥，故 only 裁半进两个文件后，文件序不影响结果。空格不产出段。
    for (const style of ['settings', 'outlook', 'mac'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        if (only === 'light' && mode === 'dark') continue
        if (only === 'dark' && mode === 'light') continue
        const cell = STYLE_MODE_TOKENS[style][mode]
        const keys = Object.keys(cell)
        if (keys.length === 0) continue
        const selector =
          mode === 'light'
            ? `html[data-style="${style}"]:not([data-theme="dark"])`
            : `html[data-style="${style}"][data-theme="dark"]`
        sections.push(block(selector, keys, cell))
      }
    }
  }
  // R7-6 2.1.0 护眼模式（亮/暗各一段，选择器特异性 0,2,1 压过 mode 段；仅编辑期生成物，
  // includePlatform 相邻的编辑期选项 includeEyeCare 控制，导出侧默认不产）。
  if (includeEyeCare) {
    for (const mode of ['light', 'dark'] as const) {
      if (only === 'light' && mode === 'dark') continue
      if (only === 'dark' && mode === 'light') continue
      const cell = EYE_CARE_TOKENS[mode]
      const keys = Object.keys(cell)
      if (keys.length === 0) continue
      const selector =
        mode === 'light'
          ? 'html[data-eye-care]:not([data-theme="dark"])'
          : 'html[data-eye-care][data-theme="dark"]'
      sections.push(block(selector, keys, cell))
    }
  }
  if (includePlatform) {
    // 平台段（m1-300）：mac 的 hairline／圆角／双层阴影，只覆写既有键名。
    // 段序必须在形状段与交叉段**之后**——交叉亮段是 0,2,1、比 `html[data-platform="mac"]`
    // 的 0,1,1 高一档，故亮段也带 `:not([data-theme="dark"])` 抬到 0,2,1，再靠文件序压；
    // 暗段 0,2,1 与交叉暗段同档、同样靠文件序。win 是缺省，本段一条都不命中。
    for (const mode of ['light', 'dark'] as const) {
      if (only === 'light' && mode === 'dark') continue
      if (only === 'dark' && mode === 'light') continue
      const cell = SHELL_PLATFORM_TOKENS.mac[mode]
      const keys = Object.keys(cell)
      if (keys.length === 0) continue
      const selector =
        mode === 'light'
          ? 'html[data-platform="mac"]:not([data-theme="dark"])'
          : 'html[data-platform="mac"][data-theme="dark"]'
      sections.push(block(selector, keys, cell))
    }
  }
  const css = sections.join('\n\n')
  return header ? `${GENERATED_HEADER}\n\n${css}\n` : `${css}\n`
}
