//! R2-1 解析器：Markdown 文本 → mdast 镜像 AST + 块模型 + frontMatter。
//!
//! 管线对齐旧仓 `packages/markdown-core/src/parse.ts`：
//! 1. 文首 front matter 由 [`crate::frontmatter`] 扫描（YAML 校验/`data` 同快照）；命中则**等长遮蔽**，
//!    未命中且文本以 BOM 开头则去掉 BOM（对齐 micromark preprocess 的 BOM 剥离）；
//! 2. `markdown` crate（wooorm/markdown-rs，与旧 TS remark/micromark 同规范）解析：
//!    GFM（表格/删除线/任务列表/自动链接/脚注）+ math（`$…$`/`$$…$$`）常开，frontmatter 关；
//! 3. 位置统一转 UTF-16 offset + 1 基行列（旧仓 `position` 口径）；
//! 4. 补齐 remark 的 null 字段（`lang`/`meta`/`title`/`start`/`checked`/`align`）；
//! 5. 复刻旧仓/remark 的 AST 语义：
//!    - remark-math 的 `data`（`hName`/`hProperties`/`hChildren`）；
//!    - 行内 HTML 平衡元素合并成一个 `html` 节点（remark/micromark 行为）；
//!    - 自研插件 `==高亮==`、`^上标^`、`~下标~` 节点 + `data.hName`；
//!    - 未闭合块级 HTML 合并（`mergeUnclosedHtml`，`<details>` 夹空行等）；
//!    - 图片宽度 `![alt](src =W)` 拼接（`spliceImageWidths`，`data.mdImageWidth`）；
//! 6. 块模型 `blocks` 由 [`crate::blocks::scan_blocks`] 从最终 AST 扫描（容器 `depth`）。
//!
//! 已知限制（R2-1）：`highlight`/上下标只在**单个 text 节点内**匹配（旧仓跨节点/嵌套
//! 语义见 `highlight.ts`/`supersub.ts`；当前夹具均命中单节点）；图片宽度解码只覆盖反斜杠
//! 转义与常见实体；YAML 为最小子集（见 `frontmatter.rs` 头注）；`gfm=false` 时关闭 GFM 构造。
//! 全量对齐以 oracle 快照（`tests/oracle/snapshots/parse` 25 例）为契约，差分测试见
//! `tests/oracle_diff.rs`。

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::ast::Document;
use crate::blocks::{BlockInfo, scan_blocks};
use crate::frontmatter::{FrontMatter, mask_front_matter, parse_front_matter};
use crate::text::{Offset, SourceIndex, utf16_len};

/// 解析选项（旧仓 `ParseDocumentOptions`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ParseOptions {
    /// 快照版本号（默认 0）；所有 offset 都属于该版本。
    pub version: u64,
    /// 是否启用 GFM（表格/删除线/任务列表/自动链接/脚注）；默认 true。
    pub gfm: bool,
}

impl ParseOptions {
    /// 默认：version 0、GFM 开。
    pub fn new() -> Self {
        Self {
            version: 0,
            gfm: true,
        }
    }
}

/// 解析结果（旧仓 `ParsedDocument` 同形；JSON 字段 `ast`/`blocks`/`version`/`text`/`frontMatter`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedDocument {
    /// mdast 只读 AST（与旧 TS `parseDocument().ast` 同形）。
    pub ast: Document,
    /// 块模型（文档顺序，`from` 升序；容器与子块是包含关系，`depth` 区分）。
    pub blocks: Vec<BlockInfo>,
    /// 快照版本号。
    pub version: u64,
    /// 原文（含 BOM/换行原样；未归一化）。
    pub text: String,
    /// 文首 front matter（没有则 `None`；JSON 为 `null`）。
    pub front_matter: Option<FrontMatter>,
}

/// 解析 Markdown 文本为文档快照（默认选项）。
///
/// 同步、纯函数、无全局状态；不做换行归一化、不剥 BOM（由 Host 负责；但解析时按
/// remark/micromark 口径处理 BOM，见模块头注）。
pub fn parse_document(markdown: &str) -> ParsedDocument {
    parse_document_with(markdown, ParseOptions::new())
}

/// 带选项解析。
pub fn parse_document_with(markdown: &str, opts: ParseOptions) -> ParsedDocument {
    let front_matter = parse_front_matter(markdown);
    let parse_source: String = if let Some(fm) = &front_matter {
        mask_front_matter(markdown, fm)
    } else if let Some(stripped) = markdown.strip_prefix('\u{FEFF}') {
        stripped.to_string()
    } else {
        markdown.to_string()
    };

    let mut root = parse_to_mdast_value(&parse_source, opts.gfm);
    // R2-6：位置转换/拼接的 offset↔byte 查询统一走一次构建的索引（原逐节点从文档头扫描是 O(n²)）。
    let source_index = SourceIndex::new(&parse_source);
    convert_positions(&mut root, &source_index);
    extend_text_positions(&mut root, &source_index);
    trim_block_end_newlines(&mut root, &source_index);
    add_missing_nulls(&mut root);
    add_math_data(&mut root);
    merge_inline_html(&mut root, &source_index);
    splice_inline_ext(&mut root, &source_index);
    let code_ranges = collect_code_ranges(&root);
    merge_unclosed_html(&mut root, &source_index, &code_ranges);
    splice_image_widths(&mut root, &source_index);

    let ast: Document = serde_json::from_value(root).unwrap_or_else(|_| Document {
        kind: "root".into(),
        children: Vec::new(),
        position: None,
    });
    let fm_range = front_matter.as_ref().map(|fm| (fm.from, fm.to));
    let blocks = scan_blocks(&ast, &parse_source, fm_range);

    ParsedDocument {
        ast,
        blocks,
        version: opts.version,
        text: markdown.to_string(),
        front_matter,
    }
}

// ---------------------------------------------------------------------------
// markdown-rs → mdast Value
// ---------------------------------------------------------------------------

fn empty_root() -> Value {
    json!({
        "type": "root",
        "children": [],
        "position": {
            "start": {"line": 1, "column": 1, "offset": 0},
            "end": {"line": 1, "column": 1, "offset": 0}
        }
    })
}

