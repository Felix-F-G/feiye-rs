//! 文件读写（M0 最小实现；M4 补齐编码/BOM/CRLF/长路径等 1.12.2 对齐项）。
//!
//! - 读：按 UTF-8 读整份文本 + 磁盘 mtime 基线（ms，JS `number` 同形用 `f64`）。
//! - 写：同目录临时文件 + `sync_all` + `rename` 原子替换（先例：旧 `packages/host/src/app-data-file.ts`）。
//! - 冲突：`expected_mtime_ms` 给定且磁盘 mtime 更新 → 不写，返回 `SaveOutcome::Conflict`。
//!
//! 与旧仓 1.12.2 的差异（M4 对齐，不在 M0 假装已对齐）：
//! - 旧 `text-file.ts` 的编码/BOM 识别、`eol.ts` 的 CRLF/混合换行保全尚未迁移；
//!   当前读写按 UTF-8 原文透传，不归一换行。
//! - Windows 长路径（`\\?\`）与只读/占用重试策略未实现。

use crate::error::{HostError, HostResult};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

/// 读到的文本 + mtime 基线（对应旧 `FileContent` / `HostFileContent` 的宿主侧形状）。
#[derive(Debug, Clone, PartialEq)]
pub struct FileText {
    pub text: String,
    /// 磁盘 mtime（epoch ms）；stat 失败的极端给 `0.0`（保存时判冲突，安全方向）。
    pub mtime_ms: f64,
}

/// 保存结果（对应旧 `HostSaveOutcome` 的宿主侧形状；取消由 app 的对话框层决定，不在这里）。
#[derive(Debug, Clone, PartialEq)]
pub enum SaveOutcome {
    /// 已写盘；`mtime_ms` 是写盘后的新基线。
    Saved { mtime_ms: f64 },
    /// 磁盘已被外部改动：不写，磁盘内容不动。
    Conflict { disk_mtime_ms: f64 },
}

/// 文件存储抽象（M0 最小实现：`LocalFiles`；M1/M4 可换测试桩/长路径实现）。
pub trait FileStore {
    /// 读整份文本 + mtime 基线。
    fn read_text(&self, path: &Path) -> HostResult<FileText>;
    /// 原子写整份文本（同目录临时文件 + rename），返回写盘后的 mtime 基线。
    fn write_atomic(&self, path: &Path, text: &str) -> HostResult<FileText>;
    /// 带 mtime 比对基线保存：磁盘比基线新 → `Conflict`，不写。
    fn save(
        &self,
        path: &Path,
        text: &str,
        expected_mtime_ms: Option<f64>,
    ) -> HostResult<SaveOutcome>;
}

/// 本机文件系统实现。
#[derive(Debug, Clone, Copy, Default)]
pub struct LocalFiles;

impl FileStore for LocalFiles {
    fn read_text(&self, path: &Path) -> HostResult<FileText> {
        read_text(path)
    }

    fn write_atomic(&self, path: &Path, text: &str) -> HostResult<FileText> {
        write_atomic(path, text)
    }

    fn save(
        &self,
        path: &Path,
        text: &str,
        expected_mtime_ms: Option<f64>,
    ) -> HostResult<SaveOutcome> {
        save(path, text, expected_mtime_ms)
    }
}

/// 磁盘 mtime（epoch ms，`f64`）；stat 失败返回 `0.0`（安全方向：后续比对判冲突）。
pub fn mtime_ms(path: &Path) -> f64 {
    fs::metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// 读整份 UTF-8 文本 + mtime 基线。
///
/// 文件不存在 → `HostError::NotFound`；非 UTF-8 → `HostError::Unsupported`（编码识别 M4 对齐）。
pub fn read_text(path: &Path) -> HostResult<FileText> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(HostError::NotFound(path.display().to_string()));
        }
        Err(error) => return Err(HostError::Io(error)),
    };
    let text = String::from_utf8(bytes).map_err(|_| {
        HostError::Unsupported(format!(
            "非 UTF-8 文本（编码识别 M4 对齐旧 text-file.ts）：{}",
            path.display()
        ))
    })?;
    Ok(FileText {
        text,
        mtime_ms: mtime_ms(path),
    })
}

/// 原子写整份文本：同目录临时文件 → `sync_all` → `rename` 替换。
///
/// 临时文件名 `.<原名>.tmp-<pid>-<序号>`；失败时清理临时文件。返回写盘后的 mtime 基线。
pub fn write_atomic(path: &Path, text: &str) -> HostResult<FileText> {
    static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);

    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty());
    let parent = match parent {
        Some(parent) => parent,
        None => {
            return Err(HostError::InvalidInput(format!(
                "写盘路径缺父目录：{}",
                path.display()
            )));
        }
    };
    let Some(file_name) = path.file_name().and_then(|name| name.to_str()) else {
        return Err(HostError::InvalidInput(format!(
            "写盘路径缺文件名：{}",
            path.display()
        )));
    };
    let temp: PathBuf = parent.join(format!(
        ".{file_name}.tmp-{}-{}",
        std::process::id(),
        NEXT_TEMP.fetch_add(1, Ordering::Relaxed)
    ));

    let write_result = (|| -> HostResult<()> {
        let mut file = fs::File::create(&temp)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)?;
        Ok(())
    })();
    if let Err(error) = write_result {
        let _ = fs::remove_file(&temp);
        return Err(error);
    }

    Ok(FileText {
        text: text.to_string(),
        mtime_ms: mtime_ms(path),
    })
}

