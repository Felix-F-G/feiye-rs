//! 单文件搜索：旧仓 `packages/markdown-core/src/search.ts` 的最小子集。
//!
//! M0 交付：行级子串/正则匹配，大小写折叠（默认不敏感，Typora 语义）、整词边界、
//! 非法正则返回 `invalid = true`（不抛错）。命中位置为 UTF-16 offset（源码口径）。
//! 旧仓的「渲染文本 ↔ 源码映射」（`collectSearchTargets` / `searchTargets`）依赖完整
//! mdast 与 Lezer 映射，归 R2-3；跨文件索引归 Host（`crates/search`）。
//!
//! 已知限制（M0）：整词边界词字符集沿用旧仓 ASCII `[A-Za-z0-9_]`；不依赖 `regex`
//! crate（M2 迁移时可换，已实测 `regex 1.13.2` 可拉取）；正则引擎仅为 M0 骨架的
//! 手写回溯子集（`. * + ? ^ $ | (...) [...] {m,n} \d \w \s \b`），R2-3 换 `regex` crate 时整体替换。

use serde::{Deserialize, Serialize};

use crate::text::{Offset, byte_to_utf16, line_col_at};

/// 查找选项（旧仓 `FindOptions` 的 M0 子集 + `max_results`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct FindOptions {
    /// 正则模式（默认字面量）。
    #[serde(default)]
    pub regex: bool,
    /// 整词匹配（词字符集 ASCII `[A-Za-z0-9_]`）。
    #[serde(default)]
    pub word: bool,
    /// 大小写敏感（默认 false = 不敏感）。
    #[serde(default)]
    pub case_sensitive: bool,
    /// 最大命中数（`None` = 不限；旧仓默认 500，由调用方传）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_results: Option<usize>,
}

/// 一条命中（UTF-16 offset + 1 基行列）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchHit {
    /// 源码起点（UTF-16 offset）。
    pub from: Offset,
    /// 源码终点（半开，UTF-16 offset）。
    pub to: Offset,
    /// 1 基行号。
    pub line: u32,
    /// 1 基列号（UTF-16 code unit）。
    pub column: u32,
    /// 命中原文。
    pub matched: String,
}

/// 搜索结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchResult {
    /// 命中（按源码位置升序）。
    pub hits: Vec<SearchHit>,
    /// 正则模式查询串非法：`hits` 恒空（旧仓 `invalid` 语义）。
    pub invalid: bool,
}

impl SearchResult {
    /// 结构化 JSON（serde_json 在内核 crate 的唯一用途：给 IPC/调试输出）。
    pub fn to_json(&self) -> Option<String> {
        serde_json::to_string(self).ok()
    }
}

