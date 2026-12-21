# themes —— 主题 token 单源

`@md-studio/themes` 是全项目颜色与度量的唯一来源（ADR-0005）。编辑期（CM6 + widget）、
导出期（HTML / PDF）、Mermaid 图表、以及 M0-12 的 Shiki 导出高亮都从这里取。

## 文件

| 文件 | 类型 | 谁消费 |
|---|---|---|
| `src/tokens.ts` | **手写·单源** | 生成器、测试、`tokensFor()` |
| `src/to-css.ts` | 手写 | 生成 `light.css` / `dark.css`；导出侧内联（M0-9） |
| `src/to-mermaid.ts` | 手写 | 组合根注入 `mermaidTheme`，喂 Mermaid `themeVariables` |
| `src/to-shiki.ts` | 手写 | 导出期 `createHighlighter({ themes })`；只出结构类型，不 import Shiki 运行时 |
| `light.css` / `dark.css` | **生成物（勿手改）** | 编辑期外壳（`main.tsx`）、导出模板 |
| `base.css` | 手写 | `.md-document`（导出/打印根）、`.md-html`（HTML 沙箱） |
| `widgets.css` | 手写 | 表格 / 行内代码 / 代码块 / 图片 / 公式 / 图表 / 错误态 |
| `print.css` | 手写 | `@page` 与分页规则（PDF） |

接线（谁的活）：

```ts
// apps/desktop/src/renderer/src/main.tsx（Host 写区）
import '@md-studio/themes/light.css'
import '@md-studio/themes/dark.css'
import '@md-studio/themes/base.css'
import '@md-studio/themes/widgets.css'

// 组合根（Host 写区）：token 是 JS 对象，Mermaid / Shiki 只能吃对象
import { dark, light, tokensToMermaidTheme } from '@md-studio/themes'
theme: (mode) => ({ id: mode, mode, tokens: mode === 'dark' ? dark : light }),
mermaidTheme: (tokens) => tokensToMermaidTheme(tokens),
```

暗色由 `<html data-theme="dark">` 切换，**不需要任何 JS 重算样式**：`dark.css` 用属性
选择器覆盖 `:root`。切主题要重建 widget 的原因是 Mermaid 的 SVG 内联了颜色，缓存 key 里
带了 `theme.id`（ADR-0005 修订）。

## token 契约

命名规则：一律 `--md-<域>-<项>`；`--md-table-*`、`--md-space-1/2`、`--md-block-gap`
是 M0-15 冻结名，**不许改名**（widgets/导出/test 都按名取）。
唯一例外：`--editor-measure`（M1-229）照 Chief 令字面、无 `--md-` 前缀。

- 字体与版心：`--md-font-family`、`--md-mono-font-family`、`--md-math-font-family`、
  `--md-font-size`（px，JS 会 `parseFloat`）、`--md-line-height`（无单位倍数）、
  `--md-block-gap`（px，块间距；JS 也会读）、
  `--editor-measure`（编辑期正文行宽，`.cm-content` 的 max-width＋水平居中消费；
  键名照 M1-229 令字面、无 `--md-` 前缀，Host styles.css 消费）、
  `--md-blank-line-height`（px，编辑期空行高度，`.cm-line` 空行规则消费）、
  `--md-typewriter-margin`（编辑期打字机模式上下边距，`.cm-scroller.md-typewriter` 的
  padding-block 消费，严格类门；M1-95）
- 基础色：`--md-fg`、`--md-bg`、`--md-bg-raised`（抬升表面，浮层面板底；M1-193）、`--md-fg-muted`、`--md-border`、`--md-bg-subtle`、
  `--md-bg-hover`（悬停层，subtle 上抬一档；外壳菜单项/面板 hover 消费，M1-166）、
  `--md-scrim`（浮层遮罩，模态背景压暗；亮暗同值 rgb(0 0 0 / 40%)；M1-196）、
  `--md-link-fg`、`--md-link-decoration`、`--md-accent`（交互强调色：勾选、将来的
  focus 环/选中态；与链接色语义分开，取值可同）、`--md-caret`、`--md-selection-bg`、
  `--md-highlight-bg`（行内高亮 `==x==` 与手打 `<mark>` 共用的背景色，M1-9；
  编辑态 `.cm-md-highlight` 与导出 `mark` 吃同一条规则）、`--md-active-line-bg`、`--md-line-padding-inline`
