# `fye-md-core`（旧仓 `packages/markdown-core` 的 Rust 对应物）

> 里程碑：M0 骨架（R0-3）→ R2-1 前置（oracle 差分方案，task-12）→ **R2-1 parse/AST 对齐（已落，2026-12-22）** → **R2-2 块模型/链接/脚注/frontmatter 对齐（已落，2026-12-22）** → **R2-3 TOC 与搜索匹配半边对齐（已落，2026-12-22）** → R2-5/R2-6
> 写区：`crates/md-core/**`（Rust Core）
> 对齐基准：旧仓 1.12.2 `packages/markdown-core` 的实际行为（`docs/baseline/`、`HEHY/src/packages/markdown-core`）
> R2-1 前置文档：[oracle 差分方案](docs/oracle-diff.md)、[ADR-0003 评审草案](../../docs/adr/0003-review-rust-core.md)

## 1. 定位与边界

- **是什么**：文档模型与查询的 Rust 侧对应物——文本 → AST/块模型、大纲/锚点、TOC、
  链接/脚注/表格/frontmatter、单文件搜索。纯函数、不碰 IO/DOM/全局状态。
- **不是什么**：编辑期语法树与装饰（CM6/Lezer，留 TS）；渲染与 widget（`widgets` 留 TS）；
  文件 IO/设置/监听（`host` 系列 crate）。
- **偏移口径（全 crate 统一）**：`Offset = u32`，**UTF-16 code unit**，0 基，半开区间 `[from, to)`；
  行号/列号 1 基，列按 UTF-16 code unit 计。与旧仓 `position.offset` / CodeMirror 6 一致，
  前端拿到后可 `text.slice(from, to)`。换行 `\r\n`/`\n`/`\r` 三种识别、原文不归一化；
  BOM 由 Host 打开时剥离（与旧仓 DESIGN §0.1 一致）。
- **公共入口**：`fye_md_core::{parse_document, parse_document_with, build_outline, heading_ids,
  build_toc, collect_toc_blocks, ...}`，类型全部 re-export 在 crate 根（见 `src/lib.rs`）。
  - **R2-1 已按 ADR-0003 裁定清理**：删除 `parse_fragment`、`table.rs`（含测试）；`search.rs` 暂留 M0
    源码级接口，R2-3 改 target-based 匹配半边（`collectSearchTargets` 留 TS）。
  - **R2-2 已落**：`links` 改 AST 路线（`collect_link_definitions(&Document)`/`build_link_references(&Document)`）+
    双边原语（`normalize_link_label` 含 NFC、`unescape_markdown_text` 含 HTML 实体、`decode_character_reference`）；
    `footnotes` 加 AST 路线 `build_footnotes(&Document, Option<&str>)`（`text` 路线保留作双边原语核验）。
  - **R2-3 已落**：`search.rs` 改 **target-based 匹配半边** `search_targets(&[SearchTarget], query, &FindOptions) -> SearchResult`
    （`SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult`/`FindOptions` 与 TS 同形；`collectSearchTargets` 留 TS；
    正则用 `regex 1.13.2`；`word` 边界在 Rust 侧手动判定）；`search.rs` 的 M0 源码级 `search` 已删除。
    `toc.rs` 的 `build_toc`/`collect_toc_blocks` 按旧 `[TOC]` 规则对齐（顶层段落源码切片 trim 后大小写不敏感）。
  - **AST 类型**：`Document { kind, children, position }` + `Node { kind, children, position, extra }`
    （mdast 镜像；`extra` 原样保留 `value`/`depth`/`lang`/`meta`/`data`/`url`/`title`/`alt`/`identifier`/`label`/
    `referenceType`/`ordered`/`start`/`spread`/`checked`/`align` 等；`position` 为 UTF-16 offset + 1 基行列）。
  - **`ParsedDocument`**：`{ ast, blocks, version, text, front_matter }`（JSON：`frontMatter`；R2-1 补 `version` + `frontMatter`）。

## 2. 模块 ↔ 旧仓文件映射（R2-1 后）