/// 转义正则元字符（旧仓 `escapeRegExp`）。
pub fn escape_regex(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for ch in text.chars() {
        if ".*+?^${}()|[]\\".contains(ch) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// 在单文件文本上搜索（旧仓 `searchTargets` 的纯文本最小版）。
///
/// - 空查询 → 无命中、`invalid = false`；
/// - 大小写不敏感时按逐字符 `to_lowercase` 折叠，折叠后位置映射回原文字节；
/// - 字面量模式不重叠匹配；`word` 选项要求命中前后都不是词字符；
/// - 正则模式支持子集：`.` `*` `+` `?` `{m,n}` `^` `$` `|` `(...)` `[...]`、
///   `\d` `\w` `\s` 及大写取反、`\b` 与转义字符。
pub fn search(text: &str, query: &str, opts: &FindOptions) -> SearchResult {
    if query.is_empty() {
        return SearchResult {
            hits: Vec::new(),
            invalid: false,
        };
    }
    let (haystack, map, orig_chars) = if opts.case_sensitive {
        let map: Vec<(usize, usize)> = text
            .char_indices()
            .enumerate()
            .map(|(index, (byte, _))| (byte, index))
            .collect();
        (text.to_string(), map, text.chars().collect())
    } else {
        fold_with_map(text)
    };
    let mut hits: Vec<SearchHit> = Vec::new();
    let max = opts.max_results.unwrap_or(usize::MAX);

    if !opts.regex {
        let needle: Vec<char> = if opts.case_sensitive {
            query.chars().collect()
        } else {
            query.chars().flat_map(char::to_lowercase).collect()
        };
        if needle.is_empty() {
            return SearchResult {
                hits,
                invalid: false,
            };
        }
        let hay: Vec<char> = haystack.chars().collect();
        let mut i = 0usize;
        while i + needle.len() <= hay.len() && hits.len() < max {
            if hay[i..i + needle.len()] == needle[..] {
                push_hit(
                    text,
                    &map,
                    &orig_chars,
                    i,
                    i + needle.len(),
                    opts.word,
                    &mut hits,
                );
                i += needle.len();
            } else {
                i += 1;
            }
        }
    } else {
        let Some(pattern) = compile_regex(query, opts.case_sensitive) else {
            return SearchResult {
                hits: Vec::new(),
                invalid: true,
            };
        };
        let hay: Vec<char> = haystack.chars().collect();
        let mut pos = 0usize;
        while pos <= hay.len() && hits.len() < max {
            let mut matched = None;
            for start in pos..=hay.len() {
                if let Some(end) = match_alternatives(&hay, &pattern, 0, start) {
                    matched = Some((start, end));
                    break;
                }
            }
            let Some((start, end)) = matched else {
                break;
            };
            if end > start {
                let before = hits.len();
                push_hit(text, &map, &orig_chars, start, end, opts.word, &mut hits);
                pos = if hits.len() > before { end } else { end + 1 };
            } else {
                pos = end + 1;
            }
        }
    }

    SearchResult {
        hits,
        invalid: false,
    }
}

/// 折叠大小写并建立映射：折叠文本的每个 char 对应原文 `(字节起点, char 序号)`。
fn fold_with_map(text: &str) -> (String, Vec<(usize, usize)>, Vec<char>) {
    let mut folded = String::with_capacity(text.len());
    let mut map = Vec::with_capacity(text.len());
    let orig_chars: Vec<char> = text.chars().collect();
    for (orig_index, (byte, ch)) in text.char_indices().enumerate() {
        for lower in ch.to_lowercase() {
            folded.push(lower);
            map.push((byte, orig_index));
        }
    }
    (folded, map, orig_chars)
}

fn push_hit(
    text: &str,
    map: &[(usize, usize)],
    orig_chars: &[char],
    start: usize,
    end: usize,
    word: bool,
    hits: &mut Vec<SearchHit>,
) {
    let (orig_start_char, orig_end_char) = match (map.get(start), map.get(end - 1)) {
        (Some(&(_, s)), Some(&(_, e))) => (s, e + 1),
        _ => return,
    };
    if word {
        let before = orig_start_char > 0 && is_word_char(orig_chars[orig_start_char - 1]);
        let after = orig_end_char < orig_chars.len() && is_word_char(orig_chars[orig_end_char]);
        if before || after {
            return;
        }
    }
    let byte_start = text
        .char_indices()
        .nth(orig_start_char)
        .map_or(text.len(), |(b, _)| b);
    let byte_end = text
        .char_indices()
        .nth(orig_end_char)
        .map_or(text.len(), |(b, _)| b);
    let Some(matched) = text.get(byte_start..byte_end) else {
        return;
    };
    let from = byte_to_utf16(text, byte_start);
    let to = from + crate::text::utf16_len(matched);
    let (line, column) = line_col_at(text, from);
    hits.push(SearchHit {
        from,
        to,
        line,
        column,
        matched: matched.to_string(),
    });
}

fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// 正则 AST 的极简表示（每个节点是 `(item, min, max)`）。
#[derive(Debug, Clone)]
enum Atom {
    Literal(char),
    Any,
    Class { negate: bool, items: Vec<ClassItem> },
    Digit,
    NotDigit,
    Word,
    NotWord,
    Space,
    NotSpace,
    WordBoundary,
    NotWordBoundary,
    StartAnchor,
    EndAnchor,
    Group(Vec<Vec<Node>>),
}

#[derive(Debug, Clone)]
enum ClassItem {
    Char(char),
    Range(char, char),
}

#[derive(Debug, Clone)]
struct Node {
    atom: Atom,
    min: u32,
    max: Option<u32>,
}

/// 编译正则为 AST；非法返回 `None`（对应旧仓 `compileMatcher` 返回 null）。
fn compile_regex(pattern: &str, case_sensitive: bool) -> Option<Vec<Vec<Node>>> {
    let chars: Vec<char> = if case_sensitive {
        pattern.chars().collect()
    } else {
        pattern.chars().flat_map(char::to_lowercase).collect()
    };
    let mut parser = RegexParser {
        chars: &chars,
        pos: 0,
    };
    let parsed = parser.parse_alternation()?;
    if parser.pos != chars.len() {
        return None;
    }
    Some(parsed)
}

struct RegexParser<'a> {
    chars: &'a [char],
    pos: usize,
}

impl RegexParser<'_> {
    fn peek(&self) -> Option<char> {
        self.chars.get(self.pos).copied()
    }

    fn next(&mut self) -> Option<char> {
        let c = self.peek()?;
        self.pos += 1;
        Some(c)
    }

    fn parse_alternation(&mut self) -> Option<Vec<Vec<Node>>> {
        let mut alternatives = Vec::new();
        let mut current = Vec::new();
        loop {
            match self.peek() {
                None => {
                    alternatives.push(current);
                    return Some(alternatives);
                }
                Some(')') => {
                    alternatives.push(current);
                    return Some(alternatives);
                }
                Some('|') => {
                    self.pos += 1;
                    alternatives.push(std::mem::take(&mut current));
                }
                Some(_) => {
                    let node = self.parse_node()?;
                    current.push(node);
                }
            }
        }
    }

    fn parse_node(&mut self) -> Option<Node> {
        let atom = match self.next()? {
            '(' => {
                // 支持 `(?:...)` 非捕获语法。
                if self.peek() == Some('?') && self.chars.get(self.pos + 1) == Some(&':') {
                    self.pos += 2;
                }
                let group = self.parse_alternation()?;
                if self.next()? != ')' {
                    return None;
                }
                Atom::Group(group)
            }
            '[' => self.parse_class()?,
            '\\' => {
                let esc = self.next()?;
                match esc {
                    'd' => Atom::Digit,
                    'D' => Atom::NotDigit,
                    'w' => Atom::Word,
                    'W' => Atom::NotWord,
                    's' => Atom::Space,
                    'S' => Atom::NotSpace,
                    'b' => Atom::WordBoundary,
                    'B' => Atom::NotWordBoundary,
                    'n' => Atom::Literal('\n'),
                    't' => Atom::Literal('\t'),
                    'r' => Atom::Literal('\r'),
                    other => Atom::Literal(other),
                }
            }
            '.' => Atom::Any,
            '^' => Atom::StartAnchor,
            '$' => Atom::EndAnchor,
            '*' | '+' | '?' => return None,
            other => Atom::Literal(other),
        };
        let (min, max) = self.parse_quantifier();
        if matches!(
            atom,
            Atom::StartAnchor | Atom::EndAnchor | Atom::WordBoundary | Atom::NotWordBoundary
        ) && (min != 1 || max != Some(1))
        {
            return None;
        }
        Some(Node { atom, min, max })
    }

    fn parse_quantifier(&mut self) -> (u32, Option<u32>) {
        match self.peek() {
            Some('*') => {
                self.pos += 1;
                (0, None)
            }
            Some('+') => {
                self.pos += 1;
                (1, None)
            }
            Some('?') => {
                self.pos += 1;
                (0, Some(1))
            }
            Some('{') => {
                let save = self.pos;
                self.pos += 1;
                let mut min_text = String::new();
                while let Some(c) = self.peek() {
                    if c.is_ascii_digit() {
                        min_text.push(c);
                        self.pos += 1;
                    } else {
                        break;
                    }
                }
                if min_text.is_empty() {
                    self.pos = save;
                    return (1, Some(1));
                }
                let min: u32 = min_text.parse().unwrap_or(1);
                let max = match self.peek() {
                    Some('}') => {
                        self.pos += 1;
                        Some(min)
                    }
                    Some(',') => {
                        self.pos += 1;
                        let mut max_text = String::new();
                        while let Some(c) = self.peek() {
                            if c.is_ascii_digit() {
                                max_text.push(c);
                                self.pos += 1;
                            } else {
                                break;
                            }
                        }
                        if self.peek() != Some('}') {
                            self.pos = save;
                            return (1, Some(1));
                        }
                        self.pos += 1;
                        if max_text.is_empty() {
                            None
                        } else {
                            Some(max_text.parse().ok().unwrap_or(min))
                        }
                    }
                    _ => {
                        self.pos = save;
                        return (1, Some(1));
                    }
                };
                (min, max)
            }
            _ => (1, Some(1)),
        }
    }

    fn parse_class(&mut self) -> Option<Atom> {
        let negate = if self.peek() == Some('^') {
            self.pos += 1;
            true
        } else {
            false
        };
        let mut items = Vec::new();
        let mut first = true;
        loop {
            let c = self.next()?;
            if c == ']' && !first {
                return Some(Atom::Class { negate, items });
            }
            first = false;
            let ch = if c == '\\' { self.next()? } else { c };
            if self.peek() == Some('-') && self.chars.get(self.pos + 1).is_some_and(|&c| c != ']') {
                self.pos += 1;
                let hi = self.next()?;
                let hi = if hi == '\\' { self.next()? } else { hi };
                items.push(ClassItem::Range(ch, hi));
            } else {
                items.push(ClassItem::Char(ch));
            }
        }
    }
}

