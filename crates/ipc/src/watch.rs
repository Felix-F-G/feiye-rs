//! 工作区监听分组（旧 `watch.*` / `host:watch:*`）。
//!
//! `sync` 单向整体替换监听面；外部变更/降级经 `host://watch/*` 推给渲染层。

pub use crate::types::{HostWatchEvent, HostWatchEventKind, HostWatchTargets};

/// `host_watch_sync` 入参 = 旧 `HostWatchTargets`（旧 `send('host:watch:sync', { root, files })`，单向）。
pub type WatchSyncInput = HostWatchTargets;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn watch_targets_match_ts_shape() {
        let targets: WatchSyncInput =
            serde_json::from_value(json!({"root": "C:\\doc", "files": ["C:\\doc\\a.md"]})).unwrap();
        assert_eq!(targets.root.as_deref(), Some("C:\\doc"));
        assert_eq!(targets.files, vec!["C:\\doc\\a.md".to_string()]);
        let empty: WatchSyncInput =
            serde_json::from_value(json!({"root": null, "files": []})).unwrap();
        assert_eq!(empty.root, None);
        assert!(empty.files.is_empty());
    }
}
