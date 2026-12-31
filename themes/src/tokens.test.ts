/**
 * token 单源的守门测试（ADR-0005）。
 *
 * 钉三件事，任何一件松掉，编辑期与导出期就会各走一套颜色：
 * 1. `light.css` / `dark.css` 与 `tokens.ts` 完全同步（生成物不许手改）；
 * 2. 手写的 CSS（base/widgets/print）里不出现颜色字面量，只许 `var(--md-*)`；
 * 3. `widgets` 的 `THEME_FALLBACK` 与 light 套的度量值一致（两处不许漂）；
 * 4. `themes/` 下每个 `.css` 里出现的 `var(--md-*)` 名字都必须是 `tokens.ts` 的真 token
 *    （ADR-0005 修订后 CSS 不写内置兜底，名字写错没有兜底值遮着，必须当场红）。
 *
 * 改 token 后重写生成物：
 *   UPDATE_THEME_CSS=1 pnpm --filter @md-studio/themes check:tokens
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  SHELL_PLATFORM_TOKENS,
  SHELL_TOKEN_NAMES,
  SHELL_TOKENS,
  STYLE_MODE_TOKENS,
  STYLE_TOKEN_NAMES,
  STYLE_TOKENS,
  TOKENS,
  TOKEN_NAMES,
  tokensFor,
} from './tokens'
import { GENERATED_HEADER, tokensToCss } from './to-css'
import { MERMAID_THEME_KEYS, tokensToMermaidTheme } from './to-mermaid'

const THEMES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_DIR = join(THEMES_DIR, '..')
const UPDATE = process.env.UPDATE_THEME_CSS === '1'

/** 生成物比对：忽略行尾与末尾空行，避免 CRLF 把测试弄红。 */
function stable(text: string): string {
  return text.replace(/\r\n/g, '\n').trimEnd()
}

function syncGenerated(file: string, expected: string): void {
  const path = join(THEMES_DIR, file)
  if (UPDATE) {
    writeFileSync(path, expected)
    return
  }
  expect(stable(readFileSync(path, 'utf8')), `${file} 与 tokens.ts 不同步`).toBe(stable(expected))
}

