# `fye-export`（旧仓 `packages/export` 的 Rust 对应物）

> 里程碑：M0 骨架（R0-3）→ R2-1 前置（oracle 差分方案）→ **M2 等价（R2-4 已交付 Tier 1）**
> 写区：`crates/export/**`（Rust Core）
> R2-1 前置文档：[oracle 差分方案](../md-core/docs/oracle-diff.md)（export 快照 profile 见 §7.7）、[ADR-0003 评审草案](../../docs/adr/0003-review-rust-core.md)
> 对齐基准：旧仓 1.12.2 `packages/export` + `packages/widgets/src/render` 的实际行为（`HEHY/src/packages/export`、`HEHY/src/packages/widgets/src/render`）

## 1. 定位与边界

- **是什么**：`Document`/mdast AST → HTML 的 Rust 侧入口。R2-4 交付完整导出管线：
  `walk` 全节点（标题/段落/引用/列表/表格/脚注区/HTML 块/数学块/`[TOC]` nav）、
  `compose-html`（CSP 逐字、`<html data-theme>`、`<title>`、`<style>`）、资源内联
  （CSS/字体/图片 data URI）、`print` CSS/页眉页脚、告警/错误码与 `ExportResult` 形状。
- **不内置重依赖**：真实 KaTeX / Shiki / Mermaid / DOMPurify / 资源读取留 TS 侧注入；
  Rust 只编排与产出与旧仓同构的 HTML。R2-4 Tier 1 用固定 profile 的 fake 渲染器验结构/转义/
  TOC/脚注/资源占位/告警/模板/CSP。
- **硬约束**（ADR-0003/0004/0011）：
  - 导出 HTML **零脚本**：块级 HTML 一律降级 `<pre class="md-html-source">` + `HTML_BLOCK_DROPPED`
    （整块就是一条完整注释时保留字面注释）；行内 HTML 走注入 `Sanitizer`（不注入则转义为文本）；
  - 标题 `id` 只取 `fye_md_core::heading_ids`；`[TOC]` 只取 `fye_md_core::build_outline`；
    脚注编号只取 `fye_md_core::build_footnotes_from_text`（`crates/export/src/text.rs` 的
    `normalize_link_label` 镜像同规则，`lib.rs` 单测钉住与 md-core 一致）；
  - CSP 字面量逐字写死（`EXPORT_CSP`），不按模式动态拼接。

## 2. 文件 ↔ 旧仓映射

| 旧仓 | Rust 落点 | R2-4 状态 |
|---|---|---|
| `export/src/index.ts`（`exportHtml`） | `lib.rs`：`export_html(markdown, &options) -> ExportResult` | 已对齐 |
| `export/src/walk.ts`（块/行内渲染） | `walk.rs`（块级）+ `inline.rs`（行内）+ `widgets.rs`（图片/公式/表格/图表） | 已对齐 |
| `export/src/render-document.ts`（编排） | `render.rs`：`render_document_with(&RenderInput, &ExportOptions)` | 已对齐 |
| `export/src/compose-html.ts`（CSP/模板） | `compose.rs`：`EXPORT_CSP`、`compose_html`、`guard_css` | 已对齐 |
| `export/src/assets.ts`（CSS `url()` 内联/字体裁剪） | `assets.rs`：`collect_css_urls`、`prune_legacy_font_formats`、`warn_remote_css_urls`、`inline_css_urls` | 已对齐（同步 loader） |
| `export/src/print.ts`（打印 CSS/页眉页脚） | `print.rs`：`PRINT_CSS`、`PRINT_PAGE_DEFAULTS`、`compose_print_header_footer` | 已对齐 |
| `export/src/errors.ts` + `types.ts` | `types.rs`：`ExportWarningCode`/`ExportErrorCode`/`ExportResult`/`ExportArtifact`/`ExportOptions` | 已对齐 |
| `themes/src/tokens.ts` + `to-css.ts` + `to-mermaid.ts` | `tokens.rs`（light/dark token 镜像、`:root` CSS、Mermaid themeVariables） | 已镜像（oracle 快照钉住 light） |
| `widgets/src/render/{inline,math,image,table,mermaid,footnotes}.ts` | `inline.rs`、`widgets.rs` | 已对齐（结构/转义/占位/错误态） |
| `export/src/katex*.ts`、`shiki.ts`、`impl/*` | 留 TS 侧注入；Rust 侧只经 trait 编排（`MathRenderer`/`CodeHighlighter`/`DiagramRenderer`/`Sanitizer`/`AssetLoader`） | Tier 2 按 R2-4 裁定留 TS |

