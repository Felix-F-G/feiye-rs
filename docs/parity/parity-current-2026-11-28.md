# Typora 对标现状总表（2026-11-28 现树复核）

> **2026-12-06 QA 增量注（不改本文件 2026-11-28 的复核行）**：B19（TY-10 上标／TY-11 下标）已由 1.9.0 的 M1-287 落地、注释语义由 M1-285 补齐、粘贴为纯文本由 M1-288 补入口；下文凡把 B19／TY-10／TY-11 记为「未实现／未支持」的读数与附录计数（93／10／35）均已过期，**现树读数以 [`typora-parity.md`](typora-parity.md) B19／A8／N6a 与 [`syntax-coverage.md`](syntax-coverage.md) v0.4 为准**。

| 项 | 值 |
|---|---|
| 版本 | **v1.0（2026-11-28 按现树全量复核；首版）**——取代 `parity-gaps-2026-11.md`（v1.2，2026-11-16）的现状读数 |
| 负责人 | QA |
| 复核基线 | 全量复核取树 HEAD `ff4df101`（落库时 `d230ff6e`：`ff4df101..d230ff6e` 只有一笔 `docs/retro` 复盘，**产品面零改动**，故读数有效）。**H7 改判基线＝`355cfcf5`**（M1-208 落库，2026-11-28；见 §1 订正块）。工作树另有他人在途件：`docs/adr/0026-*.md`（改）与 Host 的 M1-234 三件（`apps/desktop/src/renderer/src/App.tsx`／`services/menu-host.ts`／`services/menu-host.test.ts`，跨文档带锚点，未入库） |
| 复核时刻 | 2026-11-28（UTC），只读复核：未跑批、未改产品码、未改票面 |
| 目的 | **只用于排后续版本**（1.2 及以后）；不回改已定的 1.2 范围（导航三件） |
| 性质 | 现状表＋排期输入。凡「已实现」给代码符号／`file:line`／票号／夹具名；凡「未实现」给全库反查命令与零命中结论 |

## 0. 结论摘要

**功能层 142 条**：`已实现` **93**、`部分` **10**、`未实现` **35**、`out` **4**（计数逐条见附录 A；93/10 为 2026-11-28 H7 出账后的值，原 92/11）。

**真缺口 43 条**（＝10 部分＋33 未实现；`out` 4 条与「不排期」2 条不计；44→43 因 H7 出账），分档：

| 档 | 条数 | 含义 |
|---|---|---|
| **A 拦路** | **1** | 用户每篇都会碰、或点了明确没反应——不补就不该叫「对齐 Typora 可用」（原 2 条，H7 已由实现出账，见 §1） |
| **B 有用不急** | **20**（矩阵 id 19 ＋旧表独有 B3a） | 能用，但比 Typora 少一块顺手；补了体验明显上一层 |
| **C 可搁** | **23** | 细节、长尾、或需要 ADR／重依赖；本阶段不做也不影响「可用」 |

> 计数口径：**43** 是矩阵 id 口径（因 H7 出账，44→43）；旧表独有的 **B3a**（widget tile 动作链）不是矩阵 id，仍进 B 档排期。三档表**实际行数 45**：A 表 1＋B 表 20（19 id＋B3a）＋C 表 24（23 id＋`B19` 上下标分列多 1 行）。

**与旧表（55 条）的差异**：整条读数过期（旧表说未实现、现树已实现）**13 条**；半过期（做了一半，旧表当整条缺口）**3 条**；旧结论仍成立 **39 条**（逐行见 §5；12→13、40→39 因 H7 由「部分」改判「已实现」）。

**语法层 43 条**：`已支持` 36、`未支持` 5（TY-4/5/10/11/12）、`已知偏差` 1（CB-3 软换行）、`out` 1（TY-14）；与 `syntax-coverage.md` v0.3（2026-11-24 全量重判）一致，本轮未见回退（逐条见附录 B）。

一句话：**真正「缺了就不像 Typora」的只剩 1 条（Ctrl+P 快速打开）；预览内 `#anchor` 跳转已于 2026-11-28 `355cfcf5` 落库出账（见 §1 订正块），其余 42 条是顺手度与长尾。**

## 1. A 档：拦路（1 条；H7 已于 2026-11-28 `355cfcf5` 出账，见本节末订正块）

| parity id | 现状一句话 | 缺的是哪一半 | 写区 | 规模 | Typora 有没有 |
|---|---|---|---|---|---|
| **H5** Ctrl+P 快速打开（文件名模糊匹配） | 未实现。全库 `quickOpen\|快速打开\|命令面板\|commandPalette\|palette` 产品码零命中（唯一 `palette` 命中是 `tests/e2e/m1-0-visual-capture.spec.ts` 的静态色板页，无关）；应用菜单（`apps/desktop/src/shared/app-menu.ts:235-250` 视图组）无对应命令 | 整个功能：命令面板 UI＋文件名索引（文件树已有遍历）＋跳转 | Host（UI）＋Core（跳转） | M | 有（Typora `Ctrl+P`，高频） |

