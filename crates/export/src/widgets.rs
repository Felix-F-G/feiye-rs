//! widget 节点的导出渲染（旧仓 `packages/widgets/src/render/{image,math,table,mermaid}.ts` 的 Rust 对应）。
//!
//! 纯字符串输出：图片只经 `view.resolve_image_src`（不读文件/网络）；公式/图表/高亮由注入渲染器出，
//! 本模块不内置 KaTeX / Mermaid / Shiki。结构、class、`data-md-*` 与编辑期同构（ADR-0003）。

use serde_json::Value;

use crate::ctx::{InlCtx, MdNode, View, children, kind, opt_str_field, str_field};
use crate::inline::render_inline_nodes;
use crate::text::{escape_widget, slice_utf16, truncate_utf16, utf16_len};
use crate::types::{ExportWarning, ExportWarningCode, MathRenderError};

/// 公式布局：行内 / 块级。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Placement {
    /// 行内（`<span>`）。
    Inline,
    /// 块级（`<div>`）。
    Block,
}

/// 通用错误文案（旧仓 `GENERIC_ERROR_MESSAGE`）。
const GENERIC_ERROR_MESSAGE: &str = "渲染失败";

/// 取 UTF-16 下标处的字符（越界 → `None`）。
fn char_at_utf16(value: &str, position: usize) -> Option<&str> {
    let mut units = 0usize;
    for (byte_index, ch) in value.char_indices() {
        if units == position {
            let end = byte_index + ch.len_utf8();
            return Some(&value[byte_index..end]);
        }
        units += ch.len_utf16();
        if units > position {
            return Some(&value[byte_index..byte_index + ch.len_utf8()]);
        }
    }
    None
}

/// 源码原文 + 出错位置标记（旧仓 `renderSourceWithMark`）：先按原始偏移切分、再三段各自转义。
fn render_source_with_mark(tex: &str, position: Option<usize>) -> String {
    let Some(position) = position else {
        return escape_widget(tex);
    };
    if position > utf16_len(tex) {
        return escape_widget(tex);
    }
    if position == utf16_len(tex) {
        return format!(
            "{}<span class=\"md-math-error__token md-math-error__token--end\" aria-hidden=\"true\"></span>",
            escape_widget(tex)
        );
    }
    let before = slice_utf16(tex, 0, position);
    let token = char_at_utf16(tex, position).unwrap_or("");
    let after_start = position + token.encode_utf16().count();
    let after = slice_utf16(tex, after_start, utf16_len(tex));
    format!(
        "{}<span class=\"md-math-error__token\">{}</span>{}",
        escape_widget(before),
        escape_widget(token),
        escape_widget(after)
    )
}

/// 公式错误面板（旧仓 `renderMathError`）：一行摘要在前、源码原文在后；行内分支全用 span。
fn render_math_error(tex: &str, placement: Placement, info: Option<&MathRenderError>) -> String {
    let (open, summary_tag, source_tag) = match placement {
        Placement::Inline => ("span", "span", "span"),
        Placement::Block => ("div", "p", "pre"),
    };
    let summary = info
        .map(|info| info.message.as_str())
        .filter(|message| !message.is_empty())
        .unwrap_or(GENERIC_ERROR_MESSAGE);
    let position = info.and_then(|info| info.position);
    format!(
        "<{open} class=\"md-math md-math--{placement} md-math--error\" data-md-state=\"error\" role=\"alert\"><{summary_tag} class=\"md-math-error__summary\">{}</{summary_tag}><{source_tag} class=\"md-math-error__source\">{}</{source_tag}></{open}>",
        escape_widget(summary),
        render_source_with_mark(tex, position),
        placement = placement_str(placement),
    )
}

fn placement_str(placement: Placement) -> &'static str {
    match placement {
        Placement::Inline => "inline",
        Placement::Block => "block",
    }
}

