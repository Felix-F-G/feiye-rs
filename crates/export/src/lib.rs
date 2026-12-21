//! 扉页（Feiye）导出 crate：旧仓 `packages/export` 的 Rust 对应物（M0 骨架）。
//!
//! **M0 状态：入口占位**。交付 `Document` → HTML 字符串的最小渲染（标题/段落/代码/
//! 分隔线/行内节点）与真实测试；完整导出管线（walk、资源内联、CSP 模板、打印、KaTeX/
//! Shiki 适配器、脚注区、TOC nav）归 R2-4，对齐基准是旧仓 1.12.2 的 `packages/export`。
//!
//! 与旧仓的边界（ADR-0003/0004/0011）：
//! - 预览与导出同源（单一渲染器）；Rust 侧只产出 HTML 片段/文档骨架，不另起渲染语义；
//! - 导出 HTML 零脚本：M0 对行内 HTML 做转义（不保留原始标签），白名单净化器归 R2-4；
//! - 标题 id 只取 [`fye_md_core::heading_ids`]，不在本 crate 另写 slug。

#![forbid(unsafe_code)]

use std::collections::BTreeMap;

use fye_md_core::{Block, CodeBlock, Document, Heading, Inline, Paragraph, heading_ids};

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// 转义 HTML 文本/属性（旧仓 `compose-html.ts` `escapeText` 口径：`& < > "`）。
pub fn escape_html(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

/// `Document` → HTML 片段（旧仓 `renderDocument(...).bodyHtml` 的 M0 占位）。
///
/// M0 形状对齐旧仓 `walk.ts` 的已实现子集：
/// - 标题 `<hN id="...">`，id 取 `heading_ids` 同源表；缺失时退化为无 id（R2-4 加告警）；
/// - 段落 `<p>...</p>`；代码块 `<pre class="md-code"><code[ class="language-x"]>...</code></pre>`；
///   分隔线 `<hr class="md-hr">`；
/// - front matter 不进正文（旧仓导出由 `meta` 消费，M0 无 meta）。
///
/// 行内 HTML 在 M0 统一转义为文本（零脚本优先；白名单净化器归 R2-4）。
pub fn render_document(doc: &Document) -> String {
    let ids = heading_ids(doc);
    let mut out = String::new();
    for block in &doc.children {
        match block {
            Block::Heading(heading) => out.push_str(&render_heading(heading, &ids)),
            Block::Paragraph(paragraph) => out.push_str(&render_paragraph(paragraph)),
            Block::Code(code) => out.push_str(&render_code(code)),
            Block::ThematicBreak(_) => out.push_str("<hr class=\"md-hr\">"),
            Block::FrontMatter(_) => {}
        }
    }
    out
}

/// Markdown → 正文 HTML 片段（`parse_document` + [`render_document`] 的便捷入口）。
///
/// M0 只返回 `<main class="md-document" data-md-mode="export">` 内的 body 片段，
/// 不含 `<html>`/CSP/样式（`composeHtml` 对应物归 R2-4）。
pub fn export_html(markdown: &str) -> String {
    let parsed = fye_md_core::parse_document(markdown);
    render_document(&parsed.ast)
}

fn render_heading(heading: &Heading, ids: &BTreeMap<u32, String>) -> String {
    let level = heading.level.clamp(1, 6);
    let attr = match ids.get(&heading.span.from) {
        Some(id) => format!(" id=\"{}\"", escape_html(id)),
        None => String::new(),
    };
    format!(
        "<h{level}{attr}>{}</h{level}>",
        render_inlines(&heading.children)
    )
}

fn render_paragraph(paragraph: &Paragraph) -> String {
    format!("<p>{}</p>", render_inlines(&paragraph.children))
}

fn render_code(code: &CodeBlock) -> String {
    let lang = code.lang.trim();
    let class = if lang.is_empty() {
        String::new()
    } else {
        format!(" class=\"language-{}\"", escape_html(lang))
    };
    format!(
        "<pre class=\"md-code\"><code{class}>{}</code></pre>",
        escape_html(&code.value)
    )
}

fn render_inlines(nodes: &[Inline]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Inline::Text(text) => out.push_str(&escape_html(&text.value)),
            Inline::Code(code) => {
                out.push_str(&format!("<code>{}</code>", escape_html(&code.value)))
            }
            Inline::InlineMath(math) => {
                // M0 无 KaTeX 渲染器：按纯文本转义输出（R2-4 接渲染器）。
                out.push_str(&format!(
                    "<span class=\"md-math-inline\">{}</span>",
                    escape_html(&math.value)
                ));
            }
            Inline::Emphasis(em) => {
                out.push_str(&format!("<em>{}</em>", render_inlines(&em.children)));
            }
            Inline::Strong(strong) => {
                out.push_str(&format!(
                    "<strong>{}</strong>",
                    render_inlines(&strong.children)
                ));
            }
            Inline::Link(link) => {
                let title = match &link.title {
                    Some(title) => format!(" title=\"{}\"", escape_html(title)),
                    None => String::new(),
                };
                out.push_str(&format!(
                    "<a href=\"{}\"{title}>{}</a>",
                    escape_html(&link.url),
                    render_inlines(&link.children)
                ));
            }
            Inline::Image(image) => {
                let title = match &image.title {
                    Some(title) => format!(" title=\"{}\"", escape_html(title)),
                    None => String::new(),
                };
                out.push_str(&format!(
                    "<img src=\"{}\" alt=\"{}\"{title}>",
                    escape_html(&image.url),
                    escape_html(&image.alt)
                ));
            }
            Inline::SoftBreak(_) => out.push('\n'),
            Inline::HardBreak(_) => out.push_str("<br>\n"),
            // 零脚本：原始行内 HTML 一律转义为文本（白名单净化器归 R2-4）。
            Inline::Html(html) => out.push_str(&escape_html(&html.value)),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_headings_paragraphs_code_and_hr() {
        let md = "# 标题\n\n段落 **加粗** 与 `code`。\n\n```rust\nfn main() {}\n```\n\n---\n";
        let html = export_html(md);
        assert_eq!(
            html,
            "<h1 id=\"标题\">标题</h1><p>段落 <strong>加粗</strong> 与 <code>code</code>。</p><pre class=\"md-code\"><code class=\"language-rust\">fn main() {}</code></pre><hr class=\"md-hr\">"
        );
    }

    #[test]
    fn heading_ids_match_outline_ids() {
        let md = "# 重名\n\n## 重名\n\n## 重名\n";
        let html = export_html(md);
        assert!(html.contains("<h1 id=\"重名\">"));
        assert!(html.contains("<h2 id=\"重名-1\">"));
        assert!(html.contains("<h2 id=\"重名-2\">"));
    }

    #[test]
    fn escapes_text_attributes_and_raw_inline_html() {
        assert_eq!(
            escape_html("a & b < c > d \"e\""),
            "a &amp; b &lt; c &gt; d &quot;e&quot;"
        );
        let md = "# <script>alert(1)</script>\n\n[x](https://a.b/?q=\"1\"&y=2)\n";
        let html = export_html(md);
        assert!(!html.contains("<script>"));
        assert!(html.contains("&lt;script&gt;"));
        assert!(html.contains("href=\"https://a.b/?q=&quot;1&quot;&amp;y=2\""));
    }

    #[test]
    fn front_matter_is_not_rendered_in_body() {
        let md = "---\ntitle: x\n---\n\n# H1\n";
        assert_eq!(export_html(md), "<h1 id=\"h1\">H1</h1>");
    }

    #[test]
    fn links_images_math_and_breaks() {
        let md = "a [link](https://a.b \"T\") ![alt](x.png) $x+1$\nnext\n";
        let html = export_html(md);
        assert!(html.contains("<a href=\"https://a.b\" title=\"T\">link</a>"));
        assert!(html.contains("<img src=\"x.png\" alt=\"alt\">"));
        assert!(html.contains("<span class=\"md-math-inline\">x+1</span>"));
        assert!(html.contains("</span>\nnext</p>"));
    }
}
