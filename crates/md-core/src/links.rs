//! 文档级引用定义索引：旧仓 `packages/markdown-core/src/links.ts` 的 Rust 对应（R2-2）。
//!
//! 口径（对齐旧仓 `links.ts`）：
//! - `normalize_link_label`：CommonMark canonical form——NFC → 折叠空白 → 去首尾空白 → 先小写再大写
//!   （返回大写串，避免原型链 key 撞车）；
//! - `unescape_markdown_text`：CommonMark 反转义——`\X`（X 为 ASCII 标点）+ 字符引用（`&amp;` / `&#65;` /
//!   `&#x1F600;`；认不出的原样保留）；
//! - `collect_link_definitions(&Document)`：AST 路线收集 `definition` 节点（文档顺序，含块引用/列表内），
//!   `label` 取 `label ?? identifier`，`title` 为 `null` 时不带 `title` 字段；
//! - `build_link_references(&Document)`：归一化 key、重复首个胜（保留 `duplicates`）、空 label 丢弃。
//!
//! 文本级 `collect_link_definitions_from_text`/`build_link_references_from_text` 保留为双边原语核验
//! （与 AST 路线同语义；R2-2 起不作为主交付）。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

use crate::ast::{Document, Node};
use crate::text::{Offset, fence_close, fence_open, lines};

/// 一条定义（key 尚未归一化）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinkDefinition {
    /// 原始 label（不含 `[` `]`）。
    pub label: String,
    /// 目标 URL。
    pub url: String,
    /// 可选标题。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 定义节点起点（UTF-16 offset）。
    pub from: Offset,
    /// 定义节点终点（半开）。
    pub to: Offset,
}

/// 索引里的一条定义（key 已归一化）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LinkReference {
    /// 目标 URL。
    pub url: String,
    /// 可选标题。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 定义节点起点（UTF-16 offset）。
    pub from: Offset,
    /// 定义节点终点（半开）。
    pub to: Offset,
}

/// 引用定义索引 + 被丢弃的重复定义（旧仓 `onDuplicate` 回调的 Rust 形态）。
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct LinkReferenceIndex {
    /// 归一化 label → 定义（首个胜）。
    pub refs: BTreeMap<String, LinkReference>,
    /// 重复定义（按出现顺序；首个胜，后续只报告，不改源码）。
    pub duplicates: Vec<LinkDefinition>,
}

impl LinkReferenceIndex {
    /// 按 label 查定义（内部做归一化）。
    pub fn get(&self, label: &str) -> Option<&LinkReference> {
        self.refs.get(&normalize_link_label(label))
    }

    /// 定义条数。
    pub fn len(&self) -> usize {
        self.refs.len()
    }

    /// 是否为空。
    pub fn is_empty(&self) -> bool {
        self.refs.is_empty()
    }
}

/// label 归一化（与 CommonMark / remark 同一套 canonical form）。
///
/// NFC 规范化 → 折叠空白 → 去首尾空白 → 先小写再大写。返回的是**大写**串——原型链上
/// 不存在大写属性名，避免 `constructor` 之类的 key 撞车。
pub fn normalize_link_label(label: &str) -> String {
    let nfc: String = label.nfc().collect();
    let collapsed = nfc
        .split(['\t', '\n', '\r', ' '])
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    collapsed.to_lowercase().to_uppercase()
}

/// CommonMark 反转义：`\X`（X 为 ASCII 标点）+ 字符引用。
///
/// 与旧仓 `unescapeMarkdownText` 同口径：`&` 后到 `;` 且长度 < 33 且能完整解码才算字符引用，
/// 认不出的引用原样保留（`&nope;` 不吞字符）；`\` 只转义 ASCII 标点。
pub fn unescape_markdown_text(raw: &str) -> String {
    if !raw.contains('\\') && !raw.contains('&') {
        return raw.to_string();
    }
    let mut chars = raw.chars().peekable();
    let mut out = String::with_capacity(raw.len());
    while let Some(ch) = chars.next() {
        if ch == '\\' {
            if let Some(&next) = chars.peek() {
                if next.is_ascii_punctuation() {
                    out.push(next);
                    chars.next();
                    continue;
                }
            }
            out.push(ch);
            continue;
        }
        if ch == '&' {
            // 看后面的字符：到 `;` 为止（长度上限 33 字符）。
            let mut candidate = String::from('&');
            let mut consumed = 0usize;
            let mut found = false;
            let peek_chars = chars.clone();
            for next in peek_chars {
                candidate.push(next);
                consumed += 1;
                if next == ';' {
                    found = true;
                    break;
                }
                if candidate.chars().count() > 33 || !(next.is_ascii_alphanumeric() || next == '#')
                {
                    break;
                }
            }
            if found && candidate.len() <= 33 {
                if let Some(decoded) = decode_character_reference(&candidate) {
                    out.push_str(&decoded);
                    for _ in 0..consumed {
                        chars.next();
                    }
                    continue;
                }
            }
            out.push(ch);
            continue;
        }
        out.push(ch);
    }
    out
}

