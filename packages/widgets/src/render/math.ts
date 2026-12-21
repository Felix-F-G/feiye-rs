/**
 * 公式渲染（DESIGN §1.8、D6）。
 *
 * 同步、纯字符串：KaTeX 由 `env.math` 注入，本模块不 import katex。
 * 语法错误 → 可读错误面板（源码原文正常前景色 + 一行摘要 + 出错位置标记），绝不抛：
 * 滚动的文档不能因为一个 `$` 崩掉。适配器可用 `classify` 把 ParseError 的
 * 摘要与位置带出来（M1-28 协同面）；判不出 kind 就用通用文案，不示内部异常。
 */
import { escapeHtml } from './escape'
import type { MathErrorInfo, RenderView } from './types'

interface MathNode {
  value: string
}

/** 层3（意外抛错/空结果）的通用文案：编辑期与导出共用本模块，文案天然同源（M1-28 硬要求②）。 */
const GENERIC_ERROR_MESSAGE = '渲染失败'

/**
 * 源码原文 + 出错位置标记。position 是源码内 0 基偏移（可等于长度＝末尾）；
 * 先按原始偏移切分、再三段各自 `escapeHtml`——转义会改变字符数，
 * 标记必须包在「已转义文本」上按原始索引切，不把两套索引混用。
 */
function renderSourceWithMark(tex: string, position: number | null): string {
  if (position === null || position < 0 || position > tex.length) {
    return escapeHtml(tex)
  }
  const mark =
    position === tex.length
      ? '<span class="md-math-error__token md-math-error__token--end" aria-hidden="true"></span>'
      : `<span class="md-math-error__token">${escapeHtml(tex[position])}</span>`
  return `${escapeHtml(tex.slice(0, position))}${mark}${escapeHtml(tex.slice(position + 1))}`
}

/**
 * 错误面板（M1-28 协同面）：一行摘要在前、源码原文在后，与 `.md-diagram--error`
 * 的「原因 + 源码」结构对齐（DESIGN §1.7）。`info` 为 null 时摘要用通用文案、不画位置标记。
 * 行内分支全用 span（`div`/`pre`/`p` 会打断段落流）。
 */
function renderMathError(
  tex: string,
  placement: 'inline' | 'block',
  info: MathErrorInfo | null,
): string {
  const open = placement === 'inline' ? 'span' : 'div'
  const summaryTag = placement === 'inline' ? 'span' : 'p'
  const sourceTag = placement === 'inline' ? 'span' : 'pre'
  const summary = info === null ? GENERIC_ERROR_MESSAGE : info.message
  return [
    `<${open} class="md-math md-math--${placement} md-math--error" data-md-state="error" role="alert">`,
    `<${summaryTag} class="md-math-error__summary">${escapeHtml(summary)}</${summaryTag}>`,
    `<${sourceTag} class="md-math-error__source">${renderSourceWithMark(tex, info?.position ?? null)}</${sourceTag}>`,
    `</${open}>`,
  ].join('')
}

export function renderMath(
  node: MathNode,
  view: RenderView,
  placement: 'inline' | 'block',
): string {
  const tex = node.value
  let html: string
  try {
    html = view.env.math.renderToString(tex, { displayMode: placement === 'block' })
  } catch (error) {
    return renderMathError(tex, placement, view.env.math.classify?.(error) ?? null)
  }
  if (html.length === 0) return renderMathError(tex, placement, null)

  if (placement === 'inline') return `<span class="md-math md-math--inline">${html}</span>`
  return `<div class="md-math md-math--block">${html}</div>`
}
