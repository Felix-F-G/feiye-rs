# M0 验收矩阵：基线资产 → R 票池 → U1–U19

| 项 | 值 |
|---|---|
| 版本 | v1.1（2026-12-21，QA；R0-1 补笔：回填 Lead 2026-12-21 拍板的 3 项口径） |
| 基线 | 旧仓 `Felix-F-G/HEHY` `master` @ `ff6d0453`（2026-12-09T19:38:49Z），版本 **1.12.2** |
| 快照 | `HEHY/src`（tarball 顶层 `Felix-F-G-HEHY-ff6d0453e04800c3ba73828532af242c2541c66e/`）；`package.json` version **1.12.2** |
| 上游真相 | `docs/parity/typora-parity.md`（142）、`syntax-coverage.md`（43）、`tests/e2e/README.md`（514/122）、`tests/manual/1.12.2-acceptance.md`（3 格）、`docs/guides/*`、`HEHY/analysis/facts.md`、`HEHY/analysis/feature-inventory.md` |
| 写区 | `docs/parity/**`、`docs/baseline/**`、`tests/manual/**`、`tests/fixtures/**`（QA） |
| 票 | `docs/tickets/R0-1-基线冻结与验收资产迁移.md`；R 票池见 `docs/tickets/README.md` |

> **Lead 2026-12-21 拍板（R0-1 补笔回填）**：① 461 = 339 单测 + 122 e2e；vitest 收集 361；1.12.2 门禁 359（差 2 待复核，候选 `tests/artifact`）；功能现状并列 **100/8/30/4** 与 **101/7/30/4**（B19 计入），均标「推算/待复核」；性能以 0.8.1 **v2 三跑**为当前正式凭据（p50 35.7、p95 50.9、rss 521–527 MB 等），历史两跑只作历史链。② 6 件 guides 复制到 `docs/guides/`（R0-1 例外；后续 Designer/Docs-PM、Release 接管维护），keymap 放 `docs/parity/typora-keymap-parity.md`。③ AGENTS.md QA 写区已补 `docs/baseline/**`、`tests/fixtures/**`。

## 0. 结论（先看这里）

1. **五类验收资产都有可核的旧仓来源**：功能 142 条（P0 43/P1 57/P2 38/out 4）、语法 43 条（已支持 38/未支持 3/已知偏差 1/out 1）、e2e 122 文件（旧仓登记 514 tests）、单测 **361 个 vitest 可收集文件**（Lead 2026-12-21 拍板：461 = 339 单测 + 122 e2e；vitest 收集 361；1.12.2 门禁 359 差 2 待复核，见 §9.1）、manual 121 项目录项（本仓迁 1.12.2 一份）。
2. **映射以 U1–U19 为骨架**：U→R 票按 `docs/tickets/README.md` 的「迁移单元 → R 票映射」逐条落地；未实现/out 条目不进 2.0 范围（未实现 → R6-2 长尾候选池；out → 不判）。
3. **验收方式分两档**：**机读**（容器内可跑：cargo test / vitest / e2e 浏览器腿 / 静态门 / 包身份四数）与**真机**（Win11/macOS：安装/升级/卸载/IME/DPI/打印/文件关联/系统菜单等）。**容器绿 ≠ 真机绿**；真机结论只认 `tests/manual/*-acceptance.md` 的「对/不对/留空」回填。
4. **本矩阵不替 R0-6 下结论**：R0-6 出口自检另出 `docs/parity/m0-exit-check.md`；本矩阵是 R0-1 的基线→票映射底账。

## 1. 计数总表

| 资产 | 基线数 | 口径 / 来源 | QA 复核（本仓） |
|---|---|---|---|
| 功能矩阵 | **142**（P0 43 / P1 57 / P2 38 / out 4） | `docs/parity/typora-parity.md` v0.6/v0.8.5，逐行 142 行 | 已核：逐行解析 142 行，tier = 43/57/38/4 |
| 功能现状（2026-11-28 复核） | **93 已实现 / 10 部分 / 35 未实现 / 4 out** | `docs/parity/parity-current-2026-11-28.md` 附录 A 逐条 | 已核：附录 A 142 行，归一后 = 93/10/35/4（含 4 条「已实现（真机待验）」、2 条「未实现（不排期）」、1 条「未实现（挂账）」） |
| 功能现状（1.12.2 推算） | **并列**：**100 / 8 / 30 / 4**（feature-inventory 口径，7 项增量 H5、J7、L3、E4、F4、J8、L10）与 **101 / 7 / 30 / 4**（再计入 B19 上下标，1.9.0 M1-287） | `HEHY/analysis/feature-inventory.md` §0/§6 | **Lead 2026-12-21 拍板：两套并列，均标「推算/待复核」**：7 项与 100/8/30/4 平账；B19 在 11-28 为未实现，但 parity v0.8.3、syntax v0.4 已转已支持，计入后 101/7/30/4；见 §9.2 |
| 语法矩阵 | **43** = 已支持 38 / 部分 0 / 未支持 3 / 已知偏差 1 / out 1 | `docs/parity/syntax-coverage.md` v0.4（2026-12-06），8 列主表 43 行 | 已核：主表 43 行，状态 = 38/0/3/1/1 |
| 语法 tier | P0 34 / P1 3 / P2 5 / out 1 | 同上 §0 | 引用（tier 在「优先级」列，按文档口径） |
| e2e | **122 文件 / 514 tests** | `tests/e2e/README.md`「当前登记清单」#W771（2026-12-09） | 文件数已核 **122**；tests 数为登记数，**未在 Pod 跑 `--list`**，标「待复跑」；旧仓全量绿读数 #W773 = 514 passed / 0 failed / 0 skipped（2026-12-09） |
| 单测（facts 口径） | **461** 个 `.test/.spec` 文件 | `HEHY/analysis/facts.md` §2；约 75,201 行 | **Lead 2026-12-21 拍板**：461 = **339 单测 + 122 e2e**（e2e spec 计入 `.test/.spec`）；vitest 收集面 **361**（339 `.test.ts/tsx` + 22 `.test.mjs`）；两数并存、引用写口径；见 §9.1 |
| 单测（旧仓 1.12.2 门禁读数） | Test Files **359 passed (359)** / Tests 4863 passed \| 1 skipped (4864) | `docs/tickets/m1-308-*.md` §Notes（2026-12-09） | 引用；与旧仓快照静态 361 差 2，待复核（候选：`tests/artifact` 2 个文件；见 §9.1） |
| manual | **121** 项目录项 | `tests/manual/`：108 个 `.md` + 12 个 `fixtures*` 子目录 + 1 个 `使用说明.txt` | 已核：目录项 121；本仓迁 1.12.2 一份（3 格待回填），其余 120 项留旧仓只读 |
| 工单 | **364** 张 | `docs/tickets/*.md` | 已核：364 文件；Status：done 342 / pending 5 / deferred 11 / cancelled 6 |
| ADR | **27** 篇 | `docs/adr/0001–0027` | 已核：27 文件（判定归 R0-2） |
| 源码规模 | 63,372 行 / 1,810 文件 | `HEHY/analysis/facts.md` §2 | 引用；文件数 1,810 已核（`find HEHY/src -type f`） |
| docs md | facts 记 575；旧仓快照 `HEHY/src/docs` 实测 574 | `facts.md` §2 | 差 1，待复核（口径/时点差） |

> 两个「43」不是一回事：功能层 P0 43 条 vs 语法构造总数 43 条（其中 P0 34）；见 `typora-parity.md` §0 与 `syntax-coverage.md` §0。

## 2. 功能矩阵 142 条 → U / R / 验收方式

**口径**：
- **现状** 列＝`parity-current-2026-11-28.md` 附录 A 的 2026-11-28 逐条复核；**增量** 列＝`feature-inventory.md` §0/§6 的 1.12.2 增量推算（7 项 + 本仓补列的 B19），**是推算不是官方重审**。
- **U** 列＝QA 按功能域就近归并（以 `feature-inventory.md` §2 为骨架；§2 未列全的 id 按域补入；多单元用 `/`）；**R 票** 按 `docs/tickets/README.md` 的 U→R 映射。
- **验收方式** 取 `typora-parity.md` 的「验收」列并归一为「机读 / 真机 / 机读+真机 / 基准」；「未实现/不排期/挂账」＝按 1.12.2 现状保留、不新增（不判）；out＝不判。**部分** 条目只验 1.12.2 已落的那半边，缺的半边不补。
- **旧仓判据** 列照录 `typora-parity.md` 的测试资产列（`tests/e2e/*`、`tests/unit/*`、`packages/*` 单测）；本仓 e2e 映射见 §4，单测映射见 §5。

**tier × 现状（2026-11-28）**：