/** 颜色字面量：手写 CSS 里出现任何一个就说明有 token 没走单源。 */
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|lab|lch)\(/

/** 交叉段全文逐字节钉死（M1-255）：值＝styles.css 1.4.3 两段原值，归并不改观感。 */
const CELL_LIGHT = [
  'html[data-style="outlook"]:not([data-theme="dark"]) {',
  '  --shell-line: #e0dcd3;',
  '  --shell-edge: #d5cfc3;',
  '}',
].join('\n')
const CELL_DARK = [
  'html[data-style="outlook"][data-theme="dark"] {',
  '  --shell-card-bg: #201f1d;',
  '  --shell-edge: #5f5a52;',
  '  --md-active-line-bg: #2a2825;',
  '  --shell-shadow-1: 0 2px 8px rgb(0 0 0 / 24%);',
  '  --shell-shadow-2: 0 12px 28px rgb(0 0 0 / 36%);',
  '  --shell-shadow-3: 0 6px 22px rgb(0 0 0 / 30%);',
  '  --shell-shadow-4: 0 10px 30px rgb(0 0 0 / 40%);',
  '}',
].join('\n')

describe('tokens 定义', () => {
  it('名字不重复、两套键集完全一致、值非空且能安全写进 CSS', () => {
    expect(new Set(TOKEN_NAMES).size).toBe(TOKEN_NAMES.length)
    for (const mode of ['light', 'dark'] as const) {
      const tokens = tokensFor(mode)
      expect(Object.keys(tokens).sort()).toEqual([...TOKEN_NAMES].sort())
      for (const name of TOKEN_NAMES) {
        const value = tokens[name]
        expect(value.length, `${mode} ${name} 为空`).toBeGreaterThan(0)
        expect(value, `${mode} ${name} 含 CSS 语法字符`).not.toMatch(/[;{}]/)
      }
    }
  })

  it('度量 token 是 JS 能直接 parseFloat 的数值（占位高度靠它算）', () => {
    const light = tokensFor('light')
    expect(Number.parseFloat(light['--md-line-height'])).toBeGreaterThan(0)
    expect(Number.parseFloat(light['--md-font-size'])).toBeGreaterThan(0)
    expect(Number.parseFloat(light['--md-block-gap'])).toBeGreaterThan(0)
  })
})

describe('生成的 light.css / dark.css', () => {
  it('light.css 只含 :root mode 段＋形状段＋明格交叉段＋mac 亮段（不含暗色 mode 段／暗格交叉段）', () => {
    // 编辑期生成物带外壳组（M1-0）、形状轴两段（M1-248）与交叉段（M1-255，includeStyle）；
    // 导出侧默认形态的零泄漏由下方专门钉守。
    // m1-300 平台段：mac 亮／暗两格只进编辑期生成物（includePlatform 默认 false，导出内联零变化）。
    const css = tokensToCss(TOKENS, {
      only: 'light',
      includeShell: true,
      includeStyle: true,
      includePlatform: true,
      includeEyeCare: true,
    })
    expect(css).toContain(':root {')
    // 交叉段明格在 :not([data-theme="dark"]) 里合法出现，故暗色 mode 段的守卫收窄到块形态。
    expect(css).not.toContain('[data-theme="dark"] {')
    expect(css).not.toContain('html[data-theme')
    expect(css, '明格交叉段（M1-255）').toContain(CELL_LIGHT)
    expect(css, '暗格交叉段不得进 light.css').not.toContain(CELL_DARK)
    syncGenerated('light.css', css)
  })

  it('dark.css 只含 [data-theme="dark"] mode 段＋形状段＋暗格交叉段＋mac 暗段（不含 :root 段／明格交叉段）', () => {
    const css = tokensToCss(TOKENS, {
      only: 'dark',
      includeShell: true,
      includeStyle: true,
      includePlatform: true,
      includeEyeCare: true,
    })
    expect(css).toContain('[data-theme="dark"] {')
    expect(css).not.toContain(':root {')
    expect(css, '暗格交叉段（M1-255）').toContain(CELL_DARK)
    expect(css, '明格交叉段不得进 dark.css').not.toContain(CELL_LIGHT)
    // mac 亮段带 `:not([data-theme="dark"])`，故 dark.css 里 `:not(` 只剩这一处形态；
    // 断言收窄为「不得出现 mac 亮段选择器」，不再是「全文不含 :not(」。
    expect(css, 'mac 亮段不得进 dark.css').not.toContain(
      'html[data-platform="mac"]:not([data-theme="dark"])',
    )
    syncGenerated('dark.css', css)
  })

  it('默认产出两段（导出侧内联时用这一形态）', () => {
    const css = tokensToCss()
    expect(css).toContain(':root {')
    expect(css).toContain('[data-theme="dark"] {')
    expect(css).toContain(GENERATED_HEADER)
  })

  it('每个 token 都落进两个文件，没有漏写（文档组 + 外壳组）', () => {
    for (const file of ['light.css', 'dark.css'] as const) {
      const css = readFileSync(join(THEMES_DIR, file), 'utf8')
      for (const name of [...TOKEN_NAMES, ...SHELL_TOKEN_NAMES]) {
        expect(css, `${file} 缺 ${name}`).toContain(`${name}:`)
      }
    }
  })
})

describe('手写 CSS 不含颜色字面量', () => {
  for (const file of ['base.css', 'widgets.css', 'print.css'] as const) {
    it(`${file} 只用 var(--md-*)`, () => {
      const css = readFileSync(join(THEMES_DIR, file), 'utf8')
      // 注释里允许写说明性文字，先剥掉 `/* … *\/`
      const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
      expect(stripped.match(COLOR_LITERAL), `${file} 出现颜色字面量`).toBeNull()
    })
  }
})

describe('块 widget 间距进 border-box（M1-23）', () => {
  // CM6 量高取 getBoundingClientRect().height（border-box），margin 不进高度图：
  // `.md-widget--block` 用 margin 给块间距时，视觉间隙在「图外」，按高度图解析的
  // 点击/右键系统性向下偏、逐块累计（M1-23 根因）。改 padding 后间隙成为盒子的
  // 一部分、随高度图一起量；可见间距数值不变，仍走 var(--md-block-gap)。
  const readWidgetsCss = (): string => readFileSync(join(THEMES_DIR, 'widgets.css'), 'utf8')

  it('.md-widget--block 的块间距用 padding-block 给，不再用 margin-block', () => {
    const rule = readWidgetsCss().match(/^\.md-widget--block\s*\{[^}]*\}/m)
    expect(rule, 'widgets.css 里找不到 .md-widget--block 规则').not.toBeNull()
    expect(rule![0]).toContain('padding-block: var(--md-block-gap')
    expect(rule![0], '块间距改回 margin-block 就会复发 M1-23 的点击偏移').not.toContain(
      'margin-block',
    )
  })

  it('相邻两块 widget 间距仍是 16px：后者把上间距让给前者的下间距', () => {
    // 旧 margin 相邻会塌缩（两块相邻时间距取 max，16px）；padding 不塌缩，会翻成
    // 32px——相邻选择器复刻塌缩后的数值，让位规则必须与主规则同在。
    const rule = readWidgetsCss().match(/^\.md-widget--block \+ \.md-widget--block\s*\{[^}]*\}/m)
    expect(rule, '缺相邻让位规则，两块相邻的 block widget 间距会翻倍').not.toBeNull()
    expect(rule![0]).toContain('padding-block-start: 0')
  })

  // 同病灶的两处补漏（Chief 2026-11-15 令）：.md-footnotes / .md-toc 挂 .cm-content
  // 顶层，margin 画出来的间隙同样在 CM6 高度图外。编辑期用 `.cm-content >` 覆盖成
  // padding（间隙进盒子、随高度图量）；导出面没有高度图，margin 塌缩机制原样保留。
  const EDITING_OVERRIDE = /\.cm-content > \.md-(footnotes|toc)\s*\{[^}]*\}/

  it('.md-footnotes 编辑期上间隙走 padding（导出面 margin 机制不动）', () => {
    const css = readWidgetsCss()
    const override = css.match(EDITING_OVERRIDE)
    expect(override, '缺 .cm-content > .md-footnotes 编辑期覆盖').not.toBeNull()
    expect(override![0]).toContain('padding-block-start: calc(var(--md-block-gap) * 2)')
    expect(override![0], '编辑期 margin 不清零会与 padding 叠成 64px').toContain('margin-block-start: 0')
  })

  it('.md-footnotes li 末项间距进 section 盒子（编辑期 padding 化）', () => {
    // 末 li 的 margin-end 沿 ol→section 一路塌缩出去，section rect 不含这 8px——
    // 与块 widget 同一逃逸路径；padding 不塌缩，间隙留在 section 内随高度图量。
    const css = readWidgetsCss()
    const override = css.match(/\.cm-content \.md-footnotes li\s*\{[^}]*\}/)
    expect(override, '缺 .cm-content .md-footnotes li 编辑期覆盖').not.toBeNull()
    expect(override![0]).toContain('padding-block-end: calc(var(--md-block-gap) / 2)')
    expect(override![0], '编辑期 li margin 不清零会与 padding 叠成 16px').toContain('margin-block-end: 0')
  })

  it('.md-toc 编辑期下间隙走 padding（导出面 margin 机制不动）', () => {
    const css = readWidgetsCss()
    const override = css.match(/\.cm-content > \.md-toc\s*\{[^}]*\}/)
    expect(override, '缺 .cm-content > .md-toc 编辑期覆盖').not.toBeNull()
    expect(override![0]).toContain('padding-block-end: var(--md-block-gap)')
    expect(override![0], '编辑期 margin 不清零会与 padding 叠成 32px').toContain('margin-block-end: 0')
  })
})

describe('image 块级 tile 间距账（M1-69）', () => {
  // M1-69 把独占段图片升格为块级 widget，tile 壳自动挂 .md-widget--block（registry
  // instance 按实布局给 placement 类）——间隙单源仍是壳 padding（M1-23 机制），
  // image 不需要自己的块级间距规则。账面：image 块级＝壳覆盖，零新 CSS 值。
  const readWidgetsCss = (): string => readFileSync(join(THEMES_DIR, 'widgets.css'), 'utf8')

  it('.md-image 零垂直 margin：块级 tile 间隙单源在壳 padding，行内形态不许 img 自带行高', () => {
    // 块级壳有 :first-child/:last-child 归零兜底；行内壳（.md-widget--inline）没有
    // ——img 一旦自带 margin-block，块级 tile 间隙变双源、行内形态直接改段落行高。
    const rule = readWidgetsCss().match(/^\.md-image\s*\{[^}]*\}/m)
    expect(rule, 'widgets.css 里找不到 .md-image 规则').not.toBeNull()
    expect(rule![0]).not.toContain('margin-block')
  })
})

