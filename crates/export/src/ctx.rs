//! 节点访问 + 渲染上下文（导出侧 `WalkContext` / `RenderView` / `WidgetEnv` 的 Rust 对应）。
//!
//! 渲染器不是结构体方法而是**自由函数 + `&RenderCtx`**：调用方传入 `&RenderCtx`，内部分拆成
//! `inline`（`&InlCtx`）、`widgets`（`&View`）等子上下文，避免大规模临时结构体/生命周期噪音。
//!
//! 节点访问走 [`MdNode`] trait：同一套 walk 既吃 `serde_json::Value`（oracle 契约输入 / 测试），
//! 也直接吃 `fye_md_core::{Document, Node}`（`export_html` 生产路径；R3-12 去掉 AST→JSON 中转）。

use std::collections::BTreeMap;

use fye_md_core::{Document, Node};
use serde_json::Value;

use crate::input::{FootnoteIndex, FootnoteWarningKind, OutlineNode};
use crate::tokens::tokens_to_mermaid_theme;
use crate::types::{
    AssetLoader, DiagramRenderer, ExportOptions, ExportWarning, ExportWarningCode, ImageMode,
    MathRenderer, Sanitizer, ThemeMode,
};

/// 节点视图：导出渲染只读这些操作。同时实现给 `serde_json::Value`（oracle 契约输入/测试）与
/// `fye_md_core::{Document, Node}`（`export_html` 生产路径：直接吃 AST，免 AST→JSON 中转）。
///
/// 约束 `Child: MdNode<Child = Self::Child>` 保证「子节点类型同型可递归」：`Value` → `Value`；
/// `Node` → `Node`；`Document`（root）→ `Node`。
pub trait MdNode: Clone {
    /// 子节点类型。
    type Child: MdNode<Child = Self::Child> + Clone;
    /// 节点类型（mdast `type`）。
    fn kind(&self) -> &str;
    /// 子节点切片（叶子节点返回空切片）。
    fn children(&self) -> &[Self::Child];
    /// 取任意 mdast 字段（`value`/`depth`/`lang`/`url`/`title`/`alt`/`data`/`identifier`/`label`/…）。
    fn get(&self, key: &str) -> Option<&Value>;
    /// 节点 `value`（text/inlineCode/code/html/math 等）。
    fn value(&self) -> Option<&str> {
        self.get("value").and_then(Value::as_str)
    }
    /// 节点 `data` 字段。
    fn data(&self) -> Option<&Value> {
        self.get("data")
    }
    /// `position.start.offset`（UTF-16 code unit）。
    fn start_offset(&self) -> Option<u32> {
        self.get("position")
            .and_then(|position| position.get("start"))
            .and_then(|start| start.get("offset"))
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok())
    }
    /// `position.end.offset`（UTF-16 code unit，半开）。
    fn end_offset(&self) -> Option<u32> {
        self.get("position")
            .and_then(|position| position.get("end"))
            .and_then(|end| end.get("offset"))
            .and_then(Value::as_u64)
            .and_then(|value| u32::try_from(value).ok())
    }
    /// 是否为合法 mdast root（入口校验；`Document` 恒为 root，`Value` 要求 `type=root` 且有 `children` 数组）。
    fn is_root(&self) -> bool {
        self.kind() == "root" && self.get("children").is_some_and(Value::is_array)
    }
}

impl MdNode for Value {
    type Child = Value;

    fn kind(&self) -> &str {
        self.get("type").and_then(Value::as_str).unwrap_or("")
    }

    fn children(&self) -> &[Value] {
        self.get("children")
            .and_then(Value::as_array)
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    fn get(&self, key: &str) -> Option<&Value> {
        Value::get(self, key)
    }
}

impl MdNode for Node {
    type Child = Node;

    fn kind(&self) -> &str {
        Node::kind(self)
    }

    fn children(&self) -> &[Node] {
        Node::children(self)
    }

