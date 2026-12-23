//! 工作区目录扫描（R4-1b2；对齐旧 `packages/host/src/workspace-scan.ts`，M0-7）。
//!
//! 硬约束：**只读元数据，不读内容**。列目录只 `readdir` + 类型，不 `stat`、不 `open`、不 `read`——
//! OneDrive 占位文件一旦被读内容就会触发云端下载（慢、离线直接失败）；内容只走 `host_workspace_read`。
//!
//! 目标平台只有 Windows 11：每次 fs 调用都套 `to_long_path` 兜底超长路径；符号链接/目录联接直接跳过
//! （避免成环）；忽略目录（依赖/版本库/构建产物/工具缓存）；只收 `.md`/`.markdown`；目录在前、同类按
//! 名字自然序（数字段按数值比较）；单个子目录读不了只跳过子项、节点保留；根读不了才报错。
//!
//! `join_path`/`IGNORED_DIRECTORIES`/`is_markdown_file` 是旧 `workspace-scan.ts` 的共享导出，搜索读盘层
//! （`search.rs`）也复用这一份（单源，旧 search-node 同款）。

use crate::workspace_limits::{WORKSPACE_SCAN_MAX_DEPTH, WORKSPACE_SCAN_MAX_ENTRIES};
use std::cmp::Ordering;
use std::io;

/// 不参与扫描的目录（旧 `IGNORED_DIRECTORIES`，小写比较）。
pub const IGNORED_DIRECTORIES: &[&str] = &[
    "node_modules",
    ".git",
    "dist",
    "out",
    "build",
    "coverage",
    ".next",
    ".nuxt",
    ".cache",
    ".turbo",
    ".pnpm-store",
    "release",
    "target",
    ".idea",
    ".vscode",
];

/// 是否进文件树的 Markdown 文件（旧 `isMarkdownFile`：只 `.md`/`.markdown`，大小写不敏感）。
pub fn is_markdown_file(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".md") || lower.ends_with(".markdown")
}

/// 拼树节点路径（旧 `joinPath`）：分隔符跟父目录已用的走（含 `\` 用 `\`，否则 `/`）。
pub(crate) fn join_path(directory: &str, name: &str) -> String {
    let separator = if directory.contains('\\') { '\\' } else { '/' };
    if directory.ends_with('\\') || directory.ends_with('/') {
        format!("{directory}{name}")
    } else {
        format!("{directory}{separator}{name}")
    }
}

/// 树节点类型（旧 `'file' | 'directory'`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorkspaceEntryKind {
    File,
    Directory,
}

/// 工作区树节点（旧 `WorkspaceEntry`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceEntry {
    pub name: String,
    /// 绝对路径（盘符 + 反斜杠，不带 `\\?\` 前缀；POSIX 临时目录测试为 POSIX 形态）。
    pub path: String,
    pub kind: WorkspaceEntryKind,
    /// 只有 directory 有；读不了的目录是空数组（`Some(vec![])`）。
    pub children: Option<Vec<WorkspaceEntry>>,
}

/// 只读目录树扫描结果（旧 `WorkspaceScan`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceScan {
    pub root: String,
    pub entries: Vec<WorkspaceEntry>,
    /// 文件数超过上限被截断（巨型目录保护，不是错误）。
    pub truncated: bool,
}

/// `readdir(withFileTypes)` 项的最小形状（旧 `DirentLike`）：单测可注入假条目（符号链接/读不了的目录）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DirEntryInfo {
    pub name: String,
    pub is_dir: bool,
    pub is_file: bool,
    pub is_symlink: bool,
}

/// 目录列举注入点（旧 `ReadDirectory`）。
pub type ReadDirectory = Box<dyn Fn(&str) -> io::Result<Vec<DirEntryInfo>>>;

/// 扫描选项（旧 `ScanWorkspaceOptions`）。
pub struct ScanOptions {
    /// 文件条目上限，缺省 `WORKSPACE_SCAN_MAX_ENTRIES`；超了截断并置 `truncated`。
    pub max_entries: usize,
    /// 目录深度上限，缺省 `WORKSPACE_SCAN_MAX_DEPTH`。
    pub max_depth: usize,
    /// 注入点：单测用它断言「只 readdir、不读内容」/造失败与符号链接。
    pub readdir: Option<ReadDirectory>,
}

impl Default for ScanOptions {
    fn default() -> Self {
        Self {
            max_entries: WORKSPACE_SCAN_MAX_ENTRIES,
            max_depth: WORKSPACE_SCAN_MAX_DEPTH,
            readdir: None,
        }
    }
}

struct Budget {
    files: usize,
    truncated: bool,
}