fn match_alternatives(
    hay: &[char],
    alternatives: &[Vec<Node>],
    from: usize,
    pos: usize,
) -> Option<usize> {
    for alternative in alternatives {
        if let Some(end) = match_nodes(hay, alternative, from, pos) {
            return Some(end);
        }
    }
    None
}

/// 返回匹配结束位置；带回溯（每个节点尝试所有重复次数）。
fn match_nodes(hay: &[char], nodes: &[Node], from: usize, pos: usize) -> Option<usize> {
    let Some((node, rest)) = nodes.split_first() else {
        return Some(pos);
    };
    // 计算当前原子可到达的所有位置（按重复次数递增）。
    let zero_width = matches!(
        node.atom,
        Atom::StartAnchor | Atom::EndAnchor | Atom::WordBoundary | Atom::NotWordBoundary
    );
    let mut reachable: Vec<usize> = Vec::new();
    if zero_width {
        // 零宽断言不消耗字符，不参与重复循环。
        if node.min <= 1
            && node.max.is_none_or(|max| max >= 1)
            && !match_atom(hay, &node.atom, from, pos).is_empty()
        {
            reachable.push(pos);
        }
    } else {
        let mut frontier = vec![pos];
        let mut count = 0u32;
        let max_repeat = node.max.unwrap_or(u32::MAX);
        while count <= max_repeat && !frontier.is_empty() {
            if count >= node.min {
                reachable.extend(frontier.iter().copied());
            }
            if count == max_repeat {
                break;
            }
            let mut next = Vec::new();
            for &p in &frontier {
                for np in match_atom(hay, &node.atom, from, p) {
                    if !next.contains(&np) {
                        next.push(np);
                    }
                }
            }
            // 可空匹配（如 `a*` 在非 a 处）不推进：停止扩展。
            if next == frontier {
                break;
            }
            frontier = next;
            count += 1;
            if count > 10_000 {
                break;
            }
        }
    }
    reachable.sort_unstable();
    reachable.dedup();
    // 贪婪：先尝试最远的结束位置。
    for &p in reachable.iter().rev() {
        if let Some(end) = match_nodes(hay, rest, from, p) {
            return Some(end);
        }
    }
    None
}

