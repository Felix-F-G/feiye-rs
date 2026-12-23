# R4-2 搜索 targets A 迁移设计（Architect，2026-12-23）

> 性质：**只读分析 + 设计文档**（未改产品码/根配置/CI/票面 Status）。
> 依据：`docs/status/r4-decisions.md` ②（**R4-2 搜索 targets：A**——`collectSearchTargets` 语义迁 Rust + 旧 TS 生成 targets 做 oracle 差分；修订 ADR-0003 D4/D6）、`docs/status/r4-readiness.md` §2.3、ADR-0003 D4/D6/D13、`crates/md-core/docs/oracle-diff.md` §7.5、`crates/md-core/src/search.rs`、`packages/markdown-core/src/search.ts`、`packages/host/src/search-engine.ts` / `search-node.ts`、`crates/host/src/search.rs`。
> 用途：供 Rust Core 下一步落码；**P1 已裁定（Lead 2026-12-23）：A-2 保旧（行级原文；与 browser/e2e 腿一致）**；本版按此更新（§5）。

## 0. 结论（先看）

1. **A 的必做件**：在 `crates/md-core` 增 `collect_search_targets(text, &ParsedDocument) -> Vec<SearchTarget>`（与旧 TS `collectSearchTargets` 同语义、同 JSON 形状），用现有 **34 例 `search` oracle 快照的 `expected.targets`** 做 0 diff 差分；**不需要改生成器/快照**（`gen.oracle.test.ts:204-215` 已由 TS `collectSearchTargets` 生成 `targets`）；`known-deviations` 默认 `[]`。
2. **落点**：**`crates/md-core`**（与 `search_targets` 匹配半边同模块/同类型；纯函数、无 fs）。**P1=A-2 下 R4-2 跨文件搜索引擎保持行级原文（`crates/host/src/search.rs`），不消费 `collect_search_targets`、也不需要 `crates/host` 加 `fye-md-core` 依赖**（`fye-md-core` path 依赖只在未来 in-doc find 或 A-1 时才需要；目标方向见 crate-boundaries §3）。
3. **TS 侧 `collectSearchTargets` 仍留 TS**（不删）：`editor-core/find.ts:12,134`（编辑期同步查找，按 doc 串 memo）+ browser/e2e 腿 + oracle 生成器；D2 的 `find.ts` 保留调用点不变。**A 是「Rust 新增同语义实现」不是「TS 删掉」**（ADR-0003 D4/D6 按此修订）。
4. **`SEARCH_MAX_*`/取消/进度/批/截窗是引擎层（跨文件循环），与 targets 抽取正交**：`collect_search_targets` 是纯函数、无上限/取消/进度；文件级跳过（10M 字符、NUL 8K、读错）在解析/targets 之前；命中/匹配文件上限、批次、进度、preview 截窗、取消/generation 在引擎循环与事件映射（§4）。
5. **P1 已裁定（Lead 2026-12-23）：A-2 保旧**——旧 1.12.2 跨文件搜索是**行级原文匹配**（`scanTexts`，`packages/host/src/search-engine.ts:120-198`，不解析、不用 targets）；**Tauri 跨文件搜索保持行级原文、不改为 targets**（与 browser/e2e 腿一致）；引擎=`crates/host/src/search.rs` 行级引擎补 `SEARCH_MAX_*`/取消/generation/进度/批/截窗；`collect_search_targets` Rust 仍落（oracle 34 例 0 diff）但 **R4-2 生产消费者=无**（纯能力/oracle/未来 in-doc find）；A-1（targets 渲染文本）不采用。详见 §5。

## 1. 旧 TS `collectSearchTargets`：位置、输入、输出、边界

### 1.1 位置与消费者

| 项 | 证据 |
|---|---|
| 实现 | `packages/markdown-core/src/search.ts:256-283`（`collectSearchTargets`）；辅助 `inlineWalk`（:94-133）、`assemble`（:143-152）、`blockAt`（:154-157）、`cellIsPlain`（:160-169）、`tableTarget`（:171-186）、`codeTarget`（:188-230）、`inlineTarget`（:232-237） |
| 类型 | `SearchSegment`（:24-31）、`SearchTargetKind`（:33）、`SearchTarget`（:35-44）、`FindOptions`（:46-52）、`SearchHit`（:54-62）、`SearchResult`（:64-69）；同文件匹配半边 `escapeRegExp`（:288）、`compileMatcher`（:292-317）、`searchTargets`（:319-343）、`mapToSource`（:346-358） |
| 导出 | `packages/markdown-core/src/index.ts:72` |
| 旧仓同源 | `HEHY/src/packages/markdown-core/src/search.ts`（R1-9 复制；行为 = 1.12.2 @ `ff6d0453`） |
| 消费者（非测试） | `packages/editor-core/src/find.ts:12,134`（文内查找/替换；按 doc 串 memo：`memoDoc`/`memoTargets`，`find.ts:129-137`）；oracle 生成器 `crates/md-core/tests/oracle/gen.oracle.test.ts:20,204`（`collectSearchTargets(c.input, doc)` → `search/<case>.json` 的 `expected.targets`） |
| 测试 | `packages/markdown-core/src/search.test.ts`、`packages/editor-core/src/find*.test.ts` 等 |

