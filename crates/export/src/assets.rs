//! 资源内联（旧仓 `packages/export/src/assets.ts` 的 Rust 对应）：CSS 里的 `url()` 内联（KaTeX 字体、
//! 代码主题里的图片等）与字体兜底裁剪。
//!
//! 导出物 CSP 是 `font-src data:`，所以字体必须先变成 data URI；本 crate 不读文件系统/网络，
//! 由调用方注入 [`AssetLoader`]（字体等 `url()` 资源经它取回内联）。

use crate::types::{AssetLoader, ExportWarning, ExportWarningCode};

/// 扫描 CSS 里的 `url(...)`：`url( ['"]? <src> \1 )`（不含引号内的 `'`/`"`/`)`）。
fn scan_css_urls(css: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let bytes = css.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        // 找 "url("（区分大小写，与旧仓正则一致）。
        if bytes[i..].starts_with(b"url(") {
            let mut j = i + 4;
            while j < bytes.len()
                && (bytes[j] == b' '
                    || bytes[j] == b'\t'
                    || bytes[j] == b'\n'
                    || bytes[j] == b'\r'
                    || bytes[j] == b'\x0c')
            {
                j += 1;
            }
            let quote = if j < bytes.len() && (bytes[j] == b'\'' || bytes[j] == b'"') {
                let q = bytes[j];
                j += 1;
                Some(q)
            } else {
                None
            };
            let src_start = j;
            let mut end = None;
            let mut k = j;
            while k < bytes.len() {
                let b = bytes[k];
                if b == b'\'' || b == b'"' || b == b')' || b == b'\n' || b == b'\r' {
                    break;
                }
                k += 1;
            }
            if k > src_start {
                // 跳过 src 之后的空白，看是否匹配闭合引号与 `)`。
                let mut m = k;
                while m < bytes.len()
                    && (bytes[m] == b' '
                        || bytes[m] == b'\t'
                        || bytes[m] == b'\n'
                        || bytes[m] == b'\r'
                        || bytes[m] == b'\x0c')
                {
                    m += 1;
                }
                if let Some(q) = quote {
                    if m < bytes.len() && bytes[m] == q {
                        m += 1;
                        while m < bytes.len()
                            && (bytes[m] == b' '
                                || bytes[m] == b'\t'
                                || bytes[m] == b'\n'
                                || bytes[m] == b'\r'
                                || bytes[m] == b'\x0c')
                        {
                            m += 1;
                        }
                    }
                }
                if m < bytes.len() && bytes[m] == b')' {
                    end = Some((m + 1, src_start, k));
                }
            }
            if let Some((whole_end, s, e)) = end {
                out.push((i, whole_end, css[s..e].to_string()));
                i = whole_end;
                continue;
            }
        }
        i += 1;
    }
    out
}

fn is_inline(src: &str) -> bool {
    src.starts_with("data:") || src.starts_with('#')
}

/// 远程 `url()`：`http://`、`https://`、协议相对的 `//`（旧仓 `isRemote`，导出给测试与调用方复用）。
pub fn is_remote_css_url(src: &str) -> bool {
    let lower = src.to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("//")
}

/// 收集 CSS 里需要内联的相对 `url()`（去重、保持首见顺序；跳过 data:/#/远程）。
pub fn collect_css_urls(css: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for (_, _, raw) in scan_css_urls(css) {
        let src = raw.trim();
        if src.is_empty() || is_inline(src) || is_remote_css_url(src) {
            continue;
        }
        if !out.iter().any(|existing| existing == src) {
            out.push(src.to_string());
        }
    }
    out
}

/// 兜底字体格式：KaTeX 每个字重写 `woff2 + woff + ttf` 三条。
fn is_legacy_font_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    // 去掉 `?query`/`#fragment` 后看扩展名。
    let cut = lower
        .find(['?', '#'])
        .map(|i| &lower[..i])
        .unwrap_or(&lower);
    cut.ends_with(".woff") || cut.ends_with(".ttf") || cut.ends_with(".otf")
}

