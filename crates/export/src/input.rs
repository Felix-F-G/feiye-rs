//! 导出渲染的**输入契约**：AST（mdast JSON 视图）+ 上下文（标题 id / 大纲 / 脚注索引 / 原文 / title）。
//!
//! 为什么用 `serde_json::Value` 视图而不是直接吃 `fye_md_core::Node`：
//! - AST 的契约源是 oracle 快照的 mdast JSON（R2-1 的产物形状）；导出只读 `type/children/position/...`，
//!   用 JSON 视图与 R2-1 的 Rust 类型演进解耦（类型字段变了不影响导出渲染）；
//! - 标题 id / 大纲 / 脚注索引仍**只来自 md-core**（`heading_ids` / `build_outline` /
//!   `build_footnotes_from_text`），这里只做镜像类型，供 `export_html` 与 oracle 差分测试
//!   （直接用 md-core 快照作 R2-1..R2-3 契约输入）共用同一套渲染核心。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ctx::MdNode;

/// 标题树节点（镜像 `fye_md_core::OutlineNode` 的字段；`[TOC]` 渲染用）。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct OutlineNode {
    /// GitHub 风格锚点。
    pub id: String,
    /// 1–6。
    pub level: u8,
    /// 去掉行内标记的纯文本。
    pub text: String,
    /// 标题所在行，1 基。
    pub line: u32,
    /// 标题节点起点（UTF-16 offset）。
    pub from: u32,
    /// 标题节点终点，半开。
    pub to: u32,
    /// 子标题。
    #[serde(default)]
    pub children: Vec<OutlineNode>,
}

/// 脚注定义（镜像 `fye_md_core::FootnoteDef`；快照 JSON 用 camelCase）。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteDef {
    /// 归一化后的 label。
    pub label: String,
    /// 定义块起点。
    pub from: u32,
    /// 定义块终点（半开）。
    pub to: u32,
    /// 正文起点。
    pub content_from: u32,
    /// 正文终点（半开）。
    pub content_to: u32,
}

/// 脚注引用（镜像 `fye_md_core::FootnoteRef`）。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteRef {
    /// 归一化后的 label。
    pub label: String,
    /// 引用起点（UTF-16 offset）。
    pub from: u32,
    /// 引用终点（半开）。
    pub to: u32,
    /// 1 基显示编号，按首次引用顺序。
    pub index: u32,
}

/// 脚注告警类型（镜像 `fye_md_core::FootnoteWarningKind`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FootnoteWarningKind {
    /// 重复定义（首个胜）。
    Duplicate,
    /// 引用无定义。
    Missing,
    /// 定义未被引用。
    Unreferenced,
}

/// 脚注告警（镜像 `fye_md_core::FootnoteWarning`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FootnoteWarning {
    /// 告警类型。
    pub kind: FootnoteWarningKind,
    /// 归一化 label。
    pub label: String,
    /// 相关区间起点。
    pub from: u32,
    /// 相关区间终点（半开）。
    pub to: u32,
    /// 重复定义时保留的那条定义起点。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kept_from: Option<u32>,
}

/// 脚注索引（镜像 `fye_md_core::FootnoteIndex`：编号、定义、引用的唯一来源）。
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct FootnoteIndex {
    /// 按首次引用顺序排列的 label。
    pub order: Vec<String>,
    /// 全部定义（含未被引用的）；重复定义首个胜。
    pub defs: BTreeMap<String, FootnoteDef>,
    /// 全部引用出现位置，按文档顺序。
    pub refs: Vec<FootnoteRef>,
    /// 告警（重复 / 缺失 / 未引用）。
    #[serde(default)]
    pub warnings: Vec<FootnoteWarning>,
}

/// 导出渲染的完整输入（由 `export_html` 从 md-core 产物装配，或由 oracle 差分测试从快照装配）。
///
/// `R` = AST 根类型：`fye_md_core::Document`（生产路径，免 AST→JSON 中转）或
/// `serde_json::Value`（oracle 契约输入 / 测试；`{ type: "root", children: [...] }`）。
pub struct RenderInput<'a, R: MdNode = Value> {
    /// mdast root（`Document` 或 `{ type: "root", children: [...] }` JSON 视图）。
    pub ast: &'a R,
    /// Markdown 原文（`[TOC]` 识别与脚注引用偏移依赖它；没有原文时 `[TOC]` 不识别、脚注引用退回 `[label]`）。
    pub source: &'a str,
    /// front matter 的 `title`（原始值；由渲染侧 trim 后取非空）。
    pub front_matter_title: Option<&'a str>,
    /// 标题 id 表：key = 标题 `position.start.offset`（UTF-16），value = 与大纲同源的锚点。
    pub heading_ids: &'a BTreeMap<u32, String>,
    /// `[TOC]` 的目录树（与锚点同一份 AST 产物）。
    pub outline: &'a [OutlineNode],
    /// 脚注索引（编号/顺序的唯一来源）。
    pub footnotes: &'a FootnoteIndex,
}

impl<'a> RenderInput<'a, Value> {
    /// 只有 AST（JSON 视图）与原文的最小输入（无标题 id / 大纲 / 脚注 / title）：测试/诊断用。
    pub fn from_ast(ast: &'a Value, source: &'a str) -> Self {
        static EMPTY_IDS: std::sync::OnceLock<BTreeMap<u32, String>> = std::sync::OnceLock::new();
        static EMPTY_OUTLINE: &[OutlineNode] = &[];
        static EMPTY_FOOTNOTES: std::sync::OnceLock<FootnoteIndex> = std::sync::OnceLock::new();
        Self {
            ast,
            source,
            front_matter_title: None,
            heading_ids: EMPTY_IDS.get_or_init(BTreeMap::new),
            outline: EMPTY_OUTLINE,
            footnotes: EMPTY_FOOTNOTES.get_or_init(FootnoteIndex::default),
        }
    }
}
