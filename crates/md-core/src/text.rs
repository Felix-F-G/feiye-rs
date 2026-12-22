//! UTF-16 偏移与行工具。
//!
//! **偏移口径**（对齐旧仓 `packages/markdown-core` 与 CodeMirror 6）：
//! [`Offset`] 是 UTF-16 code unit 偏移，0 基，半开区间 `[from, to)`；
//! 与旧 TS 的 `position.offset` 同一口径，前端拿到后可直接 `text.slice(from, to)`。
//!
//! 行号 1 基；列号 1 基、按 UTF-16 code unit 计。换行识别 `\r\n` / `\n` / `\r` 三种，
//! 原文一律原样保留（不归一化换行、不剥 BOM；BOM 由 Host 打开时剥离）。

/// UTF-16 code unit 偏移（0 基）。与旧 TS `position.offset` 同一口径。
pub type Offset = u32;

/// 字符串的 UTF-16 code unit 长度。
pub fn utf16_len(s: &str) -> Offset {
    s.chars().map(|c| c.len_utf16() as Offset).sum()
}

/// 字节偏移 → UTF-16 偏移（字节落在字符中间时回退到该字符起点）。
pub fn byte_to_utf16(s: &str, byte: usize) -> Offset {
    let mut byte = byte.min(s.len());
    while !s.is_char_boundary(byte) {
        byte -= 1;
    }
    utf16_len(&s[..byte])
}

/// UTF-16 偏移 → 字节偏移；落在代理对中间或越界时返回 `None`。
pub fn utf16_to_byte(s: &str, offset: Offset) -> Option<usize> {
    let mut seen: Offset = 0;
    if offset == 0 {
        return Some(0);
    }
    for (byte, ch) in s.char_indices() {
        let width = ch.len_utf16() as Offset;
        if seen == offset {
            return Some(byte);
        }
        if seen + width > offset {
            return None;
        }
        seen += width;
        if seen == offset {
            return Some(byte + ch.len_utf8());
        }
    }
    if seen == offset { Some(s.len()) } else { None }
}

/// 按 UTF-16 偏移切片；非法区间（倒置、落在代理对中间、越界）返回 `None`。
pub fn slice_utf16(s: &str, from: Offset, to: Offset) -> Option<&str> {
    if from > to {
        return None;
    }
    let start = utf16_to_byte(s, from)?;
    let end = utf16_to_byte(s, to)?;
    Some(&s[start..end])
}

/// 某个 UTF-16 偏移所在的行列（1 基；列按 UTF-16 code unit 计）。
pub fn line_col_at(s: &str, offset: Offset) -> (u32, u32) {
    let mut line: u32 = 1;
    let mut line_start: Offset = 0;
    let mut pos: Offset = 0;
    let mut chars = s.chars().peekable();
    while let Some(ch) = chars.next() {
        if pos >= offset {
            break;
        }
        match ch {
            '\r' => {
                if chars.peek() == Some(&'\n') {
                    chars.next();
                    pos += 2;
                } else {
                    pos += 1;
                }
                line += 1;
                line_start = pos;
            }
            '\n' => {
                pos += 1;
                line += 1;
                line_start = pos;
            }
            _ => pos += ch.len_utf16() as Offset,
        }
    }
    (line, offset.saturating_sub(line_start) + 1)
}

/// 源码位置索引（R2-6）：一次构建「字符起点 → 字节/UTF-16」与「行起点」表，
/// 供解析管线做 O(log n) 的 `byte_to_utf16` / `utf16_to_byte` / `line_col_at` / `slice_utf16` 查询。
///
/// 语义与同名的公开函数逐条一致（`\r\n` 视为一个换行、`\r` 单独换行、代理对中间
/// `utf16_to_byte` 返回 `None`、`byte_to_utf16` 回退到字符起点、`line_col_at` 对 `\r\n`
/// 里的 `\n` 归下一行第 1 列）；差别只在复杂度：公开函数每次从文档头扫描（O(n)），
/// 解析器逐节点调用会退化成 O(n²)。索引在 `parse_document_with` 里构建一次。
pub(crate) struct SourceIndex<'a> {
    source: &'a str,
    /// 每个字符起点的 `(字节偏移, UTF-16 偏移)`；末尾追加 `(len, utf16_len)` 哨兵。
    chars: Vec<(u32, u32)>,
    /// 每行起点（行尾换行后的起点也算一行，与 `line_col_at` 口径一致）。
    lines: Vec<LineStart>,
    /// 全文 UTF-16 长度。
    total_u16: u32,
}

