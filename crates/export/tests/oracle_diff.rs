//! export oracle 差分测试（R2-4，Rust Core 2）。
//!
//! 读 `tests/oracle/snapshots/export/<case>.json`（旧 TS `exportHtml` 固定 profile 生成的规范 JSON 快照，
//! 见 `crates/md-core/docs/oracle-diff.md` §7.7）与 md-core 快照目录里的契约输入
//! （`inputs/<case>.json` 原文、`parse/<case>.json` AST、`outline/<case>.json` 标题 id/大纲、
//! `footnotes/<case>.json` 脚注索引），对比 `fye_export` 的渲染结果。
//!
//! 两路对比：
//! - **契约输入 → 渲染核心**（`render_with_input` + `compose_html`）：export 自身的 0 diff 验收
//!   （渲染核心按 mdast JSON 视图 + 显式上下文实现，不被 R2-1 解析器进度阻塞）；
//! - **端到端**（`export_html(原文, oracle_options)`）：md-core `parse_document` → 导出全链路。
//!   端到端差异若来自 md-core 解析/大纲/脚注（R2-1..R2-3 票），失败报告里带 `end-to-end:` 前缀区分。
//!
//! 差异白名单：`tests/oracle/known-deviations.json`（默认空；新增需 `ticket`+`approvedBy`）。
//! 本测试不静默跳过；失败时打印 `kind/case/jsonPath`、期望/实际片段，并把实际输出写到
//! `target/oracle-actual/export/<case>.json`。

mod support;

use std::collections::BTreeMap;

use fye_export::{
    CodeHighlighter, DiagramRenderer, ExportOptions, ExportWarningCode, ImageMode, MathRenderError,
    MathRenderer, RenderInput, ThemeMode, compose_html, escape_html, export_html,
    render_with_input,
};
use serde_json::{Value, json};

/// oracle 固定 profile 的 fake 数学渲染器（旧仓 `gen.oracle.test.ts` `FAKE_MATH` 同构）：
/// `<span class="oracle-math[ oracle-math--display]">escaped TeX</span>`。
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

/// fake 图表渲染器（旧仓 `FAKE_DIAGRAM`）：`<svg data-oracle-key="key">escaped code</svg>`。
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

/// fake 代码高亮器（旧仓 `FAKE_CODE`）：恒返回空串 → 走转义源码降级 + `CODE_HIGHLIGHT_FAILED`。
struct OracleCode;

impl CodeHighlighter for OracleCode {
    fn highlight(&self, _code: &str, _lang: &str) -> Result<String, String> {
        Ok(String::new())
    }
}

/// oracle 固定 profile 的选项：`theme=light`、`docPath=C:\docs\oracle.md`、`lang=zh-CN`、
/// fake math/diagram/code、无 `assetLoader`、无 `sanitize`（见 oracle-diff.md §7.7）。
fn oracle_options() -> ExportOptions {
    let mut options = ExportOptions::oracle_base();
    options.math = Some(Box::new(OracleMath));
    options.diagram = Some(Box::new(OracleDiagram));
    options.code = Some(Box::new(OracleCode));
    options
}

/// 单个 case 的对比上下文（从快照装配）。
struct CaseInputs {
    expected: Value,
    source: String,
    ast: Value,
    front_matter_title: Option<String>,
    heading_ids: BTreeMap<u32, String>,
    outline: Vec<fye_export::OutlineNode>,
    footnotes: fye_export::FootnoteIndex,
}