/// 自然序比较（近似旧 `localeCompare(name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })`）：
/// 大小写不敏感；数字段按数值比较（`file2.md` < `file10.md`）；非数字段按字符序。
///
/// 已知差异：非 ASCII 名字按 Unicode 码点序而非 zh-Hans-CN 拼音序（树内容不变，仅展示顺序差异）。
fn natural_cmp(left: &str, right: &str) -> Ordering {
    let left: Vec<char> = left.to_lowercase().chars().collect();
    let right: Vec<char> = right.to_lowercase().chars().collect();
    let mut i = 0usize;
    let mut j = 0usize;
    while i < left.len() && j < right.len() {
        if left[i].is_ascii_digit() && right[j].is_ascii_digit() {
            let start_i = i;
            while i < left.len() && left[i].is_ascii_digit() {
                i += 1;
            }
            let start_j = j;
            while j < right.len() && right[j].is_ascii_digit() {
                j += 1;
            }
            let number_i: String = left[start_i..i].iter().collect();
            let number_j: String = right[start_j..j].iter().collect();
            let trimmed_i = number_i.trim_start_matches('0');
            let trimmed_j = number_j.trim_start_matches('0');
            let order = trimmed_i
                .len()
                .cmp(&trimmed_j.len())
                .then_with(|| trimmed_i.cmp(trimmed_j));
            if order != Ordering::Equal {
                return order;
            }
            // 数值相同（如 01 与 1）：位数少的在前，再按原串
            let order = number_i.len().cmp(&number_j.len());
            if order != Ordering::Equal {
                return order;
            }
            continue;
        }
        if left[i] != right[j] {
            return left[i].cmp(&right[j]);
        }
        i += 1;
        j += 1;
    }
    left.len().cmp(&right.len())
}

fn compare_entries(left: &WorkspaceEntry, right: &WorkspaceEntry) -> Ordering {
    if left.kind != right.kind {
        return if left.kind == WorkspaceEntryKind::Directory {
            Ordering::Less
        } else {
            Ordering::Greater
        };
    }
    natural_cmp(&left.name, &right.name)
}

fn real_readdir(path: &str) -> io::Result<Vec<DirEntryInfo>> {
    let mut entries = Vec::new();
    for entry in std::fs::read_dir(path)? {
        let entry = entry?;
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        entries.push(DirEntryInfo {
            name: entry.file_name().to_string_lossy().into_owned(),
            is_dir: file_type.is_dir(),
            is_file: file_type.is_file(),
            is_symlink: file_type.is_symlink(),
        });
    }
    Ok(entries)
}

/// 扫描工作区，返回目录树（旧 `scanWorkspace`）。
///
/// 根目录读不了 → `Err("无法读取文件夹：{root}")`（旧 `HostFileError('access-denied')` 文案）；单个子目录
/// 读不了只跳过它的子项、节点保留（空 `children`），不让一棵坏分支把整个工作区变成错误页。
/// 条目超上限：后续文件不再收、`truncated=true`（旧语义继续遍历但不收）；深度超限不置标志。
pub fn scan_workspace(root: &str, options: &ScanOptions) -> Result<WorkspaceScan, String> {
    let mut budget = Budget {
        files: 0,
        truncated: false,
    };
    let entries = list_directory(root, 0, root, options, &mut budget)?;
    Ok(WorkspaceScan {
        root: root.to_string(),
        entries,
        truncated: budget.truncated,
    })
}