impl SourceIndex<'_> {
    /// 原文。
    pub(crate) fn source(&self) -> &str {
        self.source
    }

    /// 全文 UTF-16 长度。
    pub(crate) fn total_utf16(&self) -> Offset {
        self.total_u16
    }
}

struct LineStart {
    /// 行首 UTF-16 偏移。
    u16: u32,
    /// 1 基行号。
    line: u32,
    /// 该行是否由 `\r\n` 起头（用于 `line_col_at` 的 `\n` 归属特例）。
    crlf: bool,
}

impl<'a> SourceIndex<'a> {
    /// 扫描源码一次，建字符/行索引。
    pub(crate) fn new(source: &'a str) -> Self {
        let bytes = source.as_bytes();
        let mut chars: Vec<(u32, u32)> = Vec::with_capacity(source.len() + 1);
        let mut lines: Vec<LineStart> = Vec::with_capacity(64);
        lines.push(LineStart {
            u16: 0,
            line: 1,
            crlf: false,
        });
        let mut u16 = 0u32;
        let mut i = 0usize;
        while i < bytes.len() {
            let ch = source[i..].chars().next().expect("char at boundary");
            chars.push((i as u32, u16));
            let width = ch.len_utf16() as u32;
            if ch == '\r' {
                let next_is_lf = bytes.get(i + 1) == Some(&b'\n');
                let next_u16 = u16 + if next_is_lf { 2 } else { 1 };
                lines.push(LineStart {
                    u16: next_u16,
                    line: lines.len() as u32 + 1,
                    crlf: next_is_lf,
                });
            } else if ch == '\n' && !(i > 0 && bytes[i - 1] == b'\r') {
                lines.push(LineStart {
                    u16: u16 + 1,
                    line: lines.len() as u32 + 1,
                    crlf: false,
                });
            }
            u16 += width;
            i += ch.len_utf8();
        }
        let total_u16 = u16;
        chars.push((source.len() as u32, total_u16));
        Self {
            source,
            chars,
            lines,
            total_u16,
        }
    }

    /// 字节偏移 → UTF-16 偏移（越界夹到末尾；落在字符中间回退到该字符起点）。
    pub(crate) fn byte_to_utf16(&self, byte: usize) -> Offset {
        let byte = byte.min(self.source.len());
        let index = self.chars.partition_point(|(b, _)| *b as usize <= byte);
        if index == 0 {
            0
        } else {
            self.chars[index - 1].1
        }
    }

    /// UTF-16 偏移 → 字节偏移；落在代理对中间或越界时返回 `None`。
    pub(crate) fn utf16_to_byte(&self, offset: Offset) -> Option<usize> {
        if offset > self.total_u16 {
            return None;
        }
        let index = self.chars.partition_point(|(_, u)| *u < offset);
        let (byte, u16) = *self.chars.get(index)?;
        (u16 == offset).then_some(byte as usize)
    }

    /// UTF-16 偏移 → (1 基行号, 1 基列号，按 UTF-16 code unit 计)。
    pub(crate) fn line_col_at(&self, offset: Offset) -> (u32, u32) {
        let index = self
            .lines
            .partition_point(|line| line.u16 <= offset)
            .saturating_sub(1);
        let line = &self.lines[index];
        // `\r\n` 里的 `\n`（UTF-16 偏移 = 下一行起点 - 1）归下一行第 1 列（与 `line_col_at` 一致）。
        if let Some(next) = self.lines.get(index + 1) {
            if next.crlf && offset + 1 == next.u16 {
                return (next.line, 1);
            }
        }
        (line.line, offset.saturating_sub(line.u16) + 1)
    }

