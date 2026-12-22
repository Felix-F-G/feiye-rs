//! 扉页（Feiye）导出 crate：旧仓 `packages/export` 的 Rust 对应物（R2-4 完整管线）。
//!
//! 能力：`Document`/mdast AST → 完整 HTML 文档（`export_html`）或正文片段（`render_document` /
//! `export_body`）；`walk` 全节点（标题/段落/引用/列表/表格/脚注区/HTML 块/数学块/`[TOC]` nav）、
//! `compose-html`（CSP 逐字、`<html data-theme>`、`<title>`、`<style>`）、资源内联（CSS/字体/图片 data URI）、
//! `print` CSS/页眉页脚、告警/错误码与 `ExportResult` 形状（对齐旧仓 1.12.2 的 `packages/export`）。
//!
//! 与旧仓的边界（ADR-0003/0004/0011）：
//! - 导出 HTML **零脚本**：块级 HTML 一律降级源码（整块注释除外），行内 HTML 走注入净化器（不注入则转义）；
//! - 标题 `id` 只取 [`fye_md_core::heading_ids`]，`[TOC]` 只取 [`fye_md_core::build_outline`]，
//!   脚注编号只取 [`fye_md_core::build_footnotes_from_text`]；本 crate 不另写 slug/编号规则；
//! - 真实 KaTeX / Shiki / Mermaid / DOMPurify / 资源读取留 TS 侧注入（R2-4 Tier 1 固定 profile 用 fake）；
//!   Rust 侧只编排与产出同构 HTML（oracle 差分见 `tests/oracle_diff.rs` 与 `crates/md-core/docs/oracle-diff.md` §7.7）。
//!
//! 模块 ↔ 旧仓映射见 `README.md`。

#![forbid(unsafe_code)]

use std::collections::BTreeMap;

use fye_md_core::{
    Document, FootnoteIndex as CoreFootnoteIndex, FootnoteWarningKind as CoreFootnoteWarningKind,
    OutlineNode as CoreOutlineNode, ParsedDocument, build_footnotes_from_text, build_outline,
    heading_ids, parse_document,
};
use serde_json::Value;

pub mod assets;
pub mod compose;
pub mod ctx;
pub mod inline;
pub mod input;
pub mod print;
pub mod render;
pub mod text;
pub mod tokens;
pub mod types;
pub mod walk;
pub mod widgets;

pub use compose::{ComposeHtmlOptions, EXPORT_CSP, GENERATOR_NAME, compose_html, guard_css};
pub use input::{
    FootnoteDef, FootnoteIndex, FootnoteRef, FootnoteWarning, FootnoteWarningKind, OutlineNode,
    RenderInput,
};
pub use print::{
    PRINT_CSS, PRINT_PAGE_DEFAULTS, PrintHeaderFooter, PrintPageDefaults,
    compose_print_header_footer,
};
pub use render::{build_css, normalize_error, render_document_with};
pub use text::{escape_html, escape_widget};
pub use types::{
    AssetData, AssetLoader, CodeHighlighter, DiagramRenderer, ExportArtifact, ExportError,
    ExportErrorCode, ExportOptions, ExportResult, ExportStyleSheets, ExportWarning,
    ExportWarningCode, ImageMode, MathRenderError, MathRenderer, RenderedDocument, RenderedMeta,
    ResolvedTheme, Sanitizer, ThemeMode,
};
pub use walk::{render_block, render_blocks};

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// `Document` → 正文 HTML 片段（旧仓 `renderDocument(...).bodyHtml` 的便捷入口）。
///
/// 默认选项：无代码高亮/数学/图表/净化/资源读取注入（普通代码块转义源码、公式落错误面板、
/// 图块 `DIAGRAM_FAILED` 降级、行内 HTML 转义、图片占位）。需要完整管线（CSP/样式/告警）用
/// [`export_html`]。
///
/// 没有原文：`[TOC]` 不识别（同旧仓 `options.source` 缺省口径），脚注引用退回 `[label]`。
pub fn render_document(doc: &Document) -> String {
    let ids = heading_ids(doc);
    let outline: Vec<OutlineNode> = build_outline(doc)
        .into_iter()
        .map(convert_outline)
        .collect();
    let footnotes = FootnoteIndex::default();
    let ast = match serde_json::to_value(doc) {
        Ok(ast) => ast,
        Err(_) => return String::new(),
    };
    let input = RenderInput {
        ast: &ast,
        source: "",
        front_matter_title: None,
        heading_ids: &ids,
        outline: &outline,
        footnotes: &footnotes,
    };
    let options = ExportOptions::default();
    render_document_with(&input, &options)
        .map(|doc| doc.body_html)
        .unwrap_or_default()
}

