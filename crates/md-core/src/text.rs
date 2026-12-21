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

    /// 行内字节位置（相对 `content`）→ 文档 UTF-16 偏移。
    pub fn u16_at(&self, rel_byte: usize) -> Offset {
        self.start_u16 + utf16_len(&self.content[..rel_byte.min(self.content.len())])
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

/// 围栏 info string 的第一个词（旧仓 `attrs.lang` 口径）；无则空串。
pub(crate) fn fence_info_lang(content: &str) -> String {
    let bytes = content.as_bytes();
    let indent = bytes.iter().take_while(|&&b| b == b' ').count();
    let rest = &content[indent..];
    let ch = rest.as_bytes().first().copied().unwrap_or(b' ');
    let len = rest.as_bytes().iter().take_while(|&&b| b == ch).count();
    rest[len..]
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_string()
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
}
