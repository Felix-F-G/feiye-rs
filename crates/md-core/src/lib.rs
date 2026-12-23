//! 扉页（Feiye）Markdown 核心 crate：旧仓 `packages/markdown-core` 的 Rust 对应物。
//!
//! **R2-1 状态**：`parse_document` 输出 mdast 镜像 AST + 块模型 + frontMatter，对齐旧 TS
//! `parseDocument` 的 oracle 快照（`crates/md-core/tests/oracle/snapshots/parse` 25 例）。
//! 解析器 = `markdown` crate（wooorm/markdown-rs，与旧 TS remark/micromark 同规范）+ 语义补齐
//! （见 [`parse`] 模块头注）。R2-2/R2-3/R2-4 继续扩链接/脚注 AST 路线、搜索匹配半边、导出。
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
mod table_source;
pub mod text;
pub mod toc;

mod slug;

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

pub use ast::{Document, Node, Point, Position, inline_text, strip_html};
pub use blocks::{BlockAlign, BlockAttrs, BlockInfo, BlockKind};
pub use footnotes::{
    FootnoteDef, FootnoteIndex, FootnoteRef, FootnoteRefSpan, FootnoteWarning, FootnoteWarningKind,
    build_footnotes, build_footnotes_from_text, scan_footnote_refs,
};
pub use frontmatter::{FrontMatter, FrontMatterClose, mask_front_matter, parse_front_matter};
pub use links::{
    LinkDefinition, LinkReference, LinkReferenceIndex, build_link_references,
    build_link_references_from_text, collect_link_definitions, collect_link_definitions_from_text,
    create_link_reference_index, decode_character_reference, normalize_link_label,
    unescape_markdown_text,
};
pub use outline::{OutlineNode, build_outline, heading_ids};
pub use parse::{ParseOptions, ParsedDocument, parse_document, parse_document_with};
pub use search::{
    FindOptions, SearchHit, SearchResult, SearchSegment, SearchTarget, SearchTargetKind,
    collect_search_targets, escape_regex, search_targets,
};
pub use text::{Offset, byte_to_utf16, line_col_at, slice_utf16, utf16_len, utf16_to_byte};
pub use toc::{Toc, TocBlock, build_toc, collect_toc_blocks, is_toc_node};
