//! 大纲与标题锚点：旧仓 `packages/markdown-core/src/outline.ts` 的 Rust 对应（R2-1：改走 mdast AST）。
//!
//! 纯函数、不缓存、不持有文档状态：文档一变就整棵重建，调用方按 `version` 丢弃过期结果。
//!
//! **id 的唯一来源是 [`heading_ids`]**：大纲侧栏与导出 HTML 共用同一份 id 表，
//! 每个标题（含空标题、纯标点标题）都占一个 id，避免 `-1`/`-2` 序号错位。
//! 空标题不进大纲树，但仍占 id（与旧仓一致）。
//!
//! 遍历口径：递归整棵 AST（块引用/列表/脚注定义里的标题也进大纲，文档顺序），
//! 与旧仓 `outline.ts::collectHeadings` 一致；代码块里的 `#` 天然不算（不在 heading 节点里）。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::ast::{Document, Node, inline_text};
use crate::slug::Slugger;
use crate::text::Offset;

/// 大纲节点（旧仓 `OutlineNode` 逐字段对应）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OutlineNode {
    /// GitHub 风格锚点，文档内唯一（重复标题追加 `-1`、`-2`…）。
    pub id: String,
    /// 1–6。
    pub level: u8,
    /// 去掉行内标记的纯文本。
    pub text: String,
    /// 标题所在行，1 基。
    pub line: u32,
    /// 标题节点起点（含 `#` / setext 下划线行；UTF-16 offset）。
    pub from: Offset,
    /// 标题节点终点，半开区间。
    pub to: Offset,
    /// 子标题（层级归一化：跳级不补空节点）。
    pub children: Vec<OutlineNode>,
}

struct HeadingAnchor {
    id: String,
    level: u8,
    text: String,
    line: u32,
    from: Offset,
    to: Offset,
}

fn normalize_text(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn collect_headings<'a>(node: &'a Node, out: &mut Vec<&'a Node>) {
    if node.kind() == "heading" {
        out.push(node);
        return;
    }
    for child in node.children() {
        collect_headings(child, out);
    }
}

fn heading_anchors(ast: &Document) -> Vec<HeadingAnchor> {
    let mut headings: Vec<&Node> = Vec::new();
    for node in &ast.children {
        collect_headings(node, &mut headings);
    }
    let mut slugger = Slugger::new();
    let mut anchors = Vec::with_capacity(headings.len());
    for heading in headings {
        let Some(position) = heading.position() else {
            continue;
        };
        let text = normalize_text(&inline_text(heading.children()));
        let id = if crate::slug::slug(&text).is_empty() {
            slugger.slug("section")
        } else {
            slugger.slug(&text)
        };
        anchors.push(HeadingAnchor {
            id,
            level: heading.get_u32("depth").unwrap_or(1).clamp(1, 6) as u8,
            text,
            line: position.start.line,
            from: position.start.offset,
            to: position.end.offset,
        });
    }
    anchors
}

/// 文档内标题 id 序列：`key` = 标题节点的 `from` 偏移（UTF-16 offset）。
///
/// **遍历所有标题**：空标题与纯标点标题同样消耗一次 slug 占位，否则大纲跳过空标题后
/// 与导出侧的 `-1`/`-2` 序号错位。导出 HTML 与大纲共用本函数。
pub fn heading_ids(ast: &Document) -> BTreeMap<Offset, String> {
    heading_anchors(ast)
        .into_iter()
        .map(|anchor| (anchor.from, anchor.id))
        .collect()
}