    fn get(&self, key: &str) -> Option<&Value> {
        Node::get(self, key)
    }

    fn value(&self) -> Option<&str> {
        Node::value(self)
    }

    fn data(&self) -> Option<&Value> {
        Node::data(self)
    }

    fn start_offset(&self) -> Option<u32> {
        self.position().map(|position| position.start.offset)
    }

    fn end_offset(&self) -> Option<u32> {
        self.position().map(|position| position.end.offset)
    }
}

impl MdNode for Document {
    type Child = Node;

    fn kind(&self) -> &str {
        &self.kind
    }

    fn children(&self) -> &[Node] {
        &self.children
    }

    fn get(&self, _key: &str) -> Option<&Value> {
        None
    }

    fn value(&self) -> Option<&str> {
        None
    }

    fn data(&self) -> Option<&Value> {
        None
    }

    fn start_offset(&self) -> Option<u32> {
        self.position.map(|position| position.start.offset)
    }

    fn end_offset(&self) -> Option<u32> {
        self.position.map(|position| position.end.offset)
    }

    fn is_root(&self) -> bool {
        self.kind == "root"
    }
}

/// 读取节点字符串字段（缺失/非字符串 → `""`）。
pub fn str_field<'a, N: MdNode>(node: &'a N, key: &str) -> &'a str {
    node.get(key).and_then(Value::as_str).unwrap_or("")
}

/// 读取节点可选字符串字段（缺失/null → `None`）。
pub fn opt_str_field<'a, N: MdNode>(node: &'a N, key: &str) -> Option<&'a str> {
    node.get(key).and_then(Value::as_str)
}

/// 读取节点布尔字段（缺失/null → `None`）。
pub fn opt_bool_field<N: MdNode>(node: &N, key: &str) -> Option<bool> {
    node.get(key).and_then(Value::as_bool)
}

/// 读取节点数值字段（缺失/null → `None`；整数值也接受）。
pub fn opt_num_field<N: MdNode>(node: &N, key: &str) -> Option<f64> {
    node.get(key).and_then(Value::as_f64)
}

/// 节点类型（`type` 字段）。
pub fn kind<N: MdNode>(node: &N) -> &str {
    node.kind()
}

/// 子节点切片（缺失 → 空）。
pub fn children<N: MdNode>(node: &N) -> &[N::Child] {
    node.children()
}

/// 节点 `position.start.offset`（缺失 → `None`）。
pub fn offset_of<N: MdNode>(node: &N) -> Option<u32> {
    node.start_offset()
}

/// 节点 `position.end.offset`（缺失 → `None`）。
pub fn end_offset_of<N: MdNode>(node: &N) -> Option<u32> {
    node.end_offset()
}

/// 脚注引用落点（旧仓 `FootnoteRefTarget`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FootnoteRefTarget {
    /// 1 基显示编号。
    pub index: u32,
    /// 引用处锚点：`fnref-1` / `fnref-1-2`。
    pub ref_id: String,
    /// 定义处锚点：`fn-1`；引用无定义时为 `None`。
    pub def_id: Option<String>,
}

/// 渲染视图（旧仓 `RenderView` + `WidgetEnv` 的合并）。
pub struct View<'a> {
    /// 主题模式（token 套）。
    pub mode: ThemeMode,
    /// 主题 id（Mermaid cache key 用）。
    pub theme_id: &'a str,
    /// 调用方 token 覆盖（Mermaid `themeVariables` 用；缺省取亮色 token）。
    pub tokens: Option<&'a BTreeMap<String, String>>,
    /// 数学渲染器（None = 落错误面板）。
    pub math: Option<&'a dyn MathRenderer>,
    /// 图表渲染器（None = `DIAGRAM_FAILED` + 错误态）。
    pub diagram: Option<&'a dyn DiagramRenderer>,
    /// 行内 HTML 净化器（None = 转义为文本）。
    pub sanitize: Option<&'a dyn Sanitizer>,
    /// Mermaid 预渲染缓存（key → SVG）。
    pub cache: BTreeMap<String, String>,
    /// 脚注引用表：引用源码偏移 → 落点。
    pub footnote_refs: BTreeMap<u32, FootnoteRefTarget>,
    /// 已内联图片：url → data URI。
    pub assets: &'a BTreeMap<String, String>,
    /// 图片模式（embed/link）。
    pub image_mode: ImageMode,
}

