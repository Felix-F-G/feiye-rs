//! 远程图代取分组（旧 `remoteImage.fetch` / `host:remote-image:fetch`，ADR-0014）。
//!
//! URL 判定（拒绝面逐跳）在宿主侧；失败形状 `ok:false` + `reason`，不 reject。

use crate::types::RemoteImageResult;
use serde::{Deserialize, Serialize};

/// `host_remote_image_fetch` 入参（旧 `invoke('host:remote-image:fetch', url)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteImageFetchInput {
    pub url: String,
}

/// `host_remote_image_fetch` 响应（旧 `RemoteImageResult`）。
pub type RemoteImageFetchResponse = RemoteImageResult;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn remote_image_result_matches_ts_shape() {
        let result = RemoteImageResult {
            ok: false,
            status: 403,
            mime: None,
            bytes: None,
            reason: Some("blocked-host".into()),
        };
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            json!({"ok": false, "status": 403, "reason": "blocked-host"})
        );
        let result = RemoteImageResult {
            ok: true,
            status: 200,
            mime: Some("image/png".into()),
            bytes: Some(vec![1, 2]),
            reason: None,
        };
        assert_eq!(
            serde_json::to_value(&result).unwrap(),
            json!({"ok": true, "status": 200, "mime": "image/png", "bytes": [1, 2]})
        );
    }
}
