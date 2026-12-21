/**
 * M1-4 打印样式面：print seam 的 packages/export 侧（票面「print CSS 落 packages/export」）。
 *
 * 三样东西，全部纯字符串/纯常量，零 Electron、零 DOM：
 * - `PRINT_CSS`：打印变体独占片段，`composeHtml` 仅在 `print: true` 时内联。
 *   themes/print.css（结构打印规则，调用方拼进 structural）之外、只有打印变体需要的部分。
 * - `printPageDefaults`：printToPDF 纸张/边距参数单源，Host 只 import 不另写。
 * - `composePrintHeaderFooter`：页眉页脚模板串。printToPDF 模板渲染在独立上下文、
 *   不继承文档 CSS，所以样式全部内联在模板元素上。
 */
import { tokensFor } from '@md-studio/themes'

/**
 * 打印变体独占片段。作用域纪律：每条规则必须锁在 `.md-export--print` 下——
 * 该类只出现在打印产物 body 上（compose-html），屏幕态产物零消费；
 * `print.test.ts` 的作用域钉（块数 == 带前缀块数）守这条纪律。
 * 片段不引用 `var(--md-*)`：打印参数走字面值，不给 check:export-css 的变量闭环加键。
 */
export const PRINT_CSS = `/* M1-4 打印变体独占片段（themes/print.css 结构规则之外的补充） */

/* 色彩保真：printToPDF 的 printBackground 之外还要 color-adjust——
   代码块底色、表头底色、KaTeX 配色才能进 PDF（Chromium 默认按「省墨」丢底色）。 */
.md-export--print .md-document {
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

/* 长文档分页质量：段落孤行/寡行下限（段首不孤悬页尾、段尾不孤悬页首）。 */
.md-export--print .md-document :is(p, li) {
  orphans: 3;
  widows: 3;
}

/* 宽代码换行不裁切：导出 DOM 的代码块是 pre.md-code / pre.shiki（.md-code-block 是死类名）。
   Shiki 的 <pre style> 自带内联 overflow-x:auto，普通规则压不过，必须 !important；
   纸上没有横向滚动，宽行必须折行，否则静默裁切丢内容。 */
.md-export--print .md-document pre {
  overflow-x: visible !important;
  white-space: pre-wrap;
  overflow-wrap: break-word;
}
`

export interface PrintPageDefaults {
  /** printToPDF `pageSize` 取值。 */
  readonly paper: 'A4'
  /** CSS 口径页边距（mm）：上下 20 / 左右 18（票面初值，真机观感校准后回填票面）。 */
  readonly marginMm: Readonly<{ top: number; right: number; bottom: number; left: number }>
  /** printToPDF 直接可用的 inch 参数（mm ÷ 25.4），Host 不必自己换算。 */
  readonly marginsInches: Readonly<{
    marginTop: number
    marginBottom: number
    marginLeft: number
    marginRight: number
  }>
}

const MM_PER_INCH = 25.4
const mm = (value: number): number => value / MM_PER_INCH

/**
 * 纸张/边距单源。值与 themes 的 `--md-print-margin` token（'20mm 18mm'）同源同值，
 * `print.test.ts` 的同步钉守两侧不漂移：token 改值这里必红，提醒一起改。
 */
export const printPageDefaults: PrintPageDefaults = {
  paper: 'A4',
  marginMm: { top: 20, right: 18, bottom: 20, left: 18 },
  marginsInches: {
    marginTop: mm(20),
    marginBottom: mm(20),
    marginLeft: mm(18),
    marginRight: mm(18),
  },
}

export interface PrintHeaderFooterOptions {
  /** 主题档：模板文字色/字体从对应 token 取（默认 light）。 */
  readonly mode?: 'light' | 'dark'
}

export interface PrintHeaderFooter {
  readonly headerTemplate: string
  readonly footerTemplate: string
}

/**
 * 页眉页脚模板串（`displayHeaderFooter: true` 时由 Host 塞进 printToPDF 参数）。
 * 默认关（票面），模板本身常备。
 *
 * `.date/.title/.pageNumber/.totalPages` 四个类的内容由 Chromium 从打印页自动注入
 * （标题来自产物 `<title>`，即 doc.meta.title）——模板里这些 span **保持空**，
 * 烤进文本会被注入覆盖；作用域钉（print.test.ts）守「注入类 span 不带内容」。
 * 根元素不设样式的默认字号很大，必须显式压小；
 * 版心边距归 printToPDF 的 margins，模板内边距只做文字与纸边的呼吸位（18mm 对齐左右边距）。
 */
export function composePrintHeaderFooter(
  options: PrintHeaderFooterOptions = {},
): PrintHeaderFooter {
  const tokens = tokensFor(options.mode ?? 'light')
  const base =
    `width:100%;font-size:9px;font-family:${tokens['--md-font-family']};` +
    `color:${tokens['--md-fg-muted']};box-sizing:border-box;overflow:hidden;`

  return {
    headerTemplate:
      `<div style="${base}padding:0 18mm;">` +
      `<span class="date" style="float:right;"></span>` +
      `<span class="title"></span>` +
      `</div>`,
    footerTemplate:
      `<div style="${base}text-align:center;">` +
      `<span class="pageNumber"></span><span> / </span><span class="totalPages"></span>` +
      `</div>`,
  }
}
