//! 文本/转义/UTF-16 偏移工具（导出侧唯一实现，避免多份转义各自漏字符）。
//!
//! 两套转义与旧仓一一对应，**不能混用**：
//! - [`escape_html`]：旧仓 `compose-html.ts` 的 `escapeText`（`& < > "`，不转单引号）——模板属性/标题；
//! - [`escape_widget`]：旧仓 `widgets/render/escape.ts` 的 `escapeHtml`（多一个 `'` → `&#39;`）——
//!   所有 walk / 行内 / 表格 / 代码 / 图片 / 脚注文案。

/// 模板转义（旧仓 `compose-html.ts` `escapeText`）：`& < > "`。
pub fn escape_html(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            _ => out.push(ch),
        }
    }
    out
}

/// 渲染层转义（旧仓 `widgets/render/escape.ts` `escapeHtml`）：`& < > " '`。
pub fn escape_widget(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

/// 字符串的 UTF-16 code unit 数（与 JS `String.length` 同口径）。
pub fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

/// UTF-16 code unit 下标 → UTF-8 字节下标（越界夹到末尾；落在代理对中间时向下取整到字符起点）。
fn byte_at_utf16(value: &str, target: usize) -> usize {
    let mut units = 0usize;
    for (byte_index, ch) in value.char_indices() {
        if units >= target {
            return byte_index;
        }
        units += ch.len_utf16();
        if units > target {
            return byte_index;
        }
    }
    value.len()
}

/// 按 UTF-16 偏移切片（JS `String.prototype.slice(from, to)` 的 Rust 对应；不合法区间返回空串）。
///
/// 位置来自 mdast `position.*.offset`（UTF-16 code unit）；中文/emoji 下与字节偏移不同，必须走这里。
pub fn slice_utf16(value: &str, from: usize, to: usize) -> &str {
    if from >= to {
        return "";
    }
    let start = byte_at_utf16(value, from);
    let end = byte_at_utf16(value, to);
    if start >= end { "" } else { &value[start..end] }
}

/// 截断到前 `max` 个 UTF-16 code unit（旧仓 `String.prototype.slice(0, 200)` 口径）。
pub fn truncate_utf16(value: &str, max: usize) -> &str {
    if utf16_len(value) <= max {
        value
    } else {
        slice_utf16(value, 0, max)
    }
}

/// 链接/脚注 label 归一化（镜像 `fye_md_core::normalize_link_label`：折叠空白 → 小写 → 大写）。
///
/// 与 md-core 同一规则；`lib.rs` 单测钉住两者一致，避免导出侧另起一套 label 规则。
pub fn normalize_link_label(label: &str) -> String {
    let collapsed = label
        .split(['\t', '\n', '\r', ' '])
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    collapsed.to_lowercase().to_uppercase()
}

/// 标题兜底的文件名：取 `docPath` 最后一段，去掉 `.md/.markdown/.mdown/.txt` 扩展名（大小写不敏感）。
pub fn title_from_doc_path(doc_path: &str) -> String {
    let name = doc_path.rsplit(['\\', '/']).next().unwrap_or("");
    let lower = name.to_ascii_lowercase();
    let mut stripped = name;
    for ext in [".md", ".markdown", ".mdown", ".txt"] {
        if lower.ends_with(ext) {
            stripped = &name[..name.len() - ext.len()];
            break;
        }
    }
    if stripped.is_empty() {
        "未命名文档".to_string()
    } else {
        stripped.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_match_old_two_variants() {
        assert_eq!(
            escape_html("a & b < c > d \"e\" 'f'"),
            "a &amp; b &lt; c &gt; d &quot;e&quot; 'f'"
        );
        assert_eq!(
            escape_widget("a & b < c > d \"e\" 'f'"),
            "a &amp; b &lt; c &gt; d &quot;e&quot; &#39;f&#39;"
        );
    }

    #[test]
    fn utf16_slicing_handles_cjk_and_emoji() {
        let s = "中文 😀 end";
        // '中'(1) '文'(1) ' '(1) '😀'(2) ' '(1) 'e'(1) 'n'(1) 'd'(1) = 9 units
        assert_eq!(utf16_len(s), 9);
        assert_eq!(slice_utf16(s, 0, 2), "中文");
        assert_eq!(slice_utf16(s, 3, 5), "😀");
        assert_eq!(slice_utf16(s, 6, 9), "end");
        assert_eq!(slice_utf16(s, 2, 2), "");
        assert_eq!(slice_utf16(s, 8, 100), "d");
        assert_eq!(truncate_utf16("abcdef", 3), "abc");
        assert_eq!(truncate_utf16("abc", 3), "abc");
    }

    #[test]
    fn link_labels_collapse_and_upper() {
        assert_eq!(normalize_link_label("  Foo\t\nbar  "), "FOO BAR");
        assert_eq!(normalize_link_label("note"), "NOTE");
    }

    #[test]
    fn doc_path_title_fallbacks() {
        assert_eq!(title_from_doc_path("C:\\docs\\oracle.md"), "oracle");
        assert_eq!(title_from_doc_path("C:\\docs\\oracle.MARKDOWN"), "oracle");
        assert_eq!(title_from_doc_path("a/b/c.txt"), "c");
        assert_eq!(title_from_doc_path(""), "未命名文档");
        assert_eq!(title_from_doc_path("C:\\docs\\.md"), "未命名文档");
    }
}
