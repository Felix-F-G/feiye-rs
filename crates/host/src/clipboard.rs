//! 剪贴板纯文本读写（R4-1c；旧 `main/clipboard-ipc.ts` 的「读失败/空一律 `''`」口径 + 右键菜单 `copyText`）。
//!
//! 无新依赖：Windows 用 PowerShell（读 `Get-Clipboard -Raw`；写 `Set-Clipboard`，文本经 base64 传避免引号/中文编码问题），
//! macOS 用 `pbpaste`/`pbcopy`；其它平台（非产品目标）读返回 `""`、写明确报错（不假装成功）。
//! 同步 reader seam（旧 `sendSync`）仍由渲染层/后续解决；本命令是异步 invoke。
//! `write_clipboard_html` 当前**只写 text/plain 兜底**（HTML flavor 未接，票尾登记，不声称双 flavor）。

#[cfg(any(target_os = "windows", target_os = "macos"))]
use std::io::Write;
#[cfg(any(target_os = "windows", target_os = "macos"))]
use std::process::{Command, Stdio};

/// 读剪贴板纯文本（旧 `clipboardReadTextHandler`）：有文字 → 原文（不 trim）；空/失败 → `""`。
pub fn read_clipboard_text() -> String {
    read_clipboard_text_with(platform_read_text)
}

/// 可注入 reader 的读文本（单测用）：`Err` 或非字符串都折成 `""`，绝不让异常穿过（旧 handler 口径）。
pub fn read_clipboard_text_with(read: impl FnOnce() -> Result<String, String>) -> String {
    read().unwrap_or_default()
}

fn platform_read_text() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "[Console]::Out.Write((Get-Clipboard -Raw))",
            ])
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err("Get-Clipboard 失败".to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("pbpaste")
            .output()
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err("pbpaste 失败".to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        // 非产品目标（Linux Pod）：没有系统剪贴板接线，按「读不到」返回空串（旧 handler 失败→''）。
        Ok(String::new())
    }
}

/// 写剪贴板纯文本（旧 `clipboard.writeText`）：Windows PowerShell `Set-Clipboard`（base64 传文本）；
/// macOS `pbcopy`；其它平台明确 `Err`。
pub fn write_clipboard_text(text: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let encoded = base64_encode(text.as_bytes());
        let script = format!(
            "$t=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{encoded}')); Set-Clipboard -Value $t"
        );
        let status = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .status()
            .map_err(|error| format!("写剪贴板失败：{error}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("写剪贴板失败：Set-Clipboard 返回非零".to_string())
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut child = Command::new("pbcopy")
            .stdin(Stdio::piped())
            .spawn()
            .map_err(|error| format!("写剪贴板失败：{error}"))?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(text.as_bytes())
                .map_err(|error| format!("写剪贴板失败：{error}"))?;
        }
        let status = child
            .wait()
            .map_err(|error| format!("写剪贴板失败：{error}"))?;
        if status.success() {
            Ok(())
        } else {
            Err("写剪贴板失败：pbcopy 返回非零".to_string())
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        let _ = text;
        Err("写剪贴板不可用：当前平台不支持（仅 Windows/macOS）".to_string())
    }
}

/// 写剪贴板双 flavor（旧 `clipboard.write([ClipboardItem({text/html, text/plain})])`）。
///
/// 当前**只写 text/plain 兜底**（HTML flavor 未接：Windows CF_HTML / macOS HTML pasteboard 待真机/后续，
/// 票尾登记）；不声称双 flavor 已对齐。text 为空时写空串。
pub fn write_clipboard_html(_html: &str, text: &str) -> Result<(), String> {
    write_clipboard_text(text)
}

/// base64 编码（Windows PowerShell 传文本用；标准字母表 + `=` 填充）。
pub fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = chunk.get(1).copied().unwrap_or(0) as u32;
        let b2 = chunk.get(2).copied().unwrap_or(0) as u32;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_text_folds_errors_and_empty_to_empty_string() {
        assert_eq!(read_clipboard_text_with(|| Ok("你好".to_string())), "你好");
        assert_eq!(read_clipboard_text_with(|| Ok(String::new())), "");
        assert_eq!(read_clipboard_text_with(|| Err("EACCES".to_string())), "");
    }

    #[test]
    fn base64_matches_rfc4648() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64_encode("你好".as_bytes()), "5L2g5aW9");
    }

    #[test]
    fn write_on_non_product_linux_is_explicit_error() {
        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            let error = write_clipboard_text("x").unwrap_err();
            assert!(error.contains("剪贴板"), "{error}");
            let error = write_clipboard_html("<b>x</b>", "x").unwrap_err();
            assert!(error.contains("剪贴板"), "{error}");
            // 读在非产品平台按「读不到」返回空串（不报错）
            assert_eq!(read_clipboard_text(), "");
        }
    }
}
