//! 启动计时分组（旧 `startup.mark` / `host:startup:mark`，单向；火后不管）。

use serde::{Deserialize, Serialize};

/// 时刻种类（旧 `'firstFrame' | 'interactive' | 'document'`）。
///
/// 传的是**时刻种类**不是时间戳：统一由宿主在收到回调那一刻取时间。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StartupMark {
    FirstFrame,
    Interactive,
    Document,
}

/// 启动文档种类（旧 `'none' | 'file'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StartupDocKind {
    None,
    File,
}

/// `mark` 的 `doc` 附注（旧 `{ kind, name, bytes }`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupDoc {
    pub kind: StartupDocKind,
    #[serde(default)]
    pub name: Option<String>,
    pub bytes: u64,
}

/// `host_startup_mark` 入参（旧 `send('host:startup:mark', { mark, doc? })`，单向）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupMarkInput {
    pub mark: StartupMark,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub doc: Option<StartupDoc>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn startup_mark_matches_ts_shape() {
        let input: StartupMarkInput =
            serde_json::from_value(json!({"mark": "first-frame"})).unwrap();
        assert_eq!(input.mark, StartupMark::FirstFrame);
        assert_eq!(input.doc, None);
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"mark": "first-frame"})
        );
        let input: StartupMarkInput = serde_json::from_value(json!({
            "mark": "document",
            "doc": {"kind": "file", "name": "a.md", "bytes": 12}
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"mark": "document", "doc": {"kind": "file", "name": "a.md", "bytes": 12}})
        );
    }
}
