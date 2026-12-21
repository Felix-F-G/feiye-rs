# editor-core 设计（W0-3 设计产物）

- **状态**：草案 v1.3（已对齐 ADR-0001、ADR-0002、票 W0-4；Windows-only 见 §0.1，双运行时边界见 §0.2）
- **写区**：`packages/editor-core/**`
- **上游**：`markdown-core`（`BlockKind`/`BlockInfo`/`BlockAttrs`、大纲）
- **下游**：`apps/desktop`（组合根注入 widget registry）、`packages/widgets`（只实现契约）

这个包负责：把「Markdown 文本 + 选区 + 视口」变成 Typora 观感的可编辑界面。含 CM6 组装、实时预览装饰管线、模式、键位、撤销、IME 保护、性能预算。

不负责：文件读写/自动保存（Host）、具体渲染 KaTeX/Mermaid/图片（Widgets）、AST/大纲/导出（markdown-core）、颜色字号（themes）。

一句话：editor-core 对外只有 `createPreviewExtension` 与 `EditorEngine` 两个入口；CodeMirror 细节一个都不出去。

---

## 0. 与既有决策的对齐（先读）

本文不重新发明架构，只在 ADR 之下填细节：

| 决策来源 | 内容 | 本文落点 |
|---|---|---|
| ADR-0001 | 依赖方向；widget 契约定义在 editor-core、实现由 widgets、组合根注入 | §2、§7 |
| ADR-0002 | 源码即真相；块级展开；四段管线（扫描/判定/构建/提交） | §2、§3 |
| 票 W0-4 | `createPreviewExtension(options)`、纯函数 `buildDecorations({doc, blocks, selection, widgets})`、`goToBlock` | §2.8 |
| 票 W0-3 | `BlockKind`/`BlockInfo` 由 markdown-core 导出，lezer 侧映射到同一套类型 | §3.1 |

**四个待统一的契约冲突**（我提出，需 Architect 落 ADR 修订 / Chief 拍板）：

1. **widget 契约命名（Architect 已裁，ADR-0001）**：`WidgetDescriptor`/`WidgetContext`/`WidgetInstance`/`WidgetEnv` 四名为准，`Factory`/`Handle` 是弃用别名、不并存。本文 §2.3 按这四名执行；`renderToHtml` 的 `view.env` 即 `WidgetEnv`。
2. **`kind` 字符串风格（Architect 已裁，ADR-0001）**：全 kebab，6 类——`image`/`math-inline`/`math-block`/`mermaid`/`html`/`table`。围栏代码块不做 widget；`toc` 不进 v1（M0-5/M0-6 是大纲数据与侧栏，将来要文档内 `[TOC]` 块再新增 kind）。
3. **块模型类型名**：ADR-0001 写 `BlockKind`/`BlockRange`/`BlockAttrs`，票 W0-3 写 `BlockKind`/`BlockInfo {kind, from, to, depth?, attrs}`。建议以票为准（`BlockInfo`），ADR 里 `BlockRange` 改成对 `BlockInfo` 的引用。
4. **widget 输入（已按 ADR-0001 收口）**：`node: MdNode` 是数据来源，但**由 editor-core 从 lezer/source 投影构造**、只填该 kind 需要的字段（§2.3/§2.4），不是 remark 解析结果；导出侧给真 `MdNode`。两边字段同名，才能共用一个渲染器。`source` 是渲染失败时的兜底原文。
   **`MdNode` 的定义权在 `@md-studio/markdown-core`**（Chief 11-12 裁）：`export` 包禁止 import `editor-core`，而 M0-9 的 `renderToHtml` 签名要用它；定义在 editor-core 等于逼 export 抄一份或用 `any`。editor-core 的 `widget-api.ts` **只 re-export，不重复定义**；形状是 mdast 同形的白名单子集（不是 mdast 任意节点）。`math`/`inlineMath` 靠 `remark-math` 的声明合并进 mdast，由 M0-1 一并落地。

**一处我改主意的地方（与 Widgets D3 一致）**：**代码块不是 widget**。上一版草案把 `code-block` 列成 widget，会让「代码要能直接编辑」变成 widget 内嵌编辑器，选区/撤销/搜索全断。正确做法见 §2.5：围栏行隐藏、代码内容留在文本里、语言高亮用 CM6 嵌套语言包。Widgets 的 DESIGN D3 结论正确，我这边改。

### 0.1 平台假设：Windows 11 x64（唯一目标）

Chief 11-12 定：只做 Windows 11，不做 mac/Linux 分支，不写 Cmd 兼容层。本包据此收口：

- **键位**：一律写 `Ctrl-` 字面量，**禁止 `Mod-` / `defaultMod`**。CM6 的 `Mod-` 在 mac 上是 Cmd，在这里是没必要的抽象，还会让键位表出现两套真值；自定义 keymap 全部 `Ctrl-b`、`Ctrl-1` 这样写。用户改键位由 Host 存字符串，本包只解析 `Ctrl/Alt/Shift` 组合。避开 Win11 系统键与输入法热键：不用 `Win-*`，不用 `Ctrl-Alt-*`、`Ctrl-Shift-*`（输入法切换区）。
- **行尾**：**CRLF 与混合换行原样保留，编辑器内部不归一化**（修正上一版 §6.5 的「进编辑器前归一化」）。用户没编辑的行，字节不能变；一个混合换行文件编辑后仍是混合换行。CM6 的 `State.lineBreak` 自动识别 `\r\n`/`\n`/`\r`；lezer 位置按原始文本的 UTF-16 offset 计，`\r` 也算 1。
- **路径**：本包不碰文件路径。只对链接文本做「看起来像本地文件」的判定，`C:\...`、`\\server\share`、`file:///C:/...` 都按原样交给 Host 校验；不写 posix 假设，不用 `path.posix`、不假设 `/` 分隔。
- **IME**：重点是 Windows 微软拼音（含兼容模式、Defender 输入法场景）。组合期间冻结装饰的约束就是为它定的（§6.1）。
- **显示缩放/DPI**：125%/150% 是常态，行高用无单位倍数（`1.6`），禁止写死 px 或假设 1 CSS px = 1 物理像素；widget 测量值一律当小数。
- **剪贴板**：复制只出 `text/plain`（markdown 源码），`text/html` 富文本由 Host/export 负责；粘贴以 `text/plain` 优先，图片/文件由 Host 落盘后回 `applyEdit`。
- **不做**：mac 的 `Cmd`、全屏原生手势、Linux 的 xdg 路径、UI 中的平台分支代码。主题/字体只按 Windows 字体栈（Segoe UI / Microsoft YaHei UI / Consolas）。

### 0.2 双运行时假设（Electron 渲染层 / 纯浏览器）

Chief 11-12 定：**浏览器预览优先**，渲染层会跑在 `file://` 或 `http://` 下，不能假设 Electron API 存在。editor-core / markdown-core 因此是「同构包」：在 Electron 渲染进程与普通浏览器里跑的是同一份代码，没有运行时分支。

**硬边界（任何一条破例都算 bug，code review 直接打回）：**

- 不出现 `window.electronAPI`、`require('fs')`、`node:fs`、`node:path`、`process.cwd()`、`__dirname`、`app.getPath()`。全仓库搜得到即失败。
- 不用「环境探测」决定行为：不写 `if (typeof window !== 'undefined')`、`if (window.electronAPI)`、`process.versions.electron`。需要平台能力就**注入**，注入什么就跑什么——这样浏览器 E2E 和 Electron 真机走同一条路径，行为差异只可能来自注入的实现。
- 文件读写**不经过 editor-core**：`openDocument({text})` 收文本、`applyEdit` 改文本、脏标记变了发事件；磁盘是外壳的事。`FileService`（`readText`/`writeText`/`watch`/`recent`）定义在 `packages/host`，由 `apps/desktop` 注入给外壳，editor-core **不 import 这个接口**——因为它一个方法都用不上。
- editor-core 只消费两个注入能力，签名写进 `EditorEngineDeps`：

