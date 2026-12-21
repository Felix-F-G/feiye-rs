/**
 * `/impl`：KaTeX、DOMPurify 适配器（重依赖只在这条入口）。
 *
 * 组合根（编辑期）从这里建 `WidgetEnv` 的 `math` 与 `sanitize`，
 * 再交给 `createWidgetRegistry(deps)`。`/render` 永远不 import 本入口。
 * Mermaid 适配器与 svg 净化已随 M0-4 加到这条入口。
 */
export { createKatexMathRenderer, type KatexRendererOptions } from './katex'
export { createMermaidRenderer, type MermaidRendererOptions } from './mermaid'
export { createSanitizer, createSvgSanitizer, type SanitizerOptions } from './sanitizer'
