//! mdast 镜像 AST（R2-1）：与旧 TS `parseDocument().ast` 的 JSON 形状逐字段同形。
//!
//! 契约源是 oracle 快照 `crates/md-core/tests/oracle/snapshots/parse/*.json`（旧 TS remark 输出）；
//! 本模块只做类型化包装，不改变 JSON：
//! - `Document` = mdast `root`（`type`/`children`/`position`）；
//! - `Node` = 任意 mdast 节点：`type` + 可选 `children`/`position` + 其余字段原样保留在
//!   `extra`（`value`/`depth`/`lang`/`meta`/`url`/`title`/`alt`/`identifier`/`label`/
//!   `referenceType`/`ordered`/`start`/`spread`/`checked`/`align`/`data`/`tagName`/`properties`…）；
//! - `Point`/`Position`：UTF-16 offset、1 基行列（与旧仓 `position` 同口径）。
//!
//! 为什么 `Node` 用 `extra` 承载其余字段：mdast 有 30+ 种节点、字段多为「有/无/null」三态，
//! 用 `Option<Option<T>>` 逐字段镜像易错且冗长；`extra` 原样保留 JSON，配合访问器
//! （[`Node::kind`]/[`Node::children`]/[`Node::position`]/[`Node::get_str`]…）给消费方类型化入口。
//! R2-2/R2-3/R2-4 需要更多强类型视图时再加，不在 R2-1 猜测形状。

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::text::Offset;

/// mdast 位置点（`line`/`column` 1 基；`offset` 为 UTF-16 code unit，0 基）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Point {
    /// 1 基行号。
    pub line: u32,
    /// 1 基列号（UTF-16 code unit）。
    pub column: u32,
    /// 0 基 UTF-16 偏移。
    pub offset: Offset,
}

/// mdast 位置区间。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Position {
    /// 起点。
    pub start: Point,
    /// 终点（半开）。
    pub end: Point,
}

/// mdast `root`（文档根）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Document {
    /// 恒为 `"root"`。
    #[serde(rename = "type")]
    pub kind: String,
    /// 顶层块（文档顺序）。
    pub children: Vec<Node>,
    /// 根位置（与旧 TS `ast.position` 一致）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<Position>,
}

/// mdast 节点（形状由 oracle 快照钉住；其余字段在 `extra` 里原样保留）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Node {
    /// 节点类型（mdast `type`，如 `heading`/`text`/`inlineMath`/`footnoteDefinition`）。
    #[serde(rename = "type")]
    pub kind: String,
    /// 子节点；叶子节点为 `None`（JSON 不出现 `children`）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<Node>>,
    /// 源码位置（UTF-16 offset；oracle 中所有 AST 节点都有）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<Position>,
    /// 其余 mdast 字段（`value`/`depth`/`data`/… 原样保留）。
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Node {
    /// 构造一个只有 `type` 的节点。
    pub fn new(kind: &str) -> Self {
        Self {
            kind: kind.to_string(),
            children: None,
            position: None,
            extra: Map::new(),
        }
    }

    /// 节点类型（mdast `type`）。
    pub fn kind(&self) -> &str {
        &self.kind
    }

    /// 子节点切片（叶子节点返回空切片）。
    pub fn children(&self) -> &[Node] {
        self.children.as_deref().unwrap_or(&[])
    }

    /// 源码位置。
    pub fn position(&self) -> Option<&Position> {
        self.position.as_ref()
    }

    /// 取任意 mdast 字段。
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.extra.get(key)
    }

    /// 取字符串字段。
    pub fn get_str(&self, key: &str) -> Option<&str> {
        self.extra.get(key).and_then(Value::as_str)
    }

    /// 取布尔字段。
    pub fn get_bool(&self, key: &str) -> Option<bool> {
        self.extra.get(key).and_then(Value::as_bool)
    }

    /// 取无符号整数字段。
    pub fn get_u32(&self, key: &str) -> Option<u32> {
        self.extra
            .get(key)
            .and_then(Value::as_u64)
            .and_then(|v| u32::try_from(v).ok())
    }

    /// 节点 `value`（text/inlineCode/code/html/math 等）。
    pub fn value(&self) -> Option<&str> {
        self.get_str("value")
    }

    /// 节点 `data` 字段。
    pub fn data(&self) -> Option<&Value> {
        self.extra.get("data")
    }
}

/// 去掉 HTML 标签与注释（旧仓 `outline.ts` `stripHtml` 口径）。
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

/// mdast 行内节点的纯文本（旧仓 `outline.ts` `textOf` 口径）。
///
/// - 文本/行内代码/代码/公式取 `value`；图片/图片引用取 `alt`；
/// - 行内 HTML 去标签留文本、注释丢弃；
/// - 硬换行（`break`）与软换行（text 里的 `\n`）按空白接；连续空白由调用方折叠。
pub fn inline_text(nodes: &[Node]) -> String {
    let mut out = String::new();
    for node in nodes {
        match node.kind() {
            "text" | "inlineCode" | "code" | "inlineMath" | "math" => {
                if let Some(value) = node.value() {
                    out.push_str(value);
                }
            }
            "image" | "imageReference" => {
                if let Some(alt) = node.get_str("alt") {
                    out.push_str(alt);
                }
            }
            "html" => {
                if let Some(value) = node.value() {
                    out.push_str(&strip_html(value));
                }
            }
            "break" => out.push(' '),
            _ => out.push_str(&inline_text(node.children())),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::text::Offset;

    fn span(from: Offset, to: Offset) -> Position {
        Position {
            start: Point {
                line: 1,
                column: from + 1,
                offset: from,
            },
            end: Point {
                line: 1,
                column: to + 1,
                offset: to,
            },
        }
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
        let mut math = Node::new("inlineMath");
        math.extra
            .insert("value".into(), Value::String("x+1".into()));
        let mut image = Node::new("image");
        image
            .extra
            .insert("alt".into(), Value::String("alt text".into()));
        let mut text = Node::new("text");
        text.extra
            .insert("value".into(), Value::String("code em strong ".into()));
        let mut brk = Node::new("break");
        brk.position = Some(span(20, 21));
        let nodes = vec![text, math, brk, image];
        assert_eq!(inline_text(&nodes), "code em strong x+1 alt text");
    }

    #[test]
    fn node_serializes_like_mdast() {
        let mut text = Node::new("text");
        text.extra
            .insert("value".into(), Value::String("标题".into()));
        text.position = Some(span(3, 5));
        let mut heading = Node::new("heading");
        heading.extra.insert("depth".into(), Value::from(2));
        heading.children = Some(vec![text]);
        heading.position = Some(span(0, 5));
        let doc = Document {
            kind: "root".into(),
            children: vec![heading],
            position: None,
        };
        let json = serde_json::to_value(&doc).expect("serialize");
        assert_eq!(
            json,
            serde_json::json!({
                "type": "root",
                "children": [{
                    "type": "heading",
                    "children": [{
                        "type": "text",
                        "value": "标题",
                        "position": {"start": {"line":1,"column":4,"offset":3}, "end": {"line":1,"column":6,"offset":5}}
                    }],
                    "position": {"start": {"line":1,"column":1,"offset":0}, "end": {"line":1,"column":6,"offset":5}},
                    "depth": 2
                }]
            })
        );
        let back: Document = serde_json::from_value(json).expect("deserialize");
        assert_eq!(back, doc);
    }
}
