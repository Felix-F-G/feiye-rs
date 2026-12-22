//! oracle 差分测试支撑（R2-1，Rust Core）：快照读取、结构深比较、差异报告、白名单校验。
//!
//! 口径见 `crates/md-core/docs/oracle-diff.md`：
//! - 结构深比较：对象键集合相同（键序无关）、数组顺序敏感、字符串精确、数字按数值；
//! - 差异路径：`$.children[0].position.start.offset` 形式；缺失/多余键分别报 `MISSING`/`EXTRA`；
//! - `known-deviations.json`：`{schemaVersion:1, deviations:[{kind, case, jsonPath?, reason, ticket, approvedBy}]}`；
//!   每条必须有非空 `ticket` 与 `approvedBy`（须含 `Lead` 或 `Architect`）；无第三种「跳过」；
//! - 差异报告写到 `target/oracle-actual/<kind>/<case>.json`（便于复核；不改快照）。

#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;

pub mod prop;

/// 快照根：`crates/md-core/tests/oracle/snapshots`。
pub fn snap_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/oracle/snapshots")
}

/// 读取 JSON 文件（失败即 panic，带路径）。
pub fn read_json(path: &Path) -> Value {
    let text =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("parse {}: {error}", path.display()))
}

/// 枚举某 kind 下的快照 `(case, path)`（按 case 排序）。
pub fn cases(kind: &str) -> Vec<(String, PathBuf)> {
    let dir = snap_root().join(kind);
    let mut out: Vec<(String, PathBuf)> = fs::read_dir(&dir)
        .unwrap_or_else(|error| panic!("read_dir {}: {error}", dir.display()))
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| {
            let path = entry.path();
            let name = path
                .file_name()?
                .to_str()?
                .strip_suffix(".json")?
                .to_string();
            Some((name, path))
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// 某 case 的输入快照（`inputs/<case>.json`）。
pub fn input_of(case: &str) -> Value {
    read_json(&snap_root().join("inputs").join(format!("{case}.json")))
}

/// 差异（JSON 路径 + 期望/实际片段）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Diff {
    pub path: String,
    pub expected: String,
    pub actual: String,
}

/// 白名单条目（`known-deviations.json`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deviation {
    pub kind: String,
    pub case: String,
    pub json_path: Option<String>,
    pub reason: String,
    pub ticket: String,
    pub approved_by: String,
}

/// `known-deviations.json` 的路径（md-core）。
pub fn known_deviations_path() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/oracle/known-deviations.json")
}

/// 校验 `known-deviations.json` 的 JSON 值；不合法返回 `Err`（测试应判红，不许静默放宽）。
///
/// 校验：`schemaVersion == 1`；`deviations` 为数组；每条 `kind` 非空、`case` 非空、`reason` 非空、
/// `ticket` 非空、`approvedBy` 非空且含 `Lead` 或 `Architect`；`jsonPath`（若有）非空字符串。
/// `kind`/`case` 的具体取值由各 crate 的消费方语义决定（md-core 用 `parse`/`outline`/...）。
pub fn validate_deviations_value(value: &Value) -> Result<Vec<Deviation>, String> {
    if value.get("schemaVersion").and_then(Value::as_u64) != Some(1) {
        return Err(format!(
            "known-deviations.json: schemaVersion 必须为 1，实际 {:?}",
            value.get("schemaVersion")
        ));
    }
    let Some(items) = value.get("deviations").and_then(Value::as_array) else {
        return Err("known-deviations.json: 缺少 deviations 数组".to_string());
    };
    let mut out = Vec::with_capacity(items.len());
    for (index, item) in items.iter().enumerate() {
        let field = |name: &str| -> Result<String, String> {
            let Some(text) = item.get(name).and_then(Value::as_str) else {
                return Err(format!(
                    "known-deviations.json: deviations[{index}] 缺少字符串字段 {name}"
                ));
            };
            if text.trim().is_empty() {
                return Err(format!(
                    "known-deviations.json: deviations[{index}].{name} 不能为空"
                ));
            }
            Ok(text.to_string())
        };
        let kind = field("kind")?;
        let case = field("case")?;
        let reason = field("reason")?;
        let ticket = field("ticket")?;
        let approved_by = field("approvedBy")?;
        if !(approved_by.contains("Lead") || approved_by.contains("Architect")) {
            return Err(format!(
                "known-deviations.json: deviations[{index}].approvedBy 须含 Lead 或 Architect，实际 {approved_by:?}"
            ));
        }
        let json_path = match item.get("jsonPath") {
            None | Some(Value::Null) => None,
            Some(Value::String(path)) if !path.trim().is_empty() => Some(path.clone()),
            Some(other) => {
                return Err(format!(
                    "known-deviations.json: deviations[{index}].jsonPath 必须是非空字符串，实际 {other}"
                ));
            }
        };
        out.push(Deviation {
            kind,
            case,
            json_path,
            reason,
            ticket,
            approved_by,
        });
    }
    Ok(out)
}

/// 读取并校验 `known-deviations.json`；格式/审批不合法即 panic（不允许静默放宽）。
pub fn known_deviations() -> Vec<Deviation> {
    let path = known_deviations_path();
    if !path.exists() {
        return Vec::new();
    }
    let value = read_json(&path);
    validate_deviations_value(&value).unwrap_or_else(|error| panic!("{error}"))
}

