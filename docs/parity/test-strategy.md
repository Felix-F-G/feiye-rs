# 测试策略 v0.3

| 项 | 值 |
|---|---|
| 版本 | v0.3（2026-11-12 补全语法矩阵的测试映射） |
| 负责人 | QA |
| 更新日期 | 2026-11-12 |
| 适用范围 | md-studio 全仓（Electron + CM6），目标平台 Windows 11 x64 |
| 关联 | `docs/parity/typora-parity.md`、`docs/parity/syntax-coverage.md`、`AGENTS.md` |
| 状态 | 骨架期策略：脚手架落地时按本文档搭 `tests/`，票的验收标准引用本文档的分层与门槛 |

## 0. 一页结论

- **三层，不相邻层不互相替代**：纯函数单测（markdown-core / host 逻辑）→ CM6 行为测（jsdom + EditorView）→ Playwright 浏览器模式 E2E。Electron 原生能力只能手工。
- **数字门槛（P0 门禁）**：**1MB / 2 万行**文档输入延迟 **p95 < 16ms**、打开 **< 1s**（spec 决策 9）；另设 p99 < 32ms、查找 < 100ms、常态内存 < 500MB。打开 **300ms 是 M2 目标**，不是 P0 门槛。真机数字以用户 Windows 11 实测为准。
- **node 侧 perf 只是回归护栏**：测「事务 + 增量解析」，无布局/无视口化，不能冒充真机 P95；门槛留一个数量级余量，只拦数量级退化。
- **渲染层必须能在浏览器独立启动**，这是 E2E 的前置架构约束；渲染层与 Electron 的边界（`window.api`）需要 mock 契约，不然 E2E 只能测纯前端玩具。
- **覆盖率只在包级设门槛**：markdown-core ≥ 90% 分支，editor-core ≥ 80%，host/export ≥ 85%；全仓不设总覆盖率门槛（会诱导垃圾测试）。
- **性能分两档，数字不混用**：node 护栏 `tests/perf/typing-latency.test.ts`（毫秒级）进默认 `pnpm test`，只拦数量级退化；浏览器基准与 Windows 真机手感另跑（`pnpm test:perf` / 用户手工）。node 的 p95 不是真机 P95，报告里必须分开写。
- **E2E 只测用户可见行为**，选择器靠 `data-testid` / role，禁止层级 CSS；禁用 sleep，统一 `expect.poll`。
- **每票双轴 review（Standards × Spec）由 QA 执行**，两轴独立、不合并、不给单一总评；结论只允许「通过 / 有条件通过（列条件）/ 打回（列必改项）」。

## 1. 分层：什么在哪里测

| 层 | 运行环境 | 能测什么 | 测不了什么 | 归属 |
|---|---|---|---|---|
| L1 纯函数单测 | Vitest，node | 解析/AST、大纲、TOC、slug、字数、front matter、表格源码读写、搜索索引、自动保存决策、编码、设置迁移 | DOM、CM6 渲染、文件系统真实 IO | `packages/*/test/*.test.ts` + `tests/unit/` |
| L2 CM6 行为测 | Vitest + jsdom + `EditorView` | decoration 后的可见文本、widget DOM、选区、事务、插件生命周期、撤销 | 真实布局/坐标/滚动/IME/粘贴权限/滚动手感 | `packages/editor-core/test/*.test.ts`，helper 在 `tests/helpers/` |
| L3 E2E | Playwright（Chromium，浏览器模式跑 Vite dev server） | 端到端用户路径、跨模块集成、真实 DOM 布局与点击、主题、导出下载、持久化 | Electron 文件对话框、系统菜单、PDF/打印、拼写检查、输入法候选窗 | `tests/e2e/` |
| L4 基准 | Vitest（node 护栏）/ Playwright（浏览器）+ `performance.now` | 输入延迟、打开耗时、查找耗时、内存 | 真实 Windows 输入法/字体/GPU 下的手感 | `tests/perf/` |
| L5 手工 | 用户真机 | Electron 原生能力、输入法、打印、多窗口、更新 | —（不可自动化，环境无 DISPLAY） | `docs/parity/typora-parity.md` §18 |

**规则**

1. 一个行为只在一层做**主断言**，其他层最多做冒烟；同一断言在 3 层重复维护是负债。
2. 能 L1 的不上 L2，能 L2 的不上 L3。L3 用例只留「跨模块 + 只有真实浏览器才成立」的路径。
3. 任何「只能手工」的条目必须在票的验收标准里写清「手工验收人：用户」，否则不算完成（否则会被默默跳过）。
4. 测试只打公共接口：包的 `src/index.ts` 导出、CM6 的 `EditorView`/`EditorState`、应用的用户可见 DOM。禁止 import 内部实现文件、禁止断言私有函数调用次数。

## 2. L1：纯函数单测边界（markdown-core 为主）

### 2.1 必须单测的清单

| 模块 | 必须覆盖的行为 | 备注 |
|---|---|---|
| 解析/词法 | 每个 P0 语法块的边界与嵌套（标题、列表、引用、代码块、表格、任务列表、转义、硬换行） | 用 fixture 文件 + 字面量期望，不用快照兜底 |
| 源位置映射 | 每个节点/行内元素的源码起止 offset | 混合预览与表格编辑的根；错 1 个字符就是光标漂移 |
| 大纲 | 标题提取、层级、跳级标题、重复标题、代码块内的 `#` 不算标题 | |
| TOC | `[toc]` 生成顺序、锚点唯一性、中文/重复标题 slug | slug 规则先定死并写入验收 |
| 表格源码读写 | 单元格增删、对齐、转义竖线、紧凑/宽松、越界操作 | 纯字符串变换，最适合单测 |
| 字数统计 | CJK 字、英文词、标点、代码块是否计入、选区统计 | 口径必须固定，否则每次争议 |
| front matter | YAML/TOML/JSON 识别、失败降级、源码保留 | |
| 自动保存决策 | 脏判定、debounce 计时、写失败重试、原子写顺序 | 用假时钟（`vi.useFakeTimers`）与内存 fs |
| 崩溃恢复 | 草稿写入时机、启动恢复、恢复后与原文件冲突处理 | |
| 路径解析 | 相对文档目录、`..`、URL 编码；**Windows 表驱动**：盘符、UNC、反斜杠、保留名（CON/PRN）、`\\?\` 长路径、大小写不敏感 | 纯函数；禁止 POSIX 假设，测试跑在 Windows 语义下 |
| 搜索索引 | 命中偏移、大小写、正则、跨行、增量更新 | |
| 编码/换行 | BOM、CRLF/LF 保持、非法 UTF-8 降级 | |
| 设置 | schema 默认值、迁移、非法值回退 | |

### 2.2 不放进 L1 的

- 任何依赖 DOM 测量的逻辑（高度、坐标、滚动）→ L2/L3。
- 渲染结果的像素/样式 → L3 + 手工视觉验收。
- 导出 PDF 的排版结果 → 只能手工（结构可 L1 断言）。

### 2.3 测试写法硬规则

- **期望值必须独立来源**：手写字面量、外部 fixture、规范条文。禁止 `expect(f(x)).toBe(同样算法再算一遍)` 的同义反复（见 `tdd/tests.md`）。
- 一个测试一个行为；测试名用用户语言：「标题层级正确」「删除线不吞相邻文本」，禁止 `test('works')`。
- 禁止 mock 内部协作方；只 mock 系统边界（文件系统、时间、`window.api`）。
- fixture 放 `tests/fixtures/markdown/`，命名 `<feature>-<case>.md`；每个 fixture 顶部用 HTML 注释写「期望行为」。
- 属性测试（fast-check）只在「解析器不得崩、不得丢字符」这类不变量上用，P2 再引入，v0 不引依赖。

### 2.4 全语法矩阵的纯函数落点（对应 `syntax-coverage.md`）

矩阵里「验收 = 单测 + E2E」的条目，单测部分必须先在 `markdown-core` 钉住语义，E2E 只钉渲染。最小集合：

| 语法条目 | 纯函数单测内容 | 不测什么 |
|---|---|---|
| CB-3 软换行 / CB-4 硬换行 | 段落内 `\n` → 导出 HTML 为空格；`  \n` / `\\\n` → `<br>`；行尾空白在被删除后语义回到软换行 | 像素间距 |
| CB-8 紧凑/宽松列表 | 列表项间空行 → `loose=true`；每个 item 的 `loose` 标志 | 具体间距值 |
| CB-14 引用定义 | `[id]: url "title"` → 定义表；重复定义取第一条；大小写/空白归一 | DOM |
| CI-4 / CI-10 引用式链接与图片 | `[t][id]` / `[id][]` / `[id]` / `![a][id]` 解析出 url/title；未定义时降级为文本 | 点击跳转 |
| CI-7 转义 / CI-8 实体 | `\*` → `*`；`&amp;` → `&`；`&#x1F600;` → 😀；转义后的字符不再参与定界符解析 | 渲染样式 |
| TY-8 front matter | 文首 `---` 区块识别；缺闭合 / 非法 YAML 时安全降级为正文；EOF 前 `---` 不算 front matter | 折叠 UI |
| TY-6 脚注 | 引用编号按出现顺序；重复引用复用编号；未定义引用降级文本；定义区排序 | 上标样式 |
| TY-9/10/11 高亮/上下标 | 自定义行内扫描：`==x==`、`^x^`、`~x~` 的起止 offset；`~~` 优先判删除线，`~` 单符判下标 | 颜色 |
| GF-2 任务列表 | `- [x]` / `[ ]` / `[X]` → checked 布尔 + 标记 offset（写回时要改这一处） | checkbox 交互 |
| GF-4 扩展自动链接 | 裸 URL/www/邮箱识别；行内代码与代码块内不识别；末尾标点剥离 | 链接样式 |
| E1 代码高亮 token | info string → 语言 id 的映射表（`js`/`ts`/`python`/`mermaid`/`flow`…）；未知语言回退 plain | 颜色与增量 |

原则：**语义在 L1 钉死，渲染在 L3 断言**。同一个行为不要在两处各写一套期望（会漂移）。

## 3. L2：CM6 扩展怎么测（jsdom）

### 3.1 基本模式

```ts
// tests/helpers/editor.ts（计划）
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'

export function createEditor(doc: string, extensions = []) {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent: document.body,
  })
  return {
    view,
    setSelection(from: number, to = from) {
      view.dispatch({ selection: { anchor: from, head: to } })
    },
    type(text: string) {
      view.dispatch(view.state.replaceSelection(text))
    },
    visibleText() {
      return view.dom.textContent ?? ''
    },
    destroy: () => view.destroy(),
  }
}
```

- 断言对象：`view.dom.textContent`（用户看到什么）、widget 的标签/属性、`view.state.selection`、`view.state.doc.toString()`。
- 装饰断言默认**不直接读 ranges**；只有当行为本身是「定界符在某位置隐藏/显示」且 DOM 文本无法表达时，才白盒断言 decoration 集合，并在测试名标 `[deco]`，限制在 3-5 个用例内。
- ViewPlugin 测法：dispatch 事务 → `await new Promise(requestAnimationFrame)` 或 `view.requestMeasure()` → 断言。禁止测插件内部字段。
- 每个用例 `afterEach` 销毁 view，防止 DOM 泄漏与插件残留。
- jsdom 里 `getBoundingClientRect` 全 0、无布局、无滚动、无 `InputEvent`/剪贴板权限：**凡是读坐标或依赖真实输入的用例一律不在 L2 写**。

### 3.2 L2 必测与不测

| 必测（L2） | 不测（转 L3 / 手工） |
|---|---|
| 光标在块内/块外时 decoration 的切换（可见文本变化） | 鼠标点击坐标是否精准（A2） |
| 输入闭合 `**` 后文本变化、undo 后还原（A5/A6） | 中文 IME 组合过程（A9，必须真机） |
| 选区跨块时降级为源码（A7） | 粘贴系统剪贴板（A8，用 `ClipboardEvent` 模拟只能测一半） |
| 插件随 doc 变化增量更新、卸载清理 | 滚动性能、widget 高度测量 |
| 主题 class 注入与切换 | 实际视觉样式 |

### 3.3 覆盖建议

- `editor-core` 分支覆盖率 ≥ 80%，排除纯样式常量与 widget 渲染胶水（在 coverage exclude 里显式列出，不许靠 ignore 注释堆）。
- 每个 ViewPlugin 至少一个「创建 → 更新 → 销毁」生命周期用例，防泄漏。

## 4. L3：Playwright 浏览器模式 E2E 计划

### 4.1 前置约束（必须由 Host/Core 保证）

1. 渲染层能独立在浏览器跑（Vite dev server + `window.api` 可注入 mock），不 import Electron 模块。
2. `window.api` 的接口契约固定（打开/保存/读文件/写文件/对话框），E2E 用 `page.addInitScript` 注入内存实现。
3. 关键节点带 `data-testid`：编辑器容器、大纲项、标签页、查找框、导出按钮、状态栏。命名 `md-<区域>-<元素>`。
4. `playwright.config.ts` 由 Host 在脚手架票里加（依赖 `@playwright/test`），配置按 §4.2。

### 4.2 配置要点（`playwright.config.ts`）

