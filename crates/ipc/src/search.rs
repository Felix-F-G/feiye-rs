//! 全局搜索分组（旧 `search.*` / `host:search:*`）。
//!
//! 事件流经 `host://search/batch` 广播，事件带 `generation` 供渲染层丢弃旧轮迟到事件。

use serde::{Deserialize, Serialize};

/// 发起扫描的入参（旧 `HostSearchStartInput`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchStartInput {
    /// 调用方轮次令牌，原样回显。
    pub generation: u32,
    pub query: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub case_sensitive: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub word: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub regex: Option<bool>,
    /// 工作区根绝对路径（渲染层保证非空）。
    pub root: String,
}

/// 取消一轮扫描的入参（旧 `send('host:search:cancel', generation)`，单向；幂等）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCancelInput {
    pub generation: u32,
}

/// 一条命中（旧 `SearchMatch`）：行 1 基；from/to 是行内绝对偏移（0 基）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub path: String,
    pub line: u32,
    pub from: u32,
    pub to: u32,
    pub preview: String,
    pub preview_from: u32,
    pub preview_to: u32,
}

/// `invalid-query` 的 reason（旧 `'empty' | 'newline'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchInvalidQueryReason {
    Empty,
    Newline,
}

/// 搜索事件（旧 `SearchEvent = SearchEventKind & { generation?: number }`）。
///
/// 用 `type` 判别；`generation` 可选、原样回显。终态事件
/// （`invalid-query` / `cancelled` / `done`）之后不再有事件。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
pub enum SearchEvent {
    Batch {
        matches: Vec<SearchMatch>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        generation: Option<u32>,
    },
    Progress {
        scanned: u64,
        total: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        generation: Option<u32>,
    },
    InvalidQuery {
        reason: SearchInvalidQueryReason,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        generation: Option<u32>,
    },
    Cancelled {
        scanned: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        generation: Option<u32>,
    },
    Done {
        match_count: u64,
        file_count: u64,
        truncated: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        generation: Option<u32>,
    },
}

/// `host_search_start` 响应：无返回内容。
pub type SearchStartResponse = ();
/// `host_search_cancel` 响应：单向，无返回内容。
pub type SearchCancelResponse = ();

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn batch_event_carries_generation_and_camel_case_match_fields() {
        let event = SearchEvent::Batch {
            matches: vec![SearchMatch {
                path: "a.md".into(),
                line: 3,
                from: 2,
                to: 5,
                preview: "foo bar".into(),
                preview_from: 2,
                preview_to: 5,
            }],
            generation: Some(7),
        };
        assert_eq!(
            serde_json::to_value(&event).unwrap(),
            json!({
                "type": "batch",
                "matches": [{
                    "path": "a.md", "line": 3, "from": 2, "to": 5,
                    "preview": "foo bar", "previewFrom": 2, "previewTo": 5
                }],
                "generation": 7
            })
        );
    }

    #[test]
    fn terminal_event_variants_match_ts_union() {
        assert_eq!(
            serde_json::to_value(SearchEvent::InvalidQuery {
                reason: SearchInvalidQueryReason::Newline,
                generation: Some(1),
            })
            .unwrap(),
            json!({"type": "invalid-query", "reason": "newline", "generation": 1})
        );
        assert_eq!(
            serde_json::to_value(SearchEvent::Cancelled {
                scanned: 4,
                generation: None,
            })
            .unwrap(),
            json!({"type": "cancelled", "scanned": 4})
        );
        assert_eq!(
            serde_json::to_value(SearchEvent::Done {
                match_count: 2,
                file_count: 1,
                truncated: false,
                generation: Some(3),
            })
            .unwrap(),
            json!({"type": "done", "matchCount": 2, "fileCount": 1, "truncated": false, "generation": 3})
        );
        assert_eq!(
            serde_json::to_value(SearchEvent::Progress {
                scanned: 1,
                total: 2,
                generation: Some(3),
            })
            .unwrap(),
            json!({"type": "progress", "scanned": 1, "total": 2, "generation": 3})
        );
    }

    #[test]
    fn start_input_defaults_options_to_none() {
        let input: SearchStartInput =
            serde_json::from_value(json!({"generation": 1, "query": "x", "root": "C:\\doc"}))
                .unwrap();
        assert_eq!(input.case_sensitive, None);
        assert_eq!(input.word, None);
        assert_eq!(input.regex, None);
    }
}
