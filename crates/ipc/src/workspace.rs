//! 工作区分组（旧 `workspace.*` / `host:workspace:*`）。
//!
//! 约束：`scan` 只返回元数据（名字/类型），不读文件内容——OneDrive 占位文件一旦被读
//! 就会触发云端下载；内容只走 `read`，且只在用户点开标签时调。

use crate::types::{HostFileContent, WorkspaceMutationResult};
use serde::{Deserialize, Serialize};

/// 工作区树节点（旧 `WorkspaceEntry`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEntry {
    pub name: String,
    /// 绝对路径（盘符 + 反斜杠，不带 `\\?\` 前缀）。
    pub path: String,
    pub kind: WorkspaceEntryKind,
    /// 只有 directory 有；读不了的目录是空数组。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<WorkspaceEntry>>,
}

/// 树节点类型（旧 `'file' | 'directory'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkspaceEntryKind {
    File,
    Directory,
}

/// 只读目录树扫描结果（旧 `WorkspaceScan`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceScan {
    pub root: String,
    pub entries: Vec<WorkspaceEntry>,
    /// 文件数超过上限被截断（巨型目录保护，不是错误）。
    pub truncated: bool,
}

/// 文件树写操作入参（旧 `WorkspaceCreateInput`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceCreateInput {
    /// 目标目录绝对路径。
    pub dir: String,
    /// 用户填的条目名。
    pub name: String,
    /// 撞名时自动定序号；不传/false = 撞名回 `conflict`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unique: Option<bool>,
}

/// `host_workspace_choose` 入参（旧 `invoke('host:workspace:choose', defaultDir)`）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceChooseInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_dir: Option<String>,
}

/// `host_workspace_choose` 响应：取消为 `None`；成功时宿主内部同时登记写通道根。
pub type WorkspaceChooseResponse = Option<String>;

/// `host_workspace_scan` 入参（旧 `invoke('host:workspace:scan', root)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceScanInput {
    pub root: String,
}

/// `host_workspace_scan` 响应（旧 `WorkspaceScan`）。
pub type WorkspaceScanResponse = WorkspaceScan;

/// `host_workspace_read` 入参（旧 `invoke('host:workspace:read', path)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceReadInput {
    pub path: String,
}

/// `host_workspace_read` 响应（旧 `HostFileContent`）。
pub type WorkspaceReadResponse = HostFileContent;

/// `host_workspace_set_root` 入参（旧 `send('host:workspace:root', root)`，单向）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceSetRootInput {
    /// 登记/清空写通道的根；`null` = 清空。
    #[serde(default)]
    pub root: Option<String>,
}

/// `host_workspace_rename` 入参（旧 `invoke('host:workspace:rename', path, name)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRenameInput {
    pub path: String,
    pub name: String,
}

/// `host_workspace_trash` / `host_workspace_delete_hard` 入参（旧 `invoke(path)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspacePathInput {
    pub path: String,
}

/// 写操作响应（旧 `WorkspaceMutationResult`，七态用 `kind` 判别）。
pub type WorkspaceMutationResponse = WorkspaceMutationResult;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::WorkspaceMutationResult;
    use serde_json::json;

    #[test]
    fn mutation_result_kinds_keep_hyphenated_names() {
        let cases = [
            (
                WorkspaceMutationResult::Ok {
                    path: "C:\\doc\\a.md".into(),
                },
                json!({"kind": "ok", "path": "C:\\doc\\a.md"}),
            ),
            (
                WorkspaceMutationResult::Conflict,
                json!({"kind": "conflict"}),
            ),
            (
                WorkspaceMutationResult::InvalidName {
                    reason: "bad".into(),
                },
                json!({"kind": "invalid-name", "reason": "bad"}),
            ),
            (
                WorkspaceMutationResult::OutsideRoot,
                json!({"kind": "outside-root"}),
            ),
            (
                WorkspaceMutationResult::NotFound,
                json!({"kind": "not-found"}),
            ),
            (
                WorkspaceMutationResult::TrashFailed {
                    reason: "busy".into(),
                },
                json!({"kind": "trash-failed", "reason": "busy"}),
            ),
            (
                WorkspaceMutationResult::Failed {
                    reason: "denied".into(),
                },
                json!({"kind": "failed", "reason": "denied"}),
            ),
        ];
        for (value, expected) in cases {
            assert_eq!(serde_json::to_value(&value).unwrap(), expected);
            let back: WorkspaceMutationResult = serde_json::from_value(expected).unwrap();
            assert_eq!(back, value);
        }
    }

    #[test]
    fn scan_is_metadata_only_shape() {
        let scan = WorkspaceScan {
            root: "C:\\doc".into(),
            entries: vec![
                WorkspaceEntry {
                    name: "a.md".into(),
                    path: "C:\\doc\\a.md".into(),
                    kind: WorkspaceEntryKind::File,
                    children: None,
                },
                WorkspaceEntry {
                    name: "sub".into(),
                    path: "C:\\doc\\sub".into(),
                    kind: WorkspaceEntryKind::Directory,
                    children: Some(vec![]),
                },
            ],
            truncated: false,
        };
        let value = serde_json::to_value(&scan).unwrap();
        assert_eq!(
            value,
            json!({
                "root": "C:\\doc",
                "entries": [
                    {"name": "a.md", "path": "C:\\doc\\a.md", "kind": "file"},
                    {"name": "sub", "path": "C:\\doc\\sub", "kind": "directory", "children": []}
                ],
                "truncated": false
            })
        );
    }

    #[test]
    fn create_input_unique_defaults_to_none() {
        let input: WorkspaceCreateInput =
            serde_json::from_value(json!({"dir": "C:\\doc", "name": "未命名.md"})).unwrap();
        assert_eq!(input.unique, None);
        let input: WorkspaceCreateInput =
            serde_json::from_value(json!({"dir": "C:\\doc", "name": "未命名.md", "unique": true}))
                .unwrap();
        assert_eq!(input.unique, Some(true));
    }
}