/// 解码一个完整字符引用（`&name;` / `&#123;` / `&#x1F600;`）；不是完整引用返回 `None`。
///
/// 与旧仓 `char-ref.ts::decodeCharacterReference` 对齐：完整形状校验 + 数字实体 C1 映射 +
/// 0/代理区/>U+10FFFF → U+FFFD；命名实体用 `html-escape`（未知返回 `None` 原样保留）。
pub fn decode_character_reference(raw: &str) -> Option<String> {
    let body = raw.strip_prefix('&')?.strip_suffix(';')?;
    if body.is_empty() {
        return None;
    }
    if let Some(dec) = body.strip_prefix('#') {
        if let Some(hex) = dec.strip_prefix('x').or_else(|| dec.strip_prefix('X')) {
            if hex.is_empty() || hex.len() > 6 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                return None;
            }
            let code = u32::from_str_radix(hex, 16).ok()?;
            return Some(decode_numeric(code));
        }
        if dec.is_empty() || dec.len() > 7 || !dec.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let code: u32 = dec.parse().ok()?;
        return Some(decode_numeric(code));
    }
    // 命名实体：首字母 + 字母数字，1..=32 字符。
    if body.len() > 32 {
        return None;
    }
    let mut bytes = body.bytes();
    let first = bytes.next()?;
    if !first.is_ascii_alphabetic() || !bytes.all(|b| b.is_ascii_alphanumeric()) {
        return None;
    }
    let decoded = html_escape::decode_html_entities(raw).into_owned();
    // decode_html_entities 对未知引用原样返回（含 &...;）；若仍含 `&` 视为未解码。
    if decoded == raw {
        return None;
    }
    Some(decoded)
}

fn decode_numeric(code_point: u32) -> String {
    if code_point == 0 || code_point > 0x10_FFFF || (0xD800..=0xDFFF).contains(&code_point) {
        return '\u{FFFD}'.to_string();
    }
    let mapped = match code_point {
        0x80 => 0x20AC,
        0x82 => 0x201A,
        0x83 => 0x0192,
        0x84 => 0x201E,
        0x85 => 0x2026,
        0x86 => 0x2020,
        0x87 => 0x2021,
        0x88 => 0x02C6,
        0x89 => 0x2030,
        0x8A => 0x0160,
        0x8B => 0x2039,
        0x8C => 0x0152,
        0x8E => 0x017D,
        0x91 => 0x2018,
        0x92 => 0x2019,
        0x93 => 0x201C,
        0x94 => 0x201D,
        0x95 => 0x2022,
        0x96 => 0x2013,
        0x97 => 0x2014,
        0x98 => 0x02DC,
        0x99 => 0x2122,
        0x9A => 0x0161,
        0x9B => 0x203A,
        0x9C => 0x0153,
        0x9E => 0x017E,
        0x9F => 0x0178,
        other => other,
    };
    char::from_u32(mapped)
        .map(|ch| ch.to_string())
        .unwrap_or_else(|| '\u{FFFD}'.to_string())
}

/// 创建索引（重复首个胜、空 label 丢弃）。
pub fn create_link_reference_index(
    definitions: impl IntoIterator<Item = LinkDefinition>,
) -> LinkReferenceIndex {
    let mut index = LinkReferenceIndex::default();
    for definition in definitions {
        let key = normalize_link_label(&definition.label);
        if key.is_empty() {
            continue;
        }
        if index.refs.contains_key(&key) {
            index.duplicates.push(definition);
            continue;
        }
        index.refs.insert(
            key,
            LinkReference {
                url: definition.url,
                title: definition.title,
                from: definition.from,
                to: definition.to,
            },
        );
    }
    index
}

/// 从 AST 收集引用定义（旧仓 `collectLinkDefinitions(ast)`：文档顺序，含块引用/列表内的 `definition`）。
pub fn collect_link_definitions(ast: &Document) -> Vec<LinkDefinition> {
    let mut out = Vec::new();
    for child in &ast.children {
        collect_definitions_node(child, &mut out);
    }
    out
}

