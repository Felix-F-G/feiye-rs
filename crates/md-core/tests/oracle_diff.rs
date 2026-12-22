//! md-core oracle 差分测试（R2-1，Rust Core）。
//!
//! 读 `tests/oracle/snapshots/`（旧 TS core 生成的规范 JSON 快照）与 `inputs/`，对比 `fye_md_core` 输出：
//!
//! - **parse（R2-1 硬门禁）**：`parse_document` 的 `ast`（mdast 逐字段：type/children/position/data/自定义节点）+
//!   `blocks` + `version` + `frontMatter`，25 例 0 diff；差异只修 Rust 或进 `known-deviations.json`（默认空；
//!   新增需 `ticket`+`approvedBy`，见 `support::known_deviations`）。
//! - **outline（R2-3 前哨）**：`build_outline` + `heading_ids`，25 例 0 diff。
//! - **primitives（R2-2 硬门禁）**：`normalize_link_label`（NFC）+ `unescape_markdown_text`（HTML 实体），向量全过。
//! - **links（R2-2 硬门禁）**：AST 路线 `collect_link_definitions(&Document)` + `build_link_references(&Document)`，25 例 0 diff。
//! - **footnotes（R2-2 硬门禁）**：AST 路线 `build_footnotes(&Document, Some(text))` 与文本路线
//!   `build_footnotes_from_text(text)` 分别对快照 `ast`/`text`，25 例 0 diff。
//! - **search（R2-3 待对齐）**：`#[ignore]` 进度测试；当前 M0 源码级接口与旧 TS target-based 匹配半边不同形。
//!
//! 失败时打印差异 JSON 路径与期望/实际片段；实际输出写到 `target/oracle-actual/<kind>/<case>.json`。
//! 白名单校验（`ticket`+`approvedBy`）在 `tests/support/mod.rs`。

mod support;

use fye_md_core::{
    build_footnotes, build_footnotes_from_text, build_link_references, build_outline,
    collect_link_definitions, heading_ids, normalize_link_label, parse_document, search,
    unescape_markdown_text,
};

use support::{Deviation, cases, input_of, known_deviations, read_json, run_kind, snap_root};

#[test]
fn parse_ast_blocks_version_frontmatter() {
    let deviations: Vec<Deviation> = known_deviations();
    let failures = run_kind(
        "parse",
        &deviations,
        |_case, input| {
            let source = input["input"].as_str().expect("input text");
            let doc = parse_document(source);
            let mut actual = serde_json::to_value(&doc).expect("serialize ParsedDocument");
            // `text` 不入差分视图（由 inputs 快照钉住；与 docs/oracle-diff.md §4.4 一致）。
            if let Some(map) = actual.as_object_mut() {
                map.remove("text");
            }
            actual
        },
        6,
    );
    assert!(
        failures.is_empty(),
        "parse 差异（{} 例；known-deviations={} 条）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n\n")
    );
    println!(
        "parse: 25 例 0 diff（known-deviations={} 条）",
        deviations.len()
    );
}

#[test]
fn outline_and_heading_ids() {
    let deviations: Vec<Deviation> = known_deviations();
    let failures = run_kind(
        "outline",
        &deviations,
        |_case, input| {
            let source = input["input"].as_str().expect("input text");
            let doc = parse_document(source);
            let ids: Vec<(u32, String)> = heading_ids(&doc.ast).into_iter().collect();
            serde_json::json!({
                "outline": build_outline(&doc.ast),
                "headingIds": ids,
            })
        },
        6,
    );
    assert!(
        failures.is_empty(),
        "outline 差异（{} 例；known-deviations={} 条）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n\n")
    );
    println!(
        "outline: 25 例 0 diff（known-deviations={} 条）",
        deviations.len()
    );
}

// ---------------------------------------------------------------------------
// R2-2 / R2-3 进度测试（当前不入门禁；`cargo test -- --ignored` 可看差异）
// ---------------------------------------------------------------------------

