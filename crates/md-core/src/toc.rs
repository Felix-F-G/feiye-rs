//! 目录（TOC）模型：旧仓 `markdown-core` `buildOutline` + 导出 `[TOC]` 块渲染的数据半边。
//!
//! 数据源 = [`build_outline`]（与大纲/锚点同源）；口径对齐旧仓 `index.test.ts` / `toc.test.ts`：
//! 只认**顶层**段落且 trim 后大小写不敏感严格等于 `[TOC]` 的块（转义 `\[TOC\]` 不算，
//! 因为文本节点值已是 `[TOC]` 但源码切片是 `\[TOC\]`——这里按源码切片判）。
//! HTML 结构（`nav.md-toc` 等）归 `crates/export`。

use serde::{Deserialize, Serialize};

use crate::ast::{Document, Node};
use crate::outline::{OutlineNode, build_outline};
use crate::text::{SourceIndex, slice_utf16};

/// 顶层 `[TOC]` 段落块（`from`/`to` 为 UTF-16 offset，指向源码里的段落在文档中的区间）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct TocBlock {
    /// 块起点（UTF-16 offset）。
    pub from: u32,
    /// 块终点（UTF-16 offset，半开）。
    pub to: u32,
}

/// 从文档里收集顶层 `[TOC]` 段落块（文档顺序）。
///
/// 判据：顶层 `paragraph` 节点；源码切片 `text[from..to]` trim 后 eq_ignore_ascii_case("[TOC]")；
/// 转义写法 `\[TOC\]` 的源码切片不等于 `[TOC]`，不算。无标题时由调用方决定是否产 nav
/// （旧仓口径：无标题则退普通段落、不产 `.md-toc__empty`）。
pub fn collect_toc_blocks(doc: &Document, text: &str) -> Vec<TocBlock> {
    // R2-6：逐顶层段落查源码切片；走一次构建的 SourceIndex（原公开 `slice_utf16` 每次从文档头
    // 扫描，顶层段落多时退化成 O(n²)）。
    let index = SourceIndex::new(text);
    let mut out = Vec::new();
    for node in &doc.children {
        if node.kind() != "paragraph" {
            continue;
        }
        let Some(position) = node.position() else {
            continue;
        };
        let Some(slice) = index.slice_utf16(position.start.offset, position.end.offset) else {
            continue;
        };
        if slice.trim().eq_ignore_ascii_case("[TOC]") {
            out.push(TocBlock {
                from: position.start.offset,
                to: position.end.offset,
            });
        }
    }
    out
}

/// 目录（TOC）快照：大纲树 + 顶层 `[TOC]` 块位置。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Toc {
    /// 大纲树（与 [`build_outline`] 同源，可含空数组）。
    pub outline: Vec<OutlineNode>,
    /// 顶层 `[TOC]` 块（文档顺序）。
    pub blocks: Vec<TocBlock>,
}

impl Toc {
    /// 是否应渲染目录：有 `[TOC]` 块且大纲非空（旧仓口径）。
    pub fn has_nav(&self) -> bool {
        !self.blocks.is_empty() && !self.outline.is_empty()
    }
}

/// 文档 → 目录快照。
pub fn build_toc(doc: &Document, text: &str) -> Toc {
    Toc {
        outline: build_outline(doc),
        blocks: collect_toc_blocks(doc, text),
    }
}

/// 段落是否为 `[TOC]` 占位（按节点源码切片判；给消费方单节点判定用）。
pub fn is_toc_node(node: &Node, text: &str) -> bool {
    if node.kind() != "paragraph" {
        return false;
    }
    let Some(position) = node.position() else {
        return false;
    };
    slice_utf16(text, position.start.offset, position.end.offset)
        .is_some_and(|slice| slice.trim().eq_ignore_ascii_case("[TOC]"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::parse_document;

    #[test]
    fn detects_top_level_toc_block_case_insensitively() {
        let md = "# 简介\n\n[TOC]\n\n## 安装\n";
        let doc = parse_document(md);
        let toc = build_toc(&doc.ast, md);
        assert_eq!(toc.blocks.len(), 1);
        assert_eq!(
            slice_utf16(md, toc.blocks[0].from, toc.blocks[0].to),
            Some("[TOC]")
        );
        assert!(toc.has_nav());
        assert_eq!(toc.outline.len(), 1);

        for variant in ["[toc]", "[Toc]"] {
            let md = format!("# A\n\n{variant}\n");
            let doc = parse_document(&md);
            assert_eq!(
                build_toc(&doc.ast, &md).blocks.len(),
                1,
                "variant {variant}"
            );
        }
    }

    #[test]
    fn escaped_toc_is_not_a_toc_block() {
        let md = "# A\n\n\\[TOC\\]\n";
        let doc = parse_document(md);
        assert!(build_toc(&doc.ast, md).blocks.is_empty());
    }

    #[test]
    fn container_and_fenced_toc_are_not_blocks() {
        // 容器内 `[TOC]`（引用/列表）不是顶层段落；围栏里是代码块。
        let md = "```\n[TOC]\n```\n\n> [TOC]\n\n- [TOC]\n\n正文 [TOC] 行内\n";
        let doc = parse_document(md);
        assert!(build_toc(&doc.ast, md).blocks.is_empty());
    }

    #[test]
    fn no_headings_means_no_nav() {
        let md = "开头一段。\n\n[TOC]\n\n结尾一段。\n";
        let doc = parse_document(md);
        let toc = build_toc(&doc.ast, md);
        assert_eq!(toc.blocks.len(), 1);
        assert!(!toc.has_nav());
    }
}
