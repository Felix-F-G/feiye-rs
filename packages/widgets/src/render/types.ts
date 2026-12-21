/**
 * `/render` 的公开类型（DESIGN §1.2、§1.9）。
 *
 * 本入口零 DOM、零 CM6、零 Electron、零重依赖：重依赖只经这些接口注入（`/impl` 实现）。
 */

/** 已解析的主题；不接受 `'system'`（`/impl` 的 FontSignal 与主题解析在上游完成）。 */
export interface ResolvedTheme {
  readonly id: string
  readonly mode: 'light' | 'dark'
  readonly tokens?: Readonly<Record<string, string>>
}

/**
 * 适配器对 `renderToString` 抛错的分类（M1-28 协同面）。
 * `kind:'syntax'` = 用户面语法错（如 KaTeX ParseError）：摘要与出错位置可以示人；
 * 其余一律返回 `null`（意外抛错的内部文本不出适配器）。
 */
export interface MathErrorInfo {
  readonly kind: 'syntax'
  /** 一行用户面摘要（适配器给干净文本；进 DOM 前由 `renderMath` 统一过 `escapeHtml`）。 */
  readonly message: string
  /** 源码内出错位置的 0 基偏移（可等于源码长度＝末尾）；适配器拿不到时为 `null`。 */
  readonly position: number | null
}

/** 公式渲染：KaTeX 适配器（`/impl` 实现；测试注入假实现）。 */
export interface MathRenderer {
  /**
   * 返回 KaTeX HTML（可信输出，直接内插）。
   * 语法错误时**抛错**：由 `renderMath` 统一转成可读错误面板，
   * 不用 KaTeX 自带的 `katex-error` DOM（那套的颜色/结构归 KaTeX，无法主题化）。
   */
  renderToString(tex: string, options: { displayMode: boolean }): string
  /**
   * 可选：把抛出的错误分类成用户面信息（M1-28 协同面）。
   * 由 `/impl` 适配器实现（ParseError → 摘要 + position）；`/render` 不 import katex，
   * 靠这个注入保持零重依赖。缺省或返回 `null` = 意外抛错，
   * `renderMath` 用通用文案「渲染失败」，不示内部异常文本。
   */
  classify?(error: unknown): MathErrorInfo | null
}

/**
 * 图表渲染：Mermaid 适配器（`/impl` 实现；测试注入假实现）。
 *
 * 第三个参数是 `tokensToMermaidTheme(tokens)` 的结果（ADR-0005 修订）：mermaid 只能经
 * `initialize({ themeVariables })` 上色，适配器不得读 DOM/`getComputedStyle` 采色。
 * 返回**已净化**的 SVG 字符串；返回空串按失败处理（调用方走源码降级）。
 */
export interface DiagramRenderer {
  render(
    code: string,
    key: string,
    themeVariables?: Readonly<Record<string, string>>,
  ): Promise<string>
}

/** HTML 净化：DOMPurify 适配（`/impl` 实现；测试可用恒等函数）。 */
export type Sanitizer = (html: string) => string

export interface WidgetCache {
  get(key: string): string | undefined
  set(key: string, value: string): void
  clear(): void
}

export interface WidgetSettings {
  /** 远程图片是否直接加载（默认 true，对标 Typora；关掉则显示占位）。 */
  readonly remoteImages?: boolean
}

/** 可注入的渲染环境：编辑期与导出期共用（DESIGN §1.2）。 */
export interface WidgetEnv {
  readonly theme: ResolvedTheme
  readonly math: MathRenderer
  readonly diagram: DiagramRenderer
  readonly sanitize: Sanitizer
  readonly cache: WidgetCache
  readonly settings: WidgetSettings
  /**
   * mermaid `themeVariables` 生成器（ADR-0005 修订）。widgets 与 `themes` 只有 type 关系，
   * 真生成器（`tokensToMermaidTheme`）由组合根注入；缺省 `{}` = mermaid base 默认配色。
   * 只吃 token、不读 DOM：暗色主题靠调用方给对应 tokens，不靠渲染时采色。
   */
  readonly mermaidTheme?: (tokens: Readonly<Record<string, string>>) => Record<string, string>
  /**
   * 相对资源的基准：Electron 用文档目录（`docPath`），浏览器用用户选的目录得到的相对根。
   * 拿不到就是 `null`（新建未保存文档是正常路径，不是错误）。
   */
  readonly baseUrl?: string | null
  /**
   * 可选覆盖：相对图片如何解析成可加载 URL。
   * 默认走 `ctx.resolveAsset`；浏览器注入 `RendererHost.toAssetUrl(src, baseUrl)`。
   * **拿不到返回 `null`，不许抛**（ADR-0006）。
   */
  readonly resolveAsset?: (src: string, baseUrl: string | null) => string | null
}

/**
 * 脚注引用的落点（M0-26）：由装配方按 markdown-core 的 `FootnoteIndex` 预先算好，
 * 行内渲染器只负责套上 `<sup class="md-footnote-ref">`，编号与顺序不在这里生成。
 */
export interface FootnoteRefTarget {
  /** 1-based 显示编号，按首次引用顺序。 */
  readonly index: number
  /** 引用处锚点：`fnref-1` / `fnref-1-2`。 */
  readonly refId: string
  /** 定义处锚点：`fn-1`；引用无定义时为 `null`。 */
  readonly defId: string | null
}

export interface RenderView {
  readonly env: WidgetEnv
  readonly mode: 'editor' | 'export'
  /**
   * 本次渲染的布局（M0-23）：块级 widget 与内联 widget 用同一份渲染器，
   * 但原始 HTML 的容器必须跟着变——`<div>` 塞进段落会打断行内流。
   * 缺省 `'block'`（导出/表格/单测都走这个）。
   */
  readonly placement?: 'inline' | 'block'
  /**
   * 脚注引用落点（M0-26，可选）：入参是引用的源码起始偏移，返回 `null` 表示「这次不套锚点」。
   *
   * 缺省 = 旧行为（渲染成 `[label]` 占位，编辑期表格路径就是这样）；
   * 导出装配方按 `footnoteRefTargets(index)` 建表后注入，靠源码偏移而不是遍历次数定位，
   * 表格里、列表里、嵌套定义里的引用都不会错位。
   */
  readonly footnoteRef?: (offset: number | null) => FootnoteRefTarget | null
}
