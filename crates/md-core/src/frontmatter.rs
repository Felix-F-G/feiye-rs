//! front matter 块界 + YAML 校验：旧仓 `packages/markdown-core/src/frontmatter.ts` 的对应。
//!
//! 口径（沿用旧仓 M0-19，只按位置判、不按内容猜）：
//! 1. 文件第 0 偏移（允许 UTF-8 BOM）且开行是单独的 `---`，后面能找到闭合行 → front matter；
//! 2. 找不到闭合行 → 不是 front matter（回退 hr / setext）；
//! 3. 不在文件第 0 偏移 → 一律不是 front matter。
//!
//! `valid`/`error`/`data` 对齐旧仓 `yaml@2.9.1` 的校验口径（R2-1 oracle `parse` 快照）：
//! - 合法 YAML：`valid=true`，顶层是映射时给 `data`（`title`/`author`/`tags`/`draft` 等）；
//! - 空 front matter：`valid=true`，无 `data`；
//! - 非法 YAML：`valid=false` + `error`（旧仓 `front matter YAML 非法（第 N 行：…）`）。
//!
//! **R2-1 已知限制**：YAML 解析是**最小子集**（顶层映射、标量、引号串、流式/块式序列、布尔/数字），
//! 错误文案只对「未闭合流式序列」复刻旧 `yaml` 库格式（`synthetic-frontmatter-bad-yaml` 快照）；其它
//! 非法 YAML 给通用 `error`（不含库私有文案）。R2-2 需换正式 YAML 依赖或补全语义（待验证）。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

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

/// front matter 块界 + YAML 校验结果（旧仓 `FrontMatter`）。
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
    /// YAML 是否可解析；空 front matter 也算合法。
    pub valid: bool,
    /// 非法时的单行原因（含 1 基文件行号）；合法时不出现。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// YAML 顶层映射的解析结果；只在合法且顶层是映射时出现。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub data: Option<Value>,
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