    /// 按 UTF-16 偏移切片（非法区间返回 `None`）。
    pub(crate) fn slice_utf16(&self, from: Offset, to: Offset) -> Option<&'a str> {
        if from > to {
            return None;
        }
        let start = self.utf16_to_byte(from)?;
        let end = self.utf16_to_byte(to)?;
        Some(&self.source[start..end])
    }
}

/// 源码行（字节区间 + UTF-16 起始偏移）。内容不含行终止符。
#[derive(Debug, Clone, Copy)]
pub(crate) struct Line<'a> {
    /// 行首字节偏移。
    pub start: usize,
    /// 行内容结束字节偏移（不含 `\r`/`\n`）。
    pub content_end: usize,
    /// 行结束字节偏移（含行终止符；末行无终止符时等于 `text.len()`）。
    pub end: usize,
    /// 行内容（不含行终止符）。
    pub content: &'a str,
    /// 行首的 UTF-16 偏移。
    pub start_u16: Offset,
}

impl Line<'_> {
    /// 行内容末尾的 UTF-16 偏移（半开）。
    pub fn content_end_u16(&self) -> Offset {
        self.start_u16 + utf16_len(self.content)
    }
}

/// 按 `\r\n` / `\n` / `\r` 切行，保留原文偏移。
pub(crate) fn lines(text: &str) -> Vec<Line<'_>> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut start = 0usize;
    let mut u16pos: Offset = 0;
    while start < bytes.len() {
        let mut i = start;
        let mut content_end = bytes.len();
        let mut end = bytes.len();
        while i < bytes.len() {
            match bytes[i] {
                b'\n' => {
                    content_end = i;
                    end = i + 1;
                    break;
                }
                b'\r' => {
                    content_end = i;
                    end = if i + 1 < bytes.len() && bytes[i + 1] == b'\n' {
                        i + 2
                    } else {
                        i + 1
                    };
                    break;
                }
                _ => i += 1,
            }
        }
        let content = &text[start..content_end];
        out.push(Line {
            start,
            content_end,
            end,
            content,
            start_u16: u16pos,
        });
        u16pos += utf16_len(&text[start..end]);
        start = end;
    }
    out
}

/// 围栏开头行：0–3 空格缩进 + 至少 3 个 `` ` `` 或 `~`；返回 `(围栏字符, 长度)`。
///
/// 反引号围栏的 info string 里不能再出现反引号（CommonMark）。
pub(crate) fn fence_open(content: &str) -> Option<(u8, usize)> {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 {
        return None;
    }
    let rest = &bytes[indent..];
    let ch = *rest.first()?;
    if ch != b'`' && ch != b'~' {
        return None;
    }
    let len = rest.iter().take_while(|&&b| b == ch).count();
    if len < 3 {
        return None;
    }
    if ch == b'`' && rest[len..].contains(&b'`') {
        return None;
    }
    Some((ch, len))
}

