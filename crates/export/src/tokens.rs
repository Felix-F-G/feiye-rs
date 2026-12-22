//! 主题 token 与 `:root` CSS 生成（旧仓 `packages/themes` 的 `tokensFor` + `tokensToCss`
//! `only:'light', header:false` 的 Rust 镜像）。
//!
//! 导出物是**单主题快照**（ADR-0005 修订）：只把当前主题那套 token 写进 `:root`，不产
//! `[data-theme="dark"]` 覆盖块。token 单源在 TS 基线 `themes/src/tokens.ts`；本文件是与
//! 导出 oracle 快照逐字对齐的镜像（`tokens.ts` 改值时两处一起改，由 export oracle 差分钉住）。

use crate::types::ThemeMode;

/// 全部文档面 token 名，顺序即 CSS 书写顺序（镜像 `themes/src/tokens.ts` 的 `TOKEN_NAMES`）。
pub const TOKEN_NAMES: &[&str] = &[
    "--md-font-family",
    "--md-mono-font-family",
    "--md-math-font-family",
    "--md-font-size",
    "--md-line-height",
    "--md-block-gap",
    "--editor-measure",
    "--md-blank-line-height",
    "--md-typewriter-margin",
    "--md-fg",
    "--md-bg",
    "--md-bg-raised",
    "--md-fg-muted",
    "--md-border",
    "--md-divider",
    "--md-bg-subtle",
    "--md-bg-hover",
    "--md-scrim",
    "--md-link-fg",
    "--md-link-decoration",
    "--md-accent",
    "--md-caret",
    "--md-selection-bg",
    "--md-highlight-bg",
    "--md-active-line-bg",
    "--md-line-padding-inline",
    "--md-heading-weight",
    "--md-heading-line-height",
    "--md-heading-space-before",
    "--md-heading-space-after",
    "--md-h1-size",
    "--md-h2-size",
    "--md-h3-size",
    "--md-h4-size",
    "--md-h5-size",
    "--md-h6-size",
    "--md-sup-size",
    "--md-sup-offset",
    "--md-sub-size",
    "--md-sub-offset",
    "--md-quote-border-width",
    "--md-quote-border",
    "--md-quote-padding",
    "--md-quote-fg",
    "--md-quote-bg",
    "--md-list-indent",
    "--md-marker-fg",
    "--md-marker-gap",
    "--md-marker-ordered-width",
    "--md-code-font-size",
    "--md-code-radius",
    "--md-code-block-bg",
    "--md-code-block-padding-inline",
    "--md-code-block-padding-block",
    "--md-inline-code-bg",
    "--md-code-lang-size",
    "--md-code-lang-shadow",
    "--md-strong-weight",
    "--md-space-1",
    "--md-space-2",
    "--md-table-width",
    "--md-table-border-width",
    "--md-table-head-weight",
    "--md-table-cell-min-width",
    "--md-table-radius",
    "--md-image-radius",
    "--md-math-block-bg",
    "--md-skeleton",
    "--md-skeleton-shine",
    "--md-danger",
    "--md-danger-bg",
    "--md-syn-comment",
    "--md-syn-keyword",
    "--md-syn-string",
    "--md-syn-number",
    "--md-syn-function",
    "--md-syn-type",
    "--md-syn-variable",
    "--md-syn-constant",
    "--md-syn-operator",
    "--md-syn-punctuation",
    "--md-syn-tag",
    "--md-syn-attribute",
    "--md-mermaid-bg",
    "--md-mermaid-fg",
    "--md-mermaid-primary",
    "--md-mermaid-primary-fg",
    "--md-mermaid-secondary",
    "--md-mermaid-tertiary",
    "--md-mermaid-line",
    "--md-mermaid-edge-label-bg",
    "--md-mermaid-note-bg",
    "--md-mermaid-note-fg",
    "--md-mermaid-font-family",
    "--md-mermaid-font-size",
    "--md-print-margin",
    "--md-print-font-size",
];

