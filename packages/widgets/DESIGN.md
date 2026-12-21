# Widgets 与导出管线设计

**版本:** v1.2（2026-11-12；v1.1 基线上补字体到达重测 + 滚动补偿，清掉所有魔数高度）
**状态:** BASELINE（W0-8 定稿；已对齐 ADR-0001 修订版 / 0003 / 0004 / 0005 / 0006，只出设计，不含产品代码）
**作者:** Widgets
**读者:** Core（契约另一半）、Architect（ADR/SPEC 对齐）、Host（IPC 与依赖落地）、QA（测试 seam）
**写区:** `packages/widgets/**`、`packages/export/**`、`themes/**`

> 本文是设计真相的起点。`docs/spec/wave-0.md`、`docs/tickets/` 与 markdown-core 的 AST 契约尚未落地时，本文按「假设」小节落笔；AST 字段以 markdown-core 最终实现为准，不一致处由 Core 改本文对应表格。

---

## 0. 结论速览

| # | 决策 | 结论 | 理由（一句话） |
|---|---|---|---|
| D1 | 包边界 | widgets 只产出 **DOM / HTML 字符串**，不 import CM6；CM6 适配由 editor-core 包一层；子入口拆 `/render`（纯）、`/impl`（重依赖）、`/registry`（ADR-0003） | 可单测、可被导出复用，Core 与 Widgets 并行不互相锁死 |
| D2 | 渲染器 | **一个 node→HTML 渲染器**同时服务编辑期 widget 与导出 | 编辑期/导出期视觉一致是「对标 Typora」的核心，两套渲染必然漂移 |
| D3 | 代码块与表格 | **代码块不做 widget**（留在文本里给 CM6 嵌套语言高亮）；**表格做预览态 widget**（渲染器归本包，编辑网格归 Core） | 可编辑内容留在编辑器；表格非活动态是只读渲染，公一份渲染器才能导出同构（ADR-0001 修订二） |
| D4 | 高亮 | 编辑期用 CM6/Lezer，**导出用 Shiki**；Shiki 只在隐藏导出窗口按需加载，不进主窗口 bundle（ADR-0003） | Shiki 初始化重、按需加载语言；编辑期不能为高亮付 1MB 异步代价 |
| D5 | Mermaid | 懒加载 + 串行队列 + 可见才渲染 + SVG 缓存；**不用 worker** | Mermaid 依赖 DOM/布局，worker 不可行；串行因为 mermaid 非并发安全 |
| D6 | KaTeX | 同步 `renderToString`，`trust:false`、`throwOnError:true`（抛错由 `renderMath` 转错误态） | 同步才能内联在 CM6 `toDOM`，否则光标/测量抖动；错误态要能跟主题 token，故不吞由 KaTeX 自带的 `katex-error` DOM 兜 |
| D7 | HTML 安全 | **DOMPurify 白名单**，编辑期不做 iframe 沙箱；导出 HTML **零脚本** + CSP | iframe 破坏测量/滚动同步，且每块一个 iframe 太重；CSP+净化已封死脚本 |
| D8 | Mermaid 安全 | `securityLevel:'strict'`、`htmlLabels:false`、SVG 再过 DOMPurify | 双保险，禁点击回调与 HTML 标签注入 |
| D9 | 图片 | 编辑期经 `ctx.resolveAsset` 由 Host 适配：Electron 走 `md-asset://` 协议，浏览器走 `RendererHost.toAssetUrl(src, baseUrl)`；取不到 URL 就降级源码 + 提示；导出默认内嵌 data URI，失败降级（ADR-0006） | 渲染层不直接碰 `file://`，双运行时同一套 widget 代码 |
| D10 | 主题 | 单源 `themes/src/tokens.ts` → CSS 变量 + Shiki theme + Mermaid themeVariables（ADR-0005） | 一处改色，编辑期/导出/图表全同步 |
| D11 | PDF | 隐藏 `BrowserWindow` + 临时文件 + `printToPDF`；主进程写文件 | 渲染层不握文件句柄；临时文件避开 data: URL 体积与编码问题 |
| D12 | DOCX/ePub/LaTeX | pandoc 可选桥；docx/epub 走 HTML，LaTeX 走 Markdown | HTML 已含样式，docx/epub 保真；LaTeX 从 md 映射更干净 |
| D13 | 双运行时 | 渲染层只依赖注入的 `resolveAsset` / `baseUrl`（ADR-0006）；**无 worker、无运行时 fetch**，字体与 wasm 随包内联成 data URI；拿不到资源一律 `null` 降级 | 浏览器预览包双击 `file://` 打开，CORS 拦 fetch、Worker 常起不来；主线程 fallback 是唯一可靠路径 |

---

## 1. Widget 契约（与 Core 的另一半）

### 1.1 分工边界

```
markdown-core AST ──► editor-core（CM6 Decoration/WidgetType、光标、测量调度）
                            │  调用
                            ▼
                     packages/widgets（node → HTML / DOM，异步渲染，缓存）
                            │  同一套渲染器
                            ▼
                     packages/export（AST → 独立 HTML → PDF/pandoc）
```

- **契约类型归属（ADR-0001 / editor-core DESIGN §2.3）**：`WidgetContext` / `WidgetInstance` / `WidgetDescriptor` / `WidgetRegistry` 与 `WIDGET_API_VERSION` 定义在 `packages/editor-core/src/widget-api.ts`，本包只 **type-only import**，不重复定义。`MdNode` 由 `@md-studio/markdown-core` 定义并导出，形状是 **mdast 同形的白名单子集**（`image`/`inlineMath`/`math`/`code`/`html`/`table`，子节点沿用 mdast 类型，不拍平），**不等于** mdast 的 `Nodes` 全集；`editor-core` 与 `widgets/render` 都只引用、不重复定义（依据 ADR-0001「适配与生命周期」第 1 条修正六）。本条只出类型、不引 remark 运行时。
- **ADR-0001 修订版（2026-11-12 04:03）**：`WidgetContext.node: MdNode` 是数据来源，`source` 只做原文兜底；`WidgetInstance.update(node, source)`；`kind` 是开放字符串，未注册 kind 由 editor-core 降级显示源码。widgets 不解析 Markdown。
- **`node` 是投影不是 AST 原样**：editor-core 从 lezer 树 + 源码投影出该 kind 的字段子集，字段表见 editor-core DESIGN §2.4（`image.url/alt/title`、`inlineMath.value`、`math.value`、`code.lang/value`、`html.value`、`table.align/children`）；`position` / `parent` 不可信，widgets 不得依赖。
- **字段读法集中，口径已定（Core 2026-11-12 04:20 确认）**：每个 kind 在 `/render` 里有一个 `read<Kind>(node)` 适配函数，渲染器只读适配结果。`node` 是 **mdast 同形对象**；`BlockInfo.attrs` 是 lezer 侧内部数据，**不进 widget 契约**，Core 03:22 提的 `attrs.tex/.text/.rows` **作废**。不引入 `toMdNode` 转换层（有转换层就会长出两套读取器）：导出侧直接喂真 mdast，编辑期由 editor-core 把 lezer 投影成同形状。
- **editor-core 拥有**：何时挂载/卸载 widget、`Decoration` 范围、`eq()` 判定时机、`view.requestMeasure()` 节流、光标与滚动锚点、`ignoreEvent` 放行。
- **widgets 拥有**：节点到 HTML 的渲染、异步任务（Mermaid）、缓存、错误态/骨架屏、`ResizeObserver` 监听自有节点后调 `ctx.requestMeasure()`。
- **一条硬边界**：widgets 不 import `@codemirror/*`、不 import Electron、不写文件、不发 IPC；异步结果写完 DOM 前必须查 `ctx.signal.aborted` 与 `dom.isConnected`。

### 1.2 核心接口

**契约由 editor-core 定义（唯一一份）**：

```ts
// packages/editor-core/src/widget-api.ts（Core 的写区；widgets 只 type-only import）
export const WIDGET_API_VERSION = 1

export type WidgetKind =
  | 'image' | 'math-inline' | 'math-block' | 'mermaid' | 'html' | 'table'

export interface WidgetContext {
  node: MdNode                       // markdown-core 的投影节点（见 §1.1），字段表 editor-core §2.4
  source: string                     // 原文兜底，仅降级显示用
  docPath: string | null             // 相对图片基准；null = 浏览器新建未命名文档，正常路径
  resolveAsset(src: string): string | null   // 由组合根注入：Electron=md-asset://；浏览器=RendererHost.toAssetUrl(src, baseUrl)
  reportError(error: unknown): void
  requestMeasure(): void             // 唯一的测量入口；editor-core 节流到每帧一次
  theme: 'light' | 'dark'
  signal: AbortSignal                // destroy 时 abort
}

export interface WidgetInstance {
  dom: HTMLElement                   // create() 必须同步返回
  update?(node: MdNode, source: string): void
  destroy(): void
  contentKey?(): string
  estimatedHeight?(): number         // block widget 必须给；不给就没有 measure()
  ignoreEvent?(e: Event): boolean
  ready?: Promise<void>              // 编辑期不 await；测试/导出用
}

export interface WidgetDescriptor {
  kind: WidgetKind
  placement: 'inline' | 'block'
  create(ctx: WidgetContext): WidgetInstance
}

export type WidgetRegistry = ReadonlyMap<string, WidgetDescriptor>
```