describe('image 占位盒（M1-146）', () => {
  const readWidgetsCss = (): string => readFileSync(join(THEMES_DIR, 'widgets.css'), 'utf8')

  it('加载占位盒外观与 mermaid 骨架同一套 token，不新增值', () => {
    // 高度由 registry 按估算函数写进行内 style（DESIGN §1.7 同法），这里只管外观
    const rule = readWidgetsCss().match(/\.md-widget--image\[data-md-image-loading\]\s*\{[^}]*\}/)
    expect(rule, 'widgets.css 里找不到图片占位盒规则').not.toBeNull()
    expect(rule![0]).toContain('var(--md-skeleton)')
    expect(rule![0]).toContain('var(--md-skeleton-shine)')
    expect(rule![0]).toContain('var(--md-image-radius)')
  })

  it('减少动态偏好下占位盒不闪（与骨架共用一条媒体查询）', () => {
    const css = readWidgetsCss()
    expect(css).toMatch(
      /\.md-diagram__skeleton,\s*\.md-widget--image\[data-md-image-loading\]\s*\{[^}]*animation:\s*none/,
    )
  })
})

describe('手写 CSS 引用的 token 名都必须存在', () => {
  // 兜底值会把「token 名写错」藏成「颜色差一档」；themes 是 token 单源、`tokensToCss()`
  // 每次全量输出，缺 token 只可能是 bug，所以这里不许有未知名字。
  const VAR_REFERENCE = /var\(\s*(--md-[a-z0-9-]+)\s*[,)]/g
  const cssFiles = readdirSync(THEMES_DIR)
    .filter((name) => name.endsWith('.css'))
    .sort()

  it('扫到了 CSS 文件（防止过滤条件写空、测试假绿）', () => {
    expect(cssFiles).toContain('widgets.css')
    expect(cssFiles.length).toBeGreaterThanOrEqual(3)
  })

  for (const file of cssFiles) {
    it(`${file} 里每个 var(--md-*) 都在 tokens.ts 定义`, () => {
      // 注释里允许写说明性名字，先剥掉 `/* … */`
      const css = readFileSync(join(THEMES_DIR, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      const used = new Set([...css.matchAll(VAR_REFERENCE)].map((match) => match[1]!))
      // 允许集合＝形态组＋形状轴组：形状轴（M1-248 的 `--md-quote-radius`／
      // `--md-table-radius` 等）也是 tokens.ts 的真键，与形态组一起写进 light/dark.css
      //（`html[data-style]` 块）。本用例守的是「名字写错当场红」，不是「只能引形态组」。
      const declared = new Set<string>([...TOKEN_NAMES, ...STYLE_TOKEN_NAMES])
      const unknown = [...used].filter((name) => !declared.has(name))
      expect(unknown, `${file} 引用了 tokens.ts 里不存在的 token`).toEqual([])
      // 形状轴只在 `html[data-style]` 下定义：手写 CSS（base/widgets/print）同时服务
      // 导出与打印，那两条腿不挂 data-style，引用形状轴 token 必须自带兜底，
      // 否则拿到的就是无效值（1.4.0 圆角接进 widgets.css 时立的规矩）。
      const shapeNames = new Set<string>(STYLE_TOKEN_NAMES)
      const withoutFallback = [...used].filter(
        (name) =>
          shapeNames.has(name) &&
          !new RegExp(`var\\(\\s*${name}\\s*,`).test(css),
      )
      expect(withoutFallback, `${file} 引用了形状轴 token 却没写兜底`).toEqual([])
    })
  }
})

describe('外壳令牌组（--shell-*，M1-0 两层模型）', () => {
  it('名字不重复、与文档组不相交、两套键集一致、值非空且能安全写进 CSS', () => {
    expect(new Set(SHELL_TOKEN_NAMES).size).toBe(SHELL_TOKEN_NAMES.length)
    // 前缀红线：外壳组一律 --shell-，与 --md-* 文档组无碰撞（两层模型的语义边界）。
    for (const name of SHELL_TOKEN_NAMES) expect(name).toMatch(/^--shell-/)
    const all = new Set([...TOKEN_NAMES, ...SHELL_TOKEN_NAMES])
    expect(all.size).toBe(TOKEN_NAMES.length + SHELL_TOKEN_NAMES.length)
    for (const mode of ['light', 'dark'] as const) {
      const tokens = SHELL_TOKENS[mode]
      expect(Object.keys(tokens).sort()).toEqual([...SHELL_TOKEN_NAMES].sort())
      for (const name of SHELL_TOKEN_NAMES) {
        const value = tokens[name]
        expect(value.length, `${mode} ${name} 为空`).toBeGreaterThan(0)
        expect(value, `${mode} ${name} 含 CSS 语法字符`).not.toMatch(/[;{}]/)
      }
    }
  })

  it('--shell-accent 派生自 --md-link-fg（Lead 更正令：不写字面色副本、不引用不存在的键）', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(SHELL_TOKENS[mode]['--shell-accent']).toBe('var(--md-link-fg)')
    }
  })

  it('--shell-mica-* 两键（M1-6）：solid 降级底派生 --md-bg-subtle 零字面副本，overlay 是它的 color-mix 半透明叠加', () => {
    // solid：pre-22H2 降级 / 浏览器 / 预览包的侧栏底，与现状 --md-bg-subtle 逐值同源
    //   （票面验收「文档面色值不变」的构造保证）；overlay：Mica 激活时顶栏/侧栏/tabs
    //   的半透明叠加，62% 为初值、真机清单 A 节调。亮暗同式，色相由派生源随主题自动切换。
    for (const mode of ['light', 'dark'] as const) {
      expect(SHELL_TOKENS[mode]['--shell-mica-solid']).toBe('var(--md-bg-subtle)')
      expect(SHELL_TOKENS[mode]['--shell-mica-overlay']).toBe(
        'color-mix(in srgb, var(--md-bg-subtle) 62%, transparent)',
      )
    }
  })

  it('导出侧默认形态零泄漏：tokensToCss() 不含任何 --shell-* 键', () => {
    // 导出模板内联的是 tokensToCss 默认形态（render-document 走 tokensFor），
    // 外壳键构造性进不了导出变量闭环——票面验收「外壳 Fluent 令牌零泄漏进导出物」的机械化。
    const css = tokensToCss()
    for (const name of SHELL_TOKEN_NAMES) expect(css).not.toContain(`${name}:`)
  })
})