| tier | 已实现 | 部分 | 未实现 | 未实现（不排期/挂账） | out | 合计 |
|---|---:|---:|---:|---:|---:|---:|
| P0 | 43 | 0 | 0 | 0 | 0 | 43 |
| P1 | 44 | 6 | 7 | 0 | 0 | 57 |
| P2 | 6 | 4 | 25 | 3 | 0 | 38 |
| out | 0 | 0 | 0 | 0 | 4 | 4 |
| **合计** | **93** | **10** | **32** | **3** | **4** | **142** |

**1.12.2 增量推算**：7 项 → `93+7=100 / 10-2=8 / 35-5=30 / 4`（= feature-inventory 的 100/8/30/4）；补 B19（1.9.0，清单未列）→ `101/7/30/4`。**本矩阵不把任一推算当定论**；M1 起以逐条复核为准。

| id | 功能 | tier | 现状（2026-11-28 复核） | 1.12.2 增量 | U | R 票 | 验收方式（1.12.2 基线） | 旧仓判据 |
|---|---|---|---|---|---|---|---|---|
| A1 | 混合实时预览：光标所在块显示 Markdown 源码，其余块渲染 | P0 | 已实现 | — | U5 | R3-2 | 机读+真机（旧口径：E2E + 手工） | `tests/e2e/preview.spec.ts` |
| A2 | 光标在渲染块间上下移动/鼠标点击定位，字符不跳不漂 | P0 | 已实现 | — | U5 | R3-2 | 机读+真机（旧口径：E2E + 手工） | `tests/e2e/caret.spec.ts` |
| A3 | 行内格式在光标进入时显示定界符、离开时隐藏 | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/inline-preview.spec.ts` |
| A4 | 块级渲染（标题/列表/引用/代码块/表格/分隔线） | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/blocks.spec.ts` |
| A5 | 输入即格式化：闭合 `**`、`[]()`、列表自动续行、Enter 分裂块 | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/typing-format.spec.ts` |
| A6 | 撤销/重做跨渲染步骤，装饰不进入 history | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/undo.spec.ts` |
| A7 | 选区跨越渲染块时降级为源码显示；复制得到源码 | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/selection.spec.ts` |
| A8 | 粘贴 Markdown/纯文本/HTML 时结构正确，不产生乱码与重复转义 | P0 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/clipboard.spec.ts`＋`tests/e2e/m1-288-paste-plain.spec.ts` |
| A9 | IME 中文输入安全：组合期间不重排装饰、不上屏错位 | P0 | 已实现 | — | U5 | R3-2 | 机读+真机（旧口径：E2E + 手工） | `tests/e2e/ime.spec.ts` |
| A10 | 括号/引号/星号自动配对 + 选中包裹 | P1 | 已实现 | — | U5 | R3-2 | 机读（旧口径：E2E） | `tests/e2e/auto-pair.spec.ts` |
| A11 | 智能标点、智能 Emoji 补全 | P2 | 未实现 | — | U5 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| B1 | ATX/Setext 标题 H1-H6 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B2 | 粗体/斜体/粗斜体/删除线（含定界符 flanking 规则） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B3 | 链接：行内 / 自动链接 / 引用式；Ctrl+Click 打开 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B4 | 图片语法 + 相对路径解析（相对文档目录） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | `tests/e2e/images.spec.ts` |
| B5 | 有序/无序/嵌套列表，紧凑与宽松列表渲染 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B6 | 任务列表渲染（checkbox 只读态） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B7 | 引用块（嵌套、内含其它块） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B8 | 围栏代码块（含 info string / 语言标记） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B9 | 表格基础渲染（GFM 对齐、转义竖线） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B10 | 分隔线 `---`（与 front matter、Setext 消歧） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测） | `markdown-core` 单测 |
| B11 | 硬换行（行尾两空格/反斜杠）与软换行语义固定 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + 导出 E2E） | `markdown-core` 单测 |
| B12 | 转义字符与 HTML 实体 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测） | `markdown-core` 单测 |
| B13 | 任务列表 checkbox GUI 切换（写回源码） | P1 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | `tests/e2e/task-list.spec.ts` |
| B14 | 脚注（引用 + 定义 + 末尾生成，含文末脚注区） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B15 | 引用式链接定义块 | P1 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测） | `markdown-core` 单测 |
| B16 | 行内与块级 HTML（含 `<details>`/`<video>` 等），脚本不执行 | P0 | 已实现 | — | U14 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/inline-html.spec.ts` |
| B17 | 高亮 `==text==` | P1 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B18 | front matter（YAML/TOML/JSON）：折叠渲染、导出是否保留（**与 L6 合并为本条**） | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| B19 | 上下标 `^x^` / `~x~` | P2 | 未实现 | ↑已实现（1.9.0 M1-287；清单未列） | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测（语法→AST）＋ `tests/e2e/m1-287-supersub.spec.ts`（7 腿） |
| B20 | Emoji shortcode 与原生 Emoji | P2 | 未实现 | — | U6 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `markdown-core` 单测 |
| B21 | 定义列表 / 缩写 / Markdown Extra 扩展 | out | out | — | U6 | —（out 清单） | 不判（out） | — |
| B22 | 数学独占块外的特殊块（`[toc]` 除外） | P2 | 未实现 | — | U6 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `markdown-core` 单测 |
| B23 | 行内代码 `` `code` `` / 双反引号，等宽底色、定界符不显示 | P0 | 已实现 | — | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | `markdown-core` 单测 |
| C1 | 行内公式 `$...$`，KaTeX 渲染，语法错误降级显示原文 | P0 | 已实现 | — | U12 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/math.spec.ts` |
| C2 | 块级公式 `$$...$$` 居中渲染 | P1 | 已实现 | — | U12 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/math.spec.ts` |
| C3 | 公式在光标进入时切源码、离开时切渲染 | P1 | 已实现 | — | U12 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/math.spec.ts` |
| C4 | 公式编号 `\tag` 与交叉引用 | out | out | — | U12 | —（out 清单） | 不判（out） | — |
| C5 | 化学式等扩展语法（mhchem） | out | out | — | U12 | —（out 清单） | 不判（out） | — |
| C6 | 公式在 HTML/PDF 导出中的字体一致性 | P1 | 已实现 | — | U12 | R3-6 | 真机（旧口径：手工） | — |
| D1 | `mermaid` 围栏：flowchart / graph 渲染 | P0 | 已实现 | — | U13 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/mermaid.spec.ts` |
| D2 | sequenceDiagram 渲染 | P1 | 已实现 | — | U13 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/mermaid.spec.ts` |
| D3 | gantt / pie / class / state / ER 图 | P2 | 部分 | — | U13 | R3-6 | 机读（旧口径：E2E）；缺的半边不补（基线即部分） | `tests/e2e/mermaid.spec.ts` |
| D4 | 图表主题跟随明暗主题 | P2 | 已实现 | — | U13 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/mermaid.spec.ts` |
| D5 | 渲染失败显示错误与源码，不阻塞编辑 | P1 | 已实现 | — | U13 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/mermaid.spec.ts` |
| D6 | 导出时渲染为 SVG/PNG | P1 | 已实现 | — | U13 | R3-6 | 机读+真机（旧口径：手工 + 单测） | `packages/export` 单测 |
| D7 | PDF 导出分页不切断图表/代码块 | P2 | 已实现 | — | U13 | R3-6 | 真机（旧口径：手工） | — |
| D8 | Typora 旧版流程图围栏 ` ```flow ` | P2 | 未实现（不排期） | — | U13 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| D9 | Typora 旧版时序图围栏 ` ```sequence ` | P2 | 未实现（不排期） | — | U13 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| E1 | 代码高亮：编辑态与预览态一致，且增量不高亮全文 | P0 | 已实现 | — | U11 | R3-6 | 机读（旧口径：单测 + E2E） | `tests/e2e/code.spec.ts` |
| E2 | 语言选择下拉（写回 info string） | P1 | 已实现 | — | U11 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/code.spec.ts` |
| E3 | 高亮主题跟随明暗主题 | P1 | 已实现 | — | U11 | R3-6 | 真机（旧口径：手工） | — |
| E4 | 代码块复制按钮 | P2 | 未实现 | ↑已实现（清单 7 项） | U11 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/code.spec.ts` |
| E5 | 行号 / 自动换行设置 | P2 | 未实现 | — | U11 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| E6 | 导出高亮（Shiki）与编辑态 token 一致 | P1 | 部分 | — | U11 | R3-6 | 机读（旧口径：单测）；缺的半边不补（基线即部分） | `packages/export` 单测 |
| F1 | 粘贴剪贴板图片：落到本地附件目录并插入相对路径 | P0 | 已实现 | — | U10 | R3-6/R4-2 | 机读+真机（旧口径：E2E + 手工） | `tests/e2e/images.spec.ts` |
| F2 | 拖拽图片文件到编辑器插入 | P1 | 已实现 | — | U10 | R3-6/R4-2 | 真机（旧口径：手工） | — |
| F3 | 图片渲染（占位、尺寸、加载失败降级） | P0 | 已实现 | — | U10 | R3-6/R4-2 | 机读（旧口径：E2E） | `tests/e2e/images.spec.ts` |
| F4 | 拖动手柄缩放图片（写回 HTML `width`） | P1 | 未实现 | ↑已实现（清单 7 项） | U10 | R3-6/R4-2 | 真机（旧口径：手工） | — |
| F5 | 图床/上传服务（PicGo 类，外接方式） | P2 | 未实现（挂账） | — | U10 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| F6 | 图片缺失 / 加载失败占位 | P1 | 已实现 | — | U10 | R3-6/R4-2 | 机读（旧口径：E2E） | `tests/e2e/images.spec.ts` |
| F7 | 图片右键菜单（打开、复制路径、复制图片） | P2 | 已实现 | — | U2 | R3-1 | 真机（旧口径：手工） | — |
| F8 | 导出时图片内联（相对路径解析、base64/打包） | P1 | 已实现 | — | U10 | R3-6/R4-2 | 机读+真机（旧口径：单测 + 手工） | `packages/export` 单测 |
| F9 | 图片 alt 文本编辑入口 | P2 | 未实现 | — | U10 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| F10 | 拖入非图片文件插入链接 | P1 | 已实现 | — | U10 | R3-6/R4-2 | 真机（旧口径：手工） | — |
| G1 | 表格所见即所得编辑：Tab/Enter 单元格导航、Backspace 边界 | P0 | 已实现 | — | U7 | R3-4 | 机读（旧口径：E2E） | `tests/e2e/table-edit.spec.ts`、`tests/e2e/m1-259-table-inline-edit.spec.ts`（格内直接打字＋点格不位移 ⑦／⑦b） |
| G2 | 行列增删、对齐设置 | P1 | 已实现 | — | U7 | R3-4 | 机读（旧口径：E2E） | `tests/e2e/table-edit.spec.ts` |
| G3 | 列宽拖拽并持久化（Typora 用 HTML 注释记录） | P2 | 未实现 | — | U7 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| G4 | 单元格内行内格式与链接 | P1 | 已实现 | — | U7 | R3-4 | 机读（旧口径：E2E） | `tests/e2e/table-edit.spec.ts` |
| G5 | 表格在源码/渲染态切换后内容不丢 | P1 | 已实现 | — | U7 | R3-4 | 机读（旧口径：单测 + E2E） | `markdown-core` 单测、`tests/e2e/m1-290-cell-edit-tab-switch.spec.ts`（格内未提交就切标签） |
| G6 | 大表格（100 行×10 列）编辑不卡 | P2 | 未实现 | — | U7 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/perf/table.bench.ts` |
| H1 | 大纲面板：标题树、点击跳转、滚动跟随高亮 | P0 | 已实现 | — | U9 | R3-5（Rust：R2-3） | 机读（旧口径：E2E） | `tests/e2e/outline.spec.ts` |
| H2 | 查找/替换：上下、全词、正则、匹配计数、渲染块内可达 | P0 | 已实现 | — | U8 | R3-4 | 机读（旧口径：E2E + 单测） | `tests/e2e/find.spec.ts` |
| H3 | `[toc]` 渲染为目录并支持跳转（与 H1 大纲共用标题索引与锚点 slug） | P0 | 已实现 | — | U9 | R3-5（Rust：R2-3） | 机读（旧口径：E2E） | `tests/e2e/toc.spec.ts` |
| H4 | 大纲/TOC 与导出 HTML 的标题 id 一致（锚点） | P1 | 已实现 | — | U9 | R3-5（Rust：R2-3） | 机读（旧口径：单测） | `markdown-core` 单测 |
| H5 | 快速打开 Ctrl+P：文件名模糊匹配 | P1 | 未实现 | ↑已实现（清单 7 项） | U18 | R3-5 | 机读（旧口径：E2E） | `tests/e2e/quick-open.spec.ts` |
| H6 | 全局搜索：跨文件搜索、结果高亮、跳转到行 | P1 | 已实现 | — | U18 | R3-5 | 机读（旧口径：E2E + 单测） | `tests/e2e/global-search.spec.ts` |
| H7 | 文档内链接跳转：`#anchor` 与相对文件 | P1 | 已实现 | ↑跨文档补齐（M1-234；仍计已实现） | U9 | R3-5（Rust：R2-3） | 机读（旧口径：E2E） | `tests/e2e/links.spec.ts` |
| H8 | 查找面板焦点/快捷键不与编辑冲突 | P1 | 已实现 | — | U8 | R3-4 | 机读（旧口径：E2E） | `tests/e2e/find.spec.ts` |
| H9 | 大纲折叠、过滤 | P2 | 未实现 | — | U9 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/e2e/outline.spec.ts` |
| I1 | 新建/打开/保存/另存为；Windows 路径（盘符、UNC、反斜杠、长路径、OneDrive 占位文件）与权限错误态 | P0 | 已实现 | — | U3 | R1-2/R4-1 | 机读+真机（旧口径：单测 + 手工） | `tests/unit/path-utils.test.ts` |
| I2 | 自动保存（debounce、原子写入、保存失败提示） | P0 | 已实现 | — | U17 | R3-7/R4-1 | 机读（旧口径：单测 + E2E） | `tests/unit/autosave.test.ts` |
| I3 | 崩溃恢复：未保存草稿落盘并在启动时恢复 | P0 | 已实现 | — | U17 | R3-7/R4-1 | 机读+真机（旧口径：单测 + 手工） | `tests/unit/crash-recovery.test.ts` |
| I4 | 关闭未保存提示、退出前落盘 | P0 | 已实现 | — | U17 | R3-7/R4-1 | 真机（旧口径：手工） | — |
| I5 | 最近文件列表（含已删除文件处理） | P1 | 已实现 | — | U3 | R1-2/R4-1 | 机读（旧口径：单测） | `tests/unit/recent-files.test.ts` |
| I6 | 多标签页：切换保留滚动位置、光标、undo 栈 | P1 | 已实现 | — | U3 | R1-2/R4-1 | 机读（旧口径：E2E） | `tests/e2e/tabs.spec.ts` |
| I7 | 文件树/打开文件夹、新建删改文件 | P1 | 已实现 | — | U4 | R4-1 | 机读（旧口径：E2E） | `tests/e2e/file-tree.spec.ts` |
| I8 | 工作区（多根目录） | P2 | 未实现 | — | U4 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| I9 | 拖拽文件/文件夹到窗口打开 | P1 | 已实现 | — | U4 | R4-1 | 真机（旧口径：手工） | — |
| I10 | 外部变更检测：重载 / 冲突提示 | P1 | 已实现 | — | U4/U17 | R4-1 / R3-7/R4-1 | 机读（旧口径：单测） | `tests/unit/file-watch.test.ts` |
| I11 | 编码与换行符：UTF-8/BOM/CRLF/LF 保持原样 | P1 | 已实现 | — | U3/U17 | R1-2/R4-1 / R3-7/R4-1 | 机读（旧口径：单测） | `tests/unit/encoding.test.ts` |
| I12 | 只读/大文件保护模式 | P2 | 未实现 | — | U4 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| J1 | 内置浅色/深色主题，跟随系统 | P0 | 已实现 | — | U15 | R3-7 | 机读（旧口径：E2E） | `tests/e2e/theme.spec.ts` |
| J2 | 自定义 CSS 主题目录与热重载（不兼容 Typora 主题包格式） | P1 | 未实现 | — | U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| J3 | 代码高亮主题 | P1 | 已实现 | — | U11/U15 | R3-6 / R3-7 | 真机（旧口径：手工） | — |
| J4 | 字体/字号/行宽/行高设置 | P1 | 部分 | — | U15 | R3-7 | 机读（旧口径：E2E）；缺的半边不补（基线即部分） | `tests/e2e/typography.spec.ts` |
| J5 | 专注模式（只高亮当前段落） | P1 | 已实现 | — | U15 | R3-7 | 机读（旧口径：E2E） | `tests/e2e/modes.spec.ts` |
| J6 | 打字机模式（光标恒定居中） | P1 | 已实现 | — | U15 | R3-7 | 机读（旧口径：E2E） | `tests/e2e/modes.spec.ts` |
| J7 | 源码模式（整篇源码） | P1 | 部分 | ↑已实现（清单 7 项） | U15 | R3-7 | 机读（旧口径：E2E） | `tests/e2e/modes.spec.ts` |
| J8 | 窗口缩放、全屏 | P2 | 部分 | ↑已实现（清单 7 项） | U1/U2 | R3-1 | 真机（旧口径：手工） | — |
| J9 | 侧边栏布局/宽度记忆 | P2 | 已实现 | — | U1/U15 | R3-1 / R3-7 | 真机（旧口径：手工） | — |
| J10 | 中英文混排排版（标点挤压、避头尾） | P2 | 未实现 | — | U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| K1 | 导出 HTML（自包含 CSS，结构化标题 id） | P0 | 已实现 | — | U16 | R3-7/R1-4 | 机读（旧口径：单测 + E2E） | `packages/export` 单测 |
| K2 | 导出 PDF（分页、页眉页脚、代码/表格不切断） | P1 | 已实现 | — | U16 | R3-7/R1-4 | 机读+真机（旧口径：单测(结构) + 手工） | `packages/export` 单测 |
| K3 | 导出 DOCX | P1 | 未实现 | — | U16 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| K4 | 导出 ePub | P2 | 未实现 | — | U16 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| K5 | 导出 LaTeX | P2 | 未实现 | — | U16 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `packages/export` 单测 |
| K6 | 导出图片（选区/全文长图） | P2 | 未实现 | — | U16 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| K7 | 复制为 Markdown / HTML / 纯文本 | P1 | 已实现 | — | U16/U2 | R3-7/R1-4 / R3-1 | 机读（旧口径：E2E） | `tests/e2e/clipboard.spec.ts` |
| K8 | 打印（页边距、页码、背景色） | P1 | 部分 | — | U16 | R3-7/R1-4 | 真机（旧口径：手工）；缺的半边不补（基线即部分） | — |
| L1 | 设置面板（基础项：主题/字体/编辑器行为），持久化 | P0 | 已实现 | — | U15 | R3-7 | 机读（旧口径：E2E + 单测） | `tests/unit/settings.test.ts` |
| L2 | 快捷键查看/自定义 | P1 | 未实现 | — | U2/U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/unit/keymap.test.ts` |
| L3 | 字数统计（字符/词/CJK 字数/选区统计） | P1 | 未实现 | ↑已实现（清单 7 项） | U15 | R3-7 | 机读（旧口径：单测 + E2E） | `tests/unit/word-count.test.ts` |
| L4 | 拼写检查 + 自定义词典 | P1 | 未实现 | — | U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| L5 | 行内与块级 HTML 的安全渲染（脚本/事件不执行、URL 协议白名单） | P0 | 已实现 | — | U14 | R3-6 | 机读（旧口径：E2E） | `tests/e2e/inline-html.spec.ts` |
| L7 | Emoji 自动补全 | P2 | 未实现 | — | U5/U6 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/e2e/emoji.spec.ts` |
| L8 | 多语言 UI（中/英） | P2 | 未实现 | — | U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/unit/i18n.test.ts` |
| L9 | 快捷键冲突检测提示 | P2 | 未实现 | — | U2 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| L10 | 恢复默认设置 | P2 | 未实现 | ↑已实现（清单 7 项） | U15 | R3-7 | 机读（旧口径：单测） | `tests/unit/settings.test.ts` |
| L11 | 文档属性/写作目标 | P2 | 未实现 | — | U15 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| M1 | 性能门禁：1MB / 2 万行文档输入延迟 p95 <16ms、打开 <1s（spec 决策 9 的 P0 门槛；300ms 为 M2 目标） | P0 | 已实现 | — | Perf | R6-1/R2-6 | 机读（基准探针）＋真机判定（旧口径：基准 + 手工） | `tests/perf/typing-latency.test.ts`（护栏）+ 浏览器基准 |
| M2 | 大文档可用性（1MB / 5 万行不卡死） | P1 | 已实现 | — | Perf | R6-1/R2-6 | 机读（基准探针）＋真机判定（旧口径：基准） | `tests/perf/large-doc.bench.ts` |
| M3 | 内存占用（常态 <500MB，10 万行文档 <1GB） | P1 | 部分 | — | Perf | R6-1/R2-6 | 机读（基准探针）＋真机判定（旧口径：基准 + 手工）；缺的半边不补（基线即部分） | `tests/perf/memory.test.ts` |
| M4 | 长时编辑无泄漏（1 小时不持续增长） | P2 | 未实现 | — | Perf | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | `tests/perf/memory.test.ts` |
| M5 | 冷启动时间 <2s | P1 | 部分 | — | Perf | R6-1/R2-6 | 真机（旧口径：手工）；缺的半边不补（基线即部分） | — |
| M6 | 多窗口 | P2 | 未实现 | — | U1 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| M7 | 自动更新（签名、渠道） | out | out | — | out | —（out 清单） | 不判（out） | — |
| M8 | 崩溃日志与上报 | P2 | 部分 | — | U17 | R3-7/R4-1 | 真机（旧口径：手工）；缺的半边不补（基线即部分） | — |
| M9 | 单实例：再次双击/命令行打开文件时聚焦已运行窗口并载入（Windows 单实例锁） | P1 | 已实现 | — | U1/U19 | R3-1 / R3-8/R1-5/R4-3 | 机读+真机（旧口径：单测 + 手工） | `tests/unit/single-instance.test.ts` |
| M10 | Windows 安装包（NSIS x64）与代码签名 | P2 | 已实现 | — | U19/U1 | R3-8/R1-5/R4-3 / R3-1 | 真机（旧口径：手工） | — |
| N1 | 命令行打开文件 `md-studio file.md` | P2 | 已实现 | — | U3/U19 | R1-2/R4-1 / R3-8/R1-5/R4-3 | 真机（旧口径：手工） | — |
| N2 | URL scheme `md-studio://` | P2 | 未实现 | — | U19 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |
| N3 | 系统深色模式实时跟随 | P1 | 已实现 | — | U15 | R3-7 | 机读（旧口径：E2E） | `tests/e2e/theme.spec.ts` |
| N4 | 无障碍：键盘可达、屏幕阅读器 | P2 | 部分 | — | U2/U15 | R3-1 / R3-7 | 真机（旧口径：手工）；缺的半边不补（基线即部分） | — |
| N5 | 输入法候选窗定位正确（微软拼音/搜狗，不遮挡、不跑偏） | P1 | 已实现 | — | U5 | R3-2 | 真机（旧口径：手工） | — |
| N6 | 系统菜单 / 右键菜单 | P1 | 已实现 | — | U2 | R3-1 | 真机（旧口径：手工） | — |
| N6a | 右键·编辑区通用档：撤销/重做、剪切/复制/粘贴（纯文本、保留格式两路）、复制为 Markdown、复制为 HTML、全选、格式子菜单（加粗/斜体/删除线/行内代码/高亮）、段落子菜单（标题 1-6/有序无序列表/任务列表/引用/代码块/表格/公式/分隔线）、插入子菜单（图片/链接/表格/公式/TOC/脚注） | P1 | 已实现 | — | U2 | R3-1 | 机读+真机（旧口径：手工 + E2E） | `tests/e2e/context-menu.spec.ts`（随 M1-1 建） |
| N6b | 右键·表格单元格档：上/下插行、左/右插列、删行/删列、左/中/右对齐、删表格 | P1 | 已实现 | — | U2 | R3-1 | 机读+真机（旧口径：手工 + E2E） | `tests/e2e/context-menu.spec.ts`（随 M1-2 建） |
| N6c | 右键·图片档：打开、复制路径、复制图片、在文件夹中显示 | P1 | 已实现 | — | U2 | R3-1 | 真机（旧口径：手工） | — |
| N6d | 右键·链接档：打开、复制链接、编辑、移除 | P1 | 已实现 | — | U2 | R3-1 | 机读+真机（旧口径：手工 + E2E） | `tests/e2e/context-menu.spec.ts`（随 M1-1 建） |
| N7 | `.md` 文件关联：安装时注册，双击用 md-studio 打开 | P1 | 已实现 | — | U19 | R3-8/R1-5/R4-3 | 真机（旧口径：手工） | — |
| N8 | 选区文字上方浮动格式工具条（加粗/斜体/链接等） | P2 | 未实现 | — | U2 | R6-2（长尾候选池；2.0 不做） | 不判（现状保留，不新增） | — |

