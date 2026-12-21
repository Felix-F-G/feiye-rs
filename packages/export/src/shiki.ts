/**
 * 默认 Shiki 高亮器（导出侧；ADR-0003 第 5 条、ADR-0005 §3.3）。
 *
 * 只在**主窗口渲染层导出链 / Node** 里用，且 `import('shiki')` 是动态的：不进首屏闭包（ADR-0003 修订节），
 * 文档里没有代码块时连 oniguruma wasm 都不加载。编辑期高亮归 CM6 语言包（DESIGN §4.1），
 * 两者不共用实现；但**配色共用一套 token**：主题由 `tokensToShikiTheme()` 从 CSS 变量生成，
 * 不写死 GitHub 配色，否则编辑期与导出物两套颜色。
 */
import { tokensFor, tokensToShikiTheme, type ShikiThemeRegistration } from '@md-studio/themes'
import type { CodeHighlighter } from './types'

/** 只描述我用到的方法，避免 export 的类型面被 shiki 版本细节绑死。 */
interface ShikiHighlighter {
  codeToHtml(code: string, options: Record<string, unknown>): string
  loadLanguage(language: string): Promise<unknown>
  getLoadedLanguages(): readonly string[]
}

export interface ShikiHighlighterOptions {
  /** 文档主题模式：决定默认配色来自亮色还是暗色 token（默认 `light`）。 */
  readonly mode?: 'light' | 'dark'
  /**
   * 直接指定主题：Shiki 内置主题名（`'github-light'`）或 `tokensToShikiTheme()` 产出的对象。
   * 缺省按 `mode` 从 token 生成。
   */
  readonly theme?: string | ShikiThemeRegistration
}

/**
 * 常见别名 → Shiki 语言 id。别名不映射时 Shiki 会抛错，整块降级成纯文本，
 * 虽然不致命但会丢掉高亮；这几个是最常撞上的。
 */
const LANG_ALIASES: Readonly<Record<string, string>> = {
  js: 'javascript',
  jsx: 'jsx',
  ts: 'typescript',
  tsx: 'tsx',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  yml: 'yaml',
  md: 'markdown',
  'c++': 'cpp',
  'c#': 'csharp',
  cs: 'csharp',
  html: 'html',
  text: 'text',
  txt: 'text',
  plaintext: 'text',
  '': 'text',
}

function normalizeLang(lang: string): string {
  const key = lang.trim().toLowerCase()
  return LANG_ALIASES[key] ?? key
}

export function createShikiHighlighter(options: ShikiHighlighterOptions = {}): CodeHighlighter {
  const mode = options.mode ?? 'light'
  const theme =
    options.theme ?? tokensToShikiTheme(tokensFor(mode), `md-studio-${mode}`, mode)

  // 单飞：并发导出共享一次初始化，失败后下次重试（不缓存 rejected promise）。
  let init: Promise<ShikiHighlighter> | null = null

  const load = async (): Promise<ShikiHighlighter> => {
    if (init === null) {
      init = (async () => {
        const shiki = await import('shiki')
        // 主题对象来自 `tokensToShikiTheme()`：结构兼容 `ThemeRegistration`，但两边类型各写各的
        // （themes 是叶包、不 import shiki 运行时），所以这里只按用到的形状收一次。
        const createHighlighter = shiki.createHighlighter as unknown as (options: {
          readonly themes: readonly unknown[]
          readonly langs: readonly string[]
        }) => Promise<ShikiHighlighter>
        return createHighlighter({
          // 语言按需加载：导出只碰文档里实际出现的语言，不给整篇文档背全套语法。
          themes: [theme],
          langs: [],
        })
      })()
      init.catch(() => {
        init = null
      })
    }
    return init
  }

  return {
    async highlight(code, { lang }) {
      const highlighter = await load()
      const language = normalizeLang(lang)
      if (!highlighter.getLoadedLanguages().includes(language)) {
        // 未知语言交给 Shiki 抛错 → walk 降级纯文本；`text` 是内置的，永远在。
        await highlighter.loadLanguage(language)
      }
      // 单主题 + 内联样式（`defaultColor` 保持默认）：导出物靠 `<pre style>` 自己成色，
      // 不再补 `--shiki-light/dark` 变量与切换 CSS：ADR-0005 修订把导出定为单主题内联色。
      return highlighter.codeToHtml(code, { lang: language, theme })
    },
  }
}
