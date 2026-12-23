//! 搜索匹配半边：旧仓 `packages/markdown-core/src/search.ts` 的 Rust 对应（R2-3）。
//!
//! **只迁匹配半边**（ADR-0003 裁定）：`collectSearchTargets`（渲染文本 ↔ 源码映射的 targets 抽取）
//! 留 TS 编辑期 helper；Rust 侧承接 `compileMatcher`/`searchTargets` 语义，供跨文件搜索（R4-2
//! `crates/search`）复用，并以旧 TS 生成的 `SearchTarget[]` 为输入做 oracle 差分。
//!
//! 口径（对齐旧仓 `search.ts`）：
//! - `SearchTarget` / `SearchSegment` / `SearchHit` / `SearchResult` / `FindOptions` 与 TS 同形
//!   （JSON camelCase；`kind` = `inline`/`table`/`code`/`dom-only`；`FindOptions` 默认全 false）；
//! - 空查询 → `hits: []`、`invalid: false`；非法正则 → `hits: []`、`invalid: true`（不抛错）；
//! - 字面量查询按 `escapeRegExp` 转义；正则查询按 JS `gm`（+ `i` 除非 `caseSensitive`）语义：
//!   多行锚点 `^`/`$`、`.` 不匹配换行；`word` 的整词边界按 ASCII `[A-Za-z0-9_]`（等价旧仓
//!   lookbehind/lookahead，Rust `regex` 不支持 lookaround，改为命中后手动判边界并继续找下一个）；
//! - 命中不跨 segment 边界；`renderedFrom/renderedTo` 是 target.text 的 **UTF-16** 下标
//!   （JS 字符串语义），`sourceFrom/sourceTo` 是源码 UTF-16 offset；
//! - `mapToSource` 与旧仓逐行同口径：segment 渲染切片与源码长度一致时线性映射，否则在渲染切片里
//!   `indexOf(matched)` 定位，定位不到放弃该命中；命中按 `sourceFrom` 升序。
//!
//! 已知限制（R2-3）：正则引擎是 Rust `regex`（非 JS RegExp），JS 特有语法（反向引用、lookaround、
//! 命名组语法细节、`\p{...}` 之外的一些转义）不保证同义；当前 25 例查询集（字面量/`\d+`/非法 `(`）
//! 已 0 diff；跨文件搜索的额外语义（遍历/取消/generation）归 R4-2 `crates/search`。

use std::cell::RefCell;
use std::collections::VecDeque;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::blocks::BlockInfo;
use crate::parse::ParsedDocument;
use crate::table_source::parse_table_source;
use crate::text::{Offset, byte_to_utf16, slice_utf16, utf16_len};

/// 搜索目标类型（旧仓 `SearchTargetKind`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SearchTargetKind {
    /// 段落/标题的行内渲染文本。
    Inline,
    /// 表格单元格文本。
    Table,
    /// 代码块内容行。
    Code,
    /// 模型不产文本（数学块/HTML 块）：命中由编辑器侧从 widget DOM 抽。
    DomOnly,
}

/// 渲染文本区间 ↔ 源码区间（UTF-16 offset）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchSegment {
    /// 渲染文本（`SearchTarget::text`）内起点。
    pub r_from: Offset,
    /// 渲染文本内终点（半开）。
    pub r_to: Offset,
    /// 源码绝对起点（UTF-16 offset）。
    pub s_from: Offset,
    /// 源码绝对终点（半开）。
    pub s_to: Offset,
}

/// 一个搜索目标（旧仓 `SearchTarget`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchTarget {
    /// 目标类型。
    pub kind: SearchTargetKind,
    /// 所属块；查不到对应 `BlockInfo` 时为 `None`。
    #[serde(default)]
    pub block: Option<BlockInfo>,
    /// 渲染文本（`dom-only` 为 `""`）；cell/行间以 `\n` 分隔（分隔符不可搜）。
    pub text: String,
    /// 分段映射。
    pub segments: Vec<SearchSegment>,
    /// 模型文本不完整（含 inline math / 原始 HTML / 脚注引用等），编辑器侧需 DOM 兜底。
    #[serde(default)]
    pub lossy: bool,
}