fn load_case(case: &str) -> CaseInputs {
    let export = support::read_json(&support::export_snapshots_dir().join(format!("{case}.json")));
    let expected = export
        .get("expected")
        .cloned()
        .unwrap_or_else(|| panic!("{case}: 快照缺少 expected"));
    if expected.get("ok").and_then(Value::as_bool) != Some(true) {
        panic!("{case}: 期望 ok:true（oracle profile 25 例全 ok）");
    }
    let md = support::md_snapshots_dir();
    let inputs = support::read_json(&md.join("inputs").join(format!("{case}.json")));
    let source = inputs
        .get("input")
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("{case}: inputs 缺少 input"))
        .to_string();
    let parse = support::read_json(&md.join("parse").join(format!("{case}.json")));
    let parse_expected = &parse["expected"];
    let ast = parse_expected["ast"].clone();
    if ast.get("type").and_then(Value::as_str) != Some("root") {
        panic!("{case}: parse 快照 AST 不是 root");
    }
    let front_matter_title = parse_expected["frontMatter"]["data"]["title"]
        .as_str()
        .map(str::to_string);
    let outline_snap = support::read_json(&md.join("outline").join(format!("{case}.json")));
    let heading_ids: BTreeMap<u32, String> = outline_snap["expected"]["headingIds"]
        .as_array()
        .unwrap_or_else(|| panic!("{case}: outline 快照缺少 headingIds"))
        .iter()
        .map(|pair| {
            let offset = pair[0]
                .as_u64()
                .unwrap_or_else(|| panic!("{case}: headingIds offset 非整数"))
                as u32;
            let id = pair[1]
                .as_str()
                .unwrap_or_else(|| panic!("{case}: headingIds id 非字符串"))
                .to_string();
            (offset, id)
        })
        .collect();
    let outline: Vec<fye_export::OutlineNode> =
        serde_json::from_value(outline_snap["expected"]["outline"].clone())
            .unwrap_or_else(|error| panic!("{case}: outline 快照无法反序列化：{error}"));
    let footnotes_snap = support::read_json(&md.join("footnotes").join(format!("{case}.json")));
    let footnotes: fye_export::FootnoteIndex = serde_json::from_value(
        footnotes_snap["expected"]["text"].clone(),
    )
    .unwrap_or_else(|error| panic!("{case}: footnotes 快照 text 路线无法反序列化：{error}"));
    CaseInputs {
        expected,
        source,
        ast,
        front_matter_title,
        heading_ids,
        outline,
        footnotes,
    }
}

/// 契约输入 → 渲染核心 → `{ok:true, value:{html, warnings, title}}`（与快照 `expected` 同形）。
fn render_from_contract(inputs: &CaseInputs) -> Value {
    let options = oracle_options();
    let input = RenderInput {
        ast: &inputs.ast,
        source: &inputs.source,
        front_matter_title: inputs.front_matter_title.as_deref(),
        heading_ids: &inputs.heading_ids,
        outline: &inputs.outline,
        footnotes: &inputs.footnotes,
    };
    match render_with_input(&input, &options) {
        Ok(doc) => {
            let html = compose_html(&doc, ThemeMode::Light, Default::default());
            json!({
                "ok": true,
                "value": { "html": html, "warnings": doc.warnings, "title": doc.meta.title }
            })
        }
        Err(error) => json!({
            "ok": false,
            "code": error.code,
            "message": error.message
        }),
    }
}

/// 单 case 的差分判定：返回未被白名单覆盖的首个差异（`None` = 0 diff 或被登记）。
fn check_case(
    case: &str,
    expected: &Value,
    actual: &Value,
    deviations: &[support::Deviation],
    route: &str,
) -> Option<support::FirstDiff> {
    let diff = support::first_diff(expected, actual, "$")?;
    if support::allows(deviations, "export", case, &diff.path) {
        return None;
    }
    support::write_actual(route, case, actual);
    Some(diff)
}

/// 收集所有 case 的契约输入 0 diff 结果；返回 (对比数, 失败报告)。
fn compare_contract_route(
    cases: &[(String, std::path::PathBuf)],
    deviations: &[support::Deviation],
) -> (usize, Vec<String>) {
    let mut failures = Vec::new();
    for (case, _) in cases {
        let inputs = load_case(case);
        let actual = render_from_contract(&inputs);
        if let Some(diff) = check_case(case, &inputs.expected, &actual, deviations, "export") {
            failures.push(format!("export/{case} (contract): {diff}"));
        }
    }
    (cases.len(), failures)
}

#[test]
fn known_deviations_are_valid_and_default_empty() {
    let deviations = support::load_known_deviations()
        .unwrap_or_else(|error| panic!("known-deviations.json 非法：{error}"));
    // 默认空：新增条目必须带 ticket + approvedBy 并经 Lead/Architect 批准。
    eprintln!("known-deviations: {} 条", deviations.len());
}

