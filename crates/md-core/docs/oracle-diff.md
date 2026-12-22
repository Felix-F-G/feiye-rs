# oracle 差分方案：旧 TS core 作 oracle，Rust `fye-md-core`/`fye-export` 对齐到 0 diff

> 票：R2-1 前置（task-12）；落地：R2-1（parse/AST）、R2-2（块模型/链接/脚注/表格/frontmatter）、
> R2-3（outline/TOC/搜索匹配）、R2-4（export）、R2-5（全量差分与属性测试）
> 写区：`crates/md-core/**`、`crates/export/**`（Rust Core）
> 状态：**方案定稿（前置）；原型已实测**（生成器 + 快照 + 冒烟测试，见 §10）；全量对齐归 R2-1..R2-4。
> 相关：[ADR-0003 评审草案](../../../docs/adr/0003-review-rust-core.md)、[ADR-0003](../../../docs/adr/0003-sync-helpers-boundary.md)、
> [crate-boundaries §5.7/§5.8](../../../docs/architecture/crate-boundaries.md)

## 1. 目标与范围

**目标**：用旧 TS 基线（R1-9 迁入的 `packages/markdown-core`、`packages/export`，行为 = 旧仓 1.12.2 @ `ff6d0453`）
作 oracle，把 Rust `fye-md-core`/`fye-export` 的整篇解析/AST/块模型/大纲/TOC/搜索匹配/导出 HTML
钉到 **0 diff**；差异只能显式登记，不能静默跳过。

**范围**（按 ADR-0003 的 A 方案）：

| 迁 Rust（oracle 对比） | 留 TS（编辑期同步 helper，**不**做 Rust 镜像） |
|---|---|
| `parseDocument` 的 AST/块模型/frontMatter | `parseFragment` / `parseFragmentWithReferences` |
| `buildOutline` / `headingIds` / TOC 数据 | `scanInlineMath` / `mathBlockTex` / `isMathBlockSource` / `splitMathSegments` |
| `buildLinkReferences(ast)` / `collectLinkDefinitions(ast)` | `normalizeLinkLabel` / `unescapeMarkdownText` 的**编辑期调用**（Rust 内部仍要实现同语义原语，见 §7.4） |
| `buildFootnotes(ast, { text })` | `buildFootnotesFromText` / `scanFootnoteRefs` 的**编辑期调用** |
| 匹配半边（`compileMatcher`/`searchTargets` 语义，供 R4-2 `crates/search` 复用） | `collectSearchTargets` / `searchTargets` / `compileMatcher` 的**编辑期调用** |
| `exportHtml`/`renderDocument` 的 AST→HTML/CSP/资源内联（R2-4 裁定生产路径） | widget 渲染（KaTeX/Mermaid/Shiki/DOMPurify，TS 保留）、`parseTableSource`/`performTableSurgery`/`locateTableCell`、`lines`/`scanFenceRanges`/`imageWidthOf`/`serializeImage` 等 |

逐函数可执行清单与消费点证据见 [ADR-0003 评审草案](../../../docs/adr/0003-review-rust-core.md) §3。
**不写生产实现**：本轮只落方案 + 最小原型（生成器/快照/冒烟测试），Rust 对齐实现归 R2-1..R2-4。

## 2. 方案选择：TS 生成 oracle 快照 → Rust 测试读快照对比（方案 A）

| 维度 | A. TS 生成快照 → Rust 对比（**采用**） | B. Rust 输出 JSON → Node 对比 |
|---|---|---|
| 测试期依赖 | Rust 测试只读 JSON 快照，**不需要 Node/pnpm**；`cargo test` 可独立跑 | 每次差分要 Node + TS 基线 + 拉起 Rust 二进制，链路长 |
| 速度 | 毫秒级（快照 25 例 × 多 kind 已落盘） | 慢（进程启动 + TS 导入） |
| 可审查性 | 快照是仓库内可读 JSON，diff 进 commit/PR 可逐行审 | 对比结果需另存报告，历史不可追溯 |
| 确定性 | 生成器单 worker、固定 profile、无时间戳；已实测两次生成 176 文件逐字节一致（§10） | 同左，但多了进程边界与 stdout 解析 |
| CI | `cargo test` 即可校验；可选加「重生成后 `git diff --exit-code`」防快照陈旧 | 必须 Node + Rust 工具链同 job |
| 风险 | 快照随基线更新要重生成（有 `inputSha256` 与夹具比对兜底） | 需要两套运行时同时可用 |

**结论**：采用 A。B 只保留为 R2-5 的可选交叉核验（同一批夹具，Rust 侧 dump → Node 比 TS 输出），
不作主门禁。生成器与 Rust 测试使用**同一份**输入快照（`inputs/<case>.json`），保证两侧跑的是同一串文本。

## 3. 目录与归属（已定）

