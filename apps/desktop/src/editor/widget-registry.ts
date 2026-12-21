/**
 * 组合根：编辑期 widget 注册表（M0-3 验收第 9 条）。
 *
 * 装配点放在这里而不是 `MarkdownEditor` 里，理由：
 * - KaTeX / Mermaid / DOMPurify 适配器与内容缓存要**跨重渲染复用**，不能每次
 *   `Compartment` 重配就重建一遍（否则切主题、换文档会丢掉已渲染结果）；
 * - 懒建单例：模块被 Node 侧 import 时（单测、SSR）不会碰 `window`。
 *
 * 依赖全部由 `/registry` 的 `WidgetDeps` 注入，widgets 自己不造重依赖（DESIGN §1.2）：
 * - `math`：`/impl` 的 KaTeX 适配器（`throwOnError: true`，抛错由 `renderMath` 转源码降级）；
 * - `sanitize`：`/impl` 的 DOMPurify 适配器（`editorSanitize()` 惰性单例）；编辑期 `html`
 *   widget 与**导出的行内 HTML**（m1-286：`export-html.ts` 把这一份实例注入 `exportHtml`）
 *   共用同一实例——同参再建一份就是「编辑期真、导出期转义」的温床（1.7.1 老坑）；
 * - `diagram`：`/impl` 的 Mermaid 适配器（**必填**，M0-4 起）。`import('mermaid')`
 *   在它内部懒加载，主 bundle 不会因此变重；
 * - `theme` / `mermaidTheme`：M0-11 起注入（ADR-0005）。CSS 变量管不到 Mermaid——
 *   它把颜色写进 SVG 内联 `<style>`，因此必须走 JS 对象：`theme` 给出当前 token 集，
 *   `mermaidTheme` 把 `--md-mermaid-*` 映射成 mermaid `themeVariables`；
 * - `resolveAsset`：不注入，走 editor-core 的 `ctx.resolveAsset`（组合根从
 *   `PreviewOptions.resolveAsset` 透传，`null` 原样透传 = unresolved 占位，ADR-0006）。
 */
import type { WidgetRegistry } from '@md-studio/editor-core'
import type { Sanitizer } from '@md-studio/export'
import { dark, light, tokensToMermaidTheme } from '@md-studio/themes'
import {
  createKatexMathRenderer,
  createMermaidRenderer,
  createSanitizer,
} from '@md-studio/widgets/impl'
import { createWidgetRegistry } from '@md-studio/widgets/registry'

let registry: WidgetRegistry | null = null
let sanitizer: Sanitizer | null = null

/**
 * 用户 HTML 的唯一净化器实例：编辑期 `html` widget 与导出的行内 HTML 共用它。
 *
 * 惰性建——模块被 Node 侧 import 时（单测、SSR）不会碰 `window`；第一次真正用它的
 * 一定是浏览器侧（挂编辑器或点导出）。别在模块顶层建，也别在别处再造一份。
 */
export function editorSanitize(): Sanitizer {
  sanitizer ??= createSanitizer(window, { allowInlineStyle: true })
  return sanitizer
}

/** 单例：编辑期只有一张注册表（导出侧另建，见 ADR-0001「注册表是实例化的」）。 */
export function editorWidgetRegistry(): WidgetRegistry {
  registry ??= createWidgetRegistry({
    math: createKatexMathRenderer(),
    diagram: createMermaidRenderer(),
    sanitize: editorSanitize(),
    // 渲染结果按 contentKey 缓存；上限由 widgets 的 cache 语义决定，这里给普通 Map
    cache: new Map<string, string>(),
    settings: { remoteImages: true },
    // 亮/暗两套 token 只有这一处来源（ADR-0005）：Math 的取色与 Mermaid 的 SVG 内联配色都读它
    theme: (mode) => ({ id: mode, mode, tokens: mode === 'dark' ? dark : light }),
    mermaidTheme: (tokens) => tokensToMermaidTheme(tokens),
  })
  return registry
}
