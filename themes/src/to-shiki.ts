/**
 * token → Shiki 主题（ADR-0005 §3.3、§3.4 白名单第 3 条）。
 *
 * Shiki 只吃 JS 对象（主题是一个 `settings` 列表 + `colors`），和 Mermaid 一样
 * 是「必须把 token 翻译成 JS」的地方。导出期组合根注入：
 *
 * ```ts
 * tokensToShikiTheme(tokensFor('light'), 'md-studio-light', 'light')
 * ```
 *
 * **本文件不 import `shiki` 运行时**（themes 是叶包，也不该被重依赖拖住）：
 * 只产出与 `ThemeRegistration` 结构兼容的普通对象，导出侧把它交给
 * `createHighlighter({ themes: [theme] })` 即可。
 *
 * 粒度与 ADR-0005 §3.4 第 3 条对齐：只保证七类 + 五个补充 scope，
 * 不逐 TextMate scope 定制。token 缺 key 时回落亮色 token（不写字面量），
 * 避免出现「半套配色」。
 */
import { tokensFor, type ThemeTokens } from './tokens'

/** 与 Shiki `ThemeRegistration` 结构一致的最小子集（不 import 运行时类型）。 */
export interface ShikiThemeRegistration {
  readonly name: string
  readonly type: 'light' | 'dark'
  /** 编辑器配色：背景/前景（导出物的 `<pre>` 用 CSS 变量，这里给 PDF 与 Shiki 自检兜底）。 */
  readonly colors: Readonly<Record<string, string>>
  readonly settings: readonly ShikiThemeRule[]
}

export interface ShikiThemeRule {
  readonly scope?: string | readonly string[]
  readonly settings: {
    readonly foreground?: string
    readonly fontStyle?: 0 | 1 | 2 | 3
  }
}

/**
 * token → TextMate scope 组。顺序固定（测试钉住，改动要同步 `themes/README.md`）：
 * 越具体的组越靠后，与 Shiki 的「后匹配覆盖」保持一致。
 */
export const SHIKI_SCOPE_GROUPS = [
  ['--md-syn-variable', ['variable', 'variable.other', 'variable.parameter', 'meta.object-literal.key']],
  ['--md-syn-punctuation', ['punctuation', 'meta.brace', 'meta.delimiter']],
  ['--md-syn-operator', ['keyword.operator', 'keyword.operator.assignment']],
  ['--md-syn-comment', ['comment', 'punctuation.definition.comment']],
  ['--md-syn-number', ['constant.numeric']],
  ['--md-syn-constant', ['constant.language', 'support.constant', 'constant.character']],
  ['--md-syn-string', ['string', 'punctuation.definition.string']],
  ['--md-syn-keyword', ['keyword', 'storage.type', 'storage.modifier', 'keyword.control']],
  ['--md-syn-type', ['entity.name.type', 'entity.name.class', 'support.type', 'support.class']],
  ['--md-syn-function', ['entity.name.function', 'support.function', 'meta.function-call']],
  ['--md-syn-tag', ['entity.name.tag', 'meta.tag']],
  ['--md-syn-attribute', ['entity.other.attribute-name']],
] as const satisfies readonly (readonly [keyof ThemeTokens, readonly string[]])[]

/** 代码块里 front matter 之类不该被染色：注释斜体是唯一保留的字体样式。 */
const ITALIC_SCOPES = new Set(['comment', 'punctuation.definition.comment'])

/**
 * @param tokens 任意 token 集合（组合根传 `ResolvedTheme.tokens`；可只有一部分 key）
 * @param name Shiki 主题名，需唯一（同一 highlighter 里 light/dark 各一个）
 * @param type 明暗；Shiki 主题注册的 `type` 字段（影响它给缺少规则的 scope 兜底取色），不影响传入的 token
 */
export function tokensToShikiTheme(
  tokens: Readonly<Record<string, string>> = tokensFor('light'),
  name = 'md-studio',
  type: 'light' | 'dark' = 'light',
): ShikiThemeRegistration {
  const fallback = tokensFor('light')
  const pick = (token: keyof ThemeTokens): string => tokens[token] ?? fallback[token]

  const settings: ShikiThemeRule[] = [
    {
      settings: { foreground: pick('--md-fg') },
    },
  ]

  for (const [token, scopes] of SHIKI_SCOPE_GROUPS) {
    const foreground = pick(token)
    const fontStyle = scopes.some((scope) => ITALIC_SCOPES.has(scope)) ? 2 : 0
    settings.push({ scope: [...scopes], settings: { foreground, fontStyle } })
  }

  return {
    name,
    type,
    colors: {
      'editor.background': pick('--md-code-block-bg'),
      'editor.foreground': pick('--md-fg'),
    },
    settings,
  }
}
