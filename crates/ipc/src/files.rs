//! 顶层 command 与 `files.*` 分组（旧 `host:describe`、`host:open-external`、`host:files:*`）。

use crate::types::{HostFileContent, HostFileRef, HostSaveOutcome};

/// `host_files_open` 入参（旧 `invoke('host:files:open', defaultDir)`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesOpenInput {
    /// 渲染层设置里的「上次确认目录」提示；失效则退回系统默认。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_dir: Option<String>,
}

/// `host_files_open` 响应：用户取消为 `None`（旧 `HostFileContent | null`）。
pub type FilesOpenResponse = Option<HostFileContent>;

/// `host_files_save` 入参（旧 `HostFileSaveInput`）。
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesSaveInput {
    /// 已有路径就原地原子写回；没有就弹「另存为」。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub suggested_name: String,
    pub text: String,
    /// 保存前 mtime 比对基线；磁盘更新 → 不写，返回 `conflict`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_mtime_ms: Option<f64>,
}

/// `host_files_save` 响应（旧 `HostSaveOutcome`）。
pub type FilesSaveResponse = HostSaveOutcome;

/// `host_files_save_html` 入参（旧 `HostHtmlSaveInput`；导出产物永远另存为）。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesSaveHtmlInput {
    pub suggested_name: String,
    pub html: String,
}

/// `host_files_save_html` 响应：用户取消为 `None`（旧 `HostFileRef | null`）。
pub type FilesSaveHtmlResponse = Option<HostFileRef>;

/// `host_files_export_pdf` 入参（旧 `HostPdfSaveInput`）。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesExportPdfInput {
    pub suggested_name: String,
    /// 渲染层产出的打印版 HTML（`print: true`）。
    pub html: String,
    /// 页眉页脚开关：默认关。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub header_footer: Option<bool>,
    /// 模板主题档：`light` / `dark`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mode: Option<String>,
}

/// `host_files_export_pdf` 响应：用户取消为 `None`。
pub type FilesExportPdfResponse = Option<HostFileRef>;

/// `host_files_read` 入参（旧 `invoke('host:files:read', path)`）。
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesReadInput {
    pub path: String,
}

/// `host_files_read` 响应（旧 `HostFileContent`）。
pub type FilesReadResponse = HostFileContent;

/// `host_files_initial` 响应：启动参数里带的文件（双击 .md 打开）；没有则 `None`，只可消费一次。
pub type FilesInitialResponse = Option<HostFileContent>;

/// `host_files_set_dirty` 入参（旧 `send('host:files:set-dirty', count)`，单向）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilesSetDirtyInput {
    pub count: u32,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands;
    use serde_json::json;

    #[test]
    fn files_commands_are_registered() {
        for name in [
            commands::files::OPEN,
            commands::files::SAVE,
            commands::files::SAVE_HTML,
            commands::files::EXPORT_PDF,
            commands::files::READ,
            commands::files::INITIAL,
            commands::files::SET_DIRTY,
        ] {
            assert!(crate::is_command(name), "{name}");
        }
    }

    #[test]
    fn save_input_roundtrips_with_optional_fields_omitted() {
        let input = FilesSaveInput {
            path: Some("C:\\doc\\a.md".into()),
            suggested_name: "a.md".into(),
            text: "hi".into(),
            expected_mtime_ms: None,
        };
        let value = serde_json::to_value(&input).unwrap();
        assert_eq!(
            value,
            json!({"path": "C:\\doc\\a.md", "suggestedName": "a.md", "text": "hi"})
        );
        let back: FilesSaveInput = serde_json::from_value(value).unwrap();
        assert_eq!(back, input);
    }

    #[test]
    fn open_input_allows_missing_default_dir() {
        let input: FilesOpenInput = serde_json::from_value(json!({})).unwrap();
        assert_eq!(input.default_dir, None);
        let input: FilesOpenInput =
            serde_json::from_value(json!({"defaultDir": "C:\\doc"})).unwrap();
        assert_eq!(input.default_dir.as_deref(), Some("C:\\doc"));
    }

    #[test]
    fn save_response_is_host_save_outcome() {
        let outcome: FilesSaveResponse = HostSaveOutcome::Canceled;
        assert_eq!(
            serde_json::to_value(outcome).unwrap(),
            json!({"kind": "canceled"})
        );
    }
}