/// light token 值（镜像 `themes/src/tokens.ts` 的 `light`）。
pub const LIGHT: &[(&str, &str)] = &[
    (
        "--md-font-family",
        "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif",
    ),
    (
        "--md-mono-font-family",
        "\"Cascadia Code\", \"Consolas\", \"JetBrains Mono\", \"Menlo\", \"Monaco\", \"Courier New\", monospace",
    ),
    (
        "--md-math-font-family",
        "\"Latin Modern Math\", \"Cambria Math\", \"STIX Two Math\", serif",
    ),
    ("--md-font-size", "16px"),
    ("--md-line-height", "1.8"),
    ("--md-block-gap", "16px"),
    ("--editor-measure", "40em"),
    ("--md-blank-line-height", "12px"),
    ("--md-typewriter-margin", "50vh"),
    ("--md-fg", "#2b2a27"),
    ("--md-bg", "#faf9f7"),
    ("--md-bg-raised", "#faf9f7"),
    ("--md-fg-muted", "#6e6c66"),
    ("--md-border", "#7a7566"),
    ("--md-divider", "#bbb7ae"),
    ("--md-bg-subtle", "#f1efeb"),
    ("--md-bg-hover", "#eae7e0"),
    ("--md-scrim", "rgb(0 0 0 / 40%)"),
    ("--md-link-fg", "#3d6a8f"),
    ("--md-link-decoration", "underline"),
    ("--md-accent", "#3d6a8f"),
    ("--md-caret", "#2b2a27"),
    ("--md-selection-bg", "#dbd6cd"),
    ("--md-highlight-bg", "#f6e27a"),
    ("--md-active-line-bg", "#f1efeb"),
    ("--md-line-padding-inline", "6px"),
    ("--md-heading-weight", "700"),
    ("--md-heading-line-height", "1.3"),
    ("--md-heading-space-before", "1.2em"),
    ("--md-heading-space-after", "0.5em"),
    ("--md-h1-size", "1.9em"),
    ("--md-h2-size", "1.55em"),
    ("--md-h3-size", "1.3em"),
    ("--md-h4-size", "1.15em"),
    ("--md-h5-size", "1.05em"),
    ("--md-h6-size", "1em"),
    ("--md-sup-size", "0.75em"),
    ("--md-sup-offset", "0.5em"),
    ("--md-sub-size", "0.75em"),
    ("--md-sub-offset", "-0.2em"),
    ("--md-quote-border-width", "4px"),
    ("--md-quote-border", "#c9c6bf"),
    ("--md-quote-padding", "1em"),
    ("--md-quote-fg", "#5d5b55"),
    ("--md-quote-bg", "transparent"),
    ("--md-list-indent", "1.6em"),
    ("--md-marker-fg", "#6e6c66"),
    ("--md-marker-gap", "0.5em"),
    ("--md-marker-ordered-width", "2.2em"),
    ("--md-code-font-size", "0.875em"),
    ("--md-code-radius", "6px"),
    ("--md-code-block-bg", "#f1efeb"),
    ("--md-code-block-padding-inline", "1em"),
    ("--md-code-block-padding-block", "0.75em"),
    ("--md-inline-code-bg", "#eceae5"),
    ("--md-code-lang-size", "11px"),
    ("--md-code-lang-shadow", "0 4px 12px rgba(0, 0, 0, 0.18)"),
    ("--md-strong-weight", "600"),
    ("--md-space-1", "4px"),
    ("--md-space-2", "8px"),
    ("--md-table-width", "100%"),
    ("--md-table-border-width", "1px"),
    ("--md-table-head-weight", "600"),
    ("--md-table-cell-min-width", "3.5em"),
    ("--md-table-radius", "0"),
    ("--md-image-radius", "4px"),
    ("--md-math-block-bg", "transparent"),
    ("--md-skeleton", "#e7e4df"),
    ("--md-skeleton-shine", "#f1efeb"),
    ("--md-danger", "#cf222e"),
    ("--md-danger-bg", "#ffebe9"),
    ("--md-syn-comment", "#6e6c66"),
    ("--md-syn-keyword", "#cf222e"),
    ("--md-syn-string", "#0a3069"),
    ("--md-syn-number", "#0550ae"),
    ("--md-syn-function", "#7f4cde"),
    ("--md-syn-type", "#953800"),
    ("--md-syn-variable", "#953800"),
    ("--md-syn-constant", "#0550ae"),
    ("--md-syn-operator", "#0550ae"),
    ("--md-syn-punctuation", "#2b2a27"),
    ("--md-syn-tag", "#116329"),
    ("--md-syn-attribute", "#0550ae"),
    ("--md-mermaid-bg", "#faf9f7"),
    ("--md-mermaid-fg", "#2b2a27"),
    ("--md-mermaid-primary", "#f1efeb"),
    ("--md-mermaid-primary-fg", "#2b2a27"),
    ("--md-mermaid-secondary", "#e8e5e0"),
    ("--md-mermaid-tertiary", "#f1efeb"),
    ("--md-mermaid-line", "#5d5b55"),
    ("--md-mermaid-edge-label-bg", "#faf9f7"),
    ("--md-mermaid-note-bg", "#fff8c5"),
    ("--md-mermaid-note-fg", "#2b2a27"),
    (
        "--md-mermaid-font-family",
        "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif",
    ),
    ("--md-mermaid-font-size", "16px"),
    ("--md-print-margin", "20mm 18mm"),
    ("--md-print-font-size", "11pt"),
];

