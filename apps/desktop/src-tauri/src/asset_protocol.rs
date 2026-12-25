//! `md-asset://` 协议处理器（R4-2；旧 `main/asset-protocol.ts` 的 Rust 对应）。
//!
//! 判定在 `fye-host::asset_roots`（白名单）/`asset_url`（URL 反解）；本文件只做「协议 URL → 白名单 → 读字节 →
//! 响应」：越界/未白名单/非法 URL/读不到文件一律 404（旧口径）；Content-Type 按扩展名（旧 `MIME_BY_EXTENSION`，
//! 缺省 `application/octet-stream`）；读文件走 `to_long_path`。
//!
//! 注册在 `lib.rs::tauri_shell::run` 的 `tauri::Builder::register_uri_scheme_protocol("md-asset", …)`（Tauri 2.11.6；
//! Windows WebView2 自定义 scheme 走 `http://md-asset.localhost/…`、macOS WKWebView 走 `md-asset:///…` 的语义差异
//! 见 README §17；本文件两种请求 URL 形态都归一成 `md-asset:///…` 再解析；真机加载留 R4-4）。

use fye_host::asset_roots::{AssetWhitelist, resolve_asset_request};
use fye_host::asset_url::to_long_path;

/// 协议响应（lib.rs 包成 `tauri::http::Response<Vec<u8>>`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetResponse {
    pub status: u16,
    pub content_type: &'static str,
    pub body: Vec<u8>,
}

