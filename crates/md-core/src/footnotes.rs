//! 脚注索引：旧仓 `packages/markdown-core/src/footnotes.ts` 的 M0 文本级对应。
//!
//! M0 范围：文本级扫描（`[^label]` 引用、`[^label]: ...` 定义 + 缩进续行）、
//! 首次引用编号、重复定义首个胜、缺失/未引用告警、跳过围栏代码块 / 行内代码 / HTML 注释 /
//! front matter / 转义 `\[`。旧仓的 AST 路线（`buildFootnotes(ast)`）归 R2-2。
//!
//! 与旧仓的接口差异：旧仓用 `onWarning` 回调收集告警；Rust 侧把告警收进
//! [`FootnoteIndex::warnings`]，避免回调生命周期问题（语义相同）。
//! 已知限制（M0，R2-2 对齐）：行内 HTML 元素内容不遮蔽、Unicode 空白 label 判定按 ASCII 空白。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::ast::Document;
use crate::frontmatter::parse_front_matter;
use crate::links::normalize_link_label;
use crate::text::{Offset, SourceIndex, fence_close, fence_open, lines};

/// 一条脚注定义：`from`/`to` 是定义块整体（含 `[^label]:`），内容范围去掉标记。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteDef {
    /// 归一化后的 label（与引用式链接同一套）。
    pub label: String,
    /// 定义块起点（UTF-16 offset）。
    pub from: Offset,
    /// 定义块终点（半开）。
    pub to: Offset,
    /// 正文起点（跳过 `[^label]:` 与紧随空白）。
    pub content_from: Offset,
    /// 正文终点（半开）。
    pub content_to: Offset,
}

/// 一处引用：`from`/`to` 覆盖 `[^label]` 整段。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteRef {
    /// 归一化后的 label。
    pub label: String,
    /// 引用起点（UTF-16 offset）。
    pub from: Offset,
    /// 引用终点（半开）。
    pub to: Offset,
    /// 1 基显示编号，按首次引用顺序。
    pub index: u32,
}

/// 扫描出的原始引用（尚未编号）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FootnoteRefSpan {
    /// 归一化后的 label。
    pub label: String,
    /// 引用起点（UTF-16 offset）。
    pub from: Offset,
    /// 引用终点（半开）。
    pub to: Offset,
}

/// 告警类型。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FootnoteWarningKind {
    /// 重复定义（首个胜）。
    Duplicate,
    /// 引用无定义。
    Missing,
    /// 定义未被引用。
    Unreferenced,
}

/// 脚注告警（不抛错、不改源码）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteWarning {
    /// 告警类型。
    pub kind: FootnoteWarningKind,
    /// 归一化 label。
    pub label: String,
    /// 相关区间起点（UTF-16 offset）。
    pub from: Offset,
    /// 相关区间终点（半开）。
    pub to: Offset,
    /// 重复定义时：保留的那条定义起点。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kept_from: Option<Offset>,
}

/// 脚注索引（编号、定义、引用的唯一来源）。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct FootnoteIndex {
    /// 按**首次引用**顺序排列的 label（不是定义顺序）。
    pub order: Vec<String>,
    /// 全部定义（含未被引用的）；重复定义首个胜。
    pub defs: BTreeMap<String, FootnoteDef>,
    /// 全部引用出现位置，按文档顺序。
    pub refs: Vec<FootnoteRef>,
    /// 告警（重复 / 缺失 / 未引用）。
    pub warnings: Vec<FootnoteWarning>,
}

/// 归一化 label → 定义索引；`order` 记录首次引用顺序。
fn create_footnote_index(refs: &[FootnoteRefSpan], defs: Vec<FootnoteDef>) -> FootnoteIndex {
    let mut index = FootnoteIndex::default();

    for def in defs {
        if let Some(kept) = index.defs.get(&def.label) {
            index.warnings.push(FootnoteWarning {
                kind: FootnoteWarningKind::Duplicate,
                label: def.label.clone(),
                from: def.from,
                to: def.to,
                kept_from: Some(kept.from),
            });
            continue;
        }
        index.defs.insert(def.label.clone(), def);
    }

    let mut numbers: BTreeMap<String, u32> = BTreeMap::new();
    for reference in refs {
        let number = match numbers.get(&reference.label) {
            Some(number) => *number,
            None => {
                let number = index.order.len() as u32 + 1;
                numbers.insert(reference.label.clone(), number);
                index.order.push(reference.label.clone());
                if !index.defs.contains_key(&reference.label) {
                    index.warnings.push(FootnoteWarning {
                        kind: FootnoteWarningKind::Missing,
                        label: reference.label.clone(),
                        from: reference.from,
                        to: reference.to,
                        kept_from: None,
                    });
                }
                number
            }
        };
        index.refs.push(FootnoteRef {
            label: reference.label.clone(),
            from: reference.from,
            to: reference.to,
            index: number,
        });
    }

    for (label, def) in &index.defs {
        if !numbers.contains_key(label) {
            index.warnings.push(FootnoteWarning {
                kind: FootnoteWarningKind::Unreferenced,
                label: label.clone(),
                from: def.from,
                to: def.to,
                kept_from: None,
            });
        }
    }

    index
}

