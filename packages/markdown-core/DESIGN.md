# markdown-core 设计（W0-3 / M0-5）

- **状态**：草案 v1.2（已对齐 ADR-0001、GLOSSARY、票 W0-3、M0-5；Windows-only 见 §0.1，双运行时见 §0.2）
- **写区**：`packages/markdown-core/**`
- **依赖方向**：`markdown-core`（纯 TS）← `editor-core` / `widgets` / `export` / `host`
- **禁止依赖**：DOM、CodeMirror、Electron、Node 内置模块。Node 与 Web Worker 里都能跑。

这个包负责：一份 Markdown 文本 → ① 全项目共用的**块模型**（编辑期与导出期对齐的合同）② remark AST 与文档查询（大纲、TOC、搜索、统计、链接）。

不负责：编辑期语法树（Lezer 在 editor-core）、装饰、渲染、导出格式、文件 IO。

一句话：**用户可见的结构（大纲、TOC、搜索、字数）与导出的真相以这里为准；编辑期热路径不经过这里。**

---

## 0. 与既有决策的对齐

| 来源 | 约束 | 本文落点 |
|---|---|---|
| GLOSSARY | 「块」= 可独立渲染的最小结构单元；展开以块为粒度 | §4 |
| ADR-0001 | 纯 TS；块模型类型由本包导出，editor-core 把 lezer 节点映射成同一套类型 | §2、§4 |
| 票 W0-3 | `BlockKind` + `BlockInfo {kind, from, to, depth?, attrs}`；`parseDocument(markdown)`；UTF-16 offset；只走 `exports` 公开入口 | §4 |
| 票 M0-5 | 大纲/TOC 数据接口（后续票） | §5、§6 |
| widget 契约（ADR-0001，Architect 裁） | 6 类 kebab kind：image / math-inline / math-block / mermaid / html / table；围栏代码块不是 widget；`toc` 不进 v1 | 本文不导出 widget 词汇表；`[TOC]` 见 §5 |

**一处命名冲突要 Architect 定**：ADR-0001 写 `BlockKind`/`BlockRange`/`BlockAttrs`，票 W0-3 写 `BlockKind`/`BlockInfo`。建议以票为准：`BlockInfo` 是「一个块」，`BlockAttrs` 是它的属性载荷，ADR 里的 `BlockRange` 改成引用 `BlockInfo`。

### 0.1 平台假设：Windows 11 x64（唯一目标）

- **文本原样保留**：CRLF、混合换行、BOM 都不由本包归一化。此前「单一文本表示 = LF」的说法作废。
- **BOM**：由 Host 在打开时剥离并记录（`hadBOM: boolean`），保存时写回。本包拿到的文本不带 BOM，`offset` 相对 BOM-less 文本。
- **CRLF 的 offset**：`position.offset` 是原始字符串索引，`\r` 计 1；`from/to` 与 CM6 的 `positionAt` 同一口径，两棵树才对得上。行号按 `\r\n`/`\n`/`\r` 三种换行数。
- **路径**：只做字符串处理，不解析盘符/UNC；`C:\...`、`\\server\share`、`file:///C:/...` 原样返回，交由 Host 校验。
- **frontmatter 的 YAML**：Windows 常见 UTF-8 BOM + CRLF，剥离后交给 `yaml` 解析；不假设 LF。

### 0.2 双运行时假设（Electron 渲染层 / 纯浏览器）

渲染层会跑在浏览器里（`file://` 或 `http://`），本包因此保持**同构纯 TS**：

- 只吃字符串、只吐数据。不碰 DOM、不碰 `fs`/`path`/`process`/`Buffer`/`node:*`、不读环境变量。浏览器 E2E 与 Node 单测跑的是同一份 `parseDocument`。
- 不判断运行环境（不写 `typeof window`、`process.versions.electron` 之类分支）；需要平台能力由外壳注入，本包不需要任何平台能力。
- 文件 IO 全在外壳侧 `FileService`（`packages/host`）：本包拿到的已经是文本；BOM 剥离、EOL 保留、保存写回都是外壳的事。
- 路径只当不透明字符串：不解析盘符/UNC，不拼 URL，不做相对路径解析——那是 `resolveAsset`（editor-core 依赖注入）与 Host 的事。
- `yaml` 用浏览器构建；`unified`/`remark-*` 全 ESM，可在浏览器直接跑。不做 Node 专属优化（无 `Buffer.toString` 加速之类的分支）。
- 在大文档下列表/大纲计算放到 Worker 时，传输只用可结构化克隆的普通对象；本包不持有任何跨线程句柄。