#[test]
fn fixture_basic_zero_diff() {
    let cases = support::export_cases();
    assert!(
        cases.iter().any(|(case, _)| case == "fixture-basic"),
        "缺少 fixture-basic 快照"
    );
    let deviations = support::load_known_deviations().expect("known-deviations.json");
    let inputs = load_case("fixture-basic");
    let actual = render_from_contract(&inputs);
    if let Some(diff) = check_case(
        "fixture-basic",
        &inputs.expected,
        &actual,
        &deviations,
        "export",
    ) {
        panic!(
            "fixture-basic 契约输入 0 diff 失败：{diff}\nactual 已写 target/oracle-actual/export/fixture-basic.json"
        );
    }
    // 端到端（parse_document → 导出）同样 0 diff（R2-1 已落；差异先查 md-core，不进 export 白名单）。
    let e2e = e2e_actual(&inputs.source);
    if let Some(diff) = check_case(
        "fixture-basic",
        &inputs.expected,
        &e2e,
        &deviations,
        "export-e2e",
    ) {
        panic!("fixture-basic 端到端 0 diff 失败：{diff}");
    }
}

fn e2e_actual(source: &str) -> Value {
    let options = oracle_options();
    match export_html(source, &options) {
        fye_export::ExportResult::Ok { value, .. } => json!({
            "ok": true,
            "value": { "html": value.html, "warnings": value.warnings, "title": value.title }
        }),
        fye_export::ExportResult::Err { code, message, .. } => {
            json!({ "ok": false, "code": code, "message": message })
        }
    }
}

#[test]
fn export_contract_route_matches_all_snapshots() {
    let cases = support::export_cases();
    // R2-5 追加 9 个边界夹具（25 → 34）；下限仍是 25 例基线，不缩。
    assert!(
        cases.len() >= 25,
        "export 快照至少 25 例（oracle-diff.md §7.7），实际 {}",
        cases.len()
    );
    let deviations = support::load_known_deviations().expect("known-deviations.json");
    let (compared, failures) = compare_contract_route(&cases, &deviations);
    eprintln!(
        "export contract route: compared={compared} known_deviations={} mismatches={}",
        deviations.len(),
        failures.len()
    );
    assert!(
        failures.is_empty(),
        "export 契约输入差分 {} 例（快照不可改；差异只修 Rust 或进经批准的 known-deviations.json）：\n{}",
        failures.len(),
        failures.join("\n")
    );
}

#[test]
fn export_e2e_route_matches_all_snapshots() {
    // 端到端：md-core `parse_document` → `heading_ids`/`build_outline`/`build_footnotes_from_text` →
    // `fye_export::export_html`（`compose_html` 全链路）。25 例 0 diff（R2-1 parse + R2-4 export 同绿）；
    // 若未来 md-core 变更导致端到端差异，先查 R2-1..R2-3，不把差异塞进 export 白名单。
    let cases = support::export_cases();
    // R2-5 追加 9 个边界夹具（25 → 34）；下限仍是 25 例基线，不缩。
    assert!(
        cases.len() >= 25,
        "export 快照至少 25 例（oracle-diff.md §7.7），实际 {}",
        cases.len()
    );
    let deviations = support::load_known_deviations().expect("known-deviations.json");
    let mut diffs = Vec::new();
    for (case, _) in &cases {
        let inputs = load_case(case);
        let actual = e2e_actual(&inputs.source);
        if let Some(diff) = check_case(case, &inputs.expected, &actual, &deviations, "export-e2e") {
            diffs.push(format!("export/{case} (e2e): {diff}"));
        }
    }
    eprintln!(
        "export e2e route: compared={} diffs={} known_deviations={}",
        cases.len(),
        diffs.len(),
        deviations.len()
    );
    assert!(
        diffs.is_empty(),
        "export 端到端（parse_document → export_html）差分 {} 例：\n{}",
        diffs.len(),
        diffs.join("\n")
    );
}

