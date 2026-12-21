/**
 * 默认 KaTeX 适配器（导出侧）。
 *
 * 为什么这里有一份 15 行、与 `packages/widgets/src/impl/katex.ts` 等价的实现：
 * DESIGN §4.2 规定 export 只允许 import `@md-studio/widgets/render` 与 `/registry`，不许 import
 * `/impl`（`/impl` 的入口会把 mermaid + dompurify 拖进导出包与 Node 单测环境）。两条约束叠加，
 * 只能让 export 自己持有一份薄适配器；行为契约（`throwOnError` / `trust:false` /
 * `strict:'ignore'` / `output:'htmlAndMathml'`）两边必须一致，改一处就同步另一处。
 *
 * 语法错误**抛错**：由 `renderMath` 统一转错误面板，不用 KaTeX 自带 `katex-error` 样式。
 * `classify`（M1-28 协同面）与 `packages/widgets/src/impl/katex.ts` 的实现逐行为孪生——
 * 错误面板的摘要/位置契约两边必须一致，改一处就同步另一处。
 */
import katex from 'katex'
import type { MathErrorInfo, MathRenderer } from '@md-studio/widgets/render'

export interface KatexRendererOptions {
  readonly trust?: boolean
  readonly strict?: 'ignore' | 'warn' | 'error'
}

export function createKatexMathRenderer(options: KatexRendererOptions = {}): MathRenderer {
  const { trust = false, strict = 'ignore' } = options

  return {
    renderToString(tex, { displayMode }) {
      return katex.renderToString(tex, {
        displayMode,
        throwOnError: true,
        trust,
        strict,
        output: 'htmlAndMathml',
      })
    },
    // 与 widgets/impl/katex.ts 逐行为孪生（见文件头）；非 ParseError 一律 null。
    classify(error): MathErrorInfo | null {
      if (!(error instanceof katex.ParseError)) return null
      const newline = error.message.indexOf('\n')
      const firstLine = newline === -1 ? error.message : error.message.slice(0, newline)
      return {
        kind: 'syntax',
        message: error.rawMessage.length > 0 ? error.rawMessage : firstLine,
        position: typeof error.position === 'number' && Number.isFinite(error.position) ? error.position : null,
      }
    },
  }
}
