/**
 * `/registry`：`WidgetDescriptor` 实现 + `createWidgetRegistry(deps)`（DESIGN §1.2–§1.3）。
 *
 * - 类型只从 editor-core **type-only** import：运行时零 CM6（`widgets-no-editor-core-runtime` 守着），
 *   所以 `apiVersion` 不显式写，缺省即 `WIDGET_API_VERSION`（`isUsableDescriptor` 会按 1 判）。
 * - 注册表是实例化的，不是全局单例：编辑期、导出、单测各自建，避免串味。
 * - M0-3 注册 `image` / `math-inline` / `math-block`，M0-15 加 `table`，M0-4 加
 *   `mermaid`（异步）与 `html`（净化后同步），形状不变。
 */
import type {
  WidgetContext,
  WidgetDescriptor,
  WidgetInstance,
  WidgetKind,
  WidgetRegistry,
} from '@md-studio/editor-core'
import type {
  DiagramRenderer,
  MathRenderer,
  ResolvedTheme,
  Sanitizer,
  WidgetCache,
  WidgetEnv,
  WidgetSettings,
} from '../render'
import { createNodeWidget } from './instance'

/** 组合根注入的渲染依赖；widgets 不自己造（重依赖在 `/impl`）。 */
export interface WidgetDeps {
  readonly math: MathRenderer
  /**
   * Mermaid 渲染器。**必填**（M0-3 的接力约定）：组合根注入 `createMermaidRenderer()`，
   * 缺省空实现会让每个图块都降级源码，那不该是能编译通过的状态。
   */
  readonly diagram: DiagramRenderer
  readonly sanitize: Sanitizer
  readonly cache: WidgetCache
  readonly settings?: WidgetSettings
  /** 主题解析：`ctx.theme` 只是 light/dark，token 由 `themes/` 给。 */
  readonly theme?: (mode: 'light' | 'dark') => ResolvedTheme
  /** 覆盖 `ctx.resolveAsset`：导出侧或测试可以给不同实现（拿不到返回 null，不许抛）。 */
  readonly resolveAsset?: WidgetEnv['resolveAsset']
  /**
   * mermaid `themeVariables` 生成器（ADR-0005 修订）。M0-11 交付
   * `themes/src/to-mermaid.ts` 的 `tokensToMermaidTheme` 后由组合根注入；
   * 在那之前缺省 `{}`，图用 base 默认配色（暗色下偏亮是已知临时态）。
   */
  readonly mermaidTheme?: WidgetEnv['mermaidTheme']
}

/** 缺省 mapper：不给 `themeVariables`，即 mermaid base 默认配色。 */
const NO_MERMAID_THEME = (): Record<string, string> => ({})

export { WIDGET_ACTION_EVENT, createNodeWidget } from './instance'
export type { NodeWidgetOptions } from './instance'
export { THEME_FALLBACK, countLines, estimateHeight, readThemeMetrics } from './metrics'
export type { ThemeMetrics } from './metrics'

function defaultTheme(mode: 'light' | 'dark'): ResolvedTheme {
  return { id: mode, mode, tokens: {} }
}

/** 把注入依赖 + `WidgetContext` 拼成渲染环境（导出管线复用同一函数）。 */
export function buildWidgetEnv(ctx: WidgetContext, deps: WidgetDeps): WidgetEnv {
  return {
    theme: (deps.theme ?? defaultTheme)(ctx.theme),
    math: deps.math,
    diagram: deps.diagram,
    sanitize: deps.sanitize,
    cache: deps.cache,
    settings: deps.settings ?? {},
    mermaidTheme: deps.mermaidTheme ?? NO_MERMAID_THEME,
    baseUrl: ctx.docPath,
    resolveAsset: deps.resolveAsset ?? ((src) => ctx.resolveAsset(src)),
  }
}

function makeDescriptor(
  kind: WidgetKind,
  placement: WidgetDescriptor['placement'],
  deps: WidgetDeps,
): WidgetDescriptor {
  return {
    kind,
    placement,
    create(ctx: WidgetContext): WidgetInstance {
      return createNodeWidget(ctx, {
        kind,
        // 两级：`placement` 是这个 kind 的能力（`math-block` 永远块级），
        // `ctx.block` 是本次实例的实际布局（段落仅含图 → 块级，ADR-0001）。
        placement: placement === 'block' || ctx.block ? 'block' : 'inline',
        env: buildWidgetEnv(ctx, deps),
      })
    },
  }
}

/**
 * 建注册表。`image` 的 descriptor 报 `inline`（kind 能力），实到块级由 `ctx.block`
 * 决定（段落仅含图 → 块级，ADR-0001）；widget 不自己判断文档结构。
 */
export function createWidgetRegistry(deps: WidgetDeps): WidgetRegistry {
  const list: WidgetDescriptor[] = [
    makeDescriptor('image', 'inline', deps),
    makeDescriptor('math-inline', 'inline', deps),
    makeDescriptor('math-block', 'block', deps),
    // 预览态只读表格（编辑网格归 Core M0-2）；块级，渲染器与导出共用（M0-15）
    makeDescriptor('table', 'block', deps),
    // 图永远块级；出图异步（骨架 → 替换 → 测量），生命周期在 instance 里（M0-4）
    makeDescriptor('mermaid', 'block', deps),
    // 原始 HTML：按内容走 inline/block 由 Core 的 `ctx.block` 决定（DESIGN §1.8）
    makeDescriptor('html', 'inline', deps),
  ]
  return new Map(list.map((item): [string, WidgetDescriptor] => [item.kind, item]))
}