/// 扫描脚注引用（不含定义标记 `[^x]:`；跳过围栏/行内代码、HTML 注释、front matter、转义）。
pub fn scan_footnote_refs(text: &str) -> Vec<FootnoteRefSpan> {
    let index = SourceIndex::new(text);
    let shaded = shade_ranges(text, &index);
    scan_refs(text, &index, &shaded, &[])
}

/// AST → 脚注索引（旧仓 `buildFootnotes(ast, { text, onWarning })` 的 Rust 主交付，R2-2）。
///
/// - 定义来自 AST 的 `footnoteDefinition` 节点（`contentFrom`/`contentTo` 取首/末子节点范围）；
/// - 引用：给了 `text` 时以**文本扫描**为准（能找到 AST 里被降级成纯文本的「未定义引用」），
///   并把定义块区间作为遮蔽豁免区（定义正文里的引用照常计号）；不给 `text` 时只用 AST 的
///   `footnoteReference` 节点（旧仓两条已知限制同款）；
/// - 告警（duplicate/missing/unreferenced）收进 [`FootnoteIndex::warnings`]。
pub fn build_footnotes(ast: &Document, text: Option<&str>) -> FootnoteIndex {
    let (ast_refs, defs) = collect_ast_footnotes(ast);
    let refs = match text {
        Some(source) => {
            let index = SourceIndex::new(source);
            let mut keep: Vec<(usize, usize)> = defs
                .iter()
                .map(|def| {
                    (
                        index.utf16_to_byte(def.from).unwrap_or(0),
                        index.utf16_to_byte(def.to).unwrap_or(source.len()),
                    )
                })
                .collect();
            keep.sort_unstable();
            let shaded = shade_ranges(source, &index);
            scan_refs(source, &index, &shaded, &keep)
        }
        None => ast_refs,
    };
    create_footnote_index(&refs, defs)
}

fn collect_ast_footnotes(ast: &Document) -> (Vec<FootnoteRefSpan>, Vec<FootnoteDef>) {
    let mut refs = Vec::new();
    let mut defs = Vec::new();
    for child in &ast.children {
        collect_ast_footnotes_node(child, &mut refs, &mut defs);
    }
    (refs, defs)
}

fn collect_ast_footnotes_node(
    node: &crate::ast::Node,
    refs: &mut Vec<FootnoteRefSpan>,
    defs: &mut Vec<FootnoteDef>,
) {
    match node.kind() {
        "footnoteReference" => {
            if let Some(position) = node.position() {
                let identifier = node.get_str("identifier").unwrap_or("");
                refs.push(FootnoteRefSpan {
                    label: normalize_link_label(identifier),
                    from: position.start.offset,
                    to: position.end.offset,
                });
            }
            return;
        }
        "footnoteDefinition" => {
            if let Some(position) = node.position() {
                let children = node.children();
                let first = children.first().and_then(|child| child.position());
                let last = children.last().and_then(|child| child.position());
                let content_from = first.map_or(position.start.offset, |p| p.start.offset);
                let content_to = last.map_or(position.end.offset, |p| p.end.offset);
                defs.push(FootnoteDef {
                    label: normalize_link_label(
                        node.get_str("identifier")
                            .or_else(|| node.get_str("label"))
                            .unwrap_or(""),
                    ),
                    from: position.start.offset,
                    to: position.end.offset,
                    content_from,
                    content_to,
                });
            }
            return;
        }
        _ => {}
    }
    for child in node.children() {
        collect_ast_footnotes_node(child, refs, defs);
    }
}

/// 文本 → 脚注索引（旧仓 `buildFootnotesFromText` 的对应；双边原语核验路线）。
pub fn build_footnotes_from_text(text: &str) -> FootnoteIndex {
    // R2-6：位置查询走一次构建的 SourceIndex（原逐 def/ref 调 `byte_to_utf16` 是从文档头扫描，
    // 脚注多时 O(n²)）；扫描遮蔽区用递增游标（原逐字节 `in_ranges` 线性扫区间表）。
    let index = SourceIndex::new(text);
    let shaded = shade_ranges(text, &index);
    let defs = collect_defs(text, &index, &shaded);
    let refs = scan_refs(text, &index, &shaded, &[]);
    create_footnote_index(&refs, defs)
}

