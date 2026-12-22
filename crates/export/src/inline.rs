//! 行内节点 → HTML（旧仓 `packages/widgets/src/render/inline.ts` 的 Rust 对应）。
//!
//! 单一实现：导出的段落/标题/列表项/表格单元格共用；未知节点类型不丢内容（有子节点透传、有值转义）。

use serde_json::Value;

use crate::ctx::{InlCtx, View, children, kind, offset_of, opt_str_field, str_field};
use crate::text::escape_widget;
use crate::types::ExportWarning;
use crate::widgets::{render_image, render_math_value};

/// 链接：只放行非 `javascript:` 等危险协议；不安全协议只保留文字，不出 `href`。
/// 导出期保留 `data-md-action`（模板零脚本，这个属性没有行为，纯粹与编辑期同构）。
fn render_link(node: &Value, ctx: &mut InlCtx<'_, '_>) -> String {
    let url = str_field(node, "url");
    let label = render_inline_nodes(children(node), ctx);
    if url.is_empty() || crate::ctx::is_unsafe_scheme(url) {
        return label;
    }
    let title = match opt_str_field(node, "title") {
        Some(title) if !title.is_empty() => format!(" title=\"{}\"", escape_widget(title)),
        _ => String::new(),
    };
    format!(
        "<a class=\"md-link\" href=\"{}\"{title} data-md-action=\"open-link\">{label}</a>",
        escape_widget(url)
    )
}

/// 整串就是一条 HTML 注释（旧仓 `isWholeHtmlComment`）：`trim()` 后 `<!--` 开头、`-->` 收尾，
/// 且中间不再出现 `-->`。
pub fn is_whole_html_comment(value: &str) -> bool {
    let text = value.trim();
    text.len() >= 7
        && text.starts_with("<!--")
        && text.ends_with("-->")
        && !text[4..text.len() - 3].contains("-->")
}

/// 零属性 `<br>` 例外（旧仓 `BARE_BR_RE`）：`trim()` 后整体就是 `<br>`/`<br/>`/`<br />`（大小写不敏感）。
fn is_bare_line_break(value: &str) -> bool {
    let text = value.trim();
    let lower = text.to_ascii_lowercase();
    if lower.len() < 4 || !lower.starts_with("<br") || !lower.ends_with('>') {
        return false;
    }
    let middle = &lower[3..lower.len() - 1];
    let rest = middle.trim_start();
    rest.is_empty() || rest == "/"
}

/// 空元素：进平衡栈没有意义。
fn is_void_tag(name: &str) -> bool {
    matches!(
        name,
        "area"
            | "base"
            | "br"
            | "col"
            | "embed"
            | "hr"
            | "img"
            | "input"
            | "link"
            | "meta"
            | "param"
            | "source"
            | "track"
            | "wbr"
    )
}

/// 把一段原文里的标签压进 `stack`，返回见到的完整开标签（含空元素）个数。
fn scan_tags(raw: &str, stack: &mut Vec<String>) -> usize {
    // 注释先剥掉（`<!-- ... -->`，非贪婪）。
    let text = strip_comments(raw);
    let bytes = text.as_bytes();
    let mut complete = 0usize;
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] != b'<' {
            i += 1;
            continue;
        }
        // `<(\/?)([a-zA-Z][\w:-]*)`
        let mut j = i + 1;
        let closing = j < bytes.len() && bytes[j] == b'/';
        if closing {
            j += 1;
        }
        let name_start = j;
        if !(j < bytes.len() && bytes[j].is_ascii_alphabetic()) {
            i += 1;
            continue;
        }
        j += 1;
        while j < bytes.len()
            && (bytes[j].is_ascii_alphanumeric()
                || bytes[j] == b'_'
                || bytes[j] == b':'
                || bytes[j] == b'-')
        {
            j += 1;
        }
        let name = text[name_start..j].to_ascii_lowercase();
        // `((?:"[^"]*"|'[^']*'|[^>"'])*)>`
        let attrs_start = j;
        let mut k = j;
        let mut gt = None;
        while k < bytes.len() {
            match bytes[k] {
                b'"' | b'\'' => {
                    let quote = bytes[k];
                    match text[k + 1..].find(quote as char) {
                        Some(rel) => k = k + 1 + rel + 1,
                        None => break,
                    }
                }
                b'>' => {
                    gt = Some(k);
                    break;
                }
                _ => k += 1,
            }
        }
        let Some(gt) = gt else {
            i += 1;
            continue;
        };
        let attrs = &text[attrs_start..gt];
        let self_closing = attrs.trim_end().ends_with('/');
        if closing {
            if stack.last().map(String::as_str) == Some(name.as_str()) {
                stack.pop();
            }
        } else {
            complete += 1;
            if !self_closing && !is_void_tag(&name) {
                stack.push(name);
            }
        }
        i = gt + 1;
    }
    complete
}

