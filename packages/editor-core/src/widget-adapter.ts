/**
 * widget 适配器：`WidgetDescriptor` → CM6 `WidgetType`。
 *
 * 只做生命周期与错误兜底，不实现任何渲染；widgets 不 import `@codemirror/*`。
 * - `create` 同步调用，抛错 → 该范围降级为源码文本 + render-error（编辑器不崩）。
 * - `destroy()` 恰好一次：先 `signal.abort()`，再 `instance.destroy()`。
 * - content 变化时让 CM6 重建（eq 只按 kind + source + theme + themeId 比较）：
 *   W0-4 不实现 `updateDOM`，因为 CM6 的 updateDOM 成功路径不会调旧 widget 的 destroy，
 *   会漏 abort；重建路径的 destroy 一定被调到。更新语义进 M0-3 再优化。
 */
import { WidgetType } from '@codemirror/view'
import type { EditorView } from '@codemirror/view'
import type { MdNode } from '@md-studio/markdown-core'
import type {
  WidgetContext,
  WidgetDescriptor,
  WidgetInstance,
  WidgetKind,
  WidgetRegistry,
} from './widget-api'
import { isUsableDescriptor } from './widget-api'
import { requestMeasureKeepingAnchor } from './measure'
import { attachImageResizeHandle } from './preview-image-resize'
import { attachTableCellEditor } from './table-edit'

/**
 * 鼠标事件放行表（M1-27 / ADR-0013 决议 1/2）：kind → 强制还给编辑器的事件类型。
 * 首届放行集冻结为 table → ['mousedown', 'contextmenu']（mousemove/mouseup/dblclick/
 * click 在观察名单，补条条件见 ADR 决议 2）；增减一律走 ADR-0013 修订笔，不许在实现里
 * 静默扩。widgets 侧 findAction 契约一字不改（管 widget 内部交互元素），本表只管
 * 「还给编辑器」——DESIGN §1.4 的例外条款：表格类块级 widget 的鼠标事件必须放行。
 */
const MOUSE_PASSTHROUGH_KINDS: ReadonlyMap<WidgetKind, readonly string[]> = new Map<
  WidgetKind,
  readonly string[]
>([['table', ['mousedown', 'contextmenu']]])

/**
 * 单击进源码放行表（M1-55 / ADR-0013 修订笔 5812257＋回填笔 cf6dbd0）：块级 tile 的
 * mousedown 在实例吞咽（findAction==null，instance.ts:271-273）后仍放行给编辑器，由
 * preview 的 mousedown 映射接住、把光标落进块源码内容首行。首版清单冻结为
 * mermaid / math-block / html（`blockWidgetKind` 返回串实证）；增减一律走 ADR-0013
 * 修订笔。与旧表不相交（table 走旧表，双放行冲突禁令）；`spec.block` 守卫把行内
 * 形态挡在外面——`html` 兼是行内 kind（decorations.ts 行内 `block:false`），行内
 * 形态的 plain 放行归第三张行内表（M1-60，MOUSE_SOURCE_EDIT_INLINE_KINDS），不在
 * 本表。
 *
 * M1-69（ADR-0013 修订节条款 2）扩入 `image`：独占段图片升格块级（decorations.ts
 * soleImage → spec.block=true）后走这同一张块级表——不为 image 另开表（Chief 三边界
 * ①）；行内图片 spec.block=false 不走本表，plain 放行归 M1-60 行内表（放给内建）。
 * Ctrl+单击不经
 * 本表分派：preview blockSourceEdit 对修饰键前置 return false（preview.ts :1254），
 * M1-61 的 MOUSE_OPEN_DISPATCH_KINDS 通道照走。
 */
const MOUSE_SOURCE_EDIT_KINDS: ReadonlySet<WidgetKind> = new Set<WidgetKind>([
  'mermaid',
  'math-block',
  'html',
  'image',
])

