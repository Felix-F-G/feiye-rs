/**
 * 主题 token 单源（ADR-0005）。
 *
 * 这里定义的 CSS 变量是全项目唯一颜色/度量来源：
 * - 编辑期：`themes/light.css`、`themes/dark.css`（由本文件生成）供 CM6 与 widget 使用；
 * - 导出期：同一批变量 + `themes/base.css` 即「导出主题」（`@md-studio/export` 内联）；
 * - Mermaid：`themes/src/to-mermaid.ts` 把 `--md-mermaid-*` 映射成 `themeVariables`；
 * - Shiki：`--md-syn-*` 为 M0-12 的 Shiki 主题预留（编辑期不用 Shiki，导出必须用）。
 * - 外壳（`--shell-*`，M1-0 两层模型，ued.md §1）：与文档面同文件同源生成，但**不并入**
 *   `TOKEN_NAMES`/`TOKENS`/`tokensFor`——导出侧只走 `tokensFor`，构造性拿不到外壳键
 *   （导出变量闭环零泄漏）；编辑期由 `light.css`/`dark.css` 的外壳生成段
 *   （`tokensToCss(…, { includeShell: true })`）携带，消费方是外壳 `styles.css`。
 *
 * 键名直接带 `--md-` 前缀，这样 `ThemeTokens` 可直接当 `ResolvedTheme.tokens`
 * （`Readonly<Record<string, string>>`）传给 widget 组合根，不必再做一层翻译。
 * 例外：`--editor-measure`（M1-229）照 Chief 令字面、无 `--md-` 前缀，键名以令为准。
 *
 * 改 token 的步骤：改这里 → `UPDATE_THEME_CSS=1 pnpm --filter @md-studio/themes check:tokens`
 * 重写 `light.css`/`dark.css` → 同步 `themes/README.md` 的取值表 → 跑 `pnpm check`。
 */

/** 全部 token 名，顺序即生成 CSS 的书写顺序（light/dark 完全一致）。 */
export const TOKEN_NAMES = [
  // —— 字体与版心 ——
  '--md-font-family',
  '--md-mono-font-family',
  '--md-math-font-family',
  '--md-font-size',
  '--md-line-height',
  '--md-block-gap',
  // —— 正文 measure（M1-229：`.cm-content` 的 max-width＋水平居中，Host styles.css 消费；
  //    键名照 Chief 令字面、无 --md- 前缀，本清单唯一的登记例外） ——
  '--editor-measure',
  // —— 编辑期空行高度（M0-40：styles.css 的空行规则只 var() 消费） ——
  '--md-blank-line-height',
  // —— 打字机余量（M1-95：editor-core theme.ts 类门 padding 消费；vh 按窗口解析，非 scroller 高） ——
  '--md-typewriter-margin',
  // —— 基础色 ——
  '--md-fg',
  '--md-bg',
  // 抬升表面（M1-193：非模态浮层面板底，高于正文一档；暗色值与 hover 同值、语义另立）
  '--md-bg-raised',
  '--md-fg-muted',
  '--md-border',
  // —— 装饰分隔线（M1-179：与控件边界拆两支；装饰支可淡，控件支守 3:1） ——
  '--md-divider',
  '--md-bg-subtle',
  // —— 悬停层（M1-166：设计规范 v0 §1.2／G1；此前 styles.css 三处消费、0 定义，
  //    三处各自回退中性灰——与产品色无关、亮暗同强度，悬停态在主题里没有颜色） ——
  '--md-bg-hover',
  // —— 浮层遮罩（M1-196：模态背景压暗；亮暗同值） ——
  '--md-scrim',
  '--md-link-fg',
  '--md-link-decoration',
  '--md-accent',
  '--md-caret',
  '--md-selection-bg',
  '--md-highlight-bg',
  '--md-active-line-bg',
  '--md-line-padding-inline',
  // —— 标题 ——
  '--md-heading-weight',
  '--md-heading-line-height',
  '--md-heading-space-before',
  '--md-heading-space-after',
  '--md-h1-size',
  '--md-h2-size',
  '--md-h3-size',
  '--md-h4-size',
  '--md-h5-size',
  '--md-h6-size',
  // —— 上标／下标（M1-287；编辑期 `.cm-md-*` 与导出 `.md-*` 共用同一组几何值）——
  '--md-sup-size',
  '--md-sup-offset',
  '--md-sub-size',
  '--md-sub-offset',
  // —— 引用与列表 ——
  '--md-quote-border-width',
  '--md-quote-border',
  '--md-quote-padding',
  '--md-quote-fg',
  '--md-quote-bg',
  '--md-list-indent',
  // —— 列表与引用标记（M0-18：marker widget 风格；选择器在 widgets.css） ——
  '--md-marker-fg',
  '--md-marker-gap',
  '--md-marker-ordered-width',
  // —— 代码 ——
  '--md-code-font-size',
  '--md-code-radius',
  '--md-code-block-bg',
  '--md-code-block-padding-inline',
  '--md-code-block-padding-block',
  '--md-inline-code-bg',
  '--md-code-lang-size',
  '--md-code-lang-shadow',
  '--md-strong-weight',
  // —— 表格（M0-15 冻结：名字不改） ——
  '--md-space-1',
  '--md-space-2',
  '--md-table-width',
  '--md-table-border-width',
  '--md-table-head-weight',
  '--md-table-cell-min-width',
  // 表格圆角：基础值＝平铺风口径，也就是导出实际渲染值（结构表里的 fallback 同是 0）；
  // 卡片风由 STYLE_TOKENS.outlook 压成 10px。它被 widgets.css 的 var() 消费，须在 :root 有定义。
  '--md-table-radius',
  // —— widget：图片 ——
  '--md-image-radius',
  // —— widget：公式 ——
  '--md-math-block-bg',
  // —— widget：图表骨架与错误 ——
  '--md-skeleton',
  '--md-skeleton-shine',
  '--md-danger',
  '--md-danger-bg',
  // —— 语法高亮（Shiki，M0-12 消费） ——
  '--md-syn-comment',
  '--md-syn-keyword',
  '--md-syn-string',
  '--md-syn-number',
  '--md-syn-function',
  '--md-syn-type',
  '--md-syn-variable',
  '--md-syn-constant',
  '--md-syn-operator',
  '--md-syn-punctuation',
  '--md-syn-tag',
  '--md-syn-attribute',
  // —— Mermaid 主题变量（to-mermaid.ts 消费） ——
  '--md-mermaid-bg',
  '--md-mermaid-fg',
  '--md-mermaid-primary',
  '--md-mermaid-primary-fg',
  '--md-mermaid-secondary',
  '--md-mermaid-tertiary',
  '--md-mermaid-line',
  '--md-mermaid-edge-label-bg',
  '--md-mermaid-note-bg',
  '--md-mermaid-note-fg',
  '--md-mermaid-font-family',
  '--md-mermaid-font-size',
  // —— 打印（M0-9） ——
  '--md-print-margin',
  '--md-print-font-size',
] as const