/// 查找选项（旧仓 `FindOptions`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FindOptions {
    /// 正则模式（默认字面量）。
    #[serde(default)]
    pub regex: bool,
    /// 整词匹配（词字符集 ASCII `[A-Za-z0-9_]`）。
    #[serde(default)]
    pub word: bool,
    /// 大小写敏感（默认 false = 不敏感，Typora 语义）。
    #[serde(default)]
    pub case_sensitive: bool,
}

/// 一条命中（旧仓 `SearchHit`；`rendered*` 为 target.text 的 UTF-16 下标）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    /// 目标下标（`targets` 数组下标）。
    pub target_index: usize,
    /// 渲染文本内起点（UTF-16 下标）。
    pub rendered_from: Offset,
    /// 渲染文本内终点（半开，UTF-16 下标）。
    pub rendered_to: Offset,
    /// 源码绝对起点（UTF-16 offset）。
    pub source_from: Offset,
    /// 源码绝对终点（半开，UTF-16 offset）。
    pub source_to: Offset,
}

/// 搜索结果（旧仓 `SearchResult`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct SearchResult {
    /// 命中（按源码位置升序）。
    pub hits: Vec<SearchHit>,
    /// 正则模式查询串非法：`hits` 恒空。
    pub invalid: bool,
}

/// 转义正则元字符（旧仓 `escapeRegExp`：`[.*+?^${}()|[\]\\]`）。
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

/// 查询串 → 正则匹配器；空查询返回 `None`（上层已拦）；非法正则返回 `None`（→ `invalid`）。
#[derive(Clone)]
struct Matcher {
    regex: Regex,
    word: bool,
}

impl Matcher {
    /// 从字节位置 `from` 起找下一个满足整词边界的匹配（字节区间）。
    fn find_from(&self, hay: &str, from: usize) -> Option<(usize, usize)> {
        let mut search = from;
        loop {
            if search > hay.len() {
                return None;
            }
            let matched = self.regex.find_at(hay, search)?;
            let (start, end) = (matched.start(), matched.end());
            if self.word && !word_boundary_ok(hay, start, end) {
                // 边界不成立：从本次匹配起点后一个字符继续找（不跳过潜在重叠起点）。
                search = next_char_boundary(hay, start);
                continue;
            }
            return Some((start, end));
        }
    }
}

fn is_word_char(ch: char) -> bool {
    ch.is_ascii_alphanumeric() || ch == '_'
}

fn word_boundary_ok(hay: &str, start: usize, end: usize) -> bool {
    let before = hay[..start].chars().next_back().is_some_and(is_word_char);
    let after = hay[end..].chars().next().is_some_and(is_word_char);
    !before && !after
}

fn next_char_boundary(hay: &str, index: usize) -> usize {
    if index >= hay.len() {
        return hay.len() + 1;
    }
    let mut next = index + 1;
    while next < hay.len() && !hay.is_char_boundary(next) {
        next += 1;
    }
    next
}

fn compile_matcher(query: &str, opts: &FindOptions) -> Option<Matcher> {
    if query.is_empty() {
        return None;
    }
    let mut flags = String::from("(?m");
    if !opts.case_sensitive {
        flags.push('i');
    }
    flags.push(')');
    let body = if opts.regex {
        query.to_string()
    } else {
        escape_regex(query)
    };
    // JS `gm`：多行锚点；`i` 除非 caseSensitive；`.` 默认不匹配换行（Rust 默认同）。
    let regex = Regex::new(&format!("{flags}{body}")).ok()?;
    Some(Matcher {
        regex,
        word: opts.word,
    })
}

/// 编译后的匹配器缓存键：`(query, regex, word, case_sensitive)`。
type MatcherKey = (String, bool, bool, bool);

/// 每线程一份有界 LRU 缓存（容量 64）：同一 `(query, options)` 重复调用只编译一次正则
/// （编辑器查找逐键输入、跨文件搜索多文件同查询、oracle/性能基线循环）。
///
/// 语义不变：`regex::Regex` 不可变、`word` 边界在匹配时判定；缓存只省正则编译开销。
/// 设计权衡（R3-12）：有界（超限淘汰最久未用）避免用户随手输入撑大内存；线程本地（`RefCell`）
/// 不加锁、不跨线程共享；键含全部选项，非法正则（`None`）同样缓存避免反复失败编译；
/// 公开的 `compile_matcher` 仍每次编译，缓存只在 `search_targets` 内生效。
const MATCHER_CACHE_CAP: usize = 64;

