# Markdown 全语法渲染矩阵 v0.4

| 项 | 值 |
|---|---|
| 版本 | **v0.4（2026-12-06 QA 按 1.9.0 落地票回填：TY-10 上标／TY-11 下标 `未支持` → `已支持`，TY-15 证据补注释语义；逐条状态除这三条外未动）**；v0.3（2026-11-24 QA 全量重判回填；旧 v0.2.5 的逐条状态与 §0 计数为 2026-11-15/16 快照，已被本版取代）；v0.2（2026-11-12 按用户「支持 Markdown 所有语法并对齐 Typora」口径重排 tier 与批次；v0.1 为实测基线）；v0.2.5（2026-11-16）CB-11 订正为已支持——原读数系过期构建（见该行），教训：实测读数必须带构建版本与测量时刻 |
| 负责人 | QA |
| 对标基线 | **Typora Windows 版**（Windows 11 x64 真机安装的最新稳定版） |
| 「支持」的定义 | **真机包界面（或浏览器模式渲染）呈现的视觉与语义和 Typora 一致**；解析不报错不等于支持。判据：源码定界符不可见、块级结构有正确样式、行内标记转成对应排版、交互（链接/任务框/跳转）可用。**载体变更注（2026-11-15）**：原载体「预览包」已退役为内部测试件（W0-9），判据载体改指真机包/浏览器模式，判定标准不变、历史判定不作废（两包跑同一套渲染层代码） |
| 状态值 | `已支持` / `部分` / `未支持` / `已知偏差` / `out`（Typora 本身不支持或已裁定不做） |
| 优先级 | 沿用 `typora-parity.md` 的 tier（P0/P1/P2/out）。**v0.2 起 tier 已由决策 18 裁定，表内不再有「建议上调」**；改 tier 必须两侧同步，且先在群里拿到 Chief 的裁定 |
| 样本文件 | `tests/fixtures/markdown/all-syntax.md`（全量）、`tests/fixtures/markdown/all-syntax.min.md`（每组一个代表构造） |
| 上游 | `docs/parity/typora-parity.md` v0.6（功能层 137 条）；本文件只做**语法/渲染层**细化，不替代功能层 |

## 0. 结论（先看这里）

- 全量 **43 条**：`已支持` **38**、`部分` **0**、`未支持` **3**、`已知偏差` **1**、`out` **1**（v0.4：TY-10／TY-11 由 1.9.0 的 M1-287 转 `已支持`，36→38、5→3；其余读数沿用 QA 2026-11-24 全量重判；v0.2.5 记的 10/13/18/1/1 为过期快照，已取代）。
- **数据源（v0.4）**：增量部分＝1.9.0 落地票的机读取证（M1-287 `518d5ad2` 语法→AST 同源、`1b9bba8d` 命令与装饰、`eeff8054` S3 `~~` 让路守卫；M1-285 `045d6ea6` 注释命令、`380cd514` 导出侧字面注释），e2e `m1-287-supersub.spec.ts` 7 腿、`m1-285-comment.spec.ts` 5 腿（2026-12-06 首跑 5 passed）。真机未验：真机格随 1.9.0 清单。
- **数据源（v0.3）**：QA 2026-11-24 只读重判（树 HEAD `b5a481d` 之后的只读盘，未跑批、未改产品码），43 条逐条状态与 `docs/spec/v1.0-gap.md` §A.3 同源；回填票 M1-182。各条「证据」列为重判依据；v0.1–v0.2.5 的旧探针读数（如「原文可见」）属过期快照，不再作为现状依据。
- 按 tier：P0 **34**、P1 **3**、P2 **5**、out **1**（status 为 `已支持` 的条目仍保留原 tier，便于回归；v0.2 按用户 11-12 口径把 6 条 P1 上调 P0）。
- **P0 = parity P0 功能项在语法层的细化**：34 条 P0 对应 parity 的 B1-B12、B14、B16+L5、B18（并入原 L6）、B23、C1、D1、D2、E1、E2、H3。不是团队自己扩范围，是用户 11-12 口径（决策 18）把这几项从 M2/out 拉回在办。**注意两个 43 不是一回事**：本文件的「43 条」是**语法构造条目总数**（其中 P0 34），parity 的「P0 43」是**功能层 P0 条目数**，数字撞在一起纯属巧合，别拿一处的数去推另一处。
- **34 条 P0 的现状（v0.3）**：`已支持` 33、`已知偏差` 1（CB-3 软换行，有意设计）、`未支持` 0、`部分` 0。
- **未支持 3 条（v0.4）**：TY-4 `flow` 围栏、TY-5 `sequence` 围栏（均不排期，待真机确认 Typora 现状）、TY-12 Emoji 短代码（v0.3 的 5 条里 TY-10 上标／TY-11 下标已于 1.9.0 转 `已支持`）。**已知偏差 1**＝CB-3 软换行（混合预览保留源码行结构，有意设计；Typora 侧口径待真机）。**out 1**＝TY-14 定义列表（Typora 不支持）。
- **tier 已按用户 2026-11-12 口径裁定（v0.2，不再是建议）**：`CI-6`/`CB-13`/`TY-15` 行内与块级 HTML（B16/L5）、`TY-6` 脚注（B14）、`TY-7` `[TOC]`（H3）、`TY-8` front matter（B18/L6）全部 **P1 → P0**；parity 侧 P0 功能条目 37 → **43**（B14 脚注、B16/L5 HTML、B18 front matter、B23 行内代码各计一条；B18 与 L6 合并后不留重复 id）。用户原话「支持 Markdown 所有语法和渲染，对齐 Typora」，脚注/TOC/front matter/行内 HTML 不再算 M2/out，进 M0/M1 在办。
- **批次（建议，最终由 Lead 定）**：A 装饰层收口 12 条 + B 行内扫描与小 widget 8 条 + C 管线/索引 3 条（脚注、TOC、front matter）→ **M0 补票**（C 组票号 M0-26 / M0-24 / M0-19，账目跟着票走）；D 代码高亮+语言下拉（TY-13）→ **M1b**；其余 P1/P2 保持 M2/M3。明细见 §6。
- **最刺眼的现状（v0.1 立账快照，已被 v0.3 取代，仅留历史）**（预览里露源码，实测已确认）：front matter 被当成 `---` 分隔线 + Setext 标题、块引用 `>` 可见、列表标记可见、围栏/缩进代码块无语法高亮、分隔线 `---` 原文可见（`.cm-md-hr` 挂了类但**全仓库无这条 CSS**）、引用式链接 `[id]` 残留、HTML 块闭合标签漏成正文、转义 `\*` 与实体 `&amp;` 原文可见、任务列表无复选框。
- **好消息**：行内强调/行内代码/行内链接/删除线/行内与块级数学/表格（对齐+转义竖线+单元格行内格式）/mermaid/行内图片（data 与远程）已按 Typora 语义渲染。

