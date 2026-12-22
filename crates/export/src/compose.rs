//! 完整 HTML 文档模板（旧仓 `packages/export/src/compose-html.ts` 的 Rust 对应）。
//!
//! 模板固定、零脚本、CSP 逐字固定（ADR-0004）。纯字符串拼接，不碰 DOM。
//! 主题是**单主题快照**（ADR-0005 修订）：`<html data-theme>` 只供人眼看与调试，CSS 里不出现
//! `[data-theme="dark"]` 覆盖块。

use crate::print::PRINT_CSS;
use crate::text::escape_html;
use crate::types::{RenderedDocument, ThemeMode};

/// ADR-0004 的五项，**逐字**写死：任何动态拼接（例如按模式拼 `img-src`）都会让
/// 「CSP 字面量」断言失去意义。自包含模式只允许 `data:`。
pub const EXPORT_CSP: &str = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

/// 生成器显示名（与旧仓 `<meta name="generator" content="扉页">` 逐字）。
pub const GENERATOR_NAME: &str = "扉页";

/// `compose_html` 的选项（旧仓 `ComposeHtmlOptions`）。
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ComposeHtmlOptions {
    /// 打印版式：`<body>` 额外挂 `md-export--print`，并把 [`PRINT_CSS`] 内联进 `<style>`。
    pub print: bool,
}

/// 防止调用方塞进来的 CSS 提前闭合 `<style>`（CSS 里合法的 `</style>` 写法一样能破）：
/// 大小写不敏感地把 `</style` 换成 `<\/style`。
pub fn guard_css(css: &str) -> String {
    let lower = css.to_ascii_lowercase();
    let needle = b"</style";
    let mut out = String::with_capacity(css.len() + 8);
    let mut cursor = 0usize;
    while let Some(rel) = lower[cursor..].find("</style") {
        let start = cursor + rel;
        let after = css.as_bytes().get(start + needle.len()).copied();
        let hit = matches!(
            after,
            None | Some(b' ' | b'\t' | b'\n' | b'\r' | b'\x0c' | b'>' | b'/')
        );
        if !hit {
            out.push_str(&css[cursor..start + needle.len()]);
            cursor = start + needle.len();
            continue;
        }
        out.push_str(&css[cursor..start]);
        out.push_str("<\\/style");
        cursor = start + needle.len();
    }
    out.push_str(&css[cursor..]);
    out
}

/// `RenderedDocument` → 完整 HTML 文档字符串（旧仓 `composeHtml`）。
pub fn compose_html(
    doc: &RenderedDocument,
    theme_mode: ThemeMode,
    options: ComposeHtmlOptions,
) -> String {
    let body_class = if options.print {
        "md-export md-export--print"
    } else {
        "md-export"
    };
    let css = if options.print {
        format!("{}\n\n{}", doc.css, PRINT_CSS)
    } else {
        doc.css.clone()
    };
    let csp = escape_html(EXPORT_CSP);
    [
        "<!doctype html>".to_string(),
        format!(
            "<html lang=\"{}\" data-theme=\"{}\">",
            escape_html(&doc.meta.lang),
            theme_mode.as_str()
        ),
        "<head>".to_string(),
        "<meta charset=\"utf-8\">".to_string(),
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">".to_string(),
        format!("<meta http-equiv=\"Content-Security-Policy\" content=\"{csp}\">"),
        format!("<meta name=\"generator\" content=\"{GENERATOR_NAME}\">"),
        format!("<title>{}</title>", escape_html(&doc.meta.title)),
        format!("<style>{}</style>", guard_css(&css)),
        "</head>".to_string(),
        format!("<body class=\"{body_class}\">"),
        "<main class=\"md-document\" data-md-mode=\"export\">".to_string(),
        doc.body_html.clone(),
        "</main>".to_string(),
        "</body>".to_string(),
        "</html>".to_string(),
        String::new(),
    ]
    .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::RenderedMeta;

    fn doc(body: &str, css: &str) -> RenderedDocument {
        RenderedDocument {
            body_html: body.to_string(),
            css: css.to_string(),
            warnings: Vec::new(),
            meta: RenderedMeta {
                title: "a <b> & \"c\"".to_string(),
                lang: "zh-CN".to_string(),
                heading_ids: Vec::new(),
            },
        }
    }

    #[test]
    fn composes_fixed_template_with_csp_literal() {
        let html = compose_html(
            &doc("<p>x</p>", ":root {\n  --md-fg: #000;\n}"),
            ThemeMode::Light,
            ComposeHtmlOptions::default(),
        );
        let lines: Vec<&str> = html.split('\n').collect();
        assert_eq!(lines[0], "<!doctype html>");
        assert_eq!(lines[1], "<html lang=\"zh-CN\" data-theme=\"light\">");
        assert!(html.contains(
            "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'\">"
        ));
        assert!(html.contains("<meta name=\"generator\" content=\"扉页\">"));
        assert!(html.contains("<title>a &lt;b&gt; &amp; &quot;c&quot;</title>"));
        assert!(html.contains("<style>:root {\n  --md-fg: #000;\n}</style>"));
        assert!(html.contains("<body class=\"md-export\">\n<main class=\"md-document\" data-md-mode=\"export\">\n<p>x</p>\n</main>\n</body>\n</html>\n"));
        assert!(!html.contains("<script"));
        assert_eq!(html.matches("\n</html>\n").count(), 1);
        assert!(html.ends_with("</html>\n"));
    }

    #[test]
    fn print_variant_adds_body_class_and_print_css() {
        let html = compose_html(
            &doc("", "css"),
            ThemeMode::Dark,
            ComposeHtmlOptions { print: true },
        );
        assert!(html.contains("<html lang=\"zh-CN\" data-theme=\"dark\">"));
        assert!(html.contains("<body class=\"md-export md-export--print\">"));
        assert!(html.contains(&format!("<style>css\n\n{PRINT_CSS}</style>")));
    }

    #[test]
    fn guard_css_breaks_style_end_tag() {
        assert_eq!(guard_css("a{} </style> b"), "a{} <\\/style> b");
        assert_eq!(guard_css("</STYLE x>"), "<\\/style x>");
        assert_eq!(guard_css("</styles>"), "</styles>");
        let html = compose_html(
            &doc("", "</style><script>"),
            ThemeMode::Light,
            ComposeHtmlOptions::default(),
        );
        assert!(!html.contains("</style><script>"));
        assert!(html.contains("<\\/style><script>"));
    }
}