fn parse_to_mdast_value(source: &str, gfm: bool) -> Value {
    let constructs = markdown::Constructs {
        gfm_table: gfm,
        gfm_strikethrough: gfm,
        gfm_task_list_item: gfm,
        gfm_autolink_literal: gfm,
        gfm_footnote_definition: gfm,
        gfm_label_start_footnote: gfm,
        math_flow: true,
        math_text: true,
        frontmatter: false,
        ..markdown::Constructs::default()
    };
    let options = markdown::ParseOptions {
        constructs,
        // 旧仓 remark-gfm `singleTilde: false`：`~x~` 归下标、`~~x~~` 才是删除线。
        gfm_strikethrough_single_tilde: false,
        // 旧仓 remark-math 默认允许单 `$` 行内公式。
        math_text_single_dollar: true,
        ..markdown::ParseOptions::default()
    };
    match markdown::to_mdast(source, &options) {
        Ok(node) => serde_json::to_value(&node).unwrap_or_else(|_| empty_root()),
        Err(_) => empty_root(),
    }
}

// ---------------------------------------------------------------------------
// 位置：字节 offset → UTF-16 offset + 1 基行列
// ---------------------------------------------------------------------------

fn point_at(index: &SourceIndex<'_>, offset: Offset) -> Value {
    let (line, column) = index.line_col_at(offset);
    json!({"line": line, "column": column, "offset": offset})
}

fn convert_positions(value: &mut Value, index: &SourceIndex<'_>) {
    match value {
        Value::Object(map) => {
            if let Some(position) = map.get_mut("position").and_then(Value::as_object_mut) {
                for edge in ["start", "end"] {
                    if let Some(point) = position.get_mut(edge).and_then(Value::as_object_mut) {
                        let byte =
                            point.get("offset").and_then(Value::as_u64).unwrap_or(0) as usize;
                        let offset = index.byte_to_utf16(byte);
                        let (line, column) = index.line_col_at(offset);
                        point.insert("line".into(), Value::from(line));
                        point.insert("column".into(), Value::from(column));
                        point.insert("offset".into(), Value::from(offset));
                    }
                }
            }
            for child in map.values_mut() {
                convert_positions(child, index);
            }
        }
        Value::Array(items) => {
            for item in items {
                convert_positions(item, index);
            }
        }
        _ => {}
    }
}

/// markdown-rs 的 text 节点以转义开头时，`start` 落在转义反斜杠之后（如 `\\[TOC\\]` 得 1..7）；
/// remark 的 text 节点覆盖整段源码（含前导转义反斜杠，0..7）。把 text 的 start 向前扩过紧邻的
/// 反斜杠（`*em*\\[TOC]` 的 `\\` 也归 text 起点）。
fn extend_text_positions(value: &mut Value, index: &SourceIndex<'_>) {
    if let Value::Object(map) = value {
        let kind = map.get("type").and_then(Value::as_str).map(str::to_string);
        if kind.as_deref() == Some("text") {
            let offset = map
                .get("position")
                .and_then(|p| p.get("start"))
                .and_then(|s| s.get("offset"))
                .and_then(Value::as_u64)
                .unwrap_or(0) as Offset;
            if let Some(mut byte) = index.utf16_to_byte(offset) {
                let bytes = index.source().as_bytes();
                while byte > 0 && bytes[byte - 1] == b'\\' {
                    byte -= 1;
                }
                let new_offset = index.byte_to_utf16(byte);
                if new_offset != offset {
                    if let Some(position) = map.get_mut("position").and_then(Value::as_object_mut) {
                        let start = point_at(index, new_offset);
                        position.insert("start".into(), start);
                    }
                }
            }
        }
        for child in map.values_mut() {
            extend_text_positions(child, index);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            extend_text_positions(item, index);
        }
    }
}

/// markdown-rs 的 list/listItem/footnoteDefinition 的 `end` 含末行换行（甚至下一个引用块的 `>`）；
/// remark 的容器 `end` 停在最后一个子节点末尾（不含行终止符）。先递归子节点，再取末子节点 `end`。
fn trim_block_end_newlines(value: &mut Value, index: &SourceIndex<'_>) {
    if let Value::Object(map) = value {
        for child in map.values_mut() {
            trim_block_end_newlines(child, index);
        }
        let kind = map.get("type").and_then(Value::as_str).map(str::to_string);
        let last_child_end = map
            .get("children")
            .and_then(Value::as_array)
            .and_then(|children| children.last())
            .and_then(|child| child.get("position"))
            .and_then(|position| position.get("end"))
            .cloned();
        if let Some(kind) = kind {
            let is_container_end = matches!(kind.as_str(), "listItem" | "footnoteDefinition");
            if kind == "list" || is_container_end {
                let trimmed = map
                    .get("position")
                    .and_then(|p| p.get("end"))
                    .and_then(|e| e.get("offset"))
                    .and_then(Value::as_u64)
                    .unwrap_or(0) as Offset;
                let trimmed_end = index.utf16_to_byte(trimmed).and_then(|byte| {
                    let before = &index.source()[..byte];
                    if before.ends_with("\r\n") {
                        Some(trimmed.saturating_sub(2))
                    } else if before.ends_with('\n') || before.ends_with('\r') {
                        Some(trimmed.saturating_sub(1))
                    } else {
                        None
                    }
                });
                let new_end = if is_container_end {
                    last_child_end.or_else(|| {
                        trimmed_end.map(|new_offset| {
                            let (line, column) = index.line_col_at(new_offset);
                            json!({"line": line, "column": column, "offset": new_offset})
                        })
                    })
                } else {
                    trimmed_end.map(|new_offset| {
                        let (line, column) = index.line_col_at(new_offset);
                        json!({"line": line, "column": column, "offset": new_offset})
                    })
                };
                if let Some(new_end) = new_end {
                    if let Some(position) = map.get_mut("position").and_then(Value::as_object_mut) {
                        position.insert("end".into(), new_end);
                    }
                }
            }
        }
    } else if let Value::Array(items) = value {
        for item in items {
            trim_block_end_newlines(item, index);
        }
    }
}

// ---------------------------------------------------------------------------
// remark 的 null 字段补齐
// ---------------------------------------------------------------------------

