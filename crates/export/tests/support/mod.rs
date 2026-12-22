//! export oracle 差分测试支持（R2-4）：结构深比较 + 首个差异路径 + `known-deviations.json` 读取/校验。
//!
//! 与 `crates/md-core/tests/support` 同口径但独立实现（不共享写区；两边只对齐行为）：
//! - 比较语义：解析 `expected` 与实际输出为 `serde_json::Value` 后深比较；对象键序无关、数组顺序敏感、
//!   数字按数值、`null` 与缺失键不等价（缺失/多余键分别报 `MISSING`/`EXTRA`）；
//! - JSON 路径：`$.value.html`、`$.value.warnings[0].code`（数组下标 0 基）；
//! - 白名单：`{schemaVersion:1, deviations:[{kind, case, jsonPath?, reason, ticket, approvedBy}]}`，
//!   默认空；缺 `ticket`/`approvedBy` 直接判非法（测试红）；只允许 `kind` 为 `export` 或 `*`。
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::Value;

/// 差分种类（报告用）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiffKind {
    /// 期望有、实际缺失。
    Missing,
    /// 实际多出、期望没有。
    Extra,
    /// 值不相等（含类型不同）。
    Value,
    /// 数组长度不同。
    Length,
}

impl DiffKind {
    /// 报告里的字面。
    pub fn as_str(self) -> &'static str {
        match self {
            DiffKind::Missing => "MISSING",
            DiffKind::Extra => "EXTRA",
            DiffKind::Value => "VALUE",
            DiffKind::Length => "LENGTH",
        }
    }
}

/// 首个差异。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FirstDiff {
    /// JSON 路径（如 `$.value.html`、`$.value.warnings[0].code`）。
    pub path: String,
    /// 差异种类。
    pub kind: DiffKind,
    /// 期望值片段（截断）。
    pub expected: String,
    /// 实际值片段（截断）。
    pub actual: String,
}

impl std::fmt::Display for FirstDiff {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} @ {}: expected {}, actual {}",
            self.kind.as_str(),
            self.path,
            self.expected,
            self.actual
        )
    }
}

/// export 快照目录（`crates/export/tests/oracle/snapshots/export`）。
pub fn export_snapshots_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("oracle")
        .join("snapshots")
        .join("export")
}

/// md-core 快照目录（`crates/md-core/tests/oracle/snapshots`；R2-1..R2-3 契约输入）。
pub fn md_snapshots_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("md-core")
        .join("tests")
        .join("oracle")
        .join("snapshots")
}

/// 读 JSON（缺失/非法即 panic，不跳过、不伪造绿）。
pub fn read_json(path: &Path) -> Value {
    let text =
        fs::read_to_string(path).unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|error| panic!("parse {}: {error}", path.display()))
}

