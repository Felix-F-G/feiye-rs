//! 本地图片资源 URL 纯函数（R4-1b；对齐旧 `packages/host/src/asset-url.ts`，含其依赖的
//! `windows-path.ts` 子集：`dirName`/`isWindowsAbsolutePath`/`joinWindows`/`toFileKey`/`baseName`/
//! `toLongPath`）。
//!
//! 旧仓行为基线（1.12.2 / M0-16）：
//! - `md-asset://` 形态：`C:\Users\x\文档\` → `md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/`；
//!   盘符小写、反斜杠转 `/`、每个路径段单独 `encodeURIComponent`、目录形态保留尾部 `/`；
//! - UNC（`\\server\share`）与设备路径（`\\?\C:\...`）**不生成也不反解**（本协议只服务本机盘符）；
//! - 反解严格：编码段里再出现 `/`、`\`、`..` 一律拒绝（`%2e%2e`/`%2F`/`%5C` 防穿越）；
//! - `resolve_local_asset_url`：远程/`data:`/`blob:` 原样透传；`file:` 及其他协议返回 `null`；
//!   相对地址解析到文档目录的 `md-asset://` URL；越出文档目录返回 `null`；未保存文档返回 `null`。
//!
//! 纯函数、不碰 fs；`md-asset://` 协议注册/读文件归 R4-2（本批只落纯函数与白名单）。
//!
//! Windows 路径语义：目标平台只有 Windows 11，按旧 `windows-path.ts` 不做 POSIX 分支；
//! 本文件只迁当前消费面（附件策略 + asset URL + 白名单 + R4-2 协议读文件要用的 `to_long_path`），
//! `windows-path.ts` 其余导出（如 `MAX_PATH` 之外的完整长路径写侧）待后续票补齐。

/// 协议名固定（旧 `ASSET_SCHEME`；不叫 `media`/`asset`）。
pub const ASSET_SCHEME: &str = "md-asset";
const ASSET_PREFIX: &str = "md-asset://";

/// MAX_PATH：经典 Windows 路径上限（旧 `MAX_PATH`；按 UTF-16 码元计，与 JS `.length` 同口径）。
pub const MAX_PATH: usize = 260;

const LONG_PREFIX: &str = "\\\\?\\";
const LONG_UNC_PREFIX: &str = "\\\\?\\UNC\\";

/// 拆出长路径前缀（旧 `splitLongPrefix`）：返回 `(prefix, unqualified)`。
pub(crate) fn split_long_prefix(path: &str) -> (&str, &str) {
    if let Some(rest) = path.strip_prefix(LONG_UNC_PREFIX) {
        (LONG_UNC_PREFIX, rest)
    } else if let Some(rest) = path.strip_prefix(LONG_PREFIX) {
        (LONG_PREFIX, rest)
    } else {
        ("", path)
    }
}

/// 是否已带长路径前缀（旧 `isLongPath`）。
pub fn is_long_path(path: &str) -> bool {
    path.starts_with(LONG_PREFIX)
}

fn is_drive_absolute(path: &str) -> bool {
    let bytes = path.as_bytes();
    bytes.len() >= 3
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes[2] == b'\\' || bytes[2] == b'/')
}

fn is_unc_absolute(path: &str) -> bool {
    // 旧 `/^\\\\[^\\/?]+\\[^\\/?]+/`：`\\server\share`（server/share 非空且不含分隔符）
    let Some(rest) = path.strip_prefix("\\\\") else {
        return false;
    };
    let Some((server, after)) = rest.split_once('\\') else {
        return false;
    };
    if server.is_empty() || server.contains(['\\', '/', '?']) {
        return false;
    }
    let share: String = after
        .chars()
        .take_while(|c| !matches!(c, '\\' | '/' | '?'))
        .collect();
    !share.is_empty()
}

/// 盘符绝对路径（`C:\x`）、UNC（`\\server\share\x`）、已加长路径前缀，都算绝对路径（旧 `isWindowsAbsolutePath`）。
pub fn is_windows_absolute_path(path: &str) -> bool {
    is_drive_absolute(path) || is_unc_absolute(path) || is_long_path(path)
}