impl<'a> View<'a> {
    /// 按选项装配视图。
    pub fn from_options(
        options: &'a ExportOptions,
        footnote_refs: BTreeMap<u32, FootnoteRefTarget>,
        assets: &'a BTreeMap<String, String>,
    ) -> Self {
        Self {
            mode: options.theme.mode,
            theme_id: &options.theme.id,
            tokens: options.theme.tokens.as_ref(),
            math: options.math.as_deref(),
            diagram: options.diagram.as_deref(),
            sanitize: options.sanitize.as_deref(),
            cache: BTreeMap::new(),
            footnote_refs,
            assets,
            image_mode: options.image_mode,
        }
    }

    /// Mermaid `themeVariables`（旧仓 `tokensToMermaidTheme(theme.tokens ?? {})`）。
    pub fn mermaid_theme_variables(&self) -> BTreeMap<String, String> {
        tokens_to_mermaid_theme(self.tokens)
    }

    /// 行内 HTML 净化（None → 空串，零脚本优先）。
    pub fn sanitize(&self, html: &str) -> String {
        match self.sanitize {
            Some(sanitizer) => sanitizer.sanitize(html),
            None => String::new(),
        }
    }

    /// 图片 URL → 可加载 src；`None` 落占位（旧仓 `resolveImageSrc` / `resolveAsset`）。
    pub fn resolve_image_src(&self, url: &str) -> Option<String> {
        if url.is_empty() || is_unsafe_scheme(url) {
            return None;
        }
        // 远程图：导出 settings.remoteImages 恒 true；有 resolver 时先问 resolver（内联 data URI 或占位）。
        if is_remote_url(url) {
            return self.resolve_asset(url);
        }
        // data:image/* 原样使用。
        if url.starts_with("data:image/") {
            return Some(url.to_string());
        }
        self.resolve_asset(url)
    }

    /// 旧仓 `resolveAsset`：已内联 → data URI；link 模式保留原 URL；否则 `None`（占位）。
    fn resolve_asset(&self, src: &str) -> Option<String> {
        if let Some(embedded) = self.assets.get(src) {
            return Some(embedded.clone());
        }
        match self.image_mode {
            ImageMode::Link => Some(src.to_string()),
            ImageMode::Embed => None,
        }
    }
}

/// 行内渲染用的子上下文（`&InlCtx`）。
pub struct InlCtx<'a, 'v> {
    /// 视图。
    pub view: &'a View<'v>,
    /// 渲染告警收集。
    pub warnings: &'a mut Vec<ExportWarning>,
}

/// 块级渲染上下文（旧仓 `WalkContext` + `options` 的合并）；`N` = 节点类型（`Value` 或 `Node`）。
pub struct RenderCtx<'a, 'v, N: MdNode = Value> {
    /// 视图（Mermaid 缓存、脚注落点、图片内联、渲染器都在里面）。
    pub view: &'a mut View<'v>,
    /// 导出选项（code/docPath/source/imageMode 等）。
    pub options: &'v ExportOptions,
    /// Markdown 原文。
    pub source: &'v str,
    /// 标题 id 表。
    pub ids: &'v BTreeMap<u32, String>,
    /// `[TOC]` 目录树。
    pub toc: &'v [OutlineNode],
    /// 渲染告警（文档顺序）。
    pub warnings: &'a mut Vec<ExportWarning>,
    /// 已内联图片：url → data URI。
    pub assets: &'v BTreeMap<String, String>,
    /// 顶层块（mdast root 的 children）。
    pub ast_children: &'v [N],
    /// 脚注索引（编号/顺序的唯一来源）。
    pub footnotes: &'v FootnoteIndex,
    /// 脚注定义：归一化 label → 定义子节点（首个胜）。
    pub footnote_definitions: &'v BTreeMap<String, Vec<N>>,
}

