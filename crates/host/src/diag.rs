//! 诊断落盘（R4-1c；对齐旧 `shared/diag.ts` 的 `sanitizeDiagEntry` + `main/diag-log.ts`）。
//!
//! 字段白名单 + 长度上限在 [`sanitize_diag_entry`] 钉死（只记主动构造的字段：level/event/message/stack/extra，
//! 不含文档内容；超长截断留标记）。落盘 = JSONL 追加 + 按大小轮转（默认 1MB × 3 份，`main.log`/`renderer.log`）。
//! 写失败绝不影响应用：只吞掉（旧仓 console 一次，Rust 侧静默）。条目以 `serde_json::Value` 进（app 层从
//! `HostDiagEntry` 转），坏条目整条丢弃由调用方记坏行。

use serde_json::{Map, Value};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

/// 事件名最大长度（旧 `DIAG_EVENT_MAX`）。
pub const DIAG_EVENT_MAX: usize = 64;
/// `extra` 键最大长度（旧 `DIAG_KEY_MAX`）。
pub const DIAG_KEY_MAX: usize = 64;
/// `message` 最大长度（旧 `DIAG_MESSAGE_MAX`）。
pub const DIAG_MESSAGE_MAX: usize = 2000;
/// `stack` 最大长度（旧 `DIAG_STACK_MAX`）。
pub const DIAG_STACK_MAX: usize = 4000;
/// `extra` 最多键数（旧 `DIAG_EXTRA_KEYS_MAX`）。
pub const DIAG_EXTRA_KEYS_MAX: usize = 10;
/// `extra` 字符串值最大长度（旧 `DIAG_EXTRA_VALUE_MAX`）。
pub const DIAG_EXTRA_VALUE_MAX: usize = 500;
/// 单日志文件上限（旧默认 `maxBytes`：1 MB）。
pub const DIAG_LOG_MAX_BYTES: u64 = 1_000_000;
/// 轮转保留份数（旧默认 `keep`：3）。
pub const DIAG_LOG_KEEP: usize = 3;

/// 超长截断并留标记（旧 `capText`；按 UTF-16 码元计长度，与 JS `.length` 同口径）。
fn cap_text(value: Option<&Value>, max: usize) -> Option<String> {
    let text = value?.as_str()?;
    let units: Vec<u16> = text.encode_utf16().collect();
    if units.len() <= max {
        return Some(text.to_string());
    }
    let cut = String::from_utf16_lossy(&units[..max]);
    Some(format!("{cut}…(+{} 字符截断)", units.len() - max))
}

/// 任意来路 → 合法条目；整条不可用返回 `None`（调用方丢弃并记坏行；旧 `sanitizeDiagEntry`）。
///
/// 白名单：`level` 三档、`event` 非空字符串（截断）、`message`/`stack` 字符串截断、`extra` 只收标量值且最多 10 键；
/// 其余字段一律不进日志。
pub fn sanitize_diag_entry(raw: &Value) -> Option<Value> {
    let input = raw.as_object()?;
    let level = match input.get("level").and_then(Value::as_str) {
        Some("info") => "info",
        Some("warn") => "warn",
        Some("error") => "error",
        _ => return None,
    };
    let event = cap_text(input.get("event"), DIAG_EVENT_MAX)?;
    if event.is_empty() {
        return None;
    }
    let mut out = Map::new();
    out.insert("level".to_string(), Value::String(level.to_string()));
    out.insert("event".to_string(), Value::String(event));
    if let Some(message) = cap_text(input.get("message"), DIAG_MESSAGE_MAX) {
        out.insert("message".to_string(), Value::String(message));
    }
    if let Some(stack) = cap_text(input.get("stack"), DIAG_STACK_MAX) {
        out.insert("stack".to_string(), Value::String(stack));
    }
    if let Some(extra_input) = input.get("extra").and_then(Value::as_object) {
        let mut extra = Map::new();
        for (key, value) in extra_input {
            if extra.len() >= DIAG_EXTRA_KEYS_MAX {
                break;
            }
            let Some(scalar) = scalar_value(value) else {
                continue;
            };
            let key: String = key.chars().take(DIAG_KEY_MAX).collect();
            extra.insert(key, scalar);
        }
        if !extra.is_empty() {
            out.insert("extra".to_string(), Value::Object(extra));
        }
    }
    Some(Value::Object(out))
}

