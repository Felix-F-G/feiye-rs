//! 启动计时插桩（R4-1c；对齐旧 `main/startup-timings.ts`，M1-139）。
//!
//! 口径：平台数据目录下 `HEHYMD/startup-timings.log`（= userData 根，与 `logs/` 同级）；每次启动一行
//! JSON（版本、冷/热、五段耗时、首启文档身份（形状＋大小，**不含正文**）、机器时区）；滚动保留最近 20 次，
//! 末行是最近一次；六时刻缺哪个段写 `null`，不猜不补零；冷＝本次启动前日志文件不存在。
//!
//! 与旧仓的差异：旧仓在「首个文档装载完」之后**异步**落盘；本实现 `document` mark 时同步原子写
//! （文件几 KB；不引异步运行时），另由 app 层 60s 兜底 `finish`。时间戳由调用方传 `now_ms`（假时钟单测）。

use crate::diag::{iso_from_epoch_ms, now_epoch_ms};
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// 启动计时日志文件名（旧 `STARTUP_LOG_FILENAME`）。
pub const STARTUP_LOG_FILENAME: &str = "startup-timings.log";
/// 滚动上限（旧 `STARTUP_LOG_MAX_ENTRIES`：跑够 21 次后行数不超过 20）。
pub const STARTUP_LOG_MAX_ENTRIES: usize = 20;

/// 冷/热（旧 `StartupMode`）：冷＝本次启动前日志文件不存在。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupMode {
    Cold,
    Warm,
}

impl StartupMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Cold => "cold",
            Self::Warm => "warm",
        }
    }
}

/// 六时刻里的标记种类（旧 `StartupMark` + main 侧 `mainLog`/`window`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartupMark {
    MainLog,
    Window,
    FirstFrame,
    Interactive,
    Document,
}

/// 首启文档身份（旧 `StartupDocIdentity`）：只记形状与大小，不记正文。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StartupDocIdentity {
    pub kind: String,
    pub name: Option<String>,
    pub bytes: u64,
}

impl Default for StartupDocIdentity {
    fn default() -> Self {
        Self {
            kind: "none".to_string(),
            name: None,
            bytes: 0,
        }
    }
}

/// 文档身份净化（旧 `sanitizeDocIdentity`）：名字剥控制字符、截到 80 字；字节数非负整数取整；非 file 一律 none。
pub fn sanitize_doc_identity(raw: Option<&Value>) -> StartupDocIdentity {
    let Some(record) = raw.and_then(Value::as_object) else {
        return StartupDocIdentity::default();
    };
    if record.get("kind").and_then(Value::as_str) != Some("file") {
        return StartupDocIdentity::default();
    }
    let name = record
        .get("name")
        .and_then(Value::as_str)
        .map(|name| {
            let cleaned: String = name
                .chars()
                .filter(|ch| !((*ch as u32) <= 0x1f || *ch == '\u{7f}'))
                .take(80)
                .collect();
            cleaned
        })
        .filter(|name| !name.is_empty());
    let bytes = record
        .get("bytes")
        .and_then(Value::as_f64)
        .filter(|value| value.is_finite() && *value >= 0.0)
        .map(|value| value.round() as u64)
        .unwrap_or(0);
    StartupDocIdentity {
        kind: "file".to_string(),
        name,
        bytes,
    }
}

fn elapsed(from: Option<f64>, to: Option<f64>) -> Option<f64> {
    let (from, to) = (from?, to?);
    let value = to - from;
    if value >= 0.0 {
        Some(value.round())
    } else {
        None
    }
}

/// 六个时刻（ms 纪元）；只有 `process` 必填，其余缺＝该段 `null`（旧 `StartupTimestamps`）。
#[derive(Debug, Clone, Copy, Default)]
pub struct StartupMarks {
    pub process: f64,
    pub main_log: Option<f64>,
    pub window: Option<f64>,
    pub first_frame: Option<f64>,
    pub interactive: Option<f64>,
    pub document: Option<f64>,
}

/// 数字输出对齐旧 `JSON.stringify`：整数值不带 `.0`（毫秒/字节都是整数）。
fn json_number(value: f64) -> Value {
    if !value.is_finite() {
        return Value::Null;
    }
    if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        return Value::from(value as i64);
    }
    serde_json::Number::from_f64(value)
        .map(Value::Number)
        .unwrap_or(Value::Null)
}