- 标题：`--md-heading-weight`、`--md-heading-line-height`、`--md-heading-space-before`、
  `--md-heading-space-after`、`--md-h1-size` … `--md-h6-size`
- 上标／下标（M1-287，`.md-sup` / `.md-sub` 导出侧 ＋ `.cm-md-sup` / `.cm-md-sub` 编辑期共用）：
  `--md-sup-size`／`--md-sub-size`（相对**正文字号**，两套都 0.75em）、
  `--md-sup-offset`（0.5em）／`--md-sub-offset`（-0.2em）。**offset 的 em 基准是缩小后的
  自身字号**（16px 正文 → 12px 元素，0.5em ＝ 上移 6px、-0.2em ＝ 下移 2.4px），不是正文
  字号，按正文读会差 4px。取值依据：Couperin/CommonMark 通行实现的上／下标都在 0.7–0.75em、
  位移 0.15–0.4em（正文量）区间；本机没有 Typora，不做逐像素比对。机制用 `line-height: 0`
  ＋显式长度 `vertical-align`（不用 `super`/`sub` 关键字——关键字随字体 OS/2 度量漂），
  因此**不撑行高**、标题里按标题字号等比缩放。亮暗同值（几何量，与配色无关）。
- 引用与列表：`--md-quote-border-width`（两套都 3px；卡片风透明但占位）、`--md-quote-border`
  （颜色）、`--md-quote-padding`（**简写**，四边一起给；左值＝`calc(var(--md-line-padding-inline) + 16px/18px)`，
  叠上正文行内边距后「引用首字 − 正文首字」＝平铺 19px／卡片 21px）、`--md-quote-indent`
  （嵌套引用的单值缩进，`quoteLevelRules()` 与基规则同算法按层乘）、
  `--md-quote-fg`、`--md-quote-bg`、`--md-list-indent`
- 列表与引用标记（M0-18，`.md-marker` 系列消费）：`--md-marker-fg`（标记文本色）、
  `--md-marker-gap`（标记与正文的水平间距）、`--md-marker-ordered-width`（有序编号列
  最小宽度，右对齐；`1.` 与 `100.` 切换时正文不抖）
- 代码：`--md-code-font-size`、`--md-code-radius`、`--md-code-block-bg`、
  `--md-code-block-padding-inline`、`--md-code-block-padding-block`、`--md-inline-code-bg`、
  `--md-strong-weight`
- 表格：`--md-space-1`、`--md-space-2`、`--md-table-width`、`--md-table-border-width`、
  `--md-table-head-weight`、`--md-table-cell-min-width`（窄列下限，防单词被逐字拆行）
- widget：`--md-image-radius`、`--md-math-block-bg`、`--md-skeleton`、
  `--md-skeleton-shine`、`--md-danger`、`--md-danger-bg`
- 语法高亮（Shiki，M0-9 导出消费）：`--md-syn-comment`、`--md-syn-keyword`、`--md-syn-string`、
  `--md-syn-number`、`--md-syn-function`、`--md-syn-type`、`--md-syn-variable`、
  `--md-syn-constant`、`--md-syn-operator`、`--md-syn-punctuation`、`--md-syn-tag`、
  `--md-syn-attribute`（12 个；`to-shiki.ts` 的 `SHIKI_SCOPE_GROUPS` 把它们映射成
  TextMate scope，映射表被 `to-shiki.test.ts` 钉住）
- Mermaid：`--md-mermaid-bg`、`-fg`、`-primary`、`-primary-fg`、`-secondary`、`-tertiary`、
  `-line`、`-edge-label-bg`、`-note-bg`、`-note-fg`、`-font-family`、`-font-size`
  （12 个，M0-47 删 `-edge-label-fg`；完整清单以 `TOKEN_NAMES` 为准，`to-mermaid.ts` 的映射表钉住字段集）
