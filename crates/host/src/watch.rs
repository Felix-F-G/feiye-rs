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

// ---------------------------------------------------------------------------
// 自写忽略 / 去抖 / 监听会话（R4-2；对齐旧 `packages/host/src/watch.ts` 的纯逻辑面）
//
// 后端口径：旧仓 `fs.watch` → Electron 原生；Rust 侧 `notify` 不在 lock（不硬加），先用
// `PollingWatcher` 轮询（`WatchSession::poll` 由 app 层定时线程调用）；`notify` 后端记「未接/后续」。
// ---------------------------------------------------------------------------

/// 去抖窗口（旧 `DEFAULT_DEBOUNCE_MS`）。
pub const DEFAULT_DEBOUNCE_MS: u64 = 250;
/// 自写忽略窗口（旧 `DEFAULT_SELF_WRITE_WINDOW_MS`：唯一写入口写盘成功后 mark，窗口内同路径事件不算外部变更）。
pub const DEFAULT_SELF_WRITE_WINDOW_MS: u64 = 500;

fn base_name_of(path: &str) -> &str {
    let cut = path.rfind(['/', '\\']);
    match cut {
        Some(index) => &path[index + 1..],
        None => path,
    }
}

/// 原子写的临时文件形态是 `<原名>.<pid>.<hex>.tmp`——basename 至少两个点（旧 `isTempArtifact`）。
/// 单点的 `x.tmp` / `.tmp` 可能是用户真文件，不吞（漏报好过误报）；host `files.rs` 的临时名是
/// `.<原名>.tmp-<pid>-<n>`，也按 `.tmp-` 前缀后缀一并认作临时产物。
pub fn is_temp_artifact(path: &str) -> bool {
    let name = base_name_of(path);
    let lower = name.to_lowercase();
    if lower.ends_with(".tmp") {
        return lower[..lower.len() - 4].contains('.');
    }
    // host `files.rs` `write_atomic` 的临时名：`.a.md.tmp-123-0`
    if lower.contains(".tmp-") {
        return true;
    }
    false
}

/// 自写忽略（旧 `createSelfWriteGuard`）：`mark(path)` 记时刻；`should_ignore(path, now)` 在窗口内为真
/// （`at - marked_at <= window_ms`，含边界）。临时产物恒忽略。
#[derive(Debug, Default)]
pub struct SelfWriteGuard {
    window_ms: u64,
    marks: BTreeMap<String, u64>,
}

impl SelfWriteGuard {
    /// 新建（`window_ms` 缺省 [`DEFAULT_SELF_WRITE_WINDOW_MS`]）。
    pub fn new(window_ms: u64) -> Self {
        Self {
            window_ms,
            marks: BTreeMap::new(),
        }
    }

    /// 登记自写时刻（now 由调用方给，便于假时钟单测）。
    pub fn mark(&mut self, path: &str, now_ms: u64) {
        self.marks.insert(path.to_string(), now_ms);
    }

    /// 该路径在此刻是否应被吞掉（自写窗口内或临时产物）。
    pub fn should_ignore(&self, path: &str, now_ms: u64) -> bool {
        if is_temp_artifact(path) {
            return true;
        }
        match self.marks.get(path) {
            Some(marked_at) => now_ms.saturating_sub(*marked_at) <= self.window_ms,
            None => false,
        }
    }

    /// 当前登记数（诊断/测试用）。
    pub fn marked_count(&self) -> usize {
        self.marks.len()
    }
}

/// 同路径事件合并（旧 `createEventDebouncer`）：窗口内第一次出现排定；到 `due_ms` 之后 `take_due`
/// 返回（去重后的路径，按出现顺序），并清掉该路径的待定项。不同路径互不影响。
#[derive(Debug, Default)]
pub struct EventDebouncer {
    delay_ms: u64,
    pending: BTreeMap<String, u64>,
    order: Vec<String>,
}

impl EventDebouncer {
    /// 新建（`delay_ms` 缺省 [`DEFAULT_DEBOUNCE_MS`]）。
    pub fn new(delay_ms: u64) -> Self {
        Self {
            delay_ms,
            pending: BTreeMap::new(),
            order: Vec::new(),
        }
    }