/// dark token 值（镜像 `themes/src/tokens.ts` 的 `dark`）。
pub const DARK: &[(&str, &str)] = &[
    (
        "--md-font-family",
        "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif",
    ),
    (
        "--md-mono-font-family",
        "\"Cascadia Code\", \"Consolas\", \"JetBrains Mono\", \"Menlo\", \"Monaco\", \"Courier New\", monospace",
    ),
    (
        "--md-math-font-family",
        "\"Latin Modern Math\", \"Cambria Math\", \"STIX Two Math\", serif",
    ),
    ("--md-font-size", "16px"),
    ("--md-line-height", "1.8"),
    ("--md-block-gap", "16px"),
    ("--editor-measure", "40em"),
    ("--md-blank-line-height", "12px"),
    ("--md-typewriter-margin", "50vh"),
    ("--md-fg", "#d9d7d2"),
    ("--md-bg", "#1b1a18"),
    ("--md-bg-raised", "#2b2926"),
    ("--md-fg-muted", "#97948d"),
    ("--md-border", "#858175"),
    ("--md-divider", "#494741"),
    ("--md-bg-subtle", "#242320"),
    ("--md-bg-hover", "#2b2926"),
    ("--md-scrim", "rgb(0 0 0 / 40%)"),
    ("--md-link-fg", "#7fa5c4"),
    ("--md-link-decoration", "underline"),
    ("--md-accent", "#7fa5c4"),
    ("--md-caret", "#d9d7d2"),
    ("--md-selection-bg", "#5d5950"),
    ("--md-highlight-bg", "#5c4a1e"),
    ("--md-active-line-bg", "#242320"),
    ("--md-line-padding-inline", "6px"),
    ("--md-heading-weight", "700"),
    ("--md-heading-line-height", "1.3"),
    ("--md-heading-space-before", "1.2em"),
    ("--md-heading-space-after", "0.5em"),
    ("--md-h1-size", "1.9em"),
    ("--md-h2-size", "1.55em"),
    ("--md-h3-size", "1.3em"),
    ("--md-h4-size", "1.15em"),
    ("--md-h5-size", "1.05em"),
    ("--md-h6-size", "1em"),
    ("--md-sup-size", "0.75em"),
    ("--md-sup-offset", "0.5em"),
    ("--md-sub-size", "0.75em"),
    ("--md-sub-offset", "-0.2em"),
    ("--md-quote-border-width", "4px"),
    ("--md-quote-border", "#45423c"),
    ("--md-quote-padding", "1em"),
    ("--md-quote-fg", "#a29f97"),
    ("--md-quote-bg", "transparent"),
    ("--md-list-indent", "1.6em"),
    ("--md-marker-fg", "#97948d"),
    ("--md-marker-gap", "0.5em"),
    ("--md-marker-ordered-width", "2.2em"),
    ("--md-code-font-size", "0.875em"),
    ("--md-code-radius", "6px"),
    ("--md-code-block-bg", "#242320"),
    ("--md-code-block-padding-inline", "1em"),
    ("--md-code-block-padding-block", "0.75em"),
    ("--md-inline-code-bg", "#2d2b27"),
    ("--md-code-lang-size", "11px"),
    ("--md-code-lang-shadow", "0 4px 12px rgba(0, 0, 0, 0.18)"),
    ("--md-strong-weight", "600"),
    ("--md-space-1", "4px"),
    ("--md-space-2", "8px"),
    ("--md-table-width", "100%"),
    ("--md-table-border-width", "1px"),
    ("--md-table-head-weight", "600"),
    ("--md-table-cell-min-width", "3.5em"),
    ("--md-table-radius", "0"),
    ("--md-image-radius", "4px"),
    ("--md-math-block-bg", "transparent"),
    ("--md-skeleton", "#2a2824"),
    ("--md-skeleton-shine", "#3a3833"),
    ("--md-danger", "#ff7b72"),
    ("--md-danger-bg", "#3d1c1c"),
    ("--md-syn-comment", "#97948d"),
    ("--md-syn-keyword", "#ff7b72"),
    ("--md-syn-string", "#a5d6ff"),
    ("--md-syn-number", "#79c0ff"),
    ("--md-syn-function", "#d2a8ff"),
    ("--md-syn-type", "#ffa657"),
    ("--md-syn-variable", "#ffa657"),
    ("--md-syn-constant", "#79c0ff"),
    ("--md-syn-operator", "#79c0ff"),
    ("--md-syn-punctuation", "#d9d7d2"),
    ("--md-syn-tag", "#7ee787"),
    ("--md-syn-attribute", "#79c0ff"),
    ("--md-mermaid-bg", "#1b1a18"),
    ("--md-mermaid-fg", "#d9d7d2"),
    ("--md-mermaid-primary", "#242320"),
    ("--md-mermaid-primary-fg", "#d9d7d2"),
    ("--md-mermaid-secondary", "#302e2a"),
    ("--md-mermaid-tertiary", "#242320"),
    ("--md-mermaid-line", "#a29f97"),
    ("--md-mermaid-edge-label-bg", "#1b1a18"),
    ("--md-mermaid-note-bg", "#4d3d00"),
    ("--md-mermaid-note-fg", "#d9d7d2"),
    (
        "--md-mermaid-font-family",
        "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Microsoft YaHei\", \"PingFang SC\", \"Hiragino Sans GB\", sans-serif",
    ),
    ("--md-mermaid-font-size", "16px"),
    ("--md-print-margin", "20mm 18mm"),
    ("--md-print-font-size", "11pt"),
];