/// Markdown → 正文 HTML 片段（`parse_document` + 渲染的便捷入口；默认选项，含原文）。
///
/// 与 [`export_html`] 的区别：只返回 `<main>` 内的 body 片段，不含 CSP/样式/`ExportResult`。
pub fn export_body(markdown: &str) -> String {
    let options = ExportOptions::default();
    render_markdown(markdown, &options)
        .map(|doc| doc.body_html)
        .unwrap_or_default()
}

/// Markdown → 完整 HTML 文档（旧仓 `exportHtml` 的 Rust 对应）：跨边界只回 [`ExportResult`]。
///
/// 流程：`parse_document`（md-core）→ 装配 `RenderInput`（AST + 原文 + front matter title +
/// `heading_ids` + `build_outline` + `build_footnotes_from_text`）→ `render_document_with` →
/// `compose_html`（`<html data-theme>`、CSP、`<title>`、`<style>`、可选 print）。
pub fn export_html(markdown: &str, options: &ExportOptions) -> ExportResult {
    match render_markdown(markdown, options) {
        Ok(doc) => {
            let html = compose_html(
                &doc,
                options.theme.mode,
                ComposeHtmlOptions {
                    print: options.print,
                },
            );
            ExportResult::ok(ExportArtifact {
                html,
                warnings: doc.warnings,
                title: doc.meta.title,
            })
        }
        Err(error) => ExportResult::err(normalize_error(error)),
    }
}

/// 解析 + 渲染（不含 compose）：供 [`export_html`] / [`export_body`] 共用。
fn render_markdown(
    markdown: &str,
    options: &ExportOptions,
) -> Result<RenderedDocument, ExportError> {
    let parsed = parse_document(markdown);
    render_parsed(&parsed, markdown, options)
}

/// 从 `ParsedDocument` 装配输入并渲染：md-core 是标题 id / 大纲 / 脚注 / title 的唯一来源。
fn render_parsed(
    parsed: &ParsedDocument,
    markdown: &str,
    options: &ExportOptions,
) -> Result<RenderedDocument, ExportError> {
    let ast = serde_json::to_value(&parsed.ast).map_err(|error| {
        ExportError::new(ExportErrorCode::BadAst, format!("AST 序列化失败：{error}"))
    })?;
    let ids = heading_ids(&parsed.ast);
    let outline: Vec<OutlineNode> = build_outline(&parsed.ast)
        .into_iter()
        .map(convert_outline)
        .collect();
    let footnotes = convert_footnotes(&build_footnotes_from_text(&parsed.text));
    let title = parsed
        .front_matter
        .as_ref()
        .and_then(|front_matter| front_matter.data.as_ref())
        .and_then(|data| data.get("title"))
        .and_then(Value::as_str);
    let input = RenderInput {
        ast: &ast,
        source: markdown,
        front_matter_title: title,
        heading_ids: &ids,
        outline: &outline,
        footnotes: &footnotes,
    };
    render_document_with(&input, options)
}

/// md-core 大纲节点 → 导出镜像（字段逐一对应）。
fn convert_outline(node: CoreOutlineNode) -> OutlineNode {
    OutlineNode {
        id: node.id,
        level: node.level,
        text: node.text,
        line: node.line,
        from: node.from,
        to: node.to,
        children: node.children.into_iter().map(convert_outline).collect(),
    }
}