fn in_ranges(ranges: &[(usize, usize)], pos: usize) -> bool {
    ranges.iter().any(|&(from, to)| pos >= from && pos < to)
}

fn is_escaped(bytes: &[u8], pos: usize) -> bool {
    let mut count = 0usize;
    let mut i = pos;
    while i > 0 && bytes[i - 1] == b'\\' {
        count += 1;
        i -= 1;
    }
    count % 2 == 1
}

fn push_merged(ranges: &mut Vec<(usize, usize)>, from: usize, to: usize) {
    if to <= from {
        return;
    }
    match ranges.last_mut() {
        Some(last) if from <= last.1 => last.1 = last.1.max(to),
        _ => ranges.push((from, to)),
    }
}

/// 计算遮蔽区（字节区间）：front matter、围栏代码块（含围栏行）、行内代码、HTML 注释。
fn shade_ranges(text: &str, index: &SourceIndex<'_>) -> Vec<(usize, usize)> {
    let mut raw: Vec<(usize, usize)> = Vec::new();
    if let Some(fm) = parse_front_matter(text) {
        let to_byte = index.utf16_to_byte(fm.to).unwrap_or(text.len());
        raw.push((0, to_byte));
    }
    let ls = lines(text);
    let mut fence: Option<(u8, usize)> = None;
    let mut fenced_lines: Vec<bool> = Vec::with_capacity(ls.len());
    for line in &ls {
        if let Some((ch, min_len)) = fence {
            fenced_lines.push(true);
            if fence_close(line.content, ch, min_len) {
                fence = None;
            }
        } else if let Some((ch, len)) = fence_open(line.content) {
            fence = Some((ch, len));
            fenced_lines.push(true);
        } else {
            fenced_lines.push(false);
        }
    }
    for (line, fenced) in ls.iter().zip(&fenced_lines) {
        if *fenced {
            raw.push((line.start, line.end));
            continue;
        }
        // 行内代码：成对同长度反引号串。
        let bytes = line.content.as_bytes();
        let mut i = 0usize;
        while i < bytes.len() {
            if bytes[i] == b'`' {
                let run = bytes[i..].iter().take_while(|&&b| b == b'`').count();
                let mut j = i + run;
                let mut found = None;
                while j < bytes.len() {
                    if bytes[j] == b'`' {
                        let close_run = bytes[j..].iter().take_while(|&&b| b == b'`').count();
                        if close_run == run {
                            found = Some(j);
                            break;
                        }
                        j += close_run;
                    } else {
                        j += 1;
                    }
                }
                if let Some(close) = found {
                    raw.push((line.start + i, line.start + close + run));
                    i = close + run;
                } else {
                    i += run;
                }
            } else {
                i += 1;
            }
        }
    }
    // HTML 注释：`<!-- ... -->`（未闭合则到文末）。
    let mut cursor = 0usize;
    while let Some(open) = text[cursor..].find("<!--") {
        let start = cursor + open;
        let body_start = start + 4;
        match text[body_start..].find("-->") {
            Some(close) => {
                let end = body_start + close + 3;
                raw.push((start, end));
                cursor = end;
            }
            None => {
                raw.push((start, text.len()));
                break;
            }
        }
    }
    raw.sort_unstable();
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for (from, to) in raw {
        push_merged(&mut merged, from, to);
    }
    merged
}

/// 解析定义行标记 `^ {0,3}\[\^label\]:[ \t]*`；返回 `(label, 标记结束字节位置)`。
fn parse_def_marker(line: &str) -> Option<(String, usize)> {
    let bytes = line.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 {
        return None;
    }
    let rest = &line[indent..];
    let rest = rest.strip_prefix("[^")?;
    let label_len = rest
        .bytes()
        .take_while(|&b| b != b']' && !b.is_ascii_whitespace())
        .count();
    if label_len == 0 {
        return None;
    }
    let label = &rest[..label_len];
    let after = &rest[label_len..];
    let after = after.strip_prefix("]:")?;
    let ws = after
        .bytes()
        .take_while(|&b| b == b' ' || b == b'\t')
        .count();
    Some((label.to_string(), indent + 2 + label_len + 2 + ws))
}

