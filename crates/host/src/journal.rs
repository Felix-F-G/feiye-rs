//! 崩溃恢复日志（R4-1a：完整对齐旧 `packages/host/src/{journal,journal-file}.ts`）。
//!
//! 旧仓行为基线（1.12.2）：
//! - `JOURNAL_VERSION = 1`；`journal.json` 落在 userData（`%APPDATA%\HEHYMD\journal.json`）；
//! - journal 是**兜底**，不是第二个真值源——正常保存成功后对应条目就该被删掉；
//! - journal 坏了必须当作空，不能拦住启动（宁可丢兜底，也不能起不来）；
//! - `savedText` 记下「上次成功落盘的基线」，用来区分「真丢了内容」和「只是没来得及清」；
//! - 单条坏只丢那一条，不牵连整份；缺省字段有兜底（`name` 空 → `未命名.md`、`updatedAt` 非数字 → 0）；
//! - 写盘 = 同目录临时文件 + rename 原子写；读写失败只告警，不抛给渲染层。
//!
//! 纯模型（解析/校验/增删，不碰 fs）与文件后端（[`JsonFileJournal`]）分开；本 crate 不依赖
//! `fye-ipc`，`JournalEntry` 的 IPC 形状在 app 适配层映射（字段同名同义，camelCase 序列化）。

use crate::error::HostResult;
use crate::files;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

/// 当前 journal schema 版本（旧 `JOURNAL_VERSION`）。
pub const JOURNAL_VERSION: u64 = 1;
/// journal 文件名（userData 下，旧 `journal.json`）。
pub const JOURNAL_FILE_NAME: &str = "journal.json";

/// 崩溃恢复日志条目（旧 `JournalEntry`）：形状与 `crates/ipc/src/types.rs::JournalEntry` 一致。
#[derive(Debug, Clone, PartialEq)]
pub struct JournalEntry {
    /// 标签 id（`tabs` 的 id，不是文件名）。
    pub id: String,
    pub name: String,
    /// 绝对路径；未保存标签为空。
    pub path_hint: Option<String>,
    /// 崩溃前编辑器里的全文。
    pub text: String,
    /// 上次成功写盘的文本（判断是不是真丢了东西）。
    pub saved_text: String,
    /// 写入时间戳（epoch ms）。
    pub updated_at: f64,
}

impl JournalEntry {
    /// 转为 camelCase JSON 对象（旧 `JournalEntry` 序列化形状；`pathHint` 缺省不写）。
    pub fn to_json_value(&self) -> Value {
        let mut object = Map::new();
        object.insert("id".into(), Value::String(self.id.clone()));
        object.insert("name".into(), Value::String(self.name.clone()));
        if let Some(path_hint) = self.path_hint.as_deref() {
            object.insert("pathHint".into(), Value::String(path_hint.to_string()));
        }
        object.insert("text".into(), Value::String(self.text.clone()));
        object.insert("savedText".into(), Value::String(self.saved_text.clone()));
        object.insert(
            "updatedAt".into(),
            serde_json::Number::from_f64(self.updated_at)
                .map(Value::Number)
                .unwrap_or(Value::Null),
        );
        Value::Object(object)
    }

    /// 从任意 JSON 值解析一条（旧 `parseEntry`）：`id` 非空字符串、`text` 字符串是硬条件；
    /// 其余缺省/坏值逐项兜底。读不懂返回 `None`（只丢这一条）。
    pub fn from_json_value(value: &Value) -> Option<Self> {
        let object = value.as_object()?;
        let id = object.get("id")?.as_str().filter(|id| !id.is_empty())?;
        let text = object.get("text")?.as_str()?;
        let name = object
            .get("name")
            .and_then(Value::as_str)
            .filter(|name| !name.is_empty())
            .unwrap_or("未命名.md");
        let path_hint = object
            .get("pathHint")
            .and_then(Value::as_str)
            .filter(|path| !path.is_empty())
            .map(str::to_string);
        let saved_text = object
            .get("savedText")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let updated_at = object
            .get("updatedAt")
            .and_then(Value::as_f64)
            .filter(|value| value.is_finite())
            .unwrap_or(0.0);
        Some(Self {
            id: id.to_string(),
            name: name.to_string(),
            path_hint,
            text: text.to_string(),
            saved_text,
            updated_at,
        })
    }
}

/// 崩溃恢复日志状态（旧 `JournalState`）。
#[derive(Debug, Clone, PartialEq)]
pub struct JournalState {
    pub version: u64,
    pub entries: Vec<JournalEntry>,
}

/// 空 journal（旧 `emptyJournal`）。
pub fn empty_journal() -> JournalState {
    JournalState {
        version: JOURNAL_VERSION,
        entries: Vec::new(),
    }
}

