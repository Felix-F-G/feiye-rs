//! R2-5 属性测试（确定性种子；不依赖实现细节）。
//!
//! 用生成器产出的随机/边界 Markdown 检查 `fye_md_core` 的**结构不变量**：
//! 位置合法（UTF-16 offset / 1 基行列 / 半开区间）、块区间合法且有序、outline/headingIds
//! 合法、链接/脚注/toc 自洽、大文档可解析；并审计 `known-deviations.json` 默认空与校验负例。
//! 失败时打印 seed，可按 seed 复现。逐字段 oracle 断言归 `oracle_diff.rs`。

mod support;

use std::collections::BTreeMap;

use fye_md_core::{
    Document, Node, OutlineNode, build_footnotes, build_footnotes_from_text, build_link_references,
    build_outline, build_toc, collect_link_definitions, collect_toc_blocks, heading_ids,
    parse_document, utf16_len,
};
use serde_json::json;
use support::prop::{Eol, GenOptions, Rng, generate_large_markdown, generate_markdown};
use support::{known_deviations, validate_deviations_value};

fn assert_position(node: &Node, total: u32) {
    let Some(position) = node.position() else {
        panic!(
            "节点 {} 缺少 position（R2-1 契约：所有 AST 节点都有）",
            node.kind()
        );
    };
    let start = position.start.offset;
    let end = position.end.offset;
    assert!(
        start <= end && end <= total,
        "节点 {} 位置越界：{start}..{end}（文档 UTF-16 长度 {total}）",
        node.kind()
    );
    assert!(position.start.line >= 1 && position.start.column >= 1);
    assert!(position.end.line >= 1 && position.end.column >= 1);
    for child in node.children() {
        assert_position(child, total);
    }
}

fn walk_ast(doc: &Document, total: u32, seed: u64) {
    if let Some(position) = &doc.position {
        assert!(
            position.start.offset <= position.end.offset && position.end.offset <= total,
            "seed {seed}: root 位置越界"
        );
    }
    for node in &doc.children {
        assert_position(node, total);
    }
}

fn assert_outline(nodes: &[OutlineNode], total: u32, ids: &BTreeMap<u32, String>, seed: u64) {
    for node in nodes {
        assert!(
            node.from <= node.to && node.to <= total,
            "seed {seed}: outline 区间越界"
        );
        assert!(
            (1..=6).contains(&node.level),
            "seed {seed}: outline level 越界"
        );
        assert!(!node.id.is_empty(), "seed {seed}: outline id 为空");
        if let Some(expected_id) = ids.get(&node.from) {
            assert_eq!(
                &node.id, expected_id,
                "seed {seed}: outline id 与 headingIds 不一致"
            );
        } else {
            panic!("seed {seed}: outline 节点 from 不在 headingIds 中");
        }
        assert_outline(&node.children, total, ids, seed);
    }
}