describe('Mermaid 主题映射', () => {
  it('字段集固定且每个字段都有值', () => {
    expect(new Set(MERMAID_THEME_KEYS).size).toBe(MERMAID_THEME_KEYS.length)
    for (const key of MERMAID_THEME_KEYS) expect(MERMAID_THEME_KEYS).toContain(key)
    const theme = tokensToMermaidTheme(tokensFor('light'))
    expect(Object.keys(theme).sort()).toEqual([...MERMAID_THEME_KEYS].sort())
    for (const key of MERMAID_THEME_KEYS) expect(theme[key].length).toBeGreaterThan(0)
  })

  it('亮暗两套确实不同（否则切主题图表不变色）', () => {
    const light = tokensToMermaidTheme(tokensFor('light'))
    const dark = tokensToMermaidTheme(tokensFor('dark'))
    expect(dark.background).not.toBe(light.background)
    expect(dark.textColor).not.toBe(light.textColor)
  })

  it('缺 key 的输入回落到 light 套，不出现空串', () => {
    const theme = tokensToMermaidTheme({ '--md-fg': 'red' })
    expect(theme.textColor).toBe(tokensFor('light')['--md-mermaid-fg'])
  })

  it('fontFamily/fontSize 消费 --md-mermaid-font-* 本名（M0-47 重指向钉）', () => {
    // M0-47：fontFamily/fontSize 从通用 --md-font-* 重指向 --md-mermaid-font-*，
    // token 单源的 mermaid 字体项从孤儿变消费。此钉锁住「重指向不许回退」。
    const theme = tokensToMermaidTheme({
      '--md-mermaid-font-family': 'Alpha, serif',
      '--md-mermaid-font-size': '21px',
    })
    expect(theme.fontFamily).toBe('Alpha, serif')
    expect(theme.fontSize).toBe('21px')
  })
})