| 产物 | 路径 | 归属 | 说明 |
|---|---|---|---|
| 输入夹具 | `tests/fixtures/basic.md`、`tests/fixtures/markdown/*.md` | QA（R2-5 写区含 `tests/fixtures/**`） | 只读消费，不改写；来源 1.12.2 @ `ff6d0453` |
| 合成编码/边界用例 | 内联在 `crates/md-core/tests/oracle/cases.ts` | Rust Core | CRLF/BOM/混合换行/空文档等不落夹具文件，避免跨写区；原文进 `inputs/` 快照 |
| 输入快照 | `crates/md-core/tests/oracle/snapshots/inputs/<case>.json` | Rust Core | `{schemaVersion, case, source, inputSha256, input}` |
| md-core 期望快照 | `crates/md-core/tests/oracle/snapshots/<kind>/<case>.json` | Rust Core | kind ∈ `parse`/`outline`/`links`/`footnotes`/`search`；另有 `primitives/vectors.json` |
| export 期望快照 | `crates/export/tests/oracle/snapshots/export/<case>.json` | Rust Core | 含固定 `profile` + `expected` |
| 生成器 | `crates/md-core/tests/oracle/gen.oracle.test.ts`、`crates/export/tests/oracle/gen.oracle.test.ts`、`cases.ts`、`vitest.oracle.config.ts` | Rust Core | 用 vitest 跑（复用 TS 基线的 alias/依赖），**不进默认 `pnpm test:web`** |
| 已知差异白名单 | `crates/md-core/tests/oracle/known-deviations.json`、`crates/export/tests/oracle/known-deviations.json` | Rust Core（条目需 Lead/Architect 评审） | 默认 `[]`；每条必须带 `kind`/`case`/`reason`/`ticket`/`approvedBy` |
| Rust 对齐测试 | `crates/md-core/tests/oracle_diff.rs`（R2-1 起）、`crates/export/tests/oracle_diff.rs`（R2-4 起） | Rust Core | 读快照、跑 Rust、结构比较、打印 diff |
| 冒烟测试（已落） | `crates/md-core/tests/oracle_diff_smoke.rs` | Rust Core | 只覆盖 M0 骨架已建模子集 + 快照完整性；见 §10 |

**为什么差分产物放 `crates/*/tests/oracle/**`**：全在 Rust Core 写区，生成器与快照同属一个 owner，
不新增 `tests/oracle/**` 写区（避免 Architect 改 `AGENTS.md` 写区表、避免与 QA 抢写）；
输入夹具仍归 QA，R2-5 新增夹具放 `tests/fixtures/markdown/` 由 QA 落盘（合成编码用例已内联，不阻塞）。

## 4. 数据格式

### 4.1 输入快照 `inputs/<case>.json`

```json
{
  "schemaVersion": 1,
  "case": "fixture-markdown-all-syntax",
  "source": "tests/fixtures/markdown/all-syntax.md",
  "inputSha256": "<sha256(UTF-8 bytes of input)>",
  "input": "<原文：保留 BOM/CRLF/混合换行；JSON 字符串>"
}
```

- `case` = 文件名（不含 `.json`）；`source` = 夹具相对路径（合成用例为 `null`）。
- `input` 是唯一输入源：Rust 测试直接读 `inputs/<case>.json` 的 `input` 跑，不依赖再读夹具；
  同时用 `source` 校验夹具未漂移（Rust 侧直接比原文，不引 sha2；`inputSha256` 由 TS 生成器计算，两侧快照互校）。
- `input` 为 **UTF-8 解码后的字符串**（BOM = U+FEFF 保留、`\r\n` 保留）；生成器用 `readFileSync(source, 'utf8')`。

### 4.2 期望快照通用外壳

```json
{
  "schemaVersion": 1,
  "kind": "parse",
  "case": "fixture-markdown-all-syntax",
  "inputSha256": "…",
  "expected": { }
}
```

- `kind` ∈ `parse` | `outline` | `links` | `footnotes` | `search` | `primitives`（md-core）；
  `export`（export）。export 另带 `profile`（§7.7）。
- `schemaVersion` 变更（增删字段/改语义）必须同票更新生成器 + Rust 镜像 + 本文；不兼容改动递增版本号。
- 快照**无时间戳、无随机数、无环境路径**；`source` 是工作区相对路径；`docPath` 在 export profile 里固定为字面量。
- 快照是**规范 JSON**（§4.3）；生成器每次全量重写自己负责的目录，不保留陈旧文件（R2-1 加清理逻辑）。

### 4.3 规范 JSON（canonical）

- 对象键按 **Unicode code point** 升序（TS 用 `Array.from(key)` 逐码点比较；Rust `BTreeMap` 的 UTF-8 字节序
  与码点序一致）；数组保持原顺序；`undefined` 字段丢弃（`null` 保留）。
- 2 空格缩进、`": "` 分隔、文件末尾一个 `\n`；UTF-8 原文（不转义非 ASCII）；字符串转义用标准 JSON。
- 生成器 `canonical()` 与本文一致；Rust 差分测试用 `serde_json::Value`（默认 `BTreeMap` 有序）重新输出规范文本做 diff 报告。

### 4.4 比较语义（0 diff 的判定）

- **结构相等**：解析快照 `expected` 与 Rust 实际输出为 `serde_json::Value` 后深比较：
  - 对象：键集合相同、每个键递归相等（**键序无关**）；
  - 数组：长度相同、逐项相等（**顺序敏感**）；
  - 字符串：逐字符相等（含 Unicode、换行）；
  - 布尔/null：相等；
  - 数字：**按数值**（`i64`/`u64`/`f64` 数值相等即可；规避 JS `JSON.stringify` 与 Rust 浮点格式化的表示差异，
    如 YAML `data` 里的 `1` vs `1.0`）；NaN/Infinity 不允许出现在快照里（生成器发现即失败）。