## 3. 语法矩阵 43 条 → U / R / 验收方式

**口径**：状态与 tier 照录 `syntax-coverage.md` v0.4 主表；验收方式取该表「验收」列并归一；逐条证据（落点/实测）见 `docs/parity/syntax-coverage.md` 同 id 行。**未支持 3 条**（TY-4 `flow`、TY-5 `sequence`、TY-12 Emoji 短代码）保持未支持、不补；**已知偏差 1 条**（CB-3 软换行）保留；**out 1 条**（TY-14 定义列表）不实现。验收方式为机读的条目在 Rust 侧对应 `crates/md-core` 单测/差分；为真机的条目只做真机复核。

| ID | 语法（示例） | 状态 | tier/parity | U | R 票 | 验收方式（旧口径） | 处置 |
|---|---|---|---|---|---|---|---|
| CB-1 | ATX 标题 `# H1` … `###### H6`，含闭合序列 `## x ##` | 已支持 | B1 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CB-2 | Setext 标题 `标题` + `===` / `---` | 已支持 | B1 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-3 | 段落与**软换行**（源码换行） | 已知偏差 | B11 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读+真机（旧口径：单测（导出 HTML）+ 手工（Typora 真机确认显示口径）） | 保留已知偏差（有意设计，不补） |
| CB-4 | **硬换行**（行尾两空格 / 行尾 `\`） | 已支持 | B11 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CB-5 | 块引用 `>`，含嵌套、惰性续行、内含代码/列表/表格 | 已支持 | B7 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-6 | 无序列表 `-` / `*` / `+` | 已支持 | B5 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-7 | 有序列表 `1.` / `1)`，起始号任意 | 已支持 | B5 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-8 | 紧凑列表 vs 宽松列表 | 已支持 | B5 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E（间距测量，M1-17）） | — |
| CB-9 | 嵌套列表（2/4 空格缩进，Tab 语义） | 已支持 | B5 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-10 | 围栏代码块 ` ``` ` / `~~~`，含 info string | 已支持 | B8 P0 + E1 P0 | U6/U11 | R3-3（Rust AST：R2-1/R2-2） / R3-6 | 机读（旧口径：E2E） | — |
| CB-11 | 缩进代码块（4 空格） | 已支持 | B8 P0 | U6/U11 | R3-3（Rust AST：R2-1/R2-2） / R3-6 | 机读（旧口径：E2E（M1-49 回归钉）） | — |
| CB-12 | 分隔线 `---` / `***` / `___` | 已支持 | B10 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CB-13 | 块级 HTML（`<div>`/`<details>`/`<table>`/`<video>`） | 已支持 | B16 P0（用户 11-12 口径） | U14 | R3-6 | 机读（旧口径：E2E（含 XSS 单测）） | — |
| CB-14 | 链接引用定义 `[id]: url "title"` | 已支持 | B15 P1 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-1 | 强调 `**b**` / `*i*` / `***bi***` / `__b__` / `_i_` | 已支持 | B2 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-2 | 行内代码 `` `code` ``、双反引号 | 已支持 | B2 P0（**parity 未单列，建议新增一条 B23 行内代码**） | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-3 | 行内链接 `[t](url "title")` | 已支持 | B3 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-4 | 引用式链接 `[t][id]` / `[id][]` / `[id]` | 已支持 | B3 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CI-5 | 自动链接 `<https://…>`、`<mailto:…>` | 已支持 | B3 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| CI-6 | 行内 HTML `<kbd>`/`<mark>`/`<span style>`/`<br>` | 已支持 | B16 P0（用户 11-12 口径） | U14 | R3-6 | 机读（旧口径：E2E（含 XSS 单测）） | — |
| CI-7 | 反斜杠转义 `\*` `\`` `\\` `\#` `\[` | 已支持 | B12 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-8 | HTML 实体 `&amp;` `&copy;` `&#169;` `&#x1F600;` | 已支持 | B12 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| CI-9 | 行内图片 `![alt](url "title")` | 已支持 | B4 P0 | U10 | R3-6/R4-2 | 机读（旧口径：E2E） | — |
| CI-10 | 引用式图片 `![alt][id]` | 已支持 | B4 P0 | U10 | R3-6/R4-2 | 机读（旧口径：E2E） | — |
| GF-1 | 表格：对齐 `:--`/`:-:`/`--:`、转义竖线 `\\|`、单元格内行内格式 | 已支持 | B9 P0 | U6/U7 | R3-3（Rust AST：R2-1/R2-2） / R3-4 | 机读（旧口径：单测 + E2E） | — |
| GF-2 | 任务列表 `- [x]` / `- [ ]` | 已支持 | B6 P0（只读态） | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E（+ 点击写回单测）） | — |
| GF-3 | 删除线 `~~text~~` | 已支持 | B2 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| GF-4 | 扩展自动链接：裸 `https://…` / `www.…` / `qa@…` | 已支持 | B3 P0 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：E2E） | — |
| TY-1 | 行内公式 `$…$` | 已支持 | C1 P0 | U12 | R3-6 | 机读（旧口径：E2E） | — |
| TY-2 | 块级公式 `$$…$$`（含 `aligned` 多行） | 已支持 | C2 P1（已提前达成） | U12 | R3-6 | 机读（旧口径：E2E） | — |
| TY-3 | `mermaid` 围栏（graph / sequenceDiagram / gantt / pie / class …） | 已支持 | D1 P0（graph）/ D2 P1（sequence） | U13 | R3-6 | 机读（旧口径：E2E） | — |
| TY-4 | Typora 旧版流程图 ` ```flow ` | 未支持 | D8 P2（v0.2 新增，**不排期：待用户真机确认**） | U13 | R6-2（长尾候选池；2.0 不做） | 机读+真机（旧口径：E2E 或手工） | 保持未支持（不补） |
| TY-5 | Typora 旧版时序图 ` ```sequence ` | 未支持 | D9 P2（v0.2 新增，**不排期：待用户真机确认**） | U13 | R6-2（长尾候选池；2.0 不做） | 机读+真机（旧口径：E2E 或手工） | 保持未支持（不补） |
| TY-6 | 脚注 `[^1]` + 定义 `[^1]: …`（含多段定义、内联 `^[…]`） | 已支持 | B14 P0（用户 11-12 口径） | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| TY-7 | `[TOC]` / `[toc]` | 已支持 | H3 P0（用户 11-12 口径） | U9 | R3-5（Rust：R2-3） | 机读（旧口径：E2E） | — |
| TY-8 | front matter `---` YAML/TOML 块 | 已支持 | B18 P0（+L6 同，用户 11-12 口径） | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| TY-9 | 高亮 `==text==` | 已支持 | B17 P1 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| TY-10 | 上标 `x^2^` | 已支持 | B19 P2 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| TY-11 | 下标 `H~2~O` | 已支持 | B19 P2 | U6 | R3-3（Rust AST：R2-1/R2-2） | 机读（旧口径：单测 + E2E） | — |
| TY-12 | Emoji 短代码 `:smile:` | 未支持 | B20 P2 | U6 | R6-2（长尾候选池；2.0 不做） | 机读+真机（旧口径：单测 + 手工（Typora 真机行为确认）） | 保持未支持（不补） |
| TY-13 | 代码块语法高亮 + 语言选择下拉（写回 info string） | 已支持 | E1 P0（高亮）/ E2 P1（下拉） | U11 | R3-6 | 机读（旧口径：E2E） | — |
| TY-14 | 定义列表 `术语` + `: 定义` | out | B21 → out（Typora 不支持定义列表） | out | —（out 清单） | 不判（out） | out 不实现（Typora 本身不支持） |
| TY-15 | HTML 注释 `<!-- … -->` | 已支持 | B16/L5 P0（用户 11-12 口径） | U14 | R3-6 | 机读（旧口径：E2E） | — |

