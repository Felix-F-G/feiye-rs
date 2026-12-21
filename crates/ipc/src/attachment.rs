//! 附件分组（旧 `attachment.*` / `host:attachment:*`）。
//!
//! 命名/目录/序号规则在 host 的 attachment-policy；Tauri 侧透传。
//! 旧 `attachment.pathForFile`（`webUtils.getPathForFile`）不是 IPC：Tauri 拖放走
//! `onDragDropEvent` 的路径数组，M1 探针确认前不保留该方法名（见 ipc-contract.md）。

use crate::types::ClipboardImage;
use serde::{Deserialize, Serialize};

/// 图片附件扩展名（旧 `AttachmentExtension`：按 MIME 落，判不出一律 `png`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentExtension {
    Png,
    Jpg,
    Webp,
    Gif,
}

/// 附件写盘入参（旧 `AttachmentWriteInput`）。
///
/// 旧 TS 的 `bytes` 是 `Uint8Array`；Tauri IPC 走 JSON，Rust 侧先落 `Vec<u8>`
/// （JSON 数字数组）。大字节的传输形态（base64 / raw）待 M1 探针，不在 M0 定死。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentWriteInput {
    /// 目标文档绝对路径；`null` = 未保存文档 → 宿主返回 `unsaved`，一字节不写。
    #[serde(default)]
    pub doc_path: Option<String>,
    /// 图片字节（剪贴板位图：PNG/JPEG/WebP/GIF 之一）。
    pub bytes: Vec<u8>,
    /// 剪贴板 MIME；判不出传 `null` → 落 `.png`。
    #[serde(default)]
    pub mime: Option<String>,
    /// 显式扩展名（拖拽腿）；不传/`null` 仍按 MIME。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extension: Option<AttachmentExtension>,
    /// 非图片附件：原始文件名（保留原名，重名递增不覆盖）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file_name: Option<String>,
    /// 文件名时间戳用的钟点（epoch ms）；缺省取当前时刻。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub now_ms: Option<f64>,
}

/// 拖入文件的分流类别（旧 `'image' | 'attachment'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentImportKind {
    Image,
    Attachment,
}

/// 拖拽落盘入参（旧 `AttachmentImportInput`）：入参是盘上源文件路径，不是字节。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentImportInput {
    /// 目标文档绝对路径；`null` = 未保存文档 → `unsaved`。
    #[serde(default)]
    pub doc_path: Option<String>,
    /// 拖入文件的真实绝对路径。
    pub source_path: String,
    /// 分流类别；缺省 `image`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<AttachmentImportKind>,
    /// 文件名时间戳用的钟点（epoch ms）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub now_ms: Option<f64>,
}

/// 附件写盘结果（旧 `AttachmentWriteResult`，三态用 `kind` 判别）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum AttachmentWriteResult {
    /// 已写盘。`path` 是绝对路径；`src` 是插入 Markdown 的 POSIX 相对路径。
    Written {
        path: String,
        src: String,
        byte_length: u64,
    },
    /// 文档未保存 / 路径不是绝对路径：不写任何东西。
    Unsaved,
    /// 写失败：`reason` 必须能直接展示给用户。
    Failed { reason: String },
}

/// `host_attachment_save` 响应（旧 `AttachmentWriteResult`）。
pub type AttachmentSaveResponse = AttachmentWriteResult;
/// `host_attachment_import` 响应（旧 `AttachmentWriteResult`）。
pub type AttachmentImportResponse = AttachmentWriteResult;
/// `host_attachment_read_clipboard_image` 响应：`None` = 剪贴板里没有图片。
pub type AttachmentReadClipboardImageResponse = Option<ClipboardImage>;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn write_result_variants_match_ts_union() {
        assert_eq!(
            serde_json::to_value(AttachmentWriteResult::Written {
                path: "C:\\doc\\assets\\image-1.png".into(),
                src: "assets/image-1.png".into(),
                byte_length: 10,
            })
            .unwrap(),
            json!({"kind": "written", "path": "C:\\doc\\assets\\image-1.png", "src": "assets/image-1.png", "byteLength": 10})
        );
        assert_eq!(
            serde_json::to_value(AttachmentWriteResult::Unsaved).unwrap(),
            json!({"kind": "unsaved"})
        );
        assert_eq!(
            serde_json::to_value(AttachmentWriteResult::Failed {
                reason: "磁盘满".into(),
            })
            .unwrap(),
            json!({"kind": "failed", "reason": "磁盘满"})
        );
    }

    #[test]
    fn write_input_optional_fields_default() {
        let input: AttachmentWriteInput = serde_json::from_value(json!({
            "docPath": null,
            "bytes": [1, 2, 3],
            "mime": null
        }))
        .unwrap();
        assert_eq!(input.doc_path, None);
        assert_eq!(input.bytes, vec![1, 2, 3]);
        assert_eq!(input.mime, None);
        assert_eq!(input.extension, None);
        assert_eq!(input.file_name, None);
        assert_eq!(input.now_ms, None);
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"docPath": null, "bytes": [1, 2, 3], "mime": null})
        );
    }

    #[test]
    fn import_kind_is_lowercase() {
        assert_eq!(
            serde_json::to_value(AttachmentImportKind::Attachment).unwrap(),
            json!("attachment")
        );
    }
}
