/**
 * token → Mermaid `themeVariables`（ADR-0005 修订节）。
 *
 * Mermaid 只吃 JS 对象（SVG 里的颜色是内联的，不认 CSS 变量），所以它是唯一
 * 必须把 token 翻译成 JS 的地方。组合根注入：
 *
 * ```ts
 * mermaidTheme: (tokens) => tokensToMermaidTheme(tokens)
 * ```
 *
 * 缺 key 时回落到亮色 token 本身（不写字面量），保证导出/预览不会出现
 * 「半套配色」——Mermaid 的 `base` 主题缺字段会自己填默认值，那正是我们要避免的。
 */
import { tokensFor, type ThemeTokens } from './tokens'

/**
 * 映射到 Mermaid 的字段集，顺序固定（测试钉住，改动要同步 `themes/README.md`）。
 * 只收 M0-4 用得到的 flowchart/sequence 字段；mermaid 11 其余字段留空走默认。
 */
export const MERMAID_THEME_KEYS = [
  'background',
  'primaryColor',
  'primaryTextColor',
  'primaryBorderColor',
  'secondaryColor',
  'tertiaryColor',
  'lineColor',
  'textColor',
  'mainBkg',
  'nodeBorder',
  'clusterBkg',
  'clusterBorder',
  'edgeLabelBackground',
  'noteBkgColor',
  'noteTextColor',
  'fontFamily',
  'fontSize',
] as const

export type MermaidThemeKey = (typeof MERMAID_THEME_KEYS)[number]

/** 组合根可以直接塞进 `mermaid.initialize({ themeVariables })` 的形状。 */
export type MermaidThemeVariables = Readonly<Record<MermaidThemeKey, string>>

/** Mermaid 字段 → 主题 token。 */
const KEY_TO_TOKEN: Readonly<Record<MermaidThemeKey, keyof ThemeTokens>> = {
  background: '--md-mermaid-bg',
  primaryColor: '--md-mermaid-primary',
  primaryTextColor: '--md-mermaid-primary-fg',
  primaryBorderColor: '--md-mermaid-line',
  secondaryColor: '--md-mermaid-secondary',
  tertiaryColor: '--md-mermaid-tertiary',
  lineColor: '--md-mermaid-line',
  textColor: '--md-mermaid-fg',
  mainBkg: '--md-mermaid-primary',
  nodeBorder: '--md-mermaid-line',
  clusterBkg: '--md-mermaid-secondary',
  clusterBorder: '--md-mermaid-line',
  edgeLabelBackground: '--md-mermaid-edge-label-bg',
  noteBkgColor: '--md-mermaid-note-bg',
  noteTextColor: '--md-mermaid-note-fg',
  fontFamily: '--md-mermaid-font-family',
  fontSize: '--md-mermaid-font-size',
}

/**
 * @param tokens 任意 token 集合（组合根传 `ResolvedTheme.tokens`；可只有一部分 key）
 */
export function tokensToMermaidTheme(
  tokens: Readonly<Record<string, string>> = tokensFor('light'),
): MermaidThemeVariables {
  const fallback = tokensFor('light')
  const out = {} as Record<MermaidThemeKey, string>
  for (const key of MERMAID_THEME_KEYS) {
    const token = KEY_TO_TOKEN[key]
    out[key] = tokens[token] ?? fallback[token]
  }
  return out
}