---

## 1. 为什么有两棵树，怎么分

| 维度 | Lezer（editor-core 内） | remark / mdast（本包） |
|---|---|---|
| 用途 | 编辑期语法、装饰决策、widget 定位 | 块模型的**权威**、大纲、TOC、搜索、统计、导出 |
| 增量 | 是，每次按键可用 | 否，全量解析 |
| 10k 行耗时 | 视口内 <1ms | 约 40–100ms（待基线） |
| 位置 | `node.from/to`（UTF-16 offset） | `position.offset`（UTF-16 offset） |
| 扩展 | `@lezer/markdown` 自定义扩展 | remark 插件 |

**纪律**（进 code review 清单）：

1. 两棵树之间**不交换节点**，只交换 `(offset, version)`。要跨树信息，就拿 offset 去另一棵树查。
2. 装饰/展开/光标行为只信 Lezer；绝不用 mdast 的 `position.end` 决定隐藏哪几个字符——setext 标题、引用定义的边界两棵树有已知差异。
3. 用户可见结构（大纲、TOC、搜索行号、字数）只信 remark。
4. mdast 视为**只读**：本包不做 transform（transform 会改 position，污染回映射）；类型用 `readonly`，dev 下冻结顶层。
5. 块模型（`BlockInfo[]`）是**两条解析路线的唯一合同**：editor-core 从 lezer 产、本包从 remark 产，必须能逐块对齐（§7）。

---

## 2. 快照与位置不变量

位置一致性是最容易被 bug 咬的地方，先钉死：

- **单一文本表示**：原样内容（不 trim、不做 Unicode NFC 归一化），换行符原样（CRLF/混合保留），BOM 已由 Host 剥离。
- **不做换行归一化（修正上一版）**：CM6 的 lezer 与 remark 都能处理 CRLF/混合换行，且两边的 `offset` 都是原始字符串索引，天然同口径。归一化反而会引入「编辑前后字节不一致」与「position 与原文对不上」两个坑。唯一例外是 BOM：Host 剥离一次并在保存时写回，全链路用 BOM-less 文本。
- **offset 单位**：UTF-16 code unit，从 0 起，`\n` 计 1。与 CM6 的 `positionAt` 完全一致。
- **行/列**：行 1-based（与 remark 一致），列 1-based（remark `column` 语义）。对外以 `offset` 为主，行列为辅。
- **快照带版本**：`parseDocument(text, { version })`；所有位置属于该版本。跨版本使用 = bug；editor-core 消费大纲时校验 `version`，不等就丢弃等下一轮。
- **AST 可结构化克隆**：不塞函数、DOM、类实例，能整体进 Worker；测试用 `structuredClone(ast)` 断言。

---

## 3. 块模型（票 W0-3 的交付物）

```ts
// packages/markdown-core/src/blocks.ts —— 全项目共用，只导出类型与常量
export type BlockKind =
  | 'heading' | 'paragraph' | 'blockquote' | 'list' | 'listItem'
  | 'code' | 'table' | 'thematicBreak' | 'html'

export interface BlockInfo {
  kind: BlockKind
  /** UTF-16 offset，含块起始标记（如 `#`、围栏行） */
  from: number
  /** UTF-16 offset，不含块后的空行 */
  to: number
  /** 嵌套深度 = 祖先容器（list/listItem/blockquote）个数；顶层为 0。所有块都带 */
  depth?: number
  /** 块的结构属性；字段见下表 */
  attrs: BlockAttrs
}

