# Typora 功能对标矩阵 v0.6

| 项 | 值 |
|---|---|
| 版本 | v0.6（决策 18：按「支持 Markdown 所有语法并对齐 Typora」重排 tier；脚注/TOC/front matter/行内 HTML 进 P0） |
| 负责人 | QA |
| 更新日期 | 2026-11-15（判据载体随预览包退役改指真机包，见 §0；判定标准不变） |
| 目标平台 | **Windows 11 x64 only**（不做 macOS/Linux，2026-11-12 Chief 拍板） |
| 对标基线 | **Typora Windows 版**（Windows 11 真机安装的最新稳定版；具体版本号由用户首次验收时截图确认）。**禁止参照 macOS 截图/行为**，键位、菜单、文件对话框、字体渲染一律以 Windows 版为准 |
| 适用范围 | md-studio（Electron + CM6），**唯一目标平台 Windows 11 x64** |
| 状态约定 | v0 阶段产品代码为 0，全部条目均为「未实现」。Wave 1 起本文件逐条补状态列，状态只允许 `未实现 / 进行中 / 达成 / 偏差 / 不做` |

## 0. 结论摘要（先看这里）

- **语法渲染基线（2026-11-12 新增）**：本文件是**功能层**矩阵（142 条，2026-11-14 由 137 +5：N6a-N6d/N8，见 §19 v0.7.1）；语法/渲染层的逐条实测口径另立 `docs/parity/syntax-coverage.md`（43 条 = CB 14 / CI 10 / GF 4 / TY 15，状态 `已支持 10 / 部分 13 / 未支持 18 / 已知偏差 1 / out 1`）。**两文件同口径**：语法条目以 parity 条目 id 归属，票与 spec 引用语法条目 id 时同时引用本文件对应条目。
- **「支持」的判据（2026-11-12 用户口径；2026-11-15 载体随预览包退役改指真机包，判定标准不变、历史判定不作废——预览包与真机包跑同一套渲染层代码，退役只是换观察载体）**：以真机包界面（或浏览器模式渲染）呈现的视觉与语义为准，和 Typora 一致（定界符不可见、块级有正确样式、行内标记转排版、交互可用）。解析不报错不算支持。
- **决策 18 已裁定，tier 重排（2026-11-12 Chief）**：用户口径「支持 Markdown 所有语法并对齐 Typora」，据此 `syntax-coverage.md` 的 P0 由 **28 → 34 条**（B14 脚注、B16/L5 行内与块级 HTML、B18 front matter、B23 行内代码、H3 `[TOC]`、TY-15 HTML 注释进 P0）；B21 定义列表 **P2 → out**（Typora 自身不支持）；D8/D9 旧版 `flow`/`sequence` **新增 P2、不排期**（等用户真机确认 Typora 是否仍渲染，不凭空开实现）。本文件随之为 **P0 37 → 43**，详见 `syntax-coverage.md` §6.1。

- 全量条目 **142 条**：P0 **43 条**、P1 **57 条**、P2 **38 条**、out **4 条**（B21 定义列表 / C4 公式编号 / C5 化学式 / M7 自动更新；2026-11-14 +5：N6a-N6d 计 P1、N8 计 P2，见 §19 v0.7.1；out 不计入 P0/P1/P2）。B18 与 L6 合并为一条（B16 与 L5 是两个不同条目，**不合并**：B16 是「渲染出来」，L5 是「渲染安全」），故条目数 135 → 137（新增 B23/D8/D9 三条、合并一条 L6）。
- **grill 一致性收口（2026-11-12）**：按第一轮 grill 决策校正——C4/C5/M7 标 out；F5 图床、J2 自定义 CSS、H6 全文搜索、K2 PDF 对齐到 M1（grill 6/4/12/3），K4 ePub 对齐 M2（grill 3）。spec 的 M1/M2/out 列表已按同一批决策重排，R7 消解。
- **平台口径（2026-11-12 变更）**：只做 Windows 11 x64。跨平台相关的工作（Cmd 键位、macOS 菜单/公证、Linux 打包）从矩阵中剔除，见 §16；新增 3 条 Windows 平台项（M9 单实例、M10 安装包、N7 文件关联）。验收环境统一为 Windows 11 真机/Windows Chromium。
- **用户画像（2026-11-12 Chief 拍板）**：技术写作者——单人、离线优先、中文 IME、Windows 11、写长文与技术文档。据此 C1/G1 升 P0（M1a）、D1 升 P0（M1b）、L3 留 P1。决策原文见 `docs/spec/wave-0.md` 决策 15-17。
- **M1 拆 M1a / M1b（Chief 已拍板；v0.6 按决策 18 重算）**：
  - **M1a「可写」= P0 34 条** = v0.5 的 34 条（A1-A9 + B1-B12 + E1 + F1/F3 + I1/I2/I4 + H1/H2 + J1 + L1 + M1 + C1 + G1）。**B14/B18/H3 三条不记在 M1a**：它们已分别是 M0-26 / M0-19 / M0-24 的交付内容，账目跟着票走。可压缩项：B10/B12 并入 B11 验收、A9 IME 单独一张高优票。
  - **M1b「可日常」= P0 3 条 + P1 1 条**：K1 导出 HTML、I3 崩溃恢复、**D1 Mermaid（P0，重依赖后置）**、N5 输入法候选窗（P1，随 M1b 验）。
  - **M0 补票 = P0 6 条**：B14 脚注（M0-26）、B16 行内/块级 HTML、L5 HTML 安全渲染（与 B16 同批）、B18 front matter（M0-19）、B23 行内代码、H3 `[TOC]`（M0-24）。B14/B18/H3 是这轮 tier 上调时一并落进 M0 票的，不是 M1a 扩容。
  - **P0 对账（唯一口径，逐行数过 §7 表格的「里程碑」列，2026-11-12 QA 复核）**：**P0 43 = M0 补票 6 + M1a 34 + M1b 3**（6+34+3=43）。M0 补票 6 = B14 脚注（M0-26）、B16、L5、B18 front matter（M0-19）、B23、H3 `[TOC]`（M0-24）；M1a 34 = 旧 M1a 原样（旧 P0 37 − M1b 那 3 条）；M1b 3 = K1/I3/D1。**判据是「账目跟着票走」**：条目在 M0 票里实现，就不许同时记在 M1a 账上。另注意**两个 43 不是一回事**：本文件的 43 是**功能层 P0 条目数**，`syntax-coverage.md` 的 43 是**语法构造条目总数**（其中 P0 34），数字撞在一起纯属巧合，别互相推。
- **只给一个 wave 时的底线**：必须砍 B4 图片粘贴、K1 导出、I3 崩溃恢复到 M2——这三项直接决定「敢不敢把稿子放进来」，砍了就不能叫「可日常使用」。Chief 已按此拆两个里程碑，不再单 wave 交付。
- 环境没有 DISPLAY/GTK，**所有 Electron 真机行为（文件对话框、PDF、打印、拼写检查、系统菜单）只能手工验收**；其余走 Playwright 浏览器模式 + Vitest。真机手工验收全部由用户在 **Windows 11** 上执行，不参照 macOS 行为。这不是偷懒，是环境硬约束（见 AGENTS.md「环境事实」）。

## 0.1 平台口径（Windows 11 x64 only，2026-11-12）

| 维度 | 口径 | 对本矩阵的影响 |
|---|---|---|
| 目标平台 | Windows 11 x64，唯一目标 | 所有手工验收、截图、行为基线只认 Windows 版 Typora |
| 键位 | 全部 Ctrl 系，无 Cmd 分支 | H5 等条目改写为 Ctrl；L2 快捷键表只维护 Windows 一套 |
| 路径 | `path.win32` / `path.join`；盘符、UNC、反斜杠、长路径、OneDrive 占位文件 | I1/I11 的验收用例按 Windows 写；禁止 POSIX 假设 |
| 换行/编码 | CRLF/LF/混合换行原样保留；UTF-8 BOM 保持 | B11、I11 的 fixture 必须含 CRLF 用例 |
| 安装/分发 | M0/M1 只交付源码 + 构建脚本；NSIS x64 安装包与签名在 M2，容器内不出包 | M10 排 M2；文件关联（N7）随安装包验证 |
| 手工验收 | 用户 Windows 11 真机；容器内不跑 Electron | §18 清单全部按 Windows 重写（微软拼音、Windows 高 DPI、SmartScreen） |
| 明确不做 | macOS/Linux 打包、Cmd 键位、macOS 公证、GTK 集成 | 见 §16，相关条目直接标「不做」 |

## 0.2 与 M0-13 票的 tier 映射

M0-13 票要求 tier（`must / equivalent / out`）与对应票号；本文件用 P0/P1/P2 表达同一分级，映射如下。票号为功能区对应，逐条拆票在 M0 票落地时补第三列。