**双运行时（ADR-0006）**：widgets 不认识运行时。`resolveAsset` 由组合根按 `runtime` 注入不同实现——Electron 返回 `md-asset://`，浏览器返回 `RendererHost.toAssetUrl(src, baseUrl)`；`baseUrl` 由打开/拖入文件时获得，句柄只留内存、不当真实路径。取不到（无 `baseUrl`、跨目录、`file://` 受限）返回 `null`，widget 走 §2.3 的 `unresolved` 占位（alt + 原 src 链接）+ 一次去重的 `reportError` 供状态栏提示，**不崩、不阻塞输入**。widgets 侧没有 `if (isElectron)` 分支。

**widgets 侧只加「可注入实现」**（/render 的纯类型，导出期直接复用）：

```ts
// packages/widgets/src/render/types.ts —— 零 DOM、零 CM6、零 Electron、零重依赖
export interface WidgetEnv {
  readonly theme: ResolvedTheme            // 已解析，不接受 'system'
  readonly math: MathRenderer              // KaTeX；测试给假实现
  readonly diagram: DiagramRenderer        // Mermaid；导出侧是缓存实现
  readonly sanitize: Sanitizer             // DOMPurify 适配
  readonly cache: WidgetCache
  readonly settings: WidgetSettings
  /** mermaid themeVariables 生成器：组合根注入 tokensToMermaidTheme；缺省 {} = base 默认配色 */
  readonly mermaidTheme?: (tokens: Readonly<Record<string, string>>) => Record<string, string>
  /** 相对图片的基准：Electron 用文档目录（docPath），浏览器用用户选的目录句柄给的相对根；拿不到就是 null */
  readonly baseUrl?: string | null
  /** 可选覆盖：默认走 ctx.resolveAsset；浏览器/导出注入各自的实现，拿不到返回 null，不许抛 */
  readonly resolveAsset?: (src: string, baseUrl: string | null) => string | null
}

export interface RenderView { readonly env: WidgetEnv; readonly mode: 'editor' | 'export' }

export function renderToHtml(node: MdNode, view: RenderView): string
export function contentKey(node: MdNode): string
```

- **`WidgetEnv` 不重复声明 `WidgetContext` 字段**，也**不含 `requestMeasure`**：测量只在 `WidgetContext` 上（editor-core DESIGN §2.3 与 ADR-0001「适配与生命周期」第 3 条）。ADR-0001 §55 的行文把 `requestMeasure` 列进 `WidgetEnv`，以这两个较新条款为准，WidgetEnv 只承载渲染依赖。
- **依赖注入走闭包**：`createWidgetRegistry(deps: WidgetDeps): WidgetRegistry` 在构造时把 `math/diagram/sanitize/cache/settings` 闭进 descriptor；`descriptor.create(ctx)` 只吃 `WidgetContext`，内部拼 `{ ...deps, theme: ctx.theme }`。这样 editor-core 的 `WidgetDescriptor` 形状不动，单测可注入 fake。
- **`create` 同步、`create`/`update` 不抛**：重活进异步队列（§1.5）；抛了由 editor-core catch 并降级源码，但 widgets 自己不制造这种异常。
- **不做 `measure()`**：真实高度由 CM6 测（block widget 的高度 CM6 精确知道）；widgets 只在自有节点尺寸变化时调 `ctx.requestMeasure()`。自己再报高度会和 CM6 打架。

**关于「DOM-only 还是直接给 CM6 WidgetType」：结论是 DOM-only。** 直接导出 `WidgetType` 子类会把 CM6 生命周期焊进 widgets，导出管线就用不上，单测还要拉起整个 EditorView。DOM-only + Core 侧 ~40 行适配器，两边都干净。若 Core 坚持要 `WidgetType`，适配器放 `packages/editor-core`，本契约不变。

### 1.3 注册表

- 形态：`Map<string, WidgetDescriptor>`（kind 开放），**实例化**（`createWidgetRegistry(deps)`，deps 里是注入的 math/diagram/sanitize/cache/settings），不用全局可变单例——测试、编辑期、导出各自建注册表，避免串味。`WIDGET_API_VERSION` 由 editor-core 校验；widgets **不导出该常量**（运行时 import editor-core 会破 `widgets-no-editor-core-runtime` 边界规则），descriptor 直接省略 `apiVersion`，`isUsableDescriptor` 按缺省 1 判——不另造版本号。
- 解析顺序：registry 内 `kind` → 未注册 kind 由 editor-core 直接降级显示源码（不报错、不吞字，ADR-0001）；已注册但 `create` 抛错 / `renderToHtml` 返回空 / 挂载后一帧测不到非零尺寸 → 同样降级源码 + `reportError`（去重，`contentKey` 变化后重试一次）。**渲染失败绝不拖垮整篇文档。**
- 注册表同时被导出使用，但导出调用的是纯函数层（见 5.2），不构造 DOM。

### 1.4 生命周期 ↔ CM6 映射

| CM6 `WidgetType` | widgets | 说明 |
|---|---|---|
| `createDOM(view)` | `descriptor.create(ctx).dom` | 必须**同步**返回；所有重活进异步队列 |
| `updateDOM(dom, view)` | `instance.update(node, source)` | 只在 `eq()` 为 false 时被调用 |
| `destroy(dom)` | `instance.destroy()` | 取消异步、断开 observer；之后禁止再碰 DOM |
| `eq(other)` | `instance.contentKey() === other.contentKey()` | key = `kind + 稳定序列化的节点内容 + lang + themeId(仅 mermaid)` |
| `estimatedHeight` | `instance.estimatedHeight()` | 块级必需；内联返回 0；未知尺寸按源码行高（§1.6） |
| `ignoreEvent()` | 默认 `true` | 交互元素（链接、重试按钮）由 Core 放行并转发事件。**例外：表格类块级 widget 的鼠标事件必须放行**，放行权在 editor-core 的 kind 允许清单（ADR-0013） |
| `view.requestMeasure()` | `ctx.requestMeasure()` | widgets 只发请求，调度归 Core |

**`contentKey` 由 widgets 提供，Core 调用**，避免 Core 猜 AST 字段。key 必须覆盖所有影响视觉的输入；覆盖不足会「改了不重绘」，覆盖过度会「每键重绘」，两者都是 bug。

### 1.5 异步渲染：占位 → 替换 → 测量

以 Mermaid 为例，`create()` 同步完成的部分：

1. `dom.innerHTML = renderToHtml(node, { env, mode: 'editor' })`，其中 diagram 输出
   `<div class="md-diagram" data-md-state="loading" data-md-key="…">` + 骨架屏；
2. 立即用 `estimatedHeight` 参与布局，`aria-busy="true"`；
   图片另有一条**同步降级**分支：`resolveAsset(src, baseUrl)` 返回 `null`（浏览器没有本地路径、或 `baseUrl` 为 null）时**不进异步队列**，直接渲染 `data-md-state="unresolved"` 占位（§2.3），高度仍按源码行高；`docPath === null` 同样不当错误；
3. 若缓存命中（key = 代码哈希 + 主题 id），**同步**替换为 SVG，不闪骨架；
4. 未命中 → 入串行队列；`IntersectionObserver` 不可见时先不渲染（预算 1 屏外 200px 预取）；
5. 渲染完成且 `dom.isConnected && !ctx.signal.aborted` → 替换 `.md-diagram` 内容 → `ctx.requestMeasure()`；
6. 失败 → 错误态（源码 + 错误信息 + 重试按钮），`reportError`，导出侧转 warning。

**取消协议**：每个 instance 一个 `AbortController`；`destroy()` abort；队列执行前检查 signal；异步回调写 DOM 前检查 `dom.isConnected`。**「销毁后写入」是本模块最容易出的 bug，测试必须覆盖。**

**串行原因**：mermaid 的 `render()` 会往 `document.body` 插临时节点并复用 id，并发会互踩。队列深度 1，队列项可取消（已排队但不可见的任务直接丢弃）。

### 1.6 测量与滚动同步