> 说明：`M1-202` 仍 `pending`（UI 批次收尾票，不是功能缺口）。`M1-208`（H7 的票）票面 `Status` 仍 `in-progress`，但实现已落库（`355cfcf5`），本表按**实现入库**判 `已实现`（票面由 owner 翻牌，与本表口径无关）。
>
> **订正（2026-11-28 `355cfcf5`，H7 出账）**：H7 文内链接跳转由 `部分` 改判 **`已实现`**，A 档 2 条 → **1 条**。四面：
>
> ① **判定层出 in-page 档**——`apps/desktop/src/renderer/src/services/menu-host.ts` 的 `OpenLinkPlan` 新增 `{ kind:'in-page'; anchor:string }`（`:116`），`planOpenLink` 对 `#` 开头直接回 in-page（`:125`，只剥 `#`、不在这里解析 slug），`runOpenLink` 走新增的 `openAnchor` 回调（`:55`／`:154-160`）。旧「暂不支持跳转文内锚点」在 HEAD 产品码**零命中**、已同步改写测试，不留双轨。
> ② **两条真文案（没有「暂不支持」了）**——渲染侧未命中：`没有找到这一节：「…」`（`App.tsx:3141`；锚点为空时回退整条链接原文）；适配层缺席面：`暂时跳不到这一节：「…」`（`menu-host.ts:157`，只在 `openAnchor` 没接上时出现，装配错线不许静默）。
> ③ **slug 唯一真相源＝`markdown-core` 的 `headingIds()`**——`editor/anchor-link.ts:16` 直接 `import { headingIds, parseDocument }`，`:39` `for (const [from, id] of headingIds(ast))`；命中路径先用大纲（`anchorTargetFrom`：`outline.tabId` 与当前标签一致才用），兜底按当前文本现算一次 `headingIds()`（不另写第二套 slugger）。中文标题、重名标题 `-1/-2`、空标题 `section` 全由引擎定；百分号编码锚点（`#%E4%B8%AD%E6%96%87`）经 `anchorSlugOf` 只解码一次，坏转义原样走「没找到」不抛。
> ④ **只滚不改光标**——`MarkdownEditor.tsx` 的 `revealBlock` 只派 `EditorView.scrollIntoView(pos,{y:'center'})` 一个 effect，不带 selection、不带 `scrollIntoView` 旗标、不 focus（`MarkdownEditor.tsx:841` 起，M1-208 判据②）。两条入口共用同一函数：预览 ctrl+点击走 `App.tsx:3528-3529` 的 `#` 分流，Electron 右键菜单走 `openAnchor` 注入（`App.tsx:784`）。
>
> **未含／未证（如实标注，别把这条读成「全绿」）**：① **跨文档带锚点的完整形态仍缺**——`[x](./a.md#sec)` 打开文件**并跳到那一节**归 **M1-234**（票面 `Status: pending`，工作树有未入库改动），落库前本表不记已实现；② **全量 e2e 批次门未跑**——本判依据是「实现已入库＋定向腿绿」（`editor/anchor-link.test.ts` 12/12、`services/menu-host.test.ts` 28/28、`tests/e2e/m1-208-in-page-anchor.spec.ts` 4 passed／9.4s／`E2E_EXIT=0`；Host 报、Chief 核落点），不是全量跑绿。
>
> **写区订正**：本行原记「Widgets（渲染层链接）＋Core」是**笔误**（旧表 `parity-gaps-2026-11.md` §2 第 6 条同错，一并以此为准）；按 **D-052** 口径改记 **Host 主写、Core 只碰 `headingIds()` 复用面（零改动）**——硬证据：`355cfcf5` 的 7 个文件全部在 `apps/desktop/src/renderer/src/**` 与 `tests/e2e/**`，`packages/**` 零改动。

## 2. B 档：有用不急（20 条）

| parity id | 现状一句话 | 写区 | 规模 | Typora 有没有 |
|---|---|---|---|---|
| **J7** 源码模式 | **部分**：引擎已有 `EditorMode = 'hybrid' \| 'source'`（`packages/editor-core/src/decorations.ts:37/172`、`preview.ts:73`，零装饰单测 `decorations.test.ts:140/397/1413` 已钉），`MarkdownEditor.tsx:104` 也收 `mode?`；缺的是 **UI 入口**——`App.tsx:4320-4334` 不传 `mode`，菜单无「源码模式」命令 | Host（UI 一行接线）＋Core（零改动） | S | 有（视图菜单/`Ctrl+/`） |
| **J4** 字体/字号/行宽/行高 | **部分**：字号已用户路径生效（M1-231，`1838e8d1`；24 档夹取上界 e2e 已钉）；字体族／行宽（版心 em）／行高设置项零命中（`fontFamily\|lineHeight` 设置面为空） | Host（设置）＋themes | M | 有（偏好设置里三项齐） |
| **E6** 编辑态高亮 ↔ 导出 Shiki token 一致性 | **部分**：导出侧 Shiki 内联色与结构样式已在（M0-25/M0-42）；`decorations-equivalence-guard.test.ts` 是「撤销／往返渲染等价」护栏，**不是**「CM6 编辑态 ↔ 导出 token 同值」快照专测（读头部注释确认，2026-11-28） | QA（快照钉）＋Widgets | S | 无此概念（内部质量护栏） |
| **B3a**（旧表增行）widget tile 面动作链 | **未实现**：`packages/widgets/src/registry/instance.ts:28/444` 会 dispatch `WIDGET_ACTION_EVENT`（`md-widget-action`），但 `apps/**` 侧零监听（全库 grep 仅 packages 命中）→ tile 上的动作点了没人接 | Core（消费端接线） | S | 有（mermaid/公式 tile 的 hover 操作） |
| **L3** 字数统计 | 未实现。`wordCount\|charCount\|字数\|词数` 全库零命中；状态栏无读数 | Core（纯函数）＋Host（状态栏） | M | 有（状态栏字数，CJK 口径） |
| **K8** 打印 | **部分**：`packages/export/src/print.ts` 打印 CSS 与 PDF（K2，`printToPDF`）已有；缺菜单「打印」入口与页眉页脚设置（`app-menu.ts` 零 `print`） | Host（菜单/IPC） | S | 有（文件→打印） |
| **J2** 自定义 CSS 主题目录与热重载 | 未实现。方向已定（不兼容 Typora 主题包格式，自研令牌＋普通 CSS），注入隔离与 `@import` 策略未定 | Host＋Architect（先出 ADR 扩条） | L | 有 |
| **L2** 快捷键查看/自定义 | 未实现。快捷键全硬编码（`editor-core/src/shortcuts.ts`、`app-menu.ts` accelerator），无查看面 | Host（UI）＋Core（可配 keymap） | M | 有 |
| **F4** 图片缩放（拖角/百分比/记忆） | 未实现。图片 widget（`widgets/src/render/image.ts`）只渲染，无尺寸手柄、无宽度写回 | Widgets＋Core | M | 有（Typora 图片可拖缩） |
| **E4** 代码块复制按钮 | 未实现。代码块 widget（`code-lang.ts`/`buildBlockSpecs`）无复制按钮，全库 `copy button` 面零命中 | Widgets | S | 有（代码块右上复制） |
| **L4** 拼写检查＋自定义词典 | 未实现。`spellcheck` 全库零命中（含 Electron `session.setSpellCheckerLanguages`） | Host | M | 有 |
| **D3** 图表类型覆盖 | **部分**：Mermaid 通用渲染在（`widgets/src/render/mermaid.ts`，D1/D2 夹具 `tests/e2e/mermaid.spec.ts`）；e2e 只断 flowchart 节点与边（`mermaid.spec.ts:47`），`gantt\|pie\|classDiagram\|stateDiagram` 无夹具、无断言 | QA（夹具）＋Widgets（无需改码） | S | 有（Typora 支持全部 mermaid 图型） |
| **G6** 大表性能基准 | 未实现。`tests/perf/**` 无表格档（现有 `typing-latency`、`m028-frames-mem` 等均非表格） | QA／Runner | S | 无（内部基准） |
| **M3** 内存口径收口 | **部分**：已有读数装置（`tests/perf/m028-frames-mem.mjs`、`m028-mem-startup.mjs`、`baseline-0.8.1.mjs`），门槛口径（常态 <500MB／10 万行 <1GB）未落成机读判据 | Runner／QA | S | 无（内部） |
| **M4** 长时编辑泄漏基准 | 未实现。`leak\|长时\|1 小时` 在 `tests/perf/**` 零命中 | Runner／QA | M | 无（内部） |
| **M5** 冷启动 <2s | **部分**：插桩与单次读数在，缺「每版固定采样＋门槛判红」；冷启动基线票在办 | Host（插桩）＋QA | S | 有（体感指标） |
| **J8** 全屏 | **部分**：窗口缩放三档已有（`role: zoom-in/zoom-out/zoom-reset`），全屏（F11）零命中 | Host | S | 有 |
| **L10** 恢复默认设置 | 未实现。`reset.*settings\|恢复默认` 零命中 | Host | S | 有 |
| **H9** 大纲折叠 | 未实现。`outline` 面（`packages/markdown-core/src/outline.ts`＋侧栏）无 collapse 交互；Typora 大纲可折叠标题（真机形态待确认） | Host（侧栏） | M | 有（形态待真机确认） |
| **M8** 崩溃日志查看面 | **部分**：`crashReporter` 时序（`apps/desktop/src/main/index.ts:98`）与 `rejection-hook.ts`（M1-47）在；无「查看崩溃日志」入口，无上报 | Host | S | 部分（Typora 有崩溃恢复提示） |