export type TokenName = (typeof TOKEN_NAMES)[number]

/** Token 集合：键是 CSS 变量名（含 `--md-` 前缀；例外 `--editor-measure` 照 M1-229 令字面），值是 CSS 值。 */
export type ThemeTokens = Readonly<Record<TokenName, string>>

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", sans-serif'
// m1-298：Menlo／Monaco 是 macOS 系统自带等宽族，插在 Windows 三族之后——Windows 侧
// 照旧先命中 Cascadia Code／Consolas，mac 侧不再落到 Courier New。
const MONO_FONT_FAMILY =
  '"Cascadia Code", "Consolas", "JetBrains Mono", "Menlo", "Monaco", "Courier New", monospace'
const MATH_FONT_FAMILY = '"Latin Modern Math", "Cambria Math", "STIX Two Math", serif'

/** 亮色主题（默认；`<html>` 无 `data-theme` 即此套）。 */
export const light = {
  '--md-font-family': FONT_FAMILY,
  '--md-mono-font-family': MONO_FONT_FAMILY,
  '--md-math-font-family': MATH_FONT_FAMILY,
  '--md-font-size': '16px',
  '--md-line-height': '1.8',
  '--md-block-gap': '16px',
  '--editor-measure': '40em',
  '--md-blank-line-height': '12px',
  '--md-typewriter-margin': '50vh',

  '--md-fg': '#2b2a27',
  '--md-bg': '#faf9f7',
  '--md-bg-raised': '#faf9f7',
  '--md-fg-muted': '#6e6c66',
  '--md-border': '#7a7566',
  '--md-divider': '#bbb7ae',
  '--md-bg-subtle': '#f1efeb',
  '--md-bg-hover': '#eae7e0',
  '--md-scrim': 'rgb(0 0 0 / 40%)',
  '--md-link-fg': '#3d6a8f',
  '--md-link-decoration': 'underline',
  '--md-accent': '#3d6a8f',
  '--md-caret': '#2b2a27',
  '--md-selection-bg': '#dbd6cd',
  '--md-highlight-bg': '#f6e27a',
  '--md-active-line-bg': '#f1efeb',
  '--md-line-padding-inline': '6px',

  '--md-heading-weight': '700',
  '--md-heading-line-height': '1.3',
  '--md-heading-space-before': '1.2em',
  '--md-heading-space-after': '0.5em',
  '--md-h1-size': '1.9em',
  '--md-h2-size': '1.55em',
  '--md-h3-size': '1.3em',
  '--md-h4-size': '1.15em',
  '--md-h5-size': '1.05em',
  '--md-h6-size': '1em',

  // 上标／下标（M1-287）。两处 em 基准不同，别混：
  // - `-size` 相对**正文字号**：0.75em（16px 正文 → 12px）。
  // - `-offset` 相对**缩小后的自身字号**（0.75em 元素的 1em ＝ 12px）：
  //   上标 0.5em ＝ 上移 6px（＝正文 0.375em）、下标 -0.2em ＝ 下移 2.4px（＝正文 0.15em）。
  //   取显式长度而不用 `super`/`sub` 关键字，是因为关键字由字体 OS/2 度量决定、随字体漂移。
  // 亮暗同值：几何量，与配色无关（深色下观感已实测复核，见 design-lab/sup-sub-1.9/）。
  '--md-sup-size': '0.75em',
  '--md-sup-offset': '0.5em',
  '--md-sub-size': '0.75em',
  '--md-sub-offset': '-0.2em',

  '--md-quote-border-width': '4px',
  '--md-quote-border': '#c9c6bf',
  '--md-quote-padding': '1em',
  '--md-quote-fg': '#5d5b55',
  '--md-quote-bg': 'transparent',
  '--md-list-indent': '1.6em',

  '--md-marker-fg': '#6e6c66',
  '--md-marker-gap': '0.5em',
  '--md-marker-ordered-width': '2.2em',

  '--md-code-font-size': '0.875em',
  '--md-code-radius': '6px',
  '--md-code-block-bg': '#f1efeb',
  '--md-code-block-padding-inline': '1em',
  '--md-code-block-padding-block': '0.75em',
  '--md-inline-code-bg': '#eceae5',
  // 语言徽章两键：editor-core theme.ts 现役 fallback 原值收编（Core 2026-11-14 键覆盖核对报缺，全仓原无定义）；
  // 明暗同值，零值变化；徽章阴影对齐 shadow-2、字号并入梯度属观感调整，冻结后走票。
  '--md-code-lang-size': '11px',
  '--md-code-lang-shadow': '0 4px 12px rgba(0, 0, 0, 0.18)',
  '--md-strong-weight': '600',

  '--md-space-1': '4px',
  '--md-space-2': '8px',
  '--md-table-width': '100%',
  '--md-table-border-width': '1px',
  '--md-table-head-weight': '600',
  '--md-table-cell-min-width': '3.5em',
  '--md-table-radius': '0',

  '--md-image-radius': '4px',
  '--md-math-block-bg': 'transparent',
  '--md-skeleton': '#e7e4df',
  '--md-skeleton-shine': '#f1efeb',
  '--md-danger': '#cf222e',
  '--md-danger-bg': '#ffebe9',

  '--md-syn-comment': '#6e6c66',
  '--md-syn-keyword': '#cf222e',
  '--md-syn-string': '#0a3069',
  '--md-syn-number': '#0550ae',
  '--md-syn-function': '#7f4cde',
  '--md-syn-type': '#953800',
  '--md-syn-variable': '#953800',
  '--md-syn-constant': '#0550ae',
  '--md-syn-operator': '#0550ae',
  '--md-syn-punctuation': '#2b2a27',
  '--md-syn-tag': '#116329',
  '--md-syn-attribute': '#0550ae',

  '--md-mermaid-bg': '#faf9f7',
  '--md-mermaid-fg': '#2b2a27',
  '--md-mermaid-primary': '#f1efeb',
  '--md-mermaid-primary-fg': '#2b2a27',
  '--md-mermaid-secondary': '#e8e5e0',
  '--md-mermaid-tertiary': '#f1efeb',
  '--md-mermaid-line': '#5d5b55',
  '--md-mermaid-edge-label-bg': '#faf9f7',
  '--md-mermaid-note-bg': '#fff8c5',
  '--md-mermaid-note-fg': '#2b2a27',
  '--md-mermaid-font-family': FONT_FAMILY,
  '--md-mermaid-font-size': '16px',

  '--md-print-margin': '20mm 18mm',
  '--md-print-font-size': '11pt',
} satisfies ThemeTokens