- 块级 widget 根节点挂 `ResizeObserver`；高度变化 > 0.5px 才 `requestMeasure()`，抑制振荡。
- 图片：已知宽高时写 `aspect-ratio`；未知时高度一律取 `estimatedHeight()`（源码行高兜底，见下条），不放固定骨架高度；`img.decode()` 后测量。
- 内联 widget：不报测量；CSS 上锁 `display:inline-block; vertical-align:baseline`，KaTeX 自带 strut 保证行高。
- 长内联公式：`max-width:100%; overflow-x:auto`，已知限制（Typora 行为接近，不展开）。
- **尺寸未知或测量失败时按源码行高占位，绝不让滚动条跳**：`estimatedHeight()` 的兜底 = `该块源码行数 × var(--md-line-height) × var(--md-font-size)`（块级再加 `--md-block-gap`）。图片未 decode、公式未渲染、测不到非零尺寸、`ResizeObserver` 回调里读到 0，都走这条，不切 `min-height:0`、不塌陷、不改高度动画。测量失败本身不降级为源码（源码也占同样高度），只有「一帧后仍为零且不是图片/异步状态」才按 ADR-0001 降级源码。
- **字体到达后全量重测 + 滚动补偿**：`/impl` 提供模块级单例 `FontSignal`（每个文档一份，不 per-widget）：首次挂载时 `document.fonts.ready.then(...)`，并监听 `document.fonts` 的 `loadingdone`（`loadingerror` 同样触发，失败字体也要落位），自增 `fontsRevision`。所有「按源码行高占位」的块和所有内联 widget 订阅它：revision 变化 → 重算 `estimatedHeight()`、重渲染内联公式/文本 → `ctx.requestMeasure()`。
- **Δ 补偿在同一帧、归 Core**：重测会改变 `scrollHeight`，Core 的 `WidgetType` 适配器必须在 `EditorView.requestMeasure` 的 measure 回调里，按「重测前后块高差」修正 `view.scrollDOM.scrollTop`（保持锚点块的相对位置），与 ADR-0001「滚动锚定漂移」同一套逻辑。widgets 不持有 `EditorView`、**不直接写 `scrollTop`**、也不直接改 DOM 高度样式——只发 `requestMeasure`。
- 没有这条，KaTeX 或自定义字体一到，整页会往下滑一截；这是硬验收，不是优化。
- 滚动同步归 Core：CM6 用 block widget 的测量值算 `coordsAtPos`；widgets 的责任是**不在 measure 之外改高度**（动画只做透明度，不做高度）。

### 1.7 骨架屏与错误态规格

| 状态 | 视觉 | 语义/事件 |
|---|---|---|
| 骨架 | 主题色 shimmer，高度 = `estimatedHeight()`（源码行高兜底，§1.6）；圆角 `--md-radius-md` | `aria-busy="true"`，不可聚焦 |
| 错误 | 图标 + 一行原因 + 折叠的源码 + 「重试」；高度同样按源码行高占位 | `role="alert"`，导出时渲染为 `div.md-error` + warning |
| 空图 | 虚线框 + alt 文本 | 不报错 |

骨架/错误态的样式全部在 `themes/`，widgets 只输出 class 与 `data-md-state`。

同步公式（§1.8 math）不走异步错误态：语法错直接渲染 `md-math--error` 面板——源码原文正常前景色 + 一行摘要 + 出错位置标记（M1-28 协同面），无重试按钮（重新输入即重渲染）；意外抛错用通用文案「渲染失败」，不示内部异常文本。

### 1.8 Widget 清单

| kind | node 字段（mdast 投影名） | inline/block | 同步/异步 | 首帧估计高 | 备注 |
|---|---|---|---|---|---|
| `math-inline` | `inlineMath.value` | inline | 同步 | 0 | KaTeX `displayMode:false`；错误态＝`md-math--error` 面板（§1.7） |
| `math-block` | `math.value` | block | 同步 | 行数 × `var(--md-line-height)` × `var(--md-font-size)` | `displayMode:true`；错误态＝错误面板：保留源码 + 摘要 + 位置标记（M1-28） |
| `image` | `image.url/alt/title` | 段落仅含图 → block，否则 inline | 异步（解码） | 已知宽高比按 `aspect-ratio`，未知按源码行高 | 相对路径经 `resolveAsset`；`null` → 占位（§2.3） |
| `mermaid` | `code.lang==='mermaid'` | block | 异步 | 源码行高兜底（§1.6） | 缓存 + 可见才渲染；无 worker（§4.3） |
| `html` | `html.value` | 按内容：含块级标签 → block | 同步 | 0/估算 | DOMPurify 白名单 |
| `table` | `table.align` + `table.children`（`tableRow[]` → `tableCell[]` → 行内节点，文本是 `{type:'text',value}`，**不拍平成字符串**） | block | 同步 | 表头行 + 数据行 × `var(--md-line-height)` × `var(--md-font-size)` | **预览态** widget（ADR-0001）；编辑网格归 Core M0-2，渲染器归本包保证导出同构 |

**代码块（非 mermaid）不做 widget。** 由 editor-core 在 markdown 解析器上开 `codeLanguages`，用 `@codemirror/lang-*` 的 `LanguageDescription`（动态 `load`）做语言包懒加载。理由：代码块要能直接编辑，widget 化等于在 widget 里再嵌一个编辑器，选中/撤销/搜索全断。表格同理：**编辑态**是 Core 的表格扩展，widgets 只做**预览态**渲染（同一 `renderToHtml`）。

### 1.9 单一渲染器：`renderToHtml`

```ts
// 纯函数，不碰 DOM（导出、单测、编辑期共用）
export interface RenderView {
  readonly env: WidgetEnv;
  readonly mode: 'editor' | 'export';
}

export function renderToHtml(node: MdNode, view: RenderView): string;
export function contentKey(node: MdNode): string;
```

- **编辑期**：`instance.dom.innerHTML = renderToHtml(node, { env, mode: 'editor' })`。
- **导出期**：`renderDocument()` 直接拼接 `renderToHtml(node, { env, mode: 'export' })`，不创建 DOM。
- **导出侧 DOM 依赖**：Mermaid 需要真实 DOM，但 `renderToHtml` 本身仍是纯函数。导出时由隐藏导出窗口先跑 diagram 预渲染（async）把 SVG 灌进 `DiagramRenderer` 缓存，再同步拼 HTML（ADR-0003 §5）。
- **差异白名单（ADR-0003 §4，只有三处）**：`data-md-*` 钩子/交互控件 vs 静态等价物；打印版式；代码高亮粒度（Lezer 近似 vs Shiki）。三处都在 `mode` 分支里逐条测试，其余结构、class 名、内联样式必须一致。

代价：更新是整体重渲染而非 DOM diff。有 `eq` 兜底（只有内容变化才更新），且表格/公式量级下重渲染 < 2ms，接受。这换来的是「编辑期所见 = 导出所得」，值。

---

### 1.10 M0-4 落地补充（实现期定稿）

- **`DiagramRenderer.render(code, key, themeVariables?)`**：第三个参数是注入 mapper 的产物。
  mermaid 11 没有 per-render config，适配器在 `initialize({ ...BASE_CONFIG, themeVariables })` 后立刻 `render()`，
  两者在**模块级串行队列**里（不是 per-renderer）：编辑期与导出窗口共用一条，否则不同主题的图会串色。
- **缓存 key**：`mermaid:<themeId>:<fnv1a(code)>`；命中时 `renderToHtml` **同步**换成 SVG，不闪骨架。
  SVG 元素 id 由同一个 key 派生（`md-mermaid-<hash>`），导出可复现；同一张图缓存复用时共用 id（`<style>` 按 id 作用域仍生效）。
- **`WidgetDeps.diagram` 必填**，组合根注入 `createMermaidRenderer()`；`mermaidTheme` 缺省 `{}`，
  M0-11 落地后由 Host 注入 `tokensToMermaidTheme`（在那之前暗色下用 base 默认配色，已知临时态）。
- **HTML 块**：`renderHtmlBlock` 只调注入的 `Sanitizer`，净化后为空就返回 `''`（调用方降级源码）；
  mermaid 的 SVG 走独立的 `createSvgSanitizer`（svg profile，保留 mermaid 自己的 `<style>`），
  与用户 HTML 白名单方向相反，不共用配置。
- **超时语义**：`withTimeout` 只切断调用方等待，底层 `mermaid.render` 仍进队尾（宽限窗口 = 同一个
  `timeoutMs`）。宽限**从 `exposed` settle 之后起算**，不是从任务入队起算：二者相等时若同时起跑，
  宽限等于零，超时后下一张仍会并发启动。宽限耗尽后放行是**有意的取舍**：真卡死的 render 不能让
  后面所有图表永久排队。QA 复验点：超时后第二次渲染必须仍排在第一次底层之后；底层卡死时第二张
  要等满 `timeoutMs` 超时 + `timeoutMs` 宽限才启动（`mermaid.test.ts` 假计时器用例钉死）。
- **HTML 块里的相对图片**：`ALLOWED_URI_REGEXP` 故意不带 DOMPurify 默认的 `[^a-z]` 分支，
  相对 `src` 一律剥掉。原因是 HTML 块不走 `resolveAsset`，相对地址会落到打包后的 `index.html`
  目录去读应用文件。已知降级，M1 承接，行为由 `impl.test.ts` 那条用例钉死。
- **style 口径**：默认（`allowInlineStyle` 未开）`style` 整条剥离；组合根开的是 `allowInlineStyle: true`，
  此时只保留 `ALLOWED_STYLE_PROPS` 里的观感属性（`color`/`font-weight` 留，`position`/`url(`/`@import` 丢）。
  票面写「默认剥离」说的是前一半，两者不冲突。
- **测试的 jsdom 限制**：真 mermaid 在 jsdom 里需要 `getBBox` / `getComputedTextLength` 桩（只在测试里补），
  真实浏览器不需要。

## 2. 安全

### 2.1 行内/块级 HTML

**结论：DOMPurify 白名单，编辑期与导出期同一套配置。不做 iframe 沙箱（v1）。**

配置基线：