- **0 diff = 结构相等且无未登记差异**。任何差异必须：(a) 修 Rust；或 (b) 进 `known-deviations.json`
  （`{kind, case, jsonPath?, reason, ticket, approvedBy}`，需 Lead/Architect 评审）；无第三种「跳过」。
- 差分报告：Rust 测试失败时打印 `kind/case/jsonPath`、期望值、实际值（前 N 条）+ 完整实际输出写到
  `target/oracle-actual/<kind>/<case>.json` 便于复核；不自动改快照。
- **JSON 路径**约定：`$.ast.children[2].position.start.offset` 这类；数组下标 0 基；缺失/多余键分别报
  `MISSING`/`EXTRA`。
- `expected` 不包含输入回显（`ParsedDocument.text` 不入差分视图，由 `input`/`inputSha256` 钉住）；
  `frontMatter` 的 `error`/`data` 按 TS 原样（`undefined` 字段丢弃）。

### 4.5 已知差异白名单

```json
{ "schemaVersion": 1, "deviations": [] }
```

- 默认空数组；Rust 测试遇到未登记差异即红。
- 允许登记的情形仅限：旧仓既有的已知偏差/未支持项（`docs/baseline/1.12.2-baseline.md` §6、`docs/parity/syntax-coverage.md`）、
  或 R2-1 与 Lead/Architect 明确裁定的 AST 差分层（如 remark 插件注入的 `data` 字段是否纳入镜像）。
- 每条：`{ kind, case, jsonPath, reason, ticket, approvedBy }`；`case: "*"` 仅允许用于全局字段级裁定并写清理由。
- 不允许用白名单掩盖「Rust 没实现」；白名单条数在测试输出里计数，R2-5 关票时逐条复核。

## 5. 运行方式

### 5.1 生成 oracle 快照（Node/vitest，手动触发，不随 `cargo test`）

```bash
# 工作区根；单 worker；复用 TS 基线（packages/markdown-core、packages/export、themes）
pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts
```

- 生成器是 vitest test（`crates/**/tests/oracle/**/*.test.ts`），**不在**默认 `pnpm test:web` 的 include 里；
  `vitest.oracle.config.ts` 自带 alias（与根 `vitest.config.ts` 对齐，只保留 oracle 需要的包）与 `testTimeout: 120000`。
- 重生成时机：**只在有意更新 oracle 基线时**（升级 TS 基线、加夹具、改 profile）；快照 diff 随 commit 审阅。
- 生成器同时校验快照可重生成：两次运行 176 个快照文件逐字节一致（§10）。
- 不引入 `package.json` script（根 `package.json` 属 Rust Host/Platform 写区）；命令即上面一行。

### 5.2 Rust 测试（主门禁，不需要 Node）

```bash
cargo test -p fye-md-core --test oracle_diff_smoke   # 已落：M0 子集 + 完整性
cargo test -p fye-md-core --test oracle_diff         # R2-1 起：parse/outline/... 全量
cargo test -p fye-export --test oracle_diff          # R2-4 起：export
```

- 快照路径以 `CARGO_MANIFEST_DIR` 定位（`crates/md-core/tests/oracle/snapshots`；export 读
  `../md-core/tests/oracle/snapshots/inputs`），不依赖 cwd。
- Rust 测试**不调用 Node**、不重生成快照；快照缺失即失败（不跳过、不伪造绿）。
- R2-5 可选 CI 步骤（前端 job）：重跑生成器后 `git diff --exit-code -- crates/*/tests/oracle/snapshots`
  检查快照与当前 TS 基线一致；需 `pnpm install`，不放进 `cargo` job。

### 5.3 重生成与评审流程

1. 改 TS 基线（或加夹具/合成用例）→ 跑生成器 → 看 `git diff --stat crates/*/tests/oracle/snapshots`；
2. 快照 diff 只应是预期变化；若变化来自夹具/基线行为改变，先确认是 1.12.2 口径还是新行为（新行为不进快照）；
3. 快照与生成器同一 commit；`inputSha256` 变化必须伴随 `inputs/<case>.json` 与 `source` 夹具同步；
4. 任何 `known-deviations.json` 新增条目必须带 `ticket` 与 `approvedBy`。

## 6. 夹具集合

**基线夹具（11 个，只读）**：`tests/fixtures/basic.md`；`tests/fixtures/markdown/` 下
`all-syntax.md`、`all-syntax.min.md`、`block-markers.md`、`core-basic.md`、`find-replace.md`、`footnotes.md`、
`html-blocks.md`、`indented-code-find.md`、`math-widget.md`、`mermaid-widget.md`。
来源与 SHA-256 见 `tests/fixtures/README.md`、`docs/baseline/README.md`；Rust 不改写夹具。

**合成用例（14 个，内联 `cases.ts`，补夹具不覆盖的边界）**：