/// 六时刻 + 上下文 → 一行条目（旧 `buildStartupEntry`）。缺段为 `null`，不补零。
pub fn build_startup_entry(
    marks: &StartupMarks,
    version: &str,
    mode: StartupMode,
    doc: &StartupDocIdentity,
    now_ms: f64,
) -> Value {
    let mut segments = Map::new();
    segments.insert(
        "processToMainLog".to_string(),
        elapsed(Some(marks.process), marks.main_log).map_or(Value::Null, json_number),
    );
    segments.insert(
        "mainLogToWindow".to_string(),
        elapsed(marks.main_log, marks.window).map_or(Value::Null, json_number),
    );
    segments.insert(
        "windowToFirstFrame".to_string(),
        elapsed(marks.window, marks.first_frame).map_or(Value::Null, json_number),
    );
    segments.insert(
        "firstFrameToInteractive".to_string(),
        elapsed(marks.first_frame, marks.interactive).map_or(Value::Null, json_number),
    );
    segments.insert(
        "interactiveToDocument".to_string(),
        elapsed(marks.interactive, marks.document).map_or(Value::Null, json_number),
    );
    let last = [
        marks.document,
        marks.interactive,
        marks.first_frame,
        marks.window,
        marks.main_log,
    ]
    .into_iter()
    .flatten()
    .fold(None::<f64>, |acc, value| match acc {
        Some(current) if current >= value => Some(current),
        _ => Some(value),
    });
    let total_ms = elapsed(Some(marks.process), last).unwrap_or(0.0);
    let tz_offset_minutes = (chrono::Local::now().offset().local_minus_utc() as f64) / 60.0;
    let timezone = iana_time_zone::get_timezone().unwrap_or_else(|_| "unknown".to_string());

    let mut object = Map::new();
    object.insert("ts".to_string(), Value::String(iso_from_epoch_ms(now_ms)));
    object.insert("version".to_string(), Value::String(version.to_string()));
    object.insert("mode".to_string(), Value::String(mode.as_str().to_string()));
    object.insert("totalMs".to_string(), json_number(total_ms));
    object.insert("segments".to_string(), Value::Object(segments));
    let mut first_doc = Map::new();
    first_doc.insert("kind".to_string(), Value::String(doc.kind.clone()));
    first_doc.insert(
        "name".to_string(),
        doc.name.clone().map_or(Value::Null, Value::String),
    );
    first_doc.insert("bytes".to_string(), json_number(doc.bytes as f64));
    object.insert("firstDoc".to_string(), Value::Object(first_doc));
    object.insert("timezone".to_string(), Value::String(timezone));
    object.insert(
        "tzOffsetMinutes".to_string(),
        json_number(tz_offset_minutes),
    );
    Value::Object(object)
}

/// 只留最近 `max_entries` 行非空 JSON 对象内容——坏行（非 JSON）一并丢，读数不夹垃圾（旧 `trimStartupLines`）。
pub fn trim_startup_lines(text: &str, max_entries: usize) -> Vec<String> {
    let valid: Vec<String> = text
        .split('\n')
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter(|line| {
            serde_json::from_str::<Value>(line)
                .map(|value| value.is_object())
                .unwrap_or(false)
        })
        .map(str::to_string)
        .collect();
    let skip = valid.len().saturating_sub(max_entries);
    valid.into_iter().skip(skip).collect()
}

/// 读旧文件（不存在/读不出＝空）→ 截尾 → 追加新行 → 临时文件改名写回（旧 `persistStartupEntry`）。
pub fn persist_startup_entry(
    dir: &Path,
    entry: &Value,
    max_entries: usize,
) -> std::io::Result<PathBuf> {
    let file = dir.join(STARTUP_LOG_FILENAME);
    let previous = fs::read_to_string(&file).unwrap_or_default();
    let mut lines = trim_startup_lines(&previous, max_entries.saturating_sub(1));
    lines.push(entry.to_string());
    let mut content = lines.join("\n");
    content.push('\n');
    let temp = file.with_extension(format!("log.{}.tmp", std::process::id()));
    fs::write(&temp, content)?;
    fs::rename(&temp, &file)?;
    Ok(file)
}

/// 启动计时状态（旧 `createStartupTimings` 的同步 Rust 对应）。
pub struct StartupTimings {
    dir: PathBuf,
    version: String,
    mode: StartupMode,
    max_entries: usize,
    marks: StartupMarks,
    doc: StartupDocIdentity,
    written: bool,
}