| Rust 模块 | 旧仓 `packages/markdown-core/src/` | R2-1 状态 | 归 M2 的差距 |
|---|---|---|---|
| `ast.rs` | `parse.ts` 的 mdast 形状 | mdast 镜像：`Document`/`Node`/`Point`/`Position`；`Node{kind, children, position, extra}`；`strip_html`/`inline_text(&[Node])` | 更多强类型视图按 R2-2/R2-3/R2-4 消费方需要再加 |
| `blocks.rs` | `blocks.ts` + `parse.ts::scan` | `BlockKind` 11 值、`BlockAttrs`、`BlockInfo`；`scan_blocks` 从 mdast 扫描（容器 `depth`、`list`/`listItem`/`table`/`code`/`html`/`mathBlock`/`frontmatter` attrs） | —（R2-1 已对齐 25 例 `blocks`） |
| `parse.rs` | `parse.ts` | `markdown` 1.0.0（wooorm/markdown-rs，与旧 remark/micromark 同规范）+ 语义补齐：UTF-16 位置、remark null 字段、remark-math `data`、行内 HTML 平衡元素合并、`==高亮==`/`^上标^`/`~下标~`、未闭合 HTML 合并、图片宽度 `=W` 拼接；`parse_document` → `ParsedDocument` | 旧仓跨节点/嵌套的 highlight/上下标语义、图片宽度完整解码、YAML 全量语义（R2-2 视差分再补） |
| `outline.rs` | `outline.ts` | `heading_ids`（`from` → id）、`build_outline`（mdast 递归含容器内标题；层级归一化/空标题占位/纯标点兜底/重复 `-1/-2`） | github-slugger 完整 Unicode 口径（R2-2/R2-3 差分暴露再补） |
| `slug.rs`（私有） | `github-slugger@2.0.0` | 小写/空格→`-`/仅保留字母数字 `- _`/去重 | 与 github-slugger 逐例差分（R2-3） |
| `toc.rs` | 导出 `[TOC]` 的数据半边 | `build_toc`/`collect_toc_blocks`/`is_toc_node`（顶层段落源码切片 trim 后大小写不敏感 `[TOC]`；转义不算；`has_nav()` = 有 `[TOC]` 块且大纲非空） | `toc` 差分 25 例 0 diff（含 `[TOC]` 用例 2 个）；nav HTML 归 `crates/export`（R2-4） |
| `search.rs` | `search.ts` | **target-based 匹配半边** `search_targets(&[SearchTarget], query, &FindOptions) -> SearchResult`（`SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult`/`FindOptions` 与 TS 同形；`kind` kebab-case；`rendered*` 为 UTF-16 下标；`word`/多行锚点/`mapToSource` 对齐旧仓）；`escape_regex`；`collectSearchTargets` **不迁 Rust**（留 TS），`search` 快照的 targets 由 TS 生成 | `search` 快照 25 例 × 7 查询 0 diff（hits 82 / invalid 25）；`regex 1.13.2`（根 `Cargo.toml` 由 rust-host 落 `694db25`） |
| `footnotes.rs` | `footnotes.ts` | **AST 路线 `build_footnotes(&Document, Option<&str>)`**（主交付：定义取 `footnoteDefinition` 子节点范围；给 `text` 时引用走文本扫描 + 定义块遮蔽豁免；告警收进 `warnings`）+ 文本路线 `build_footnotes_from_text`/`scan_footnote_refs`（双边原语核验）；serde camelCase（`contentFrom`/`keptFrom`） | `footnotes` 快照 `ast`+`text` 两路线 25/25 0 diff；行内 HTML 元素遮蔽 / Unicode 空白 label 见 §5.2.2 已知限制 |
| `frontmatter.rs` | `frontmatter.ts` | `parse_front_matter`（`from/to/value/close` + **`valid`/`error`/`data`**，最小 YAML 子集）；`mask_front_matter` | YAML 全量语义（错误文案仅未闭合流式序列复刻旧 `yaml` 库；R2-2 评估正式 YAML 依赖） |
| `links.rs` | `links.ts` | **AST 路线 `collect_link_definitions(&Document)`/`build_link_references(&Document)`**（含块引用/列表内定义、重复首个胜）；`normalize_link_label` 含 NFC；`unescape_markdown_text`/`decode_character_reference` 含 HTML 实体；文本级 `*_from_text` 保留为双边原语 | `links` 快照 25/25 0 diff；`primitives` 向量 10+8 全过；`unicode-normalization 0.1.26` / `html-escape 0.3.1`（根 `Cargo.toml` 由 rust-host 落 `0054b1c`） |

**R2-1 已删除**：`table.rs`（`split_table_row`/`is_table_delimiter_row`/`parse_table_source` —— 编辑期 helper 留 TS，Rust 无生产消费者；ADR-0003 D4）、`parse_fragment`（编辑期 helper 留 TS）、`tests/oracle_diff_smoke.rs`（被 `tests/oracle_diff.rs` 取代）。
旧仓里仍**未建**的模块（归后续票）：`math.ts`、`html.ts`、`regions.ts`、`char-ref.ts`、`highlight.ts`（remark 插件语义已在 `parse.rs` 内复刻，未单独建模块）、`html-to-markdown.ts`、`supersub.ts`（同上）、`micromark-shim.ts`、`image-width.ts`（拼接已在 `parse.rs` 内）。

## 3. M0 骨架的边界（不做什么）

- **不是** 1.12.2 行为等价实现：解析器只覆盖文档骨架，行内规则是子集；所有模块文档头都写了
  「M0 范围」与「已知限制」。
- 不新增 crates 依赖：只用 workspace 已有的 `serde`/`serde_json`（`serde_json` 只用于
  `SearchResult::to_json`）；pulldown-cmark/regex 在 M2 接入（已实测可达，见 §6）。
- 不做性能承诺：旧仓「10k 行 <150ms」之类性能测试不属 M0；M2 换解析器后另立基线。

## 4. 测试

`cargo test -p fye-md-core`（2026-12-22 R2-3 读数）：
- **lib 单元测试 87 passed / 0 failed**；`tests/oracle_diff.rs`：**7 passed / 0 ignored**；
  0 doc-test；合计 94 收集、94 passed、0 ignored。
- oracle 差分：**`parse` 25/25 0 diff**、**`outline` 25/25 0 diff**、**`links` 25/25 0 diff**、
  **`footnotes` 25/25 0 diff**（`ast` + `text` 两路线）、**`primitives` 向量全过**（normalize 10 + unescape 8）、
  **`toc` 25/25 0 diff**（含 `[TOC]` 用例 2 个）、**`search` 25/25 0 diff**（25 例 × 7 查询 = 175 条，hits 82 / invalid 25）；
  `known-deviations.json` **0 条**（默认空）。