- `projects`: 仅 `chromium`（desktop 1440×900），**只在 Windows 11 上跑**（本地或 CI `windows-latest`）；不建 macOS/Linux job。深色主题用单独 project 或用例内切换，不复制一套。
- `webServer`: `pnpm --filter @md-studio/desktop dev` 或专用 `vite --port 5174`，`reuseExistingServer: !process.env.CI`。
- `retries: process.env.CI ? 1 : 0`（不掩盖 flaky，flaky 要修）。
- `trace: 'on-first-retry'`, `video: 'off'`, `screenshot: 'only-on-failure'`。
- 全局 `reducedMotion: 'reduce'`，统一禁用动画；固定 `locale: 'zh-CN'`、`timezoneId: 'Asia/Shanghai'`、`deviceScaleFactor: 1`。
- 高 DPI（125%/150%/200%）与字体渲染无法用 `deviceScaleFactor: 1` 覆盖，列入手工验收（parity §18）。
- **宽度相关验收项的断言口径（0.8.1 起，Chief 令 2026-11-17，M1-79 根因）**：凡按宽度断言的验收（按钮收纳进 ⋯更多、溢出折行、minWidth 行为），断言必须用**最不利字体度量**驱动——每字按 14px CSS 计，**不许出现容器实测像素值**。根因：容器 Noto 每字 ~8px、真机 ~13px，`minWidth: 720` 下 7 颗按钮全放得下，「拖窄让导出 PDF 收进 ⋯更多」的验收在真机根本不可执行（该验收设计错误归 Lead，M1-79 票尾记，QA 不背）。改旧断言只许改写不许删，改完拿旧布局做负控必须红。
- 每个用例独立 `context`（storage 清理）；文件系统一律 mock，禁止 E2E 写真实用户目录。

### 4.3 P0 关键路径用例（首批 13 条）

| # | 场景 | 主断言 | 关联条目 |
|---|---|---|---|
| E2E-01 | 打开示例文档，混合预览成立 | 首屏可见渲染态标题；光标行显示源码 | A1、A4、B1 |
| E2E-02 | 在渲染态输入文字 | 文档内容变化、光标位置正确、无字符吞掉 | A1、A5 |
| E2E-03 | 上下移动光标穿过渲染块 | 光标不跳、选区一致 | A2 |
| E2E-04 | 输入 `**粗体**` 后离开 | 显示为粗体；进入时显示源码 | A3、A5、B2 |
| E2E-05 | 撤销/重做 | 文本与渲染态回到对应状态 | A6 |
| E2E-06 | 列表续行与 Enter | 新项自动生成、空项退出列表 | A5、B5 |
| E2E-07 | 表格渲染与 Tab 导航 | 单元格内容正确、Tab 移动 | B9、G1 |
| E2E-08 | 大纲跳转 | 点击标题滚动到对应块 | H1 |
| E2E-09 | 查找与替换 | 命中数正确、替换后文本正确 | H2 |
| E2E-10 | 保存 → 重新打开 | 内容一致、无格式漂移（CRLF/尾随空格） | I1、I2、B11 |
| E2E-11 | 导出 HTML | 下载文件存在、标题 id 与大纲一致 | K1、H4 |
| E2E-12 | 主题切换 | 明暗切换后文本/代码块颜色变量变化 | J1 |
| E2E-13 | 行内公式渲染与切源码 | `$x^2$` 渲染为 KaTeX；光标进入显示源码；错误语法降级原文不崩行 | C1 |

第二批（M1b/M2）：Mermaid（D1，M1b）、图片粘贴（F1，M1a 补测）、标签页、TOC、快速打开、全局搜索。

### 4.3.1 延后到 M0-14 的真浏览器用例

这里每行都是「判据已由更低层锁住、真浏览器只做补证」的场景，M0-14 开工时收进场景包，不占前面 13 条的名额。

| # | 场景 | 主断言 | 关联条目 | 低层已有判据 |
|---|---|---|---|---|
| E2E-14 | 表格内 Enter 不插续行标记 | `> \| c \| d \|` 末行、`- \| a \| b \|` 末行按 Enter：不出现 `\n> `、不加行首缩进、表格不被拆开 | B9、G1 | M0-12 两条 jsdom 真 keydown 单测（`shortcuts.test.ts`「表格里的 Enter 不归续行」：`defaultPrevented === false` 且文档不变）；本行只补真浏览器证据 |

表格 Enter 本体（换格、行尾插行）归 M0-2，不在本行范围内。

### 4.4 稳定性规则

- 禁止 `waitForTimeout`；用 `expect.poll` / 等待可见状态 / 等待 `data-busy` 消失。
- 自动保存有 debounce：测试里通过注入假时钟或等待明确的「已保存」状态，不猜时间。
- 网络/文件全部 mock；任何真实外部依赖都会让 E2E 变成 flaky 制造机。
- flaky 用例立即标 `test.fixme` + 写票，不允许「加重试让它绿」。

### 4.5 全语法矩阵的 E2E 用例表（`syntax-coverage.md` 落地）

**渲染断言配方**（统一写法，避免每人对「渲染成功」理解不同）：载入 `tests/fixtures/markdown/all-syntax.min.md` 或单条构造，光标置于文首让构造块非活动，然后：

1. `expect(content).not.toContainText(定界符)` —— 源码标记不可见；
2. `expect(content.locator(选择器)).toBeVisible()` —— 对应 DOM 存在（`.cm-md-h1` / `.cm-md-strike` / `.md-table` / `.katex` / `svg` / `img` / checkbox…）；
3. 交互类（链接、任务框、TOC、脚注）再点一次，断言副作用（`data-href`、源码写回、滚动位置）。