```ts
export interface EditorEngineDeps {
  /** 资源解析：把 markdown 里的 src 变成可加载 URL。
   *  Electron: file:// 或自定义协议；浏览器: baseUrl + 相对路径、blob:、http(s)。
   *  返回 null = 解析不了，调用方降级为链接文本 / alt 文本，绝不抛。 */
  resolveAsset(src: string, docPath: string | null): string | null
  /** 打开外部链接（Ctrl+点击）。Electron: shell.openExternal；浏览器: window.open。 */
  openExternal(href: string): void
  /** 读不到也要能跑：默认值 resolveAsset → 原样返回 src，openExternal → no-op */
  readonly widgets?: WidgetRegistry
}

export function createEditorEngine(host: HTMLElement, deps: EditorEngineDeps): EditorEngine
```

- 路径字符串只有两种情况：`docPath` 是外壳给的不透明字符串（不解析、不拼接、不当 URL 用），或 `src` 原样进 `resolveAsset`。**没有绝对路径就活不下去的代码不许合**：浏览器里 `docPath` 可以是 `null`（新建未命名文档），此时相对图片一律走 `resolveAsset(src, null)`，失败显示 alt/链接文本。
- `file://` 的现实限制：`fetch`/XHR 被 CORS 挡，`<img src>`、`<link>`、`<iframe>` 可以；Web Worker 在 `file://` 下多数浏览器不给起（Shiki 走 worker 的方案要能在主线程 fallback）。这条进 Widgets 的约束，我这边只保证 `resolveAsset` 返回的字符串可以直接塞进 `src` 属性。
- `markdown-core` 天然同构（纯 TS，无 DOM/Node 全局）：`parseDocument` 只吃字符串。禁止 `Buffer`、`process`、`node:*`，YAML 解析用 `yaml` 包的浏览器构建。
- **纯函数 `buildDecorations` 是双运行时的最大红利**：Playwright E2E 里可以直接 `import` 它断言装饰结果，不必靠截图猜；Node 单测里跑同一份 fixture。所以它今后也不许引入 DOM（不建元素、不读 `getComputedStyle`），需要测量的事一律放 `requestMeasure`。
- 开发容器是 Linux，目标机是 Windows：本包不因宿主机是 Linux 而出现行为差异，测试里也不读宿主路径。E2E 用 Vite dev server + 浏览器模式，不启动 Electron。

---

## 1. EditorEngine：深模块接口

### 1.1 草案

```ts
export type EditorMode = 'hybrid' | 'source'

export interface OpenDocumentInput {
  path: string | null          // 磁盘路径；null = 未命名
  text: string                 // 原样内容：不 trim、不归一化换行；BOM 已由 Host 剥离（§0.1）
  version?: number             // Host 侧快照版本，默认 0
}

export interface SelectionRange {
  anchor: number               // UTF-16 offset，与 text 同坐标系
  head: number
}

export interface EditorStateSnapshot {
  path: string | null
  version: number
  dirty: boolean
  mode: EditorMode
  lineCount: number
  selections: readonly SelectionRange[]
  outline: readonly Heading[]      // 来自 markdown-core，防抖更新
  renderErrors: readonly RenderError[]
}

export interface RenderError {
  kind: string                     // widget kind
  from: number
  to: number
  message: string
}

export type EngineEvent =
  | { kind: 'state'; state: EditorStateSnapshot }
  | { kind: 'render-error'; error: RenderError }

export type EditSpec =
  | { kind: 'replace'; from: number; to: number; insert: string }
  | { kind: 'insert-at-cursor'; text: string }
  | { kind: 'set-selection'; ranges: readonly SelectionRange[] }
  | { kind: 'batch'; edits: readonly EditSpec[]; userEvent?: string }

export interface EditResult { changed: boolean; version: number }

export interface ViewPrefs {
  focusMode: boolean
  typewriterMode: boolean
  lineNumbers: boolean
}

export interface EditorEngine {
  openDocument(input: OpenDocumentInput): EditorStateSnapshot
  applyEdit(edit: EditSpec): EditResult
  subscribe(listener: (event: EngineEvent) => void): () => void
  setMode(mode: EditorMode): void
  setViewPrefs(prefs: Partial<ViewPrefs>): void
  runCommand(id: CommandId, args?: CommandArgs): boolean
  getState(): EditorStateSnapshot
  getText(): string                // 只在保存/导出时调；不进 snapshot，见 §6.2
  goToBlock(offset: number): void  // 大纲侧栏跳转（票 W0-4 要求）
  dispose(): void
}

export function createEditorEngine(opts: {
  host: HTMLElement
  widgets: WidgetRegistry          // 组合根注入；测试注入 fake
  theme?: 'light' | 'dark'
  onRenderError?: (e: RenderError) => void
}): EditorEngine
```

创建与挂载分开：`createEditorEngine` 只拿容器与依赖，`openDocument` 才产出文档状态；同一引擎可以连续切文件而不重建 view。

### 1.2 为什么是这些方法（票里 5 个 + 5 个）

- `runCommand`：原生菜单/工具栏/命令面板要触发「加粗、插入链接」等动作。没有它，壳要么知道 30 个 CM6 命令（实现漏出 seam），要么每个动作一个方法（接口变浅）。动作在包内命令表里，壳只认字符串 id。
- `getState`：事件流外的一次性同步读；否则 React 壳得自己维护状态副本。
- `getText`：保存/导出时取全文。**故意不进 snapshot**：1 万行文档每按键 `doc.toString()` 是 O(n) 分配，吃掉 16ms 预算（§6.2）。
- `setViewPrefs`：专注/打字机/行号是界面偏好，不是文档模式；塞进 `setMode` 会让取值组合爆炸。`reconfigure` 实现，不进历史。
- `goToBlock`：大纲、TOC、搜索跳转的统一入口。放引擎里而不是壳里，因为跳转前后要做展开、`requestMeasure` 校正、滚动锚点，这些只有引擎知道。

### 1.3 内部藏了什么

`EditorView` 生命周期、extensions 组装与 `reconfigure`、预览管线（§2–§3）、widget 适配器与注册表、键位/命令表、markdown 输入规则、IME 保护（§6.1）、撤销策略（§6.4）、dirty 追踪、滚动锚点、专注/打字机、性能埋点（dev 下 `window.__editorPerf`）。

### 1.4 外部只见什么

一个状态快照 + 动作入口。**不出现任何 CodeMirror 类型**：没有 `EditorState`、`EditorView`、`Decoration`、`Transaction`、`ChangeSet`。`EditSpec` 传绝对 offset + 文本，不漏 `ChangeSet`。

### 1.5 删除测试

删掉 EditorEngine，复杂度在 5 处重现：React 壳（挂 view + 组扩展）、Host 自动保存（订阅 + dirty）、菜单/命令（绑定 30 个命令）、大纲面板（解析 + 跳转）、搜索替换（选区定位）。这层是赚的。

### 1.6 测试 seam

| seam | 形式 | 覆盖什么 |
|---|---|---|
| S1 `buildDecorations` | **纯函数**，Node 里跑，零 DOM | 隐藏/保留的字符范围、活动块判定、widget 位置（票 W0-4 的主 seam） |
| S2 `createPreviewExtension` | jsdom + fake registry | 挂载、widget 生命周期、`destroy`、不产生文档变更 |
| S3 `EditorEngine` | jsdom | 打开/编辑/订阅/模式/撤销/跳转 |
| S4 IME | Playwright + CDP | 中文组合输入不被打断（§6.1） |

**S1 是整个项目最重要的 seam**：块 + 选区 → 装饰规格，纯数据进、纯数据出。它不 import CM6 运行时（只用类型），所以能在 Node 里毫秒级跑表驱动测试。

---

## 2. 装饰管线与 widget 契约

### 2.1 四段（ADR-0002）在代码里的落点

```
① scanBlocks(state)                editor-core（lezer 树）→ BlockInfo[]（markdown-core 的类型）
② activeBlocks(blocks, selection)  纯函数 → 活动块集合
③ buildDecorations({doc, blocks, selection, widgets})  纯函数 → DecorationSpec[]
④ commit(specs)                    ViewPlugin：只取视口 ±1 屏，转 DecorationSet + atomicRanges
```

- ①②③ 都是纯数据，可在 Node 里断言；④ 才碰视图。
- ④ 的视口化保证成本与文档长度无关（§6.2）。
- 装饰**永不进事务**，文档内容与渲染完全解耦（ADR-0002 硬约束）。

### 2.2 `DecorationSpec`（③ 的输出，④ 的输入）

