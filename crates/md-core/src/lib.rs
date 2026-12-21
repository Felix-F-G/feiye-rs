//! 扉页（Feiye）Markdown 核心 crate：旧仓 `packages/markdown-core` 的 Rust 对应物。
//!
//! **M0 状态：骨架**。本 crate 交付模块划分、公共类型与一组真实可跑的测试；
//! 解析器只覆盖文档骨架子集（见 [`parse`] 模块文档），**不是** 1.12.2 行为等价实现。
//! R2-1 起换 pulldown-cmark 管线并与旧 TS 逐夹具 oracle 差分（见 `README.md` 的 M2 计划）。
//!
//! 偏移口径（全 crate 统一）：[`text::Offset`] = UTF-16 code unit，0 基，半开区间；
//! 与旧仓 `position.offset` / CodeMirror 6 一致，前端可直接 `text.slice(from, to)`。
//! 行号 1 基；列号 1 基、按 UTF-16 code unit 计。
//!
//! 模块 ↔ 旧仓文件映射见 `README.md`。

#![forbid(unsafe_code)]

pub mod ast;
pub mod blocks;
pub mod footnotes;
pub mod frontmatter;
pub mod links;
pub mod outline;
pub mod parse;
pub mod search;
pub mod table;
pub mod text;
pub mod toc;

mod slug;

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub use ast::{
    Block, Break, CodeBlock, Document, Emphasis, Heading, Image, Inline, InlineCode, InlineHtml,
    InlineMath, Link, Paragraph, Span, Strong, Text, ThematicBreak,
};
pub use blocks::{BlockAlign, BlockAttrs, BlockInfo, BlockKind};
pub use footnotes::{
    FootnoteDef, FootnoteIndex, FootnoteRef, FootnoteRefSpan, FootnoteWarning, FootnoteWarningKind,
    build_footnotes_from_text, scan_footnote_refs,
};
pub use frontmatter::{FrontMatter, FrontMatterClose, mask_front_matter, parse_front_matter};
pub use links::{
    LinkDefinition, LinkReference, LinkReferenceIndex, build_link_references,
    collect_link_definitions, create_link_reference_index, normalize_link_label,
};
pub use outline::{OutlineNode, build_outline, heading_ids};
pub use parse::{ParsedDocument, parse_document, parse_fragment};
pub use search::{FindOptions, SearchHit, SearchResult, escape_regex, search};
pub use table::{
    ParsedTable, TableCell, TableRow, is_table_delimiter_row, parse_table_source, split_table_row,
};
pub use text::{Offset, byte_to_utf16, line_col_at, slice_utf16, utf16_len, utf16_to_byte};
pub use toc::{Toc, TocBlock, build_toc, collect_toc_blocks};
