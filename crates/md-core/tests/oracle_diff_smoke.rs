//! oracle 差分冒烟（R2-1 前置，Rust Core）：最小打通「旧 TS 快照 → Rust 对比」链路。
//!
//! 只比对 **M0 骨架已具备**的子集（`basic.md`：HTML 块之外的头/段落/代码/强调/行内代码/链接），
//! 显式列出结构性差异（`[TAG]`），防止「部分相等」被误读成「已对齐」。
//! 全量 0 diff 归 R2-1..R2-5；方案见 `crates/md-core/docs/oracle-diff.md`。
//!
//! 快照由 TS 生成器产出：`crates/md-core/tests/oracle/snapshots/{inputs,parse}/<case>.json`。
//! 快照不存在时测试**失败**（不跳过、不伪造绿）——提醒先跑生成器。

use std::fs;
use std::path::PathBuf;

use fye_md_core::{Block, Document, Inline, parse_document};
use serde_json::Value;

fn snapshots_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/oracle/snapshots")
}

fn read_json(path: &PathBuf) -> Value {
    let text = fs::read_to_string(path).unwrap_or_else(|err| {
        panic!(
            "缺少 oracle 快照 {}：{err}（先跑 crates/md-core/tests/oracle/gen.oracle.test.ts）",
            path.display()
        )
    });
    serde_json::from_str(&text)
        .unwrap_or_else(|err| panic!("快照 {} 不是合法 JSON：{err}", path.display()))
}

fn case_input(case: &str) -> String {
    let value = read_json(&snapshots_dir().join("inputs").join(format!("{case}.json")));
    value["input"]
        .as_str()
        .unwrap_or_else(|| panic!("inputs/{case}.json 缺 input 字段"))
        .to_string()
}

/// Rust AST 节点 → 与 TS mdast 对齐的 JSON（仅 M0 子集字段；位置为 UTF-16 offset）。
fn ast_json(doc: &Document) -> Value {
    let children: Vec<Value> = doc.children.iter().map(block_json).collect();
    serde_json::json!({ "type": "root", "children": children })
}

fn block_json(block: &Block) -> Value {
    match block {
        Block::Heading(h) => serde_json::json!({
            "type": "heading",
            "depth": h.level,
            "children": h.children.iter().map(inline_json).collect::<Vec<_>>(),
        }),
        Block::Paragraph(p) => serde_json::json!({
            "type": "paragraph",
            "children": p.children.iter().map(inline_json).collect::<Vec<_>>(),
        }),
        Block::Code(c) => serde_json::json!({
            "type": "code",
            "lang": c.lang,
            "value": c.value,
        }),
        Block::ThematicBreak(_) => serde_json::json!({ "type": "thematicBreak" }),
        Block::FrontMatter(fm) => serde_json::json!({
            "type": "frontMatter",
            "value": fm.value,
        }),
    }
}

fn inline_json(node: &Inline) -> Value {
    match node {
        Inline::Text(t) => serde_json::json!({ "type": "text", "value": t.value }),
        Inline::Code(c) => serde_json::json!({ "type": "inlineCode", "value": c.value }),
        Inline::InlineMath(m) => serde_json::json!({ "type": "inlineMath", "value": m.value }),
        Inline::Emphasis(e) => serde_json::json!({
            "type": "emphasis",
            "children": e.children.iter().map(inline_json).collect::<Vec<_>>(),
        }),
        Inline::Strong(s) => serde_json::json!({
            "type": "strong",
            "children": s.children.iter().map(inline_json).collect::<Vec<_>>(),
        }),
        Inline::Link(l) => serde_json::json!({
            "type": "link",
            "url": l.url,
            "title": l.title,
            "children": l.children.iter().map(inline_json).collect::<Vec<_>>(),
        }),
        Inline::Image(i) => serde_json::json!({
            "type": "image",
            "url": i.url,
            "title": i.title,
            "alt": i.alt,
        }),
        Inline::SoftBreak(_) => serde_json::json!({ "type": "softBreak" }),
        Inline::HardBreak(_) => serde_json::json!({ "type": "break" }),
        Inline::Html(h) => serde_json::json!({ "type": "html", "value": h.value }),
    }
}

