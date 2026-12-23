//! 打开目标分流 / 外链白名单 / OS 打开（R4-1c；对齐旧 `main/open-target.ts` + `open-url.ts` + `context-menu.ts` 的
//! `openPathOrExternal`/`showItemInFolder`/`openLogs`）。
//!
//! - `classify_open_target`：盘符/UNC 本地路径**先于** scheme（0.6.2 真机病根：scheme 正则把 `C:` 吃成
//!   `scheme='c'` 抛「不允许打开这个地址」）；`file:` → file-url；http/https/mailto → external；其余 scheme →
//!   reject；无 scheme → local-path。
//! - 外链白名单（B3/L5）：只放行 `http`/`https`/`mailto`，`file:`/`javascript:` 拒绝。
//! - OS 打开走系统命令（Windows `cmd /C start`、macOS `open`、Linux `xdg-open`）——真机验证。

use crate::asset_url::decode_uri_component;
use std::path::Path;
use std::process::Command;

/// 打开目标类别（旧 `OpenTargetKind`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpenTargetKind {
    LocalPath,
    FileUrl,
    External,
    Reject,
}

fn scheme_of(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    if bytes.is_empty() || !bytes[0].is_ascii_alphabetic() {
        return None;
    }
    for (index, byte) in bytes.iter().enumerate().skip(1) {
        if *byte == b':' {
            return Some(value[..index].to_ascii_lowercase());
        }
        if !(byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'.' | b'-')) {
            return None;
        }
    }
    None
}

/// 打开目标分流（旧 `classifyOpenTarget`）：盘符/UNC 本地路径先于 scheme。
pub fn classify_open_target(value: &str) -> OpenTargetKind {
    let bytes = value.as_bytes();
    let drive = bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/');
    let unc = value.starts_with("\\\\") && !value[2..].starts_with('\\');
    if drive || unc {
        return OpenTargetKind::LocalPath;
    }
    match scheme_of(value).as_deref() {
        Some("file") => OpenTargetKind::FileUrl,
        Some("http") | Some("https") | Some("mailto") => OpenTargetKind::External,
        Some(_) => OpenTargetKind::Reject,
        None => OpenTargetKind::LocalPath,
    }
}

/// 外链白名单（旧 `openExternal`）：只放行 http/https/mailto；其余报 `不允许打开这个链接：{url}`。
pub fn validate_external_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    match scheme_of(trimmed).as_deref() {
        Some("http") | Some("https") | Some("mailto") => Ok(()),
        _ => Err(format!("不允许打开这个链接：{url}")),
    }
}

/// `file:` URL → 本地路径（旧 `fileURLToPath` 的常用子集）：`file:///C:/a.png` → `C:/a.png`；
/// `file:///Users/x/a` → `/Users/x/a`；百分号解码；非法返回 `None`。
pub fn file_url_to_path(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if scheme_of(trimmed).as_deref() != Some("file") {
        return None;
    }
    let rest = &trimmed["file:".len()..];
    let rest = rest.strip_prefix("//").unwrap_or(rest);
    // `localhost/` 前缀（file://localhost/C:/x）剥掉
    let rest = if let Some(after) = rest.strip_prefix("localhost/") {
        after
    } else {
        rest
    };
    let decoded = decode_uri_component(rest)?;
    // `/C:/x` → `C:/x`（Windows 盘符路径去掉前导斜杠）
    let bytes = decoded.as_bytes();
    if bytes.len() >= 3 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b':' {
        return Some(decoded[1..].to_string());
    }
    if decoded.is_empty() {
        return None;
    }
    Some(decoded)
}

fn open_with_os(target: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", target])
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("打开失败：{error}"))
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("打开失败：{error}"))
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("打开失败：{error}"))
    }
}

/// 打开外链（旧 `openExternal`）：先白名单，再交系统默认程序。
pub fn open_external(url: &str) -> Result<(), String> {
    validate_external_url(url)?;
    open_with_os(url.trim())
}

/// 打开本地路径（旧 `shell.openPath`）：路径必须存在；失败带原因（旧返回错误串）。
pub fn open_path(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("路径为空，打不开".to_string());
    }
    if !Path::new(trimmed).exists() {
        return Err(format!("路径不存在：{trimmed}"));
    }
    open_with_os(trimmed)
}

