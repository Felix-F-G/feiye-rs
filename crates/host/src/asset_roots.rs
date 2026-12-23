//! `md-asset://` 的目录白名单（R4-1b；对齐旧 `packages/host/src/asset-roots.ts`）。
//!
//! 协议处理器**只服务当前打开文档所在的目录及其子目录**：不放开整盘，也不靠「路径里没有 `..`」
//! 这种字符串判断。白名单随文档生命周期同步（打开 / 另存为 / 关标签）：渲染层每次把「当前所有
//! 文档路径」整体推过来（`host_assets_sync`），这里整体重建。
//!
//! 纯函数、不碰 fs；真正常驻的是 app 层的 `Mutex<AssetWhitelist>`（`commands.rs`），
//! `md-asset://` 协议注册/读文件归 R4-2。

use crate::asset_url::{asset_root_key, asset_url_to_path, to_file_key};

/// 资产目录白名单（旧 `AssetWhitelist`）：目录比较键 → 目录原样（诊断/测试用）。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AssetWhitelist {
    /// `(key, display)`：`key` = `to_file_key(dir)`，`display` = 原样目录（去掉尾部反斜杠，盘根保留 `c:\`）。
    entries: Vec<(String, String)>,
}

impl AssetWhitelist {
    /// 空白名单（`const`：可作 `static Mutex` 初值；空数组 = 一切 404）。
    pub const fn new() -> Self {
        Self {
            entries: Vec::new(),
        }
    }

    /// 用「当前打开的全部文档路径」整体重建白名单（旧 `sync`）。
    ///
    /// 空列表 = 没有任何可服务的目录（例如只剩未保存标签），一切请求 404。未保存标签传 `""`/`None`
    /// 等价；UNC 文档不产生根。用整体替换而不是增删两个方法：少一个「忘了删」的泄漏点。
    pub fn sync(&mut self, doc_paths: &[&str]) {
        self.entries.clear();
        for doc_path in doc_paths {
            let Some(key) = asset_root_key(Some(doc_path)) else {
                continue;
            };
            if self.entries.iter().any(|(existing, _)| existing == &key) {
                continue;
            }
            // 展示用目录：比较键已经规范化过大小写与分隔符，这里只去掉尾部反斜杠
            // （盘根 `c:\` 必须保留，否则变成相对语义的 `c:`）
            let directory = key.trim_end_matches('\\');
            let display = {
                let bytes = directory.as_bytes();
                let drive_root =
                    bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
                if drive_root {
                    format!("{directory}\\")
                } else {
                    directory.to_string()
                }
            };
            self.entries.push((key, display));
        }
    }

    /// 当前允许的目录（原始大小写，诊断/测试用；旧 `roots`）。
    pub fn roots(&self) -> Vec<String> {
        self.entries
            .iter()
            .map(|(_, display)| display.clone())
            .collect()
    }

    /// 绝对路径是否落在某个允许目录内（大小写不敏感、分隔符不敏感；旧 `allows`）。
    pub fn allows(&self, absolute_path: &str) -> bool {
        let key = to_file_key(absolute_path);
        for (root, _) in &self.entries {
            if key == *root {
                return true;
            }
            let prefix = if root.ends_with('\\') {
                root.clone()
            } else {
                format!("{root}\\")
            };
            if key.starts_with(&prefix) {
                return true;
            }
        }
        false
    }
}

/// 协议请求 → 允许读取的绝对路径（旧 `resolveAssetRequest`）；越界、非法 URL 一律 `None`（404）。
///
/// 返回 `None` 时协议侧回 404（未保存文档、相对路径越界都是正常路径，不报错）。
pub fn resolve_asset_request(url: &str, whitelist: &AssetWhitelist) -> Option<String> {
    let path = asset_url_to_path(Some(url))?;
    if !whitelist.allows(&path) {
        return None;
    }
    Some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn whitelist_builds_roots_from_document_directories_and_dedupes() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\docs\\a.md", "C:\\docs\\b.md", "D:\\work\\c.md"]);
        assert_eq!(whitelist.roots(), vec!["c:\\docs", "d:\\work"]);
        assert!(whitelist.allows("C:\\docs\\img\\a.png"));
        assert!(whitelist.allows("D:\\work\\pic.png"));
    }

    #[test]
    fn subdirectories_allowed_but_sibling_prefix_not() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\docs\\a.md"]);
        assert!(whitelist.allows("C:\\docs\\deep\\er\\a.png"));
        assert!(!whitelist.allows("C:\\docs2\\a.png"));
    }

    #[test]
    fn case_and_separator_insensitive() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\Docs\\a.md"]);
        assert!(whitelist.allows("c:/docs/IMG/a.PNG"));
        assert!(whitelist.allows("c:\\DOCS\\a.png"));
    }

    #[test]
    fn resync_replaces_whitelist_wholesale() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\docs\\a.md", "D:\\work\\c.md"]);
        whitelist.sync(&["C:\\docs\\a.md"]);
        assert!(!whitelist.allows("D:\\work\\pic.png"));
        assert!(whitelist.allows("C:\\docs\\a.png"));
    }

    #[test]
    fn unsaved_and_unc_documents_produce_no_roots() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["", "\\\\server\\share\\a.md"]);
        assert!(whitelist.roots().is_empty());
        assert!(!whitelist.allows("C:\\docs\\a.png"));
    }

    #[test]
    fn drive_root_document_only_opens_that_drive() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\a.md"]);
        assert_eq!(whitelist.roots(), vec!["c:\\"]);
        assert!(whitelist.allows("C:\\Windows\\a.png"));
        assert!(!whitelist.allows("D:\\a.png"));
    }

    #[test]
    fn empty_sync_denies_everything() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&[]);
        assert!(!whitelist.allows("C:\\docs\\a.png"));
        assert!(resolve_asset_request("md-asset:///c:/docs/a.png", &whitelist).is_none());
    }

    #[test]
    fn resolve_asset_request_returns_absolute_path_within_whitelist() {
        let mut whitelist = AssetWhitelist::new();
        whitelist.sync(&["C:\\docs\\a.md"]);
        assert_eq!(
            resolve_asset_request("md-asset:///c:/docs/img/a%20b.png", &whitelist).as_deref(),
            Some("C:\\docs\\img\\a b.png")
        );
        // 越界、非法 URL、整盘都返回 None
        for bad in [
            "md-asset:///c:/Windows/a.png",
            "md-asset:///c:/docs/../Windows/a.png",
            "file:///c:/docs/a.png",
            "md-asset:///c:/docs/%2e%2e/x.png",
        ] {
            assert_eq!(resolve_asset_request(bad, &whitelist), None, "bad={bad}");
        }
    }
}