```ts
export type DecorationSpec =
  | { type: 'hide'; from: number; to: number }                       // 零宽 replace，隐藏标记
  | { type: 'mark'; from: number; to: number; className: string }    // 行内样式
  | { type: 'line'; from: number; to: number; className: string }    // 行样式（标题、代码块底、聚焦）
  | { type: 'widget'; from: number; to: number; kind: string;
      block: boolean; source: string; attrs: Record<string, unknown> }
  | { type: 'atomic'; from: number; to: number }                     // 光标不可落入
```

`hide` 与 `atomic` 分开：`hide` 只影响显示，`atomic` 影响光标/选区吸附。列表 bullet 用「宽度守恒的小 widget」而不是 `hide`，因为缩进不能变（§2.4）。

### 2.3 widget 契约（editor-core 定义，widgets 实现）

以 ADR-0001 三个名字为准，补上运行所需的字段：

```ts
// packages/editor-core/src/widget-api.ts —— 只有类型，无运行时依赖
export const WIDGET_API_VERSION = 1

export type WidgetKind =
  | 'image' | 'math-inline' | 'math-block' | 'mermaid' | 'html' | 'table'

export interface WidgetContext {
  /** ADR-0001：数据来源。类型来自 markdown-core，但**由 editor-core 从 lezer/source 投影构造**，
   *  不是 remark 解析结果；只保证该 kind 需要的字段有值（见 §2.4），position/parent 不可信。
   *  类型本身从 markdown-core re-export，本包不重复定义（见 §0 第 4 条）。 */
  node: MdNode
  source: string                   // 原文兜底：渲染失败/未注册 kind 时显示
  /** 这一次实例的实际布局（段落只含该 widget → true，段落里有文字 → false）；
   *  与 descriptor 的 placement（kind 固有能力）是两个概念（ADR-0001 修订九）。 */
  block: boolean
  docPath: string | null           // 相对图片路径的基准
  resolveAsset(src: string): string | null
  reportError(error: unknown): void
  /** 异步渲染/尺寸变化后调用；由 editor-core 节流成 view.requestMeasure() */
  requestMeasure(): void
  theme: 'light' | 'dark'
  signal: AbortSignal              // destroy 时 abort
}

export interface WidgetInstance {
  dom: HTMLElement                 // create 必须同步返回
  /** ADR-0001 签名；node 是下一次投影，source 同步更新 */
  update?(node: MdNode, source: string): void
  destroy(): void
  /** 内容指纹：影响视觉的输入变了才更新，CM6 的 eq() 用它 */
  contentKey?(): string
  /** block widget 必须给：首帧高度估计 */
  estimatedHeight?(): number
  ignoreEvent?(e: Event): boolean
  /** 异步完成的信号，测试与导出用；编辑器不 await */
  ready?: Promise<void>
}

export interface WidgetDescriptor {
  kind: WidgetKind
  placement: 'inline' | 'block'
  create(ctx: WidgetContext): WidgetInstance
}

export type WidgetRegistry = ReadonlyMap<string, WidgetDescriptor>
```

硬要求（写进契约注释，Widgets 必须遵守）：

1. `create` 必须同步返回 DOM；重活进异步队列。
2. `create`/`update` 不许抛；抛了 editor-core catch 并把该块降级为源码。
3. widget 不许改文档；要改走 `applyEdit`（否则绕过撤销栈）。
4. `destroy()` 之后不许再写 DOM（异步渲染最容易在这里出错）。
5. block widget 必须给 `estimatedHeight`，否则滚动条会跳。
6. `apiVersion !== WIDGET_API_VERSION` → 拒绝加载，显示源码 + render-error。
7. `resolveAsset(src)` 返回 `null` 时**降级不报错**：图片渲染 alt 文本 + 原 src 的可点击链接，链接按原 href 显示；`docPath === null`（浏览器新建未命名文档）是正常情况，不许因此抛或空白。

（`node` 的来源：`MdNode` 类型从 markdown-core 导出；editor-core 不跑 remark，而是从 lezer 树 + 源码投影出该 kind 的字段——`image` 的 `url/alt/title`、`math` 的 `value`、`mermaid` 的 `lang/value`、`html` 的 `value`。投影由 scope 限定，不改字段名；字段对齐由 W0-4 的 fake widget 单测和 M0-3 的对齐用例守住。`source` 是兜底原文，widget 不许反向解析 mdast。）

### 2.4 语法 → 装饰规则（③ 的表）

| 语法 | 非活动块 | 活动块 |
|---|---|---|
| `#`/`##`… 标题 | `line:cm-md-h2` + `hide` 掉 `#` 与后随空格；行内样式照常 | 全部字符可见 |
| `**粗**`/`*斜*`/`~~删~~` | `mark:cm-md-strong` 等 + `hide` 分隔符 + `atomic` 分隔符范围 | 全部可见 |
| 「`code`」行内代码 | `mark:cm-md-code-inline` + `hide` 反引号 | 全部可见 |
| `[文字](url)` | `mark:cm-md-link` + `hide` 掉 `[]()` 与 URL（hover 可见） | 全部可见 |
| 列表 bullet/number/任务框 | **宽度守恒**小 widget（`•`/序号/复选框），缩进不变 | 显示原始标记 |
| `>` 引用 | `line:cm-md-quote` + 隐藏 `>` 但保持缩进宽度 | 显示 `>` |
| 围栏代码块 | `line:cm-md-block--code` 作用于内容行；**隐藏围栏行**；内容文字保留（可选中复制）；语言高亮走嵌套语言包 | 围栏行与内容全部可见 |
| 表格 | `widget:table`（Widgets 渲染只读表格，M0-3 并入；pending 期用 fake descriptor） | 整表源码（ADR-0002） |
| `[TOC]` 单独一行 | v1 不做 widget：源码显示；M0-5 之后若要文档内目录块再新增 kind | 源码 |
| `![alt](src)` | `widget:image`（独占段落 → block，否则 inline） | 源码 |
| `$…$` / `$$…$$` | `widget:math-inline` / `math-block` | 源码 |
| 围栏 info 为 mermaid | `widget:mermaid` | 源码 |
| HTML 块/行内 | `widget:html` | 源码 |
| `---` 分隔线 | `line:cm-md-hr` | 显示 `---` |
| 无法识别的节点 | **保持源码**，绝不吞字（ADR-0002 兜底） | 同左 |

`node` 投影字段（`MdNode` re-export 自 markdown-core，mdast 同形白名单子集，字段名与 mdast 一致；widgets 的 `renderToHtml` 与编辑期共用同一套读取逻辑）：

| kind | `node` 形状 |
|---|---|
| `image` | `{ type: 'image', url, alt, title }` |
| `math-inline` | `{ type: 'inlineMath', value }` |
| `math-block` | `{ type: 'math', value }` |
| `mermaid` | `{ type: 'code', lang: 'mermaid', value }` |
| `html` | `{ type: 'html', value }` |
| `table` | `{ type: 'table', align: readonly (AlignType|null)[], children: readonly MdTableRowNode[] }`；`MdTableRowNode = { type: 'tableRow', children: MdTableCellNode[] }`，`MdTableCellNode = { type: 'tableCell', children: [{ type: 'text', value: string }] }`（mdast 同形；单元格按 `|` 切、去掉两侧空格，行内格式 M0-3 再解） |

`[TOC]` 不在这张表里——v1 不做文档内目录 widget（M0-5/M0-6 是大纲数据与侧栏）。

**`node` 从哪来（两条产线，一个形状）：**

- 编辑期：editor-core 从 lezer 树 + 源码投影出上表字段。`BlockInfo.attrs`（`tex`/`lang`/`align` 等）是**本包内部**的 lezer 侧数据，**不进 widget 契约**；widgets 只看到 `node`。我 11-12 03:22 提的 `attrs.tex/.text/.rows` 方案作废。
- 导出期：直接把真 mdast 节点喂 `renderToHtml`，形状与上表一致（表格也是 mdast 形状，不做拍平）。**不需要 `toMdNode` 之类的转换层**——转换层一旦存在，就会出现两套读取器、两种表格渲染。
- 字段名一律与 mdast 同名（`value`/`url`/`alt`/`title`/`lang`），这样 `readImage()` 这类读取器在编辑期和导出期是同一段代码；字段表变更 = 契约变更，先改 ADR-0001。

**宽度规则**（排版稳定，Typora 同款观感）：强调/链接/行内代码的标记 → 零宽隐藏，文字会左移（Typora 也如此）；结构标记（列表 bullet、引用 `>`、任务框）→ 宽度守恒替换，内容缩进不能变。