/// 带 mtime 基线保存：`expected_mtime_ms` 给定且磁盘 mtime 比基线新 **1ms 以上** → `Conflict`（不写）。
///
/// 判据对齐旧 `main/file-bridge.ts`（`diskMtimeMs > expectedMtimeMs + 1`）：用「更新」不用
/// 「不等」——等值/同毫秒抖动不算外部改动，时钟回拨不误伤；磁盘比基线新 1ms 以上才判冲突。
/// 磁盘文件已不存在时不做冲突判定，按普通原子写落盘（「基线比对是防覆盖，不是防重建」）。
pub fn save(path: &Path, text: &str, expected_mtime_ms: Option<f64>) -> HostResult<SaveOutcome> {
    if let Some(expected) = expected_mtime_ms {
        match fs::metadata(path) {
            Ok(_) => {
                let disk = mtime_ms(path);
                if disk > expected + 1.0 {
                    return Ok(SaveOutcome::Conflict {
                        disk_mtime_ms: disk,
                    });
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(HostError::Io(error)),
        }
    }
    let written = write_atomic(path, text)?;
    Ok(SaveOutcome::Saved {
        mtime_ms: written.mtime_ms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn write_then_read_roundtrips_text_and_mtime() {
        let dir = TempDir::new("files-roundtrip");
        let path = dir.path().join("a.md");
        let store = LocalFiles;
        let written = store.write_atomic(&path, "# 扉页\n\n正文\r\n").unwrap();
        assert!(written.mtime_ms > 0.0);
        let read = store.read_text(&path).unwrap();
        assert_eq!(read.text, "# 扉页\n\n正文\r\n");
        assert_eq!(read.mtime_ms, written.mtime_ms);
    }

    #[test]
    fn atomic_write_leaves_no_temp_file_and_overwrites() {
        let dir = TempDir::new("files-atomic");
        let path = dir.path().join("a.md");
        let store = LocalFiles;
        store.write_atomic(&path, "one").unwrap();
        store.write_atomic(&path, "two").unwrap();
        assert_eq!(store.read_text(&path).unwrap().text, "two");
        let names: Vec<String> = fs::read_dir(dir.path())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["a.md".to_string()], "临时文件必须清理干净");
    }

    #[test]
    fn missing_file_reads_as_not_found() {
        let dir = TempDir::new("files-missing");
        let path = dir.path().join("nope.md");
        match LocalFiles.read_text(&path) {
            Err(HostError::NotFound(_)) => {}
            other => panic!("期望 NotFound，得到 {other:?}"),
        }
    }

    #[test]
    fn save_conflicts_when_disk_is_newer_than_baseline() {
        let dir = TempDir::new("files-conflict");
        let path = dir.path().join("a.md");
        let store = LocalFiles;
        let first = store.write_atomic(&path, "disk").unwrap();
        // 基线比磁盘旧（0 毫秒，磁盘 mtime > 1ms）→ 判冲突、不写。
        let outcome = store.save(&path, "mine", Some(0.0)).unwrap();
        assert_eq!(
            outcome,
            SaveOutcome::Conflict {
                disk_mtime_ms: first.mtime_ms
            }
        );
        assert_eq!(store.read_text(&path).unwrap().text, "disk");
    }

    #[test]
    fn save_writes_when_baseline_matches_disk() {
        let dir = TempDir::new("files-save");
        let path = dir.path().join("a.md");
        let store = LocalFiles;
        let first = store.write_atomic(&path, "old").unwrap();
        let outcome = store.save(&path, "new", Some(first.mtime_ms)).unwrap();
        match outcome {
            SaveOutcome::Saved { mtime_ms } => assert!(mtime_ms >= first.mtime_ms),
            other => panic!("期望 Saved，得到 {other:?}"),
        }
        assert_eq!(store.read_text(&path).unwrap().text, "new");
    }

    #[test]
    fn save_without_baseline_skips_conflict_check() {
        let dir = TempDir::new("files-save-nobaseline");
        let path = dir.path().join("a.md");
        let store = LocalFiles;
        store.write_atomic(&path, "old").unwrap();
        let outcome = store.save(&path, "new", None).unwrap();
        assert!(matches!(outcome, SaveOutcome::Saved { .. }));
        assert_eq!(store.read_text(&path).unwrap().text, "new");
    }

    #[test]
    fn non_utf8_text_is_reported_as_unsupported() {
        let dir = TempDir::new("files-non-utf8");
        let path = dir.path().join("a.md");
        fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        match LocalFiles.read_text(&path) {
            Err(HostError::Unsupported(_)) => {}
            other => panic!("期望 Unsupported，得到 {other:?}"),
        }
    }
}