| case | 覆盖 | 预期重点 |
|---|---|---|
| `synthetic-empty` | 空文档 | `ast.children=[]`、`blocks=[]`、`frontMatter=null` |
| `synthetic-whitespace` | 只有空白 | 同上（无块） |
| `synthetic-no-trailing-newline` | 无结尾换行 | 块 `to` = 文本长度、AST position 不越界 |
| `synthetic-crlf` | 纯 CRLF | offset 按原始 `\r\n` 计（UTF-16，`\r` 计 1） |
| `synthetic-mixed-eol` | `\r\n`/`\n`/`\r` 混合 | 行号/offset 三种换行都识别 |
| `synthetic-bom` | UTF-8 BOM + LF | BOM 归块内/原文保留（`parseDocument` 拿到的原文含 BOM；`frontMatter` 的 BOM 归块内） |
| `synthetic-bom-frontmatter-crlf` | BOM + CRLF front matter | `from=0`、`to` 含 BOM、`value` 保留 `\r\n` |
| `synthetic-frontmatter-only` | 仅 front matter | `blocks=[frontmatter]`、AST 无 yaml 节点 |
| `synthetic-frontmatter-bad-yaml` | 非法 YAML | `valid=false`、`error` 带 1 基文件行号、整段仍按 front matter |
| `synthetic-unclosed-fence` | 未闭合围栏 | 到文末为一个 code 块、围栏内 `#` 不是标题 |
| `synthetic-setext-vs-hr` | setext 下划线 vs 分隔线 | `Title\n---` 为 h2、单独 `---` 为 thematicBreak |
| `synthetic-unicode` | 中文/emoji/图片宽度 `=320` | UTF-16 offset（emoji 占 2）、`image.data.mdImageWidth` |
| `synthetic-entities` | 字符引用/尖括号 URL | 实体解码、`<a b>` 目标 |
| `synthetic-nested` | 引用/嵌套列表/有序列表 | 容器块 `depth`、`blockquote`/`list`/`listItem` |

**CRLF/BOM/编码**：合成用例已覆盖；R2-5 若需真实字节夹具（如非法 UTF-8 替换字符 U+FFFD、BOM 文件），
由 QA 落 `tests/fixtures/markdown/encoding/`，生成器加进 `FIXTURES` 即可；非法 UTF-8 输入不在本轮范围
（TS 基线以 `readFileSync(..., 'utf8')` 解码，替换字符行为需单独裁定，**待验证**）。

## 7. 差分种类与期望形状

### 7.1 `parse`（R2-1 主验收）

`expected = { ast, blocks, version, frontMatter }`（不含 `text`）。

实测形状（`all-syntax.md` 快照，2026-12-21）：

- **AST**：mdast 形状，`root` 含 `type/children/position`；**338 个节点带 `position`**
  （`start`/`end` 均 `{line, column, offset}`，1 基行列、UTF-16 offset）。
- **节点类型（30 种，实测）**：`root`、`heading`、`text`、`paragraph`、`strong`、`emphasis`、`delete`、
  `inlineCode`、`highlight`、`subscript`、`superscript`、`inlineMath`、`link`、`linkReference`、`image`、
  `imageReference`、`definition`、`blockquote`、`list`、`listItem`、`code`、`table`、`tableRow`、`tableCell`、
  `thematicBreak`、`math`、`element`、`html`、`footnoteReference`、`footnoteDefinition`、`break`。
  其中 `highlight`/`subscript`/`superscript` 来自旧仓自研 remark 插件（`highlight.ts`/`supersub.ts`），
  `element` 来自 `remark-math` 的 `data.hChildren`；`data` 字段实测含
  `hName`/`hProperties`/`hChildren`（math/inlineMath/highlight/sub/sup）与 `mdImageWidth`（`=W` 图片宽度，带 `width`/`attrFrom`/`attrTo`）。
- **块模型**：`blocks` 为文档序 `BlockInfo[]`（`kind/from/to/depth/attrs`）；`all-syntax.md` 实测 128 块：
  `paragraph 49 / heading 28 / listItem 21 / code 10 / list 8 / blockquote 3 / thematicBreak 3 / mathBlock 2 / html 2 / frontmatter 1 / table 1`；
  容器内块带 `depth`（`list ⊃ listItem ⊃ 子块`）。
- **`frontMatter`**：`{from, to, value, close, valid, data?}` 或 `null`；`data` 为 YAML 顶层映射（实测 `all-syntax`：
  `{title, author, tags, draft}`）；非法 YAML 带 `error`（含 1 基文件行号）。
- 注意：`parseDocument` 先等长遮蔽 front matter 再解析，**AST 里没有 yaml 节点**；`blocks[0]` 是 frontmatter。

**R2-1 必须逐字段镜像**：`position`（含 line/column/offset）、`data`（`hName`/`hProperties`/`hChildren`/`mdImageWidth`）、
自定义节点（highlight/supersub）、未闭合 HTML 合并（`mergeUnclosedHtml`）、图片宽度 splice（`spliceImageWidths`）、
`linkReference`/`imageReference` 的 `referenceType`/`identifier`/`label`、`definition` 的 `title:null` 等。
若 R2-1 实测认为某些 `data` 字段只是 remark 生态导出期产物、不应纳入 Rust 镜像，须在 `known-deviations.json`
或 ADR-0003 修订里逐条裁定，**不得默认剔除**。

### 7.2 `outline`

`expected = { outline: OutlineNode[], headingIds: [[from, id], …] }`（`headingIds` 按 `from` 升序；
`outline` 与旧仓 `buildOutline` 同形：`id/level/text/line/from/to/children`）。
覆盖：空文档、空标题占位、纯标点兜底 `section`、重名 `-1/-2`、跳级、文档以 h3 开头、容器内标题、中文 slug。