- 单元测试：`text`（UTF-16/换行）、`blocks`（JSON 契约 + 扫描）、`ast`（mdast 序列化）、
  `parse`（空文档/标题/行内/CRLF/BOM/frontmatter 遮蔽/行内 HTML 合并/highlight 上下标/图片宽度/
  未闭合 details 合并/GFM 表格/容器 depth/脚注与引用式链接节点/代码块 fenced 判定/数学节点/坏 YAML/
  setext vs hr）、`outline`（旧仓 `outline.test.ts` 口径 + 容器内标题）、`toc`、`search`、
  `footnotes`（文本路线）、`frontmatter`（块界/遮蔽/BOM/CRLF/YAML `valid`/`data`/`error`）、
  `links`（归一化/重复/围栏）。

## 5. M2 计划（R2-1..R2-6）

> 方案全文：[`docs/oracle-diff.md`](docs/oracle-diff.md)（数据格式、夹具、运行方式、0 diff 判定、各 kind 形状、
> 拆票契约与风险）；ADR-0003 评审与 helper 清单：[`docs/adr/0003-review-rust-core.md`](../../docs/adr/0003-review-rust-core.md)。
> **R2 期间 TS 基线不删**：`packages/markdown-core`/`packages/export` 同时是 oracle 载体（生成器要用），
> R2-1..R2-4 只切生产调用点到 Rust；R2-5 全量差分 0 后再裁剪为「瘦 helper 子集 + 删整篇解析/导出」。
> `parse_fragment`/`table.rs`/`search.rs` 的 M0 接口按 ADR-0003 评审草案 §2.D4 在 R2-1 删除/改匹配半边。

### 5.1 oracle 差分（已落原型，R2-1 起扩全量）

- 旧 TS core 作 oracle：生成器 `crates/md-core/tests/oracle/gen.oracle.test.ts`（+ `crates/export/tests/oracle/gen.oracle.test.ts`）
  产规范 JSON 快照到 `crates/md-core/tests/oracle/snapshots/{inputs,parse,outline,links,footnotes,search,primitives}` 与
  `crates/export/tests/oracle/snapshots/export`；Rust 测试读快照对比，**不调 Node**。
- 当前原型：25 例（11 夹具 + 14 合成 CRLF/BOM/混合换行/空文档等）× 7 类 + primitives = 151 个 md-core 快照 + 25 个 export 快照；
  两次生成 176 文件逐字节一致（见 §6.5）。
- 冒烟：`crates/md-core/tests/oracle_diff_smoke.rs` 只对 `fixture-basic` 的 M0 已建模子集做结构对照（2 passed；
  `known_gaps=["[UNMODELED_NODE:html]"]`），**不是对齐证明**。
- 0 diff 判定：`expected` 与 Rust 输出 `serde_json::Value` 深比较（对象键序无关、数组顺序敏感、数字按数值）；
  差异只能修 Rust 或进 `known-deviations.json`（默认空，需 Lead/Architect 评审），无第三种「跳过」。

### 5.2 M2 拆票输入/输出契约与风险

| 票 | 输入（依赖） | 输出（交付） | 验收（oracle） | 主要风险 |
|---|---|---|---|---|
| **R2-1** parse/AST | `parse` 25 例快照（[oracle-diff.md](docs/oracle-diff.md) §7.1）；pulldown-cmark 0.13.6（已实测可达）或自研管线 | `parse_document` 返回 `ParsedDocument { ast, blocks, version, text, frontMatter }`；AST JSON 与 TS 同形（含 position/data）；`tests/oracle_diff.rs` | `parse` 25 例 **0 diff**（含 CRLF/BOM/混合换行/无尾换行）；冒烟保留 | remark/micromark 与 pulldown-cmark 语义差（highlight/supersub 自定义节点、math `data`、未闭合 HTML 合并、图片宽度 splice、position 逐节点）；先做 1 个夹具再扩 |
| **R2-2** 块模型/链接/脚注/frontmatter | `parse.blocks` + `links`/`footnotes` 快照 + `primitives` 向量 | 全量 `blocks`（嵌套 `depth`/容器块）；AST 路线 links/footnotes；frontmatter YAML `valid`/`data`/`error`；NFC 与 HTML 实体解码 | `blocks`+`links`+`footnotes`+`primitives` **0 diff**；`all-syntax` 夹具 | YAML 库差异（TS `yaml 2.9.1` vs Rust 候选**未实测**）；NFC（`unicode-normalization` 未实测）；HTML 实体表选型；块扫描 from/to 口径；github-slugger 完整规则 |
| **R2-3** outline/TOC/搜索匹配 | `outline`/`search` 快照（§7.2/§7.5） | `outline`/`heading_ids`/`toc` 与 TS 0 diff；`search` 匹配半边（targets JSON → `SearchResult`）；`collectSearchTargets` 不迁 Rust；`crates/outline` 不建（先落 `fye-md-core`） | `outline` 25 例 + `search` 25 例 × 7 查询 **0 diff**；重名/中文/空标题 | github-slugger 完整规则；targets 输入由 TS 生成；性能基线（R2-6） |
| **R2-4** export AST→HTML/资源内联/CSP | `export` 25 例 + 固定 profile（§7.7）；生产路径裁决（crate-boundaries §5.7）；`copy-as-html.ts` 调用点 | `fye-export` AST→HTML/CSP/资源内联/打印；Tier 1 与 TS 0 diff；Tier 2 按 R2-4 裁定 | export 25 例（Tier 1）**0 diff**；零脚本/CSP 字面量；导出样例 diff 0 | widget 渲染（KaTeX/Mermaid/Shiki）TS 保留 vs Rust 自包含；CSS/theme token 归属；HTML 块白名单；TS export 与 Rust export 不能双轨进生产 |
| **R2-5** 全量差分/属性测试 | 全部快照 + `known-deviations.json` + 夹具；R2-1..R2-4 完成 | 全量 `oracle_diff.rs`、白名单审计、属性测试、CRLF/BOM 夹具 | 全 kind **0 diff**；白名单逐条有据；不跳过；`cargo test --workspace` 绿 | 生成器/快照维护；快照体积（当前 1.3 MB/176 文件）；基线依赖漂移；属性测试与 oracle 重复 |
| **R2-6** 性能不退化 + alpha.1 | 性能基线（旧仓 10k 行口径、P0 门）；R2 完成证据 | 解析/大纲/搜索/导出耗时基线；2.0.0-alpha.1 读数；TS core 退场核对 | 整篇解析/导出/搜索/索引无 TS core（helper 允许，ADR-0003）；性能不退化；P0 门真机 | P0 真机（锋哥）；Rust 侧性能 M2 才测；helper 长期维护成本 |