impl<'a, 'v, N: MdNode> RenderCtx<'a, 'v, N> {
    /// 这一层是否被要求中止（恒 false：同步导出无取消；保留旧仓 `signal?.aborted` 判位）。
    pub fn aborted(&self) -> bool {
        false
    }

    /// 构造行内渲染子上下文。
    pub fn inl(&mut self) -> InlCtx<'_, 'v> {
        InlCtx {
            view: &*self.view,
            warnings: &mut *self.warnings,
        }
    }
}

/// 远程图 URL：`^https?://`（大小写不敏感）。
pub fn is_remote_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("http://") || lower.starts_with("https://")
}

/// 不安全协议（旧仓 `UNSAFE_SCHEME`）：`javascript` / `vbscript` / `data:text/html`（大小写不敏感）。
pub fn is_unsafe_scheme(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("javascript")
        || lower.starts_with("vbscript")
        || lower.starts_with("data:text/html")
}

/// 按脚注索引建「引用偏移 → 落点」表（旧仓 `footnoteRefTargets`）：首次 `fnref-N`，第 2、3 次 `fnref-N-2`/`-3`。
pub fn footnote_ref_targets(index: &FootnoteIndex) -> BTreeMap<u32, FootnoteRefTarget> {
    let mut targets = BTreeMap::new();
    let mut occurrences: BTreeMap<u32, u32> = BTreeMap::new();
    for reference in &index.refs {
        let count = occurrences.entry(reference.index).or_insert(0);
        *count += 1;
        let ref_id = if *count == 1 {
            format!("fnref-{}", reference.index)
        } else {
            format!("fnref-{}-{}", reference.index, count)
        };
        let def_id = index
            .defs
            .contains_key(&reference.label)
            .then(|| format!("fn-{}", reference.index));
        targets.insert(
            reference.from,
            FootnoteRefTarget {
                index: reference.index,
                ref_id,
                def_id,
            },
        );
    }
    targets
}

/// 把 md-core 的脚注告警翻成导出告警（缺失与重复要提示；未引用是正常状态，不报）。
pub fn footnote_warnings(index: &FootnoteIndex, warnings: &mut Vec<ExportWarning>) {
    for warning in &index.warnings {
        match warning.kind {
            FootnoteWarningKind::Missing => warnings.push(ExportWarning::with_source(
                ExportWarningCode::FootnoteMissing,
                format!("脚注 [^{}] 没有定义，已按源码文本保留", warning.label),
                format!("[^{}]", warning.label),
            )),
            FootnoteWarningKind::Duplicate => warnings.push(ExportWarning::with_source(
                ExportWarningCode::FootnoteDuplicate,
                format!("脚注 [^{}] 重复定义，已保留第一条", warning.label),
                format!("[^{}]:", warning.label),
            )),
            FootnoteWarningKind::Unreferenced => {}
        }
    }
}

/// 收集所有图片 URL（含表格单元格里的），供预加载阶段内联成 data URI（旧仓 `collectImageUrls`）。
///
/// 去重、保持首见顺序；`url` 为空的图不计。
pub fn collect_image_urls<N: MdNode>(nodes: &[N]) -> Vec<String> {
    fn visit<M: MdNode>(node: &M, urls: &mut Vec<String>) {
        if kind(node) == "image" {
            let url = str_field(node, "url");
            if !url.is_empty() && !urls.iter().any(|existing| existing == url) {
                urls.push(url.to_string());
            }
        }
        for child in children(node) {
            visit(child, urls);
        }
    }
    let mut urls: Vec<String> = Vec::new();
    for node in nodes {
        visit(node, &mut urls);
    }
    urls
}