thread_local! {
    static MATCHER_CACHE: RefCell<VecDeque<(MatcherKey, Option<Matcher>)>> =
        const { RefCell::new(VecDeque::new()) };
}

/// 取（或编译并缓存）`(query, opts)` 的匹配器；`None` = 非法正则（同样缓存）。
fn cached_matcher(query: &str, opts: &FindOptions) -> Option<Matcher> {
    let key = (
        query.to_string(),
        opts.regex,
        opts.word,
        opts.case_sensitive,
    );
    MATCHER_CACHE.with(|cell| {
        let mut cache = cell.borrow_mut();
        if let Some(position) = cache.iter().position(|(cached, _)| *cached == key) {
            let entry = cache.remove(position).expect("position from position()");
            let matcher = entry.1.clone();
            cache.push_back(entry);
            return matcher;
        }
        let matcher = compile_matcher(query, opts);
        while cache.len() >= MATCHER_CACHE_CAP {
            cache.pop_front();
        }
        cache.push_back((key, matcher.clone()));
        matcher
    })
}

// ---------------------------------------------------------------------------
// targets 抽取（R4-2a：旧仓 `collectSearchTargets` 的 Rust 对应；纯函数、无 fs/DOM）
// ---------------------------------------------------------------------------

/// 一个可搜索 piece：`text` 追加进 target 文本；`separator` 为 `\n` 分隔符（无源码映射、不可搜）。
struct Piece {
    text: String,
    s_from: Offset,
    s_to: Offset,
    separator: bool,
}

/// 行内走子（旧仓 `inlineWalk`）：产 piece 序列；`lossy` 表示模型文本不完整。
fn inline_walk(children: &[crate::ast::Node], lossy: &mut bool, text: &str, out: &mut Vec<Piece>) {
    for child in children {
        match child.kind() {
            "text" => {
                if let Some(value) = child.value() {
                    if !value.is_empty() {
                        if let Some(position) = child.position() {
                            out.push(Piece {
                                text: value.to_string(),
                                s_from: position.start.offset,
                                s_to: position.end.offset,
                                separator: false,
                            });
                        }
                    }
                }
            }
            "emphasis" | "strong" | "delete" | "link" => {
                inline_walk(child.children(), lossy, text, out);
            }
            "inlineCode" => {
                // mdast position 含围栏反引号；segment 钉在值区＝首尾反引号 run 之间，value 在内容区
                // 定位（内容被剥离首尾空格时仍精确），保证源码切片与渲染文本逐字一致。
                let Some(position) = child.position() else {
                    *lossy = true;
                    continue;
                };
                let start = position.start.offset;
                let end = position.end.offset;
                let span = slice_utf16(text, start, end).unwrap_or("");
                let open_len = span.bytes().take_while(|&b| b == b'`').count() as Offset;
                let raw_from = start.saturating_add(open_len);
                let raw_to = end.saturating_sub(open_len);
                let value = child.value().unwrap_or("");
                let content = slice_utf16(text, raw_from, raw_to);
                let found = if raw_to > raw_from && !value.is_empty() {
                    content.and_then(|content| content.find(value))
                } else {
                    None
                };
                match (found, content) {
                    (Some(byte_at), Some(content)) => {
                        let s_from = raw_from + utf16_len(&content[..byte_at]);
                        out.push(Piece {
                            text: value.to_string(),
                            s_from,
                            s_to: s_from + utf16_len(value),
                            separator: false,
                        });
                    }
                    _ => *lossy = true,
                }
            }
            "break" => out.push(Piece {
                text: "\n".to_string(),
                s_from: 0,
                s_to: 0,
                separator: true,
            }),
            // KaTeX 渲染文本 / 原始标签 / 脚注序号：DOM 文本与模型文本不一致 → DOM 兜底。
            "inlineMath" | "html" | "footnoteReference" => *lossy = true,
            // image 等：alt 不进 DOM textContent，跳过即与 DOM 对齐；其余自定义/引用节点按旧实现跳过。
            _ => {}
        }
    }
}