## 1. 分组与 id 规则

| 前缀 | 范围 | 条数 |
|---|---|---|
| `CB-*` | CommonMark 块级 | 14 |
| `CI-*` | CommonMark 行内 | 10 |
| `GF-*` | GFM 扩展（表格/任务列表/删除线/扩展自动链接） | 4 |
| `TY-*` | Typora 扩展语法 | 15 |

id 一经发布不改名；票、spec、E2E 用例一律引用 id，不引用行号。

## 2. CommonMark 块级（CB）

| ID | 语法（示例） | Typora 渲染 | 当前状态 | 证据（落点 / 实测） | 优先级 | 验收 | 难点 |
|---|---|---|---|---|---|---|---|
| CB-1 | ATX 标题 `# H1` … `###### H6`，含闭合序列 `## x ##` | 标题字号层级，`#` 与闭合序列不显示 | 已支持 | 探针 `heading-atx` / `heading-atx-close`：定界符隐藏、行类 `cm-md-h2`；`decorations.ts` `HeaderMark` 分支只处理 ATX | B1 P0 | 单测 + E2E | 低 |
| CB-2 | Setext 标题 `标题` + `===` / `---` | 渲染为 H1/H2，下划线不显示 | 已支持 | `setextUnderlineOf` 分支＋`block-markers`「Setext 下划线」用例 | B1 P0 | E2E | 中：整行 replace 与「活动行显示源码」规则冲突；与 CB-12 分隔线消歧 |
| CB-3 | 段落与**软换行**（源码换行） | 同一段内渲染为空格（CommonMark HTML 语义） | 已知偏差 | 探针 `break-soft`：段内保留换行 | B11 P0 | 单测（导出 HTML）+ 手工（Typora 真机确认显示口径） | 中：混合实时预览保留源码行结构是刻意选择，需用户拍板 |
| CB-4 | **硬换行**（行尾两空格 / 行尾 `\`） | 换行 + 行尾标记不可见 | 已支持 | `HardBreak` 分支＋`block-markers`「硬换行」用例 | B11 P0 | 单测 + E2E | 中：隐藏行尾空白与删除该空白时的光标行为 |
| CB-5 | 块引用 `>`，含嵌套、惰性续行、内含代码/列表/表格 | 左侧竖线 + 内缩，`>` 不显示 | 已支持 | `blockquote`/`blockHide`＋`block-markers` | B7 P0 | E2E | 高：逐行前缀 replace、多层嵌套叠加缩进、与列表/代码块嵌套 |
| CB-6 | 无序列表 `-` / `*` / `+` | 项目符号替换标记符，按层级缩进 | 已支持 | `marker`/listItem＋`block-markers`（项目符号替换） | B5 P0 | E2E | 高：项目符号需 widget（光标不可落入）或整段替换，与任务列表共用 |
| CB-7 | 有序列表 `1.` / `1)`，起始号任意 | 渲染为编号列表 | 已支持 | 同 CB-6（保留用户编号） | B5 P0 | E2E | 高：同上；编号来自源码需保持用户编号 |
| CB-8 | 紧凑列表 vs 宽松列表 | 宽松列表项之间有明显段间距 | 已支持 | **v0.1.2 更正（QA 2026-11-15 亲核，M1-17 侦察触发）**：M0-18 机理已在库——`decorations.ts` `listLoose()` 项间空行扫描 + 行类 `cm-md-list--tight/loose`（类名单测在 `decorations.test.ts`）+ `theme.ts` 间距 loose=`--md-space-1` / tight=0。**v0.2.4 两缺口收口（M1-17）**：项内子块夹空行判定两侧同语义落库——编辑期 `decorations.ts`（Core `780ed69`）、导出 `walk.ts` spread（Widgets `fd9920b`）；px 阈值实测敲定（§8 实测回写），e2e `tests/e2e/m1-17-list-loose.spec.ts`（px 护栏 2 条 + 六形状跨侧一致性 6 条） | B5 P0 | E2E（间距测量，M1-17） | 中：已收口（M1-17）；阈值口径与机理注见 §8 |
| CB-9 | 嵌套列表（2/4 空格缩进，Tab 语义） | 每层递增缩进 | 已支持 | `cm-md-li--N` 嵌套层级类 | B5 P0 | E2E | 中：并入 CB-6/CB-7 验收，不单开票 |
| CB-10 | 围栏代码块 ` ``` ` / `~~~`，含 info string | 背景块 + 语法高亮 + 语言胶囊；围栏行不显示 | 已支持 | `code` 壳＋`syntax.ts` 染色＋语言胶囊 | B8 P0 + E1 P0 | E2E | 高：高亮需 CM6 按语言动态加载（体积/异步），见 TY-13 |
| CB-11 | 缩进代码块（4 空格） | 同围栏代码块，缩进不显示 | 已支持 | **v0.2.5 订正（Chief 裁定 2026-11-16）**：原「4 个空格原文可见」读数测于 M0-17（`7f0e71c`）落库前 **37 分钟**的构建，属过期读数（hide 分支不存在时为真）；hide 分支 M0-17 起在位（`decorations.ts:1583-1589`，只藏行首 4 空格、内容不动、活动态前缀回来），M1-49 降级为回归钉票固化（Core 两条回归已绿） | B8 P0 | E2E（M1-49 回归钉） | —（已收口） |
| CB-12 | 分隔线 `---` / `***` / `___` | 一条横向细线，源码不可见 | 已支持 | `thematicBreak`＋`block-markers`（`.cm-md-hr` 样式已在库） | B10 P0 | E2E | 中：隐藏整行源码（行级 replace），或改成 `<hr>` widget |
| CB-13 | 块级 HTML（`<div>`/`<details>`/`<table>`/`<video>`） | 按 HTML 渲染，标签不显示；脚本不执行 | 已支持 | `html`/`blockHide`＋`tests/e2e/html-blocks.spec.ts` | B16 P0（用户 11-12 口径） | E2E（含 XSS 单测） | 高：块边界切分（连续 HTML 块、空行分段）、DOMPurify 白名单、注释隐藏（TY-15） |
| CB-14 | 链接引用定义 `[id]: url "title"` | 定义行完全不显示 | 已支持 | `LinkLabel`/`blockHide`＋M0-29 | B15 P1 | 单测 + E2E | 中：整行隐藏 + 与 CI-4/CI-10 共用引用索引 |