fn strip_comments(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(start) = rest.find("<!--") {
        out.push_str(&rest[..start]);
        match rest[start + 4..].find("-->") {
            Some(end) => rest = &rest[start + 4 + end + 3..],
            None => return out,
        }
    }
    out.push_str(rest);
    out
}

struct InlineHtmlRun {
    raw: String,
    escaped: String,
    end: usize,
}

/// 从 `start` 起找一段**标签平衡**的行内 HTML 区间（旧仓 `mergeBalancedHtml`）。
fn merge_balanced_html(nodes: &[Value], start: usize) -> Option<InlineHtmlRun> {
    let mut stack: Vec<String> = Vec::new();
    let mut raw = String::new();
    let mut escaped = String::new();
    let mut complete = 0usize;
    for (i, node) in nodes.iter().enumerate().skip(start) {
        let k = kind(node);
        if k != "html" && k != "text" {
            return None;
        }
        let value = str_field(node, "value");
        raw.push_str(value);
        escaped.push_str(&escape_widget(value));
        if k == "html" {
            complete += scan_tags(value, &mut stack);
        }
        if complete > 0 && stack.is_empty() {
            return Some(InlineHtmlRun {
                raw,
                escaped,
                end: i,
            });
        }
    }
    None
}

/// 行内节点 → HTML（旧仓 `renderInlineNode`）。未知类型：有子节点就透传子节点，有值就转义值。
pub fn render_inline_node(node: &Value, ctx: &mut InlCtx<'_, '_>) -> String {
    let kids = children(node);
    match kind(node) {
        "text" => escape_widget(str_field(node, "value")),
        "emphasis" => format!("<em>{}</em>", render_inline_nodes(kids, ctx)),
        "strong" => format!("<strong>{}</strong>", render_inline_nodes(kids, ctx)),
        "delete" => format!("<del>{}</del>", render_inline_nodes(kids, ctx)),
        "highlight" => format!("<mark>{}</mark>", render_inline_nodes(kids, ctx)),
        "superscript" => format!(
            "<sup class=\"md-sup\">{}</sup>",
            render_inline_nodes(kids, ctx)
        ),
        "subscript" => format!(
            "<sub class=\"md-sub\">{}</sub>",
            render_inline_nodes(kids, ctx)
        ),
        "inlineCode" => format!(
            "<code class=\"md-inline-code\">{}</code>",
            escape_widget(str_field(node, "value"))
        ),
        "inlineMath" => render_math_value(str_field(node, "value"), ctx.view, false),
        "image" => render_image(node, ctx.view),
        "link" => render_link(node, ctx),
        "break" => "<br>".to_string(),
        "footnoteReference" => {
            // 导出期有索引：渲染成带编号与锚点的上标，编号来自 md-core 的索引（按源码偏移定位）。
            let target = offset_of(node).and_then(|offset| ctx.view.footnote_refs.get(&offset));
            if let Some(target) = target {
                return render_footnote_ref(target);
            }
            // 投影路径：编号唯一来源是投影期写进节点的 `data.mdFootnoteIndex`。
            if let Some(index) = node
                .pointer("/data/mdFootnoteIndex")
                .and_then(Value::as_f64)
            {
                if index.fract() == 0.0 && index >= 0.0 {
                    return format!("<sup class=\"md-footnote-ref\">{}</sup>", index as i64);
                }
            }
            // 缺省回落：方括号占位（label 归一化后输出，如 `[A]`）。
            let label = opt_str_field(node, "label")
                .or_else(|| opt_str_field(node, "identifier"))
                .unwrap_or("");
            format!(
                "<sup class=\"md-footnote-ref\">[{}]</sup>",
                escape_widget(&crate::text::normalize_link_label(label))
            )
        }
        "html" => {
            let raw = str_field(node, "value");
            // 整串一条注释 → 字面注释原样输出，在净化器之前判。
            if is_whole_html_comment(raw) {
                return raw.trim().to_string();
            }
            // 零属性 `<br>` 直接出真换行，不进净化器。
            if is_bare_line_break(raw) {
                return "<br>".to_string();
            }
            let cleaned = ctx.view.sanitize(raw);
            let cleaned = cleaned.trim();
            if cleaned.is_empty() {
                escape_widget(raw)
            } else {
                cleaned.to_string()
            }
        }
        _ => {
            if !kids.is_empty() {
                render_inline_nodes(kids, ctx)
            } else {
                match node.get("value") {
                    Some(Value::String(value)) => escape_widget(value),
                    _ => String::new(),
                }
            }
        }
    }
}

/// 脚注引用上标（旧仓 `renderFootnoteRef`）：`<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>`。
pub fn render_footnote_ref(target: &crate::ctx::FootnoteRefTarget) -> String {
    let number = target.index.to_string();
    let inner = match &target.def_id {
        None => number,
        Some(def_id) => format!("<a href=\"#{def_id}\">{number}</a>"),
    };
    format!(
        "<sup class=\"md-footnote-ref\" id=\"{}\">{inner}</sup>",
        target.ref_id
    )
}