### 2.5 代码块为什么不是 widget（修正上一版）

Widgets 的 D3 结论是对的：

- 代码块内容必须是**可编辑文本**。widget 化 = widget 里嵌一个小编辑器，选区、撤销、搜索、复制全断。
- 编辑期高亮用 CM6 嵌套语言（`LanguageDescription` 懒加载），导出用 Shiki（Widgets 负责），两边以 token 表对齐。
- 非活动态隐藏围栏行、内容行加 `cm-md-block--code`，看起来就是代码块且高度零跳变；活动态显示围栏，整块是普通文本。

所以 `WidgetKind` 里没有 `code-block`，也没有 `toc`（v1）；`table` **有**——它是预览态 widget（Architect 裁，渲染器在 M0-3，pending 期用 fake）。`mermaid` 是例外：内容要渲染成图，必须 widget。

### 2.6 更新语义（eq / updateDOM）

```
节点消失 / 出视口 → destroy() + signal.abort()
contentKey 相同  → CM6 eq() 为 true，DOM 复用，不调 update
contentKey 变了  → updateDOM → instance.update(source)
                  widget 内部整体重渲染（有 contentKey 兜底，不是每键都触发）
主题切换         → 不进 contentKey；widget 用 CSS 变量。mermaid 例外：key 含 themeId（Widgets DESIGN 已有结论）
```

**两条 Lead 验收条件（Chief 11-12，CM6 源码确认）**：`estimatedHeight` 在 `create()` 之前必须返回 `-1`——CM6 里 `PointDecoration.point()` 把 `-1` 当「未知」按 `oracle.lineHeight` 兜底，`0` 会被当成真的零高（`HeightMapBlock(len, 0)`），正是要消灭的先塌后弹；`WidgetInstance.estimatedHeight?` 保持可选、不给默认 `0`。`ctx.resolveAsset` 的 `null` 必须原样透传（widget 走 unresolved 占位），适配器禁止 `?? src` / 空串兜底；没注入 resolver 返回 `null` 是正常路径。

`contentKey` **由 widget 提供**（Widgets DESIGN §1.4），editor-core 只调用、不猜 AST 字段；覆盖不足 → 改了不重绘，覆盖过度 → 每键重绘，两个方向都是 bug，widgets 的 S3 测试守住。

**W0-4 的落地取舍（M0-3 再优化）**：适配器**不实现 `updateDOM`**，content 变化走「destroy + 重建」。原因：CM6 的 `updateDOM` 成功路径不会调用旧 widget 的 `destroy()`，会漏 `signal.abort()`；重建路径的 `destroy()` 一定被调到，`abort` + `destroy()` 恰好一次可断言。为了不让光标移动把块级 widget 全销毁重建，`MarkdownWidget.eq()` 只比 `kind + block + source + theme`，且块级 widget 实例在 StateField 里按 `(kind, from, to, source)` 缓存复用——`DecorationSet` 相等，CM6 就不动 DOM。

### 2.7 错误态与「何时显示源码」

| 情况 | 行为 | 谁负责 |
|---|---|---|
| 块在活动集内 | 显示源码，不创建 widget | editor-core |
| 未注册的 kind | 显示源码 + dev 警告一次 | editor-core |
| `apiVersion` 不匹配 | 显示源码 + render-error | editor-core |
| `create`/`update` 抛错 | 源码 + `.cm-md-widget-error` 角标 + render-error | editor-core |
| 异步超时（mermaid 5s / 图片 800ms） | 保持骨架屏，不降级源码 | widget |
| 资源缺失（图片 404/附件不存在） | 占位框 + 文件名（**不是源码**） | widget |
| mermaid 语法错误 | 错误态：源码 + 原因 + 重试 | widget |

错误抑制：按 `(kind, hash(source))` 记忆，文档再变才重试，避免每帧重炸。`render-error` 是事件不是异常：编辑器永远可用，最坏退化成看源码，不能阻断输入。

### 2.8 `createPreviewExtension`（票 W0-4 的公开入口）

```ts
export interface PreviewOptions {
  widgets: WidgetRegistry
  mode?: EditorMode              // 默认 'hybrid'
  theme?: 'light' | 'dark'
  docPath?: string | null        // 相对图片路径的基准
  resolveAsset?: (src: string, docPath: string | null) => string | null
  openLink?: (href: string) => void   // Ctrl+点击；不注入则只留 data-href
  onRenderError?: (e: RenderError) => void
}

export function createPreviewExtension(options: PreviewOptions): Extension

export function buildDecorations(input: {
  doc: string
  blocks: readonly BlockInfo[]
  selection: readonly SelectionRange[]
  widgets: WidgetRegistry
  tree?: SyntaxTree              // 行内标记范围；不给就只出块级装饰（少隐藏，不吞字）
  mode?: EditorMode
}): DecorationSpec[]

export function goToBlock(view: EditorView, from: number): boolean   // 引擎的 goToBlock 包它
```

`buildDecorations` 的输入不含 `EditorState`（只要 `doc: string` 与 offset），单测能在 Node 里跑；`createPreviewExtension` 里做 scan + active + commit 的胶水。票 W0-4 的验收标准逐条对得上。

**装饰分工（CM6 硬约束）**：`block: true` 的 replace 装饰**不能由 ViewPlugin 提供**（运行时报 `Block decorations may not be specified via plugins`）。所以块级 widget 由 `StateField` 提供（`EditorView.decorations.from(field)`，`docChanged || selection` 时重算），行内标记/widget 与 `atomicRanges` 留在 ViewPlugin。两边共用 `parseDocument(doc)` 的单条缓存，同一帧只解析一次。

**链接**：非活动块隐藏 `[`、`]`、`(`、URL、`)`（各自独立范围），文字 `mark` 带 `data-href`/`title`；Ctrl+点击 `mousedown` 走注入的 `openLink`，**不改文档、不进历史**。

### 2.9 CSS class 契约（给 themes）

**已实现、可被主题依赖**（`decorations.ts` 现在就会产出，改名等于破接口）：

`cm-md-h1`…`cm-md-h6`、`cm-md-strong`、`cm-md-em`、`cm-md-strike`、`cm-md-code-inline`、`cm-md-link`（带 `data-href`/`title`）、`cm-md-image-alt`（带 `data-src`）、`cm-md-math-inline`、`cm-md-quote`（引用块每行）、`cm-md-li cm-md-li--1..8`（列表项每行，层级 = 祖先 `list` 数，上限 8；**按行取最深**，一行只出一个层级类——父项的 `to` 覆盖子行，按块各自出类会让 `  - b` 同时带 `--1` 和 `--2`，缩进取决于 CSS 声明顺序）、`cm-md-block--math`、`cm-md-hr`。

非活动代码块的样式壳（M0-2）：`cm-md-code-block`（每行，背景/内边距）、`cm-md-code-block--first` / `--last`（首末行圆角与纵向内边距）、`cm-md-code-block--fence`（围栏行弱化）、`cm-md-block--code`（内容行等宽字体）、`cm-md-code-lang`（info string 上的语言标签，带 `data-lang`）。

**规划中、尚未产出**（别提前写样式，等对应票）：`cm-md-bullet`、`cm-md-task`、`cm-md-hidden-marker`、`cm-md-block--table`、`cm-md-widget`、`cm-md-widget-error`、`cm-md-focus-dim`、`cm-md-active-block`。表格非活动态是 block widget（`.md-table`，M0-15 冻结），不产出行 class。

主题变量统一 `--md-*`（与 Widgets DESIGN §3 一致），editor-core 只消费不定义。完整清单与 fallback 见 §2.10。

### 2.10 主题扩展（M0-10）

```ts
export function themeExtension(): Extension   // 模块级单例，重复调用返回同一扩展
```