/** 暗色主题：`<html data-theme="dark">` 生效，键集与亮色完全一致。 */
export const dark = {
  '--md-font-family': FONT_FAMILY,
  '--md-mono-font-family': MONO_FONT_FAMILY,
  '--md-math-font-family': MATH_FONT_FAMILY,
  '--md-font-size': '16px',
  '--md-line-height': '1.8',
  '--md-block-gap': '16px',
  '--editor-measure': '40em',
  '--md-blank-line-height': '12px',
  '--md-typewriter-margin': '50vh',

  '--md-fg': '#d9d7d2',
  '--md-bg': '#1b1a18',
  '--md-bg-raised': '#2b2926',
  '--md-fg-muted': '#97948d',
  '--md-border': '#858175',
  '--md-divider': '#494741',
  '--md-bg-subtle': '#242320',
  '--md-bg-hover': '#2b2926',
  '--md-scrim': 'rgb(0 0 0 / 40%)',
  '--md-link-fg': '#7fa5c4',
  '--md-link-decoration': 'underline',
  '--md-accent': '#7fa5c4',
  '--md-caret': '#d9d7d2',
  '--md-selection-bg': '#5d5950',
  '--md-highlight-bg': '#5c4a1e',
  '--md-active-line-bg': '#242320',
  '--md-line-padding-inline': '6px',

  '--md-heading-weight': '700',
  '--md-heading-line-height': '1.3',
  '--md-heading-space-before': '1.2em',
  '--md-heading-space-after': '0.5em',
  '--md-h1-size': '1.9em',
  '--md-h2-size': '1.55em',
  '--md-h3-size': '1.3em',
  '--md-h4-size': '1.15em',
  '--md-h5-size': '1.05em',
  '--md-h6-size': '1em',

  // 上标／下标（M1-287）。两处 em 基准不同，别混：
  // - `-size` 相对**正文字号**：0.75em（16px 正文 → 12px）。
  // - `-offset` 相对**缩小后的自身字号**（0.75em 元素的 1em ＝ 12px）：
  //   上标 0.5em ＝ 上移 6px（＝正文 0.375em）、下标 -0.2em ＝ 下移 2.4px（＝正文 0.15em）。
  //   取显式长度而不用 `super`/`sub` 关键字，是因为关键字由字体 OS/2 度量决定、随字体漂移。
  // 亮暗同值：几何量，与配色无关（深色下观感已实测复核，见 design-lab/sup-sub-1.9/）。
  '--md-sup-size': '0.75em',
  '--md-sup-offset': '0.5em',
  '--md-sub-size': '0.75em',
  '--md-sub-offset': '-0.2em',

  '--md-quote-border-width': '4px',
  '--md-quote-border': '#45423c',
  '--md-quote-padding': '1em',
  '--md-quote-fg': '#a29f97',
  '--md-quote-bg': 'transparent',
  '--md-list-indent': '1.6em',

  '--md-marker-fg': '#97948d',
  '--md-marker-gap': '0.5em',
  '--md-marker-ordered-width': '2.2em',

  '--md-code-font-size': '0.875em',
  '--md-code-radius': '6px',
  '--md-code-block-bg': '#242320',
  '--md-code-block-padding-inline': '1em',
  '--md-code-block-padding-block': '0.75em',
  '--md-inline-code-bg': '#2d2b27',
  '--md-code-lang-size': '11px',
  '--md-code-lang-shadow': '0 4px 12px rgba(0, 0, 0, 0.18)',
  '--md-strong-weight': '600',

  '--md-space-1': '4px',
  '--md-space-2': '8px',
  '--md-table-width': '100%',
  '--md-table-border-width': '1px',
  '--md-table-head-weight': '600',
  '--md-table-cell-min-width': '3.5em',
  '--md-table-radius': '0',

  '--md-image-radius': '4px',
  '--md-math-block-bg': 'transparent',
  '--md-skeleton': '#2a2824',
  '--md-skeleton-shine': '#3a3833',
  '--md-danger': '#ff7b72',
  '--md-danger-bg': '#3d1c1c',

  '--md-syn-comment': '#97948d',
  '--md-syn-keyword': '#ff7b72',
  '--md-syn-string': '#a5d6ff',
  '--md-syn-number': '#79c0ff',
  '--md-syn-function': '#d2a8ff',
  '--md-syn-type': '#ffa657',
  '--md-syn-variable': '#ffa657',
  '--md-syn-constant': '#79c0ff',
  '--md-syn-operator': '#79c0ff',
  '--md-syn-punctuation': '#d9d7d2',
  '--md-syn-tag': '#7ee787',
  '--md-syn-attribute': '#79c0ff',

  '--md-mermaid-bg': '#1b1a18',
  '--md-mermaid-fg': '#d9d7d2',
  '--md-mermaid-primary': '#242320',
  '--md-mermaid-primary-fg': '#d9d7d2',
  '--md-mermaid-secondary': '#302e2a',
  '--md-mermaid-tertiary': '#242320',
  '--md-mermaid-line': '#a29f97',
  '--md-mermaid-edge-label-bg': '#1b1a18',
  '--md-mermaid-note-bg': '#4d3d00',
  '--md-mermaid-note-fg': '#d9d7d2',
  '--md-mermaid-font-family': FONT_FAMILY,
  '--md-mermaid-font-size': '16px',

  '--md-print-margin': '20mm 18mm',
  '--md-print-font-size': '11pt',
} satisfies ThemeTokens