## 3. CommonMark 行内（CI）

| ID | 语法（示例） | Typora 渲染 | 当前状态 | 证据（落点 / 实测） | 优先级 | 验收 | 难点 |
|---|---|---|---|---|---|---|---|
| CI-1 | 强调 `**b**` / `*i*` / `***bi***` / `__b__` / `_i_` | 加粗/斜体，定界符不显示 | 已支持 | 探针 `strong` / `em` / `strong-em`：定界符隐藏，`.cm-md-strong` / `.cm-md-em` 有 CSS；`_`/`__` 与 `*` 同走 `EmphasisMark`（待补一条 E2E） | B2 P0 | 单测 + E2E | 低 |
| CI-2 | 行内代码 `` `code` ``、双反引号 | 等宽底色，反引号不显示 | 已支持 | 探针 `inline-code`：定界符隐藏、`.cm-md-code-inline` | B2 P0（**parity 未单列，建议新增一条 B23 行内代码**） | 单测 + E2E | 低 |
| CI-3 | 行内链接 `[t](url "title")` | 链接色 + 下划线，title 不显示，Ctrl+Click 打开 | 已支持 | 探针 `link-inline`：定界符与 title 隐藏，`data-href` 有值 | B3 P0 | 单测 + E2E | 中：外链走系统浏览器、协议白名单 |
| CI-4 | 引用式链接 `[t][id]` / `[id][]` / `[id]` | 同 CI-3 | 已支持 | `LinkLabel`＋M0-29 引用索引 | B3 P0 | E2E | 中高：需要在编辑器侧解析引用定义（与 CB-14 共用索引），否则无法拿 href |
| CI-5 | 自动链接 `<https://…>`、`<mailto:…>` | 渲染为链接，尖括号不显示 | 已支持 | `Autolink` 分支 | B3 P0 | E2E | 低 |
| CI-6 | 行内 HTML `<kbd>`/`<mark>`/`<span style>`/`<br>` | 按 HTML 渲染，标签不显示 | 已支持 | `html` 分支＋`html-blocks.spec.ts` | B16 P0（用户 11-12 口径） | E2E（含 XSS 单测） | 高：行内 HTML 需 widget 或白名单转 DOM，且不能破坏光标位置；沙箱与 CSP |
| CI-7 | 反斜杠转义 `\*` `\`` `\\` `\#` `\[` | 显示被转义字符本身，反斜杠不显示 | 已支持 | `Escape` 分支（隐藏 `\`） | B12 P0 | 单测 + E2E | 低：树有 `Escape` 节点，隐藏 `\` 即可 |
| CI-8 | HTML 实体 `&amp;` `&copy;` `&#169;` `&#x1F600;` | 显示对应字符 | 已支持 | `Entity` 分支（替换成字符） | B12 P0 | 单测 + E2E | 中：不是隐藏而是「替换成字符」，要用 widget 或 decoration replace |
| CI-9 | 行内图片 `![alt](url "title")` | 显示图片，语法不可见；相对路径按文档目录解析 | 已支持 | 探针 `image`：`img` widget 渲染，语法隐藏（data URI 与远程 URL 可用；相对路径走 `md-asset` / 占位） | B4 P0 | E2E | 中高：异步尺寸导致滚动跳动（F3 同一问题） |
| CI-10 | 引用式图片 `![alt][id]` | 同 CI-9 | 已支持 | M0-30 投影引用＋`Image` widget | B4 P0 | E2E | 中高：同 CI-4，需引用索引；`projection` 侧也要解析 |

