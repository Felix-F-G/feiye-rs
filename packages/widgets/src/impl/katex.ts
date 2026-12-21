/**
 * KaTeX → `MathRenderer` 适配器（DESIGN D6、§6 S2）。
 *
 * 只在这一层 import `katex`：`/render` 保持零重依赖，测试注入假实现。
 * 语法错误**抛错**（`throwOnError: true`），由 `renderMath` 统一转「源码 + 错误态」；
 * 不用 KaTeX 自带的 `katex-error` DOM——那套颜色/结构归 KaTeX，无法跟主题 token 走。
 */
import katex from 'katex'
import type { MathErrorInfo, MathRenderer } from '../render/types'

export interface KatexRendererOptions {
  /** `trust:false` 时 `\href` 等被当作不可信、不做链接；默认 false，不给关。 */
  readonly trust?: boolean
  /** 未知命令/字符的严格度；`'ignore'` 与 Typora 行为一致。 */
  readonly strict?: 'ignore' | 'warn' | 'error'
}

/** 供主题与模板引用：KaTeX 输出里 `katex-display` 的外层由 `renderMath` 加。 */
export function createKatexMathRenderer(options: KatexRendererOptions = {}): MathRenderer {
  const { trust = false, strict = 'ignore' } = options

  return {
    renderToString(tex, { displayMode }) {
      return katex.renderToString(tex, {
        displayMode,
        throwOnError: true,
        trust,
        strict,
        // 带 MathML：屏幕阅读器与 PDF 的文本层都需要它（DESIGN §4 取舍）
        output: 'htmlAndMathml',
      })
    },
    // M1-28 协同面：把 ParseError 的干净摘要（rawMessage 不带源码下划线标注）与
    // 0 基 position 交给 renderMath 画面板；非 ParseError 一律 null，意外异常文本不出适配器。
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
