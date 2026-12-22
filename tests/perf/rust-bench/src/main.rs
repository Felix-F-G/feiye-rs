//! R2-6 性能基线：Rust core（`fye-md-core` + `fye-export`）vs 旧 TS 基线（`tests/perf/ts-baseline.perf.test.ts`）。
//!
//! 同一份大文档（`tests/perf/large-doc.md`，300 节）+ 同一批 34 例 oracle 输入；每个操作
//! 先 warmup 再计时 N 次，报 min/median/mean（ms）。只记读数、不设脆性断言。
//!
//! 运行（工作区根，release；`--out` 写读数 JSON，stdout 也打印）：
//!   cargo run --release --manifest-path tests/perf/rust-bench/Cargo.toml -- \
//!     --out tests/perf/readings/rust.json
//! 环境变量：`FEIYE_PERF_N`（默认 50）、`FEIYE_PERF_WARMUP`（默认 10）。
//!
//! 独立 crate（`[workspace]` 空表）：不加入根 workspace（根 Cargo.toml 属 Rust Host/Platform 写区），
//! 不新增重依赖（只用 md-core/export 已有依赖 + serde_json）。

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::hint::black_box;
use std::path::{Path, PathBuf};
use std::time::Instant;

use fye_export::{
    compose_html, context_from_parsed, escape_html, export_html, render_with_input,
    CodeHighlighter, ComposeHtmlOptions, DiagramRenderer, ExportOptions, ExportResult,
    MathRenderError, MathRenderer, RenderInput, ThemeMode,
};
use fye_md_core::{
    build_footnotes, build_footnotes_from_text, build_link_references, build_outline, build_toc,
    collect_link_definitions, collect_toc_blocks, heading_ids, parse_document, search_targets,
    utf16_len, FindOptions, SearchTarget,
};
use serde_json::{json, Map, Value};

/// oracle profile 的 fake 数学渲染器（与 export oracle 差分同一形状）。
struct OracleMath;

impl MathRenderer for OracleMath {
    fn render_to_string(&self, tex: &str, display_mode: bool) -> Result<String, MathRenderError> {
        Ok(format!(
            "<span class=\"oracle-math{}\">{}</span>",
            if display_mode {
                " oracle-math--display"
            } else {
                ""
            },
            escape_html(tex)
        ))
    }
}

/// oracle profile 的 fake 图表渲染器。
struct OracleDiagram;

impl DiagramRenderer for OracleDiagram {
    fn render(
        &self,
        code: &str,
        key: &str,
        _theme_variables: &BTreeMap<String, String>,
    ) -> Result<String, String> {
        Ok(format!(
            "<svg data-oracle-key=\"{}\">{}</svg>",
            escape_html(key),
            escape_html(code)
        ))
    }
}

/// oracle profile 的 fake 代码高亮器（恒返回空串 → 走转义源码降级）。
struct OracleCode;

impl CodeHighlighter for OracleCode {
    fn highlight(&self, _code: &str, _lang: &str) -> Result<String, String> {
        Ok(String::new())
    }
}

/// oracle profile 的导出选项：theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN、fake math/diagram/code。
fn oracle_options() -> ExportOptions {
    let mut options = ExportOptions::oracle_base();
    options.math = Some(Box::new(OracleMath));
    options.diagram = Some(Box::new(OracleDiagram));
    options.code = Some(Box::new(OracleCode));
    options
}

struct Case {
    name: String,
    source: String,
}

struct SearchCase {
    targets: Vec<SearchTarget>,
    queries: Vec<(String, FindOptions)>,
}

fn read_json(path: &Path) -> Value {
    let text =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("parse {}: {error}", path.display()))
}

fn workspace_root() -> PathBuf {
    // tests/perf/rust-bench → 工作区根 feiye-rs
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..")
}

fn load_cases(root: &Path) -> Vec<Case> {
    let dir = root.join("crates/md-core/tests/oracle/snapshots/inputs");
    let mut names: Vec<String> = fs::read_dir(&dir)
        .unwrap_or_else(|error| panic!("read_dir {}: {error}", dir.display()))
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let path = entry.path();
            Some(path.file_stem()?.to_str()?.to_string())
        })
        .collect();
    names.sort();
    names
        .into_iter()
        .map(|name| {
            let snap = read_json(&dir.join(format!("{name}.json")));
            let source = snap["input"]
                .as_str()
                .unwrap_or_else(|| panic!("{name}: inputs 缺少 input"))
                .to_string();
            Case { name, source }
        })
        .collect()
}