| 本文件 | M0-13 tier | 含义 | 对应票号 |
|---|---|---|---|
| P0 | must | M1 门禁，缺了不叫可日常使用 | M0-1..M0-14 中对应功能区；逐条拆票待 Architect 映射 |
| P1 | equivalent | 对标补齐，缺失会被 Typora 用户感知 | M0 未排票 / M2 排期 |
| P2 | equivalent（long-tail） | 低频增强 | 未排票 |
| §16 不做项 + 矩阵内 `out` 行（C4/C5/M7） | out | 明确不做，附理由 | — |

> 文件名说明：2026-11-12 已与 Architect 统一——M0-13 票改为 `docs/parity/typora-parity.md`，不再有 `typora-baseline.md`，本文件是唯一份。

## 1. 怎么读这张表

- **优先级**：P0 = M1 门禁，缺了就不叫「可日常使用」；P1 = M2/M3 对标补齐，缺失会被 Typora 用户明显感知；P2 = 长尾/体验增强/低频；**`out` = 明确不做**（grill 已定或 §16），不排里程碑，重新提名才复评。
- **验收方式**：
  - `单测`：Vitest，纯函数/状态层，无 DOM。
  - `E2E`：Playwright 浏览器模式（Vite dev server），断言用户可见行为。
  - `基准`：脚本（node 护栏 / Playwright 浏览器 + `performance.now`），有数字门槛，超标即挂；不用 Vitest bench（v5 已移除）。
  - `手工`：只能在用户真机验收（Electron 原生能力、输入法、打印手感），QA 出 checklist，用户执行。
  - 组合写法表示该条需要多层覆盖，第一个是主验收层。
- **自动化落点**：计划的测试文件路径，wave 开始时随票落地；`—` 表示纯手工。
- **难点**：`极高 / 高 / 中高 / 中 / 低` + 一句话原因。`极高` 的条目必须有 ADR 或 spike 票，否则不许直接开工。
- 验收标准的通用口径：**以 Typora 的行为为基准用例**，差异必须显式记录（本文件 §16「有意偏差」），不允许「看起来差不多」。

## 1.1 设计类改动机读验收段（通用格式，2026-11-22 立）

**缘由**：Chief 本群原话「设计票验收不能只有肉眼」——没机读判据的票，答不出「改没改坏」。但机读那半不能变成像素截图比对：像素快照在不同机器上必抖，抖了就得人来判，等于没门。

**三条硬约束（Chief 2026-11-22 本群令，照录不删改）**

1. **门只走三类机读量**：token 值（权威源 `themes/src/tokens.ts`，**不许从 CSS 反推**）、几何量（`getBoundingClientRect` 的坐标与尺寸）、计算样式（`getComputedStyle` 的实际值）。**亮暗两态快照只作证据留档，不作门**。
2. **每条断言必须写「期望值＋出处」**，出处指到 token 名或坐标算式；写不出出处的断言不许进验收格。
3. **不另立验收体系**：映射进本文件现有 P0/P1 行，矩阵外才补行。

**验收栏两段式**（设计类票强制，缺机读段一律打回）

- **机读段**：按下面表格列头逐条列；落点写具体 spec 文件（浏览器模式采集）或读 `themes/src/tokens.ts` 的单测。
- **真机格**：写清机型（Win11 22H2+／旧 build）、看什么、判定词。**16px 可辨性、抗锯齿观感、拖动手感等只能肉眼项必须写在真机格，不许塞进机读段冒充可机读**。

**机读断言表格式（票面验收栏照抄列头）**

| 断言 ID | 量（三选一） | 期望值 | 出处 | 落点 | 矩阵行 |
|---|---|---|---|---|---|
| `D-<票号>-<序号>` | token 值 / 几何 / 计算样式 | 具体数值或算式（禁「与设计稿一致」「看起来对」） | token 键名／坐标算式／包身份读数（sha、字节数、版本三元组） | spec 路径或「—（真机格）」 | 本文件行 ID（如 J1／N6） |

采集与判定细则：

- **token 值**：期望值从 `themes/src/tokens.ts` 的导出键取；页面侧 `getComputedStyle(el).getPropertyValue('--md-…')` 只作**被测量**。期望值不许从 CSS 文本反推（CSS 是消费端，不是权威源）。
- **几何量**：用 `getBoundingClientRect()`，断言写成算式（例：`Math.abs(btn.right - (bar.right - 8)) <= 1`），不写「在右侧」。
- **计算样式**：取 `getComputedStyle` 实际值（颜色、圆角、字号、`-webkit-app-region` 等），期望值写 token 引用值，不写色值字面量。
- **能红自证**：每条机读断言须有一次注入读数使其 fail（改回转绿）；只贴绿不认（M1-142 教训）。
- 矩阵映射一律引用行 ID；**矩阵外能力才补行**，补行须在 §19 记一笔并更新 §0 计数。

**在途票机读断言清单（2026-11-22；本清单即这三张票验收栏的单源，票面写摘要、细节引本节）**

M1-155／M1-156（图标）→ 矩阵行 **M10**（安装包与包身份）：

| 断言 | 量 | 期望值 | 出处 | 落点 |
|---|---|---|---|---|
| 七档结构 | 产物字节结构 | 16/24/32/48/64/128 六档＝BMP DIB；256 档＝PNG | ico 文件头（ICONDIR／ICONDIRENTRY）机读 | M1-155 管线自检＋单测 |
| 七档尺寸 | 产物字节结构 | 实际宽高恰为 16/24/32/48/64/128/256 各一档 | 同上 | 同上 |
| 同源一致 | sha256 | 七档解出字节与 `icon.ico` 对应档**逐档** sha 相同（7/7） | 资产身份读数（同 M1-153 判据口径） | 同上 |
| 四消费方 | sha256／资源表 | exe `RT_ICON` 档数＝7；快捷方式（nsi 两行 CreateShortCut）、窗口/任务栏、安装器页面取**同一份** `icon.ico` | 资源表计数＋nsi 行＋包身份读数 | M1-155 |
| 16px 可辨性 | — | 只认真机肉眼 | — | **真机格，不机读** |

M1-157（单入口应用菜单）→ 矩阵行 **N6**（系统菜单）＋ **L2**（快捷键）：

| 断言 | 量 | 期望值 | 出处 | 落点 |
|---|---|---|---|---|
| 菜单栏不可见但快捷键生效 | 运行时布尔＋命令计数 | `menuBarVisible === false`；代表快捷键（Ctrl+O／S／Shift+S／Shift+E）各触发目标命令恰 1 次 | 同源 `app-menu` 模型（commandId↔accelerator）＋`Menu.setApplicationMenu` 状态 | `tests/e2e/app-menu.spec.ts`（实现后建） |
| 菜单项↔快捷键↔功能三列对账 | 模型计数 | 每项都有 commandId＋accelerator，且 commandId 在命令注册表存在；缺失数＝0 | 同源菜单模型（Host 实现） | 模型单测＋e2e 可见项 |
| WCO 不吞点击 | 事件计数＋计算样式＋几何＋命中测试 | 按钮 `pointerdown`／`click` 计数＝1；按钮及下拉 `-webkit-app-region`＝`no-drag`、容器＝`drag`；按钮矩形满足避让算式且不计入拖动区测试；**`elementFromPoint(cx, cy)`（cx＝`rect.left + rect.width/2`，cy＝`rect.top + rect.height/2`）返回按钮或其后代，不是外层 drag 容器**（Chief 2026-11-22 补：抓「拖动区盖住按钮→点击无响应」） | `wco-inset.ts` 避让算式＋`getBoundingClientRect`＋`document.elementFromPoint` | e2e（浏览器腿验事件/样式/几何/命中）；**真实窗口拖动＝真机格**（容器无 DISPLAY） |
| 版本三方一致 | 三元组 | `app.getVersion()`＝`package.json` version＝安装包 FileVersion | 包身份读数（M1-153 判据） | 单测（禁 `import package.json` 由静态检查）＋出包读数 |
| 焦点归还 | DOM 归属 | 关闭菜单后 `document.activeElement` 属编辑器（CM6 `view.hasFocus`），且不是按钮/菜单容器 | CM6 focus API | e2e |

> 这两张表只登记**已有矩阵行**（M10／N6／L2），不新增条目。若 Designer 清单转票时出现矩阵外能力（如统一间距尺度、控件五态规范），届时按本节规则补行并在 §19 记账。