### 7.3 `links`

`expected = { definitions: LinkDefinition[], references: { [normalizedLabel]: LinkReference } }`。

- `definitions` = `collectLinkDefinitions(ast)`（文档序）；`references` = `buildLinkReferences(ast)` 的 Map → 对象（键为归一化 label；结构比较键序无关，规范文本按码点排序）。
- **原语向量**（`primitives/vectors.json`）：`normalizeLinkLabel` 与 `unescapeMarkdownText` 的输入/输出对。
  实测：`normalizeLinkLabel("e\u0301") = "É"`、`("A\u030A") = "Å"`（**NFC**）；`unescapeMarkdownText("&amp;") = "&"`、
  `("&#x1F600;") = "😀"`、`("&nope;") = "&nope;"`（**HTML 实体表**）。
  → R2-2 需补 NFC（候选 `unicode-normalization`，**未实测**）与字符引用解码（候选 `html-escape`/`entities` 或自建表，**未实测**）；
  Rust 侧 `normalize_link_label`/`unescape_markdown_text` 作为「双边语义原语」以向量钉住，不算复制编辑期 helper 调用路径。

### 7.4 `footnotes`

`expected = { ast: index, text: index }`，`index = { order: string[], defs: { [label]: FootnoteDef }, refs: FootnoteRef[], warnings: FootnoteWarning[] }`。

- `ast` = `buildFootnotes(parseDocument(input).ast, { text: input, onWarning })`（旧仓 AST 路线，R2-2 Rust 对齐）；
- `text` = `buildFootnotesFromText(input, { onWarning })`（旧仓文本路线；Rust 内部扫描需与之同语义，可选双路线对照）；
- `warnings` 由旧仓 `onWarning` 回调收集（`duplicate` 带 `keptFrom`、`missing`、`unreferenced`）；Rust M0 收进 `FootnoteIndex.warnings`，顺序与旧仓回调一致。

### 7.5 `search`

`expected = { targets: SearchTarget[], queries: [{ query, options, result: SearchResult }] }`。

- `targets` = TS `collectSearchTargets(input, parseDocument(input))` 的 JSON（含 `kind/text/segments/block/lossy`）；
  **targets 抽取留 TS**（编辑期 helper），Rust 不实现 `collectSearchTargets`；Rust 只消费 targets JSON + query/options → `SearchResult { hits, invalid }`。
- 固定查询集（生成器 `QUERIES`）：`标题`（默认）、`THE`（默认不敏感）、`The`（`caseSensitive`）、`a`（`word`）、`\d+`（`regex`）、`(`（非法正则 → `invalid:true`）、空串。
- 覆盖：命中区间 `targetIndex/renderedFrom/renderedTo/sourceFrom/sourceTo`、空匹配、非法正则、word/case 选项、多 target、`dom-only` 跳过。
- **R2-3 搜索口径**：Rust `md-core::search` = 匹配半边（`compileMatcher`/`searchTargets` 语义），供 R4-2 `crates/search` 复用；
  `collectSearchTargets` 不迁 Rust。详见 [ADR-0003 评审草案](../../../docs/adr/0003-review-rust-core.md) §2.f。

### 7.6 `primitives`

`expected = { normalizeLinkLabel: [[input, output], …], unescapeMarkdownText: [[input, output], …] }`；
用于钉住「双边语义原语」（Rust 内部实现与 TS helper 同语义），输入集合在生成器 `NORMALIZE_VECTORS`/`UNESCAPE_VECTORS`。

### 7.7 `export`（R2-4）

`expected = { ok: true, value: { html, warnings, title } }` 或 `{ ok: false, code, message }`；另带 `profile`。
**固定 oracle profile（改 profile 必须重生成快照并更新本节）**：

| 项 | 值 | 说明 |
|---|---|---|
| `theme` | `light`（`tokensFor('light')`） | 单主题快照；dark/print 变体 R2-4 另加 |
| `docPath` | `C:\docs\oracle.md` | 固定字面量；影响相对图片解析与无 H1 时的标题兜底 |
| `lang` | `zh-CN` | 固定 |
| `math` | `fake-span` | 注入 `MathRenderer`：`<span class="oracle-math[ oracle-math--display]">escaped TeX</span>` |
| `diagram` | `fake-svg` | 注入 `DiagramRenderer`：`<svg data-oracle-key="key">escaped code</svg>` |
| `code` | `fake-empty-fallback` | 注入 `CodeHighlighter` 返回 `''` → 走转义源码降级 + `CODE_HIGHLIGHT_FAILED` 告警（不加载 Shiki） |
| `assetLoader` | `none` | 不注入 → embed 模式图片落占位 + `IMAGE_NOT_EMBEDDED` 告警 |
| `sanitize` | `none` | 不注入 → HTML 块丢弃 + `HTML_BLOCK_DROPPED` 告警（零脚本优先） |

- 实测 25 例全部 `ok:true`；告警计数：`CODE_HIGHLIGHT_FAILED 17`、`HTML_BLOCK_DROPPED 9`、
  `IMAGE_NOT_EMBEDDED 2`、`FOOTNOTE_DUPLICATE 1`。`all-syntax` 的 `html` 长度 14,826 字符。