## 3. 公共 API

```rust
// 完整文档（旧仓 exportHtml）：跨边界只回 ExportResult，不抛裸异常
pub fn export_html(markdown: &str, options: &ExportOptions) -> ExportResult;

// 便捷入口
pub fn export_body(markdown: &str) -> String;               // 正文片段，默认选项
pub fn render_document(doc: &fye_md_core::Document) -> String; // 正文片段，无原文（[TOC] 不识别）

// 分步 API（与旧仓 renderDocument/composeHtml 对应）
pub fn render_document_with(input: &RenderInput, options: &ExportOptions)
    -> Result<RenderedDocument, ExportError>;
pub fn compose_html(doc: &RenderedDocument, theme_mode: ThemeMode, options: ComposeHtmlOptions) -> String;

// 常量/单源
pub const EXPORT_CSP: &str;            // ADR-0004 五项逐字
pub const PRINT_CSS: &str;             // 打印变体独占片段（print: true 时内联）
pub const PRINT_PAGE_DEFAULTS: PrintPageDefaults;
pub fn compose_print_header_footer(mode: ThemeMode) -> PrintHeaderFooter;
```

`ExportOptions`：`theme`（默认 light）、`doc_path`（默认空串）、`lang`（默认 `zh-CN`）、
`math`/`diagram`/`code`/`sanitize`/`asset_loader`（可选注入；缺省行为见下）、`image_mode`
（`Embed`/`Link`）、`max_image_bytes`、`style_sheets`（`structural`/`katex`/`code`）、`print`。
`ExportOptions::oracle_base()` 给出 oracle profile 骨架（theme=light、docPath=`C:\docs\oracle.md`、lang=zh-CN）。

缺省注入语义（Rust 无内置重依赖）：
- `math` 缺省 → 公式落错误面板（通用文案「渲染失败」），不告警；真实 KaTeX 由 TS 侧注入；
- `code` 缺省 → 普通代码块直接转义源码（不记 `CODE_HIGHLIGHT_FAILED`）；注入了但返回空/错误才记告警；
- `diagram` 缺省 → 图块降级源码错误态 + `DIAGRAM_FAILED`（同旧仓「未注入图表渲染器」路径）；
- `sanitize` 缺省 → 行内 HTML 转义为文本；块级 HTML 始终降级源码（注入 sanitize 也不改变）；
- `asset_loader` 缺省 + embed → 图片占位 + 文档级 `IMAGE_NOT_EMBEDDED`（首张外链图 URL 作 source）。
- 同步接口：无 `AbortSignal`/`assetTimeoutMs`/`diagramTimeoutMs`；`DIAGRAM_TIMEOUT` 码位保留，取消由调用方在调用前判断。

## 4. oracle 差分（R2-4，Tier 1）

- 快照：`crates/export/tests/oracle/snapshots/export/` **25 例**（固定 profile：theme=light、docPath=`C:\docs\oracle.md`、
  lang=zh-CN、fake math/diagram/code、无 assetLoader/sanitize；见 oracle-diff.md §7.7）。**快照不可改**。
