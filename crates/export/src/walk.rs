//! 块级 AST → HTML（旧仓 `packages/export/src/walk.ts` 的 Rust 对应）。
//!
//! 标准 Markdown 结构（标题、段落、引用、列表、分隔线、普通代码块、HTML 块、数学块、表格、
//! 图片、`[TOC]` nav、脚注区）在导出侧走这里；公式/图表/代码高亮/图片/行内 HTML 的
//! widget 语义在 [`crate::widgets`] / [`crate::inline`]（与编辑期同构，ADR-0003）。

use std::collections::BTreeMap;

use serde_json::Value;

use crate::ctx::{
    FootnoteRefTarget, MdNode, RenderCtx, children, end_offset_of, footnote_ref_targets, kind,
    offset_of, opt_bool_field, opt_num_field, opt_str_field, str_field,
};
use crate::inline::{is_whole_html_comment, render_footnotes, render_inline_nodes};
use crate::text::{escape_widget, slice_utf16, truncate_utf16};
use crate::types::{ExportWarning, ExportWarningCode};
use crate::widgets::{is_mermaid_block, render_diagram, render_image, render_math, render_table};

/// 块级节点序列 → HTML（旧仓 `renderBlocks`）。
pub fn render_blocks<N: MdNode<Child = N>>(
    nodes: &[N],
    ctx: &mut RenderCtx<'_, '_, N>,
    depth: usize,
) -> String {
    let mut out = String::new();
    for node in nodes {
        if ctx.aborted() {
            break;
        }
        out.push_str(&render_block(node, ctx, depth));
    }
    out
}

/// 单个块级节点 → HTML（旧仓 `renderBlock`）。
pub fn render_block<N: MdNode<Child = N>>(
    node: &N,
    ctx: &mut RenderCtx<'_, '_, N>,
    depth: usize,
) -> String {
    match kind(node) {
        "heading" => render_heading(node, ctx),
        "paragraph" => {
            // `[TOC]` 只认顶层段落：容器内/脚注定义里是普通段落；空目录也退普通段落。
            if depth == 0 && !ctx.toc.is_empty() && is_toc_block(node, ctx) {
                render_toc_nav(ctx)
            } else {
                render_paragraph(node, ctx)
            }
        }
        "blockquote" => format!(
            "<blockquote class=\"md-blockquote\">{}</blockquote>",
            render_blocks(children(node), ctx, depth + 1)
        ),
        "list" => render_list(node, ctx, depth),
        // 直接喂 listItem 只发生在容器内部（mdast 里 listItem 不出现在根），内容按容器深一层。
        "listItem" => render_list_item(node, ctx, false, depth + 1),
        "thematicBreak" => "<hr class=\"md-hr\">".to_string(),
        "code" => {
            if is_mermaid_block(node) {
                let (html, warning) = render_diagram(node, ctx.view);
                if let Some(warning) = warning {
                    ctx.warnings.push(warning);
                }
                html
            } else {
                render_code_block(node, ctx)
            }
        }
        "html" => render_html_block(node, ctx),
        "math" => render_math(node, ctx.view),
        "table" => {
            let mut inl = ctx.inl();
            render_table(node, &mut inl)
        }
        "image" => render_image(node, ctx.view),
        // 定义、脚注定义等不导出的节点：不产生内容，也不污染 warnings。
        _ => String::new(),
    }
}

/// 标题（旧仓 `renderHeading`）：id 只取与大纲同源的 id 表，绝不在这里生成 slug。
fn render_heading<N: MdNode<Child = N>>(node: &N, ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let depth = opt_num_field(node, "depth").unwrap_or(1.0);
    let depth = depth.clamp(1.0, 6.0) as i64;
    let id = offset_of(node).and_then(|offset| ctx.ids.get(&offset));
    if id.is_none() {
        let source: String = children(node)
            .iter()
            .filter_map(|child| child.value())
            .collect();
        ctx.warnings.push(ExportWarning::with_source(
            ExportWarningCode::HeadingIdMissing,
            "标题锚点缺失：与大纲同源的 id 表里没有这个标题，导出物无法跳转",
            source,
        ));
    }
    let attr = match id {
        Some(id) => format!(" id=\"{}\"", escape_widget(id)),
        None => String::new(),
    };
    let mut inl = ctx.inl();
    let inner = render_inline_nodes(children(node), &mut inl);
    format!("<h{depth}{attr}>{inner}</h{depth}>")
}

/// 独占段图判定（旧仓 `soleImageNode`）：paragraph 恰一个实质子节点且是 image，或 link 包单图。
fn sole_image_node<N: MdNode<Child = N>>(node: &N) -> Option<&N> {
    let kids = children(node);
    let substantive: Vec<&N> = kids
        .iter()
        .filter(|child| !(kind(*child) == "text" && str_field(*child, "value").trim().is_empty()))
        .collect();
    if substantive.len() != 1 {
        return None;
    }
    let unit = substantive[0];
    if kind(unit) == "image" {
        return Some(unit);
    }
    if kind(unit) == "link" {
        let images: Vec<&N> = children(unit)
            .iter()
            .filter(|child| kind(*child) == "image")
            .collect();
        if images.len() == 1 {
            return Some(images[0]);
        }
    }
    None
}

