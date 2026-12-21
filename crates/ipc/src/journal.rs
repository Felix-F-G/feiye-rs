//! 崩溃恢复日志分组（旧 `journal.*` / `host:journal:*`）。
//!
//! journal 存 userData；渲染层决定「记什么、何时清」；写失败只丢兜底。

use crate::types::JournalEntry;
use serde::{Deserialize, Serialize};

/// `host_journal_read` 响应（旧 `readonly JournalEntry[]`）。
pub type JournalReadResponse = Vec<JournalEntry>;

/// `host_journal_write` 入参（旧 `invoke('host:journal:write', entries)`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalWriteInput {
    pub entries: Vec<JournalEntry>,
}

/// `host_journal_flush` 入参（旧 `send('host:journal:flush', entries)`，单向；退出路径同步原子写）。
pub type JournalFlushInput = JournalWriteInput;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::JournalEntry;
    use serde_json::json;

    #[test]
    fn journal_entry_and_write_input_match_ts_shape() {
        let entry = JournalEntry {
            id: "tab-1".into(),
            name: "a.md".into(),
            path_hint: Some("C:\\doc\\a.md".into()),
            text: "draft".into(),
            saved_text: "saved".into(),
            updated_at: 1_700_000_000_000.0,
        };
        let input = JournalWriteInput {
            entries: vec![entry.clone()],
        };
        let value = serde_json::to_value(&input).unwrap();
        assert_eq!(
            value,
            json!({"entries": [{
                "id": "tab-1", "name": "a.md", "pathHint": "C:\\doc\\a.md",
                "text": "draft", "savedText": "saved", "updatedAt": 1700000000000.0
            }]})
        );
        let back: JournalFlushInput = serde_json::from_value(value).unwrap();
        assert_eq!(back.entries, vec![entry]);
    }
}