## 4. GFM 扩展（GF）

| ID | 语法（示例） | Typora 渲染 | 当前状态 | 证据（落点 / 实测） | 优先级 | 验收 | 难点 |
|---|---|---|---|---|---|---|---|
| GF-1 | 表格：对齐 `:--`/`:-:`/`--:`、转义竖线 `\|`、单元格内行内格式 | 带边框表格、列对齐生效、单元格内强调/代码/公式/链接正常 | 已支持 | 探针 `table` / `table-escape`：`.md-table` 渲染、`md-table__cell--left/right` 对齐类、`\|` 转义、`**c**` 生效；样式来自 `themes/widgets.css`（M0-11 已接线） | B9 P0 | 单测 + E2E | 中高：与表格 GUI 编辑（G 组）共用 AST |
| GF-2 | 任务列表 `- [x]` / `- [ ]` | 复选框 + 文本；`[x]` 不显示；点击可切换 | 已支持 | `taskMarkerAt`/`toggleTaskBox`＋`task-list.spec.ts` | B6 P0（只读态） | E2E（+ 点击写回单测） | 中高：checkbox 是可交互 widget，点击要发 transaction 改源码（B13） |
| GF-3 | 删除线 `~~text~~` | 文本带删除线，`~~` 不显示 | 已支持 | 探针 `strike`：定界符隐藏，`.cm-md-strike { text-decoration: line-through }` 存在 | B2 P0 | 单测 + E2E | 低 |
| GF-4 | 扩展自动链接：裸 `https://…` / `www.…` / `qa@…` | 自动变成链接 | 已支持 | `Autolink` 分支（裸 URL／邮箱） | B3 P0 | E2E | 中：需排除代码块/行内代码内文本（树已区分，但 `URL`/`Link` 分支条件要放宽） |

## 5. Typora 扩展（TY）

