//! 表格源码结构：旧仓 `packages/markdown-core/src/table.ts` 的 M0 子集。
//!
//! M0 交付：cell 切分器（`split_table_row`）、分隔行判定（`is_table_delimiter_row`）、
//! 表格源码结构（`parse_table_source`）。旧仓的 `locateTableCell` / `performTableSurgery`
//! （上下文菜单手术）归 R2-2，不在此处冒充。
//!
//! 切分口径（沿用旧仓 M1-2）：
//! - 切分先于 inline 解析（GFM 字面）：code span 内的竖线照切，不特判；
//! - 反斜杠按奇偶扫描定转义：`\|` 不切、`\\|` 切；`\ ` 不是转义对，反斜杠字面保留；
//! - 边缘管道可省；`||` 是 1 个空 cell 不是 2；
//! - span 取修剪后的原文区间（UTF-16 offset），外缘空白不在 span 内。

use serde::{Deserialize, Serialize};

use crate::text::{Offset, lines, utf16_len};

/// 表格 cell（`from`/`to` 口径见各函数：`split_table_row` 为行内相对偏移，
/// `parse_table_source` 的行内 cell 为文档绝对偏移）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TableCell {
    /// 修剪后的原文切片（不反转义）。
    pub text: String,
    /// 起点（不含前导空白）。
    pub from: Offset,
    /// 终点（不含尾随空白）。
    pub to: Offset,
}

/// 表格一行。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TableRow {
    /// 行起点（文档绝对 UTF-16 offset）。
    pub from: Offset,
    /// 行内容终点（不含行终止符）。
    pub content_end: Offset,
    /// 行终点（含行终止符；末行无终止符时等于文本长度）。
    pub end: Offset,
    /// cell 切分（`from`/`to` 为文档绝对 offset）。
    pub cells: Vec<TableCell>,
}

/// 表格源码结构。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParsedTable {
    /// 分隔行行号（恒 1：表头后一行，GFM 形状）。
    pub delimiter_index: usize,
    /// 列数 = 表头 cell 数。
    pub columns: usize,
    /// 行序列：表头、分隔行、表体。
    pub rows: Vec<TableRow>,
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
pub fn split_table_row(line: &str) -> Vec<TableCell> {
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
pub fn is_table_delimiter_row(line: &str) -> bool {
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

fn abs_cells(line: &crate::text::Line<'_>, cells: Vec<TableCell>) -> Vec<TableCell> {
    cells
        .into_iter()
        .map(|cell| TableCell {
            text: cell.text,
            from: cell.from + line.start_u16,
            to: cell.to + line.start_u16,
        })
        .collect()
}

/// 表格源码结构：表头 + 分隔行 + 表体（空行结束表体，GFM）。
///
/// 分隔行列数必须等于表头列数（cmark-gfm），否则不是表格 → `None`。
/// 行尾 `\r\n` / `\n` / `\r` 均识别；表体行不要求列数一致（与旧仓一致）。
pub fn parse_table_source(text: &str) -> Option<ParsedTable> {
    let ls = lines(text);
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
    let row_of = |line: &crate::text::Line<'_>, cells: Vec<TableCell>| TableRow {
        from: line.start_u16,
        content_end: line.content_end_u16(),
        end: line.start_u16 + utf16_len(&text[line.start..line.end]),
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
    fn escaped_pipe_is_not_a_separator() {
        let cells = split_table_row("| a \\| b | c |");
        assert_eq!(texts(&cells), vec!["a \\| b", "c"]);
        assert_eq!((cells[0].from, cells[0].to), (2, 8));
    }

    #[test]
    fn double_backslash_then_pipe_splits() {
        let cells = split_table_row("| a | b \\\\| c |");
        assert_eq!(texts(&cells), vec!["a", "b \\\\", "c"]);
    }

    #[test]
    fn code_span_pipe_splits_literally() {
        let cells = split_table_row("| `a|b` | c |");
        assert_eq!(texts(&cells), vec!["`a", "b`", "c"]);
    }

    #[test]
    fn escaped_pipe_in_code_span_does_not_split() {
        let cells = split_table_row("| `a\\|b` |");
        assert_eq!(texts(&cells), vec!["`a\\|b`"]);
    }

    #[test]
    fn edge_pipes_are_optional_and_empty_cells_kept() {
        assert_eq!(texts(&split_table_row("x | y | z")), vec!["x", "y", "z"]);
        let cells = split_table_row("| a | |");
        assert_eq!(texts(&cells), vec!["a", ""]);
        let cells = split_table_row("||");
        assert_eq!(texts(&cells), vec![""]);
    }

    #[test]
    fn isolated_trailing_backslash_is_literal_and_trimmed() {
        let cells = split_table_row("| a\\ |");
        assert_eq!(texts(&cells), vec!["a\\"]);
        assert_eq!((cells[0].from, cells[0].to), (2, 4));
    }

    #[test]
    fn empty_line_has_no_cells() {
        assert!(split_table_row("").is_empty());
        assert!(split_table_row("   ").is_empty());
    }

    #[test]
    fn delimiter_row_requires_dashes_with_optional_colons() {
        assert!(is_table_delimiter_row("| --- | :---: | ---: | :--- |"));
        assert!(!is_table_delimiter_row("| : | --- |"));
        assert!(!is_table_delimiter_row("| a | b |"));
        assert!(!is_table_delimiter_row(""));
    }

    #[test]
    fn table_source_has_header_delimiter_and_body_rows() {
        let text = "| a | b |\n| --- | :---: |\n| 1 | 2 |\n| 3 | 4 |\n\nafter\n";
        let table = parse_table_source(text).expect("table");
        assert_eq!(table.delimiter_index, 1);
        assert_eq!(table.columns, 2);
        assert_eq!(table.rows.len(), 4);
        assert_eq!(table.rows[0].from, 0);
        assert_eq!(table.rows[0].content_end, 9);
        assert_eq!(table.rows[0].end, 10);
        assert_eq!(table.rows[1].cells[1].text, ":---:");
        assert_eq!(table.rows[2].cells[0].from, 28);
        assert_eq!(
            table.rows[3].end,
            text.find("\n\n").expect("blank") as u32 + 1
        );
    }

    #[test]
    fn table_rejects_column_mismatch_and_non_tables() {
        assert!(parse_table_source("| a | b |\n| --- |\n").is_none());
        assert!(parse_table_source("| a | b |\n| 1 | 2 |\n").is_none());
        assert!(parse_table_source("| a | b |\n").is_none());
        assert!(parse_table_source("| a | b |\n| --- | --- |\n").is_some());
    }

    #[test]
    fn cell_offsets_are_utf16_for_cjk() {
        let cells = split_table_row("| 标题 | b |");
        assert_eq!(texts(&cells), vec!["标题", "b"]);
        assert_eq!((cells[0].from, cells[0].to), (2, 4));
        assert_eq!((cells[1].from, cells[1].to), (7, 8));
    }

    #[test]
    fn crlf_rows_report_absolute_offsets() {
        let text = "| a | b |\r\n| --- | --- |\r\n| 1 | 2 |\r\n";
        let table = parse_table_source(text).expect("table");
        assert_eq!(table.rows.len(), 3);
        assert_eq!(
            (
                table.rows[0].from,
                table.rows[0].content_end,
                table.rows[0].end
            ),
            (0, 9, 11)
        );
        assert_eq!(table.rows[1].from, 11);
        assert_eq!(table.rows[2].cells[0].from, 28);
    }
}