> 注：**旧跨文件搜索（`packages/host/src/search-engine.ts` 的 `scanTexts`）不消费 `collectSearchTargets`**——它按行对原文跑 `compileMatcher`（`search-engine.ts:120-198`）；`collectSearchTargets` 只在文内查找与 oracle 生成器里用。**这是 §5 P1 的事实基础。**

### 1.2 输入/输出

- **输入**：`text: string`（原文；UTF-16 下标）；`parsed: ParsedDocument = parseDocument(text)`（可传已解析结果复用；实现只用 `parsed.ast` 与 `parsed.blocks`）。
- **输出**：`SearchTarget[]`（文档序）：

```ts
interface SearchTarget {
  kind: 'inline' | 'table' | 'code' | 'dom-only'
  block: BlockInfo | null            // parsed.blocks 中 from === node.position.start.offset 的块；查不到 null
  text: string                       // 渲染文本（dom-only 为 ''）；cell/行间以 \n 分隔（分隔符不可搜）
  segments: { rFrom, rTo, sFrom, sTo }[]  // 渲染文本区间 ↔ 源码绝对区间（UTF-16）
  lossy: boolean                     // 模型文本不完整（inline math / 原始 HTML / 脚注引用 / 行内记号 cell），需 DOM 兜底
}
```

- 纯函数、无 DOM/CM6/fs、确定性；不缓存；不产生事件/上限/取消语义。

### 1.3 边界（逐类，照 `search.ts:94-283`）

