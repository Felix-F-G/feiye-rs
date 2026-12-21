//! front matter 块界扫描：旧仓 `packages/markdown-core/src/frontmatter.ts` 的 M0 对应。
//!
//! 口径（沿用旧仓 M0-19，只按位置判、不按内容猜）：
//! 1. 文件第 0 偏移（允许 UTF-8 BOM）且开行是单独的 `---`，后面能找到闭合行 → front matter；
//! 2. 找不到闭合行 → 不是 front matter（回退 hr / setext）；
//! 3. 不在文件第 0 偏移 → 一律不是 front matter。
//!
//! M0 只交付**块界**（`from`/`to`/`value`/`close`）。YAML 合法性校验与 `data`
//! （旧仓用 `yaml` 库）归 R2-2，需要新增 Rust YAML 依赖（未实测），不在此处伪造 `valid`。

use serde::{Deserialize, Serialize};

use crate::text::{Offset, lines};

const BOM: char = '\u{FEFF}';

/// 闭合行类型（旧仓 `close: '---' | '...'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FrontMatterClose {
    /// `---`
    #[serde(rename = "---")]
    Dashes,
    /// `...`（YAML 文档结束符）
    #[serde(rename = "...")]
    Dots,
}

impl FrontMatterClose {
    /// 原文写法。
    pub fn as_str(self) -> &'static str {
        match self {
            FrontMatterClose::Dashes => "---",
            FrontMatterClose::Dots => "...",
        }
    }
}

/// front matter 块界（旧仓 `FrontMatter` 的 M0 子集）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FrontMatter {
    /// 块起点：恒为 0（BOM 归块内，含开头 `---` 行）。
    pub from: Offset,
    /// 块终点（半开）：闭合行最后一个字符之后，**不含**闭合行换行与块后空行。
    pub to: Offset,
    /// 开行与闭合行之间的原文（保留原始换行符，不做归一化）。
    pub value: String,
    /// 闭合行是 `---` 还是 `...`。
    pub close: FrontMatterClose,
}

fn is_open_line(content: &str) -> bool {
    content.trim_end_matches([' ', '\t']) == "---"
}

fn close_kind(content: &str) -> Option<FrontMatterClose> {
    let trimmed = content.trim_end_matches([' ', '\t']);
    match trimmed {
        "---" => Some(FrontMatterClose::Dashes),
        "..." => Some(FrontMatterClose::Dots),
        _ => None,
    }
}

/// 扫描文首 front matter 的块界；不命中返回 `None`。
///
/// 允许行尾空格/制表符；换行 `\r\n` / `\n` / `\r` 均识别；`value` 保留原始换行符。
pub fn parse_front_matter(text: &str) -> Option<FrontMatter> {
    let ls = lines(text);
    let open = ls.first()?;
    let open_content = open.content.strip_prefix(BOM).unwrap_or(open.content);
    if !is_open_line(open_content) {
        return None;
    }
    for close in &ls[1..] {
        if let Some(kind) = close_kind(close.content) {
            let value = text[open.end..close.start].to_string();
            return Some(FrontMatter {
                from: 0,
                to: close.content_end_u16(),
                value,
                close: kind,
            });
        }
    }
    None
}