/// 判断某条差异是否被白名单覆盖（kind + case + 可选 jsonPath 前缀）。
pub fn is_known(deviation: &Deviation, kind: &str, case: &str, diff: &Diff) -> bool {
    if deviation.kind != kind || deviation.case != case {
        return false;
    }
    match &deviation.json_path {
        None => true,
        Some(prefix) => {
            diff.path == *prefix
                || diff.path.starts_with(&format!("{prefix}."))
                || diff.path.starts_with(&format!("{prefix}["))
        }
    }
}

/// 数值相等（整数/浮点按数值；规避 JS 与 Rust 浮点格式化差异）。
fn numbers_equal(a: &serde_json::Number, b: &serde_json::Number) -> bool {
    if let (Some(x), Some(y)) = (a.as_i64(), b.as_i64()) {
        return x == y;
    }
    if let (Some(x), Some(y)) = (a.as_u64(), b.as_u64()) {
        return x == y;
    }
    match (a.as_f64(), b.as_f64()) {
        (Some(x), Some(y)) => x == y,
        _ => false,
    }
}

/// 结构深比较，收集全部差异（最多 `limit` 条；`limit` = 0 表示不限）。
pub fn diff_values(
    expected: &Value,
    actual: &Value,
    path: &str,
    limit: usize,
    out: &mut Vec<Diff>,
) {
    if limit > 0 && out.len() >= limit {
        return;
    }
    match (expected, actual) {
        (Value::Object(e), Value::Object(a)) => {
            let mut keys: Vec<&String> = e.keys().chain(a.keys()).collect();
            keys.sort();
            keys.dedup();
            for key in keys {
                let next = if path.is_empty() {
                    format!("$.{key}")
                } else {
                    format!("{path}.{key}")
                };
                match (e.get(key), a.get(key)) {
                    (Some(ev), Some(av)) => diff_values(ev, av, &next, limit, out),
                    (Some(ev), None) => out.push(Diff {
                        path: next,
                        expected: short(ev),
                        actual: "<missing>".into(),
                    }),
                    (None, Some(av)) => out.push(Diff {
                        path: next,
                        expected: "<missing>".into(),
                        actual: short(av),
                    }),
                    _ => {}
                }
                if limit > 0 && out.len() >= limit {
                    return;
                }
            }
        }
        (Value::Array(e), Value::Array(a)) => {
            if e.len() != a.len() {
                out.push(Diff {
                    path: format!("{path}.length"),
                    expected: e.len().to_string(),
                    actual: a.len().to_string(),
                });
            }
            for (index, (ev, av)) in e.iter().zip(a.iter()).enumerate() {
                diff_values(ev, av, &format!("{path}[{index}]"), limit, out);
                if limit > 0 && out.len() >= limit {
                    return;
                }
            }
        }
        (Value::Number(e), Value::Number(a)) => {
            if !numbers_equal(e, a) {
                out.push(Diff {
                    path: path.to_string(),
                    expected: e.to_string(),
                    actual: a.to_string(),
                });
            }
        }
        _ => {
            if expected != actual {
                out.push(Diff {
                    path: path.to_string(),
                    expected: short(expected),
                    actual: short(actual),
                });
            }
        }
    }
}

fn short(value: &Value) -> String {
    let text = value.to_string();
    if text.chars().count() > 160 {
        let head: String = text.chars().take(160).collect();
        format!("{head}…")
    } else {
        text
    }
}

/// 写实际输出到 `target/oracle-actual/<kind>/<case>.json`（规范 JSON：键序由 BTreeMap 排序、2 空格缩进）。
pub fn write_actual(kind: &str, case: &str, actual: &Value) {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../target/oracle-actual")
        .join(kind);
    let _ = fs::create_dir_all(&dir);
    let path = dir.join(format!("{case}.json"));
    let mut text = serde_json::to_string_pretty(actual).unwrap_or_else(|_| actual.to_string());
    text.push('\n');
    let _ = fs::write(path, text);
}

/// 对一批 case 做差分并返回失败摘要（按白名单过滤；未登记差异才计入失败）。
///
/// `kind` = 快照 kind；`actual_of` 返回 `(期望结构, 实际结构)`；`compare` 为 true 时打印并写实际输出。
pub fn run_kind(
    kind: &str,
    deviations: &[Deviation],
    mut actual_of: impl FnMut(&str, &Value) -> Value,
    max_report: usize,
) -> Vec<String> {
    let mut failures: Vec<String> = Vec::new();
    let mut known_hits = 0usize;
    let cases = cases(kind);
    assert!(!cases.is_empty(), "no {kind} snapshots");
    for (case, path) in &cases {
        let snap = read_json(path);
        let input = input_of(case);
        let actual = actual_of(case, &input);
        let expected = &snap["expected"];
        let mut diffs = Vec::new();
        diff_values(expected, &actual, "", 0, &mut diffs);
        let unexpected: Vec<&Diff> = diffs
            .iter()
            .filter(|diff| !deviations.iter().any(|dev| is_known(dev, kind, case, diff)))
            .collect();
        known_hits += diffs.len() - unexpected.len();
        if !unexpected.is_empty() {
            write_actual(kind, case, &actual);
            let shown: Vec<String> = unexpected
                .iter()
                .take(max_report)
                .map(|d| {
                    format!(
                        "    {}:\n      expected: {}\n      actual:   {}",
                        d.path, d.expected, d.actual
                    )
                })
                .collect();
            failures.push(format!(
                "[{kind}] {case}: {} 条差异（展示前 {} 条；实际输出见 target/oracle-actual/{kind}/{case}.json）\n{}",
                unexpected.len(),
                shown.len(),
                shown.join("\n")
            ));
        }
    }
    println!(
        "oracle {kind}: {} cases, known_hits={known_hits}, failed_cases={}",
        cases.len(),
        failures.len()
    );
    failures
}
