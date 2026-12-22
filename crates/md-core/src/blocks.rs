//! 块模型：旧仓 `packages/markdown-core/src/blocks.ts` 的 Rust 对应（R2-1：从 mdast AST 扫描产出）。
//!
//! 两条解析路线（编辑期 Lezer、核心解析器）共用这套「块」词汇表；字段增删是跨包契约变更。
//! 偏移口径：UTF-16 code unit，0 基，`from` 含块起始标记，`to` 半开、不含块后空行。
//! 块扫描口径对齐旧仓 `parse.ts::scan`：只列块级节点；容器（blockquote/list/listItem）的子块
//! `depth = 自身 + 1`；叶子块（heading/paragraph/code/table/thematicBreak/html/mathBlock）不再下探。

use serde::{Deserialize, Serialize};

use crate::ast::{Document, Node};
use crate::text::Offset;

/// 块类型（旧仓 `BlockKind` 逐值对应）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockKind {
    /// 标题。
    Heading,
    /// 段落。
    Paragraph,
    /// 引用块。
    Blockquote,
    /// 列表。
    List,
    /// 列表项。
    ListItem,
    /// 代码块。
    Code,
    /// 表格。
    Table,
    /// 分隔线。
    ThematicBreak,
    /// HTML 块。
    Html,
    /// 公式块。
    MathBlock,
    /// 文首 front matter。
    Frontmatter,
}

/// 表格列对齐（`None` = 未指定）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BlockAlign {
    /// 左对齐。
    Left,
    /// 居中。
    Center,
    /// 右对齐。
    Right,
}

/// 块的结构属性（与旧仓 `BlockAttrs` 对应；不适用/未知的字段为 `None`，JSON 中省略）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct BlockAttrs {
    /// heading：1–6。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub level: Option<u8>,
    /// code：围栏语言（info string 第一个词），无则空串。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lang: Option<String>,
    /// code：是否围栏（`false` = 缩进代码块）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fenced: Option<bool>,
    /// list：有序/无序。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ordered: Option<bool>,
    /// listItem：是否任务项。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task: Option<bool>,
    /// listItem：任务项勾选状态（非任务项不出现）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub checked: Option<bool>,
    /// table：每列对齐。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub align: Option<Vec<Option<BlockAlign>>>,
    /// table：列数（= `align.len()`，align 为空时取表头列数）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub columns: Option<usize>,
    /// html：块级/行内。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block: Option<bool>,
}

/// 一个块（旧仓 `BlockInfo`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BlockInfo {
    /// 块类型。
    pub kind: BlockKind,
    /// UTF-16 offset，含块起始标记（如 `#`、`>`、`-`、围栏行）。
    pub from: Offset,
    /// UTF-16 offset，半开区间终点（不含块后的空行）。
    pub to: Offset,
    /// 嵌套深度 = 祖先容器（list / listItem / blockquote）个数；顶层为 0。
    pub depth: u32,
    /// 块的结构属性。
    pub attrs: BlockAttrs,
}

impl BlockInfo {
    /// 顶层块（`depth = 0`）。
    pub fn top(kind: BlockKind, from: Offset, to: Offset, attrs: BlockAttrs) -> Self {
        Self {
            kind,
            from,
            to,
            depth: 0,
            attrs,
        }
    }
}

fn node_kind(node: &Node) -> Option<BlockKind> {
    Some(match node.kind() {
        "heading" => BlockKind::Heading,
        "paragraph" => BlockKind::Paragraph,
        "blockquote" => BlockKind::Blockquote,
        "list" => BlockKind::List,
        "listItem" => BlockKind::ListItem,
        "code" => BlockKind::Code,
        "table" => BlockKind::Table,
        "thematicBreak" => BlockKind::ThematicBreak,
        "html" => BlockKind::Html,
        "math" => BlockKind::MathBlock,
        _ => return None,
    })
}

fn is_leaf(kind: BlockKind) -> bool {
    matches!(
        kind,
        BlockKind::Frontmatter
            | BlockKind::Heading
            | BlockKind::Paragraph
            | BlockKind::Code
            | BlockKind::Table
            | BlockKind::ThematicBreak
            | BlockKind::Html
            | BlockKind::MathBlock
    )
}

fn is_container(kind: BlockKind) -> bool {
    matches!(
        kind,
        BlockKind::Blockquote | BlockKind::List | BlockKind::ListItem
    )
}

/// 源码切片是否以围栏行开头（旧仓 `isFenced`：`^ {0,3}(?:`{3,}|~{3,})`）。
fn is_fenced(source: &str, from: Offset) -> bool {
    let Some(slice) = crate::text::slice_utf16(source, from, crate::text::utf16_len(source)) else {
        return false;
    };
    let line = slice.split(['\n', '\r']).next().unwrap_or("");
    let rest = line.trim_start_matches(' ');
    if line.len() - rest.len() > 3 {
        return false;
    }
    let ticks = rest.chars().take_while(|c| *c == '`').count();
    let tildes = rest.chars().take_while(|c| *c == '~').count();
    ticks >= 3 || tildes >= 3
}

