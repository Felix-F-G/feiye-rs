/**
 * widget 契约：editor-core 定义，`@md-studio/widgets` 实现，组合根注入。
 *
 * 只有类型与一个版本常量，没有运行时依赖；widgets 不 import `@codemirror/*`。
 * 字段变更 = 跨包契约变更，先改 ADR-0001。
 */
import type { MdNode } from '@md-studio/markdown-core'

/**
 * 定义权在 `@md-studio/markdown-core`（ADR-0001「适配与生命周期」第 1 条），这里只 re-export。
 * `widgets/render` 同样只引用、不重复定义——三处一个形状。
 */
export type { MdNode }

/** 契约版本。不匹配的 descriptor 一律拒绝加载，块降级为源码。 */
export const WIDGET_API_VERSION = 1

/** ADR-0001：kebab 六类。围栏代码块不是 widget，`toc` 不进 v1。 */
export type WidgetKind = 'image' | 'math-inline' | 'math-block' | 'mermaid' | 'html' | 'table'

export interface WidgetContext {
  /**
   * 数据来源。类型是 mdast，但编辑期由 editor-core 从 lezer 树 + 源码投影构造，
   * 只保证该 kind 需要的字段有值（position/parent 不可信）；导出期给真 mdast 节点。
   */
  node: MdNode
  /** 原文兜底：渲染失败 / 未注册 kind 时显示。 */
  source: string
  /**
   * **这一次实例**的实际布局：段落只含该 widget → `true`，段落里有文字 → `false`。
   * 与 `WidgetDescriptor.placement`（kind 的固有能力）是两个概念，别混（ADR-0001 修订九）。
   * 判定由 editor-core 做，widget 只读它决定 `figure`/居中/标题，不推断父节点。
   */
  block: boolean
  /** 相对资源路径的基准；浏览器新建未命名文档时为 null（正常路径）。 */
  docPath: string | null
  /** 返回 null = 解析不了，widget 降级为 alt/链接文本，绝不抛也不读 file://。 */
  resolveAsset(src: string): string | null
  /** 一次去重上报，不弹阻塞框；editor-core 转成 render-error 事件。 */
  reportError(error: unknown): void
  /** 异步完成/尺寸变化后调用；editor-core 节流成 view.requestMeasure()。 */
  requestMeasure(): void
  theme: 'light' | 'dark'
  /** destroy 时 abort；abort 后不许再写 DOM。 */
  signal: AbortSignal
}

export interface WidgetInstance {
  /** create 必须同步返回。 */
  dom: HTMLElement
  /** 下一次投影 + 同步的 source；W0-4 的适配器以「content 变化即重建」代替。 */
  update?(node: MdNode, source: string): void
  /** 恰好调用一次；之后再无 update/异步写 DOM。 */
  destroy(): void
  /** 内容指纹：影响视觉的输入变了才需要重建，CM6 的 eq() 用它。 */
  contentKey?(): string
  /** block widget 必须给：首帧高度估计（行高由主题变量算，禁写死 px）。 */
  estimatedHeight?(): number
  ignoreEvent?(event: Event): boolean
  /** 异步完成的信号；编辑器不 await。 */
  ready?: Promise<void>
}

export interface WidgetDescriptor {
  readonly kind: WidgetKind
  readonly placement: 'inline' | 'block'
  /** 缺省视为 1。 */
  readonly apiVersion?: number
  create(ctx: WidgetContext): WidgetInstance
}

/** 组合根注入的只读注册表；测试注入 fake descriptor。 */
export type WidgetRegistry = ReadonlyMap<string, WidgetDescriptor>

/** descriptor 可用：kind 对得上且契约版本匹配。 */
export function isUsableDescriptor(
  descriptor: WidgetDescriptor | undefined,
  kind: string,
): descriptor is WidgetDescriptor {
  return (
    descriptor != null &&
    descriptor.kind === kind &&
    (descriptor.apiVersion ?? WIDGET_API_VERSION) === WIDGET_API_VERSION
  )
}