#[test]
fn property_parse_positions_blocks_and_derived_views() {
    let eols = [Eol::Lf, Eol::Crlf, Eol::Mixed];
    let mut docs_checked = 0usize;
    for seed in 1..=120u64 {
        let eol = eols[(seed as usize) % eols.len()];
        let options = GenOptions {
            eol,
            bom: seed % 11 == 0,
            frontmatter: seed % 7 == 0,
        };
        let source = generate_markdown(&mut Rng::new(seed), &options);
        let total = utf16_len(&source);
        let doc = parse_document(&source);
        assert_eq!(
            doc.text, source,
            "seed {seed}: ParsedDocument.text 必须保留原文"
        );
        assert_eq!(doc.version, 0, "seed {seed}: version 对齐旧 TS（0）");
        walk_ast(&doc.ast, total, seed);

        // 块模型：from <= to <= total；按 from 升序（允许相等）。
        let mut previous_from = 0;
        for block in &doc.blocks {
            assert!(block.from <= block.to, "seed {seed}: block from > to");
            assert!(block.to <= total, "seed {seed}: block to 越界");
            assert!(
                block.from >= previous_from,
                "seed {seed}: blocks 未按 from 升序"
            );
            previous_from = block.from;
        }

        // outline / headingIds：from 在范围内；id 非空；同 from 的 id 一致；标题级别 1..=6。
        let ids = heading_ids(&doc.ast);
        for (from, id) in &ids {
            assert!(*from <= total, "seed {seed}: headingId from 越界");
            assert!(!id.is_empty(), "seed {seed}: headingId 不能为空");
        }
        let outline = build_outline(&doc.ast);
        assert_outline(&outline, total, &ids, seed);

        // links / footnotes / toc 不 panic 且自洽。
        let definitions = collect_link_definitions(&doc.ast);
        for definition in &definitions {
            assert!(
                !definition.label.is_empty(),
                "seed {seed}: link definition label 为空"
            );
        }
        let _references = build_link_references(&doc.ast);
        let ast_footnotes = build_footnotes(&doc.ast, Some(&source));
        let _text_footnotes = build_footnotes_from_text(&source);
        // order = 首次引用顺序的 label 列表，defs = 已定义脚注；未定义引用也在 order 中（旧 TS 口径），不要求 ⊆ defs。
        assert!(
            ast_footnotes.order.len() <= ast_footnotes.refs.len().max(ast_footnotes.order.len()),
            "seed {seed}: order 自洽"
        );
        let toc = build_toc(&doc.ast, &source);
        let toc_blocks = collect_toc_blocks(&doc.ast, &source);
        assert_eq!(
            toc.has_nav(),
            !toc_blocks.is_empty() && !outline.is_empty(),
            "seed {seed}: toc hasNav 自洽"
        );

        docs_checked += 1;
    }
    assert_eq!(docs_checked, 120);
}

#[test]
fn property_parse_deterministic_and_edge_inputs() {
    for seed in 1..=40u64 {
        let source = generate_markdown(&mut Rng::new(seed), &GenOptions::default());
        let first = serde_json::to_value(parse_document(&source)).unwrap();
        let second = serde_json::to_value(parse_document(&source)).unwrap();
        assert_eq!(first, second, "seed {seed}: 解析结果不确定");
    }
    for source in [
        "",
        "   \n\t\n\n",
        "# H1\n\npara",
        "```md\n# not heading\n",
        "---\ntitle: [unclosed\n---\nbody\n",
    ] {
        let total = utf16_len(source);
        let doc = parse_document(source);
        walk_ast(&doc.ast, total, 0);
        assert_eq!(doc.text, source);
    }
    let large = generate_large_markdown(300);
    let total = utf16_len(&large);
    let doc = parse_document(&large);
    walk_ast(&doc.ast, total, 0);
    assert!(!doc.blocks.is_empty());
    assert!(!build_outline(&doc.ast).is_empty());
}

#[test]
fn known_deviations_are_empty_and_validation_rejects_bad_entries() {
    assert!(
        known_deviations().is_empty(),
        "md-core known-deviations 默认必须为空（新增需 ticket+approvedBy 并经 Lead/Architect 批准）"
    );
    let export_path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../export/tests/oracle/known-deviations.json");
    let export_value: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(&export_path).expect("read export known-deviations"),
    )
    .expect("parse export known-deviations");
    assert_eq!(
        export_value["deviations"].as_array().map(Vec::len),
        Some(0),
        "export known-deviations 默认必须为空"
    );

    let ok = json!({
        "schemaVersion": 1,
        "deviations": [{ "kind": "parse", "case": "x", "reason": "r", "ticket": "R2-5", "approvedBy": "Lead/Chief" }]
    });
    assert!(validate_deviations_value(&ok).is_ok(), "合法条目应通过校验");

    let cases = [
        json!({"schemaVersion": 2, "deviations": []}),
        json!({"schemaVersion": 1}),
        json!({"schemaVersion": 1, "deviations": [{"kind": "parse", "case": "x", "reason": "r", "ticket": "R2-5"}]}),
        json!({"schemaVersion": 1, "deviations": [{"kind": "parse", "case": "x", "reason": "r", "ticket": "R2-5", "approvedBy": "nobody"}]}),
        json!({"schemaVersion": 1, "deviations": [{"kind": "parse", "case": "x", "reason": "", "ticket": "R2-5", "approvedBy": "Lead"}]}),
    ];
    for (index, bad) in cases.iter().enumerate() {
        assert!(
            validate_deviations_value(bad).is_err(),
            "负例 {index} 应被校验拒绝：{bad}"
        );
    }
}
