//! 设置分组（旧 `settings.*` / `host:settings:*`）。
//!
//! `snapshot` 与 `clipboard.readTextSync` 是旧 `sendSync`：Tauri invoke 是异步的，
//! M0 只保留 command 名，**不写同步实现**；方案待 M1 探针（R1-9）验证。

use crate::types::SettingsProblem;
use serde::{Deserialize, Serialize};

/// `host_settings_read` 响应（旧 `{ raw, problem }`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsReadResult {
    /// 配置文件原文；`None` = 没有配置文件。
    #[serde(default)]
    pub raw: Option<String>,
    /// 读取诊断：是否损坏/迁移过/部分兜底。
    pub problem: SettingsProblem,
}

/// `host_settings_read` 响应别名。
pub type SettingsReadResponse = SettingsReadResult;

/// `host_settings_snapshot` 响应（旧同步快照：原文或 `None`；M1 探针 R1-9 待验证）。
pub type SettingsSnapshotResponse = Option<String>;

/// `host_settings_write` 入参（旧 `invoke('host:settings:write', raw)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsWriteInput {
    pub raw: String,
}

/// `host_settings_write` 响应：main 归一后的原文。
pub type SettingsWriteResponse = String;

/// `host_settings_flush` 入参（旧 `send('host:settings:flush', raw)`，单向；退出路径同步落盘）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsFlushInput {
    pub raw: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn settings_read_result_matches_ts_shape() {
        let result = SettingsReadResult {
            raw: Some("{}".into()),
            problem: SettingsProblem::Ok,
        };
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            json!({"raw": "{}", "problem": "ok"})
        );
        let result = SettingsReadResult {
            raw: None,
            problem: SettingsProblem::Empty,
        };
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            json!({"raw": null, "problem": "empty"})
        );
    }
}
