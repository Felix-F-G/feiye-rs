/**
 * DOMPurify → `Sanitizer` 适配器（DESIGN §2.1、D7）。
 *
 * 编辑期与导出期**同一套配置**，不做 iframe 沙箱：iframe 破坏测量与滚动同步，
 * 且一篇文档几十个 HTML 块就是几十个跨文档。净化后剩的风险是视觉欺骗，
 * 用「默认剥离 style」封掉（DESIGN §2.1 最后一条）。
 */
import createDOMPurify from 'dompurify'
import type { Sanitizer } from '../render/types'

/** 白名单：只收文档语义标签；`svg`/`math` 走专用 widget，不收用户 HTML。 */
const ALLOWED_TAGS = [
  'a',
  'abbr',
  'b',
  'blockquote',
  'br',
  'caption',
  'code',
  'col',
  'colgroup',
  'dd',
  'del',
  'details',
  'div',
  'dl',
  'dt',
  'em',
  'figcaption',
  'figure',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
  'i',
  'img',
  'ins',
  'kbd',
  'li',
  'mark',
  'ol',
  'p',
  'pre',
  'q',
  's',
  'small',
  'span',
  'strong',
  'sub',
  'summary',
  'sup',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'u',
  'ul',
] as const

const ALLOWED_ATTR = [
  'href',
  'title',
  'alt',
  'src',
  'class',
  'id',
  'align',
  'colspan',
  'rowspan',
  'width',
  'height',
  'start',
  'reversed',
  'open',
  'lang',
  'dir',
] as const

const FORBID_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'link',
  'meta',
  'base',
  'svg',
  'math',
] as const

/**
 * `javascript:` / `vbscript:` / `data:text/html` 一律不认；`data:` 只放图片。
 *
 * **故意不带 DOMPurify 默认的 `[^a-z]` 分支**，也就是相对地址一律剥掉：
 * HTML 块不走 `resolveAsset`（那个 seam 只服务 image widget），相对 `src` 会落到
 * 渲染层 base URL（打包后的 `index.html`）上去读应用目录，比不显示更糟。
 * 代价是 `<img src="./a.png">` 会变成无 `src` 的 `<img>`——已知降级，M1 承接，
 * 行为由 `impl.test.ts` 里那条用例钉死（QA M0-4 必改 2）。
 */
const ALLOWED_URI_REGEXP = /^(?:(?:https?|mailto|tel):|#|data:image\/(?:png|jpe?g|gif|webp))/i

/** `allowInlineStyle` 打开时的 CSS 白名单：只放观感属性，禁布局逃逸。 */
/** 用户 HTML 的白名单不收 svg；mermaid 产物走 `createSvgSanitizer`（方向相反）。 */
const ALLOWED_STYLE_PROPS = [
  'color',
  'background-color',
  'font-weight',
  'font-style',
  'font-size',
  // R7-6 2.1.1：选区字体（行内 `<span style="font-family: 'X'">`）走行内 HTML，样式白名单放行
  // font-family（值仍过 FORBIDDEN_STYLE_VALUE：url(/expression(/@import/position 全禁）。
  'font-family',
  'text-align',
  'text-decoration',
  'vertical-align',
  'white-space',
  'margin',
  'padding',
  'border',
  'border-radius',
  'opacity',
] as const

/** 值里出现这些就直接丢掉整条声明（`url(` 会外联、`position` 会浮在编辑器上）。 */
const FORBIDDEN_STYLE_VALUE = /url\s*\(|expression\s*\(|@import|position\s*:/i

export interface SanitizerOptions {
  /** 默认关。开了也只保留 `ALLOWED_STYLE_PROPS` 里的属性（DESIGN §2.1）。 */
  readonly allowInlineStyle?: boolean
}

/**
 * 建一个净化器。必须显式给 `window`：`/impl` 在主窗口渲染层里跑，
 * 不给默认值是为了让「没有 DOM 却静默放行」变成编译期错误而不是安全漏洞。
 */
export function createSanitizer(
  win: Window & { document: Document },
  options: SanitizerOptions = {},
): Sanitizer {
  const allowInlineStyle = options.allowInlineStyle === true
  const purify = createDOMPurify(win as unknown as Parameters<typeof createDOMPurify>[0])

  if (allowInlineStyle) {
    purify.addHook('afterSanitizeAttributes', (node) => {
      const el = node as Element
      const style = el.getAttribute?.('style')
      if (style == null) return
      const kept = style
        .split(';')
        .map((decl) => decl.trim())
        .filter((decl) => decl.length > 0 && !FORBIDDEN_STYLE_VALUE.test(decl))
        .filter((decl) => {
          const [prop] = decl.split(':', 1)
          return ALLOWED_STYLE_PROPS.includes(prop!.trim().toLowerCase() as never)
        })
      if (kept.length === 0) el.removeAttribute('style')
      else el.setAttribute('style', kept.join('; '))
    })
  }

  return (html: string): string => {
    const cleaned = purify.sanitize(html, {
      ALLOWED_TAGS: [...ALLOWED_TAGS],
      ALLOWED_ATTR: allowInlineStyle ? [...ALLOWED_ATTR, 'style'] : [...ALLOWED_ATTR],
      ALLOWED_URI_REGEXP,
      FORBID_TAGS: [...FORBID_TAGS],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: true,
      // 文档片段：HTML 块是拼进已存在的 DOM，不需要 DOMPurify 补 html/body
      WHOLE_DOCUMENT: false,
      RETURN_DOM: false,
      RETURN_TRUSTED_TYPE: false,
    })
    return cleaned as string
  }
}

/**
 * mermaid SVG 的二次净化（DESIGN §2.2「输出 SVG 再过一次 DOMPurify」）。
 *
 * 与 `createSanitizer` 是两套白名单、方向相反：
 * - 这个只收 svg profile，并**保留** mermaid 自带的 `<style>`（图表颜色在它里面）；
 * - 上一层的用户 HTML 白名单把 `svg` 整棵剔掉。
 *
 * `securityLevel:'strict'` 已经禁用 click/href 指令，这里再去掉 `script`/`foreignObject`，
 * 输出物离开本页 CSS 也不会执行任何东西。
 */
export function createSvgSanitizer(win: Window & { document: Document }): (svg: string) => string {
  const purify = createDOMPurify(win as unknown as Parameters<typeof createDOMPurify>[0])

  return (svg: string): string => {
    const cleaned = purify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: false },
      FORBID_TAGS: ['script', 'foreignObject'],
      ALLOW_DATA_ATTR: false,
      RETURN_TRUSTED_TYPE: false,
    })
    return cleaned as string
  }
}