- **只消费 token**：`EditorView.theme()` 生成的每条样式值都是 `var(--md-*, fallback)`，fallback 保证 `themes` 不在场（jsdom 单测、预览包未加载 CSS）时也可用；扩展里没有一个写死的主色。
- **不判断系统主题**：没有 `prefers-color-scheme`/`matchMedia`/`darkTheme`，也不生成 `[data-theme]` 规则。亮/暗由根节点 `data-theme="dark"` 切换 token 值（token 单源在 `themes`，ADR-0005），编辑器天然跟随；因此**换主题不需要重建 state 或 reconfigure**。
- **单例**：`EditorView.theme()` 每次调用都会产一个新 class + style module；做成单例，多标签页 `setState` 不重复插样式。测试口径也按这个来：`style-mod` 对每个 document 只建**一个** `<style>`（所有模块的规则拼进去），所以「`<style>` 元素个数」是恒真的、拦不住泄漏；断言的是**挂第二个 `EditorView` 后 CSS 文本不变**，并用「新调一次 `EditorView.theme()` 会让文本变长」作反证。
- **表格不重复实现**：表格是 block widget，`.md-table*` 样式单点在 `themes/widgets.css`（M0-15 冻结）；编辑器这边只保证 widget 子树继承正文 token（`&`/`.cm-content` 的 color/font-size/line-height）。
- **活动块高亮**：样式挂 `highlightActiveLine()` 产出的 `.cm-activeLine` / `.cm-activeLineGutter`；挂不挂由外壳决定，主题不强制。

**token 契约表**（与 M0-11 `themes/README.md` 对齐，Widgets 落文档；亮/暗两套值由 token 源给，`[data-theme="dark"]` 覆盖）：

| token | 用途 | fallback |
|---|---|---|
| `--md-font-family` | 正文/界面字体 | `"Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif` |
| `--md-mono-font-family` | 代码字体 | `Consolas, "Cascadia Mono", "Microsoft YaHei UI", "Courier New", monospace` |
| `--md-math-font-family` | 公式源码字体 | `"Cambria Math", "Latin Modern Math", Times, serif` |
| `--md-font-size` | 正文字号 | `16px` |
| `--md-line-height` | 行高（无单位） | `1.8` |
| `--md-fg` / `--md-bg` | 正文前景/编辑器背景 | `#1f2328` / `#ffffff` |
| `--md-fg-muted` | 次要文本（图片 alt、引用兜底） | `#57606a` |
| `--md-border` / `--md-bg-subtle` | 边框 / 弱背景 | `#d0d7de` / `#f6f8fa` |
| `--md-link-fg` / `--md-link-decoration` | 链接色 / 下划线 | `#0969da` / `underline` |
| `--md-caret` / `--md-selection-bg` | 光标 / 选区 | `#1f2328` / `rgba(9, 105, 218, 0.18)` |
| `--md-active-line-bg` | 活动行高亮 | `rgba(0, 0, 0, 0.03)` |
| `--md-line-padding-inline` | 行左右内边距 | `6px` |
| `--md-heading-weight` / `--md-heading-line-height` | 标题字重/行高 | `700`（h5/h6 600）/ `1.3` |
| `--md-heading-space-before` / `--md-heading-space-after` | 标题上下间距 | `0.8em` / `0.3em` |
| `--md-h1-size` … `--md-h6-size` | 标题字号 | `1.9em` / `1.55em` / `1.3em` / `1.15em` / `1.05em` / `1em` |
| `--md-quote-border-width` / `--md-quote-border` | 引用竖线宽/色 | `3px` / 独立 token（M0-45 起不再从 `--md-border` 兜底派生，值见 themes 单源） |
| `--md-quote-padding` / `--md-quote-fg` / `--md-quote-bg` | 引用内边距/字色/背景 | `0.9em` / `#57606a` / `transparent` |
| `--md-list-indent` | 列表每层缩进 | `1.5em` |
| `--md-code-font-size` / `--md-code-radius` | 代码字号/圆角 | `0.9em` / `4px` |
| `--md-code-block-bg` / `--md-code-block-padding-inline` | 代码块背景/左右内边距 | 独立 token（M0-45 起不再从 `--md-bg-subtle` 兜底派生，值见 themes 单源） / `1em` |
| `--md-inline-code-bg` | 行内代码背景 | `rgba(175, 184, 193, 0.2)` |
| `--md-strong-weight` | 加粗字重 | `600` |
| `--md-math-block-bg` | 块级公式背景 | `transparent` |
| `--md-block-gap` | 块级 widget 间距（M0-15 已在用） | `1em` |

已由 M0-15 契约占用的 token（不要改名）：`--md-space-1`、`--md-space-2`、`--md-table-width`、`--md-table-border-width`、`--md-table-head-weight`。

---

## 3. 扫描与活动块

### 3.1 扫描（①）

- 数据源：W0-4 用自带的 `parseDocument(doc)`——`@lezer/markdown` + `GFM` 直接解析。**不用 `syntaxTree(state)`**：宿主没给 `markdown()` 配 GFM 时，CM6 树里表格是 `paragraph`，会和 remark-gfm 对不上；自解析保证与 markdown-core 的块模型一致。代价是每次改动全量解析，M0-1 换成视口内增量树（`markdown({ extensions: [GFM] })` 由组合根统一挂）。
- 输出：`BlockInfo[]`（markdown-core 的类型），`kind` 用同一套 `BlockKind`：`heading | paragraph | blockquote | list | listItem | code | table | thematicBreak | html`。
- 列表嵌套的 `depth` 按缩进/父节点算；行内标记范围（`#`、`**`、链接外壳）由 lezer 的 `EmphasisMark`、`LinkMark` 等节点给出，不自己正则扫。
- 边界：空文档 → 空数组；只有空白 → 空数组；CRLF 不归一化，按原文本扫描（§0.1）。lezer 会把行尾 `\r` 算进块终点，`BlockInfo.to` 扣掉它，保证与 remark 的 `position.end.offset` 对齐（半开区间、不含换行）。

### 3.2 活动块（②）

- 选区与块 **相交** 即活动（不是包含）。多选区 → 所有相交块都活动。
- 折叠光标 → 光标所在块；光标在两个块之间的空行 → 该空行按源码显示（不产生活动块）。
- 表格/代码块/公式块：块内任意位置 → 整块活动（ADR-0002）。
- **活动块保留行级类，只露源码标记**（M0-2 定稿，QA 在 M0-10 提出）：活动块不出 `hide` / `mark` / `widget`，
  但 `cm-md-h1..h6`、`cm-md-quote`、`cm-md-li--N`、`cm-md-block--math`、代码壳这些**行级锚点类照挂**。
  理由：光标进入标题时字号不会掉回正文，引用竖线、列表缩进、代码块背景也不会闪断；
  这些都是样式不是字符，不违反「活动块一个字符都不隐藏」。
- 编辑器失焦 → 没有活动块，全部渲染。
- `source` 模式 → 全部活动（等价全源码），走同一条路径，不做特例渲染。

### 3.3 展开的滚动锚定

块展开/收拢、字体到达、widget 异步出尺寸都会改高度：

1. 展开前记 `view.lineBlockAt(head).top` 与 `scrollTop`；
2. `requestMeasure` 的同帧 write 回调里按块高差还原 `scrollTop`；
3. 不给展开加动画（ADR-0002），避免连续动画抢帧。

**实现（W0-4 已落）**：`requestMeasureKeepingAnchor(view)`——widget 的 `ctx.requestMeasure()` 只走它，不裸调 `view.requestMeasure()`。它在测量帧开始前取锚点（光标所在行）的块顶与 `scrollTop`，在同一个 `requestMeasure` 的 `write` 里把前后块顶喂给 `adjustScrollForAnchor`，`delta !== 0` 才写 `scrollTop`（不产生多余的滚动事件）。widgets 不碰 `view.scrollDOM`；Δ 补偿只有这一条路径。

---

## 4. 模式、命令、撤销

### 4.1 模式与视图偏好

- `setMode`：`Compartment.reconfigure`，不改文档、不进历史。`source` 保留语法高亮与行号。
- `setViewPrefs`：专注模式（非当前块降透明，`line:cm-md-focus-dim`）、打字机模式（选区变化后把光标行滚到视口中央，IME 期间禁用）、行号。

### 4.2 命令注册表（M0-12 定稿）

实现：`src/commands.ts`。**命令名即配置键**（Q9 的 seam）：`DEFAULT_COMMANDS` 是唯一默认表，`commandRegistry(overrides)` 只改键位、不改行为。

```ts
interface EditorCommand { readonly name: string; readonly label: string; readonly key: string; run: Command }
interface CommandRegistry { readonly commands: readonly EditorCommand[]
  keyFor(name: string): string | undefined       // 未知名字 → undefined
  keys(): readonly string[]                       // 冲突自检用
  keymap(): Extension }                           // 直接挂进 extensions
```