fn scalar_value(value: &Value) -> Option<Value> {
    match value {
        Value::Null => Some(Value::Null),
        Value::Bool(flag) => Some(Value::Bool(*flag)),
        Value::Number(number) => Some(Value::Number(number.clone())),
        Value::String(text) => Some(Value::String(
            cap_text(Some(&Value::String(text.clone())), DIAG_EXTRA_VALUE_MAX).unwrap_or_default(),
        )),
        _ => None,
    }
}

/// 诊断日志（旧 `createDiagLogger`）：`<dir>/<base>.log` JSONL 追加 + 按大小轮转（`base.1.log`…`base.<keep>.log`）。
#[derive(Debug, Clone)]
pub struct DiagLogger {
    dir: PathBuf,
    base: String,
    max_bytes: u64,
    keep: usize,
}

impl DiagLogger {
    /// 指定目录/基名/上限；目录不存在时在首次写时创建（旧 `mkdirSync(dir, {recursive:true})`）。
    pub fn new(dir: impl Into<PathBuf>, base: &str, max_bytes: u64, keep: usize) -> Self {
        Self {
            dir: dir.into(),
            base: base.to_string(),
            max_bytes,
            keep,
        }
    }

    /// 当前活动文件绝对路径（错误卡展示 / 用户找日志用；旧 `file`）。
    pub fn file(&self) -> PathBuf {
        self.dir.join(format!("{}.log", self.base))
    }

    fn rotate(&self) {
        // base.<keep>.log 删 → 逐档后移 → base.log 让位成 base.1.log。缺档静默跳过（轮转不追求严格连续，追求永远可写）。
        let _ = fs::remove_file(self.dir.join(format!("{}.{}.log", self.base, self.keep)));
        for index in (1..self.keep).rev() {
            let from = self.dir.join(format!("{}.{index}.log", self.base));
            let to = self.dir.join(format!("{}.{}.log", self.base, index + 1));
            let _ = fs::rename(from, to);
        }
        let _ = fs::rename(self.file(), self.dir.join(format!("{}.1.log", self.base)));
    }

    /// 追加一条 JSONL（旧 `log(entry)`）：`{ ts, ...entry }`；超过 `max_bytes` 先轮转；写失败吞掉。
    pub fn log(&self, entry: &Value) {
        let line = format!("{}\n", self.log_line(entry));
        let file = self.file();
        let _ = fs::create_dir_all(&self.dir);
        let size = fs::metadata(&file).map(|meta| meta.len()).unwrap_or(0);
        if size > 0 && size + line.len() as u64 > self.max_bytes {
            self.rotate();
        }
        if let Ok(mut handle) = OpenOptions::new().create(true).append(true).open(&file) {
            let _ = handle.write_all(line.as_bytes());
        }
    }

    /// 一行 JSONL 文本（含 `ts` 与条目字段；旧 `JSON.stringify({ ts, ...entry })`）。
    pub fn log_line(&self, entry: &Value) -> String {
        let mut object = Map::new();
        object.insert("ts".to_string(), Value::String(iso_now_utc()));
        if let Some(fields) = entry.as_object() {
            for (key, value) in fields {
                object.insert(key.clone(), value.clone());
            }
        }
        Value::Object(object).to_string()
    }
}

/// 当前 UTC 时间 ISO 8601（旧 `new Date().toISOString()`，如 `2026-12-23T09:00:00.000Z`）。
pub fn iso_now_utc() -> String {
    iso_from_epoch_ms(now_epoch_ms())
}

/// epoch ms → ISO 8601 UTC（毫秒 3 位；`chrono` 的 `to_rfc3339_opts` 同形）。
pub fn iso_from_epoch_ms(epoch_ms: f64) -> String {
    use chrono::{TimeZone, Utc};
    let millis = epoch_ms.trunc() as i64;
    Utc.timestamp_millis_opt(millis)
        .single()
        .map(|date| date.format("%Y-%m-%dT%H:%M:%S%.3fZ").to_string())
        .unwrap_or_else(|| "1970-01-01T00:00:00.000Z".to_string())
}