```ts
{
  ALLOWED_TAGS: ['a','abbr','b','blockquote','br','caption','code','col','colgroup',
    'dd','del','details','div','dl','dt','em','figcaption','figure',
    'h1','h2','h3','h4','h5','h6','hr','i','img','ins','kbd','li','mark','ol','p',
    'pre','q','s','small','span','strong','sub','summary','sup','table','tbody',
    'td','tfoot','th','thead','tr','u','ul'],
  ALLOWED_ATTR: ['href','title','alt','src','class','id','align','colspan','rowspan',
    'width','height','start','reversed','open','lang','dir'],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel):|#|data:image\/(?:png|jpe?g|gif|webp))/i,
  FORBID_TAGS: ['script','style','iframe','object','embed','form','input','button',
    'link','meta','base','svg','math'],   // svg/math 走专用 widget，不收用户 HTML
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: true,
}
```

- `style` 属性**默认剥离**。提供 `allowInlineStyle`（默认关）时再做 CSS 属性白名单，禁 `url(`、`position`、`@import`。
- `<iframe>`/`<object>`/`<embed>` 一律删除——需要嵌入的场景走「未来 ADR」，不在 v1。
- **为什么不用 iframe 沙箱**：编辑期高度要同步测量，iframe 跨文档要 postMessage 往返，滚动锚点会抖；一篇文档几十个 HTML 块就是几十个 iframe；iframe 内 `file://` 图片还需要额外协议代理。DOMPurify 去掉脚本后，剩余风险是视觉欺骗（`position:fixed` 等），用剥离 style 解决。
- **导出 HTML 零脚本**：模板里不注入任何 `<script>`，CSP 固定五项且不出现 `script-src`（`default-src 'none'` 兜底），见 §2.4 / ADR-0004。PDF 的「就绪握手」由 Host 从外部 `executeJavaScript` 执行，页面本身无脚本可执行。这样即使净化漏了，导出物也不会执行代码。

### 2.2 Mermaid

```ts
mermaid.initialize({
  startOnLoad: false,
  securityLevel: 'strict',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  suppressErrorRendering: true,
  maxTextSize: 50_000,
  maxEdges: 500,
  theme: 'base',
  themeVariables: tokensToMermaidTheme(theme),   // 与主题同源
});
```

- `securityLevel:'strict'` 禁用 click 回调、禁用 HTML 标签，标签走 SVG `<text>`。
- 输出 SVG 再过一次 DOMPurify（`USE_PROFILES: { svg: true, svgFilters: false }`），双保险。
- 禁止 `click`/`href` 指令产生的交互；文档里的 mermaid 代码视为不可信输入。
- 渲染超时 5s → 错误态（防止 `maxEdges` 仍不够的恶意大图卡死主线程）。

### 2.3 图片、外链、URL

| 输入 | 编辑期（Electron） | 编辑期（浏览器，ADR-0006） | 导出期 |
|---|---|---|---|
| 相对路径 | `resolveAsset` → Host `md-asset://<token>`（Host 校验路径、返回字节流） | `resolveAsset`（实现内部持 `baseUrl`，来自目录选择/拖拽）→ `RendererHost.toAssetUrl`；拿不到 `baseUrl` 或跨目录 → **返回 `null`** | 主进程读文件 → data URI；仅在文档目录树内允许，树外 → warning + 保留原链接 |
| `https?://` | 默认允许，`referrerpolicy="no-referrer"`、`loading="lazy"`；设置可改为占位 | 同左（`file://` 下 `fetch` 不做假设，图片走 `<img>` 原生加载） | 默认抓取内嵌（10s 超时 / 单图 5MB），失败 warning + 保留 URL |
| `data:image/*` | 允许 | 允许 | 允许 |
| `file://` | **拒绝**（渲染层不直读文件） | **拒绝**（`file://` 下读本地文件被浏览器拦，也不该读） | 不作为输入 |
| `javascript:` / `vbscript:` / `data:text/html` | 删除属性 | 删除属性 | 删除属性 |

- **`resolveAsset` 返回 `null` 时降级，绝不抛**（契约第 7 条；ADR-0006 的「源码/占位」）：同步渲染 `data-md-state="unresolved"` 占位 —— 图标 + **alt 文本**（空 alt 用文件名）+ **原 src 的可点击链接**（`href` 原样显示，点击派发 `open-link`，不自行打开）；不设 `src` 属性、不出现破图、不空白、不弹错误框。`docPath === null` 与浏览器无 `baseUrl` 都走这条路，属**正常路径**，不是错误：调一次去重的 `reportError`（供状态栏/日志提示），不弹阻塞对话框、不降级成源码。宿主侧提示文案由 Core/外壳给（「选择文档所在目录作为基准」），widgets 不出文案。
- 外链点击：widgets 不直接打开，只从 `dom` 派发 `CustomEvent('md-widget-action', {detail:{action:'open-link', href}})`；Core 转发 Host，Host 用 `shell.openExternal` 前再校验 `http(s)/mailto`；浏览器由 `RendererHost.openExternal` 决定（可能只是新标签页）。**〔现状订正 2026-11-16，代写：Core／维护：Widgets〕**：「Core 转发 Host」截至本日未接线——产品码对 `md-widget-action` 零监听（派发 `registry/instance.ts:25`/`:219`，唯一监听 `registry.test.ts:254` 自测），已记 parity 缺口 B3a（`parity-gaps-2026-11.md` v1.2 §2 条 23，P1，下批候选）；行内链接 Ctrl+点（`preview.ts:1084-1095`＋`App.tsx:1410/1717` 装配注入 openLink）与右键菜单（`context-menu.ts:723`→`host.openExternal`）两条链已通。
- 图片点击：派发 `open-image`，查看器归 Host/外壳，不进 widgets。
- 路径穿越：`md-asset://` 的 token 由 Host 生成，渲染层拿不到真实路径；导出时统一用 `path.relative` 校验在文档根内。

### 2.4 导出物 CSP

```
default-src 'none';
img-src data:;
style-src 'unsafe-inline';
font-src data:;
base-uri 'none';
form-action 'none';
```

自包含模式只允许 data URI，所以远程图片必须先内嵌；非自包含模式增加 `img-src file:` 并把资源放同目录 `_files/`。**不允许 `script-src`。**

---

## 3. 主题 token 体系

### 3.1 单一来源

```
themes/src/tokens.ts          ThemeTokens（light/dark 两套）——唯一真相
        ├─ tokensToCss()      → :root{--md-*} + [data-theme=dark]{...}
        ├─ tokensToShikiTheme() → Shiki ThemeRegistration（导出高亮）
        └─ tokensToMermaidTheme() → mermaid themeVariables
```

`packages/editor-core` 的 CM6 主题**只用 `var(--md-*)`**，不写死颜色 → 切主题只换 CSS 变量，不重配编辑器、不重建文档。这是选 CM6 + CSS 变量的关键收益。

CSS 文件分层：

```
themes/
  src/tokens.ts        # 唯一真相
  src/to-css.ts
  src/to-shiki.ts
  src/to-mermaid.ts
  base.css             # 结构与排版，全部用 var()，不含颜色字面量
  widgets.css          # 骨架屏/错误态/图表容器/表格/图片
  print.css            # @page、分页、打印专用覆盖
  themes/<name>.css    # 仅 token 覆盖（生成物或手写小文件）
```

**widgets 包内不放 CSS**：class 名是契约，样式全在 `themes/`，导出直接内联同一批文件（Vite `?raw`）。

### 3.2 token 表（初版）

| 组 | token | light 默认 | 说明 |
|---|---|---|---|
| 表面 | `--md-bg` | `#ffffff` | 编辑区/导出页背景 |
| | `--md-bg-subtle` | `#f6f7f8` | 引用、表头、代码块底 |
| | `--md-fg` | `#1f2328` | 正文 |
| | `--md-fg-muted` | `#59636e` | 次要文本、图注 |
| | `--md-fg-faint` | `#818b96` | 占位、行号 |
| | `--md-border` | `#d8dee4` | 分隔线、表格线 |
| | `--md-accent` | `#2f6feb` | 链接、焦点、选中块 |
| | `--md-selection` | `#cfe2ff` | 选区 |
| | `--md-caret` | `#1f2328` | 光标 |
| 代码 | `--md-code-bg` | `#f6f8fa` | 围栏块 |
| | `--md-code-inline-bg` | `#eff1f3` | 行内代码 |
| | `--md-code-border` | `#d8dee4` | |
| 语法 | `--md-syn-comment` | `#6a737d` | 与 Shiki scope 一一对应 |
| | `--md-syn-keyword` | `#cf222e` | |
| | `--md-syn-string` | `#0a3069` | |
| | `--md-syn-number` | `#0550ae` | |
| | `--md-syn-function` | `#8250df` | |
| | `--md-syn-variable` | `#953800` | |
| | `--md-syn-type` | `#116329` | |
| | `--md-syn-constant` | `#0550ae` | |
| | `--md-syn-punctuation` | `#57606a` | |
| | `--md-syn-tag` | `#116329` | |
| | `--md-syn-attribute` | `#0550ae` | |
| | `--md-syn-regexp` | `#0a3069` | |
| | `--md-syn-inserted` | `#116329` | diff |
| | `--md-syn-deleted` | `#82071e` | diff |
| 语义 | `--md-link` | `var(--md-accent)` | |
| | `--md-highlight-bg` | `#f6e27a` | `==高亮==`（M1-9 定名，原草案名 `--md-mark-bg` 已废） |
| | `--md-quote-border` | `#d0d7de` | |
| | `--md-danger` / `--md-danger-bg` | `#cf222e` / `#ffebe9` | 错误态 |
| | `--md-skeleton` / `--md-skeleton-shine` | `#eaeef2` / `#f6f8fa` | 骨架屏 |
| 字体 | `--md-font-body` | `"PingFang SC","Noto Sans SC",-apple-system,"Segoe UI",sans-serif` | |
| | `--md-font-heading` | 同 body | |
| | `--md-font-mono` | `"JetBrains Mono","SFMono-Regular",Consolas,monospace` | 代码/公式源码 |
| | `--md-font-size` | `16px` | 导出 PDF 时按 `--md-print-font-size` 覆盖为 `11pt` |
| | `--md-line-height` | `1.8` | |
| | `--md-font-size-code` | `0.875em` | |
| 间距 | `--md-space-1..8` | `4/8/12/16/24/32/48/64px` | 4px 基准 |
| | `--md-block-gap` | `1em` | 块间距 |
| | `--md-list-indent` | `1.5em` | |
| | `--md-radius-sm/md/lg` | `4/6/10px` | |
| | `--md-content-width` | `46rem` | 编辑区与导出页同宽 |
| 打印 | `--md-print-font-size` | `11pt` | |
| | `--md-print-margin` | `20mm 18mm` | 与 `@page` 同步 |