| ID | 语法（示例） | Typora 渲染 | 当前状态 | 证据（落点 / 实测） | 优先级 | 验收 | 难点 |
|---|---|---|---|---|---|---|---|
| TY-1 | 行内公式 `$…$` | KaTeX 行内公式，`$` 不显示 | 已支持 | 探针 `math-inline`：`.katex` 1 个，widget kind `math-inline` | C1 P0 | E2E | 中高：KaTeX 字体/CSS 打包（已接 `katex.min.css`） |
| TY-2 | 块级公式 `$$…$$`（含 `aligned` 多行） | 居中块级公式 | 已支持 | 探针 `math-block`：`.katex` 渲染，widget kind `math-block`（多行 `aligned` 未单独实测，KaTeX 原生能力） | C2 P1（已提前达成） | E2E | 中高：块尺寸与滚动稳定性 |
| TY-3 | `mermaid` 围栏（graph / sequenceDiagram / gantt / pie / class …） | 渲染为 SVG 图表 | 已支持 | 探针 `mermaid`：`svg` 渲染、`data-md-state="ready"`；`packages/widgets/src/render/mermaid.ts` | D1 P0（graph）/ D2 P1（sequence） | E2E | 高：异步渲染、尺寸测量、失败降级 |
| TY-4 | Typora 旧版流程图 ` ```flow ` | 渲染为流程图 | 未支持 | 探针 `flowchart`（`flow` 同路径）：当作普通代码块，无高亮 | D8 P2（v0.2 新增，**不排期：待用户真机确认**） | E2E 或手工 | 中：Typora 已弃用该语法，实现要另引 flowchart.js |
| TY-5 | Typora 旧版时序图 ` ```sequence ` | 渲染为时序图 | 未支持 | 探针 `sequence`：当作普通代码块 | D9 P2（v0.2 新增，**不排期：待用户真机确认**） | E2E 或手工 | 中：同上（js-sequence-diagrams） |
| TY-6 | 脚注 `[^1]` + 定义 `[^1]: …`（含多段定义、内联 `^[…]`） | 引用处上标编号可点击、文末生成脚注区，定义行不显示 | 已支持 | footnotes（markdown-core／widgets／export 三层测试） | B14 P0（用户 11-12 口径） | 单测 + E2E | 中高：编号排序、定义收集、点击跳转、与导出同步 |
| TY-7 | `[TOC]` / `[toc]` | 渲染为可点击目录，标记不显示 | 已支持 | `toc` 分支＋`toc.spec.ts` | H3 P0（用户 11-12 口径） | E2E | 中高：需要全文标题索引（与 H1 大纲共用）、锚点 slug、点击跳转 |
| TY-8 | front matter `---` YAML/TOML 块 | 折叠为属性区/不渲染正文样式，`---` 与 key 不进入正文排版 | 已支持 | `frontmatter` 分支＋frontmatter-warning 用例 | B18 P0（+L6 同，用户 11-12 口径） | 单测 + E2E | 高：`markdown-core` 需 remark-frontmatter 或自定义前置扫描；三义歧义（hr/Setext/front matter）；活动行可编辑 |
| TY-9 | 高亮 `==text==` | 黄底高亮 | 已支持 | `HighlightMark`＋M1-9 | B17 P1 | 单测 + E2E | 中：lezer 无节点，需自定义行内扫描（可复用行内数学的扫描方式） |
| TY-10 | 上标 `x^2^` | 上标排版，`^` 不显示 | 已支持 | M1-287：`518d5ad2` 语法→AST 同源（remark＋Lezer 两路）＋`1b9bba8d` 命令 `format.superscript`（零键位）与装饰 `.cm-md-sup`＋`eeff8054` S3 `~~` 让路守卫（两处登记）；e2e `m1-287-supersub.spec.ts` 7 腿 | B19 P2 | 单测 + E2E | 低：与数学 `$…$`／脚注 `[^1]` 区分由单测钉；真机未验 |
| TY-11 | 下标 `H~2~O` | 下标排版，`~` 不显示 | 已支持 | M1-287 同上：命令 `format.subscript`（零键位）、装饰 `.cm-md-sub`、导出 `.md-sub`；`~~` 删除线优先、S3 守卫钉住；e2e `m1-287-supersub.spec.ts` 7 腿（与 m1-284 同批 13 passed／0 failed，2026-12-06） | B19 P2 | 单测 + E2E | 低（初判）：与删除线 `~~` 的解析顺序冲突已由 S3 守卫＋单测钉；真机未验 |
| TY-12 | Emoji 短代码 `:smile:` | 待真机确认：Typora 是**输入期补全为 Unicode**，不渲染已有短代码 | 未支持 | 探针 `emoji-shortcode`：原文可见 | B20 P2 | 单测 + 手工（Typora 真机行为确认） | 低：先确认基线行为，再决定是否做 |
| TY-13 | 代码块语法高亮 + 语言选择下拉（写回 info string） | 高亮 + 右上语言选择 | 已支持 | `syntax.ts` 12 组 token＋`code-lang.ts` 下拉 | E1 P0（高亮）/ E2 P1（下拉） | E2E | 高：CM6 按语言动态加载（体积/异步）、token 与导出 Shiki 一致性（E6） |
| TY-14 | 定义列表 `术语` + `: 定义` | **Typora 不支持**（按普通段落显示） | out | 探针 `deflist`：原文可见 —— 与 Typora 行为一致 | B21 → out（Typora 不支持定义列表） | 手工对照 | 低：如用户确实需要，另行提名 |
| TY-15 | HTML 注释 `<!-- … -->` | 不显示 | 已支持 | `CommentBlock`/`blockHide`；1.9.0 补两笔：`045d6ea6` 命令 `format.comment`（零键位、命令栏「格式」组末位、有选区包裹／无选区插 `<!--  -->`、再点一次脱壳 toggle）＋`380cd514` 导出 HTML 侧字面保留整条注释（行内整串匹配＋walk 整串匹配；未闭合／行内代码里的 `<!--` 仍走原净化/转义路）；e2e `m1-285-comment.spec.ts` 5 腿（2026-12-06 首跑 5 passed） | B16/L5 P0（用户 11-12 口径） | E2E | 中：并入 CB-13；真机未验 |