**跨票依赖**：`oracle_diff.rs` 共用 `tests/support`（结构比较 + diff 报告 + 白名单读取）在 R2-1 落地；R2-5 做全量收口与白名单审计。
**性能**：解析器切换后按旧仓口径建 10k 行基线；P0 门由锋哥真机判定，容器读数只做不退化对照。

### 5.2.1 R2-1 完成读数（2026-12-22）

- 解析器 = `markdown` **1.0.0**（features `serde`；依赖 `unicode-id` 0.3.7；根 `Cargo.toml` 由 rust-host 落 `e8af24b`，crate 用 `markdown.workspace = true`；`Cargo.lock` 由 rust-host 收口）。
- `parse` 快照 **25/25 0 diff**（11 夹具 + 14 合成：CRLF/BOM/混合换行/无尾换行/坏 YAML/未闭合围栏/setext vs hr/实体/嵌套/Unicode/图片宽度）。
- `outline` 快照 **25/25 0 diff**（含 `headingIds` 键序与重名/空标题/容器内标题/中文 slug）。
- `known-deviations.json`：**0 条**（未放宽任何差异）。
- 进度测试（`#[ignore]`，不入 R2-1 门禁；`cargo test -p fye-md-core --test oracle_diff -- --ignored` 可看）：`primitives`（NFC/HTML 实体待接）、`links`（AST 路线待 R2-2）、`footnotes`（AST 路线待 R2-2）、`search`（target-based 匹配半边待 R2-3）。
- 差分支撑：`crates/md-core/tests/support/mod.rs`（结构深比较 + 数字按数值 + diff 路径 + 白名单 `ticket`+`approvedBy` 校验 + 实际输出写 `target/oracle-actual/`）。
- 已知限制（R2-1）：highlight/上下标仅单 text 节点内匹配（旧仓跨节点/嵌套语义未全复刻，当前夹具均命中）；图片宽度解码仅反斜杠转义 + 常见实体；YAML 为最小子集（错误文案仅未闭合流式序列复刻旧 `yaml` 库）；`search.rs` 仍 M0 源码级接口（R2-3 改匹配半边）。

### 5.2.2 R2-2 完成读数（2026-12-22）

- **links（AST 路线）**：`collect_link_definitions(&Document)` + `build_link_references(&Document)`；
  定义含块引用/列表内（`all-syntax` 4 条定义 + 4 个索引 key：`FULL`/`IMG`/`折叠引用`/`简短引用`）；
  `title:null` 不带 `title` 字段；重复首个胜保留 `duplicates`；`links` 25/25 0 diff。
- **footnotes（AST + text 两路线）**：`build_footnotes(&Document, Some(source))` 对快照 `ast`、
  `build_footnotes_from_text(source)` 对快照 `text`，25/25 0 diff；定义块 `contentFrom/contentTo` 取首/末子节点；
  告警 `duplicate`（含 `keptFrom`）/`missing`/`unreferenced` 顺序与旧仓一致；serde camelCase。
- **primitives**：`normalize_link_label` 含 NFC（组合字符与预组字符同 key）、`unescape_markdown_text` 含反斜杠 ASCII 标点
  + 字符引用（`&amp;`/`&#x1F600;`/`&#128;`/`&#0;`→U+FFFD，未知 `&nope;` 原样保留）；
  `decode_character_reference` 对齐旧 `char-ref.ts`（C1 映射/代理区/0→U+FFFD）；向量 10+8 全过。
  依赖：`unicode-normalization 0.1.26`（→ `tinyvec 1.13.3`）、`html-escape 0.3.1`
  （根 `Cargo.toml`/`Cargo.lock` 由 rust-host 落 `0054b1c`，crate 用 `*.workspace = true`）。