## 2. A. 编辑器核心：混合实时预览

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| A1 | 混合实时预览：光标所在块显示 Markdown 源码，其余块渲染 | P0 | E2E + 手工 | `tests/e2e/preview.spec.ts` | 极高：CM6 decoration 的块粒度与状态机；禁止「每键全量重绘」 | M1a |
| A2 | 光标在渲染块间上下移动/鼠标点击定位，字符不跳不漂 | P0 | E2E + 手工 | `tests/e2e/caret.spec.ts` | 极高：widget 的 `posAtCoords`、`atomicRanges`、selection 映射 | M1a |
| A3 | 行内格式在光标进入时显示定界符、离开时隐藏 | P0 | E2E | `tests/e2e/inline-preview.spec.ts` | 高：词级解析 + atomic range；组合输入期不可闪动 | M1a |
| A4 | 块级渲染（标题/列表/引用/代码块/表格/分隔线） | P0 | E2E | `tests/e2e/blocks.spec.ts` | 高：块 widget 替换、高度测量、滚动抖动 | M1a |
| A5 | 输入即格式化：闭合 `**`、`[]()`、列表自动续行、Enter 分裂块 | P0 | E2E | `tests/e2e/typing-format.spec.ts` | 高：必须可被 undo 撤销，不能吞用户输入 | M1a |
| A6 | 撤销/重做跨渲染步骤，装饰不进入 history | P0 | E2E | `tests/e2e/undo.spec.ts` | 中高：widget 内输入无法撤销，需明确边界 | M1a |
| A7 | 选区跨越渲染块时降级为源码显示；复制得到源码 | P0 | E2E | `tests/e2e/selection.spec.ts` | 高：多块选区与 clipboard 多类型 | M1a |
| A8 | 粘贴 Markdown/纯文本/HTML 时结构正确，不产生乱码与重复转义 | P0 | E2E | `tests/e2e/clipboard.spec.ts`＋`tests/e2e/m1-288-paste-plain.spec.ts` | 高：`text/plain` 优先还是 `text/html` 优先需定规则；**1.9.0 已定规则并补入口（M1-288）**：默认仍 html→Markdown，显式「粘贴为纯文本」命令 `edit.pastePlainText`（Typora 同键 `Ctrl-Shift-V`）只取 `text/plain` 原文插入——一次性开关＋在 `paste` 事件里取原文，菜单/右键路径靠 250ms 兜底读宿主剪贴板（Host `163ae0a2` 接线）。机读：`tests/e2e/m1-288-paste-plain.spec.ts` **5 passed／0 failed／`RUN_EXIT=0`／11.7s**（装置＝候选 (a) 真剪贴板：一条 `ClipboardItem` 同放 `text/html`＋`text/plain`，再按真键；`甲\n*星号原样*` 零 `**`，对照 `Ctrl+V` 得 `甲\n**粗**`，开关只被消费一次）；**真机未验** | M1a |
| A9 | IME 中文输入安全：组合期间不重排装饰、不上屏错位 | P0 | E2E + 手工 | `tests/e2e/ime.spec.ts` | 极高：composition 事件与 CM6 update 时序；浏览器无法完全模拟，必须真机复核 | M1a |
| A10 | 括号/引号/星号自动配对 + 选中包裹 | P1 | E2E | `tests/e2e/auto-pair.spec.ts` | 中：与 CM6 `closeBrackets` 行为对齐 | M2 |
| A11 | 智能标点、智能 Emoji 补全 | P2 | 手工 | — | 低 | M3 |

## 3. B. GFM 语法与 Markdown 子集

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| B1 | ATX/Setext 标题 H1-H6 | P0 | 单测 + E2E | `markdown-core` 单测 | 低：注意 Setext 与分隔线歧义 | M1a |
| B2 | 粗体/斜体/粗斜体/删除线（含定界符 flanking 规则） | P0 | 单测 + E2E | `markdown-core` 单测 | 中：CommonMark 定界符规则边界多 | M1a |
| B3 | 链接：行内 / 自动链接 / 引用式；Ctrl+Click 打开 | P0 | 单测 + E2E | `markdown-core` 单测 | 中高：外链走系统浏览器、协议白名单 | M1a |
| B4 | 图片语法 + 相对路径解析（相对文档目录） | P0 | E2E | `tests/e2e/images.spec.ts` | 高：路径解析、CSP、`file://` 与本地协议 | M1a |
| B5 | 有序/无序/嵌套列表，紧凑与宽松列表渲染 | P0 | 单测 + E2E | `markdown-core` 单测 | 高：列表项边界、缩进层级、Tab 语义 | M1a |
| B6 | 任务列表渲染（checkbox 只读态） | P0 | 单测 + E2E | `markdown-core` 单测 | 中 | M1a |
| B7 | 引用块（嵌套、内含其它块） | P0 | 单测 + E2E | `markdown-core` 单测 | 中：渲染块内再嵌渲染块 | M1a |
| B8 | 围栏代码块（含 info string / 语言标记） | P0 | 单测 + E2E | `markdown-core` 单测 | 中 | M1a |
| B9 | 表格基础渲染（GFM 对齐、转义竖线） | P0 | 单测 + E2E | `markdown-core` 单测 | 中高：与表格 GUI 编辑共用 AST | M1a |
| B10 | 分隔线 `---`（与 front matter、Setext 消歧） | P0 | 单测 | `markdown-core` 单测 | 中：三义歧义是经典坑 | M1a |
| B11 | 硬换行（行尾两空格/反斜杠）与软换行语义固定 | P0 | 单测 + 导出 E2E | `markdown-core` 单测 | 中高：必须与导出产物一致，否则跨端渲染不同 | M1a |
| B12 | 转义字符与 HTML 实体 | P0 | 单测 | `markdown-core` 单测 | 低 | M1a |
| B13 | 任务列表 checkbox GUI 切换（写回源码） | P1 | E2E | `tests/e2e/task-list.spec.ts` | 中 | M2 |
| B14 | 脚注（引用 + 定义 + 末尾生成，含文末脚注区） | P0 | 单测 + E2E | `markdown-core` 单测 | 中高：非 GFM 标准，需 remark 插件（remark-footnotes 或自写）与导出同步；编号排序、点击跳转 | M0 补票 |
| B15 | 引用式链接定义块 | P1 | 单测 | `markdown-core` 单测 | 中 | M2 |
| B16 | 行内与块级 HTML（含 `<details>`/`<video>` 等），脚本不执行 | P0 | E2E | `tests/e2e/inline-html.spec.ts` | 高：块边界切分（空行分段）、DOMPurify 白名单、沙箱与 CSP，渲染态不能执行脚本；**P2 观察项（M1-9 存证）**：手打行内 HTML 在导出 HTML 中转义为文本（净化降级 + `HTML_BLOCK_DROPPED` 告警码），与编辑态渲染不同构——ADR-0003 契约下既有设计、非缺陷；表述收窄与裁定见 ADR-0010 文末「表述收窄记录」；**1.7.1 起例外（M1-283）**：零属性 `<br>`（`<br>`／`<br/>`／`<br />`）编辑期与导出期已同构、均为真换行（机读转绿、待 1.7.1 真机验），其余行内 HTML 仍按 ADR-0010 降级为转义文本 | M0 补票 |
| B17 | 高亮 `==text==` | P1 | 单测 + E2E | `markdown-core` 单测 | 低 | M2 |
| B18 | front matter（YAML/TOML/JSON）：折叠渲染、导出是否保留（**与 L6 合并为本条**） | P0 | 单测 + E2E | `markdown-core` 单测 | 高：三义歧义（hr / Setext / front matter）；解析失败要安全降级；活动行可编辑 | M0 补票 |
| B19 | 上下标 `^x^` / `~x~` | P2 | 单测 + E2E | `markdown-core` 单测（语法→AST）＋ `tests/e2e/m1-287-supersub.spec.ts`（7 腿） | 低（初判）；**1.9.0 用户面已落（M1-287）**：命令 `format.superscript`／`format.subscript`（Typora 无默认键 ⇒ **零键位**，命令栏「格式」组）、编辑期装饰 `.cm-md-sup`／`.cm-md-sub`（定界符两条 hide、token `--md-sup-size/offset` 一族）、导出 `.md-sup`／`.md-sub`；语法层 AST 两侧同源（remark＋Lezer，`518d5ad2`），`~~` 让路与 `[^1]`／`$…$` 不误配由单测钉。机读：supersub 单测两侧＋e2e 7 腿（与 m1-284 同批 13 passed／0 failed，2026-12-06），含 S3 `~~` 正对照与导出零残留；**真机未验** | 1.9.0（原 M3） |
| B20 | Emoji shortcode 与原生 Emoji | P2 | 单测 | `markdown-core` 单测 | 低 | M3 |
| B21 | 定义列表 / 缩写 / Markdown Extra 扩展 | out | — | — | 不做：Typora 本身不渲染定义列表（按普通段落显示），按「对齐 Typora」的口径应 out（Chief 2026-11-12 批准，矩阵 TY-14） | out |
| B22 | 数学独占块外的特殊块（`[toc]` 除外） | P2 | 单测 | `markdown-core` 单测 | 中 | M3 |
| B23 | 行内代码 `` `code` `` / 双反引号，等宽底色、定界符不显示 | P0 | 单测 + E2E | `markdown-core` 单测 | 低：实测已支持（`decorations.ts` 行内 code mark），补齐为独立条目避免回归失守 | M0 补票 |