#[test]
fn primitives_vectors() {
    let vectors = read_json(&snap_root().join("primitives").join("vectors.json"));
    let mut failures = Vec::new();
    for case in vectors["expected"]["normalizeLinkLabel"]
        .as_array()
        .expect("normalize vectors")
    {
        let input = case[0].as_str().unwrap();
        let expected = case[1].as_str().unwrap();
        let actual = normalize_link_label(input);
        if actual != expected {
            failures.push(format!(
                "normalize_link_label({input:?}): expected {expected:?}, actual {actual:?}"
            ));
        }
    }
    for case in vectors["expected"]["unescapeMarkdownText"]
        .as_array()
        .expect("unescape vectors")
    {
        let input = case[0].as_str().unwrap();
        let expected = case[1].as_str().unwrap();
        let actual = unescape_markdown_text(input);
        if actual != expected {
            failures.push(format!(
                "unescape_markdown_text({input:?}): expected {expected:?}, actual {actual:?}"
            ));
        }
    }
    assert!(
        failures.is_empty(),
        "primitives 差异：\n{}",
        failures.join("\n")
    );
    println!(
        "primitives: 向量全过（normalize {} 条 + unescape {} 条）",
        vectors["expected"]["normalizeLinkLabel"]
            .as_array()
            .unwrap()
            .len(),
        vectors["expected"]["unescapeMarkdownText"]
            .as_array()
            .unwrap()
            .len()
    );
}

#[test]
fn links_and_references() {
    let deviations: Vec<Deviation> = known_deviations();
    let failures = run_kind(
        "links",
        &deviations,
        |_case, input| {
            let source = input["input"].as_str().expect("input text");
            let doc = parse_document(source);
            let definitions = collect_link_definitions(&doc.ast);
            let references = build_link_references(&doc.ast);
            serde_json::json!({
                "definitions": definitions,
                "references": references.refs,
            })
        },
        6,
    );
    assert!(
        failures.is_empty(),
        "links 差异（{} 例；known-deviations={} 条）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n\n")
    );
    println!(
        "links: 25 例 0 diff（known-deviations={} 条）",
        deviations.len()
    );
}

#[test]
fn footnotes_ast_and_text_routes() {
    let deviations: Vec<Deviation> = known_deviations();
    let failures = run_kind(
        "footnotes",
        &deviations,
        |_case, input| {
            let source = input["input"].as_str().expect("input text");
            let doc = parse_document(source);
            let ast_index = build_footnotes(&doc.ast, Some(source));
            let text_index = build_footnotes_from_text(source);
            serde_json::json!({
                "ast": ast_index,
                "text": text_index,
            })
        },
        6,
    );
    assert!(
        failures.is_empty(),
        "footnotes 差异（{} 例；known-deviations={} 条）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n\n")
    );
    println!(
        "footnotes: 25 例 0 diff（ast + text 两路线；known-deviations={} 条）",
        deviations.len()
    );
}

#[test]
#[ignore = "R2-3 待对齐：search 需 target-based 匹配半边（输入 TS 生成的 targets JSON）"]
fn search_progress() {
    let _ = (search, &snap_root);
    let mut failures = Vec::new();
    for (case, path) in &cases("search") {
        let snap = read_json(path);
        let input = input_of(case);
        let source = input["input"].as_str().expect("input text");
        let expected = &snap["expected"];
        for query in expected["queries"].as_array().expect("queries") {
            let q = query["query"].as_str().unwrap();
            let options = &query["options"];
            let opts = fye_md_core::FindOptions {
                case_sensitive: options["caseSensitive"].as_bool().unwrap_or(false),
                word: options["word"].as_bool().unwrap_or(false),
                regex: options["regex"].as_bool().unwrap_or(false),
                max_results: None,
            };
            let result = search(source, q, &opts);
            let actual = serde_json::to_value(&result).expect("serialize result");
            let mut diffs = Vec::new();
            support::diff_values(&query["result"], &actual, "", 2, &mut diffs);
            if !diffs.is_empty() {
                failures.push(format!("[{case} q={q:?}] {diffs:?}"));
            }
        }
    }
    assert!(
        failures.is_empty(),
        "search 差异（{} 条）：\n{}",
        failures.len(),
        failures.join("\n")
    );
}