export interface BlockAttrs {
  /** heading: 1–6 */
  level?: number
  /** code: 围栏语言（info string 的第一个词），无则空串 */
  lang?: string
  /** code: 是否围栏（false = 缩进代码块） */
  fenced?: boolean
  /** list: 有序/无序 */
  ordered?: boolean
  /** listItem: 是否任务项，以及勾选状态 */
  task?: boolean
  checked?: boolean
  /** table: 对齐行与列数 */
  align?: readonly ('left' | 'center' | 'right' | null)[]
  columns?: number
  /** html: 块级/行内 */
  block?: boolean
}
```

### 3.1 `parseDocument`

```ts
export interface ParseDocumentOptions {
  version?: number        // 默认 0
  gfm?: boolean           // 默认 true
}

export interface ParsedDocument {
  ast: Root                       // mdast，只读、可结构化克隆
  blocks: readonly BlockInfo[]    // 文档顺序（from 升序），全部块级节点；容器与子块是包含关系（depth 区分）
  version: number
  text: string
}

export function parseDocument(markdown: string, opts?: ParseDocumentOptions): ParsedDocument

/** widget 渲染用的 mdast 节点白名单（六类 kind 用得到的），见 §3.5。
 *  editor-core 的 WidgetContext.node 与 widgets/render 共用；只导出类型，不导出 remark 运行时。 */
export type MdNode = Image | InlineMath | Math | Code | Html | Table

/** 片段解析：与 parseDocument 同一条 remark 管线，供 editor-core 投影 widget 节点。
 *  编辑期不自己解析 Markdown，避免第三条解析路线（ADR-0001）。 */
export function parseFragment(markdown: string): Root
```

- **同步、纯函数、无全局状态**。unified 只 `parse` 不 `process`（`remark-parse` 的 parse 是同步的），所以不引入 Promise。
- `blocks` 覆盖**所有块级节点**（不只是顶层）：顶层块 + 列表项/引用内部的段落、代码、子列表都列出，`depth` = 祖先容器个数。容器与其子块是包含关系（`list ⊃ listItem ⊃ 段落`），消费方按 `kind`/`depth` 过滤；`from` 升序、同起点容器在前。这样 W0-4 与 Lezer 是逐节点对齐，不用猜「哪些嵌套层级算块」。
- 空文档 / 只有空白 → `blocks: []`，`ast` 为空的 root。
- 只通过包 `exports` 暴露 `parseDocument`、类型、常量；内部模块不深导出。

### 3.2 块扫描语义（每类都必须有表驱动用例）

| kind | 覆盖 | `from` 起点 | `to` 终点 | 备注 |
|---|---|---|---|---|
| `heading` | ATX `#`、setext `===`/`---` | `#` 或标题文本行首 | 标题末字符（setext 含下划线行） | `attrs.level` |
| `paragraph` | 连续文本行 | 首行行首 | 末行行尾 | 软换行不拆块 |
| `blockquote` | `>` 嵌套 | `>` | 最后一行行尾 | `depth` 按祖先容器数 |
| `list` | 有序/无序，紧凑/松散 | 首项标记 | 末项行尾 | `attrs.ordered` |
| `listItem` | 列表项（含嵌套） | 项标记 | 项末行行尾 | `depth`、`task`、`checked` |
| `code` | 围栏（含 info）、缩进 | 围栏行首 / 缩进行首 | 结束围栏行尾 / 末行行尾 | `attrs.lang`、`fenced` |
| `table` | GFM 表格 | 表头行行首 | 末行行尾 | `align`、`columns` |
| `thematicBreak` | `---`/`***`/`___` | 行首 | 行尾 | 与 setext 区分 |
| `html` | 块级 HTML 标签段 | 首行行首 | 末行行尾 | `attrs.block` |

边界用例（票里点名，测试必须有）：空文档、只有空白、纯 CRLF、混合换行（`\r\n` 与 `\n` 混排）、无结尾换行、setext 与 thematicBreak 混淆、列表项内嵌套代码块、带 BOM 的文本（Host 剥离后）。

---

## 3.5 `MdNode`：widget 渲染的节点形状（W0-3 落地，M0-1 收窄为白名单）

ADR-0001 定：widget 消费的 `node` 类型来自本包。M0-1 起**不再是 `Nodes` 全联合**，而是六类 widget 用得到的**白名单子集**：

```ts
// packages/markdown-core/src/parse.ts
export type MdNode = Image | InlineMath | Math | Code | Html | Table
```