## 4. C. 数学公式

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| C1 | 行内公式 `$...$`，KaTeX 渲染，语法错误降级显示原文 | P0 | E2E | `tests/e2e/math.spec.ts` | 高：KaTeX CSS/字体打包，错误不崩整行 | M1a |
| C2 | 块级公式 `$$...$$` 居中渲染 | P1 | E2E | `tests/e2e/math.spec.ts` | 高：块 widget 尺寸与滚动 | M2 |
| C3 | 公式在光标进入时切源码、离开时切渲染 | P1 | E2E | `tests/e2e/math.spec.ts` | 高：与 A1/A3 同一套状态机 | M2 |
| C4 | 公式编号 `\tag` 与交叉引用 | out | — | — | 不做：**非 Markdown 语法**（Typora 自研扩展）。决策 18 的 out 清单只保留「非 Markdown 语法」项，本条归此类；如用户另提再议 | out |
| C5 | 化学式等扩展语法（mhchem） | out | — | — | 不做：**非 Markdown 语法**，依赖 KaTeX mhchem 扩展，需求低频；决策 18 同理 | out |
| C6 | 公式在 HTML/PDF 导出中的字体一致性 | P1 | 手工 | — | 高：KaTeX 字体嵌入与回退 | M2 |

## 5. D. 图表（Mermaid）

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| D1 | `mermaid` 围栏：flowchart / graph 渲染 | P0 | E2E | `tests/e2e/mermaid.spec.ts` | 高：widget 内异步渲染、尺寸测量、重排 | M1b（重依赖后置，P0 门禁） |
| D2 | sequenceDiagram 渲染 | P1 | E2E | `tests/e2e/mermaid.spec.ts` | 中 | M2 |
| D3 | gantt / pie / class / state / ER 图 | P2 | E2E | `tests/e2e/mermaid.spec.ts` | 中 | M3 |
| D4 | 图表主题跟随明暗主题 | P2 | E2E | `tests/e2e/mermaid.spec.ts` | 中：Mermaid 主题变量注入 | M3 |
| D5 | 渲染失败显示错误与源码，不阻塞编辑 | P1 | E2E | `tests/e2e/mermaid.spec.ts` | 中 | M2 |
| D6 | 导出时渲染为 SVG/PNG | P1 | 手工 + 单测 | `packages/export` 单测 | 高：导出环境无 DOM 时的 Mermaid 渲染 | M2 |
| D7 | PDF 导出分页不切断图表/代码块 | P2 | 手工 | — | 高：Chromium 分页控制 | M3 |
| D8 | Typora 旧版流程图围栏 ` ```flow ` | P2 | 手工 | — | 中：Typora 已弃用，实现需另引 flowchart.js（体积）；**Chief 2026-11-12：不排期，等用户真机确认 Typora 是否仍渲染** | 不排期 |
| D9 | Typora 旧版时序图围栏 ` ```sequence ` | P2 | 手工 | — | 中：同上（js-sequence-diagrams）；**不排期，同上** | 不排期 |

## 6. E. 代码块

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| E1 | 代码高亮：编辑态与预览态一致，且增量不高亮全文 | P0 | 单测 + E2E | `tests/e2e/code.spec.ts` | 高：CM6 增量高亮；10k 行下每键全量解析必超预算 | M1a |
| E2 | 语言选择下拉（写回 info string） | P1 | E2E | `tests/e2e/code.spec.ts` | 中 | M2 |
| E3 | 高亮主题跟随明暗主题 | P1 | 手工 | — | 中 | M2 |
| E4 | 代码块复制按钮 | P2 | E2E | `tests/e2e/code.spec.ts` | 低 | M3 |
| E5 | 行号 / 自动换行设置 | P2 | 手工 | — | 低 | M3 |
| E6 | 导出高亮（Shiki）与编辑态 token 一致 | P1 | 单测 | `packages/export` 单测 | 高：两套 tokenizer，需一致性快照 | M2 |

## 7. F. 图片与附件

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| F1 | 粘贴剪贴板图片：落到本地附件目录并插入相对路径 | P0 | E2E + 手工 | `tests/e2e/images.spec.ts` | 高：剪贴板图片读取、命名规则、目录策略、撤销 | M1a |
| F2 | 拖拽图片文件到编辑器插入 | P1 | 手工 | — | 中高：Electron `webUtils.getPathForFile` | M2 |
| F3 | 图片渲染（占位、尺寸、加载失败降级） | P0 | E2E | `tests/e2e/images.spec.ts` | 中高：异步尺寸导致滚动跳动，需预留高度策略 | M1a |
| F4 | 拖动手柄缩放图片（写回 HTML `width`） | P1 | 手工 | — | 高：语法选择必须与 Typora 兼容 | M2 |
| F5 | 图床/上传服务（PicGo 类，外接方式） | P2 | 手工 | — | 高：外部服务、密钥管理、失败重试；不做内置图床（grill 6） | M1（grill 6，待排） |
| F6 | 图片缺失 / 加载失败占位 | P1 | E2E | `tests/e2e/images.spec.ts` | 低 | M2 |
| F7 | 图片右键菜单（打开、复制路径、复制图片） | P2 | 手工 | — | 低 | 并入 N6c（2026-11-14 Lead 令：随 Wave 1 首批 M1-1 交付，含「在文件夹中显示」） |
| F8 | 导出时图片内联（相对路径解析、base64/打包） | P1 | 单测 + 手工 | `packages/export` 单测 | 高：路径解析与打包体积 | M2 |
| F9 | 图片 alt 文本编辑入口 | P2 | 手工 | — | 低 | M3 |
| F10 | 拖入非图片文件插入链接 | P1 | 手工 | — | 低 | M2 |

## 8. G. 表格 GUI 编辑

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| G1 | 表格所见即所得编辑：Tab/Enter 单元格导航、Backspace 边界 | P0 | E2E | `tests/e2e/table-edit.spec.ts`、`tests/e2e/m1-259-table-inline-edit.spec.ts`（格内直接打字＋点格不位移 ⑦／⑦b） | 高：表格源码坐标与渲染单元格双向映射；**m1-266 长表点格下跳**：修法 `c3aeb19c`（守卫自己派的 scrollTarget 用 `EditorView.scrollHandler` 认领吞掉），2026-12-06 ⑦／⑦b 摘 `test.fail()` 壳后 11 passed，**真机未验**（`tests/manual/1.9.1-acceptance.md` 格 2） | M1a |
| G2 | 行列增删、对齐设置 | P1 | E2E | `tests/e2e/table-edit.spec.ts` | 高：改写表格源码需保持其它行列不变 | M2 |
| G3 | 列宽拖拽并持久化（Typora 用 HTML 注释记录） | P2 | 手工 | — | 极高：需兼容 Typora 的隐藏标记语法，否则打开即坏 | M3 |
| G4 | 单元格内行内格式与链接 | P1 | E2E | `tests/e2e/table-edit.spec.ts` | 中高：单元格内再走行内渲染 | M2 |
| G5 | 表格在源码/渲染态切换后内容不丢 | P1 | 单测 + E2E | `markdown-core` 单测、`tests/e2e/m1-290-cell-edit-tab-switch.spec.ts`（格内未提交就切标签） | 中；**m1-290 切 tab 丢末尾输入**：修法 `9d1d0460`（focusout 提交点＋document 级 mousedown 守卫），2026-12-06 e2e 两腿绿（主腿摘修前后红签名「切回后刚打的字必须还在 doc 里」），**真机未验**（`tests/manual/1.9.1-acceptance.md` 格 1） | M2 |
| G6 | 大表格（100 行×10 列）编辑不卡 | P2 | 基准 | `tests/perf/table.bench.ts` | 高 | M3 |

