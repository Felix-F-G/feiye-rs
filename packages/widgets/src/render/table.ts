/**
 * 表格渲染（DESIGN §1.9、M0-15）。
 *
 * 纯字符串：`table`（mdast 形状，`align` + `tableRow[] → tableCell[] → 行内节点`）
 * → 只读预览态 HTML。编辑期 widget 与 M0-9 导出共用这一份，保证同构（ADR-0003）。
 *
 * 只输出 class 与 `data-md-*`，不写 `style`（样式在 `themes/widgets.css`）；
 * 单元格内容全部转义后再拼，文本里的 HTML 不会被当标记执行（`html` 节点归 M0-4）。
 * 结构非法（没有行 / 表头没有单元格）返回 `''`：调用方按 ADR-0001 降级为源码。
 */
import { renderInlineNodes, type InlineNode } from './inline'
import type { RenderView } from './types'

/** 结构化最小接口（mdast 同形、子节点不拍平）。导出供消费方复用同一套形状——
 *  registry 估高计 cell 内 `<br>` 走同型入参（M1-161），别另立同形接口（QA review ③）。 */
export interface TableCellNode {
  children?: readonly InlineNode[]
}

export interface TableRowNode {
  children?: readonly TableCellNode[]
}

interface TableNode {
  align?: readonly (string | null)[] | null
  children?: readonly TableRowNode[]
}

type Alignment = 'left' | 'center' | 'right'

function normalizeAlign(value: string | null | undefined): Alignment | null {
  return value === 'left' || value === 'center' || value === 'right' ? value : null
}

function cellClass(alignment: Alignment | null, head: boolean): string {
  const classes = ['md-table__cell']
  if (head) classes.push('md-table__cell--head')
  if (alignment !== null) classes.push(`md-table__cell--${alignment}`)
  return classes.join(' ')
}

/** 一行的 HTML；缺列补空 `<td>`、多列截断，保证每行列数与表头一致。 */
function renderRow(
  row: TableRowNode | undefined,
  columns: number,
  aligns: readonly (Alignment | null)[],
  view: RenderView,
  head: boolean,
): string {
  const cells = row?.children ?? []
  const tag = head ? 'th' : 'td'
  const scope = head ? ' scope="col"' : ''
  let html = ''
  for (let index = 0; index < columns; index += 1) {
    const alignment = aligns[index] ?? null
    const content = renderInlineNodes(cells[index]?.children ?? [], view)
    html += `<${tag} class="${cellClass(alignment, head)}"${scope}>${content}</${tag}>`
  }
  return `<tr class="md-table__row">${html}</tr>`
}

export function renderTable(table: TableNode, view: RenderView): string {
  const rows = table.children ?? []
  const header = rows[0]
  const columns = header?.children?.length ?? 0
  // 结构非法（Core 的投影在 M0-2 落地前会给出空 children）→ 源码降级
  if (rows.length === 0 || columns === 0) return ''

  const align = table.align ?? []
  const aligns = Array.from({ length: columns }, (_, index) => normalizeAlign(align[index]))

  const head = renderRow(header, columns, aligns, view, true)
  const body = rows
    .slice(1)
    .map((row) => renderRow(row, columns, aligns, view, false))
    .join('')

  return [
    // 横向滚动容器：宽表只在 widget 内滚，不撑破编辑器（样式在 themes/widgets.css）
    '<div class="md-table md-table--scroll">',
    '<table class="md-table__grid">',
    `<thead>${head}</thead>`,
    body.length > 0 ? `<tbody>${body}</tbody>` : '',
    '</table>',
    '</div>',
  ].join('')
}

/** 供 M0-9 直接复用：把同一份渲染器暴露成 `table → HTML` 的纯函数。 */
export type { TableNode }
