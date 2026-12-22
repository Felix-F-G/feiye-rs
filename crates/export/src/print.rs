//! 打印样式面（旧仓 `packages/export/src/print.ts` 的 Rust 对应）。
//!
//! 三样东西，全部纯字符串/纯常量：`PRINT_CSS` 打印变体独占片段、`PRINT_PAGE_DEFAULTS` 纸张/边距
//! 单源、`compose_print_header_footer` 页眉页脚模板串（printToPDF 模板渲染在独立上下文、
//! 不继承文档 CSS，样式全部内联在模板元素上）。

use crate::tokens::token_value;
use crate::types::ThemeMode;

/// 打印变体独占片段（旧仓 `PRINT_CSS` 逐字）。作用域纪律：每条规则锁在 `.md-export--print` 下；
/// `compose_html` 仅在 `print: true` 时内联。
pub const PRINT_CSS: &str = r#"/* M1-4 打印变体独占片段（themes/print.css 结构规则之外的补充） */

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
"#;

/// 打印纸张/边距单源（旧仓 `printPageDefaults`）。
#[derive(Debug, Clone, PartialEq)]
pub struct PrintPageDefaults {
    /// printToPDF `pageSize` 取值（`A4`）。
    pub paper: &'static str,
    /// CSS 口径页边距（mm）：上下 20 / 左右 18。
    pub margin_mm_top: f64,
    /// 右（mm）。
    pub margin_mm_right: f64,
    /// 下（mm）。
    pub margin_mm_bottom: f64,
    /// 左（mm）。
    pub margin_mm_left: f64,
    /// inch 参数：上。
    pub margin_top: f64,
    /// inch 参数：下。
    pub margin_bottom: f64,
    /// inch 参数：左。
    pub margin_left: f64,
    /// inch 参数：右。
    pub margin_right: f64,
}

const MM_PER_INCH: f64 = 25.4;

const fn mm(value: f64) -> f64 {
    value / MM_PER_INCH
}

/// 纸张/边距单源（与 themes 的 `--md-print-margin` token `20mm 18mm` 同源同值）。
pub const PRINT_PAGE_DEFAULTS: PrintPageDefaults = PrintPageDefaults {
    paper: "A4",
    margin_mm_top: 20.0,
    margin_mm_right: 18.0,
    margin_mm_bottom: 20.0,
    margin_mm_left: 18.0,
    margin_top: mm(20.0),
    margin_bottom: mm(20.0),
    margin_left: mm(18.0),
    margin_right: mm(18.0),
};

/// 页眉页脚模板串（`displayHeaderFooter: true` 时由 Host 塞进 printToPDF 参数）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PrintHeaderFooter {
    /// 页眉模板（`.date`/`.title` 注入类 span 保持空）。
    pub header_template: String,
    /// 页脚模板（`.pageNumber`/`.totalPages` 注入类 span 保持空）。
    pub footer_template: String,
}

/// 页眉页脚模板串（旧仓 `composePrintHeaderFooter`）：模板文字色/字体取对应主题 token。
pub fn compose_print_header_footer(mode: ThemeMode) -> PrintHeaderFooter {
    let font_family = token_value(mode, "--md-font-family").unwrap_or("");
    let fg_muted = token_value(mode, "--md-fg-muted").unwrap_or("");
    let base = format!(
        "width:100%;font-size:9px;font-family:{font_family};color:{fg_muted};box-sizing:border-box;overflow:hidden;"
    );
    PrintHeaderFooter {
        header_template: format!(
            "<div style=\"{base}padding:0 18mm;\"><span class=\"date\" style=\"float:right;\"></span><span class=\"title\"></span></div>"
        ),
        footer_template: format!(
            "<div style=\"{base}text-align:center;\"><span class=\"pageNumber\"></span><span> / </span><span class=\"totalPages\"></span></div>"
        ),
    }
}