/// 找 `src:` 声明：`(\bsrc\s*:\s*)([^;{}]+)`，返回 (整个匹配区间, 头部结束位置, 正文结束位置)。
fn scan_font_src_decls(css: &str) -> Vec<(usize, usize, usize, usize)> {
    let mut out = Vec::new();
    let bytes = css.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i..].starts_with(b"src") {
            // \b：前一个字符不是 [A-Za-z0-9_]
            let boundary = i == 0 || !is_word(bytes[i - 1]);
            if boundary {
                let mut j = i + 3;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b':' {
                    j += 1;
                    while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                        j += 1;
                    }
                    let body_start = j;
                    let mut k = j;
                    while k < bytes.len()
                        && bytes[k] != b';'
                        && bytes[k] != b'{'
                        && bytes[k] != b'}'
                    {
                        k += 1;
                    }
                    if k > body_start {
                        out.push((i, body_start, body_start, k));
                        i = k;
                        continue;
                    }
                }
            }
        }
        i += 1;
    }
    out
}

fn is_word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

/// 只留 `woff2` 字体源，去掉 `woff` / `ttf` / `otf` 兜底（旧仓 `pruneLegacyFontFormats`）。
///
/// 只改 `src:` 声明；同一 `src` 里必须还有非兜底候选时才删，删完为空就整条保留——
/// 宁可多内联，也不让 `@font-face` 变成空 `src`。
pub fn prune_legacy_font_formats(css: &str) -> String {
    let decls = scan_font_src_decls(css);
    if decls.is_empty() {
        return css.to_string();
    }
    let mut out = String::with_capacity(css.len());
    let mut cursor = 0usize;
    for (whole_start, head_end, body_start, body_end) in decls {
        if whole_start < cursor {
            continue;
        }
        out.push_str(&css[cursor..whole_start]);
        let head = &css[whole_start..head_end];
        let body = &css[body_start..body_end];
        let entries: Vec<&str> = body
            .split(',')
            .map(str::trim)
            .filter(|entry| !entry.is_empty())
            .collect();
        let kept: Vec<&str> = entries
            .iter()
            .copied()
            .filter(|entry| match scan_css_urls(entry).first() {
                Some((_, _, url)) => !is_legacy_font_url(url.trim()),
                None => true,
            })
            .collect();
        if kept.len() == entries.len() || kept.is_empty() {
            out.push_str(&css[whole_start..body_end]);
        } else {
            out.push_str(head);
            out.push_str(&kept.join(", "));
        }
        cursor = body_end;
    }
    out.push_str(&css[cursor..]);
    out
}

/// 远程 `url()` 的 warning 单独走一遍：它们不加载，只提示（旧仓 `warnRemoteCssUrls`）。
pub fn warn_remote_css_urls(css: &str, warnings: &mut Vec<ExportWarning>) {
    for (_, _, raw) in scan_css_urls(css) {
        let src = raw.trim();
        if is_remote_css_url(src) {
            warnings.push(ExportWarning::with_source(
                ExportWarningCode::CssAssetNotEmbedded,
                "样式里引用了远程资源，打开文档时会回连网络",
                src,
            ));
        }
    }
}