/// 取某模式的一套 token（`[(name, value)]`，顺序同 [`TOKEN_NAMES`]）。
pub fn tokens_for(mode: ThemeMode) -> &'static [(&'static str, &'static str)] {
    match mode {
        ThemeMode::Light => LIGHT,
        ThemeMode::Dark => DARK,
    }
}

/// 按名字取 token 值（找不到返回 `None`）。
pub fn token_value(mode: ThemeMode, name: &str) -> Option<&'static str> {
    tokens_for(mode)
        .iter()
        .find(|(key, _)| *key == name)
        .map(|(_, value)| *value)
}

/// 当前主题的单主题 `:root { --md-*: ...; }` CSS（旧仓 `tokensToCss({light, dark: light}, {only:'light', header:false})` 口径）。
///
/// 注意旧仓该函数返回文本末尾带一个 `\n`（`header:false` 时 `${css}\n`）；`buildCss` 只用它做
/// `trim()` 判空后拼接，这里返回不带尾换行的块文本，由调用方决定分隔。
pub fn tokens_to_root_css(mode: ThemeMode) -> String {
    let entries = tokens_for(mode);
    let mut out = String::from(":root {\n");
    for (name, value) in entries {
        out.push_str("  ");
        out.push_str(name);
        out.push_str(": ");
        out.push_str(value);
        out.push_str(";\n");
    }
    out.push('}');
    out
}