- **parse 的 blocks/table/frontmatter**：R2-1 已 25/25（`blocks` 含容器 `depth`、`table` 的 `align`/`columns`、
  `frontmatter` 的 `valid`/`data`/`error`）；R2-2 无新增差异；`table.rs` 仍按 ADR-0003 D4 删除（表格源码
  helper 留 TS；AST 表格节点/块/导出渲染由 parse/export 承担）。
- **门禁**：`cargo fmt -p fye-md-core -- --check` EXIT 0；`cargo clippy -p fye-md-core --all-targets -- -D warnings`
  EXIT 0；`cargo test -p fye-md-core` EXIT 0（lib 89 + oracle_diff 5 passed / 1 ignored）。
- **已知限制（R2-2 仍留）**：脚注文本扫描未做行内 HTML 元素内容遮蔽 / Unicode 空白 label（`footnotes.ts`
  `inlineHtmlMaskRanges`/`\s` 口径；当前 25 例未暴露差异）；`links` 文本级 `*_from_text` 仅双边原语（AST 路线
  为主交付）；`search` 仍 M0（R2-3 改 target-based 匹配半边）；`normalizeLinkLabel` 的 JS/Rust 大小写折叠
  极端字符（如 `İ`）未逐例验证。
- **未验证**：`search` 匹配半边（R2-3）；`crates/export` 端到端（R2-4 / rust-core-2，基于新 AST 复跑）；
  `footnotes` 行内 HTML 遮蔽的边界夹具（R2-5 可补）。

### 5.2.3 R2-3 完成读数（2026-12-22）

- **outline**：R2-1 已 25/25 0 diff（`build_outline` + `heading_ids`；含容器内标题、重名/空标题/中文 slug）。
- **toc 数据半边**：`build_toc(&Document, text)`/`collect_toc_blocks(&Document, text)` 对 25 例：
  顶层段落源码切片 trim 后大小写不敏感 `[TOC]`（转义 `\[TOC\]` 不算；容器内/围栏内不算）；
  `has_nav()` = 有 `[TOC]` 块且大纲非空；含 `[TOC]` 用例 2 个（all-syntax / all-syntax.min）均 0 diff。
  注：`toc` 无生成器快照，测试按旧规则从 `inputs` 现算期望（`toc_expected`），不改快照目录。
- **search 匹配半边**：`search_targets(&[SearchTarget], query, &FindOptions) -> SearchResult`；
  `SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult`/`FindOptions` 与 TS 同形（camelCase、`kind` kebab-case、
  `rendered*` 为 UTF-16 下标）；空查询/非法正则（`invalid`）/`word` 边界（手动判前后 `[A-Za-z0-9_]`）/多行锚点
  `^` `$` / `.` 不跨换行 / `mapToSource`（长度一致线性映射、不一致 `indexOf` 定位、定位不到放弃）/
  `dom-only` 跳过 / 按 `sourceFrom` 升序 —— 对快照 `expected.targets` + 7 查询集 **25 例 × 7 查询 = 175 条 0 diff**
  （hits 82，invalid 25）。`collectSearchTargets` **不迁 Rust**（targets 由 TS 生成进快照）。
  依赖：`regex 1.13.2`（根 `Cargo.toml` 由 rust-host 落 `694db25`，crate 用 `regex.workspace = true`）。
- **门禁**：`cargo fmt -p fye-md-core -- --check` EXIT 0；`cargo clippy -p fye-md-core --all-targets -- -D warnings`
  EXIT 0；`cargo test -p fye-md-core` EXIT 0（lib 87 + oracle_diff 7 passed / 0 ignored）。
- **已知限制**：正则引擎为 Rust `regex`（非 JS RegExp）：JS 特有语法（反向引用/lookaround/命名组细节）不保证同义，
  当前 25 例查询集未暴露；`search` 仅匹配半边（跨文件遍历/取消/generation 归 R4-2 `crates/search`）；
  `toc` 的 nav HTML 与导出归 R2-4（rust-core-2，已 25/25）；性能基线归 R2-6。

#
### 5.2.4 R2-5 完成读数（2026-12-22）

- **边界夹具**：`tests/fixtures/markdown/edge-*.md` 9 个（empty / mixed-eol / cjk-emoji / deep-nesting / bad-frontmatter / unclosed-fence / html-blocks / table-footnotes-links / crlf）；来源与用途见 `tests/fixtures/README.md`。
- **oracle 快照**：25 → **34 例**（md-core 5 kind + export 各 34；`inputs` 34）；快照由旧 TS 基线生成器重生成，未手改。
- **全 kind 0 diff**：parse 34/34、outline 34/34、links 34/34、footnotes 34/34（ast+text）、toc 34/34、search 34×7=238 条；`known-deviations.json` 0 条。
- **属性测试**：`tests/property.rs` 3 条（确定性 xorshift64* 生成器 `tests/support/prop.rs`，无新增依赖）：120 篇随机文档（LF/CRLF/Mixed + BOM + frontmatter）位置/块/outline/links/footnotes/toc 不变量；40 篇确定性 + 边界/大文档（300 节）；`known-deviations` 空 + 校验负例（缺 ticket/approvedBy/空 reason/schemaVersion≠1 等）。
- **测试数**：`cargo test -p fye-md-core` → lib 87 + oracle_diff 7 + property 3 = **97 passed**；workspace **223 passed / 0 failed / 0 ignored**（feiye-app 17、export 38+9+1、host 23、ipc 38、md-core 87+7+3）。
- **门禁**：`cargo fmt --all -- --check` EXIT 0；`cargo clippy --workspace --all-targets -- -D warnings` EXIT 0。
- **TS 基线**：不裁剪（Architect 裁定 `328f34e`；裁剪延后 M3/M4 另票 R3-11/R4-6）。
- 说明：R2-5 由 Rust Core 起头（9 个 edge 夹具/快照/parse+frontmatter 修正/support/prop 生成器），其中途中断后由 Lead 收口（补 property 测试、修 34 例断言、fmt/clippy/全量门禁）；提交 `030ae8b`。