fn collect_definitions_node(node: &Node, out: &mut Vec<LinkDefinition>) {
    if node.kind() == "definition" {
        if let Some(position) = node.position() {
            let label = node
                .get_str("label")
                .or_else(|| node.get_str("identifier"))
                .unwrap_or("")
                .to_string();
            out.push(LinkDefinition {
                label,
                url: node.get_str("url").unwrap_or("").to_string(),
                title: node.get_str("title").map(str::to_string),
                from: position.start.offset,
                to: position.end.offset,
            });
        }
        return;
    }
    for child in node.children() {
        collect_definitions_node(child, out);
    }
}

/// AST → 文档级索引（旧仓 `buildLinkReferences(ast)`）。
pub fn build_link_references(ast: &Document) -> LinkReferenceIndex {
    create_link_reference_index(collect_link_definitions(ast))
}

// ---------------------------------------------------------------------------
// 文本级双边原语（与 AST 路线同语义；用于无 AST 消费者 / 交叉核验）
// ---------------------------------------------------------------------------

/// 从文本收集引用定义行（顶层行、跳过围栏代码块；与 AST 路线同语义的双边原语）。
pub fn collect_link_definitions_from_text(text: &str) -> Vec<LinkDefinition> {
    let mut out = Vec::new();
    let mut fence: Option<(u8, usize)> = None;
    for line in lines(text) {
        let content = line.content;
        if let Some((ch, min_len)) = fence {
            if fence_close(content, ch, min_len) {
                fence = None;
            }
            continue;
        }
        if let Some((ch, len)) = fence_open(content) {
            fence = Some((ch, len));
            continue;
        }
        if let Some(def) = parse_definition_line(content, &line) {
            out.push(def);
        }
    }
    out
}

/// 文本 → 引用定义索引（收集 + 建索引；双边原语）。
pub fn build_link_references_from_text(text: &str) -> LinkReferenceIndex {
    create_link_reference_index(collect_link_definitions_from_text(text))
}