/// piece 序列 → 拼接文本 + 段映射（旧仓 `assemble`）。
fn assemble(pieces: &[Piece], lossy: bool) -> (String, Vec<SearchSegment>, bool) {
    let mut text = String::new();
    let mut segments: Vec<SearchSegment> = Vec::new();
    for piece in pieces {
        let r_from = utf16_len(&text);
        text.push_str(&piece.text);
        let r_to = r_from + utf16_len(&piece.text);
        if !piece.separator {
            segments.push(SearchSegment {
                r_from,
                r_to,
                s_from: piece.s_from,
                s_to: piece.s_to,
            });
        }
    }
    (text, segments, lossy)
}

/// `parsed.blocks` 中 `from === offset` 的块（旧仓 `blockAt`）；offset 缺失 → `None`。
fn block_at(parsed: &ParsedDocument, offset: Option<Offset>) -> Option<BlockInfo> {
    let offset = offset?;
    parsed
        .blocks
        .iter()
        .find(|block| block.from == offset)
        .cloned()
}

/// 表格 cell 是否只含纯文本（旧仓 `cellIsPlain`）。
fn cell_is_plain(node: &crate::ast::Node) -> bool {
    for row in node.children() {
        for cell in row.children() {
            for child in cell.children() {
                if child.kind() != "text" {
                    return false;
                }
            }
        }
    }
    true
}

/// 表格 target（旧仓 `tableTarget`）：源码级表格切分；分隔行跳过；cell 间一律 `\n` 分隔符；
/// cell 含非 `text` 行内节点 → `lossy=true`；无块/表解析失败 → 不产 target。
fn table_target(
    node: &crate::ast::Node,
    parsed: &ParsedDocument,
    text: &str,
) -> Option<SearchTarget> {
    let block = block_at(
        parsed,
        node.position().map(|position| position.start.offset),
    )?;
    let slice = slice_utf16(text, block.from, block.to)?;
    let parsed_table = parse_table_source(slice)?;
    let mut pieces: Vec<Piece> = Vec::new();
    for (row_index, row) in parsed_table.rows.iter().enumerate() {
        if row_index == parsed_table.delimiter_index {
            continue;
        }
        for cell in &row.cells {
            // cell 之间（含同行内）一律 `\n` 分隔：分隔符不可搜，行边界与 cell 边界同权。
            if pieces.last().is_some_and(|last| !last.separator) {
                pieces.push(Piece {
                    text: "\n".to_string(),
                    s_from: 0,
                    s_to: 0,
                    separator: true,
                });
            }
            if cell.to > cell.from {
                pieces.push(Piece {
                    text: cell.text.clone(),
                    s_from: block.from + cell.from,
                    s_to: block.from + cell.to,
                    separator: false,
                });
            }
        }
    }
    let (target_text, segments, _) = assemble(&pieces, false);
    Some(SearchTarget {
        kind: SearchTargetKind::Table,
        block: Some(block),
        text: target_text,
        segments,
        lossy: !cell_is_plain(node),
    })
}

/// 代码块行（旧仓 `codeTarget` 的行切分）：只认 `\n`，行尾 `\r` 剥；返回 `(行起点 UTF-16 相对偏移, 内容)`。
fn split_code_lines(slice: &str) -> Vec<(Offset, String)> {
    let mut lines: Vec<(Offset, String)> = Vec::new();
    let mut at_byte = 0usize;
    let mut at_u16: Offset = 0;
    loop {
        let nl = slice[at_byte..].find('\n').map(|i| at_byte + i);
        let (content_end, is_end) = match nl {
            Some(nl) => (nl, false),
            None => (slice.len(), true),
        };
        let mut content = &slice[at_byte..content_end];
        if content.ends_with('\r') {
            content = &content[..content.len() - 1];
        }
        lines.push((at_u16, content.to_string()));
        if is_end {
            break;
        }
        let next_byte = content_end + 1;
        at_u16 += utf16_len(&slice[at_byte..next_byte]);
        at_byte = next_byte;
    }
    lines
}

/// 围栏开头：`^ {0,3}(```|~~~)`，返回围栏字符（`` ` `` 或 `~`）。
fn fence_open_char(line: &str) -> Option<u8> {
    let rest = line.trim_start_matches(' ');
    if line.len() - rest.len() > 3 {
        return None;
    }
    if rest.starts_with("```") {
        Some(b'`')
    } else if rest.starts_with("~~~") {
        Some(b'~')
    } else {
        None
    }
}

