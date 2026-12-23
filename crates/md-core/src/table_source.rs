//! 源码级表格扫描（**内部模块**；只服务 `search::collect_search_targets` 的 targets 抽取）。
//!
//! R2-1 按 ADR-0003 D4 删掉了 `table.rs`；R4-2a 恢复 targets 抽取所需的最小源码级表格切分，
//! 语义对齐旧仓 `packages/markdown-core/src/table.ts` 的 `splitTableRow` / `isTableDelimiterRow` /
//! `parseTableSource`（R4-2 裁定 A：`collectSearchTargets` 迁 Rust）。**不从 `lib.rs` 导出**（不是编辑期
//! 表格 helper；`crates/export` 的表格渲染走 AST）。
//!
//! 口径：切分先于 inline 解析（GFM 字面：code span 内竖线照切）；反斜杠奇偶定转义（`\|` 不切、`\\|` 切）；
//! 边缘管道可省、`||` 是 1 个空 cell；span 取修剪后的原文区间（UTF-16 offset，外缘空白不在 span 内）；
//! 行切分只认 `\n`（`\r\n` 的 `\r` 从内容尾剥掉，与旧 `splitLines` 一致）；表体遇空行结束；
//! 分隔行列数必须等于表头列数（cmark-gfm），否则不是表格。

use crate::text::{Offset, utf16_len};

/// 表格 cell：`text` 为修剪后的原文切片（不反转义）；`from`/`to` 为相对/绝对 UTF-16 offset。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TableCell {
    /// 修剪后的原文切片。
    pub(crate) text: String,
    /// 起点（不含前导空白）。
    pub(crate) from: Offset,
    /// 终点（不含尾随空白）。
    pub(crate) to: Offset,
}

/// 表格一行：`from`/`content_end`/`end` 为文档内绝对 UTF-16 offset。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TableRow {
    /// 行起点。
    pub(crate) from: Offset,
    /// 行内容终点（不含行终止符）。
    pub(crate) content_end: Offset,
    /// 行终点（含行终止符；末行无终止符时等于文本长度）。
    pub(crate) end: Offset,
    /// cell 切分（绝对 offset）。
    pub(crate) cells: Vec<TableCell>,
}

/// 表格源码结构（分隔行恒为第 1 行）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ParsedTable {
    /// 分隔行行号（恒 1）。
    pub(crate) delimiter_index: usize,
    /// 列数 = 表头 cell 数。
    pub(crate) columns: usize,
    /// 行序列：表头、分隔行、表体。
    pub(crate) rows: Vec<TableRow>,
}

fn is_escaped_pipe(bytes: &[u8], i: usize) -> bool {
    let mut count = 0usize;
    while i > count && bytes[i - 1 - count] == b'\\' {
        count += 1;
    }
    count % 2 == 1
}

/// 空白裁剪：返回 `(from, to)` 字节区间（相对 `line`）；全空白时 `from == to`。
fn trim_span(line: &str, from: usize, to: usize) -> (usize, usize) {
    let mut a = from;
    let mut b = to;
    while a < b {
        let Some(ch) = line[a..].chars().next() else {
            break;
        };
        if !ch.is_whitespace() {
            break;
        }
        a += ch.len_utf8();
    }
    while b > a {
        let Some(ch) = line[..b].chars().next_back() else {
            break;
        };
        if !ch.is_whitespace() {
            break;
        }
        b -= ch.len_utf8();
    }
    (a, b)
}

/// cell 切分器：按非转义竖线切，边缘管道剥离，空 cell 保留。
///
/// `from`/`to` 是**行内相对 UTF-16 offset**；无竖线的行返回空数组。
pub(crate) fn split_table_row(line: &str) -> Vec<TableCell> {
    if line.trim().is_empty() {
        return Vec::new();
    }
    let bytes = line.as_bytes();
    let mut pipes = Vec::new();
    for (i, &b) in bytes.iter().enumerate() {
        if b == b'|' && !is_escaped_pipe(bytes, i) {
            pipes.push(i);
        }
    }
    if pipes.is_empty() {
        return Vec::new();
    }
    let mut segments: Vec<(usize, usize)> = Vec::new();
    if pipes[0] > 0 {
        segments.push((0, pipes[0]));
    }
    for pair in pipes.windows(2) {
        segments.push((pair[0] + 1, pair[1]));
    }
    let last = *pipes.last().expect("non-empty pipes");
    if last < line.len() - 1 {
        segments.push((last + 1, line.len()));
    }
    segments
        .into_iter()
        .map(|(from, to)| {
            let (a, b) = trim_span(line, from, to);
            TableCell {
                text: line[a..b].to_string(),
                from: utf16_len(&line[..a]),
                to: utf16_len(&line[..b]),
            }
        })
        .collect()
}