impl StartupTimings {
    /// 建状态：`process_started_at` 由调用方给（进程起点近似）；冷/热按日志文件是否已存在判定。
    pub fn new(dir: impl Into<PathBuf>, version: &str, process_started_at: f64) -> Self {
        let dir = dir.into();
        let mode = if dir.join(STARTUP_LOG_FILENAME).exists() {
            StartupMode::Warm
        } else {
            StartupMode::Cold
        };
        Self {
            dir,
            version: version.to_string(),
            mode,
            max_entries: STARTUP_LOG_MAX_ENTRIES,
            marks: StartupMarks {
                process: process_started_at,
                ..Default::default()
            },
            doc: StartupDocIdentity::default(),
            written: false,
        }
    }

    /// 日志绝对路径。
    pub fn file(&self) -> PathBuf {
        self.dir.join(STARTUP_LOG_FILENAME)
    }

    /// 冷/热。
    pub fn mode(&self) -> StartupMode {
        self.mode
    }

    fn set_once(&mut self, mark: StartupMark, now_ms: f64) {
        let slot = match mark {
            StartupMark::MainLog => &mut self.marks.main_log,
            StartupMark::Window => &mut self.marks.window,
            StartupMark::FirstFrame => &mut self.marks.first_frame,
            StartupMark::Interactive => &mut self.marks.interactive,
            StartupMark::Document => &mut self.marks.document,
        };
        if slot.is_none() {
            *slot = Some(now_ms);
        }
    }

    /// 打点（旧 `mark`/`markFromRenderer`）：已打过的时刻不覆盖；`Document` 带文档身份并收笔写盘。
    pub fn mark(&mut self, mark: StartupMark, doc: Option<&Value>, now_ms: f64) {
        if mark == StartupMark::Document {
            self.doc = sanitize_doc_identity(doc);
            self.set_once(StartupMark::Document, now_ms);
            let _ = self.finish(now_ms);
            return;
        }
        self.set_once(mark, now_ms);
    }

    /// 收笔（旧 `finish`）：写一行 JSON（滚动 20 条）；幂等；写失败吞掉。返回写盘路径（失败 `None`）。
    pub fn finish(&mut self, now_ms: f64) -> Option<PathBuf> {
        if self.written {
            return None;
        }
        self.written = true;
        let entry = build_startup_entry(&self.marks, &self.version, self.mode, &self.doc, now_ms);
        persist_startup_entry(&self.dir, &entry, self.max_entries).ok()
    }

    /// 是否已收笔。
    pub fn written(&self) -> bool {
        self.written
    }

    /// 当前时刻（诊断/测试用）。
    pub fn marks(&self) -> StartupMarks {
        self.marks
    }
}

/// 读启动日志条目数（旧 `readStartupLogCount`；诊断/自检用）。
pub fn read_startup_log_count(dir: &Path) -> usize {
    fs::read_to_string(dir.join(STARTUP_LOG_FILENAME))
        .map(|text| trim_startup_lines(&text, STARTUP_LOG_MAX_ENTRIES).len())
        .unwrap_or(0)
}

