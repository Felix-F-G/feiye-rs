/**
 * 表格与围栏代码块的编辑交互（M0-2）。
 *
 * 两层：纯函数（单元格切分 / 目标位置 / 块判定，全部可单测、不碰 DOM）在上，
 * CM6 绑定只做调度。`Tab` 永远不交给浏览器——在表格里跳到下一格，在代码块里插两个空格，
 * 两者都不命中时返回 `false`，把行首缩进交还给外壳的通用键位。
 *
 * 表格的**渲染**不在这里（M0-15 的 `table` widget）；本文件只负责活动块内的源码编辑。
 */
import { keymap } from '@codemirror/view'
import type { Command, EditorView } from '@codemirror/view'
import type { BlockInfo } from '@md-studio/markdown-core'
import { parseDocument } from './scan'

/** 代码块内 Tab 插入的缩进单位（票面：两个空格，不用 `\t`）。 */
export const CODE_INDENT = '  '

export interface TextRange {
  readonly from: number
  readonly to: number
}

/** 表格的一行：已去掉外侧 `|` 与单元格两端空白。 */
export type TableRow = readonly TextRange[]

function trimRange(doc: string, from: number, to: number): TextRange {
  let start = from
  let end = to
  while (start < end && /\s/.test(doc[start] ?? '')) start += 1
  while (end > start && /\s/.test(doc[end - 1] ?? '')) end -= 1
  return { from: start, to: end }
}

/** 行内未转义的 `|` 位置。`\|` 是单元格内容，不是分隔符。 */
function pipePositions(line: string, offset: number): number[] {
  const positions: number[] = []
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]
    if (char === '\\') {
      index += 1
      continue
    }
    if (char === '|') positions.push(offset + index)
  }
  return positions
}

/**
 * 行首引用标记（可多层 `> > `）的字符数。
 *
 * lezer 的块区间是文档上的连续区间：引用里第 2 行起的 `>` 落在这个区间**内部**，
 * 不剥掉就会混进第一格的内容（`> | a | b |` 的第一格变成 `> | a`）。
 */
function quotePrefixLength(line: string): number {
  let index = 0
  for (;;) {
    const rest = line.slice(index)
    const marker = /^[ \t]*>[ \t]?/.exec(rest)
    if (!marker) return index
    index += marker[0].length
  }
}

/** 对齐行 `| :--- | ---: |`：参与渲染、不参与 Tab 跳格。 */
function isDelimiterRow(line: string): boolean {
  return line.includes('-') && /^\s*\|?[\s:|-]*\|?\s*$/.test(line)
}

/** 一行切成单元格范围；没有分隔符时整行算一格（单元格里允许出现裸文本）。 */
export function splitTableCells(doc: string, lineFrom: number, lineTo: number): TextRange[] {
  // 先剥掉表格外侧的竖线（可能带缩进），它们不是单元格边界。
  let start = lineFrom
  let end = lineTo
  const lead = /^\s*\|/.exec(doc.slice(start, end))
  if (lead) start += lead[0].length
  const tail = /\|\s*$/.exec(doc.slice(start, end))
  if (tail) end = start + tail.index

  const pipes = pipePositions(doc.slice(start, end), start)
  if (pipes.length === 0) {
    const only = trimRange(doc, start, end)
    return only.to > only.from ? [only] : []
  }
  const cells: TextRange[] = []
  let cursor = start
  for (const pipe of pipes) {
    cells.push(trimRange(doc, cursor, pipe))
    cursor = pipe + 1
  }
  cells.push(trimRange(doc, cursor, end))
  return cells
}

/** 表格块的全部可跳格行（顺序 = 文档顺序，剔除对齐行）。 */
export function tableCellRows(doc: string, block: BlockInfo): TableRow[] {
  const rows: TableRow[] = []
  let lineFrom = block.from
  while (lineFrom <= block.to) {
    const newline = doc.indexOf('\n', lineFrom)
    const lineTo = newline === -1 || newline > block.to ? block.to : newline
    const raw = doc.slice(lineFrom, lineTo)
    const skip = quotePrefixLength(raw)
    const text = raw.slice(skip).replace(/\r$/, '')
    if (text.trim() !== '' && !isDelimiterRow(text)) {
      const cells = splitTableCells(doc, lineFrom + skip, lineFrom + skip + text.length)
      if (cells.length > 0) rows.push(cells)
    }
    if (lineTo >= block.to) break
    lineFrom = lineTo + 1
  }
  return rows
}

/** 包含该位置的表格块（取最内层；表格不嵌套，实际就是唯一命中）。 */
export function tableBlockAt(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let found: BlockInfo | null = null
  for (const block of blocks) {
    if (block.kind !== 'table') continue
    if (block.from <= pos && pos <= block.to) {
      if (!found || block.from >= found.from) found = block
    }
  }
  return found
}