## 4. e2e 122 文件 → U / R / 验收腿

**登记读数**：旧仓 `tests/e2e/README.md`「当前登记清单」#W771（2026-12-09）= **514 tests / 122 files**；1.12.2 全量绿 #W773 = **514 passed / 0 failed / 0 skipped / 0 flaky**（8.7m，HEAD `2451914b`）；夜间复核 #W775 同绿（7m29s）。**本 Pod 未跑 `pnpm e2e --list`**（无 node_modules / 无浏览器）；R3-9 起以当场 `pnpm e2e --list` 机读为准。

**验收腿分类（QA 初判，R3-9 逐条复核）**：
- **A 可复用**：断言只依赖渲染层与 `FileService`/`RendererHost` 接口（ADR-0006）；Rust 换宿主后沿用断言，但**全部 122 条都需先重建 `tests/e2e/bridge.ts` 等价测试桥与 `loadMarkdown/openApp` 语义**（feature-inventory §4）。
- **B 需改写**：依赖 Electron 专属桥面/窗口语义/像素（WCO、标题栏、菜单栏、关闭确认、保存对话框、截图存证、mac 外壳、Windows 逐像素总证）；换 Tauri 后重写腿。
- **机读属性**：全部 e2e 都是容器内浏览器腿（`pnpm e2e`），**不等于真机**；真机项见 §6。

