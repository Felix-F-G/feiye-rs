//! `fye-export` 公开类型（旧仓 `packages/export/src/types.ts` + `errors.ts` 的 Rust 对应）。
//!
//! 口径与旧仓一致：导出是「AST → HTML 字符串」的纯函数；数学 / 图表 / 代码高亮 / 资源读取 /
//! 净化全部经注入接口进来（Rust 侧不内置 KaTeX / Shiki / Mermaid / DOMPurify）。
//! 跨边界一律 [`ExportResult`]，不抛裸异常（内部用 [`ExportError`] 分层退出）。

use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// 主题档：单主题快照（ADR-0005 修订），导出物没有东西能切主题。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    /// 亮色（默认）。
    #[default]
    Light,
    /// 暗色。
    Dark,
}

impl ThemeMode {
    /// `light` / `dark` 字面量（`<html data-theme>` 与 token 取值用）。
    pub fn as_str(self) -> &'static str {
        match self {
            ThemeMode::Light => "light",
            ThemeMode::Dark => "dark",
        }
    }
}

/// 已解析主题（旧仓 `ResolvedTheme`）：`id` 进 Mermaid cache key，`mode` 决定 token 套。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedTheme {
    /// 主题 id（旧仓 `theme.id`，如 `light`；进 `mermaid:<id>:<hash>`）。
    pub id: String,
    /// 主题模式。
    pub mode: ThemeMode,
    /// 调用方给的 token 覆盖（可选；CSS 仍取 [`crate::tokens::tokens_for`]，与旧仓一致）。
    pub tokens: Option<BTreeMap<String, String>>,
}

impl ResolvedTheme {
    /// 按模式构造默认主题（`id` = 模式名，无 token 覆盖）。
    pub fn for_mode(mode: ThemeMode) -> Self {
        Self {
            id: mode.as_str().to_string(),
            mode,
            tokens: None,
        }
    }

    /// 亮色主题（旧仓 oracle profile 的 `{ id: 'light', mode: 'light', tokens: tokensFor('light') }`）。
    pub fn light() -> Self {
        Self::for_mode(ThemeMode::Light)
    }

    /// 暗色主题。
    pub fn dark() -> Self {
        Self::for_mode(ThemeMode::Dark)
    }
}

impl Default for ResolvedTheme {
    fn default() -> Self {
        Self::light()
    }
}

/// 导出告警码（旧仓 `ExportWarningCode`，逐字）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExportWarningCode {
    /// 图片未能内联（无 loader / 读取失败 / 超时）。
    #[serde(rename = "IMAGE_NOT_EMBEDDED")]
    ImageNotEmbedded,
    /// 单图超过体积上限。
    #[serde(rename = "IMAGE_TOO_LARGE")]
    ImageTooLarge,
    /// CSS 里的字体/图片资源未内联，或远程 `url()` 会回连。
    #[serde(rename = "CSS_ASSET_NOT_EMBEDDED")]
    CssAssetNotEmbedded,
    /// Mermaid 渲染失败/未注入渲染器。
    #[serde(rename = "DIAGRAM_FAILED")]
    DiagramFailed,
    /// Mermaid 整篇超时（同步渲染器下保留码位，见 README）。
    #[serde(rename = "DIAGRAM_TIMEOUT")]
    DiagramTimeout,
    /// 代码高亮失败，已降级为纯文本。
    #[serde(rename = "CODE_HIGHLIGHT_FAILED")]
    CodeHighlightFailed,
    /// HTML 块不参与导出渲染，已降级为源码文本。
    #[serde(rename = "HTML_BLOCK_DROPPED")]
    HtmlBlockDropped,
    /// 标题锚点缺失（与大纲同源的 id 表里没有这个标题）。
    #[serde(rename = "HEADING_ID_MISSING")]
    HeadingIdMissing,
    /// 脚注引用无定义。
    #[serde(rename = "FOOTNOTE_MISSING")]
    FootnoteMissing,
    /// 脚注重复定义（保留第一条）。
    #[serde(rename = "FOOTNOTE_DUPLICATE")]
    FootnoteDuplicate,
}

/// 一条导出告警（旧仓 `ExportWarning`）：给用户看的中文短句 + 可选出问题的源码片段。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExportWarning {
    /// 告警码。
    pub code: ExportWarningCode,
    /// 中文短句。
    pub message: String,
    /// 出问题的源码片段（截断）；无则不出现（`undefined` 字段丢弃）。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
}

impl ExportWarning {
    /// 只有码与文案的告警。
    pub fn new(code: ExportWarningCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            source: None,
        }
    }

    /// 带源码片段的告警。
    pub fn with_source(
        code: ExportWarningCode,
        message: impl Into<String>,
        source: impl Into<String>,
    ) -> Self {
        Self {
            code,
            message: message.into(),
            source: Some(source.into()),
        }
    }
}