## 6. tier 与批次（用户 2026-11-12 口径已裁定）

用户口径：**「支持 Markdown 所有语法和渲染，对齐 Typora」**。据此此前排 M2 或标 out 的语法项回到在办范围；tier 变更已裁定，不再是建议。

### 6.1 tier 变更（已裁定）

| 矩阵条目 | parity 条目 | 变更 | 理由 |
|---|---|---|---|
| CB-13 / CI-6 / TY-15 | B16 行内 HTML、L5 安全渲染 | P1 → **P0** | 技术写作高频（`<kbd>`/`<mark>`/`<details>`）；当前露源码；用户点名 |
| TY-6 | B14 脚注 | P1 → **P0** | 用户点名；当前引用与定义都露源码；导出需同步生成脚注区 |
| TY-7 | H3 `[toc]` | P1 → **P0** | 用户点名；当前显示裸 `TOC`；与 H1 大纲共用标题索引 |
| TY-8 | B18 front matter（L6 同内容） | P1 → **P0** | 实测破功最明显（正文被当 `---` + Setext 标题）；技术文档几乎必带 |
| CI-2 | 新增 B23 行内代码 | 新增 **P0** | parity B2 只写强调/删除线，行内代码漏列；实测已支持 |
| TY-14 | B21 定义列表 / Markdown Extra | P2 → **out** | Typora 本身不支持（按普通段落显示），按「对齐 Typora」应 out |
| TY-4 / TY-5 | 新增 D8 / D9 旧版 `flow` / `sequence` | 新增 **P2，不排期** | Chief 2026-11-12 裁定：Typora 是否仍渲染这两类围栏无可靠证据，不拍脑袋 out、也不凭空开实现（flowchart.js 等又是几百 KB）；先记 P2，等用户真机确认后再定 |

### 6.2 批次（建议，Lead 拍板）

| 批次 | 条目 | 依赖 | 建议里程碑 |
|---|---|---|---|
| A 装饰层收口 | CB-2 Setext、CB-4 硬换行、CB-5 块引用、CB-6 无序列表、CB-7 有序列表、CB-9 嵌套列表、CB-10 围栏、CB-11 缩进代码块、CB-12 分隔线、CI-4 引用式链接、CI-10 引用式图片、TY-15 HTML 注释（12 条） | 只改 `packages/editor-core/src/decorations.ts` + `theme.ts`，**无新依赖** | M0 补票 |
| B 行内扫描与小 widget | CB-8 紧凑/宽松列表、CB-13 块级 HTML、CI-5 自动链接、CI-6 行内 HTML、CI-7 转义、CI-8 实体、GF-2 任务列表、GF-4 裸 URL/邮箱（8 条） | 行内自定义扫描 + DOMPurify（已引）；无需 remark 插件 | M0 补票 |
| C 管线与索引 | TY-6 脚注、TY-7 `[TOC]`、TY-8 front matter（3 条） | `markdown-core` 需 remark 插件 / 前置扫描；TOC 与大纲共用标题索引；导出要跟着变 | M0 补票（M0-26 / M0-24 / M0-19） |
| D 重依赖 | TY-13 代码高亮 + 语言选择下拉 | Shiki 进编辑态（体积/异步/增量），与导出 token 一致性绑定（E6） | M1b |
| 保持原批次 | TY-9 高亮（B17 P1）、TY-10/11 上下标（B19 P2）、TY-12 Emoji（B20 P2） | 无 | M2 / M3 |
| 挂起不排期 | TY-4 / TY-5 旧版 `flow` / `sequence`（D8/D9 P2） | 待用户真机确认 Typora 现代版本是否仍渲染 | 不排期 |

判定说明：A/B 两批都不新增运行时依赖、不跨包改接口，所以可以并进 M0；C 组三条（脚注 / TOC / front matter）已经在 M0-26 / M0-24 / M0-19 三张 M0 票里实现，**里程碑记 M0（账目跟着票走）**，但它们各自要改 `markdown-core` 的解析链与导出，在 M0 内部单独排票、不与 A/B 合批；D 引 Shiki 进编辑态，属重依赖后置 M1b。

