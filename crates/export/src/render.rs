//! 导出编排（旧仓 `packages/export/src/render-document.ts` 的 Rust 对应）。
//!
//! 纯函数：零 DOM、零文件系统；异步只来自注入的渲染器/读取器（Rust 侧同步接口）。
//! 流程：① 脚注告警 → ② 脚注定义/引用落点 → ③ 图片预内联 → ④ 逐块渲染 + 文末脚注区 →
//! ⑤ CSS 组装（token + 注入样式）→ ⑥ 远程 CSS 告警与 CSS `url()` 内联 → ⑦ 元信息（title/lang/headingIds）。

use serde_json::Value;

use crate::assets::{inline_css_urls, prune_legacy_font_formats, warn_remote_css_urls};
use crate::ctx::{
    RenderCtx, View, collect_image_urls, document_title, embed_images, footnote_ref_targets,
    footnote_warnings,
};
use crate::input::RenderInput;
use crate::tokens::tokens_to_root_css;
use crate::types::{ExportError, ExportErrorCode, ExportOptions, RenderedDocument, RenderedMeta};
use crate::walk::collect_definitions;

/// 组装内联 CSS（旧仓 `buildCss`）：当前主题 token + `styleSheets.structural` + KaTeX 表 + 代码样式，
/// 各段 `trim()` 非空才保留，`\n\n` 连接。
///
/// KaTeX 表三态（M0-44）：显式 `styleSheets.katex`（含空串 = 显式不要）覆盖优先；
/// 缺省 KaTeX 渲染器 + 文档有公式 + 未显式注入 → 烤包内构建期联好的缺省表；Rust 侧不内置 KaTeX，
/// 真实 KaTeX 由 TS 侧注入 `styleSheets.katex`，故这里只有「显式给了 → 裁兜底字体」与「没给 → 空」两态。
pub fn build_css(options: &ExportOptions) -> String {
    let sheets = &options.style_sheets;
    let root = format!("{}\n", tokens_to_root_css(options.theme.mode));
    let katex_sheet = match &sheets.katex {
        Some(css) => prune_legacy_font_formats(css),
        None => String::new(),
    };
    let parts: [&str; 4] = [
        root.as_str(),
        sheets.structural.as_deref().unwrap_or(""),
        katex_sheet.as_str(),
        sheets.code.as_deref().unwrap_or(""),
    ];
    parts
        .iter()
        .filter(|part| !part.trim().is_empty())
        .copied()
        .collect::<Vec<_>>()
        .join("\n\n")
}

/// 校验 AST 形状：必须是 mdast root（`type == "root"` 且有 `children` 数组）。
fn validate_ast(ast: &Value) -> Result<(), ExportError> {
    let is_root = ast.is_object() && crate::ctx::kind(ast) == "root";
    let has_children = ast.get("children").is_some_and(Value::is_array);
    if is_root && has_children {
        Ok(())
    } else {
        Err(ExportError::new(
            ExportErrorCode::BadAst,
            "导出输入不是合法的 mdast root（需要 type=root 与 children 数组）",
        ))
    }
}

/// 渲染 AST → `RenderedDocument`（旧仓 `renderDocument`）。
///
/// 与旧仓一致的顺序：脚注告警 → 脚注定义/落点 → 图片内联 → 逐块渲染（含文末脚注区）→ CSS 组装
/// → 远程 CSS 告警 → CSS `url()` 内联 → 元信息。
pub fn render_document_with(
    input: &RenderInput<'_>,
    options: &ExportOptions,
) -> Result<RenderedDocument, ExportError> {
    validate_ast(input.ast)?;
    let children = crate::ctx::children(input.ast);
    let mut warnings: Vec<crate::types::ExportWarning> = Vec::new();

    // 脚注告警先收集（与旧仓 buildFootnotes 的 onWarning 时机一致）。
    footnote_warnings(input.footnotes, &mut warnings);
    let definitions = collect_definitions(input.ast);
    let targets = footnote_ref_targets(input.footnotes);

    let urls = collect_image_urls(children);
    let assets = embed_images(
        &urls,
        options.asset_loader.as_deref(),
        options.image_mode,
        options.max_image_bytes,
        &mut warnings,
    );

    let mut view = View::from_options(options, targets, &assets);
    let body_html = {
        let mut ctx = RenderCtx {
            view: &mut view,
            options,
            source: input.source,
            ids: input.heading_ids,
            toc: input.outline,
            warnings: &mut warnings,
            assets: &assets,
            ast_children: children,
            footnotes: input.footnotes,
            footnote_definitions: &definitions,
        };
        crate::walk::render_body(&mut ctx)
    };

    let mut css = build_css(options);
    warn_remote_css_urls(&css, &mut warnings);
    css = inline_css_urls(
        &css,
        options.asset_loader.as_deref(),
        options.max_image_bytes,
        &mut warnings,
    );

    let title = document_title(children, &options.doc_path, input.front_matter_title);
    let lang = options.lang.clone().unwrap_or_else(|| "zh-CN".to_string());
    let heading_ids: Vec<String> = input.heading_ids.values().cloned().collect();

    Ok(RenderedDocument {
        body_html,
        css,
        warnings,
        meta: RenderedMeta {
            title,
            lang,
            heading_ids,
        },
    })
}

/// 给 `ExportError` 补一条默认文案（旧仓 `toExportError` 的 `message || '导出失败'` 口径）。
pub fn normalize_error(error: ExportError) -> ExportError {
    if error.message.is_empty() {
        ExportError {
            code: error.code,
            message: "导出失败".to_string(),
            details: error.details,
        }
    } else {
        error
    }
}