/// 预加载图片：返回 `url → data URI`（旧仓 `embedImages`）。失败记 warning，产物由 `resolve_asset` 落占位。
pub fn embed_images(
    urls: &[String],
    loader: Option<&dyn AssetLoader>,
    image_mode: crate::types::ImageMode,
    max_image_bytes: Option<usize>,
    warnings: &mut Vec<ExportWarning>,
) -> BTreeMap<String, String> {
    let mut embedded = BTreeMap::new();
    // link（copy-as-html 剪贴板通道）：保留原 URL 是有意设计，静默、零 warning。
    if image_mode == crate::types::ImageMode::Link {
        return embedded;
    }
    let Some(loader) = loader else {
        let external: Vec<&String> = urls
            .iter()
            .filter(|url| !url.starts_with("data:"))
            .collect();
        if let Some(first) = external.first() {
            warnings.push(ExportWarning::with_source(
                ExportWarningCode::ImageNotEmbedded,
                "导出未配置资产读取，图片未能内联，产物中以占位图提示",
                first.as_str(),
            ));
        }
        return embedded;
    };
    let max_bytes = max_image_bytes.unwrap_or(5 * 1024 * 1024);
    for url in urls {
        if url.starts_with("data:") {
            continue;
        }
        match loader.load(url) {
            Ok(Some(data)) if data.bytes > max_bytes => {
                warnings.push(ExportWarning::with_source(
                    ExportWarningCode::ImageTooLarge,
                    format!("图片超过单图上限（{max_bytes} 字节），产物中以占位图提示"),
                    url.as_str(),
                ));
            }
            Ok(Some(data)) => {
                embedded.insert(url.clone(), data.data_uri);
            }
            Ok(None) => {
                warnings.push(ExportWarning::with_source(
                    ExportWarningCode::ImageNotEmbedded,
                    "图片读取失败或超时，产物中以占位图提示",
                    url.as_str(),
                ));
            }
            Err(message) => {
                warnings.push(ExportWarning::with_source(
                    ExportWarningCode::ImageNotEmbedded,
                    format!("图片读取失败，产物中以占位图提示：{message}"),
                    url.as_str(),
                ));
            }
        }
    }
    embedded
}

/// 图片宽度注记合法化（镜像 `imageWidthOf`）：只从 `data.mdImageWidth` 读，形状不合法返回 `None`。
pub fn image_width_of<N: MdNode>(node: &N) -> Option<f64> {
    let attr = node.data()?.get("mdImageWidth")?;
    let width = attr.get("width")?.as_f64()?;
    if !width.is_finite() {
        return None;
    }
    attr.get("attrFrom")?.as_f64()?;
    attr.get("attrTo")?.as_f64()?;
    Some(width)
}

/// 文档标题（旧仓 `documentTitle`）：front matter 的 `title` → 文档首个 h1 的纯文本 → 文件名。
pub fn document_title<N: MdNode>(
    children: &[N],
    doc_path: &str,
    front_matter_title: Option<&str>,
) -> String {
    if let Some(title) = front_matter_title {
        let text = title.trim();
        if !text.is_empty() {
            return text.to_string();
        }
    }
    for node in children {
        if kind(node) == "heading" {
            let depth = opt_num_field(node, "depth").unwrap_or(1.0) as i64;
            if depth == 1 {
                let text = text_of(node).trim().to_string();
                if !text.is_empty() {
                    return text;
                }
                break;
            }
        }
    }
    crate::text::title_from_doc_path(doc_path)
}

/// 节点纯文本（旧仓 `render-document.ts` 的 `textOf`：`value` 优先，否则拼子节点的 `value`）。
pub fn text_of<N: MdNode>(node: &N) -> String {
    if let Some(value) = node.value() {
        return value.to_string();
    }
    children(node).iter().map(text_of).collect()
}