/// 围栏闭合行：0–3 空格缩进 + 同字符且长度不小于开围栏 + 行尾仅空白。
pub(crate) fn fence_close(content: &str, ch: u8, min_len: usize) -> bool {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    if indent > 3 {
        return false;
    }
    let rest = &bytes[indent..];
    let len = rest.iter().take_while(|&&b| b == ch).count();
    if len < min_len {
        return false;
    }
    rest[len..].iter().all(|&b| b == b' ' || b == b'\t')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_offsets_account_for_surrogate_pairs_and_cjk() {
        let s = "a😀中b";
        // a=1, 😀=2 (UTF-16), 中=1, b=1
        assert_eq!(utf16_len(s), 5);
        assert_eq!(byte_to_utf16(s, 0), 0);
        assert_eq!(byte_to_utf16(s, 1), 1); // 第一个字节后仍在 😀 之前
        assert_eq!(byte_to_utf16(s, 5), 3); // 😀 (4 字节) + 中 (3 字节) 之后
        assert_eq!(utf16_to_byte(s, 1), Some(1));
        assert_eq!(utf16_to_byte(s, 2), None); // 落在代理对中间
        assert_eq!(utf16_to_byte(s, 3), Some(5));
        assert_eq!(utf16_to_byte(s, 5), Some(9));
        assert_eq!(slice_utf16(s, 1, 3), Some("😀"));
        assert_eq!(slice_utf16(s, 2, 3), None);
    }

    #[test]
    fn line_col_handles_lf_crlf_and_cr() {
        let s = "ab\r\ncd\nef\rgh";
        assert_eq!(line_col_at(s, 0), (1, 1));
        assert_eq!(line_col_at(s, 2), (1, 3)); // 行尾
        assert_eq!(line_col_at(s, 4), (2, 1)); // 'c'
        assert_eq!(line_col_at(s, 7), (3, 1)); // 'e'
        assert_eq!(line_col_at(s, 10), (4, 1)); // 'g'
    }

    #[test]
    fn lines_keep_original_offsets_for_crlf() {
        let text = "a\r\nbc\n\r\nd";
        let ls = lines(text);
        assert_eq!(ls.len(), 4);
        assert_eq!(ls[0].content, "a");
        assert_eq!((ls[0].start, ls[0].end), (0, 3));
        assert_eq!(ls[1].content, "bc");
        assert_eq!((ls[1].start, ls[1].end), (3, 6));
        assert_eq!(ls[2].content, "");
        assert_eq!((ls[2].start, ls[2].end), (6, 8));
        assert_eq!(ls[3].content, "d");
        assert_eq!((ls[3].start, ls[3].end), (8, 9));
    }

    /// R2-6：`SourceIndex` 的四个查询必须与同名的 O(n) 公开函数逐值一致（含代理对/CRLF/CR/混合/空串/
    /// 越界与代理对中间等边界），否则解析位置口径会漂移。
    #[test]
    fn source_index_matches_public_offset_helpers() {
        let samples = [
            "",
            "a",
            "a😀中b",
            "ab\r\ncd\nef\rgh",
            "a\r\nbc\n\r\nd",
            "标题 😀\r\n\r\n段落\rnext\n\n",
            "😀\r\n😀\r😀\n😀",
            "trailing\n",
            "trailing\r\n",
            "no-newline",
            "\r\n\r\n",
            "a\r\nb\r\nc\nd\r",
        ];
        for sample in samples {
            let index = SourceIndex::new(sample);
            assert_eq!(index.total_utf16(), utf16_len(sample), "sample {sample:?}");
            // byte → utf16：0..=len+2（含越界）
            for byte in 0..=sample.len() + 2 {
                assert_eq!(
                    index.byte_to_utf16(byte),
                    byte_to_utf16(sample, byte),
                    "sample {sample:?} byte {byte}"
                );
            }
            // utf16 → byte：0..=len+2（含越界与代理对中间）
            let total = utf16_len(sample);
            for offset in 0..=total + 2 {
                assert_eq!(
                    index.utf16_to_byte(offset),
                    utf16_to_byte(sample, offset),
                    "sample {sample:?} offset {offset}"
                );
                assert_eq!(
                    index.line_col_at(offset),
                    line_col_at(sample, offset),
                    "sample {sample:?} offset {offset}"
                );
            }
            // slice_utf16：全组合
            for from in 0..=total + 1 {
                for to in 0..=total + 1 {
                    assert_eq!(
                        index.slice_utf16(from, to),
                        slice_utf16(sample, from, to),
                        "sample {sample:?} slice {from}..{to}"
                    );
                }
            }
        }
    }
}