/// 当前 epoch ms（`now_epoch_ms` 的便捷转发）。
pub fn now_ms() -> f64 {
    now_epoch_ms()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use serde_json::json;

    #[test]
    fn doc_identity_sanitizes() {
        assert_eq!(sanitize_doc_identity(None), StartupDocIdentity::default());
        assert_eq!(
            sanitize_doc_identity(Some(&json!({"kind": "none", "name": "a.md", "bytes": 5}))),
            StartupDocIdentity::default()
        );
        let doc = sanitize_doc_identity(Some(&json!({
            "kind": "file", "name": "a\u{0001}b.md", "bytes": 12.6
        })));
        assert_eq!(doc.kind, "file");
        assert_eq!(doc.name.as_deref(), Some("ab.md"));
        assert_eq!(doc.bytes, 13);
        let long = "x".repeat(100);
        let doc = sanitize_doc_identity(Some(&json!({"kind": "file", "name": long, "bytes": -1})));
        assert_eq!(doc.name.unwrap().chars().count(), 80);
        assert_eq!(doc.bytes, 0);
    }

    #[test]
    fn entry_shape_matches_old_and_missing_segments_are_null() {
        let marks = StartupMarks {
            process: 1_000.0,
            main_log: Some(1_010.0),
            window: Some(1_030.0),
            first_frame: Some(1_100.0),
            interactive: Some(1_200.0),
            document: None,
        };
        let entry = build_startup_entry(
            &marks,
            "2.0.0-beta.1",
            StartupMode::Cold,
            &StartupDocIdentity::default(),
            1_300.0,
        );
        assert_eq!(entry["version"], "2.0.0-beta.1");
        assert_eq!(entry["mode"], "cold");
        assert_eq!(entry["totalMs"], 200);
        assert_eq!(entry["segments"]["processToMainLog"], 10);
        assert_eq!(entry["segments"]["mainLogToWindow"], 20);
        assert_eq!(entry["segments"]["windowToFirstFrame"], 70);
        assert_eq!(entry["segments"]["firstFrameToInteractive"], 100);
        assert_eq!(entry["segments"]["interactiveToDocument"], Value::Null);
        assert_eq!(
            entry["firstDoc"],
            json!({"kind": "none", "name": null, "bytes": 0})
        );
        assert!(entry["ts"].as_str().unwrap().ends_with('Z'));
        assert!(entry["timezone"].is_string());
        assert!(entry["tzOffsetMinutes"].is_number());
        // 全缺（只有 process）：totalMs 0、各段 null
        let entry = build_startup_entry(
            &StartupMarks {
                process: 5.0,
                ..Default::default()
            },
            "v",
            StartupMode::Warm,
            &StartupDocIdentity::default(),
            10.0,
        );
        assert_eq!(entry["totalMs"], 0);
        assert_eq!(entry["segments"]["processToMainLog"], Value::Null);
    }

    #[test]
    fn trim_keeps_last_valid_objects_and_drops_garbage() {
        let text = format!(
            "{}\nnot json\n{}\n[1,2]\n{}",
            json!({"n": 1}),
            json!({"n": 2}),
            json!({"n": 3})
        );
        let lines = trim_startup_lines(&text, 2);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0], json!({"n": 2}).to_string());
        assert_eq!(lines[1], json!({"n": 3}).to_string());
        assert_eq!(trim_startup_lines("", 20).len(), 0);
    }

    #[test]
    fn timings_roll_and_write_on_document_mark() {
        let dir = TempDir::new("startup");
        // 首次：冷；document mark 收笔写盘
        let mut timings = StartupTimings::new(dir.path(), "2.0.0-beta.1", 1_000.0);
        assert_eq!(timings.mode(), StartupMode::Cold);
        timings.mark(StartupMark::MainLog, None, 1_010.0);
        timings.mark(StartupMark::Window, None, 1_030.0);
        timings.mark(StartupMark::FirstFrame, None, 1_100.0);
        timings.mark(StartupMark::Interactive, None, 1_200.0);
        // 重复 mark 不覆盖（第一个到的是真实时刻）
        timings.mark(StartupMark::FirstFrame, None, 9_999.0);
        assert_eq!(timings.marks().first_frame, Some(1_100.0));
        assert!(!timings.written());
        timings.mark(
            StartupMark::Document,
            Some(&json!({"kind": "file", "name": "a.md", "bytes": 12})),
            1_250.0,
        );
        assert!(timings.written());
        let file = timings.file();
        let raw = fs::read_to_string(&file).unwrap();
        let parsed: Value = serde_json::from_str(raw.trim()).unwrap();
        assert_eq!(parsed["mode"], "cold");
        assert_eq!(parsed["totalMs"], 250);
        assert_eq!(parsed["segments"]["interactiveToDocument"], 50);
        assert_eq!(
            parsed["firstDoc"],
            json!({"kind": "file", "name": "a.md", "bytes": 12})
        );
        // 二次 finish 幂等（不再写）
        assert_eq!(timings.finish(9_999.0), None);
        assert_eq!(read_startup_log_count(dir.path()), 1);
        // 第二次启动：热；滚动保留最近 2 条（把上限调小验证 trim/persist）
        let mut timings = StartupTimings::new(dir.path(), "2.0.0-beta.1", 2_000.0);
        assert_eq!(timings.mode(), StartupMode::Warm);
        timings.mark(StartupMark::Document, None, 2_100.0);
        assert_eq!(read_startup_log_count(dir.path()), 2);
        // persist 上限：只留最近 2 条
        let entry = json!({"n": 3});
        persist_startup_entry(dir.path(), &entry, 2).unwrap();
        assert_eq!(read_startup_log_count(dir.path()), 2);
        let raw = fs::read_to_string(dir.path().join(STARTUP_LOG_FILENAME)).unwrap();
        assert!(raw.contains("\"n\":3"));
    }
}