### 6.3 仍为 out

| 条目 | 为什么仍 out |
|---|---|
| C4 公式编号 `\tag` 与交叉引用 | 非 Markdown 语法（Typora 自研扩展），用户要的是「Markdown 所有语法」 |
| C5 化学式等扩展 | 非 Markdown 语法，依赖 KaTeX 扩展插件，需求低频 |
| TY-14 定义列表 / Markdown Extra | Typora 不支持，做了反而偏离对标 |
| M7 自动更新 / 版本历史 / Typora 主题包格式 | 功能层 out（grill 决策 8/14/4），与语法口径无关 |

## 7. 复现方式（任何人可重跑）

1. 启动同源 Vite 服务：`pnpm e2e` 的同一套（`tests/playwright.config.ts`）；容器内先 `eval "$(bash tests/e2e/setup-container.sh)"`。
2. 用测试桥把 `tests/fixtures/markdown/all-syntax.md` 载入 `.cm-content`（`tests/e2e/bridge.ts` 的 `loadMarkdown`）。
3. 把光标留在文首（`Control+Home`）让构造块非活动，读 `.cm-content` 的 `innerText` 与 `.md-widget[data-md-kind]`。
4. 「已支持」的判据是 innerText 里**不含定界符**且出现对应 DOM（`.katex` / `.md-table` / `svg` / `img`）；「部分」是结构有了但源码残留。
5. 本次结论来自 2026-11-12 的临时探针（51 条，逐条载入真实预览 + 读 DOM）。探针脚本不留在 `pnpm e2e` 集合里（会拖慢门禁且被 `--list` 收进去），长期防回归靠 `tests/e2e/all-syntax.spec.ts`（零漂移 + 已支持构造出 DOM 的冒烟）与 `test-strategy.md` §4.5 的 15 条逐项用例。

## 8. 待真机确认（Typora 侧行为）

| 条目 | 待确认问题 | 影响 |
|---|---|---|
| CB-3 | Typora 里软换行是显示为空格还是保留换行 | 决定「已知偏差」是否要修 |
| TY-12 | Typora 对文件中既有的 `:smile:` 是渲染还是保留文本 | 决定做 P2 还是 out |
| TY-6 | Typora 是否支持内联脚注 `^[…]` | 决定内联脚注是否纳入验收 |
| CB-13 | Typora 对多段 HTML 块（空行分隔）的渲染边界 | 决定块切分规则 |
| TY-4 / TY-5 | Typora 现代版本（Windows 11 稳定版）是否仍渲染 ` ```flow ` / ` ```sequence ` 围栏 | Chief 2026-11-12 裁定：证据到手前不排期、不开票；若仍渲染则 D8/D9 升 P2 排 M3，若已移除则直接 out |
| CB-8 | Typora 紧凑/宽松列表的精确间距值（**可选回填**，不量也能关票） | 不影响 E2E 阈值——已按回归护栏口径定（见下方说明块）；Typora 实数到手只触发改阈值字面量的一笔，票面口径不动 |

**CB-8 阈值口径（Chief 2026-11-15 拍板：回归护栏，不追 Typora 实测数）**

- 两档：tight 档 `gap ≤ 1px`（本质是 0，允许 1px 抗锯齿误差）；loose 档 `gap ∈ [3, 6]px`（以当前 `--md-space-1` = 4px 为区间中心）。
- **来源声明：当前值源自我方 token，不是 Typora 实测值**，不构成对标结论。阈值字面量单源在 e2e 断言里，本节记同一个数、同一来源。
- 定值阶梯：Core 的 A+D（项内空行判定）落地后，QA 跑一次浏览器模式实测——实测值与 token 对得上（tight 0 / loose 4），区间以实测为准敲定；对不上（如 margin 折叠致实际 gap ≠ 4），**以实测为准改区间**、折叠机理注进本节，不许反过来改 token 凑测试。
- 用户将来真机量到 Typora 实数：由 Chief 另开一笔只改阈值字面量，票面口径不动。
- 真机手感兜底在 `tests/manual/wave2-checklist.md` C 节（「可选量 Typora 实数」步骤在那里，不量不阻断关票）。
- **实测回写（QA 2026-11-15，浏览器模式探针执行定值阶梯，M1-17；`_probe-` 临时件已删）**：tight 档相邻列表行缝实测 **0px**、`marginBlockStart` 0px；loose 档相邻带类行**逐缝**实测 **4px**、`marginBlockStart` 4px（= `--md-space-1`）——与 token 对得上，区间照本节原案敲定（tight ≤ 1px / loose [3,6]px），不改字面量。**机理注（实测折叠行为）**：项内空行（`- 甲`⏎空行⏎`  续段` 型）继承所在项的 loose 行类，缝 = 4px；**项间空行（`- 甲`⏎空行⏎`- 乙` 型）不带任何列表类**，渲染为 12px 空行（实测高度），跨项总距 = 12px + 4px margin = 16px——`[3,6]` 口径只适用「相邻带 `cm-md-list--*` 类的行之间的缝」，不适用跨空行总距。断言落 `tests/e2e/m1-17-list-loose.spec.ts`（px 护栏 2 条 + 六形状跨侧一致性 6 条），仍是回归护栏口径，非 Typora 逐像素声明。