/**
 * R7-6 2.1.0 护眼模式（暖纸配色）：只覆写颜色类 token；由 `to-css.ts` 在编辑期生成物里追加
 * `html[data-eye-care]`（亮）/`html[data-eye-care][data-theme="dark"]`（暗）两段。
 * **导出侧不消费**（导出仍走 light/dark，不把 PDF 发黄）。
 */
export const EYE_CARE_TOKENS: Readonly<
  Record<ThemeMode, Readonly<Record<string, string>>>
> = {
  light: {
    '--md-fg': '#3a3428',
    '--md-bg': '#f6f0df',
    '--md-bg-raised': '#fbf7ea',
    '--md-fg-muted': '#6f6754',
    '--md-border': '#8a7f66',
    '--md-divider': '#c9bea4',
    '--md-bg-subtle': '#efe8d3',
    '--md-bg-hover': '#e8e0c9',
    '--md-link-fg': '#4a6b4a',
    '--md-accent': '#4a6b4a',
    '--md-caret': '#3a3428',
    '--md-selection-bg': '#dcd2b6',
    '--md-highlight-bg': '#efe0a0',
    '--md-active-line-bg': '#efe8d3',
    '--shell-bg-mid': '#f3ecda',
    '--shell-line': '#d6ccb2',
    '--shell-edge': '#c9bea4',
    '--shell-card-bg': '#fbf7ea',
  },
  dark: {
    '--md-fg': '#ddd5c4',
    '--md-bg': '#1f1c15',
    '--md-bg-raised': '#2c281f',
    '--md-fg-muted': '#a69c84',
    '--md-border': '#8a7f66',
    '--md-divider': '#4f4937',
    '--md-bg-subtle': '#262218',
    '--md-bg-hover': '#2f2a1f',
    '--md-link-fg': '#a8c19a',
    '--md-accent': '#a8c19a',
    '--md-caret': '#ddd5c4',
    '--md-selection-bg': '#4f4830',
    '--md-highlight-bg': '#5c4a1e',
    '--md-active-line-bg': '#262218',
    '--shell-bg-mid': '#252118',
    '--shell-line': '#3d3829',
    '--shell-edge': '#4f4937',
    '--shell-card-bg': '#262218',
  },
}

/** 两套 token 的打包形态；`tokensToCss` 的默认输入。 */
export const TOKENS = { light, dark } as const

export type ThemeMode = keyof typeof TOKENS

/** 按模式取 token 套。 */
export function tokensFor(mode: ThemeMode): ThemeTokens {
  return TOKENS[mode]
}

// —— 外壳令牌组（--shell-*，M1-0：ued.md §1，Lead 2026-11-14 派发）——
//
// 值出自 ued.md §1（v0.2）；标「初值」的项实现段可改，改时回填 ued.md。
// --shell-accent 派生自 --md-link-fg（亮 #3d6a8f / 暗 #7fa5c4；色值 = Chief 2026-11-14 色板裁定·中性候选）——派生源由 Lead 2026-11-14 08:37 亲自指定（群内逐字，与 ued.md §1.1 同口径）；与 --md-accent 同值，此处取 link-fg 作单一派生源，不写字面色副本。