- **覆盖语义**：`overrides` 按 `name` 查表，命中才改 `key`；未知名字**静默忽略**，不让错字静默改键，也不让配置文件里的旧名字炸编辑器。
- **默认键位**（Windows 唯一目标，所以写 `Ctrl-` 而不是 `Mod-`，与 Typora Windows 版对齐）：

| 命令名 | 键 | 命令名 | 键 |
|---|---|---|---|
| `format.bold` | `Ctrl-b` | `block.heading1..6` | `Ctrl-1..6` |
| `format.italic` | `Ctrl-i` | `block.codeBlock` | `Ctrl-Shift-k` |
| `format.inlineCode` | `` Ctrl-Shift-` `` | `block.quote` | `Ctrl-Shift-q` |
| `format.link` | `Ctrl-k` | `block.bulletList` | `Ctrl-Shift-]` |
| | | `block.orderedList` | `Ctrl-Shift-[` |

- **行内命令语义**（`wrapMarkup`）：有选区 → 两侧加标记，选区覆盖正文；无选区 → 插入成对标记、光标居中；**已包裹则脱壳**（`**a**` 上再按加粗去掉，不叠第二层）。用 `state.changeByRange` 实现，多选区各自处理。
- **块级命令语义**：`toggleHeading(level)` 同级再按去掉、换级替换前缀、多行各处理、保留行首缩进；`toggleLineMarker` 负责引用/列表，引用不替换别的块标记；`insertCodeBlock` 无选区插空围栏、光标落中间空行，有选区则包围。
- **行变更后的选区**显式 `selection.map(changes, 1)`：默认 assoc 会把空行上按列表键的光标停在标记**前**。
- **IME 期间**：命令不进历史、不 `dispatch`（与 §6.1 同一条规则），由外层 `EditorEngine.runCommand` 守。
- 不在本票范围：`undo`/`redo`（CM6 `history()` 自带键位）、`select-all`（浏览器原生）、`insert-table`（M0-2 的表格编辑只做换格，不建表）。

### 4.3 撤销栈

- 单文档单 `history()`。`openDocument` 换 state = 清空历史（不跨文件撤销）。
- 程序化编辑全走 `applyEdit`，包内统一加 `Transaction.userEvent`，历史分组正确。
- 自动行为（列表续行、`**` 配对、粘贴链接）与按键必须在**同一事务**，撤销一次只退一次按键。
- **docChanged 后装饰必须全量重判**，不依赖 `RangeSet.map` 的增量修补；否则撤销后会留下「代码块还停在渲染态」的错位。
- 外部文件变更：有 dirty 时由 Host 弹冲突，用户选择后 `openDocument` 重载并清历史；不做三方合并。

---

### 4.4 表格与代码块的编辑（M0-2）

实现：`src/edit.ts`。纯函数在上（`splitTableCells` / `tableCellRows` / `adjacentCellTarget` / `tableBlockAt` / `codeBlockAt`），
CM6 绑定在下（`tableNavigation(dir)` / `indentInCodeBlock` / `dedentInCodeBlock`），`editingKeymap()` 合成一张键位表，
`createPreviewExtension` 已经带上它（外壳不必再接一次；要自己排键位就单独挂 `editingKeymap()`）。

- **表格活动判定**：`BlockInfo.from ≤ pos ≤ to` 即活动（表头、对齐行、末行末列都算），活动时零替换、`|` 与 `:---:` 原样可见；
  非活动且注册了 `table` descriptor 才整块换 widget（渲染在 M0-15，本包不产表格 HTML）。
- **Tab / Shift+Tab 换格**：行优先，行末回绕到下一行首格；到边界（首格后退、末格前进）**吞掉按键返回 `true`**，
  不让浏览器把焦点甩出编辑器。光标不在任何格内时，前进落首格、后退落末格。换格只改选区，不进撤销栈。
- **代码块 Tab**：单行在光标处插两个空格；跨行选区给每行行首各加两个空格。Shift+Tab 每行去掉至多两个前导空格。
  只在代码块内命中，其他位置返回 `false`，把 Tab 交还给外壳（本包不全局吃键）。
- **语言标签**：围栏 info string 就是标签，用 `mark` + `data-lang` 挂样式，不新造 widget，也不隐藏围栏行。
- **遗留**：末格 Tab 不自动追加新行；单元格内不做富编辑（Tab 只跳格，不选中整格内容）；列宽不可拖拽。
  这三条按票面属于 parity 审计后补，先保证语义正确。

### 4.5 写作快捷键的合成与优先级（M0-12）

实现：`src/shortcuts.ts`，`shortcuts({ overrides })` 一个扩展收口。`createPreviewExtension` 已经带上它，
外壳不必再接；顺序上 `editingKeymap()`（§4.4）必须在 `shortcuts()` **之前**，否则列表缩进的 Tab 会抢走表格换格与代码块缩进。

优先级从高到低：

1. `Prec.highest` 的 `Enter` → `continueMarkup`：`continueTaskList` → `exitEmptyListItem` → `insertNewlineContinueMarkup`（lang-markdown 自带）。
   - 任务列表由本包抢先处理：lang-markdown 不认 `- [ ]`（dist 里 0 处 `Task`），续行要补 `- [ ] `。
   - 空列表项由本包抢先处理：lang-markdown 默认把紧列表**撑成松列表**，Typora 是**退出列表**，口径不同，必须盖掉。
2. 命令注册表 keymap（§4.2）。
3. 输入规则 `EditorView.inputHandler`：成对插入 `( ) [ ] \` * _`，闭合符跳过；只在空选区、非代码节点内接管，有选区一律不接管（选区内输入就是要替换）。
4. `Tab` / `Shift+Tab` 列表缩进（固定两空格，不依赖 indent service，行为确定）。

**输入规则为什么用 `inputHandler` 而不是 `beforeinput`**：`inputHandler` 是公开 API、返回值直接决定是否消费这次输入，规则本体抽成纯函数 `autoPairInput(state, from, to, text)` 可单测；不碰 DOM、不改 `beforeinput` 语义，IME 组合输入本来就不走它。


## 5. 范围之外（本票不做）

表格网格编辑、图片缩放、导出、搜索面板 UI、协作。表格编辑在 M0-2 另开票，到时再定「整表源码 vs 编辑网格」。

---

## 6. 危险点清单

### 6.1 IME / 中文组合输入（最高优先级）

- 目标输入法：Windows 微软拼音（默认与兼容模式都要过）。组合期间（`view.composing === true`）**冻结装饰**：不重建、不生成覆盖组合范围的 replace。留给 `compositionend` 后的下一帧（rAF）。
- 原因不是性能是正确性：把正在组合的区间包进 replace，浏览器直接取消组合、丢拼音；候选窗定位依赖 `coordsAtPos`，位置被替换后会飘。
- 不自己拦 `input`/`beforeinput` 做中文处理，CM6 已处理。
- jsdom 测不了：E2E 用 Playwright + CDP `Input.imeSetComposition` 覆盖「拼音输入 + 加粗标记展开」交叉场景。
- ADR-0002 的「活动块内不做替换」就是这条的架构级保障，测试要显式守住（票 W0-4 验收已列）。

### 6.2 大文档性能（1 万行 < 16ms 输入延迟）

| 阶段 | 预算 |
|---|---|
| transaction + scan（视口内） | ≤ 3ms |
| `buildDecorations` + DecorationSet | ≤ 2ms |
| CM6 DOM patch | ≤ 8ms |
| 余量 | 3ms |

- 规划成本与文档长度**无关**：只遍历视口 ±1 屏的块，禁止全文档扫描。大纲、字数、链接统计一律防抖（250–300ms）或 `requestIdleCallback`，走 markdown-core，不进输入路径。
- 禁止在 update 里调用 `coordsAtPos`/`getBoundingClientRect`（同步布局）；测量全部放 `requestMeasure`。
- `ensureSyntaxTree(state, upto, 50)` 给上限：视口解析不完就退化显示源码，下一帧补齐。
- `getText()` 不进输入路径。
- 度量：Node 里 10k 行语料跑 200 次 `buildDecorations`，断言 p95 < 5ms（纯函数，无布局）；真实 16ms 由 Playwright 在浏览器模式量 `keydown → 下一帧 paint`。
- 视口化本票只留结构，不做基准（票 W0-4 Notes），M0 再压。

### 6.3 跨 widget 选区

- 隐藏标记与 inline widget 注册 `EditorView.atomicRanges`：光标不落在 `**` 中间或图片内部，选区两端吸附节点边界。
- `copy` 时若选区与 atomic 区间相交，把节点 `source` 补进剪贴板，否则复制出的 markdown 丢图片。
- 双击选词落在 widget 上：`ignoreEvent` 返回 false → CM6 放光标 → 该块变活动 → widget 同轮消失，光标落在源码里。
- 全选复制 = 全部源码（装饰方案白送的好处；守住「渲染永不改文档」）。

### 6.4 撤销

见 §4.3。两条补充：不改 CM6 `newGroupDelay`（默认 500ms 合并打字，自定义会与 IME 冲突）；widget 内部状态（图片缩放等）不进撤销栈，只有回写文档的部分进。

### 6.5 其它

- **CRLF/混合换行/BOM**：文本原样保留，**不做归一化**（§0.1）。`doc.toString()` 与磁盘字节一致（唯一例外：BOM 由 Host 在打开时剥离、保存时按原样写回，编辑器内文本不带 BOM，offset 相对 BOM-less 文本）。换行插入（回车、列表续行）用 `State.lineBreak` 跟随当前行风格，不写死 `\n`。
- **粘贴**：图片/文件拖入 → Host 落盘 + `applyEdit` 插入 `![](path)`；`md-widget-action` 自定义事件（Widgets DESIGN §2.3）由 core 转发 Host。**〔现状订正 2026-11-16〕**：此转发链截至本日未接线——产品码对 `md-widget-action` 零监听（派发 `registry/instance.ts:25`/`:219`，唯一监听 `registry.test.ts:254` 自测），已记 parity 缺口 B3a（`parity-gaps-2026-11.md` v1.2 §2 条 23，P1，下批候选）；行内链接 Ctrl+点与右键菜单两条链已通（`preview.ts:1084-1095` 处理面＋`App.tsx:1410/1717` 装配注入 openLink；`context-menu.ts:723`→`host.openExternal`）。
- **链接**：Ctrl+点击打开（走 Host 校验），普通点击放光标；URL 隐藏后仍要能 hover 显示。
- **超长单行**：软换行下 planner 按块一次处理，装饰范围不跨行边界。
- **RTL/组合字符**：offset 是 UTF-16 code unit，与 CM6 一致；不做 Unicode 归一化。
- **滚动锚点**：块展开、widget 高度变化、图片解码完成都会改高度，统一在 `requestMeasure` 后还原。

---

## 7. 依赖清单（Host 统一安装）

versions 为 registry 实测 latest（2026-11-12）。**精确锁定，不用 caret**（Host 裁定：lockfile 要能复现，升版本走单独变更）。本票只出设计，不写 `package.json`。

| 包 | 版本 | 用途 |
|---|---|---|
| `@codemirror/state` | `6.7.6` | EditorState/Transaction/Compartment |
| `@codemirror/view` | `6.43.15` | EditorView/Decoration/WidgetType |
| `@codemirror/language` | `6.13.1` | 语法树/语言支持 |
| `@codemirror/commands` | `6.11.1` | history/默认键位 |
| `@codemirror/search` | `6.7.2` | 查找替换（M1 才用，Host 暂不装） |
| `@codemirror/lang-markdown` | `6.5.2` | markdown 语言 + GFM |
| `@lezer/markdown` | `1.8.1` | 自定义扩展（数学、frontmatter） |

`@lezer/common`（`SyntaxNode`/`Tree` 类型）与 `@lezer/highlight`（tag）**不单独声明**：`@codemirror/language` 已把两者作为传递依赖带进来，直接 import 现成 API 即可；真需要它们做直接依赖时再单独找 Host 加。

测试：`vitest 5.1.0`、`jsdom 31.0.0`（由 Host 配根 vitest，本包 devDeps 声明）。
不装：`codemirror` **元包**（会把整坨拉进依赖图，全用细粒度包）、`@codemirror/language-data`（按需注册，不整包加载）；KaTeX/Mermaid/Shiki/DOMPurify（Widgets）、remark 全家桶（markdown-core）、Electron（Host）。

---

## 8. 开放问题

1. ~~widget 契约命名 + kind 风格 + 块模型类型名~~ —— Architect 已在 ADR-0001 裁定（§0 第 1–3 条），本文按裁定执行；若后续再出现别名，按 bug 处理。
2. **代码块高亮的语言包范围**：M0 先给 js/ts/json/html/css/bash/markdown，其余回落纯文本；全量清单等 QA 对标。
3. **表格 widget**（M0-2/M0-3）：预览态 `table` 由 Widgets 渲染，M0-2 负责活动判定与源码切换，pending 期用 fake descriptor。
4. **`[TOC]` 文档内块**：v1 不做（Architect 裁）；M0-5/M0-6 先做大纲数据与侧栏，将来要文档内目录再新增 kind。

---

## 9. M1-99 通知语义定域设计草案（design-only，2026-11-21；交 Architect 出 ADR，Lead 批后才动工）

> 票面「根治方向＝改通知语义」的机理段写于视口门（ADR-0016）落地之前。本节按
> 2026-11-21 树面（`syntax.ts` 178 行版、`preview.ts` 2939 行版）重推现状，
> 机理声明全部带 file:line；成本归属标注「待探针」的不作事实断言。

### 9.0 现状机理（读码实证）

- **拉取面已界**：`gatedHighlighter`（preview.ts:186）门拒块不调 `syntaxSpans`——
  不发起、不进 pending（:182 注释明示）。拉取集＝视口相交块（`gateAllowsOf`，
  preview.ts:171，快照身份＝docLength :132）。**M1-88 型轮转的主燃料（每轮全篇
  N 块请求）已被视口门斩断**：重算帧只请求视口块 → 装载完成后全命中 → 无新装载
  → 无新通知 → 环自闭。票面「每轮回填 miss＝N−cap 条」的轮转在 field/plugin 路径
  已不可达（>4096 块的收敛性归 QA 跑批腿实证，见 9.3-④）。
- **通知链现状**：`notifyBatched`（syntax.ts:120，每微任务批一次）→ 插件订阅
  （preview.ts:1084）→ 两腿并行：①子类 `onSyntaxLoaded`（裸条目失效＋队列合批派
  syntaxReady，:1388/:1398）——裸升级链（M1-126 单一真值源
  `codeHighlightSpecsOf`，decorations.ts:734）把「到货回填」定域到裸条目；
  ②`syntaxReady` → field 同分支重算（:243-247）→ `syntaxDirtyRanges` 把全部
  code 块区间交分片仓脏窗增量（preview.ts:1285-1296）。
- **排空面已界**：排空 tick 消费未建块（M1-103），门拒帧不拉取（软裸标记
  `gateDeniesOf` :209＋弃用复检），屏外块裸到入视口为止——排空不产生语法请求。

### 9.1 残余设计题（本票剩余范围）

1. **每通知重算面的成本归属待探针**：syntaxReady 帧里 field 重算走分片仓脏窗
   （装饰面已定域），但 `syntaxDirtyRanges` 每帧构造**全文档 code 块区间**
   （5,000 块档＝5,000 条区间/帧，:1286 注释自认），field 侧 spec 级块缓存的
   覆盖面未核实——每通知重活是 O(全块) 还是 O(到货块)，用现成
   `build-phase-stats` 探针在 5,000 块档实测后再定（不许拍脑袋）。
2. **收敛不变量未钉测**：现架构收敛靠「门＋pending 去重＋裸升级链」三件合力，
   无一被测试钉死为不变量；任何一处回归（如有人往门外的路径加 `syntaxSpans`
   调用）都会无声放回轮转。
3. **内存有界性论证未入票**（验收④）：cap 4096 FIFO（syntax.ts:104）语义不变，
   但「淘汰→重载→通知」链的有界性需要成文。

### 9.2 方案 A（推荐）：引用缓存收窄＋不变量钉测

- **不改 `onSyntaxUpdate` 签名**（跨包接口零变化，载荷含块全文太重也不可取）。
- spec/提取侧加 per-block「上次 spans 引用」缓存：引用同 → 跳过高亮调用与内容
  提取重活（指针比较 O(1)/块），流骨架照走；引用变（到货/失效）才走
  `codeHighlightSpecsOf`。挂点与既有块级缓存同型（decorations.ts 块缓存处），
  **缓存键必须含门态**：门拒帧（fail-closed 裸）不得写入引用缓存，否则把裸误当
  稳定引用、毒化弃用复检（与 `gateKnown` 极性交互，decorations.ts:226 长注）。
- 探针先行：`build-phase-stats` 在 5,000 带lang块档测 syntaxReady 帧的
  `syntaxDirtyRanges`/`codeExtract`/`lezerHighlight` 三段现状读数，作为 ADR 的
  before 基线；after 只认「三段重活＝O(到货块)」。
- 若探针证明 field 块缓存已覆盖（重活已是 O(到货块)）：方案 A 退化为只补
  9.1-②③的测试面与论证，实现零行——这也是合法结论，如实报。

### 9.3 收敛不变量（入测试，先红后绿）

1. 任一时刻在飞语法请求数 ≤ 视口相交带lang块数（`syntax.viewport-gate.test.ts`
   已有腿，保持）。
2. spans 引用稳定后，后续 syntaxReady 帧对该块**零** `lezerHighlight` 段进入
   （新腿；红＝引用缓存缺席时每次通知全块重调）。
3. 装载期 syntaxReady 派发数 ≤ 语言批次数（新腿；`notifyBatched` 语义的面）。
4. >4096 块构造档（5,000 带 lang 块）装载收敛：无 hang、无持续空转、CPU 归零
   （QA 跑批腿，身份三行照群规第 10 条；验收②）。

### 9.4 内存有界性论证（验收④素材）

缓存条目 ≤ 4096（FIFO，插入序淘汰）；淘汰只打「最旧插入」条目——视口门下重载
仅发生在被淘汰块**下次进入视口**时，一次、有界；`pending` 完成即清（syntax.ts:152）；
spans 数组生命周期＝缓存条目 ∪ 活动装饰引用，无第三处长期持有。极端档（5,000 块）
稳态内存＝4096 条 spans＋未缓存块的裸装饰，有界。

### 9.5 影响面与风险

- 文件面：`syntax.ts` 预计零改（或仅注释订正）；`preview.ts` 缓存挂点与探针；
  `decorations.ts` 引用缓存＋跳过分支。跨包接口零变化，无 markdown-core 触面。
- 风险：①引用缓存与门态/gated 标记的极性交互（9.2 已列对策）；②与 M1-103 排空
  队列的「在途未建面」交互——排空 pass 重取门态（:227），引用缓存的复检时序必须
  跟同一节拍；③等长文档切换 fail-open 残余面照旧（票面 Notes 已记，本票不扩）。
- 交接：本节全文交 Architect 出 ADR（ADR-0016 后续篇），含 before 探针读数后
  定稿；Lead 批后才动工（票面验收①）。实现不在 0.17.0（Chief 2026-11-21 冻结令）。

## 10. 高亮通知不收敛根治设计（ADR-0020 草稿）

地位：M1-99（0.19.0）。本文只做设计＋红测登记（Chief 2026-11-21 UTC 18:41 令：
第一步不动产品码、别自己往下写实现）；评审抬票归 Architect（`docs/adr/0020`，
下一空位），实现动工以 ADR 定稿＋票面排程为准。红测装置与判据见 10.8。

### 10.1 问题定性：syntax.ts 自激闭环（判「不收敛」不判「慢」）

四件套，缺一不转：

1. miss 即自启 `syntaxSpans`（syntax.ts:144-150）；
2. fill 即单条淘汰（:162-168）；
3. fill 即广播 `notifyBatched`（:169，:120-127 微任务合批）；
4. 消费方收到广播即全量重算。

N > cap（4,096）时：每轮全量重算产生 N−cap 个 miss「洞」，洞回填又淘汰别的
条目造新洞——洞集大小不变、位置轮转 ⇒ 通知次数无界；**N = cap+1 即无限轮转**
（每轮恰一洞移动一位）。全程微任务链、无宏任务边界 ⇒ 主线程饥饿（M1-88 死亡
档形态）。今天产品路径不炸的唯一原因是视口门单点（preview.ts:186
`gatedHighlighter`，ADR-0016 契约 1）——门是调用点纪律，不是 syntax.ts 自身
语义；绕门调用点（门失效、未来新消费方）即触发。根治方向：把「通知必终止」
下沉为 syntax.ts 模块契约，不再依赖调用点自律。

### 10.2 改法甲（推荐）：淘汰登记＋重填静默

evict 时把被淘汰 key 登记进 `cappedOut` 集；回填批次的广播对该批静默（重填
完成不 notify）。效果与代价：

- 合法路径（≤cap）零变化：`cappedOut` 永不命中，行为与现状逐位一致；
- >cap 时轮转断燃料：洞回填不再广播 ⇒ 消费方不再被自激重算，闭环在第 2 轮内
  终止（活锁闸判据①≤2 轮）；
- 用户可见面：洞块晚一帧上色（下帧重算 miss 时静默重填），与屏外门拒裸的
  稳态语义一致——**裸同形不同因**，不打 gated 标记、不动门态极性；
- ~10 行、接口零变化、无跨包触面。

### 10.3 改法乙（备选）：墓碑终态

淘汰过的 key 永不再请求，直接回 `[]`。轮转同样终止，但 >cap 回看永久裸——
踩「体验优先」红线边缘（用户滚回长文档前段永远没有高亮），且与甲案相比无
额外收益。仅作甲案实现遇阻时的回落，不推荐。

### 10.4 改法丙（否）：通知改载荷 / delta

把广播改成增量载荷，消费方只重算 delta。M1-29 契约变更在先；且闭环本体仍在
——delta 也逐轮轮转（每轮一个洞），通知只是变瘦、不终止。否。

### 10.5 有界降级契约（甲案落地的模块语义）

- 静止裸块数 ≤ N−cap；在飞请求 ≤ min(N, cap)；
- 通知总数有界（装载批 + 静默窗后手动轮 ≤ 1 次增量，判据②）；
- 洞块恢复路径＝跨帧重算：miss → 静默重填 → 下帧上色；
- **不承诺** >cap 全量最终染色——这是 cap 的本义（Chief 令：4096 最后一次，
  不许抬）；产品面由视口门保证用户看见的都在 cap 内。

### 10.6 内存有界性更新（对 §9.4 的增量）

cache ≤ 4,096 条（FIFO 不变）；新增 `cappedOut` 集 ≤ 已淘汰 distinct key 数
（5,000 档 = 904，上界 = N−cap，key 为短字符串）；`pending` 完成即清
（syntax.ts:152）不变；spans 生命周期＝缓存条目 ∪ 活动装饰引用（ADR-0019
口径不变）。总增量：每淘汰一个 key 增一条短字符串登记，O(N−cap) 有界。

### 10.7 残余风险（如实记）

- **自驱轮询型消费方**不被甲案断燃料：若消费方不靠广播、自己 setInterval 重调，
  重调本身仍每轮重算——消费方自治面，模块契约只管「通知必终止」，管不了
  「无通知的轮询」；需调用点纪律兜（与视口门同一性质）。
- **静默判定按批聚合**：批内全部 key 都属重填才静默，混批（合法 miss 与重填
  混在同一批）时该批照常广播——最坏仍多一次通知，有界、不复活轮转。
- 门态极性零触面：本设计不读不写 gated 标记（10.2「同形不同因」）。

### 10.8 验收与测试面

红测装置 `packages/editor-core/src/syntax.rotation-convergence.test.ts`
（违约消费方形状＝广播→全量重调，与 M1-98 `syntax.cache-capacity.test.ts`
同构；60 轮活锁闸；CAP=4096 常量）：

- 判据①（红判据）重算轮数 ≤ 2；判据②（红判据）静默窗后手动重调一轮广播
  增量 = 0；
- 判据③④（守卫语义，群纪律 4be4：不当修复证据）界内 key 真高亮（438c 形状
  面）、非空命中 ≥ cap；
- 两条用例：N = cap+1 = 4,097 与 N = 5,000（探针档同数）。

登记程序：壳 `it.fails` ＋本票号已在库（M1-98 先例）；无壳红跑红因为
`AssertionError: expected 60 to be less than or equal to 2`（判据①，两条同，
符合假红红线）。根治落地转绿时：先确认「expected to fail, but passed」再删壳，
断言一字不改。
