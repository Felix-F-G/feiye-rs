//! 应用身份 / 单入口应用菜单 / 顶层 command（旧 `appInfo.*`、`appMenu.*`、`describe`、`open-external`）。

use crate::types::{
    AppVersion, DescribeResponse, HostAppMenuInvokeRequest, HostAppMenuInvokeResult,
};
use serde::{Deserialize, Serialize};

/// `host_describe` 响应（旧 `HostInfo`）。
pub type DescribeResult = DescribeResponse;

/// `host_open_external` 入参（旧 `invoke('host:open-external', url)`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenExternalInput {
    pub url: String,
}

/// `host_app_version` 响应（旧 `app.getVersion()`；关于弹窗版本号唯一来源）。
pub type AppVersionResponse = AppVersion;

/// `host_appmenu_invoke` 入参（旧 `HostAppMenuInvokeRequest`）。
pub type AppMenuInvokeInput = HostAppMenuInvokeRequest;

/// `host_appmenu_invoke` 响应（旧 `HostAppMenuInvokeResult`）。
pub type AppMenuInvokeResponse = HostAppMenuInvokeResult;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn appmenu_invoke_request_omits_missing_path() {
        let request: AppMenuInvokeInput =
            serde_json::from_value(json!({"id": "settings.open"})).unwrap();
        assert_eq!(request.path, None);
        assert_eq!(
            serde_json::to_value(&request).unwrap(),
            json!({"id": "settings.open"})
        );
        let request: AppMenuInvokeInput =
            serde_json::from_value(json!({"id": "recent.open", "path": "C:\\a.md"})).unwrap();
        assert_eq!(request.path.as_deref(), Some("C:\\a.md"));
    }
}