/// 公式渲染（旧仓 `renderMath`）：渲染器错误/空结果 → 错误面板，绝不抛。
pub fn render_math_value(tex: &str, view: &View<'_>, display_mode: bool) -> String {
    let placement = if display_mode {
        Placement::Block
    } else {
        Placement::Inline
    };
    let html = match view.math {
        None => return render_math_error(tex, placement, None),
        Some(renderer) => match renderer.render_to_string(tex, display_mode) {
            Ok(html) => html,
            Err(error) => return render_math_error(tex, placement, Some(&error)),
        },
    };
    if html.is_empty() {
        return render_math_error(tex, placement, None);
    }
    match placement {
        Placement::Inline => format!("<span class=\"md-math md-math--inline\">{html}</span>"),
        Placement::Block => format!("<div class=\"md-math md-math--block\">{html}</div>"),
    }
}

/// 块级公式节点渲染（旧仓 `renderToHtml` 的 `math` 分支）。
pub fn render_math<N: MdNode>(node: &N, view: &View<'_>) -> String {
    render_math_value(str_field(node, "value"), view, true)
}

/// 图片占位（旧仓 `renderPlaceholder`）：`withLink` 时保留「点开看源」路径。
fn render_placeholder(url: &str, alt: &str, with_link: bool) -> String {
    let label = if alt.is_empty() { url } else { alt };
    let link = if with_link {
        format!(
            "<a class=\"md-image-src\" href=\"{}\" data-md-action=\"open-link\">{}</a>",
            escape_widget(url),
            escape_widget(label)
        )
    } else {
        String::new()
    };
    format!(
        "<span class=\"md-image md-image--unresolved\" data-md-state=\"unresolved\"><span class=\"md-image-alt\">{}</span>{link}</span>",
        escape_widget(alt)
    )
}

/// 宽度注记 → 内联 style（旧仓 `imageWidthStyle`）：`min(Wpx, 100%)`；无注记/非法 → 空串。
fn image_width_style<N: MdNode>(node: &N) -> String {
    let Some(width) = crate::ctx::image_width_of(node) else {
        return String::new();
    };
    if width <= 0.0 {
        return String::new();
    }
    let px = format_js_number(width);
    let valid = !px.is_empty()
        && px.chars().all(|ch| ch.is_ascii_digit() || ch == '.')
        && px.chars().filter(|ch| *ch == '.').count() <= 1
        && px.chars().next().is_some_and(|ch| ch.is_ascii_digit())
        && px.chars().last().is_some_and(|ch| ch.is_ascii_digit());
    if !valid {
        return String::new();
    }
    format!(" style=\"width:min({px}px, 100%)\"")
}

/// JS `String(number)` 的近似：整数值输出无小数点，其余走最短表示；超大/科学计数法返回空（被上面挡掉）。
fn format_js_number(value: f64) -> String {
    if value.fract() == 0.0 && value.abs() < 1e21 {
        format!("{}", value as i64)
    } else {
        format!("{value}")
    }
}

/// 图片渲染（旧仓 `renderImage`）：不安全协议/解析不到 → 占位，绝不抛、不出破图。
pub fn render_image<N: MdNode>(node: &N, view: &View<'_>) -> String {
    let url = str_field(node, "url");
    let alt = opt_str_field(node, "alt").unwrap_or("");
    let title = opt_str_field(node, "title");
    // 不安全协议：不解析、不出链接。
    if url.is_empty() || crate::ctx::is_unsafe_scheme(url) {
        return render_placeholder(url, alt, false);
    }
    let Some(src) = view.resolve_image_src(url) else {
        return render_placeholder(url, alt, true);
    };
    let alt = escape_widget(alt);
    let title = match title {
        Some(title) if !title.is_empty() => format!(" title=\"{}\"", escape_widget(title)),
        _ => String::new(),
    };
    let width = image_width_style(node);
    format!(
        "<img class=\"md-image\" src=\"{}\" alt=\"{}\"{title}{width} loading=\"lazy\" referrerpolicy=\"no-referrer\">",
        escape_widget(&src),
        alt
    )
}