## 9. 变更记录

| 版本 | 日期 | 变更 |
|---|---|---|
| v0.1 | 2026-11-12 | 首版：43 条全语法渲染矩阵（CB 14 / CI 10 / GF 4 / TY 15），逐条实测状态；P0 28 / P1 11 / P2 3 / out 1；3 处 tier 上调建议 + 3 条 parity 补条/口径建议（新增 B23 行内代码、新增 D8/D9 或裁 out、B21 定义列表改 out）；新增 `all-syntax.md` / `all-syntax.min.md` 样本 |
| v0.1.1 | 2026-11-12 | §7 复现方式改指常驻冒烟 `tests/e2e/all-syntax.spec.ts`（探针仍不进 `pnpm e2e`）；上游版本号同步 `typora-parity.md` v0.5。分级与计数不变 |
| v0.2 | 2026-11-12 | 按用户新口径重排：CB-13/CI-6/TY-15、TY-6、TY-7、TY-8 六条 P1→P0（P0 28→34、P1 11→3）；TY-4/5 新增 D8/D9 为 P2；TY-14 改 out。§6 拆成 tier 裁定 / 批次建议 / 仍 out 三节；P0 34 与 parity v0.6 的 P0 43 同属一个口径的两层（矩阵按语法构造拆条，parity 按功能条目；调 tier 时两侧同步，v0.2 起不再有 `建议上调` 状态） |
| v0.2.1 | 2026-11-12 | 里程碑口径对齐 Chief 终版（账目跟着票走）：C 组 TY-6 脚注 / TY-7 `[TOC]` / TY-8 front matter 由 M1a 改 **M0 补票**（票号 M0-26 / M0-24 / M0-19），§0 批次与 §6.2 表同步；补「本文件 43 条 ≠ parity 功能层 P0 43 条」消歧。tier 与计数不变（43 条 = P0 34 / P1 3 / P2 5 / out 1） |
| v0.2.2 | 2026-11-15 | **CB-8 现状「未支持 → 部分」**（M1-17 侦察触发，QA 亲核）：M0-18 已落 `listLoose()` 项间空行判定、行类与间距 token（loose=`--md-space-1` 4px / tight=0）；缺口两项归 M1-17——项内空行判定（CommonMark 缺口，Chief 裁两侧同源）与 px 断言阈值（§8 待确认不变，Typora 参照值仍缺数据源）。§0 未支持清单加「v0.1 立账快照」括注，单条现状以 §2–§5 为准 |
| v0.2.3 | 2026-11-15 | **CB-8 阈值拍板**（Chief：回归护栏口径，不追 Typora 实测数——容器无 Typora，造数即虚构）：tight `gap ≤ 1px` / loose `gap ∈ [3, 6]px`，§8 新增阈值口径说明块（含来源声明「我方 token 非 Typora 实测」、定值阶梯、Typora 实数另开一笔只改字面量）；§8 CB-8 行改「可选回填、不阻断关票」 |
| v0.2.4 | 2026-11-15 | **CB-8 收口 + px 实测回写**（M1-17 QA 面）：项内空行判定两侧同语义入库（编辑期 Core `780ed69`、导出 Widgets `fd9920b`）；§8 加实测回写（tight 0px / loose 逐缝 4px，区间照 v0.2.3 原案敲定；项间空行不带列表类、12px 空行机理注）；e2e `tests/e2e/m1-17-list-loose.spec.ts` 入库（px 护栏 2 条 + 六形状跨侧一致性 6 条，编辑期行类 ↔ 导出 `<li>` 直属 `<p>` 逐条同值，导出走场景 7 下载通道）。§2 CB-8 现状「部分 → 已支持」 |
| v0.3 | 2026-11-24 | **全量重判回填（M1-182，QA 执行）**：43 条逐条状态按 QA 2026-11-24 只读重判更新，§0 计数由 v0.2.5 的 10/13/18/1/1 改为 **36/0/5/1/1**；24 条「部分／未支持 → 已支持」回填（CB-2/4/5/6/7/9/10/12/13/14、CI-4/5/6/7/8/10、GF-2/4、TY-6/7/8/9/13/15），逐条「证据」列换成重判依据；未支持 5（TY-4/5/10/11/12）、已知偏差 1（CB-3）、out 1（TY-14）不变；数据源与 `docs/spec/v1.0-gap.md` §A.3 同源（树 HEAD `b5a481d` 之后的只读盘） |