    /// 推一个路径事件：已在待定则忽略（同路径合并）。
    pub fn push(&mut self, path: &str, now_ms: u64) {
        if self.pending.contains_key(path) {
            return;
        }
        self.pending
            .insert(path.to_string(), now_ms + self.delay_ms);
        self.order.push(path.to_string());
    }

    /// 取出已到期（`due <= now_ms`）的路径（去重、保持首次出现顺序）；未到期的继续等。
    pub fn take_due(&mut self, now_ms: u64) -> Vec<String> {
        let due: Vec<String> = self
            .order
            .iter()
            .filter(|path| self.pending.get(*path).is_some_and(|at| *at <= now_ms))
            .cloned()
            .collect();
        for path in &due {
            self.pending.remove(path);
        }
        self.order.retain(|path| self.pending.contains_key(path));
        due
    }

    /// 是否有待定事件。
    pub fn has_pending(&self) -> bool {
        !self.pending.is_empty()
    }

    /// 清空待定（close/换面用）。
    pub fn clear(&mut self) {
        self.pending.clear();
        self.order.clear();
    }
}

/// 监听目录归集（旧 `collectWatchDirs`）：工作区根一层 + 每个已打开文件所在目录，按 `to_file_key` 去重。
pub fn collect_watch_dirs(root: Option<&str>, files: &[String]) -> Vec<String> {
    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    let mut push = |dir: String| {
        let key = crate::asset_url::to_file_key(&dir);
        if seen.insert(key) {
            out.push(dir);
        }
    };
    if let Some(root) = root {
        push(root.to_string());
    }
    for file in files {
        push(crate::asset_url::dir_name(file));
    }
    out
}

/// 监听会话（旧 `createWatchSession`）：持有当前监听面；`sync` 整体替换（面没变 no-op）；自写忽略/debounce
/// 在会话内；`poll(now_ms)` 由 app 层定时线程调（轮询后端）。事件先过自写忽略、再去抖，到期才冒泡。
#[derive(Debug, Default)]
pub struct WatchSession {
    targets: WatchTargets,
    dirs: Vec<String>,
    dir_keys: Vec<String>,
    watcher: Option<PollingWatcher>,
    guard: SelfWriteGuard,
    debouncer: EventDebouncer,
    last_kind: BTreeMap<String, WatchEventKind>,
    degraded: bool,
    closed: bool,
}

impl WatchSession {
    /// 新建（缺省 debounce 250ms、自写窗口 500ms）。
    pub fn new() -> Self {
        Self {
            targets: WatchTargets::default(),
            dirs: Vec::new(),
            dir_keys: Vec::new(),
            watcher: None,
            guard: SelfWriteGuard::new(DEFAULT_SELF_WRITE_WINDOW_MS),
            debouncer: EventDebouncer::new(DEFAULT_DEBOUNCE_MS),
            last_kind: BTreeMap::new(),
            degraded: false,
            closed: false,
        }
    }

    /// 当前监听面。
    pub fn targets(&self) -> &WatchTargets {
        &self.targets
    }

    /// 当前监听目录（去重后）。
    pub fn dirs(&self) -> &[String] {
        &self.dirs
    }

    /// 是否处于降级（根目录读不了）。
    pub fn degraded(&self) -> bool {
        self.degraded
    }