/// 当前 epoch ms。
pub fn now_epoch_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as f64)
        .unwrap_or(0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use serde_json::json;

    #[test]
    fn sanitize_whitelists_fields_and_truncates() {
        // 合法条目：只留白名单字段，其余丢弃
        let raw = json!({
            "level": "error",
            "event": "unhandledrejection",
            "message": "boom",
            "stack": "at x",
            "extra": {"count": 2, "ok": true, "note": "x", "none": null, "nested": {"a": 1}},
            "secret": "不该进日志"
        });
        let clean = sanitize_diag_entry(&raw).unwrap();
        assert_eq!(
            clean,
            json!({
                "level": "error",
                "event": "unhandledrejection",
                "message": "boom",
                "stack": "at x",
                "extra": {"count": 2, "ok": true, "note": "x", "none": null}
            })
        );
        // 坏 level / 空 event / 非对象 → 整条丢弃
        assert_eq!(
            sanitize_diag_entry(&json!({"level": "debug", "event": "x"})),
            None
        );
        assert_eq!(
            sanitize_diag_entry(&json!({"level": "info", "event": ""})),
            None
        );
        assert_eq!(
            sanitize_diag_entry(&json!({"level": "info", "event": 7})),
            None
        );
        assert_eq!(sanitize_diag_entry(&json!("nope")), None);
        // 超长截断并留标记
        let long = "a".repeat(70);
        let clean = sanitize_diag_entry(&json!({"level": "info", "event": long})).unwrap();
        let event = clean["event"].as_str().unwrap();
        assert!(event.starts_with(&"a".repeat(64)));
        assert!(event.ends_with("…(+6 字符截断)"), "{event}");
        // extra 最多 10 键、字符串值截到 500
        let mut extra = serde_json::Map::new();
        for index in 0..20 {
            extra.insert(format!("k{index}"), Value::String("v".into()));
        }
        let clean =
            sanitize_diag_entry(&json!({"level": "warn", "event": "e", "extra": extra})).unwrap();
        assert_eq!(clean["extra"].as_object().unwrap().len(), 10);
        let long_value = "v".repeat(600);
        let clean = sanitize_diag_entry(
            &json!({"level": "warn", "event": "e", "extra": {"k": long_value}}),
        )
        .unwrap();
        let value = clean["extra"]["k"].as_str().unwrap();
        assert!(value.starts_with(&"v".repeat(500)));
        assert!(value.contains("字符截断"));
    }

    #[test]
    fn diag_logger_appends_jsonl_and_rotates() {
        let dir = TempDir::new("diag-log");
        let logger = DiagLogger::new(dir.path(), "main", 300, 2);
        assert_eq!(logger.file(), dir.path().join("main.log"));
        // 写一条：JSONL 一行，含 ts 与条目字段
        logger.log(
            &json!({"level": "info", "event": "app-start", "extra": {"version": "2.0.0-beta.1"}}),
        );
        let raw = fs::read_to_string(logger.file()).unwrap();
        assert!(raw.ends_with('\n'));
        let parsed: Value = serde_json::from_str(raw.trim()).unwrap();
        assert_eq!(parsed["level"], "info");
        assert_eq!(parsed["event"], "app-start");
        assert!(parsed["ts"].as_str().unwrap().ends_with('Z'));
        // 超过上限触发轮转：main.log 让位成 main.1.log，新条目写回 main.log
        let big = json!({"level": "warn", "event": "big", "message": "x".repeat(280)});
        logger.log(&big);
        assert!(dir.path().join("main.1.log").exists());
        let current = fs::read_to_string(logger.file()).unwrap();
        assert!(current.contains("\"event\":\"big\""), "{current}");
        // keep=2：再写触发轮转，最老一档删除，保留 main.1/main.2
        logger.log(&json!({"level": "warn", "event": "big2", "message": "y".repeat(280)}));
        assert!(dir.path().join("main.1.log").exists());
        assert!(dir.path().join("main.2.log").exists());
        assert!(!dir.path().join("main.3.log").exists());
        // 写失败不 panic（把目录换成文件）
        let bad_dir = TempDir::new("diag-log-bad");
        let bad_file = bad_dir.path().join("not-a-dir");
        fs::write(&bad_file, "x").unwrap();
        DiagLogger::new(&bad_file, "main", 100, 2).log(&json!({"level": "info", "event": "x"}));
    }

    #[test]
    fn iso_timestamp_matches_js_shape() {
        assert_eq!(iso_from_epoch_ms(0.0), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            iso_from_epoch_ms(1_700_000_000_000.0),
            "2023-11-14T22:13:20.000Z"
        );
    }
}