/// 闭合围栏行：`^ {0,3}` + 与开头同字符的 3 连（旧实现同款，不要求行尾）。
fn is_fence_close(line: &str, fence: u8) -> bool {
    let rest = line.trim_start_matches(' ');
    if line.len() - rest.len() > 3 {
        return false;
    }
    let needle = if fence == b'~' { "~~~" } else { "```" };
    rest.starts_with(needle)
}

/// `lang` 是否 `^mermaid\b`（大小写不敏感；`\b` 按 ASCII 词字符）。
fn is_mermaid_lang(lang: &str) -> bool {
    let lower = lang.to_ascii_lowercase();
    if !lower.starts_with("mermaid") {
        return false;
    }
    match lower.as_bytes().get("mermaid".len()) {
        None => true,
        Some(&byte) => !(byte.is_ascii_alphanumeric() || byte == b'_'),
    }
}

/// 代码块 target（旧仓 `codeTarget`）：mermaid → dom-only；缩进块（`fenced=false`）全部行原样
/// （含前导缩进）；围栏块剥首行开围栏与末行闭合围栏；行间 `\n` 分隔；无块/开围栏缺失 → 不产 target。
fn code_target(
    node: &crate::ast::Node,
    parsed: &ParsedDocument,
    text: &str,
) -> Option<SearchTarget> {
    let block = block_at(
        parsed,
        node.position().map(|position| position.start.offset),
    )?;
    if is_mermaid_lang(node.get_str("lang").unwrap_or("")) {
        return Some(SearchTarget {
            kind: SearchTargetKind::DomOnly,
            block: Some(block),
            text: String::new(),
            segments: Vec::new(),
            lossy: false,
        });
    }
    let slice = slice_utf16(text, block.from, block.to)?;
    let lines = split_code_lines(slice);
    let build = |content_lines: &[(Offset, String)]| -> (String, Vec<SearchSegment>) {
        let mut pieces: Vec<Piece> = Vec::new();
        for (index, (line_from, content)) in content_lines.iter().enumerate() {
            if index > 0 {
                pieces.push(Piece {
                    text: "\n".to_string(),
                    s_from: 0,
                    s_to: 0,
                    separator: true,
                });
            }
            let s_from = block.from + line_from;
            pieces.push(Piece {
                text: content.clone(),
                s_from,
                s_to: s_from + utf16_len(content),
                separator: false,
            });
        }
        let (target_text, segments, _) = assemble(&pieces, false);
        (target_text, segments)
    };
    // 缩进代码块（fenced=false）：无围栏可剥；target 文本 = 全部行原样、含前导缩进。
    if block.attrs.fenced == Some(false) {
        let (target_text, segments) = build(&lines);
        return Some(SearchTarget {
            kind: SearchTargetKind::Code,
            block: Some(block),
            text: target_text,
            segments,
            lossy: false,
        });
    }
    // 围栏块：首行必为开围栏；末行是同款闭合围栏则去掉（`{0,3}` 空格 + 同字符 3 连）。
    let (_, first) = lines.first()?;
    let fence = fence_open_char(first)?;
    let mut content_lines: Vec<(Offset, String)> = lines[1..].to_vec();
    if let Some((_, last)) = content_lines.last() {
        if is_fence_close(last, fence) {
            content_lines.pop();
        }
    }
    let (target_text, segments) = build(&content_lines);
    Some(SearchTarget {
        kind: SearchTargetKind::Code,
        block: Some(block),
        text: target_text,
        segments,
        lossy: false,
    })
}

/// 行内 target（旧仓 `inlineTarget`）：段落/标题的 children → 文本 + 段映射；`segments` 为空时由调用方丢弃。
fn inline_target(node: &crate::ast::Node, parsed: &ParsedDocument, text: &str) -> SearchTarget {
    let mut lossy = false;
    let mut pieces: Vec<Piece> = Vec::new();
    inline_walk(node.children(), &mut lossy, text, &mut pieces);
    let (target_text, segments, lossy) = assemble(&pieces, lossy);
    SearchTarget {
        kind: SearchTargetKind::Inline,
        block: block_at(
            parsed,
            node.position().map(|position| position.start.offset),
        ),
        text: target_text,
        segments,
        lossy,
    }
}