/// 把 front matter 区间遮蔽成等长空白（旧仓 `maskFrontMatter`）。
///
/// 只把非换行字符换成空格，换行符（`\r` / `\n`）原样保留；遮蔽后文本的 UTF-16 长度
/// 与原文一致（emoji 等占 2 个 UTF-16 code unit 的字符换成 2 个空格），偏移不漂移。
pub fn mask_front_matter(text: &str, fm: &FrontMatter) -> String {
    let from = crate::text::utf16_to_byte(text, fm.from).unwrap_or(0);
    let to = crate::text::utf16_to_byte(text, fm.to).unwrap_or(text.len());
    let mut masked = String::with_capacity(text.len());
    for (byte, ch) in text.char_indices() {
        let inside = byte >= from && byte < to;
        if !inside || ch == '\n' || ch == '\r' {
            masked.push(ch);
        } else {
            for _ in 0..ch.len_utf16() {
                masked.push(' ');
            }
        }
    }
    masked
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::utf16_len;

    fn fm_of(md: &str) -> Option<FrontMatter> {
        parse_front_matter(md)
    }

    #[test]
    fn standard_front_matter_boundaries() {
        let md = "---\ntitle: x\n---\n# H1\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!(fm.from, 0);
        assert_eq!(fm.to, 16);
        assert_eq!(fm.value, "title: x\n");
        assert_eq!(fm.close, FrontMatterClose::Dashes);
        assert_eq!(&md[fm.from as usize..fm.to as usize], "---\ntitle: x\n---");
    }

    #[test]
    fn dots_close_and_trailing_whitespace() {
        let md = "---\ntitle: x\n...\nbody\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!(fm.close, FrontMatterClose::Dots);
        assert_eq!(fm.to, 16);

        let md = "---  \ntitle: x\n---\t \nbody\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!(fm.value, "title: x\n");
        assert_eq!(fm.close, FrontMatterClose::Dashes);
    }

    #[test]
    fn empty_front_matter_is_valid_boundary() {
        let fm = fm_of("---\n---\n").expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 7));
        assert_eq!(fm.value, "");
    }

    #[test]
    fn missing_close_is_not_front_matter() {
        assert_eq!(fm_of("---\ntitle: x\n"), None);
        assert_eq!(fm_of("---"), None);
        assert_eq!(fm_of("---\n"), None);
        assert_eq!(fm_of("---\n\n# H1\n"), None);
        assert_eq!(fm_of("Title\n---\n"), None);
    }

    #[test]
    fn only_at_offset_zero_is_front_matter() {
        assert_eq!(fm_of("\n---\ntitle: x\n---\n"), None);
        assert_eq!(fm_of("para\n\n---\ntitle: x\n---\n"), None);
    }

    #[test]
    fn bom_is_included_and_offsets_are_utf16() {
        let md = "\u{FEFF}---\ntitle: x\n---\n# H1\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 17));
        assert_eq!(fm.value, "title: x\n");
        assert_eq!(&md[3..19], "---\ntitle: x\n---");
    }

    #[test]
    fn crlf_boundaries_and_original_newlines_preserved() {
        let md = "---\r\ntitle: x\r\n---\r\n# H1\r\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 18));
        assert_eq!(fm.value, "title: x\r\n");
        assert_eq!(&md[..fm.to as usize], "---\r\ntitle: x\r\n---");
    }

    #[test]
    fn malformed_yaml_does_not_change_boundaries() {
        let md = "---\ntitle: [unclosed\n---\nbody\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 24));
        assert_eq!(fm.value, "title: [unclosed\n");
    }

    #[test]
    fn mask_preserves_utf16_length_and_newlines() {
        let md = "---\ntitle: 标题😀\n---\n# H1\ntail\n";
        let fm = fm_of(md).expect("front matter");
        let masked = mask_front_matter(md, &fm);
        assert_eq!(utf16_len(&masked), utf16_len(md));
        assert_eq!(masked.matches('\n').count(), md.matches('\n').count());
        let total = utf16_len(md);
        assert_eq!(
            crate::text::slice_utf16(&masked, fm.to, total),
            crate::text::slice_utf16(md, fm.to, total)
        );
        assert!(
            crate::text::slice_utf16(&masked, 0, fm.to)
                .expect("masked prefix")
                .chars()
                .all(|c| c == ' ' || c == '\n' || c == '\r')
        );
        assert!(masked.starts_with("   \n"));
    }

    #[test]
    fn mask_preserves_crlf() {
        let md = "---\r\ntitle: x\r\n---\r\nbody\r\n";
        let fm = fm_of(md).expect("front matter");
        let masked = mask_front_matter(md, &fm);
        assert_eq!(utf16_len(&masked), utf16_len(md));
        assert!(masked.starts_with("   \r\n"));
        let total = utf16_len(md);
        assert_eq!(
            crate::text::slice_utf16(&masked, fm.to, total),
            crate::text::slice_utf16(md, fm.to, total)
        );
    }
}