/** 外壳令牌名，顺序即生成 CSS 的外壳段书写顺序。与 TOKEN_NAMES 不相交，前缀一律 `--shell-`。 */
export const SHELL_TOKEN_NAMES = [
  // —— 颜色 ——
  '--shell-accent',
  '--shell-focus-ring', // 焦点视觉：2px solid accent；offset 1px 由消费侧写（ued.md §1.1）
  '--shell-warning', // 暗色 #f59e0b 为初值（Lead 2026-11-14 08:37 群内第 9 条指定）
  // M1-221：外壳两档的档2底——命令栏/标签条/状态栏三条同值消费（标题行仍 --md-bg-subtle）。
  '--shell-bg-mid',
  // M1-6 Mica 对（ued.md §4：Mica 只铺侧栏/顶栏/tabs 与窗口背景，绝不铺正文底）：
  // overlay = Mica 激活（html[data-mica='on']，main 侧 22H2 判定经桥下发）时的半透明叠加，
  // 62% 为初值、真机清单 A 节调；solid = 降级底（pre-22H2 / 浏览器 / 预览包），与现状
  // 侧栏底 --md-bg-subtle 逐值同源——消费处默认用 solid，「文档面色值不变」由构造保证。
  '--shell-mica-overlay',
  '--shell-mica-solid',
  // —— 字体与字号梯度 ——
  '--shell-font-family',
  '--shell-font-size-2xs',
  '--shell-font-size-xs',
  '--shell-font-size-sm',
  '--shell-font-size-md',
  '--shell-font-size-lg',
  // —— 间距栅格（4px 基准，ued.md §1.3；与文档面 --md-space-1/2 无键位冲突） ——
  '--shell-space-1',
  '--shell-space-2',
  '--shell-space-3',
  '--shell-space-4',
  '--shell-space-5',
  '--shell-space-6',
  '--shell-space-7',
  // —— 圆角（ued.md §1.4：大面 8px / 小控件 4px） ——
  '--shell-radius-sm',
  '--shell-radius-lg',
  // —— 层级阴影（ued.md §1.5，暗色加深） ——
  '--shell-shadow-1',
  '--shell-shadow-2',
  // —— 动效（ued.md §1.6 红线：只用于空间移动，不用于文字与布局） ——
  '--shell-duration-fast',
  '--shell-duration-normal',
  '--shell-duration-slow',
  '--shell-ease-standard',
  // —— 点击区与断点（ued.md §1.7） ——
  '--shell-hit-target-min',
  '--shell-breakpoint-narrow',
  // —— 层级阶梯（M1-242 条 5） ——
  // z-index 的**唯一取值来源**：样式里不许再写裸数字。层级按「平面」分层；同一层的兄弟
  // 浮层（应用菜单／溢出菜单／树右键菜单）靠产品规则互斥出现，不靠 DOM 顺序定谁在上。
  // 遮罩层硬约束：≥ 菜单层 +10（M1-242 条 5 验收格）。
  '--shell-z-raise', // 1：容器内抬升（侧栏吸顶头、空态层、标签条让位带）
  '--shell-z-overlay', // 2：正文上的轻浮层（查找面板）
  '--shell-z-control', // 10：控件自身抬升（侧栏叫回热区）
  '--shell-z-panel', // 20：常驻面板（设置）
  '--shell-z-menu', // 30：菜单面板（应用菜单／溢出菜单／树右键菜单）
  '--shell-z-scrim', // 40：导航遮罩（快速打开）＝菜单层 +10
  '--shell-z-dialog-scrim', // 50：必须回答的问话遮罩（关窗确认）
  '--shell-z-about', // 60：关于弹窗
  // —— 面板宽度两档（M1-242 条 11） ——
  // 「窄浮层／宽面板」两档口径：新增面板照这两档取，不另立像素。
  '--shell-panel-width-sm', // 窄：菜单类浮层
  '--shell-panel-width-md', // 宽：设置类面板
] as const

export type ShellTokenName = (typeof SHELL_TOKEN_NAMES)[number]

/** 外壳令牌集合：键是 CSS 变量名（含 `--shell-` 前缀），值是 CSS 值。 */
export type ShellThemeTokens = Readonly<Record<ShellTokenName, string>>

const SHELL_FONT_FAMILY =
  "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI Variable Text', 'Segoe UI Variable', 'Segoe UI', 'Microsoft YaHei UI', 'Microsoft YaHei', sans-serif"

/** 外壳亮色套（默认；`<html>` 无 `data-theme` 即此套）。 */
export const shellLight = {
  '--shell-accent': 'var(--md-link-fg)',
  '--shell-focus-ring': '2px solid var(--shell-accent)',
  '--shell-warning': '#884a04',
  '--shell-bg-mid': '#fefcf8',
  '--shell-mica-overlay': 'color-mix(in srgb, var(--md-bg-subtle) 62%, transparent)',
  '--shell-mica-solid': 'var(--md-bg-subtle)',
  '--shell-font-family': SHELL_FONT_FAMILY,
  '--shell-font-size-2xs': '11px',
  '--shell-font-size-xs': '12px',
  '--shell-font-size-sm': '13px',
  '--shell-font-size-md': '14px',
  '--shell-font-size-lg': '16px',
  '--shell-space-1': '4px',
  '--shell-space-2': '8px',
  '--shell-space-3': '12px',
  '--shell-space-4': '16px',
  '--shell-space-5': '24px',
  '--shell-space-6': '32px',
  '--shell-space-7': '48px',
  '--shell-radius-sm': '4px',
  '--shell-radius-lg': '8px',
  '--shell-shadow-1': '0 2px 8px rgb(0 0 0 / 14%)',
  '--shell-shadow-2': '0 12px 28px rgb(0 0 0 / 18%)',
  '--shell-duration-fast': '120ms',
  '--shell-duration-normal': '160ms',
  '--shell-duration-slow': '200ms',
  '--shell-ease-standard': 'cubic-bezier(0.8, 0, 0.2, 1)',
  '--shell-hit-target-min': '32px',
  '--shell-breakpoint-narrow': '900px',
  // M1-242 条 5／11：层级与面板宽两档亮暗同值（层级不是颜色，不随明暗变）。
  '--shell-z-raise': '1',
  '--shell-z-overlay': '2',
  '--shell-z-control': '10',
  '--shell-z-panel': '20',
  '--shell-z-menu': '30',
  '--shell-z-scrim': '40',
  '--shell-z-dialog-scrim': '50',
  '--shell-z-about': '60',
  '--shell-panel-width-sm': '232px',
  '--shell-panel-width-md': '320px',
} satisfies ShellThemeTokens