/**
 * 行内单击进源码放行表（M1-60 / ADR-0013 修订节条款 1/3，2026-11-16 定稿）：行内
 * 形态（spec.block=false）的 image / html tile 在实例吞咽后 plain mousedown 放给
 * CM6 内建——「放给内建、不自接映射」（条款 3 定案：探针①落点∈{区间起点,终点}、
 * 探针②两端落点都露源码，M0-17 活动块机制自动收，自接映射反而要额外钉侧代码）。
 * 一张表一种形态：块级表（MOUSE_SOURCE_EDIT_KINDS）一字不动，行内分支判据
 * `!spec.block` 对称互斥、同名 kind 两形态各归各表（条款 5：任一 kind 任一形态
 * 至多命中一表）。math-inline 不入表（Chief 2026-11-16 群令：decorations.ts:2064
 * 另挂 atomic 装饰、形态不同、无实证需求，真机验到点不动再单独立票）。增减一律
 * 走 ADR-0013 修订笔。
 */
const MOUSE_SOURCE_EDIT_INLINE_KINDS: ReadonlySet<WidgetKind> = new Set<WidgetKind>([
  'image',
  'html',
])

/**
 * Ctrl+单击「打开图片」放行表（M1-61 / ADR-0013 修订节条款 2，Chief 终裁 2026-11-16）：
 * image tile 的 Ctrl+mousedown 在实例吞咽后放行给编辑器，由 preview 的 imageOpen
 * handler 接住、走 openPath 通道派发（与右键「打开图片」同一条解析链）。plain click
 * 不进本表——行内 plain-click 语义已由 M1-60 行内表承接（2026-11-16 落码）；kind 判据
 * 收具名常量，禁止散落 `kind === 'image'` 式 if（决议 1 策略形态纪律）。增减走
 * ADR-0013 修订笔。
 */
const MOUSE_OPEN_DISPATCH_KINDS: ReadonlySet<WidgetKind> = new Set<WidgetKind>(['image'])

/**
 * native 交互目标戳值（M1-65 / ADR-0013 修订节条款 4，Chief 终裁 2026-11-16）：
 * Widgets 在 html 沙箱的原生交互元素（summary / a / input / button…）上盖
 * `data-md-action="native"`＝「原生交互目标，editor 全链不认领」——实例照吞（光标
 * 不动、原生行为保留），放行面不得接出。本常量放 editor-core 侧 widget-adapter.ts
 * （与 MOUSE_SOURCE_EDIT_KINDS 同处）；widgets 侧同值常量在 registry/instance.ts，
 * 两处字面量都是 `'native'`、注释互指，一致性由 e2e 守（html-blocks.spec.ts details
 * toggle 腿），不靠跨包 import（依赖方向红线：editor-core 只依赖 markdown-core）。
 */
const MD_ACTION_NATIVE = 'native'

/** 事件目标所属的 `data-md-action` 戳元素；目标非 Element 或无戳返回 null（放行面判别共用）。 */
function closestActionTarget(event: Event): Element | null {
  return event.target instanceof Element ? event.target.closest('[data-md-action]') : null
}

/**
 * native 目标判别（M1-65 条款 4）：事件目标是带 `data-md-action="native"` 的元素。
 * M1-61 Ctrl 分支前置排除——否则 imageOpen 的 closest('[data-md-src]') 会从 tile 内
 * native 子元素命中 tile root 误派发开图。preview blockSourceEdit 的
 * `[data-md-action]` 排除线只挡映射接手，挡不住放行后 CM6 内建把光标落块边界——
 * 排除必须在放行面截停。
 */
function isNativeActionTarget(event: Event): boolean {
  return closestActionTarget(event)?.getAttribute('data-md-action') === MD_ACTION_NATIVE
}

/**
 * 盖标目标判别（M1-65 打回轮，Chief 终裁 2026-11-16）：事件目标带任何
 * `data-md-action` 戳（native / open-link / 将来新增值）。M1-55 分支前置排除——
 * 吞咽分裂（open-link plain 吞・Ctrl 放行）后「有交互元素但 plain 要吞」的对象也会
 * 走吞链，M1-55 判序前提「实例吞咽＝块内无交互元素」对盖标目标失真；盖标元素按定义
 * 是交互目标，源码映射面一律不接（preview:1258 反正会退回，放行只会漏给内建动光标，
 * details toggle 死、html 块 `<a>` plain 腿同病）。旧契约下盖标目标 swallowed 恒
 * false、分支本就不触发——扩面零回退。
 */