## 3. C 档：可搁（23 条）

| parity id | 现状一句话 | 写区 | 规模 | Typora 有没有 |
|---|---|---|---|---|
| A11 智能标点（弯引号/破折号/省略号） | 未实现，`smartypants\|智能标点` 零命中 | Core | S | 有（默认开） |
| B19 上标 `^x^` | 未实现（`superscript` 零命中；`syntax-coverage` TY-10 未支持） | Core | S | 有（需偏好开启） |
| B19 下标 `~x~` | 未实现（`subscript` 零命中；TY-11 未支持） | Core | S | 有（需偏好开启） |
| B20 Emoji 短代码 `:smile:` | 未实现（`shortcode` 零命中；TY-12 未支持） | Core | M | 有 |
| B22 数学独占块外的特殊块 | 未实现：`[toc]` 与数学块之外无特殊块处理，语法本身也未定义（无夹具） | Core | M | 有（如 `[toc]` 之外的 mermaid 等已并入 D 组） |
| E5 代码块行号/自动换行 | 未实现（`lineNumbers\|行号` 于代码块面零命中） | Widgets | M | 有（偏好项） |
| F5 图床 | **挂账**：用户 2026-11-19 确认推迟，不立条 | Host | L | 有（PicGo 类） |
| F9 图片 alt 就地编辑 | 未实现（`alt` 编辑面无命中） | Widgets | S | 有（图片属性对话框） |
| G3 表格列宽拖拽并持久化 | 未实现（矩阵 `typora-parity.md:223` 明写 Typora 用 HTML 注释记录；`:341` 先只读兼容；风险 R3 需真实文档采样） | Core＋采样 | L | 有 |
| I8 多根工作区 | 未实现（`workspace.*roots\|多根` 零命中）；现为「单文件或多标签」模型 | Host | M | 无（Typora 单文件夹） |
| I12 只读/大文件保护 | 未实现（`readOnly\|只读模式\|大文件保护` 于产品面零命中） | Host | M | 部分（Typora 大文件会提示） |
| J10 中英文混排（标点挤压/避头尾） | 未实现（`text-spacing\|避头尾\|标点挤压` 零命中） | themes | M | 有（Typora 默认 CJK 排版） |
| K3 导出 DOCX | 未实现（export 包只有 HTML/print CSS/KaTeX/Shiki）；需 ADR 定重依赖 | Widgets＋Architect | L | 有（走 pandoc） |
| K4 导出 ePub | 未实现 | Widgets＋Architect | L | 有 |
| K5 导出 LaTeX | 未实现 | Widgets | L | 有 |
| K6 导出图片（长图） | 未实现 | Widgets | L | 有 |
| L7 Emoji 自动补全 | 未实现（`emoji` 补全面零命中） | Core＋Host | S | 有 |
| L8 多语言 UI | 未实现（`i18n\|locale` 产品面零命中，文案全中文硬编码） | Host | L | 有 |
| L9 快捷键冲突检测 | 未实现 | Host | S | 无（Typora 无） |
| L11 文档属性/写作目标 | 未实现 | Host | M | 部分 |
| M6 多窗口 | 未实现：产品是「单实例＋多标签」（M9/M1-6），多窗口是另一套模型 | Host | L | 有 |
| N2 `hehymd://` URL scheme | 未实现（`setAsDefaultProtocolClient\|protocol` 产品面零命中） | Host | S | 无（Typora 无） |
| N8 选区浮动格式工具条 | 未实现（P2 观察项，用户 11-14 拍板后置：需先真机用右键格式子菜单后仍觉绕再立票） | Host | S | 无（Typora 无此交互） |
| N4 无障碍（屏幕阅读器/键盘可达） | **部分**：`App.tsx` 42 处 `aria-*`，无专项验收与读屏实测 | Host＋QA | M | 部分 |

> 计数口径：C 档表列 24 行、对应矩阵 id 23 条——`B19` 在矩阵是一条（`^x^`／`~x~` 合并），这里按「上标」「下标」两件工作分列，便于独立排期。同理 `B3a` 是旧表增行、不是矩阵 id（矩阵里没有这一行），故 B 档表 20 行＝矩阵 id 19＋B3a 1。
>
> 未进三档的 2 条：**D8 `flow` 围栏、D9 `sequence` 围栏**——`syntax-coverage` 已裁定不排期（待真机确认 Typora 现状），与 P2 观察项同处理，不进排期表。

## 4. 特别点名 10 条（Chief 指定复核）

