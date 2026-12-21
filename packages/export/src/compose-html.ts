/**
 * `RenderedDocument` → 完整 HTML 文档字符串（DESIGN §5.2/§5.3）。
 *
 * 模板固定、零脚本、CSP 逐字固定（ADR-0004）。纯字符串拼接，不碰 DOM。
 *
 * 主题是**单主题快照**（ADR-0005 2026-11-12 修订）：`themeMode` 只接受 `'light' | 'dark'`，
 * 写出 `<html data-theme>` 供人眼看与调试，CSS 里不出现 `[data-theme="dark"]` 覆盖块——
 * 零脚本产物没有东西能切主题，切换规则就是死代码。
 */
import type { RenderedDocument } from './types'
import { PRINT_CSS } from './print'

/**
 * ADR-0004 的五项，**逐字**写死：任何动态拼接（例如按模式拼 `img-src`）都会让
 * `M0-9` 的「CSP 字面量」断言失去意义。自包含模式只允许 `data:`。
 */
export const EXPORT_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'"

export interface ComposeHtmlOptions {
  /**
   * 打印版式（M1-4）：给 `<body>` 额外挂 `md-export--print`，并把 `PRINT_CSS`
   * 打印片段内联进 `<style>`（作用域全锁在该类下）。themes/print.css 的结构打印规则
   * 仍由调用方拼进 `styleSheets.structural`，本片段只补打印变体独占的部分
   * （color-adjust、孤行寡行、代码块折行）。M0-46 起屏幕态铺底规则以 :not() 豁免它。
   */
  readonly print?: boolean
}

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
}

function escapeText(value: string): string {
  return value.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char] ?? char)
}

/** 防止调用方塞进来的 CSS 提前闭合 `<style>`（CSS 里合法的 `</style>` 写法一样能破）。 */
function guardCss(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style')
}

export function composeHtml(
  doc: RenderedDocument,
  themeMode: 'light' | 'dark',
  options: ComposeHtmlOptions = {},
): string {
  const bodyClass = options.print === true ? 'md-export md-export--print' : 'md-export'
  const css = options.print === true ? `${doc.css}\n\n${PRINT_CSS}` : doc.css

  return [
    '<!doctype html>',
    `<html lang="${escapeText(doc.meta.lang)}" data-theme="${themeMode}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<meta http-equiv="Content-Security-Policy" content="${EXPORT_CSP.replace(/"/g, '&quot;')}">`,
    // M1-291：显示名（与 apps/desktop 的 PRODUCT_DISPLAY_NAME 同值；本包不许依赖 desktop
    // 应用，故为字面——改显示名时这两处一起改，export.test 钉住）。
    '<meta name="generator" content="扉页">',
    `<title>${escapeText(doc.meta.title)}</title>`,
    `<style>${guardCss(css)}</style>`,
    '</head>',
    `<body class="${bodyClass}">`,
    `<main class="md-document" data-md-mode="export">`,
    doc.bodyHtml,
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