fn load_search_cases(root: &Path, cases: &[Case]) -> Vec<SearchCase> {
    let dir = root.join("crates/md-core/tests/oracle/snapshots/search");
    cases
        .iter()
        .map(|case| {
            let snap = read_json(&dir.join(format!("{}.json", case.name)));
            let expected = &snap["expected"];
            let targets: Vec<SearchTarget> = serde_json::from_value(expected["targets"].clone())
                .unwrap_or_else(|error| panic!("{}: targets 反序列化失败：{error}", case.name));
            let queries = expected["queries"]
                .as_array()
                .unwrap_or_else(|| panic!("{}: 缺少 queries", case.name))
                .iter()
                .map(|query| {
                    let text = query["query"]
                        .as_str()
                        .unwrap_or_else(|| panic!("{}: query 非字符串", case.name))
                        .to_string();
                    let options = &query["options"];
                    let opts = FindOptions {
                        regex: options["regex"].as_bool().unwrap_or(false),
                        word: options["word"].as_bool().unwrap_or(false),
                        case_sensitive: options["caseSensitive"].as_bool().unwrap_or(false),
                    };
                    (text, opts)
                })
                .collect();
            SearchCase { targets, queries }
        })
        .collect()
}

fn round4(value: f64) -> f64 {
    (value * 10_000.0).round() / 10_000.0
}

/// 测一个操作：warmup 次不计时 + N 次计时（ms）；返回 min/median/mean。
fn measure<F: FnMut() -> usize>(warmup: usize, n: usize, mut run: F) -> Value {
    for _ in 0..warmup {
        black_box(run());
    }
    let mut samples: Vec<f64> = Vec::with_capacity(n);
    for _ in 0..n {
        let start = Instant::now();
        let out = run();
        let elapsed = start.elapsed();
        black_box(out);
        samples.push(elapsed.as_secs_f64() * 1000.0);
    }
    let mut sorted = samples.clone();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let min = sorted[0];
    let median = if sorted.len() % 2 == 1 {
        sorted[sorted.len() / 2]
    } else {
        (sorted[sorted.len() / 2 - 1] + sorted[sorted.len() / 2]) / 2.0
    };
    let mean = samples.iter().sum::<f64>() / samples.len() as f64;
    json!({
        "minMs": round4(min),
        "medianMs": round4(median),
        "meanMs": round4(mean),
    })
}