/// md-core 脚注索引 → 导出镜像（编号/顺序/告警的唯一来源仍是 md-core）。
fn convert_footnotes(index: &CoreFootnoteIndex) -> FootnoteIndex {
    let defs = index
        .defs
        .iter()
        .map(|(label, def)| {
            (
                label.clone(),
                FootnoteDef {
                    label: def.label.clone(),
                    from: def.from,
                    to: def.to,
                    content_from: def.content_from,
                    content_to: def.content_to,
                },
            )
        })
        .collect();
    let refs = index
        .refs
        .iter()
        .map(|reference| FootnoteRef {
            label: reference.label.clone(),
            from: reference.from,
            to: reference.to,
            index: reference.index,
        })
        .collect();
    let warnings = index
        .warnings
        .iter()
        .map(|warning| FootnoteWarning {
            kind: convert_footnote_warning_kind(warning.kind),
            label: warning.label.clone(),
            from: warning.from,
            to: warning.to,
            kept_from: warning.kept_from,
        })
        .collect();
    FootnoteIndex {
        order: index.order.clone(),
        defs,
        refs,
        warnings,
    }
}

fn convert_footnote_warning_kind(kind: CoreFootnoteWarningKind) -> FootnoteWarningKind {
    match kind {
        CoreFootnoteWarningKind::Duplicate => FootnoteWarningKind::Duplicate,
        CoreFootnoteWarningKind::Missing => FootnoteWarningKind::Missing,
        CoreFootnoteWarningKind::Unreferenced => FootnoteWarningKind::Unreferenced,
    }
}

/// 测试/诊断用：从显式输入渲染（`oracle_diff` 直接喂 md-core 快照契约输入）。
pub fn render_with_input(
    input: &RenderInput<'_>,
    options: &ExportOptions,
) -> Result<RenderedDocument, ExportError> {
    render_document_with(input, options)
}

/// 测试/诊断用：从 `Document` 构造 JSON 视图（`oracle_diff` 与 `export_html` 同路径）。
pub fn document_to_json(doc: &Document) -> Result<Value, ExportError> {
    serde_json::to_value(doc).map_err(|error| {
        ExportError::new(ExportErrorCode::BadAst, format!("AST 序列化失败：{error}"))
    })
}

/// `ParsedDocument` 装配出的渲染上下文：(`ast` JSON, `heading_ids`, `outline`, `footnotes`, `title`)。
pub type ParsedContext = (
    Value,
    BTreeMap<u32, String>,
    Vec<OutlineNode>,
    FootnoteIndex,
    Option<String>,
);