fn match_atom(hay: &[char], atom: &Atom, from: usize, pos: usize) -> Vec<usize> {
    match atom {
        Atom::StartAnchor => {
            if pos == 0 || hay.get(pos - 1) == Some(&'\n') {
                vec![pos]
            } else {
                vec![]
            }
        }
        Atom::EndAnchor => {
            if pos == hay.len() || hay.get(pos) == Some(&'\n') {
                vec![pos]
            } else {
                vec![]
            }
        }
        Atom::WordBoundary | Atom::NotWordBoundary => {
            let before = pos > 0 && is_word_char(hay[pos - 1]);
            let after = pos < hay.len() && is_word_char(hay[pos]);
            let boundary = before != after;
            let want = matches!(atom, Atom::WordBoundary);
            if boundary == want { vec![pos] } else { vec![] }
        }
        Atom::Any => {
            if hay.get(pos).is_some_and(|&c| c != '\n') {
                vec![pos + 1]
            } else {
                vec![]
            }
        }
        Atom::Literal(expected) => {
            let Some(&ch) = hay.get(pos) else {
                return vec![];
            };
            if ch == *expected {
                vec![pos + 1]
            } else {
                vec![]
            }
        }
        Atom::Digit
        | Atom::NotDigit
        | Atom::Word
        | Atom::NotWord
        | Atom::Space
        | Atom::NotSpace => {
            let Some(&ch) = hay.get(pos) else {
                return vec![];
            };
            let matched = match atom {
                Atom::Digit => ch.is_ascii_digit(),
                Atom::NotDigit => !ch.is_ascii_digit(),
                Atom::Word => is_word_char(ch),
                Atom::NotWord => !is_word_char(ch),
                Atom::Space => ch.is_whitespace(),
                Atom::NotSpace => !ch.is_whitespace(),
                _ => false,
            };
            if matched { vec![pos + 1] } else { vec![] }
        }
        Atom::Class { negate, items } => {
            let Some(&ch) = hay.get(pos) else {
                return vec![];
            };
            let mut hit = false;
            for item in items {
                match item {
                    ClassItem::Char(c) => {
                        if ch == *c {
                            hit = true;
                        }
                    }
                    ClassItem::Range(lo, hi) => {
                        if ch >= *lo && ch <= *hi {
                            hit = true;
                        }
                    }
                }
            }
            if hit != *negate {
                vec![pos + 1]
            } else {
                vec![]
            }
        }
        Atom::Group(alternatives) => match_alternatives(hay, alternatives, from, pos)
            .into_iter()
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts() -> FindOptions {
        FindOptions::default()
    }

    #[test]
    fn literal_search_is_case_insensitive_by_default() {
        let text = "Hello World\nhello again\n";
        let result = search(text, "hello", &opts());
        assert!(!result.invalid);
        assert_eq!(result.hits.len(), 2);
        assert_eq!((result.hits[0].from, result.hits[0].to), (0, 5));
        assert_eq!((result.hits[0].line, result.hits[0].column), (1, 1));
        assert_eq!((result.hits[1].line, result.hits[1].column), (2, 1));
        assert_eq!(result.hits[1].matched, "hello");
    }

    #[test]
    fn case_sensitive_and_word_options() {
        let text = "foo foobar Foo\n";
        let cs = search(
            text,
            "Foo",
            &FindOptions {
                case_sensitive: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(cs.hits.len(), 1);
        assert_eq!(cs.hits[0].from, 11);

        let word = search(
            text,
            "foo",
            &FindOptions {
                word: true,
                ..FindOptions::default()
            },
        );
        // `foo`（0）与 `Foo`（11）都是整词；`foobar`（4）被词边界挡掉。
        assert_eq!(
            word.hits.iter().map(|h| h.from).collect::<Vec<_>>(),
            vec![0, 11]
        );
    }

    #[test]
    fn regex_mode_and_invalid_regex() {
        let text = "abc 123 def 456\n";
        let result = search(
            text,
            "\\d+",
            &FindOptions {
                regex: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(
            result
                .hits
                .iter()
                .map(|h| h.matched.as_str())
                .collect::<Vec<_>>(),
            vec!["123", "456"]
        );
        let invalid = search(
            text,
            "(",
            &FindOptions {
                regex: true,
                ..FindOptions::default()
            },
        );
        assert!(invalid.invalid);
        assert!(invalid.hits.is_empty());
        // `{` 不是合法量词时按字面量匹配，不算非法。
        let invalid = search(
            text,
            "a{",
            &FindOptions {
                regex: true,
                ..FindOptions::default()
            },
        );
        assert!(!invalid.invalid);
    }

    #[test]
    fn regex_alternation_anchors_and_classes() {
        let text = "cat\nbat\ncar\n";
        let alts = search(
            text,
            "^(cat|bat)$",
            &FindOptions {
                regex: true,
                case_sensitive: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(
            alts.hits
                .iter()
                .map(|h| h.matched.as_str())
                .collect::<Vec<_>>(),
            vec!["cat", "bat"]
        );
        let cls = search(
            text,
            "c[ao][tr]",
            &FindOptions {
                regex: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(
            cls.hits
                .iter()
                .map(|h| h.matched.as_str())
                .collect::<Vec<_>>(),
            vec!["cat", "car"]
        );
    }

    #[test]
    fn u16_offsets_with_cjk_and_surrogate_pairs() {
        let text = "你好 hello 😀 hello\n";
        let result = search(text, "hello", &opts());
        assert_eq!(result.hits.len(), 2);
        // "你好 " = 3 utf16, hello 起点 3
        assert_eq!(result.hits[0].from, 3);
        assert_eq!(result.hits[0].to, 8);
        // 第二个 hello 前有 "😀 "（2+1）：3+5+1+2+1 = 12
        assert_eq!(result.hits[1].from, 12);
        assert_eq!(
            crate::text::slice_utf16(text, result.hits[1].from, result.hits[1].to),
            Some("hello")
        );
    }

    #[test]
    fn empty_query_and_max_results() {
        assert!(search("abc", "", &opts()).hits.is_empty());
        let text = "a a a a a";
        let limited = search(
            text,
            "a",
            &FindOptions {
                max_results: Some(2),
                ..FindOptions::default()
            },
        );
        assert_eq!(limited.hits.len(), 2);
    }

    #[test]
    fn result_serializes_to_json() {
        let result = search("abc", "b", &opts());
        let json = result.to_json().expect("json");
        assert!(json.contains("\"invalid\":false"));
        assert!(json.contains("\"matched\":\"b\""));
    }

    #[test]
    fn escape_regex_escapes_metacharacters() {
        assert_eq!(escape_regex("a.b*c"), "a\\.b\\*c");
    }

    #[test]
    fn regex_escaped_dot_matches_literal_only() {
        let text = "a.b axb\n";
        let result = search(
            text,
            "a\\.b",
            &FindOptions {
                regex: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(result.hits.len(), 1);
        assert_eq!(result.hits[0].matched, "a.b");
        let result = search(
            text,
            "a\\.b",
            &FindOptions {
                regex: true,
                case_sensitive: true,
                ..FindOptions::default()
            },
        );
        assert_eq!(result.hits.len(), 1);
    }
}
