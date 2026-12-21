//! 剪贴板纯文本分组（旧 `clipboard.readTextSync` / `host:clipboard:read-text`）。
//!
//! 旧实现走 `sendSync`（Core 的 reader seam 是同步签名）。Tauri invoke 是异步的：
//! M0 只保留 command 名，**不写同步实现**；方案待 M1 探针（R1-9）验证
//! （改 reader seam 为异步 / 初始化脚本 + 事件回填）。

/// `host_clipboard_read_text` 响应：空剪贴板返回 `""`，读失败也返回 `""`（本方法不 reject）。
pub type ClipboardReadTextResponse = String;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn clipboard_read_text_response_is_plain_string() {
        let text: ClipboardReadTextResponse = "hi".into();
        assert_eq!(serde_json::to_value(&text).unwrap(), json!("hi"));
        let empty: ClipboardReadTextResponse = serde_json::from_value(json!("")).unwrap();
        assert_eq!(empty, "");
    }
}