| spec（tests/e2e/） | U | R 票 | 验收腿 | 备注 |
|---|---|---|---|---|
| `about-release-render.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `all-syntax.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `block-markers.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `context-menu.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `find.spec.ts` | U8 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `footnotes.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `frontmatter-warning.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `global-search.spec.ts` | U18 | R3-5 | A 可复用（重建桥后沿用断言） |  |
| `html-blocks.spec.ts` | U14 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `i7-file-tree-crud.spec.ts` | U4 | R4-1 | A 可复用（重建桥后沿用断言） |  |
| `images.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m0-27-html-merge-code.spec.ts` | U14 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m0-29-link-label-url.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m0-30-widget-projection-refs.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m0-31-footnote-masking.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m0-33-toc-in-containers.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `m0-35-active-table-visual.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m0-37-html-fence-code.spec.ts` | U14 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m0-40-blank-line-rhythm.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m0-acceptance.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） | 八场景验收包（含导出/下载内容断言） |
| `m1-0-visual-capture.spec.ts` | U15 | R3-7 | B 需改写（Electron 专属桥面/像素/窗口语义） | 存证截图腿；Electron 截图依赖，需重建（feature-inventory §4） |
| `m1-10-table-blank-line.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-103-build-scope.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-103-load-frame-readout.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-11-indented-code-search.spec.ts` | U8 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-125-theme-tab-restore.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-125-theme-widgets.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-128-marker-click.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-136-task-item-inline.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-143-delta-invariance.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-143-reload-scroll-top.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-143-tab-switch-large-doc.spec.ts` | U3 | R1-2/R4-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-146-image-placeholder.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-147-mermaid-skeleton-height.spec.ts` | U13 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-15-viewport-scroll.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-151-seed-passthrough.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-152-close-confirm.spec.ts` | U17 | R3-7/R4-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-157-appmenu.spec.ts` | U2 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-161-table-br-reconcile.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-162-image-first-render-jump.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-168-tab-close.spec.ts` | U3 | R1-2/R4-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-17-list-loose.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-178-ctrl-alt-menubar.spec.ts` | U2 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-202-settings-panel-fit.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-208-in-page-anchor.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `m1-221-chrome-two-tier-pixels.spec.ts` | U1 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-229-editor-measure.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-23-hit-region-offset.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-23-spacing-border-box.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-231-settings-font-size.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-233-quick-open.spec.ts` | U18 | R3-5 | A 可复用（重建桥后沿用断言） |  |
| `m1-234-cross-doc-anchor.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `m1-236-source-mode.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-237-code-copy.spec.ts` | U11 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-239-image-resize-persist.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-25-beforeunload.spec.ts` | U17 | R3-7/R4-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-254-editor-refocus.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-259-table-inline-edit.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） | 1.12.x 格内编辑/格式腿（本版主修） |
| `m1-264-fenced-menu.spec.ts` | U11 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-271-format-menu.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-272-find-entry.spec.ts` | U8 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-273-efficiency-guide.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-275-format-highlight.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-276-format-clear.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-277-block-body.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-278-insert-image.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-279-real-key-forensic.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-279-typora-keys.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-28-math-error-no-html.spec.ts` | U12 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-281-code-block-key.spec.ts` | U11 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-283-table-cell-shift-enter.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-284-body-indented-heading.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-285-comment.spec.ts` | U14 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-286-underline.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-287-supersub.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-288-paste-plain.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-289-select-format-text.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-290-cell-edit-tab-switch.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） | 1.12.x 格内编辑/格式腿（本版主修） |
| `m1-30-list-then-math-block.spec.ts` | U12 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-306-mac-shell.spec.ts` | U19 | R3-8/R1-5/R4-3 | B 需改写（Electron 专属桥面/像素/窗口语义） | 1.12.x mac 外壳/Windows 不变腿 |
| `m1-37-ctrl-multi-select.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-39-three-tab-paste-stress.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-50-wco-inset-hotfix.spec.ts` | U1 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-51-overflow-menu.spec.ts` | U1 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-54-openlink-host-input.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `m1-54-rendered-inline-contextmenu.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-6-titlebar-shell.spec.ts` | U1 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `m1-61-image-ctrl-open.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-63-mermaid-export-live-dom.spec.ts` | U13 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-70-image-export.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-72-remote-image-proxy.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-73-export-image-spacing.spec.ts` | U16 | R3-7/R1-4 | A 可复用（重建桥后沿用断言） |  |
| `m1-82-paste-image.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-83-drag-image.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-84-drop-attachment.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-86-focus-mode.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-87-typewriter-mode.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-9-mark-highlight.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `m1-90-asset-url-docpath.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-91-outline-worker-leg.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `m1-92-image-load-fail.spec.ts` | U10 | R3-6/R4-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-94-view-menu.spec.ts` | U2 | R3-1 | A 可复用（重建桥后沿用断言） |  |
| `m1-95-typewriter-margin.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `m1-97-code-lang-frame-gate.spec.ts` | U11 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `m1-99-extreme-convergence.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `m1-99-viewport-gate.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `mermaid.spec.ts` | U13 | R3-6 | A 可复用（重建桥后沿用断言） |  |
| `outline.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `save-as.spec.ts` | U3 | R1-2/R4-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `save-failure.spec.ts` | U3 | R1-2/R4-1 | B 需改写（Electron 专属桥面/像素/窗口语义） |  |
| `settings.spec.ts` | U15 | R3-7 | A 可复用（重建桥后沿用断言） |  |
| `smoke.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `table-cell-format-menu.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） | 1.12.x 格内编辑/格式腿（本版主修） |
| `table-cell-inline-format.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） | 1.12.x 格内编辑/格式腿（本版主修） |
| `table-overflow.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `table-styles.spec.ts` | U7 | R3-4 | A 可复用（重建桥后沿用断言） |  |
| `tabs.spec.ts` | U3 | R1-2/R4-1 | A 可复用（重建桥后沿用断言） |  |
| `task-list.spec.ts` | U6 | R3-3（Rust AST：R2-1/R2-2） | A 可复用（重建桥后沿用断言） |  |
| `toc.spec.ts` | U9 | R3-5（Rust：R2-3） | A 可复用（重建桥后沿用断言） |  |
| `tracer.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `widgets.spec.ts` | U5 | R3-2 | A 可复用（重建桥后沿用断言） |  |
| `win-invariance.spec.ts` | U1 | R3-1 | B 需改写（Electron 专属桥面/像素/窗口语义） | 1.12.x mac 外壳/Windows 不变腿 |