- **两层验收（R2-4 裁定）**：
  - **Tier 1（R2-4 必过）**：上述 profile 的 `html`/`warnings`/`title` 0 diff。其中 widget 输出由 fake 渲染器产生，
    可验证 Rust 的结构/转义/TOC/脚注/资源占位/告警/模板/CSP 与旧 TS 同构；不含真实 KaTeX/Mermaid/Shiki 实现。
  - **Tier 2（R2-4 spec 裁定）**：真实 KaTeX/Shiki/Mermaid 输出与资源内联、`dark`/`print` 变体、CSS/主题 token 归属。
    `crate-boundaries` §5.5 说 widget 渲染留 TS、§5.7 说 R2-4 决定唯一生产路径——若生产路径仍由 TS 生成，
    则 Tier 2 只作 Rust 可选能力/不承诺；若 Rust 生成，需先解「widget HTML 从哪来」。
    **此点未决，待 R2-4 spec；不在本文件预设。**

## 8. 容差、0 diff 与边界

- **容差 = 0**：结构深比较必须完全相等（含 `warnings` 顺序与文案、`title`、`html` 逐字符）。
- 不允许「忽略位置」「忽略空白」「忽略告警」之类的宽容开关；不写「近似相等」。
- 数字按数值比较（§4.4），其余类型严格相等；`null` 与缺失键不等价（`MISSING`/`EXTRA`）。
- 快照生成依赖的 TS 依赖版本由根 `pnpm-lock.yaml` 固定；升级 remark/unified/yaml/github-slugger 等必须重生成快照并审阅 diff。
- 运行环境：Node v24.21.0、pnpm 11.25.0、vitest 5.1.0（本 Pod 实测）；CI 用同一 lockfile。

## 9. M2 拆票输入/输出契约与风险

| 票 | 输入（依赖） | 输出（交付） | 验收（oracle） | 主要风险 |
|---|---|---|---|---|
| **R2-1** parse/AST 对齐 | 本文 §7.1；`parse` 25 例快照；pulldown-cmark（0.13.6，已实测可达）或自研管线 | `fye-md-core` 的 `parse_document` 返回 `ParsedDocument { ast, blocks, version, text, frontMatter }`；AST JSON 与 TS 同形（含 position/data）；`oracle_diff.rs` 对齐测试 | `parse` 快照 **25 例 0 diff**（含 CRLF/BOM/混合换行/无尾换行）；冒烟测试保留 | remark/micromark 与 pulldown-cmark 语义差（custom 插件 highlight/supersub、math `data`、未闭合 HTML 合并、图片宽度 splice、definition 位置）；**需先做 1 个夹具的 AST 差分再扩**；`position` 逐节点计算（UTF-16 行/列）工作量大 |
| **R2-2** 块模型/链接/脚注/表格/frontmatter | §7.1 blocks、§7.3、§7.4、§7.6；`links`/`footnotes` 快照；`primitives` 向量 | `blocks` 全量（嵌套 depth、容器块）；AST 路线 links/footnotes；frontmatter YAML `valid`/`data`/`error`；NFC 与 HTML 实体解码 | `parse.blocks` + `links` + `footnotes` + `primitives` 0 diff；`all-syntax` 夹具 | YAML 库差异（TS `yaml 2.9.1` vs Rust 候选 **未实测**）；NFC（`unicode-normalization` 未实测）；HTML 实体表（`decode-named-character-reference` 无直接 Rust 等价，需选型/自建）；块扫描与 remark 的 from/to 口径（setext、引用定义归属、HTML 块边界）；slugger 完整 Unicode 规则 |
| **R2-3** outline/TOC/搜索匹配 | §7.2、§7.5；`outline`/`search` 快照 | `outline`/`heading_ids`/`toc` 与 TS 0 diff；`search` 匹配半边（targets JSON → `SearchResult`）；`collectSearchTargets` 不迁 Rust；`crates/outline` 不建，先落 `fye-md-core` | `outline` 25 例 0 diff；`search` 25 例 × 7 查询 0 diff；重名/中文/空标题边界 | github-slugger 完整规则（Unicode 分类、emoji）；搜索 target 输入由 TS 生成（Rust 不做 targets 抽取）；性能基线（R2-6） |
| **R2-4** export AST→HTML/资源内联/CSP | §7.7 + profile；生产路径裁决（crate-boundaries §5.7）；`copy-as-html.ts` 调用点 | `fye-export` AST→HTML/CSP/资源内联/打印编排；Tier 1 与 TS 0 diff；Tier 2 按 R2-4 裁定 | export 25 例（Tier 1）0 diff；零脚本/CSP 字面量；导出样例 diff 0 | widget 渲染（KaTeX/Mermaid/Shiki）TS 保留 vs Rust 自包含；CSS/theme token 归属；HTML 块白名单；`copy-as-html` 与 TS export 双轨不能进生产 |
| **R2-5** 全量差分/属性测试 | 全部快照 + `known-deviations.json` + 夹具；R2-1..R2-4 完成 | 全量 `oracle_diff.rs`、白名单审计、属性测试（随机 Markdown 生成器）、CRLF/BOM 夹具 | 全 kind 0 diff；白名单逐条有据；不跳过；`cargo test --workspace` 绿 | 生成器/快照维护成本；快照体积（当前 1.3MB/176 文件）；基线依赖漂移；属性测试与 oracle 重复 |
| **R2-6** 性能不退化 + alpha.1 | 性能基线（旧仓 10k 行口径、P0 门）；R2 完成证据 | 解析/大纲/搜索/导出耗时基线；2.0.0-alpha.1 读数；TS core 退场核对 | 整篇解析/导出/搜索/索引无 TS core（helper 允许，按 ADR-0003）；性能不退化对照；P0 门真机 | P0 真机（锋哥）；Rust 侧性能未知（M2 才测）；TS helper 长期保留的维护成本 |