- 收窄发生在 **1 个文件、1 处定义**：`MdNode` 只在 markdown-core 定义，`editor-core/src/widget-api.ts` 与 `packages/widgets/src/render` 都只 `import type` / re-export，三处一个形状。
- 为什么不「窄字段子集」：表格单元格里可以有行内格式（粗体/链接/行内代码），拍成 `text` 会丢格式，而导出的 `renderToHtml` 与编辑期必须是同一段渲染代码——两者都吃 mdast 形状，就不会出现两套读取器。
- 白名单直接挡掉误用：widget 拿不到 `paragraph`/`list`/`root`，`node.type` 的穷举 switch 才是完备的；新增 kind 必须同时扩这行联合（跨包契约变更，走 ADR）。
- 字段仍是**约定**：widgets 只读下表字段，其余（`position`/`parent`/`data`）不保证可信：
  | kind | mdast 类型 | 读取字段 |
  |---|---|---|
  | `image` | `image` | `url` / `alt` / `title` |
  | `math-inline` | `inlineMath` | `value` |
  | `math-block` | `math` | `value` |
  | `mermaid` | `code`（`lang === 'mermaid'`） | `lang` / `value` |
  | `html` | `html` | `value` |
  | `table` | `table` | `align` / `children`（`tableRow[]` → `tableCell[]` → `children` 为行内节点，`text` 节点的 `value` 是纯文本） |
- 编辑期的 `node` 由 editor-core **调本包的解析**投影，不再手搓正则：`parseFragment(source)` 走与 `parseDocument` 完全相同的 remark 管线（`remark-parse` + gfm + math），editor-core 从结果里取第一个目标节点；取不到才用字面量兜底（字段齐全、类型合法，widget 按 `source` 显示原文）。
- `BlockInfo.attrs`（`lang`/`align`/`task`…）是 lezer 侧内部数据，**不进 widget 契约**；widget 需要的值从 `node` 拿。
- 公式：`parseDocument` 常开 `remark-math`；块级识别在编辑期由 `isMathBlockSource`（`math.ts`）按 micromark 规则做，`mathBlockTex` 产出与 `math.value` 逐条对齐（`math.test.ts` 直接拿 remark 当裁判）。


## 4. 文档对象 API（M0-5 范围）

M0-5 交付两个纯函数，不引入 `MarkdownDocument` 包装对象——消费者已经有 `parseDocument()`
的快照（`ast` + `text` + `version`），再包一层没有收益，反而多一处状态要跟版本对齐。

```ts
export function parseDocument(markdown: string, opts?: ParseDocumentOptions): ParsedDocument
export function headingIds(ast: Root): Map<number, string>   // M0-5，key = 标题 from 偏移
export function buildOutline(ast: Root): OutlineNode[]       // M0-5

export interface OutlineNode {
  id: string        // GitHub 风格锚点，文档内唯一（重复加 -1、-2）
  level: number     // 1–6
  text: string      // 去掉行内标记的纯文本
  line: number      // 1-based
  from: number      // 标题节点起点（含 # / setext 下划线行），UTF-16 offset
  to: number        // 半开区间终点，可直接 text.slice(from, to)
  children: OutlineNode[]
}
```

设计取舍：

- **纯函数按需调用**：大纲不预计算、不进 `ParsedDocument`，文档变了整棵重建；
  调用方按 `version` 丢弃过期结果，本包不留缓存（缓存归于调用方）。
- **id 只有一个来源**：`headingIds()`。它遍历**所有** heading（含空标题、纯标点标题），
  每个都消耗一次 slug 占位；`buildOutline` 内部调它，导出 HTML 也调它。不许在 export 里
  另跑 slugger，也不许靠「两边遍历顺序一致」对齐——导出按块拼装、大纲按树遍历，顺序天然不同。
- `headingIds` 以 `from` 为 key（同一 AST 内稳定定位）：export 拿节点位置查表，不依赖对象身份，
  也不用数「第几个 heading」。**标题缺 `position.offset` 直接抛错**：那只能是手搓 AST 的违约，
  兜底 0 会让多个无位置标题在 Map 里互相覆盖、id 错位。