/// 扫描文首 front matter 的块界并校验 YAML；不命中返回 `None`。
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
            let yaml = validate_yaml(&value);
            return Some(FrontMatter {
                from: 0,
                to: close.content_end_u16(),
                value,
                close: kind,
                valid: yaml.valid,
                error: yaml.error,
                data: yaml.data,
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

struct YamlCheck {
    valid: bool,
    error: Option<String>,
    data: Option<Value>,
}

/// 最小 YAML 校验：顶层映射 + 标量/引号串/流式序列/块式序列/布尔/数字。
fn validate_yaml(value: &str) -> YamlCheck {
    if value.trim().is_empty() {
        return YamlCheck {
            valid: true,
            error: None,
            data: None,
        };
    }
    let ls = lines(value);
    let mut map = Map::new();
    let mut index = 0usize;
    while index < ls.len() {
        let line = &ls[index];
        let trimmed = line.content.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            index += 1;
            continue;
        }
        let indent = line.content.len() - line.content.trim_start().len();
        if indent > 0 {
            return yaml_invalid(value, "Block mapping entries must be indented", index + 1);
        }
        let Some(colon) = line.content.find(':') else {
            return yaml_invalid(value, "Expected a mapping key", index + 1);
        };
        let key = line.content[..colon].trim().to_string();
        let rest = line.content[colon + 1..].trim();
        if key.is_empty() {
            return yaml_invalid(value, "Expected a mapping key", index + 1);
        }
        if rest.is_empty() {
            // 块式序列：后续缩进的 `- item` 行。
            let mut items = Vec::new();
            let mut next = index + 1;
            while next < ls.len() {
                let content = ls[next].content;
                let item_trim = content.trim();
                let item_indent = content.len() - content.trim_start().len();
                if item_trim.is_empty() {
                    break;
                }
                if item_indent == 0 || !item_trim.starts_with("- ") {
                    break;
                }
                items.push(parse_scalar(item_trim[2..].trim()));
                next += 1;
            }
            if items.is_empty() {
                map.insert(key, Value::Null);
            } else {
                map.insert(key, Value::Array(items));
            }
            index = next;
            continue;
        }
        if rest.starts_with('[') {
            if !rest.ends_with(']') {
                // 对齐旧 `yaml` 库对未闭合流式序列的报错（仅此一类复刻文案）。
                return unclosed_flow_sequence(value, index);
            }
            let inner = &rest[1..rest.len() - 1];
            let items: Vec<Value> = inner
                .split(',')
                .map(str::trim)
                .filter(|part| !part.is_empty())
                .map(parse_scalar)
                .collect();
            map.insert(key, Value::Array(items));
            index += 1;
            continue;
        }
        map.insert(key, parse_scalar(rest));
        index += 1;
    }
    if map.is_empty() {
        // 顶层不是映射（标量/数组）时不给 data。
        YamlCheck {
            valid: true,
            error: None,
            data: None,
        }
    } else {
        YamlCheck {
            valid: true,
            error: None,
            data: Some(Value::Object(map)),
        }
    }
}

fn yaml_invalid(_value: &str, message: &str, line: usize) -> YamlCheck {
    YamlCheck {
        valid: false,
        error: Some(format!("front matter YAML 非法（第 {line} 行：{message}）")),
        data: None,
    }
}

/// 未闭合流式序列：复刻旧 `yaml@2.9.1` 的错误文案（`synthetic-frontmatter-bad-yaml` 快照）。
fn unclosed_flow_sequence(value: &str, flow_line_index: usize) -> YamlCheck {
    // 旧 `yaml` 库把未闭合流式集合报在「打断它的下一个顶层键」行（列 1）；没有后续顶层键时
    // 报在下一个（空的）行上。错误帧列出从首行到该行的内容 + 一个 `^` 行。
    let ls = lines(value);
    let interruption = ls
        .iter()
        .enumerate()
        .skip(flow_line_index + 1)
        .find(|(_, line)| {
            let trimmed = line.content.trim();
            !trimmed.is_empty() && !line.content.starts_with([' ', '\t'])
        })
        .map(|(index, _)| index + 1);
    let reported = interruption.unwrap_or(ls.len() + 1);
    let last_content = ls
        .iter()
        .rposition(|line| !line.content.trim().is_empty())
        .map_or(0, |i| i + 1);
    let file_line = reported.min(last_content) + 1;
    let frame_end = reported.min(ls.len());
    let mut frame: String = ls[..frame_end]
        .iter()
        .map(|line| line.content)
        .collect::<Vec<_>>()
        .join("\n");
    if reported > ls.len() {
        // 报在「下一个（空的）行」时，错误帧含该空行（`title: [unclosed\n\n^`）。
        frame.push('\n');
    }
    let message = format!(
        "Flow sequence in block collection must be sufficiently indented and end with a ] at line {reported}, column 1:\n\n{frame}\n^\n"
    );
    YamlCheck {
        valid: false,
        error: Some(format!(
            "front matter YAML 非法（第 {file_line} 行：{message}）"
        )),
        data: None,
    }
}

fn parse_scalar(raw: &str) -> Value {
    let trimmed = raw.trim();
    if trimmed.len() >= 2 {
        let bytes = trimmed.as_bytes();
        if (bytes[0] == b'"' && bytes[trimmed.len() - 1] == b'"')
            || (bytes[0] == b'\'' && bytes[trimmed.len() - 1] == b'\'')
        {
            return Value::String(trimmed[1..trimmed.len() - 1].to_string());
        }
    }
    match trimmed {
        "true" | "True" | "TRUE" => return Value::Bool(true),
        "false" | "False" | "FALSE" => return Value::Bool(false),
        "null" | "Null" | "NULL" | "~" => return Value::Null,
        _ => {}
    }
    if let Ok(int) = trimmed.parse::<i64>() {
        return Value::from(int);
    }
    if let Ok(float) = trimmed.parse::<f64>() {
        if let Some(number) = serde_json::Number::from_f64(float) {
            return Value::Number(number);
        }
    }
    Value::String(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::utf16_len;

    fn fm_of(md: &str) -> Option<FrontMatter> {
        parse_front_matter(md)
    }

    #[test]
    fn standard_front_matter_boundaries_and_yaml_data() {
        let md = "---\ntitle: x\n---\n# H1\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!(fm.from, 0);
        assert_eq!(fm.to, 16);
        assert_eq!(fm.value, "title: x\n");
        assert_eq!(fm.close, FrontMatterClose::Dashes);
        assert!(fm.valid);
        assert_eq!(fm.data, Some(serde_json::json!({ "title": "x" })));
        assert_eq!(&md[fm.from as usize..fm.to as usize], "---\ntitle: x\n---");
    }

    #[test]
    fn block_sequence_and_flow_sequence_and_booleans() {
        let md = "---\ntitle: 全语法样本\nauthor: md-studio QA\ntags:\n  - parity\n  - typora\ndraft: true\n---\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!(
            fm.data,
            Some(serde_json::json!({
                "title": "全语法样本",
                "author": "md-studio QA",
                "tags": ["parity", "typora"],
                "draft": true
            }))
        );
        let fm = fm_of("---\ntags: [a, b]\n---\n").expect("front matter");
        assert_eq!(fm.data, Some(serde_json::json!({ "tags": ["a", "b"] })));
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
    fn empty_front_matter_is_valid_without_data() {
        let fm = fm_of("---\n---\n").expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 7));
        assert_eq!(fm.value, "");
        assert!(fm.valid);
        assert_eq!(fm.data, None);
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
        assert_eq!(fm.data, Some(serde_json::json!({ "title": "x" })));
        assert_eq!(&md[..fm.to as usize], "---\r\ntitle: x\r\n---");
    }

    #[test]
    fn malformed_yaml_keeps_boundaries_and_reports_error() {
        let md = "---\ntitle: [unclosed\n---\nbody\n";
        let fm = fm_of(md).expect("front matter");
        assert_eq!((fm.from, fm.to), (0, 24));
        assert_eq!(fm.value, "title: [unclosed\n");
        assert!(!fm.valid);
        let error = fm.error.as_deref().expect("error");
        assert!(
            error.starts_with("front matter YAML 非法（第 2 行："),
            "error={error}"
        );
        assert!(
            error.contains("Flow sequence in block collection"),
            "error={error}"
        );
        assert_eq!(fm.data, None);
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