/// 解析 journal 原文（旧 `parseJournal`）：**不抛**；空/坏 JSON/非对象/版本不认识一律空 journal；
/// 单条坏只丢那一条。
pub fn parse_journal(raw: Option<&str>) -> JournalState {
    let Some(raw) = raw.filter(|text| !text.is_empty()) else {
        return empty_journal();
    };
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return empty_journal();
    };
    let Some(object) = value.as_object() else {
        return empty_journal();
    };
    let version_ok = object
        .get("version")
        .and_then(Value::as_f64)
        .is_some_and(|version| version == JOURNAL_VERSION as f64);
    if !version_ok {
        return empty_journal();
    }
    let entries = object
        .get("entries")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(JournalEntry::from_json_value)
                .collect()
        })
        .unwrap_or_default();
    JournalState {
        version: JOURNAL_VERSION,
        entries,
    }
}

fn push_json_string(out: &mut String, value: &str) {
    match serde_json::to_string(value) {
        Ok(encoded) => out.push_str(&encoded),
        Err(_) => out.push_str("\"\""),
    }
}

/// 数字按旧 `JSON.stringify` 口径输出：整数值不带 `.0`，非有限值写 `null`。
fn push_json_number(out: &mut String, value: f64) {
    if !value.is_finite() {
        out.push_str("null");
    } else if value.fract() == 0.0 && value.abs() <= 9_007_199_254_740_992.0 {
        out.push_str(&(value as i64).to_string());
    } else if let Ok(encoded) = serde_json::to_string(&value) {
        out.push_str(&encoded);
    } else {
        out.push_str("null");
    }
}

/// 序列化 journal（旧 `serializeJournal` = `JSON.stringify`）：键序 `version, entries`；
/// 条目键序 `id, name, pathHint?, text, savedText, updatedAt`（`pathHint` 缺省不写）。
pub fn serialize_journal(state: &JournalState) -> String {
    let mut out = String::with_capacity(64);
    out.push_str("{\"version\":");
    push_json_number(&mut out, state.version as f64);
    out.push_str(",\"entries\":[");
    for (index, entry) in state.entries.iter().enumerate() {
        if index > 0 {
            out.push(',');
        }
        out.push_str("{\"id\":");
        push_json_string(&mut out, &entry.id);
        out.push_str(",\"name\":");
        push_json_string(&mut out, &entry.name);
        if let Some(path_hint) = entry.path_hint.as_deref() {
            out.push_str(",\"pathHint\":");
            push_json_string(&mut out, path_hint);
        }
        out.push_str(",\"text\":");
        push_json_string(&mut out, &entry.text);
        out.push_str(",\"savedText\":");
        push_json_string(&mut out, &entry.saved_text);
        out.push_str(",\"updatedAt\":");
        push_json_number(&mut out, entry.updated_at);
        out.push('}');
    }
    out.push_str("]}");
    out
}

/// 同 id 覆盖、新 id 追加（旧 `upsertJournalEntry`）。
pub fn upsert_journal_entry(state: &JournalState, entry: JournalEntry) -> JournalState {
    let mut entries = state.entries.clone();
    if let Some(index) = entries.iter().position(|item| item.id == entry.id) {
        entries[index] = entry;
    } else {
        entries.push(entry);
    }
    JournalState {
        version: JOURNAL_VERSION,
        entries,
    }
}

/// 按 id 删除（旧 `removeJournalEntry`；不在列表里返回原状态）。
pub fn remove_journal_entry(state: &JournalState, id: &str) -> JournalState {
    let entries: Vec<JournalEntry> = state
        .entries
        .iter()
        .filter(|item| item.id != id)
        .cloned()
        .collect();
    if entries.len() == state.entries.len() {
        state.clone()
    } else {
        JournalState {
            version: JOURNAL_VERSION,
            entries,
        }
    }
}

/// 启动时值得提示恢复的条目（旧 `pendingRecoveries`）：`text !== savedText` 才是真的丢了内容。
pub fn pending_recoveries(state: &JournalState) -> Vec<JournalEntry> {
    state
        .entries
        .iter()
        .filter(|entry| entry.text != entry.saved_text)
        .cloned()
        .collect()
}

/// 落在磁盘 `journal.json` 的 journal 后端（旧 `journal-file.ts`）。
#[derive(Debug, Clone)]
pub struct JsonFileJournal {
    path: PathBuf,
}

impl JsonFileJournal {
    /// 指定 journal 文件绝对路径（旧 main 用 `userData/journal.json`）。
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// journal 文件路径。
    pub fn path(&self) -> &Path {
        &self.path
    }