/// 分隔行判定：每个 cell 只许 `:?-+:?`（对齐标记 + 至少一个连字符）。
pub(crate) fn is_table_delimiter_row(line: &str) -> bool {
    let cells = split_table_row(line);
    if cells.is_empty() {
        return false;
    }
    cells.iter().all(|cell| {
        let text = cell.text.as_str();
        let core = text.strip_prefix(':').unwrap_or(text);
        let core = core.strip_suffix(':').unwrap_or(core);
        !core.is_empty() && core.bytes().all(|b| b == b'-')
    })
}

struct SourceLine<'a> {
    /// 行起点（UTF-16 offset）。
    from: Offset,
    /// 行内容终点（不含行终止符；UTF-16 offset）。
    content_end: Offset,
    /// 行终点（含行终止符；UTF-16 offset）。
    end: Offset,
    /// 行内容（不含行终止符与 `\r`）。
    content: &'a str,
}

/// 按 `\n` 切行（`\r\n` 的 `\r` 剥掉；与旧 `splitLines` 一致；`\r` 单独不切行）。
fn split_source_lines(text: &str) -> Vec<SourceLine<'_>> {
    let mut lines = Vec::new();
    let mut at_byte = 0usize;
    let mut at_u16: Offset = 0;
    while at_byte < text.len() {
        let nl = text[at_byte..].find('\n').map(|i| at_byte + i);
        let (content_end_byte, end_byte) = match nl {
            Some(nl) => (nl, nl + 1),
            None => (text.len(), text.len()),
        };
        let mut content_end = content_end_byte;
        if content_end > at_byte && text.as_bytes()[content_end - 1] == b'\r' {
            content_end -= 1;
        }
        let content = &text[at_byte..content_end];
        let content_end_u16 = at_u16 + utf16_len(&text[at_byte..content_end]);
        let end_u16 = at_u16 + utf16_len(&text[at_byte..end_byte]);
        lines.push(SourceLine {
            from: at_u16,
            content_end: content_end_u16,
            end: end_u16,
            content,
        });
        at_u16 = end_u16;
        at_byte = end_byte;
    }
    lines
}

fn abs_cells(line: &SourceLine<'_>, cells: Vec<TableCell>) -> Vec<TableCell> {
    cells
        .into_iter()
        .map(|cell| TableCell {
            text: cell.text,
            from: cell.from + line.from,
            to: cell.to + line.from,
        })
        .collect()
}

/// 表格源码结构：表头 + 分隔行 + 表体（空行结束表体，GFM）。
///
/// 分隔行列数必须等于表头列数（cmark-gfm），否则不是表格 → `None`。
pub(crate) fn parse_table_source(text: &str) -> Option<ParsedTable> {
    let ls = split_source_lines(text);
    if ls.len() < 2 {
        return None;
    }
    let header = split_table_row(ls[0].content);
    if header.is_empty() || !is_table_delimiter_row(ls[1].content) {
        return None;
    }
    let delim_cells = split_table_row(ls[1].content);
    if delim_cells.len() != header.len() {
        return None;
    }
    let row_of = |line: &SourceLine<'_>, cells: Vec<TableCell>| TableRow {
        from: line.from,
        content_end: line.content_end,
        end: line.end,
        cells: abs_cells(line, cells),
    };
    let mut rows = vec![row_of(&ls[0], header.clone()), row_of(&ls[1], delim_cells)];
    for line in &ls[2..] {
        if line.content.trim().is_empty() {
            break;
        }
        rows.push(row_of(line, split_table_row(line.content)));
    }
    Some(ParsedTable {
        delimiter_index: 1,
        columns: header.len(),
        rows,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn texts(cells: &[TableCell]) -> Vec<&str> {
        cells.iter().map(|cell| cell.text.as_str()).collect()
    }

    #[test]
    fn split_matches_old_table_semantics() {
        assert_eq!(
            texts(&split_table_row("| a \\| b | c |")),
            vec!["a \\| b", "c"]
        );
        assert_eq!(
            texts(&split_table_row("| a | b \\\\| c |")),
            vec!["a", "b \\\\", "c"]
        );
        assert_eq!(
            texts(&split_table_row("| `a|b` | c |")),
            vec!["`a", "b`", "c"]
        );
        assert_eq!(texts(&split_table_row("x | y | z")), vec!["x", "y", "z"]);
        assert_eq!(texts(&split_table_row("| a | |")), vec!["a", ""]);
        assert_eq!(texts(&split_table_row("||")), vec![""]);
        assert!(split_table_row("no pipe").is_empty());
    }

    #[test]
    fn parse_table_source_rows_and_offsets() {
        let text = "| A | B |\r\n| --- | --- |\r\n| 1 | 2 |\r\n";
        let table = parse_table_source(text).expect("table");
        assert_eq!(table.delimiter_index, 1);
        assert_eq!(table.columns, 2);
        assert_eq!(table.rows.len(), 3);
        assert_eq!(table.rows[2].cells[0].text, "1");
        assert_eq!(table.rows[2].cells[0].from, 28);
        assert_eq!(table.rows[2].cells[1].from, 32);
        assert!(parse_table_source("| A | B |\n| --- |\n").is_none());
        assert!(parse_table_source("no table").is_none());
    }
}
