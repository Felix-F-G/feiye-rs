//! 诊断分组（旧 `diag.*` / `host:diag:*` 与旧 `host:keyprobe:report` → `host_diag_report_main`）。
//!
//! 旧 `report` / `reportMain` 是单向 send（火后不管）；坏条目宿主侧白名单校验后整条丢弃并记坏行。
//! 条目形状与上限单源在旧 `apps/desktop/src/shared/diag.ts`；Rust 侧只保留结构骨架，
//! 字段白名单/截断规则由 host 实现时对齐（M4）。

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// 诊断级别（旧 `DiagLevel`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DiagLevel {
    Info,
    Warn,
    Error,
}

/// `extra` 的标量值（旧 `string | number | boolean | null`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum DiagExtraValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
}

/// 单条诊断（旧 `HostDiagEntry`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostDiagEntry {
    pub level: DiagLevel,
    pub event: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra: Option<BTreeMap<String, DiagExtraValue>>,
}

/// `host_diag_report` 入参 = 旧 `HostDiagEntry`（旧 `send(entry)`；Tauri 参数对象即条目字段）。
pub type DiagReportInput = HostDiagEntry;
/// `host_diag_report_main` 入参 = 旧 `HostDiagEntry`（旧 `send(entry)`，写 main.log）。
pub type DiagReportMainInput = HostDiagEntry;

/// `host_diag_open_logs` 响应：是否成功。
pub type DiagOpenLogsResponse = bool;
/// `host_diag_logs_path` 响应：日志目录绝对路径。
pub type DiagLogsPathResponse = String;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn diag_entry_matches_ts_shape() {
        let mut extra = BTreeMap::new();
        extra.insert("count".to_string(), DiagExtraValue::Number(2.0));
        extra.insert("ok".to_string(), DiagExtraValue::Bool(true));
        extra.insert("note".to_string(), DiagExtraValue::String("x".into()));
        extra.insert("none".to_string(), DiagExtraValue::Null);
        let entry = HostDiagEntry {
            level: DiagLevel::Error,
            event: "unhandledrejection".into(),
            message: Some("boom".into()),
            stack: None,
            extra: Some(extra),
        };
        let value = serde_json::to_value(&entry).unwrap();
        assert_eq!(
            value,
            json!({
                "level": "error",
                "event": "unhandledrejection",
                "message": "boom",
                "extra": {"count": 2.0, "none": null, "note": "x", "ok": true}
            })
        );
        let back: HostDiagEntry = serde_json::from_value(value).unwrap();
        assert_eq!(back, entry);
    }

    #[test]
    fn diag_levels_are_lowercase() {
        for (level, text) in [
            (DiagLevel::Info, "info"),
            (DiagLevel::Warn, "warn"),
            (DiagLevel::Error, "error"),
        ] {
            assert_eq!(serde_json::to_value(level).unwrap(), json!(text));
        }
    }
}