## 5.3 评审裁定（Architect 2026-12-21；合入文本以 `docs/adr/0003-sync-helpers-boundary.md` 为准）

Architect 已复核本评审草案列出的关键事实并裁定：**采纳 §4 全部建议（D8 不预设除外）**；ADR-0003 的合入
（Decision 2/3/4/5/7 + Consequences + 状态转 Accepted）与 `docs/adr/README.md`/`crate-boundaries.md` 同步由 Architect 落；
`docs/adr/0003-review-rust-core.md` 保留作过程档。要点：

| 项 | 裁定 |
|---|---|
| helper 目录归属 | **R2 期间保留 `packages/markdown-core` 整包（oracle 载体）**；R2-5 收口裁剪为瘦 helper 子集；改名 `packages/md-edit-helpers` 另立小票 |
| 类型单源 | TS 单源 + Rust 镜像；**AST JSON 形状契约源 = oracle 快照**（`crates/md-core/tests/oracle/snapshots/parse`）；`ParsedDocument.frontMatter` 补进 Rust 镜像；`data`（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）默认纳入镜像，不纳入须逐条进 `known-deviations.json` |
| 差分目录归属 | **`crates/md-core/tests/oracle/**`、`crates/export/tests/oracle/**`**（Rust Core 写区）；输入夹具仍 QA `tests/fixtures/**`；**不新建 `tests/oracle/**` 写区**（无需改 `AGENTS.md`） |
| D2 调用点清单 | 删「唯一」；保留调用点：`find.ts`、`anchor-link.ts`、`copy-as-html.ts`（随 R2-4）、`host/outline.ts`（随 R2-3 删）、`packages/export` 生产路径（随 R2-4 删） |
| D3 补漏 | 除草案列项外，Architect 补：`export/render-document.ts` 取 `buildFootnotes`/`buildOutline`/`headingIds`/`normalizeLinkLabel`（R2-4 前保留）；`parse.ts` 自身用 `normalizeLinkLabel` 属**内部使用**（双边原语），非 TS helper 消费点 |
| D4（Rust 不复制 helper） | R2-1 删 `parse_fragment` + `table.rs`（或降私有）；`search.rs` 改 target-based 匹配半边；双边原语在 Rust 内部实现、以 oracle 向量/快照钉住 |
| 搜索口径 | Rust 只承接匹配半边（`compileMatcher`/`searchTargets` 语义）；`collectSearchTargets` 不迁 Rust；R2-3 票面按此写清（Lead 落票） |
| `crates/outline` | **M2 不建**，先落 `fye-md-core::outline`/`toc`，M4 再拆；R2-3 票面写区保持 `crates/md-core/**` |
| TS 基线时序 | **R2 期间不裁剪/不删 TS 基线**；R2-5 全绿后一次裁剪为瘦 helper 子集 |
| export 生产路径 / Tier 2 | **不预设**，由 R2-4 spec 裁定；`copy-as-html.ts` 随该裁决；**Tier 1 profile（fake 渲染器）本轮冻结** |
| 白名单 | `known-deviations.json` 默认 `[]`；新增条目需 `ticket` + `approvedBy`（Architect/Lead 评审）；R2-1 若发现 remark 与 pulldown-cmark 的不可消除差异，逐条报 Architect 裁定，不许默认豁免 |

## 6. 工具链验证（R0-3 实测，2026-12-21，dsh Pod）

环境：Linux x86_64 容器，无 DISPLAY/GTK/webkit2gtk；`source scripts/rust-env.sh`
（`CARGO_HOME=../.cargo`、`RUSTUP_HOME=../.rustup`）。

### 6.1 工具链版本

| 项 | 读数 |
|---|---|
| `rustc --version` | `rustc 1.100.1 (20ddd0171 2026-11-25)` |
| `cargo --version` | `cargo 1.100.1 (3acc79c0c 2026-11-05)` |
| `rustfmt --version` | `rustfmt 1.11.0-stable (20ddd01716 2026-11-25)` |
| `cargo clippy --version` | `clippy 0.1.100 (20ddd01716 2026-11-25)` |
| `rustup --version` | `rustup 1.29.4 (373310ae7 2026-12-15)` |

### 6.2 crates 拉取实测

方法：在 `/tmp/r0-3-probe/<name>` 建**独立临时 crate**（`[workspace]` 隔离，不动 `feiye-rs`
的 `Cargo.toml`/`Cargo.lock`），`cargo add` → `cargo fetch` → `cargo metadata`；计时为
`date +%s%3N` 差值（含网络波动）。直连 = `index.crates.io`；镜像 = `sparse+https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/`
（通过临时 `--config` 文件，未改仓库配置）。

