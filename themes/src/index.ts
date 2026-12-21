/**
 * `@md-studio/themes` 的 JS 入口。
 *
 * CSS 侧（`light.css`/`dark.css`/`base.css`/`widgets.css`/`print.css`）走
 * package.json 的 `./*.css` 子路径导出，不从这里 re-export：
 * 打包器只认显式的 CSS import，绕一层 JS 反而让 style 的加载顺序不可控。
 */
export {
  TOKEN_NAMES,
  TOKENS,
  dark,
  light,
  tokensFor,
  type ThemeMode,
  type ThemeTokens,
  type TokenName,
} from './tokens'
export { GENERATED_HEADER, tokensToCss, type TokensToCssOptions } from './to-css'
export {
  MERMAID_THEME_KEYS,
  tokensToMermaidTheme,
  type MermaidThemeKey,
  type MermaidThemeVariables,
} from './to-mermaid'
export {
  SHIKI_SCOPE_GROUPS,
  tokensToShikiTheme,
  type ShikiThemeRegistration,
  type ShikiThemeRule,
} from './to-shiki'