| id | 结论 | 现树证据 |
|---|---|---|
| **F1** 粘贴剪贴板图片 | **已实现（旧表读数过期）** | `apps/desktop/src/renderer/src/App.tsx:4330 onPasteImage`；`apps/desktop/src/main/attachments.ts`；`packages/host/src/attachment-policy.ts`；夹具 `tests/e2e/m1-82-paste-image.spec.ts`；票 **M1-82 done** |
| **F2** 拖图到编辑器 | **已实现（过期）** | `apps/desktop/src/renderer/src/services/electron-file-service.ts:127`（M1-83 拖入图片文件）；夹具 `tests/e2e/m1-83-drag-image.spec.ts`；票 **M1-83 done** |
| **F10** 拖入非图片文件插链接 | **已实现（过期）** | `App.tsx:3476 dropFilesFromEditor`（非图片→`dropAttachmentFiles`）；夹具 `tests/e2e/m1-84-drop-attachment.spec.ts`；票 **M1-84 done** |
| **A10** 括号/引号/星号配对＋选中包裹 | **已实现（过期）** | `packages/editor-core/src/autoclose.ts`＋`autoclose.test.ts`＋`input-rules.ts`；票 **M1-85 done**（旧表「`closeBrackets` 全库无」是 11-16 前读数） |
| **J5** 专注模式 | **已实现（过期）** | `packages/editor-core/src/focus-mode.ts`＋`focus-mode.test.ts`；夹具 `tests/e2e/m1-86-focus-mode.spec.ts` |
| **J6** 打字机模式 | **已实现（过期）** | `packages/editor-core/src/typewriter-mode.ts`＋`typewriter-mode.test.ts`；夹具 `tests/e2e/m1-87-typewriter-mode.spec.ts`（M1-95 文首/文末余量） |
| **J7** 源码模式 | **部分（半过期）** | 引擎已有 `EditorMode='hybrid'\|'source'`（`decorations.ts:37/172`、`preview.ts:73`；`decorations.test.ts:140/397/1413` 零装饰；`preview-reconfigure.test.ts` 重配）；缺 UI：`App.tsx:4320-4334` 不传 `mode`、`app-menu.ts:235-250` 无命令 → 只剩 Host 接线 |
| **I5** 最近文件 | **已实现（过期）** | `packages/host/src/recent-files.ts`＋`.test.ts`；`app-menu.ts:147/184/269-270` 最近文件子菜单；`apps/desktop/src/main/index.ts:672-687` 把 `settings.recentFiles` 喂菜单；`App.tsx:1035/1081/1103/2575/2618` 读写；`menu-template.ts:67/125/130/154/171/176` |
| **H7** 文内锚点 | **已实现（2026-11-28 `355cfcf5`，旧「部分」读数过期）** | `services/menu-host.ts:116` `OpenLinkPlan` in-page 档、`:125` `#` 分流、`:154-160` 走 `openAnchor`（`:157` 装配缺件面 `暂时跳不到这一节`）；`editor/anchor-link.ts:16/39` slug 走 `markdown-core` `headingIds()`；`MarkdownEditor.tsx:841` `revealBlock` 只滚不改光标；未命中文案 `App.tsx:3141`；夹具 `tests/e2e/m1-208-in-page-anchor.spec.ts`（4 passed／9.4s／`E2E_EXIT=0`）＋`anchor-link.test.ts` 12/12＋`menu-host.test.ts` 28/28。**未含**：跨文档 `a.md#sec` 打开后跳转＝M1-234（pending/在途）；全量批次门未跑 |
| **Ctrl+P 快速打开** | **仍未实现（独立复核与 Chief 判断一致）** | 产品码（`apps/**`、`packages/**`，排除 node_modules/out/dist）grep `quick.?open\|快速打开\|命令面板\|commandPalette\|palette` 零命中；唯一 `palette` 命中在 `tests/e2e/m1-0-visual-capture.spec.ts:19/390-395`（静态色板页，无关）；视图菜单组（`app-menu.ts:235-250`）只有 zoom-in/out/reset、reload、devtools |

## 5. 与旧表的差异（55 条逐行）

**A. 整条读数过期——旧表说未实现，现树已实现（13 条；H7 为本轮改判新增）**

| 旧表条目 | id | 谁做掉的 |
|---|---|---|
| §1 第 1 条 P0 粘贴剪贴板图片 | F1 | M1-82（`App.tsx:4330`＋`main/attachments.ts`） |
| §2 第 1 条 括号/引号/星号配对 | A10 | M1-85（`editor-core/src/autoclose.ts`） |
| §2 第 3 条 拖拽图片 | F2 | M1-83（`electron-file-service.ts:127`） |
| §2 第 4 条 拖入非图片文件插链接 | F10 | M1-84（`App.tsx:3476`） |
| §2 第 7 条 最近文件列表 | I5 | `host/src/recent-files.ts`＋菜单接线（`main/index.ts:672-687`） |
| §2 第 8 条 拖文件/文件夹到窗口打开 | I9 | `App.tsx:4075-4079`→`handleDrop:3441` |
| §2 第 11 条 专注模式 | J5 | M1-86 |
| §2 第 12 条 打字机模式 | J6 | M1-87（＋M1-95 余量） |
| §2 第 15 条 复制为 Markdown/HTML/纯文本 | K7 | `context-menu.ts:432-433`＋`services/copy-as-html.ts`＋`shared/api.ts:168` |
| §2 第 20 条 大文档 5 万行不卡死 | M2 | M1-88＋M1-99（50k 收敛，ADR-0020） |
| §3 第 17 条 侧边栏宽度记忆 | J9 | `App.tsx:747 sidebarWidth`＋`:3246 clampSidebarWidth` |
| §3 第 30 条 命令行打开文件 | N1 | `main/index.ts:34 extractDocumentPath`＋`:173 pendingInitialPath`＋`:593 second-instance argv` |
| §2 第 6 条 文档内链接跳转（`#anchor`） | H7 | M1-208（`services/menu-host.ts:116/125/154-160` in-page 档＋`editor/anchor-link.ts` slug 走 `headingIds()`＋`MarkdownEditor.tsx:841` `revealBlock` 只滚不改光标），`355cfcf5`；跨文档带锚点半条仍归 M1-234 |

**B. 半过期——做了一半，旧表当整条缺口（3 条）**

| 旧表条目 | id | 已有的一半 | 仍缺的一半 |
|---|---|---|---|
| §2 第 13 条 源码模式 | J7 | 引擎 `mode:'source'` 与零装饰、重配测试全在 | 菜单/UI 入口（`App.tsx` 不传 `mode`） |
| §2 第 10 条 字体族/行宽/行高 | J4 | 字号（M1-231 已用户路径生效） | 字体族、行宽、行高三项设置 |
| §3 第 16 条 窗口缩放/全屏 | J8 | 缩放三档（zoom-in/out/reset） | 全屏（F11） |