    /// 整体替换监听面（旧 `sync`）：面没变 no-op；变了就重建轮询基线（替换前已发生的变更不补报）。
    /// 根目录读不了 → 降级（返回 `Some(reason)`：调用方发 `host://watch/degraded`；不抛）。
    pub fn sync(&mut self, targets: WatchTargets) -> Option<String> {
        if self.closed {
            return None;
        }
        let dirs = collect_watch_dirs(targets.root.as_deref(), &targets.files);
        let keys: Vec<String> = dirs
            .iter()
            .map(|dir| crate::asset_url::to_file_key(dir))
            .collect();
        let mut sorted_new = keys.clone();
        sorted_new.sort();
        let mut sorted_current = self.dir_keys.clone();
        sorted_current.sort();
        if sorted_new == sorted_current {
            // 面没变（含空面→空面）；但 targets 里的已打开文件可能变了：仍更新 targets 与轮询基线。
            // 根目录可读性重新评估（降级后恢复 → 清降级；此前正常、现在读不了 → 报降级）。
            self.targets = targets;
            let mut degraded_reason = None;
            if let Some(root) = self.targets.root.as_deref() {
                if fs::read_dir(crate::asset_url::to_long_path(root)).is_err() {
                    if !self.degraded {
                        self.degraded = true;
                        degraded_reason = Some(format!("监听降级：无法读取目录 {root}"));
                    }
                } else {
                    self.degraded = false;
                }
            } else {
                self.degraded = false;
            }
            if let Some(watcher) = self.watcher.as_mut() {
                watcher.sync(self.targets.clone());
            }
            return degraded_reason;
        }
        // 换面：清去抖/待定；重建轮询基线
        self.debouncer.clear();
        self.last_kind.clear();
        self.targets = targets;
        self.dirs = dirs;
        self.dir_keys = keys;
        self.degraded = false;
        if self.dirs.is_empty() {
            self.watcher = None;
            return None;
        }
        // 根目录读不了 → 降级（旧 fs.watch 抛错 → onError；轮询后端以「root 无法 read_dir」判降级）
        let mut degraded_reason: Option<String> = None;
        if let Some(root) = self.targets.root.as_deref() {
            if fs::read_dir(crate::asset_url::to_long_path(root)).is_err() {
                degraded_reason = Some(format!("监听降级：无法读取目录 {root}"));
                self.degraded = true;
            }
        }
        let mut watcher = PollingWatcher::new();
        watcher.sync(self.targets.clone());
        self.watcher = Some(watcher);
        degraded_reason
    }

    /// 登记自写（旧 `markSelfWrite`）：唯一写入口写盘成功后调；窗口内同路径事件被吞。
    pub fn mark_self_write(&mut self, path: &str, now_ms: u64) {
        if self.closed {
            return;
        }
        self.guard.mark(path, now_ms);
    }

    /// 轮询一次（app 层定时线程调）：对比基线 → 事件过自写忽略 → 入去抖 → 取到期事件冒泡。
    /// 返回 `(已到期事件, 新降级原因)`；已 open 文件所在目录读不了时也报降级（旧 onError）。
    pub fn poll(&mut self, now_ms: u64) -> (Vec<WatchEvent>, Option<String>) {
        if self.closed {
            return (Vec::new(), None);
        }
        let mut degraded_reason = None;
        let mut raw_events: Vec<WatchEvent> = Vec::new();
        if let Some(watcher) = self.watcher.as_mut() {
            raw_events = watcher.poll();
        }
        // 已打开文件所在目录读不了：降级（仅首次）
        for file in &self.targets.files {
            let directory = crate::asset_url::dir_name(file);
            if fs::read_dir(crate::asset_url::to_long_path(&directory)).is_err() {
                if !self.degraded {
                    self.degraded = true;
                    degraded_reason = Some(format!("监听降级：无法读取目录 {directory}"));
                }
                break;
            }
        }
        for event in raw_events {
            if self.guard.should_ignore(&event.path, now_ms) {
                continue;
            }
            self.last_kind.insert(event.path.clone(), event.kind);
            self.debouncer.push(&event.path, now_ms);
        }
        let due = self.debouncer.take_due(now_ms);
        let events = due
            .into_iter()
            .map(|path| {
                let kind = self
                    .last_kind
                    .remove(&path)
                    .unwrap_or(WatchEventKind::Unknown);
                WatchEvent { path, kind }
            })
            .collect();
        (events, degraded_reason)
    }

    /// 允许自写忽略（`mark_self_write`）在 `now_ms` 时是否应忽略某路径（诊断/测试/单测用）。
    pub fn should_ignore(&self, path: &str, now_ms: u64) -> bool {
        self.guard.should_ignore(path, now_ms)
    }

    /// 关闭（幂等）；之后 sync/poll 不再冒泡。
    pub fn close(&mut self) {
        self.closed = true;
        self.watcher = None;
        self.debouncer.clear();
        self.last_kind.clear();
    }

    /// 是否已关闭。
    pub fn is_closed(&self) -> bool {
        self.closed
    }
}

#[cfg(test)]
mod session_tests {
    use super::*;
    use crate::test_util::TempDir;