    /// 读 journal（旧 `read`）：任何读取/解析失败都当空 journal，不抛。
    pub fn read(&self) -> JournalState {
        match fs::read_to_string(&self.path) {
            Ok(raw) => parse_journal(Some(&raw)),
            Err(_) => empty_journal(),
        }
    }

    /// 写整份状态（旧 `write`）：父目录自动建 + 原子写；错误交给调用方决定（旧只告警不抛）。
    pub fn write(&self, state: &JournalState) -> HostResult<()> {
        if let Some(parent) = self.path.parent().filter(|p| !p.as_os_str().is_empty()) {
            fs::create_dir_all(parent)?;
        }
        files::write_atomic(&self.path, &serialize_journal(state))?;
        Ok(())
    }

    /// 旧 `writeJournalPayload`：渲染层递上来的条目数组 → 同一 parse 归一（坏条丢、缺省兜底）→ 原子写。
    pub fn write_entries(&self, entries: &[JournalEntry]) -> HostResult<()> {
        let state = parse_journal(Some(&serialize_journal(&JournalState {
            version: JOURNAL_VERSION,
            entries: entries.to_vec(),
        })));
        self.write(&state)
    }

    /// 清空（旧 `clear` = 写空 journal；文件保留为 `{"version":1,"entries":[]}`）。
    pub fn clear(&self) -> HostResult<()> {
        self.write(&empty_journal())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use serde_json::json;
    use std::fs;

    fn entry(id: &str, text: &str, saved_text: &str) -> JournalEntry {
        JournalEntry {
            id: id.to_string(),
            name: format!("{id}.md"),
            path_hint: None,
            text: text.to_string(),
            saved_text: saved_text.to_string(),
            updated_at: 1_700_000_000_000.0,
        }
    }

    #[test]
    fn entry_json_shape_matches_old_ts_and_ipc_contract() {
        let with_path = JournalEntry {
            id: "tab-1".into(),
            name: "a.md".into(),
            path_hint: Some("C:\\doc\\a.md".into()),
            text: "draft".into(),
            saved_text: "saved".into(),
            updated_at: 1_700_000_000_000.0,
        };
        assert_eq!(
            with_path.to_json_value(),
            json!({
                "id": "tab-1", "name": "a.md", "pathHint": "C:\\doc\\a.md",
                "text": "draft", "savedText": "saved", "updatedAt": 1700000000000.0
            })
        );
        let no_path = entry("a", "x", "");
        assert_eq!(
            no_path.to_json_value(),
            json!({"id": "a", "name": "a.md", "text": "x", "savedText": "", "updatedAt": 1700000000000.0})
        );
        assert_eq!(
            JournalEntry::from_json_value(&with_path.to_json_value()),
            Some(with_path)
        );
    }

    #[test]
    fn empty_and_broken_inputs_become_empty_journal() {
        assert_eq!(parse_journal(None), empty_journal());
        assert_eq!(parse_journal(Some("")), empty_journal());
        for raw in [
            "{",
            "[]",
            "null",
            "42",
            r#"{"version":9,"entries":[]}"#,
            r#"{"entries":[]}"#,
        ] {
            assert_eq!(parse_journal(Some(raw)), empty_journal(), "raw={raw}");
        }
    }

    #[test]
    fn bad_entries_are_dropped_individually_and_defaults_filled() {
        let raw = r#"{"version":1,"entries":[{"id":"ok","name":"a.md","text":"x","savedText":"","updatedAt":1},{"name":"no-id","text":"y","savedText":"","updatedAt":1},{"id":"no-text","text":42,"savedText":"","updatedAt":1},{"id":"a","name":"","text":"x","updatedAt":"now"},{"id":"b","name":"b.md","text":"y","savedText":null,"updatedAt":1,"pathHint":""}]}"#;
        let state = parse_journal(Some(raw));
        assert_eq!(
            state
                .entries
                .iter()
                .map(|e| e.id.as_str())
                .collect::<Vec<_>>(),
            vec!["ok", "a", "b"]
        );
        assert_eq!(
            state.entries[1],
            JournalEntry {
                id: "a".into(),
                name: "未命名.md".into(),
                path_hint: None,
                text: "x".into(),
                saved_text: "".into(),
                updated_at: 0.0,
            }
        );
        // pathHint 空串省略、savedText 非字符串 → ""
        assert_eq!(state.entries[2].saved_text, "");
        assert_eq!(state.entries[2].path_hint, None);
    }

    #[test]
    fn serialize_roundtrips_and_uses_old_key_order() {
        let state = JournalState {
            version: 1,
            entries: vec![
                entry("a", "hello", ""),
                JournalEntry {
                    path_hint: Some("C:\\doc\\a.md".into()),
                    ..entry("b", "world", "saved")
                },
            ],
        };
        let raw = serialize_journal(&state);
        assert_eq!(
            raw,
            r#"{"version":1,"entries":[{"id":"a","name":"a.md","text":"hello","savedText":"","updatedAt":1700000000000},{"id":"b","name":"b.md","pathHint":"C:\\doc\\a.md","text":"world","savedText":"saved","updatedAt":1700000000000}]}"#
        );
        assert_eq!(parse_journal(Some(&raw)), state);
        // 空状态
        assert_eq!(
            serialize_journal(&empty_journal()),
            r#"{"version":1,"entries":[]}"#
        );
    }

    #[test]
    fn upsert_remove_and_pending_recoveries() {
        let mut state = empty_journal();
        state = upsert_journal_entry(&state, entry("a", "v1", ""));
        state = upsert_journal_entry(&state, entry("b", "x", ""));
        state = upsert_journal_entry(&state, entry("a", "v2", ""));
        assert_eq!(
            state
                .entries
                .iter()
                .map(|e| e.text.as_str())
                .collect::<Vec<_>>(),
            vec!["v2", "x"]
        );
        assert_eq!(remove_journal_entry(&state, "missing"), state);
        assert!(
            remove_journal_entry(&state, "a")
                .entries
                .iter()
                .all(|e| e.id != "a")
        );

        let mut state = empty_journal();
        state = upsert_journal_entry(&state, entry("dirty", "改动没保存", "原始内容"));
        state = upsert_journal_entry(&state, entry("clean", "已保存的内容", "已保存的内容"));
        state = upsert_journal_entry(&state, entry("blank", "", ""));
        assert_eq!(
            pending_recoveries(&state)
                .iter()
                .map(|e| e.id.as_str())
                .collect::<Vec<_>>(),
            vec!["dirty"]
        );
    }

    #[test]
    fn file_store_empty_read_and_write_roundtrip_without_temp_files() {
        let dir = TempDir::new("journal-file");
        let path = dir.path().join("journal.json");
        let store = JsonFileJournal::new(&path);
        // 文件不存在 → 空 journal，不建文件
        assert_eq!(store.read(), empty_journal());
        assert!(!path.exists());

        let state = JournalState {
            version: 1,
            entries: vec![JournalEntry {
                id: "untitled:1".into(),
                name: "未命名.md".into(),
                path_hint: None,
                text: "# 崩溃前没保存的内容".into(),
                saved_text: "".into(),
                updated_at: 1_700_000_000_000.0,
            }],
        };
        store.write(&state).unwrap();
        assert_eq!(store.read(), state);
        // 原子写的临时文件必须已经 rename 掉
        let names: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|item| item.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["journal.json"]);
        // 父目录不存在时自动建出来
        let nested = dir
            .path()
            .join("nested")
            .join("deeper")
            .join("journal.json");
        JsonFileJournal::new(&nested).write(&state).unwrap();
        assert_eq!(JsonFileJournal::new(&nested).read(), state);
    }