/// 表格单元格 class（旧仓 `cellClass`）。
fn cell_class(alignment: Option<&str>, head: bool) -> String {
    let mut classes = vec!["md-table__cell"];
    if head {
        classes.push("md-table__cell--head");
    }
    match alignment {
        Some("left") => classes.push("md-table__cell--left"),
        Some("center") => classes.push("md-table__cell--center"),
        Some("right") => classes.push("md-table__cell--right"),
        _ => {}
    }
    classes.join(" ")
}

fn normalize_align(value: Option<&str>) -> Option<&'static str> {
    match value {
        Some("left") => Some("left"),
        Some("center") => Some("center"),
        Some("right") => Some("right"),
        _ => None,
    }
}

/// 一行的 HTML：缺列补空、多列截断，保证每行列数与表头一致（旧仓 `renderRow`）。
fn render_row<N: MdNode<Child = N>>(
    row: Option<&N>,
    columns: usize,
    aligns: &[Option<&'static str>],
    ctx: &mut InlCtx<'_, '_>,
    head: bool,
) -> String {
    let cells: &[N] = row.map(children).unwrap_or(&[]);
    let tag = if head { "th" } else { "td" };
    let scope = if head { " scope=\"col\"" } else { "" };
    let mut html = String::new();
    for index in 0..columns {
        let alignment = aligns.get(index).copied().flatten();
        let content = match cells.get(index) {
            Some(cell) => render_inline_nodes(children(cell), ctx),
            None => String::new(),
        };
        html.push_str(&format!(
            "<{tag} class=\"{}\"{scope}>{content}</{tag}>",
            cell_class(alignment, head)
        ));
    }
    format!("<tr class=\"md-table__row\">{html}</tr>")
}

/// 表格渲染（旧仓 `renderTable`）：结构非法（没有行 / 表头没有单元格）返回空串（调用方降级源码）。
pub fn render_table<N: MdNode<Child = N>>(node: &N, ctx: &mut InlCtx<'_, '_>) -> String {
    let rows = children(node);
    let header = rows.first();
    let columns = header.map(|row| children(row).len()).unwrap_or(0);
    if rows.is_empty() || columns == 0 {
        return String::new();
    }
    let align: Vec<Option<&str>> = node
        .get("align")
        .and_then(Value::as_array)
        .map(|values| {
            values
                .iter()
                .map(|value| value.as_str())
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let aligns: Vec<Option<&'static str>> = (0..columns)
        .map(|index| normalize_align(align.get(index).copied().flatten()))
        .collect();
    let head = render_row(header, columns, &aligns, ctx, true);
    let mut body = String::new();
    for row in rows.iter().skip(1) {
        body.push_str(&render_row(Some(row), columns, &aligns, ctx, false));
    }
    format!(
        "<div class=\"md-table md-table--scroll\"><table class=\"md-table__grid\"><thead>{head}</thead>{}</table></div>",
        if body.is_empty() {
            String::new()
        } else {
            format!("<tbody>{body}</tbody>")
        }
    )
}

/// 32 位 FNV-1a（旧仓 `hashKey`）：按 UTF-16 code unit 迭代，返回无前导零的 base36。
pub fn hash_key(value: &str) -> String {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in value.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    to_base36(hash)
}

fn to_base36(mut value: u32) -> String {
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    if value == 0 {
        return "0".to_string();
    }
    let mut out = Vec::new();
    while value > 0 {
        out.push(DIGITS[(value % 36) as usize]);
        value /= 36;
    }
    out.reverse();
    String::from_utf8(out).expect("base36 ascii")
}

/// Mermaid 缓存 key = 主题 id + 代码哈希（旧仓 `mermaidCacheKey`）。
pub fn mermaid_cache_key(code: &str, theme_id: &str) -> String {
    format!("mermaid:{theme_id}:{}", hash_key(code))
}

/// 围栏语言为 `mermaid`（大小写不敏感）的代码块才是图（旧仓 `isMermaidBlock`）。
pub fn is_mermaid_block<N: MdNode>(node: &N) -> bool {
    kind(node) == "code" && str_field(node, "lang").trim().to_lowercase() == "mermaid"
}

/// 图表 HTML（旧仓 `renderMermaid`）：缓存命中 → ready + SVG；未命中 → loading 骨架。
pub fn render_mermaid<N: MdNode>(node: &N, view: &View<'_>) -> String {
    let code = if kind(node) == "code" {
        str_field(node, "value")
    } else {
        ""
    };
    let key = mermaid_cache_key(code, view.theme_id);
    let cached = view.cache.get(&key);
    let ready = cached.is_some_and(|svg| !svg.is_empty());
    let body = match (ready, cached) {
        (true, Some(svg)) => svg.clone(),
        _ => "<span class=\"md-diagram__skeleton\" aria-hidden=\"true\"></span>".to_string(),
    };
    let state = if ready { "ready" } else { "loading" };
    let busy = if ready { "" } else { " aria-busy=\"true\"" };
    format!(
        "<div class=\"md-diagram\" data-md-state=\"{state}\" data-md-key=\"{}\"{busy}>{body}</div>",
        escape_widget(&key)
    )
}

/// 图表错误态（旧仓 `renderMermaidError`）：图标位 + 一行原因 + 折叠源码。
pub fn render_mermaid_error(message: &str, source: &str) -> String {
    format!(
        "<div class=\"md-diagram md-diagram--error\" data-md-state=\"error\" role=\"alert\"><p class=\"md-diagram__error\">{}</p><pre class=\"md-widget__source\">{}</pre></div>",
        escape_widget(message),
        escape_widget(source)
    )
}

/// 图表错误态源码片段（旧仓 `code.slice(0, 200)`）。
pub fn diagram_warning_source(code: &str) -> &str {
    truncate_utf16(code, 200)
}

/// 渲染图表节点（导出侧主动渲染，不等编辑期 IntersectionObserver；旧仓 `walk.renderDiagram`）。
///
/// 返回 (HTML, 可选告警)。成功时把 SVG 灌进缓存，随后走 [`render_mermaid`] 出与编辑期同构的 ready 壳。
pub fn render_diagram<N: MdNode>(node: &N, view: &mut View<'_>) -> (String, Option<ExportWarning>) {
    let code = str_field(node, "value");
    let key = mermaid_cache_key(code, view.theme_id);
    let Some(diagram) = view.diagram else {
        return (
            render_mermaid_error("本次导出未注入图表渲染器", code),
            Some(ExportWarning::with_source(
                ExportWarningCode::DiagramFailed,
                "没有可用的 Mermaid 渲染器，已降级为源码 + 错误态",
                diagram_warning_source(code),
            )),
        );
    };
    let theme_variables = view.mermaid_theme_variables();
    match diagram.render(code, &key, &theme_variables) {
        Ok(svg) if !svg.is_empty() => {
            view.cache.insert(key, svg);
            (render_mermaid(node, view), None)
        }
        Ok(_) => {
            let message = "渲染器返回空 SVG";
            (
                render_mermaid_error(message, code),
                Some(ExportWarning::with_source(
                    ExportWarningCode::DiagramFailed,
                    format!("Mermaid 渲染失败，已降级为源码 + 错误态：{message}"),
                    diagram_warning_source(code),
                )),
            )
        }
        Err(message) => (
            render_mermaid_error(&message, code),
            Some(ExportWarning::with_source(
                ExportWarningCode::DiagramFailed,
                format!("Mermaid 渲染失败，已降级为源码 + 错误态：{message}"),
                diagram_warning_source(code),
            )),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn fnv_key_matches_old_js_hash() {
        // 旧仓 FNV-1a 32 位 + base36（快照里 mermaid-widget 的 key 为 mermaid:light:18n5ghu）。
        let code = "flowchart LR\n  A[开始] --> B{判断}\n  B -->|是| C[结束]";
        assert_eq!(hash_key(code), "18n5ghu");
        assert_eq!(mermaid_cache_key(code, "light"), "mermaid:light:18n5ghu");
        assert_eq!(hash_key(""), "ztntfp"); // 0x811c9dc5 的 base36
    }

    #[test]
    fn math_error_panel_and_fake_renderer() {
        struct Fake;
        impl crate::types::MathRenderer for Fake {
            fn render_to_string(
                &self,
                tex: &str,
                display_mode: bool,
            ) -> Result<String, MathRenderError> {
                if tex == "bad" {
                    return Err(MathRenderError {
                        message: "语法错误".to_string(),
                        position: Some(1),
                    });
                }
                Ok(format!(
                    "<span class=\"oracle-math{}\">{}</span>",
                    if display_mode {
                        " oracle-math--display"
                    } else {
                        ""
                    },
                    escape_widget(tex)
                ))
            }
        }
        let assets = std::collections::BTreeMap::new();
        let options = crate::types::ExportOptions {
            math: Some(Box::new(Fake)),
            ..crate::types::ExportOptions::default()
        };
        let view = View::from_options(&options, std::collections::BTreeMap::new(), &assets);
        assert_eq!(
            render_math_value("x^2", &view, false),
            "<span class=\"md-math md-math--inline\"><span class=\"oracle-math\">x^2</span></span>"
        );
        assert_eq!(
            render_math_value("\\frac{a}{b}", &view, true),
            "<div class=\"md-math md-math--block\"><span class=\"oracle-math oracle-math--display\">\\frac{a}{b}</span></div>"
        );
        assert_eq!(
            render_math_value("bad", &view, false),
            "<span class=\"md-math md-math--inline md-math--error\" data-md-state=\"error\" role=\"alert\"><span class=\"md-math-error__summary\">语法错误</span><span class=\"md-math-error__source\">b<span class=\"md-math-error__token\">a</span>d</span></span>"
        );
        assert!(!render_math_value("x", &view, true).contains("md-math--error"));
    }

    #[test]
    fn image_render_placeholder_and_width() {
        let options = crate::types::ExportOptions::default();
        let assets = std::collections::BTreeMap::new();
        let view = View::from_options(&options, std::collections::BTreeMap::new(), &assets);
        assert_eq!(
            render_image(&json!({"type":"image","url":"a.png","alt":"图"}), &view),
            "<span class=\"md-image md-image--unresolved\" data-md-state=\"unresolved\"><span class=\"md-image-alt\">图</span><a class=\"md-image-src\" href=\"a.png\" data-md-action=\"open-link\">图</a></span>"
        );
        assert_eq!(
            render_image(
                &json!({"type":"image","url":"javascript:alert(1)","alt":"x"}),
                &view
            ),
            "<span class=\"md-image md-image--unresolved\" data-md-state=\"unresolved\"><span class=\"md-image-alt\">x</span></span>"
        );
        let mut map = std::collections::BTreeMap::new();
        map.insert("a.png".to_string(), "data:image/png;base64,AA".to_string());
        let view = View::from_options(&options, std::collections::BTreeMap::new(), &map);
        assert_eq!(
            render_image(
                &json!({"type":"image","url":"a.png","alt":"a","title":"t","data":{"mdImageWidth":{"width":320,"attrFrom":1,"attrTo":2}}}),
                &view
            ),
            "<img class=\"md-image\" src=\"data:image/png;base64,AA\" alt=\"a\" title=\"t\" style=\"width:min(320px, 100%)\" loading=\"lazy\" referrerpolicy=\"no-referrer\">"
        );
        assert_eq!(
            render_image(
                &json!({"type":"image","url":"data:image/gif;base64,AA","alt":""}),
                &view
            ),
            "<img class=\"md-image\" src=\"data:image/gif;base64,AA\" alt=\"\" loading=\"lazy\" referrerpolicy=\"no-referrer\">"
        );
    }
}
