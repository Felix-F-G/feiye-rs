//! 设置文件（M0 最小实现；M4 对齐旧 `settings.ts` 的校验/迁移/夹范围）。
//!
//! 旧仓行为基线（`packages/host/src/settings.ts` / `settings-file.ts`，1.12.2）：
//! - `SETTINGS_VERSION = 3`；v1/v2 读入判 `migrated`，版本不认识判 `unsupported-version`；
//! - 损坏文件**原样保留**、不悄悄覆盖；`problem` 供 UI 告警；
//! - 写盘 = 整份归一后原子写；写失败不抛（本次会话内存值照常生效）。
//!
//! M0 只落「读诊断 + 整份写回 + 原子落盘」骨架；逐字段归一/夹范围/v2→v3 迁移字段/
//! `partial` 手改检测留 M4 对齐（当前写回保留未知字段并强制 `version: 3`）。

use crate::error::{HostError, HostResult};
use crate::files;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

/// 当前设置 schema 版本（旧 `SETTINGS_VERSION`）。
pub const SETTINGS_VERSION: u64 = 3;

/// 设置读取诊断（旧 `SettingsProblem`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SettingsProblem {
    /// 版本正确且可解析。
    Ok,
    /// 没有配置文件（首次启动/空文件）。
    Empty,
    /// JSON 损坏或不是对象：原文件保留，回退默认值。
    Corrupt,
    /// 版本号不认识：原文件保留，回退默认值。
    UnsupportedVersion,
    /// 旧版本（v1/v2）读入，需要迁移并立刻落盘。
    Migrated,
    /// 有字段被手改坏，逐项兜底（M4 检测）。
    Partial,
}

/// 读设置的结果（旧 `{ raw, problem }`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SettingsRead {
    /// 配置文件原文；`None` = 没有配置文件（或非 UTF-8 不可读）。
    pub raw: Option<String>,
    pub problem: SettingsProblem,
}

/// 设置存储抽象（M0 最小实现：`JsonFileSettings`）。
pub trait SettingsStore {
    /// 读原文 + 诊断（任何解析失败都返回 problem，不抛）。
    fn read_raw(&self) -> HostResult<SettingsRead>;
    /// 整份写回：校验为 JSON 对象 → 归一（强制 `version: 3`）→ 原子写；返回归一后的原文。
    fn write_raw(&self, raw: &str) -> HostResult<String>;
    /// 启动瞬间的原文快照（旧 `snapshot()`；`None` = 没有配置文件或读不到）。
    fn snapshot(&self) -> Option<String>;
}

/// 落在磁盘 `settings.json` 的设置后端（旧 `settings-file.ts` 的落点）。
#[derive(Debug, Clone)]
pub struct JsonFileSettings {
    path: PathBuf,
}

impl JsonFileSettings {
    /// 指定设置文件绝对路径（旧 main 用 `userData/settings.json`）。
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    /// 设置文件路径。
    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl SettingsStore for JsonFileSettings {
    fn read_raw(&self) -> HostResult<SettingsRead> {
        let bytes = match fs::read(&self.path) {
            Ok(bytes) => bytes,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                return Ok(SettingsRead {
                    raw: None,
                    problem: SettingsProblem::Empty,
                });
            }
            Err(error) => return Err(HostError::Io(error)),
        };
        let Ok(text) = String::from_utf8(bytes) else {
            // 非 UTF-8：原文不可作为字符串返回；按损坏处理并保留磁盘原文件。
            return Ok(SettingsRead {
                raw: None,
                problem: SettingsProblem::Corrupt,
            });
        };
        if text.trim().is_empty() {
            return Ok(SettingsRead {
                raw: Some(text),
                problem: SettingsProblem::Empty,
            });
        }
        let Ok(value) = serde_json::from_str::<Value>(&text) else {
            return Ok(SettingsRead {
                raw: Some(text),
                problem: SettingsProblem::Corrupt,
            });
        };
        let Some(object) = value.as_object() else {
            return Ok(SettingsRead {
                raw: Some(text),
                problem: SettingsProblem::Corrupt,
            });
        };
        let problem = match object.get("version").and_then(Value::as_u64) {
            Some(1 | 2) => SettingsProblem::Migrated,
            Some(version) if version == SETTINGS_VERSION => SettingsProblem::Ok,
            _ => SettingsProblem::UnsupportedVersion,
        };
        Ok(SettingsRead {
            raw: Some(text),
            problem,
        })
    }

