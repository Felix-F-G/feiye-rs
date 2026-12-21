//! 文档 AST（M0 最小骨架）。
//!
//! M0 只定义 `export` 骨架与 `outline`/`toc` 用得到的节点子集：
//! 标题、段落、围栏代码块、分隔线、front matter 与常用行内节点。
//! 完整 mdast 形状（列表/引用/表格/HTML 块/公式块/脚注节点…）与 JSON 契约对齐
//! 归 R2-1（pulldown-cmark 管线 + 旧 TS oracle 差分），不在 M0 冒充完成。
//!
//! 所有 `Span` 都是 UTF-16 code unit 偏移（见 [`crate::text`]）。

use serde::{Deserialize, Serialize};

use crate::frontmatter::FrontMatter;
use crate::text::Offset;

/// 源码区间 + 起始行（1 基）。`from`/`to` 为 UTF-16 code unit 偏移，半开区间。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Span {
    /// 起点（含块起始标记，如 `#`、围栏行）。
    pub from: Offset,
    /// 终点（半开；不含块后换行与空行）。
    pub to: Offset,
    /// 起始行号，1 基。
    pub line: u32,
}

impl Span {
    /// 构造区间。
    pub fn new(from: Offset, to: Offset, line: u32) -> Self {
        Self { from, to, line }
    }

    /// 区间长度（UTF-16 code unit 数）。
    pub fn len(&self) -> Offset {
        self.to.saturating_sub(self.from)
    }

    /// 是否空区间。
    pub fn is_empty(&self) -> bool {
        self.from >= self.to
    }
}

/// 文档根。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Document {
    /// 顶层块（文档顺序）。
    pub children: Vec<Block>,
}

/// 块级节点。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Block {
    /// 标题（ATX；setext 归 M2）。
    Heading(Heading),
    /// 段落。
    Paragraph(Paragraph),
    /// 围栏代码块（缩进代码块归 M2）。
    Code(CodeBlock),
    /// 分隔线。
    ThematicBreak(ThematicBreak),
    /// 文首 front matter。
    FrontMatter(FrontMatter),
}

impl Block {
    /// 块的源码区间。
    pub fn span(&self) -> Span {
        match self {
            Block::Heading(node) => node.span,
            Block::Paragraph(node) => node.span,
            Block::Code(node) => node.span,
            Block::ThematicBreak(node) => node.span,
            // front matter 只在文首命中，起始行恒为 1（BOM 也归块内）。
            Block::FrontMatter(fm) => Span::new(fm.from, fm.to, 1),
        }
    }
}

/// 标题。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Heading {
    /// 层级 1–6。
    pub level: u8,
    /// 行内子节点。
    pub children: Vec<Inline>,
    /// 源码区间（含 `#`，不含行尾空白/换行）。
    pub span: Span,
}

/// 段落。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Paragraph {
    /// 行内子节点（软换行是 [`Inline::SoftBreak`]）。
    pub children: Vec<Inline>,
    /// 源码区间（首行行首到末行行尾）。
    pub span: Span,
}

/// 代码块。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CodeBlock {
    /// 围栏 info string 的第一个词；无则空串。
    pub lang: String,
    /// 代码正文（围栏行不含）。
    pub value: String,
    /// 是否围栏（M0 恒为 true；缩进代码块归 M2）。
    pub fenced: bool,
    /// 源码区间（含围栏行）。
    pub span: Span,
}

/// 分隔线。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ThematicBreak {
    /// 源码区间。
    pub span: Span,
}

/// 行内节点（M0 子集）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Inline {
    /// 纯文本（反斜杠转义已解码，`value` 可与源码切片不同）。
    Text(Text),
    /// 行内代码（`` `code` ``）。
    Code(InlineCode),
    /// 行内公式（`$...$` / `$$...$$`），`value` 为 TeX 原文。
    InlineMath(InlineMath),
    /// 强调（`*...*` / `_..._`）。
    Emphasis(Emphasis),
    /// 加粗（`**...**` / `__...__`）。
    Strong(Strong),
    /// 行内链接 `[text](url "title")`。
    Link(Link),
    /// 图片 `![alt](url "title")`。
    Image(Image),
    /// 软换行（段落内换行）。
    SoftBreak(Break),
    /// 硬换行（行尾两个以上空格或反斜杠）。
    HardBreak(Break),
    /// 行内 HTML（原样保留；大纲/导出按白名单处理）。
    Html(InlineHtml),
}

/// 文本叶子。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Text {
    /// 文本值。
    pub value: String,
    /// 源码区间。
    pub span: Span,
}

/// 行内代码。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InlineCode {
    /// 代码文本。
    pub value: String,
    /// 源码区间（含反引号）。
    pub span: Span,
}