- 打印：`--md-print-margin`、`--md-print-font-size`
- 外壳（`--shell-*`，M1-0 两层模型，取值表 `docs/design/ued.md` §1）：**不并入
  `TOKEN_NAMES`/`tokensFor`，不进导出变量闭环**；仅编辑期 `light.css`/`dark.css`
  生成段（`tokensToCss(…, { includeShell: true })`）携带，消费方 = 外壳 `styles.css`。
  清单：`--shell-accent`（派生 `--md-link-fg`）、`--shell-focus-ring`、`--shell-warning`、
  `--shell-bg-mid`（M1-221：命令栏/标签条/状态栏的档2底，标题行仍走 `--md-bg-subtle`）、
  `--shell-mica-overlay`（M1-6：Mica 激活时侧栏/顶栏/tabs 的半透明叠加，
  `color-mix(--md-bg-subtle 62%, transparent)` 亮暗同式，62% 初值真机 A 节调）、
  `--shell-mica-solid`（降级底，派生 `--md-bg-subtle`——pre-22H2/浏览器/预览包即现状）、
  `--shell-font-family`、`--shell-font-size-2xs…lg`（5 档）、`--shell-space-1…7`（7 档）、
  `--shell-radius-sm/lg`、`--shell-shadow-1/2`、`--shell-duration-fast/normal/slow`、
  `--shell-ease-standard`、`--shell-hit-target-min`、`--shell-breakpoint-narrow`
  （29 键，亮暗键集一致；完整清单以 `SHELL_TOKEN_NAMES` 为准）
- 形状轴（`html[data-style]` 两段，M1-248 设置风／邮件风，默认邮件风；取值单源 v3
  `design-lab/ui-themes-v3/NOTES.md` §2.1）：**不并入 `TOKEN_NAMES`/`tokensFor`，不进
  mode 段与导出内联**；仅编辑期 `light.css`/`dark.css` 生成段（
  `tokensToCss(…, { includeStyle: true })`）携带，两段与亮暗 mode 无关，无 `data-style`
  属性时不命中（默认态零视觉变化）。清单：`--editor-measure`、`--md-line-height`、
  `--md-h1…h6-size`、`--md-heading-weight`、`--md-heading-space-before/after`、
  `--shell-radius-sm/md/lg/xl/pill`、`--md-code-radius`、`--md-quote-radius`、
  `--md-table-radius`、`--md-quote-border-width/-border/-bg/-padding`、`--md-quote-indent`、
  `--shell-shadow-1…4`（28 键，两套键集一致；完整清单以 `STYLE_TOKEN_NAMES` 为准）

每套 token 的**具体取值**只看 `src/tokens.ts`（`light` / `dark` 两个对象，键集完全一致），
生成物 `light.css` / `dark.css` 是它的 CSS 形态。

## 改 token 的步骤

1. 改 `src/tokens.ts`（两套一起改；`satisfies ThemeTokens` 会拦住漏键/多键）。
2. 重写生成物：`UPDATE_THEME_CSS=1 pnpm --filter @md-studio/themes check:tokens`。
3. 跑 `pnpm --filter @md-studio/themes test`（同步、颜色字面量守门、Mermaid 字段集、
   `metrics.ts` 的 `THEME_FALLBACK` 一致性）。
4. 用到的包各自重跑 `pnpm check`。

手写 CSS 里**不允许**出现颜色字面量（`#rrggbb` / `rgb()` / `hsl()` / `oklch()`），
一律 `var(--md-*, fallback)`，颜色 fallback 用 `currentColor` / `transparent` / `inherit`。
`themes/src/tokens.test.ts` 会扫 `base.css`、`widgets.css`、`print.css` 拦下来。

## 新增一套主题（M1+）

`tokens.ts` 里加一个与 `light` 同键集的对象 → 加进 `TOKENS` → 用
`tokensToCss({ light, dark: 新主题 }, { only: 'dark' })` 或新选项生成对应 CSS 段 →
外壳把 `data-theme` 切到该名字。Mermaid 不用改：`tokensToMermaidTheme` 只认
`--md-mermaid-*`，任何一套 token 都能映射。

## 导出主题口径（M0-9）

`base.css` + 一套 token（默认 light，跟随设置）+ `widgets.css` 的 widget 段，就是导出
HTML 的主题：导出模板把 `tokensToCss()` 的结果内联进 `<style>`，再加 `print.css` 供
PDF 用。`base.css` **不含**编辑器 UI 规则（行号、光标、选区），也不写裸 `body`。
外壳令牌组（`--shell-*`）**不在**导出内联里：`tokensToCss()` 默认 `includeShell: false`，
导出只跟文档主题（M1-0 两层模型）。形状轴两段（`html[data-style=…]`，M1-248）同理不在：
`tokensToCss()` 默认 `includeStyle: false`。