function hasActionStamp(event: Event): boolean {
  return closestActionTarget(event) !== null
}

/**
 * 拖角把手判别（M1-239）：事件目标落在 `data-md-resize-handle` 内。把手是
 * editor-core 自有交互元素（preview-image-resize.ts），mousedown 不经任何放行分支
 * 接出——放给 CM6 内建会动光标、放给块级/打开映射会翻源码或开图，全违反票面自查
 * 「拖角开始光标不跳位」；拖拽由把手自接 listener 处理（preventDefault +
 * stopPropagation ＋ window 级监听）。判序照盖标排除先例（M1-65 条款 4）：三张
 * 放行分支内前置排除，不前置跳表。
 */
function isResizeHandleTarget(event: Event): boolean {
  return event.target instanceof Element && event.target.closest('[data-md-resize-handle]') != null
}

/** 戳侧判别（preview 的 mousedown 映射用）：戳值即 `descriptor.kind` 原串。 */
export function isSourceEditKind(kind: string): kind is WidgetKind {
  return MOUSE_SOURCE_EDIT_KINDS.has(kind as WidgetKind)
}

export interface RenderError {
  readonly kind: WidgetKind
  readonly from: number
  readonly to: number
  readonly message: string
}

export interface WidgetEnv {
  readonly theme: 'light' | 'dark'
  /**
   * 主题标识（`ResolvedTheme.id`）：同一 mode 换套主题时 token 变了，widget 必须重建。
   * 契约约束：widget 不得把 token 烘进产出；哪天 Mermaid/Shiki 把颜色写进 SVG/canvas，
   * 就靠这个字段触发重渲染（ADR-0001 修订十）。
   */
  readonly themeId: string
  readonly docPath: string | null
  readonly resolveAsset?: (src: string, docPath: string | null) => string | null
  readonly onRenderError?: (error: RenderError) => void
  /** 已知失败的 `(kind, source)`，同块内容不再重复报错。 */
  readonly reported?: Set<string>
}

export interface WidgetSpec {
  readonly kind: WidgetKind
  readonly from: number
  readonly to: number
  readonly block: boolean
  readonly source: string
  readonly node: MdNode
  /**
   * 表格格内编辑态（M1-259 B①）：只出现在表格 kind 上（decorations 层写入），
   * `{row, col}` 为编辑目标格。widget 侧据此在目标格叠编辑面（`toDOM` 后处理，
   * 与 image 拖角把手同型）；`eq` 把它纳入判等——换格 / 退态必须重建 tile。
   */
  readonly tableEdit?: { row: number; col: number } | null
}

/**
 * 盖查找定位戳（M1-3）：`data-md-widget=kind` + 块级 `data-md-widget-block`。
 * find 层用 `posAtDOM(el)` 反查所属块做「渲染态命中」，不依赖 widget 内部结构。
 * 块戳判据（M1-71，Chief 裁定③）：声明 'block' ∪ 本 spec 实发 block——M1-69 升格的
 * 块 tile 真声明位仍是 'inline'（registry 不动），但按实布局 spec.block=true，必须盖戳，
 * 否则 find 渲染态命中连坐失效。
 */
function stampWidget(dom: HTMLElement, descriptor: WidgetDescriptor, spec: WidgetSpec): void {
  dom.setAttribute('data-md-widget', descriptor.kind)
  if (descriptor.placement === 'block' || spec.block) dom.setAttribute('data-md-widget-block', '')
}

function report(env: WidgetEnv, spec: WidgetSpec, error: unknown): void {
  const key = `${spec.kind}:${spec.from}:${spec.source}`
  if (env.reported?.has(key)) return
  env.reported?.add(key)
  env.onRenderError?.({
    kind: spec.kind,
    from: spec.from,
    to: spec.to,
    message: error instanceof Error ? error.message : String(error),
  })
}

