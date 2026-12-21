/**
 * `/render`：node → HTML 的单一渲染器（DESIGN §1.9、ADR-0003）。
 *
 * 纯函数：零 DOM、零 CM6、零 Electron、零重依赖。编辑期 widget 与导出管线共用同一份，
 * 只有三处白名单差异走 `view.mode`（`data-md-*` 钩子、打印版式、代码高亮粒度）。
 */
import type { MdNode } from '@md-studio/markdown-core'
import { renderHtmlBlock } from './html'
import { renderImage } from './image'
import { renderMath } from './math'
import { isMermaidBlock, renderMermaid } from './mermaid'
import { renderTable } from './table'
import type { RenderView } from './types'

export { renderTable } from './table'
export { imageErrorFallbackHtml, renderImage } from './image'
export type { TableNode } from './table'
export { renderInlineNode, renderInlineNodes } from './inline'
export { isWholeHtmlComment } from './inline'
export type { InlineNode } from './inline'
export { footnoteRefTargets, renderFootnoteRef, renderFootnotes } from './footnotes'
export { escapeHtml } from './escape'
export { isMermaidBlock, mermaidCacheKey, mermaidElementId, renderMermaidError } from './mermaid'

export type {
  DiagramRenderer,
  FootnoteRefTarget,
  MathErrorInfo,
  MathRenderer,
  RenderView,
  ResolvedTheme,
  Sanitizer,
  WidgetCache,
  WidgetEnv,
  WidgetSettings,
} from './types'

/**
 * 渲染一个节点。
 *
 * 返回 `''` 表示「本渲染器不认这个节点」——调用方按 ADR-0001 降级显示源码。
 * 绝不抛错：渲染失败也走源码降级，不拖垮整篇文档。
 *
 * `MdNode` 是 markdown-core 的白名单联合（ADR-0001「适配与生命周期」第 1 条），
 * 所以这里穷尽 `switch`：白名单再加成员会在编译期撞上 `never` 兜底，
 * 不再用字符串分派 + `unknown` 强转（那只在 remark-math 未接入时才是必须的）。
 */
export function renderToHtml(node: MdNode, view: RenderView): string {
  switch (node.type) {
    case 'image':
      return renderImage(node, view)
    case 'inlineMath':
      return renderMath(node, view, 'inline')
    case 'math':
      return renderMath(node, view, 'block')
    case 'table':
      return renderTable(node, view)
    // 只有 `mermaid` 围栏进 widget；其余代码块归 editor-core 的语言包（DESIGN §1.8），
    // 这里返回 `''` 即降级源码，不是漏渲染。
    case 'code':
      return isMermaidBlock(node) ? renderMermaid(node, view) : ''
    case 'html':
      return renderHtmlBlock(node, view)
    default: {
      const unhandled: never = node
      void unhandled
      return ''
    }
  }
}

/**
 * 渲染等价性 key：内容不变就不重渲染（DESIGN §1.2 `eq`）。
 *
 * `position` 是源码坐标，编辑上文就会变而视觉没变；指纹忽略它，
 * 否则每次敲字都会让上方所有 widget 重建。`data` 保留，它可能是视觉输入。
 */
export function contentKey(node: MdNode): string {
  return JSON.stringify(node, (key, value) => (key === 'position' ? undefined : value))
}