/// 测试/诊断用：`ParsedDocument` → [`ParsedContext`]。
pub fn context_from_parsed(parsed: &ParsedDocument) -> Result<ParsedContext, ExportError> {
    let ast = document_to_json(&parsed.ast)?;
    let ids = heading_ids(&parsed.ast);
    let outline = build_outline(&parsed.ast)
        .into_iter()
        .map(convert_outline)
        .collect();
    let footnotes = convert_footnotes(&build_footnotes_from_text(&parsed.text));
    let title = parsed
        .front_matter
        .as_ref()
        .and_then(|front_matter| front_matter.data.as_ref())
        .and_then(|data| data.get("title"))
        .and_then(Value::as_str)
        .map(str::to_string);
    Ok((ast, ids, outline, footnotes, title))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct FakeMath;
    impl MathRenderer for FakeMath {
        fn render_to_string(
            &self,
            tex: &str,
            display_mode: bool,
        ) -> Result<String, MathRenderError> {
            Ok(format!(
                "<span class=\"oracle-math{}\">{}</span>",
                if display_mode {
                    " oracle-math--display"
                } else {
                    ""
                },
                escape_html(tex)
            ))
        }
    }

    struct FakeDiagram;
    impl DiagramRenderer for FakeDiagram {
        fn render(
            &self,
            code: &str,
            key: &str,
            _theme_variables: &BTreeMap<String, String>,
        ) -> Result<String, String> {
            Ok(format!(
                "<svg data-oracle-key=\"{}\">{}</svg>",
                escape_html(key),
                escape_html(code)
            ))
        }
    }

    struct FakeCode;
    impl CodeHighlighter for FakeCode {
        fn highlight(&self, _code: &str, _lang: &str) -> Result<String, String> {
            Ok(String::new())
        }
    }

    struct MapSanitizer;
    impl Sanitizer for MapSanitizer {
        fn sanitize(&self, html: &str) -> String {
            if html.contains("<script") {
                String::new()
            } else {
                html.to_string()
            }
        }
    }

    struct MapLoader(BTreeMap<String, AssetData>);
    impl AssetLoader for MapLoader {
        fn load(&self, src: &str) -> Result<Option<AssetData>, String> {
            Ok(self.0.get(src).cloned())
        }
    }

    fn oracle_options() -> ExportOptions {
        let mut options = ExportOptions::oracle_base();
        options.math = Some(Box::new(FakeMath));
        options.diagram = Some(Box::new(FakeDiagram));
        options.code = Some(Box::new(FakeCode));
        options
    }

    fn artifact(result: ExportResult) -> ExportArtifact {
        match result {
            ExportResult::Ok { ok, value } => {
                assert!(ok);
                value
            }
            ExportResult::Err { code, message, .. } => {
                panic!("expected ok, got {code:?}: {message}")
            }
        }
    }

    #[test]
    fn renders_body_fragment_with_default_options() {
        let md = "# 标题\n\n段落 **加粗** 与 `code`。\n\n```rust\nfn main() {}\n```\n\n---\n";
        assert_eq!(
            export_body(md),
            "<h1 id=\"标题\">标题</h1><p>段落 <strong>加粗</strong> 与 <code class=\"md-inline-code\">code</code>。</p><pre class=\"md-code\"><code class=\"language-rust\">fn main() {}</code></pre><hr class=\"md-hr\">"
        );
    }

    #[test]
    fn heading_ids_match_outline_ids() {
        let md = "# 重名\n\n## 重名\n\n## 重名\n";
        let html = export_body(md);
        assert!(html.contains("<h1 id=\"重名\">"));
        assert!(html.contains("<h2 id=\"重名-1\">"));
        assert!(html.contains("<h2 id=\"重名-2\">"));
    }

    #[test]
    fn escapes_text_attributes_and_raw_inline_html() {
        assert_eq!(
            escape_html("a & b < c > d \"e\" 'f'"),
            "a &amp; b &lt; c &gt; d &quot;e&quot; 'f'"
        );
        assert_eq!(
            escape_widget("a & b < c > d \"e\" 'f'"),
            "a &amp; b &lt; c &gt; d &quot;e&quot; &#39;f&#39;"
        );
        let md = "# <script>alert(1)</script>\n\n[x](https://a.b/?q=\"1\"&y=2)\n";
        let html = export_body(md);
        assert!(!html.contains("<script>"));
        assert!(html.contains("&lt;script&gt;"));
        assert!(html.contains("href=\"https://a.b/?q=&quot;1&quot;&amp;y=2\""));
    }

    #[test]
    fn front_matter_is_not_rendered_in_body() {
        let md = "---\ntitle: x\n---\n\n# H1\n";
        assert_eq!(export_body(md), "<h1 id=\"h1\">H1</h1>");
    }

    #[test]
    fn links_images_math_and_breaks_with_fake_renderers() {
        let md = "a [link](https://a.b \"T\") ![alt](x.png) $x+1$\nnext\n";
        let mut options = oracle_options();
        options.theme = ResolvedTheme::light();
        let out = artifact(export_html(md, &options));
        assert!(out.html.contains("<a class=\"md-link\" href=\"https://a.b\" title=\"T\" data-md-action=\"open-link\">link</a>"));
        assert!(out.html.contains("<span class=\"md-image md-image--unresolved\" data-md-state=\"unresolved\"><span class=\"md-image-alt\">alt</span><a class=\"md-image-src\" href=\"x.png\" data-md-action=\"open-link\">alt</a></span>"));
        assert!(out.html.contains("<span class=\"md-math md-math--inline\"><span class=\"oracle-math\">x+1</span></span>\nnext</p>"));
        assert_eq!(out.warnings.len(), 1);
        assert_eq!(out.warnings[0].code, ExportWarningCode::ImageNotEmbedded);
        assert_eq!(out.warnings[0].source.as_deref(), Some("x.png"));
    }

    #[test]
    fn full_document_has_fixed_csp_theme_title_and_zero_script() {
        let md = "# 标题\n\n<script>alert(1)</script>\n\n<div onclick=\"x\">raw</div>\n";
        let options = oracle_options();
        let out = artifact(export_html(md, &options));
        assert!(
            out.html
                .starts_with("<!doctype html>\n<html lang=\"zh-CN\" data-theme=\"light\">\n")
        );
        assert!(out.html.contains(&format!(
            "<meta http-equiv=\"Content-Security-Policy\" content=\"{EXPORT_CSP}\">"
        )));
        assert!(
            out.html
                .contains("<meta name=\"generator\" content=\"扉页\">")
        );
        assert!(out.html.contains("<title>标题</title>"));
        assert!(out.html.contains("<style>:root {\n  --md-font-family:"));
        assert!(out.html.contains(
            "<body class=\"md-export\">\n<main class=\"md-document\" data-md-mode=\"export\">\n"
        ));
        assert!(!out.html.contains("<script>"));
        assert!(!out.html.contains("<div onclick"));
        assert!(
            out.html.contains(
                "<pre class=\"md-html-source\">&lt;script&gt;alert(1)&lt;/script&gt;</pre>"
            )
        );
        assert_eq!(out.title, "标题");
        let codes: Vec<ExportWarningCode> =
            out.warnings.iter().map(|warning| warning.code).collect();
        assert_eq!(
            codes,
            vec![
                ExportWarningCode::HtmlBlockDropped,
                ExportWarningCode::HtmlBlockDropped
            ]
        );
    }

    #[test]
    fn toc_nav_uses_outline_and_source_slice() {
        let md = "# A\n\n## B\n\n[TOC]\n\n段落\n";
        let options = oracle_options();
        let out = artifact(export_html(md, &options));
        assert!(out.html.contains("<nav class=\"md-toc\" data-md-toc=\"true\"><ul class=\"md-toc__list\"><li data-level=\"1\"><a class=\"md-toc__link\" href=\"#a\">A</a><ul class=\"md-toc__list\"><li data-level=\"2\"><a class=\"md-toc__link\" href=\"#b\">B</a></li></ul></li></ul></nav>"));
        // 转义 `\[TOC\]` 的 AST 文本也是 `[TOC]`，但原文切片不是 → 普通段落。
        let escaped = export_body("\\[TOC\\]\n\n# A\n");
        assert!(escaped.contains("<p>[TOC]</p>"));
        // 容器里的 `[TOC]` 是普通段落。
        let nested = export_body("> [TOC]\n\n# A\n");
        assert!(nested.contains("<blockquote class=\"md-blockquote\"><p>[TOC]</p></blockquote>"));
    }

    #[test]
    fn footnote_refs_and_section_come_from_md_core_index() {
        let md = "# 脚注\n\n正文[^a] 与 [^b]。\n\n[^a]: 甲\n[^b]: 乙\n";
        let options = oracle_options();
        let out = artifact(export_html(md, &options));
        assert!(out.html.contains(
            "<sup class=\"md-footnote-ref\" id=\"fnref-1\"><a href=\"#fn-1\">1</a></sup>"
        ));
        assert!(out.html.contains(
            "<sup class=\"md-footnote-ref\" id=\"fnref-2\"><a href=\"#fn-2\">2</a></sup>"
        ));
        assert!(out.html.contains("<section class=\"md-footnotes\"><hr><ol><li id=\"fn-1\"><p>甲</p><a class=\"md-footnote-back\" href=\"#fnref-1\">↩</a></li><li id=\"fn-2\"><p>乙</p><a class=\"md-footnote-back\" href=\"#fnref-2\">↩</a></li></ol></section>"));
        // 引用无定义：remark 把 `[^nope]` 降级成纯文本、源码原样保留；编号仍按首次引用顺序
        //（`nope` 占 1、`a` 编 2，与编辑期一致），记 FOOTNOTE_MISSING。
        let missing = artifact(export_html("甲[^nope] 乙[^a]\n\n[^a]: A\n", &options));
        assert!(missing.html.contains("甲[^nope] 乙<sup class=\"md-footnote-ref\" id=\"fnref-2\"><a href=\"#fn-2\">2</a></sup>"));
        assert!(missing.html.contains(
            "<li id=\"fn-2\"><p>A</p><a class=\"md-footnote-back\" href=\"#fnref-2\">↩</a></li>"
        ));
        assert!(
            missing
                .warnings
                .iter()
                .any(|warning| warning.code == ExportWarningCode::FootnoteMissing)
        );
        // 无定义且无其它引用：不出空脚注区、不吞文本。
        let only_missing = artifact(export_html("正文[^x]。\n", &options));
        assert!(only_missing.html.contains("<p>正文[^x]。</p>"));
        assert!(!only_missing.html.contains("md-footnotes"));
    }

    #[test]
    fn title_fallback_chain_uses_front_matter_h1_then_doc_path() {
        let options = oracle_options();
        let fm = artifact(export_html("---\ntitle: 来自 fm\n---\n\n# H1\n", &options));
        assert_eq!(fm.title, "来自 fm");
        assert!(fm.html.contains("<title>来自 fm</title>"));
        let h1 = artifact(export_html("# 来自 H1\n", &options));
        assert_eq!(h1.title, "来自 H1");
        let none = artifact(export_html("段落\n", &options));
        assert_eq!(none.title, "oracle");
        let mut custom = oracle_options();
        custom.doc_path = "D:\\notes\\我的文档.md".to_string();
        let custom_out = artifact(export_html("段落\n", &custom));
        assert_eq!(custom_out.title, "我的文档");
    }

    #[test]
    fn injects_style_sheets_and_print_variant() {
        let mut options = oracle_options();
        options.style_sheets = ExportStyleSheets {
            structural: Some("body{color:red}".to_string()),
            katex: Some("@font-face{src:url(fonts/a.woff2) format('woff2'), url(fonts/a.woff) format('woff')}".to_string()),
            code: Some("pre{background:#eee}".to_string()),
        };
        let out = artifact(export_html("段落\n", &options));
        assert!(out.html.contains("}\n\n\nbody{color:red}\n\n@font-face{src:url(fonts/a.woff2) format('woff2')}\n\npre{background:#eee}</style>"));
        // 显式 katex 空串 = 显式不要（不烤表）。
        options.style_sheets.katex = Some(String::new());
        let out = artifact(export_html("段落\n", &options));
        assert!(!out.html.contains("@font-face"));
        // print：body 类 + PRINT_CSS 内联。
        let mut print = oracle_options();
        print.print = true;
        let out = artifact(export_html("段落\n", &print));
        assert!(
            out.html
                .contains("<body class=\"md-export md-export--print\">")
        );
        assert!(out.html.contains(PRINT_CSS));
        assert!(out.html.contains("print-color-adjust: exact;"));
    }

    #[test]
    fn asset_loader_inlines_images_and_css_urls() {
        let mut map = BTreeMap::new();
        map.insert(
            "a.png".to_string(),
            AssetData {
                data_uri: "data:image/png;base64,AAAA".to_string(),
                bytes: 3,
            },
        );
        map.insert(
            "fonts/f.woff2".to_string(),
            AssetData {
                data_uri: "data:font/woff2;base64,BBBB".to_string(),
                bytes: 4,
            },
        );
        let mut options = oracle_options();
        options.asset_loader = Some(Box::new(MapLoader(map)));
        options.style_sheets.structural = Some("@font-face{src:url(fonts/f.woff2)}".to_string());
        let out = artifact(export_html("![a](a.png)\n", &options));
        assert!(out.html.contains("<img class=\"md-image\" src=\"data:image/png;base64,AAAA\" alt=\"a\" loading=\"lazy\" referrerpolicy=\"no-referrer\">"));
        assert!(
            out.html
                .contains("@font-face{src:url(\"data:font/woff2;base64,BBBB\")}")
        );
        assert!(out.warnings.is_empty());
        // 超过单图上限 → IMAGE_TOO_LARGE + 占位。
        let mut big = BTreeMap::new();
        big.insert(
            "big.png".to_string(),
            AssetData {
                data_uri: "data:image/png;base64,BIG".to_string(),
                bytes: 99,
            },
        );
        let mut options = oracle_options();
        options.max_image_bytes = Some(10);
        options.asset_loader = Some(Box::new(MapLoader(big)));
        let out = artifact(export_html("![a](big.png)\n", &options));
        assert!(out.html.contains("md-image--unresolved"));
        assert!(
            out.warnings
                .iter()
                .any(|warning| warning.code == ExportWarningCode::ImageTooLarge)
        );
        // link 模式：保留原 URL、零 warning。
        let mut link = oracle_options();
        link.image_mode = ImageMode::Link;
        let out = artifact(export_html("![a](a.png)\n", &link));
        assert!(out.html.contains("src=\"a.png\""));
        assert!(out.warnings.is_empty());
    }

    #[test]
    fn sanitizer_only_affects_inline_html_and_block_html_is_dropped() {
        let mut options = oracle_options();
        options.sanitize = Some(Box::new(MapSanitizer));
        let out = artifact(export_html(
            "a <b>ok</b> <script>x</script> b\n\n<div>block</div>\n",
            &options,
        ));
        assert!(
            out.html
                .contains("a <b>ok</b> &lt;script&gt;x&lt;/script&gt; b")
        );
        assert!(
            out.html
                .contains("<pre class=\"md-html-source\">&lt;div&gt;block&lt;/div&gt;</pre>")
        );
        assert!(!out.html.contains("<div>block</div>"));
        assert_eq!(out.warnings.len(), 1);
        assert_eq!(out.warnings[0].code, ExportWarningCode::HtmlBlockDropped);
    }

    #[test]
    fn renderer_failures_degrade_with_warnings() {
        // 无图表渲染器 → DIAGRAM_FAILED + 源码错误态。
        let mut options = ExportOptions::oracle_base();
        options.code = Some(Box::new(FakeCode));
        let out = artifact(export_html("```mermaid\ngraph TD\n```\n", &options));
        assert!(out.html.contains("md-diagram--error"));
        assert!(
            out.warnings
                .iter()
                .any(|warning| warning.code == ExportWarningCode::DiagramFailed)
        );
        // 渲染器抛错 → DIAGRAM_FAILED（带原因）。
        struct BadDiagram;
        impl DiagramRenderer for BadDiagram {
            fn render(
                &self,
                _code: &str,
                _key: &str,
                _vars: &BTreeMap<String, String>,
            ) -> Result<String, String> {
                Err("boom".to_string())
            }
        }
        options.diagram = Some(Box::new(BadDiagram));
        let out = artifact(export_html("```mermaid\ngraph TD\n```\n", &options));
        assert!(
            out.warnings
                .iter()
                .any(|warning| warning.code == ExportWarningCode::DiagramFailed
                    && warning.message.contains("boom"))
        );
        // 代码高亮失败 → CODE_HIGHLIGHT_FAILED + 转义源码。
        let out = artifact(export_html("```js\nconst x = 1\n```\n", &oracle_options()));
        assert!(out.html.contains(
            "<pre class=\"md-code\"><code class=\"language-js\">const x = 1</code></pre>"
        ));
        assert!(out.warnings.iter().any(|warning| warning.code
            == ExportWarningCode::CodeHighlightFailed
            && warning.message == "代码高亮失败，已降级为纯文本（js）"));
        // 数学渲染器抛错 → 错误面板（不抛）。
        struct BadMath;
        impl MathRenderer for BadMath {
            fn render_to_string(
                &self,
                _tex: &str,
                _display: bool,
            ) -> Result<String, MathRenderError> {
                Err(MathRenderError {
                    message: "KaTeX 语法错误".to_string(),
                    position: Some(0),
                })
            }
        }
        let mut options = oracle_options();
        options.math = Some(Box::new(BadMath));
        let out = artifact(export_html("$x$\n", &options));
        assert!(out.html.contains("md-math--inline md-math--error"));
        assert!(out.html.contains("KaTeX 语法错误"));
        // 无数学渲染器 → 错误面板（不抛）。
        let out = artifact(export_html("$x$\n", &ExportOptions::oracle_base()));
        assert!(out.html.contains("md-math--inline md-math--error"));
        assert!(out.html.contains("渲染失败"));
    }

    #[test]
    fn bad_ast_returns_error_result_not_panic() {
        let options = ExportOptions::default();
        let ast = json!({"type": "paragraph", "children": []});
        let ids = BTreeMap::new();
        let outline = Vec::new();
        let footnotes = FootnoteIndex::default();
        let input = RenderInput {
            ast: &ast,
            source: "",
            front_matter_title: None,
            heading_ids: &ids,
            outline: &outline,
            footnotes: &footnotes,
        };
        let error = render_document_with(&input, &options).unwrap_err();
        assert_eq!(error.code, ExportErrorCode::BadAst);
        let result = ExportResult::err(error);
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(json["ok"], false);
        assert_eq!(json["code"], "EXPORT_BAD_AST");
        assert!(json.get("details").is_none());
        // 成功形状：{ok:true, value:{html,warnings,title}}。
        let json = serde_json::to_value(ExportResult::ok(ExportArtifact {
            html: "h".to_string(),
            warnings: vec![ExportWarning::new(ExportWarningCode::ImageNotEmbedded, "m")],
            title: "t".to_string(),
        }))
        .unwrap();
        assert_eq!(json["ok"], true);
        assert_eq!(json["value"]["html"], "h");
        assert_eq!(json["value"]["title"], "t");
        assert_eq!(json["value"]["warnings"][0]["code"], "IMAGE_NOT_EMBEDDED");
        assert!(json["value"]["warnings"][0].get("source").is_none());
    }

    #[test]
    fn heading_id_missing_warns_and_omits_id() {
        let options = ExportOptions::default();
        let ast = json!({"type":"root","children":[{"type":"heading","depth":1,"children":[{"type":"text","value":"标题"}]}]});
        let ids = BTreeMap::new();
        let outline = Vec::new();
        let footnotes = FootnoteIndex::default();
        let input = RenderInput {
            ast: &ast,
            source: "",
            front_matter_title: None,
            heading_ids: &ids,
            outline: &outline,
            footnotes: &footnotes,
        };
        let doc = render_document_with(&input, &options).unwrap();
        assert_eq!(doc.body_html, "<h1>标题</h1>");
        assert_eq!(doc.warnings.len(), 1);
        assert_eq!(doc.warnings[0].code, ExportWarningCode::HeadingIdMissing);
        assert_eq!(doc.warnings[0].source.as_deref(), Some("标题"));
    }

    #[test]
    fn normalize_link_label_matches_md_core() {
        for label in ["note", "  Foo\tbar  ", "中文 标签", "a\nb", ""] {
            assert_eq!(
                text::normalize_link_label(label),
                fye_md_core::normalize_link_label(label),
                "label {label:?}"
            );
        }
    }

    #[test]
    fn tokens_mirror_theme_light_values() {
        let css = tokens::tokens_to_root_css(ThemeMode::Light);
        assert!(css.starts_with(":root {\n  --md-font-family: -apple-system"));
        assert!(css.ends_with("  --md-print-font-size: 11pt;\n}"));
        assert_eq!(
            tokens::token_value(ThemeMode::Light, "--md-fg"),
            Some("#2b2a27")
        );
        assert_eq!(
            tokens::token_value(ThemeMode::Dark, "--md-fg"),
            Some("#d9d7d2")
        );
        let mermaid = tokens::tokens_to_mermaid_theme(None);
        assert_eq!(
            mermaid.get("background").map(String::as_str),
            Some("#faf9f7")
        );
        assert_eq!(mermaid.len(), 17);
    }

    #[test]
    fn print_defaults_and_header_footer_match_old() {
        let defaults = PRINT_PAGE_DEFAULTS;
        assert_eq!(defaults.paper, "A4");
        assert_eq!(defaults.margin_mm_top, 20.0);
        assert_eq!(defaults.margin_mm_right, 18.0);
        assert!((defaults.margin_top - 20.0 / 25.4).abs() < 1e-12);
        assert!((defaults.margin_left - 18.0 / 25.4).abs() < 1e-12);
        let hf = compose_print_header_footer(ThemeMode::Light);
        assert_eq!(
            hf.header_template,
            "<div style=\"width:100%;font-size:9px;font-family:-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif;color:#6e6c66;box-sizing:border-box;overflow:hidden;padding:0 18mm;\"><span class=\"date\" style=\"float:right;\"></span><span class=\"title\"></span></div>"
        );
        assert_eq!(
            hf.footer_template,
            "<div style=\"width:100%;font-size:9px;font-family:-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif;color:#6e6c66;box-sizing:border-box;overflow:hidden;text-align:center;\"><span class=\"pageNumber\"></span><span> / </span><span class=\"totalPages\"></span></div>"
        );
    }
}
