//! 块模型：旧仓 `packages/markdown-core/src/blocks.ts` 的 Rust 对应。
//!
//! 两条解析路线（编辑期 Lezer、核心解析器）共用这套「块」词汇表；字段增删是跨包契约变更。
//! 偏移口径：UTF-16 code unit，0 基，`from` 含块起始标记，`to` 半开、不含块后空行。

use serde::{Deserialize, Serialize};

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
    /// table：列数（= `align.len()`）。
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
}
