//! 跨文件搜索最小引擎（M0 骨架；M4 补齐上限/批次/进度/取消/截窗与 1.12.2 对齐）。
//!
//! 与旧 `packages/host/src/search-engine.ts` + `packages/markdown-core/src/search.ts` 的对齐点：
//! - 按行匹配、命中不跨行；行号 1 基；`from`/`to` 是行内绝对偏移（0 基，**UTF-16 码元**，
//!   与 JS 字符串索引同口径，非 ASCII 时与 Rust 字节偏移不同，见 [`utf16_offset`]）。
//! - 查询为空/纯空白 → `EmptyQuery`；含换行 → `NewlineInQuery`；非法正则 → `InvalidRegex`
//!   （对应旧 `invalid-query{empty|newline}` 与非法正则的「无命中」）。
//! - `word` 整词边界按旧 `WORD_CHAR = A-Za-z0-9_`（ASCII 词字符），不是 Unicode `\b`。
//! - 大小写不敏感用 `(?i)`；字面量查询先 `regex::escape`。
//! - `preview` 在 M0 取整行（`previewFrom/previewTo === from/to`）；超长行 500 字截窗、
//!   命中上限/文件上限/进度批次/取消（旧 `SEARCH_MAX_*` 定数）留 M4 对齐。
//! - `regex` 走 `regex` crate（无回溯、无 lookaround）；旧 JS 正则的 lookbehind 等语法
//!   在本实现里是非法正则 → `InvalidRegex`（已知差异，M4 评估是否换引擎/预校验）。

use crate::error::HostError;
use regex::Regex;
use std::path::Path;

/// 搜索查询与选项（旧 `SearchRunOptions` / `FindOptions` 的宿主侧形状）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchQuery {
    pub text: String,
    /// 缺省 `false`（不区分大小写）。
    pub case_sensitive: bool,
    /// 整词匹配（旧 `word`）。
    pub word: bool,
    /// 按正则解释查询（旧 `regex`）。
    pub regex: bool,
}

impl SearchQuery {
    /// 字面量查询（缺省不区分大小写、非整词）。
    pub fn new(text: impl Into<String>) -> Self {
        Self {
            text: text.into(),
            case_sensitive: false,
            word: false,
            regex: false,
        }
    }

    /// 大小写敏感。
    pub fn case_sensitive(mut self, value: bool) -> Self {
        self.case_sensitive = value;
        self
    }

    /// 整词匹配。
    pub fn word(mut self, value: bool) -> Self {
        self.word = value;
        self
    }

    /// 正则匹配。
    pub fn regex(mut self, value: bool) -> Self {
        self.regex = value;
        self
    }
}

/// 一条命中（旧 `SearchMatch`）：行 1 基；`from`/`to` 为行内 UTF-16 偏移（0 基）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SearchMatch {
    /// 工作区相对路径（分组键 + 展示），统一正斜杠。
    pub path: String,
    pub line: u32,
    pub from: u32,
    pub to: u32,
    /// 展示串；M0 = 整行，M4 加超长行截窗。
    pub preview: String,
    pub preview_from: u32,
    pub preview_to: u32,
}

/// 搜索错误（旧 `invalid-query` 的宿主侧形状）。
#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    /// 查询为空/纯空白（旧 `invalid-query{empty}`）。
    #[error("查询为空")]
    EmptyQuery,
    /// 查询含换行（旧 `invalid-query{newline}`，不支持跨行查询）。
    #[error("查询不能包含换行")]
    NewlineInQuery,
    /// 非法正则（旧引擎按无命中处理；宿主侧显式报错便于诊断）。
    #[error("非法正则：{0}")]
    InvalidRegex(String),
    /// 读盘等宿主错误。
    #[error(transparent)]
    Host(#[from] HostError),
}

impl PartialEq for SearchError {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Self::EmptyQuery, Self::EmptyQuery) => true,
            (Self::NewlineInQuery, Self::NewlineInQuery) => true,
            (Self::InvalidRegex(left), Self::InvalidRegex(right)) => left == right,
            (Self::Host(left), Self::Host(right)) => left.to_string() == right.to_string(),
            _ => false,
        }
    }
}