| crate | 版本（实测解析） | 路径 | 结果 | 耗时 / 备注 |
|---|---|---|---|---|
| `pulldown-cmark` | 0.13.6 | 直连 | add=0 / fetch=0 / metadata=0 | add 7.1s；fetch 28.6s；8 包（含 getopts/unicase/bitflags/unicode-width/escape） |
| `regex` | 1.13.2 | 直连 | add=0 / fetch=0 / metadata=0 | add 26.1s；fetch 39.8s；6 包 |
| `notify` | 9.0.1 | 直连 | add=0 / fetch=0 / metadata=0 | add 83.9s；fetch **586.7s**（期间 SSL eof/502 重试多次，最终成功）；22 包（含 windows-sys/objc2 跨平台包）；定向 `--target x86_64-unknown-linux-gnu` 可减包，**未测** |
| `ureq` | 3.6.0 | 直连 | add 成功；**默认 features fetch 未完成** | 默认 features 含 `_aws-lc-rs`，fetch 卡在慢网；`cargo metadata --offline` 解析出 51 包，随后报 `failed to download aws-lc-rs v1.20.0` |
| `ureq`（`default-features = false`，无 TLS） | 3.6.0 | 清华镜像 | metadata=0 / fetch=0 | metadata 43.9s（11 包）；`cargo fetch --target x86_64-unknown-linux-gnu` 13.7s；**HTTPS/TLS 特性未验证**（产品远程图需 HTTPS，R2-4 前需补测带 TLS 的特性组合） |
| `reqwest` | 0.12.28（`"0.12"`）/ 0.13.5（`"*"`） | 直连超时；镜像 | 镜像 metadata 解析成功；**fetch 未完成** | 直连 `cargo metadata` 超时（离线解析报 `no matching package named language-tags`，索引未拉全）；合并探针（ureq+reqwest+tauri+tauri-build）在镜像下 150s 超时前已落 `Cargo.lock`（437 包，含 reqwest 0.12.28/0.13.5），下载未跑完 |
| `tauri` | **2.13.1**（镜像最新）；工作区 `Cargo.lock` 为 2.11.6（rust-host 落） | 直连超时；镜像 | 镜像 metadata 解析成功；**全量 fetch 未完成** | 直连 `cargo metadata --offline` 报 `no matching package named unic-ucd-ident`（索引未拉全）；合并探针 437 包 lock 已落（含 tauri 2.13.1）；**全量 `cargo fetch` 未完成**（Pod 代理约 25–50 KB/s，全树抓不完）；**GUI 编译验证：待 Windows/macOS runner** |
| `tauri-build` | **2.8.1**（镜像最新） | 镜像 | 镜像 metadata 解析成功 | 同上合并探针（含 tauri-build 2.8.1）；直连离线解析报 `redox_users` 缺失 |

> 说明：`tauri` 单独探针（`tauri = "2"`，镜像 metadata，240s 上限）在收尾时仍未返回，已停止；
> 本探针的 tauri 2 解析证据来自**合并探针**（ureq + reqwest 0.12 + tauri + tauri-build，437 包
> `Cargo.lock` 已落、含 tauri 2.13.1 / tauri-build 2.8.1 / reqwest 0.12.28、0.13.5，150s 超时前仍在下载）。
> **交叉引用（rust-host R0-4 独立实测，USTC 镜像）**：`cargo metadata` 解析成功 —— tauri **2.11.6** /
> tauri-build **2.6.3** / wry 0.55.1 / tao 0.35.3，工作区 `Cargo.lock` **425 包**（source 保持 canonical
> crates.io）；全量 `cargo fetch` 按 lead 令停止（停时镜像 cache 248/425），未拉完、不声称完成。
> 两处版本差异来自镜像索引快照/时间不同（本探针 05:1x 取到 2.13.1，rust-host 早先取到 2.11.6 并落工作区 lock）；
> 以工作区 `Cargo.lock` 的 2.11.6 为当前锁定版本。`cargo fetch --offline` 在 index cache 不全时仍会报缺包，
> 需加同样的 mirror `--config`（或在线）。

要点：

- **可达**：`pulldown-cmark`、`regex`、`notify` 直连 `crates.io` fetch 成功；`ureq`/`reqwest`/
  `tauri`/`tauri-build` 通过**清华 sparse 镜像** `cargo metadata` 解析成功并生成 `Cargo.lock`。
- **直连慢**：Pod 代理对 `index.crates.io`/crate 下载约 25–50 KB/s，大依赖树（合并探针 437 包）
  在 150s 内只能消化约 100 个 crate；`cargo metadata --offline` 在索引未全时失败属预期，不代表 crate 不可达。
- **镜像可用**：`https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/`、`https://mirrors.ustc.edu.cn/crates.io-index/`、
  `https://rsproxy.cn/index/`、`https://index.crates.io/` 的 `config.json` 均 200（curl 0.1–1.1s）。
- **tauri 2**：最短路径证明 = `cargo metadata`（解析依赖图 + 生成 lock）；全量 `cargo fetch`
  与 GUI 编译**不在此 Pod 已验证**（无 webkit2gtk/GTK/root）。工作区 `src-tauri` 用
  `cfg(windows/macos)` 门控 tauri 依赖（Rust Host/Platform 落），Linux 只编占位。