/// 文档 → 搜索目标序列（文档序；旧仓 `collectSearchTargets` 的 Rust 对应，R4-2a）。
///
/// 纯函数、无 DOM/fs/上限/取消；`parsed` 必传（等价旧默认参数：调用方传 `parse_document(text)`）。
/// 口径（对齐旧 `search.ts`）：容器（blockquote/list/listItem）递归；paragraph/heading → inline target
/// （`segments` 为空则丢弃）；table → 源码级 cell 文本（分隔行跳过、cell 间 `\n` 分隔、cell 含行内记号
/// `lossy`）；code → 内容行（mermaid → dom-only；缩进块全行原样；围栏块剥首尾围栏）；math/html 块 →
/// dom-only；其余跳过。`text`/`segments` 的渲染区间与源码区间都是 UTF-16 offset。
pub fn collect_search_targets(text: &str, parsed: &ParsedDocument) -> Vec<SearchTarget> {
    let mut targets: Vec<SearchTarget> = Vec::new();
    fn walk(
        nodes: &[crate::ast::Node],
        text: &str,
        parsed: &ParsedDocument,
        targets: &mut Vec<SearchTarget>,
    ) {
        for node in nodes {
            match node.kind() {
                "blockquote" | "list" | "listItem" => {
                    walk(node.children(), text, parsed, targets);
                }
                "paragraph" | "heading" => {
                    let target = inline_target(node, parsed, text);
                    if !target.segments.is_empty() {
                        targets.push(target);
                    }
                }
                "table" => {
                    if let Some(target) = table_target(node, parsed, text) {
                        targets.push(target);
                    }
                }
                "code" => {
                    if let Some(target) = code_target(node, parsed, text) {
                        targets.push(target);
                    }
                }
                "math" | "html" => targets.push(SearchTarget {
                    kind: SearchTargetKind::DomOnly,
                    block: block_at(
                        parsed,
                        node.position().map(|position| position.start.offset),
                    ),
                    text: String::new(),
                    segments: Vec::new(),
                    lossy: false,
                }),
                _ => {}
            }
        }
    }
    walk(parsed.ast.children.as_slice(), text, parsed, &mut targets);
    targets
}

/// 在目标序列上执行匹配（旧仓 `searchTargets` 的 Rust 对应）。
///
/// 输入 `targets` 由 TS `collectSearchTargets` 生成（oracle 快照 `expected.targets`）；
/// Rust 不抽取 targets。命中按源码位置升序；不跨 segment 边界。
/// 匹配器按 `(query, options)` 走线程本地有界缓存（[`cached_matcher`]），语义与每次重编译相同。
pub fn search_targets(targets: &[SearchTarget], query: &str, opts: &FindOptions) -> SearchResult {
    if query.is_empty() {
        return SearchResult {
            hits: Vec::new(),
            invalid: false,
        };
    }
    let Some(matcher) = cached_matcher(query, opts) else {
        return SearchResult {
            hits: Vec::new(),
            invalid: true,
        };
    };
    let mut hits: Vec<SearchHit> = Vec::new();
    for (target_index, target) in targets.iter().enumerate() {
        if target.kind == SearchTargetKind::DomOnly {
            continue;
        }
        let hay = target.text.as_str();
        let mut search = 0usize;
        while search <= hay.len() {
            let Some((start, end)) = matcher.find_from(hay, search) else {
                break;
            };
            let rendered_from = byte_to_utf16(hay, start);
            let rendered_to = byte_to_utf16(hay, end);
            if rendered_to > rendered_from {
                if let Some(seg) = target
                    .segments
                    .iter()
                    .find(|seg| seg.r_from <= rendered_from && rendered_to <= seg.r_to)
                {
                    let source_from = map_to_source(hay, seg, rendered_from);
                    let source_to = map_to_source(hay, seg, rendered_to);
                    if source_from >= 0 && source_to >= 0 {
                        hits.push(SearchHit {
                            target_index,
                            rendered_from,
                            rendered_to,
                            source_from: source_from as Offset,
                            source_to: source_to as Offset,
                        });
                    }
                }
                search = end;
            } else {
                // 空匹配防死循环（防御正则如 `a*`）。
                search = next_char_boundary(hay, end);
            }
        }
    }
    hits.sort_by_key(|hit| hit.source_from);
    SearchResult {
        hits,
        invalid: false,
    }
}