/// 旧 `WORD_CHAR = A-Za-z0-9_`：整词边界只看 ASCII 词字符。
fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// 字符串前缀的 UTF-16 码元数（JS 字符串索引口径）。
fn utf16_offset(text: &str) -> u32 {
    text.encode_utf16().count() as u32
}

/// 编译查询为单行匹配器；查询校验与旧 `compileMatcher` 口径对齐。
fn compile(query: &SearchQuery) -> Result<Regex, SearchError> {
    if query.text.trim().is_empty() {
        return Err(SearchError::EmptyQuery);
    }
    if query.text.contains('\n') || query.text.contains('\r') {
        return Err(SearchError::NewlineInQuery);
    }
    let body = if query.regex {
        query.text.clone()
    } else {
        regex::escape(&query.text)
    };
    let pattern = if query.case_sensitive {
        body
    } else {
        format!("(?i){body}")
    };
    Regex::new(&pattern).map_err(|error| SearchError::InvalidRegex(error.to_string()))
}

fn next_char_boundary(text: &str, index: usize) -> usize {
    let mut next = index;
    while next < text.len() && !text.is_char_boundary(next) {
        next += 1;
    }
    if next == index && index < text.len() {
        // index 恰在字符边界上：前进到下一个字符边界。
        next += text[index..]
            .chars()
            .next()
            .map(char::len_utf8)
            .unwrap_or(0);
    }
    next
}

/// 在单行内找命中（字节区间）；`word` 时按 ASCII 词字符判左右边界。
fn find_in_line(line: &str, regex: &Regex, word: bool) -> Vec<(usize, usize)> {
    let mut found = Vec::new();
    let mut start = 0usize;
    while start <= line.len() {
        let Some(matched) = regex.find_at(line, start) else {
            break;
        };
        let (from, to) = (matched.start(), matched.end());
        let left_ok = !word
            || line[..from]
                .chars()
                .next_back()
                .map(|c| !is_word_char(c))
                .unwrap_or(true);
        let right_ok = !word
            || line[to..]
                .chars()
                .next()
                .map(|c| !is_word_char(c))
                .unwrap_or(true);
        if left_ok && right_ok {
            if to > from {
                found.push((from, to));
            }
            let next = if to > from {
                to
            } else {
                // 零宽匹配：前进一步防死循环（旧 `lastIndex++`）。
                next_char_boundary(line, to)
            };
            if next <= start {
                break;
            }
            start = next;
        } else {
            // 边界不满足：从命中的下一个字符继续找（允许重叠候选，如 `aaa` 找 `aa`）。
            let next = next_char_boundary(line, from);
            if next <= start {
                break;
            }
            start = next;
        }
    }
    found
}

/// 在一份文本里按行搜索（纯函数，不碰 fs）。
pub fn search_text(
    path: &str,
    text: &str,
    query: &SearchQuery,
) -> Result<Vec<SearchMatch>, SearchError> {
    let regex = compile(query)?;
    let mut matches = Vec::new();
    for (index, line) in text.lines().enumerate() {
        for (from_byte, to_byte) in find_in_line(line, &regex, query.word) {
            let from = utf16_offset(&line[..from_byte]);
            let to = utf16_offset(&line[..to_byte]);
            matches.push(SearchMatch {
                path: path.to_string(),
                line: index as u32 + 1,
                from,
                to,
                preview: line.to_string(),
                preview_from: from,
                preview_to: to,
            });
        }
    }
    Ok(matches)
}