/** 外壳暗色套：键集与亮色完全一致；阴影按 ued.md §1.5 加深，warning 为更亮一档初值。 */
export const shellDark = {
  '--shell-accent': 'var(--md-link-fg)',
  '--shell-focus-ring': '2px solid var(--shell-accent)',
  '--shell-warning': '#f59e0b', // 亮 #884a04 的同族更亮档，暗底对比度更高（M1-171 定档：暗色不动）
  '--shell-bg-mid': '#33322f',
  '--shell-mica-overlay': 'color-mix(in srgb, var(--md-bg-subtle) 62%, transparent)',
  '--shell-mica-solid': 'var(--md-bg-subtle)',
  '--shell-font-family': SHELL_FONT_FAMILY,
  '--shell-font-size-2xs': '11px',
  '--shell-font-size-xs': '12px',
  '--shell-font-size-sm': '13px',
  '--shell-font-size-md': '14px',
  '--shell-font-size-lg': '16px',
  '--shell-space-1': '4px',
  '--shell-space-2': '8px',
  '--shell-space-3': '12px',
  '--shell-space-4': '16px',
  '--shell-space-5': '24px',
  '--shell-space-6': '32px',
  '--shell-space-7': '48px',
  '--shell-radius-sm': '4px',
  '--shell-radius-lg': '8px',
  '--shell-shadow-1': '0 2px 8px rgb(0 0 0 / 22%)',
  '--shell-shadow-2': '0 12px 28px rgb(0 0 0 / 34%)',
  '--shell-duration-fast': '120ms',
  '--shell-duration-normal': '160ms',
  '--shell-duration-slow': '200ms',
  '--shell-ease-standard': 'cubic-bezier(0.8, 0, 0.2, 1)',
  '--shell-hit-target-min': '32px',
  '--shell-breakpoint-narrow': '900px',
  // M1-242 条 5／11：层级与面板宽两档亮暗同值（层级不是颜色，不随明暗变）。
  '--shell-z-raise': '1',
  '--shell-z-overlay': '2',
  '--shell-z-control': '10',
  '--shell-z-panel': '20',
  '--shell-z-menu': '30',
  '--shell-z-scrim': '40',
  '--shell-z-dialog-scrim': '50',
  '--shell-z-about': '60',
  '--shell-panel-width-sm': '232px',
  '--shell-panel-width-md': '320px',
} satisfies ShellThemeTokens

/** 两套外壳令牌的打包形态；`tokensToCss(…, { includeShell: true })` 的外壳段输入。 */
export const SHELL_TOKENS = { light: shellLight, dark: shellDark } as const

// —— 形状轴（M1-248：设置风／邮件风，`html[data-style]` 两段）——
//
// 与外壳组同型先例：独立成列，不并入 TOKEN_NAMES/TOKENS/tokensFor（mode 段逐字节不动的
// 前提，也是孤儿钉只扫 TOKEN_NAMES 的结构性豁免）；导出侧默认形态构造性拿不到（includeStyle
// 默认 false，与 includeShell 同规矩）。键序即两段 CSS 的书写序，逐字 v3 §2.1 对照表
// （design-lab/ui-themes-v3/NOTES.md，提交 80c6fee1）。
//
// 本票（M1-248）纯生成：零消费方——形状段先落、消费面随 M1-249/251 落。

/** 形状段全部键名，顺序即 `html[data-style=…]` 两段的书写序。 */
export const STYLE_TOKEN_NAMES = [
  '--editor-measure',
  '--md-line-height',
  '--md-h1-size',
  '--md-h2-size',
  '--md-h3-size',
  '--md-h4-size',
  '--md-h5-size',
  '--md-h6-size',
  '--md-heading-weight',
  '--md-heading-space-before',
  '--md-heading-space-after',
  '--shell-radius-sm',
  '--shell-radius-md',
  '--shell-radius-lg',
  '--shell-radius-xl',
  '--shell-radius-pill',
  '--md-code-radius',
  '--md-quote-radius',
  '--md-table-radius',
  '--md-quote-border-width',
  '--md-quote-border',
  '--md-quote-bg',
  '--md-quote-padding',
  // 嵌套引用按层累加的**单值**缩进（1.4.0 观感修复）：`--md-quote-padding` 是简写
  // （`0 0 0 16px`／`14px 18px`），拿去做 `calc(... * N)` 在计算值阶段被丢弃，
  // 故另立一档单值供 editor-core `quoteLevelRules()` 使用。
  '--md-quote-indent',
  '--shell-shadow-1',
  '--shell-shadow-2',
  '--shell-shadow-3',
  '--shell-shadow-4',
] as const

export type StyleTokenName = (typeof STYLE_TOKEN_NAMES)[number]

/** 形状轴两套取值；键集＝STYLE_TOKEN_NAMES（satisfies 钉死，多键少键当场红）。 */
export const STYLE_TOKENS: Record<
  'settings' | 'outlook' | 'mac',
  Readonly<Record<StyleTokenName, string>>