/// 扩展名 → MIME（旧 `MIME_BY_EXTENSION`；大小写不敏感；缺省 `application/octet-stream`）。
pub fn mime_of(path: &str) -> &'static str {
    let extension = path
        .rsplit(['/', '\\'])
        .next()
        .and_then(|name| name.rsplit_once('.'))
        .map(|(_, ext)| ext.to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "gif" => "image/gif",
        "ico" => "image/x-icon",
        "jpeg" | "jpg" => "image/jpeg",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

/// 请求 URL 归一：Tauri 在 Windows WebView2 把自定义 scheme 映射成 `http(s)://md-asset.localhost/…`；
/// 这里把该形态归一回 `md-asset:///…`（macOS WKWebView 直接是 `md-asset:///…`，原样）。其它 URL 原样（解析层会拒）。
pub fn normalize_request_url(url: &str) -> String {
    let lower = url.to_ascii_lowercase();
    // R4-13（真机 main.log）：Tauri 自定义 scheme 实际送进 handler 的 URL 是
    // `md-asset://localhost/c:/Users/...`（不是 `http://md-asset.localhost/...`）——
    // 旧 normalize 只认 `http(s)://md-asset.localhost`，`md-asset://localhost/...` 原样
    // 落到 `asset_url_to_path`（它要 `md-asset:///c:/...`，`localhost/` 不是盘符）→ 404。
    // 三种形态统一归一到 `md-asset:///c:/...`：`http(s)://md-asset.localhost/`、
    // `md-asset://localhost/`、原生态 `md-asset:///`（原样）。
    for prefix in [
        "http://md-asset.localhost",
        "https://md-asset.localhost",
        "md-asset://localhost",
    ] {
        if let Some(rest) = lower.strip_prefix(prefix) {
            let original_rest = &url[url.len() - rest.len()..];
            if original_rest.is_empty() {
                return "md-asset:///".to_string();
            }
            if let Some(path) = original_rest.strip_prefix('/') {
                // R4-13/R4-14：整段解码（无 `%` 时原样）→ `\`→`/` → 按 `md-asset` 段编码口径
                // 重编码（盘符小写 + 段 encode_uri_component，与 `asset_base_url` 同）→ 交
                // `asset_url_to_path`（它逐段解码、拒 `..`/分隔符伪造）。
                if let Some(decoded) = asset_protocol_decode(path) {
                    let forward = decoded.replace('\\', "/");
                    let trimmed = forward.trim_start_matches('/');
                    let mut parts = trimmed.split('/');
                    let drive = parts.next().unwrap_or("").to_ascii_lowercase();
                    if drive.len() >= 2 && drive.as_bytes()[1] == b':' {
                        let encoded: Vec<String> = parts.map(encode_segment).collect();
                        return format!("md-asset:///{drive}/{}", encoded.join("/"));
                    }
                }
                return format!("md-asset:///{path}");
            }
        }
    }
    url.to_string()
}

/// 整段百分号解码（UTF-8；非法 → None）。只用于 R4-13 的 Tauri 编码路径形态。
fn asset_protocol_decode(encoded: &str) -> Option<String> {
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

/// 与 `fye_host::asset_url::asset_base_url` 同一口径的段编码（字母数字+`-_.!~*'()` 保留，其余百分号 UTF-8）。
fn encode_segment(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for ch in segment.chars() {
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

fn not_found() -> AssetResponse {
    AssetResponse {
        status: 404,
        content_type: "text/plain; charset=utf-8",
        body: Vec::new(),
    }
}

/// 可注入读盘的协议处理（单测用）：`whitelist` 判根内；`read` 给绝对路径返回字节（`None` = 读不到 → 404）。
pub fn handle_asset_request_with(
    url: &str,
    whitelist: &AssetWhitelist,
    read: &dyn Fn(&str) -> Option<Vec<u8>>,
) -> AssetResponse {
    let normalized = normalize_request_url(url);
    let Some(path) = resolve_asset_request(&normalized, whitelist) else {
        return not_found();
    };
    let Some(body) = read(&path) else {
        return not_found();
    };
    AssetResponse {
        status: 200,
        content_type: mime_of(&path),
        body,
    }
}

/// 真壳协议处理：当前白名单（`host_assets_sync` 整体替换）+ 真盘读字节（`to_long_path`）。
///
/// R4-14：404 时把「归一 URL / 反解路径 / 白名单根 / 原因」写进 main.log（`host_diag_logs_path` 同目录），
/// 真机再 404 能一眼看出是白名单没同步还是读盘失败；不改变 200/404 语义。
pub fn handle_asset_request(url: &str) -> AssetResponse {
    let whitelist = crate::commands::asset_whitelist_snapshot();
    let normalized = normalize_request_url(url);
    let resolved = resolve_asset_request(&normalized, &whitelist);
    let response = handle_asset_request_with(url, &whitelist, &|path| {
        std::fs::read(to_long_path(path)).ok()
    });
    if response.status != 200 {
        let roots = whitelist.roots().join(";");
        let reason = if resolved.is_none() {
            "not-whitelisted-or-bad-url"
        } else {
            "read-failed"
        };
        let mut entry = serde_json::Map::new();
        entry.insert(
            "level".to_string(),
            serde_json::Value::String("warn".to_string()),
        );
        entry.insert(
            "event".to_string(),
            serde_json::Value::String("md-asset-404".to_string()),
        );
        entry.insert(
            "message".to_string(),
            serde_json::Value::String(format!(
                "url={url} normalized={normalized} path={} roots={roots} reason={reason}",
                resolved.clone().unwrap_or_default()
            )),
        );
        let _ = crate::commands::diag_report_main_raw(&serde_json::Value::Object(entry));
    }
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    fn whitelist_with(doc: &str) -> AssetWhitelist {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&[doc]);
        whitelist
    }

    #[test]
    fn mime_by_extension_matches_old_map() {
        for (path, expected) in [
            ("C:\\a\\x.png", "image/png"),
            ("C:\\a\\x.JPG", "image/jpeg"),
            ("C:\\a\\x.jpeg", "image/jpeg"),
            ("C:\\a\\x.gif", "image/gif"),
            ("C:\\a\\x.webp", "image/webp"),
            ("C:\\a\\x.svg", "image/svg+xml"),
            ("C:\\a\\x.avif", "image/avif"),
            ("C:\\a\\x.bmp", "image/bmp"),
            ("C:\\a\\x.ico", "image/x-icon"),
            ("C:\\a\\x.md", "application/octet-stream"),
            ("C:\\a\\noext", "application/octet-stream"),
        ] {
            assert_eq!(mime_of(path), expected, "{path}");
        }
    }

    #[test]
    fn normalize_request_url_decodes_tauri_encoded_windows_path() {
        // Tauri convertFileSrc 形态：整条路径 encodeURIComponent（冒号/反斜杠都编码）。
        // R4-14：解码后统一按段编码口径重编码（盘符小写 + 段 encode_uri_component），
        // 与 `asset_base_url` 输出一致——WebView2 可能把 `%E6..` 解成原始 UTF-8 送进来。
        assert_eq!(
            normalize_request_url(
                "http://md-asset.localhost/C%3A%5CUsers%5Cx%5Cassets%5Ca%20b.png"
            ),
            "md-asset:///c:/Users/x/assets/a%20b.png"
        );
        assert_eq!(
            normalize_request_url(
                "http://md-asset.localhost/C%3A%5CUsers%5Cx%5C%E6%9C%AC%E5%9C%B0%E5%9B%BE.md"
            ),
            "md-asset:///c:/Users/x/%E6%9C%AC%E5%9C%B0%E5%9B%BE.md"
        );
        // 真机 WebView2 形态（beta.2-r3 Console）：盘符小写、正斜杠、中文原始 UTF-8。
        assert_eq!(
            normalize_request_url("http://md-asset.localhost/c:/Users/x/本地图/assets/demo.png"),
            "md-asset:///c:/Users/x/%E6%9C%AC%E5%9C%B0%E5%9B%BE/assets/demo.png"
        );
        // 真机 main.log 形态（r4）：Tauri 自定义 scheme 送进来的是 md-asset://localhost/...
        assert_eq!(
            normalize_request_url(
                "md-asset://localhost/c:/Users/guofengbj/Desktop/Feiye/fixtures-r4/assets/demo.png"
            ),
            "md-asset:///c:/Users/guofengbj/Desktop/Feiye/fixtures-r4/assets/demo.png"
        );
        assert_eq!(
            normalize_request_url(
                "md-asset://localhost/c:/Users/x/本地图/assets/demo.png"
            ),
            "md-asset:///c:/Users/x/%E6%9C%AC%E5%9C%B0%E5%9B%BE/assets/demo.png"
        );
        // 原生态（未整段编码）保持编码交给 asset_url_to_path 逐段解码
        assert_eq!(
            normalize_request_url("http://md-asset.localhost/c:/docs/img/a%20b.png"),
            "md-asset:///c:/docs/img/a%20b.png"
        );
    }

    #[test]
    fn normalize_request_url_maps_windows_localhost_form() {
        assert_eq!(
            normalize_request_url("md-asset:///c:/docs/img/a%20b.png"),
            "md-asset:///c:/docs/img/a%20b.png"
        );
        assert_eq!(
            normalize_request_url("http://md-asset.localhost/c:/docs/img/a%20b.png"),
            "md-asset:///c:/docs/img/a%20b.png"
        );
        assert_eq!(
            normalize_request_url("https://md-asset.localhost/c:/docs/a.png"),
            "md-asset:///c:/docs/a.png"
        );
        assert_eq!(
            normalize_request_url("https://example.com/a.png"),
            "https://example.com/a.png"
        );
    }

    #[test]
    fn whitelisted_request_returns_bytes_and_mime() {
        let whitelist = whitelist_with("C:\\docs\\a.md");
        let response =
            handle_asset_request_with("md-asset:///c:/docs/img/a%20b.png", &whitelist, &|path| {
                (path == "C:\\docs\\img\\a b.png").then_some(vec![1, 2, 3])
            });
        assert_eq!(response.status, 200);
        assert_eq!(response.content_type, "image/png");
        assert_eq!(response.body, vec![1, 2, 3]);
        // Windows WebView2 的 localhost 形态同样可服务
        let response = handle_asset_request_with(
            "http://md-asset.localhost/c:/docs/a.png",
            &whitelist,
            &|path| (path == "C:\\docs\\a.png").then_some(vec![9]),
        );
        assert_eq!((response.status, response.body), (200, vec![9]));
    }

    #[test]
    fn outside_whitelist_bad_url_and_unreadable_are_404() {
        let whitelist = whitelist_with("C:\\docs\\a.md");
        let read = |_path: &str| Some(vec![1u8]);
        for url in [
            "md-asset:///c:/Windows/a.png",
            "md-asset:///c:/docs/../Windows/a.png",
            "md-asset:///c:/docs/%2e%2e/x.png",
            "file:///c:/docs/a.png",
            "md-asset://server/share/a.png",
            "md-asset:///c:/docs/a.png?v=1", // query 剥掉后仍合法 → 200（见下）；此处置于 loop 外
        ] {
            if url.contains("?v=1") {
                continue;
            }
            let response = handle_asset_request_with(url, &whitelist, &read);
            assert_eq!(response.status, 404, "{url}");
            assert!(response.body.is_empty(), "{url}");
        }
        // 文件读不到 → 404（即使 URL 合法且在白名单内）
        let response =
            handle_asset_request_with("md-asset:///c:/docs/a.png", &whitelist, &|_path| None);
        assert_eq!(response.status, 404);
        // query/fragment 不影响路径（旧 asset-url 口径）
        let response =
            handle_asset_request_with("md-asset:///c:/docs/a.png?v=1#x", &whitelist, &read);
        assert_eq!(response.status, 200);
        // 空白名单：一切 404
        let empty = AssetWhitelist::new();
        assert_eq!(
            handle_asset_request_with("md-asset:///c:/docs/a.png", &empty, &read).status,
            404
        );
    }

    #[test]
    fn real_handler_is_404_without_whitelist() {
        // 本 Pod Linux 上白名单为空（POSIX 路径不产生盘符根）：任何请求 404，不 panic、不读盘
        assert_eq!(
            handle_asset_request("md-asset:///c:/docs/a.png").status,
            404
        );
        assert_eq!(handle_asset_request("not a url").status, 404);
    }
}