/// 旧仓 `{ documentTitle }` 用到的 `titleFromFrontMatter`：只认字符串 `title` 且 trim 后非空。
pub fn title_from_front_matter_data(data: Option<&Value>) -> Option<&str> {
    let title = data?.get("title")?.as_str()?;
    (!title.trim().is_empty()).then_some(title)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::assets::is_remote_css_url;
    use crate::text::{escape_widget, slice_utf16, utf16_len};
    use crate::tokens::token_value;
    use serde_json::json;

    #[test]
    fn document_title_chain() {
        let h1 = json!({"type":"heading","depth":1,"children":[{"type":"text","value":"  标题 "},{"type":"emphasis","children":[{"type":"text","value":"X"}]}]});
        assert_eq!(
            document_title(
                std::slice::from_ref(&h1),
                "C:\\docs\\oracle.md",
                Some(" fm ")
            ),
            "fm"
        );
        assert_eq!(
            document_title(std::slice::from_ref(&h1), "C:\\docs\\oracle.md", Some("  ")),
            "标题 X"
        );
        assert_eq!(
            document_title::<Value>(&[], "C:\\docs\\oracle.md", None),
            "oracle"
        );
        let empty_h1 =
            json!({"type":"heading","depth":1,"children":[{"type":"text","value":"  "}]});
        let later_h1 =
            json!({"type":"heading","depth":1,"children":[{"type":"text","value":"later"}]});
        assert_eq!(
            document_title(&[empty_h1, later_h1], "C:\\docs\\oracle.md", None),
            "oracle"
        );
    }

    #[test]
    fn image_width_and_urls() {
        let img = json!({"type":"image","url":"a.png","data":{"mdImageWidth":{"width":320,"attrFrom":1,"attrTo":2}}});
        assert_eq!(image_width_of(&img), Some(320.0));
        let bad = json!({"type":"image","url":"a.png","data":{"mdImageWidth":{"width":"320","attrFrom":1,"attrTo":2}}});
        assert_eq!(image_width_of(&bad), None);
        let nodes = vec![
            json!({"type":"paragraph","children":[img, json!({"type":"image","url":""}), json!({"type":"image","url":"b.png"})]}),
        ];
        assert_eq!(
            collect_image_urls(&nodes),
            vec!["a.png".to_string(), "b.png".to_string()]
        );
    }

    #[test]
    fn footnote_warnings_map_and_skip_unreferenced() {
        let index: FootnoteIndex = serde_json::from_value(json!({
            "order":["A","B"],
            "defs":{},
            "refs":[],
            "warnings":[
                {"kind":"duplicate","label":"A","from":162,"to":192,"keptFrom":77},
                {"kind":"unreferenced","label":"C","from":129,"to":160},
                {"kind":"missing","label":"D","from":5,"to":9}
            ]
        }))
        .unwrap();
        let mut warnings = Vec::new();
        footnote_warnings(&index, &mut warnings);
        assert_eq!(warnings.len(), 2);
        assert_eq!(warnings[0].code, ExportWarningCode::FootnoteDuplicate);
        assert_eq!(warnings[0].message, "脚注 [^A] 重复定义，已保留第一条");
        assert_eq!(warnings[0].source.as_deref(), Some("[^A]:"));
        assert_eq!(warnings[1].code, ExportWarningCode::FootnoteMissing);
        assert_eq!(warnings[1].message, "脚注 [^D] 没有定义，已按源码文本保留");
        assert_eq!(warnings[1].source.as_deref(), Some("[^D]"));
    }

    #[test]
    fn widget_escape_is_used_for_single_quotes() {
        assert_eq!(escape_widget("'"), "&#39;");
        assert_eq!(utf16_len("😀"), 2);
        assert_eq!(slice_utf16("a😀b", 1, 3), "😀");
        assert!(is_remote_css_url("//cdn"));
        assert_eq!(
            token_value(ThemeMode::Light, "--md-print-margin"),
            Some("20mm 18mm")
        );
    }
}