/// 导出错误码（旧仓 `ExportErrorCode`，逐字）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExportErrorCode {
    /// 渲染阶段任意未分类异常。
    #[serde(rename = "EXPORT_RENDER_FAILED")]
    RenderFailed,
    /// AST 形状非法（非 mdast root 等）。
    #[serde(rename = "EXPORT_BAD_AST")]
    BadAst,
    /// 导出被取消（`AbortSignal` / 取消标志）。
    #[serde(rename = "EXPORT_ABORTED")]
    Aborted,
    /// 渲染窗口/渲染器不可用（旧仓导出窗口不可用；Rust 侧保留码位）。
    #[serde(rename = "E_EXPORT_NO_RENDERER")]
    NoRenderer,
}

/// 类型化导出错误（旧仓 `ExportError`）。
#[derive(Debug, Clone, PartialEq)]
pub struct ExportError {
    /// 错误码。
    pub code: ExportErrorCode,
    /// 给用户看的中文短句。
    pub message: String,
    /// 可选诊断详情。
    pub details: Option<Value>,
}

impl ExportError {
    /// 构造错误。
    pub fn new(code: ExportErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    /// 带详情的错误。
    pub fn with_details(code: ExportErrorCode, message: impl Into<String>, details: Value) -> Self {
        Self {
            code,
            message: message.into(),
            details: Some(details),
        }
    }
}

impl fmt::Display for ExportError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for ExportError {}

/// 导出产物（旧仓 `ExportArtifact`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExportArtifact {
    /// 完整 HTML 文档（含 CSP/主题/title/样式）。
    pub html: String,
    /// 告警（文档顺序）。
    pub warnings: Vec<ExportWarning>,
    /// 文档标题（front matter title → 首个 h1 → 文件名）。
    pub title: String,
}

/// 跨边界导出结果（旧仓 `ExportResult<ExportArtifact>`）：
/// `{ ok: true, value }` 或 `{ ok: false, code, message, details? }`。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum ExportResult {
    /// 成功。
    Ok {
        /// 恒为 `true`。
        ok: bool,
        /// 产物。
        value: ExportArtifact,
    },
    /// 失败。
    Err {
        /// 恒为 `false`。
        ok: bool,
        /// 错误码。
        code: ExportErrorCode,
        /// 错误文案。
        message: String,
        /// 可选详情（`undefined` 字段丢弃）。
        #[serde(skip_serializing_if = "Option::is_none")]
        details: Option<Value>,
    },
}

impl ExportResult {
    /// 成功结果。
    pub fn ok(value: ExportArtifact) -> Self {
        ExportResult::Ok { ok: true, value }
    }

    /// 失败结果。
    pub fn err(error: ExportError) -> Self {
        ExportResult::Err {
            ok: false,
            code: error.code,
            message: error.message,
            details: error.details,
        }
    }

    /// 是否成功。
    pub fn is_ok(&self) -> bool {
        matches!(self, ExportResult::Ok { .. })
    }
}

/// 数学渲染错误（旧仓 `MathErrorInfo` 的 Rust 对应）：语法错时带摘要与 0 基出错位置。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MathRenderError {
    /// 一行用户面摘要。
    pub message: String,
    /// 源码内 0 基出错位置（可等于源码长度＝末尾）。
    pub position: Option<usize>,
}

/// 数学渲染器（旧仓 `MathRenderer`；真实 KaTeX 适配器留 TS 侧注入，Rust 只编排）。
pub trait MathRenderer: Send + Sync {
    /// 返回 KaTeX HTML（可信输出，直接内插）；语法错误返回 `Err` → 统一转错误面板。
    fn render_to_string(&self, tex: &str, display_mode: bool) -> Result<String, MathRenderError>;
}

/// 图表渲染器（旧仓 `DiagramRenderer`；真实 Mermaid 留 TS 侧注入）。
pub trait DiagramRenderer: Send + Sync {
    /// 返回已净化的 SVG；空串按失败处理（调用方走源码降级）。
    fn render(
        &self,
        code: &str,
        key: &str,
        theme_variables: &BTreeMap<String, String>,
    ) -> Result<String, String>;
}

/// 代码高亮器（旧仓 `CodeHighlighter`）：返回完整代码块 HTML；空串/错误按失败处理。
pub trait CodeHighlighter: Send + Sync {
    /// 高亮 `code`；返回空串或 `Err` → 走转义源码降级并记告警。
    fn highlight(&self, code: &str, lang: &str) -> Result<String, String>;
}

/// HTML 净化器（旧仓 `Sanitizer`；只作用于行内 HTML，块级 HTML 一律降级源码）。
pub trait Sanitizer: Send + Sync {
    /// 净化一段行内 HTML。
    fn sanitize(&self, html: &str) -> String;
}