## 9. H. 导航、查找与搜索

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| H1 | 大纲面板：标题树、点击跳转、滚动跟随高亮 | P0 | E2E | `tests/e2e/outline.spec.ts` | 中高：标题提取口径与渲染必须一致（含跳级标题） | M1a |
| H2 | 查找/替换：上下、全词、正则、匹配计数、渲染块内可达 | P0 | E2E + 单测 | `tests/e2e/find.spec.ts` | 中高：渲染态命中高亮、替换后光标位置 | M1a |
| H3 | `[toc]` 渲染为目录并支持跳转（与 H1 大纲共用标题索引与锚点 slug） | P0 | E2E | `tests/e2e/toc.spec.ts` | 中高：全文标题索引、锚点 slug、点击跳转，且与导出 HTML 的 id 一致（H4） | M0 补票 |
| H4 | 大纲/TOC 与导出 HTML 的标题 id 一致（锚点） | P1 | 单测 | `markdown-core` 单测 | 中：中文标题 slug 规则要定死 | M2 |
| H5 | 快速打开 Ctrl+P：文件名模糊匹配 | P1 | E2E | `tests/e2e/quick-open.spec.ts` | 中 | M2 |
| H6 | 全局搜索：跨文件搜索、结果高亮、跳转到行 | P1 | E2E + 单测 | `tests/e2e/global-search.spec.ts` | 高：索引与增量更新、大仓库性能 | M1（grill 12，待排） |
| H7 | 文档内链接跳转：`#anchor` 与相对文件 | P1 | E2E | `tests/e2e/links.spec.ts` | 中高：相对路径与不存在文件提示 | M2 |
| H8 | 查找面板焦点/快捷键不与编辑冲突 | P1 | E2E | `tests/e2e/find.spec.ts` | 低 | M2 |
| H9 | 大纲折叠、过滤 | P2 | E2E | `tests/e2e/outline.spec.ts` | 低 | M3 |

## 10. I. 文件、标签与工作区

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| I1 | 新建/打开/保存/另存为；Windows 路径（盘符、UNC、反斜杠、长路径、OneDrive 占位文件）与权限错误态 | P0 | 单测 + 手工 | `tests/unit/path-utils.test.ts` | 高：对话框无法自动化；Windows 路径边界（`\\?\`、保留名、大小写不敏感）必须表驱动单测 | M1a |
| I2 | 自动保存（debounce、原子写入、保存失败提示） | P0 | 单测 + E2E | `tests/unit/autosave.test.ts` | 高：原子写（临时文件+rename）、写失败不丢稿 | M1a |
| I3 | 崩溃恢复：未保存草稿落盘并在启动时恢复 | P0 | 单测 + 手工 | `tests/unit/crash-recovery.test.ts` | 高：恢复与自动保存的竞态、恢复后不重复覆盖 | M1b |
| I4 | 关闭未保存提示、退出前落盘 | P0 | 手工 | — | 中 | M1a |
| I5 | 最近文件列表（含已删除文件处理） | P1 | 单测 | `tests/unit/recent-files.test.ts` | 低 | M2 |
| I6 | 多标签页：切换保留滚动位置、光标、undo 栈 | P1 | E2E | `tests/e2e/tabs.spec.ts` | 高：每个 tab 独立 EditorState/ViewPlugin 生命周期 | M2 |
| I7 | 文件树/打开文件夹、新建删改文件 | P1 | E2E | `tests/e2e/file-tree.spec.ts` | 中高：文件系统监听与刷新 | M2 |
| I8 | 工作区（多根目录） | P2 | 手工 | — | 高 | M3 |
| I9 | 拖拽文件/文件夹到窗口打开 | P1 | 手工 | — | 中 | M2 |
| I10 | 外部变更检测：重载 / 冲突提示 | P1 | 单测 | `tests/unit/file-watch.test.ts` | 中高：自身写入引发的误报必须过滤 | M2 |
| I11 | 编码与换行符：UTF-8/BOM/CRLF/LF 保持原样 | P1 | 单测 | `tests/unit/encoding.test.ts` | 中：写回时 BOM/CRLF 不能漂移 | M2 |
| I12 | 只读/大文件保护模式 | P2 | 手工 | — | 中 | M3 |

## 11. J. 外观、主题与编辑模式

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| J1 | 内置浅色/深色主题，跟随系统 | P0 | E2E | `tests/e2e/theme.spec.ts` | 中：主题切换后 widget（KaTeX/Mermaid/图片）同步换肤 | M1a |
| J2 | 自定义 CSS 主题目录与热重载（不兼容 Typora 主题包格式） | P1 | 手工 | — | 中高：CSS 注入隔离与安全（禁 `@import` 外链？需定策略） | M1（grill 4，待排） |
| J3 | 代码高亮主题 | P1 | 手工 | — | 中 | M2 |
| J4 | 字体/字号/行宽/行高设置 | P1 | E2E | `tests/e2e/typography.spec.ts` | 低 | M2 |
| J5 | 专注模式（只高亮当前段落） | P1 | E2E | `tests/e2e/modes.spec.ts` | 中 | M2 |
| J6 | 打字机模式（光标恒定居中） | P1 | E2E | `tests/e2e/modes.spec.ts` | 中高：与异步 widget 高度抖动的竞态 | M2 |
| J7 | 源码模式（整篇源码） | P1 | E2E | `tests/e2e/modes.spec.ts` | 中：与 A1 共用渲染开关，切换不丢选区 | M2 |
| J8 | 窗口缩放、全屏 | P2 | 手工 | — | 低 | M3 |
| J9 | 侧边栏布局/宽度记忆 | P2 | 手工 | — | 低 | M3 |
| J10 | 中英文混排排版（标点挤压、避头尾） | P2 | 手工 | — | 中：CSS 能力有限，需视觉验收 | M3 |

## 12. K. 导出与打印

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| K1 | 导出 HTML（自包含 CSS，结构化标题 id） | P0 | 单测 + E2E | `packages/export` 单测 | 高：AST→HTML 与编辑器渲染语义必须一致 | M1b |
| K2 | 导出 PDF（分页、页眉页脚、代码/表格不切断） | P1 | 单测(结构) + 手工 | `packages/export` 单测 | 极高：Chromium `printToPDF` + 分页控制，只能真机验 | M1（grill 3，待排） |
| K3 | 导出 DOCX | P1 | 手工 | — | 极高：Typora 走 pandoc；自研成本高，需 ADR 决定依赖策略 | M2 |
| K4 | 导出 ePub | P2 | 手工 | — | 高 | M2（grill 3，待排） |
| K5 | 导出 LaTeX | P2 | 单测 | `packages/export` 单测 | 高：AST→LaTeX 的转义与宏 | M3 |
| K6 | 导出图片（选区/全文长图） | P2 | 手工 | — | 高：长图拼接与内存 | M3 |
| K7 | 复制为 Markdown / HTML / 纯文本 | P1 | E2E | `tests/e2e/clipboard.spec.ts` | 中 | 复制为 Markdown/HTML 两项提前至 Wave 1 首批（N6a，M1-1）；纯文本仍 M2 |
| K8 | 打印（页边距、页码、背景色） | P1 | 手工 | — | 高：与 K2 共用管线 | M2 |

## 13. L. 设置与辅助功能

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| L1 | 设置面板（基础项：主题/字体/编辑器行为），持久化 | P0 | E2E + 单测 | `tests/unit/settings.test.ts` | 中：配置 schema 版本迁移 | M1a |
| L2 | 快捷键查看/自定义 | P1 | 单测 + 手工 | `tests/unit/keymap.test.ts` | 中高：CM6 keymap 与 Electron 菜单/全局快捷键统一 | M2 |
| L3 | 字数统计（字符/词/CJK 字数/选区统计） | P1（画像已定，仍留 P1） | 单测 + E2E | `tests/unit/word-count.test.ts` | 中：CJK 分词口径必须写死并写进验收 | M2 |
| L4 | 拼写检查 + 自定义词典 | P1 | 手工 | — | 中：Electron spellchecker 与中文混合场景 | M2 |
| L5 | 行内与块级 HTML 的安全渲染（脚本/事件不执行、URL 协议白名单） | P0 | E2E | `tests/e2e/inline-html.spec.ts` | 高：XSS 面，必须单测 + E2E 双覆盖；与 B16 同批 | M0 补票 |
| L7 | Emoji 自动补全 | P2 | E2E | `tests/e2e/emoji.spec.ts` | 低 | M3 |
| L8 | 多语言 UI（中/英） | P2 | 单测 | `tests/unit/i18n.test.ts` | 中：文案 key 覆盖与缺省回退 | M3 |
| L9 | 快捷键冲突检测提示 | P2 | 手工 | — | 低 | M3 |
| L10 | 恢复默认设置 | P2 | 单测 | `tests/unit/settings.test.ts` | 低 | M3 |
| L11 | 文档属性/写作目标 | P2 | 手工 | — | 低 | M3 |

## 14. M. 性能、稳定性与平台

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| M1 | 性能门禁：1MB / 2 万行文档输入延迟 p95 <16ms、打开 <1s（spec 决策 9 的 P0 门槛；300ms 为 M2 目标） | P0 | 基准 + 手工 | `tests/perf/typing-latency.test.ts`（护栏）+ 浏览器基准 | 极高：依赖 CM6 视口化与装饰增量化，是架构级约束；真机数字只能用户 Windows 实测 | M1a |
| M2 | 大文档可用性（1MB / 5 万行不卡死） | P1 | 基准 | `tests/perf/large-doc.bench.ts` | 高：插件全量遍历是常见退化源 | M2 |
| M3 | 内存占用（常态 <500MB，10 万行文档 <1GB） | P1 | 基准 + 手工 | `tests/perf/memory.test.ts` | 中高：Electron 多进程口径需固定 | M2 |
| M4 | 长时编辑无泄漏（1 小时不持续增长） | P2 | 基准 | `tests/perf/memory.test.ts` | 高 | M3 |
| M5 | 冷启动时间 <2s | P1 | 手工 | — | 中 | M2 |
| M6 | 多窗口 | P2 | 手工 | — | 中 | M3 |
| M7 | 自动更新（签名、渠道） | out | — | — | 不做：grill 决策 8 明确 out，M2 再议时重新提名 | out（M2 再议） |
| M8 | 崩溃日志与上报 | P2 | 手工 | — | 低 | M3 |
| M9 | 单实例：再次双击/命令行打开文件时聚焦已运行窗口并载入（Windows 单实例锁） | P1 | 单测 + 手工 | `tests/unit/single-instance.test.ts` | 中高：`requestSingleInstanceLock`、文件转发、窗口未就绪时排队 | M2 |
| M10 | Windows 安装包（NSIS x64）与代码签名 | P2 | 手工 | — | 中：容器内不出包，用户在 Windows 上构建；SmartScreen 与签名成本 | M2 |

## 15. N. 其它系统集成

| ID | 能力（Typora 基准行为） | 优先级 | 验收方式 | 自动化落点 | 难点 | 里程碑 |
|---|---|---|---|---|---|---|
| N1 | 命令行打开文件 `md-studio file.md` | P2 | 手工 | — | 低 | M3 |
| N2 | URL scheme `md-studio://` | P2 | 手工 | — | 低 | M3 |
| N3 | 系统深色模式实时跟随 | P1 | E2E | `tests/e2e/theme.spec.ts` | 低 | M2 |
| N4 | 无障碍：键盘可达、屏幕阅读器 | P2 | 手工 | — | 高 | M3 |
| N5 | 输入法候选窗定位正确（微软拼音/搜狗，不遮挡、不跑偏） | P1 | 手工 | — | 中高：CM6 + Electron + Windows IME 时序，只能真机复核 | M2 |
| N6 | 系统菜单 / 右键菜单 | P1 | 手工 | — | 中 | **Wave 1 首批**（原 M2；Lead 提前）。缘由（逐字）：产品当前零 contextmenu 监听、零 Menu.popup（`apps/` `packages/` 全库 grep 为空），剪切/复制/粘贴无右键入口 = 功能缺失而非缺润色；用户 2026-11-14 16:02 拍板纳入，Lead 提前至 Wave 1 首批。四档拆分见 N6a-N6d |
| N6a | 右键·编辑区通用档：撤销/重做、剪切/复制/粘贴（纯文本、保留格式两路）、复制为 Markdown、复制为 HTML、全选、格式子菜单（加粗/斜体/删除线/行内代码/高亮）、段落子菜单（标题 1-6/有序无序列表/任务列表/引用/代码块/表格/公式/分隔线）、插入子菜单（图片/链接/表格/公式/TOC/脚注） | P1 | 手工 + E2E | `tests/e2e/context-menu.spec.ts`（随 M1-1 建） | 中：菜单模型/命令映射 editor-core；复制为 HTML 编排在 apps/desktop，禁 editor-core import export 包；**1.9.0（M1-288）两路粘贴的具体载体**：「粘贴为纯文本」＝命令 `edit.pastePlainText`（`Ctrl-Shift-V`，Typora 同键；菜单路径走 250ms 兜底读宿主剪贴板），「粘贴（保留格式）」＝既有 `pasteHtml` 默认路 | Wave 1 首批（M1-1） |
| N6b | 右键·表格单元格档：上/下插行、左/右插列、删行/删列、左/中/右对齐、删表格 | P1 | 手工 + E2E | `tests/e2e/context-menu.spec.ts`（随 M1-2 建） | 高：markdown-core 表格手术新模块（约 300-400 行，Lead 审定）；手术后光标落新 cell 源码位置，连续插行/列可连续右键 | Wave 1 首批（M1-2，Blocked by M1-1） |
| N6c | 右键·图片档：打开、复制路径、复制图片、在文件夹中显示 | P1 | 手工 | — | 低：走 RendererHost 四方法；Electron-only（复制图片浏览器置灰，不降级伪装） | Wave 1 首批（M1-1） |
| N6d | 右键·链接档：打开、复制链接、编辑、移除 | P1 | 手工 + E2E | `tests/e2e/context-menu.spec.ts`（随 M1-1 建） | 低：打开走 B3/L5 协议白名单 | Wave 1 首批（M1-1） |
| N7 | `.md` 文件关联：安装时注册，双击用 md-studio 打开 | P1 | 手工 | — | 中：安装器写注册表、默认程序冲突、卸载清理 | M2 |
| N8 | 选区文字上方浮动格式工具条（加粗/斜体/链接等） | P2 | 手工 | — | 低：Typora 无此交互；用户 2026-11-14 16:02 提出并同意后置；触发条件 = 用户实际使用右键格式子菜单后仍觉绕，届时单独立票定形态（届时先出形态方案再实现） | 后置（P2 观察项）；状态：未实现 |