fn collect_defs(
    text: &str,
    index: &SourceIndex<'_>,
    shaded: &[(usize, usize)],
) -> Vec<FootnoteDef> {
    let ls = lines(text);
    let mut defs = Vec::new();
    let mut i = 0usize;
    while i < ls.len() {
        let line = &ls[i];
        if in_ranges(shaded, line.start) {
            i += 1;
            continue;
        }
        let Some((label, marker_rel_end)) = parse_def_marker(line.content) else {
            i += 1;
            continue;
        };
        let marker_end = line.start + marker_rel_end;
        let mut block_end = line.content_end;
        let mut content_end = line.start + line.content.trim_end().len();
        let mut cursor = i + 1;
        while cursor < ls.len() {
            let next = &ls[cursor];
            let blank = next.content.trim().is_empty();
            let indented = next.content.starts_with("  ") || next.content.starts_with('\t');
            if !blank && !indented {
                break;
            }
            if blank {
                // 空行只有后面还跟着缩进续行才属于定义块。
                if cursor + 1 >= ls.len() {
                    break;
                }
                let after = &ls[cursor + 1];
                let after_indented =
                    after.content.starts_with("  ") || after.content.starts_with('\t');
                if after.content.trim().is_empty() || !after_indented {
                    break;
                }
            } else {
                block_end = next.content_end;
                content_end = next.start + next.content.trim_end().len();
            }
            cursor += 1;
        }
        defs.push(FootnoteDef {
            label: normalize_link_label(&label),
            from: line.start_u16,
            to: index.byte_to_utf16(block_end),
            content_from: index.byte_to_utf16(marker_end),
            content_to: index.byte_to_utf16(marker_end.max(content_end)),
        });
        i = cursor;
    }
    defs
}

/// 递增游标式区间判定（`ranges` 已按起点升序、互不重叠）：`cursor` 随 `pos` 单调推进。
fn in_ranges_cursor(ranges: &[(usize, usize)], cursor: &mut usize, pos: usize) -> bool {
    while *cursor < ranges.len() && ranges[*cursor].1 <= pos {
        *cursor += 1;
    }
    *cursor < ranges.len() && ranges[*cursor].0 <= pos && pos < ranges[*cursor].1
}