fn add_missing_nulls(value: &mut Value) {
    match value {
        Value::Object(map) => {
            let kind = map.get("type").and_then(Value::as_str).map(str::to_string);
            if let Some(kind) = kind {
                let fields: &[&str] = match kind.as_str() {
                    "code" => &["lang", "meta"],
                    "math" => &["meta"],
                    "link" | "image" | "definition" => &["title"],
                    "list" => &["start"],
                    "listItem" => &["checked"],
                    "table" => &["align"],
                    _ => &[],
                };
                for field in fields {
                    map.entry((*field).to_string()).or_insert(Value::Null);
                }
            }
            for child in map.values_mut() {
                add_missing_nulls(child);
            }
        }
        Value::Array(items) => {
            for item in items {
                add_missing_nulls(item);
            }
        }
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// remark-math 的 data（hName/hProperties/hChildren）
// ---------------------------------------------------------------------------

fn add_math_data(value: &mut Value) {
    if let Value::Object(map) = value {
        let kind = map.get("type").and_then(Value::as_str).map(str::to_string);
        if let Some(kind) = kind {
            if kind == "inlineMath" || kind == "math" {
                let text = map
                    .get("value")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let data = if kind == "inlineMath" {
                    json!({
                        "hName": "code",
                        "hProperties": {"className": ["language-math", "math-inline"]},
                        "hChildren": [{"type": "text", "value": text}]
                    })
                } else {
                    json!({
                        "hName": "pre",
                        "hChildren": [{
                            "type": "element",
                            "tagName": "code",
                            "properties": {"className": ["language-math", "math-display"]},
                            "children": [{"type": "text", "value": text}]
                        }]
                    })
                };
                map.insert("data".into(), data);
            }
        }
        for child in map.values_mut() {
            add_math_data(child);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            add_math_data(item);
        }
    }
}

// ---------------------------------------------------------------------------
// HTML 标签扫描（对齐旧仓 html.ts 的 readTag/readComment/VOID_TAGS）
// ---------------------------------------------------------------------------

const VOID_TAGS: &[&str] = &[
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source",
    "track", "wbr",
];

#[derive(Debug, Clone)]
struct Tag {
    name: String,
    closing: bool,
    self_closing: bool,
    /// 标签结束后的字节位置。
    end: usize,
}

fn is_void(name: &str) -> bool {
    VOID_TAGS.contains(&name)
}

/// 读一个 HTML 标签（`<tag …>` / `</tag>` / `<tag/>`）；不是标签返回 `None`。
fn read_tag(text: &str, index: usize) -> Option<Tag> {
    let bytes = text.as_bytes();
    if bytes.get(index) != Some(&b'<') {
        return None;
    }
    let mut i = index + 1;
    let closing = bytes.get(i) == Some(&b'/');
    if closing {
        i += 1;
    }
    let first = *bytes.get(i)?;
    if !first.is_ascii_alphabetic() {
        return None;
    }
    let name_start = i;
    while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'-') {
        i += 1;
    }
    let name = text[name_start..i].to_ascii_lowercase();
    while i < bytes.len() {
        let ch = bytes[i];
        if ch == b'"' || ch == b'\'' {
            let close = text[i + 1..].find(ch as char)? + i + 1;
            i = close + 1;
            continue;
        }
        if ch == b'<' || ch == b'\n' || ch == b'\r' {
            return None;
        }
        if ch == b'>' {
            let self_closing = i > index && bytes[i - 1] == b'/';
            return Some(Tag {
                name,
                closing,
                self_closing,
                end: i + 1,
            });
        }
        i += 1;
    }
    None
}

fn read_comment(text: &str, index: usize) -> Option<usize> {
    text[index + 4..]
        .find("-->")
        .map(|close| index + 4 + close + 3)
}

/// 标签平衡扫描结果：还没闭合的容器标签（小写、按出现顺序）。
fn html_unclosed_tags(text: &str) -> Vec<String> {
    let mut stack: Vec<String> = Vec::new();
    let mut index = 0usize;
    while index < text.len() {
        let Some(lt) = text[index..].find('<').map(|pos| index + pos) else {
            break;
        };
        if text[lt..].starts_with("<!--") {
            index = read_comment(text, lt).unwrap_or(lt + 4);
            continue;
        }
        let Some(tag) = read_tag(text, lt) else {
            index = lt + 1;
            continue;
        };
        if tag.self_closing || is_void(&tag.name) {
            index = tag.end;
            continue;
        }
        if !tag.closing {
            stack.push(tag.name);
        } else if !stack.is_empty() {
            if let Some(open) = stack.iter().rposition(|name| name == &tag.name) {
                stack.truncate(open);
            }
        }
        index = tag.end;
    }
    stack
}

/// 等长遮罩：把 `seg`（文档 UTF-16 偏移 `base` 起）里落在 `ranges` 内的字符换成空格。
fn mask_code_regions(seg: &str, base: Offset, ranges: &[(Offset, Offset)]) -> String {
    let mut out = String::with_capacity(seg.len());
    let mut pos = base;
    for ch in seg.chars() {
        let width = ch.len_utf16() as Offset;
        let masked = ranges.iter().any(|&(from, to)| pos >= from && pos < to);
        if masked {
            for _ in 0..width {
                out.push(' ');
            }
        } else {
            out.push(ch);
        }
        pos += width;
    }
    out
}

fn collect_code_ranges(value: &Value) -> Vec<(Offset, Offset)> {
    let mut out = Vec::new();
    collect_code_ranges_into(value, &mut out);
    out
}

fn collect_code_ranges_into(value: &Value, out: &mut Vec<(Offset, Offset)>) {
    if let Value::Object(map) = value {
        let kind = map.get("type").and_then(Value::as_str).unwrap_or("");
        if kind == "code" || kind == "inlineCode" {
            if let (Some(from), Some(to)) = (
                map.get("position")
                    .and_then(|p| p.get("start"))
                    .and_then(|p| p.get("offset"))
                    .and_then(Value::as_u64),
                map.get("position")
                    .and_then(|p| p.get("end"))
                    .and_then(|p| p.get("offset"))
                    .and_then(Value::as_u64),
            ) {
                out.push((from as Offset, to as Offset));
            }
            return;
        }
        for child in map.values() {
            collect_code_ranges_into(child, out);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            collect_code_ranges_into(item, out);
        }
    }
}

fn pos_start(node: &Value) -> Option<Offset> {
    node.get("position")?
        .get("start")?
        .get("offset")?
        .as_u64()
        .map(|value| value as Offset)
}

fn pos_end(node: &Value) -> Option<Offset> {
    node.get("position")?
        .get("end")?
        .get("offset")?
        .as_u64()
        .map(|value| value as Offset)
}

// ---------------------------------------------------------------------------
// 行内 HTML 平衡元素合并（remark/micromark 把 `<kbd>Ctrl</kbd>` 当一个 html 节点）
// ---------------------------------------------------------------------------

fn merge_inline_html(value: &mut Value, index: &SourceIndex<'_>) {
    if let Value::Object(map) = value {
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            for child in children.iter_mut() {
                merge_inline_html(child, index);
            }
            let old = std::mem::take(children);
            let mut out: Vec<Value> = Vec::with_capacity(old.len());
            let mut i = 0usize;
            while i < old.len() {
                if old[i].get("type").and_then(Value::as_str) == Some("html") {
                    if let Some((merged, last)) = merge_inline_from(&old, i, index) {
                        out.push(merged);
                        i = last + 1;
                        continue;
                    }
                }
                out.push(old[i].clone());
                i += 1;
            }
            *children = out;
        } else if let Some(child) = map.get_mut("children") {
            merge_inline_html(child, index);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            merge_inline_html(item, index);
        }
    }
}