/// 旧仓 `tokensToCss` 的完整文本（`only` 模式 + 可选生成文件头；末尾一个换行）。
///
/// 导出内联不用它（内联用 [`tokens_to_root_css`]），供调用方/测试核对 token 套。
pub fn tokens_to_css(mode: ThemeMode, header: bool) -> String {
    let css = tokens_to_root_css(mode);
    if header {
        format!("/*\n * 生成文件，勿手改。\n * 源：themes/src/tokens.ts\n */\n\n{css}\n")
    } else {
        format!("{css}\n")
    }
}

/// Mermaid `themeVariables` 映射（旧仓 `themes/src/to-mermaid.ts` 的 Rust 镜像；顺序固定）。
pub const MERMAID_THEME_KEYS: &[&str] = &[
    "background",
    "primaryColor",
    "primaryTextColor",
    "primaryBorderColor",
    "secondaryColor",
    "tertiaryColor",
    "lineColor",
    "textColor",
    "mainBkg",
    "nodeBorder",
    "clusterBkg",
    "clusterBorder",
    "edgeLabelBackground",
    "noteBkgColor",
    "noteTextColor",
    "fontFamily",
    "fontSize",
];

/// Mermaid 字段 → 主题 token 名。
pub fn mermaid_theme_token_key(key: &str) -> Option<&'static str> {
    Some(match key {
        "background" => "--md-mermaid-bg",
        "primaryColor" => "--md-mermaid-primary",
        "primaryTextColor" => "--md-mermaid-primary-fg",
        "primaryBorderColor" => "--md-mermaid-line",
        "secondaryColor" => "--md-mermaid-secondary",
        "tertiaryColor" => "--md-mermaid-tertiary",
        "lineColor" => "--md-mermaid-line",
        "textColor" => "--md-mermaid-fg",
        "mainBkg" => "--md-mermaid-primary",
        "nodeBorder" => "--md-mermaid-line",
        "clusterBkg" => "--md-mermaid-secondary",
        "clusterBorder" => "--md-mermaid-line",
        "edgeLabelBackground" => "--md-mermaid-edge-label-bg",
        "noteBkgColor" => "--md-mermaid-note-bg",
        "noteTextColor" => "--md-mermaid-note-fg",
        "fontFamily" => "--md-mermaid-font-family",
        "fontSize" => "--md-mermaid-font-size",
        _ => return None,
    })
}

/// token 套 → Mermaid `themeVariables`（缺 key 回落到亮色 token，与旧仓一致）。
pub fn tokens_to_mermaid_theme(
    tokens: Option<&std::collections::BTreeMap<String, String>>,
) -> std::collections::BTreeMap<String, String> {
    let mut out = std::collections::BTreeMap::new();
    for key in MERMAID_THEME_KEYS {
        let token = mermaid_theme_token_key(key).unwrap_or_default();
        let value = tokens
            .and_then(|map| {
                map.iter()
                    .find(|(k, _)| k.as_str() == token)
                    .map(|(_, v)| v.clone())
            })
            .or_else(|| token_value(ThemeMode::Light, token).map(str::to_string))
            .unwrap_or_default();
        out.insert((*key).to_string(), value);
    }
    out
}