- 探针脚本与原始日志：`/tmp/r0-3-probe/results.log`、`/tmp/r0-3-probe4.log`（Pod 临时目录，不随仓库提交）。

### 6.3 门禁读数（本次实测）

| 命令 | EXIT | 读数 |
|---|---|---|
| `cargo fmt --all -- --check` | 0 | 全 workspace 通过（2026-12-21 05:15 UTC 读数） |
| `cargo test -p fye-md-core -p fye-export`（清华镜像 config，`CARGO_TARGET_DIR=/tmp/r0-3-target`） | 0 | md-core 87 passed / 0 failed；export 5 passed / 0 failed；doc-test 0 |
| `cargo clippy -p fye-md-core -p fye-export --all-targets -- -D warnings`（同上） | 0 | 无 warning |
| `cargo test --workspace`（清华镜像 config，`CARGO_TARGET_DIR=/tmp/r0-3-target-ws`） | 0 | **155 passed / 0 failed**：feiye-app 2、export 5、host 23、ipc 38、md-core 87；doc-test 0；136.5s |
| `cargo clippy --workspace --all-targets -- -D warnings`（同上） | 0 | 无 warning；30.5s |

> 注：以上 workspace 读数在 2026-12-21 05:2x UTC、根 `Cargo.lock` 已由 rust-host 更新为含
> tauri 2.11.6 全树之后测得；**使用清华镜像 config**（直连 `crates.io` 在本 Pod 慢/超时）。
> `cargo test --workspace` 在 Pod 里只编 Linux 侧（tauri 依赖被 `cfg(windows/macos)` 门控）。

### 6.4 Pod 环境说明（如实记录）

- 根 `Cargo.lock` 更新前（rust-host 加 tauri 依赖、尚未落 lock），`cargo test -p fye-md-core`
  曾长时间等 `Cargo.lock`/index 锁；本 Pod 改用独立 `CARGO_TARGET_DIR` + 独立临时副本
  先拿读数（86/87 与 5 个测试），lock 落定后补跑 workspace 门禁（见 §6.3）。
- 共享 `target/` 被多个成员并发写入，曾出现旧产物残留 `E0460 itoa` / `libserde_json.rlib`
  缺失；`/tmp/r0-3-target*` 是干净独立 target，**不是 crate 代码问题**。
- 离线解析：根 `Cargo.lock` 含 tauri 全树后，`cargo test --offline` 报
  `no matching package named web-sys`（crates.io 索引缓存缺包）；带镜像 config 正常。
- `cargo metadata` 在本 Pod 的 cargo 1.100 下也会触发部分 crate 下载（观察到 `Downloaded` 行），
  因此大依赖树的 metadata 也可能慢/超时；`--offline` 只适合索引与缓存齐全时。
- 未验证项：Windows/macOS 目标上 tauri 2 编译；`pulldown-cmark`/`regex` 实际接入后的行为；
  `notify` 定向 fetch 耗时；`reqwest`/`tauri` 全量 fetch 耗时；`ureq` 带 TLS 特性。

### 6.5 R2-1 前置（oracle 差分原型）实测读数（2026-12-21，dsh Pod）

| 项 | 读数 |
|---|---|
| 工具 | Node v24.21.0、pnpm 11.25.0、vitest 5.1.0（根 devDependencies） |
| 生成器命令 | `pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts` → **EXIT=0**；2 生成器 test 通过；25 例 × 7 类 + primitives = **151** md-core 快照 + **25** export 快照 = **176** JSON；约 10.7–15.9s |
| 快照体积 | md-core `1.1 MB`（151 文件；最大 `parse/fixture-markdown-all-syntax.json` 179 KB）；export `228 KB`（25 文件） |
| 确定性 | 连续两次生成后 176 文件 sha256 **逐字节一致**；无时间戳/随机数/环境路径 |
| 冒烟测试 | `cargo test -p fye-md-core --test oracle_diff_smoke`（镜像 config + `CARGO_TARGET_DIR=/tmp/r2-1-target`）→ **2 passed / 0 failed**；`fixture-basic`：`compared=5 ts_blocks=6 rust_blocks=6 known_gaps=["[UNMODELED_NODE:html]"] mismatches=[]` |
| 已知缺口 | `fixture-basic` 的 TS `html` 块（M0 无 HTML 块）→ R2-1 补齐；其余已建模节点按块 `from` 对齐后结构相等 |
| 未验证 | 全量 Rust 对齐（R2-1..R2-4）；export Tier 2（真实 KaTeX/Shiki/Mermaid、CSS/主题 token）；Rust YAML/NFC/HTML 实体依赖选型；属性测试（R2-5） |

## 7. 写区与提交

- 写区：`crates/md-core/**`、`crates/export/**`、`docs/adr/**`（仅草案）；不改根 `Cargo.toml`/`Cargo.lock`（由 Rust Host/Platform 落）。
- 票：R0-3（M0 骨架）、R2-1 前置（oracle 方案 + ADR-0003 评审草案）、**R2-1（parse/AST 对齐，已落）**、**R2-2（块模型/链接/脚注/frontmatter 对齐，已落）**、**R2-3（TOC + 搜索匹配半边，已落）**、R2-4（export，Rust Core 2 已落）/R2-5/R2-6（M2 收口）。