/// 渲染 offset → 源码 offset（旧仓 `mapToSource` 逐行同口径）。
///
/// segment 渲染切片与源码长度一致（UTF-16）时线性映射；不一致（转义/实体解码）时按匹配文本在
/// 渲染切片内定位，定位不到返回 `-1`（放弃该命中）。
fn map_to_source(target_text: &str, seg: &SearchSegment, rendered_offset: Offset) -> isize {
    let delta = rendered_offset as isize - seg.r_from as isize;
    let Some(source_slice) = slice_utf16(target_text, seg.r_from, seg.r_to) else {
        return -1;
    };
    if utf16_len(source_slice) == seg.s_to.saturating_sub(seg.s_from) {
        return seg.s_from as isize + delta;
    }
    let Some(matched) = slice_utf16(target_text, rendered_offset, seg.r_to) else {
        return -1;
    };
    match source_slice.find(matched) {
        Some(byte) => seg.s_from as isize + byte_to_utf16(source_slice, byte) as isize,
        None => -1,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(
        kind: SearchTargetKind,
        text: &str,
        segments: &[(u32, u32, u32, u32)],
    ) -> SearchTarget {
        SearchTarget {
            kind,
            block: None,
            text: text.to_string(),
            segments: segments
                .iter()
                .map(|&(r_from, r_to, s_from, s_to)| SearchSegment {
                    r_from,
                    r_to,
                    s_from,
                    s_to,
                })
                .collect(),
            lossy: false,
        }
    }

    fn opts(regex: bool, word: bool, case_sensitive: bool) -> FindOptions {
        FindOptions {
            regex,
            word,
            case_sensitive,
        }
    }

    #[test]
    fn literal_search_is_case_insensitive_by_default_and_maps_segments() {
        let targets = vec![target(
            SearchTargetKind::Inline,
            "Hello World",
            &[(0, 11, 100, 111)],
        )];
        let result = search_targets(&targets, "hello", &opts(false, false, false));
        assert!(!result.invalid);
        assert_eq!(result.hits.len(), 1);
        let hit = &result.hits[0];
        assert_eq!(
            (
                hit.target_index,
                hit.rendered_from,
                hit.rendered_to,
                hit.source_from,
                hit.source_to
            ),
            (0, 0, 5, 100, 105)
        );
    }

    #[test]
    fn word_boundaries_follow_ascii_word_chars() {
        let targets = vec![target(
            SearchTargetKind::Inline,
            "foo foobar Foo",
            &[(0, 14, 0, 14)],
        )];
        let word = search_targets(&targets, "foo", &opts(false, true, false));
        assert_eq!(
            word.hits
                .iter()
                .map(|h| h.rendered_from)
                .collect::<Vec<_>>(),
            vec![0, 11]
        );
        let cs = search_targets(&targets, "Foo", &opts(false, false, true));
        assert_eq!(cs.hits.len(), 1);
        assert_eq!(cs.hits[0].rendered_from, 11);
    }

    #[test]
    fn regex_mode_and_invalid_regex() {
        let targets = vec![target(
            SearchTargetKind::Inline,
            "abc 123 def 456",
            &[(0, 15, 0, 15)],
        )];
        let result = search_targets(&targets, "\\d+", &opts(true, false, false));
        assert_eq!(
            result
                .hits
                .iter()
                .map(|h| h.rendered_from)
                .collect::<Vec<_>>(),
            vec![4, 12]
        );
        let invalid = search_targets(&targets, "(", &opts(true, false, false));
        assert!(invalid.invalid);
        assert!(invalid.hits.is_empty());
    }

    #[test]
    fn empty_query_is_not_invalid_and_dom_only_targets_are_skipped() {
        let targets = vec![
            target(SearchTargetKind::DomOnly, "", &[]),
            target(SearchTargetKind::Inline, "abc", &[(0, 3, 10, 13)]),
        ];
        assert_eq!(
            search_targets(&targets, "", &opts(false, false, false)).hits,
            Vec::new()
        );
        assert!(!search_targets(&targets, "", &opts(false, false, false)).invalid);
        let result = search_targets(&targets, "b", &opts(false, false, false));
        assert_eq!(result.hits.len(), 1);
        assert_eq!(result.hits[0].target_index, 1);
    }

    #[test]
    fn utf16_rendered_offsets_and_non_identity_mapping() {
        // emoji 占 2 个 UTF-16 单元：线性映射（渲染段与源码段等长）。
        let targets = vec![target(
            SearchTargetKind::Inline,
            "😀 abc",
            &[(0, 6, 100, 106)],
        )];
        let result = search_targets(&targets, "abc", &opts(false, false, false));
        assert_eq!(result.hits.len(), 1);
        let hit = &result.hits[0];
        assert_eq!((hit.rendered_from, hit.rendered_to), (3, 6));
        assert_eq!((hit.source_from, hit.source_to), (103, 106));

        // 渲染段与源码段长度不一致（实体解码）：按 matched 在渲染切片内 indexOf 定位。
        let targets = vec![target(
            SearchTargetKind::Inline,
            "😀 x&amp;y",
            &[(0, 10, 0, 11)],
        )];
        let result = search_targets(&targets, "x", &opts(false, false, false));
        assert_eq!(result.hits.len(), 1);
        let hit = &result.hits[0];
        assert_eq!((hit.rendered_from, hit.rendered_to), (3, 4));
        assert_eq!((hit.source_from, hit.source_to), (3, 4));
    }

    #[test]
    fn multiline_anchors_and_dot_do_not_cross_newline() {
        let targets = vec![target(SearchTargetKind::Inline, "a\nb\na", &[(0, 5, 0, 5)])];
        let anchors = search_targets(&targets, "^a$", &opts(true, false, false));
        assert_eq!(
            anchors
                .hits
                .iter()
                .map(|h| h.rendered_from)
                .collect::<Vec<_>>(),
            vec![0, 4]
        );
        let dot = search_targets(&targets, "a.a", &opts(true, false, false));
        assert!(dot.hits.is_empty());
    }

    #[test]
    fn escape_regex_escapes_metacharacters() {
        assert_eq!(escape_regex("a.b*c"), "a\\.b\\*c");
        let targets = vec![target(SearchTargetKind::Inline, "a.b axb", &[(0, 7, 0, 7)])];
        // 字面量模式：`.` 被转义，只命中 `a.b`。
        let literal = search_targets(&targets, "a.b", &opts(false, false, false));
        assert_eq!(literal.hits.len(), 1);
        assert_eq!(literal.hits[0].rendered_from, 0);
        // 正则模式：`.` 通配，`a.b` 与 `axb` 都命中。
        let regex = search_targets(&targets, "a.b", &opts(true, false, false));
        assert_eq!(
            regex
                .hits
                .iter()
                .map(|h| h.rendered_from)
                .collect::<Vec<_>>(),
            vec![0, 4]
        );
    }

    #[test]
    fn matcher_cache_preserves_semantics_across_calls() {
        // 同一 query 不同 options 必须各走各的缓存项；重复调用结果一致；非法正则同样缓存为 invalid。
        let targets = vec![target(SearchTargetKind::Inline, "Ab a b", &[(0, 6, 0, 6)])];
        let all = search_targets(&targets, "a", &opts(false, false, false));
        assert_eq!(all.hits.len(), 2);
        let word = search_targets(&targets, "a", &opts(false, true, false));
        assert_eq!(word.hits.len(), 1);
        assert_eq!(word.hits[0].rendered_from, 3);
        let case_sensitive = search_targets(&targets, "A", &opts(false, false, true));
        assert_eq!(case_sensitive.hits.len(), 1);
        assert_eq!(case_sensitive.hits[0].rendered_from, 0);
        // 重复调用（缓存命中）结果不变。
        assert_eq!(
            search_targets(&targets, "a", &opts(false, false, false)),
            all
        );
        assert_eq!(
            search_targets(&targets, "a", &opts(false, true, false)),
            word
        );
        // 非法正则：第一次与缓存后都 invalid，hits 空。
        let invalid = search_targets(&targets, "(", &opts(true, false, false));
        let invalid_again = search_targets(&targets, "(", &opts(true, false, false));
        assert!(invalid.invalid && invalid.hits.is_empty());
        assert_eq!(invalid_again, invalid);
        // 超过缓存容量（64）后仍正确（淘汰最久未用；重复前面的查询重新编译）。
        for index in 0..80 {
            let query = format!("q{index}");
            let result = search_targets(&targets, &query, &opts(false, false, false));
            assert!(result.hits.is_empty() && !result.invalid);
        }
        assert_eq!(
            search_targets(&targets, "a", &opts(false, false, false)),
            all
        );
        assert_eq!(
            search_targets(&targets, "a", &opts(false, true, false)),
            word
        );
    }
}