/// 右键「打开链接/打开图片」分流（旧 `openPathOrExternal`）：external → 白名单外链；file-url → 本地打开；
/// reject → 报错；local-path → 本地打开（存在性检查）。
pub fn open_path_or_external(raw: &str) -> Result<(), String> {
    let value = raw.trim();
    if value.is_empty() {
        return Err("地址为空，打不开".to_string());
    }
    match classify_open_target(value) {
        OpenTargetKind::External => open_external(value),
        OpenTargetKind::FileUrl => {
            let path =
                file_url_to_path(value).ok_or_else(|| format!("不允许打开这个地址：{value}"))?;
            open_path(&path)
        }
        OpenTargetKind::Reject => Err(format!("不允许打开这个地址：{value}")),
        OpenTargetKind::LocalPath => open_path(value),
    }
}

/// 在文件管理器中定位条目（旧 `shell.showItemInFolder`）：空路径 no-op；失败静默（旧返回 void）。
pub fn show_item_in_folder(path: &str) {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("explorer")
            .arg(format!("/select,{trimmed}"))
            .spawn();
    }
    #[cfg(target_os = "macos")]
    {
        let _ = Command::new("open").args(["-R", trimmed]).spawn();
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let parent = Path::new(trimmed)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !parent.is_empty() {
            let _ = Command::new("xdg-open").arg(parent).spawn();
        }
    }
}

/// 打开日志目录（旧 `shell.openPath(logsDir)`）：目录不存在先建；返回是否成功。
pub fn open_logs_dir(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    open_with_os(&dir.to_string_lossy()).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classify_matches_old_vectors() {
        assert_eq!(
            classify_open_target("C:\\docs\\a.md"),
            OpenTargetKind::LocalPath
        );
        assert_eq!(
            classify_open_target("d:/docs/a.md"),
            OpenTargetKind::LocalPath
        );
        assert_eq!(
            classify_open_target("\\\\server\\share\\a.md"),
            OpenTargetKind::LocalPath
        );
        assert_eq!(
            classify_open_target("file:///C:/docs/a.png"),
            OpenTargetKind::FileUrl
        );
        assert_eq!(
            classify_open_target("https://example.com/a"),
            OpenTargetKind::External
        );
        assert_eq!(
            classify_open_target("http://example.com"),
            OpenTargetKind::External
        );
        assert_eq!(
            classify_open_target("mailto:a@b.c"),
            OpenTargetKind::External
        );
        assert_eq!(
            classify_open_target("javascript:alert(1)"),
            OpenTargetKind::Reject
        );
        assert_eq!(
            classify_open_target("data:text/html,x"),
            OpenTargetKind::Reject
        );
        assert_eq!(classify_open_target("img/a.png"), OpenTargetKind::LocalPath);
        assert_eq!(classify_open_target("C:relative"), OpenTargetKind::Reject);
    }

    #[test]
    fn external_whitelist_only_allows_http_https_mailto() {
        assert!(validate_external_url("https://example.com/a").is_ok());
        assert!(validate_external_url("  http://example.com ").is_ok());
        assert!(validate_external_url("mailto:a@b.c").is_ok());
        for bad in [
            "file:///C:/a",
            "javascript:alert(1)",
            "ftp://x",
            "C:\\a.md",
            "",
            "not a url",
        ] {
            let error = validate_external_url(bad).unwrap_err();
            assert!(error.starts_with("不允许打开这个链接："), "{bad}: {error}");
        }
    }

    #[test]
    fn file_url_to_path_handles_drive_and_posix() {
        assert_eq!(
            file_url_to_path("file:///C:/docs/a.png").as_deref(),
            Some("C:/docs/a.png")
        );
        assert_eq!(
            file_url_to_path("file:///Users/x/%E6%96%87%E6%A1%A3/a.png").as_deref(),
            Some("/Users/x/文档/a.png")
        );
        assert_eq!(
            file_url_to_path("file://localhost/C:/a.md").as_deref(),
            Some("C:/a.md")
        );
        assert_eq!(file_url_to_path("file:///C:/docs/%ZZ.png"), None);
        assert_eq!(file_url_to_path("https://x/a"), None);
    }

    #[test]
    fn open_path_or_external_errors_before_os() {
        assert_eq!(
            open_path_or_external("   ").unwrap_err(),
            "地址为空，打不开"
        );
        assert!(
            open_path_or_external("javascript:alert(1)")
                .unwrap_err()
                .starts_with("不允许打开这个地址：")
        );
        // 不存在的本地路径 → 报错（不触发 OS 打开）
        let missing = "/definitely/not/here/feiye-missing.md";
        assert_eq!(
            open_path_or_external(missing).unwrap_err(),
            format!("路径不存在：{missing}")
        );
        assert_eq!(open_path("").unwrap_err(), "路径为空，打不开");
    }
}