/// 列出 export 快照用例（按 case 名排序）：`(case, 路径)`。
pub fn export_cases() -> Vec<(String, PathBuf)> {
    let dir = export_snapshots_dir();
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

/// 期望值/实际值的短片段（截断到 200 字符，便于失败报告）。
pub fn short(value: &Value) -> String {
    let text = value.to_string();
    if text.chars().count() > 200 {
        let mut out: String = text.chars().take(200).collect();
        out.push('…');
        out
    } else {
        text
    }
}

/// 找出 `expected` 与 `actual` 的首个差异（对象键按字典序遍历；数组逐项；缺失/多余键分别报）。
pub fn first_diff(expected: &Value, actual: &Value, path: &str) -> Option<FirstDiff> {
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
                    (Some(ev), Some(av)) => {
                        if let Some(diff) = first_diff(ev, av, &next) {
                            return Some(diff);
                        }
                    }
                    (Some(ev), None) => {
                        return Some(FirstDiff {
                            path: next,
                            kind: DiffKind::Missing,
                            expected: short(ev),
                            actual: "<missing>".to_string(),
                        });
                    }
                    (None, Some(av)) => {
                        return Some(FirstDiff {
                            path: next,
                            kind: DiffKind::Extra,
                            expected: "<missing>".to_string(),
                            actual: short(av),
                        });
                    }
                    _ => {}
                }
            }
            None
        }
        (Value::Array(e), Value::Array(a)) => {
            if e.len() != a.len() {
                return Some(FirstDiff {
                    path: format!("{path}.length"),
                    kind: DiffKind::Length,
                    expected: e.len().to_string(),
                    actual: a.len().to_string(),
                });
            }
            for (index, (ev, av)) in e.iter().zip(a.iter()).enumerate() {
                let next = format!("{path}[{index}]");
                if let Some(diff) = first_diff(ev, av, &next) {
                    return Some(diff);
                }
            }
            None
        }
        // 数字按数值比较（规避 JS JSON.stringify 与 Rust 浮点格式化差异，如 `1` vs `1.0`）。
        (Value::Number(e), Value::Number(a)) => {
            let equal = match (e.as_f64(), a.as_f64()) {
                (Some(x), Some(y)) => x == y,
                _ => e == a,
            };
            if equal {
                None
            } else {
                Some(FirstDiff {
                    path: path.to_string(),
                    kind: DiffKind::Value,
                    expected: short(expected),
                    actual: short(actual),
                })
            }
        }
        _ => {
            if expected == actual {
                None
            } else {
                Some(FirstDiff {
                    path: path.to_string(),
                    kind: DiffKind::Value,
                    expected: short(expected),
                    actual: short(actual),
                })
            }
        }
    }
}

/// 一条已知差异白名单条目。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deviation {
    /// 差分种类（`export` 或 `*`）。
    pub kind: String,
    /// 用例名（或 `*`）。
    pub case: String,
    /// 可选 JSON 路径前缀（如 `$.value.html`）。
    pub json_path: Option<String>,
    /// 理由。
    pub reason: String,
    /// 票号（必填）。
    pub ticket: String,
    /// 批准人（必填，Lead/Architect）。
    pub approved_by: String,
}