fn merge_inline_from(
    children: &[Value],
    position: usize,
    source: &SourceIndex<'_>,
) -> Option<(Value, usize)> {
    let first = &children[position];
    let first_value = first.get("value").and_then(Value::as_str)?;
    let tag = read_tag(first_value, 0)?;
    if tag.end != first_value.len() || tag.closing || tag.self_closing || is_void(&tag.name) {
        return None;
    }
    // 自身已含闭合标签（markdown-rs 已合并或单节点 html）→ 不动。
    if first_value
        .to_ascii_lowercase()
        .contains(&format!("</{}", tag.name))
    {
        return None;
    }
    let mut depth = 1usize;
    let mut j = position + 1;
    while j < children.len() {
        if children[j].get("type").and_then(Value::as_str) == Some("html") {
            if let Some(value) = children[j].get("value").and_then(Value::as_str) {
                if let Some(next) = read_tag(value, 0) {
                    if next.end == value.len() {
                        if next.closing && next.name == tag.name {
                            depth -= 1;
                            if depth == 0 {
                                let start = pos_start(first)?;
                                let end = pos_end(&children[j])?;
                                let raw = source.slice_utf16(start, end)?.to_string();
                                let merged = json!({
                                    "type": "html",
                                    "value": raw,
                                    "position": {
                                        "start": first["position"]["start"].clone(),
                                        "end": children[j]["position"]["end"].clone()
                                    }
                                });
                                return Some((merged, j));
                            }
                        } else if !next.closing
                            && !next.self_closing
                            && !is_void(&next.name)
                            && next.name == tag.name
                        {
                            depth += 1;
                        }
                    }
                }
            }
        }
        j += 1;
    }
    None
}

// ---------------------------------------------------------------------------
// 自研插件：`==高亮==` / `^上标^` / `~下标~`（单 text 节点内拼接）
// ---------------------------------------------------------------------------

fn next_char_len(text: &str, index: usize) -> usize {
    text[index..].chars().next().map_or(1, char::len_utf8)
}

fn splice_inline_ext(value: &mut Value, index: &SourceIndex<'_>) {
    if let Value::Object(map) = value {
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            for child in children.iter_mut() {
                splice_inline_ext(child, index);
            }
            let old = std::mem::take(children);
            let mut out: Vec<Value> = Vec::with_capacity(old.len());
            for child in old {
                if child.get("type").and_then(Value::as_str) == Some("text") {
                    if let Some(replacement) = splice_text_ext(&child, index) {
                        out.extend(replacement);
                        continue;
                    }
                }
                out.push(child);
            }
            *children = out;
        } else if let Some(child) = map.get_mut("children") {
            splice_inline_ext(child, index);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            splice_inline_ext(item, index);
        }
    }
}

fn splice_text_ext(node: &Value, index: &SourceIndex<'_>) -> Option<Vec<Value>> {
    let start = pos_start(node)?;
    let end = pos_end(node)?;
    let slice = index.slice_utf16(start, end)?;
    let bytes = slice.as_bytes();
    let mut out: Vec<Value> = Vec::new();
    let mut cursor = 0usize;
    let mut i = 0usize;
    let mut changed = false;

    let flush = |out: &mut Vec<Value>, from: usize, to: usize| {
        if to > from {
            let value = &slice[from..to];
            let from_u16 = start + utf16_len(&slice[..from]);
            let to_u16 = start + utf16_len(&slice[..to]);
            out.push(json!({
                "type": "text",
                "value": value,
                "position": {"start": point_at(index, from_u16), "end": point_at(index, to_u16)}
            }));
        }
    };

    while i < bytes.len() {
        let b = bytes[i];
        if b == b'\\' {
            i += 1;
            if i < bytes.len() {
                i += next_char_len(slice, i);
            }
            continue;
        }
        if b == b'=' && slice[i..].starts_with("==") {
            let prev_eq = i > 0 && bytes[i - 1] == b'=';
            let next_eq = bytes.get(i + 2) == Some(&b'=');
            if prev_eq || next_eq {
                i += 1;
                continue;
            }
            // 找闭合 `==`（不成 `===`）。
            let mut j = i + 2;
            let mut closing = None;
            while j < bytes.len() {
                if bytes[j] == b'=' && slice[j..].starts_with("==") {
                    let prev = j > 0 && bytes[j - 1] == b'=';
                    let next = bytes.get(j + 2) == Some(&b'=');
                    if !prev && !next {
                        closing = Some(j);
                        break;
                    }
                    j += 1;
                    continue;
                }
                j += next_char_len(slice, j);
            }
            if let Some(close) = closing {
                let inner = &slice[i + 2..close];
                let valid = !inner.is_empty()
                    && !inner.starts_with(char::is_whitespace)
                    && !inner.ends_with(char::is_whitespace);
                if valid {
                    flush(&mut out, cursor, i);
                    let inner_start = start + utf16_len(&slice[..i + 2]);
                    let inner_end = start + utf16_len(&slice[..close]);
                    let node_start = start + utf16_len(&slice[..i]);
                    let node_end = start + utf16_len(&slice[..close + 2]);
                    out.push(json!({
                        "type": "highlight",
                        "children": [{
                            "type": "text",
                            "value": inner,
                            "position": {"start": point_at(index, inner_start), "end": point_at(index, inner_end)}
                        }],
                        "data": {"hName": "mark"},
                        "position": {"start": point_at(index, node_start), "end": point_at(index, node_end)}
                    }));
                    i = close + 2;
                    cursor = i;
                    changed = true;
                    continue;
                }
            }
            i += 2;
            continue;
        }
        if b == b'^' || b == b'~' {
            let marker = b;
            let prev_same = i > 0 && bytes[i - 1] == marker;
            let next_same = bytes.get(i + 1) == Some(&marker);
            let prev_bracket = b == b'^' && i > 0 && bytes[i - 1] == b'[';
            if prev_same || next_same || prev_bracket {
                i += 1;
                continue;
            }
            let mut j = i + 1;
            while j < bytes.len() {
                let ch = slice[j..].chars().next().unwrap_or(' ');
                if ch.is_whitespace() || ch as u8 == marker {
                    break;
                }
                j += ch.len_utf8();
            }
            if j < bytes.len() && bytes[j] == marker && j > i + 1 {
                let inner = &slice[i + 1..j];
                flush(&mut out, cursor, i);
                let inner_start = start + utf16_len(&slice[..i + 1]);
                let inner_end = start + utf16_len(&slice[..j]);
                let node_start = start + utf16_len(&slice[..i]);
                let node_end = start + utf16_len(&slice[..j + 1]);
                let (kind, hname) = if marker == b'^' {
                    ("superscript", "sup")
                } else {
                    ("subscript", "sub")
                };
                out.push(json!({
                    "type": kind,
                    "children": [{
                        "type": "text",
                        "value": inner,
                        "position": {"start": point_at(index, inner_start), "end": point_at(index, inner_end)}
                    }],
                    "data": {"hName": hname},
                    "position": {"start": point_at(index, node_start), "end": point_at(index, node_end)}
                }));
                i = j + 1;
                cursor = i;
                changed = true;
                continue;
            }
            i += 1;
            continue;
        }
        i += next_char_len(slice, i);
    }
    if changed {
        flush(&mut out, cursor, bytes.len());
        Some(out)
    } else {
        None
    }
}

