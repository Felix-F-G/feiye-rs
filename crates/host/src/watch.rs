//! 工作区监听最小实现（M0 骨架：快照轮询；`notify` 后端 M4 再接）。
//!
//! 旧仓基线（`packages/host/src/watch.ts`、`main/watch-bridge.ts`）：
//! - 监听面 = 工作区根一层 + 已打开文件所在目录（**不递归**，ADR-0025 监听不递归）；
//! - 归一 + 去抖 + 自写忽略在宿主侧；外部变更推 `{ path, kind }`，降级走单独事件；
//! - Windows 上 `fs.watch` 不可靠，旧仓已记；Rust 侧计划换 `notify`（M4）。
//!
//! M0 只落 [`Watcher`] trait + [`PollingWatcher`]：`sync` 拍快照、`poll` 对比快照产出
//! `Change`（内容/元数据变化）与 `Rename`（新增/删除）。自写忽略登记、去抖、降级事件与
//! `notify` 后端留 M4 对齐；`Unknown` 预留给 filename 退化场景。

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

/// 外部变更种类（旧 `'change' | 'rename' | 'unknown'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WatchEventKind {
    Change,
    Rename,
    Unknown,
}

/// 外部变更事件（旧 `HostWatchEvent`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WatchEvent {
    /// 全路径；filename 退化时是监听目录本身。
    pub path: String,
    pub kind: WatchEventKind,
}

/// 监听面（旧 `HostWatchTargets`）：工作区根一层 + 已打开文件所在目录。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WatchTargets {
    pub root: Option<String>,
    pub files: Vec<String>,
}

/// 监听后端抽象（M0：`PollingWatcher`；M4：`notify` 后端实现同一 trait）。
pub trait Watcher {
    /// 整体替换监听面并重建基线快照（替换前已发生的变更不补报）。
    fn sync(&mut self, targets: WatchTargets);
    /// 对比基线快照，返回本轮外部变更并把基线推进到当前状态。
    fn poll(&mut self) -> Vec<WatchEvent>;
}

/// 文件指纹：mtime（纳秒）+ 长度 + 是否目录；任一变化即 `Change`。
#[derive(Debug, Clone, PartialEq, Eq)]
struct Fingerprint {
    mtime_nanos: u128,
    len: u64,
    is_dir: bool,
}

impl Fingerprint {
    fn of(path: &Path) -> Option<Self> {
        let metadata = fs::metadata(path).ok()?;
        let mtime_nanos = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_nanos())
            .unwrap_or(0);
        Some(Self {
            mtime_nanos,
            len: metadata.len(),
            is_dir: metadata.is_dir(),
        })
    }
}

/// 快照轮询监听器（M0 最小实现）。
#[derive(Debug, Default)]
pub struct PollingWatcher {
    targets: WatchTargets,
    snapshot: BTreeMap<String, Fingerprint>,
}

impl PollingWatcher {
    /// 新建监听器（初始监听面为空）。
    pub fn new() -> Self {
        Self::default()
    }

    /// 当前监听面。
    pub fn targets(&self) -> &WatchTargets {
        &self.targets
    }

    /// 拍当前快照：已打开文件 + 根一层条目（不递归）。
    fn collect(&self) -> BTreeMap<String, Fingerprint> {
        let mut current = BTreeMap::new();
        for file in &self.targets.files {
            if let Some(fingerprint) = Fingerprint::of(Path::new(file)) {
                current.insert(file.clone(), fingerprint);
            }
        }
        if let Some(root) = &self.targets.root {
            if let Ok(entries) = fs::read_dir(root) {
                for entry in entries.flatten() {
                    let path = entry.path();
                    let key = path.to_string_lossy().into_owned();
                    if let Some(fingerprint) = Fingerprint::of(&path) {
                        current.insert(key, fingerprint);
                    }
                }
            }
        }
        current
    }
}

impl Watcher for PollingWatcher {
    fn sync(&mut self, targets: WatchTargets) {
        self.targets = targets;
        self.snapshot = self.collect();
    }

    fn poll(&mut self) -> Vec<WatchEvent> {
        let current = self.collect();
        let mut events = Vec::new();
        for (path, old) in &self.snapshot {
            match current.get(path) {
                None => events.push(WatchEvent {
                    path: path.clone(),
                    kind: WatchEventKind::Rename,
                }),
                Some(new) if new != old => events.push(WatchEvent {
                    path: path.clone(),
                    kind: WatchEventKind::Change,
                }),
                Some(_) => {}
            }
        }
        for path in current.keys() {
            if !self.snapshot.contains_key(path) {
                events.push(WatchEvent {
                    path: path.clone(),
                    kind: WatchEventKind::Rename,
                });
            }
        }
        self.snapshot = current;
        events.sort_by(|a, b| a.path.cmp(&b.path));
        events.dedup();
        events
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;

    fn targets(dir: &TempDir, file: &Path) -> WatchTargets {
        WatchTargets {
            root: Some(dir.path().to_string_lossy().into_owned()),
            files: vec![file.to_string_lossy().into_owned()],
        }
    }

    #[test]
    fn sync_then_poll_reports_change_rename_and_advances_baseline() {
        let dir = TempDir::new("watch");
        let a = dir.path().join("a.md");
        fs::write(&a, "one").unwrap();
        let mut watcher = PollingWatcher::new();
        watcher.sync(targets(&dir, &a));
        assert!(watcher.poll().is_empty(), "刚 sync 完没有变更");

        // 内容变化（长度也变，避免依赖 mtime 精度）→ Change。
        fs::write(&a, "two-longer").unwrap();
        let events = watcher.poll();
        assert_eq!(
            events,
            vec![WatchEvent {
                path: a.to_string_lossy().into_owned(),
                kind: WatchEventKind::Change,
            }]
        );
        // 基线已推进：再 poll 无事件。
        assert!(watcher.poll().is_empty());

        // 根一层新增文件 → Rename。
        let b = dir.path().join("b.md");
        fs::write(&b, "new").unwrap();
        let events = watcher.poll();
        assert_eq!(
            events,
            vec![WatchEvent {
                path: b.to_string_lossy().into_owned(),
                kind: WatchEventKind::Rename,
            }]
        );

        // 删除已打开文件 → Rename。
        fs::remove_file(&a).unwrap();
        let events = watcher.poll();
        assert_eq!(
            events,
            vec![WatchEvent {
                path: a.to_string_lossy().into_owned(),
                kind: WatchEventKind::Rename,
            }]
        );
    }

    #[test]
    fn sync_replaces_targets_and_drops_pending_changes() {
        let dir = TempDir::new("watch-sync");
        let a = dir.path().join("a.md");
        fs::write(&a, "one").unwrap();
        let mut watcher = PollingWatcher::new();
        watcher.sync(targets(&dir, &a));
        fs::write(&a, "two-longer").unwrap();
        // 重新 sync 换监听面：替换前已发生的变更不补报（旧 watch-bridge 语义）。
        watcher.sync(targets(&dir, &a));
        assert!(watcher.poll().is_empty());
        let root = dir.path().to_string_lossy().into_owned();
        assert_eq!(watcher.targets().root.as_deref(), Some(root.as_str()));
    }
}
