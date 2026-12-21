//! 本地图片协议分组（旧 `assets.sync` / `host:assets:sync`，单向）。
//!
//! 旧 preload 的 `sync(docPaths)` 直接 `send` 数组；Tauri invoke 参数必须是对象，
//! 故入参落成 `{ docPaths }`（`AssetsSyncInput`）。

use serde::{Deserialize, Serialize};

/// `host_assets_sync` 入参（旧 `send('host:assets:sync', docPaths)`，单向）。
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetsSyncInput {
    /// 当前打开的全部文档路径；空数组 = 没有可服务目录。
    #[serde(default)]
    pub doc_paths: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn assets_sync_args_object_matches_ts_array_payload() {
        let input: AssetsSyncInput =
            serde_json::from_value(json!({"docPaths": ["C:\\doc\\a.md"]})).unwrap();
        assert_eq!(input.doc_paths, vec!["C:\\doc\\a.md".to_string()]);
        assert_eq!(
            serde_json::to_value(&input).unwrap(),
            json!({"docPaths": ["C:\\doc\\a.md"]})
        );
    }
}