暗色覆盖同名 token（`--md-bg:#0d1117` 等），不改结构。

### 3.3 生效方式

- 编辑期：`document.documentElement.dataset.theme = resolvedTheme`；Host 设置 `light|dark|system`，`system` 由外壳监听 `prefers-color-scheme` 后解析成明确值再下发（widgets 不做媒体查询判断）。
- 导出：
  - PDF 固定解析后的单主题（默认 light，打印语义）；
  - HTML 同样单主题：`composeHtml(doc, mode)` 的 `mode` 只有 `'light' | 'dark'`，`<style>` 里内联的就是该主题的**一套** token（写进 `:root`），不产 `[data-theme="dark"]` 覆盖块——零脚本产物里没有东西能切 `data-theme`（ADR-0005 2026-11-12 修订）。要「跟随系统」是 M1 的显式选项，走纯 CSS 媒体查询，不在 M0。
- Shiki：`tokensToShikiTheme(tokensFor(mode), id, mode)` 从当前主题 token 生成**一个** `ThemeRegistration`；导出 `createShikiHighlighter({ mode })`（或 `{ theme }` 显式覆盖）→ `codeToHtml(code, { lang, theme })`，颜色以内联 `style` 落在 `<span>` 上。导出物在导出时就把主题定死（HTML 是静态文件、没有运行时开关），所以不产 `--shiki-light/dark` 双变量、也不注 `[data-theme=dark] .shiki span` 覆盖 CSS——那套变量没有 JS 切换就是死代码。代价：同一份 HTML 不随读者系统主题换色，与「HTML 单主题」一致。
- Mermaid：`themeVariables` 由 token 生成；主题切换时图表缓存 key 变更 → 重渲染。**已知代价**：切换主题时可见图表会重画一次（通常 < 300ms）。

### 3.4 编辑期与导出的差异（显式白名单）

只允许这些差异，其余必须一致：

1. 编辑期有 `data-md-*` 钩子、交互按钮、行内占位；导出是静态等价物。
2. 导出 PDF 用打印字号/页边距；HTML 用屏幕版式。
3. 导出代码用 Shiki（更细粒度 scope），编辑期用 Lezer（近似）。**接受近似**：只保证注释/关键字/字符串/数字/函数/类型/标点七类对齐。

---

## 4. 依赖方案与版本

> 已查 npm registry（2026-11-12）。**技术栈钉 Mermaid 11，不擅自升 12**（升 12 需 ADR）。

| 包 | 版本 | 归属 | 加载方式 | 体积/代价 | 结论 |
|---|---|---|---|---|---|
| `katex` | `^0.19.1` | widgets（deps） | 静态 import + `katex/dist/katex.min.css`（Vite 处理字体资源） | JS ~280KB min（gzip ~80KB），字体 ~1MB 按需 | **用**。同步渲染，`throwOnError:true`（适配器抛、`renderMath` 接）、`trust:false`、`strict:'ignore'`、`output:'htmlAndMathml'`（自带 a11y） |
| `mermaid` | `^11.17.2` | widgets（deps） | **动态 `import('mermaid')`**，首次遇到渲染才加载 | ~3MB（含全图类型）；首次初始化 300–600ms | **用 11**。懒加载 + 可见才渲染 + SVG 缓存，主 bundle 零负担 |
| `shiki` | `^4.6.0` | export（deps） | **隐藏导出窗口的 renderer 侧**按需 `import()`，`createHighlighter` 惰性建，语言按需 `loadLanguage`（ADR-0003 第 5 条） | core ~300KB + oniguruma wasm ~600KB + 语言语法按需 | **用**。导出保真度高、配色由 `tokensToShikiTheme()` 从同一 token 生成（单主题内联色）；不进主窗口 bundle |
| `dompurify` | `^3.4.17` | widgets（deps） | 静态 import | ~25KB min | **用**。成熟白名单，编辑/导出共用 |
| `jsdom` | `^31` | widgets（devDeps） | 测试环境 | 仅测试 | **用**。DOMPurify 需要真实 DOM 语义，happy-dom 对 sanitizer 不够可信 |
| `@codemirror/lang-*` | CM6 同代 | **editor-core**（非本包） | `LanguageDescription` 动态 load | 每语言 20–60KB，懒加载 | 归 Core；本包只提供 mermaid 例外 |

### 4.1 取舍说明

**KaTeX CSS 引入方式**：`import 'katex/dist/katex.min.css'` 由 Vite 打包，字体走 asset pipeline；不手抄 @font-face，避免升级漏字体。导出 HTML 时从 `katex/dist/katex.min.css` 原文内联，字体转 base64（自包含模式）；PDF 模式用 `<base href="file:///…/node_modules/katex/dist/">` 直接引用，省 1MB 内联，体积与速度都更好。

**Mermaid 能否懒加载/worker**：
- 懒加载：能，而且必须——`import('mermaid')` 只在文档出现 ` ```mermaid ` 时触发。
- worker：**不能**。Mermaid 依赖 DOM、`getBBox`、字体测量；放进 worker 等于自己实现布局。结论：主线程 + 串行队列 + 可见性门控 + 5s 超时 + 缓存。大图是性能风险，用 `maxEdges`、`maxTextSize` 和「不可见不渲染」兜。
- 预渲染/离屏：不做。收益小于复杂度。

**Shiki 编辑期 vs CM6 语言包**：编辑期用 CM6（同步、增量、与光标/选区共享同一棵树，输入零延迟）；导出用 Shiki（全语言、精确 scope、配色从 token 生成）。不用 Shiki 做编辑期高亮：wasm 初始化 + 每次输入重新 tokenize，输入延迟不可接受；也不用 CM6 做导出：语言覆盖和 scope 精度都弱于 Shiki。**两套的唯一耦合点是 token 表**，见 3.4 的七类对齐。

**Shiki 运行位置（ADR-0003 第 5 条，修正旧表述）**：Shiki 在**隐藏导出窗口**（Electron `BrowserWindow` 的 renderer 侧）按需加载，主进程只做编排；仍然不进主窗口 bundle。`CodeHighlighter` 是注入接口，若实测导出窗口体积/启动成本不可接受，可退回主进程注入，接口不变。

**不引入**：`highlight.js`（与 Shiki 重复）、`mermaid` 的 `@mermaid-js/mermaid-cli`（要 puppeteer）、`svg-pan-zoom`（v1 不需要图表缩放）、`remark-html`（我们自己渲染，理由见 D2）。

### 4.2 给 Host 的依赖票

`packages/widgets/package.json` dependencies：`katex@0.19.1`、`mermaid@11.17.2`、`dompurify@3.4.17`（**精确版本，不带 caret**）；`@md-studio/themes@workspace:*` 仅 type（token 类型，不引运行时）。

> §4.1 表里的 `^` 只是兼容范围说明，不是写进 `package.json` 的写法：仓库统一钉精确版本，别按表把 caret 加回去。
`packages/export/package.json` dependencies：`shiki@^4.6.0`、`@md-studio/widgets@workspace:*`、`@md-studio/themes@workspace:*`；**只允许 import `@md-studio/widgets/render` 与 `/registry` 的类型**，不 import `/impl`、不深 import `src/`
`packages/widgets` devDependencies：`jsdom@^31`
另需 `themes` 作为独立 workspace 包（`@md-studio/themes`），供 editor-core / widgets / export 同时依赖，避免 CSS 复制。

> **实现期补充（M0-9，2026-11-12）**：
> ① `packages/export` 自带一份 15 行的 KaTeX 适配器（`src/katex.ts`），与 `widgets/impl/katex.ts` 行为契约相同。理由：§4.2 同时要求「export 只 import `/render`」，而 `/impl` 的入口会把 mermaid + dompurify 拖进导出包与 Node 单测环境。两处必须同步改，别只改一边。
> ② `vitest.config.ts` 原来只别名了 `@md-studio/widgets`，子路径 `@md-studio/widgets/render` 会被前缀匹配改写成 `src/index.ts/render` 而失败。Host 已补 `/render`、`/impl`、`/registry` 三个更具体的别名（更具体的必须排在前面）。

> 版本风险：Shiki 4 的 `createHighlighter`/`codeToHtml` 参数名若与 3.x 不同，实现票里以实际类型为准（M0-9 用鸭子类型收口），允许回退到 `shiki@^3`（需在票里备注，不改技术栈）。Mermaid 若 11.17 有配置项差异，以 `mermaid.d.ts` 为准。

### 4.3 双运行时与 `file://` 硬约束（ADR-0006 + Chief 2026-11-12）

