//! 宿主错误类型（`thiserror`；M1/M4 按需补错误面）。

/// 宿主层错误。
#[derive(Debug, thiserror::Error)]
pub enum HostError {
    /// 文件系统/IO 错误。
    #[error("IO 错误：{0}")]
    Io(#[from] std::io::Error),
    /// 路径不存在（按路径读/stat 时）。
    #[error("路径不存在：{0}")]
    NotFound(String),
    /// 保存冲突：磁盘 mtime 新于渲染层基线（旧 `HostSaveOutcome::conflict` 的宿主侧判定）。
    #[error("保存冲突：磁盘 mtime {disk_mtime_ms} 新于基线 {expected_mtime_ms}")]
    Conflict {
        disk_mtime_ms: f64,
        expected_mtime_ms: f64,
    },
    /// 入参非法（空查询、非法正则、非对象设置等）。
    #[error("非法参数：{0}")]
    InvalidInput(String),
    /// 暂不支持（编码/格式等；M4 对齐旧 `text-file.ts` / `eol.ts` 时补齐）。
    #[error("暂不支持：{0}")]
    Unsupported(String),
}

/// 宿主层结果别名。
pub type HostResult<T> = Result<T, HostError>;
