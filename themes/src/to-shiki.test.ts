import { describe, expect, it } from 'vitest'
import {
  SHIKI_SCOPE_GROUPS,
  tokensToShikiTheme,
  type ShikiThemeRule,
} from './to-shiki'
import { dark, light, TOKEN_NAMES, type ThemeTokens } from './tokens'

const fore = (rule: ShikiThemeRule): string => rule.settings.foreground ?? ''

describe('tokensToShikiTheme', () => {
  it('产出 Shiki ThemeRegistration 形状：name / type / colors / settings', () => {
    const theme = tokensToShikiTheme(light, 'md-studio-light', 'light')
    expect(theme.name).toBe('md-studio-light')
    expect(theme.type).toBe('light')
    expect(Object.keys(theme.colors).sort()).toEqual(['editor.background', 'editor.foreground'])
    expect(theme.colors['editor.background']).toBe(light['--md-code-block-bg'])
    expect(theme.colors['editor.foreground']).toBe(light['--md-fg'])
    // 第一条是无 scope 的默认前景，Shiki 用它兜住未命中任何规则的 token
    expect(theme.settings[0]?.scope).toBeUndefined()
    expect(theme.settings[0]?.settings.foreground).toBe(light['--md-fg'])
  })

  it('每个 --md-syn-* token 都有规则，且颜色逐字来自 token', () => {
    const theme = tokensToShikiTheme(light, 'md-studio-light', 'light')
    const byToken = new Map<string, string>()
    for (const [token, scopes] of SHIKI_SCOPE_GROUPS) {
      const rule = theme.settings.find(
        (entry) =>
          Array.isArray(entry.scope) &&
          entry.scope.length === scopes.length &&
          entry.scope.every((scope, index) => scope === scopes[index]),
      )
      expect(rule, `${token} 没有对应规则`).toBeDefined()
      byToken.set(token, fore(rule!))
    }
    // 12 个语法色 token 全部被消费，且值逐字等于 token（没有中间色板）
    const synTokens = TOKEN_NAMES.filter((name) => name.startsWith('--md-syn-'))
    expect(synTokens.length).toBe(12)
    for (const token of synTokens) {
      expect(byToken.get(token), `${token} 未映射`).toBe(light[token as keyof ThemeTokens])
    }
  })

  it('light / dark 两套 token 产出不同配色，但键集与结构完全一致', () => {
    const lightTheme = tokensToShikiTheme(light, 'md-studio-light', 'light')
    const darkTheme = tokensToShikiTheme(dark, 'md-studio-dark', 'dark')
    expect(darkTheme.type).toBe('dark')
    expect(darkTheme.settings.map((rule) => rule.scope)).toEqual(
      lightTheme.settings.map((rule) => rule.scope),
    )
    expect(darkTheme.settings.length).toBe(lightTheme.settings.length)
    // 至少关键字/字符串色在两套主题间必须不同，否则等于主题没生效
    const keywordOf = (theme: typeof lightTheme): string =>
      fore(
        theme.settings.find(
          (rule) => Array.isArray(rule.scope) && rule.scope.includes('keyword'),
        )!,
      )
    expect(keywordOf(darkTheme)).not.toBe(keywordOf(lightTheme))
    for (const token of TOKEN_NAMES.filter((name) => name.startsWith('--md-syn-'))) {
      expect(darkTheme.settings.some((rule) => fore(rule) === dark[token as keyof ThemeTokens]))
        .toBe(true)
    }
  })

  it('缺 key 时回落亮色 token，不抛错（组合根只传一部分 token 也能用）', () => {
    const theme = tokensToShikiTheme({ '--md-syn-keyword': '#123456' }, 'partial', 'light')
    expect(theme.colors['editor.background']).toBe(light['--md-code-block-bg'])
    const keyword = theme.settings.find(
      (rule) => Array.isArray(rule.scope) && rule.scope.includes('keyword'),
    )
    expect(fore(keyword!)).toBe('#123456')
  })

  it('注释带斜体，其余 scope 不设字体样式（导出物与编辑期观感一致）', () => {
    const theme = tokensToShikiTheme(light, 'md-studio-light', 'light')
    for (const rule of theme.settings.slice(1)) {
      const isComment = String(rule.scope).includes('comment')
      expect(rule.settings.fontStyle).toBe(isComment ? 2 : 0)
    }
  })
})