- 测试：`crates/export/tests/oracle_diff.rs` + `tests/support/mod.rs`（结构深比较 + 首个差异路径 +
  `known-deviations.json` 读取/校验 `ticket`+`approvedBy`；实际输出写 `target/oracle-actual/export*/<case>.json`）。
  两条路线：
  1. **契约输入路线**：md-core 快照（`inputs` 原文 + `parse` AST + `outline` headingIds/大纲 +
     `footnotes` 索引）→ `render_document_with` + `compose_html`；验证 export 自身渲染 **25/25 0 diff**；
  2. **端到端**：`export_html(原文, oracle_options)` 走 md-core `parse_document` → 导出全链路；**25/25 0 diff**
     （R2-1 已落；若未来端到端差异先查 R2-1..R2-3，不塞 export 白名单）。
- `known-deviations.json`：当前 **0 条**（默认空）；新增必须带 `ticket`+`approvedBy` 并经 Lead/Architect 批准。
- 读数（2026-12-22，dsh Pod）：`cargo test -p fye-export` → lib **38 passed** + `oracle_diff` **9 passed**
  （契约输入 25/25 0 diff、端到端 25/25 0 diff、known-deviations 0 条）；`cargo clippy -p fye-export --all-targets --no-deps -- -D warnings` EXIT 0；
  `cargo fmt -p fye-export -- --check` EXIT 0。

## 5. Tier 2 / 未验证项

1. **真实 KaTeX/Shiki/Mermaid/DOMPurify/资源读取**：留 TS 侧注入，Rust 不内置；真实输出（非 fake）未与 TS 逐字对比。
2. **dark 主题 / print 变体**：`ThemeMode::Dark` 的 `:root` 镜像、`print: true` 的 `PRINT_CSS`/body 类、
   `compose_print_header_footer`、`PRINT_PAGE_DEFAULTS` 已实现并有单测；oracle 快照只覆盖 light 非 print，未做快照差分。
3. **CSS 字体/图片内联与 `IMAGE_TOO_LARGE`/`CSS_ASSET_NOT_EMBEDDED`/`DIAGRAM_FAILED`/`CODE_HIGHLIGHT_FAILED`/
   `FOOTNOTE_MISSING`/`HEADING_ID_MISSING`**：有单测覆盖；oracle 25 例只覆盖 `IMAGE_NOT_EMBEDDED`/`HTML_BLOCK_DROPPED`/
   `CODE_HIGHLIGHT_FAILED`/`FOOTNOTE_DUPLICATE`。
4. **超时语义**：同步注入接口无法表达 `assetTimeoutMs`/`diagramTimeoutMs`；`DIAGRAM_TIMEOUT` 告警码保留未触发。
5. **`export_html` 端到端依赖 md-core R2-1..R2-3**：R2-1（parse/outline）+ text 脚注路线当前对 25 例导出 0 diff；
   R2-2 的 AST 脚注路线/搜索匹配等后续变更需复跑本 crate 的端到端测试。

## 6. 写区与提交

- 写区：`crates/export/**`；不改根 `Cargo.toml`/`Cargo.lock`（Rust Host/Platform 落）。
- 票：R0-3（骨架）、R2-4（export oracle 对齐；提交 `7051603` + 本 README/clippy 收口提交）。

### R2-5 追加（2026-12-22）

- oracle 快照 25 → **34 例**（追加 9 个 `edge-*` 边界夹具）；契约输入 34/34、端到端 34/34 **0 diff**；`known-deviations` 0 条。
- `tests/property.rs`：80 篇随机 Markdown → `export_html` 成功 + doctype/CSP 逐字/零 `<script>`/完整 HTML/title 非空（确定性种子；无新增依赖）。
- 测试数：`cargo test -p fye-export` → lib 38 + oracle_diff 9 + property 1 = **48 passed**；workspace 223 passed；fmt/clippy 绿。
- 提交 `030ae8b`；TS 基线不裁剪（Architect `328f34e`；R3-11/R4-6）。