| 节点 | 处置 | 关键细节 |
|---|---|---|
| `blockquote`/`list`/`listItem`（容器） | 递归 `children` | 不单独产 target；容器内 paragraph/heading/table/code 照常 |
| `paragraph`/`heading` | `inlineTarget`；**`segments.length===0` 时丢弃** | 行内走子 `inlineWalk`：`text`→piece（`value` + `position.start/end`）；`emphasis`/`strong`/`delete`/`link` 递归；`inlineCode`→`value`，源码区间取首尾反引号 run 之间并 `indexOf(value)`（找不到→`lossy=true`）；`break`→`\n` 分隔符（无源码映射）；`inlineMath`/`html`/`footnoteReference`→**跳过并 `lossy=true`**；`image` 等→跳过（alt 不进 DOM textContent） |
| `table` | `tableTarget`：`blockAt` 取块；`parseTableSource(text.slice(block.from, block.to))`；**分隔行跳过**；cell 之间一律 `\n` 分隔符；cell 文本=`cell.text`，源码区间=`block.from+cell.from/to`；`lossy = !cellIsPlain(node)`（cell 含非 `text` 行内节点）；无块/表解析失败→不产 target | 依赖源码级表格切分（旧 `parseTableSource`） |
| `code` | `codeTarget`：`lang` 以 `mermaid` 开头（`/^mermaid\b/i`）→ **dom-only**（`text:''`）；`block.attrs.fenced===false`（缩进块）→ 全部行原样（含前导缩进）；fenced → 剥首行开围栏与末行闭合围栏（`^ {0,3}(```|~~~)`）；行切分 `\n`、行尾 `\r` 剥；行间 `\n` 分隔符；无块/开围栏缺失→不产 target | `block.attrs.fenced` 是必需输入；围栏识别与旧 `isFenced` 同口径 |
| `math` / `html`（块） | `dom-only`（`block` 按 from；`text:''`、`segments:[]`、`lossy:false`） | 模型不产文本，命中由 DOM 兜底 |
| 其他（`definition`/`thematicBreak`/…） | 跳过 | — |

**语义约束（与匹配半边 `search_targets` 的契约）**：命中必须在**单个 segment 内**（`seg.rFrom <= renderedFrom && renderedTo <= seg.rTo`；`crates/md-core/src/search.rs:270-281`）；`rendered*` 是 `target.text` 的 UTF-16 下标，`source*` 是源码绝对 UTF-16 offset；`map_to_source`（`search.rs:298-321`）对转义/实体解码做回退定位；`dom-only` target 不参与匹配（`:259-261`）。**跨行**：code/table 的 `\n` 分隔符不是 segment，故不会跨行命中；inline 的 `text` piece 可含软换行（`\n`）且为同一 segment → 正则（如 `\s+`）可跨行命中（见 §5 P2）。

## 2. Rust 落点建议：`crates/md-core`（不是 `crates/host`）

**建议：`crates/md-core/src/search.rs` 增 `collect_search_targets`**（或同目录新模块，`lib.rs` re-export；二者等价，**推荐就放 `search.rs`**，与 `search_targets`/`SearchTarget`/`SearchSegment`/`SearchTargetKind`/`FindOptions` 同文件，类型单源）。**P1=A-2 下它是纯能力/oracle（R4-2 跨文件搜索不消费，留未来 in-doc find）；引擎侧不动。**

- **签名（建议）**：

```rust
/// 旧 `collectSearchTargets(text, parsed)`；`parsed` 必传（与旧默认参数等价：调用方传 `parse_document(text)`）。
pub fn collect_search_targets(text: &str, parsed: &ParsedDocument) -> Vec<SearchTarget>;
```

  不引 `Option<ParsedDocument>` 默认重解析（避免误用与重复 parse）；调用方若只有 text 可 `parse_document(text)` 后传入。`lib.rs` re-export：`pub use search::{collect_search_targets, search_targets, ...}`。
- **为什么 `md-core` 不是 `host`**：`collect_search_targets` 需要 AST（`Node.position.start.offset`、`value`、`children`、节点类型）、块模型（`BlockInfo.from`、`attrs.fenced`）与源码级表格切分（`parseTableSource` 语义）——全在 `crates/md-core`；`crates/host` 只做遍历/读盘/限额/事件。`crates/md-core` 是纯函数 crate、无 fs/tauri 依赖；`crates/host` 在 R4-2 需要 `fye-md-core` 时加 path 依赖（`crates/host/Cargo.toml` 现无 `fye-md-core`；目标方向 `fye-host → fye-md-core`，crate-boundaries §3；无新第三方依赖；Rust Host/Platform 落 `Cargo.toml`）。
- **需要的 md-core 能力/注意**：
  1. AST 节点 `position`（`Node.position: Option<Position>`，`Point.offset: Offset` UTF-16；`crates/md-core/src/ast.rs:23-39,56-90`）——`blockAt`、`tableTarget`/`codeTarget`/`inlineTarget` 都用 `position.start.offset`；`position` 缺失时按旧行为（`undefined` → `blockAt` 返回 `None`；`tableTarget`/`codeTarget` 无 offset → 不产 target）。**Rust 实现须逐节点保留「position 缺失→不产/`block:None`」边界**（oracle parse 已保证 position 存在；synthetic 边界用例覆盖）。
  2. `BlockInfo { kind, from, to, depth, attrs }`（`blocks.rs:87-98`）；`BlockAttrs.fenced`（`false` 仅缩进代码块；`parse.rs` 块 attrs 已产）；`BlockKind::Code/Table/Paragraph/Heading/...`。
  3. **源码级表格切分需恢复**：R2-1 按 ADR-0003 D4 删了 `crates/md-core/src/table.rs`；`tableTarget` 需要旧 `parseTableSource` 语义（`packages/markdown-core/src/table.ts:40-149`：`splitTableRow`/`isTableDelimiterRow`/`parseTableSource`，含 cell 源码 span、转义管道、行内代码管道等）。**建议**在 `crates/md-core` 内部恢复最小 `table_source`（只服务 targets 抽取，**不作为编辑期 helper 导出**；ADR-0003 D4 原话已预留「若 R2-3 决定 `collectSearchTargets` 迁 Rust，再恢复源码级表格扫描并同步改本 ADR」）。oracle 34 例（含表格夹具）钉住语义。
  4. `inlineCode` 源码区间：旧实现用 `text.slice(start,end)` 取反引号 run、`rawFrom/rawTo`、`indexOf(value)`；Rust 用 `text` 的 UTF-16 切片等价实现（`slice_utf16`/`utf16_len` 已有，`crates/md-core/src/text.rs`）。
  5. `escape`/实体：旧 `inlineWalk` 直接消费 mdast `text.value`（已解码）与源码切片；Rust AST 与 TS oracle 0 diff（R2-1）→ 直接消费 `Node.value()`；`inlineCode` 用源码切片（不是 `value`）须照旧。
  6. `blockAt`：`parsed.blocks.iter().find(|b| b.from == offset)`（只按 `from` 相等；找不到 `None`）；`BlockInfo` 的 `depth`/`attrs` 随块原样带出（`SearchTarget.block` JSON 与旧 `BlockInfo` 同形，serde camelCase 已备）。
  7. `lossy` 语义：inline `inlineMath`/`html`/`footnoteReference` 出现即 `lossy=true`；`inlineCode` 定位失败 `lossy=true`；`table` 的 cell 含非 `text` 行内节点 `lossy=true`；其余 `false`。
  8. **类型**：复用 `crates/md-core/src/search.rs` 现有 `SearchTarget`/`SearchSegment`/`SearchTargetKind`（serde camelCase/kebab-case 已与旧 TS 同形，见 `search.rs:35-79`）；不新增类型名。`SearchTarget.block: Option<BlockInfo>` 序列化含 `attrs/depth/from/kind/to`（oracle `targets[0].block` 同形）。

## 3. oracle 差分：用例清单与生成方式

### 3.1 生成方式（现有机制，无需新增 kind）

- 生成器：`crates/md-core/tests/oracle/gen.oracle.test.ts:204-215` 已对 34 例调用 `collectSearchTargets(c.input, doc)` 并写 `search/<case>.json` 的 `expected.targets`（与 `queries` 同文件）。**快照已含 targets，无需重生成、不改快照**。
- 现有 Rust 测试：`crates/md-core/tests/oracle_diff.rs:288-327` 的 `search_matching_half` 只把 `expected.targets` 反序列化成 `Vec<SearchTarget>` 喂 `search_targets` 对 `expected.queries`（25 例 × 7 查询 = 175 条 → R2-5 扩至 34 例 238 条，0 diff；R2-3/R3-12 已过）。
- **R4-2 新增（建议，Rust Core 落）**：
  1. `search_target_collection`（新测试，`crates/md-core/tests/oracle_diff.rs`）：`cases("search")` 34 例，读 `inputs/<case>.json` 的 `input` → `parse_document` → `collect_search_targets(&text, &parsed)` → `serde_json::to_value` → 与 `expected.targets` 结构深比较（复用 `tests/support` 的 `diff_values` + `known_deviations`）；**34/34 0 diff**，`known-deviations` 0 条。
  2. `search_targets_end_to_end`（可选但推荐，一次证明两半可组合）：`collect_search_targets` 产出的 targets 直接喂 `search_targets` 对 `expected.queries`（34×7=238 条 0 diff）——与现有 `search_matching_half`（TS targets 输入）并行；两条都 0 diff ⇒ Rust targets ≡ TS targets 且 Rust matching ≡ TS matching。
  3. 断言计数：`cases("search").len() == 34`、`queries_total == 238`、`known-deviations == 0`（打印读数，照现有测试口径）。
- **用例清单（34，`crates/md-core/tests/oracle/snapshots/search/`）**：
  - 夹具 20：`fixture-basic`、`fixture-markdown-all-syntax`、`fixture-markdown-all-syntax.min`、`fixture-markdown-block-markers`、`fixture-markdown-core-basic`、`fixture-markdown-find-replace`、`fixture-markdown-footnotes`、`fixture-markdown-html-blocks`、`fixture-markdown-indented-code-find`、`fixture-markdown-math-widget`、`fixture-markdown-mermaid-widget`、`fixture-markdown-edge-bad-frontmatter`、`fixture-markdown-edge-cjk-emoji`、`fixture-markdown-edge-crlf`、`fixture-markdown-edge-deep-nesting`、`fixture-markdown-edge-empty`、`fixture-markdown-edge-html-blocks`、`fixture-markdown-edge-mixed-eol`、`fixture-markdown-edge-table-footnotes-links`、`fixture-markdown-edge-unclosed-fence`；
  - 合成 14：`synthetic-bom`、`synthetic-bom-frontmatter-crlf`、`synthetic-crlf`、`synthetic-empty`、`synthetic-entities`、`synthetic-frontmatter-bad-yaml`、`synthetic-frontmatter-only`、`synthetic-mixed-eol`、`synthetic-nested`、`synthetic-no-trailing-newline`、`synthetic-setext-vs-hr`、`synthetic-unclosed-fence`、`synthetic-unicode`、`synthetic-whitespace`。
- **覆盖评估**：现有 34 例已含 table/footnotes/links（`edge-table-footnotes-links`、`all-syntax`、`find-replace`）、html 块（`html-blocks`/`edge-html-blocks`）、math/mermaid（`math-widget`/`mermaid-widget`）、缩进代码（`indented-code-find`）、inlineCode/entities/unicode/CRLF/BOM/空/嵌套。**缺口（建议 R4-2 补 2–3 个合成用例，走 `cases.ts` + 重生成 + 审阅 diff）**：① 表格 cell 含行内记号（`**x**`/链接）→ `lossy=true`；② inline HTML/脚注引用/inline math → `lossy=true`；③ 段落软换行（inline text 含 `\n`）跨行正则（`\s+`）边界（§5 P2）。补用例属 Rust Core `crates/md-core/tests/oracle/cases.ts`（R4-2 写区含 `crates/md-core/**`）+ 重生成快照；**不得手改快照**。

## 4. `SEARCH_MAX_*` / 取消 / 进度 / 截窗与 targets 的关系

**总原则：targets 是「每文件纯抽取」，与上限/取消/进度/批/截窗正交；后者全部在跨文件引擎循环（`crates/host` 的 `search`）与事件映射层。** `collect_search_targets` 不读 `SEARCH_MAX_*`、不查取消、不报进度、不截窗。

| 机制 | 旧 TS 位置/值 | 归属 | 与 targets 的关系 |
|---|---|---|---|
| 查询校验 | `search-engine.ts:86-107`：含 `\n`/`\r` → `invalid-query{newline}`；`trim()===''` → `empty`；非法正则 → `done{0,0,false}`（不读文件） | 引擎（事件层） | targets 抽取前；`search_targets` 的 `invalid` 只用于文内查找（`find.ts`），跨文件引擎按旧 `scanTexts` 口径（非法正则→done 0） |
| 文件跳过 | `search-engine.ts:32-51,120-143`：`SEARCH_MAX_FILE_CHARS=10_000_000`（`size` 已知超阈短路不读；无 size 读后按 `text.length` 兜底）；`SEARCH_BINARY_SNIFF_CHARS=8000` 前 8K 含 `\u0000` 跳过；`read` 抛错跳过；**跳过判定单源在引擎**（`search-node.ts` 只 stat 供 size） | 引擎（读盘层） | 在 `parse_document`/targets 之前：超阈/NUL/读错文件不产 targets、不匹配 |
| 命中上限 | `SEARCH_MAX_HITS=1000`；触发即 `truncated=true`，后续文件不再扫 | 引擎（命中层） | targets 不设上限；命中来自 `search_targets`（或行级匹配），引擎计数截断 |
| 命中文件上限 | `SEARCH_MAX_MATCH_FILES=200`；达到即 `truncated=true` | 引擎 | 文件级；targets 无此概念 |
| 进度 | `SEARCH_PROGRESS_EVERY=500`：每扫 500 个文件一报（跳过的也计 `scanned`） | 引擎 | 与 targets 无关；`progress{scanned,total}` |
| 批次 | `SEARCH_BATCH_SIZE=50`；缓冲到 50 或文件边界 flush；**一批不跨文件** | 引擎 | 与 targets 无关；`batch{matches}` |
| preview 截窗 | `SEARCH_MAX_PREVIEW_CHARS=500`、`SEARCH_PREVIEW_CONTEXT=100`（`clipPreview`，`search-engine.ts:184-213`）；`from/to` 行内绝对偏移不变、`previewFrom/To` 窗内偏移 | 引擎（事件映射） | targets 只给 `sourceFrom/sourceTo`；行号/preview 由引擎从源码行算（见 §5 P1/P2） |
| 取消 | `shouldContinue` 每文件前询问（`search-engine.ts:120-124`）；false → `cancelled{scanned}` 终态（不 flush、不发 done）；`host_search_cancel` 单向 + generation | 引擎（线程/取消令牌） | targets 无取消；每文件边界检查 |
| generation | 每个事件带 `generation` 原样回显；渲染层按 generation 丢旧轮（`search-service.ts`） | 引擎/事件层 | targets 无关 |
| 后台线程 | Tauri 后台线程（`std::thread`/async + 取消令牌），不阻塞 UI（Lead 裁定 ②） | `crates/host`/`app` | targets 在后台线程内调用 `parse_document` + `collect_search_targets`（纯函数，无共享状态） |

## 5. 需 Lead 决定项（R4-2 开工前）

### P1（已裁定，Lead 2026-12-23）跨文件搜索语义：**A-2 保旧**

**裁定**：**A-2 保旧**——**Tauri 跨文件搜索保持旧 `scanTexts` 行级原文**（不改为 targets；与 browser/e2e 腿一致）；**不采用 A-1**（targets 渲染文本）；A-3（两腿统一 targets）不采用。理由：旧 1.12.2 跨文件搜索 = `scanTexts` 按行对原文跑 `compileMatcher`（`packages/host/src/search-engine.ts:120-198`，不解析、不用 targets）；A-1 会改变结果语义（markup/HTML/数学/表格/code 围栏/URL/跨行正则差异）且与 browser/e2e 腿不一致，不符合「搜索与旧实现等价」。`collectSearchTargets` 只在文内查找（`editor-core/find.ts`）与 oracle 生成器里用。

**对引擎的结论**：

- **引擎 = 行级**：`crates/host/src/search.rs` 现有最小行级引擎（`search_text`/`search_file`）**补全**为旧 `scanTexts` 语义（`SEARCH_MAX_*`/取消/generation/进度/批/截窗），**不消费 `collect_search_targets`**；与旧 `packages/host/src/search-engine.test.ts` 语义逐条对齐（oracle 搬运）。
- **`collect_search_targets` = 纯能力/oracle**：Rust 仍在 `crates/md-core` 实现（oracle 34 例 `expected.targets` 0 diff）但 **R4-2 生产消费者=无**（留未来 in-doc find/能力储备，ADR-0003 D4/D6 修订按此口径）；`search_targets` 匹配半边不变（文内查找/未来用）。
- **`crates/host` 依赖**：A-2 下跨文件引擎**不需要** `fye-md-core`（不加 `crates/host/Cargo.toml` 依赖；`fye-md-core` 只在 A-1/未来 in-doc find 时才需）。
- **引擎规格（A-2，供 Rust Core 落码）**：
  - 输入/输出/事件形状：照旧 `SearchEvent`（`batch{matches}`/`progress{scanned,total}`/`invalid-query{empty|newline}`/`cancelled{scanned}`/`done{matchCount,fileCount,truncated}`，带 `generation`），与 `packages/host/src/contracts.ts`/`crates/ipc/src/search.rs` 同形。
  - 查询校验：含 `\n`/`\r` → `invalid-query{newline}`（不读文件）；`trim()===''` → `empty`；非法正则 → `done{0,0,false}` 不读文件（旧 `search-engine.ts:86-107`）。
  - 按行匹配：行号 1 基、`from/to` 行内偏移（UTF-16）、`preview` 原文行截窗（`SEARCH_MAX_PREVIEW_CHARS=500`、`SEARCH_PREVIEW_CONTEXT=100`、`clipPreview` 同旧 `search-engine.ts:184-213`；`from/to` 行内绝对偏移不变、`previewFrom/To` 窗内偏移）；行尾 `\r` 剥（CRLF 夹具）；`caseSensitive`/`word`（ASCII `[A-Za-z0-9_]` 边界）/`regex` 透传；跨行不匹配（正则按行）。
  - 文件跳过（引擎单源）：`SEARCH_MAX_FILE_CHARS=10_000_000`（`size` 已知超阈短路不读；无 size 读后 `text.length` 兜底）；前 `SEARCH_BINARY_SNIFF_CHARS=8000` 含 `\u0000` 跳过；`read` 抛错跳过；跳过文件也计 `scanned`；`IGNORED_DIRECTORIES`/`isMarkdownFile`/深度 12/符号链接跳过/size `stat` 由 `crates/host` 读盘层（`search-node` 语义）提供，引擎不做遍历决策（旧 `search-node.ts:8-30,67-109`）。
  - 上限：`SEARCH_MAX_HITS=1000`（触发 `truncated=true` 即停扫）；`SEARCH_MAX_MATCH_FILES=200`（达到即 `truncated=true`）；批次 `SEARCH_BATCH_SIZE=50`（文件边界也 flush；一批不跨文件）；进度 `SEARCH_PROGRESS_EVERY=500`（每 500 文件一报，跳过的也计 `scanned`）。
  - 取消：每文件前查取消令牌（`shouldContinue` 语义）→ `cancelled{scanned}` 终态（不 flush、不发 done）；`host_search_cancel` 单向 + generation；新轮开始旧轮事件按 generation 丢弃（渲染层 `search-service.ts`）。
  - 后台线程：Tauri 后台线程（`std::thread` + 取消令牌 / async）不阻塞 UI；每轮 generation 串行。
  - 等价性验收：旧 `packages/host/src/search-engine.test.ts` 语义（无效查询/按行/CRLF/batch/progress/取消/上限/二进制与超尺寸/preview 截窗/排序）逐条搬运为 Rust 单测（或 oracle 夹具）；`global-search.spec.ts`（H6）e2e 期望不变（browser 腿）+ R4-4 真机 Tauri 搜索格。
  - 不做：不接 `collect_search_targets`、不跑 `parse_document`、不改 `scanTexts`（browser/e2e 腿保留）。

> 历史选项留档（不采用）：**A-1** Tauri 跨文件 = `read → parse_document → collect_search_targets → search_targets → SearchMatch`（渲染文本；改变旧行为 + 与 browser 腿不同；需锋哥确认）；**A-3** 两腿统一 targets（改 browser 引擎/e2e）。

### P2（A-2 下落点，差异说明）

- **P2 本节（A-1 影子）已废弃**：A-1 下的「跨行命中按行裁切/丢弃」在 A-2 不存在——行级引擎按行匹配，正则不跨行，与旧 `scanTexts` 同。
- **A-2 需注意的等价点**（对应旧 `search-engine.test.ts`，均为 Rust 行级引擎的验收项）：① 同行多个命中逐个产出、`from/to` 行内偏移；② CRLF 行尾 `\r` 不进 preview/偏移；③ 零宽匹配防死循环（`a*` 等零宽命中跳过/推进）；④ 跨行复用 matcher 不串状态（旧 `lastIndex` 纪律；Rust `regex` 无状态问题，但每行匹配语义须等价）；⑤ `word` 边界按 ASCII `[A-Za-z0-9_]`、`regex` 与 JS RegExp 的已知差异（lookahead/lookbehind/反向引用——旧 `crates/host/src/search.rs` 头注已记「Rust regex 非 JS RegExp」，A-2 下须在 R4-2 票面登记为已知差异或对非法 regex 走 `InvalidRegex`/无命中口径与旧 `compileMatcher` 对齐）；⑥ preview 截窗 500/100 与绝对 `from/to` 不变；⑦ 批次不跨文件、文件边界 flush；⑧ 进度每 500 文件、跳过也计 `scanned`；⑨ 取消终态不 flush、`cancelled{scanned}`。
- **说明**：`global-search.spec.ts` e2e 的查询是「needle/TODO/regex `n\d+`/非法 `[`」等普通文本，A-2 行级与旧行为一致；browser/e2e 腿仍走 `scanTexts`（TS），Tauri 腿走 Rust 行级引擎；两腿同语义。

### P3 `crates/host` 依赖与落点

- **A-2 下 `crates/host` 不需要 `fye-md-core` 依赖**（跨文件引擎行级，不消费 targets）；`crates/host/Cargo.toml` 不加。若未来做 in-doc find（或改选 A-1），再加 `fye-md-core = { path = "../md-core" }`（Rust Host/Platform 落；无新第三方依赖；crate-boundaries §3 目标方向，Architect review 已给）。`crates/md-core` 不加 fs/tauri 依赖。
- 事件/command：`host_search_start`（`SearchStartInput`，`crates/ipc/src/search.rs`）、`host_search_cancel`（单向）、`host://search/batch`（`SearchEvent`，带 generation）——52 条不变、无新 command；handler 落 `feiye-app`（`apps/desktop/src-tauri/src/**`）+ 引擎 `crates/host/src/search.rs`；后台线程（`std::thread` + 取消令牌，或 async）不阻塞 UI；每轮 generation 单例/串行（旧 `search-bridge` 语义）。
- 前端：`search-service.ts` 的 Tauri 腿新增 `createTauriSearchService`（bridge `search` 组）；browser/Electron 腿不变（`search-service.ts:1` `scanTexts` 浏览器腿；Electron 腿旧桥）。R4-2 写区：`crates/host/**`、`crates/md-core/**`；前端桥/适配需 Lead 扩 R4-2 写区或另票（`apps/desktop/src/**` 属 Frontend）——**需 Lead 定**。

### P4 `crates/search` 是否拆

- M4 不拆（crate-boundaries §2：`search` M4 再拆；R4-2 落 `crates/host/src/search.rs` 行级引擎）；如后续拆 `crates/search`，`collect_search_targets` 仍在 `crates/md-core`（纯函数）不动。

## 6. ADR-0003 D4/D6 修订（原文与改法）

**原文（ADR-0003，保留不改）**：

- D4 第 3 条：`crates/md-core/src/search.rs`：「单文件源码级 `search(text, query, opts)` 改为 **target-based 匹配半边**（…**不实现 `collectSearchTargets`**；oracle 用 TS 生成的 targets）。」
- D4 第 2 条（`table.rs`）：「…若 R2-3 决定 `collectSearchTargets` 迁 Rust，再恢复源码级表格扫描并同步改本 ADR。」
- D6：「**搜索口径**：Rust 只承接**匹配半边**（`compileMatcher`/`searchTargets` 语义，供 R4-2 `crates/search` 复用）；`collectSearchTargets` 不迁 Rust（R2-3 票面写清，Lead 落票）。」

**改法（追加 M4 修订节，不改原文；见 ADR-0003「M4 修订（2026-12-23）」）**：

- D4：`collectSearchTargets` 由「留 TS、Rust 不实现」改为「**R4-2 选 A：Rust 在 `crates/md-core` 实现同语义 `collect_search_targets`（纯能力/oracle；**P1=A-2 下 R4-2 跨文件搜索不消费**，留未来 in-doc find；旧 TS 生成 targets 作 oracle 34 例 0 diff）；TS `collectSearchTargets` 仍留 TS（`editor-core/find.ts` 编辑期查找 + browser/e2e 腿 + oracle 生成器），D2/D3 不变；`crates/md-core` 恢复内部源码级表格扫描（`parseTableSource` 语义，仅服务 targets 抽取，不作为编辑期 helper 导出）；`search_targets` 匹配半边不变。**「不实现 `collectSearchTargets`」改为「Rust 实现 `collect_search_targets`；匹配半边仍 `search_targets`」**」。**P1=A-2：Tauri 跨文件搜索保持旧 `scanTexts` 行级原文（`crates/host/src/search.rs` 补 `SEARCH_MAX_*`/取消/generation/进度/批/截窗）；A-1 不改。**
- D6：「`collectSearchTargets` 不迁 Rust」改为「**迁 Rust（R4-2 选 A）**；`crates/md-core` 的 `collect_search_targets` 为纯能力/oracle（P1=A-2 下 R4-2 生产消费者=无）；TS 保留调用点（find/browser 腿/oracle）按 D2/D3；R2-3 票面「不迁」由本 M4 修订取代（R2-3 已关票，历史不改）」；其余（匹配半边、oracle 差分、`known-deviations`）不变。
- D13（2a 保留 browser/e2e 腿）不变；R4-6 范围=import 审计/边界/死代码候选，不改名不删整篇。

## 7. 落地顺序（供 Rust Core）

1. **R4-2a（纯能力/oracle；P1 已定，不阻塞）**：`crates/md-core` 恢复内部表格源码切分 + `collect_search_targets` + 类型/re-export；`oracle_diff.rs` 加 `search_target_collection`（34/34 0 diff）与 `search_targets_end_to_end`（238 条 0 diff）；补 2–3 个合成用例（§3.1 缺口）如需；`known-deviations` 0；`cargo test -p fye-md-core -j 2`、fmt/clippy。**R4-2 生产消费者=无（P1=A-2）**，不接 `host_search_*`/不新增 command。
2. **R4-2b（P1=A-2）**：`crates/host/src/search.rs` **行级引擎**补全（旧 `scanTexts` 语义：`SEARCH_MAX_*`/取消/generation/进度/批/截窗 + 跳过判定 + preview 截窗）+ 单测（旧 `search-engine.test.ts` 语义逐条搬运；CRLF/上限/取消/preview/二进制与超尺寸/排序）；**不加 `fye-md-core` 依赖、不消费 `collect_search_targets`**；读盘遍历/`stat`/深度 12/忽略目录/符号链接跳过由 `crates/host` 读盘层（旧 `search-node` 语义）提供。
3. **R4-2c**：`host_search_start/cancel` + `host://search/batch` 接线（`apps/desktop/src-tauri/src/**`）+ 前端 `createTauriSearchService`（`apps/desktop/src/**`，Lead 扩写区/另票）+ `search-service` 单测；`host://search/batch` 事件带 generation。
4. **R4-2d**：真机/CI 验证（Tauri 搜索、取消、进度、大工作区、截窗、CRLF；R4-4 真机格）。

## 8. 证据索引

- 旧 TS：`packages/markdown-core/src/search.ts:22-69,94-283,288-343,346-358`；`packages/markdown-core/src/index.ts:72`；`packages/editor-core/src/find.ts:12,129-137,204,219`；`packages/host/src/search-engine.ts:32-51,74-198,184-213`；`packages/host/src/search-node.ts:30,67-109`；`packages/host/src/contracts.ts`（`SearchEvent`/`SearchMatch`/`SearchFileInput`）；`apps/desktop/src/services/search-service.ts:1,39-70`。
- Rust：`crates/md-core/src/search.rs:35-115,119,178-245,247-327`；`crates/md-core/src/ast.rs:23-39,56-90`；`crates/md-core/src/blocks.rs:87-98`；`crates/md-core/src/parse.rs:54-65`；`crates/md-core/tests/oracle_diff.rs:288-327`；`crates/md-core/tests/oracle/gen.oracle.test.ts:88-96,204-215`；`crates/host/src/search.rs:21-75,199-225`；`crates/ipc/src/search.rs`；`crates/host/Cargo.toml`（现无 `fye-md-core`）。
- 旧仓：`HEHY/src/packages/markdown-core/src/search.ts`、`HEHY/src/packages/host/src/search-engine.ts`、`HEHY/src/packages/host/src/search-node.ts`、`HEHY/src/tests/e2e/global-search.spec.ts`（H6）。
- 决策/方案：`docs/status/r4-decisions.md` ②、**P1 裁定（Lead 2026-12-23）：A-2 保旧**（`docs/status/r4-2-search-targets.md` §5）、`docs/status/r4-readiness.md` §2.3、ADR-0003 D4/D6/D13（M4 修订）、`crates/md-core/docs/oracle-diff.md` §7.5。
