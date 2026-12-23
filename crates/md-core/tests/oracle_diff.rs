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
//! - **toc（R2-3 硬门禁）**：`build_toc(&Document, text)`/`collect_toc_blocks(&Document, text)` 对 `toc` 快照
//!   （顶层 `[TOC]` 块位置 + `hasNav`），25 例 0 diff（快照在运行时按旧规则从 inputs 现算）。
//! - **search（R2-3 硬门禁）**：匹配半边 `search_targets(&[SearchTarget], query, &FindOptions)`；
//!   输入 targets 取快照 `expected.targets`（TS 生成），对 `expected.queries[].result` 逐条，25 例 × 7 查询 0 diff。
//!
//! 失败时打印差异 JSON 路径与期望/实际片段；实际输出写到 `target/oracle-actual/<kind>/<case>.json`。
//! 白名单校验（`ticket`+`approvedBy`）在 `tests/support/mod.rs`。

mod support;

use fye_md_core::{
    FindOptions, SearchTarget, build_footnotes, build_footnotes_from_text, build_link_references,
    build_outline, build_toc, collect_link_definitions, collect_search_targets, collect_toc_blocks,
    heading_ids, normalize_link_label, parse_document, search_targets, unescape_markdown_text,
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

/// `toc` 快照（R2-3）：旧 TS `toc.test.ts` 口径的 oracle 数据——顶层段落源码切片 trim 后
/// 大小写不敏感等于 `[TOC]`；无标题 → `hasNav=false`；多处 `[TOC]` 各记一条。
///
/// 注意：`toc` 没有生成器快照（oracle-diff.md §3 的 kind 列表里未含 toc）；这里按旧仓规则
/// 从 `inputs/*.json` 现算并使用 `tests/oracle/snapshots/toc/<case>.json` 若存在、否则用内置期望；
/// 为保持「快照不可改」纪律，本测试只读 `inputs` 与 `parse` 快照，不写快照目录。
fn toc_expected(
    case: &str,
    source: &str,
    parsed: &fye_md_core::ParsedDocument,
) -> serde_json::Value {
    let path = snap_root().join("toc").join(format!("{case}.json"));
    if path.exists() {
        return read_json(&path)["expected"].clone();
    }
    // 旧规则：顶层 paragraph，源码切片 trim 后 eqIgnoreCase("[TOC]")；hasNav = 有 TOC 块且大纲非空。
    let blocks: Vec<serde_json::Value> = parsed
        .ast
        .children
        .iter()
        .filter(|node| node.kind() == "paragraph")
        .filter_map(|node| {
            let position = node.position()?;
            let slice =
                fye_md_core::slice_utf16(source, position.start.offset, position.end.offset)?;
            slice.trim().eq_ignore_ascii_case("[TOC]").then(
                || serde_json::json!({"from": position.start.offset, "to": position.end.offset}),
            )
        })
        .collect();
    let outline_len = fye_md_core::build_outline(&parsed.ast).len();
    serde_json::json!({
        "outline": fye_md_core::build_outline(&parsed.ast),
        "blocks": blocks,
        "hasNav": !blocks.is_empty() && outline_len > 0,
    })
}

#[test]
fn toc_blocks_match_old_rule() {
    let mut failures = Vec::new();
    let mut toc_cases = 0usize;
    for (case, _path) in &cases("parse") {
        let snap = read_json(&snap_root().join("parse").join(format!("{case}.json")));
        let input = input_of(case);
        let source = input["input"].as_str().expect("input text");
        let parsed = parse_document(source);
        let expected = toc_expected(case, source, &parsed);
        let blocks = collect_toc_blocks(&parsed.ast, source);
        let toc = build_toc(&parsed.ast, source);
        let actual = serde_json::json!({
            "outline": toc.outline,
            "blocks": blocks,
            "hasNav": toc.has_nav(),
        });
        let mut diffs = Vec::new();
        support::diff_values(&expected, &actual, "", 0, &mut diffs);
        if !diffs.is_empty() {
            failures.push(format!("[{case}] {diffs:?}"));
        }
        if !blocks.is_empty() {
            toc_cases += 1;
            // 与 parse 快照的 blocks[frontmatter/paragraph] 口径一致：TOC 块必须是顶层 paragraph 且源码切片为 [TOC]。
            for block in &blocks {
                let slice = fye_md_core::slice_utf16(source, block.from, block.to).unwrap_or("");
                assert!(
                    slice.trim().eq_ignore_ascii_case("[TOC]"),
                    "{case}: {slice:?}"
                );
            }
        }
        let _ = snap;
    }
    assert!(
        toc_cases >= 2,
        "应至少有 2 例含 [TOC]（all-syntax / all-syntax.min）；实际 {toc_cases}"
    );
    assert!(failures.is_empty(), "toc 差异：\n{}", failures.join("\n"));
    println!("toc: 25 例 0 diff（含 [TOC] 的用例 {toc_cases} 个）");
}

#[test]
fn search_matching_half() {
    let mut failures = Vec::new();
    let mut queries_total = 0usize;
    let mut hits_total = 0usize;
    let mut invalid_total = 0usize;
    for (case, path) in &cases("search") {
        let snap = read_json(path);
        let expected = &snap["expected"];
        let targets: Vec<SearchTarget> =
            serde_json::from_value(expected["targets"].clone()).expect("parse targets JSON");
        for query in expected["queries"].as_array().expect("queries") {
            let q = query["query"].as_str().unwrap();
            let options = &query["options"];
            let opts = FindOptions {
                case_sensitive: options["caseSensitive"].as_bool().unwrap_or(false),
                word: options["word"].as_bool().unwrap_or(false),
                regex: options["regex"].as_bool().unwrap_or(false),
            };
            let result = search_targets(&targets, q, &opts);
            let actual = serde_json::to_value(&result).expect("serialize result");
            let mut diffs = Vec::new();
            support::diff_values(&query["result"], &actual, "", 0, &mut diffs);
            if !diffs.is_empty() {
                failures.push(format!("[{case} q={q:?}] {diffs:?}"));
            }
            queries_total += 1;
            hits_total += result.hits.len();
            if result.invalid {
                invalid_total += 1;
            }
        }
    }
    assert!(
        failures.is_empty(),
        "search 差异（{} 条）：\n{}",
        failures.len(),
        failures.join("\n")
    );
    println!(
        "search: 25 例 × {queries_total} 查询 0 diff（hits={hits_total}，invalid={invalid_total}）"
    );
}

/// R4-2a：targets 抽取（旧仓 `collectSearchTargets` 的 Rust 对应）对 34 例 `search` 快照的
/// `expected.targets`（TS 生成）0 diff；`known-deviations` 保持 0。
#[test]
fn search_target_collection() {
    let deviations: Vec<Deviation> = known_deviations();
    let mut failures = Vec::new();
    let mut cases_total = 0usize;
    let mut targets_total = 0usize;
    for (case, path) in &cases("search") {
        let snap = read_json(path);
        let expected = &snap["expected"];
        let source = input_of(case)["input"]
            .as_str()
            .expect("inputs input text")
            .to_string();
        let parsed = parse_document(&source);
        let actual = collect_search_targets(&source, &parsed);
        let actual_value = serde_json::to_value(&actual).expect("serialize targets");
        let mut diffs = Vec::new();
        support::diff_values(&expected["targets"], &actual_value, "", 0, &mut diffs);
        for diff in &diffs {
            if !deviations
                .iter()
                .any(|deviation| support::is_known(deviation, "search", case, diff))
            {
                failures.push(format!("[{case}] {diff:?}"));
            }
        }
        cases_total += 1;
        targets_total += actual.len();
    }
    assert!(
        failures.is_empty(),
        "search targets 差异（{} 条；known-deviations={}）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n")
    );
    assert_eq!(cases_total, 34, "search 快照应为 34 例");
    println!(
        "search targets: {cases_total} 例（targets={targets_total}）0 diff（known-deviations={} 条）",
        deviations.len()
    );
}