## 16. 有意偏差与不做项（v0）

| 项 | 决定 | 理由 |
|---|---|---|
| 云端同步 / 账号 | 不做 | Typora 本身无云同步，不在对标范围 |
| 内置图床服务 | 不做（只做 PicGo 类外接） | 需账号与密钥托管，超出编辑器范围 |
| 复制 Typora 图标/内置主题/代码 | 不做（硬规则） | AGENTS.md 硬规则，资产自研 |
| Typora 专有隐藏标记（如列宽注释）的**写入** | 待定（G3 先只读兼容） | 写入兼容需先做真实文档采样，见风险 R3 |
| macOS / Linux 版本 | **out** | 用户只用 Windows 11；不做跨平台分支，省掉菜单、快捷键、字体、打包的成倍成本 |
| macOS `Cmd` 快捷键、Touch Bar、全屏手势 | **out** | 同上；只实现 Windows 键位 |
| Linux 打包（deb/rpm/AppImage）与文件对话框 | **out** | 同上 |
| macOS 字体渲染与 San Francisco 排版差异 | **out** | 同上；验收只认 Windows 11 + 微软雅黑 |
| 化学式 / 公式编号（`\tag`）/ 交叉引用 | **out** | grill 决策 13：Typora 本身支持有限，语义与导出自研成本高；C4/C5 已标 out |
| PlantUML 等 Typora 未内置的图表扩展 | **out** | grill 决策 13；不扩大图表依赖面 |
| 自动更新（签名、渠道） | **out**（M2 再议） | grill 决策 8；M7 已标 out，需要时重新提名 |
| 兼容 Typora 主题包格式 | **out** | grill 决策 4：只支持自研 `--md-*` 令牌与普通 CSS 文件，不解析 Typora 主题目录结构 |
| 版本历史 / 文件历史 | **out** | grill 决策 14：只做自动保存 + 崩溃恢复 journal，不做版本历史 |

## 16.1 M0-14 端到端验收场景覆盖（must 项对应与缺口）

M0-14 的 8 个浏览器模式场景是 **M0 的退出证据**，不是回归全集：每个场景只证明「跨模块真的接上了」，单模块细节留在各自单测。落点 `tests/e2e/m0-acceptance.spec.ts`；失败留证据由 `tests/playwright.config.ts` 负责（`trace: 'retain-on-failure'` + `screenshot: 'only-on-failure'`，本地 `retries: 0`，不能用 first-retry 取 trace）。

| 场景 | 覆盖的 must（P0） | 同时覆盖的 P1 | 断言要点 |
|---|---|---|---|
| 1 打开工作区 → 文件树 → 混合预览 | A1 混合实时预览、A4 块级渲染 | I7 文件树 | 假目录句柄走完 `choose()`→`scan()`；非 md 被过滤；非活动块里列表定界符不出现 |
| 2 光标进标题回源码、改完再渲染 | A1、A3 行内定界符显隐 | — | `#` 可见/隐藏、编辑后按渲染态重显、文档 round-trip |
| 3 图片与公式渲染 / 活动块回源码 | B4 图片、C1 行内公式 | C2 块级公式 | `naturalWidth > 0`、真 `.katex` 结构、活动块回源码而其它的仍渲染 |
| 4 大纲点击跳转 | H1 大纲 | — | `aria-current`、光标真落该行、编辑区真的滚 |
| 5 多标签内容与光标独立 | A1 | I6 多标签 | 各 tab 的内容/光标/dirty 各自独立，切回不串 |
| 6 自动保存 | I2 自动保存 | — | 停顿后真的交给 `FileService`（浏览器落成下载）+ 状态栏「已自动保存」+ 落盘内容等于正文 |
| 7 导出 HTML | K1 导出 HTML | — | **已移交 M0-28**，本票不假勾（见下①） |
| 8 亮/暗主题切换 | J1 明暗主题 | — | 关键颜色真的变（computed style 不是属性）、正文背景暗一倍以上、编辑区几何不崩 |

