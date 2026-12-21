//! GitHub 风格 slugger（旧仓 `github-slugger@2.0.0` 的 M0 近似）。
//!
//! 大纲/锚点与导出 HTML 共用同一份 id 生成逻辑（旧仓纪律：`headingIds()` 是唯一来源）。
//! M0 规则：小写、空格 → `-`、仅保留字母/数字/`-`/`_`，其余标点/emoji 去掉；
//! 重复标题追加 `-1`、`-2`…。与 github-slugger 的 Unicode 分类差异归 R2-2 oracle 差分。

use std::collections::HashMap;

/// 单个 slug 文本（不含去重序号）。
pub(crate) fn slug(value: &str) -> String {
    let lower = value.to_lowercase();
    let mut out = String::with_capacity(lower.len());
    for ch in lower.trim().chars() {
        if ch == ' ' {
            out.push('-');
        } else if ch.is_alphanumeric() || ch == '-' || ch == '_' {
            out.push(ch);
        }
    }
    out
}

/// 文档内唯一 slugger（旧仓 `new GithubSlugger()` 的对应物）。
#[derive(Debug, Default)]
pub(crate) struct Slugger {
    occurrences: HashMap<String, u32>,
}

impl Slugger {
    /// 新建空 slugger。
    pub(crate) fn new() -> Self {
        Self::default()
    }

    /// 生成文档内唯一的 slug：重复时按 `base-1`、`base-2`… 递增，跳过已占用结果。
    pub(crate) fn slug(&mut self, value: &str) -> String {
        let mut result = slug(value);
        let original = result.clone();
        while self.occurrences.contains_key(&result) {
            let count = self.occurrences.entry(original.clone()).or_insert(0);
            *count += 1;
            result = format!("{original}-{count}");
        }
        self.occurrences.insert(result.clone(), 0);
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slug_matches_old_outline_examples() {
        assert_eq!(slug("中文 标题！"), "中文-标题");
        assert_eq!(slug("A/B: C?"), "ab-c");
        assert_eq!(slug("???"), "");
        assert_eq!(slug("Hello World"), "hello-world");
        assert_eq!(slug("foo_bar"), "foo_bar");
    }

    #[test]
    fn slugger_dedupes_and_skips_occupied_results() {
        let mut slugger = Slugger::new();
        assert_eq!(slugger.slug("same"), "same");
        assert_eq!(slugger.slug("same"), "same-1");
        assert_eq!(slugger.slug("same"), "same-2");

        let mut slugger = Slugger::new();
        assert_eq!(slugger.slug("same-1"), "same-1");
        assert_eq!(slugger.slug("same"), "same");
        assert_eq!(slugger.slug("same"), "same-2");
    }
}