- 字段与 M0-5 票面一致；DESIGN 早期草案里的 `slug` / `offset` / `raw` 已去掉：
  `id` 就是锚点，`from`/`to` 就是位置，`raw` 调用方用 `text.slice` 自己取。
- `tocOffset()` / `stats()` / `links()` / `search()` 仍是后续 wave 的事，接口形状到票再定。

---

## 5. 大纲与 TOC（M0-5）

- 来源：mdast 的 `heading` 节点。代码块里的 `#` 天然不算——这是选 remark 而不是行扫描的理由。
  递归整棵树，块引用 / 列表里的标题也进大纲（文档顺序）。
- 层级归一化：`#` 后直接跟 `###` 时 `###` 挂到 `#` 下，不补空节点（Typora 大纲面板也如此）；
  文档以 h3 开头也不造伪根。
- 空标题（`#` 后无可见文本）：**不进大纲树，但仍占一个 id**（导出要给它 `<h* id>`）。
  纯标点标题有可见文本，进树、id 兜底 `section`。
- `id`：`github-slugger@2.0.0`（小写、空格 → `-`、去标点与 emoji、中文保留、重复加 `-1`），
  与导出 HTML 锚点同源，避免两套算法跑偏。纯标点标题兜底 `section`。
- `text`：自写行内提取（不走 `mdast-util-to-string`）：行内代码/强调/链接取文本，
  行内公式取 TeX 原文，图片取 `alt`（含 `imageReference`），行内 HTML 去标签留文本、注释丢弃，
  软换行按空格接，连续空白折叠。
- **已知限制**：`stripHtml` 用 `<[^>]*>` 正则，HTML 属性值里含 `>` 时会截错位
  （`# a <b title="x>y">bold</b> c` → `a y">bold c`）。标题内这种写法极罕见，修需小扫描器，
  不扩 M0-5 范围。
- `[TOC]`：Typora 行为是「文档里写 `[TOC]`，渲染时展开目录」。v1 不做文档内目录 widget
  （ADR-0001）；将来要文档内目录块，复用同一份大纲快照新增 kind。
- 滚动同步：侧栏点条目 → editor-core 用 `from` 跳转；跳转要等渲染完成后再 `requestMeasure`
  校正一次（渲染态与源码态高度不同），否则落点会偏。滚动 → 高亮当前标题由 editor-core
  用 Lezer 快速判断（允许一帧误差），不调用本包。

---

## 6. 搜索、统计、链接（M0-5）

- **搜索**：按行子串扫描，大小写折叠，中文天然可用，不做分词。可选 `useRegex`、`wholeWord`、`maxResults`（默认 500）。返回 `{ offset, line, column, length, preview }`，preview 截断 120 字符并标出命中区间。单文件全量扫 10k 行是毫秒级；全局索引归 Host。
- **统计**：`chars`（不含空白）、`words`（英文按空白切、CJK 每字 1）、`readingTimeMin`。口径需 QA 对标 Typora，差异写成测试用例。
- **链接**：`links()` 返回 `{ href, text, offset, kind: 'link' | 'image' }`，供 Host 检查失效链接、export 收集资源。

---

## 7. 一致性保障（两棵树不跑偏）

不靠自觉，靠测试：

1. **块对齐测试**（W0-3 建、M0-1 扩）：同一段 Markdown，editor-core 的 lezer 映射出 `BlockInfo[]`，本包 remark 也产 `BlockInfo[]`，断言 `kind + from/to` 一致。差异只能进白名单，且白名单每条要有注释说明原因。fixture 用 `tests/fixtures/basic.md`，单测内联串兜底。
2. **位置不变量**：`text.slice(from, to)` 对每个块的起始行都以合法标记或内容开头（`#`、`>`、`-`、`1.`、围栏、`|`、`<`、`---`）；`to >= from`；**同层块不重叠，容器与其子块按 `depth` 包含**。
3. **边界用例**：空文档、空白、CRLF、无尾换行、setext vs `---`、列表嵌套、围栏内的伪标题。
4. **结构化克隆**：`structuredClone(ast)` 不抛。
5. **性能基线**：10k 行语料，`parseDocument` 耗时进测试输出；超阈值（例如 >150ms）失败并提醒优化——保证「不进输入路径」的前提仍然成立。