**跨票依赖**：R2-2/R2-3/R2-4 的 `oracle_diff.rs` 共用同一套 `tests/support`（结构比较 + diff 报告 + 白名单读取），
在 R2-1 落地；R2-5 做全量收口与白名单审计。`docs/spec/M2-scope.md` 尚未立（Lead 写区），本文作为其输入。

## 10. 已实测读数（2026-12-21 R2-1 前置；2026-12-22 R2-1 实现回填）

**R2-3 实现读数（2026-12-22，dsh Pod；TOC 数据半边 + search 匹配半边）**：

| 项 | 读数 |
|---|---|
| `outline` 差分 | **25/25 例 0 diff**（R2-1 已落） |
| `toc` 差分 | **25/25 例 0 diff**（含 `[TOC]` 用例 2 个；顶层段落源码切片 trim 后大小写不敏感；`hasNav` = 有 TOC 块且大纲非空；无生成器快照，按旧规则从 `inputs` 现算期望） |
| `search` 差分 | **25 例 × 7 查询 = 175 条 0 diff**（hits 82 / invalid 25）；输入 `expected.targets`（TS 生成），Rust `search_targets` 匹配半边；`collectSearchTargets` 不迁 Rust |
| 形状 | `SearchTarget`/`SearchSegment`/`SearchHit`/`SearchResult`/`FindOptions` camelCase 与 TS 同形；`kind` kebab-case；`rendered*` 为 UTF-16 下标；`word` 边界手动判 `[A-Za-z0-9_]`；`^`/`$` 多行锚点；`.` 不跨换行；`mapToSource` 长度一致线性/不一致 `indexOf` |
| 依赖 | `regex = "1"`（1.13.2；根 `Cargo.toml` 由 rust-host 落 `694db25`；crate 用 `regex.workspace = true`） |
| `known-deviations` | **0 条** |
| 门禁 | `cargo fmt -p fye-md-core -- --check` EXIT 0；`cargo clippy -p fye-md-core --all-targets -- -D warnings` EXIT 0；`cargo test -p fye-md-core`：lib 87 + oracle_diff 7 passed / 0 ignored |
| 已知限制 | Rust `regex` 非 JS RegExp（反向引用/lookaround 不保证同义，当前查询集未暴露）；跨文件遍历/取消/generation 归 R4-2；toc nav HTML 归 R2-4 |

**R2-2 实现读数（2026-12-22，dsh Pod；links AST 路线 + footnotes AST/text + primitives）**：

| 项 | 读数 |
|---|---|
| `links` 差分 | **25/25 例 0 diff**（`collect_link_definitions(&Document)` + `build_link_references(&Document)`；含块引用/列表内定义、重复首个胜、`title:null` 省略） |
| `footnotes` 差分 | **25/25 例 0 diff**（`ast` = `build_footnotes(&Document, Some(text))`；`text` = `build_footnotes_from_text(text)`；两路线分别对快照） |
| `primitives` | **向量全过**：`normalizeLinkLabel` 10 条（含 NFC 组合字符与预组字符同 key）+ `unescapeMarkdownText` 8 条（`&amp;`/`&#x1F600;`/`&nope;` 保留） |
| 依赖 | `unicode-normalization = "0.1"`（0.1.26 → tinyvec 1.13.3）、`html-escape = "0.3"`（0.3.1）；根 `Cargo.toml`/`Cargo.lock` 由 rust-host 落 `0054b1c`；crate 用 `*.workspace = true` |
| `known-deviations` | **0 条** |
| 门禁 | `cargo fmt -p fye-md-core -- --check` EXIT 0；`cargo clippy -p fye-md-core --all-targets -- -D warnings` EXIT 0；`cargo test -p fye-md-core`：lib 89 + oracle_diff 5 passed / 1 ignored（search 留 R2-3） |
| 已知限制 | 脚注文本扫描未做行内 HTML 元素内容遮蔽 / Unicode 空白 label（当前 25 例未暴露差异）；`links` 文本级 `*_from_text` 仅双边原语；`search` 仍 M0（R2-3 改 target-based 匹配半边） |

**R2-1 实现读数（2026-12-22，dsh Pod；解析器 `markdown` 1.0.0 + 语义补齐）**：

