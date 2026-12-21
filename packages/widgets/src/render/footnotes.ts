/**
 * 脚注的导出形态（M0-26）：引用上标 + 文末定义区。
 *
 * 编号、顺序、定义区间的**唯一来源是 markdown-core 的 `FootnoteIndex`**
 * （`buildFootnotes` / `buildFootnotesFromText`）：本文件只把索引翻译成 HTML，
 * 不重新解析 Markdown、不自己编号，也不另立一套 id 规则。
 *
 * 纯字符串、零 DOM；与 `renderToHtml` 同一套 class 契约（`.md-footnote-ref` 等），
 * 样式在 `themes/widgets.css`，本包只出 class（DESIGN §3.1）。
 */
import type { FootnoteIndex } from '@md-studio/markdown-core'
import type { FootnoteRefTarget } from './types'

/**
 * 引用源码偏移 → 锚点。导出装配方把它包成 `RenderView.footnoteRef` 交给行内渲染器。
 *
 * `refId` 规则（票面冻结）：首次出现 `fnref-N`，同一脚注的第 2、3 次是 `fnref-N-2`、`fnref-N-3`；
 * 引用无定义时 `defId` 为 `null`（上标只显示编号，不出死链）。
 */
export function footnoteRefTargets(index: FootnoteIndex): ReadonlyMap<number, FootnoteRefTarget> {
  const targets = new Map<number, FootnoteRefTarget>()
  const occurrences = new Map<number, number>()
  for (const ref of index.refs) {
    const count = (occurrences.get(ref.index) ?? 0) + 1
    occurrences.set(ref.index, count)
    targets.set(ref.from, {
      index: ref.index,
      refId: count === 1 ? `fnref-${ref.index}` : `fnref-${ref.index}-${count}`,
      defId: index.defs.has(ref.label) ? `fn-${ref.index}` : null,
    })
  }
  return targets
}

/** 引用上标：`<sup class="md-footnote-ref" id="fnref-1"><a href="#fn-1">1</a></sup>`。 */
export function renderFootnoteRef(target: FootnoteRefTarget): string {
  const number = String(target.index)
  const inner =
    target.defId === null
      ? number
      : `<a href="#${target.defId}">${number}</a>`
  return `<sup class="md-footnote-ref" id="${target.refId}">${inner}</sup>`
}

/**
 * 文末定义区：`<section class="md-footnotes"><hr><ol>…</ol></section>`。
 *
 * - 只列**被引用**的脚注，按首次引用顺序（`index.order`），编号就是 `fn-N` 的 N；
 * - `renderContent(label)` 给每条的正文 HTML（由调用方用现有块/行内渲染器出，含净化）；
 *   返回 `null`（引用无定义 / 拿不到内容）就不出条目，宁缺也不留空 `li`；
 * - 返回链接只出一个，指向**第一个**引用（规则固定并有测试）；多引用同一脚注时
 *   其余 `fnref-N-*` 仍是有效锚点，只是返回链接不逐条列；
 * - 空索引返回 `''`——无引用不出空区。
 */
export function renderFootnotes(
  index: FootnoteIndex,
  renderContent: (label: string) => string | null,
): string {
  if (index.order.length === 0) return ''

  const items: string[] = []
  index.order.forEach((label, position) => {
    if (!index.defs.has(label)) return
    const content = renderContent(label)
    if (content === null) return
    const first = index.refs.find((ref) => ref.label === label)
    const back =
      first === undefined
        ? ''
        : `<a class="md-footnote-back" href="#fnref-${first.index}">↩</a>`
    items.push(`<li id="fn-${position + 1}">${content}${back}</li>`)
  })

  if (items.length === 0) return ''
  return `<section class="md-footnotes"><hr><ol>${items.join('')}</ol></section>`
}