/// R4-2a 端到端：Rust `collect_search_targets` 产出的 targets → Rust `search_targets` 对
/// `expected.queries`（34 × 7 = 238 条）0 diff——与 `search_matching_half`（TS targets 输入）并行，
/// 两条都 0 diff ⇒ Rust targets ≡ TS targets 且 Rust matching ≡ TS matching。
#[test]
fn search_targets_end_to_end() {
    let deviations: Vec<Deviation> = known_deviations();
    let mut failures = Vec::new();
    let mut queries_total = 0usize;
    let mut hits_total = 0usize;
    let mut invalid_total = 0usize;
    for (case, path) in &cases("search") {
        let snap = read_json(path);
        let expected = &snap["expected"];
        let source = input_of(case)["input"]
            .as_str()
            .expect("inputs input text")
            .to_string();
        let parsed = parse_document(&source);
        let targets = collect_search_targets(&source, &parsed);
        for query in expected["queries"].as_array().expect("queries") {
            let q = query["query"].as_str().unwrap();
            let options = &query["options"];
            let opts = FindOptions {
                case_sensitive: options["caseSensitive"].as_bool().unwrap_or(false),
                word: options["word"].as_bool().unwrap_or(false),
                regex: options["regex"].as_bool().unwrap_or(false),
            };
            let result = search_targets(&targets, q, &opts);
            let actual = serde_json::to_value(&result).expect("serialize result");
            let mut diffs = Vec::new();
            support::diff_values(&query["result"], &actual, "", 0, &mut diffs);
            for diff in &diffs {
                if !deviations
                    .iter()
                    .any(|deviation| support::is_known(deviation, "search", case, diff))
                {
                    failures.push(format!("[{case} q={q:?}] {diff:?}"));
                }
            }
            queries_total += 1;
            hits_total += result.hits.len();
            if result.invalid {
                invalid_total += 1;
            }
        }
    }
    assert!(
        failures.is_empty(),
        "search 端到端差异（{} 条；known-deviations={}）：\n{}",
        failures.len(),
        deviations.len(),
        failures.join("\n")
    );
    assert_eq!(queries_total, 238, "search 查询应为 34 × 7 = 238 条");
    println!(
        "search end-to-end: 34 例 × {queries_total} 查询 0 diff（hits={hits_total}，invalid={invalid_total}，known-deviations={} 条）",
        deviations.len()
    );
}