/** WCAG 相对亮度。 */
function luminance(hex: string): number {
  const channels = hex
    .replace('#', '')
    .match(/../g)!
    .map((pair) => Number.parseInt(pair, 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
}

function contrastRatio(foreground: string, background: string): number {
  const [hi, lo] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  return (hi! + 0.05) / (lo! + 0.05)
}

describe('对比度：WCAG AA（正文 4.5:1）', () => {
  const PAIRS = [
    ['正文', '--md-fg', '--md-bg'],
    ['高亮', '--md-fg', '--md-highlight-bg'],
    ['行内代码', '--md-fg', '--md-inline-code-bg'],
    ['代码块', '--md-fg', '--md-code-block-bg'],
    ['链接', '--md-link-fg', '--md-bg'],
    ['引用文字', '--md-quote-fg', '--md-bg'],
    ['次要文字', '--md-fg-muted', '--md-bg'],
  ] as const

  for (const mode of ['light', 'dark'] as const) {
    for (const [label, fg, bg] of PAIRS) {
      it(`${mode} ${label} ≥ 4.5`, () => {
        const tokens = tokensFor(mode)
        expect(contrastRatio(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5)
      })
    }
  }
})

describe('对比度：强调色（WCAG AA 非文本 3:1）', () => {
  for (const mode of ['light', 'dark'] as const) {
    it(`${mode} 强调色 vs 背景 ≥ 3`, () => {
      const tokens = tokensFor(mode)
      expect(contrastRatio(tokens['--md-accent'], tokens['--md-bg'])).toBeGreaterThanOrEqual(3)
    })
  }
})

describe('widgets 的 THEME_FALLBACK 与 token 同值', () => {
  it('metrics.ts 的兜底数字来自 light 套（两处不许漂）', () => {
    const source = readFileSync(
      join(REPO_DIR, 'packages/widgets/src/registry/metrics.ts'),
      'utf8',
    )
    const line = source.split('\n').find((l) => l.includes('THEME_FALLBACK: ThemeMetrics'))
    expect(line).toBeDefined()
    const numbers = (line ?? '').match(/:\s*([0-9.]+)/g) ?? []
    const [lineHeight, fontSize, blockGap] = numbers.map((n) => Number(n.replace(':', '').trim()))
    const light = tokensFor('light')
    expect(lineHeight).toBe(Number.parseFloat(light['--md-line-height']))
    expect(fontSize).toBe(Number.parseFloat(light['--md-font-size']))
    expect(blockGap).toBe(Number.parseFloat(light['--md-block-gap']))
  })
})

describe('全 token 消费钉：有定义就要有人消费（M0-46）', () => {
  // M0-46 票面「防漂移钉」：token 在单源里定义了值，就必须在四个消费域至少一处被引用，
  // 否则就是 `--md-bg` 那类「烤进 :root 却无人消费」的潜伏缺口。域与口径（立票时实物核讫）：
  // 1. structural 三表（base/widgets/print.css）：`var(--md-*)` 引用；
  // 2. editor-core theme.ts：`var()` 引用（h1-h6 走 `--md-h${level}-size` 动态拼名，
  //    字面匹配不到——那六个由域 1 的 base.css 覆盖）；
  // 3. to-shiki / to-mermaid：裸 token 名映射（Shiki/Mermaid 只吃 JS 对象，不吃 var()）；
  // 4. 外壳 styles.css：`var()` 引用。
  // 名字尾加 (?![a-z0-9-])：--md-bg 不许被 --md-bg-subtle 顶替。TS 源剥块注释与行首行注释、
  // CSS 剥块注释（与上面「不含颜色字面量」同口径），防「注释里提了名字」造成假绿。
  const NAME_TAIL = '(?![a-z0-9-])'
  const stripTs = (text: string): string =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  const stripCss = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '')

  const DOMAINS = [
    {
      label: 'structural 三表（var()）',
      kind: 'var' as const,
      files: ['base.css', 'widgets.css', 'print.css'].map((file) => join(THEMES_DIR, file)),
      strip: stripCss,
    },
    {
      label: 'editor-core theme.ts（var()）',
      kind: 'var' as const,
      files: [join(REPO_DIR, 'packages/editor-core/src/theme.ts')],
      strip: stripTs,
    },
    {
      label: 'Shiki/Mermaid 烘焙（裸名）',
      kind: 'bare' as const,
      files: [join(THEMES_DIR, 'src/to-shiki.ts'), join(THEMES_DIR, 'src/to-mermaid.ts')],
      strip: stripTs,
    },
    {
      label: '外壳 styles.css（var()）',
      kind: 'var' as const,
      files: [join(REPO_DIR, 'apps/desktop/src/styles.css')],
      strip: stripCss,
    },
  ]

  const sources = DOMAINS.map((domain) => ({
    label: domain.label,
    kind: domain.kind,
    texts: domain.files.map((path) => ({ path, text: domain.strip(readFileSync(path, 'utf8')) })),
  }))

  // M0-46 待消费白名单：token 先落、消费后落时的过渡名单（「登记＝有票号」纪律：无票号的条目不许挂）。
  // M1-229 `--editor-measure` 的消费行已由 Host 落库（styles.css 的 `.cm-content` max-width＋水平居中），
  // 2026-11-28 按 Chief 令清空；此后常驻空集，再挂条目必须带票号。
  const PENDING_CONSUMPTION: ReadonlySet<string> = new Set([])

  it('四个消费域都读到非空源（路径写错当场红，不许假绿）', () => {
    for (const domain of sources) {
      for (const file of domain.texts) {
        expect(file.text.length, `${domain.label} ${file.path} 读空了`).toBeGreaterThan(0)
      }
    }
  })

  it('每个 token 都在至少一个消费域被引用（孤儿即红）', () => {
    const orphans: string[] = []
    for (const name of TOKEN_NAMES) {
      if (PENDING_CONSUMPTION.has(name)) continue
      const consumed = sources.some((domain) =>
        domain.texts.some((file) =>
          new RegExp(`${domain.kind === 'var' ? 'var\\(\\s*' : ''}${name}${NAME_TAIL}`).test(
            file.text,
          ),
        ),
      )
      if (!consumed) orphans.push(name)
    }
    expect(
      orphans,
      '以下 token 有定义但四个消费域（structural 三表 / editor-core theme.ts / to-shiki·to-mermaid / 外壳 styles.css）' +
        `都无引用——「有值无人消费」病灶（M0-46 同类）：\n  ${orphans.join('\n  ')}`,
    ).toEqual([])
  })

  it('待消费白名单只挂 TOKEN_NAMES 里真存在的键（消费落库即摘，白名单不许腐化）', () => {
    const unknown = [...PENDING_CONSUMPTION].filter(
      (name) => !(TOKEN_NAMES as readonly string[]).includes(name),
    )
    expect(unknown, '白名单出现不在 TOKEN_NAMES 的键——token 改名/删除时必须同步摘条目').toEqual([])
  })
})

describe('块图导出壳间距（M1-73）', () => {
  // 编辑期块 tile＝.md-widget--block 壳 padding-block: var(--md-block-gap)（widgets.css，
  // M1-23 padding 化——CM6 高度图语义，导出面不复用）；导出壳 p.md-image-block 走普通
  // margin（塌缩在导出面本就是对的工具），数值同源 var(--md-block-gap)，两端可见间距 16/16。
  it('p.md-image-block 的块间距用 margin-block var(--md-block-gap)；img 本体不加 margin', () => {
    const css = readFileSync(join(THEMES_DIR, 'base.css'), 'utf8')
    const rule = css.match(/p\.md-image-block\s*\{[^}]*\}/m)
    expect(rule, 'base.css 里找不到 p.md-image-block 规则').not.toBeNull()
    expect(rule![0]).toContain('margin-block: var(--md-block-gap')
    const imgRule = css.match(/img\s*\{[^}]*\}/m)
    expect(imgRule, 'base.css 里找不到 img 规则').not.toBeNull()
    expect(imgRule![0], 'margin 加在 img 上会破 .md-image 零 margin 钉测（efaf88a）').not.toContain(
      'margin',
    )
  })
})