| 项 | 读数 |
|---|---|
| `parse` 差分 | **25/25 例 0 diff**（AST 逐字段含 position/data/自定义节点 + blocks + version + frontMatter；`known-deviations` 0 条） |
| `outline` 差分 | **25/25 例 0 diff**（outline + headingIds） |
| 其他 kind | `primitives`/`links`/`footnotes`/`search` 为 `#[ignore]` 进度测试（R2-2/R2-3 对齐；不冒充） |
| 依赖 | `markdown = { version = "1", features = ["serde"] }`（crate 用 `markdown.workspace = true`；根 `Cargo.toml` 由 rust-host 落 `e8af24b`；lock：markdown 1.0.0 + unicode-id 0.3.7，441 包） |
| 门禁 | `cargo fmt -p fye-md-core -- --check` EXIT 0；`cargo clippy -p fye-md-core --all-targets -- -D warnings` EXIT 0；`cargo test -p fye-md-core`：lib 89 passed + oracle_diff 2 passed / 4 ignored（EXIT 0） |
| 已知限制 | highlight/上下标仅单 text 节点内匹配；图片宽度解码仅反斜杠转义 + 常见实体；YAML 为最小子集（错误文案仅未闭合流式序列复刻旧 `yaml` 库）；`search.rs` 仍 M0 源码级（R2-3 改 target-based 匹配半边） |

> 以下为 R2-1 前置（2026-12-21）原型读数（生成器/快照/冒烟）：

| 项 | 读数 |
|---|---|
| 生成器命令 | `pnpm exec vitest run -c crates/md-core/tests/oracle/vitest.oracle.config.ts`（单 worker，`testTimeout:120000`） |
| 生成结果 | **EXIT=0**；2 个生成器 test 全过；25 例 × 7 类 + primitives = **151** 个 md-core 快照 + **25** 个 export 快照 = **176** 个 JSON；约 10.7–15.9s |
| 快照体积 | md-core `snapshots/` **1.1 MB**（151 文件）；export `snapshots/` **228 KB**（25 文件）；最大单文件 `parse/fixture-markdown-all-syntax.json` 179 KB |
| 确定性 | 连续两次生成后 176 个文件 sha256 逐字节一致；生成器无时间戳/随机数/环境路径 |
| 冒烟测试 | `cargo test -p fye-md-core --test oracle_diff_smoke`（`CARGO_TARGET_DIR=/tmp/r2-1-target`，镜像 config）：**2 passed / 0 failed**；输出 `compared=5 ts_blocks=6 rust_blocks=6 known_gaps=["[UNMODELED_NODE:html]"] mismatches=[]` |
| 冒烟覆盖 | `fixture-basic`：已建模节点（heading/paragraph/inlineCode/emphasis/strong/link/text）按块 `from` 对齐后与 TS 结构相等；TS 的 html 块显式记为 `[UNMODELED_NODE:html]`（R2-1 缺口）；块模型按 `kind+from+to` 对齐（TS html 块允许 Rust 同起点占位） |
| 快照样例 | `all-syntax.md`：30 种节点、338 个 `position`、128 块、`frontMatter.data={title,author,tags,draft}`；`synthetic-unicode` 的 `image.data.mdImageWidth={width:320,attrFrom:64,attrTo:68}`；`fixture-markdown-footnotes` 的 AST/文本两路线 `order=["A","B"]`、`defs=[A,B,C]`、告警 `duplicate`+`unreferenced`；`fixture-markdown-all-syntax` 的 export `html` 14,826 字符 |

## 11. 未验证项与待定

1. **全量 Rust 对齐**：未实现（R2-1..R2-4）；冒烟只覆盖 `basic.md` 的已建模子集，**不是**对齐证明。
2. **export Tier 2**：真实 KaTeX/Shiki/Mermaid、资源内联、`dark`/`print`、CSS 主题 token 归属——待 R2-4 spec；
   `fye-export` 的 Rust 渲染能力边界（widget 渲染 TS 保留）未定。
3. **YAML / NFC / HTML 实体**：Rust 依赖选型未做（`serde_yaml`/`saphyr`/`unicode-normalization`/`html-escape` 等均**未实测**）；
   `data` 里数字/日期/特殊 YAML 类型与 JS `yaml` 库的差异待差分暴露。
4. **`cargo` 环境**：本 Pod 直连 crates.io 慢、共享 `target/` 有旧产物残留；本轮 Rust 测试用独立 `CARGO_TARGET_DIR`
   + 镜像 `--config`。R2-1 起 workspace 门禁按 `AGENTS.md` 并发上限（`-j 2` / `RUST_TEST_THREADS=2`）。
5. **属性测试**：随机 Markdown 生成器的语法覆盖与 oracle 组合方式未设计（R2-5）；不建议用随机生成替代夹具。
6. **快照体积**：176 文件 1.3 MB；若后续新增 kind/夹具导致膨胀，可改紧凑 JSON（需同步改规范与生成器）。
7. **CI 快照新鲜度检查**：可选（需 pnpm）；是否进 CI 由 R2-5 定。
8. **`known-deviations` 是否会出现**：当前预期全 0 diff；若 R2-1 发现 remark 与 pulldown-cmark 的不可消除差异，逐条报 Lead/Architect 裁定，不默认豁免。
9. **`parse` 的 `text` 字段**：不入差分视图（由 `inputs` 钉住）；若 R2-1 需要验证 `ParsedDocument.text` 回显，另加断言。
10. **旧仓既有偏差/未支持项**：`docs/parity/syntax-coverage.md` 的已知偏差（如 CB-3 软换行、TY-4/5/12）在两边应一致；若 oracle 与 Rust 都按 1.12.2 实际行为，则 0 diff；未逐项核对。
