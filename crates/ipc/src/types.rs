//! 跨分组共用类型（与旧 `apps/desktop/src/shared/api.ts` / `packages/host/src/contracts.ts` 同形）。
//!
//! 字段一律 camelCase；`Option` 字段序列化时缺省省略（对应 TS 的 `?`），反序列化时缺省为 `None`。

use serde::{Deserialize, Serialize};

/// `host_describe` 响应（旧 `HostInfo`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub name: String,
    pub version: String,
    pub platform: String,
}

/// 主进程返回的文件引用（Windows 绝对路径）。
///
/// `mtime_ms` 只在「打开」与「原地保存」场景必带；导出产物（HTML/PDF）不带。
/// 旧 TS 是 JS number（Node `stat` 的 mtimeMs 浮点毫秒），Rust 侧用 `f64` 保持同形。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostFileRef {
    pub name: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mtime_ms: Option<f64>,
}

/// 读到的整份文档（`HostFileContent extends HostFileRef`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostFileContent {
    pub name: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mtime_ms: Option<f64>,
    pub text: String,
}

/// 保存结果（旧 `HostSaveOutcome`）：冲突不是异常也不是取消。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum HostSaveOutcome {
    /// 已写盘；`file` 带写盘后的新 mtime 基线。
    Saved { file: HostFileRef },
    /// 磁盘已被外部改动，保存被 mtime 比对拦下、磁盘内容没动。
    Conflict { disk_mtime_ms: f64 },
    /// 用户取消保存对话框。
    Canceled,
}

/// 右键菜单纯数据形状（旧 `HostMenuSpec`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum HostMenuSpec {
    Item {
        id: String,
        label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        shortcut: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        disabled: Option<bool>,
    },
    Separator,
    Submenu {
        id: String,
        label: String,
        items: Vec<HostMenuSpec>,
    },
}

/// 崩溃恢复日志条目（旧 `JournalEntry`，见 `packages/host/src/journal.ts`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    /// 标签 id（`tabs` 的 id，不是文件名）。
    pub id: String,
    pub name: String,
    /// 绝对路径；未保存标签为空。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path_hint: Option<String>,
    /// 崩溃前编辑器里的全文。
    pub text: String,
    /// 上次成功写盘的文本（判断是不是真丢了东西）。
    pub saved_text: String,
    /// 写入时间戳（epoch ms）。
    pub updated_at: f64,
}

/// 设置读取诊断（旧 `SettingsProblem`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum SettingsProblem {
    Ok,
    Empty,
    Corrupt,
    UnsupportedVersion,
    Migrated,
    Partial,
}

/// 文件监听事件（旧 `HostWatchEvent`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HostWatchEventKind {
    Change,
    Rename,
    Unknown,
}

/// 外部变更事件（旧 `HostWatchEvent`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostWatchEvent {
    /// 全路径；filename 退化时是监听目录本身。
    pub path: String,
    pub kind: HostWatchEventKind,
}

/// 监听面（旧 `HostWatchTargets`）：工作区根一层 + 已打开文件所在目录。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostWatchTargets {
    #[serde(default)]
    pub root: Option<String>,
    #[serde(default)]
    pub files: Vec<String>,
}

/// 关窗请求事件（旧 `HostClosePromptEvent`）：只带数量。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostClosePromptEvent {
    pub unsaved: u32,
}

/// 关窗三选一的回话值（旧 `HostCloseAnswer`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum HostCloseAnswer {
    Cancel,
    Discard,
    SaveAll,
}

/// `host_close_answer` 入参（旧 `send('host:close:answer', choice)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostCloseAnswerInput {
    pub choice: HostCloseAnswer,
}

/// 单入口应用菜单调用请求（旧 `HostAppMenuInvokeRequest`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostAppMenuInvokeRequest {
    pub id: String,
    /// 仅 `recent.open` 需要。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}

/// 应用菜单调用结果（旧 `HostAppMenuInvokeResult`：`{ ok: true } | { ok: false; reason }`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostAppMenuInvokeResult {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

impl HostAppMenuInvokeResult {
    /// 成功结果 `{ ok: true }`。
    pub fn ok() -> Self {
        Self {
            ok: true,
            reason: None,
        }
    }

    /// 失败结果 `{ ok: false, reason }`（机读 reason，不静默吞）。
    pub fn failed(reason: impl Into<String>) -> Self {
        Self {
            ok: false,
            reason: Some(reason.into()),
        }
    }
}

/// 全屏变化事件（旧 `{ fullscreen: boolean }`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FullscreenChangedEvent {
    pub fullscreen: bool,
}

/// 最近打开失效事件（旧 `{ path }`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentMissingEvent {
    pub path: String,
}