    #[test]
    fn broken_file_reads_as_empty_and_clear_writes_empty_journal() {
        let dir = TempDir::new("journal-broken");
        let path = dir.path().join("journal.json");
        let store = JsonFileJournal::new(&path);
        fs::write(&path, "not json").unwrap();
        assert_eq!(store.read(), empty_journal());

        store
            .write(&JournalState {
                version: 1,
                entries: vec![entry("a", "x", "")],
            })
            .unwrap();
        store.clear().unwrap();
        assert_eq!(store.read(), empty_journal());
        assert_eq!(
            fs::read_to_string(&path).unwrap(),
            r#"{"version":1,"entries":[]}"#
        );
    }

    #[test]
    fn write_entries_normalizes_like_old_payload_layer() {
        let dir = TempDir::new("journal-entries");
        let path = dir.path().join("journal.json");
        let store = JsonFileJournal::new(&path);
        // 缺 name/空 name 兜底、pathHint 空串省略、坏条（空 id）丢弃
        let entries = vec![
            JournalEntry {
                id: "t1".into(),
                name: "".into(),
                path_hint: Some("".into()),
                text: "草稿".into(),
                saved_text: "".into(),
                updated_at: 123.0,
            },
            JournalEntry {
                id: "".into(),
                name: "x.md".into(),
                path_hint: None,
                text: "丢弃".into(),
                saved_text: "".into(),
                updated_at: 1.0,
            },
        ];
        store.write_entries(&entries).unwrap();
        let read = store.read();
        assert_eq!(read.entries.len(), 1);
        assert_eq!(read.entries[0].id, "t1");
        assert_eq!(read.entries[0].name, "未命名.md");
        assert_eq!(read.entries[0].path_hint, None);
        // 坏条不落盘
        assert!(!fs::read_to_string(&path).unwrap().contains("丢弃"));
    }
}