**C. 旧结论仍成立（39 条）**：H5、E6、J2、K3、K8、L2、L3、L4、M3、M5、B3a（§2 共 **11** 条）；A11、B19（上标）、B19（下标）、B20、B22、D3、E4、E5、F4、F9、G3、G6、H9、I8、I12、J10、K4、K5、K6、L7、L8、L9、L10、L11、M4、M6、M8、N2（§3 共 **28** 条）。合计 39（H7 已移入 A 段「整条过期」）。

> 口径：旧表 §2 另两条（J4、J7）与 §3 一条（J8）已在 B 段记「半过期」，不重复计入本段；`F5`（图床）与 `N8`（浮动工具条）、`N4`（无障碍）不在旧表 55 条内，故不在此枚举。

> 提醒下一处易错点：旧表 §0 的「语法 10/13/18/1/1」是 v0.1 快照，`syntax-coverage.md` **§0 已订正为 36/0/5/1/1（v0.3）**；引用时以 §2–§5 行为准（v0.3 已全量重判）。

## 6. 附录 A：功能层 142 条四态（逐条）

> 证据列只给「现树可指」的最小集合（符号／文件:行／夹具／票号）。`已实现` 不等于「真机手感已验」，真机面见 `tests/manual/1.1-acceptance.md`。

### A. 混合实时预览与编辑行为（11）

| ID | 状态 | 证据 |
|---|---|---|
| A1 混合预览：当块源码、其余渲染 | 已实现 | `editor-core/src/decorations.ts`＋`preview.ts`；`tests/e2e/m0-acceptance.spec.ts` |
| A2 点击行外区域落光标/切块 | 已实现 | `blank-click.ts`＋`blank-click.test.ts`；`m1-23-hit-region-offset.spec.ts` |
| A3 行内定界符隐藏（活动块显示源码） | 已实现 | `decorations.ts` 定界符 hide 分支；`block-markers.spec.ts` |
| A4 块级标记投影（标题/列表/引用行类与 widget） | 已实现 | `decorations.ts` 块级 assembler；`widgets.spec.ts`、`decorations.block.test.ts` |
| A5 键入时即时转换（`# `、`- `、`>` 等） | 已实现 | `input-rules.ts`＋`input-rules.test.ts` |
| A6 撤销/重做历史 | 已实现 | `MarkdownEditor.tsx:2` `history(), historyKeymap`；`document-sessions.test.ts`；`markdown-editor-redo-keymap.test.tsx` |
| A7 选区跨块时降级为源码显示 | 已实现 | `decorations.ts:165 SelectionRange`、`:353 intersects`；`m1-37-ctrl-multi-select.spec.ts` |
| A8 粘贴 Markdown/HTML 双路分派 | 已实现 | `editor-core/src/paste-html.ts`＋`paste-html.test.ts`；`m1-39-three-tab-paste-stress.spec.ts` |
| A9 IME 组合期不打断渲染 | 已实现 | `preview-composing.ts`＋`preview-composing.test.ts` |
| A10 括号/引号/星号配对＋选中包裹 | 已实现 | `autoclose.ts`＋`autoclose.test.ts`＋`input-rules.ts`（M1-85 done） |
| A11 智能标点（弯引号/破折号/省略号） | 未实现 | `smartypants\|智能标点` 零命中 |

### B. 语法解析与渲染（23）

| ID | 状态 | 证据 |
|---|---|---|
| B1 标题（ATX/Setext） | 已实现 | `markdown-core/src/blocks.ts`；`all-syntax.spec.ts` |
| B2 强调/加粗/斜体 | 已实现 | `decorations.inline.test.ts`；`all-syntax.spec.ts` |
| B3 行内链接与自动链接 | 已实现 | `links.ts`＋`links.test.ts`；`all-syntax.spec.ts` |
| B4 行内图片（data/远程/相对） | 已实现 | `render/image.ts`、`inline.ts`；`images.spec.ts` |
| B5 列表（有序/无序/嵌套/紧凑与松散） | 已实现 | `blocks.ts`；`m1-17-list-loose.spec.ts` |
| B6 引用与嵌套引用 | 已实现 | `blocks.ts`；`all-syntax.spec.ts` |
| B7 围栏与缩进代码块 | 已实现 | `blocks.ts`；`all-syntax.spec.ts`（CB-11 已订正） |
| B8 表格（对齐/转义竖线/单元格行内格式） | 已实现 | `table.ts`＋`table.test.ts`；`m0-35-active-table-visual` |
| B9 分隔线 | 已实现 | `decorations.ts` `.cm-md-hr`；`all-syntax.spec.ts` |
| B10 硬换行（两空格/反斜杠） | 已实现 | `decorations.ts HardBreak`；`block-markers.spec.ts` |
| B11 段落与软换行 | 已实现 | 段内保留行结构（CB-3 有意设计）；`m1-17-list-loose.spec.ts` |
| B12 转义字符/HTML 实体 | 已实现 | `markdown-core/src/escape.ts`、`char-ref.ts`＋测试 |
| B13 任务列表（含 GUI 勾选） | 已实现 | `decorations.task-item.test.ts`、`task.ts`；`task-list.spec.ts`、`m1-136` |
| B14 脚注 | 已实现 | `footnotes.ts`＋`footnotes.test.ts`；`footnotes.spec.ts` |
| B15 引用式链接定义 | 已实现 | `markdown-core` refdef 分支＋单测；`all-syntax.spec.ts` |
| B16 行内/块级 HTML（沙箱渲染） | 已实现 | `html.ts`＋`html.test.ts`（ADR-0010）；`html-blocks.spec.ts` |
| B17 高亮 `==x==` | 已实现 | `highlight.ts`＋`highlight.test.ts`；`m1-9-mark-highlight.spec.ts` |
| B18 front matter（YAML） | 已实现 | `frontmatter.ts`＋`frontmatter.test.ts`；`frontmatter-warning.spec.ts` |
| B19 上下标 `^x^` / `~x~` | 未实现 | `superscript`、`subscript` 全库零命中（TY-10／TY-11） |
| B20 Emoji 短代码 | 未实现 | `shortcode` 全库零命中（TY-12） |
| B21 定义列表 | out | Typora 不支持（TY-14） |
| B22 数学独占块外的特殊块 | 未实现 | 无专用处理与夹具，语法未定义 |
| B23 行内代码 | 已实现 | `decorations.inline.test.ts`；`all-syntax.spec.ts` |

### C. 数学公式（6）

