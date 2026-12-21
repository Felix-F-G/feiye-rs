//! 文档级引用定义索引：旧仓 `packages/markdown-core/src/links.ts` 的 M0 对应。
//!
//! M0 范围：label 归一化、`[label]: url "title"` 文本级收集（跳过围栏代码块）、
//! 「重复定义首个胜」索引。旧仓的 AST 路线、NFC 归一化、CommonMark 字符引用反转义
//! （`&amp;` 等）与块引用/列表内的定义归 R2-2，不在此处伪造。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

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
    /// 定义行起点（UTF-16 offset）。
    pub from: Offset,
    /// 定义行内容终点（半开，不含行尾换行）。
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
    /// 定义行起点（UTF-16 offset）。
    pub from: Offset,
    /// 定义行内容终点（半开，不含行尾换行）。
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

/// label 归一化（CommonMark / remark 同一套 canonical form 的 M0 子集）。
///
/// 折叠 Markdown 空白、去首尾空白、先小写再大写，返回**大写**串（避免 `constructor`
/// 这类原型链 key 撞车，沿用旧仓口径）。
///
/// 与旧仓差异（待 R2-2）：不做 NFC 归一化（`e\u{0301}` 与 `é` 暂不合并），需要
/// `unicode-normalization` 类依赖，未实测。
pub fn normalize_link_label(label: &str) -> String {
    let collapsed = label
        .split(['\t', '\n', '\r', ' '])
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    collapsed.to_lowercase().to_uppercase()
}

/// 从文本收集引用定义行（M0：顶层行、跳过围栏代码块）。
///
/// 识别 `[label]: url` 与可选标题（`"..."` / `'...'` / `(...)`）；label 不允许出现
/// 未转义的 `]`；URL 允许 `<...>` 包裹或连续非空白字符。行首最多 3 个空格。
/// 容器（引用/列表）内的定义归 R2-2。
pub fn collect_link_definitions(text: &str) -> Vec<LinkDefinition> {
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

fn parse_definition_line(content: &str, line: &crate::text::Line<'_>) -> Option<LinkDefinition> {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 || bytes.get(indent) != Some(&b'[') {
        return None;
    }
    let start = indent + 1;
    // 找未转义的 `]` 后紧跟 `:`。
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
    let label = &content[start..label_end];
    if label.trim().is_empty() {
        return None;
    }
    let mut cursor = label_end + 2;
    while cursor < bytes.len() && (bytes[cursor] == b' ' || bytes[cursor] == b'\t') {
        cursor += 1;
    }
    if cursor >= bytes.len() {
        return None;
    }
    // 目标：`<...>` 或非空白串。
    let url;
    if bytes[cursor] == b'<' {
        let close = content[cursor + 1..].find('>')? + cursor + 1;
        url = content[cursor + 1..close].to_string();
        cursor = close + 1;
    } else {
        let url_start = cursor;
        while cursor < bytes.len() && bytes[cursor] != b' ' && bytes[cursor] != b'\t' {
            cursor += 1;
        }
        url = content[url_start..cursor].to_string();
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
        title = Some(inner[..end].to_string());
    }
    Some(LinkDefinition {
        label: label.to_string(),
        url,
        title,
        from: line.start_u16,
        to: line.content_end_u16(),
    })
}

/// 建索引：归一化 key、重复取首个；空 label 丢弃。
pub fn create_link_reference_index(
    definitions: impl IntoIterator<Item = LinkDefinition>,
) -> LinkReferenceIndex {
    let mut index = LinkReferenceIndex::default();
    for def in definitions {
        let key = normalize_link_label(&def.label);
        if key.is_empty() {
            continue;
        }
        if index.refs.contains_key(&key) {
            index.duplicates.push(def);
            continue;
        }
        index.refs.insert(
            key,
            LinkReference {
                url: def.url,
                title: def.title,
                from: def.from,
                to: def.to,
            },
        );
    }
    index
}

/// 文本 → 引用定义索引（收集 + 建索引）。
pub fn build_link_references(text: &str) -> LinkReferenceIndex {
    create_link_reference_index(collect_link_definitions(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_label_trims_collapses_and_case_folds() {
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
    }

    #[test]
    fn definition_carries_url_title_and_range() {
        let md = "[ref]: https://x.example \"T\"\n\n[text][ref]\n";
        let index = build_link_references(md);
        let reference = index.get("ref").expect("definition");
        assert_eq!(reference.url, "https://x.example");
        assert_eq!(reference.title.as_deref(), Some("T"));
        assert_eq!(
            (reference.from, reference.to),
            (0, md.find('\n').expect("newline") as u32)
        );
    }

    #[test]
    fn definition_without_title_has_none() {
        let index = build_link_references("[a]: https://x.example\n");
        let reference = index.get("a").expect("definition");
        assert_eq!(reference.url, "https://x.example");
        assert_eq!(reference.title, None);
    }

    #[test]
    fn references_without_definitions_are_empty() {
        assert!(build_link_references("[a][nope] and [nope]\n").is_empty());
    }

    #[test]
    fn duplicate_definition_first_wins_and_second_is_reported() {
        let index = build_link_references("[a]: https://one\n[a]: https://two\n");
        assert_eq!(index.get("a").expect("kept").url, "https://one");
        assert_eq!(index.duplicates.len(), 1);
        assert_eq!(index.duplicates[0].url, "https://two");
    }

    #[test]
    fn definitions_inside_fenced_code_are_ignored() {
        let md = "```md\n[a]: https://fake\n```\n\n[b]: https://real\n";
        let index = build_link_references(md);
        assert!(index.get("a").is_none());
        assert_eq!(index.get("b").expect("real").url, "https://real");
    }

    #[test]
    fn angle_url_and_single_quoted_title_and_crlf_offsets() {
        let md = "[a]: <https://x.example/a b> 'T'\r\n";
        let index = build_link_references(md);
        let reference = index.get("a").expect("definition");
        assert_eq!(reference.url, "https://x.example/a b");
        assert_eq!(reference.title.as_deref(), Some("T"));
        assert_eq!(reference.to, 32);
    }
}