浏览器预览包（W0-9）是**双击打开的单文件 HTML**，运行在 `file://` 下。三条约束写死，实现票不许绕：

1. **不依赖 Worker**：Shiki 的 worker/多线程方案只能当 Electron 下的可选加速，必须有主线程 fallback；W0-9 预览包**禁止依赖 worker**（`file://` 下多数浏览器起不来，`new Worker` 会直接抛）。Mermaid **永远主线程**（依赖 DOM、`getBBox`、字体测量，worker 不可行，见 §4.1），配串行队列 + 可见性门控 + 5s 超时。KaTeX 同步主线程。
2. **不依赖运行时 `fetch`**：`file://` 下 `fetch` 被 CORS 拦（`Origin: null`），本地文件与 wasm 都拿不到。所以：
   - KaTeX 的 CSS 与字体、Shiki 的 oniguruma wasm、Mermaid 的 chunk，全部由构建期内联（字体 base64 → `data:`，wasm 用 base64/`?inline`），运行期零网络、零 `file://` 请求；
   - 不设 CDN / 远程字体回退（预览包验收要求"无远程字体"）；导出 HTML 的 CSP `font-src data:` 同理；
   - 图片是唯一例外：走 `<img src>` 原生加载（`http(s)` 或 `data:`），不经 `fetch`。
3. **拿不到资源就降级，不崩**：浏览器没有真实路径，`resolveAsset(src, baseUrl)` 在 `baseUrl` 缺失或跨目录时返回 `null` → §2.3 的 `unresolved` 占位（alt + 原 src 链接）；`docPath === null`、未保存的新文档都是正常路径。**不许读 `file://`、不许抛、不许空白。**

字体未就绪时按 §1.6 源码行高占位，到达后由 `FontSignal` 触发重测 + 滚动补偿；导出 PDF 的页面外握手才 await `document.fonts.ready`（§5.4），编辑期首帧不阻塞。

---

## 5. 导出管线

### 5.1 数据流

```
.md ──markdown-core──► mdast
                          │  renderer 把 AST + options 经 IPC 交给 main
                          ▼
   隐藏导出窗口（renderer 侧，装 widgets/impl + shiki + katex）  [ADR-0003 第 5 条]
     ├─ diagram 预渲染：mermaid.render() 逐个出 SVG → 灌进 DiagramRenderer 缓存（async）
     ▼
   packages/export::renderDocument(ast, 注入的 math/diagram/code/assetLoader)   [纯函数]
     → RenderedDocument { bodyHtml, css, assets[], warnings[], meta }
     ▼
   composeHtml(doc, mode: 'light'|'dark', { print? })   # 单主题内联色
     → 完整 HTML 字符串（CSP、零脚本、内联 CSS/字体/图片）
     ├──► Host::exportHtml ──► 写文件
     └──► Host::exportPdf  ──► 临时 HTML → 打印窗口 → 就绪 → printToPDF → 写文件
```

`packages/export` 本体保持纯函数：所有 DOM/重依赖都在导出窗口里，经 `MathRenderer` / `DiagramRenderer` / `CodeHighlighter` / `assetLoader` 注入；单测注入 fake，不需要 DOM 或网络。渲染窗口不可用 → `E_EXPORT_NO_RENDERER`，不产出半成品（ADR-0003 Consequences）。

### 5.2 接口契约

```ts
// packages/export/src/types.ts（实现期定稿，M0-9）
export interface ExportRenderOptions {
  readonly theme: ResolvedTheme;              // 已解析，不接受 'system'
  readonly docPath: string;                   // 相对资源解析基准；票面 `exportHtml({ docPath })` 即此项
  readonly math?: MathRenderer;               // 缺省：export 自带的 KaTeX 适配器
  readonly diagram?: DiagramRenderer;         // 缺省：图块降级错误态 + warning（导出窗口必须注入）
  readonly code?: CodeHighlighter;            // 缺省：代码块降级为转义源码
  readonly sanitize?: Sanitizer;              // 缺省：HTML 块一律丢弃（零脚本优先）
  readonly assetLoader?: AssetLoader;         // 缺省：不内联，保留原 URL
  readonly imageMode?: 'embed' | 'link';      // 默认 embed
  readonly maxImageBytes?: number;            // 默认 5 MB
  readonly assetTimeoutMs?: number;           // 默认 10 s
  readonly diagramTimeoutMs?: number;         // 默认 15 s（整篇上限）
  readonly styleSheets?: ExportStyleSheets;   // structural / katex / code 由调用方读文件注入
  readonly lang?: string;                     // 默认 zh-CN
  readonly signal?: AbortSignal;
}

export interface RenderedDocument {
  readonly bodyHtml: string;
  readonly css: string;                       // tokensToCss() + structural + katex + code（字体已内联）
  readonly warnings: readonly ExportWarning[];
  readonly meta: { title: string; lang: string; headingIds: readonly string[] };
}

export async function renderDocument(
  ast: AstRoot,
  options: ExportRenderOptions,
): Promise<RenderedDocument>;

// packages/export/src/compose-html.ts
export const EXPORT_CSP: string;   // ADR-0004 五项，逐字固定
export function composeHtml(
  doc: RenderedDocument,
  themeMode: 'light' | 'dark',
  options?: { readonly print?: boolean },
): string;

// packages/export/src/index.ts（对 Host 的唯一入口）
export async function exportHtml(
  options: ExportHtmlOptions,   // ExportRenderOptions & { markdown: string; print?: boolean }
): Promise<ExportResult<ExportArtifact>>;   // { html, warnings, title }
```

### 5.3 HTML 自包含策略

- 默认**自包含单文件**：CSS 内联、KaTeX CSS 内联（字体 base64）、Shiki 高亮内联、Mermaid SVG 内联、图片 data URI（单图 > 5MB 时 warning 并保留原 URL）。
- **KaTeX 只内联 `woff2`**（M0-9 实现补充）：`katex.min.css` 每个字重写 `woff2 + woff + ttf` 三条 `url()`，共 60 条；导出期先裁掉 woff/ttf 再内联（60 → 20 条，woff2 合计 259,792 B、base64 约 346 KB，省下约 1.1 MB）。目标平台 Windows 11 Edge/Chromium 全支持 woff2，与 W0-9 预览包「去冗余字体」同一口径。
- 大文档（> 30MB 预估）走 `assets` 模式：`<name>.html` + `<name>_files/`，CSP 加 `img-src file:`，字体仍内联（跨机器可看）。
- 模板固定头部：`<!doctype html><meta charset>`、`<title>`（取文档首个 h1 或文件名）、CSP `<meta http-equiv="Content-Security-Policy">`、`data-theme`。
- CSP 固定五项（ADR-0004）：`default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'`；`assets` 模式额外 `img-src data: file:`、`font-src data: file:`。**两种模式都不出现 `script-src`，模板里没有任何 `<script>`。**
- 用户自定义 CSS：内联进 `<style>`，剥离 `@import`、`url(javascript:…)`、`expression(`；远程 `url()` 默认保留但导出给 warning（打开即回连，隐私）。`allowInlineStyle` 仍默认关。**没有 `allowScripts` 开关**（v1 不提供，未来要脚本能力另开 ADR）。

### 5.4 PDF

```ts
// packages/export/src/pdf.ts —— 只有类型与常量，不 import electron
export interface PdfOptions {
  readonly pageSize: 'A4' | 'Letter' | 'Legal' | { widthMm: number; heightMm: number };
  readonly marginMm: { top: number; right: number; bottom: number; left: number };
  readonly printBackground: boolean;   // 默认 true
  readonly scale: number;              // 0.5–2，默认 1
  readonly pageNumbers: boolean;       // 默认 true
  readonly header?: string;
  readonly footer?: string;
}
```

主进程执行器（Host 实现）步骤：