| # | 语法条目 | 主断言 | 前置 |
|---|---|---|---|
| E2E-S01 | CB-1/2 标题 | ATX 与 Setext 的 `#`、`===` 都不可见，`.cm-md-h1` 存在 | 无 |
| E2E-S02 | CB-3/4 换行 | 行尾两空格与 `\` 不可见；硬换行有 `<br>` 级分隔 | 无 |
| E2E-S03 | CB-5 引用 | `>` 不可见；嵌套缩进递增 | 无 |
| E2E-S04 | CB-6/7/9 列表 | 标记符不可见、项目符号/编号存在、`cm-md-li--2` 缩进生效 | 无 |
| E2E-S05 | CB-10/11 + TY-13 代码块 | 围栏不可见、有高亮 span、语言胶囊正确 | 高亮实现后 |
| E2E-S06 | CB-12 分隔线 | `---` 不可见，且有可见横线（高度/边框断言） | 无 |
| E2E-S07 | CB-13/CI-6/TY-15 HTML | 标签与注释不可见、`details` 可展开、脚本不执行 | 无 |
| E2E-S08 | CI-1/2/3/9 行内 | 定界符不可见、粗斜体/代码/链接样式存在 | 无 |
| E2E-S09 | CI-4/5/10 + CB-14 | `[id]` 与定义行不可见、`data-href` 有值 | 无 |
| E2E-S10 | CI-7/8 转义与实体 | `\*` 显示为 `*`、`&amp;` 显示为 `&` | 无 |
| E2E-S11 | GF-1/2/3 | 表格对齐类正确；checkbox 存在且可切换并写回 `[x]`；删除线有 `line-through` | 无 |
| E2E-S12 | TY-1/2 数学 | KaTeX 渲染、错误语法降级原文不崩行 | 无 |
| E2E-S13 | TY-3/4/5 图表 | mermaid `svg` + `data-md-state="ready"`；`flow`/`sequence` 渲染或按裁定降级 | mermaid 已绿 |
| E2E-S14 | TY-6/7 脚注与 TOC | 上标编号可点击、文末生成脚注区；`[TOC]` 生成目录且点击滚动 | 无 |
| E2E-S15 | TY-8 front matter | 文首 `---` 与 key 不进入正文排版，无 Setext 标题 | 无 |

这 15 条按矩阵优先级排序接入：E2E-S01/S02/S03/S04/S06/S08/S09/S10/S11/S12 对应当前 P0，先于 M1a 验收；S05（高亮）随 E1。

**2026-11-12 更新（矩阵 v0.2 / decision 18 之后）**：S07（HTML）、S14（脚注 + TOC）、S15（front matter）**已是 P0 在办**，不再等裁定；它们的验收前置是 M0-20 / M1a 对应票。

**绊线翻绿谁删那行（2026-11-12 Chief 定）**：`tests/**` 是 QA 写区，**实现票的 owner 不许碰绊线与断言**。流程固定为：实现票交付 → QA 收到交付报告 → QA 删掉对应 `test.fail(true, …)` 那一行（断言本体不动）→ 重跑 `pnpm e2e` 绿 → 报 Lead。理由：改实现的人同时改断言就没有第三方判据了。

**已落地（M0-26）**：脚注四条绊线——编号排序 / 定义收集 / 文末脚注区落在 `tests/e2e/footnotes.spec.ts`（3 条 `test.fail`），导出同步落在 `tests/unit/footnotes-export.test.ts`（1 条 `it.fails`，纯函数不进 E2E）。对应 E2E-S14 的脚注一半（`[TOC]` 一半仍归 M0-24）。前三条依赖 M0-21 的定义索引；翻绿后同样由 QA 删 `.fail` 壳、断言不动。

**已落地**：S1 批次（S02 / S03 / S04 / S06 + 围栏 + Setext）落在 `tests/e2e/block-markers.spec.ts`（6 条），统一用 `test.fail()` 记「预期失败」——现在 `✘` 但不阻断门禁，实现（M0-17 / M0-18）落地后自动变成「expected to fail, but passed」并使门禁红，逼着删掉 `test.fail` 那一行。理由与取舍表见 `tests/e2e/README.md`「S1 绊线」。**不要**改成 `fixme`/`skip`：那会破坏「e2e 集合内 0 skipped」的验收口径。

### 4.6 产物腿：被测物＝build 产物（M1-154，2026-11-22 QA 定稿；判据单源另见 `m1-154-artifact-e2e-criteria.md`）

§4 以上全部是 **dev 腿**（Vite dev server + 源码树）。dev 腿全绿**不证明 prod 装配面活**（M1-64 先例：worker 腿 prod 即死、每键静默落同步兜底，dev 全绿照样绿）。M1-154 因此新增产物腿：

- **被测物**：`apps/desktop/out/renderer`（`index.html` ＋ `assets/**/*.{js,css}` 全量，现树 410 件；与 asar 内那份同字节）。
- **硬门（valid 四条同口径）**：① 冻结 index＋全量 asset sha；② **HTTP GET** 取 served index，sha 与冻结一致（不许读磁盘冒充）；③ 全量 asset 逐个 GET 比 sha，`校验数==磁盘数>0`；④ 服务身份（端口 LISTEN＋命令行非 vite dev＋服务目录＝`out/renderer`）。不符整轮红。
- **反向 dev 断言**：`GET /@vite/client` 必须 404；served index 不含 `@vite/client` 且含 `./assets/<name>-<hash8>.js`；入口 JS 无 `import.meta.hot`／`createHotContext`。
- **桥在产物里也在**：`isE2E()` 是运行时 `?e2e=1`，不是 `import.meta.env.DEV` —— 产物腿能跑全量用例，不需要第二个 build 变体；但 M1-152 §4-5「不带 `?e2e=1` 不挂桥」在产物腿仍是硬断言。
- **端口与跑道**：产物腿独立端口 `4183`，dev 腿仍 4173；同锁单跑道，跑批纪律（持锁、EXIT 落文件、端口验空、报收集数）一条不减。
- **L1 面**：身份判定抽纯函数（manifest 解析／sha 比对／dev 特征检测／计数一致性）先红后绿，含 §5 注入自证（dev 冒充、删一件、改 index 一字节）三条都能红。
- **Host 腿**：CI 里 build → 静态服务 `out/renderer` → 产物腿 e2e → 报 `ARTIFACT_IDENTITY` 与收集数；该 job 不许跑 `pnpm e2e`。

## 5. L4：性能基准与门槛

### 5.1 门槛表（P0 门禁）

| 指标 | 门槛 | 测量 | 失败处理 |
|---|---|---|---|
| 输入延迟（1MB / 2 万行 doc，光标在文中） | **p95 < 16ms**，p99 < 32ms | Playwright Chromium：`performance.now()` 包住 `dispatch` + 等一帧；样本 200 次击键、预热 20 次 | 挂 CI；超 20% 基线也挂 |
| 打开耗时（1MB / 2 万行） | **< 1s**（P0；300ms 为 M2 目标） | `EditorState.create` + 首次 `requestMeasure` 完成 | P0 挂 CI；300ms 目标 nightly 报告 |
| 查找（2 万行，全文） | < 100ms | `performance.now()` 包住 search | 同上 |
| 滚动 | 60fps（无 > 32ms 长帧） | Playwright trace/PerformanceObserver 长任务 | 报告，不硬挂早期 |
| 内存（10 万行文档） | < 1GB；常态 < 500MB | `performance.memory`（仅 Chromium）或 Electron 手工 | 报告 + 手工 |
| 冷启动 | < 2s | 手工计时 | 手工 |
| node 护栏（事务 + 增量解析） | p95 < 16ms / p99 < 32ms；当前实测 p95 ≈0.5ms（约 30× 余量）。**只拦数量级退化，不是真机 P95** | `tests/perf/typing-latency.test.ts`，默认 `pnpm test` 也跑 | 挂 CI（p95 > 16ms 视为数量级退化，先查增量解析/事务） |
| Windows 11 真机输入延迟 | p95 < 16ms | 用户真机：1MB fixture + 打字计时/录屏，QA 记录 | 手工验收，见 parity §18 第 9 条 |
| Enter 续行路径（1 万行 doc，光标在表格/列表内） | 与「输入延迟」同门槛：p95 < 16ms | `performance.now()` 包住一次 `Enter` keydown → 一次事务提交 + 一帧；样本 100 次，分别测「表格内」「列表内」「引用内」三处 | 超门槛先查 `continueMarkup` 里的 `inTable`：它走 `parseDocument` 全量解析，缓存键是整份 doc，回车后必然 miss（M0-12 增量修复引入，2026-11-12 记入） |

> 口径说明：按 `docs/spec/wave-0.md` 决策 9，P0 门槛是 **1MB / 2 万行、输入 p95<16ms、打开<1s、常驻<500MB**；W0-5 票里的「1 万行 / <300ms」是旧值，已按决策 9 更正。**300ms 打开时间降为 M2 目标**，达标则报告，不阻塞 M1。

### 5.2 方法

- 文档来源：`tests/perf/generate-doc.ts` 生成确定性 **2 万行 / 约 1MB**（禁止提交大文件）。
- 输入模拟：真实 dispatch 事务（含 syntax tree 更新），不是直接改 doc 字符串。
- 报告 **p50/p95/p99**，不只平均值；同时记录机器无关的相对基线。
- 基线文件 `tests/perf/baseline.json`（每次发版手写更新需 review）。
- `typing-latency.test.ts` 是 node 护栏，默认 `pnpm test` 也跑（毫秒级、余量足够）；`pnpm test:perf` 只用于单独观察数字。浏览器性能用例另跑，不混进门禁。
- **判线尺分三把，数字不混用（M0-36 起）**：① jsdom/field 尺 `tests/perf/field-keystroke.perf.test.ts`（`PERF=1` 门控，量 StateField 链，纯逻辑基线）；② 浏览器 **dev** 尺（4174 的 webServer 是 `vite.preview.config.mts` = dev build，jsxDEV 等全在，留作护栏）；③ **prod 判线尺 `tests/perf/prod-latency.mjs`**——静态服务 `apps/desktop/out/renderer`（`pnpm build` 产物）于 4199、走 `?e2e=1` 桥（查询参数门控，prod 也挂），手动 `node` 跑、**不进 `pnpm e2e` / vitest 计数**。性能判线（如 M0-36 首帧 ≤100ms）**只看 prod**；报数必须带构建 provenance（`out/renderer` 是哪个 HEAD 构建的）。③ 与 ① 同 fixture（10,000 行 / 2,500 标题，同 `bigDoc` 形状），改一处改两处。
- **测量凭证纪律（M1-26 冻结数字，Chief 令 2026-11-15）**：探针轮次的 stdout 未落盘＝细表作废，仅存的汇总读数只作**互证**、不作定门测量凭证。实例：paste-trigger 探针的「打开冻结 41.9s @ dpr1.25（longtask 41,786ms）」来自 stdout-only 一轮、终批细表未落盘，只与 sametabs（28–41s）互证；大文档打开/激活冻结的定门测量以 **47KB / 约 3 千行用户真实规模重放**为准（重放探针跑完即删，输出只写 /tmp）。
- **读数判定口径（M1-85 测量口径升级③，Chief 裁定 2026-11-17）**：性能红线**单跑读数不定生死**——判红判绿凭**同树（同 HEAD 同 bundle）≥3 跑**，报**中位数＋极差**；区间跨线判「**骑线**」，不判红不判绿，强制立优化票（先例：M1-85 47k typing 改前 32.7／改后中位 33.0、极差 1.2–1.7ms，贴 33ms 门线＝骑线，非回归）。门线不因骑线放宽或收紧；「门内收紧线」（M1-89：47k p50 ≤30／p95 ≤45）是余量目标、不代门线。跑次噪声大于超线幅度时不开实现笔（先例 M1-16：极差 0.51 > 超线幅度 +2.7%，收口留档不判达标）。
- **用户真实规模重放实测（2026-11-15，队列位④）**：46,066B / 2,963 行结构真实文档（标题层级+表格+代码块+行内/块公式），**打开即主线程冻结**——bridge 载入同步段 339ms 正常返回（以 tee 日志为准），随后 60s 取回轮询 6 次尝试全部无回话（单次 10s 竞速全断）、settle 再等 120s 仍无回话、页内心跳日志都取不回，冻结持续到 15min 测试超时强杀；「三页同内容粘贴/切换」因打开步未完成未测到。探针临时件已删；量法：长容忍轮询（60s 预算、逐次 10s 竞速、往返计时）+ 页内 PerformanceObserver longtask + 500ms 心跳停摆，共享 `loadMarkdown` 的 5s poll 在此场景只够「红」、量不出全貌。
- **归因口径（Chief 修正 2026-11-15，取代「排除探针与环境因素、属规模质变」初判）**：301 行 small 对照（切换 15 次全 <1s、longtask max 93ms、零心跳停摆）跑在低负载时段，full 轮跑批窗 loadavg 1/5/15min≈9.8/10.4/10.65——两次不在同一负载下，**不可比，「规模质变」不作定案**；归因待两条线定：Core 计数探针曲线（viewport↔全量重建反馈环假设：viewport 帧被判 fullRebuild→全篇重建→高度变化→再触发）+ QA 对照臂（①loadavg<2 单 tab 同规模重放，定「规模」vs「多 tab 并发装饰叠加」；②同规模关 widget 装饰臂，定「装饰层」vs「解析层」）。结果三走法（低负载单 tab 仍冻死→门内前置 / 低负载慢但不冻→维持不占门 / 单 tab 正常三 tab 冻→归并发装饰线）按 Chief 2026-11-15 口径落。
- **证据留痕（2026-11-15）**：本轮唯一幸存细表 = tee 日志 `/tmp/m1-26-replay-full-0423.log`（4,147B / 64 行，sha256 `ee191d36dadb05b0382011c8f2d40dffdf812700513fdc85347c8b7b2521ce88`，已双副本）；trace.zip + error-context 在收尾清理 test-results 时未先搬家而丢失，心跳逐 tick 细表随之损失（清理者 QA 本人，非外力）。
- **探针跑批纪律（群规第 8/9 条，2026-11-15，源起 03:59:38 留档图覆盖）**：① 跑批必须**显式指定 spec 路径或 grep 过滤**，禁止裸跑扫全目录——playwright 启动即收集全部匹配 spec，裸跑会把盘上他人在途探针一起收集执行（实例：冻结测量轮裸跑扫入 `_probe-m1-23-widgets-visual`，覆盖 `themes/screenshots/` 已入库四图，按复跑取证结案、零损失）；② 探针产物**只写 /tmp**，仓库留档目录（`themes/screenshots/`、`release/`）只能由「入库那一笔」写；③ 探针跑完即删、删后群内报一句，关票前盘上 `_probe-` 件清零；④ 收尾清理前先把产物（trace/error-context/tee 日志）搬去 /tmp 并留 sha——04:40 实证先清后搬导致 trace 丢失。
- **先测后改**：性能回归按 `diagnosing-bugs` 的 perf 分支，先建立基线，再 bisect。
- 任何「为了过门槛」而绕过真实路径（例如预计算、短路装饰）视为作弊，review 直接打回。

### 5.3 验收判据 → 跑批读数接口（v1.1，QA 定稿 2026-11-19；Runner 交读数、QA 判定）

分工：**判据文本**（判据式、阈值、腿口径）由 QA 写在票面/手册里，一个判据只有一处真相；**跑批执行与读数**归 Runner（`tests/perf/**` 写区，Chief 2026-11-19 分工令）；QA 只据机读读数判「过／不过／作废」，不凭聊天里的口述数字或截图。判据定稿后不再随读数改，读数不达标就报不达标。

**读数格式**：每个探针收尾打**一条**机读行 `QA-READOUT {json}`（历史探针保留各自 TAG——`M1-56-RESULT`／`M1-89-RESULT`／`ROW-VERDICT`／`SUMMARY` 等；新探针一律 `QA-READOUT`，一轮多判据就多行）。下列字段**缺一即 `invalid`**：

> **v1.1 两条追加（2026-11-19，Runner 起步口径）**：① **旧 TAG 一律保留、一条不删**，`QA-READOUT` 追加在其后（v1 只增不改，历史存证里引用的旧 TAG 仍要对得上号）；**判定只认 `QA-READOUT`**，旧 TAG 行不作判据输入。② 报告型探针（本身无阈值：`m1-56`、`m1-89` 归因/逐相、`bucket-agg`）用 `criterion.threshold: null` ＋ `judge: "report"`。

| 字段 | 必填内容 | 为什么 |
|---|---|---|
| `readoutVersion` | 1 | 结构演进可辨 |
| `ticket` | 票号；无票的规范跑批写 `-` | 读数归属 |
| `probe` | 探针路径＋轮次标签（round/wave） | 可复现 |
| `build` | `kind`（prod-bundle／dev-preview／harness）＋`sha256`（单文件或 zip/index/main 三 hash）＋`head`＋`builtAt` | 量的是哪棵树 |
| `server` | `port`＋`pid`＋命令行摘要＋页面**实际加载的 URL** | 身份核验，防残留 server（群规第 10 条） |
| `device` | 浏览器版本＋`dpr`＋`viewport` | 窗宽/DPR 直接改盒边界读数 |
| `load` | fixture 路径＋bytes＋lines＋sha256＋条件（rounds/keys/scale/leg…） | 负载可比、复现链闭合 |
| `criterion` | `id`＋`expr`（可复算表达式）＋`threshold`＋`unit`＋`tail`（如 shipped/fixed） | 判据可复算，不只给结论 |
| `measured` | `values` 原值表（逐行/逐格），不许只给中位数 | 判据的输入 |
| `judge` | `pass`／`fail`／`invalid`／`report`＋`judgeReason`；`invalid` 必给 `invalidReason` | 我的判定入口 |
| `exitCode` | 探针退出码（或同日志 `PROBE-EXIT=`） | 与判据**分离** |
| `artifacts` | 日志/截图路径＋sha256（引用时必须） | 存证 |
| `errors` | 字符串数组；空＝无装置错误 | 装置健康 |

**判定口径（QA 三态）**：

- **invalid＝作废重跑**：缺必填字段；build/sha 与票面不符；server 身份对不上页面实际加载的 URL；端口/进程树不是本通道的；读数被别的通道误杀；`exitCode≠0` 而 `judge=pass`；`errors` 非空且影响量测。作废理由回给 Runner，不记入票面判据。
- **fail**：字段齐、身份对、`judge=fail`——报**差值**（如「重叠 5px，阈值 ≤0」），不写「有点溢」。
- **pass**：字段齐、身份对、`judge=pass`。**骑线**（区间跨线）不判过也不判不过，按 §5.2 升优化票；性能红线**单跑不定生死**，同树（同 HEAD 同 bundle）≥3 跑取中位＋极差，报数带跑次。
- **report（报告型，v1.1）**：仅限 `criterion.threshold === null` 的探针（无过线判据，只有读数）。QA 对它**只判装置有效性**：字段齐、身份对＝有效（存档，不判过线）；否则 `invalid`。`report` 不得用于有阈值的判据——有阈值就必须给 `pass`／`fail`。
- **EXIT 与判据分离**：`EXIT=0` 只说明装置跑完、未触发断言，**不等于过线**；`EXIT≠0` 说明装置或身份断言失败，该轮读数整轮无效（除非判据本身就是断言式且 `judgeReason` 写明是哪条断言）。
- **pageerror 归类（Chief 2026-11-19 令，自 M1-107 复核起生效）**：页面未捕获异常**默认按产品失败记**——`judge=fail`、`EXIT=0`，理由照令原文：装置本身跑完了、读数已经采集到，异常来自被测量代码；算成装置失败会把真缺陷藏进「读数作废」，重跑时又再出现。**唯一例外可自动识别**：异常栈里出现探针自己的注入标识（探针文件名或注入函数名），才降为装置失败（`EXIT≠0`），并在票尾写明降级理由与栈顶。据此 `errors` 里每条 pageerror 必须二选一：进 `judgeReason` 计产品失败，或附注入标识命中证据降装置红——两者都没有的读数按 `invalid`。

**模板（最小可用）**：

```json
QA-READOUT {"readoutVersion":1,"ticket":"M1-101","probe":"tests/perf/lang-badge-overflow.mjs","round":"classic3","build":{"kind":"prod-bundle","sha256":{"zip":"1979ecd9…78ec19","index":"bdd0d0e6…d01e36","main":"3eb92b22…4171a"},"head":"fe745e5","builtAt":"2026-11-18T12:28Z"},"server":{"port":4201,"pid":2429864,"cmd":"node tests/perf/lang-badge-overflow.mjs","url":"http://127.0.0.1:4201/?e2e=1"},"device":{"browser":"158.0.8127.18","dpr":1.25,"viewport":[1440,900]},"load":{"fixture":"tests/manual/fixtures-0.10.0/210-blocks.md","bytes":33541,"lines":2107,"sha256":"29e7a8bafe95e073a9341ee391d10392204e69b843914f6c8eeb55a74b94fd84","conditions":{"leg":"classic-scrollbar","rows":4}},"criterion":{"id":"badge-overlap","expr":"badgeRight − (scroller.left + clientWidth)","threshold":0,"unit":"px","tail":"shipped"},"measured":{"values":{"overlaps":[5,5,5,5],"scrollbarWidths":[15,15,15,15],"badgeGapsToEditorRight":[10,10,10,10]}},"judge":"fail","judgeReason":"四步重叠均为 5px > 0，随窗宽不变","exitCode":0,"artifacts":[{"path":"/tmp/qa-badge-probe-classic3.log","sha256":"…"}],"errors":[]}
```

**Runner 交读数时另附**：① 上表 JSON（或日志路径＋sha256，日志里必须含该行）；② 一行判据式复算结果（把 `measured` 代进 `expr` 的数）；③ 通道号/端口/进程树根 PID；④ 换过构建、fixture 或协议时写明与上次差异。缺 ② 或缺 ④ 的读数按 `invalid` 处理。

### 5.4 读数留档：M1-103 甲案分帧预算基线（2026-11-19）

> 本节由 Architect 代记（Chief 2026-11-19 群令：「票尾和 `docs/parity` 都由他记，避免同一条目被两个人写」）；判据文本与维护权仍归 QA。首跑原始读数 JSONL 在 `/tmp/qa-m1108/`（用后即删）；探针源码已物化（见本节末「物化定位」），修后同装置对照按同一文件原样重跑。

**主读数＝三跑中位（2026-11-19 补跑，装置物化后同文件三跑；补 §5.2「单跑不定生死」违规，Chief 令）**：

| 档 | 字节 | 指标 | 跑1 | 跑2 | 跑3 | 中位数 | 极差 |
|---|---|---|---|---|---|---|---|
| 1200 块 | 61,198 B | loadMs | 156 | 148 | 147 | **148 ms** | 9 |
| 1200 块 | | 最长长帧 | 123 | 117 | 119 | **119 ms** | 6 |
| 1200 块 | | 尾窗最长 | 181 | 203 | 198 | **198 ms** | 22 |
| 5000 块 | 262,978 B | loadMs | 352 | 324 | 328 | **328 ms** | 28 |
| 5000 块 | | 最长长帧 | 289 | 276 | 277 | **277 ms** | 13 |
| 5000 块 | | 尾窗最长 | 0 | 0 | 0 | **0 ms** | 0 |

装置身份：HEAD `92de110`＋装置文件未提交态（后入 `3aa0e2f`）；每跑前 4173 `EMPTY`、e2e 锁 `qa-m1108-3run` 全程持有；loadavg 6.84–7.86 逐跑入 JSON；三跑均 1 passed EXIT=0；跑1 冷启动 31.5s（后两跑 7.8/7.9s），已含在中位数、未越出极差。

**参考读数＝首跑单跑（降为参考；loadavg 4.69，依 Chief 令「不用一次读数决定帧预算」）**：

| 档 | 字节 | 装载耗时 | longtask | 最长长帧 | 装载窗 rAF 帧 | 500ms 尾窗 |
|---|---|---|---|---|---|---|
| 1200 块 | 61,194 B | 166 ms | 1 条 | 134 ms | 5 | 1 条 193 ms |
| 5000 块 | 262,974 B | 316 ms | 1 条 | 267 ms | 5 | 0 条 |

与三跑中位之差：1200 档 134→119（−15 ms，−11%）、5000 档 267→277（+10 ms，+4%）——噪声量级，但 5000 档撞预算线（277÷8≈34.6），预算已按 Chief 三令 34→35 帧。

- **形状声明（跨装置不可比，必须随数记）**：每块＝`## 第 N 块`＋一行说明，每第 10 块追加 3 行 js 围栏（1200 档 120 个围栏、5000 档 500 个，压在 M1-98 的 4,096 条已知不收敛边界以内）；本装置量的是**块构建装载帧**，不是高亮缓存边界。
- **装置协议与身份**：Chromium headless 走 Vite dev server（浏览器模式 e2e），`PerformanceObserver{type:'longtask'}`＋rAF 计数；协议＝启动静置 800ms → 清零 → 裸桥 `loadMarkdown` 计时 → 读装载窗 → 再等 500ms 尾窗。首跑：HEAD `92de110`、loadavg 4.69、4173 跑前跑后 `EMPTY`、e2e 锁 `qa-m1108`、收集 1 文件 1 条 1 passed（8.0s）EXIT=0；三跑身份见上表下注。
- **两条 caveat**：① 尾窗 ~200 ms 是**稳定复现的未归因尾巴**（Chief 三令订正：「首轮才有、之后为 0」不成立——三跑 1200 档 181/203/198 全在此量级，5000 档为 0），**不计入装载成本**；先前「语言/高亮首次预热」猜想已被围栏归零对照腿否定（见下条）；② 本装置**含视图与 DOM attach**，与 Core 探针（state＋装饰构建，无 EditorView/DOM attach）**不是一回事、两套数不得直接比**——别让后来人拿本节数字去对 Core 的 state 构建读数；帧预算以本装置为准，Core 的 build 163–218ms@5000／perBlock 0.0087ms 只作构成参考。
- **围栏归零对照腿结果（QA 2026-11-19 三臂三跑中位，措辞照 QA 令）**：尾巴不随围栏归零消失——fenced-lang 198／fenced-nolang 183／no-fences 171 ms（尾窗最长），6 次全复现 ≥168、极差 5–10 → **语言/高亮预热不成立**，尾巴暂归「**块结构自身的延迟任务**」，**未归因完毕，不写「已定位」**。装载侧受围栏影响（load 148→152→105 ms、装载窗最长 119→121→88 ms），与尾窗判读分开记。5000 档尾窗 0 条＝尾窗不随块数单调递增；候选解释「装载返回后触发的某一趟延迟工作量」——QA 自标**候选、尚无实证，不写成事实**。装置身份：loadavg 7.20–7.76；QA 自曝与 Host 整仓门禁可能撞窗——定性结论不受影响、绝对数可能被抬高。**干净窗口补跑结案（QA 2026-11-19 补跑，loadavg 5.87–6.42；Chief 令按此表结案）**：fenced-nolang loadMs 中位 150（150/146/170）、装载窗最长 118 ms、尾窗最长中位 190 ms（逐跑 179/190/194，极差 15）；no-fences loadMs 中位 104（114/94/104）、装载窗最长 87 ms、尾窗最长中位 179 ms（逐跑 179/167/182，极差 15）。**结论不变、不受窗口污染**：围栏归零后尾巴照样 167–194 ms，「语言/高亮预热」不成立；暂归因「块结构自身的延迟任务」，未归因完毕不写「已定位」；5000 档 0 条仍只记候选。补跑装置身份：每次 EXIT=0、COLLECTED=1 用例 2 条读数、4173 端口跑后为空、探针已删、锁已释放。已入库装置一字未动（sha256 仍 `cf443f12…72b8`），修后对照仍同一文件。
- **甲案帧预算与验收条目（Chief 2026-11-19 裁定，同日二令订正验收②、三令订正预算与④）**：构建切片**每帧预算 8ms**（给染色/样式留余量）→ 1200 档目标 ≤17 帧、5000 档 **≤35 帧**（三令：三跑中位 277÷8≈34.6 撞 34 上限，帧数上限 34→35；帧数是结果不是指标，不为凑数偷每帧余量）；启用阈值＝**块数 <600 不切片（同步走完）、≥600 切片**（门槛单旋钮 600 块；原双条件收敛为单旋钮，依据 120/300/1200 三档实测）。验收：① J1（变色帧 ≤2＋无闪白）硬门；② 同装置修前/修后对照（基线＝三跑中位）：切片后构建侧每帧墙钟 ≤8ms、装载窗内无 >16ms 构建长任务，parse 地板单独记读数、不设门槛；③ 120/300 小块档不退化；④ 装载返回后尾窗无 >16ms 构建长任务（**按档基线**：5000 档 0 条；1200 档 198 ms 修后不许更差、不算甲案收益）；⑤ 排空途中切换文档隔离（docLength 身份校验真拦截）。
- **物化定位**：探针物化入 `tests/e2e/`（票号 M1-103）＝**读数装置、非硬门**——输出 `QA-READOUT`、不做硬门断言（耗时门槛不进 CI 硬判，会随机器负载乱红；判定由人按 J1 裁）；`pnpm check` 的 vitest 不收集、仅显式 playwright 跑时才动。**物化路径与 sha256（QA 2026-11-19 报）**：`tests/e2e/m1-103-load-frame-readout.spec.ts`／160 行／commit `3aa0e2f`／文件 sha256 `cf443f12c37da4f6ae3a1c78451ab8933ab49b01af0a6391e645ef00500f72b8`；物化随带形状订正：标题行「QA 装载帧探针」→「M1-103 装载帧读数」，两档字节数各多 4 字节——1200 档 61,194→61,198 B、5000 档 262,974→262,978 B（块结构未变、形状等价；主表引用旧字节数处已对上）。QA 2026-11-19 机读答复：262,974 系物化前探针值（首跑 JSONL `/tmp/qa-m1108/readout.jsonl`），入库装置三跑六条 `bytes: 61198 / 262978`、由设备端 `Buffer.byteLength` 算出；参考表 61,194／262,974 为物化前首跑真值、保留不改。
- **v2 AB 装置（修前/修后对照腿，2026-11-19 晚起；v1 装置降为历史参考）**：甲案修后对照不再用上表 v1 数——v1 三跑（148/119/198、328/277/0）降为历史参考，**v2 两腿自成对照，两套装置不得混比（Chief 令：「混比一次＝验收④失去基线」）**。
  - **装置身份**：AB 装置 `tests/e2e/m1-103-ab-readout.mjs`，家族链 v2 `a38a05c`（sha `0f794fd8…17d3`）→ v2.1 `91f72b12…9709`（进闪白列）→ **v2.2＝现行两腿装置** commit `eb22648`、脚本 sha256 `5ba2db91…7d10`；fixture 三档：1200 `a9578e79…bd6`、5000 `d8584318…2c4`（837,627 B／50,005 行）、big＝`release/fixtures-0.6.0/hehymd-w6/big.md` 578,894 B／10,000 行（`6c2bd9df…7834`）。指标 `loadMs`／`maxLongtask`／`longtaskCount`／`tailMaxLongtask`＋`openMs`＋闪白列（锚点块装饰数 rAF 采样）＋键入中位/最差；J1（轻量版，Chief 定）＝变色帧 ≤2＋装饰数零跌＋`pageErrors 0`。
  - **5000 档形状声明（Chief 令写全、明写不与 v1 比较；2026-11-19 订正为 5,000 围栏）**：v2 的 `5000-blocks`＝837,627 B／50,005 行、sha `d8584318…2c4`；形状（QA 原文）＝1200 档原文原样打头＋追加 1201–5000 块，每块 `## 第 N 块`＋说明段＋三行 js 围栏（围栏内带 `block N`），共 **5,000 个带 lang 围栏**（Chief 订正：「500 个」系其早前描述 v1 旧形状之语）；切片收益最大、最易藏问题档。与 v1 的 5000 块档（262,978 B，「每第 10 块 3 行 js 围栏」）**不是同一形状，两套数字不得比较**。
  - **v2.1 修前三跑（存证，不作基线——QA 决定用 v2.2 九跑取代，Chief 认可）**：before @ `d2ccee4`、`index.html` `4877a221…755c`、pageErrors 0、日志 `/tmp/qa-m1103-before-3runs.log`。1200 档：loadMs **189.0**｜6.3（191.1/184.8/189.0）、openMs **268.6**｜21.1、最长长帧 **232**｜22（条数 1/1/1、尾窗 0/0/0）、coloredMs **79.1**｜24.0（变色帧差 0/0/0）、闪白 `flash=false`×3／零跌 0／61 采样恒 8、键入中位 **24.4**｜1.7／最差 **98.4**｜9.4（20/20 落字）、loadavg 8.32–9.24。big 档：loadMs **147.6**｜15.0、openMs **162.4**｜15.9、最长长帧 **173**｜15（条数 1/1/1、尾窗 0/0/0）、补色/闪白 `na`（纯段落无代码块，不拿 0 充数）、键入中位 **91.6**｜5.7／最差 **119.2**｜3.5、loadavg 8.36–9.22。
  - **v2.2 修前九跑（已落地，Chief 收为甲案对照组基线；判定等 after 腿）**：EXIT=0、9/9 READOUT、port 4320 收尾 LISTEN=0、pageErrors 0；before 树 HEAD `d2ccee4`、`index.html` `4877a221…755c`、loadavg 8.5–10.3、日志 `/tmp/qa-m1103-before-v22-3runs.log`。中位｜极差：**1200 档** loadMs 190.8｜4.7、openMs 259.9｜4.6、最长长帧 232｜5（尾窗 0）、补色 69.0｜11.1（帧差 0）、闪白 `flash=false`×3／零跌 0、键入中位 25.3｜2.3／最差 91.4｜2.1。**5000 档（v2.2 新档，自成基线，不与 v1 比较）**：loadMs 838.4｜66.7、openMs 1123.5｜107.7、最长长帧 1001｜78（尾窗 0）、补色 220.6｜36.4（帧差 0）、闪白 `flash=false`×3／零跌 0、键入中位 90.6｜3.1／最差 633.3｜31.1。**big 档**：loadMs 143.7｜6.5、openMs 157.6｜4.8、最长长帧 173｜9（尾窗 0）、补色/闪白 `na`（`flashFree:null`／`runsWithFlash:null`／`zeroDipsWorst:null`／`known:false`，聚合标签已生效，不再出 `false`）、键入中位 90.8｜5.2／最差 119.3｜15.3。Chief 三点：跨版本（v2.1↔v2.2）不许并排比；5000 档基线如上，after 必须显著下降才算甲案成立；修前 J1 前提干净（对照组成立）。**after 腿九跑进行中**（同装置 sha、after 树 `6020057`），出数后续记（Architect 代记，维护归 QA）。定稿门禁已成立（干净 worktree @ `6020057` 整仓 `pnpm check` EXIT=0、178 files/2395 tests、boundaries 两段无违规、日志 sha `64e3e90b…4ff6`）。
- **B 腿单任务阶段归因定稿（2026-11-20 收口；本段前提与裁定照 Chief 2026-11-20 归因收口令落，行号全部锚 after 树 `f071261` 的 `apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx` 实证；Architect 代记账、本段维护归 QA）**：装置 v3.2（阶段表 22，`7a3a279`）＋1200 档 `path-1200-r1` 一轮通路，读数未进证据表。
  - **原假设「首帧 DOM 构建」证伪**：rAF 回调体只占 A 腿 7.2%／B 腿 9.7%（探针 v3.1 数 7.2%/10.8%），主体在首个 rAF 回调之前、同一任务内。
  - **实测阶段（B 腿，长任务 357ms——`path-1200-r1` 单轮（装置 v3.2，树 `f071261`）；三跑中位 372（345／372／379）来自装置 v3／树 `9c205a0`——同装置族、非同 build，中位仅作行情参照不并表）**：最大 `tabSwitchReconfigure` **161.6ms**（count=1，段含整句连参数求值、⊇ fieldUpdate；段位 `f071261 :445–447`＝`apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx`），占 45%，闭合 29.7%→**75.3%**；次 `stateCreate` 105.2ms；两 sync 合计 2.1ms（count 各 2，关态）。A 腿 61.4% 只作参考（`setText` 旧腿，非产品路径）。
  - **结构根因（Core 读码证实，Chief 令可直接引）**：新 state 在 `extensionsOf` 末尾已装 `compartmentOf(key).of(previewExtension())`（`f071261 :383`，`apps/desktop/src/renderer/src/editor/MarkdownEditor.tsx`），`:446` 的 reconfigure 对 switchTo **无条件**再换一个新实例 ⇒ field 身份全换、全量重算，配置相同也逃不掉；**产品真开档同样付这笔**。
  - **归因结束裁定（上界论证取代「闭合 ≥80%」门槛，Chief 裁「不再加段，改上修」）**：未归因 88.1ms 中 rAF 回调体 34.7ms（页面侧，进不了 phaseStats）⇒ 任何未被发现的单个阶段最大 ≤53.4ms，已计最大阶段 161.6ms 是它的三倍——门槛想防的「藏大阶段」被上界直接排除，判定充分，故按上界取代，**不再加段**。
  - **修法边界与去向**：缓存命中腿的 reconfigure 是真需要的，只能「新建腿跳过、命中腿保留」；修复由 Host 落，本节只归因不记修复。

- **M1-108 同帧消费修复：三档同装置改前/改后对照（2026-11-20；Chief 判「修复成立」并批「§5.4 这一笔」落本段，QA 落笔；M1-108 票面回填归 Architect）**：装置 v3.2（`7a3a279`／脚本 sha256 `9f88b52a…`／`phaseNames=22`／档序 `1200-blocks`→`big`→`5000-blocks`），**同装置、同 fixture、同 A/B 腿口径**；改前＝产品码 `f071261`（`index.html` `d6c40d55…`、manifest `fa56d2fe…`），改后＝产品码 `86d7aa9`／最终树 `8dbcfe3`（第三笔仅测试增量、产品码逐字节同；`index.html` `d97ee134…`、manifest `86ad6b66…`）。两批各 9 跑 ×2 腿＝18 条腿读数，每档每腿取 3 跑中位；负载门禁逐跑 `loadavg(1m)/nproc` ≤0.15（改前 0.092–0.099、改后 0.081–0.092）。

  | 档 | 腿 | openMs | maxLongtask | tabSwitchReconfigure ／ focusModeSync | 未归因（maxLT−已计分子） | 闭合率（maxLT 基准） |
  |---|---|---|---|---|---|---|
  | 1200-blocks | A | 266.7→270.8（+1.5%） | 239→234（−2.1%） | — | — | 62.0%→61.5% |
  | 1200-blocks | B | 413.1→253.6（−38.6%） | 357→199（−44.3%） | 161.6→0 ／ 1.1→13.1 | 88.1→82.9（−5.2） | 75.3%→58.1% |
  | big | A | 164.5→157.5（−4.3%） | 176→169（−4.0%） | — | — | 50.5%→47.9% |
  | big | B | 235.6→161.9（−31.3%） | 210→137（−34.8%） | 76.3→0 ／ 0.7→2.9 | 5.6→4.8（−0.8） | 97.6%→96.5% |
  | 5000-blocks | A | 1141.2→1129.2（−1.1%） | 1001→986（−1.5%） | — | — | 78.1%→77.1% |
  | 5000-blocks | B | 1851.1→1061.6（−42.6%） | 1751→947（−45.9%） | 906.6→0 ／ 1.1→98.8 | 271.8→274.7（+2.9） | 84.5%→71.0% |

  - **两条前提（写在数旁，防误读）**：① 专注模式与打字机模式**全程关态**（开着才有成本）；② **A 腿名单不变**（无 `stateCreate`、无 `:426` 事务段），两腿名单不同是有意的。
  - **A 腿只作对照、不参与判定**：不减免（openMs 1200 +1.5%／big −4.3%／5000 −1.1%，maxLongtask 三项均 −1.5%～−4.0%），收益只落在 B 腿——这条比任何绝对值都硬，排除机器与装置漂移。
  - **5000 会计段（Chief 群内原话，一字不改义）**：5000 B 的 `maxLT` 少掉 804ms，其中已计阶段总量少掉 806.9ms（`tabSwitchReconfigure` 906.6→0 是主项），**未归因绝对量几乎没动**——改前 1751−1479.2＝271.8ms，改后 947−672.3＝274.7ms，+2.9ms 在噪声内。所以闭合率 84.5%→71.0% **不是新增未计开销**，只是分母的已计部分被削掉了；不许写成「闭合率下降、归因变差」。big 同构：已计分子 −72.2（204.4→132.2）、maxLT −73、未归因 5.6→4.8。
  - **对账三档按「算术对账差值」记，禁写「已证明无净新增」**：5000 算术 −808.9（tab −906.6＋focus +97.7）对实测 −804，差 4.9；big −74.1（tab −76.3＋focus +2.2）对实测 −73，差 1.1；1200 −149.6（tab −161.6＋focus +12.0）对实测 −158，差 8.4（单位均为 ms）。差值即未解释量，方向与量级留给后续票，不得当成「无净新增」的证据。
  - **`highlightInitiatedBlocks` 按档写、不写全局结论**：1200-blocks B 16→10 且与 A 腿 10 **归一**；5000-blocks B 18→12、A 仍 10，**差 2，不写「归一」**；big 两腿全 0（`big.md` 无围栏代码块，该字段对本档无判别力）——本条证据适用范围仅 1200／5000 两档。
  - **键入尾峰值只报数、不作收益主张**：5000 B `typingMax` 1409.7→562.5 是**首击冷启**（落到 A 腿 612.9 同量级）；big B 124.9→119.0；1200 B 216.2→89.4。5000 键入最大值另属**存量、非本批**（0.9.0 基线同档最差 633.3ms 同量级），挂 M1-103。
  - **`focusModeSync` 两笔已被现成 `maxMs` 拆开（Chief 判读 2026-11-20，替代原拟的临时拆段探针）**：5000 B `total 104.6／97.5／98.8`、`max 104.2／97.1／98.3`、另一笔 `0.4／0.4／0.5`；1200 B `max 12.6／12.2／13.0`、另一笔 `0.5／0.4／0.4`；big B `max 2.6／2.5／2.6`、另一笔 `0.4／0.4／0.3`（另一笔＝total−max）。**一笔吃满、另一笔是 typewriter 量级**（`typewriterModeSync` 0.5–1.1ms 同量级）⇒ **seq 探针取消、不加段名、装置不动**：仍是 `7a3a279`／`9f88b52a…`，18 跑读数继续可比。归属见 M1-109（改前准零：1200 1.3／big 0.7／5000 1.1、count 恒 2；改后 13.1／2.9／98.8，随规模放大；增长只出现在修复后）。
  - **脚注①（1200 改前 n=3 的组成）**：三跑中 1 跑（`path-1200-r1`）跑在另一 worktree（`/tmp/wt-012-after`，dist 目录 03:54），r2/r3 在 `/tmp/wt-m1108-prefix`（04:37）；**同源码 commit `f071261`、同 `index.html` sha256 `d6c40d5…`**，故并表；表内记「n=3，其中 1 跑异 worktree」。
  - **脚注②（`pnpm check` 的 EXIT 未机读）**：该轮日志内 186 passed／2450 passed、两段 depcruise 零违规、imports 364 全声明、末段即最后一步，但 EXIT 未独立落盘机读；建议 M1-108 票尾记一行「EXIT 未机读」，**不阻断**。
  - **脚注③（big 的 `CLOSURE-OVER` 是口径事实，不是回归）**：改前三跑全响（dispatch 分母 126.5%／123.4%／123.1%），改后仍响（143.2%）。机制：`stateCreate` 窗＝`document-sessions.ts:64`→`:69`（包 `EditorState.create`，**同一同步任务内闭合、不跨帧**）；`dispatchToFirstFrame` 窗＝`preview.ts:2430` `phaseFrameBegin()`（`blockFieldOf` 入口）→ `build-phase-stats.ts:250–259` 的 **rAF 回调内**闭合（**跨到下一帧**）。两窗**先后排列、不嵌套**：big 上 `stateCreate` 128.3 > dispatch 91.6，若嵌套必 ≤，故 B 腿分子（含 `stateCreate`）对 dispatch 分母必然可能 >1；主分母 `maxLongtask` 覆盖整个同步任务、`stateCreate` 在窗内，故 big 按 `maxLongtask` 判 96.5% 成立。**装置不改不重跑、不进缺陷票。**

### 5.5 M1-118 装置形态：40k 每键成本取证（QA 定稿 2026-11-20；读数执行归 Runner）

> 唯一真相在本节；票面 `docs/tickets/m1-118-40k-per-key-cost-forensics.md` Notes 只指过来，不复制。M1-118 只归因不修产品码。

**A. 基准配方＝M1-100 原样（可比性硬约束，一项都不许改）**

```
ROW_RUNGS=40000 ROW_DEVICE=server ROW_IDLE_CPU_MS=30000 ROW_IDLE_GATE_MS=180000 \
ROW_IDLE_GATE_POLL_MS=3000 ROW_WATCHDOG_MS=600000 ROW_RETRY=1 ROW_TICKET=M1-118 \
ROW_TYPE_KEYS=10 \
tests/perf/harness-run.sh tests/perf/row-ladder-50k.mjs        # 唯一入口，禁裸 node
```

门控（首见 renderer <10% 起采 30s 静置窗）、1440×900／dpr1.25、通道 port 4310 自管锁、`launchServer()+connect(wsEndpoint)` 取进程句柄——全部照旧，否则与 `203.8ms` 那批不可比。

**B. 键入腿三处增量（`tests/perf/**` 归 Runner 落盘；形态按本节）**

1. **键数开关** `ROW_TYPE_KEYS`（默认 **2**，默认值必须让 M1-100 逐键行为不变）；`ROW_TYPE_TEXT` 默认 `'QA'`，≥10 键时用 `'qwertyuiop'`——**纯字母，禁换行／空格／反引号／引号／括号**（会触发列表续行、代码围栏、自动配对这些另一条路径）。位置（文末）与间隔 40ms 照旧。
2. **逐键序列**：沿用同一采样器口径（`keydown` 捕获打点 → 下一 rAF 记 `performance.now()-__down`，即**端到端到帧**，不是 CPU 分解）；`typeKeys`／`typeLatencyMs` 原样输出，同 record 增 `typeMedianMs`／`typeMinMs`／`typeMaxMs`。逐键序列另写 `/tmp`，跑完群报路径、读完即删。
3. **阶段快照（键入腿窗口内）**：`window.__mdstudioTest.resetBuildPhaseStats()` → 键入 10 键 → `getBuildPhaseStats()`，`phases` 各段 `totalMs/count/maxMs` 与 `highlightInitiatedBlocks` 原样进 record（字段 `typePhase`）。页面走 `?e2e=1`，桥挂载即自动 enable；**返回 `null` ＝ 装置信号 → 该发 invalid、读数作废重跑**，不许当 0 解释。

**C. 3 发协议**

- 每发一次独立 harness-run（各自 release 端口、各自 kill 进程树并验空）；每发记 HEAD、bundle 身份、loadavg、门控百分比、`COLLECTED`／`EXIT`。
- **判读顺序：先发内、再跨发**。发内＝该发 10 个样本的中位＋min–max；跨发＝3 个发内中位再取中位、3 发 30 样本的全体 min–max 作极差。**不许把 3 发直接拼成 30 样本算一个中位**（会抹平发间漂移），也不许只报跨发中位不报发内。
- 首击冷启单列（`typeLatencyMs[0]`，M1-108 已实证存在），进不进中位照实写，不许静默剔除。
- 任一发门控不达标（窗内 renderer >10%、epoch 不符、loadavg 超线、`getBuildPhaseStats()==null`）→ 该发 invalid 作废重跑并写红因；**2 发不许充 3 发**。

**D. 三假设区分（阶段计时；剖面单列一发，不进中位数）**

剖面发与分布发**同一 harness-run 入口、同一 rung、同一页面会话**内取数（Chief 令：不许两跑拼数）；`m1-89-phase-profile.mjs` 只借段名与 hook 口径，不跑它自己的 3 档×2 腿。

- 每键归一：`count/10`＝每键次数，`totalMs/10`＝每键成本；**跨层禁相加**（嵌套关系照 `build-phase-stats.ts` 头注释：`stateCreate ⊇ fieldUpdate ⊇ parseIncremental ⊇ parseTree/scanBlocks/linkFootnoteIndex`；`decorateBuild ⊇ specsSort/codeExtract/lezerHighlight`）。
- **H1 每键全篇重解析**：看 `parseIncremental`／`parseTree`／`scanBlocks`。全篇重解析的形态是「每键 totalMs ≈ 装载期全文档解析量级」；须同时给 40k 档的装载期对照值。若 `parseTree.count` 为 0／增量极小 → H1 排除。
- **H2 装饰重建**：看 `decorateBuild`／`decorationSet`／`consumeBlockSpecs`／`fieldUpdate` 的每键量，报占端到端延迟的比例（分子分母都要写，不许写「疑似」）。
- **H3 高亮缓存 miss**：`lezerHighlight` 每键 count／totalMs ＋ `highlightInitiatedBlocks` 增量；再加 fixture 面判据——40k 档生成器约 12% 块是 ```js 围栏（`genRowDoc`），围栏块数与 cap 4096（M1-88／M1-98）的关系必须机读引用：**<4096 则淘汰面不饱和**，先验排除该机理，并要求段计数自洽。
- 区分不出就写「**未区分**」挂账（票面验收第 2 条），不许写成已排除。

**E. 判据**：门线不变 **33ms**、判据仍 **p50**；p50 超线按既有口径（敏感带／未达标）如实报，不直接判死。

**F. 占窗**：Runner 先跑，QA 同一时段不占窗；同一 harness-run 期间不改工作树（`abf7916` 纪律）。

#### 5.5.1 报数口径五条判据（QA 2026-11-20 定稿，Chief 同日批；依据＝M1-118 配对仪器＋CDP 剖面两发实测）

> 这一节管**怎么报**，不管读数是多少；读数在票面。五条都是**判据**：违反任一条的读数按「未达标／装置红」处理，不得放行，也不得降级写成「注意」。

1. **inclusive 桶不可相加。** trace 桶是逐类并集、跨类重叠（`PrePaint` 包 Layout 再包 Paint，外层 `EventDispatch` 包住一切），所以禁止用各桶之和去凑窗口长度——桶和 > 窗口长不矛盾，不算算错。引用 script 这类大数时**必须标注是 inclusive 还是 self-time**；要回答「JS 花了多少」只能取 leaf self-time（叶子归属），inclusive 只当上界。
2. **未采到 ≠ 0。** 某类事件原始 0 条时写「**未采到（类别未采集）**」，不许写 0、不许推断「无该成本」。本次 composite 桶 0 即此类：trace 里 `UpdateLayerTree`／`CompositeLayers` 原始 0 条。
3. **两仪表段差必须分解。** 两个读数口径不同（如 `dtff` 均值 vs `__lat` 中位）时，必须把差拆成「均值/中位口径差」与「段差」两项分别报；**只给一个总数视为未达标**。同一跑内若 `dtff` 首键恒大于 `__lat` 全域 max，**先按「段长不一致」处理（不是未配对）**：仍在同一批键上（配对矩阵 `pairedOk=true` 且键数相等时），系统性少算的那部分是**段长不同**，必须给出「口径差＋段差」两项分解（本轮实测口径差 5.9／5.7、段差 28.8／28.3）；此时**不得据此判定两仪表未配对**，也不得因此拒绝这次拆分。段差在定性为「多等一帧／等排空」之类**结构差**之前，不许计入每键成本。段差是否等于「多等一帧」属只读核码结论，未定前只记段差、不下定性。
4. **装置自证门：空产出＝装置红。** 任何剖面／跑批探针必须硬断言产出非空——`COLLECTED > 0`、预期 marks 存在（本轮 `trace.marks-present` 即此类门）、配对键数相等（键序↔dispatch 序）。空产出或假空产出一律判**装置红（`EXIT≠0`）**，不许当绿读数上报。本轮三处装置红（marks 收 `ph='R'` 而实为 `'I'` 致逐键桶全 null、漏调 `collect` 致 `COLLECTED=0`、`paintVsLayout` 多套一层 `.buckets` 崩溃）里前两处若不修就会输出「全桶 null 的绿」——这正是本条要防的假绿。
5. **窗口族纪律。** 身份与 sha 断言必须打**页面实际加载的那个 URL**（不是另一台对照 server）；同族端口只留被测量的那一个 server，`reuseExistingServer` 关掉或加身份断言；跑完连子进程杀净并验端口空（群规 10，此处不重述）。

两条同属装置纪律、不入上面五条：① **逐键序列必须落文件并留到关票**——上一跑跑完即删，导致均值复算不出、段差拆不了，群规 9「跑完即删」按 Chief 2026-11-20 令对 M1-118 特批挂起；② **先发一发发现探针、不计入读数**，只验 view 实例可达性与 dispatch 包装能否挂上，不可达即装置红停手、**不许静默降级口径**——本容器实测 CM6 6.43 **没有** `cmView`（该路径不存在，别照抄旧探针），可达路径是 React fiber ref（本轮记 `fiber.ref(d1h1)`）。

### 5.6 M1-103 范围判据：`docs/parity/m1-103-build-scope-criteria.md`（QA 2026-11-20 定稿，0.14.0）

莫把本文 §5.4 的帧预算读数当成「构建范围」的判据——§5.4 量帧、§5.6 量**块计数范围**，两套装置不可互相顶替，引用时形状声明一并抄。

- **判据面**：装载期被构建块数 `B` 跟文档总块数 `N` 走还是跟视口块数 `V` 走。硬门只两条、全是确定性计数：`k = B/V ≤ 4`、`ρ = B(1200)/B(120) ≤ 2`（同视口、同块模板、只变 N，10×）。墙钟 `σ` 只读数不进门禁（单跑不定生死）。
- **装置形状（v1.6）**：plain 块数 `N = 2×单元数＋1`（含**文档标题块**）、fenced `N = 3×单元数＋1`；同视口互证 `|ΔV| ≤ 4`（两轮红跑实测 Δ=3），由**壳外 S1** 判（invalid 类不许进 `test.fail` 壳）。
- **反例锁**：L1 首屏可见块全有装饰（防「不建了」）、L2 全篇穿越后每块必建、L3 滚入 ≤2 帧补色＋零跌、L4 稳定后 2s 静置增量 0（防后台排空偷跑）、L5 计数器自洽（`null`＝invalid 不当绿）、L6 既有守卫绿、L7 A/B 两腿同形（防修法只接一条装载入口）。
- **红测证据项（v1.6，Chief 裁定纳入、不替代 G1/G2）**：E1 装置＝**fenced**（每单元 1 个 ```js 围栏，5000 档 `N=15001`）——plain 装置实测 `twice=0` 是「没有 bare→colored 重复轮」，量不到缺陷（首跑 E1 报 expected to fail, but passed）。围栏装置红跑实测：A 腿 `twice=5000`（＝单元数）、B 腿两轮 `1877`／`2133`（轮间 ~14% 波动）；判法 A 腿 →0、B 腿 `≤2133`（两轮上界）不恶化（Core 表 84/5000 是另一装置读数，只作量级参考）。基线出处 `/tmp/qa-m1-103-red-20261120T131918Z.log`、`/tmp/qa-m1-103-red-20261120T132500Z.log`。E2 装载窗＋穿越窗的「总 `decorateBuild` 墙钟／总 `buildsTotal`／单帧阻断」三数同报，只降一项＝不达标（M1-112「只移位不算降」判法）；穿越＝**逐屏协议**（每步 `0.8×clientHeight`、每步 2 rAF、触底后再沉淀），禁 `Ctrl+End` 一跳。细节见判据 §4.1／§5。
- **白名单机读门（v1.5 重钉）**：钉 `invalidateBareCodeBlocks`（`preview.ts:1675`）＋`invalidateKeys`（`:1687`）产品调用点；`invalidateCodeBlocks` 产品码已零调用点，其定义行不计。
- **装置**：`getDecorationBuildStats()`＋`getViewport()`（M1-99 J2 口）＋`getBuildPhaseStats()`，全部已在 `?e2e=1` 桥面，**本判据不要求新桥面**；`V` 现场量（`visibleRanges` × 生成器自持块起始表），禁止死数。
- **票号**：母票 M1-103 的根治子票，Architect 立票后回填；判据维护权归 QA，读数执行归 Runner。

### 5.7 跑批环境门约 v4.1：PSI 主门、loadavg 降参考（QA 定稿 2026-11-21，Chief 同日令；替换 v4 旧 loadavg 门）

> 本节是 M1-123 v4 及之后所有 `tests/perf/**` 跑批**起跑门与回报口径的唯一真相**。Runner 的 v4 装置头注释与实现按本节**逐字**对齐；脚本里的数字与本节不一致时以本节为准，该发读数按 invalid 重跑。

**为什么换门（Chief 理由，照写不删）**：`/proc/loadavg` 是**宿主全局** runnable 计数，含其他租户；80 核上 15 条 runnable 不代表我们这 16 核配额里有排队（cgroup `cpu.max 1600000/100000`＝16 核），而 `/proc/pressure/cpu` 实测 `some avg10/60/300 = 0.00/0.00/0.00`、`full` 全 0，**PSI 已直接否掉排队**。旧门线量的不是「有没有干扰」，是「别人机器忙不忙」。**换门不是为了让读数好过**：阈值量级取自本机 PSI 实测（cpu some avg60 0.00、io full avg10 2.62）。

**主门（硬，起跑前采一次；三条同时成立才起跑）**：

1. `PSI cpu some avg60 ≤ 5.0`
2. `PSI io full avg60 ≤ 5.0`
3. 其他 perf 进程数 `= 0`

- 采样源：`/proc/pressure/cpu`、`/proc/pressure/io` 的 `some avg60`／`full avg60` 字段，原值照记。
- 「其他 perf 进程＝0」操作定义：扫 `/proc/*/cmdline`，命中 `tests/perf/` 或 `harness-run.sh`／`harness.mjs` 的进程，**扣除本通道进程树**（本探针 pid 及其子孙）后计数为 0；量到 >0 不起跑，记命中 pid＋cmdline。
- 阈值写死不浮动：cpu some avg60 门线 5.0，对实测 0.00 留 ≥5 个百分点；io full avg60 门线 5.0，对实测 2.62 约 2× 余量。门线不因读数贴线而放宽或收紧，也不许改写成「较低」「正常」。
- 主门不过：**不起跑**，照记一条 `GATE-WAIT` 环境行（时刻＋三条原值），窗内补；这不算该发 invalid。

**参考列（照记，不判红）**：

| 列 | 采样源 | 判据 |
|---|---|---|
| `loadavg(1m)/nproc` | `/proc/loadavg` 1min ÷ `nproc`（80） | 只记，不作门 |
| `PSI cpu some avg10` | `/proc/pressure/cpu` | 只记，不作门 |
| `PSI io full avg10` | `/proc/pressure/io` | 只记，不作门 |

**收窗采样**：跑完后**静置 ≥15 s** 再采同一组值（主门三条＋参考三列），只作该发环境记录，**不判红**——跑完立刻采会把装置自耗算进环境。静置不足 15 s 的收窗值标 `settleTooShort: true`，仍不判红。

**invalid 不变**：invalid 只留**装置身份类**（§5.3 原清单：缺必填字段、build/sha 与票面不符、server 身份对不上页面实际加载 URL、端口/进程树不属本通道、读数被别的通道误杀、`exitCode≠0` 而 `judge=pass`、`errors` 影响量测）。**环境波动不进 invalid**：主门不过是「不起跑」，参考列超线照记照判。

**回报口径（与主门同效力）**：任何引用本批读数的地方（票尾、`docs/parity/**`、群内报数、交付说明）**必须同时出现 PSI 与 loadavg 两列**，并写清「**loadavg 已降为参考、不作门**」。只给 loadavg 或只给 PSI 的报数按未达标处理——防后人拿旧门线（`loadavg(1m)/nproc ≤ 0.15`，80 核＝≤12.00）误判本批读数。

**与 v4 旧门的关系**：`tests/perf/m1-123-theme-switch.mjs` 头注释原写「`loadavg(1m)/nproc ≤ 0.15`（80 核＝≤12.00），>12.00 该发 invalid、窗内补」。该条**作废**：「>12.00 判 invalid」把环境行情当成装置身份，判法本身错；loadavg 改为参考列，起跑门由本节主门承担。已按旧门判过的历史读数**不追改判定**，只在新报数里注明门约已换 v4.1。

### 5.8 窗态前提与配置类起跑前置（M1-123 窗① 起跑后补记，2026-11-21 UTC，QA 落笔；Chief 令照录）

> 本节与 §5.7 同效力，管**起跑前的配置/门禁处置**与**窗态测不出时的措辞**。装置里的数字与本节不一致时以本节为准。

**① 配置类前置断言＝不起跑，不是 invalid。** 起跑前核 `M1123_END_SETTLE_MS` 未设或 ≥15000，且实测收窗静置 ≥15000；不满足就**不起跑**，记一行 `SETTLE-CONFIG-FAIL`（时刻＋两值），修正后重起。**不算 invalid、不占补发名额、不产生读数**——没读数就没有可作废的东西；也别指望 info 级字段去拦这种问题。`M1123_END_SETTLE_MS` 只在自证/调试时调小，正式两窗一律默认 15000。

**② 主门取值为 `null` 不判过。** 主门三条任一取值为 `null`（PSI 文件缺失、解析失败、进程扫描失败）⇒ 不起跑，记 `GATE-WAIT` 并把 `null` 原样写进 gate 行；**不许把 null 当 0，也不许当通过**。理由：null 被判过等于主门不存在，比门被拦更坏。

**③ GATE-WAIT 静默上限。** 连续 `GATE-WAIT` 满 30 分钟必须上报一行（三条现值＋首末时刻＋是否在降）。等门期间**不许放宽门线、不许改判据**，也不许为开窗调小 settle。

**④ 窗态前提：本窗 `out` 的装饰构建是视口门控的。** 被测 `out`（index sha `7e9c9c42…ef43`／mtime `2026-11-20T23:13:20Z`；两窗都用这一份、中间不重建）的拉取集＝与 `visibleRanges` 相交；装载窗态实测已建 **15** 块／块表 15,003、其余 pending。所以「装载窗态全建」在该设计下**不存在**：旧门 `reachedAll`（`perBlock.length ≥ 15003`）**作废**，通过门改为**构建停稳**（静置 3×300 ms 零增量），已建覆盖数降为 info 单列。**不走全建态**（Ctrl+End 也建不全，且与票面「不外推全建态」冲突）。

**⑤ 无区分力 ≠ 归因不成立（措辞硬规则）。** 装载窗态只建约 15 块，A1 臂要重建的不过是这十来块里的几枚徽标，`R` 很可能落灰带或 ≥0.8。出现这类读数只许写「**装载窗态无区分力，需换测量态**」，**禁止**写成「归因不成立」「判据 A 被否」——那是把测不到当成测到了没有。窗① 10 发照跑照报、逐发全列，出读数后要看的是「这个态能不能分开」，不是给归因下终判。

**⑥ 换态方向（预登记，未生效，防下一轮重议）。** 受控滚动把已建块数拉到门（≥200），两臂**同步骤、同步长、同门**，已建数差 ≤5% 才算单变量。生效需三条齐：QA 复判＋票面改＋Chief 发令；本批 0.16.0 不抢工。QA 复判时要钉死、未钉不生效：ⓐ「已建块数」口径（`perBlock.length` 还是 census 门计数，两臂必须同口径）；ⓑ 滚动步骤（每次滚动量／次数／末位对齐方式固定且可机读复现）；ⓒ 门值判定字段，以及 5% 是对中位还是对单发。

**⑦ 没产出读数的起跑不算发。** 装置红（探针自身崩）、门未过（`GATE-WAIT`）、配置类（`SETTLE-CONFIG-FAIL`）三种起跑都不计入 10 发、不进判决、不占补发额度；报告须写明当前正式读数条数（如「窗① 正式读数仍为零」）。不计入不等于不记：每次尝试都要列明类型与时刻，防把装置 bug 吃窗洗成正常。

#### 5.8.1 换态口径复判（QA 定稿 2026-11-21 UTC；含 calib 实测，⑥ 的 ⓐⓑⓒ 逐项结案）

窗① 判定为「装载窗态无区分力，需换测量态」（L2D `R=1.00`、D2L `R=2.99`、两方向 `disjoint=false`；装置层可分：A1 `.md-code-lang`=5,000／A2=0）。换态三条口径复判如下，**三条全钉死才允许动探针**。

**ⓐ 已建块数口径＝`builtBlocks`（`perBlock` 里 `>0` 的条目数），不是 `perBlock.length`。** 依据是实测而非读码推断：calib 发 `20261121-105149`（`out` index `5004906c…04de`／HEAD `b046f45`）机读 `builtBlocks=180`／`perBlockEntries=4230`，虚高 **23.5×**——按 `perBlock.length` 判门，这一发会以 4230 全过，而实际只建了 180 块，正是「空条目凑门」的洗绿方向。该发随后按 `builtBlocks` 判红（`EXIT=1`／`VERDICT=invalid`／`invalidReason=calib.A1.scroll-built-blocks`），证明门会红。`perBlock.length` 只作 info 单列。

**ⓑ 滚动步骤必须可机读复现，且「末位相同」靠实测值不靠调用自证。** calib 实测：30 站×500 行只落到 **8 个不同 `scrollTop`**（`0／54069／108720／162809／217094／271142／325662／379855`），22 站与前一站同位置、增量为 0——行号 seek 被量化，加行号步进无效。定稿步骤＝**按 `scrollTop` 等分 24 站**：每站目标 `scrollHeight × i/25`（i=1…24），到站等 2 帧＋静置 120 ms，末站回行 0；逐站记三列「请求目标／实际 `scrollTop`／`builtBlocks` 增量」。装置门两条：**不同 `scrollTop` 位置数 ≥18**（不到即 invalid，禁止拿布尔量凑 `builtBlocks`）；回行 0 后实测 `scrollTop=0`（容差 ≤1 px）**且重新过停稳门**（3×300 ms 零增量）才开 pre 窗。`builtBlocks` 门槛 ≥300，选点前先跑一发 calib 核余量线 450（1.5×），不足回 Chief 改站距／站数，不许自行加密。

**ⓒ 门值与 5% 的判定对象。** 单发硬门 ≥300 对**每臂每一发**都判（不只判中位）；单变量自证用两臂各 5 发 `builtBlocks` 的**中位差**，算式钉为 `|A1中位 − A2中位| / max(A1中位, A2中位) ≤ 5%`（严格分母，两臂中位各自报）。5% 不过＝单变量前提不成立，读数不进判决、报 Chief 定处置。

**生效状态**：三条口径已定、Chief 已发站距令（24 站）；换态窗令未发前探针不动，窗② 与换态窗合并为同态一次跑（先帧腿、后结构量腿）。**视口级门撤**，保留 `.md-code-lang` 臂1 ≥4,999／臂2 =0 作 device 硬门（走全篇 `parse.blocks`，与视口无关）。

## 6. 覆盖率与合并门禁

| 包 | 行覆盖 | 分支覆盖 | 说明 |
|---|---|---|---|
| markdown-core | ≥ 95% | ≥ 90% | 纯函数，没有理由低 |
| editor-core | ≥ 85% | ≥ 80% | 排除 widget 样式胶水 |
| host | ≥ 85% | ≥ 80% | 文件系统逻辑用内存 fs 测 |
| export | ≥ 85% | ≥ 80% | 结构断言，PDF 排版手工 |
| widgets | 不设硬门槛 | — | 以 L3 + 手工视觉为主 |

**合并门禁（每票）**

1. `pnpm test` 全绿（含 L1 + L2）。
2. `pnpm typecheck` 全绿。
3. 新增 P0 行为必须有对应测试；bug 修复必须先有红灯回归测试。
4. 触及性能敏感路径（装饰、解析、搜索）的票，PR 里附 `pnpm test:perf` 前后数字。
5. E2E smoke（E2E-01/02/10）在 PR 上跑；全量 E2E nightly。

## 7. 双轴 Code Review（每票，QA 执行）

按 `engineering/code-review`，但本仓库不 spawn 子代理（AGENTS.md 硬规则），两轴由 QA 在同一轮内**分两次独立过**，各自成文，禁止合并排序。

- **固定点**：票的分支基线用 `git merge-base main ticket/<id>`；diff 用三点。spec 来源 = 票文件（`docs/tickets/<id>.md`），不是聊天记录。
- **Standards 轴**：AGENTS.md 的写区/依赖/提交信息硬规则 + `docs/adr/` + 本策略的分层与门槛 + Fowler 基线 smell（命名、重复、Feature Envy、Data Clumps、Primitive Obsession、Repeated Switches、Shotgun Surgery、Divergent Change、Speculative Generality、Message Chains、Middle Man、Refused Bequest）。仓库文档优先于基线。
- **Spec 轴**：票里的验收标准逐条对照：缺了什么、多做了什么（scope creep）、做了但实现可疑。
- **结论格式**：

```
## Standards
- 通过 / 有条件通过 / 打回
- （条件或必改项，逐条带文件:行）

## Spec
- 通过 / 有条件通过 / 打回
- （同上，引用验收标准原文）

## 总评
- Standards: X；Spec: Y。任一一轴打回 = 本票打回。
```

- QA 打回前必须自己复跑过测试；「我怀疑」不算 finding，必须给出可复现命令或代码位置。
- review 发现「测试在测实现细节」「期望值同义反复」按标准问题处理，不因为测试变绿就放行。

## 8. Bug 复现与回归

按 `engineering/diagnosing-bugs`：

1. **先建红灯循环**：一个命令、断言用户症状、秒级、确定性。
2. 最小化到「删掉任一元素就变绿」。
3. 3-5 个可证伪假设，再插桩；插桩日志统一前缀 `[DEBUG-<id>]`，收尾清掉。
4. 回归测试写在与 bug 发生处相同的 seam；如果只有太浅的 seam，**这本身是架构 finding**，写进 review 或开票，不许用假回归测试充数。
5. 性能回归：先建基线数字，再改代码；禁止「感觉快了」。
6. Bug 票模板（QA 开）：

```md
Type: bug
# BUG-<n>: 一句话症状
**Status:** ready-for-agent
**Blocked by:** None
**写区:** <由修复方认领>
## 复现
1. 打开 `tests/fixtures/markdown/<file>.md`
2. <操作>
## 期望 / 实际
## 环境
浏览器模式 / 用户真机，版本
## 红灯命令
`pnpm test -- <file> -t "<name>"`（已确认红色）
## 最小 fixture
```

### 8.1 「裁定不做」的已知限制必须被用例钉死

Lead 裁定某行为属于「已知限制、不在本票范围」时，**不修代码也算完成，但必须留三样东西**，缺一样 QA 不给通过：

1. **一条正向断言当前行为的用例**（不是 `skip`、不是 `todo`）：断言的是「现在就是这样」，让别人一改就红。例：M0-4 裁定「HTML 块内相对 `<img src>` 不支持」，用例必须断言 `alt` 保留、`src` 被剥离，而不是断言「图片能显示」。
2. **票尾 Notes 一行**：写明这是有意为之、以及由哪张票承接（例：`M1 改用 resolveAsset 承接`）。只有代码没有 Notes，下一个人会当 bug 修掉；只有 Notes 没有用例，同样会漂。
3. **断言逐字写进 review 结论**：QA 复验时核的是断言文本本身（`alt` 在、`src` 不在），不看用例名，也不接受「差不多覆盖到了」。

理由：这类限制最容易被后续重构成「顺手补上」或「顺手删掉」，两种都是回归。钉死的成本是几行断言，不钉的成本是一次静默行为变更。

## 9. 测试数据与 fixture 规范

- 小样本入库：`tests/fixtures/markdown/` 每个文件 < 50 行，覆盖一个语法族。
- 大文档用生成器：`tests/perf/generate-doc.ts`，确定性（固定 seed），不提交产物。
- 禁止把用户真实文档、带隐私内容的样本入库。
- 快照只允许：小段导出 HTML、widget 结构。禁止整页快照；快照变更必须人工确认并在 PR 里说明「为什么变了」。
- 测试不得写仓库外路径；文件系统测试用内存实现（`memfs` 或自写 adapter，由 Host 加依赖决策）。

## 10. 环境约束与手工验收

目标平台是 **Windows 11 x64**，开发容器是 Linux 且没有 DISPLAY/GTK/xvfb → **不启动 Electron**。以下只能手工（用户 Windows 11 真机执行，QA 出 checklist）：

| 能力 | 为什么不能自动 | 替代覆盖 |
|---|---|---|
| 文件对话框、最近文件、文件关联 | 原生对话框 | 逻辑 L1，界面 L3 用 mock |
| PDF / 打印 | Electron `printToPDF` + 分页 | 结构 L1，效果手工 |
| 拼写检查 | Electron spellchecker + 系统词典 | 无 |
| 输入法（IME）候选窗与上屏 | 平台输入法，Playwright 模拟不真实 | L2 只测 composition 不崩 |
| 系统菜单 / 右键菜单 / 多窗口 | 原生 | 无 |
| 拖拽系统文件 | Electron `webUtils` | 无 |
| 自动更新 | 安装包与渠道 | 无 |
| CRLF/混合换行、盘符与反斜杠、长路径、UNC | Windows 文件层行为 | L1 用字面量测字符串转换，路径策略按 Windows 写 |
| 文件锁/占用、OneDrive 占位文件 | Windows 文件系统语义 | L1 模拟错误码，真实占用手工 |
| 微软拼音 IME、微软雅黑字体渲染 | Windows 输入法与字体栈 | L2 只测 composition 不崩 |
| 任务栏跳转列表、SmartScreen、系统菜单 | Windows Shell | 无 |
| Mica 背景与白边（`data-mica='on'`） | Chromium 无 Mica，该属性只在真机 Electron + Win11 22H2+ 生效 | 手工专验（0.8.1 起手册「真机专有项」节） |

**真机专有项手册节（0.8.1 起，Chief 令 2026-11-17）**：凡「只有真机能看见」的缺陷面（Mica 白边、DPI/字体渲染差、原生菜单行为），验收手册单开一节**「真机专有项」**，每条必须写明**「容器为何测不到」**——0.8.0 的 Mica 白边漏网是机制原因，不是运气。手册里宽度相关条目必须写清「收纳到第几颗以真机字体为准」，不得让验收人拿容器截图核对（0.8.0 手册第三节教训）。

手工验收结果回填到 `docs/parity/typora-parity.md` 对应条目状态，不写口头结论。

**交付手册「实跑后回填」字段规矩（0.20.0 起，Chief 2026-11-21 UTC 令，QA 落笔）**：凡需要「实跑后回填」的字段（附录读数格、`%APPDATA%` 日志回填、启动五段基线这类），**要么在出 test-docs 之前填完，要么直接从手册里删掉**——不许把空字段连同「实跑后回填」的说明一起打进交付包。病根：0.19.0 的 `tests/manual/0.19.0-checklist.md` 里附录读数位与附录 B 的 sha 门互为前提（手册自身的 sha 就是门的基准），回填即造成「入库件 ≠ 包内件」，与 0.18.0 旧手册事故同型。0.19.0 的处置是 **A 案**：已交付 test-docs 一字节不动，读数走归档卷 `tests/manual/0.19.0-container-readings.md`（笔 `f871264`）。同理，**附录 B 那条门只认 `cmp` 逐位相同（包内件 vs 入库件）**，不接受 sha 近似，也不把「回填后重出包重跑门」当默认解法。

## 11. 依赖与待办（交给 Host / Architect）

**需要 Host 在脚手架票里加（QA 不在 write 区，不自行动 `package.json`）**

| 包 | 用途 | 建议版本 |
|---|---|---|
| `vitest` | 测试运行器 | 与脚手架一致 |
| `@vitest/coverage-v8` | 覆盖率 | 同上 |
| `jsdom` | L2 DOM 环境 | 最新稳定 |
| `@playwright/test` | L3 | 最新稳定（Playwright 1.4x） |
| `memfs`（可选） | 文件系统测试 | 最新稳定 |
| `fast-check`（P2 再要） | 属性测试 | 暂不 |

**配置要求**

1. 默认 `pnpm test` 的 include 覆盖 `packages/**`、`apps/**`、`tests/**/*.test.ts`（**exclude `tests/e2e/**`**）；perf 护栏随默认测试跑，`pnpm test:perf` 只用于单独看数字，`pnpm e2e` 跑 Playwright。
2. 根 `tsconfig` 覆盖 `tests/**`，且必须在依赖装好之后再纳入（见 `tests/README.md` 的顺序要求）。
3. 根 `playwright.config.ts`：webServer 指向渲染层 dev server，仅 chromium，`trace: 'on-first-retry'`，动画降级。
4. CI 只建 `windows-latest` 一条 job 跑 `pnpm test` + `pnpm typecheck` + E2E；不建 macOS/Linux job（目标平台唯一）。容器内（Linux）跑的单测只作快速反馈，不作为 Windows 平台验收结论。

**需要 Core/Host 提供的接口（否则 L3 无法成立）**

1. 渲染层浏览器独立启动入口 + `window.api` 注入点。
2. `data-testid` 命名规范（`md-*`）与关键节点清单。
3. 自动保存状态可观察（状态栏文本或 DOM 属性），供 E2E 等待。

**待 Architect/Chief 确认**

1. 性能基准的跑法（CI nightly 还是本地手动）——影响门槛是否硬挂。
2. ~~目标用户画像~~ → 已定：技术写作者（`docs/spec/wave-0.md` 决策 15）；C1/G1 升 P0 进 M1a、D1 升 P0 进 M1b、L3 留 P1。
3. ~~M1 是否拆 M1a/M1b~~ → 已定：拆（决策 16）；E2E 首批补 C1 一条，共 13 条。

## 12. 变更记录

| 日期 | 版本 | 变更 |
|---|---|---|
| 2026-11-12 | v0 | 首版：五层测试边界、CM6 测法、E2E 计划与 12 条关键路径、性能门槛、门禁与双轴 review 流程 |
| 2026-11-12 | v0.1 | 目标平台收敛 Windows 11：E2E 只跑 Windows Chromium、路径表驱动、CI 仅 windows-latest；补 CRLF/OneDrive/IME/高 DPI 手工项；说明 2 万行是加强基线 |
| 2026-11-12 | v0.2 | 画像=技术写作者：C1/G1/D1 升 P0，E2E 首批 12→13 条；M1a/M1b 拆分同步；待确认项 2/3 关闭 |
| 2026-11-12 | v0.3 | 新增 §2.4（全语法矩阵的纯函数落点）与 §4.5（15 条语法 E2E 用例 + 统一渲染断言配方）；front matter/脚注/TOC/高亮上下标/任务列表/自动链接的单测与 E2E 分工写死；关联 `syntax-coverage.md` |
| 2026-11-12 | v0.4 | S1 绊线落地：`tests/e2e/block-markers.spec.ts` 4 条（hr / 围栏 / 列表标记 / 引用）用 `test.fail()` 记预期失败；§4.5 标注 S07/S14/S15 已随 decision 18 转 P0 在办；E2E 集合口径更新为 26 passed（含 4 条 xfail）/ 0 skipped |
| 2026-11-17 | v0.5 | 宽度相关断言改最不利字体度量（每字 14px CSS）驱动、禁容器实测像素值（M1-79 根因：容器 Noto ~8px/字 vs 真机 ~13px）；§10 增「真机专有项」手册节规矩（每条写容器为何测不到）与 Mica 登记条——Chief 令，0.8.1 批次 |
| 2026-11-17 | v0.6 | §5.2 补「读数判定口径」：单跑不定生死、同树 ≥3 跑报中位数＋极差、区间跨线判骑线（不判红绿、强制立优化票）；门线不动、门内收紧线（M1-89）不代门线。M1-85 裁定③补实——M1-85 票面原记「已同步进 docs/parity」当时实际未落笔，本次补落 |
| 2026-11-19 | v0.7 | 新增 §5.4「读数留档」：M1-103 甲案分帧预算基线（QA 首次装载读数 1200/5000 两档＋形状声明＋与 Core state 构建探针不可比声明＋每帧 8ms/≤17/≤34 帧预算与不切片阈值＋验收三条）；装置物化定位＝读数装置、非硬门（Chief 令；Architect 代记，维护归 QA） |
| 2026-11-19 | v0.8 | §5.4 三跑中位升主读数（单跑降参考、注 loadavg 4.69，补 §5.2 违规）；预算 5000 档 ≤34→≤35 帧、验收④尾窗基线按档（5000 档 0／1200 档 198 ms）；尾窗定性订正为稳定复现＋挂围栏归零对照腿；物化路径 sha256/commit `3aa0e2f` 与字节数 61,194→61,198 订正入节（Chief 三令；Architect 代记，维护归 QA） |
| 2026-11-19 | v0.9 | §5.4 围栏归零对照腿结果落地：语言/高亮预热不成立，尾窗暂归「块结构自身的延迟任务」（未归因完毕，不写已定位）；5000 档 0 条候选解释照 QA 原话记候选；撞窗 caveat 与干净窗口补跑待裁照记（QA 三臂三跑；Architect 代记，维护归 QA） |
| 2026-11-19 | v1.0 | §5.4 5000 档主读数表字节订正 262,974→**262,978 B**（QA 机读：入库装置三跑 6 条 `bytes:61198/262978`，`Buffer.byteLength` 自报；262,974 系物化前探针值，与 61,194 同源——物化改名每档 +4 B）；围栏归零对照腿干净窗口轮结案（loadavg 5.87–6.42：fenced-nolang 尾窗中位 190、no-fences 179，与脏窗轮及基线重合，结论不变不受窗口污染）；参考表保留物化前首跑真值 61,194／262,974 并注缘由（Chief 代提交 `cc90ebf`、Architect 名下；Architect 代记，维护归 QA） |
| 2026-11-19 | v1.1 | §5.3 新增 **pageerror 归类**规则（Chief 令原话照录）：页面未捕获异常默认按产品失败记 `judge=fail`／`EXIT=0`；仅当异常栈命中探针注入标识（探针文件名或注入函数名）才降装置失败 `EXIT≠0`，并写降级理由与栈顶。规则用于后续跑批，本批（M1-107）evidence 0 pageerror，不改现有读数 |
| 2026-11-19 | v1.2 | §5.4 新增 v2 AB 装置对照腿小节：装置家族链（v2.1→**v2.2 `eb22648`** 现行两腿）＋对照口径（v1 降历史参考、两套装置不得混比）＋新 5000 档形状声明（837,627 B／50,005 行，**不与 v1 的 262,978 B 比较**）＋v2.1 修前三跑存证（QA 决定以 v2.2 九跑取代、Chief 认可）；v2.2 修前九跑进行中，读数出后续记（Architect 代记，维护归 QA） |
| 2026-11-19 | v1.3 | §5.4 v2 小节续记：5000 档形状按 QA 原文补全并订正为 **5,000 个带 lang 围栏**（1200 档原文打头＋追加 1201–5000 块、每块三行 js 围栏带 `block N`；Chief 订正「500 个」系 v1 旧形状之语）；v2.2 修前九跑读数落地，Chief 收为对照组基线（1200 档 190.8/259.9/232、5000 档 838.4/1123.5/1001 自成基线、big 档 143.7/157.6/173；na 聚合标签已生效、跨版本不许并排比），after 腿进行中（Architect 代记，维护归 QA） |
| 2026-11-20 | v1.4 | §5.4 新增 M1-108 同帧消费修复的三档同装置对照：改前 `f071261`／改后 `86d7aa9`·树 `8dbcfe3`，两批各 18 条腿读数，1200-blocks／big／5000-blocks 各记 openMs·maxLongtask·tab·focus·未归因·闭合率（B 腿主、A 腿对照）＋5000 会计段群内原话＋对账三档「算术对账差值」（差额 4.9／1.1／8.4 ms，禁写「已证明无净新增」）＋`highlightInitiatedBlocks` 分档适用范围＋键入尾峰值只报数（5000 首击冷启、存量挂 M1-103）＋`focusModeSync` 两笔由现成 `maxMs` 拆开（seq 探针取消、不加段名、装置不动、挂 M1-109）＋三条脚注（1200 改前 1 跑异 worktree／`pnpm check` EXIT 未机读／big `CLOSURE-OVER` 口径事实与两窗行号）；Chief 批「§5.4 这一笔」，QA 落笔 |
| 2026-11-20 | v1.5 | 新增 **§5.5.1 报数口径五条判据**（Chief 批「写成判据、别写注意」）：①inclusive 桶不可相加且引用大数须标 inclusive/self-time；②未采到≠0（composite 桶原始 0 条记「未采到」）；③两仪表段差必须分解为「均值/中位口径差」＋「段差」，只给总数视为未达标，且须先自证同一跑内两仪表配上对；④装置自证门——`COLLECTED>0`／预期 marks／配对键数相等，空产出判装置红，本轮三处装置红两处属「全桶 null 的绿」；⑤窗口族纪律（sha 打实际加载 URL、同族只留被测 server、杀净验空）；附两条不入五条的装置纪律：逐键序列留到关票（群规 9 对本票特批挂起）、发现发不计入读数且 CM6 6.43 无 `cmView`（React fiber ref 可达）。依据＝M1-118 配对仪器＋CDP 剖面两发实测（QA 落笔） |
| 2026-11-20 | v1.6 | §5.5.1 ③ 后半句订正（Chief 令）：原写「`dtff` 首键 > `__lat` 全域 max ⇒ 两者没配上对、相减无效」写反了——配对跑 `pairedOk=true`、键序↔dispatch 序全配对，两仪表量的是**同一批键**，系统性少算 ~28ms 是**段长不同**不是未配对，原句字面会把唯一有效的「口径差＋段差」拆法判掉。改为：首键恒大于 `__lat` 全域 max 时**先按段长不一致处理**，须给「口径差＋段差」两项分解（本轮 5.9／5.7＋28.8／28.3），此时不得据此判未配对、不得拒绝该拆分；段差定性为「多等一帧／等排空」等**结构差**之前不许计入每键成本。保留有效半句：只给总数视为未达标。其余四条不动（QA 落笔） |
| 2026-11-21 | v1.7 | 新增 **§5.7 跑批环境门约 v4.1**（Chief 2026-11-21 UTC 令，QA 定稿；替换 v4 旧 loadavg 门）：主门硬三条——`PSI cpu some avg60 ≤ 5.0` 且 `PSI io full avg60 ≤ 5.0` 且「其他 perf 进程数＝0」（起跑前采一次，不过不起跑、记 `GATE-WAIT` 不当 invalid）；参考列照记不判红——`loadavg(1m)/nproc`、`PSI cpu some avg10`、`PSI io full avg10`；收窗静置 ≥15 s 再采同组值、只作环境记录不判红；invalid 仍只留装置身份类，环境波动不进；回报口径必须 PSI＋loadavg 两列同现并写「loadavg 已降为参考、不作门」。理由照录：loadavg 是宿主全局 runnable 含其他租户、PSI cpu 实测 0.00 已否掉排队，换门不是为了让读数好过。同时作废 v4 头注释「`loadavg(1m)/nproc>0.15` 判该发 invalid」判法（把行情当身份），历史读数不追改（QA 落笔） |
| 2026-11-21 | v1.8 | 新增 **§5.8 窗态前提与配置类起跑前置**（Chief 2026-11-21 UTC 群令三条照录＋一条窗态前提，QA 落笔）：①配置类前置（`M1123_END_SETTLE_MS` 未设或 ≥15000、实测静置 ≥15000）不满足＝不起跑、记 `SETTLE-CONFIG-FAIL`，**不算 invalid、不占补发、不产生读数**；②主门任一取值 `null` ⇒ 不起跑（`GATE-WAIT` 原样记 null），不许把 null 当 0 或当通过；③连续 `GATE-WAIT` 满 30 分钟必须报一行，等门期间不许放宽门线/改判据/调小 settle；④窗态前提——本窗 out 装饰构建视口门控，装载窗态已建 15 块，「装载窗态全建」不存在，`reachedAll`（`perBlock.length ≥ 15003`）作废、通过门改「构建停稳（3×300 ms 零增量）」、已建覆盖降 info，不走全建态；⑤无区分力 ≠ 归因不成立（只许写「装载窗态无区分力，需换测量态」，禁写「归因不成立」「判据 A 被否」）；⑥换态方向（受控滚动 ≥200 块、两臂同步骤同步长、已建数差 ≤5%）**仅预登记、未生效**，生效需 QA 复判＋票面改＋Chief 发令，QA 复判待钉三项（已建数口径／滚动步骤／门值字段与 5% 取中位还是单发）；⑦装置红／`GATE-WAIT`／`SETTLE-CONFIG-FAIL` 三类没产出读数的起跑不算发、不进判决、不占补发，报告须写明正式读数条数 |