## 5. 单测映射（vitest 收集面）

**口径**：旧仓 `vitest.config.ts` 的 include 面 = `packages/**/*.test.ts`、`apps/**/*.test.ts`、`themes/**/*.test.ts`、`tests/**/*.test.ts`、`.test.tsx`、`scripts/**/*.test.mjs`（不含 `tests/e2e/**`）。**旧仓快照静态计数 = 361 个文件**（339 个 `.test.ts/tsx` + 22 个 `.test.mjs`）；`facts.md` 的 461 口径见 §9.1。旧仓 1.12.2 票面门禁读数 359 passed (359) 与 361 差 2，待复核（Lead 2026-12-21 拍板：差 2 待复核，候选 `tests/artifact`）。

| 组（旧仓路径） | 文件数 | 构成 | U | R 票 | 验收方式 |
|---|---:|---|---|---|---|
| `packages/markdown-core/src` | 16 | 16 .test.ts | U6（含 U7/U9/U10/U14/U18 的 core 侧） | R2-1/R2-2/R2-3/R2-5 | 机读（vitest；R2 起 Rust 等价单测） |
| `packages/editor-core/src` | 100 | 100 .test.ts | U5/U6/U7/U8/U11/U15 | R3-2/R3-3/R3-4/R3-6 | 机读（vitest；TS 保留包） |
| `packages/widgets/src` | 9 | 9 .test.ts | U10/U12/U13/U14 | R3-6 | 机读（vitest；TS 保留包） |
| `packages/export/src` | 9 | 9 .test.ts | U16 | R2-4/R2-5/R3-7 | 机读（vitest；Rust export 等价） |
| `packages/host/src` | 20 | 20 .test.ts | U3/U4/U15/U17/U18 | R4-1/R4-2/R3-7 | 机读（vitest；Rust host 等价） |
| `apps/desktop/src/renderer` | 123 | 63 .test.ts + 60 .test.tsx | U1/U2/U3/U5/U15 等 | R3-1..R3-7 | 机读（vitest/jsdom） |
| `apps/desktop/src/main` | 37 | 37 .test.ts | U1/U2/U3/U17/U19 | R4-1/R3-8 | 机读（部分 Electron 专属面需改写） |
| `apps/desktop/src/shared` | 7 | 7 .test.ts | U2/U15 | R3-1/R3-7 | 机读 |
| `apps/desktop/resources` | 1 | 1 .test.ts | U19 | R4-3 | 机读（图标资产） |
| `themes/src` | 2 | 2 .test.ts | U15 | R3-7 | 机读 |
| `tests/unit` | 9 | 9 .test.ts | U3/U4/U6/U15/U16/U19 | R3-9/R2-5 | 机读 |
| `tests/perf` | 4 | 4 .test.ts | Perf | R6-1/R2-6/R2-1 | 机读（基准；绝对毫秒真机判定） |
| `tests/artifact` | 2 | 2 .test.ts | U19 | R4-5 | 机读（产物身份门） |
| `scripts` | 22 | 22 .test.mjs | 门禁脚本（非 U） | R0-4/R1-1/R4-5 | 机读（脚本回归） |