1. **渲染阶段**：主进程起隐藏**导出窗口**（加载打包好的导出 renderer 页面，含 `widgets/impl` + Shiki + KaTeX），把 `ast` + `ExportRenderOptions` 送进去；窗口内跑 `renderDocument` + `composeHtml`，回传完整 HTML 字符串。窗口起不来/超时 → `E_EXPORT_NO_RENDERER`，不产出半成品。
2. 校验 `targetPath`（可写、非目录；Windows 用 `path.win32`）→ 写临时目录 `md-export-<uuid>/doc.html`。
3. `new BrowserWindow({ show:false, webPreferences:{ sandbox:true, contextIsolation:true, nodeIntegration:false, javascript:true, offscreen:false } })`；**无 preload**。
4. `loadFile(tmpHtml)` → `did-finish-load`。
5. 就绪握手（页面零脚本，由主进程注入求值）：

```js
await webContents.executeJavaScript(`(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map(i => i.decode().catch(() => {})));
  return { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight };
})()`)
```

6. `printToPDF({ printBackground, pageSize, margins, scale, preferCSSPageSize:true, headerTemplate?, footerTemplate? })`；页脚用 Electron 的 `pageNumber/totalPages` 占位符，不依赖 CSS counter。
7. 写目标文件（临时文件 + rename，原子替换）→ 清理临时目录 → `destroy()` 窗口。
8. 60s 超时、单飞队列（同一时间一个 PDF job，避免多窗口抢内存）、可取消。

分页 CSS（`print.css`）：`@page { size: A4; margin: var(--md-print-margin) }`；`h1–h6 { break-after: avoid }`；`pre, table, figure, .md-diagram { break-inside: avoid }`；表格行 `tr { break-inside: avoid }`；公式 `break-inside: avoid`；超长代码块允许跨页（`break-inside: auto`）。

### 5.5 与 Host 的 IPC 边界

**归属**：`packages/export` 只产出 HTML/字节与类型；`packages/host` 实现 IPC、文件、导出窗口生命周期与 pandoc；`apps/desktop` 注册 handler。渲染层永不直接写文件、也不在渲染层拼最终 HTML（重依赖在导出窗口）。

| channel | 方向 | 载荷 | 返回 |
|---|---|---|---|
| `export:html` | renderer→main `invoke` | `{ ast, options: ExportRenderOptions, targetPath, selfContained }` | `ExportResult<{ path, bytes }>` |
| `export:pdf` | `invoke` | `{ ast, options: ExportRenderOptions & PdfOptions, targetPath }` | `ExportResult<{ path, bytes, pages? }>` |
| `export:pandoc` | `invoke` | `{ format:'docx'\|'epub'\|'latex', source:'html'\|'markdown', content, targetPath }` | `ExportResult<{ path }>` |
| `export:probe` | `invoke` | `{}` | `{ pandoc: { available: boolean, version?: string } }` |
| `export:progress` | main→renderer `send` | `{ jobId, phase:'render'\|'diagram'\|'assets'\|'print'\|'write', done, total? }` | — |

```ts
export type ExportErrorCode =
  | 'EXPORT_RENDER_FAILED' | 'E_EXPORT_NO_RENDERER' | 'EXPORT_PDF_FAILED'
  | 'EXPORT_WRITE_FAILED' | 'EXPORT_TIMEOUT' | 'ASSET_FETCH_FAILED'
  | 'PANDOC_NOT_FOUND' | 'PANDOC_FAILED';

export type ExportResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ExportErrorCode; message: string; details?: unknown };
```

**约定**：跨 IPC 不抛异常，一律 `ExportResult`；`message` 是给用户看的中文短句；`details` 给日志。`jobId` 由渲染层生成传入（`crypto.randomUUID()`），用于进度与取消。

### 5.6 pandoc 桥（可选依赖）

| 目标 | 输入 | 理由 |
|---|---|---|
| DOCX | HTML（`-f html -t docx`） | 复用已渲染样式；表格/图/代码保真最好 |
| ePub | HTML（`-f html -t epub3 --toc`） | 同上，图片已内嵌 |
| LaTeX | Markdown（`-f markdown -t latex`） | pandoc 对 md 的数学/引用映射最成熟，绕开 HTML 转义损耗 |

- 探测：`pandoc --version`（spawn，5s 超时），结果缓存 5 分钟；缺失 → `PANDOC_NOT_FOUND`，UI 提示「安装 pandoc 后可用」，HTML/PDF 不受影响。
- 调用：`spawn(pandocPath, args)`，stdio 用 stdin 传内容、stdout 写文件，避免超长命令行与临时文件；失败收集 stderr 尾部 4KB 进 `details`。
- 安全：不把用户内容拼进 shell 字符串（`spawn` 数组参数）；输出路径同样原子写。

### 5.7 错误与降级

- 单个 widget 失败 → 该块错误态 + `warnings[]`，文档继续导出。
- 图片抓取失败 → 保留原链接 + warning（不回退成破图）。
- Mermaid 渲染失败 → 原代码块 + warning。
- 全部资源失败仍产出可读 HTML/PDF；UI 展示 warning 汇总，不阻塞。

---

## 6. 测试策略（TDD seam，先与 QA/Core 确认）

| seam | 位置 | 覆盖什么 | 不覆盖 |
|---|---|---|---|
| S1 `renderToHtml(node, view)` | 纯函数、字符串断言 | 每个 kind 的结构、转义、净化、错误态 HTML | DOM 行为、异步 |
| S2 `createWidget(...)` | jsdom + 注入假 math/diagram | 骨架→替换、destroy 取消、测量回调、事件派发 | 真实 KaTeX/Mermaid 视觉 |
| S3 `contentKey(node)` | 纯函数 | 改内容必变、改等价空白不变 | — |
| S4 `renderDocument(ast, opts)` | Node、假渲染器 | 顺序、warnings、assets 去重、主题 CSS 只含单套 token | 真实 Shiki 语法输出 |
| S5 `composeHtml` | 字符串断言 | CSP、零 `<script>`、KaTeX CSS 只出现一次、theme 切换块 | 浏览器渲染效果 |
| S6 IPC 契约 | Host/QA E2E（Playwright + Electron 或预生成 HTML） | 页面数、字体、页码、无网络请求 | 本包单测 |

拟定的测试名（行为语言，不是实现语言）：

- `inline math renders KaTeX-compatible markup and keeps the source on parse error`
- `mermaid widget shows a skeleton, then replaces it with svg exactly once`
- `destroying a widget before the diagram resolves never writes to the detached dom`
- `when fonts finish loading, placeholder-height widgets are re-measured once and the scroll anchor is preserved`
- `image with a javascript: url loses the src attribute`
- `raw html keeps details/kbd but drops script and iframe`
- `export document continues after one broken diagram and reports a warning`
- `composed html has no script tag and a script-free CSP`
- `three identical images are embedded once`（assets 去重）

防 tautology：期望值写死字面量（HTML 片段、warning code、CSP 行），不用「调用一次渲染器再比字符串」。

---

## 7. 包结构（计划）

```
packages/widgets/
  DESIGN.md
  package.json            # exports 三入口（依赖由 Host 统一加）：./render ./impl ./registry
  src/render/index.ts      # /render：renderToHtml、contentKey、类型；零 DOM/CM6/Electron/重依赖
  src/render/types.ts
  src/render/{math,image,mermaid,html,table,error}.ts
  src/render/escape.ts
  src/impl/index.ts        # /impl：KaTeX、Mermaid、DOMPurify 适配器（重依赖只在这）
  src/impl/katex.ts
  src/impl/mermaid.ts
  src/impl/sanitizer.ts
  src/registry/index.ts    # /registry：WidgetDescriptor 实现 + createWidgetRegistry(deps)
  src/dom/mount.ts         # innerHTML 挂载、事件委托、测量
  src/async/queue.ts       # 串行 + AbortSignal
  src/cache.ts             # LRU，key = contentKey
  test/*.test.ts

packages/export/
  src/index.ts             # exportHtml：Markdown → 完整 HTML，跨 IPC 只回 ExportResult
  src/types.ts             # 公开类型（RenderOptions / RenderedDocument / Warning / Error）
  src/errors.ts            # ExportError + toExportError
  src/walk.ts              # 块级结构渲染 + 图片/CSS 资源内联 + 图块主动预渲染
  src/render-document.ts   # 锚点表（headingIds）+ 预加载 + 逐块渲染 + CSS 组装
  src/compose-html.ts      # 模板、CSP、data-theme、零脚本
  src/assets.ts            # CSS url() → data URI
  src/katex.ts             # 默认 MathRenderer（薄适配器，见 §4.2 补充）
  src/shiki.ts             # 默认 CodeHighlighter：createShikiHighlighter()，动态 import
  src/export.test.ts       # M0-9 单测
  # M1/M2：pdf.ts、pandoc.ts、export-window.ts、templates/html.ts

themes/
  package.json
  src/tokens.ts
  src/to-css.ts
  src/to-shiki.ts
  src/to-mermaid.ts
  base.css
  widgets.css
  print.css
  themes/<name>.css
```

依赖方向（ADR-0003 修正后）：`export → widgets/render + widgets/registry（类型）→ themes`，`editor-core → themes`（CM6 主题），`widgets → editor-core（仅 type）+ markdown-core + themes（仅 type）`；`editor-core` 不依赖 widgets。`/render` 里出现 `import 'katex'` 或任何 DOM 引用就是破坏性变更（W0-6 dependency-cruiser 守门）。无环。