    #[test]
    fn self_write_guard_window_and_temp_artifacts() {
        let mut guard = SelfWriteGuard::new(DEFAULT_SELF_WRITE_WINDOW_MS);
        assert!(!guard.should_ignore("/docs/a.md", 1_000));
        guard.mark("/docs/a.md", 1_000);
        assert!(guard.should_ignore("/docs/a.md", 1_000));
        assert!(guard.should_ignore("/docs/a.md", 1_500), "500ms 边界含");
        assert!(!guard.should_ignore("/docs/a.md", 1_501), "窗口外不算自写");
        assert!(
            !guard.should_ignore("/docs/b.md", 1_000),
            "别的路径不受影响"
        );
        // 临时产物恒忽略：原子写形态 `.a.md.tmp-<pid>-<n>` / `<name>.<pid>.<hex>.tmp`
        assert!(is_temp_artifact("/docs/.a.md.tmp-123-0"));
        assert!(is_temp_artifact("/docs/a.md.1234.ab12.tmp"));
        assert!(
            !is_temp_artifact("/docs/x.tmp"),
            "单点 x.tmp 是用户真文件，不吞"
        );
        assert!(!is_temp_artifact("/docs/.tmp"));
        assert!(!is_temp_artifact("/docs/a.md"));
        assert!(guard.should_ignore("/docs/a.md.1234.ab12.tmp", 9_999));
        assert_eq!(guard.marked_count(), 1);
    }

    #[test]
    fn debouncer_merges_same_path_and_flushes_when_due() {
        let mut debouncer = EventDebouncer::new(250);
        debouncer.push("/a.md", 1_000);
        debouncer.push("/a.md", 1_050); // 同路径合并（不再重排）
        debouncer.push("/b.md", 1_100);
        assert!(debouncer.has_pending());
        // 未到期：无输出
        assert!(debouncer.take_due(1_249).is_empty());
        // a 到期：1 条（且只一条）；b 未到期
        assert_eq!(debouncer.take_due(1_250), vec!["/a.md".to_string()]);
        assert!(debouncer.has_pending());
        // b 到期
        assert_eq!(debouncer.take_due(1_350), vec!["/b.md".to_string()]);
        assert!(!debouncer.has_pending());
        // 顺序：按首次出现
        debouncer.push("/z.md", 10_000);
        debouncer.push("/a.md", 10_001);
        assert_eq!(
            debouncer.take_due(10_300),
            vec!["/z.md".to_string(), "/a.md".to_string()]
        );
    }

    #[test]
    fn collect_watch_dirs_dedupes_root_and_file_dirs() {
        let dirs = collect_watch_dirs(
            Some("C:\\doc"),
            &[
                "C:\\doc\\a.md".to_string(),
                "C:\\doc\\sub\\b.md".to_string(),
                "c:/doc/sub/c.md".to_string(),
            ],
        );
        assert_eq!(dirs, vec!["C:\\doc", "C:\\doc\\sub"]);
        // 无根：只有文件目录
        let dirs = collect_watch_dirs(
            None,
            &["C:\\a\\x.md".to_string(), "C:\\a\\y.md".to_string()],
        );
        assert_eq!(dirs, vec!["C:\\a"]);
        assert!(collect_watch_dirs(None, &[]).is_empty());
    }