fn scan_refs(
    text: &str,
    index: &SourceIndex<'_>,
    shaded: &[(usize, usize)],
    keep: &[(usize, usize)],
) -> Vec<FootnoteRefSpan> {
    let bytes = text.as_bytes();
    let mut refs = Vec::new();
    let mut i = 0usize;
    let mut shaded_cursor = 0usize;
    let mut keep_cursor = 0usize;
    while i + 1 < bytes.len() {
        let is_shaded = in_ranges_cursor(shaded, &mut shaded_cursor, i)
            && !in_ranges_cursor(keep, &mut keep_cursor, i);
        if bytes[i] == b'[' && bytes[i + 1] == b'^' && !is_shaded && !is_escaped(bytes, i) {
            let label_start = i + 2;
            let mut j = label_start;
            let mut ok = false;
            while j < bytes.len() {
                let b = bytes[j];
                if b == b']' {
                    ok = j > label_start;
                    break;
                }
                if b.is_ascii_whitespace() {
                    break;
                }
                j += 1;
            }
            if ok {
                let to = j + 1;
                // `[^label]:` 是定义标记不是引用；只认行首 0–3 空格之后。
                let line_start = text[..i].rfind('\n').map_or(0, |p| p + 1);
                let prefix = &text[line_start..i];
                let leading_spaces = prefix.bytes().take_while(|&b| b == b' ').count();
                let is_def_marker = leading_spaces <= 3
                    && prefix.len() == leading_spaces
                    && bytes.get(to) == Some(&b':');
                if !is_def_marker {
                    refs.push(FootnoteRefSpan {
                        label: normalize_link_label(&text[label_start..j]),
                        from: index.byte_to_utf16(i),
                        to: index.byte_to_utf16(to),
                    });
                }
                i = to;
                continue;
            }
        }
        i += 1;
    }
    refs
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::slice_utf16;

    fn text_index(md: &str) -> FootnoteIndex {
        build_footnotes_from_text(md)
    }

    #[test]
    fn numbering_follows_first_reference_order() {
        let md = "正文 [^a] 再 [^b]。\n\n[^b]: B 的内容\n\n[^a]: A 的内容\n";
        let index = text_index(md);
        assert_eq!(index.order, vec!["A", "B"]);
        assert_eq!(
            index.refs.iter().map(|r| r.index).collect::<Vec<_>>(),
            vec![1, 2]
        );
        let def = index.defs.get("A").expect("def A");
        assert_eq!(
            slice_utf16(md, def.content_from, def.content_to),
            Some("A 的内容")
        );
        assert!(index.warnings.is_empty());
    }

    #[test]
    fn same_footnote_referenced_twice_keeps_number() {
        let md = "one [^a] two [^a]\n\n[^a]: note\n";
        let index = text_index(md);
        assert_eq!(index.order, vec!["A"]);
        assert_eq!(
            index.refs.iter().map(|r| r.index).collect::<Vec<_>>(),
            vec![1, 1]
        );
    }

    #[test]
    fn duplicate_definition_first_wins_and_reports() {
        let md = "[^a]: first\n[^a]: second\n\nuse [^a]\n";
        let index = text_index(md);
        assert_eq!(index.defs.len(), 1);
        let def = index.defs.get("A").expect("def");
        assert_eq!(
            slice_utf16(md, def.content_from, def.content_to),
            Some("first")
        );
        let duplicate = index
            .warnings
            .iter()
            .find(|w| w.kind == FootnoteWarningKind::Duplicate)
            .expect("duplicate warning");
        assert_eq!(duplicate.label, "A");
        assert_eq!(duplicate.kept_from, Some(0));
        assert!(
            slice_utf16(md, duplicate.from, duplicate.to)
                .expect("range")
                .contains("second")
        );
    }

    #[test]
    fn reference_without_definition_still_numbers_and_reports_missing() {
        let md = "text [^nope] end\n";
        let index = text_index(md);
        assert_eq!(index.order, vec!["NOPE"]);
        assert_eq!(index.refs[0].index, 1);
        assert!(index.defs.is_empty());
        let missing = index
            .warnings
            .iter()
            .find(|w| w.kind == FootnoteWarningKind::Missing)
            .expect("missing warning");
        let from = md.find("[^nope]").expect("index") as u32;
        assert_eq!((missing.from, missing.to), (from, from + 7));
    }

    #[test]
    fn unreferenced_definition_is_reported() {
        let md = "[^a]: used\n[^b]: unused\n\nsee [^a]\n";
        let index = text_index(md);
        assert_eq!(index.order, vec!["A"]);
        assert_eq!(
            index.defs.keys().cloned().collect::<Vec<_>>(),
            vec!["A", "B"]
        );
        let unreferenced: Vec<&str> = index
            .warnings
            .iter()
            .filter(|w| w.kind == FootnoteWarningKind::Unreferenced)
            .map(|w| w.label.as_str())
            .collect();
        assert_eq!(unreferenced, vec!["B"]);
    }

    #[test]
    fn indented_continuation_extends_content_range() {
        let md = "x [^a]\n\n[^a]: first line\n    continued\n\n    second paragraph\n\nafter\n";
        let index = text_index(md);
        let def = index.defs.get("A").expect("def");
        assert_eq!(
            slice_utf16(md, def.content_from, def.content_to),
            Some("first line\n    continued\n\n    second paragraph")
        );
        assert_eq!(
            slice_utf16(md, def.from, def.to),
            Some("[^a]: first line\n    continued\n\n    second paragraph")
        );
    }

    #[test]
    fn fenced_and_inline_code_are_ignored() {
        let md = "```\n[^a]: fake\n[^a]\n```\n\nuse `[^a]` and [^a]\n\n[^a]: real\n";
        let index = text_index(md);
        assert_eq!(index.refs.len(), 1);
        assert_eq!(index.refs[0].index, 1);
        let def = index.defs.get("A").expect("def");
        assert_eq!(
            slice_utf16(md, def.content_from, def.content_to),
            Some("real")
        );
    }

    #[test]
    fn escaped_reference_is_ignored() {
        let md = "\\[^a] and [^a]\n\n[^a]: note\n";
        let index = text_index(md);
        assert_eq!(index.refs.len(), 1);
        assert_eq!(index.refs[0].index, 1);
    }

    #[test]
    fn front_matter_is_skipped() {
        let md = "---\n[^a]: fake\n---\n\nuse [^a]\n\n[^a]: real\n";
        let index = text_index(md);
        let def = index.defs.get("A").expect("def");
        assert_eq!(
            slice_utf16(md, def.content_from, def.content_to),
            Some("real")
        );
        assert_eq!(index.refs.len(), 1);
    }

    #[test]
    fn crlf_offsets_are_utf16() {
        let md = "x [^a]\r\n\r\n[^a]: note\r\n";
        let index = text_index(md);
        assert_eq!(index.refs.len(), 1);
        assert_eq!((index.refs[0].from, index.refs[0].to), (2, 6));
        let def = index.defs.get("A").expect("def");
        assert_eq!((def.from, def.content_from), (10, 16));
    }
}