/** 包含该位置的代码块（围栏或缩进式）。 */
export function codeBlockAt(blocks: readonly BlockInfo[], pos: number): BlockInfo | null {
  let found: BlockInfo | null = null
  for (const block of blocks) {
    if (block.kind !== 'code') continue
    if (block.from <= pos && pos <= block.to) {
      if (!found || block.from >= found.from) found = block
    }
  }
  return found
}

/**
 * Tab / Shift+Tab 的目标位置：光标所在格的相邻格（行优先），到边界返回 `null`。
 *
 * 光标不在任何格里（例如停在行首 `|` 之前）时，前进取第一格、后退取最后一格，
 * 这样从表格上下方按 Tab 进来也能立刻落到格内。
 */
export function adjacentCellTarget(
  rows: readonly TableRow[],
  pos: number,
  direction: 1 | -1,
): number | null {
  if (rows.length === 0) return null
  let rowIndex = -1
  let cellIndex = -1
  for (let row = 0; row < rows.length; row += 1) {
    const cells = rows[row]
    for (let cell = 0; cell < cells.length; cell += 1) {
      const range = cells[cell]
      if (range.from <= pos && pos <= range.to) {
        rowIndex = row
        cellIndex = cell
        break
      }
    }
    if (rowIndex >= 0) break
  }
  if (rowIndex < 0)
    return direction === 1 ? rows[0][0].from : (rows[rows.length - 1].at(-1)?.from ?? null)
  if (direction === 1) {
    const cells = rows[rowIndex]
    if (cellIndex + 1 < cells.length) return cells[cellIndex + 1].from
    const next = rows[rowIndex + 1]
    return next ? next[0].from : null
  }
  if (cellIndex > 0) return rows[rowIndex][cellIndex - 1].from
  const previous = rows[rowIndex - 1]
  return previous ? (previous.at(-1)?.from ?? null) : null
}

/** Tab / Shift+Tab 在活动表格内换格；到边界吞掉按键（不把焦点甩给外壳）。 */
export function tableNavigation(direction: 1 | -1): Command {
  return (view: EditorView) => {
    if (view.state.readOnly) return false
    const { from } = view.state.selection.main
    const doc = view.state.doc.toString()
    const block = tableBlockAt(parseDocument(doc).blocks, from)
    if (!block) return false
    const target = adjacentCellTarget(tableCellRows(doc, block), from, direction)
    if (target == null) return true
    view.dispatch({
      selection: { anchor: target },
      scrollIntoView: true,
      userEvent: 'select.table-cell',
    })
    return true
  }
}

/** 选区涉及的每一行的行首（多行选区按行处理，单行只在光标处插）。 */
function selectedLines(view: EditorView): { from: number; to: number; lines: number[] } | null {
  const range = view.state.selection.main
  const from = Math.min(range.anchor, range.head)
  const to = Math.max(range.anchor, range.head)
  const doc = view.state.doc
  const blocks = parseDocument(doc.toString()).blocks
  if (!codeBlockAt(blocks, from)) return null
  const lines: number[] = []
  const first = doc.lineAt(from).number
  const last = doc.lineAt(to).number
  for (let number = first; number <= last; number += 1) lines.push(doc.line(number).from)
  return { from, to, lines }
}

/** 代码块内 Tab：单行在光标处插两个空格；跨行选区给每行加缩进。 */
export const indentInCodeBlock: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const target = selectedLines(view)
  if (!target) return false
  const multiLine = target.lines.length > 1
  const changes = multiLine
    ? target.lines.map((lineFrom) => ({ from: lineFrom, insert: CODE_INDENT }))
    : [{ from: target.from, to: target.to, insert: CODE_INDENT }]
  view.dispatch({ changes, scrollIntoView: true, userEvent: 'input.indent' })
  return true
}

/** 代码块内 Shift+Tab：每行去掉至多两个前导空格；没有可去的缩进也算命中（不甩焦点）。 */
export const dedentInCodeBlock: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const target = selectedLines(view)
  if (!target) return false
  const doc = view.state.doc.toString()
  const changes: { from: number; to: number }[] = []
  for (const lineFrom of target.lines) {
    if (doc.startsWith(CODE_INDENT, lineFrom)) changes.push({ from: lineFrom, to: lineFrom + 2 })
  }
  if (changes.length > 0)
    view.dispatch({ changes, scrollIntoView: true, userEvent: 'delete.dedent' })
  return true
}

/**
 * 编辑键位（M0-2）：`Tab` / `Shift+Tab` 先试表格换格，再试代码块缩进。
 *
 * 顺序有意义：表格里不会有代码块，先判表格能省一次块扫描；两条都不命中就返回 `false`，
 * 把 `Tab` 留给外壳（行首缩进 / 焦点切换由外壳决定，本包不全局吃键）。
 */
export function editingKeymap(): import('@codemirror/state').Extension {
  return keymap.of([
    { key: 'Tab', run: tableNavigation(1), shift: tableNavigation(-1) },
    { key: 'Tab', run: indentInCodeBlock, shift: dedentInCodeBlock },
  ])
}