/// 行内公式。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InlineMath {
    /// TeX 原文。
    pub value: String,
    /// 源码区间（含 `$`）。
    pub span: Span,
}

/// 强调。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Emphasis {
    /// 子节点。
    pub children: Vec<Inline>,
    /// 源码区间（含标记）。
    pub span: Span,
}

/// 加粗。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Strong {
    /// 子节点。
    pub children: Vec<Inline>,
    /// 源码区间（含标记）。
    pub span: Span,
}

/// 行内链接。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Link {
    /// 目标 URL。
    pub url: String,
    /// 可选标题。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// 链接文本子节点。
    pub children: Vec<Inline>,
    /// 源码区间。
    pub span: Span,
}

/// 图片。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Image {
    /// 目标 URL。
    pub url: String,
    /// 可选标题。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// alt 纯文本。
    pub alt: String,
    /// 源码区间。
    pub span: Span,
}

/// 换行占位。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Break {
    /// 源码区间。
    pub span: Span,
}

/// 行内 HTML。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InlineHtml {
    /// 原始 HTML 片段（标签或注释）。
    pub value: String,
    /// 源码区间。
    pub span: Span,
}

/// 去掉行内 HTML 的标签与注释（旧仓 `outline.ts` `stripHtml` 口径）。
///
/// 已知限制（继承旧仓）：属性值里含 `>` 会截错位；M0 保持同口径，R2-2 再对齐。
pub fn strip_html(value: &str) -> String {
    let mut without_comments = String::with_capacity(value.len());
    let mut rest = value;
    while let Some(start) = rest.find("<!--") {
        without_comments.push_str(&rest[..start]);
        match rest[start + 4..].find("-->") {
            Some(end) => rest = &rest[start + 4 + end + 3..],
            None => {
                rest = "";
                break;
            }
        }
    }
    without_comments.push_str(rest);

    let mut out = String::with_capacity(without_comments.len());
    let mut in_tag = false;
    for ch in without_comments.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

/// 行内节点的纯文本（旧仓 `outline.ts` `textOf` 口径）。
///
/// - 文本/行内代码/公式取 `value`；图片取 `alt`；链接/强调/加粗取子节点；
/// - 行内 HTML 去标签留文本、注释丢弃；
/// - 软/硬换行按空格接。
///
/// 连续空白折叠与首尾裁剪由调用方（大纲）做；这里只负责拼接。
pub fn inline_text(nodes: &[Inline]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node {
            Inline::Text(text) => out.push_str(&text.value),
            Inline::Code(code) => out.push_str(&code.value),
            Inline::InlineMath(math) => out.push_str(&math.value),
            Inline::Emphasis(em) => out.push_str(&inline_text(&em.children)),
            Inline::Strong(strong) => out.push_str(&inline_text(&strong.children)),
            Inline::Link(link) => out.push_str(&inline_text(&link.children)),
            Inline::Image(image) => out.push_str(&image.alt),
            Inline::SoftBreak(_) | Inline::HardBreak(_) => out.push(' '),
            Inline::Html(html) => out.push_str(&strip_html(&html.value)),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::Offset;

    fn span(from: Offset, to: Offset) -> Span {
        Span::new(from, to, 1)
    }

    #[test]
    fn strip_html_drops_tags_and_comments() {
        assert_eq!(strip_html("<b>bold</b>"), "bold");
        assert_eq!(strip_html("a <!-- hidden --> b"), "a  b");
        assert_eq!(strip_html("<!-- multi\nline -->x"), "x");
        assert_eq!(strip_html("plain"), "plain");
    }

    #[test]
    fn inline_text_matches_old_text_of_rules() {
        let nodes = vec![
            Inline::Text(Text {
                value: "code em strong ".into(),
                span: span(0, 16),
            }),
            Inline::InlineMath(InlineMath {
                value: "x+1".into(),
                span: span(16, 20),
            }),
            Inline::SoftBreak(Break { span: span(20, 21) }),
            Inline::Image(Image {
                url: "x.png".into(),
                title: None,
                alt: "alt text".into(),
                span: span(21, 40),
            }),
        ];
        assert_eq!(inline_text(&nodes), "code em strong x+1 alt text");
    }

    #[test]
    fn ast_serializes_with_type_tags_and_roundtrips() {
        let doc = Document {
            children: vec![Block::Heading(Heading {
                level: 2,
                children: vec![Inline::Text(Text {
                    value: "标题".into(),
                    span: span(3, 5),
                })],
                span: span(0, 5),
            })],
        };
        let json = serde_json::to_value(&doc).expect("serialize");
        assert_eq!(json["children"][0]["type"], "heading");
        assert_eq!(json["children"][0]["level"], 2);
        let back: Document = serde_json::from_value(json).expect("deserialize");
        assert_eq!(back, doc);
    }
}