---

## 8. 交接与已定稿决策

**没有未决的架构决策**。五份 ADR 已定稿，本文按它们收口：

- **ADR-0001（修订版）**：契约四名 `WidgetDescriptor` / `WidgetContext` / `WidgetInstance` / `WidgetEnv`；`node: MdNode` 是数据来源、`source` 只兜底；`update(node, source)`；`kind` 开放字符串，v1 六种 kebab-case（含 `table`）；未注册/渲染失败/测量失败降级源码。
- **ADR-0003**：唯一 `renderToHtml` 归 widgets；子入口 `/render`（纯）、`/impl`（重依赖）、`/registry`；export 只 import `/render` 与 `/registry` 类型；DOM 依赖集中在隐藏导出窗口，Shiki 在导出窗口按需加载。
- **ADR-0004**：导出零脚本；CSP 固定五项；用户 CSS 剥离 `@import`/`javascript:`/`expression(`；无 `allowScripts`；PDF 握手在页面外。
- **ADR-0005**：`themes/src/tokens.ts` 单源；三个纯生成器；CSS 无颜色字面量；CM6 只写 `var(--md-*)`；导出期单主题内联色（2026-11-12 修订，废止双主题变量）；`check:tokens` 守门。
- **ADR-0006（双运行时）**：渲染层只依赖 `FileService` / `RendererHost` 接口，浏览器适配器不 import Electron/Node；图片相对路径走 `resolveAsset(src, baseUrl)`，拿不到返回 `null` → 降级占位（§2.3/§4.3）；预览包与导出物两套模板不混用。

### 给 Core 的实现前提（M0-2 引用，已发群）

1. **代码块与表格的编辑态都不做 widget**：围栏代码块留在文本里给 CM6 嵌套语言高亮；表格编辑网格归 Core；widgets 只做预览态渲染，保证导出同构。
2. 契约类型定义在 editor-core，widgets 不重复定义；**widgets 不解析 Markdown**，只吃 `node`。
3. 降级路径：未注册 kind / `create` 抛错 / `renderToHtml` 返回空 / 一帧内测不到非零尺寸 → 该块显示源码 + `reportError`，不进 undo 栈、不阻塞输入。
4. 异步完成由 widgets 调 `ctx.requestMeasure()`（`WidgetContext` 上的唯一测量入口）；`view.requestMeasure()` 的节流归 Core；widgets 不提供 `measure()`。
5. kind 固定 kebab：`math-inline`、`math-block`、`image`、`mermaid`、`html`、`table`；新增 kind 不改 editor-core 类型。
7. **字体到达补偿归 Core**：widgets 的 `FontSignal` 触发重测后，Core 须在同一个 `requestMeasure` 周期里按高度差修 `scrollTop`（§1.6）；widgets 只发请求，不碰 `view.scrollDOM`。
8. `node` 字段按 editor-core §2.4 的投影表读（`image.url/alt/title`、`inlineMath.value`、`math.value`、`code.lang/value`、`html.value`、`table.align/children`）；`node` 与 mdast 同形、不引入 `toMdNode` 转换层，`BlockInfo.attrs` 不进 widget 契约（Core 2026-11-12 04:20 确认）。

### 给 Host 的交接（详见 §4.2、§5.5）

1. IPC：`export:html|pdf|pandoc|probe|progress`，一律 `ExportResult`，不跨 IPC 抛异常；`E_EXPORT_NO_RENDERER` 表示导出窗口不可用。
2. 导出窗口生命周期（渲染阶段）+ PDF 打印窗口（打印阶段），含 60s 超时、单飞队列、崩溃降级。
3. `md-asset://` 自定义协议（编辑期图片），路径校验 + MIME 推断。
4. 依赖安装（§4.2）与 `themes` workspace 包接线；`package.json` / lockfile 只有 Host 动。
5. pandoc 探测与调用；Windows 口径：`path.win32`、原子 rename、禁 POSIX 假设。
6. 打印时 KaTeX 字体与 CSP `font-src` 的配合（自包含用 `data:`；`assets` 模式用 `file:`）。
7. 浏览器适配器实现 `RendererHost.toAssetUrl(src, baseUrl)`，`packages/widgets` 只消费注入的 `resolveAsset`/`baseUrl`；不读 `file://`、不起 worker、运行时零 `fetch`（§4.3）。

### 已拍板（Chief 2026-11-12，用户可否决不阻塞）

1. 远程图片：编辑期**默认加载 + `no-referrer`**（对标 Typora），用户要隐私再切占位。
2. 导出 HTML **零脚本**（比 Typora 严），CSP 固定五项、不出现 `script-src`。
3. 导出优先级：M0 先 HTML/PDF；DOCX/ePub 复用同一条 HTML→pandoc 管线，放 M2 同批。

---

## 9. W0-8 验收对照

- [x] 六节齐全（§1 契约、§2 安全、§3 主题、§4 依赖、§5 导出管线、§6 测试），无未决架构决策
- [x] 契约与 ADR-0001 修订版一致：`WidgetContext.node: MdNode`、`source` 兜底、`update(node, source)`、`kind` 开放字符串、v1 六种 kebab（`math-inline` / `math-block` / `image` / `mermaid` / `html` / `table`）
- [x] D3 写明「围栏代码块不做 widget、表格做预览态 widget」，并列为 Core 实现前提（M0-2 引用）
- [x] 包方向与入口按 ADR-0003：`widgets/render`（纯渲染、零 DOM/CM6/Electron/重依赖）、`widgets/impl`（重依赖适配器）、`widgets/registry`；export 只 import `/render` 与类型
- [x] 导出渲染上下文写明：DOM 依赖集中在隐藏导出窗口，`packages/export` 纯函数 + 注入（`MathRenderer` / `DiagramRenderer` / `CodeHighlighter` / `assetLoader`）；Shiki 在导出窗口内按需加载
- [x] 零脚本导出与 CSP 与 ADR-0004 逐条对齐：meta CSP 五项、两种模式、用户 CSS 收口、PDF 握手在页面外、无 `allowScripts`
- [x] 主题与 ADR-0005 对齐：`themes/src/tokens.ts` 单源、三个纯生成器、CSS 无颜色字面量、CM6 只写 `var(--md-*)`、导出期单主题内联色、`check:tokens`
- [x] 依赖清单只列包名/版本/归属，不改 `package.json`；Shiki 版本风险与回退条件写明
- [x] 与 `GLOSSARY.md` 用词一致（widget / block / seam / parity tier）；本文不引入未入术语表的新正名
- [x] ADR-0006 双运行时：`WidgetEnv` 带可选 `baseUrl` / `resolveAsset`；浏览器拿不到相对路径返回 `null` → alt + 原链接占位（§1.5/§2.3）；无 worker、运行期零 `fetch`（§4.3）；`docPath === null` 属正常路径
- [x] 字体到达重测与滚动补偿：`FontSignal` 监听 `document.fonts`，占位块/内联 widget 重算并 `requestMeasure`，Δ 补偿归 Core 同一 measure 帧（§1.6）
- [x] 全文无魔数高度：未知尺寸一律 `estimatedHeight()` = 行数 × 行高 token（§1.6/§1.7/§1.8）

> 票号说明：仓库里的 `docs/tickets/w0-4` 是 Core 的 hybrid-preview tracer；本文挂 **W0-8**（Architect 定，票面已同步为 6 类 kebab kind + table 预览态 widget）。

## Notes

### 变更记录

- **v1.2（2026-11-12，W0-8 返修）**：§1.6 补 `FontSignal`（`document.fonts.ready` + `loadingdone`/`loadingerror`）→ 占位块与内联 widget 全量重测 → `requestMeasure`，Δ 滚动补偿归 Core 在同一 measure 帧内完成；删掉图片/表格/公式的写死像素高度，一律 `estimatedHeight()`（行数 × 行高 token）。
- **v1.1（2026-11-12，W0-8 收口）**：补 ADR-0006 双运行时（`baseUrl` / `resolveAsset` 降级、无 worker、`file://` 下零 `fetch`、字体/wasm 内联）；契约改为 editor-core 唯一定义（`create(ctx)`、`WidgetKind` 6 类、`WIDGET_API_VERSION`、注入走 `createWidgetRegistry(deps)`）；明确不做 `measure()`、未知尺寸按源码行高占位；D3 改为「表格是预览态 widget」。
- **v1.0（2026-11-12）**：按 ADR-0001 修订版/0003/0004/0005 定稿六节。

- 本文只出设计，无产品代码；`packages/widgets/` 目录与本文由 W0-8 创建。
- 提交由 Lead 统一做，提交信息 `W0-8: widgets/export 设计基线`；本文不自己 commit。
- 下一步（待本票 ready-for-human 且脚手架四绿后）：M0-3 先落 `renderToHtml` + 注册表（S1/S3 单测），再接 Core 的 `WidgetDescriptor` 适配器；M0-4 接 Mermaid 异步与 HTML 沙箱；M0-9 接导出 HTML/PDF。
- 设计依据：ADR-0001 修订版、0002、0003、0004、0005；Core 的 `packages/editor-core/DESIGN.md`、`packages/markdown-core/DESIGN.md`。