/// 去掉 TS mdast 的 `position`（M0 骨架不产出逐节点位置；`from/to` 位置一致性归 R2-1 全量对齐）。
fn strip_positions(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut out = serde_json::Map::new();
            for (key, child) in map {
                if key == "position" {
                    continue;
                }
                out.insert(key.clone(), strip_positions(child));
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(strip_positions).collect()),
        other => other.clone(),
    }
}

/// 旧 TS 节点里 M0 骨架尚未建模的节点类型（显式差异标签）。
fn unimplemented_node_type(node: &Value) -> Option<String> {
    let ty = node["type"].as_str()?;
    let modeled = [
        "root",
        "heading",
        "paragraph",
        "code",
        "thematicBreak",
        "text",
        "inlineCode",
        "emphasis",
        "strong",
        "link",
        "image",
        "break",
    ];
    (!modeled.contains(&ty)).then(|| format!("[UNMODELED_NODE:{ty}]"))
}

fn collect_unmodeled(node: &Value, out: &mut Vec<String>) {
    if let Some(tag) = unimplemented_node_type(node) {
        out.push(tag);
    }
    if let Some(children) = node["children"].as_array() {
        for child in children {
            collect_unmodeled(child, out);
        }
    }
}

#[test]
fn oracle_smoke_parse_basic_subset() {
    let case = "fixture-basic";
    let snap = read_json(&snapshots_dir().join("parse").join(format!("{case}.json")));
    assert_eq!(snap["schemaVersion"], 1, "快照 schema 版本不符");
    assert_eq!(snap["kind"], "parse");
    let input = case_input(case);
    assert_eq!(
        snap["inputSha256"].as_str().map(str::len),
        Some(64),
        "快照应带 inputSha256"
    );

    let ts_ast = snap["expected"]["ast"].clone();
    let ts_blocks = snap["expected"]["blocks"]
        .as_array()
        .expect("blocks")
        .clone();
    let ts_children = ts_ast["children"].as_array().expect("children");

    let parsed = parse_document(&input);
    let rust_ast = ast_json(&parsed.ast);
    let rust_children = rust_ast["children"].as_array().expect("children");

    // M0 冒烟：按块起点 `from` 对齐 TS AST 子节点与 Rust AST 子节点；跳过旧 TS 的 html 块
    // （M0 解析器没有 HTML 块，会把注释段当 paragraph；这是 R2-1 已知缺口）。
    let mut mismatches: Vec<String> = Vec::new();
    let mut compared = 0usize;
    for ts_node in ts_children {
        let ty = ts_node["type"].as_str().unwrap_or("");
        if ty == "html" {
            continue;
        }
        let from = ts_node["position"]["start"]["offset"]
            .as_u64()
            .unwrap_or(u64::MAX) as u32;
        let Some(index) = parsed.blocks.iter().position(|b| b.from == from) else {
            mismatches.push(format!(
                "[UNMODELED_NODE:{ty}] TS 有 / Rust 无（from={from}）"
            ));
            continue;
        };
        let expected = strip_positions(ts_node);
        let actual = &rust_children[index];
        if actual != &expected {
            mismatches.push(format!(
                "[AST_SHAPE] {ty}@{from}: TS={expected} RUST={actual}"
            ));
        }
        compared += 1;
    }

    // 块模型：TS 非 html 块必须与 Rust 块（kind + from/to）逐块相等；TS html 块允许 Rust
    // 用同起点块占位（M0 无 html 块）；Rust 不得多出无法解释的块。
    let ts_html_starts: Vec<u32> = ts_blocks
        .iter()
        .filter(|b| b["kind"] == "html")
        .map(|b| b["from"].as_u64().unwrap_or(0) as u32)
        .collect();
    for ts_block in &ts_blocks {
        let kind = ts_block["kind"].as_str().unwrap_or("");
        if kind == "html" {
            continue;
        }
        let from = ts_block["from"].as_u64().unwrap_or(0) as u32;
        let to = ts_block["to"].as_u64().unwrap_or(0) as u32;
        let matched = parsed.blocks.iter().any(|b| {
            serde_json::to_value(b.kind)
                .ok()
                .and_then(|v| v.as_str().map(str::to_string))
                .as_deref()
                == Some(kind)
                && b.from == from
                && b.to == to
        });
        if !matched {
            mismatches.push(format!("[BLOCK] TS blocks 含未对齐块: {kind} {from}..{to}"));
        }
    }
    for block in &parsed.blocks {
        let kind = serde_json::to_value(block.kind)
            .ok()
            .and_then(|v| v.as_str().map(str::to_string))
            .unwrap_or_default();
        let ts_same = ts_blocks.iter().any(|b| {
            b["kind"].as_str() == Some(kind.as_str())
                && b["from"].as_u64() == Some(u64::from(block.from))
                && b["to"].as_u64() == Some(u64::from(block.to))
        });
        let explained_by_html = ts_html_starts.contains(&block.from);
        if !ts_same && !explained_by_html {
            mismatches.push(format!(
                "[EXTRA_BLOCK] Rust 多出块: {kind} {}..{}",
                block.from, block.to
            ));
        }
    }

    // M0 冒烟断言：已建模子集无未登记差异（`[TAG]` 前缀为已知差异；目前白名单为空）。
    let known: &[&str] = &[];
    let unexpected: Vec<&String> = mismatches
        .iter()
        .filter(|m| !known.iter().any(|k| m.contains(k)))
        .collect();
    assert!(
        unexpected.is_empty(),
        "oracle 冒烟 {case}：已建模子集存在未登记差异\nunexpected={unexpected:#?}\nall={mismatches:#?}\n(compared={compared})"
    );
    assert!(
        compared >= 4,
        "oracle 冒烟 {case}：有效对照节点过少（compared={compared}）"
    );

    // 当前已知缺口（不失败，只打印；R2-1 逐条消掉）。
    let mut unmodeled = Vec::new();
    collect_unmodeled(&ts_ast, &mut unmodeled);
    println!(
        "oracle smoke {case}: compared={compared} ts_blocks={} rust_blocks={}",
        ts_blocks.len(),
        parsed.blocks.len()
    );
    println!("oracle smoke {case}: known_gaps (R2-1 待补) = {unmodeled:?}");
    println!("oracle smoke {case}: mismatches = {mismatches:?}");
}

#[test]
fn oracle_smoke_checks_snapshot_input_integrity() {
    // 防夹具漂移：inputs 快照的 `input` 必须与源夹具文件逐字一致；inputs 与 parse 快照的
    // `inputSha256` 必须一致（sha256 值由 TS 生成器计算；Rust 侧不引 sha2，直接比原文）。
    let dir = snapshots_dir();
    let input_file = fs::read_to_string(dir.join("inputs/fixture-basic.json"))
        .expect("inputs/fixture-basic.json");
    let input: Value = serde_json::from_str(&input_file).expect("inputs json");
    let parse_file =
        fs::read_to_string(dir.join("parse/fixture-basic.json")).expect("parse/fixture-basic.json");
    let parse: Value = serde_json::from_str(&parse_file).expect("parse json");
    assert_eq!(input["inputSha256"], parse["inputSha256"]);
    assert_eq!(input["source"], "tests/fixtures/basic.md");
    let fixture_path =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures/basic.md");
    let fixture = fs::read_to_string(&fixture_path).expect("tests/fixtures/basic.md");
    assert_eq!(input["input"].as_str().expect("input"), fixture.as_str());
}