> = {
  settings: {
    '--editor-measure': '41.25em',
    '--md-line-height': '1.9',
    '--md-h1-size': '1.75em',
    '--md-h2-size': '1.375em',
    '--md-h3-size': '1.19em',
    '--md-h4-size': '1.06em',
    '--md-h5-size': '1.03em',
    '--md-h6-size': '1em',
    '--md-heading-weight': '600',
    '--md-heading-space-before': '1.4em',
    '--md-heading-space-after': '0.55em',
    '--shell-radius-sm': '4px',
    '--shell-radius-md': '6px',
    '--shell-radius-lg': '8px',
    '--shell-radius-xl': '8px',
    '--shell-radius-pill': '999px',
    '--md-code-radius': '6px',
    '--md-quote-radius': '0',
    '--md-table-radius': '0',
    // 引用块（1.4.0 观感修复 ②）：竖线 3px 仍可见，左内边距＝正文 6px 行内边距＋16px，
    // 于是「引用首字 − 正文首字」＝竖线 3 ＋ 16 ＝ 19px（原型实测值，Designer 2026-11-30）。
    '--md-quote-border-width': '3px',
    '--md-quote-border': 'var(--md-accent)',
    '--md-quote-bg': 'transparent',
    '--md-quote-padding': '0 0 0 calc(var(--md-line-padding-inline) + 16px)',
    '--md-quote-indent': '16px',
    '--shell-shadow-1': '0 2px 8px rgb(0 0 0 / 14%)',
    '--shell-shadow-2': '0 12px 28px rgb(0 0 0 / 18%)',
    '--shell-shadow-3': '0 1px 2px rgb(0 0 0 / 8%)',
    '--shell-shadow-4': '0 8px 24px rgb(0 0 0 / 10%)',
  },
  outlook: {
    '--editor-measure': '42.5em',
    '--md-line-height': '1.85',
    '--md-h1-size': '1.75em',
    '--md-h2-size': '1.375em',
    '--md-h3-size': '1.19em',
    '--md-h4-size': '1.06em',
    '--md-h5-size': '1.03em',
    '--md-h6-size': '1em',
    '--md-heading-weight': '600',
    '--md-heading-space-before': '1.4em',
    '--md-heading-space-after': '0.55em',
    '--shell-radius-sm': '8px',
    '--shell-radius-md': '12px',
    '--shell-radius-lg': '16px',
    '--shell-radius-xl': '16px',
    '--shell-radius-pill': '999px',
    '--md-code-radius': '10px',
    '--md-quote-radius': '12px',
    '--md-table-radius': '10px',
    // 卡片风引用块：竖线不可见但**占 3px**（原型就是这么占位的），左内边距＝6px 行内边距＋18px，
    // 于是「引用首字 − 正文首字」＝3 ＋ 18 ＝ 21px；上下 14px 是原型那档竖向留白。
    '--md-quote-border-width': '3px',
    '--md-quote-border': 'transparent',
    '--md-quote-bg': 'color-mix(in srgb,var(--md-accent) 8%,transparent)',
    '--md-quote-padding': '14px 18px 14px calc(var(--md-line-padding-inline) + 18px)',
    '--md-quote-indent': '18px',
    '--shell-shadow-1': '0 1px 3px rgb(0 0 0 / 10%)',
    '--shell-shadow-2': '0 12px 28px rgb(0 0 0 / 16%)',
    '--shell-shadow-3': '0 6px 22px rgb(0 0 0 / 10%)',
    '--shell-shadow-4': '0 10px 30px rgb(0 0 0 / 12%)',
  },
  // R7-6 2.1.0：mac 风格（macOS look）——偏紧凑、细边、小圆角、轻阴影；mac 默认、Windows 可选。
  mac: {
    '--editor-measure': '40em',
    '--md-line-height': '1.8',
    '--md-h1-size': '1.75em',
    '--md-h2-size': '1.375em',
    '--md-h3-size': '1.19em',
    '--md-h4-size': '1.06em',
    '--md-h5-size': '1.03em',
    '--md-h6-size': '1em',
    '--md-heading-weight': '600',
    '--md-heading-space-before': '1.3em',
    '--md-heading-space-after': '0.5em',
    '--shell-radius-sm': '5px',
    '--shell-radius-md': '6px',
    '--shell-radius-lg': '10px',
    '--shell-radius-xl': '10px',
    '--shell-radius-pill': '999px',
    '--md-code-radius': '6px',
    '--md-quote-radius': '6px',
    '--md-table-radius': '6px',
    '--md-quote-border-width': '3px',
    '--md-quote-border': 'var(--md-accent)',
    '--md-quote-bg': 'transparent',
    '--md-quote-padding': '0 0 0 calc(var(--md-line-padding-inline) + 16px)',
    '--md-quote-indent': '16px',
    '--shell-shadow-1': '0 1px 3px rgb(0 0 0 / 8%)',
    '--shell-shadow-2': '0 8px 24px rgb(0 0 0 / 14%)',
    '--shell-shadow-3': '0 2px 6px rgb(0 0 0 / 8%)',
    '--shell-shadow-4': '0 8px 20px rgb(0 0 0 / 10%)',
  },
}

// —— 模式×风格颜色单元格（M1-255 阶段二：1.4.3 外壳颜色值回归单源）——
//
// 形状轴两段按皮不分明暗（亮暗两个产物文件写同一套值），而 1.4.3 落的颜色键是
// 「模式×风格」的交叉单元格：亮色卡片 2 件、暗色卡片 7 件、平铺风两键都不定义。
// 塞进 STYLE_TOKENS 会让暗色拿到亮色值（styles.css 1.4.3 段注释同一病根），故独立
// 成列：键面不进 STYLE_TOKEN_NAMES（那是形状段的全量键集），由 to-css.ts 在
// includeStyle 时按皮追加交叉段（明段 `:not([data-theme="dark"])` 与暗段互斥），
// 空格不产出段。值逐字节取自 styles.css 1.4.3 两段（取值出处
// design-lab/ui-themes-v3/NOTES-1.4.3.md §2.2/§3 与 NOTES-1.4.3-dark.md §2），
// 归并不改观感；styles.css 侧那两段已随门禁第二类豁免同笔撤除（M1-255 阶段二，
// 2026-12-03），本列自此是该组键的唯一单源。

export type StyleModeAxis = 'light' | 'dark'

/** 明暗×皮颜色单元格；键面自由（覆写既有 token 或定义新键均可），空格不产出 CSS 段。 */
export const STYLE_MODE_TOKENS: Readonly<
  Record<'settings' | 'outlook' | 'mac', Record<StyleModeAxis, Readonly<Record<string, string>>>>