| ID | 状态 | 证据 |
|---|---|---|
| C1 行内/块级 KaTeX | 已实现 | `render/math.ts`；`footnotes-export.test.ts`、`m1-28-math-error-no-html.spec.ts` |
| C2 公式与正文分块（不吞后文） | 已实现 | `editor-core/src/preview-math-split.test.ts` |
| C3 公式进出源码态 | 已实现 | 活动块机制（M0-3）；`m1-30-list-then-math-block.spec.ts` |
| C4 公式编号 | out | 未排期 |
| C5 公式宏定义 | out | 未排期 |
| C6 导出公式字体（KaTeX CSS 内联） | 已实现 | M0-44；`packages/export` 单测 |

### D. Mermaid 与图表（9）

| ID | 状态 | 证据 |
|---|---|---|
| D1 代码块→图表渲染 | 已实现 | `render/mermaid.ts`；`tests/e2e/mermaid.spec.ts` |
| D2 图表错误态 | 已实现 | `mermaid.ts:63 renderMermaidError`（`md-diagram--error`） |
| D3 各图型（flowchart/gantt/pie/class/state） | 部分 | 通用渲染在；e2e 只断 flowchart（`mermaid.spec.ts:47`），其余图型无夹具 |
| D4 图表跟随主题 | 已实现 | `mermaid.ts:34-50 themeId/mermaidCacheKey`＋`render.test.ts` |
| D5 语法错误降级提示 | 已实现 | `mermaid.ts:63`；`m1-28` 同族夹具 |
| D6 导出 Mermaid（预渲染 SVG） | 已实现 | M0-9；`m1-63-mermaid-export-live-dom.spec.ts` |
| D7 PDF 分页不切断图表 | 已实现（真机待验） | `packages/export/src/print.ts`；`M1-4` printToPDF |
| D8 `flow` 围栏 | 未实现（不排期） | `syntax-coverage` TY-4 裁定挂起 |
| D9 `sequence` 围栏 | 未实现（不排期） | `syntax-coverage` TY-5 裁定挂起 |

### E. 代码高亮（6）

| ID | 状态 | 证据 |
|---|---|---|
| E1 代码块语法高亮 | 已实现 | `code-lang.ts`；`m1-97-code-lang-frame-gate.spec.ts` |
| E2 语言选择下拉 | 已实现 | M0-25；`code-lang.test.ts` |
| E3 高亮主题随主题切换 | 已实现 | `m1-125-theme-widgets.spec.ts`；`preview-theme-switch.test.ts` |
| E4 代码块复制按钮 | 未实现 | 全库无 copy-button 落点 |
| E5 行号/自动换行 | 未实现 | `行号\|lineNumbers` 代码块面零命中 |
| E6 编辑态 ↔ 导出 token 一致性 | 部分 | 导出 Shiki 已入库（M0-25/42）；缺一致性快照专测（现有 guard 是撤销往返等价） |

### F. 图片（10）

| ID | 状态 | 证据 |
|---|---|---|
| F1 粘贴剪贴板图片 | 已实现 | `App.tsx:4330 onPasteImage`；`m1-82-paste-image.spec.ts` |
| F2 拖拽图片文件插入 | 已实现 | `electron-file-service.ts:127`；`m1-83-drag-image.spec.ts` |
| F3 已有 src 渲染（相对/data/远程） | 已实现 | `images.spec.ts` |
| F4 图片缩放（拖角/百分比/记忆） | 未实现 | 无手柄、无宽度写回 |
| F5 图床/自动上传 | 未实现（挂账） | 用户 2026-11-19 确认推迟，不立条 |
| F6 加载失败占位 | 已实现 | `m1-92-image-load-fail.spec.ts`、`m1-146` |
| F7 图片右键（打开/复制路径/复制图/在文件夹中显示） | 已实现 | N6c；`context-menu.spec.ts`、`m1-61` |
| F8 图片内联导出（data URI，5MB/10s） | 已实现 | M0-9；`m1-70-image-export.spec.ts` |
| F9 alt 就地编辑 | 未实现 | `alt` 编辑面零命中 |
| F10 拖入非图片文件插链接 | 已实现 | `App.tsx:3476 dropFilesFromEditor`；`m1-84-drop-attachment.spec.ts` |

### G. 表格 GUI 编辑（6）

| ID | 状态 | 证据 |
|---|---|---|
| G1 表格结构操作（加减行列/对齐） | 已实现 | M1-2 表格手术（markdown-core `table.ts`）；右键表格档 `tests/e2e/context-menu.spec.ts` |
| G2 行列手术与单元格光标落位 | 已实现 | `markdown-core/src/table.ts`＋`table.test.ts`；`context-menu.spec.ts`（M1-2） |
| G3 列宽拖拽并持久化 | 未实现 | 矩阵 `:223/:341`；需 Typora 文档采样（R3） |
| G4 单元格内行内格式 | 已实现 | M0-35；`m1-161-table-br-reconcile.spec.ts` |
| G5 表格前后空行协调 | 已实现 | `table-blank-line.ts`；`m1-10-table-blank-line.spec.ts` |
| G6 大表性能基准 | 未实现 | `tests/perf/**` 无表格档 |

### H. 导航（9）

| ID | 状态 | 证据 |
|---|---|---|
| H1 大纲面板 | 已实现 | `markdown-core/src/outline.ts`；`outline.spec.ts` |
| H2 查找/替换 | 已实现 | `find.ts`＋`find.test.ts`；`find.spec.ts` |
| H3 TOC 生成与跳转 | 已实现 | `packages/editor-core/src/toc.test.ts`＋M0-33；`tests/e2e/toc.spec.ts` |
| H4 标题锚点 id（导出同源） | 已实现 | markdown-core `headingIds`（M0-43）；`outline.test.ts` |
| H5 Ctrl+P 快速打开 | 未实现 | 全库零命中（§4） |
| H6 全局搜索 | 已实现 | M1-5；`search.ts`＋`global-search.spec.ts` |
| H7 文内链接与相对文件跳转 | 已实现（2026-11-28 `355cfcf5`，文内半条；跨文档带锚点归 M1-234 未入库） | `services/menu-host.ts:116/125/154-160`（in-page 档＋`暂时跳不到这一节`）；`editor/anchor-link.ts:16/39`（slug 走 `markdown-core` `headingIds()`，含 `anchor-link.test.ts`）；`MarkdownEditor.tsx:841` `revealBlock` 只滚不改光标；未命中文案 `App.tsx:3141`；夹具 `tests/e2e/m1-208-in-page-anchor.spec.ts`＋`anchor-link.test.ts` 12/12、`menu-host.test.ts` 28/28 |
| H8 当前块/选区查找范围 | 已实现 | `find.test.ts`；`find.spec.ts` |
| H9 大纲折叠 | 未实现 | 侧栏无 collapse 交互 |