/// 段落（旧仓 `renderParagraph`）：独占段图套块图壳 `<p class="md-image-block">`。
fn render_paragraph<N: MdNode<Child = N>>(node: &N, ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let mut inl = ctx.inl();
    let inner = render_inline_nodes(children(node), &mut inl);
    if sole_image_node(node).is_some() {
        format!("<p class=\"md-image-block\">{inner}</p>")
    } else {
        format!("<p>{inner}</p>")
    }
}

/// `[TOC]` 单独一行的判据（旧仓 `isTocBlock`）：段落原文切片 trim 后严格等于 `[toc]`（大小写不敏感）。
/// 判据走原文切片而不是 AST 文本：转义 `\[TOC\]` 的 AST 文本同样是 `[TOC]`。
fn is_toc_block<N: MdNode>(node: &N, ctx: &RenderCtx<'_, '_, N>) -> bool {
    let (Some(from), Some(to)) = (offset_of(node), end_offset_of(node)) else {
        return false;
    };
    let slice = slice_utf16(ctx.source, from as usize, to as usize).trim();
    slice.eq_ignore_ascii_case("[toc]")
}

/// `[TOC]` 目录列表（旧仓 `renderTocList`）：树来自 md-core 的 `build_outline`；`href` 取同一张 id 表。
fn render_toc_list<N: MdNode>(
    nodes: &[crate::input::OutlineNode],
    ctx: &RenderCtx<'_, '_, N>,
) -> String {
    let mut items = String::new();
    for node in nodes {
        let id = ctx.ids.get(&node.from);
        let href = match id {
            Some(id) => format!(" href=\"#{}\"", escape_widget(id)),
            None => String::new(),
        };
        let nested = if node.children.is_empty() {
            String::new()
        } else {
            render_toc_list(&node.children, ctx)
        };
        items.push_str(&format!(
            "<li data-level=\"{}\"><a class=\"md-toc__link\"{href}>{}</a>{nested}</li>",
            node.level,
            escape_widget(&node.text)
        ));
    }
    format!("<ul class=\"md-toc__list\">{items}</ul>")
}

/// `[TOC]` nav（旧仓 `renderTocNav`）：`data-md-toc="true"` 与编辑期 `preview.ts` 逐字同值。
fn render_toc_nav<N: MdNode>(ctx: &RenderCtx<'_, '_, N>) -> String {
    format!(
        "<nav class=\"md-toc\" data-md-toc=\"true\">{}</nav>",
        render_toc_list(ctx.toc, ctx)
    )
}

/// 列表项（旧仓 `renderListItem`）：紧列表首段剥 `<p>`；任务项带禁用 checkbox。
fn render_list_item<N: MdNode<Child = N>>(
    node: &N,
    ctx: &mut RenderCtx<'_, '_, N>,
    tight: bool,
    content_depth: usize,
) -> String {
    let kids = children(node);
    let checked = opt_bool_field(node, "checked");
    let is_task = checked.is_some();
    let checkbox = if is_task {
        format!(
            "<input type=\"checkbox\" class=\"md-task-checkbox\" disabled{}> ",
            if checked == Some(true) {
                " checked"
            } else {
                ""
            }
        )
    } else {
        String::new()
    };
    let class = if is_task {
        "md-list-item md-task-item"
    } else {
        "md-list-item"
    };
    if tight && !kids.is_empty() && kind(&kids[0]) == "paragraph" {
        let first = &kids[0];
        let tail = render_blocks(&kids[1..], ctx, content_depth);
        let lead = {
            let mut inl = ctx.inl();
            format!(
                "{checkbox}{}",
                render_inline_nodes(children(first), &mut inl)
            )
        };
        format!("<li class=\"{class}\">{lead}{tail}</li>")
    } else {
        let inner = render_blocks(kids, ctx, content_depth);
        format!("<li class=\"{class}\">{checkbox}{inner}</li>")
    }
}

/// 列表（旧仓 `renderList`）：loose = `list.spread || 任一项 spread`（M1-17 口径，逐层独立判定）。
fn render_list<N: MdNode<Child = N>>(
    node: &N,
    ctx: &mut RenderCtx<'_, '_, N>,
    depth: usize,
) -> String {
    let items = children(node);
    let is_task_list = items
        .iter()
        .any(|item| opt_bool_field(item, "checked").is_some());
    let ordered = opt_bool_field(node, "ordered") == Some(true);
    let tag = if ordered { "ol" } else { "ul" };
    let start_attr = if ordered {
        match node.get("start").and_then(Value::as_i64) {
            Some(start) if start != 1 => format!(" start=\"{start}\""),
            _ => String::new(),
        }
    } else {
        String::new()
    };
    let class_attr = if is_task_list {
        " class=\"md-list md-task-list\""
    } else {
        " class=\"md-list\""
    };
    let tight = opt_bool_field(node, "spread") != Some(true)
        && !items
            .iter()
            .any(|item| opt_bool_field(item, "spread") == Some(true));
    let mut rendered = String::new();
    for item in items {
        rendered.push_str(&render_list_item(item, ctx, tight, depth + 1));
    }
    format!("<{tag}{class_attr}{start_attr}>{rendered}</{tag}>")
}