**覆盖缺口（写回本文件，不另建基线）**

1. **K1 导出 HTML 在 M0 没有可点的入口**：`packages/export` 的 `exportHtml()` 是纯函数包，`apps/desktop` 里没有 `@md-studio/export` 引用，也没有导出按钮或桥方法（2026-11-12 核实），浏览器模式没有任何用户路径能触发导出。包级证据在 `packages/export/src/export.test.ts`（标题/表格/公式/高亮/零脚本/CSP）。**Chief 2026-11-12 裁定：不推 M1，M0 补真实入口 → 移交 `M0-28`「导出 HTML 入口接线」（写区 `apps/desktop/**`，派 Host）**；理由：M0 退出标准是「日常写作闭环」，用户点不到导出就不算闭环，包级证据不能替产品缺口。M0-28 完成后由 QA 在 `tests/e2e/m0-acceptance.spec.ts` 补场景 7 的真断言（产物含标题/表格/公式/高亮，浏览器模式断言下载内容）。
2. **I2 的「重载后内容仍在」在浏览器模式验不了**：浏览器适配器没有 `FileSystemFileHandle`，`pathHint` 只降级成下载；崩溃恢复 journal 只在 Electron 主进程存在。场景 6 断到「写盘 + 状态栏」，重载/断电容灾由 `tests/unit/*`（journal / autosave / electron-file-service）与 §18 真机清单承担。
3. **M0 其余 must 项不在八场景内，由各自专项覆盖**：B5–B9 语法与表格（`all-syntax.spec.ts` + 单测 + `table-*.spec.ts`）、E1 代码高亮（M0-25 专项 e2e）、B14 脚注（M0-26）、B16/L5 行内与块级 HTML（M0-23）、B18 front matter（M0-19）、H3 TOC（M0-24）。这符合票面「场景包是 M0 验收证据，不是回归全集」的口径，不是漏测。

## 17. 风险与待确认

- **R1（P0 范围，v0.6.2 重算）**：P0 **43 条** = M0 补票 **6** + M1a **34** + M1b **3**（D1/I3/K1，+N5 P1）。比 v0.5 的 37 条多 6 条，全来自决策 18 的 tier 上调；其中 B14/B18/H3 已由 M0-26/M0-19/M0-24 承接，**不再占 M1a 容量**，M1a 仍是原来的 34 条。排票优先保 A1-A3、I1/I2、B9。**风险未消解，需 Chief 在 M1a 开工前确认取舍。**
- **R2（目标用户，已收口）**：画像=技术写作者。C1/G1 升 P0 进 M1a、D1 升 P0 进 M1b、L3 留 P1；见 `docs/spec/wave-0.md` 决策 15-17。
- **R3（Typora 专有语法）**：表格列宽注释、部分 HTML 属性等需要对真实 Typora 文档采样后再定兼容策略，否则「打开别人的稿子就坏」。
- **R4（导出一致性）**：编辑器渲染（CM6 decoration）与导出（remark AST）是两条管线，B11/B9/E6/K1 的验收必须成对，否则预览与导出不一致是必然 bug。
- **R5（手工验收依赖用户）**：Electron 真机项共约 20 条，只能用户执行；QA 提供 checklist，用户不跑就视为未验收——这条不写进票的 DoD 就会被忽略。
- **R6（依赖决策）**：K3 DOCX 是否引入 pandoc、C/D 的 KaTeX/Mermaid 打包方式，需要 ADR；QA 在此只标注验收风险，不给技术选型。
- **R7（spec 与 grill 文字冲突）· 已消解（2026-11-12）**：spec §M1 待排 列表曾同时列「DOCX/ePub」「自动更新」，与决策 3/8 冲突。Architect 已按决策重排：M1 = PDF、图床、自定义 CSS、全文搜索、字数统计等 P1；M2 = DOCX/ePub + NSIS/签名/文件关联；out = 自动更新、版本历史、Typora 主题包格式。矩阵与 spec 现已同口径（F5/J2/H6/K2→M1，K3/K4→M2，M7→out）。

## 18. 待真机复核清单（用户执行，QA 出 checklist）