/// 读取并校验 `tests/oracle/known-deviations.json`。
///
/// 校验：`schemaVersion == 1`；`deviations` 为数组；每条 `kind` ∈ {`export`,`*`}、`case` 非空、
/// `reason` 非空、`ticket` 非空、`approvedBy` 非空、`jsonPath`（若有）为非空字符串。
/// 校验失败返回 `Err`（测试应判红，不许静默放宽）。
pub fn load_known_deviations() -> Result<Vec<Deviation>, String> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("oracle")
        .join("known-deviations.json");
    let text =
        fs::read_to_string(&path).map_err(|error| format!("read {}: {error}", path.display()))?;
    let value: Value = serde_json::from_str(&text)
        .map_err(|error| format!("parse {}: {error}", path.display()))?;
    let schema = value.get("schemaVersion").and_then(Value::as_u64);
    if schema != Some(1) {
        return Err(format!(
            "known-deviations.json: schemaVersion 必须为 1，实际 {:?}",
            value.get("schemaVersion")
        ));
    }
    let Some(entries) = value.get("deviations").and_then(Value::as_array) else {
        return Err("known-deviations.json: 缺少 deviations 数组".to_string());
    };
    let mut out = Vec::with_capacity(entries.len());
    for (index, entry) in entries.iter().enumerate() {
        let field = |name: &str| -> Result<String, String> {
            let Some(text) = entry.get(name).and_then(Value::as_str) else {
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
        if kind != "export" && kind != "*" {
            return Err(format!(
                "known-deviations.json: deviations[{index}].kind 只允许 export 或 *，实际 {kind:?}"
            ));
        }
        let case = field("case")?;
        let reason = field("reason")?;
        let ticket = field("ticket")?;
        let approved_by = field("approvedBy")?;
        let json_path = match entry.get("jsonPath") {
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

/// 该差异是否被白名单允许（`kind`/`case` 匹配或 `*`；`jsonPath` 为精确路径或前缀）。
pub fn allows(deviations: &[Deviation], kind: &str, case: &str, path: &str) -> bool {
    deviations.iter().any(|deviation| {
        (deviation.kind == kind || deviation.kind == "*")
            && (deviation.case == case || deviation.case == "*")
            && match &deviation.json_path {
                None => true,
                Some(prefix) => {
                    path == prefix
                        || path.starts_with(&format!("{prefix}."))
                        || path.starts_with(&format!("{prefix}["))
                }
            }
    })
}

/// 把实际输出写到 `target/oracle-actual/<kind>/<case>.json`（便于复核；不自动改快照）。
pub fn write_actual(kind: &str, case: &str, actual: &Value) {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("target")
        .join("oracle-actual")
        .join(kind);
    if let Err(error) = fs::create_dir_all(&dir) {
        eprintln!("warn: create {}: {error}", dir.display());
        return;
    }
    let path = dir.join(format!("{case}.json"));
    match serde_json::to_string_pretty(actual) {
        Ok(text) => {
            if let Err(error) = fs::write(&path, format!("{text}\n")) {
                eprintln!("warn: write {}: {error}", path.display());
            }
        }
        Err(error) => eprintln!("warn: serialize {kind}/{case}: {error}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn first_diff_paths_and_kinds() {
        let a = json!({"value": {"html": "a", "title": "t", "warnings": []}});
        let b = json!({"value": {"html": "b", "title": "t", "warnings": []}});
        let diff = first_diff(&a, &b, "$").unwrap();
        assert_eq!(diff.kind, DiffKind::Value);
        assert_eq!(diff.path, "$.value.html");
        let missing = json!({"value": {"html": "a"}});
        let extra = json!({"value": {"html": "a", "x": 1}});
        let diff = first_diff(&missing, &extra, "$").unwrap();
        assert_eq!(diff.kind, DiffKind::Extra);
        assert_eq!(diff.path, "$.value.x");
        let diff = first_diff(&extra, &missing, "$").unwrap();
        assert_eq!(diff.kind, DiffKind::Missing);
        let arr_a = json!({"warnings": [{"code": "A"}]});
        let arr_b = json!({"warnings": [{"code": "B"}]});
        let diff = first_diff(&arr_a, &arr_b, "$").unwrap();
        assert_eq!(diff.path, "$.warnings[0].code");
        let diff = first_diff(&json!({"a": [1]}), &json!({"a": [1, 2]}), "$").unwrap();
        assert_eq!(diff.kind, DiffKind::Length);
        assert_eq!(diff.path, "$.a.length");
        // 数字按数值比较（1 vs 1.0 相等）。
        assert!(first_diff(&json!({"n": 1}), &json!({"n": 1.0}), "$").is_none());
    }

    #[test]
    fn allows_matches_kind_case_and_path_prefix() {
        let dev = |kind: &str, case: &str, path: Option<&str>| Deviation {
            kind: kind.to_string(),
            case: case.to_string(),
            json_path: path.map(str::to_string),
            reason: "r".to_string(),
            ticket: "R2-4".to_string(),
            approved_by: "Lead".to_string(),
        };
        let list = vec![
            dev("export", "case-a", Some("$.value.html")),
            dev("export", "*", Some("$.value.warnings[0]")),
            dev("*", "case-b", Some("$.value.title")),
        ];
        assert!(allows(&list, "export", "case-a", "$.value.html"));
        assert!(allows(&list, "export", "case-a", "$.value.html.length"));
        assert!(!allows(&list, "export", "case-a", "$.value.title"));
        assert!(allows(
            &list,
            "export",
            "case-a",
            "$.value.warnings[0].code"
        ));
        assert!(allows(&list, "export", "case-b", "$.value.title"));
        assert!(!allows(&list, "export", "case-b", "$.anything"));
        assert!(allows(&list, "parse", "case-b", "$.value.title"));
        assert!(!allows(&list, "export", "case-c", "$.anything"));
    }
}