fn env_usize(name: &str, default: usize) -> usize {
    env::var(name)
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(default)
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut out_path: Option<PathBuf> = None;
    let mut index = 0usize;
    while index < args.len() {
        if args[index] == "--out" {
            out_path = args.get(index + 1).map(PathBuf::from);
            index += 2;
        } else {
            panic!("未知参数：{}（只支持 --out <path>）", args[index]);
        }
    }
    let warmup = env_usize("FEIYE_PERF_WARMUP", 10);
    let n = env_usize("FEIYE_PERF_N", 50).max(1);
    let root = workspace_root();
    let options = oracle_options();

    // —— 大文档 ——
    let big_path = root.join("tests/perf/large-doc.md");
    let big = fs::read_to_string(&big_path)
        .unwrap_or_else(|error| panic!("read {}: {error}", big_path.display()));
    let big_parsed = parse_document(&big);
    let big_ast = &big_parsed.ast;
    let big_ids = heading_ids(big_ast);
    let big_footnotes = build_footnotes_from_text(&big);
    let big_toc = build_toc(big_ast, &big);
    let big_export = match export_html(&big, &options) {
        ExportResult::Ok { value, .. } => value,
        ExportResult::Err { code, message, .. } => {
            panic!("大文档 export_html 失败：{code:?}: {message}")
        }
    };
    if let Ok(path) = env::var("FEIYE_PERF_DUMP_HTML") {
        fs::write(&path, &big_export.html).unwrap_or_else(|error| panic!("write {path}: {error}"));
    }
    let big_results = {
        let mut results = Map::new();
        results.insert(
            "parse".to_string(),
            measure(warmup, n, || {
                let parsed = parse_document(&big);
                parsed.ast.children.len() + parsed.blocks.len()
            }),
        );
        results.insert(
            "outline".to_string(),
            measure(warmup, n, || build_outline(big_ast).len()),
        );
        results.insert(
            "headingIds".to_string(),
            measure(warmup, n, || heading_ids(big_ast).len()),
        );
        results.insert(
            "buildToc".to_string(),
            measure(warmup, n, || {
                let toc = build_toc(big_ast, &big);
                toc.outline.len() + toc.blocks.len()
            }),
        );
        results.insert(
            "footnotesFromText".to_string(),
            measure(warmup, n, || build_footnotes_from_text(&big).refs.len()),
        );
        results.insert(
            "footnotesAst".to_string(),
            measure(warmup, n, || {
                build_footnotes(big_ast, Some(&big)).refs.len()
            }),
        );
        results.insert(
            "exportHtml".to_string(),
            measure(warmup, n, || match export_html(&big, &options) {
                ExportResult::Ok { value, .. } => value.html.len(),
                ExportResult::Err { .. } => 0,
            }),
        );
        Value::Object(results)
    };

    // 可选诊断：`FEIYE_PERF_PHASE=1` 时打印大文档各公开子步骤单次耗时（定位瓶颈；不写读数）。
    if env::var("FEIYE_PERF_PHASE").is_ok() {
        let timed = |label: &str, run: &mut dyn FnMut()| {
            let start = Instant::now();
            run();
            eprintln!(
                "phase {label}: {:.3} ms",
                start.elapsed().as_secs_f64() * 1000.0
            );
        };
        timed("parse_document", &mut || {
            black_box(parse_document(&big));
        });
        timed("build_outline", &mut || {
            black_box(build_outline(big_ast));
        });
        timed("heading_ids", &mut || {
            black_box(heading_ids(big_ast));
        });
        timed("collect_toc_blocks", &mut || {
            black_box(collect_toc_blocks(big_ast, &big));
        });
        timed("build_footnotes_from_text", &mut || {
            black_box(build_footnotes_from_text(&big));
        });
        timed("build_footnotes(ast)", &mut || {
            black_box(build_footnotes(big_ast, Some(&big)));
        });
        timed("collect_link_definitions", &mut || {
            black_box(collect_link_definitions(big_ast));
        });
        timed("build_link_references", &mut || {
            black_box(build_link_references(big_ast));
        });
        timed("document_to_json", &mut || {
            black_box(fye_export::document_to_json(&big_parsed.ast).expect("document_to_json"));
        });
        timed("context_from_parsed", &mut || {
            black_box(context_from_parsed(&big_parsed).expect("context_from_parsed"));
        });
        let (ast_json, ids, outline, footnotes, title) =
            context_from_parsed(&big_parsed).expect("context_from_parsed");
        let input = RenderInput {
            ast: &ast_json,
            source: &big,
            front_matter_title: title.as_deref(),
            heading_ids: &ids,
            outline: &outline,
            footnotes: &footnotes,
        };
        let mut rendered = None;
        timed("render_with_input", &mut || {
            rendered = Some(render_with_input(&input, &options).expect("render"));
        });
        if let Some(doc) = &rendered {
            timed("compose_html", &mut || {
                black_box(compose_html(
                    doc,
                    ThemeMode::Light,
                    ComposeHtmlOptions::default(),
                ));
            });
        }
    }

    // —— 34 例 oracle 输入 ——
    let cases = load_cases(&root);
    let search_cases = load_search_cases(&root, &cases);
    let parsed: Vec<fye_md_core::ParsedDocument> = cases
        .iter()
        .map(|case| parse_document(&case.source))
        .collect();
    let asts: Vec<&fye_md_core::Document> = parsed.iter().map(|parsed| &parsed.ast).collect();
    let queries_total: usize = search_cases.iter().map(|case| case.queries.len()).sum();

    let mut case_export_ok = 0usize;
    let mut case_export_warnings = 0usize;
    let mut case_export_html_bytes = 0usize;
    let mut case_export_html_utf16 = 0usize;
    for case in &cases {
        match export_html(&case.source, &options) {
            ExportResult::Ok { value, .. } => {
                case_export_ok += 1;
                case_export_warnings += value.warnings.len();
                case_export_html_bytes += value.html.len();
                case_export_html_utf16 += utf16_len(&value.html) as usize;
            }
            ExportResult::Err { code, message, .. } => {
                panic!("{}: export_html 失败：{code:?}: {message}", case.name)
            }
        }
    }
    let mut search_hits = 0usize;
    for search_case in &search_cases {
        for (query, opts) in &search_case.queries {
            search_hits += search_targets(&search_case.targets, query, opts).hits.len();
        }
    }

    let case_results = {
        let mut results = Map::new();
        results.insert(
            "parse".to_string(),
            measure(warmup, n, || {
                cases
                    .iter()
                    .map(|case| {
                        let parsed = parse_document(&case.source);
                        parsed.ast.children.len() + parsed.blocks.len()
                    })
                    .sum()
            }),
        );
        results.insert(
            "outline".to_string(),
            measure(warmup, n, || {
                asts.iter().map(|ast| build_outline(ast).len()).sum()
            }),
        );
        results.insert(
            "headingIds".to_string(),
            measure(warmup, n, || {
                asts.iter().map(|ast| heading_ids(ast).len()).sum()
            }),
        );
        results.insert(
            "buildToc".to_string(),
            measure(warmup, n, || {
                asts.iter()
                    .zip(&cases)
                    .map(|(ast, case)| {
                        let toc = build_toc(ast, &case.source);
                        toc.outline.len() + toc.blocks.len()
                    })
                    .sum()
            }),
        );
        results.insert(
            "footnotesFromText".to_string(),
            measure(warmup, n, || {
                cases
                    .iter()
                    .map(|case| build_footnotes_from_text(&case.source).refs.len())
                    .sum()
            }),
        );
        results.insert(
            "footnotesAst".to_string(),
            measure(warmup, n, || {
                asts.iter()
                    .zip(&cases)
                    .map(|(ast, case)| build_footnotes(ast, Some(&case.source)).refs.len())
                    .sum()
            }),
        );
        results.insert(
            "searchTargets".to_string(),
            measure(warmup, n, || {
                let mut acc = 0usize;
                for search_case in &search_cases {
                    for (query, opts) in &search_case.queries {
                        acc += search_targets(&search_case.targets, query, opts).hits.len();
                    }
                }
                acc
            }),
        );
        results.insert(
            "exportHtml".to_string(),
            measure(warmup, n, || {
                cases
                    .iter()
                    .map(|case| match export_html(&case.source, &options) {
                        ExportResult::Ok { value, .. } => value.html.len(),
                        ExportResult::Err { .. } => 0,
                    })
                    .sum()
            }),
        );
        Value::Object(results)
    };

    let report = json!({
        "generatedBy": "tests/perf/rust-bench (release)",
        "n": n,
        "warmup": warmup,
        "bigDoc": {
            "path": "tests/perf/large-doc.md",
            "bytes": big.len(),
            "utf16Len": utf16_len(&big),
            "blocks": big_parsed.blocks.len(),
            "headings": big_ids.len(),
            "tocBlocks": big_toc.blocks.len(),
            "footnoteRefs": big_footnotes.refs.len(),
            "exportHtmlBytes": big_export.html.len(),
            "exportHtmlUtf16": utf16_len(&big_export.html),
            "exportWarnings": big_export.warnings.len(),
        },
        "cases": {
            "count": cases.len(),
            "inputBytes": cases.iter().map(|case| case.source.len()).sum::<usize>(),
            "searchQueries": queries_total,
            "exportOk": case_export_ok,
            "exportWarnings": case_export_warnings,
            "exportHtmlBytes": case_export_html_bytes,
            "exportHtmlUtf16": case_export_html_utf16,
            "searchHits": search_hits,
        },
        "results": {
            "bigDoc": big_results,
            "cases": case_results,
        },
    });

    let text = format!(
        "{}\n",
        serde_json::to_string_pretty(&report).expect("serialize report")
    );
    if let Some(path) = out_path {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .unwrap_or_else(|error| panic!("create {}: {error}", parent.display()));
        }
        fs::write(&path, &text).unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
        println!("wrote {}", path.display());
    } else {
        print!("{text}");
    }
}
