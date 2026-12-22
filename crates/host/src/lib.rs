//! 扉页（Feiye）宿主 crate（M0 骨架；M1/M4 实现）。
//!
//! 承接旧仓 `packages/host` 与 `apps/desktop/src/main` 的宿主能力。M0 落四个模块骨架：
//! - [`files`]：读文本、同目录临时文件 + rename 原子写、mtime 基线冲突判定（`FileStore` trait + `LocalFiles`）；
//! - [`settings`]：`settings.json` 读取诊断/整份写回（`SettingsStore` trait + `JsonFileSettings`）；
//! - [`search`]：按行跨文件搜索的最小引擎（字面量/正则、大小写、整词、UTF-16 偏移对齐）；
//! - [`watch`]：监听面快照轮询（`Watcher` trait + `PollingWatcher`；`notify` 后端 M4 再接）。
//!
//! 旧仓 `packages/host` 其余模块（附件策略、资源协议白名单、远程图守卫、journal、最近文件、
//! EOL/编码、Windows 长路径、工作区扫描/变更、串行队列等）映射见 `crates/host/README.md`。
//! 本 crate 不依赖 `fye-ipc`：领域类型在 app 适配层映射为 IPC 契约类型，保持 crate 边界单向。

pub mod error;
pub mod files;
pub mod search;
pub mod settings;
pub mod watch;

pub use error::{HostError, HostResult};
pub use search::SearchError;

/// 当前版本（与 workspace 一致）。
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// 测试用临时目录（只写系统临时目录，用毕即删；不引入 tempfile 依赖）。
#[cfg(test)]
pub(crate) mod test_util {
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);

    pub struct TempDir {
        path: PathBuf,
    }

    impl TempDir {
        pub fn new(tag: &str) -> Self {
            let path = std::env::temp_dir().join(format!(
                "fye-host-{tag}-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(&path).expect("创建测试临时目录");
            Self { path }
        }

        pub fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_matches_workspace() {
        assert_eq!(VERSION, "2.0.0-alpha.1");
    }
}