> 注：`apps/desktop/src/preload` 无独立单测（preload 桥的行为由 `apps/desktop/src/shared` 的 7 个单测与 e2e 覆盖）；`apps/desktop/src/main` 的 37 个单测含 Electron 专属面（菜单/窗口/对话框/打印/文件关联/单实例等），R4 迁移时需改写为 Rust 等价单测，见 feature-inventory §4「需重写」。

## 6. 真机 manual 121 项 → R / U / 验收方式

**口径**：`tests/manual/` 共 **121** 项目录项 = **108 个 `.md`** + **12 个 `fixtures*` 子目录** + **1 个 `使用说明.txt`**；其中 1.12.2 验收清单 **3 格**（Win 1 + mac 2）结果均空 = **待回填**（不代填、不推测）。本仓只迁 `tests/manual/1.12.2-acceptance.md` 一份；其余 120 项（历史版本 checklist/acceptance/backfill/readings 与 fixtures）留旧仓只读，供口径与结构参考。真机回填结构见 R5-1。

**1.12.2 三格映射**：

| 格 | 平台 | 验什么 | U | R 票 | 机读对应腿（旧仓） | 验收方式 |
|---|---|---|---|---|---|---|
| 格 1 | Windows | 表格格内选中文字 → 点命令栏「格式」：光标不跳出表格、格内字与选区保留、表格不变回源码；点「加粗」只改选中字、正文一字不变；标题/段落/图片/表格/代码块/注释置灰；`Esc` 回格内；`Tab` 收尾显示粗体；`Ctrl+Z` 可撤回 | U7/U2 | R3-4/R3-1 | `table-cell-format-menu.spec.ts`、`table-cell-inline-format.spec.ts`（机读腿） | 真机（Win11）＋机读 |
| 格 2 | macOS | 标题一行、文件名只出现一次、红黄绿灯同一行左侧、下面无按钮排；菜单「格式」→ 加粗在正文生效（1.12.0 未验，本版接着验） | U19/U1 | R3-8/R3-1 | `m1-306-mac-shell.spec.ts`、`win-invariance.spec.ts`（机读腿） | 真机（macOS）＋机读 |
| 格 3 | macOS | 按 `⌘,` 打开设置；「文件」菜单里没有「设置」这一项（1.12.0 未验，本版接着验） | U19/U2 | R3-8/R3-1 | `m1-306-mac-shell.spec.ts`（机读腿） | 真机（macOS）＋机读 |

**历史 120 项**：覆盖 0.5.0–1.12.1 的 108 份 `.md`（checklist 42 / acceptance 32 / backfill 14 / readings 8 / 验收 4 / 其他）+ 11 个 `fixtures*` 目录 + 1 个 `使用说明.txt`，映射到 R5-1 的「历史口径参考」与 R3-9 的「真机格底稿」；不要求迁入新仓，不要求逐份复跑。1.12.0 两格 mac 未验由 1.12.2 格 2–3 接着验；1.12.1 已出包、真机未定版（`m1-308` §3）。

## 7. R 票池映射（R0–R6）

> R 票号与主题以 `docs/tickets/README.md` 与 `docs/tickets/R*.md` 为准；下表是基线资产视角的汇总，不替代票面。**R0-7 阻塞**：GitHub 新仓/权限待锋哥操作或补 admin token（见 `docs/status/m0-github.md`）。