export class MarkdownWidget extends WidgetType {
  private instance: WidgetInstance | null = null
  private controller: AbortController | null = null
  private disposed = false

  constructor(
    readonly descriptor: WidgetDescriptor,
    readonly spec: WidgetSpec,
    readonly env: WidgetEnv,
  ) {
    super()
  }

  get isDisposed(): boolean {
    return this.disposed
  }

  override eq(other: WidgetType): boolean {
    return (
      other instanceof MarkdownWidget &&
      other.spec.kind === this.spec.kind &&
      other.spec.block === this.spec.block &&
      other.spec.source === this.spec.source &&
      // 格内编辑态（M1-259 B①）入判等：目标格变了（或进/退态）必须重建 tile，
      // 否则编辑面钉在旧格、退态后编辑面残留。
      other.spec.tableEdit?.row === this.spec.tableEdit?.row &&
      other.spec.tableEdit?.col === this.spec.tableEdit?.col &&
      other.env.theme === this.env.theme &&
      other.env.themeId === this.env.themeId
    )
  }

  /**
   * `-1` = 「不知道」，CM6 按 `oracle.lineHeight` 兜底（ADR-0001 第 5 条禁止塌陷）。
   * 回 0 会被当成真的零高（`HeightMapBlock(len, 0)`），正是要消灭的滚动跳。
   */
  override get estimatedHeight(): number {
    return this.instance?.estimatedHeight?.() ?? -1
  }

  override ignoreEvent(event: Event): boolean {
    // ADR-0013 决议 1：kind 感知策略——先算 widgets 实例的吞咽结果，再按允许清单
    // 强制放行（MOUSE_PASSTHROUGH_KINDS；表格是「点了必须动光标」的唯一块级 widget，
    // 不放行则 `eventBelongsToEditor` 整链丢弃、内建选区与 domEventHandlers 都收不到）。
    if (MOUSE_PASSTHROUGH_KINDS.get(this.descriptor.kind)?.includes(event.type)) return false
    const swallowed = this.instance?.ignoreEvent?.(event) ?? false
    // M1-55 判序（ADR-0013 回填 2，Chief 核定等价式）：分支在实例咨询之后、不前置跳
    // 旧表——实例吞咽即 findAction(target)==null，只有「无交互元素却被整链吞」的对象
    // 才接出来给 preview 的 mousedown 映射；findAction 非空的交互目标照旧走既有通道
    // （现状一字不变，通道分离 P3 行保住），widgets 包零改动。spec.block 守卫：新表
    // 只管块级，行内 html 维持现状吞。盖标排除前置（M1-65 条款 4＋打回轮扩面，Chief
    // 终裁 2026-11-16）：带任何 `data-md-action` 戳的目标即使实例吞咽也不接出——
    // 吞咽分裂（open-link plain 吞・Ctrl 放行）后判序前提「实例吞咽＝无交互元素」
    // 对盖标目标失真，放行只会经 :1258 退回、漏给内建动光标（details toggle 死、
    // html 块 `<a>` plain 腿同病）。
    if (
      !isResizeHandleTarget(event) &&
      !hasActionStamp(event) &&
      swallowed &&
      event.type === 'mousedown' &&
      this.spec.block &&
      MOUSE_SOURCE_EDIT_KINDS.has(this.descriptor.kind)
    ) {
      return false
    }
    // M1-61 Ctrl 分支（ADR-0013 修订节条款 2）：判序同上——实例咨询之后，findAction
    // 非空的交互目标照旧走既有通道。条件只认 image kind ＋ mousedown ＋ ctrlKey
    // （Windows 唯一目标，不做 metaKey 分支）；plain click 到不了这里，维持吞。
    // native 排除前置（M1-65 条款 4）：tile 内 native 子元素的 Ctrl+单击不放行——
    // 否则 imageOpen 的 closest('[data-md-src]') 从子元素命中 tile root 误派发开图。
    if (
      !isResizeHandleTarget(event) &&
      !isNativeActionTarget(event) &&
      swallowed &&
      event.type === 'mousedown' &&
      event instanceof MouseEvent &&
      event.ctrlKey &&
      MOUSE_OPEN_DISPATCH_KINDS.has(this.descriptor.kind)
    ) {
      return false
    }
    // M1-60 行内分支（ADR-0013 修订节条款 3）：行内形态的 image / html plain
    // mousedown 在实例吞咽后放给 CM6 内建，落点∈{区间起点,终点}、M0-17 露源码，
    // 不自接映射。判序同前两分支（实例咨询之后）；`!spec.block` 与块级分支对称——
    // 同名 kind 两形态各归各表互不越界（块级 html/image 由 M1-55 分支先接，永不
    // 到达此处）。盖标排除前置同 M1-55：unresolved 占位的 open-link 戳目标是交互
    // 元素，plain 必须维持吞（M1-65「光标不动」QA e2e 钉）。Ctrl+行内 image 由上
    // 一分支先接（M1-61 通道不动，条款 3 落码注意②）。
    if (
      !isResizeHandleTarget(event) &&
      !hasActionStamp(event) &&
      swallowed &&
      event.type === 'mousedown' &&
      !this.spec.block &&
      MOUSE_SOURCE_EDIT_INLINE_KINDS.has(this.descriptor.kind)
    ) {
      return false
    }
    return swallowed
  }