/// 文末脚注区（旧仓 `renderFootnotes`）：`<section class="md-footnotes"><hr><ol>…</ol></section>`。
///
/// - 只列**被引用**的脚注，按首次引用顺序（`index.order`），编号就是 `fn-N` 的 N；
/// - `render_content(label)` 给每条正文 HTML；返回 `None` 就不出条目，宁缺也不留空 `li`；
/// - 返回链接只出一个，指向**第一个**引用；
/// - 空索引返回 `''`——无引用不出空区。
pub fn render_footnotes(
    index: &crate::input::FootnoteIndex,
    render_content: impl Fn(&str) -> Option<String>,
) -> String {
    if index.order.is_empty() {
        return String::new();
    }
    let mut items = Vec::new();
    for (position, label) in index.order.iter().enumerate() {
        if !index.defs.contains_key(label) {
            continue;
        }
        let Some(content) = render_content(label) else {
            continue;
        };
        let first = index
            .refs
            .iter()
            .find(|reference| &reference.label == label);
        let back = match first {
            None => String::new(),
            Some(reference) => format!(
                "<a class=\"md-footnote-back\" href=\"#fnref-{}\">↩</a>",
                reference.index
            ),
        };
        items.push(format!(
            "<li id=\"fn-{}\">{content}{back}</li>",
            position + 1
        ));
    }
    if items.is_empty() {
        return String::new();
    }
    format!(
        "<section class=\"md-footnotes\"><hr><ol>{}</ol></section>",
        items.join("")
    )
}

/// 行内节点序列 → HTML（旧仓 `renderInlineNodes`）：合并标签平衡的行内 HTML 区间后整体净化。
pub fn render_inline_nodes(nodes: &[Value], ctx: &mut InlCtx<'_, '_>) -> String {
    let mut out = String::new();
    let mut i = 0usize;
    while i < nodes.len() {
        let node = &nodes[i];
        if kind(node) == "html" {
            // 单个零属性 `<br>` 必须先判掉，否则会被平衡合并路径吃掉。
            if is_bare_line_break(str_field(node, "value")) {
                out.push_str("<br>");
                i += 1;
                continue;
            }
            if let Some(run) = merge_balanced_html(nodes, i) {
                let cleaned = ctx.view.sanitize(&run.raw);
                let cleaned = cleaned.trim();
                if cleaned.is_empty() {
                    out.push_str(&run.escaped);
                } else {
                    out.push_str(cleaned);
                }
                i = run.end + 1;
                continue;
            }
        }
        out.push_str(&render_inline_node(node, ctx));
        i += 1;
    }
    out
}

/// 只给测试/诊断用：按 View 渲染一段行内节点（无告警收集）。
pub fn render_inline_nodes_with_view(nodes: &[Value], view: &View<'_>) -> String {
    let mut warnings: Vec<ExportWarning> = Vec::new();
    let mut ctx = InlCtx {
        view,
        warnings: &mut warnings,
    };
    render_inline_nodes(nodes, &mut ctx)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::utf16_len;
    use serde_json::json;

    #[test]
    fn bare_br_and_whole_comments() {
        assert!(is_bare_line_break("<br>"));
        assert!(is_bare_line_break(" <BR /> "));
        assert!(!is_bare_line_break("<br class=\"x\">"));
        assert!(!is_bare_line_break("<brx>"));
        assert!(is_whole_html_comment("<!-- a -->"));
        assert!(is_whole_html_comment("  <!-- a\nb --> "));
        assert!(!is_whole_html_comment("<!-- a --> x <!-- b -->"));
        assert!(!is_whole_html_comment("<!-- a --><!-- b -->"));
        assert!(is_whole_html_comment("<!---->"));
    }

    #[test]
    fn balanced_html_run_matches_tag_stack() {
        let nodes = vec![
            json!({"type":"html","value":"<kbd>"}),
            json!({"type":"text","value":"Ctrl"}),
            json!({"type":"html","value":"</kbd>"}),
        ];
        let mut stack = Vec::new();
        assert_eq!(scan_tags("<kbd>", &mut stack), 1);
        assert_eq!(stack, vec!["kbd".to_string()]);
        assert_eq!(scan_tags("</kbd>", &mut stack), 0);
        assert!(stack.is_empty());
        let run = merge_balanced_html(&nodes, 0).unwrap();
        assert_eq!(run.raw, "<kbd>Ctrl</kbd>");
        assert_eq!(run.end, 2);
        // 未闭合 → 无区间
        assert!(merge_balanced_html(&nodes[..2], 0).is_none());
        // `<div class="a>b">` 属性里的 `>` 不算标签结束
        let mut stack = Vec::new();
        assert_eq!(scan_tags("<div class=\"a>b\">", &mut stack), 1);
        assert_eq!(stack, vec!["div".to_string()]);
    }

    #[test]
    fn utf16_helper_sanity() {
        assert_eq!(utf16_len("a"), 1);
    }
}