| 里程碑 | R 票 | 主题 | 承接的基线资产 | 验收方式 |
|---|---|---|---|---|
| R0 | R0-1 | 基线冻结与验收资产迁移（本票） | 142 功能 + 43 语法 + 122 e2e + 361 单测（461 = 339 单测 + 122 e2e，Lead 拍板）+ 121 manual + parity 19 文档 + keymap 1 + 夹具 11 + guides 6（`docs/guides/` 正式位＋`docs/baseline/source/guides/` 快照） | 机读（文件齐全、sha256 可核、来源 commit 可核） |
| R0 | R0-2..R0-5 | ADR 继承/crate 边界/IPC；工具链/crates；Tauri 壳/CI；前端基线迁入 | 27 ADR 继承、12 crate 边界、工具链实测、前端保留包 | 机读（文件/命令 EXIT） |
| R0 | R0-6..R0-9 | M0 出口自检、GitHub 新仓、M1 六探针立项、M0 出口验收 | 本矩阵 + docs/tickets/README.md + docs/status/* | 机读＋Lead 核对；GitHub 项阻塞 |
| R1 | R1-1..R1-10 | 工程骨架、最小打开/保存/渲染冒烟、6 探针、前端引入、试出包 | U1/U2/U3/U19 骨架；菜单/PDF/mac open-file/IME/出包/升级探针 | 机读＋真机探针 |
| R2 | R2-1..R2-6 | md-core/export 迁移、oracle 差分、alpha.1 | U6/U9/U16/U18 的 Rust 侧；43 语法；`all-syntax` 等夹具；单测 16（markdown-core）+ 9（export） | 机读（cargo test/差分/基准） |
| R3 | R3-1..R3-10 | U1–U19 编辑器/UI/Widgets 对齐、122 e2e 等价、视觉差异、beta.1 | 142 功能 + 43 语法 + 122 e2e + 单测 100（editor-core）+ 123（renderer）等；真机 3 格底稿 | 机读（e2e 浏览器腿/单测）＋真机 |
| R4 | R4-1..R4-5 | host/平台/打包、数据迁移、test-docs 门 | U3/U4/U10/U17/U18/U19；host 20 单测 + main 37 单测 + artifact 2；包身份四数 | 机读＋真机（安装/升级/卸载/文件关联/打印） |
| R5 | R5-1..R5-3 | RC 真机验收与回填、2.0.0 发布、复盘 | 121 manual 回填结构（本仓迁 1.12.2 一份）；真机清单 ≤10 格 | 真机（对/不对/留空） |
| R6 | R6-1..R6-3 | P0 性能门与包体/内存目标、长尾 parity、文档收口 | Perf 5 条（M1–M5）+ 30 条未实现（长尾候选池）+ 4 条 out 清单 | 真机（P0 门）＋机读（结构/基准） |

## 8. 验收方式口径（机读 vs 真机）

| 档 | 在哪里跑 | 判据 | 本矩阵标记 |
|---|---|---|---|
| **真机** | 锋哥 Win11 x64 / macOS arm64 | `tests/manual/<ver>-acceptance.md` 逐格「对/不对/留空」；留空＝未验 | 验收方式含「真机」 |
| **浏览器** | Playwright Chromium（CI/容器） | e2e 0 failed / 0 skipped；收集数闸门；浏览器绿 ≠ 真机绿 | 机读 |
| **Node/Rust** | vitest / `cargo test` / 差分 / 静态门 | 单测、oracle 差分 0 diff、包边界、格式/lint；0 收集即红 | 机读 |
| **性能** | 真机为主；浏览器/Node 并列报 | P0 门：1MB/2 万行 p95 <16ms、打开 <1s、p99 <32ms、查找 <100ms、常态内存 <500MB；CI 只跑结构/不退化对照，绝对毫秒不入门槛 | 机读（基准探针）＋真机判定 |

- 机读证据必须带**命令/退出码/读数**与**来源**（票面、日志、sha256）；真机只认回填；`tests/manual/1.12.2-acceptance.md` 的 3 格是 R5-1 的底稿，不把机读项推给锋哥。
- 本矩阵不编造 Rust/Tauri 能力与性能数字；未实测项一律标「待验证/待复核」。

## 9. 待复核 / 差异 / 阻塞（如实登记）

### 9.1 计数口径对账（已拍板 + 待复核）

| # | 差异 | 事实 | 处置 |
|---|---|---|---|
| 1 | 单测 **461** vs **361** | **Lead 2026-12-21 拍板**：461 = **339 单测 + 122 e2e**（e2e spec 计入 `.test/.spec`）；vitest 收集面 361（339 `.test.ts/tsx` + 22 `.test.mjs`）。461 = 339 + 122 逐位吻合 | **已定口径**；§5 用 361（可核），标题保留 461 以便对账 |
| 2 | 旧仓 1.12.2 门禁 **359 passed (359)** vs 旧仓快照静态 **361** | `m1-308` §Notes（2026-12-09）记 Test Files 359 passed (359)、Tests 4863 passed \| 1 skipped (4864)；旧仓快照静态 361 含 `tests/artifact` 2 个文件 | **待复核**（Lead 拍板候选：`tests/artifact` 2 文件）；本 Pod 未装 node_modules，无法跑 `vitest list` |
| 3 | e2e **514 tests** vs 旧仓快照静态 grep 497 条 | README 登记 514/122（#W771）；按 `test(`/`it(` 字面 grep 得 497（循环生成与参数化不计）；本 Pod 未跑 `--list` | **Lead 2026-12-21 确认：以登记 514/122 为准**；R3-9 当场 `pnpm e2e --list` 机读 |
| 4 | `docs` md **575** vs **574** | facts 记 575；旧仓快照 `HEHY/src/docs` 实测 574 | 差 1 待复核（口径/时点差），不影响基线资产 |
| 5 | parity 文档 **13+** vs **19** | facts 记 `parity 13+`；实际 `HEHY/src/docs/parity/` = 19 个 `.md`，本仓已全量复制 | 以实际 19 为准 |

### 9.2 功能现状推算

- 2026-11-28 逐条复核：**93 / 10 / 35 / 4**（附录 A，逐条可核）。
- `feature-inventory.md` 的 7 项增量（H5、J7、L3、E4、F4、J8、L10）→ **100 / 8 / 30 / 4**（算术平账）。
- **本仓补列**：B19 上下标（1.9.0 M1-287；`typora-parity.md` v0.8.3 记「1.9.0 用户面已落」，`syntax-coverage.md` v0.4 TY-10/TY-11 已支持）在 11-28 复核时为「未实现」，1.12.2 应为「已实现」；计入 B19 后为 **101 / 7 / 30 / 4**。
- **Lead 2026-12-21 拍板：两套并列，均标「推算/待复核」**；M1 起逐条复核后由 Lead 定稿。**不要把 100/8/30/4 或 101/7/30/4 当官方结论引用**。

### 9.2b 性能（Lead 2026-12-21 拍板）

- 以 0.8.1 基线 **v2 三跑**为当前正式凭据：typing p50 中位 **35.7**（33.9–35.8）/ p95 中位 **50.9**（45.1–54.3）、cursor 8.0/16.1、scroll 13.4/16.9、SCALE navMs 297 / loadMs 220、heap 18.0–18.9 MB / rss **521–527 MB**。
- `facts.md`/设计稿引的 p95 45–48、scroll 14.2/18、navMs 315/loadMs 225、rss 533 是**历史两跑读数**，只作历史链，不再作当前正式凭据。
- 2.0 目标（RSS <250 MB、包体 ≤50 MB、P0 门 p95<16ms 等）不变，是目标不是现状。

### 9.3 1.12.2 包身份与回填

| 项 | 事实 | 状态 |
|---|---|---|
| 1.12.2 包身份（setup / mac zip / test-docs 的字节数、SHA-256、打包 HEAD、出包时间） | `tests/manual/1.12.2-acceptance.md` 附录 A 全部写「出包时回填」；`docs/guides/release-notes.md` 在 ff6d0453 只写到 **1.12.0**，无 1.12.1/1.12.2 节 | **未记录 / 待回填**；1.12.2 可核包身份四数不在旧仓快照内（`release/` 不进库） |
| 最近可核包身份（1.12.0，2026-12-09） | Win setup `Feiye-1.12.0-setup-x64.exe` **120,548,170 B** / SHA-256 `1f7a7a8d36ef2b34e4d1395396db2bb4c1cd70e65589fbb42ff8edcdd4a800d5`；mac zip `Feiye-1.12.0-mac-arm64-app.zip` **126,902,593 B** / SHA-256 `d1f9423821d5287f00c84c4ef5a9c8e5a8ac161456b36ebdd0d826ab38bbe64f`；test-docs **7,635 B** / SHA-256 `f2652ce1df6eb4bd691443bdfb77ebfaa1b883557f128820ea3294816bd853c0` | 已核（`docs/guides/release-notes.md` 1.12.0 节）；**不是 1.12.2 的读数** |
| 1.12.2 真机验收 | 3 格（Win 1 + mac 2）结果均空 | **待回填**；1.12.1 已出包、真机未定版；1.12.2 按 3 格收口（`m1-308` §3） |

> 基线文档 `docs/baseline/1.12.2-baseline.md` 以「1.12.2 为版本基线、1.12.0 为最近可核包身份」分别登记，不把 1.12.0 的字节/SHA 写成 1.12.2 的。

### 9.4 快照与来源 commit

- `HEHY/src` 为 tarball 解包快照，**无 `.git`**；tarball 顶层目录名 `Felix-F-G-HEHY-ff6d0453e04800c3ba73828532af242c2541c66e/`，与 `HEHY/analysis/facts.md` 记的 `master` @ `ff6d0453`（2026-12-09T19:38:49Z）一致；`package.json` version = **1.12.2**。复制件已逐文件 `cmp` 与源一致，sha256 清单见 `docs/baseline/README.md`。
- `docs/parity/**` 20 个文件（19 parity ＋ `typora-keymap-parity.md`）与源逐字节一致；`tests/manual/1.12.2-acceptance.md`、`tests/fixtures/**`（11 件）、`docs/baseline/source/guides/**`（6 件）与 `docs/guides/**`（6 件，Lead 2026-12-21 授权 R0-1 例外）同。

### 9.5 e2e / 单测映射的初判性质

- §4 的 e2e→U 归属、A/B 腿分类、§2/§3 的 U 归属为 QA 按文件名/域初判，**不是逐条读码定论**；R3-9 逐条复核并在 `tests/e2e/` 重建等价覆盖时更新。
- §5 单测按目录归组，非逐文件映射；Rust 侧等价单测以 R2/R4 各票为准。
- 本 Pod 未跑 e2e / vitest / cargo；所有「已核」指文件、计数、来源与逐条状态表可核，不是运行绿。

### 9.6 其他阻塞

- **旧仓 `baseline-1.12.2` tag**：待 GitHub 权限（M0 出口项；当前 token 无 tag/Release 所需权限，见 `docs/status/m0-github.md`）。
- **旧仓只读**：未改 `HEHY` 任何文件；未复制 Electron 构建产物/大目录（`release/`、`node_modules`、`out/`、`dist/` 均未复制）。
- **manual 历史 120 项**：留在旧仓只读；本仓只迁 1.12.2 一份（同版唯一），不把历史清单当现行清单。
- **e2e 全量 / 单测全量**：本 Pod 无 node_modules、无 GUI，未跑；R3-9 / R1-10 补跑并回填读数。
- **guides / keymap 落位（Lead 2026-12-21 拍板）**：6 件 `docs/guides/` 复制到 `docs/guides/`（R0-1 例外；后续 Designer/Docs-PM、Release 接管维护）；`docs/typora-keymap-parity.md` 放 `docs/parity/typora-keymap-parity.md`；`docs/baseline/source/guides/` 6 件保留只读快照。
- **AGENTS.md QA 写区**：Lead 2026-12-21 已让 Architect 补进 `docs/baseline/**`、`tests/fixtures/**`；已落（QA 行现含 `tests/fixtures/**`、`docs/baseline/**`）。

## 10. 来源与证据索引

- 功能矩阵：`docs/parity/typora-parity.md`（v0.6/v0.8.5，142 行）；现状：`docs/parity/parity-current-2026-11-28.md`（附录 A，93/10/35/4）。
- 语法矩阵：`docs/parity/syntax-coverage.md`（v0.4，43 行）。
- 测试策略/门槛：`docs/parity/test-strategy.md`；性能基线：`docs/parity/0.8.1-perf-baseline.md`。
- e2e 登记：`docs/parity/../tests/e2e/README.md`（旧仓；本仓 R3-9 迁入 e2e 后以新仓 README 为准）。
- 真机：`tests/manual/1.12.2-acceptance.md`（本仓已迁）。
- 用户文档：`docs/guides/{user-manual,shortcuts,release-notes,faq,macos-first-run,portable-guide}.md`（原样，Lead 2026-12-21 授权 R0-1 例外；后续 Designer/Docs-PM、Release 接管）＋ `docs/baseline/source/guides/`（只读快照）。
- 键位基线：`docs/parity/typora-keymap-parity.md`（原样，Lead 拍板落位）。
- 分析底账：`HEHY/analysis/facts.md`、`feature-inventory.md`；设计稿：`HEHY/rust-refactor/总体设计.md`。
- 票池：`docs/tickets/README.md`、`docs/tickets/R0-1-*.md`。
