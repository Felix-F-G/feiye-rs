//! 关窗确认分组（旧 `close.*` / `host:close:*`）。
//!
//! 旧 main 在 close handler 里 `preventDefault()` → 发 `host:close:prompt` → 渲染层跑保存序列
//! 或用户点按钮后 `send('host:close:answer', choice)` 回话。Tauri 侧：`answer` 落成无返回值
//! command；未知值一律按取消（净化在宿主侧）。

pub use crate::types::{HostCloseAnswer, HostCloseAnswerInput, HostClosePromptEvent};

/// `host://close/prompt` 事件 payload（旧 `HostClosePromptEvent`）。
pub type ClosePromptEvent = HostClosePromptEvent;
/// `host_close_answer` 入参（旧 `HostCloseAnswer` 包装成 `{ choice }`）。
pub type CloseAnswerInput = HostCloseAnswerInput;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn close_answer_input_matches_ts_send_payload() {
        let input: CloseAnswerInput =
            serde_json::from_value(json!({"choice": "save-all"})).unwrap();
        assert_eq!(input.choice, HostCloseAnswer::SaveAll);
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"choice": "save-all"})
        );
    }

    #[test]
    fn close_prompt_event_has_only_unsaved_count() {
        assert_eq!(
            serde_json::to_value(ClosePromptEvent { unsaved: 3 }).unwrap(),
            json!({"unsaved": 3})
        );
    }
}