### I. 文件、会话与窗口（12）

| ID | 状态 | 证据 |
|---|---|---|
| I1 打开/另存为/路径记忆 | 已实现 | `save-as.spec.ts`、`save-failure` 夹具 |
| I2 自动保存 | 已实现 | host 自动保存模型＋`settings`；单测`autosave` |
| I3 崩溃恢复 | 已实现（真机待验） | M0-8 崩溃恢复日志（`host/src/index.ts:91-96 pendingRecoveries`、`node.ts:102`） |
| I4 关闭未保存确认 | 已实现 | `m1-152-close-confirm.spec.ts` |
| I5 最近文件 | 已实现 | `recent-files.ts`；`main/index.ts:672-687`；`app-menu.ts` 子菜单 |
| I6 多标签 | 已实现 | M0-7；`tabs.spec.ts` |
| I7 文件树 CRUD＋手动刷新 | 已实现 | `tests/e2e/i7-file-tree-crud.spec.ts`；手动刷新 `App.tsx:2015/4123`（`files-refresh` 主入口＋右键次入口，M1-195；1.1 真机格 3 回填「对」） |
| I8 多根工作区 | 未实现 | `多根\|roots` 零命中（单文件夹模型） |
| I9 拖文件/文件夹到窗口 | 已实现 | `App.tsx:4075-4079`→`handleDrop:3441` |
| I10 外部变更检测 | 已实现 | M1-7：`packages/host/src/watch.ts`＋`watch.test.ts`；保存侧 mtime 比对拦冲突（`contracts.ts:31-48`） |
| I11 编码/CRLF 保存不漂移 | 已实现 | W0-5 `text-file.ts` 原子写 |
| I12 只读/大文件保护 | 未实现 | `只读\|readOnly` 产品面零命中 |

### J. 外观、主题与模式（10）

| ID | 状态 | 证据 |
|---|---|---|
| J1 浅/深主题＋跟随系统 | 已实现 | `packages/editor-core/src/theme.ts`＋`theme.test.ts`；`tests/e2e/m1-125-theme-widgets.spec.ts`、`m1-125-theme-tab-restore.spec.ts`、`theme-audit.ts` |
| J2 自定义 CSS 与热重载 | 未实现 | grill 4 方向已定，注入隔离待 ADR |
| J3 代码高亮主题 | 已实现 | `themes/src/to-shiki.ts`（`md-studio-light`） |
| J4 字体/字号/行宽/行高 | 部分 | 字号 M1-231（`1838e8d1`）；字体族/行宽/行高未做 |
| J5 专注模式 | 已实现 | `focus-mode.ts`；`m1-86-focus-mode.spec.ts` |
| J6 打字机模式 | 已实现 | `typewriter-mode.ts`；`m1-87-typewriter-mode.spec.ts` |
| J7 源码模式 | 部分 | `decorations.ts:37` `EditorMode`；缺 UI（`App.tsx` 不传 `mode`） |
| J8 窗口缩放/全屏 | 部分 | zoom 三档有（`role: zoom-*`）；全屏零命中 |
| J9 侧边栏宽度记忆 | 已实现 | `App.tsx:747`、`:3246 clampSidebarWidth` |
| J10 中英混排（标点挤压/避头尾） | 未实现 | `text-spacing\|避头尾` 零命中 |

### K. 导出与打印（8）

| ID | 状态 | 证据 |
|---|---|---|
| K1 导出 HTML（自包含 CSS/标题 id） | 已实现 | M0-28 `packages/export/src/index.ts exportHtml` |
| K2 导出 PDF（分页/页眉页脚/代码表格不切） | 已实现（真机待验） | M1-4 `printToPDF`；`export/src/print.ts` |
| K3 导出 DOCX | 未实现 | export 包无 DOCX 腿；需 ADR 定重依赖 |
| K4 导出 ePub | 未实现 | 同上 |
| K5 导出 LaTeX | 未实现 | 同上 |
| K6 导出图片（长图） | 未实现 | 无拼接腿 |
| K7 复制为 Markdown/HTML/纯文本 | 已实现 | `context-menu.ts:432-433`、`services/copy-as-html.ts`、`shared/api.ts:168` |
| K8 打印（页边距/页码/背景色） | 部分 | 打印 CSS/PDF 有（`print.ts`）；菜单无打印入口 |

### L. 设置与辅助（10）

| ID | 状态 | 证据 |
|---|---|---|
| L1 设置面板＋持久化 | 已实现 | `settings.spec.ts`；`packages/host/src/settings.ts` |
| L2 快捷键查看/自定义 | 未实现 | 快捷键硬编码（`shortcuts.ts`、`app-menu.ts`） |
| L3 字数统计 | 未实现 | `wordCount\|charCount\|字数` 零命中 |
| L4 拼写检查＋词典 | 未实现 | `spellcheck` 零命中 |
| L5 行内/块级 HTML 安全渲染 | 已实现 | M0-27 沙箱；`html.test.ts` |
| L7 Emoji 自动补全 | 未实现 | 零命中 |
| L8 多语言 UI | 未实现 | `i18n\|locale` 零命中 |
| L9 快捷键冲突检测 | 未实现 | 零命中 |
| L10 恢复默认设置 | 未实现 | 零命中 |
| L11 文档属性/写作目标 | 未实现 | 零命中 |

> L6 已并入 B18（front matter），不重复计条。

### M. 性能、稳定性与平台（10）

| ID | 状态 | 证据 |
|---|---|---|
| M1 输入延迟 p95 <16ms / 打开门槛 | 已实现 | `tests/perf/`＋`packages/editor-core/src/decorations-typing-cost.test.ts` |
| M2 大文档（1MB/5 万行）不卡死 | 已实现 | M1-88＋M1-99（50k 收敛，ADR-0020） |
| M3 内存占用门槛 | 部分 | 装置在（`tests/perf/m028-frames-mem.mjs` 等），口径未落判据 |
| M4 长时编辑无泄漏 | 未实现 | `tests/perf/**` 无长时档 |
| M5 冷启动 <2s | 部分 | 插桩与单次读数在，缺每版采样门槛 |
| M6 多窗口 | 未实现 | 单实例＋多标签模型（M9） |
| M7 自动更新 | out | grill 决策 8 明确 out |
| M8 崩溃日志与上报 | 部分 | `main/index.ts:98` crashReporter、`rejection-hook.ts`（M1-47）；无查看面 |
| M9 单实例＋转发打开 | 已实现 | `main/index.ts` `requestSingleInstanceLock`＋`second-instance`；M1-204 |
| M10 Windows NSIS 安装包 | 已实现 | 1.1.0 `release/HEHYMD-*-setup.exe`；安装器链 M1-140/M1-204 |