fn parse_definition_line(content: &str, line: &crate::text::Line<'_>) -> Option<LinkDefinition> {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 || bytes.get(indent) != Some(&b'[') {
        return None;
    }
    let start = indent + 1;
    let mut i = start;
    let mut label_end = None;
    while i < bytes.len() {
        if bytes[i] == b'\\' {
            i += 2;
            continue;
        }
        if bytes[i] == b']' {
            if bytes.get(i + 1) == Some(&b':') {
                label_end = Some(i);
            }
            break;
        }
        if bytes[i] == b'[' {
            return None;
        }
        i += 1;
    }
    let label_end = label_end?;
    let raw_label = &content[start..label_end];
    if raw_label.trim().is_empty() {
        return None;
    }
    let label = unescape_markdown_text(raw_label);
    let mut cursor = label_end + 2;
    while cursor < bytes.len() && (bytes[cursor] == b' ' || bytes[cursor] == b'\t') {
        cursor += 1;
    }
    if cursor >= bytes.len() {
        return None;
    }
    let url;
    if bytes[cursor] == b'<' {
        let close = content[cursor + 1..].find('>')? + cursor + 1;
        url = unescape_markdown_text(&content[cursor + 1..close]);
        cursor = close + 1;
    } else {
        let url_start = cursor;
        while cursor < bytes.len() && bytes[cursor] != b' ' && bytes[cursor] != b'\t' {
            cursor += 1;
        }
        url = unescape_markdown_text(&content[url_start..cursor]);
    }
    if url.is_empty() {
        return None;
    }
    let mut title = None;
    let rest = content[cursor..].trim_start_matches([' ', '\t']);
    if !rest.is_empty() {
        let open = rest.chars().next()?;
        let close = match open {
            '"' => '"',
            '\'' => '\'',
            '(' => ')',
            _ => return None,
        };
        let inner = &rest[open.len_utf8()..];
        let end = inner.find(close)?;
        if !inner[end + close.len_utf8()..].trim().is_empty() {
            return None;
        }
        title = Some(unescape_markdown_text(&inner[..end]));
    }
    Some(LinkDefinition {
        label,
        url,
        title,
        from: line.start_u16,
        to: line.content_end_u16(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse_document;

    #[test]
    fn normalize_label_trims_collapses_case_folds_and_nfc() {
        assert_eq!(
            normalize_link_label("  Foo \t  Bar  "),
            normalize_link_label("foo bar")
        );
        assert_eq!(
            normalize_link_label("Foo Bar"),
            normalize_link_label("fOO bAR")
        );
        assert_eq!(normalize_link_label("   "), "");
        assert_eq!(normalize_link_label("中文 标签"), "中文 标签");
        // NFC：组合字符与预组字符命中同一个 key。
        assert_eq!(
            normalize_link_label("e\u{0301}"),
            normalize_link_label("\u{00e9}")
        );
        assert_eq!(normalize_link_label("e\u{0301}"), "É");
        assert_eq!(normalize_link_label("A\u{030A}"), "Å");
        assert_eq!(normalize_link_label("constructor"), "CONSTRUCTOR");
    }

    #[test]
    fn unescape_decodes_backslash_punctuation_and_character_references() {
        assert_eq!(unescape_markdown_text("a\\*b"), "a*b");
        assert_eq!(unescape_markdown_text("\\[x\\]"), "[x]");
        assert_eq!(unescape_markdown_text("a\\\\b"), "a\\b");
        assert_eq!(unescape_markdown_text("&amp;"), "&");
        assert_eq!(unescape_markdown_text("&#x1F600;"), "😀");
        assert_eq!(unescape_markdown_text("&nope;"), "&nope;");
        assert_eq!(unescape_markdown_text("\\a"), "\\a");
        assert_eq!(unescape_markdown_text("plain"), "plain");
        assert_eq!(unescape_markdown_text("&#128;"), "€");
        assert_eq!(unescape_markdown_text("&#0;"), "\u{FFFD}");
    }

    #[test]
    fn ast_route_collects_definitions_including_containers_and_duplicates() {
        let md = "[a]: https://one\n[a]: https://two\n\n> [b]: https://quote \"T\"\n\n- [c]: https://list\n";
        let doc = parse_document(md);
        let definitions = collect_link_definitions(&doc.ast);
        let labels: Vec<&str> = definitions.iter().map(|d| d.label.as_str()).collect();
        assert_eq!(labels, vec!["a", "a", "b", "c"]);
        let index = build_link_references(&doc.ast);
        assert_eq!(index.get("a").expect("kept").url, "https://one");
        assert_eq!(index.duplicates.len(), 1);
        assert_eq!(index.duplicates[0].url, "https://two");
        assert_eq!(index.get("b").expect("b").title.as_deref(), Some("T"));
        assert_eq!(index.get("c").expect("c").url, "https://list");
    }

    #[test]
    fn definition_without_title_has_none_and_ranges_match() {
        let md = "[ref]: https://x.example \"T\"\n\n[text][ref]\n";
        let doc = parse_document(md);
        let definitions = collect_link_definitions(&doc.ast);
        assert_eq!(definitions.len(), 1);
        assert_eq!(definitions[0].from, 0);
        assert_eq!(definitions[0].to, md.find('\n').expect("newline") as u32);
        let index = build_link_references(&doc.ast);
        let reference = index.get("ref").expect("definition");
        assert_eq!(reference.url, "https://x.example");
        assert_eq!(reference.title.as_deref(), Some("T"));

        let doc = parse_document("[a]: https://x.example\n");
        assert_eq!(collect_link_definitions(&doc.ast)[0].title, None);
    }

    #[test]
    fn references_without_definitions_are_empty() {
        let doc = parse_document("[a][nope] and [nope]\n");
        assert!(collect_link_definitions(&doc.ast).is_empty());
        assert!(build_link_references(&doc.ast).is_empty());
    }

    #[test]
    fn text_route_matches_ast_route_on_basic_cases() {
        let md = "```md\n[a]: https://fake\n```\n\n[b]: https://real \"R\"\n\n[c]: https://x 'S'\n";
        let doc = parse_document(md);
        let from_ast = collect_link_definitions(&doc.ast);
        let from_text = collect_link_definitions_from_text(md);
        assert_eq!(from_ast, from_text);
        assert_eq!(from_ast.len(), 2);
        assert_eq!(from_ast[0].label, "b");
    }

    #[test]
    fn decode_character_reference_handles_named_numeric_and_invalid() {
        assert_eq!(decode_character_reference("&amp;").as_deref(), Some("&"));
        assert_eq!(decode_character_reference("&#65;").as_deref(), Some("A"));
        assert_eq!(decode_character_reference("&#x41;").as_deref(), Some("A"));
        assert_eq!(decode_character_reference("&nope;"), None);
        assert_eq!(decode_character_reference("amp"), None);
        assert_eq!(decode_character_reference("&#xZZ;"), None);
    }
}
