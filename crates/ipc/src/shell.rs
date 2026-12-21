//! 外壳标题栏分组（旧 `shell.*` / `host:shell:*`）。
//!
//! 旧 `reportTitlebarColors` 是单向 send；`mica` 是启动握手值（`MICA_ARGV_FLAG`），不是 IPC，
//! 不设 command（见 `docs/architecture/ipc-contract.md`）。

use serde::{Deserialize, Serialize};

/// `host_shell_report_titlebar` 入参（旧 `send('host:shell:titlebar', { color, symbolColor })`，单向）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellTitlebarInput {
    pub color: String,
    pub symbol_color: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn titlebar_input_matches_ts_shape() {
        let input: ShellTitlebarInput =
            serde_json::from_value(json!({"color": "#ffffff", "symbolColor": "#000000"})).unwrap();
        assert_eq!(input.color, "#ffffff");
        assert_eq!(input.symbol_color, "#000000");
    }
}
