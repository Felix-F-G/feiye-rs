//! 文件树写操作的 fs 执行器（R4-1b2；对齐旧 `packages/host/src/workspace-node.ts`，M1-189 / ADR-0025 裁决③④）。
//!
//! 规则在 `workspace_mutation.rs`（纯函数），这里只做三件事：**闸门、系统调用、错误归一**：
//! 1. **根未登记一律拒**：`root == None` 直接 `OutsideRoot`（此时连路径都不解析）——通道能写什么，
//!    完全由宿主登记的根决定，不由渲染层传什么决定；
//! 2. **先标自写、再碰盘**：`before_write` 在系统调用**之前**拿到最终路径（含撞名定完序号的名字）；
//!    rename 标两条（源不在原位了、目标凭空出现）——R4-2 监听接线时接 `markSelfWrite`；
//! 3. **不许碰根自己**：`trash`/`rename`/`delete_hard` 对根自身回 `OutsideRoot`。
//!
//! 目标平台只有 Windows：路径一律 `to_long_path` 兜底超长路径；根内比较口径 Win32 大小写不敏感，
//! 其余平台按字面（旧 `ROOT_COMPARE = { caseFold: process.platform === 'win32' }`）。
//! 回收站（旧 `shell.trashItem`）：Windows 走 `SHFileOperationW`（`FOF_ALLOWUNDO` → 回收站）；
//! macOS 走 `~/.Trash` 同卷改名（撞名追加序号）；其它平台明确 `trash-failed`（不假装成功）。
//! 单测注入假 `trash_item`/`before_write`（容器无回收站；照旧仓依赖注入）。

use crate::asset_url::{dir_name, to_file_key, to_long_path};
use crate::workspace_mutation::{
    has_entry_name, is_within_root, is_workspace_root, unique_entry_name, validate_entry_name,
};
use crate::workspace_scan::join_path;
use std::fs;
use std::io;

/// 文件树写操作入参（旧 `WorkspaceCreateInput` 的 host 侧镜像）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkspaceCreateInput {
    /// 目标目录绝对路径。
    pub dir: String,
    /// 用户填的条目名。
    pub name: String,
    /// 撞名时自动定序号；false = 撞名回 `Conflict`。
    pub unique: bool,
}

/// 写操作结果（旧 `WorkspaceMutationResult` 七态；app 层映射到 `fye_ipc::types::WorkspaceMutationResult`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorkspaceMutationOutcome {
    Ok { path: String },
    Conflict,
    InvalidName { reason: String },
    OutsideRoot,
    NotFound,
    TrashFailed { reason: String },
    Failed { reason: String },
}

/// 回收站注入点（旧 `TrashItem`）。
pub type TrashItemFn<'a> = &'a dyn Fn(&str) -> Result<(), String>;
/// 系统调用前自写标记注入点（旧 `beforeWrite`）。
pub type BeforeWriteFn<'a> = &'a dyn Fn(&str);

/// 写操作执行器（旧 `createWorkspaceOps(deps)` 的 Rust 对应）。
///
/// `trash_item: None` → 用平台回收站 [`trash_item`]；`before_write: None` → 不标记（R4-2 监听接
/// `markSelfWrite` 时传）。单测注入假件。
#[derive(Default)]
pub struct WorkspaceOps<'a> {
    pub trash_item: Option<TrashItemFn<'a>>,
    pub before_write: Option<BeforeWriteFn<'a>>,
}

/// 根内比较口径（旧 `ROOT_COMPARE`）：Win32 大小写不敏感；mac/Linux 按字面比较（m1-296）。
fn root_case_fold() -> bool {
    cfg!(target_os = "windows")
}

/// 系统错误归一：不存在／已存在是两个能判定的局面，其余进 `Failed` 带原因（旧 `toFailure`）。
fn is_not_found(error: &io::Error) -> bool {
    error.kind() == io::ErrorKind::NotFound
        // 旧 `listNames` 把 ENOTDIR 也归 not-found（Linux 上读文件当目录时）
        || (cfg!(unix) && error.raw_os_error() == Some(20))
}