/// AST → 标题树（旧仓 `buildOutline`）。
///
/// 层级归一化：`#` 后直接跟 `###` 时 `###` 挂到 `#` 下，不补空节点；文档以 h3 开头
/// 不造伪根。空标题不进树，但它的 id 已被 [`heading_ids`] 占掉。
pub fn build_outline(ast: &Document) -> Vec<OutlineNode> {
    let mut roots: Vec<OutlineNode> = Vec::new();
    let mut stack: Vec<OutlineNode> = Vec::new();
    for anchor in heading_anchors(ast) {
        if anchor.text.is_empty() {
            continue;
        }
        let node = OutlineNode {
            id: anchor.id,
            level: anchor.level,
            text: anchor.text,
            line: anchor.line,
            from: anchor.from,
            to: anchor.to,
            children: Vec::new(),
        };
        loop {
            let should_pop = stack.last().is_some_and(|top| top.level >= node.level);
            if !should_pop {
                break;
            }
            let popped = stack.pop().expect("checked non-empty");
            match stack.last_mut() {
                Some(parent) => parent.children.push(popped),
                None => roots.push(popped),
            }
        }
        stack.push(node);
    }
    while let Some(popped) = stack.pop() {
        match stack.last_mut() {
            Some(parent) => parent.children.push(popped),
            None => roots.push(popped),
        }
    }
    roots
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse_document;

    fn outline(markdown: &str) -> Vec<OutlineNode> {
        build_outline(&parse_document(markdown).ast)
    }

    fn flatten(nodes: &[OutlineNode], depth: usize) -> Vec<String> {
        let mut out = Vec::new();
        for node in nodes {
            out.push(format!("{depth}:{}:{}", node.level, node.id));
            out.extend(flatten(&node.children, depth + 1));
        }
        out
    }

    #[test]
    fn front_matter_is_not_a_heading() {
        let markdown = "---\ntitle: x\ntags: [a, b]\n---\n\n# H1\n\n## H2\n";
        assert_eq!(flatten(&outline(markdown), 0), vec!["0:1:h1", "1:2:h2"]);
    }

    #[test]
    fn empty_document_and_plain_text_have_no_outline() {
        assert!(outline("").is_empty());
        assert!(outline("plain text\n\nno headings here\n").is_empty());
    }

    #[test]
    fn heading_text_line_and_utf16_positions() {
        let markdown = "# Title\n\nintro\n\n## Second\n";
        let tree = outline(markdown);
        let first = &tree[0];
        let second = &first.children[0];
        assert_eq!(
            (
                first.level,
                first.text.as_str(),
                first.line,
                first.from,
                first.to
            ),
            (1, "Title", 1, 0, 7)
        );
        assert_eq!(
            crate::text::slice_utf16(markdown, first.from, first.to),
            Some("# Title")
        );
        assert_eq!(
            (
                second.level,
                second.text.as_str(),
                second.line,
                second.from,
                second.to
            ),
            (2, "Second", 5, 16, 25)
        );
        assert_eq!(
            crate::text::slice_utf16(markdown, second.from, second.to),
            Some("## Second")
        );
    }

    #[test]
    fn setext_heading_covers_underline() {
        let markdown = "Alpha\n=====\n";
        let tree = outline(markdown);
        let node = &tree[0];
        assert_eq!(
            (
                node.level,
                node.text.as_str(),
                node.line,
                node.from,
                node.to
            ),
            (1, "Alpha", 1, 0, 11)
        );
        assert_eq!(
            crate::text::slice_utf16(markdown, node.from, node.to),
            Some("Alpha\n=====")
        );
    }

    #[test]
    fn nesting_and_skip_levels() {
        assert_eq!(
            flatten(&outline("# A\n\n## B\n\n### C\n\n## D\n\n# E\n"), 0),
            vec!["0:1:a", "1:2:b", "2:3:c", "1:2:d", "0:1:e"]
        );
        let tree = outline("## B\n\n##### E\n");
        assert_eq!(tree[0].children[0].level, 5);
        assert_eq!(
            flatten(&outline("### C\n\n#### D\n"), 0),
            vec!["0:3:c", "1:4:d"]
        );
    }

    #[test]
    fn duplicate_titles_get_stable_unique_ids() {
        let ast = parse_document("# Same\n\n# Same\n\n# Same\n").ast;
        let once = build_outline(&ast);
        let ids: Vec<&str> = once.iter().map(|node| node.id.as_str()).collect();
        assert_eq!(ids, vec!["same", "same-1", "same-2"]);
        assert_eq!(build_outline(&ast), once);
        let mixed: Vec<String> = outline("# Same\n\n# SAME\n")
            .into_iter()
            .map(|node| node.id)
            .collect();
        assert_eq!(mixed, vec!["same", "same-1"]);
    }

    #[test]
    fn empty_headings_are_skipped_but_consume_ids() {
        let markdown = "#\n\n##   \n\n# section\n";
        let doc = parse_document(markdown);
        let tree = build_outline(&doc.ast);
        assert_eq!(
            tree.iter()
                .map(|node| node.text.as_str())
                .collect::<Vec<_>>(),
            vec!["section"]
        );
        assert_eq!(tree[0].id, "section-2");
        let ids: Vec<String> = heading_ids(&doc.ast).into_values().collect();
        assert_eq!(ids, vec!["section", "section-1", "section-2"]);
    }

    #[test]
    fn inline_markup_is_flattened_to_plain_text() {
        let markdown = "# `code` *em* **strong** [link](https://a.b) ![alt text](x.png)\n\n## 公式 $x+1$ 与 $$y$$\n";
        let tree = outline(markdown);
        let head = &tree[0];
        assert_eq!(head.text, "code em strong link alt text");
        assert_eq!(head.children[0].text, "公式 x+1 与 y");
    }

    #[test]
    fn inline_html_tags_are_stripped_and_comments_dropped() {
        assert_eq!(outline("# a <b>bold</b> c\n")[0].text, "a bold c");
        assert_eq!(outline("# a <!-- hidden --> b\n")[0].text, "a b");
    }

    #[test]
    fn hash_inside_fenced_code_is_not_a_heading() {
        let markdown = "```md\n# not a heading\n```\n\n# real\n";
        let texts: Vec<String> = outline(markdown)
            .into_iter()
            .map(|node| node.text)
            .collect();
        assert_eq!(texts, vec!["real"]);
    }

    #[test]
    fn cjk_and_punctuation_follow_github_style_slug() {
        assert_eq!(outline("# 中文 标题！\n")[0].id, "中文-标题");
        assert_eq!(outline("# A/B: C?\n")[0].id, "ab-c");
    }

    #[test]
    fn heading_ids_cover_every_heading_and_key_by_from() {
        let markdown = "# A\n\n# ???\n\n#\n\n# !!!\n\n# B\n";
        let doc = parse_document(markdown);
        let ids = heading_ids(&doc.ast);
        assert_eq!(
            ids.values().cloned().collect::<Vec<_>>(),
            vec!["a", "section", "section-1", "section-2", "b"]
        );
        assert_eq!(ids.len(), 5);
        let heading_froms: Vec<Offset> = doc
            .blocks
            .iter()
            .filter(|block| block.kind == crate::blocks::BlockKind::Heading)
            .map(|block| block.from)
            .collect();
        assert_eq!(ids.keys().copied().collect::<Vec<_>>(), heading_froms);
    }

    #[test]
    fn outline_node_ids_match_heading_id_table() {
        let markdown = "# A\n\n## B\n\n# ???\n\n# C\n";
        let doc = parse_document(markdown);
        let ids = heading_ids(&doc.ast);
        for node in build_outline(&doc.ast) {
            assert_eq!(ids.get(&node.from), Some(&node.id));
        }
    }

    #[test]
    fn headings_inside_containers_enter_outline() {
        let markdown = "> # 引用内标题\n\n- paragraph\n\n  ## 列表内标题\n";
        let tree = outline(markdown);
        let texts: Vec<&str> = tree
            .iter()
            .flat_map(|node| {
                std::iter::once(node.text.as_str())
                    .chain(node.children.iter().map(|child| child.text.as_str()))
            })
            .collect();
        assert_eq!(texts, vec!["引用内标题", "列表内标题"]);
    }
}
