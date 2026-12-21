//! 右键菜单分组（旧 `contextMenu.*` / `host:menu:*`）。
//!
//! 旧 `popup(items)` 传菜单模型数组；Tauri 参数对象落成 `{ items }`（`MenuPopupInput`）。

use crate::types::HostMenuSpec;
use serde::{Deserialize, Serialize};

/// `host_menu_popup` 入参（旧 `invoke('host:menu:popup', items)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuPopupInput {
    pub items: Vec<HostMenuSpec>,
}

/// `host_menu_popup` 响应：被点项 id；Esc/失焦取消为 `None`。
pub type MenuPopupResponse = Option<String>;

/// `host_menu_copy_text` 入参（旧 `invoke('host:menu:copy-text', text)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuCopyTextInput {
    pub text: String,
}

/// `host_menu_open_path` / `host_menu_show_item_in_folder` / `host_menu_copy_image` 入参。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuPathInput {
    pub path: String,
}

/// `host_menu_write_clipboard_html` 入参（旧 `invoke('host:menu:write-clipboard-html', html, text)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuWriteClipboardHtmlInput {
    pub html: String,
    pub text: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn popup_input_wraps_items_and_keeps_ts_shape() {
        let input: MenuPopupInput = serde_json::from_value(json!({
            "items": [
                {"kind": "item", "id": "copy", "label": "复制"},
                {"kind": "separator"}
            ]
        }))
        .unwrap();
        assert_eq!(input.items.len(), 2);
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"items": [
                {"kind": "item", "id": "copy", "label": "复制"},
                {"kind": "separator"}
            ]})
        );
    }

    #[test]
    fn write_clipboard_html_input_has_both_flavors() {
        let input = MenuWriteClipboardHtmlInput {
            html: "<b>x</b>".into(),
            text: "x".into(),
        };
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"html": "<b>x</b>", "text": "x"})
        );
    }
}