    #[test]
    fn session_sync_poll_self_write_and_debounce() {
        let dir = TempDir::new("watch-session");
        let root = dir.path().to_string_lossy().into_owned();
        let a = dir.path().join("a.md");
        fs::write(&a, "one").unwrap();
        let a_string = a.to_string_lossy().into_owned();
        let mut session = WatchSession::new();
        // 空面 sync：no-op，无降级
        assert_eq!(session.sync(WatchTargets::default()), None);
        assert!(session.dirs().is_empty());
        // 正常面：根一层 + 已打开文件；基线已拍（无事件）
        let targets = WatchTargets {
            root: Some(root.clone()),
            files: vec![a_string.clone()],
        };
        assert_eq!(session.sync(targets.clone()), None);
        assert_eq!(session.dirs().len(), 1);
        assert!(!session.degraded());
        let (events, degraded) = session.poll(1_000);
        assert!(events.is_empty(), "{events:?}");
        assert!(degraded.is_none());

        // 外部改文件 → 去抖窗口内不冒泡，到期冒泡 Change
        fs::write(&a, "two-longer").unwrap();
        let (events, _) = session.poll(1_100);
        assert!(events.is_empty(), "去抖窗口内不冒泡");
        let (events, _) = session.poll(1_350);
        assert_eq!(
            events,
            vec![WatchEvent {
                path: a_string.clone(),
                kind: WatchEventKind::Change
            }]
        );
        // 已冒泡：再 poll 无事件
        let (events, _) = session.poll(2_000);
        assert!(events.is_empty());

        // 自写忽略：mark 后 500ms 内的变化被吞；窗口外照报
        fs::write(&a, "three-longer").unwrap();
        session.mark_self_write(&a_string, 2_100);
        let (events, _) = session.poll(2_150);
        assert!(events.is_empty());
        // 窗口内（2_100+500）poll：仍被吞，且基线推进（这次变更丢失）
        let (events, _) = session.poll(2_600);
        assert!(events.is_empty(), "自写窗口内事件应被吞：{events:?}");
        // 窗口外的变化照报
        fs::write(&a, "four-longer").unwrap();
        let (events, _) = session.poll(3_000);
        assert!(events.is_empty(), "去抖窗口内");
        let (events, _) = session.poll(3_300);
        assert_eq!(
            events,
            vec![WatchEvent {
                path: a_string.clone(),
                kind: WatchEventKind::Change
            }]
        );

        // 换面（files 变化）：重建基线，替换前的变更不补报；面没变时 no-op
        fs::write(&a, "five-longer").unwrap();
        let b = dir.path().join("b.md");
        fs::write(&b, "new").unwrap();
        let b_string = b.to_string_lossy().into_owned();
        assert_eq!(
            session.sync(WatchTargets {
                root: Some(root.clone()),
                files: vec![a_string.clone(), b_string.clone()],
            }),
            None
        );
        let (events, _) = session.poll(4_000);
        assert!(events.is_empty(), "换面不补报：{events:?}");
        // 新文件变化 → 报
        fs::write(&b, "changed-longer").unwrap();
        let _ = session.poll(4_100);
        let (events, _) = session.poll(4_400);
        assert_eq!(
            events,
            vec![WatchEvent {
                path: b_string.clone(),
                kind: WatchEventKind::Change
            }]
        );

        // 根目录不存在 → 降级信号（一次性）
        let missing = dir.path().join("missing-root");
        let degraded = session.sync(WatchTargets {
            root: Some(missing.to_string_lossy().into_owned()),
            files: vec![],
        });
        assert!(
            degraded
                .as_deref()
                .is_some_and(|reason| reason.contains("监听降级"))
        );
        assert!(session.degraded());
        // 降级后根恢复：sync 同面不再降级
        fs::create_dir(&missing).unwrap();
        assert_eq!(
            session.sync(WatchTargets {
                root: Some(missing.to_string_lossy().into_owned()),
                files: vec![],
            }),
            None
        );
        assert!(!session.degraded());

        // close 幂等：之后 sync/poll 不再冒泡
        session.close();
        assert!(session.is_closed());
        let (events, degraded) = session.poll(9_999);
        assert!(events.is_empty());
        assert!(degraded.is_none());
        assert_eq!(session.sync(targets), None);
        session.close();
    }

    #[test]
    fn session_reports_degraded_for_unreadable_file_dir() {
        let dir = TempDir::new("watch-degraded");
        let missing_dir = dir.path().join("gone");
        let file = missing_dir.join("a.md");
        let mut session = WatchSession::new();
        assert_eq!(
            session.sync(WatchTargets {
                root: None,
                files: vec![file.to_string_lossy().into_owned()],
            }),
            None
        );
        // poll 时发现已打开文件所在目录读不了 → 首次降级，之后不重复
        let (_, degraded) = session.poll(1_000);
        assert!(
            degraded
                .as_deref()
                .is_some_and(|reason| reason.contains("监听降级"))
        );
        let (_, degraded) = session.poll(1_100);
        assert!(degraded.is_none());
    }
}