describe('形状轴两段（M1-248，html[data-style]）', () => {
  const on = tokensToCss(TOKENS, { includeStyle: true })
  const off = tokensToCss(TOKENS)

  function styleBlock(style: 'settings' | 'outlook' | 'mac'): string {
    const match = on.match(new RegExp(`html\\[data-style="${style}"\\] \\{[\\s\\S]*?\\n\\}`))
    return match?.[0] ?? ''
  }

  it('includeStyle:true 输出形状两段，段内键并集逐键＝STYLE_TOKEN_NAMES（含新增 7 键）', () => {
    for (const style of ['settings', 'outlook', 'mac'] as const) {
      const b = styleBlock(style)
      expect(b, `缺 html[data-style="${style}"] 段`).not.toBe('')
      const keys = [...b.matchAll(/^ {2}(--[a-z0-9-]+):/gm)].map((m) => m[1])
      expect(keys).toEqual([...STYLE_TOKEN_NAMES])
    }
  })

  it('形状段无 # 绝对色值（color-mix() 派生不算）', () => {
    for (const style of ['settings', 'outlook'] as const) {
      expect(styleBlock(style)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })

  it('v3 §2.2「两套完全一致」清单键不入形状段', () => {
    const unified = [
      '--shell-font-size-2xs',
      '--shell-font-size-xs',
      '--shell-font-size-sm',
      '--shell-font-size-md',
      '--shell-font-size-lg',
      '--shell-space-1',
      '--shell-space-2',
      '--shell-space-3',
      '--shell-space-4',
      '--shell-space-5',
      '--shell-space-6',
      '--shell-space-7',
      '--shell-hit-target-min',
      '--shell-duration-fast',
      '--shell-duration-normal',
      '--shell-duration-slow',
      '--shell-ease-standard',
      '--shell-focus-ring',
      '--shell-accent',
      '--shell-bg-mid',
      '--md-bg',
      '--md-bg-subtle',
      '--md-border',
      '--md-divider',
      '--md-fg',
      '--md-font-size',
      '--md-block-gap',
      '--md-code-block-bg',
      '--shell-breakpoint-narrow',
    ]
    for (const style of ['settings', 'outlook', 'mac'] as const) {
      const b = styleBlock(style)
      for (const name of unified) {
        expect(b, `${name} 不该出现在 ${style} 形状段`).not.toContain(`${name}:`)
      }
    }
  })

  it('拼接恒等式：includeStyle:true ≡ 不带该选项的输出 ＋ 形状段 ＋ 交叉段（拼接序机核）', () => {
    const s = styleBlock('settings')
    const o = styleBlock('outlook')
    const m = styleBlock('mac')
    // 交叉段（M1-255）排在形状段之后、按表序（settings→outlook→mac × 明→暗，空格跳过）。
    // R7-6 2.1.0：新增 mac 形状段 + mac 明/暗交叉段（在 outlook 两段之后）。
    const MAC_LIGHT = /html\[data-style="mac"\]:not\(\[data-theme="dark"\]\) \{[\s\S]*?\n\}/.exec(on)?.[0] ?? ''
    const MAC_DARK = /html\[data-style="mac"\]\[data-theme="dark"\] \{[\s\S]*?\n\}/.exec(on)?.[0] ?? ''
    expect(on).toBe(
      `${off.trimEnd()}\n\n${s}\n\n${o}\n\n${m}\n\n${CELL_LIGHT}\n\n${CELL_DARK}\n\n${MAC_LIGHT}\n\n${MAC_DARK}\n`,
    )
  })

  it('默认 tokensToCss() 不含形状段（导出内联零变化）', () => {
    expect(off).not.toContain('data-style')
  })

  it('STYLE_TOKENS 两套键集一致、值非空且无 CSS 语法字符', () => {
    for (const style of ['settings', 'outlook'] as const) {
      expect(Object.keys(STYLE_TOKENS[style]).sort()).toEqual([...STYLE_TOKEN_NAMES].sort())
      for (const name of STYLE_TOKEN_NAMES) {
        const value = STYLE_TOKENS[style][name]
        expect(value.length, `${style} ${name} 为空`).toBeGreaterThan(0)
        expect(value, `${style} ${name} 含 CSS 语法字符`).not.toMatch(/[;{}]/)
      }
    }
  })
})

describe('模式×风格颜色单元格（M1-255 阶段二，交叉段）', () => {
  const on = tokensToCss(TOKENS, { includeStyle: true })
  const off = tokensToCss(TOKENS)

  function escapeRe(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }

  function cellBlock(style: 'settings' | 'outlook', mode: 'light' | 'dark'): string {
    const selector =
      mode === 'light'
        ? `html[data-style="${style}"]:not([data-theme="dark"])`
        : `html[data-style="${style}"][data-theme="dark"]`
    return on.match(new RegExp(`${escapeRe(selector)} \\{[\\s\\S]*?\\n\\}`))?.[0] ?? ''
  }

  it('默认输出不含交叉段（导出内联零变化；includeStyle 默认 false）', () => {
    expect(off).not.toContain(':not(')
    expect(off).not.toContain('data-style')
  })

  it('交叉段键值逐条＝STYLE_MODE_TOKENS（表与生成面不许漂，段内不得有多余键）', () => {
    for (const style of ['settings', 'outlook'] as const) {
      for (const mode of ['light', 'dark'] as const) {
        const cell = STYLE_MODE_TOKENS[style][mode]
        const keys = Object.keys(cell)
        if (keys.length === 0) {
          expect(cellBlock(style, mode), `${style}/${mode} 空格不该产出段`).toBe('')
          continue
        }
        const seg = cellBlock(style, mode)
        expect(seg, `缺 ${style}/${mode} 交叉段`).not.toBe('')
        const segKeys = [...seg.matchAll(/^ {2}(--[a-z0-9-]+):/gm)].map((m) => m[1])
        expect(segKeys).toEqual(keys)
        for (const name of keys) {
          expect(seg).toContain(`  ${name}: ${cell[name]};`)
        }
      }
    }
  })

  it('明暗交叉段逐字节钉死（值＝styles.css 1.4.3 两段，归并不改观感）', () => {
    expect(cellBlock('outlook', 'light')).toBe(CELL_LIGHT)
    expect(cellBlock('outlook', 'dark')).toBe(CELL_DARK)
  })
})

// —— m1-300：平台轴（mac 的 hairline／圆角／双层阴影，`html[data-platform="mac"]`）——

describe('平台轴两段（m1-300，html[data-platform]）', () => {
  const on = tokensToCss(TOKENS, { includeStyle: true, includePlatform: true })
  const off = tokensToCss()

  /** 平台段选择器：亮段带 `:not([data-theme="dark"])`，与交叉亮段同为 0,2,1。 */
  const MAC_LIGHT_SELECTOR = 'html[data-platform="mac"]:not([data-theme="dark"])'
  const MAC_DARK_SELECTOR = 'html[data-platform="mac"][data-theme="dark"]'

  function platformBlock(mode: 'light' | 'dark'): string {
    const selector = mode === 'light' ? MAC_LIGHT_SELECTOR : MAC_DARK_SELECTOR
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return on.match(new RegExp(`${escaped} \\{[\\s\\S]*?\\n\\}`))?.[0] ?? ''
  }

  it('亮段取值：hairline 两键同值 7% 黑、圆角 6／10、pill 999、阴影 1 含 0.5px 与 6%', () => {
    const seg = platformBlock('light')
    expect(seg, '缺 mac 亮段').not.toBe('')
    expect(seg).toContain('  --shell-line: rgba(0, 0, 0, 0.07);')
    expect(seg).toContain('  --shell-edge: rgba(0, 0, 0, 0.07);')
    expect(seg).toContain('  --shell-radius-md: 6px;')
    expect(seg).toContain('  --shell-radius-lg: 10px;')
    expect(seg).toContain('  --shell-radius-pill: 999px;')
    expect(seg).toContain('  --shell-shadow-1: 0 0 0 0.5px var(--shell-line), 0 1px 2px rgb(0 0 0 / 6%);')
    expect(seg).toContain('6%')
  })

  it('暗段取值：hairline 7.5% 白、阴影 alpha 45%、选择器带 [data-theme="dark"]', () => {
    const seg = platformBlock('dark')
    expect(seg, '缺 mac 暗段').not.toBe('')
    expect(seg).toContain('  --shell-line: rgba(255, 255, 255, 0.075);')
    expect(seg).toContain('  --shell-edge: rgba(255, 255, 255, 0.075);')
    expect(seg).toContain('  --shell-shadow-1: 0 0 0 0.5px var(--shell-line), 0 1px 2px rgb(0 0 0 / 45%);')
    expect(seg).toContain('45%')
  })

  it('段序：mac 亮段在交叉亮段之后、mac 暗段在交叉暗段之后（同档靠文件序压）', () => {
    expect(on.indexOf(MAC_LIGHT_SELECTOR)).toBeGreaterThan(on.indexOf(CELL_LIGHT))
    expect(on.indexOf(MAC_DARK_SELECTOR)).toBeGreaterThan(on.indexOf(CELL_DARK))
    expect(on.indexOf(MAC_LIGHT_SELECTOR)).toBeLessThan(on.indexOf(MAC_DARK_SELECTOR))
  })

  it('mac 段键名集合＝SHELL_PLATFORM_TOKENS.mac 键集，且不含任何 --md-* 文档面键', () => {
    for (const mode of ['light', 'dark'] as const) {
      const seg = platformBlock(mode)
      const keys = [...seg.matchAll(/^ {2}(--[a-z0-9-]+):/gm)].map((m) => m[1])
      expect(keys).toEqual(Object.keys(SHELL_PLATFORM_TOKENS.mac[mode]))
      for (const key of keys) {
        expect(key, `${mode} 段混进文档面键`).not.toMatch(/^--md-/)
      }
    }
  })

  it('mac 段只覆写既有键名（不新造 --mac-* 前缀，消费侧不用写两套）', () => {
    // 「既有键」＝形状段键 ∪ 外壳组键 ∪ 交叉段键：`--shell-line`／`--shell-edge` 两键只在
    // 交叉段里定义过（styles.css 1.4.3 收口过来的），形状段与外壳组都没有它们。
    const existing = new Set<string>([
      ...STYLE_TOKEN_NAMES,
      ...SHELL_TOKEN_NAMES,
      ...Object.values(STYLE_MODE_TOKENS).flatMap((cell) => [
        ...Object.keys(cell.light),
        ...Object.keys(cell.dark),
      ]),
    ])
    for (const mode of ['light', 'dark'] as const) {
      for (const key of Object.keys(SHELL_PLATFORM_TOKENS.mac[mode])) {
        expect(key).not.toMatch(/^--mac-/)
        expect(existing.has(key), `${key} 不是既有键`).toBe(true)
      }
    }
  })

  it('默认输出不含平台段（导出内联零变化；includePlatform 默认 false）', () => {
    expect(off).not.toContain('data-platform')
  })

  it('win 是缺省：不传 includePlatform 时两段都不产出，既有 win 值不受影响', () => {
    const withStyleOnly = tokensToCss(TOKENS, { includeStyle: true })
    expect(withStyleOnly).not.toContain('data-platform')
    // 交叉段与形状段逐字节等于旧形态（平台段是纯追加，不重排既有段）。
    expect(withStyleOnly).toContain(CELL_LIGHT)
    expect(withStyleOnly).toContain(CELL_DARK)
  })
})

// —— m1-298：macOS 字体落点（栈序本身是可机读的；真机 computed style 不在容器判）——

/** CSS font-family 栈拆成族名序列：去引号、压空白，下标即命中优先级。 */
function fontStack(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim().replace(/^['"]|['"]$/g, '').trim())
    .filter((part) => part.length > 0)
}

/** 命中模拟：给定这台机器装了哪些族，按栈序取第一个装了的（末尾通用族按装了算）。 */
function firstHit(stack: readonly string[], available: ReadonlySet<string>): string {
  const hit = stack.find((family) => available.has(family))
  if (hit === undefined) {
    throw new Error(`栈里一个都没命中：${stack.join(' → ')}`)
  }
  return hit
}

/** 生成物里某个 token 的整行值（去标点后的裸值），用于逐字比 token 单源。 */
function generatedValue(file: string, name: string): string {
  const css = readFileSync(join(THEMES_DIR, file), 'utf8')
  const match = css.match(new RegExp(`^\\s*${name}:\\s*(.+);$`, 'm'))
  if (match === null) {
    throw new Error(`${file} 里没有 ${name}`)
  }
  return match[1].trim()
}

/** macOS 上系统自带、无需用户安装的族（含两枚通用族兜底）。 */
const MAC_FAMILIES = new Set([
  '-apple-system',
  'BlinkMacSystemFont',
  'Menlo',
  'Monaco',
  'SF Mono',
  'PingFang SC',
  'Hiragino Sans GB',
  'Helvetica Neue',
  'Arial',
  'system-ui',
  'sans-serif',
  'monospace',
  'serif',
])

/** Windows 11 预装族（Cascadia Code 随 Windows Terminal，不保证在，故分两套模拟）。 */
const WIN_FAMILIES_BASE = new Set([
  'Consolas',
  'Segoe UI Variable Text',
  'Segoe UI Variable',
  'Segoe UI',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'Courier New',
  'Arial',
  'sans-serif',
  'monospace',
  'serif',
])

const monoStack = (): string[] => fontStack(TOKENS.light['--md-mono-font-family'])
const shellStack = (): string[] => fontStack(SHELL_TOKENS.light['--shell-font-family'])

describe('macOS 字体栈（m1-298）', () => {
  it('等宽栈：Menlo／Monaco 在栈内且先于 Courier New', () => {
    const stack = monoStack()
    expect(stack).toContain('Menlo')
    expect(stack).toContain('Monaco')
    expect(stack.indexOf('Menlo')).toBeLessThan(stack.indexOf('Courier New'))
    expect(stack.indexOf('Monaco')).toBeLessThan(stack.indexOf('Courier New'))
  })

  it('外壳栈：-apple-system／BlinkMacSystemFont／PingFang SC 前置且先于 Segoe', () => {
    const stack = shellStack()
    for (const family of ['-apple-system', 'BlinkMacSystemFont', 'PingFang SC']) {
      expect(stack, `缺 ${family}`).toContain(family)
    }
    expect(stack.indexOf('-apple-system')).toBeLessThan(stack.indexOf('Segoe UI Variable Text'))
    expect(stack.indexOf('PingFang SC')).toBeLessThan(stack.indexOf('Segoe UI Variable Text'))
  })

  it('macOS 命中：等宽落 Menlo（不是 Courier New），外壳落 -apple-system（不是通用 sans-serif）', () => {
    const mono = firstHit(monoStack(), MAC_FAMILIES)
    expect(mono).toBe('Menlo')
    expect(mono).not.toBe('Courier New')

    const shell = firstHit(shellStack(), MAC_FAMILIES)
    expect(shell).toBe('-apple-system')
    expect(shell).not.toBe('sans-serif')
  })

  it('Windows 命中顺序不变：等宽仍落 Cascadia Code／Consolas，外壳仍落 Segoe 系', () => {
    // 无 Cascadia Code 的机器（最常见）：等宽Consolas、外壳 Segoe UI Variable Text。
    expect(firstHit(monoStack(), WIN_FAMILIES_BASE)).toBe('Consolas')
    expect(firstHit(shellStack(), WIN_FAMILIES_BASE)).toBe('Segoe UI Variable Text')

    // 有 Cascadia Code 的机器：等宽仍先吃它，mac 新增族一个都不许插到它前面。
    const withCascadia = new Set(['Cascadia Code', ...WIN_FAMILIES_BASE])
    expect(firstHit(monoStack(), withCascadia)).toBe('Cascadia Code')
    expect(monoStack().indexOf('Cascadia Code')).toBe(0)
  })

  it('light.css / dark.css 与 token 逐字同源（三处单源一串，不许漂移）', () => {
    for (const file of ['light.css', 'dark.css'] as const) {
      expect(generatedValue(file, '--shell-font-family')).toBe(
        SHELL_TOKENS.light['--shell-font-family'],
      )
      expect(generatedValue(file, '--md-mono-font-family')).toBe(
        TOKENS.light['--md-mono-font-family'],
      )
    }
    // 亮暗两套外壳共用一个值：暗色单独写一份就是双源。
    expect(SHELL_TOKENS.dark['--shell-font-family']).toBe(
      SHELL_TOKENS.light['--shell-font-family'],
    )
  })
})

/**
 * R3-18（锋哥 2026-12-23 拍板 B）：导出 HTML 屏幕态版心 = 编辑器同款 `--editor-measure`
 * （默认 40em）居中 + padding；只作用导出页 `.md-document`，不碰 `.md-html` 沙箱/编辑期。
 * 旧 1.12.2 导出屏幕态全宽（`base.css` 与旧仓逐字节相同）——B 新口径。
 * 打印/PDF 仍由 print.css 的 `@media print { .md-document { max-width:none } }` 压回全宽。
 */
describe('R3-18 导出屏幕态版心（@media screen .md-document）', () => {
  const base = readFileSync(join(THEMES_DIR, 'base.css'), 'utf8')
  const print = readFileSync(join(THEMES_DIR, 'print.css'), 'utf8')
  // 取含 `.md-document` 版心的那个 @media screen 块（base.css 另有一个 `.md-export` 铺底块；
  // 注释已剥，避免误命中说明文字）
  const screenBlock = (() => {
    const stripped = base.replace(/\/\*[\s\S]*?\*\//g, '')
    const blocks: string[] = []
    let searchFrom = 0
    for (;;) {
      const start = stripped.indexOf('@media screen {', searchFrom)
      if (start < 0) break
      let depth = 0
      let end = -1
      for (let i = stripped.indexOf('{', start); i < stripped.length; i += 1) {
        if (stripped[i] === '{') depth += 1
        else if (stripped[i] === '}') {
          depth -= 1
          if (depth === 0) {
            end = i
            break
          }
        }
      }
      if (end < 0) break
      blocks.push(stripped.slice(start, end + 1))
      searchFrom = end + 1
    }
    return blocks.find((block) => /\.md-document\s*\{/.test(block)) ?? ''
  })()

  it('base.css 有屏幕态 .md-document 版心规则：max-width 取 --editor-measure、居中、padding', () => {
    expect(screenBlock, 'base.css 缺 @media screen 段').not.toBe('')
    expect(screenBlock).toMatch(/\.md-document\s*\{[^}]*max-width:\s*var\(--editor-measure\s*,\s*40em\)/)
    expect(screenBlock).toMatch(/\.md-document\s*\{[^}]*margin-inline:\s*auto/)
    expect(screenBlock).toMatch(/\.md-document\s*\{[^}]*padding-block:\s*2em/)
    expect(screenBlock).toMatch(/\.md-document\s*\{[^}]*padding-inline:\s*1\.5em/)
  })

  it('只限域导出页：不出现 .md-html / .cm-* / 裸 body 的版心规则（编辑期与 HTML 沙箱不受影响）', () => {
    const block = screenBlock.replace(/\/\*[\s\S]*?\*\//g, '')
    // 剥掉 @media screen 外壳，只看内部规则：版心声明所在规则块的选择器必须是 .md-document
    // （可带 .md-export 前缀，但不含 .md-html/.cm-/裸 body）
    const inner = block.replace(/^@media\s+screen\s*\{/, '').replace(/\}\s*$/, '')
    const rules = [...inner.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({
      selector: (m[1] ?? '').trim(),
      body: m[2] ?? '',
    }))
    const measureRules = rules.filter((rule) => /max-width|margin-inline|padding-(block|inline)/.test(rule.body))
    expect(measureRules.length).toBeGreaterThan(0)
    for (const rule of measureRules) {
      expect(rule.selector).toContain('.md-document')
      expect(rule.selector).not.toContain('.md-html')
      expect(rule.selector).not.toMatch(/\.cm-/)
      expect(rule.selector).not.toMatch(/(^|,\s*)body(\s|,|$)/)
    }
  })

  it('打印不变：print.css 的 @media print .md-document 仍 max-width:none 且排进打印段', () => {
    const strippedPrint = print.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(strippedPrint).toMatch(/@media print\s*\{[\s\S]*\.md-document\s*\{[^}]*max-width:\s*none/)
    // 屏幕规则在 print.css 之前拼进产物（base → widgets → print）时最后命中的是 print 的 max-width:none
    expect(strippedPrint.indexOf('@media print')).toBeGreaterThanOrEqual(0)
  })
})