#[test]
fn oracle_profile_constants_are_locked() {
    // profile 字面量（oracle-diff.md §7.7）：改 profile 必须重生成快照并更新文档。
    let options = oracle_options();
    assert_eq!(options.theme.mode, ThemeMode::Light);
    assert_eq!(options.theme.id, "light");
    assert_eq!(options.doc_path, "C:\\docs\\oracle.md");
    assert_eq!(options.lang.as_deref(), Some("zh-CN"));
    assert!(options.asset_loader.is_none());
    assert!(options.sanitize.is_none());
    assert_eq!(options.image_mode, ImageMode::Embed);
    assert!(!options.print);
    // 快照 profile 与实现一致。
    let export = support::read_json(&support::export_snapshots_dir().join("fixture-basic.json"));
    let profile = &export["profile"];
    assert_eq!(profile["theme"], "light");
    assert_eq!(profile["docPath"], "C:\\docs\\oracle.md");
    assert_eq!(profile["lang"], "zh-CN");
    assert_eq!(profile["math"], "fake-span");
    assert_eq!(profile["diagram"], "fake-svg");
    assert_eq!(profile["code"], "fake-empty-fallback");
    assert_eq!(profile["assetLoader"], "none");
    assert_eq!(profile["sanitize"], "none");
}

#[test]
fn fake_renderers_match_oracle_profile_shapes() {
    // 固定 profile 的 fake 渲染器形状（gen.oracle.test.ts 的 FAKE_* 同构）：oracle 差分的前提。
    struct Holder {
        math: OracleMath,
        diagram: OracleDiagram,
        code: OracleCode,
    }
    let holder = Holder {
        math: OracleMath,
        diagram: OracleDiagram,
        code: OracleCode,
    };
    assert_eq!(
        holder.math.render_to_string("a<b", false).unwrap(),
        "<span class=\"oracle-math\">a&lt;b</span>"
    );
    assert_eq!(
        holder.math.render_to_string("x", true).unwrap(),
        "<span class=\"oracle-math oracle-math--display\">x</span>"
    );
    assert_eq!(
        holder
            .diagram
            .render("a-->b", "mermaid:light:abc", &BTreeMap::new())
            .unwrap(),
        "<svg data-oracle-key=\"mermaid:light:abc\">a--&gt;b</svg>"
    );
    assert_eq!(holder.code.highlight("x", "js").unwrap(), "");
    // 告警码字面（旧仓 ExportWarningCode 逐字）。
    let literal = serde_json::to_string(&ExportWarningCode::CodeHighlightFailed).unwrap();
    assert_eq!(literal, "\"CODE_HIGHLIGHT_FAILED\"");
    for (code, literal) in [
        (ExportWarningCode::ImageNotEmbedded, "IMAGE_NOT_EMBEDDED"),
        (ExportWarningCode::ImageTooLarge, "IMAGE_TOO_LARGE"),
        (
            ExportWarningCode::CssAssetNotEmbedded,
            "CSS_ASSET_NOT_EMBEDDED",
        ),
        (ExportWarningCode::DiagramFailed, "DIAGRAM_FAILED"),
        (ExportWarningCode::DiagramTimeout, "DIAGRAM_TIMEOUT"),
        (
            ExportWarningCode::CodeHighlightFailed,
            "CODE_HIGHLIGHT_FAILED",
        ),
        (ExportWarningCode::HtmlBlockDropped, "HTML_BLOCK_DROPPED"),
        (ExportWarningCode::HeadingIdMissing, "HEADING_ID_MISSING"),
        (ExportWarningCode::FootnoteMissing, "FOOTNOTE_MISSING"),
        (ExportWarningCode::FootnoteDuplicate, "FOOTNOTE_DUPLICATE"),
    ] {
        assert_eq!(
            serde_json::to_string(&code).unwrap(),
            format!("\"{literal}\"")
        );
    }
    // label 归一化与 md-core 同一套规则。
    assert_eq!(
        fye_export::text::normalize_link_label("  Note\tA "),
        "NOTE A"
    );
}

#[test]
fn missing_snapshot_fails_loudly() {
    // 快照缺失即失败（不跳过、不伪造绿）：`load_case` 读不到会 panic。
    let missing = std::panic::catch_unwind(|| {
        support::read_json(&support::export_snapshots_dir().join("__no_such_case__.json"))
    });
    assert!(missing.is_err(), "缺失快照必须 panic 失败");
}