    fn write_raw(&self, raw: &str) -> HostResult<String> {
        let value: Value = serde_json::from_str(raw)
            .map_err(|error| HostError::InvalidInput(format!("设置不是合法 JSON：{error}")))?;
        let mut object = match value {
            Value::Object(object) => object,
            _ => {
                return Err(HostError::InvalidInput("设置必须是 JSON 对象".to_string()));
            }
        };
        // 旧写回走 parseSettings → serializeSettings：版本号恒为当前版本，坏字段逐项兜底。
        // M0 只强制版本号并保留其余字段；逐字段归一/夹范围在 M4 对齐。
        object.insert("version".to_string(), Value::from(SETTINGS_VERSION));
        let normalized = serde_json::to_string(&Value::Object(object))
            .map_err(|error| HostError::InvalidInput(format!("设置序列化失败：{error}")))?;
        if let Some(parent) = self
            .path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            fs::create_dir_all(parent)?;
        }
        files::write_atomic(&self.path, &normalized)?;
        Ok(normalized)
    }

    fn snapshot(&self) -> Option<String> {
        fs::read_to_string(&self.path).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::fs;

    fn store_in(dir: &TempDir) -> JsonFileSettings {
        JsonFileSettings::new(dir.path().join("userData").join("settings.json"))
    }

    #[test]
    fn missing_file_reads_as_empty_and_snapshot_none() {
        let dir = TempDir::new("settings-missing");
        let store = store_in(&dir);
        let read = store.read_raw().unwrap();
        assert_eq!(read.raw, None);
        assert_eq!(read.problem, SettingsProblem::Empty);
        assert_eq!(store.snapshot(), None);
    }

    #[test]
    fn write_creates_parent_dir_and_forces_version() {
        let dir = TempDir::new("settings-write");
        let store = store_in(&dir);
        let written = store.write_raw(r#"{"theme":"dark"}"#).unwrap();
        assert_eq!(written, r#"{"theme":"dark","version":3}"#);
        let read = store.read_raw().unwrap();
        assert_eq!(read.problem, SettingsProblem::Ok);
        assert_eq!(read.raw.as_deref(), Some(written.as_str()));
        assert_eq!(store.snapshot().as_deref(), Some(written.as_str()));
    }

    #[test]
    fn corrupt_file_is_kept_and_reported() {
        let dir = TempDir::new("settings-corrupt");
        let store = store_in(&dir);
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), "{not json").unwrap();
        let read = store.read_raw().unwrap();
        assert_eq!(read.problem, SettingsProblem::Corrupt);
        assert_eq!(read.raw.as_deref(), Some("{not json"));
        // 损坏文件原样保留：读取不覆盖它。
        assert_eq!(fs::read_to_string(store.path()).unwrap(), "{not json");
        // snapshot 仍返回原文（旧启动同步快照语义）。
        assert_eq!(store.snapshot().as_deref(), Some("{not json"));
    }

    #[test]
    fn legacy_versions_report_migrated_and_unknown_version_is_unsupported() {
        let dir = TempDir::new("settings-version");
        let store = store_in(&dir);
        fs::create_dir_all(store.path().parent().unwrap()).unwrap();
        fs::write(store.path(), r#"{"version":2}"#).unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Migrated);
        fs::write(store.path(), r#"{"version":99}"#).unwrap();
        assert_eq!(
            store.read_raw().unwrap().problem,
            SettingsProblem::UnsupportedVersion
        );
        fs::write(store.path(), r#"{"version":3}"#).unwrap();
        assert_eq!(store.read_raw().unwrap().problem, SettingsProblem::Ok);
    }

    #[test]
    fn invalid_write_is_rejected_without_touching_disk() {
        let dir = TempDir::new("settings-invalid-write");
        let store = store_in(&dir);
        store.write_raw(r#"{"version":3,"theme":"dark"}"#).unwrap();
        let before = fs::read_to_string(store.path()).unwrap();
        assert!(matches!(
            store.write_raw("not json"),
            Err(HostError::InvalidInput(_))
        ));
        assert!(matches!(
            store.write_raw("[1,2,3]"),
            Err(HostError::InvalidInput(_))
        ));
        assert_eq!(fs::read_to_string(store.path()).unwrap(), before);
    }
}
