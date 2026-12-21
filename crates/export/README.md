# `fye-export`（旧仓 `packages/export` 的 Rust 对应物）

> 里程碑：M0 骨架（R0-3）→ R2-1 前置（oracle 差分方案）→ M2 等价（R2-4）
> 写区：`crates/export/**`（Rust Core）
> R2-1 前置文档：[oracle 差分方案](../md-core/docs/oracle-diff.md)（export 快照 profile 见 §7.7）、[ADR-0003 评审草案](../../docs/adr/0003-review-rust-core.md)
> 对齐基准：旧仓 1.12.2 `packages/export` 的实际行为（`HEHY/src/packages/export`、`docs/parity/`）

## 1. 定位与边界

- **是什么**：`Document`（来自 `fye-md-core`）→ HTML 的 Rust 侧入口。M0 只交付最小渲染：
  标题、段落、代码块、分隔线、行内节点、HTML 转义、标题 id 与大纲同源。
- **不是什么**：M0 **不是**完整导出管线——不含 `walk` 的完整节点覆盖、资源内联、CSP 模板、
  打印 CSS、KaTeX/Shiki 适配器、脚注区、`[TOC]` nav、告警收集；这些归 R2-4。
- **与旧仓的硬约束**（ADR-0003/0004/0011）：
  - 预览与导出同源（单一渲染器）；Rust 侧不另起渲染语义；
  - 导出 HTML **零脚本**：M0 把行内原始 HTML 一律转义为文本；白名单净化器归 R2-4；
  - 标题 `id` 只取 `fye_md_core::heading_ids`，**不在本 crate 另写 slug**（旧仓 `walk.ts` 同纪律）；
  - 与旧仓 `walk.ts` 已实现子集的 class 形状对齐：`<pre class="md-code">`、`<hr class="md-hr">`、
    `<code class="language-x">`、`<hN id="...">`、`<p>`。

## 2. 文件 ↔ 旧仓映射

| 旧仓 `packages/export/src/` | Rust 落点 | M0 状态 |
|---|---|---|
| `index.ts`（`exportHtml` 入口） | `lib.rs`：`export_html(markdown)`、`render_document(&Document)` | 已交付最小入口 |
| `walk.ts`（块/行内渲染） | `lib.rs`：`render_document`、`render_inlines` | 子集：标题/段落/代码/分隔线/行内 |
| `render-document.ts`（AST→`RenderedDocument` 编排） | 待 R2-4 | 未做 |
| `compose-html.ts`（CSP/模板/`EXPORT_CSP`） | 待 R2-4 | 未做 |
| `assets.ts`（CSS/字体 URL 内联） | 待 R2-4 | 未做 |
| `print.ts`（打印 CSS/页眉页脚） | 待 R2-4 | 未做 |
| `errors.ts`（`ExportError`/`ExportResult`） | 待 R2-4 | 未做 |
| `katex.ts`、`katex-css.ts`、`shiki.ts` | 适配器与渲染物料留 TS；Rust 侧只做编排（待 R2-4 评估） | 未做 |
| `types.ts`（`RenderedDocument`/`ExportRenderOptions`/告警） | 待 R2-4 | 未做 |
| `*.test.ts`（export/toc/footnotes/highlight/katex/print/asset） | 以旧仓为 oracle 的差分测试归 R2-4/R2-5 | 未做 |

## 3. M0 公共 API

```rust
pub fn escape_html(value: &str) -> String;
pub fn render_document(doc: &fye_md_core::Document) -> String; // 正文 HTML 片段
pub fn export_html(markdown: &str) -> String;                 // parse + render 便捷入口
```

M0 行为（逐条有测试）：

- 标题：`<hN id="...">`；`id` 取 `heading_ids`；`level` clamp 到 1–6；无 id 时省略 `id` 属性；
- 段落：`<p>...</p>`；代码块：`<pre class="md-code"><code[ class="language-x"]>...</code></pre>`；
  分隔线：`<hr class="md-hr">`；front matter 不进正文（M0 无 `meta`）；
- 行内：文本/属性转义 `& < > "`；`<code>`/`<em>`/`<strong>`/`<a href title>`/`<img src alt title>`；
  行内公式占位 `<span class="md-math-inline">TeX</span>`（无 KaTeX，R2-4 接）；
  软换行 `\n`、硬换行 `<br>\n`；原始行内 HTML 转义为文本（零脚本优先）。

## 4. 测试与门禁读数（2026-12-21，dsh Pod）

`cargo test -p fye-md-core -p fye-export`：**export 5 passed / 0 failed**、md-core 87 passed /
0 failed（`CARGO_TARGET_DIR=/tmp/r0-3-target`，清华镜像 config，EXIT=0）。
`cargo clippy -p fye-md-core -p fye-export --all-targets -- -D warnings`：EXIT=0，无 warning。
`cargo fmt --all -- --check`：EXIT=0。

测试覆盖：标题/段落/代码/分隔线渲染；标题 id 与 `heading_ids` 同源（重名 `-1/-2`）；
文本/属性/原始行内 HTML 转义（`<script>` 不出现）；front matter 不进正文；链接/图片/公式/软换行。

## 5. M2 计划（R2-4 / R2-5）

1. 引入 `walk` 完整节点渲染：列表/引用/表格/脚注区/HTML 块白名单/数学块/`[TOC]` nav
   （`<nav class="md-toc" data-md-toc="true">`，口径见旧仓 `toc.test.ts`）。
2. `compose-html`：`EXPORT_CSP` 逐字、`<html data-theme>`、`<title>`、`<style>` 与打印变体。
3. 资源内联（CSS/字体/图片 data URI）、远程图警告、`print` CSS/页眉页脚。
4. 告警/错误码（`ExportWarningCode`/`ExportErrorCode`）与 `ExportResult` 形状对齐 `shared/api.ts`。
5. 用旧仓 `packages/export` 测试与 `all-syntax` 夹具做 oracle 差分到 **0 diff**；KaTeX/Shiki 仍在 TS 侧，Rust 只编排。
6. 不复制旧仓测试/实现代码，只对齐行为。

**oracle 差分（R2-1 前置已落原型，R2-4 扩全量）**：旧 TS `exportHtml` 用**固定 profile**
（`theme=light`、`docPath=C:\docs\oracle.md`、`lang=zh-CN`、fake math/diagram/code、无 assetLoader/sanitize）
生成 25 例快照到 `crates/export/tests/oracle/snapshots/export/`；Rust 测试读快照对比
（`crates/export/tests/oracle_diff.rs`，R2-4 落）。快照含完整 `html`/`warnings`/`title`；
实测 25 例全 `ok:true`，告警 `CODE_HIGHLIGHT_FAILED 17`、`HTML_BLOCK_DROPPED 9`、`IMAGE_NOT_EMBEDDED 2`、
`FOOTNOTE_DUPLICATE 1`。Tier 1/Tier 2 与生产路径裁决见 [oracle-diff.md](../md-core/docs/oracle-diff.md) §7.7。

## 6. 写区与提交

- 写区：`crates/export/**`；不改根 `Cargo.toml`/`Cargo.lock`（Rust Host/Platform 落）。
- 票：R0-3（本骨架）、R2-4（导出对齐）。