// ---------------------------------------------------------------------------
// 未闭合块级 HTML 合并（旧仓 parse.ts::mergeUnclosedHtml）
// ---------------------------------------------------------------------------

fn merge_unclosed_html(
    value: &mut Value,
    index: &SourceIndex<'_>,
    code_ranges: &[(Offset, Offset)],
) {
    if let Value::Object(map) = value {
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            let old = std::mem::take(children);
            let mut out: Vec<Value> = Vec::with_capacity(old.len());
            let mut i = 0usize;
            while i < old.len() {
                if old[i].get("type").and_then(Value::as_str) == Some("html") {
                    if let Some((merged, last)) = merge_unclosed_from(&old, i, index, code_ranges) {
                        out.push(merged);
                        i = last + 1;
                        continue;
                    }
                    out.push(old[i].clone());
                    i += 1;
                    continue;
                }
                let mut node = old[i].clone();
                merge_unclosed_html(&mut node, index, code_ranges);
                out.push(node);
                i += 1;
            }
            *children = out;
        } else if let Some(child) = map.get_mut("children") {
            merge_unclosed_html(child, index, code_ranges);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            merge_unclosed_html(item, index, code_ranges);
        }
    }
}

fn unclosed_of(
    index: &SourceIndex<'_>,
    start: Offset,
    to: Offset,
    code_ranges: &[(Offset, Offset)],
) -> Vec<String> {
    let Some(seg) = index.slice_utf16(start, to) else {
        return Vec::new();
    };
    let masked = mask_code_regions(seg, start, code_ranges);
    html_unclosed_tags(&masked)
}

fn merge_unclosed_from(
    children: &[Value],
    position: usize,
    source: &SourceIndex<'_>,
    code_ranges: &[(Offset, Offset)],
) -> Option<(Value, usize)> {
    let first = &children[position];
    let start = pos_start(first)?;
    let end = pos_end(first)?;
    let mut unclosed = unclosed_of(source, start, end, code_ranges);
    if unclosed.is_empty() {
        return None;
    }
    let total = source.total_utf16();
    let rest = source.slice_utf16(end, total)?.to_lowercase();
    if !unclosed
        .iter()
        .any(|name| rest.contains(&format!("</{name}")))
    {
        return None;
    }
    let mut last = end;
    let mut last_index = position;
    while !unclosed.is_empty() && last_index + 1 < children.len() {
        last_index += 1;
        last = pos_end(&children[last_index])?;
        unclosed = unclosed_of(source, start, last, code_ranges);
    }
    if !unclosed.is_empty() {
        return None;
    }
    let raw = source.slice_utf16(start, last)?.to_string();
    let merged = json!({
        "type": "html",
        "value": raw,
        "position": {
            "start": first["position"]["start"].clone(),
            "end": children[last_index]["position"]["end"].clone()
        }
    });
    Some((merged, last_index))
}

// ---------------------------------------------------------------------------
// 图片宽度拼接（旧仓 image-width.ts::spliceImageWidths）
// ---------------------------------------------------------------------------

struct WidthMatch {
    start: usize,
    end: usize,
    url: String,
    alt: String,
    width: f64,
    attr_from: usize,
    attr_to: usize,
}

fn is_ascii_punct(ch: char) -> bool {
    ch.is_ascii_punctuation()
}