fn list_directory(
    directory: &str,
    depth: usize,
    root: &str,
    options: &ScanOptions,
    budget: &mut Budget,
) -> Result<Vec<WorkspaceEntry>, String> {
    let long_path = crate::asset_url::to_long_path(directory);
    let dirents = match &options.readdir {
        Some(readdir) => readdir(&long_path),
        None => real_readdir(&long_path),
    };
    let dirents = match dirents {
        Ok(dirents) => dirents,
        Err(_) => {
            if depth == 0 {
                return Err(format!("无法读取文件夹：{root}"));
            }
            // 子目录读不了：保留空节点，父层照常返回
            return Ok(Vec::new());
        }
    };

    let mut entries: Vec<WorkspaceEntry> = Vec::new();
    for dirent in dirents {
        if dirent.is_symlink {
            continue;
        }
        if dirent.is_dir {
            if IGNORED_DIRECTORIES.contains(&dirent.name.to_ascii_lowercase().as_str()) {
                continue;
            }
            let path = join_path(directory, &dirent.name);
            let children = if depth < options.max_depth {
                list_directory(&path, depth + 1, root, options, budget)?
            } else {
                Vec::new()
            };
            entries.push(WorkspaceEntry {
                name: dirent.name,
                path,
                kind: WorkspaceEntryKind::Directory,
                children: Some(children),
            });
            continue;
        }
        if !dirent.is_file || !is_markdown_file(&dirent.name) {
            continue;
        }
        if budget.files >= options.max_entries {
            budget.truncated = true;
            continue;
        }
        budget.files += 1;
        entries.push(WorkspaceEntry {
            name: dirent.name.clone(),
            path: join_path(directory, &dirent.name),
            kind: WorkspaceEntryKind::File,
            children: None,
        });
    }
    entries.sort_by(compare_entries);
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::cell::RefCell;
    use std::rc::Rc;

    fn names_of(entries: &[WorkspaceEntry]) -> Vec<&str> {
        entries.iter().map(|entry| entry.name.as_str()).collect()
    }

    #[test]
    fn markdown_filter_and_ignored_directories_match_old() {
        for name in ["a.md", "a.markdown", "A.MD"] {
            assert!(is_markdown_file(name), "{name}");
        }
        for name in ["a.txt", "a.md.bak"] {
            assert!(!is_markdown_file(name), "{name}");
        }
        for name in [
            "node_modules",
            ".git",
            "dist",
            "out",
            "build",
            "coverage",
            ".next",
            "release",
            "target",
        ] {
            assert!(IGNORED_DIRECTORIES.contains(&name), "{name}");
        }
    }

    #[test]
    fn scan_lists_only_markdown_and_ignores_directories() {
        let dir = TempDir::new("ws-scan");
        let root = dir.path();
        for sub in [
            "node_modules/pkg",
            ".git",
            "dist",
            "out",
            "build",
            "coverage",
            "docs/empty",
        ] {
            std::fs::create_dir_all(root.join(sub)).unwrap();
        }
        for (path, content) in [
            ("readme.md", "# a"),
            ("notes.markdown", "# b"),
            ("draft.txt", "x"),
            ("img.png", "x"),
            ("node_modules/pkg/index.md", "x"),
            (".git/COMMIT_EDITMSG", "x"),
            ("dist/out.md", "x"),
            ("out/out.md", "x"),
            ("build/out.md", "x"),
            ("coverage/out.md", "x"),
            ("docs/guide.md", "# c"),
        ] {
            std::fs::write(root.join(path), content).unwrap();
        }
        let scan = scan_workspace(&root.to_string_lossy(), &ScanOptions::default()).unwrap();
        assert_eq!(scan.root, root.to_string_lossy());
        assert!(!scan.truncated);
        assert_eq!(
            names_of(&scan.entries),
            vec!["docs", "notes.markdown", "readme.md"]
        );
        let docs = &scan.entries[0];
        assert_eq!(docs.kind, WorkspaceEntryKind::Directory);
        assert_eq!(
            names_of(docs.children.as_deref().unwrap()),
            vec!["empty", "guide.md"]
        );
        // 文件节点不带 children
        assert!(scan.entries[1].children.is_none());
    }

    #[test]
    fn directories_first_and_names_in_natural_order() {
        let dir = TempDir::new("ws-order");
        let root = dir.path();
        std::fs::create_dir_all(root.join("zeta")).unwrap();
        for name in ["b.md", "a.md", "file10.md", "file2.md"] {
            std::fs::write(root.join(name), "x").unwrap();
        }
        std::fs::write(root.join("zeta").join("inner.md"), "x").unwrap();
        let scan = scan_workspace(&root.to_string_lossy(), &ScanOptions::default()).unwrap();
        assert_eq!(
            names_of(&scan.entries),
            vec!["zeta", "a.md", "b.md", "file2.md", "file10.md"]
        );
    }

    #[test]
    fn scan_only_calls_readdir_and_never_reads_content() {
        let dir = TempDir::new("ws-readdir");
        let root = dir.path();
        std::fs::create_dir_all(root.join("sub")).unwrap();
        std::fs::write(root.join("a.md"), "A".repeat(64)).unwrap();
        std::fs::write(root.join("sub").join("b.md"), "B".repeat(64)).unwrap();
        let visited: Rc<RefCell<Vec<String>>> = Rc::new(RefCell::new(Vec::new()));
        let visited_probe = Rc::clone(&visited);
        let options = ScanOptions {
            readdir: Some(Box::new(move |path: &str| {
                visited_probe.borrow_mut().push(path.to_string());
                real_readdir(path)
            })),
            ..Default::default()
        };
        let scan = scan_workspace(&root.to_string_lossy(), &options).unwrap();
        // 一次根目录 + 一次子目录，全部走 readdir；没有任何内容读取路径
        let visited = visited.borrow();
        assert_eq!(visited.len(), 2);
        let mut sorted = visited.clone();
        sorted.sort();
        let mut expected = vec![
            root.to_string_lossy().into_owned(),
            root.join("sub").to_string_lossy().into_owned(),
        ];
        expected.sort();
        assert_eq!(sorted, expected);
        assert_eq!(scan.entries.len(), 2);
    }

    #[test]
    fn unreadable_subdirectory_keeps_node_with_empty_children() {
        let dir = TempDir::new("ws-denied");
        let root = dir.path();
        std::fs::create_dir_all(root.join("locked")).unwrap();
        std::fs::write(root.join("ok.md"), "x").unwrap();
        let root_string = root.to_string_lossy().into_owned();
        let locked = root.join("locked").to_string_lossy().into_owned();
        let root_probe = root_string.clone();
        let options = ScanOptions {
            readdir: Some(Box::new(move |path: &str| {
                if path == locked {
                    return Err(io::Error::new(io::ErrorKind::PermissionDenied, "denied"));
                }
                real_readdir(path)
            })),
            ..Default::default()
        };
        let scan = scan_workspace(&root_probe, &options).unwrap();
        let locked_entry = scan.entries.iter().find(|e| e.name == "locked").unwrap();
        assert_eq!(locked_entry.kind, WorkspaceEntryKind::Directory);
        assert_eq!(locked_entry.children.as_deref(), Some(&[][..]));
        assert!(scan.entries.iter().any(|e| e.name == "ok.md"));
    }

    #[test]
    fn unreadable_root_returns_readable_error() {
        let dir = TempDir::new("ws-root-denied");
        let root = dir.path().to_string_lossy().into_owned();
        let options = ScanOptions {
            readdir: Some(Box::new(|_path: &str| {
                Err(io::Error::new(io::ErrorKind::PermissionDenied, "denied"))
            })),
            ..Default::default()
        };
        let error = scan_workspace(&root, &options).unwrap_err();
        assert!(error.contains("无法读取文件夹"), "{error}");
        assert!(error.contains(&root), "{error}");
    }

    #[test]
    fn max_entries_truncates_and_marks() {
        let dir = TempDir::new("ws-max");
        let root = dir.path();
        for name in ["a.md", "b.md", "c.md"] {
            std::fs::write(root.join(name), "x").unwrap();
        }
        let options = ScanOptions {
            max_entries: 2,
            ..Default::default()
        };
        let scan = scan_workspace(&root.to_string_lossy(), &options).unwrap();
        assert!(scan.truncated);
        assert_eq!(scan.entries.len(), 2);
    }

    #[test]
    fn long_path_prefix_is_applied_to_readdir_paths() {
        let long_root = format!("C:\\{}", "nested\\".repeat(40));
        let visited: Rc<RefCell<Vec<String>>> = Rc::new(RefCell::new(Vec::new()));
        let visited_probe = Rc::clone(&visited);
        let options = ScanOptions {
            readdir: Some(Box::new(move |path: &str| {
                visited_probe.borrow_mut().push(path.to_string());
                Ok(Vec::new())
            })),
            ..Default::default()
        };
        let scan = scan_workspace(&long_root, &options).unwrap();
        assert!(scan.entries.is_empty());
        let visited = visited.borrow();
        assert_eq!(visited.len(), 1);
        assert!(visited[0].starts_with("\\\\?\\"), "{}", visited[0]);
        assert!(visited[0].contains(&long_root), "{}", visited[0]);
    }

    #[test]
    fn symlinks_are_skipped() {
        let dir = TempDir::new("ws-symlink");
        let root = dir.path();
        let root_string = root.to_string_lossy().into_owned();
        let options = ScanOptions {
            readdir: Some(Box::new(move |path: &str| {
                if path == root_string {
                    return Ok(vec![
                        DirEntryInfo {
                            name: "loop.md".into(),
                            is_dir: false,
                            is_file: true,
                            is_symlink: true,
                        },
                        DirEntryInfo {
                            name: "loop-dir".into(),
                            is_dir: true,
                            is_file: false,
                            is_symlink: true,
                        },
                    ]);
                }
                Ok(Vec::new())
            })),
            ..Default::default()
        };
        let scan = scan_workspace(&root.to_string_lossy(), &options).unwrap();
        assert!(scan.entries.is_empty());
    }

    #[test]
    fn depth_limit_stops_listing_but_keeps_deep_directory_node() {
        let dir = TempDir::new("ws-depth");
        let root = dir.path();
        let mut current = root.to_path_buf();
        for index in 1..=14 {
            current = current.join(format!("d{index}"));
        }
        std::fs::create_dir_all(&current).unwrap();
        std::fs::write(current.join("too-deep.md"), "x").unwrap();
        let scan = scan_workspace(&root.to_string_lossy(), &ScanOptions::default()).unwrap();
        // 深度 13 的目录节点仍出现在树里（父层列出它），但它的子项不列（`children=[]`）
        let mut node = &scan.entries[0];
        for index in 1..=12 {
            assert_eq!(node.name, format!("d{index}"));
            let children = node.children.as_deref().unwrap();
            assert_eq!(children.len(), 1);
            node = &children[0];
        }
        assert_eq!(node.name, "d13");
        assert_eq!(node.children.as_deref(), Some(&[][..]));
    }
}