/// 需要时加长路径前缀（旧 `toLongPath`）：绝对路径 ≥ 260 UTF-16 码元才加；UNC 转 `\\?\UNC\`。
pub fn to_long_path(path: &str) -> String {
    if is_long_path(path) || !is_windows_absolute_path(path) {
        return path.to_string();
    }
    if path.encode_utf16().count() < MAX_PATH {
        return path.to_string();
    }
    if let Some(rest) = path.strip_prefix("\\\\") {
        format!("{LONG_UNC_PREFIX}{rest}")
    } else {
        format!("{LONG_PREFIX}{path}")
    }
}

/// 文件名（最后一段）；盘根返回自身，避免 `C:\` 变成空字符串（旧 `baseName`）。
pub fn base_name(path: &str) -> String {
    let (_, unqualified) = split_long_prefix(path);
    let last = unqualified
        .rsplit(['\\', '/'])
        .find(|segment| !segment.is_empty());
    last.unwrap_or(unqualified).to_string()
}

/// 所在目录；保持原路径的分隔符风格与长路径前缀（旧 `dirName`）。
pub fn dir_name(path: &str) -> String {
    let (prefix, unqualified) = split_long_prefix(path);
    let index = match (unqualified.rfind('\\'), unqualified.rfind('/')) {
        (Some(back), Some(forward)) => Some(back.max(forward)),
        (Some(back), None) => Some(back),
        (None, Some(forward)) => Some(forward),
        (None, None) => None,
    };
    let Some(index) = index else {
        return path.to_string();
    };
    let head = &unqualified[..index];
    // `C:\b.md` → 回到盘根 `C:\`
    let head_bytes = head.as_bytes();
    if head_bytes.len() == 2 && head_bytes[0].is_ascii_alphabetic() && head_bytes[1] == b':' {
        return format!("{prefix}{head}\\");
    }
    // `\b.md` → `\`
    if head.is_empty() {
        let first = unqualified
            .chars()
            .next()
            .map(String::from)
            .unwrap_or_default();
        return format!("{prefix}{first}");
    }
    format!("{prefix}{head}")
}

/// 同一文件的比较键（旧 `toFileKey`）：小写、反斜杠、无长路径前缀、无尾部/重复分隔符；
/// 盘根 `C:\` 与 UNC 根 `\\server\share` 的必要结构保留。**不是路径，不要拿它访问文件系统**。
pub fn to_file_key(path: &str) -> String {
    let (prefix, unqualified) = split_long_prefix(path);
    let restored = if prefix == LONG_UNC_PREFIX {
        format!("\\\\{unqualified}")
    } else {
        unqualified.to_string()
    };
    let collapsed = restored.replace('/', "\\");
    let (head, rest) = if let Some(rest) = collapsed.strip_prefix("\\\\") {
        ("\\\\", rest)
    } else {
        ("", collapsed.as_str())
    };
    // 折叠重复分隔符（`replace(/\\{2,}/g, '\\')`）
    let mut rest_collapsed = String::with_capacity(rest.len());
    let mut previous_backslash = false;
    for ch in rest.chars() {
        if ch == '\\' {
            if !previous_backslash {
                rest_collapsed.push('\\');
            }
            previous_backslash = true;
        } else {
            rest_collapsed.push(ch);
            previous_backslash = false;
        }
    }
    let joined = format!("{head}{rest_collapsed}");
    // 盘根 `C:\` 去掉尾分隔符就变成相对语义的 `C:`，必须保留
    let is_drive_root = {
        let bytes = joined.as_bytes();
        bytes.len() == 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\'
    };
    let trimmed = if joined.len() > 1 && !is_drive_root {
        joined.trim_end_matches('\\')
    } else {
        joined.as_str()
    };
    trimmed.to_lowercase()
}