/// 远程图代取结果（旧 `RemoteImageResult`，ADR-0014）：失败一律 `ok:false` + `reason`。
///
/// `bytes` 在旧 TS 是 `Uint8Array`；Tauri IPC 走 JSON，Rust 侧先落 `Vec<u8>`（JSON 数字数组）。
/// 大字节的传输形态（base64 / raw）待 M1 探针，不在 M0 定死。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteImageResult {
    pub ok: bool,
    pub status: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bytes: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// 系统剪贴板里的一张图（旧 `ClipboardImage`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardImage {
    pub bytes: Vec<u8>,
    pub mime: String,
}

/// 应用身份：`host_app_version` 响应 = 运行时版本号（旧 `app.getVersion()`）。
pub type AppVersion = String;

/// `host_describe` 响应 = `HostInfo`。
pub type DescribeResponse = HostInfo;

/// 文件树写操作的结果（旧 `WorkspaceMutationResult`，七态用 `kind` 判别）。
///
/// `kind` 值本身带连字符（`invalid-name` / `outside-root` / `not-found` / `trash-failed`），
/// 保持 kebab-case，不改写成 snake_case。无载荷的态是单元变体（序列化只出 `{"kind": ...}`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum WorkspaceMutationResult {
    Ok { path: String },
    Conflict,
    InvalidName { reason: String },
    OutsideRoot,
    NotFound,
    TrashFailed { reason: String },
    Failed { reason: String },
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn save_outcome_uses_kind_tag_and_camel_case_fields() {
        let saved = HostSaveOutcome::Saved {
            file: HostFileRef {
                name: "a.md".into(),
                path: "C:\\doc\\a.md".into(),
                mtime_ms: Some(1_700_000_000_000.0),
            },
        };
        assert_eq!(
            serde_json::to_value(&saved).unwrap(),
            json!({"kind": "saved", "file": {"name": "a.md", "path": "C:\\doc\\a.md", "mtimeMs": 1700000000000.0}})
        );
        let conflict = HostSaveOutcome::Conflict {
            disk_mtime_ms: 42.0,
        };
        assert_eq!(
            serde_json::to_value(&conflict).unwrap(),
            json!({"kind": "conflict", "diskMtimeMs": 42.0})
        );
        assert_eq!(
            serde_json::to_value(HostSaveOutcome::Canceled).unwrap(),
            json!({"kind": "canceled"})
        );
        // 反序列化（TS → Rust）同形。
        let back: HostSaveOutcome = serde_json::from_value(json!({"kind": "canceled"})).unwrap();
        assert_eq!(back, HostSaveOutcome::Canceled);
    }

    #[test]
    fn menu_spec_is_recursive_and_tagged() {
        let spec = HostMenuSpec::Submenu {
            id: "format".into(),
            label: "格式".into(),
            items: vec![
                HostMenuSpec::Item {
                    id: "bold".into(),
                    label: "加粗".into(),
                    shortcut: Some("Ctrl+B".into()),
                    disabled: None,
                },
                HostMenuSpec::Separator,
            ],
        };
        let value = serde_json::to_value(&spec).unwrap();
        assert_eq!(
            value,
            json!({"kind": "submenu", "id": "format", "label": "格式", "items": [
                {"kind": "item", "id": "bold", "label": "加粗", "shortcut": "Ctrl+B"},
                {"kind": "separator"}
            ]})
        );
        let back: HostMenuSpec = serde_json::from_value(value).unwrap();
        assert_eq!(back, spec);
    }

    #[test]
    fn watch_and_close_types_match_ts_shape() {
        let event = HostWatchEvent {
            path: "C:\\doc\\a.md".into(),
            kind: HostWatchEventKind::Change,
        };
        assert_eq!(
            serde_json::to_value(&event).unwrap(),
            json!({"path": "C:\\doc\\a.md", "kind": "change"})
        );
        assert_eq!(
            serde_json::to_value(HostClosePromptEvent { unsaved: 2 }).unwrap(),
            json!({"unsaved": 2})
        );
        assert_eq!(
            serde_json::to_value(HostCloseAnswer::SaveAll).unwrap(),
            json!("save-all")
        );
        assert_eq!(
            serde_json::to_value(FullscreenChangedEvent { fullscreen: true }).unwrap(),
            json!({"fullscreen": true})
        );
    }

    #[test]
    fn settings_problem_uses_kebab_case() {
        assert_eq!(
            serde_json::to_value(SettingsProblem::UnsupportedVersion).unwrap(),
            json!("unsupported-version")
        );
        assert_eq!(
            serde_json::to_value(SettingsProblem::Migrated).unwrap(),
            json!("migrated")
        );
    }

    #[test]
    fn appmenu_result_helpers_match_ts_union() {
        assert_eq!(
            serde_json::to_value(HostAppMenuInvokeResult::ok()).unwrap(),
            json!({"ok": true})
        );
        assert_eq!(
            serde_json::to_value(HostAppMenuInvokeResult::failed("not-found")).unwrap(),
            json!({"ok": false, "reason": "not-found"})
        );
    }
}