fn to_failure(error: &io::Error) -> WorkspaceMutationOutcome {
    if is_not_found(error) {
        return WorkspaceMutationOutcome::NotFound;
    }
    if error.kind() == io::ErrorKind::AlreadyExists {
        return WorkspaceMutationOutcome::Conflict;
    }
    WorkspaceMutationOutcome::Failed {
        reason: error.to_string(),
    }
}

/// 列某目录下的条目名（旧 `listNames`）；不存在/不是目录 → `NotFound`，其余 → `Failed`。
fn list_names(directory: &str) -> Result<Vec<String>, WorkspaceMutationOutcome> {
    match fs::read_dir(to_long_path(directory)) {
        Ok(entries) => Ok(entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect()),
        Err(error) => {
            if is_not_found(&error) {
                Err(WorkspaceMutationOutcome::NotFound)
            } else {
                Err(WorkspaceMutationOutcome::Failed {
                    reason: error.to_string(),
                })
            }
        }
    }
}

impl WorkspaceOps<'_> {
    fn mark(&self, path: &str) {
        if let Some(before_write) = self.before_write {
            before_write(path);
        }
    }

    fn create_entry(
        &self,
        root: Option<&str>,
        input: &WorkspaceCreateInput,
        directory_kind: bool,
    ) -> WorkspaceMutationOutcome {
        let Some(root) = root else {
            return WorkspaceMutationOutcome::OutsideRoot;
        };
        if let Some(reason) = validate_entry_name(&input.name) {
            return WorkspaceMutationOutcome::InvalidName { reason };
        }
        let case_fold = root_case_fold();
        if !is_within_root(root, &input.dir, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        let names = match list_names(&input.dir) {
            Ok(names) => names,
            Err(outcome) => return outcome,
        };
        let name = if input.unique {
            unique_entry_name(&input.name, &names)
        } else if has_entry_name(&names, &input.name) {
            return WorkspaceMutationOutcome::Conflict;
        } else {
            input.name.clone()
        };
        let path = join_path(&input.dir, &name);
        // 名字已过校验（不含分隔符），仍再判一次根内——闸门宁可重复也不漏
        if !is_within_root(root, &path, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        self.mark(&path);
        let long_path = to_long_path(&path);
        let result = if directory_kind {
            fs::create_dir(&long_path)
        } else {
            // `create_new`：独占创建，撞名（并发下目录列表已过期）走 AlreadyExists 而不是覆盖
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&long_path)
                .map(|_| ())
        };
        match result {
            Ok(()) => WorkspaceMutationOutcome::Ok { path },
            Err(error) => to_failure(&error),
        }
    }

    /// 新建文件（旧 `createFile`）：撞名回 `Conflict`（`unique=true` 时自动定序号）。
    pub fn create_file(
        &self,
        root: Option<&str>,
        input: &WorkspaceCreateInput,
    ) -> WorkspaceMutationOutcome {
        self.create_entry(root, input, false)
    }

    /// 新建文件夹（旧 `createFolder`）。
    pub fn create_folder(
        &self,
        root: Option<&str>,
        input: &WorkspaceCreateInput,
    ) -> WorkspaceMutationOutcome {
        self.create_entry(root, input, true)
    }

    /// 改名（旧 `rename`）：只换名字、不换目录；纯大小写改名不算撞名；源必须存在。
    pub fn rename(&self, root: Option<&str>, path: &str, name: &str) -> WorkspaceMutationOutcome {
        let Some(root) = root else {
            return WorkspaceMutationOutcome::OutsideRoot;
        };
        if let Some(reason) = validate_entry_name(name) {
            return WorkspaceMutationOutcome::InvalidName { reason };
        }
        let case_fold = root_case_fold();
        if !is_within_root(root, path, case_fold) || is_workspace_root(root, path, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        let target = join_path(&dir_name(path), name);
        if !is_within_root(root, &target, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        // 源必须存在：不存在时改名是无意义请求，回 not-found 而不是让系统调用报错
        if let Err(error) = fs::metadata(to_long_path(path)) {
            return to_failure(&error);
        }
        // 纯大小写改名（a.md → A.md）在大小写不敏感的盘上是同一个文件，不算撞名
        if to_file_key(&target) != to_file_key(path) {
            let names = match list_names(&dir_name(path)) {
                Ok(names) => names,
                Err(outcome) => return outcome,
            };
            if has_entry_name(&names, name) {
                return WorkspaceMutationOutcome::Conflict;
            }
        }
        self.mark(path);
        self.mark(&target);
        match fs::rename(to_long_path(path), to_long_path(&target)) {
            Ok(()) => WorkspaceMutationOutcome::Ok { path: target },
            Err(error) => to_failure(&error),
        }
    }

    /// 移到回收站（旧 `trash`）：失败单独 `TrashFailed`（可恢复局面，不并进 `Failed`）。
    pub fn trash(&self, root: Option<&str>, path: &str) -> WorkspaceMutationOutcome {
        let Some(root) = root else {
            return WorkspaceMutationOutcome::OutsideRoot;
        };
        let case_fold = root_case_fold();
        if !is_within_root(root, path, case_fold) || is_workspace_root(root, path, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        if let Err(error) = fs::metadata(to_long_path(path)) {
            return to_failure(&error);
        }
        self.mark(path);
        let long_path = to_long_path(path);
        let result = match self.trash_item {
            Some(custom) => custom(&long_path),
            None => trash_item(&long_path),
        };
        match result {
            Ok(()) => WorkspaceMutationOutcome::Ok {
                path: path.to_string(),
            },
            Err(reason) => WorkspaceMutationOutcome::TrashFailed { reason },
        }
    }

    /// 永久删除（旧 `deleteHard`）：唯一不可恢复口（ADR-0025；二次确认在渲染层/编排层）。
    pub fn delete_hard(&self, root: Option<&str>, path: &str) -> WorkspaceMutationOutcome {
        let Some(root) = root else {
            return WorkspaceMutationOutcome::OutsideRoot;
        };
        let case_fold = root_case_fold();
        if !is_within_root(root, path, case_fold) || is_workspace_root(root, path, case_fold) {
            return WorkspaceMutationOutcome::OutsideRoot;
        }
        let metadata = match fs::metadata(to_long_path(path)) {
            Ok(metadata) => metadata,
            Err(error) => return to_failure(&error),
        };
        self.mark(path);
        // 不加 force：路径刚 stat 过，ENOENT 说明状态变了，应当如实报 not-found
        let result = if metadata.is_dir() {
            fs::remove_dir_all(to_long_path(path))
        } else {
            fs::remove_file(to_long_path(path))
        };
        match result {
            Ok(()) => WorkspaceMutationOutcome::Ok {
                path: path.to_string(),
            },
            Err(error) => to_failure(&error),
        }
    }
}

/// 移到系统回收站（旧 `shell.trashItem` 的 Rust 对应）。
///
/// - Windows：`SHFileOperationW`（`FO_DELETE` + `FOF_ALLOWUNDO` + 不确认/静默/无错误 UI）——真机验证；
/// - macOS：同卷改名进 `~/.Trash`（撞名追加 ` 2`/` 3`…；跨卷/权限失败 → `Err` → `trash-failed`）——真机验证；
/// - 其它平台（非产品目标）：明确 `Err`，不假装成功。
pub fn trash_item(path: &str) -> Result<(), String> {
    platform_trash::trash_item(path)
}

#[cfg(target_os = "windows")]
mod platform_trash {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;

    const FO_DELETE: u32 = 3;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;

    #[repr(C)]
    struct ShFileOpStructW {
        hwnd: *mut core::ffi::c_void,
        w_func: u32,
        p_from: *const u16,
        p_to: *const u16,
        f_flags: u16,
        f_any_operations_in_progress: i32,
        h_name_mappings: *mut core::ffi::c_void,
        lpsz_progress_title: *const u16,
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHFileOperationW(lp_file_op: *mut ShFileOpStructW) -> i32;
    }

    pub fn trash_item(path: &str) -> Result<(), String> {
        let mut wide: Vec<u16> = OsStr::new(path).encode_wide().collect();
        wide.push(0);
        wide.push(0);
        let mut operation = ShFileOpStructW {
            hwnd: std::ptr::null_mut(),
            w_func: FO_DELETE,
            p_from: wide.as_ptr(),
            p_to: std::ptr::null(),
            f_flags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI,
            f_any_operations_in_progress: 0,
            h_name_mappings: std::ptr::null_mut(),
            lpsz_progress_title: std::ptr::null(),
        };
        let code = unsafe { SHFileOperationW(&mut operation) };
        if code == 0 && operation.f_any_operations_in_progress == 0 {
            Ok(())
        } else {
            Err(format!("移到回收站失败（SHFileOperationW 返回 {code}）"))
        }
    }
}

#[cfg(target_os = "macos")]
mod platform_trash {
    use std::path::{Path, PathBuf};

    fn candidate_name(name: &str, index: usize) -> String {
        if index == 1 {
            return name.to_string();
        }
        match name.rfind('.') {
            Some(dot) if dot > 0 => format!("{} {index}{}", &name[..dot], &name[dot..]),
            _ => format!("{name} {index}"),
        }
    }

    pub fn trash_item(path: &str) -> Result<(), String> {
        let home =
            std::env::var_os("HOME").ok_or_else(|| "找不到主目录，回收站不可用".to_string())?;
        let trash_dir = PathBuf::from(home).join(".Trash");
        std::fs::create_dir_all(&trash_dir)
            .map_err(|error| format!("回收站目录不可用：{error}"))?;
        let name = Path::new(path)
            .file_name()
            .map(|value| value.to_string_lossy().into_owned())
            .ok_or_else(|| "路径没有文件名，无法移到回收站".to_string())?;
        for index in 1..=1000 {
            let target = trash_dir.join(candidate_name(&name, index));
            if target.exists() {
                continue;
            }
            return std::fs::rename(path, &target)
                .map_err(|error| format!("移到回收站失败：{error}"));
        }
        Err(format!("回收站里同名文件太多：{name}"))
    }
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
mod platform_trash {
    pub fn trash_item(_path: &str) -> Result<(), String> {
        Err("回收站不可用：当前平台不支持（仅 Windows/macOS）".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_util::TempDir;
    use std::cell::RefCell;
    use std::path::Path;
    use std::rc::Rc;

    struct Harness {
        marked: Rc<RefCell<Vec<String>>>,
        trashed: Rc<RefCell<Vec<String>>>,
        trash_fails: Rc<RefCell<Option<String>>>,
    }

    impl Harness {
        fn new() -> Self {
            Self {
                marked: Rc::new(RefCell::new(Vec::new())),
                trashed: Rc::new(RefCell::new(Vec::new())),
                trash_fails: Rc::new(RefCell::new(None)),
            }
        }

        fn with_ops<R>(&self, action: impl FnOnce(&WorkspaceOps<'_>) -> R) -> R {
            let marked = Rc::clone(&self.marked);
            let trashed = Rc::clone(&self.trashed);
            let trash_fails = Rc::clone(&self.trash_fails);
            let before = move |path: &str| {
                marked.borrow_mut().push(path.to_string());
            };
            let trash = move |path: &str| -> Result<(), String> {
                trashed.borrow_mut().push(path.to_string());
                match trash_fails.borrow().as_deref() {
                    Some(reason) => Err(reason.to_string()),
                    None => Ok(()),
                }
            };
            let ops = WorkspaceOps {
                trash_item: Some(&trash),
                before_write: Some(&before),
            };
            action(&ops)
        }
    }

    fn root_of(dir: &TempDir) -> String {
        dir.path().to_string_lossy().into_owned()
    }

    fn input(dir: &str, name: &str, unique: bool) -> WorkspaceCreateInput {
        WorkspaceCreateInput {
            dir: dir.to_string(),
            name: name.to_string(),
            unique,
        }
    }

    fn ok_path(outcome: WorkspaceMutationOutcome) -> String {
        match outcome {
            WorkspaceMutationOutcome::Ok { path } => path,
            other => panic!("期望 ok，实际 {other:?}"),
        }
    }

    #[test]
    fn create_file_writes_empty_file_and_marks_before_write() {
        let dir = TempDir::new("ws-create-file");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let harness = Harness::new();
        let result = harness
            .with_ops(|ops| ops.create_file(Some(&root), &input(&docs_string, "笔记.md", false)));
        let path = ok_path(result);
        assert_eq!(path, docs.join("笔记.md").to_string_lossy());
        assert!(docs.join("笔记.md").exists());
        assert_eq!(*harness.marked.borrow(), vec![path]);
    }

    #[test]
    fn create_file_conflict_and_unique_numbering() {
        let dir = TempDir::new("ws-create-conflict");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        fs::write(docs.join("a.md"), "原有内容").unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let harness = Harness::new();
        // 撞名且 unique=false：conflict，原文件一个字节不动
        let result = harness
            .with_ops(|ops| ops.create_file(Some(&root), &input(&docs_string, "a.md", false)));
        assert_eq!(result, WorkspaceMutationOutcome::Conflict);
        assert!(harness.marked.borrow().is_empty());
        assert_eq!(fs::read_to_string(docs.join("a.md")).unwrap(), "原有内容");

        // 撞名且 unique=true：自动定序号
        fs::write(docs.join("未命名.md"), "").unwrap();
        let result = harness
            .with_ops(|ops| ops.create_file(Some(&root), &input(&docs_string, "未命名.md", true)));
        let path = ok_path(result);
        assert_eq!(path, docs.join("未命名 2.md").to_string_lossy());
        assert_eq!(*harness.marked.borrow(), vec![path]);
    }

    #[test]
    fn create_file_case_insensitive_and_cross_type_conflict() {
        let dir = TempDir::new("ws-create-cross");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        fs::write(docs.join("Readme.md"), "").unwrap();
        fs::create_dir(docs.join("notes")).unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let harness = Harness::new();
        assert_eq!(
            harness.with_ops(
                |ops| ops.create_file(Some(&root), &input(&docs_string, "readme.md", false))
            ),
            WorkspaceMutationOutcome::Conflict
        );
        assert_eq!(
            harness
                .with_ops(|ops| ops.create_file(Some(&root), &input(&docs_string, "notes", false))),
            WorkspaceMutationOutcome::Conflict
        );
    }

    #[test]
    fn create_file_errors_and_gates() {
        let dir = TempDir::new("ws-create-errors");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let harness = Harness::new();
        // 目标目录不存在 → not-found，不标自写
        let missing = dir.path().join("nope").to_string_lossy().into_owned();
        assert_eq!(
            harness.with_ops(|ops| ops.create_file(Some(&root), &input(&missing, "a.md", false))),
            WorkspaceMutationOutcome::NotFound
        );
        assert!(harness.marked.borrow().is_empty());
        // 非法名 → invalid-name 带原因，不落盘
        let result = harness
            .with_ops(|ops| ops.create_file(Some(&root), &input(&docs_string, "a:b.md", false)));
        assert!(matches!(
            result,
            WorkspaceMutationOutcome::InvalidName { ref reason } if !reason.is_empty()
        ));
        assert_eq!(fs::read_dir(&docs).unwrap().count(), 0);
        // 根未登记（None）与根外目录：一律 outside-root
        let outside = TempDir::new("ws-create-outside");
        let outside_string = outside.path().to_string_lossy().into_owned();
        assert_eq!(
            harness.with_ops(|ops| ops.create_file(None, &input(&outside_string, "a.md", false))),
            WorkspaceMutationOutcome::OutsideRoot
        );
        assert_eq!(
            harness.with_ops(
                |ops| ops.create_file(Some(&root), &input(&outside_string, "a.md", false))
            ),
            WorkspaceMutationOutcome::OutsideRoot
        );
        assert!(harness.marked.borrow().is_empty());
    }

    #[test]
    fn create_folder_rules_and_unique() {
        let dir = TempDir::new("ws-create-folder");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let harness = Harness::new();
        // 新目录
        let path =
            ok_path(harness.with_ops(|ops| {
                ops.create_folder(Some(&root), &input(&docs_string, "notes", false))
            }));
        assert_eq!(path, docs.join("notes").to_string_lossy());
        assert!(docs.join("notes").is_dir());
        // 撞同名目录 / 同名无扩展名文件都判 conflict
        fs::write(docs.join("plain"), "").unwrap();
        assert_eq!(
            harness.with_ops(
                |ops| ops.create_folder(Some(&root), &input(&docs_string, "notes", false))
            ),
            WorkspaceMutationOutcome::Conflict
        );
        assert_eq!(
            harness.with_ops(
                |ops| ops.create_folder(Some(&root), &input(&docs_string, "plain", false))
            ),
            WorkspaceMutationOutcome::Conflict
        );
        // notes.md 在场不挡建名为 notes 的文件夹（不同名）
        fs::write(docs.join("notes.md"), "").unwrap();
        assert!(matches!(
            harness.with_ops(
                |ops| ops.create_folder(Some(&root), &input(&docs_string, "other", false))
            ),
            WorkspaceMutationOutcome::Ok { .. }
        ));
        // unique=true：撞名文件夹 → notes 2
        let path =
            ok_path(harness.with_ops(|ops| {
                ops.create_folder(Some(&root), &input(&docs_string, "notes", true))
            }));
        assert_eq!(path, docs.join("notes 2").to_string_lossy());
    }

    #[test]
    fn rename_rules() {
        let dir = TempDir::new("ws-rename");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        fs::write(docs.join("a.md"), "x").unwrap();
        fs::write(docs.join("b.md"), "y").unwrap();
        let harness = Harness::new();
        // 改名成功：源消失、目标在，源与目标两条都先标自写
        let source = docs.join("a.md").to_string_lossy().into_owned();
        let path = ok_path(harness.with_ops(|ops| ops.rename(Some(&root), &source, "c.md")));
        assert_eq!(path, docs.join("c.md").to_string_lossy());
        assert!(!docs.join("a.md").exists());
        assert!(docs.join("c.md").exists());
        assert_eq!(
            *harness.marked.borrow(),
            vec![
                docs.join("a.md").to_string_lossy().into_owned(),
                docs.join("c.md").to_string_lossy().into_owned()
            ]
        );
        // 撞名 → conflict（目标已存在，源不动）
        let source = docs.join("c.md").to_string_lossy().into_owned();
        assert_eq!(
            harness.with_ops(|ops| ops.rename(Some(&root), &source, "b.md")),
            WorkspaceMutationOutcome::Conflict
        );
        assert!(docs.join("c.md").exists());
        // 纯大小写改名（c.md → C.md）不算撞名
        let source = docs.join("c.md").to_string_lossy().into_owned();
        assert!(matches!(
            harness.with_ops(|ops| ops.rename(Some(&root), &source, "C.md")),
            WorkspaceMutationOutcome::Ok { .. }
        ));
        // 源不存在 → not-found
        let missing = docs.join("missing.md").to_string_lossy().into_owned();
        assert_eq!(
            harness.with_ops(|ops| ops.rename(Some(&root), &missing, "x.md")),
            WorkspaceMutationOutcome::NotFound
        );
        // 根自身 / 根外 → outside-root
        assert_eq!(
            harness.with_ops(|ops| ops.rename(Some(&root), &root, "x.md")),
            WorkspaceMutationOutcome::OutsideRoot
        );
        let outside = TempDir::new("ws-rename-outside");
        let outside_file = outside.path().join("a.md");
        fs::write(&outside_file, "x").unwrap();
        assert_eq!(
            harness.with_ops(|ops| ops.rename(
                Some(&root),
                &outside_file.to_string_lossy(),
                "x.md"
            )),
            WorkspaceMutationOutcome::OutsideRoot
        );
        // 非法名 → invalid-name
        let source = docs.join("C.md").to_string_lossy().into_owned();
        assert!(matches!(
            harness.with_ops(|ops| ops.rename(Some(&root), &source, "a/b.md")),
            WorkspaceMutationOutcome::InvalidName { .. }
        ));
    }

    #[test]
    fn trash_and_delete_hard_rules() {
        let dir = TempDir::new("ws-trash");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        fs::write(docs.join("a.md"), "x").unwrap();
        let file = docs.join("a.md").to_string_lossy().into_owned();
        let harness = Harness::new();
        // trash 成功：调注入的 trash_item，标自写，返回 ok{path}
        let result = harness.with_ops(|ops| ops.trash(Some(&root), &file));
        assert_eq!(result, WorkspaceMutationOutcome::Ok { path: file.clone() });
        assert_eq!(*harness.trashed.borrow(), vec![file.clone()]);
        assert_eq!(*harness.marked.borrow(), vec![file.clone()]);
        // trash 失败：单独 trash-failed（可恢复局面），不并进 failed
        harness
            .trash_fails
            .borrow_mut()
            .replace("回收站不可用".to_string());
        let result = harness.with_ops(|ops| ops.trash(Some(&root), &file));
        assert_eq!(
            result,
            WorkspaceMutationOutcome::TrashFailed {
                reason: "回收站不可用".to_string()
            }
        );
        // 源不存在 → not-found
        let missing = docs.join("missing.md").to_string_lossy().into_owned();
        assert_eq!(
            harness.with_ops(|ops| ops.trash(Some(&root), &missing)),
            WorkspaceMutationOutcome::NotFound
        );
        // 根自身 / 根外 / 根未登记 → outside-root
        assert_eq!(
            harness.with_ops(|ops| ops.trash(Some(&root), &root)),
            WorkspaceMutationOutcome::OutsideRoot
        );
        assert_eq!(
            harness.with_ops(|ops| ops.trash(None, &file)),
            WorkspaceMutationOutcome::OutsideRoot
        );
        let outside = TempDir::new("ws-trash-outside");
        let outside_file = outside.path().join("a.md");
        fs::write(&outside_file, "x").unwrap();
        assert_eq!(
            harness.with_ops(|ops| ops.trash(Some(&root), &outside_file.to_string_lossy())),
            WorkspaceMutationOutcome::OutsideRoot
        );

        // delete_hard：文件删除 + 目录递归删除；根自身/根外/根未登记 → outside-root；不存在 → not-found
        fs::create_dir_all(docs.join("sub")).unwrap();
        fs::write(docs.join("sub").join("b.md"), "y").unwrap();
        let sub = docs.join("sub").to_string_lossy().into_owned();
        let path = ok_path(harness.with_ops(|ops| ops.delete_hard(Some(&root), &sub)));
        assert_eq!(path, sub);
        assert!(!docs.join("sub").exists());
        // 文件硬删：第一次 ok、第二次 not-found（ENOENT 如实报）
        let path = ok_path(harness.with_ops(|ops| ops.delete_hard(Some(&root), &file)));
        assert_eq!(path, file);
        assert!(!docs.join("a.md").exists());
        let result = harness.with_ops(|ops| ops.delete_hard(Some(&root), &file));
        assert_eq!(result, WorkspaceMutationOutcome::NotFound);
        assert_eq!(
            harness.with_ops(|ops| ops.delete_hard(Some(&root), &root)),
            WorkspaceMutationOutcome::OutsideRoot
        );
    }

    #[test]
    fn platform_trash_on_non_product_linux_is_explicit_error() {
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            let error = trash_item("/tmp/whatever").unwrap_err();
            assert!(error.contains("回收站不可用"), "{error}");
        }
    }

    #[test]
    fn default_ops_uses_platform_trash_and_no_marker() {
        let dir = TempDir::new("ws-default-ops");
        let root = root_of(&dir);
        let docs = dir.path().join("docs");
        fs::create_dir(&docs).unwrap();
        let docs_string = docs.to_string_lossy().into_owned();
        let ops = WorkspaceOps::default();
        let path = ok_path(ops.create_file(Some(&root), &input(&docs_string, "a.md", false)));
        assert_eq!(path, docs.join("a.md").to_string_lossy());
        assert!(Path::new(&path).exists());
    }
}