/// 普通代码块（旧仓 `renderCodeBlock`）：注入高亮器优先；空/失败 → 转义源码 + 告警。
fn render_code_block<N: MdNode>(node: &N, ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let code = str_field(node, "value");
    let lang = str_field(node, "lang").trim().to_string();
    let html = match ctx.options.code.as_deref() {
        Some(highlighter) => highlighter.highlight(code, &lang).unwrap_or_default(),
        None => String::new(),
    };
    if !html.is_empty() {
        return html;
    }
    if ctx.options.code.is_some() {
        let suffix = if lang.is_empty() {
            String::new()
        } else {
            format!("（{lang}）")
        };
        ctx.warnings.push(ExportWarning::with_source(
            ExportWarningCode::CodeHighlightFailed,
            format!("代码高亮失败，已降级为纯文本{suffix}"),
            truncate_utf16(code, 200),
        ));
    }
    let class = if lang.is_empty() {
        String::new()
    } else {
        format!(" class=\"language-{}\"", escape_widget(&lang))
    };
    format!(
        "<pre class=\"md-code\"><code{class}>{}</code></pre>",
        escape_widget(code)
    )
}

/// HTML 块（旧仓 `walk.ts` `case 'html'`）：
/// - 整块就是一条完整注释 → 保留字面注释（不告警、不落源码块）；
/// - 其余一律显式 DROP → `<pre class="md-html-source">` + `HTML_BLOCK_DROPPED`（零脚本硬约束）。
fn render_html_block<N: MdNode>(node: &N, ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let source = str_field(node, "value");
    if is_whole_html_comment(source) {
        return source.to_string();
    }
    ctx.warnings.push(ExportWarning::with_source(
        ExportWarningCode::HtmlBlockDropped,
        "HTML 块不参与导出渲染（只做行内 HTML），已降级为源码文本",
        truncate_utf16(source, 200),
    ));
    format!(
        "<pre class=\"md-html-source\">{}</pre>",
        escape_widget(source)
    )
}

/// 收集脚注定义：label 用与 `FootnoteIndex` 同一套规则归一化；重复定义首个胜；不递归进定义内部。
fn collect_footnote_definitions<N: MdNode<Child = N>>(
    nodes: &[N],
    into: &mut BTreeMap<String, Vec<N>>,
) {
    for node in nodes {
        if kind(node) == "footnoteDefinition" {
            let raw = opt_str_field(node, "identifier")
                .or_else(|| opt_str_field(node, "label"))
                .unwrap_or("");
            let label = crate::text::normalize_link_label(raw);
            into.entry(label).or_insert_with(|| children(node).to_vec());
            continue;
        }
        if !children(node).is_empty() {
            collect_footnote_definitions(children(node), into);
        }
    }
}

/// 文末脚注区（旧仓 `renderFootnoteSection`）：按索引顺序把每条定义正文用现有块渲染器渲染
/// （容器深一层），再交给 `renderFootnotes` 套结构；引用无定义/取不到内容返回 `None`，宁缺也不留空 `li`。
fn render_footnote_section<N: MdNode<Child = N>>(ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let index = ctx.footnotes;
    let definitions = ctx.footnote_definitions;
    if index.order.is_empty() {
        return String::new();
    }
    let mut rendered: BTreeMap<String, String> = BTreeMap::new();
    for label in &index.order {
        if let Some(nodes) = definitions.get(label) {
            // 脚注定义内容按容器深一层渲染：里面的 `[TOC]` 是普通段落。
            rendered.insert(label.clone(), render_blocks(nodes, ctx, 1));
        }
    }
    render_footnotes(index, |label| rendered.get(label).cloned())
}

/// 收集脚注定义（给渲染编排用）：AST 全树扫描，返回 `归一化 label → 定义子节点`。
pub fn collect_definitions<N: MdNode<Child = N>>(nodes: &[N]) -> BTreeMap<String, Vec<N>> {
    let mut definitions = BTreeMap::new();
    collect_footnote_definitions(nodes, &mut definitions);
    definitions
}

/// 脚注引用落点表（给渲染编排用）：引用源码偏移 → 落点。
pub fn targets(index: &crate::input::FootnoteIndex) -> BTreeMap<u32, FootnoteRefTarget> {
    footnote_ref_targets(index)
}

/// 渲染正文 + 文末脚注区（旧仓 `renderDocument` 的 bodyHtml 部分）。
pub fn render_body<N: MdNode<Child = N>>(ctx: &mut RenderCtx<'_, '_, N>) -> String {
    let ast_children = ctx.ast_children;
    let body = render_blocks(ast_children, ctx, 0);
    let footnotes = render_footnote_section(ctx);
    format!("{body}{footnotes}")
}