/// 拼接目录与文件名（Windows 风格反斜杠；旧 `joinWindows`）。
pub fn join_windows(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        return name.to_string();
    }
    if dir.ends_with('\\') || dir.ends_with('/') {
        format!("{dir}{name}")
    } else {
        format!("{dir}\\{name}")
    }
}

/// JS `encodeURIComponent` 语义：`A-Z a-z 0-9 - _ . ! ~ * ' ( )` 原样，其余按 UTF-8 百分号编码（大写）。
fn encode_uri_component(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        let keep = ch.is_ascii_alphanumeric()
            || matches!(ch, '-' | '_' | '.' | '!' | '~' | '*' | '\'' | '(' | ')');
        if keep {
            out.push(ch);
        } else {
            let mut buffer = [0u8; 4];
            for byte in ch.encode_utf8(&mut buffer).as_bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// WHATWG URL 路径段的百分号编码（`new URL(relative, base)` 的路径口径）：
/// 保留 `%`、`[`、`]`、`(`、`)` 等路径允许字符；控制字符、空格、`" # < > ? ` { }` 与非 ASCII 编码。
fn encode_url_path_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for ch in segment.chars() {
        let code = ch as u32;
        let keep = code > 0x20
            && code != 0x7f
            && ch.is_ascii()
            && !matches!(ch, '"' | '#' | '<' | '>' | '?' | '`' | '{' | '}');
        if keep {
            out.push(ch);
        } else {
            let mut buffer = [0u8; 4];
            for byte in ch.encode_utf8(&mut buffer).as_bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// 解码百分号序列为 UTF-8 字符串（JS `decodeURIComponent` 语义）；非法 `%` 序列/非法 UTF-8 → `None`。
pub(crate) fn decode_uri_component(encoded: &str) -> Option<String> {
    let bytes = encoded.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0usize;
    while index < bytes.len() {
        if bytes[index] == b'%' {
            let high = *bytes.get(index + 1)?;
            let low = *bytes.get(index + 2)?;
            let hex = |byte: u8| -> Option<u8> {
                match byte {
                    b'0'..=b'9' => Some(byte - b'0'),
                    b'a'..=b'f' => Some(byte - b'a' + 10),
                    b'A'..=b'F' => Some(byte - b'A' + 10),
                    _ => None,
                }
            };
            out.push(hex(high)? * 16 + hex(low)?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// 目录绝对路径 → `md-asset://` 基准 URL；不是「盘符 + 绝对路径」时返回 `None`（旧 `assetBaseUrl`）。
///
/// 传 `None`（未保存文档）也返回 `None`：调用方据此降级成 `unresolved` 占位，不允许回退成原文 `src`。
pub fn asset_base_url(directory: Option<&str>) -> Option<String> {
    let raw = directory?.trim();
    if raw.is_empty() {
        return None;
    }
    // UNC 与设备路径不在本协议范围内：`\\server\share`、`\\?\C:\...`
    if raw.starts_with("\\\\") || raw.starts_with("//") {
        return None;
    }
    if !is_drive_absolute(raw) {
        return None;
    }
    let forward = raw.replace('\\', "/");
    let drive = forward.chars().next()?.to_ascii_lowercase();
    let mut rest = forward[2..].to_string();
    // `.replace(/\/{2,}/g, '/')` → `.replace(/^\/+/, '')` → `.replace(/\/+$/, '')`
    while rest.contains("//") {
        rest = rest.replace("//", "/");
    }
    let rest = rest.trim_start_matches('/').trim_end_matches('/');
    let segments: Vec<&str> = if rest.is_empty() {
        Vec::new()
    } else {
        rest.split('/').collect()
    };
    let encoded = segments
        .iter()
        .map(|segment| encode_uri_component(segment))
        .collect::<Vec<_>>()
        .join("/");
    if encoded.is_empty() {
        Some(format!("{ASSET_PREFIX}/{drive}:/"))
    } else {
        Some(format!("{ASSET_PREFIX}/{drive}:/{encoded}/"))
    }
}

/// `md-asset://` URL → Windows 绝对路径（反斜杠、盘符大写）；非法形态返回 `None`（旧 `assetUrlToPath`）。
///
/// 反解是白名单校验的入口，所以严格：编码后的段里再出现 `/`、`\` 或 `..` 说明有人在用编码做穿越
/// （`%2e%2e`），一律拒绝。
pub fn asset_url_to_path(url: Option<&str>) -> Option<String> {
    let raw = url?.trim();
    if !raw.to_ascii_lowercase().starts_with(ASSET_PREFIX) {
        return None;
    }
    let mut rest = &raw[ASSET_PREFIX.len()..];
    if let Some(cut) = rest.find(['?', '#']) {
        rest = &rest[..cut];
    }
    // 期望形态：`/c:/Users/x/`（host 为空、盘符前有一个分隔符）
    let rest = rest.strip_prefix('/')?;
    let bytes = rest.as_bytes();
    if bytes.len() < 2 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' {
        return None;
    }
    let drive = (bytes[0] as char).to_ascii_uppercase();
    let tail = &rest[2..];
    if !tail.is_empty() && !tail.starts_with('/') {
        return None;
    }
    let trailing_slash = tail.ends_with('/');
    let parts: Vec<&str> = tail.split('/').skip(1).collect();
    let encoded_segments: &[&str] = if trailing_slash {
        &parts[..parts.len().saturating_sub(1)]
    } else {
        &parts[..]
    };
    let mut segments: Vec<String> = Vec::with_capacity(encoded_segments.len());
    for encoded in encoded_segments {
        let decoded = decode_uri_component(encoded)?;
        if decoded.is_empty() || decoded == "." || decoded == ".." {
            return None;
        }
        // 段里出现分隔符 = 用编码伪造层级；`%2F` / `%5C` 都算
        if decoded.contains(['\\', '/']) {
            return None;
        }
        segments.push(decoded);
    }
    let head = format!("{drive}:\\");
    if segments.is_empty() {
        return Some(head);
    }
    let mut out = head;
    out.push_str(&segments.join("\\"));
    if trailing_slash {
        out.push('\\');
    }
    Some(out)
}

fn has_scheme(value: &str) -> bool {
    // `/^[a-z][a-z\d+.-]*:/i`
    let bytes = value.as_bytes();
    let Some(first) = bytes.first() else {
        return false;
    };
    if !first.is_ascii_alphabetic() {
        return false;
    }
    for (index, byte) in bytes.iter().enumerate().skip(1) {
        if *byte == b':' {
            return index > 0;
        }
        if !(byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'.' | b'-')) {
            return false;
        }
    }
    false
}

/// 渲染层用：把 Markdown 里的图片地址解析成可加载 URL（旧 `resolveLocalAssetUrl`）。
///
/// - 远程（`http`/`https`）、`data:`、`blob:` 原样透传；
/// - `file:` 及其他协议返回 `None`（Electron 侧不放开 `file://`，ADR-0006）；
/// - 未保存文档（`doc_path === None`）返回 `None`；
/// - 相对地址必须落在文档目录内，解析出目录外（`../..`）返回 `None`。
///
/// 返回 `None` 时调用方只能降级，**不许**回退成原文 `src`。
pub fn resolve_local_asset_url(src: &str, doc_path: Option<&str>) -> Option<String> {
    let trimmed = src.trim();
    if trimmed.is_empty() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("http:")
        || lower.starts_with("https:")
        || lower.starts_with("data:")
        || lower.starts_with("blob:")
    {
        return Some(trimmed.to_string());
    }
    if trimmed.starts_with("//") || has_scheme(trimmed) {
        return None;
    }
    let doc = doc_path?;
    let base = asset_base_url(Some(dir_name(doc).as_str()))?;
    let base_path = &base[ASSET_PREFIX.len()..];

    // `trimmed.replace(/\\/g, '/')` 后按 `new URL(relative, base)` 解析：
    // 拆 query/fragment 后缀；路径段逐段按 URL 路径口径编码；`.`/`..` 归一；越出根即被 base 前缀检查拒绝。
    let normalized = trimmed.replace('\\', "/");
    let suffix_start = normalized.find(['?', '#']);
    let (path_part, suffix) = match suffix_start {
        Some(index) => (&normalized[..index], &normalized[index..]),
        None => (normalized.as_str(), ""),
    };
    let encoded_path = path_part
        .split('/')
        .map(encode_url_path_segment)
        .collect::<Vec<_>>()
        .join("/");
    let mut segments: Vec<&str> = if encoded_path.starts_with('/') {
        Vec::new()
    } else {
        let mut base_segments: Vec<&str> = base_path.split('/').collect();
        if base_segments.last() == Some(&"") {
            base_segments.pop();
        }
        base_segments
    };
    for segment in encoded_path.split('/') {
        if segment == "." {
            continue;
        }
        if segment == ".." {
            // 根（`/`）之上不再弹：`..` 停在根
            if segments.len() > 1 {
                segments.pop();
            }
            continue;
        }
        segments.push(segment);
    }
    let resolved_path = segments.join("/");
    let href = format!("md-asset://{resolved_path}{suffix}");
    if href.starts_with(&base) {
        Some(href)
    } else {
        None
    }
}

/// 文档目录的比较键（白名单查表用）；拿不到目录返回 `None`（旧 `assetRootKey`）。
pub fn asset_root_key(doc_path: Option<&str>) -> Option<String> {
    let doc_path = doc_path?;
    let directory = dir_name(doc_path);
    if !is_drive_absolute(&directory) {
        return None;
    }
    Some(to_file_key(&directory))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asset_base_url_encodes_segments_and_keeps_trailing_slash() {
        assert_eq!(
            asset_base_url(Some("C:\\Users\\x")).as_deref(),
            Some("md-asset:///c:/Users/x/")
        );
        assert_eq!(
            asset_base_url(Some("C:\\Users\\x\\")).as_deref(),
            Some("md-asset:///c:/Users/x/")
        );
        assert_eq!(
            asset_base_url(Some("d:/work/docs/")).as_deref(),
            Some("md-asset:///d:/work/docs/")
        );
        // 盘根不吞分隔符
        assert_eq!(
            asset_base_url(Some("C:\\")).as_deref(),
            Some("md-asset:///c:/")
        );
        assert_eq!(
            asset_url_to_path(asset_base_url(Some("C:\\")).as_deref()).as_deref(),
            Some("C:\\")
        );
        // 空格、中文逐段编码，不是整串编码
        let url = asset_base_url(Some("C:\\Users\\x\\我的 文档")).unwrap();
        assert_eq!(
            url,
            "md-asset:///c:/Users/x/%E6%88%91%E7%9A%84%20%E6%96%87%E6%A1%A3/"
        );
        assert!(!url.contains("%2F"));
        // `#`、`?` 也编码
        let url = asset_base_url(Some("C:\\a#1\\b?2")).unwrap();
        assert_eq!(url, "md-asset:///c:/a%231/b%3F2/");
        assert_eq!(
            asset_url_to_path(Some(&url)).as_deref(),
            Some("C:\\a#1\\b?2\\")
        );
        // UNC、设备路径、相对路径一律 None
        for raw in [
            Some("\\\\server\\share\\docs"),
            Some("//server/share/docs"),
            Some("\\\\?\\C:\\docs"),
            Some("docs\\imgs"),
            Some(""),
            None,
        ] {
            assert_eq!(asset_base_url(raw), None, "raw={raw:?}");
        }
        // 尾斜杠缺失与多余斜杠折叠成同一形态
        assert_eq!(
            asset_base_url(Some("C:\\a\\\\b")),
            asset_base_url(Some("C:\\a\\b\\"))
        );
    }

    #[test]
    fn asset_url_to_path_roundtrips_and_rejects_traversal() {
        let directory = "C:\\Users\\x\\我的 文档\\";
        let url = asset_base_url(Some(directory)).unwrap();
        assert_eq!(asset_url_to_path(Some(&url)).as_deref(), Some(directory));
        assert_eq!(
            asset_url_to_path(Some("md-asset:///c:/docs/img/a%20b.png")).as_deref(),
            Some("C:\\docs\\img\\a b.png")
        );
        // query / fragment 不影响路径
        assert_eq!(
            asset_url_to_path(Some("md-asset:///c:/docs/a.png?v=1#x")).as_deref(),
            Some("C:\\docs\\a.png")
        );
        // 编码后的分隔符与 `..` 一律拒绝
        for bad in [
            "md-asset:///c:/docs/%2F%2E%2E%2Fsecret.png",
            "md-asset:///c:/docs/%2e%2e/secret.png",
            "md-asset:///c:/docs/%5c..%5csecret.png",
            "md-asset:///c:/docs/a//b.png",
        ] {
            assert_eq!(asset_url_to_path(Some(bad)), None, "bad={bad}");
        }
        // 别的协议、空串、缺盘符
        for bad in [
            "file:///C:/docs/a.png",
            "md-asset://server/share/a.png",
            "md-asset:///docs/a.png",
            "",
            "md-asset:///c:/docs/%ZZ.png",
        ] {
            assert_eq!(asset_url_to_path(Some(bad)), None, "bad={bad}");
        }
        assert_eq!(asset_url_to_path(None), None);
    }

    #[test]
    fn resolve_local_asset_url_passthrough_and_relative() {
        let doc = Some("C:\\Users\\x\\文档\\a.md");
        assert_eq!(
            resolve_local_asset_url("https://example.com/a.png", doc).as_deref(),
            Some("https://example.com/a.png")
        );
        assert_eq!(
            resolve_local_asset_url("data:image/png;base64,AAA", doc).as_deref(),
            Some("data:image/png;base64,AAA")
        );
        assert_eq!(
            resolve_local_asset_url("blob:http://x/y", None).as_deref(),
            Some("blob:http://x/y")
        );
        // 相对地址解析到文档目录的 md-asset URL
        assert_eq!(
            resolve_local_asset_url("img/a.png", doc).as_deref(),
            Some("md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/img/a.png")
        );
        // Markdown 里手写反斜杠也接受
        assert_eq!(
            resolve_local_asset_url("img\\a.png", doc).as_deref(),
            Some("md-asset:///c:/Users/x/%E6%96%87%E6%A1%A3/img/a.png")
        );
        // 未保存文档返回 None，而不是回退原文
        assert_eq!(resolve_local_asset_url("img/a.png", None), None);
        // 越界返回 None
        assert_eq!(resolve_local_asset_url("../../secret.png", doc), None);
        assert_eq!(resolve_local_asset_url("/c:/Windows/a.png", doc), None);
        // file: 与其他协议返回 None
        assert_eq!(resolve_local_asset_url("file:///C:/docs/a.png", doc), None);
        assert_eq!(resolve_local_asset_url("javascript:alert(1)", doc), None);
        // 空地址
        assert_eq!(resolve_local_asset_url("   ", doc), None);
        // 写侧产出的相对路径读侧必须接受（与 attachment 互逆；`../` 归一后仍在目录内）
        assert_eq!(
            resolve_local_asset_url("assets/../x.png", Some("D:\\docs\\a.md")).as_deref(),
            Some("md-asset:///d:/docs/x.png")
        );
        assert_eq!(
            resolve_local_asset_url("../x.png", Some("D:\\docs\\a.md")),
            None
        );
        assert_eq!(
            resolve_local_asset_url(
                "assets/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.txt",
                Some("D:\\docs\\a.md")
            )
            .as_deref(),
            Some("md-asset:///d:/docs/assets/%E8%AF%B4%E6%98%8E%20%E6%96%87%E6%A1%A3.txt")
        );
        // 原始中文/空格 src 由 URL 解析器编码
        assert_eq!(
            resolve_local_asset_url("我的 图.png", Some("D:\\docs\\a.md")).as_deref(),
            Some("md-asset:///d:/docs/%E6%88%91%E7%9A%84%20%E5%9B%BE.png")
        );
        // 盘根文档：`/c:/...` 落在根内即放行
        assert_eq!(
            resolve_local_asset_url("/c:/Windows/a.png", Some("C:\\a.md")).as_deref(),
            Some("md-asset:///c:/Windows/a.png")
        );
    }

    #[test]
    fn asset_root_key_normalizes_case_and_separators() {
        assert_eq!(
            asset_root_key(Some("C:\\Users\\X\\a.md")),
            asset_root_key(Some("c:/users/x/b.md"))
        );
        assert_eq!(asset_root_key(None), None);
        assert_eq!(asset_root_key(Some("\\\\server\\share\\a.md")), None);
        assert_eq!(asset_root_key(Some("")), None);
    }

    #[test]
    fn windows_path_subset_matches_old_semantics() {
        // baseName
        assert_eq!(base_name("C:\\docs\\a.md"), "a.md");
        assert_eq!(base_name("C:\\docs\\"), "docs");
        assert_eq!(base_name("\\\\?\\C:\\docs\\a.md"), "a.md");
        // dirName
        assert_eq!(dir_name("C:\\docs\\a.md"), "C:\\docs");
        assert_eq!(dir_name("C:\\b.md"), "C:\\");
        assert_eq!(dir_name("C:/docs/a.md"), "C:/docs");
        assert_eq!(dir_name("a.md"), "a.md");
        assert_eq!(dir_name("\\\\?\\C:\\docs\\a.md"), "\\\\?\\C:\\docs");
        // isWindowsAbsolutePath
        assert!(is_windows_absolute_path("C:\\x"));
        assert!(is_windows_absolute_path("c:/x"));
        assert!(is_windows_absolute_path("\\\\server\\share\\x"));
        assert!(is_windows_absolute_path("\\\\?\\C:\\x"));
        assert!(!is_windows_absolute_path("docs\\a.md"));
        assert!(!is_windows_absolute_path("C:relative"));
        assert!(!is_windows_absolute_path("\\\\server"));
        // toLongPath：<260 原样；≥260 加前缀；UNC 转 \\?\UNC\
        assert_eq!(to_long_path("C:\\docs\\a.md"), "C:\\docs\\a.md");
        let long = format!("C:\\{}", "a".repeat(300));
        assert_eq!(to_long_path(&long), format!("\\\\?\\{long}"));
        let long_unc = format!("\\\\server\\share\\{}", "a".repeat(300));
        assert_eq!(
            to_long_path(&long_unc),
            format!("\\\\?\\UNC\\server\\share\\{}", "a".repeat(300))
        );
        assert_eq!(to_long_path("relative\\path"), "relative\\path");
        // toFileKey：大小写/分隔符/长路径/尾斜杠折叠；盘根保留
        assert_eq!(to_file_key("C:\\Docs\\A.md"), "c:\\docs\\a.md");
        assert_eq!(to_file_key("c:/docs/a.md"), "c:\\docs\\a.md");
        assert_eq!(to_file_key("c:\\docs\\\\a.md"), "c:\\docs\\a.md");
        assert_eq!(to_file_key("\\\\?\\C:\\Docs\\a.md"), "c:\\docs\\a.md");
        assert_eq!(to_file_key("C:\\"), "c:\\");
        assert_eq!(
            to_file_key("\\\\?\\UNC\\server\\share\\a.md"),
            "\\\\server\\share\\a.md"
        );
        assert_eq!(
            to_file_key("\\\\Server\\Share\\A.md"),
            "\\\\server\\share\\a.md"
        );
        // joinWindows
        assert_eq!(join_windows("C:\\docs", "a.md"), "C:\\docs\\a.md");
        assert_eq!(join_windows("C:\\docs\\", "a.md"), "C:\\docs\\a.md");
        assert_eq!(join_windows("", "a.md"), "a.md");
    }
}