1. 混合预览在 4K/高 DPI 下的光标与滚动精度。
2. 中文输入法（微软拼音/搜狗）长句组合、候选窗位置。
3. 粘贴微信/QQ/浏览器图片的剪贴板格式差异。
4. PDF 导出的分页、字体、代码块断页。
5. 打印预览效果。
6. 拖拽图片/文件、右键菜单、系统菜单。
7. 关闭未保存提示与崩溃恢复的真实断电/杀进程场景。
8. 明暗主题切换时图片/公式/图表是否同步换肤。
9. 100 页文档滚动与打字手感（主观）。
10. 打开真实 Typora 仓库文档的兼容性（重点看表格与行内 HTML）。
11. **CRLF 与混合换行**：打开、编辑、保存后换行符不被悄悄改成 LF；混合换行保留。
12. **盘符与路径**：`C:\`、`D:\`、含空格/中文/长路径（>260 字符）、UNC 路径打开与保存。
13. **文件锁与占用**：目标文件被 Word/OneDrive 占用时保存失败要有明确提示，不能静默丢稿。
14. **OneDrive 路径**：占位文件（按需下载）打开、保存、冲突提示。
15. **微软拼音 IME**：长句组合、候选窗位置、上屏后光标与装饰位置正确。
16. **微软雅黑字体渲染**：中文标点、粗体/斜体合成、代码字体回退。
17. **任务栏/系统菜单**：窗口标题、最近文件、任务栏跳转列表、右键菜单。

## 19. 变更记录

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-11-12 | v0 | 首版：132 条全量矩阵，P0/P1/P2 分级，验收方式与难点，P0 范围与 M1 容量不一致的风险上报 |
| 2026-11-12 | v0.1 | 目标平台收敛为 Windows 11 x64（mac/Linux 标 out）；性能基线改为 1MB / 2 万行；新增 M9 单实例 / M10 安装包 / N7 文件关联；补 Windows 真机手工清单 |
| 2026-11-12 | v0.2 | 用户画像=技术写作者；C1/G1/D1 升 P0、L3 留 P1；M1 拆 M1a（34 条）/ M1b（K1、I3、D1 + N5）；P0 34→37，P1 62→59；R1/R2 收口 |
| 2026-11-12 | v0.3 | 按第一轮 grill 决策校正分级与里程碑：C4/C5/M7 标 out，§16 补 5 条不做项；F5/J2/H6/K2 对齐 M1，K4 对齐 M2；P2 39→36、out 3；新增 R7（spec 列表与决策文字冲突）；M0-13 文件名口径统一为 `typora-parity.md` |
| 2026-11-12 | v0.4 | R7 消解：spec 的 M1/M2/out 列表已按决策重排（Architect 完成），矩阵与 spec 同口径；分级与计数不变（135 条 / P0 37 / P1 59 / P2 36 / out 3） |
| 2026-11-12 | v0.5 | 补语法渲染基线：新增 §0 前两条（指回 `syntax-coverage.md`、明确「支持」判据）；新增 43 条语法矩阵与 2 份全语法样本（`tests/fixtures/markdown/all-syntax.md`、`all-syntax.min.md`）；8 条语法项实测结论（front matter 破功、代码块无高亮、分隔线无 CSS、引用式链接残留等）记入语法矩阵；分级与计数**不变**（135 条 / P0 37 / P1 59 / P2 36 / out 3），3 处 tier 上调建议待 Chief 拍板 |
| 2026-11-12 | v0.6 | 决策 18 重排 tier：B14 脚注、B16/L5 行内与块级 HTML、B18 front matter、H3 `[TOC]` 上调 P0，新增 B23 行内代码 P0，B21 定义列表 P2→out，新增 D8/D9 旧版 `flow`/`sequence` P2 不排期；B18 与 L6 合并为一条（B16 与 L5 不合并）；计数 135→137（P0 37→43 / P1 59→53 / P2 36→37，out 3→4）；对应 `syntax-coverage.md` v0.2（43 条 = P0 34 / P1 3 / P2 5 / out 1） |
| 2026-11-12 | v0.6.1 | §0 里程碑拆分补算术：写清 **M1a 37 = v0.5 的 34 + B14/B18/H3**、**P0 43 = M1a 37 + M0 补票 3 + M1b 3**；纠正「M1a = 40」的误读（40 会让 43 对不上账）。tier 与条目数不变 |
| 2026-11-12 | v0.6.2 | **账目跟着票走**（Chief 终版口径）：B14/B18/H3 已在 M0-26/M0-19/M0-24 三张 M0 票里实现，§7 表格「里程碑」列三条由 M1a 改 **M0 补票**，§0 对账改为唯一版本 **P0 43 = M0 补票 6 + M1a 34 + M1b 3**（6+34+3=43，逐行重数确认）；R1 同步改为 M1a 仍 34 条、B14/B18/H3 不占 M1a 容量；补「功能层 P0 43 ≠ 语法层 43 条（其中 P0 34）」消歧。tier 一格未动、条目数不变 |
| 2026-11-12 | v0.7 | 新增 §16.1：M0-14 八个浏览器模式验收场景 ↔ must 项对应表，附三处覆盖缺口。其中 K1 导出 HTML 按 Chief 裁定**移交 `M0-28`**（M0 补真实入口，不推 M1）；I2 重载持久化降级到单测 + 真机清单，理由写进票面。分级与计数不变 |
| 2026-11-14 | v0.7.1 | **N6 右键菜单提前 Wave 1 首批 + 四档拆分 + N8 登记（用户 2026-11-14 16:02 拍板、Lead 令；Architect 代记，QA 认领维护）**：N6 里程碑 M2 → Wave 1 首批（缘由逐字入行内），拆 N6a-N6d 四档（编辑区通用 / 表格单元格 / 图片 / 链接，对应票 M1-1 / M1-2）；新增 N8 选区浮动格式工具条（P2 观察项，后置，备注见行内）；F7 并入 N6c、K7 的复制为 Markdown/HTML 提前至 N6a/M1-1（防照旧账重复开票）；计数 137 → 142（P1 53→57、P2 37→38），out 不变。Wave 1 编号口径：功能工作项 M1-x，见 `docs/process-glossary.md` 与 `docs/spec/wave-1.md` |
| 2026-11-14 | v0.7.2 | B16 行新增 P2 观察项（M1-9 视觉存证，QA）：手打行内 HTML 在导出 HTML 中按净化设计转义为文本（`packages/export/src/walk.ts` `case 'html'` → 文本降级 + `HTML_BLOCK_DROPPED` 告警码），编辑态渲染正常、导出侧与编辑器渲染不同构——既有设计、非 M1-9 回归；要不要在导出侧保留 raw HTML 待用户真机反馈再定。tier 与计数不变 |
| 2026-11-22 | v0.8 | 新增 §1.1「设计类改动机读验收段（通用格式）」：照录 Chief 三约束（门只走 token 值／几何／计算样式三类量，快照只留档不作门；每条断言写期望值＋出处；不另立验收体系、映射现有 P0/P1 行），给两段式验收栏格式与机读断言表列头，并登记在途票 M1-155/156（→M10）与 M1-157（→N6＋L2）的机读断言清单。**不新增矩阵行、tier 与计数不变**（142 条 / P0 43 / P1 57 / P2 38 / out 4） |
| 2026-11-22 | v0.8.1 | §1.1 M1-157 的 WCO 行补 **`elementFromPoint` 命中测试**（中心点取 `rect.left + rect.width/2` 等；命中须是按钮或其后代、不是外层 drag 容器）——Chief 令，抓「拖动区盖住按钮→点击无响应」这一真实风险；同时留沿革：「窗口仍可拖动」真实拖动归真机格（容器无 DISPLAY，Chief 已改口以 QA #25180 口径为准）。计数不变 |
| 2026-12-05 | v0.8.2 | **B16 加零属性 `<br>` 窄例外（M1-283）**：共享行内渲染器 `packages/widgets/src/render/inline.ts` 的 `BARE_BR_RE = /^<br\s*\/?>$/i`（大小写不敏感、两处落点）让零属性 `<br>`／`<br/>`／`<br />` 在编辑期与导出期同构出真 `<br>`；带属性形态、`<script>`、块级 html 与 `DROP_HTML_BLOCK`／`HTML_BLOCK_DROPPED` 一字未动。机读转绿：e2e ③ 摘壳后该 spec 7 passed／0 failed、断言一字未改；**待 1.7.1 真机验**（真机还没验，不写「已修复」）。出处 ADR-0010 §修订（M1-283）＋Widgets `f2ae7274`。tier 与计数不变（142 条：P0 43／P1 57／P2 38／out 4） |
| 2026-12-06 | v0.8.3 | **1.9.0 四票回填（QA）**：B19 行上下标改「1.9.0 用户面已落」（M1-287：零键位命令 `format.superscript`／`format.subscript`、装饰 `.cm-md-sup`／`.cm-md-sub`、导出 `.md-sup`／`.md-sub`，机读＝supersub 两侧单测＋e2e 7 腿，真机未验）；A8 行补「粘贴为纯文本」规则与入口（M1-288：`edit.pastePlainText`＝Typora 同键 `Ctrl-Shift-V`，只取 `text/plain` 原文；默认粘贴仍 html→Markdown），**新 spec 5 腿在写、尚未转绿，判读属装置面、待复跑坐实**；N6a 行两路粘贴补具体命令载体。语法层的 TY-10／TY-11／TY-15 同步见 `syntax-coverage.md` v0.4。**不新增矩阵行、tier 与计数不变**（142 条：P0 43／P1 57／P2 38／out 4） |
| 2026-12-06 | v0.8.4 | **A8 机读转绿并订正上一格的误判（QA）**：`tests/e2e/m1-288-paste-plain.spec.ts` **5 passed／0 failed／`RUN_EXIT=0`／11.7s**（真剪贴板装置，真键 `Control+Shift+V`）。两条装置面事实坐实：①v0.8.3 写的「真键在 Chromium 会先发原生 paste-as-plain-text 抢走一次性开关」**不成立**——原生 `paste` 事件照常到达，开关由事件腿消费；上一轮那条红是 QA 断言漏了 `Control+End` 落在文末换行之后的那个 `\n`（期望写成 `甲**粗**`、实测 `甲\n**粗**`），**断言写错、非产品缺陷，产品码一字未动**；②`Ctrl+Shift+V` 在原生层就把非文本载荷剥光（实测 `paste trusted=true types=[] files=0`，同一条剪贴板换 `Ctrl+V` 立刻 `types=["Files"] files=1`），故「plain 腿让路→图片腿接管」在真键路径**不可达**，e2e 的 P4 只钉「不插字／不吞／不报错」，让路机理由 `packages/editor-core/src/paste-plain.test.ts:183` 钉住、图片腿由 `m1-82-paste-image.spec.ts` 钉住。**真机未验**（1.9.0 十三格待回填）。tier 与计数不变（142 条：P0 43／P1 57／P2 38／out 4） |
| 2026-12-06 | v0.8.5 | **1.9.0 真机两个表格缺陷的机读尾账（QA，#W597）**：①**m1-266 点格下跳**（1.9.0 真机 1 号问题）修法 `c3aeb19c` 落地后，`m1-259-table-inline-edit.spec.ts` 的 ⑦／⑦b 两条 `test.fail()` 壳摘除（describe 标题改「（m1-266）」，头注／注释同步），摘壳后与 m1-290 同跑 **11 passed／0 failed／`RUN_EXIT=0`／39.4s**——⑦／⑦b 现为普通用例，G1 行补落点与修法出处；②**m1-290 切 tab 丢末尾输入**（1.9.0 真机 2 号问题，P0 数据丢失）修法 `9d1d0460`（focusout 提交点＋document 级 mousedown 守卫），新增 `tests/e2e/m1-290-cell-edit-tab-switch.spec.ts` 两条：主腿＝第 9 行格内真键打字、不按 Enter／Tab 直接点标签条切走再切回、doc 里字必须在（**临时回退 `9d1d0460^` 的 `table-edit.ts` 取得真红：`1 failed／1 passed`、`RUN_EXIT=1`、失败签名「M1-290：切回后第 9 行刚打的字必须还在 doc 里」，跑后已复原、sha 与 HEAD blob 同值）；对照腿＝没改字就切走 doc 一字不动。登记面 495/117 → **497/118**（`LIST_EXIT=0`），G5 行补落点与修法出处。**两件均只到机读绿，真机未验**——验收清单 `tests/manual/1.9.1-acceptance.md` 两格，不许写「产品面已修好」。tier 与计数不变（142 条：P0 43／P1 57／P2 38／out 4） |