fn attrs_for(node: &Node, kind: BlockKind, from: Offset, source: &str) -> BlockAttrs {
    match kind {
        BlockKind::Heading => BlockAttrs {
            level: Some(node.get_u32("depth").unwrap_or(1).clamp(1, 6) as u8),
            ..BlockAttrs::default()
        },
        BlockKind::Code => BlockAttrs {
            lang: Some(node.get_str("lang").unwrap_or("").to_string()),
            fenced: Some(is_fenced(source, from)),
            ..BlockAttrs::default()
        },
        BlockKind::List => BlockAttrs {
            ordered: Some(node.get_bool("ordered").unwrap_or(false)),
            ..BlockAttrs::default()
        },
        BlockKind::ListItem => match node.get_bool("checked") {
            Some(checked) => BlockAttrs {
                task: Some(true),
                checked: Some(checked),
                ..BlockAttrs::default()
            },
            None => BlockAttrs {
                task: Some(false),
                ..BlockAttrs::default()
            },
        },
        BlockKind::Table => {
            let align: Vec<Option<BlockAlign>> = node
                .get("align")
                .and_then(|value| value.as_array())
                .map(|items| {
                    items
                        .iter()
                        .map(|item| match item.as_str() {
                            Some("left") => Some(BlockAlign::Left),
                            Some("center") => Some(BlockAlign::Center),
                            Some("right") => Some(BlockAlign::Right),
                            _ => None,
                        })
                        .collect()
                })
                .unwrap_or_default();
            let first_row_cells = node
                .children()
                .first()
                .map(|row| row.children().len())
                .unwrap_or(0);
            let columns = if align.is_empty() {
                first_row_cells
            } else {
                align.len()
            };
            BlockAttrs {
                align: Some(align),
                columns: Some(columns),
                ..BlockAttrs::default()
            }
        }
        BlockKind::Html => BlockAttrs {
            block: Some(true),
            ..BlockAttrs::default()
        },
        _ => BlockAttrs::default(),
    }
}

/// 从 AST 扫描块序列（文档顺序，`from` 升序；容器与子块是包含关系，`depth` 区分）。
///
/// 对齐旧仓 `parseDocument`：先放文首 front matter 块（若存在），再从 AST 顶层节点扫描；
/// 根节点不产块。
pub fn scan_blocks(
    ast: &Document,
    source: &str,
    front_matter: Option<(Offset, Offset)>,
) -> Vec<BlockInfo> {
    let mut out = Vec::new();
    if let Some((from, to)) = front_matter {
        out.push(BlockInfo::top(
            BlockKind::Frontmatter,
            from,
            to,
            BlockAttrs::default(),
        ));
    }
    for node in &ast.children {
        scan_node(node, 0, source, &mut out);
    }
    out
}

fn scan_node(node: &Node, depth: u32, source: &str, out: &mut Vec<BlockInfo>) {
    let Some(kind) = node_kind(node) else {
        return;
    };
    let Some(position) = node.position() else {
        return;
    };
    out.push(BlockInfo {
        kind,
        from: position.start.offset,
        to: position.end.offset,
        depth,
        attrs: attrs_for(node, kind, position.start.offset, source),
    });
    if is_leaf(kind) || !is_container(kind) {
        return;
    }
    for child in node.children() {
        scan_node(child, depth + 1, source, out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn block_info_serializes_like_old_contract() {
        let block = BlockInfo::top(
            BlockKind::Heading,
            0,
            7,
            BlockAttrs {
                level: Some(1),
                ..BlockAttrs::default()
            },
        );
        let json = serde_json::to_value(&block).expect("serialize");
        assert_eq!(
            json,
            serde_json::json!({
                "kind": "heading",
                "from": 0,
                "to": 7,
                "depth": 0,
                "attrs": { "level": 1 }
            })
        );
        let back: BlockInfo = serde_json::from_value(json).expect("deserialize");
        assert_eq!(back, block);
    }

    #[test]
    fn kind_names_match_old_camel_case() {
        let value = serde_json::to_value(BlockKind::ThematicBreak).expect("serialize");
        assert_eq!(value, "thematicBreak");
        let value = serde_json::to_value(BlockKind::Frontmatter).expect("serialize");
        assert_eq!(value, "frontmatter");
    }

    #[test]
    fn is_fenced_only_accepts_fence_lines() {
        assert!(is_fenced("```ts\nlet x = 1;\n```\n", 0));
        assert!(is_fenced("~~~\nx\n~~~\n", 0));
        assert!(!is_fenced("    indented\n", 0));
        assert!(!is_fenced("code\n", 0));
        assert!(is_fenced("   ```\n", 0));
        assert!(!is_fenced("    ```\n", 0));
    }
}