/// 资源读取结果（旧仓 `AssetData`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AssetData {
    /// 可内联的 data URI。
    pub data_uri: String,
    /// 原始字节数（单图体积上限判断用）。
    pub bytes: usize,
}

/// 资源读取器（旧仓 `AssetLoader`；读文件/抓远程由调用方注入，本 crate 不碰 fs/网络）。
pub trait AssetLoader: Send + Sync {
    /// 把 `src` 读成 data URI；拿不到返回 `Ok(None)`（不抛）；`Err(msg)` 记告警。
    fn load(&self, src: &str) -> Result<Option<AssetData>, String>;
}

/// 图片模式（旧仓 `imageMode`）：`embed` 内联 data URI；`link` 保留原 URL（copy-as-html 通道）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum ImageMode {
    /// 默认：内联 data URI。
    #[default]
    Embed,
    /// 保留原 URL，零 warning。
    Link,
}

/// 导出侧样式（旧仓 `ExportStyleSheets`）：由调用方读文件注入，本 crate 不碰 fs。
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExportStyleSheets {
    /// `themes/base.css` + `widgets.css` + `print.css`（可由调用方拼接）。
    pub structural: Option<String>,
    /// KaTeX 样式（自包含模式里字体已 base64）；`Some("")` 表示显式不要。
    pub katex: Option<String>,
    /// 代码高亮所需样式（Shiki 内联样式时留空）。
    pub code: Option<String>,
}

/// 导出选项（旧仓 `ExportRenderOptions` + `ExportHtmlOptions` 的 Rust 对应）。
///
/// 没有 `AbortSignal`：Rust 侧是同步纯函数，取消由调用方在调用前判断。
/// 没有 `assetTimeoutMs` / `diagramTimeoutMs`：同步注入的渲染器/读取器无异步等待；
/// 对应的告警码位（[`ExportWarningCode::DiagramTimeout`]）保留以便 API 对齐。
#[derive(Default)]
pub struct ExportOptions {
    /// 已解析主题（默认亮色）。
    pub theme: ResolvedTheme,
    /// 相对图片/资源的解析基准（文档路径）；也决定无 H1 时的标题兜底文件名。
    pub doc_path: String,
    /// `<html lang>`（默认 `zh-CN`）。
    pub lang: Option<String>,
    /// 数学渲染器；不注入时公式落错误面板（Rust 不内置 KaTeX）。
    pub math: Option<Box<dyn MathRenderer>>,
    /// 图表渲染器；不注入时图块降级为源码 + 错误态并记 `DIAGRAM_FAILED`。
    pub diagram: Option<Box<dyn DiagramRenderer>>,
    /// 代码高亮器；不注入时普通代码块直接转义源码（不记 `CODE_HIGHLIGHT_FAILED`）。
    pub code: Option<Box<dyn CodeHighlighter>>,
    /// 行内 HTML 净化器；不注入时行内 HTML 转义为文本（零脚本优先）。
    pub sanitize: Option<Box<dyn Sanitizer>>,
    /// 资源读取器；不注入时 embed 模式图片落占位并记 `IMAGE_NOT_EMBEDDED`。
    pub asset_loader: Option<Box<dyn AssetLoader>>,
    /// 图片模式（默认 `embed`）。
    pub image_mode: ImageMode,
    /// 单图内联上限（默认 5 MB）。
    pub max_image_bytes: Option<usize>,
    /// 导出侧样式注入。
    pub style_sheets: ExportStyleSheets,
    /// 打印版式：`<body>` 挂 `md-export--print` 并内联 `PRINT_CSS`。
    pub print: bool,
}

impl ExportOptions {
    /// 旧仓 oracle profile 的选项骨架（theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN）。
    /// 渲染器/读取器由调用方按需填入。
    pub fn oracle_base() -> Self {
        Self {
            theme: ResolvedTheme::light(),
            doc_path: "C:\\docs\\oracle.md".to_string(),
            lang: Some("zh-CN".to_string()),
            ..Self::default()
        }
    }
}

/// 渲染后的文档（旧仓 `RenderedDocument`）：`compose_html` 的输入。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RenderedDocument {
    /// `<main>` 内的 HTML 片段。
    pub body_html: String,
    /// token + 注入的结构/KaTeX/代码样式，已可直接内联。
    pub css: String,
    /// 告警（文档顺序）。
    pub warnings: Vec<ExportWarning>,
    /// 元信息。
    pub meta: RenderedMeta,
}

/// 渲染后文档的元信息（旧仓 `RenderedDocument.meta`）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct RenderedMeta {
    /// 文档标题。
    pub title: String,
    /// `<html lang>`。
    pub lang: String,
    /// 与侧栏大纲同源的标题 id 序列（文档顺序）。
    pub heading_ids: Vec<String>,
}