> = {
  settings: { light: {}, dark: {} },
  // R7-6 2.1.0：mac 风格——浅灰侧栏 + 白内容面 + 系统蓝强调。
  mac: {
    light: {
      '--shell-line': 'rgba(0, 0, 0, 0.09)',
      '--shell-edge': 'rgba(0, 0, 0, 0.14)',
      '--shell-card-bg': '#ffffff',
      '--shell-bg-mid': '#f5f5f7',
      '--md-bg-subtle': '#f2f2f4',
    },
    dark: {
      '--shell-line': 'rgba(255, 255, 255, 0.10)',
      '--shell-edge': 'rgba(255, 255, 255, 0.16)',
      '--shell-card-bg': '#1e1e20',
      '--shell-bg-mid': '#232325',
      '--md-active-line-bg': '#2a2a2c',
      '--shell-shadow-1': '0 1px 3px rgb(0 0 0 / 30%)',
      '--shell-shadow-2': '0 10px 26px rgb(0 0 0 / 40%)',
      '--shell-shadow-3': '0 4px 14px rgb(0 0 0 / 30%)',
      '--shell-shadow-4': '0 10px 30px rgb(0 0 0 / 40%)',
    },
  },
  outlook: {
    light: {
      '--shell-line': '#e0dcd3',
      '--shell-edge': '#d5cfc3',
    },
    dark: {
      '--shell-card-bg': '#201f1d',
      '--shell-edge': '#5f5a52',
      // 覆写文档组既有键（light #f1efeb / dark #242320）：自 M1-261 起外壳已挂
      // highlightActiveLine（MarkdownEditor 的 extensionsOf()，开关走 setActiveLineHighlight
      // effect），theme.ts 的 .cm-activeLine／.cm-activeLineGutter 真命中——**已是运行时消费键**，
      // 不是「给将来挂上时用的档」；用户关掉设置里的「光标所在行显示淡底色」时该装饰整个卸载，
      // 改值只影响开着的那一档（D-139(c) 取值不变）。
      '--md-active-line-bg': '#2a2825',
      '--shell-shadow-1': '0 2px 8px rgb(0 0 0 / 24%)',
      '--shell-shadow-2': '0 12px 28px rgb(0 0 0 / 36%)',
      '--shell-shadow-3': '0 6px 22px rgb(0 0 0 / 30%)',
      '--shell-shadow-4': '0 10px 30px rgb(0 0 0 / 40%)',
    },
  },
}

// —— 平台轴（m1-300：mac 的色与形，`html[data-platform="mac"]` 两段）——
//
// 为什么要有这一列：mac 的 hairline 描边、6／10 圆角、双层阴影与 Windows 现值不同，
// 但 Windows 现值一个都不许改（spec 1.11 §2.1「只加键、不改任何既有 win 值」）。
// 所以 mac 只**覆写既有键名**（不新造 `--mac-*` 前缀，否则消费侧要写两套），
// 由 to-css.ts 追加两段，段序在形状段与交叉段之后。
//
// 段序的必要性（实测，不是口算）：交叉**亮**段是 `html[data-style="outlook"]:not([data-theme="dark"])`，
// 特异性 0,2,1，比 `html[data-platform="mac"]`（0,1,1）高一档——mac 亮段若写成后者，
// mac×默认皮（outlook）亮色下 `--shell-line`／`--shell-edge` 会被 `#e0dcd3`／`#d5cfc3`
// 反压，hairline 只在暗色生效。故亮段同样带 `:not([data-theme="dark"])`（0,2,1），
// 与交叉段同档、靠文件序压；暗段 `html[data-platform="mac"][data-theme="dark"]` 亦为 0,2,1。
// （spec §2.1 那句「亮段 0,1,1」由 Architect 订正；此处按 Chief 2026-12-08 16:40 北京口头准予的形态落。）
//
// 取值出处：`design-lab/macos-look-v1/NOTES.md` §1 第 2–4 行（亮 7%／暗 7.5% 白、圆角 6／10、
// 双层阴影 .5px hairline ＋ 柔光 亮 6%／暗 45%）；四档偏移／模糊本票按档递增定值（NOTES 未逐档给数）。
// `--md-*` 文档面一律不碰（spec §7-②：hairline 只做外壳）。

/** 平台轴唯一一档：mac（win 是缺省，不产出任何段——Windows 逐值不变由构造保证）。 */
export type ShellPlatformAxis = 'mac'

/** 平台轴键值表；键名沿用既有键（`--shell-line`／`--shell-edge` 等），只覆写不改名。 */
export const SHELL_PLATFORM_TOKENS: Readonly<
  Record<ShellPlatformAxis, Record<ThemeMode, Readonly<Record<string, string>>>>
> = {
  mac: {
    light: {
      // hairline：两键同值（--shell-line 分隔线／--shell-edge 控件描边），沿用现盘语义。
      '--shell-line': 'rgba(0, 0, 0, 0.07)',
      '--shell-edge': 'rgba(0, 0, 0, 0.07)',
      // 圆角：控件 6／面 10；胶囊保持 999（与 win 同值，写出来是为了「mac 段键面自足」）。
      '--shell-radius-sm': '6px',
      '--shell-radius-md': '6px',
      '--shell-radius-lg': '10px',
      '--shell-radius-xl': '10px',
      '--shell-radius-pill': '999px',
      // 双层阴影：第一层 .5px hairline（复用 --shell-line，不写第二份色值），第二层柔光。
      '--shell-shadow-1': '0 0 0 0.5px var(--shell-line), 0 1px 2px rgb(0 0 0 / 6%)',
      '--shell-shadow-2': '0 0 0 0.5px var(--shell-line), 0 4px 12px rgb(0 0 0 / 6%)',
      '--shell-shadow-3': '0 0 0 0.5px var(--shell-line), 0 8px 24px rgb(0 0 0 / 6%)',
      '--shell-shadow-4': '0 0 0 0.5px var(--shell-line), 0 16px 40px rgb(0 0 0 / 6%)',
    },
    dark: {
      '--shell-line': 'rgba(255, 255, 255, 0.075)',
      '--shell-edge': 'rgba(255, 255, 255, 0.075)',
      '--shell-radius-sm': '6px',
      '--shell-radius-md': '6px',
      '--shell-radius-lg': '10px',
      '--shell-radius-xl': '10px',
      '--shell-radius-pill': '999px',
      // 暗色柔光 45%（NOTES §1 第 4 行）；偏移／模糊与亮色同几何。
      '--shell-shadow-1': '0 0 0 0.5px var(--shell-line), 0 1px 2px rgb(0 0 0 / 45%)',
      '--shell-shadow-2': '0 0 0 0.5px var(--shell-line), 0 4px 12px rgb(0 0 0 / 45%)',
      '--shell-shadow-3': '0 0 0 0.5px var(--shell-line), 0 8px 24px rgb(0 0 0 / 45%)',
      '--shell-shadow-4': '0 0 0 0.5px var(--shell-line), 0 16px 40px rgb(0 0 0 / 45%)',
    },
  },
}