---

## 8. 危险点

1. **两棵树位置口径差异**（最高风险）：setext 标题行尾空白、引用定义归属、HTML 块边界。对策见 §1 纪律 2 + §7 对齐测试。
2. **CRLF 位置口径**：两棵树都把 `\r` 当普通字符算 1，但只要有一方（例如自家写的行扫描或 `split('\n')`）按 LF 切行，列号与 offset 就会偏一位。所有按行处理的地方统一用 `lineAt`/`position`，禁止 `split('\n')`；CRLF 用例必须断言 `text.slice(from,to)` 与原文一致。
3. **remark 插件顺序**：`remark-gfm` / `remark-math` / `remark-frontmatter` 顺序影响节点形态（frontmatter 必须最先识别，否则被当 setext/段落）。固定顺序并写测试。
4. **大文档 AST 常驻内存**：10k 行 AST 是几十 MB 级。同一时刻只保留打开文档的 AST；全局搜索用 `searchText`；Worker 结果用完即弃。
5. **transform 污染 position**：export 若需 `remark-rehype` 之类 transform，必须在**深拷贝**或独立 pipeline 上做。本包产出的 AST 是只读输入。
6. **frontmatter YAML 解析失败**：不能挂整篇文档——降级 `frontmatter: null`，原文保留在 AST 的 YAML 节点里（导出原样写回），上抛 `frontmatter-error` 给 Host 提示。
7. **Worker 传输成本**：`structuredClone` 几十 MB AST 会卡几十毫秒。大纲请求只传大纲结果不传 AST；只有导出/全文分析才传全文。
8. **自定义语法三处定义**：Lezer 扩展（editor-core）、remark 插件（本包）、widget kind（widgets）。`widgetKindOfMdast` 只统一后两者名字，Lezer 侧靠 §7 对齐测试兜住。

---

## 9. 依赖清单（Host 统一安装）

registry 实测 latest（2026-11-12）。**精确锁定，不用 caret**（Host 裁定：lockfile 要能复现，升版本走单独变更）。

W0-3 必需（已装）：

| 包 | 版本 | 用途 |
|---|---|---|
| `unified` | `11.0.5` | pipeline 外壳 |
| `remark-parse` | `11.0.0` | markdown → mdast |
| `remark-gfm` | `4.0.1` | 表格、任务列表、删除线、自动链接 |
| `@types/mdast` | `4.0.4` | 类型 |
| `@types/unist` | `3.0.3` | 类型 |

M0-1 追加（已装）：`remark-math 6.0.0`、`mdast-util-math 3.0.0`（`$$` → `math` / `inlineMath`，`MdNode` 白名单依赖这两个声明合并）。

M0-5 依赖（`github-slugger` **已装 2.0.0**，`headingIds`/`buildOutline` 已在用它；下面两行是 frontmatter 票才装）：

| 包 | 版本 | 用途 |
|---|---|---|
| `github-slugger` | `2.0.0` | 大纲 `id` 与导出 HTML 锚点同源（已装、已用） |
| `remark-frontmatter` | `5.0.0` | YAML frontmatter |
| `yaml` | `2.9.1` | frontmatter 解析 |

不装：`mdast-util-toc`（TOC 树约 20 行，自己写更好控制层级归一化与中文）、`mdast-util-to-string` / `unist-util-visit`（标题纯文本要自定义公式/图片/HTML 规则，遍历本是十行递归，通用库反而多一层包装）、任何 Lezer 包、DOM/CM6 相关。

---

## 10. 开放问题

1. `BlockRange`（ADR）vs `BlockInfo`（票）的命名统一，需要 Architect 定（§0）。
2. 块覆盖：**已定，W0-3 实现为「所有块级节点」**（顶层 + 容器内块，`depth` 区分）。行内标记范围仍由 editor-core 从 lezer 直接拿，不进块模型；M0-1 需要行内结构时只加字段。
3. 字数口径与 Typora 对齐，需要 QA 出对比用例。
4. 共享词汇表（`WidgetKind`、`BlockKind`）放本包 `src/blocks.ts`（我提案）还是 GLOSSARY + 类型包，需要 Architect 定。