### N. 系统集成（12）

| ID | 状态 | 证据 |
|---|---|---|
| N1 命令行打开文件 | 已实现 | `main/index.ts:34 extractDocumentPath`、`:173`、`:593` |
| N2 URL scheme | 未实现 | `protocol` 产品面零命中 |
| N3 系统深色模式实时跟随 | 已实现 | M0-8 `theme:'system'`＋M1-6（`main/index.ts:178-183/431-439`）；`m1-125-theme-widgets.spec.ts` |
| N4 无障碍 | 部分 | `App.tsx` 42 处 `aria-*`，无专项验收 |
| N5 IME 候选窗定位 | 已实现（真机待验） | e2e/单测腿在（`preview-composing`）；真机腿归清单 |
| N6 系统菜单/右键菜单 | 已实现 | `context-menu.ts`；`context-menu.spec.ts` |
| N6a 右键·编辑区通用档 | 已实现 | `context-menu.ts:432-433`；M1-1 |
| N6b 右键·表格单元格档 | 已实现 | M1-2；`context-menu.spec.ts` |
| N6c 右键·图片档 | 已实现 | M1-1；`context-menu.spec.ts` |
| N6d 右键·链接档 | 已实现 | M1-1；`context-menu.spec.ts` |
| N7 `.md` 文件关联 | 已实现 | M1-204（真机通过，2026-11-26） |
| N8 选区浮动格式工具条 | 未实现 | 用户 11-14 拍板后置（P2 观察项） |

**附录 A 计数**：已实现 93、部分 10（D3/D7 修正后并扣除 H7 出账：D3、E6、J4、J7、J8、K8、M3、M5、M8、N4）、未实现 35、out 4，合计 142。

## 7. 附录 B：语法层 43 条

判定以 `syntax-coverage.md` **v0.3（2026-11-24 全量重判，M1-182）** 为基线；本轮只读复核，11-24 之后产品面唯一语法相关改动是字号（M1-231），不入语法层，故状态无漂移。

| 组 | 条数 | 状态 |
|---|---|---|
| CB-1…CB-14 CommonMark 块级 | 14 | 已支持 13；CB-3 软换行＝已知偏差（有意设计，Typora 口径待真机） |
| CI-1…CI-10 CommonMark 行内 | 10 | 已支持 10 |
| GF-1…GF-4 GFM（表格/任务列表/删除线/扩展自动链接） | 4 | 已支持 4 |
| TY-1…TY-15 Typora 扩展 | 15 | 已支持 9（TY-1/2/3/6/7/8/9/13/15）；未支持 5（TY-4 `flow`、TY-5 `sequence`、TY-10 上标、TY-11 下标、TY-12 Emoji 短代码）；out 1（TY-14 定义列表） |

- 合计：**已支持 36／部分 0／未支持 5／已知偏差 1／out 1 ＝ 43**。
- 未支持 5 条的反查（本轮复跑，结论不变）：`flow` 围栏与 `sequence` 围栏＝裁定挂起不排期；`superscript`／`subscript`／`shortcode` 全库零命中（对应 B19×2／B20，已进 C 档）。
- 夹具面：`tests/fixtures/markdown/all-syntax.md`＋`tests/e2e/all-syntax.spec.ts`（全量语法渲染回归）；`tests/e2e/table-styles` 族与 `m1-17-list-loose.spec.ts` 供 CB-8 类间距护栏。
- **提醒**：`syntax-coverage.md` §0 以外，`parity-gaps-2026-11.md` §0 的「10/13/18/1/1」是 v0.1 快照，勿再引用。

## 8. 方法与限制

**复核方法（本轮，全部只读）**

1. 逐条读 `docs/parity/typora-parity.md` v0.6 的 142 行（A–N）与 `syntax-coverage.md` v0.3 的 43 行，建立 id 全集。
2. 每条按「读文档落点或反查」二选一取证：
   - 已实现：读产品码符号并落到 `file:line`；再找夹具（`tests/e2e/*.spec.ts`）或单测（`packages/*/src/*.test.ts`）；有票号则引票号与 Status。
   - 部分：分别给「已有的一半」与「缺的一半」的落点，缺的一半必须能指出具体未支持的入口/符号。
   - 未实现：给反查命令与零命中结论。
3. 旧表 55 条逐行对照，标「过期／半过期／仍成立」（§5）。
4. 特别点名 10 条单独取证（§4），其中 Ctrl+P 做了独立反查：
   ```
   rg -n --glob '!node_modules' --glob '!out' --glob '!dist' \
     'quick.?open|快速打开|命令面板|commandPalette|palette' apps packages
   ```
   唯一命中在 `tests/e2e/m1-0-visual-capture.spec.ts`（静态色板页），产品码零命中。

**限制（引用本表时必须知道）**

- 本表是**代码面现状**，不是「真机手感已验」。`已实现` 只表示「有落点＋有测试面」；真机面以 `tests/manual/*-acceptance.md` 的回填为准。
- 未跑批：本轮未跑 `pnpm check`／全量 e2e。`已实现` 的测试面引用是**读库所得**（夹具/单测文件存在），不是本轮跑绿读数。需要「跑绿」结论时按出包门禁另跑。
- 「部分」的粒度到「哪一半缺」，不到「缺的那一半要做几天」；规模列 S/M/L 是按本仓既往同类票体感估的（S≈半天内、M≈1–2 天、L≈需 ADR 或跨包）。
- 本表不回改 1.2 已定范围（导航三件）；A/B/C 是排期输入，定档由 Chief 拍。
- 树基线 `ff4df101`（落库时 HEAD `d230ff6e`，产品面零改动；见页首基线行）；H7 改判基线 `355cfcf5`；若引用时产品面已有新改动（`apps/**`、`packages/**`、`themes/**`），相关行需重核。已知在途：**M1-234 跨文档带锚点**（Host 工作树三件未入库）会让 H7 的「跨文档」半条改判；M1-208 的实现本身已入库、不会再过期。
- **计数变更（2026-11-28 `355cfcf5`，因 H7 出账）**：A 档 **2→1**（仅剩 Ctrl+P＝M1-233，1.2 件 2，未开工）；功能层 92/11 → **93/10**；真缺口 44 → **43**；B 20、C 23 不变；语法 43＝36/0/5/1/1 不变。