/// 把 CSS 里的相对 `url()` 内联成 data URI（旧仓 `inlineCssUrls`）；无 loader 原样返回。
pub fn inline_css_urls(
    css: &str,
    loader: Option<&dyn AssetLoader>,
    max_bytes: Option<usize>,
    warnings: &mut Vec<ExportWarning>,
) -> String {
    let Some(loader) = loader else {
        return css.to_string();
    };
    let max_bytes = max_bytes.unwrap_or(5 * 1024 * 1024);
    let mut replacements: Vec<(String, String)> = Vec::new();
    for src in collect_css_urls(css) {
        match loader.load(&src) {
            Ok(Some(data)) if data.bytes <= max_bytes => {
                replacements.push((src, data.data_uri));
            }
            Ok(_) => {
                warnings.push(ExportWarning::with_source(
                    ExportWarningCode::CssAssetNotEmbedded,
                    "字体/图片资源未能内联，导出物里仍引用相对路径，离线打开可能缺字",
                    src,
                ));
            }
            Err(message) => {
                warnings.push(ExportWarning::with_source(
                    ExportWarningCode::CssAssetNotEmbedded,
                    format!("资源读取失败，未内联：{message}"),
                    src,
                ));
            }
        }
    }
    if replacements.is_empty() {
        return css.to_string();
    }
    let matches = scan_css_urls(css);
    let mut out = String::with_capacity(css.len());
    let mut cursor = 0usize;
    for (start, end, raw) in matches {
        out.push_str(&css[cursor..start]);
        let src = raw.trim();
        match replacements.iter().find(|(key, _)| key == src) {
            Some((_, data)) => {
                out.push_str("url(\"");
                out.push_str(data);
                out.push_str("\")");
            }
            None => out.push_str(&css[start..end]),
        }
        cursor = end;
    }
    out.push_str(&css[cursor..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::AssetData;
    use std::collections::BTreeMap;

    struct MapLoader(BTreeMap<String, AssetData>);

    impl AssetLoader for MapLoader {
        fn load(&self, src: &str) -> Result<Option<AssetData>, String> {
            Ok(self.0.get(src).cloned())
        }
    }

    #[test]
    fn collects_only_relative_non_inline_non_remote_urls() {
        let css = "a{background:url('x.png')} b{background:url( data:image/png;base64,AA )} c{background:url(#f)} d{background:url(https://a/b.png)} e{background:url(//cdn/x.woff2)} f{background:url(rel/font.woff2?v=1)}";
        assert_eq!(
            collect_css_urls(css),
            vec!["x.png".to_string(), "rel/font.woff2?v=1".to_string()]
        );
    }

    #[test]
    fn prunes_legacy_font_sources_but_keeps_woff2_and_pure_legacy() {
        let css = "@font-face{src:url(fonts/a.woff2) format('woff2'), url(fonts/a.woff) format('woff'), url(fonts/a.ttf) format('truetype')} @font-face{src:url(old.woff)} @font-face{src:url(b.woff2)}";
        let pruned = prune_legacy_font_formats(css);
        assert_eq!(
            pruned,
            "@font-face{src:url(fonts/a.woff2) format('woff2')} @font-face{src:url(old.woff)} @font-face{src:url(b.woff2)}"
        );
    }

    #[test]
    fn inlines_css_urls_with_loader_and_warns_on_failures() {
        let mut map = BTreeMap::new();
        map.insert(
            "fonts/a.woff2".to_string(),
            AssetData {
                data_uri: "data:font/woff2;base64,AAAA".to_string(),
                bytes: 3,
            },
        );
        let loader = MapLoader(map);
        let css = "a{src:url('fonts/a.woff2')} b{src:url(missing.woff2)} c{src:url(remote://x)} d{src:url(https://e/f)}";
        let mut warnings = Vec::new();
        warn_remote_css_urls(css, &mut warnings);
        let out = inline_css_urls(css, Some(&loader), None, &mut warnings);
        assert_eq!(
            out,
            "a{src:url(\"data:font/woff2;base64,AAAA\")} b{src:url(missing.woff2)} c{src:url(remote://x)} d{src:url(https://e/f)}"
        );
        let codes: Vec<ExportWarningCode> = warnings.iter().map(|w| w.code).collect();
        assert_eq!(
            codes,
            vec![
                ExportWarningCode::CssAssetNotEmbedded,
                ExportWarningCode::CssAssetNotEmbedded,
                ExportWarningCode::CssAssetNotEmbedded
            ]
        );
        assert_eq!(warnings[0].source.as_deref(), Some("https://e/f"));
        assert_eq!(
            warnings[0].message,
            "样式里引用了远程资源，打开文档时会回连网络"
        );
        assert_eq!(warnings[1].source.as_deref(), Some("missing.woff2"));
        assert_eq!(
            warnings[1].message,
            "字体/图片资源未能内联，导出物里仍引用相对路径，离线打开可能缺字"
        );
        // 无 loader：原样返回、不告警
        let mut none_warnings = Vec::new();
        assert_eq!(inline_css_urls(css, None, None, &mut none_warnings), css);
        assert!(none_warnings.is_empty());
    }
}