/// 行内解码：去反斜杠转义（仅 ASCII 标点）+ 常见字符引用（最小集）。
fn decode_inline(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut i = 0usize;
    while i < raw.len() {
        let ch = raw[i..].chars().next().unwrap_or(' ');
        if ch == '\\' {
            let next = raw[i + 1..].chars().next();
            if let Some(next) = next {
                if is_ascii_punct(next) {
                    out.push(next);
                    i += 1 + next.len_utf8();
                    continue;
                }
            }
        }
        if ch == '&' {
            if let Some(end) = raw[i..].find(';') {
                let entity = &raw[i..=i + end];
                if let Some(decoded) = decode_entity(entity) {
                    out.push_str(&decoded);
                    i += end + 1;
                    continue;
                }
            }
        }
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn decode_entity(entity: &str) -> Option<String> {
    let body = entity.strip_prefix('&')?.strip_suffix(';')?;
    if let Some(hex) = body.strip_prefix("#x").or_else(|| body.strip_prefix("#X")) {
        let code = u32::from_str_radix(hex, 16).ok()?;
        return char::from_u32(code).map(|ch| ch.to_string());
    }
    if let Some(dec) = body.strip_prefix('#') {
        let code: u32 = dec.parse().ok()?;
        return char::from_u32(code).map(|ch| ch.to_string());
    }
    match body {
        "amp" => Some("&".into()),
        "lt" => Some("<".into()),
        "gt" => Some(">".into()),
        "quot" => Some("\"".into()),
        "apos" => Some("'".into()),
        "nbsp" => Some("\u{a0}".into()),
        _ => None,
    }
}

fn match_image_width(s: &str, bang: usize) -> Option<WidthMatch> {
    let bytes = s.as_bytes();
    let mut i = bang + 2;
    let mut depth = 1usize;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'\\' {
            i += 1;
            if i < bytes.len() {
                i += next_char_len(s, i);
            }
            continue;
        }
        if b == b'[' {
            depth += 1;
        } else if b == b']' {
            depth -= 1;
            if depth == 0 {
                break;
            }
        }
        i += next_char_len(s, i);
    }
    if depth != 0 || i >= bytes.len() {
        return None;
    }
    let label_end = i;
    if bytes.get(label_end + 1) != Some(&b'(') {
        return None;
    }
    let dest_start = label_end + 2;
    let mut k = dest_start;
    let url_raw: &str;
    if bytes.get(k) == Some(&b'<') {
        let content_start = k + 1;
        k = content_start;
        while k < bytes.len() && bytes[k] != b'>' {
            if bytes[k] == b'\\' {
                k += 1;
                if k < bytes.len() {
                    k += next_char_len(s, k);
                }
                continue;
            }
            if bytes[k] == b'\n' {
                return None;
            }
            k += next_char_len(s, k);
        }
        if bytes.get(k) != Some(&b'>') {
            return None;
        }
        url_raw = &s[content_start..k];
        k += 1;
    } else {
        let content_start = k;
        let mut paren_depth = 0usize;
        while k < bytes.len() {
            let b = bytes[k];
            if b == b'\\' {
                k += 1;
                if k < bytes.len() {
                    k += next_char_len(s, k);
                }
                continue;
            }
            if b == b'(' {
                paren_depth += 1;
            } else if b == b')' {
                if paren_depth == 0 {
                    break;
                }
                paren_depth -= 1;
            } else if b == b' ' || b == b'\t' || b == b'\n' {
                break;
            }
            k += next_char_len(s, k);
        }
        if paren_depth != 0 || k >= bytes.len() {
            return None;
        }
        url_raw = &s[content_start..k];
    }
    while k < bytes.len() && (bytes[k] == b' ' || bytes[k] == b'\t') {
        k += 1;
    }
    if bytes.get(k) != Some(&b'=') {
        return None;
    }
    let attr_from = k;
    k += 1;
    let digits_start = k;
    while k < bytes.len() && bytes[k].is_ascii_digit() {
        k += 1;
    }
    if k == digits_start {
        return None;
    }
    if bytes.get(k) == Some(&b'.') {
        k += 1;
        let frac_start = k;
        while k < bytes.len() && bytes[k].is_ascii_digit() {
            k += 1;
        }
        if k == frac_start {
            return None;
        }
    }
    let attr_to = k;
    while k < bytes.len() && (bytes[k] == b' ' || bytes[k] == b'\t') {
        k += 1;
    }
    if bytes.get(k) != Some(&b')') {
        return None;
    }
    let width: f64 = s[attr_from + 1..attr_to].parse().ok()?;
    Some(WidthMatch {
        start: bang,
        end: k + 1,
        url: decode_inline(url_raw),
        alt: decode_inline(&s[bang + 2..label_end]),
        width,
        attr_from,
        attr_to,
    })
}

fn splice_image_widths(value: &mut Value, index: &SourceIndex<'_>) {
    if let Value::Object(map) = value {
        if let Some(children) = map.get_mut("children").and_then(Value::as_array_mut) {
            for child in children.iter_mut() {
                splice_image_widths(child, index);
            }
            let old = std::mem::take(children);
            let mut out: Vec<Value> = Vec::with_capacity(old.len());
            for child in old {
                if child.get("type").and_then(Value::as_str) == Some("text") {
                    if let Some(replacement) = splice_text_image_width(&child, index) {
                        out.extend(replacement);
                        continue;
                    }
                }
                out.push(child);
            }
            *children = out;
        } else if let Some(child) = map.get_mut("children") {
            splice_image_widths(child, index);
        }
    } else if let Value::Array(items) = value {
        for item in items {
            splice_image_widths(item, index);
        }
    }
}

fn splice_text_image_width(node: &Value, index: &SourceIndex<'_>) -> Option<Vec<Value>> {
    let base = pos_start(node)?;
    let stop = pos_end(node)?;
    let s = index.slice_utf16(base, stop)?;
    let bytes = s.as_bytes();
    let mut matches: Vec<WidthMatch> = Vec::new();
    let mut i = 0usize;
    while i < bytes.len() {
        let b = bytes[i];
        if b == b'\\' {
            i += 1;
            if i < bytes.len() {
                i += next_char_len(s, i);
            }
            continue;
        }
        if b == b'!' && bytes.get(i + 1) == Some(&b'[') {
            if let Some(matched) = match_image_width(s, i) {
                let end = matched.end;
                matches.push(matched);
                i = end;
                continue;
            }
        }
        i += next_char_len(s, i);
    }
    if matches.is_empty() {
        return None;
    }
    let mut out: Vec<Value> = Vec::new();
    let mut cursor = 0usize;
    for matched in matches {
        if matched.start > cursor {
            let value = &s[cursor..matched.start];
            let from_u16 = base + utf16_len(&s[..cursor]);
            let to_u16 = base + utf16_len(&s[..matched.start]);
            out.push(json!({
                "type": "text",
                "value": value,
                "position": {"start": point_at(index, from_u16), "end": point_at(index, to_u16)}
            }));
        }
        let from_u16 = base + utf16_len(&s[..matched.start]);
        let to_u16 = base + utf16_len(&s[..matched.end]);
        let attr_from = base + utf16_len(&s[..matched.attr_from]);
        let attr_to = base + utf16_len(&s[..matched.attr_to]);
        let width = if matched.width.fract() == 0.0 && matched.width >= 0.0 {
            Value::from(matched.width as u64)
        } else {
            json!(matched.width)
        };
        out.push(json!({
            "type": "image",
            "url": matched.url,
            "alt": matched.alt,
            "title": null,
            "data": {"mdImageWidth": {"width": width, "attrFrom": attr_from, "attrTo": attr_to}},
            "position": {"start": point_at(index, from_u16), "end": point_at(index, to_u16)}
        }));
        cursor = matched.end;
    }
    if cursor < bytes.len() {
        let value = &s[cursor..];
        let from_u16 = base + utf16_len(&s[..cursor]);
        let to_u16 = base + utf16_len(s);
        out.push(json!({
            "type": "text",
            "value": value,
            "position": {"start": point_at(index, from_u16), "end": point_at(index, to_u16)}
        }));
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ast::Node;
    use crate::text::slice_utf16;

    #[test]
    fn empty_document_has_empty_ast_and_blocks() {
        let doc = parse_document("");
        assert!(doc.ast.children.is_empty());
        assert!(doc.blocks.is_empty());
        assert_eq!(doc.version, 0);
        assert!(doc.front_matter.is_none());
        assert_eq!(doc.ast.position.map(|p| p.end.offset), Some(0));
    }

    #[test]
    fn basic_heading_and_inline_shape() {
        let doc = parse_document("# 标题\n\n段落 **加粗** `代码` [链接](https://a.b)。\n");
        let kinds: Vec<&str> = doc.ast.children.iter().map(Node::kind).collect();
        assert_eq!(kinds, vec!["heading", "paragraph"]);
        let heading = &doc.ast.children[0];
        assert_eq!(heading.get_u32("depth"), Some(1));
        let text = &heading.children()[0];
        assert_eq!(text.value(), Some("标题"));
        assert_eq!(
            text.position().map(|p| (p.start.offset, p.end.offset)),
            Some((2, 4))
        );
        let paragraph = &doc.ast.children[1];
        let inline: Vec<&str> = paragraph.children().iter().map(Node::kind).collect();
        assert_eq!(
            inline,
            vec![
                "text",
                "strong",
                "text",
                "inlineCode",
                "text",
                "link",
                "text"
            ]
        );
        let block_kinds: Vec<String> = doc
            .blocks
            .iter()
            .map(|b| {
                serde_json::to_value(b.kind)
                    .unwrap()
                    .as_str()
                    .unwrap()
                    .to_string()
            })
            .collect();
        assert_eq!(block_kinds, vec!["heading", "paragraph"]);
    }

    #[test]
    fn crlf_offsets_are_utf16_and_blocks_cover_text() {
        let md = "# H1\r\n\r\npara\r\nline2\r\n";
        let doc = parse_document(md);
        let heading = &doc.ast.children[0];
        let position = heading.position().expect("position");
        assert_eq!((position.start.offset, position.end.offset), (0, 4));
        let paragraph = &doc.ast.children[1];
        let position = paragraph.position().expect("position");
        assert_eq!((position.start.offset, position.end.offset), (8, 19));
        assert_eq!(slice_utf16(md, 8, 19), Some("para\r\nline2"));
        assert!(
            doc.blocks
                .iter()
                .any(|b| b.kind == crate::blocks::BlockKind::Paragraph)
        );
    }

    #[test]
    fn frontmatter_is_masked_out_of_ast_and_reported() {
        let md = "---\ntitle: x\n---\n\n# H1\n\npara\n";
        let doc = parse_document(md);
        let kinds: Vec<&str> = doc.ast.children.iter().map(Node::kind).collect();
        assert_eq!(kinds, vec!["heading", "paragraph"]);
        let fm = doc.front_matter.as_ref().expect("front matter");
        assert!(fm.valid);
        assert_eq!(fm.data, Some(serde_json::json!({ "title": "x" })));
        assert_eq!(doc.blocks[0].kind, crate::blocks::BlockKind::Frontmatter);
    }

    #[test]
    fn bom_is_stripped_before_parse() {
        let md = "\u{FEFF}# H1\n\npara\n";
        let doc = parse_document(md);
        let heading = &doc.ast.children[0];
        assert_eq!(
            heading.position().map(|p| (p.start.offset, p.end.offset)),
            Some((0, 4))
        );
        assert_eq!(doc.text, md);
    }

    #[test]
    fn inline_html_element_is_merged_into_one_html_node() {
        let doc = parse_document("a <kbd>Ctrl</kbd> b\n");
        let paragraph = &doc.ast.children[0];
        let kinds: Vec<&str> = paragraph.children().iter().map(Node::kind).collect();
        assert_eq!(kinds, vec!["text", "html", "text"]);
        assert_eq!(paragraph.children()[1].value(), Some("<kbd>Ctrl</kbd>"));
    }

    #[test]
    fn highlight_sup_sub_are_spliced_with_data_hname() {
        let doc = parse_document("==高亮==、H~2~O、x^2^\n");
        let paragraph = &doc.ast.children[0];
        let kinds: Vec<&str> = paragraph.children().iter().map(Node::kind).collect();
        assert_eq!(
            kinds,
            vec!["highlight", "text", "subscript", "text", "superscript"]
        );
        assert_eq!(paragraph.children()[0].data().unwrap()["hName"], "mark");
        assert_eq!(paragraph.children()[2].data().unwrap()["hName"], "sub");
        assert_eq!(paragraph.children()[4].data().unwrap()["hName"], "sup");
    }

    #[test]
    fn image_width_is_spliced_with_attr_offsets() {
        let md = "![图](a.png =320)\n";
        let doc = parse_document(md);
        let paragraph = &doc.ast.children[0];
        let image = paragraph
            .children()
            .iter()
            .find(|node| node.kind() == "image")
            .expect("image");
        assert_eq!(image.get_str("url"), Some("a.png"));
        assert_eq!(image.get_str("alt"), Some("图"));
        let width = &image.data().unwrap()["mdImageWidth"];
        assert_eq!(width["width"], 320);
        assert_eq!(
            (width["attrFrom"].as_u64(), width["attrTo"].as_u64()),
            (Some(11), Some(15))
        );
    }

    #[test]
    fn unclosed_details_block_is_merged() {
        let md = "<details>\n<summary>x</summary>\n\nbody\n</details>\n";
        let doc = parse_document(md);
        assert_eq!(doc.ast.children.len(), 1);
        let html = &doc.ast.children[0];
        assert_eq!(html.kind(), "html");
        assert_eq!(html.value(), Some(md.trim_end()));
    }

    #[test]
    fn math_nodes_get_remark_math_data() {
        let doc = parse_document("$x^2$\n");
        let paragraph = &doc.ast.children[0];
        let math = &paragraph.children()[0];
        assert_eq!(math.kind(), "inlineMath");
        assert_eq!(math.data().unwrap()["hName"], "code");
        assert_eq!(
            math.data().unwrap()["hProperties"]["className"][1],
            "math-inline"
        );
    }
    #[test]
    fn gfm_table_ast_and_block_attrs() {
        let md = "| 列 A | 列 B |\n| :--- | ---: |\n| 1 | 2 |\n";
        let doc = parse_document(md);
        let table = &doc.ast.children[0];
        assert_eq!(table.kind(), "table");
        assert_eq!(
            table.get("align").unwrap(),
            &serde_json::json!(["left", "right"])
        );
        assert_eq!(table.children().len(), 2);
        assert_eq!(table.children()[0].kind(), "tableRow");
        assert_eq!(table.children()[0].children()[0].kind(), "tableCell");
        let block = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::Table)
            .expect("table block");
        assert_eq!(block.attrs.columns, Some(2));
        assert_eq!(block.attrs.align.as_ref().map(Vec::len), Some(2));
    }

    #[test]
    fn container_blocks_carry_depth_and_container_attrs() {
        let md = "> 引用\n>\n> - [x] 任务\n> - 普通\n\n1. 一\n2. 二\n";
        let doc = parse_document(md);
        let kinds: Vec<(String, u32)> = doc
            .blocks
            .iter()
            .map(|b| {
                (
                    serde_json::to_value(b.kind)
                        .unwrap()
                        .as_str()
                        .unwrap()
                        .to_string(),
                    b.depth,
                )
            })
            .collect();
        assert_eq!(
            kinds,
            vec![
                ("blockquote".to_string(), 0),
                ("paragraph".to_string(), 1),
                ("list".to_string(), 1),
                ("listItem".to_string(), 2),
                ("paragraph".to_string(), 3),
                ("listItem".to_string(), 2),
                ("paragraph".to_string(), 3),
                ("list".to_string(), 0),
                ("listItem".to_string(), 1),
                ("paragraph".to_string(), 2),
                ("listItem".to_string(), 1),
                ("paragraph".to_string(), 2),
            ]
        );
        let task = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::ListItem && b.attrs.task == Some(true))
            .expect("task list item");
        assert_eq!(task.attrs.checked, Some(true));
        let plain = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::ListItem && b.attrs.task == Some(false))
            .expect("plain list item");
        assert_eq!(plain.attrs.checked, None);
    }

    #[test]
    fn footnote_reference_and_definition_nodes() {
        let md = "正文 [^a]。\n\n[^a]: 脚注内容。\n";
        let doc = parse_document(md);
        let paragraph = &doc.ast.children[0];
        assert_eq!(paragraph.children()[1].kind(), "footnoteReference");
        assert_eq!(paragraph.children()[1].get_str("identifier"), Some("a"));
        let definition = &doc.ast.children[1];
        assert_eq!(definition.kind(), "footnoteDefinition");
        assert_eq!(definition.get_str("label"), Some("a"));
        assert_eq!(definition.children()[0].kind(), "paragraph");
    }

    #[test]
    fn link_reference_and_definition_nodes() {
        let md = "[文字][ref]\n\n[ref]: https://example.com \"T\"\n";
        let doc = parse_document(md);
        let paragraph = &doc.ast.children[0];
        let link = &paragraph.children()[0];
        assert_eq!(link.kind(), "linkReference");
        assert_eq!(link.get_str("referenceType"), Some("full"));
        assert_eq!(link.get_str("identifier"), Some("ref"));
        let definition = &doc.ast.children[1];
        assert_eq!(definition.kind(), "definition");
        assert_eq!(definition.get_str("url"), Some("https://example.com"));
        assert_eq!(definition.get_str("title"), Some("T"));
    }

    #[test]
    fn fenced_and_indented_code_blocks() {
        let md = "```ts\nlet x = 1;\n```\n\n    indented\n";
        let doc = parse_document(md);
        let code = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::Code)
            .expect("code block");
        assert_eq!(code.attrs.lang.as_deref(), Some("ts"));
        assert_eq!(code.attrs.fenced, Some(true));
        let code = doc
            .blocks
            .iter()
            .filter(|b| b.kind == crate::blocks::BlockKind::Code)
            .nth(1)
            .expect("indented");
        assert_eq!(code.attrs.lang.as_deref(), Some(""));
        assert_eq!(code.attrs.fenced, Some(false));
    }

    #[test]
    fn html_block_balanced_divs_are_not_merged() {
        let md = "<div class=\"first\">一</div>\n\n<div class=\"second\">二</div>\n";
        let doc = parse_document(md);
        assert_eq!(doc.ast.children.len(), 2);
        assert_eq!(doc.ast.children[0].kind(), "html");
        assert_eq!(
            doc.ast.children[0].value(),
            Some("<div class=\"first\">一</div>")
        );
        assert_eq!(
            doc.ast.children[1].value(),
            Some("<div class=\"second\">二</div>")
        );
    }

    #[test]
    fn inline_html_comment_stays_html_node() {
        let doc = parse_document("前 <!-- 注释 --> 后\n");
        let paragraph = &doc.ast.children[0];
        let kinds: Vec<&str> = paragraph.children().iter().map(Node::kind).collect();
        assert_eq!(kinds, vec!["text", "html", "text"]);
        assert_eq!(paragraph.children()[1].value(), Some("<!-- 注释 -->"));
    }

    #[test]
    fn highlight_does_not_trigger_on_triple_equals() {
        let doc = parse_document("a ===b=== c\n");
        let paragraph = &doc.ast.children[0];
        assert!(
            paragraph
                .children()
                .iter()
                .all(|node| node.kind() != "highlight")
        );
    }

    #[test]
    fn double_tilde_is_delete_not_subscript() {
        let doc = parse_document("~~删除线~~ 与 ~下标~\n");
        let paragraph = &doc.ast.children[0];
        let kinds: Vec<&str> = paragraph.children().iter().map(Node::kind).collect();
        assert_eq!(kinds, vec!["delete", "text", "subscript"]);
    }

    #[test]
    fn math_block_and_inline_math_nodes() {
        let md = "$$\na^2 + b^2 = c^2\n$$\n\n行内 $x^2$。\n";
        let doc = parse_document(md);
        let math = &doc.ast.children[0];
        assert_eq!(math.kind(), "math");
        assert_eq!(math.data().unwrap()["hName"], "pre");
        assert_eq!(math.get("meta"), Some(&Value::Null));
        let paragraph = &doc.ast.children[1];
        assert_eq!(paragraph.children()[1].kind(), "inlineMath");
        let block = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::MathBlock)
            .expect("math block");
        assert_eq!(block.attrs, crate::blocks::BlockAttrs::default());
    }

    #[test]
    fn frontmatter_bad_yaml_is_valid_false_with_error() {
        let md = "---\ntitle: [unclosed\n---\nbody\n";
        let doc = parse_document(md);
        let fm = doc.front_matter.as_ref().expect("front matter");
        assert!(!fm.valid);
        assert_eq!(fm.data, None);
        let error = fm.error.as_deref().expect("error");
        assert!(error.contains("第 2 行"), "error={error}");
        assert!(
            error.contains("Flow sequence in block collection"),
            "error={error}"
        );
    }

    #[test]
    fn bom_and_crlf_blocks_use_utf16_offsets() {
        let md = "\u{FEFF}# H1\r\n\r\npara\r\n";
        let doc = parse_document(md);
        assert_eq!(doc.ast.children.len(), 2);
        let heading = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::Heading)
            .expect("heading");
        assert_eq!((heading.from, heading.to), (0, 4));
        let paragraph = doc
            .blocks
            .iter()
            .find(|b| b.kind == crate::blocks::BlockKind::Paragraph)
            .expect("paragraph");
        assert_eq!((paragraph.from, paragraph.to), (8, 12));
    }

    #[test]
    fn setext_vs_thematic_break_blocks() {
        let md = "Title\n---\n\n---\n";
        let doc = parse_document(md);
        let kinds: Vec<String> = doc
            .blocks
            .iter()
            .map(|b| {
                serde_json::to_value(b.kind)
                    .unwrap()
                    .as_str()
                    .unwrap()
                    .to_string()
            })
            .collect();
        assert_eq!(kinds, vec!["heading", "thematicBreak"]);
        assert_eq!(doc.blocks[0].attrs.level, Some(2));
    }
}