/// 读一个文件并搜索（UTF-8 文本；非 UTF-8 → `HostError::Unsupported`）。
pub fn search_file(
    file_path: &Path,
    display_path: &str,
    query: &SearchQuery,
) -> Result<Vec<SearchMatch>, SearchError> {
    let file = crate::files::read_text(file_path)?;
    search_text(display_path, &file.text, query)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    fn texts(matches: &[SearchMatch]) -> Vec<(u32, u32, u32)> {
        matches.iter().map(|m| (m.line, m.from, m.to)).collect()
    }

    #[test]
    fn literal_search_is_case_insensitive_by_default() {
        let matches = search_text("a.md", "Foo foo\nFOO", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 0, 3), (1, 4, 7), (2, 0, 3)]);
        assert_eq!(matches[0].preview, "Foo foo");
        assert_eq!((matches[0].preview_from, matches[0].preview_to), (0, 3));
    }

    #[test]
    fn case_sensitive_and_word_options_apply() {
        let sensitive = search_text(
            "a.md",
            "Foo foo",
            &SearchQuery::new("foo").case_sensitive(true),
        )
        .unwrap();
        assert_eq!(texts(&sensitive), vec![(1, 4, 7)]);
        let word = search_text(
            "a.md",
            "cat scatter cat.",
            &SearchQuery::new("cat").word(true),
        )
        .unwrap();
        assert_eq!(texts(&word), vec![(1, 0, 3), (1, 12, 15)]);
    }

    #[test]
    fn regex_query_and_invalid_regex() {
        let matches = search_text("a.md", "a1 b22", &SearchQuery::new(r"\d+").regex(true)).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 2), (1, 4, 6)]);
        let error = search_text("a.md", "x", &SearchQuery::new("(").regex(true)).unwrap_err();
        assert!(matches!(error, SearchError::InvalidRegex(_)));
    }

    #[test]
    fn empty_and_newline_queries_are_rejected() {
        assert_eq!(
            search_text("a.md", "x", &SearchQuery::new("   ")).unwrap_err(),
            SearchError::EmptyQuery
        );
        assert_eq!(
            search_text("a.md", "x", &SearchQuery::new("a\nb")).unwrap_err(),
            SearchError::NewlineInQuery
        );
    }

    #[test]
    fn offsets_are_utf16_code_units_not_bytes() {
        // "😀" 占 2 个 UTF-16 码元、4 个 UTF-8 字节；"foo" 在 UTF-16 下从 3 开始。
        let matches = search_text("a.md", "😀 foo", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 3, 6)]);
        let matches = search_text("a.md", "中foo", &SearchQuery::new("foo")).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 4)]);
    }

    #[test]
    fn crlf_lines_are_split_without_carriage_return_in_preview() {
        let matches = search_text("a.md", "one\r\ntwo\r\n", &SearchQuery::new("two")).unwrap();
        assert_eq!(texts(&matches), vec![(2, 0, 3)]);
        assert_eq!(matches[0].preview, "two");
    }

    #[test]
    fn search_file_reads_disk_and_reports_missing_file() {
        let dir = TempDir::new("search-file");
        let path = dir.path().join("a.md");
        std::fs::write(&path, "hello\nworld\n").unwrap();
        let matches = search_file(&path, "a.md", &SearchQuery::new("world")).unwrap();
        assert_eq!(texts(&matches), vec![(2, 0, 5)]);
        let error = search_file(
            &dir.path().join("missing.md"),
            "missing.md",
            &SearchQuery::new("x"),
        )
        .unwrap_err();
        assert!(matches!(error, SearchError::Host(HostError::NotFound(_))));
    }

    #[test]
    fn word_matching_handles_overlapping_candidates() {
        // "aa" 在 "xaaa"：位置 1 的候选左边界是 'x'（词字符）不成立；位置 2 的候选左边界是 'a' 也不成立。
        let matches = search_text("a.md", "xaaa", &SearchQuery::new("aa").word(true)).unwrap();
        assert!(matches.is_empty());
        // "aa" 在 "-aa-"：位置 1 左右都是非词字符 → 命中。
        let matches = search_text("a.md", "-aa-", &SearchQuery::new("aa").word(true)).unwrap();
        assert_eq!(texts(&matches), vec![(1, 1, 3)]);
    }
}