  override toDOM(view: EditorView): HTMLElement {
    const controller = new AbortController()
    this.controller = controller
    const spec = this.spec
    const ctx: WidgetContext = {
      node: spec.node,
      source: spec.source,
      block: spec.block,
      docPath: this.env.docPath,
      // `null` 就是「解析不了 → unresolved 占位」；不能回退成 src 伪装成可加载（会破图）。
      resolveAsset: (src: string) => this.env.resolveAsset?.(src, this.env.docPath) ?? null,
      reportError: (error: unknown) => report(this.env, spec, error),
      // 重测会改高度 → 同帧按块高差补 scrollTop（ADR-0001 第 6 条）。
      requestMeasure: () => requestMeasureKeepingAnchor(view),
      theme: this.env.theme,
      signal: controller.signal,
    }

    try {
      this.instance = this.descriptor.create(ctx)
      const dom = this.instance.dom
      if (dom instanceof HTMLElement) {
        stampWidget(dom, this.descriptor, spec)
        // M1-239：image tile 右下角拖角把手（editor-core 自有 DOM，不是 widgets
        // 实例产出）。活动块无 tile、天然无把手；错误降级路径（下方 fallback）不挂。
        if (this.descriptor.kind === 'image') {
          attachImageResizeHandle(dom, view, spec, controller.signal)
        }
        // M1-259 B①：格内编辑态表格——目标格里叠编辑面（editor-core 自有 DOM，
        // 与拖角把手同型的 tile 后处理）。spec.tableEdit 只在编辑态 spec 上出现。
        if (this.descriptor.kind === 'table' && spec.tableEdit) {
          attachTableCellEditor(dom, view, spec, controller.signal)
        }
        return dom
      }
      throw new Error('widget create() 必须返回 HTMLElement')
    } catch (error) {
      report(this.env, spec, error)
      const fallback = document.createElement('span')
      fallback.className = 'cm-md-widget-error'
      fallback.textContent = spec.source
      stampWidget(fallback, this.descriptor, spec)
      return fallback
    }
  }

  override destroy(): void {
    if (this.disposed) return
    this.disposed = true
    this.controller?.abort()
    this.controller = null
    try {
      this.instance?.destroy()
    } finally {
      this.instance = null
    }
  }
}

/** 从 registry 造 CM6 widget；descriptor 不可用（kind/版本不符）时返回 null（保持源码）。 */
export function widgetFor(
  registry: WidgetRegistry,
  spec: WidgetSpec,
  env: WidgetEnv,
): MarkdownWidget | null {
  const descriptor = registry.get(spec.kind)
  if (!isUsableDescriptor(descriptor, spec.kind)) return null
  return new MarkdownWidget(descriptor, spec, env)
}
