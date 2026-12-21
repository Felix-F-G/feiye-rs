/**
 * M1-2 表格手术模块：cell 切分器 + 分隔行判定 + 表格源码结构 + 定位 + 手术。
 *
 * 口径（票面 `docs/tickets/m1-2-context-menu-table.md` 钉死，红测逐条对应）：
 * - 切分先于 inline 解析（GFM 字面）：code span 内的竖线照切，不特判；
 * - 反斜杠按奇偶扫描定转义：`\|` 不切、`\\|` 切；`\ `（空格）不是转义对，
 *   反斜杠字面保留在 text 里（本模块不反转义）；
 * - 边缘管道可省（GFM 允许）；`||` 是 1 个空 cell 不是 2；
 * - span 取修剪后的原文区间，外缘空白不在 span 内；
 * - 手术输出一律重排为规范形：`| ` + text + ` ` 逐 cell 串接、行尾 `|` 收口
 *   （对齐标记随 cell.text 原样保留，新列分隔行插 `---`）。
 */

export interface TableCell {
  /** 修剪后的原文切片（不反转义） */
  text: string
  /** 行内相对起点（不含前导空白） */
  from: number
  /** 行内相对终点（不含尾随空白） */
  to: number
}

/** 竖线是否被转义：前面有奇数个连续反斜杠 */
function isEscapedPipe(line: string, i: number): boolean {
  let n = 0
  while (i - 1 - n >= 0 && line[i - 1 - n] === '\\') n++
  return n % 2 === 1
}

/** 空白裁剪：返回 [from, to)；全空白段 from === to === 段起点 */
function trimSpan(line: string, from: number, to: number): { from: number; to: number } {
  let a = from
  let b = to
  while (a < b && /\s/.test(line[a]!)) a++
  while (b > a && /\s/.test(line[b - 1]!)) b--
  return { from: a, to: b }
}

/** cell 切分器：按非转义竖线切，边缘管道剥离，空 cell 保留 */
export function splitTableRow(line: string): TableCell[] {
  if (line.trim() === '') return []
  const pipes: number[] = []
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '|' && !isEscapedPipe(line, i)) pipes.push(i)
  }
  if (pipes.length === 0) return []
  const segments: Array<{ from: number; to: number }> = []
  if (pipes[0]! > 0) segments.push({ from: 0, to: pipes[0]! })
  for (let k = 0; k + 1 < pipes.length; k++) {
    segments.push({ from: pipes[k]! + 1, to: pipes[k + 1]! })
  }
  if (pipes[pipes.length - 1]! < line.length - 1) {
    segments.push({ from: pipes[pipes.length - 1]! + 1, to: line.length })
  }
  return segments.map((s) => {
    const t = trimSpan(line, s.from, s.to)
    return { text: line.slice(t.from, t.to), from: t.from, to: t.to }
  })
}

/** 分隔行判定：每个 cell 只许 `:?-+:?`（对齐标记 + 至少一个连字符） */
export function isTableDelimiterRow(line: string): boolean {
  const cells = splitTableRow(line)
  if (cells.length === 0) return false
  return cells.every((c) => /^:?-+:?$/.test(c.text))
}

export interface TableRow {
  /** 行起点（text 绝对 offset） */
  from: number
  /** 行内容终点（不含行终止符） */
  contentEnd: number
  /** 行终点（含行终止符；末行无终止符时 === text.length） */
  end: number
  /** cell 切分（from/to 为 text 绝对 offset） */
  cells: TableCell[]
}

export interface ParsedTable {
  /** 分隔行行号（恒 1：表头后一行，GFM 形状） */
  delimiterIndex: number
  /** 列数 = 表头 cell 数 */
  columns: number
  rows: TableRow[]
}

interface Line {
  from: number
  contentEnd: number
  end: number
  content: string
}

/** 按行切源码：识别 \n 与 \r\n，行内容不含终止符 */
function splitLines(text: string): Line[] {
  const lines: Line[] = []
  let start = 0
  while (start < text.length) {
    let nl = text.indexOf('\n', start)
    let end: number
    if (nl === -1) {
      nl = text.length
      end = text.length
    } else {
      end = nl + 1
    }
    let contentEnd = nl
    if (contentEnd > start && text[contentEnd - 1] === '\r') contentEnd--
    lines.push({ from: start, contentEnd, end, content: text.slice(start, contentEnd) })
    start = end
  }
  return lines
}

const absCells = (line: Line, cells: TableCell[]): TableCell[] =>
  cells.map((c) => ({ ...c, from: c.from + line.from, to: c.to + line.from }))

/**
 * 表格源码结构：表头 + 分隔行 + 表体（空行结束表体，GFM）。
 * 分隔行列数必须等于表头列数（cmark-gfm），否则不是表格 → null。
 */
export function parseTableSource(text: string): ParsedTable | null {
  const lines = splitLines(text)
  if (lines.length < 2) return null
  if (!isTableDelimiterRow(lines[1]!.content)) return null
  const header = splitTableRow(lines[0]!.content)
  if (header.length === 0) return null
  const delimCells = splitTableRow(lines[1]!.content)
  if (delimCells.length !== header.length) return null
  const rows: TableRow[] = [
    { from: lines[0]!.from, contentEnd: lines[0]!.contentEnd, end: lines[0]!.end, cells: absCells(lines[0]!, header) },
    {
      from: lines[1]!.from,
      contentEnd: lines[1]!.contentEnd,
      end: lines[1]!.end,
      cells: absCells(lines[1]!, delimCells),
    },
  ]
  for (let i = 2; i < lines.length; i++) {
    if (lines[i]!.content.trim() === '') break
    rows.push({
      from: lines[i]!.from,
      contentEnd: lines[i]!.contentEnd,
      end: lines[i]!.end,
      cells: absCells(lines[i]!, splitTableRow(lines[i]!.content)),
    })
  }
  return { delimiterIndex: 1, columns: header.length, rows }
}

export interface TableHit {
  row: number
  col: number
}

/** 正文 offset → 行列。行首/管道归左 cell，行内空白归其左侧 cell，行尾（终止符前）归末列。 */
export function locateTableCell(text: string, offset: number): TableHit | null {
  if (!Number.isInteger(offset) || offset < 0 || offset >= text.length) return null
  const t = parseTableSource(text)
  if (!t) return null
  let row = 0
  for (let i = 0; i < t.rows.length; i++) if (t.rows[i]!.from <= offset) row = i
  const cells = t.rows[row]!.cells
  let col = 0
  for (let c = 0; c < cells.length; c++) if (cells[c]!.from <= offset) col = c
  return { row, col }
}

export type TableAlign = 'left' | 'center' | 'right'

export type TableSurgery =
  | { kind: 'insertRow'; where: 'above' | 'below' }
  | { kind: 'insertColumn'; where: 'left' | 'right' }
  | { kind: 'deleteRow' }
  | { kind: 'deleteColumn' }
  | { kind: 'align'; align: TableAlign }
  | { kind: 'deleteTable' }

export interface TableHitInput {
  text: string
  row: number
  col: number
}

export interface TableSurgeryResult {
  text: string
  /** 手术后光标落点（票面四条落点规则）；对齐改写不动光标 → 省略 */
  focus?: number
  /**
   * 最小编辑区间（坐标相对原 text）：对齐改写只动分隔行的一个 cell，insert 是
   * 该 cell 的新文本。编辑器据此做最小 dispatch——表格其余位置的选区经 CM 事务
   * 映射原地跟随文本（对齐落点规则「光标不动」的机理：不落到 focus 点、不被
   * 全块替换拽走）。插入/删除整块重排，无此字段。
   */
  replace?: { from: number; to: number; insert: string }
}

const sepOf = (text: string): '\r\n' | '\n' => (text.includes('\r\n') ? '\r\n' : '\n')

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), hi)

/** 规范行渲染：`| ` + text + ` ` 串接 + 行尾 `|` */
const renderRow = (texts: string[]): string => texts.map((t) => `| ${t} `).join('') + '|'

/** 规范行里第 index 个 cell 的内容起点（相对行起点）：`| ` 占 2 列，每个前置 cell 占 len+3 列 */
const cellContentStart = (texts: string[], index: number): number => {
  let at = 2
  for (let i = 0; i < index; i++) at += texts[i]!.length + 3
  return at
}

/**
 * 删行/删表在文末时，把行前的一个行终止符（\n 或 \r\n）一起移除（块内语义：只作用于
 * 喂进来的 text）。编辑器接线的 doc 级吞空行口径（优先表后空行、文末吞表前空行、
 * 正文紧贴不吞）按 Lead 2026-11-14 裁定落在 editor-core runTableSurgery / deleteTableDocRange。
 */
function swallowLeadingTerminator(text: string, from: number): number {
  if (from > 0 && text[from - 1] === '\n') return from - (text[from - 2] === '\r' ? 2 : 1)
  return from
}

function insertRow(
  hit: TableHitInput,
  op: { kind: 'insertRow'; where: 'above' | 'below' },
  t: ParsedTable,
  text: string,
): TableSurgeryResult | null {
  const col = clamp(hit.col, 0, t.columns - 1)
  const sep = sepOf(text)
  const emptyTexts = new Array<string>(t.columns).fill('')
  const emptyRow = renderRow(emptyTexts)
  let at: number
  let focus: number
  if (hit.row >= 2) {
    if (op.where === 'above') {
      at = t.rows[hit.row]!.from
      focus = at + cellContentStart(emptyTexts, col)
      return { text: text.slice(0, at) + emptyRow + sep + text.slice(at), focus }
    }
    const r = t.rows[hit.row]!
    if (r.end < text.length) {
      // 中间行下插：新行插在本行终止符之后、下一行之前
      at = r.end
      focus = at + cellContentStart(emptyTexts, col)
      return { text: text.slice(0, at) + emptyRow + sep + text.slice(at), focus }
    }
    // 末行下插：表尾追加
    focus = text.length + sep.length + cellContentStart(emptyTexts, col)
    return { text: text + sep + emptyRow, focus }
  }
  // 表头/分隔行：一律夹到体部顶（GFM 表头必须首行且紧邻分隔行）；无体行则表尾追加
  if (t.rows.length > 2) {
    at = t.rows[2]!.from
    focus = at + cellContentStart(emptyTexts, col)
    return { text: text.slice(0, at) + emptyRow + sep + text.slice(at), focus }
  }
  focus = text.length + sep.length + cellContentStart(emptyTexts, col)
  return { text: text + sep + emptyRow, focus }
}

function insertColumn(
  hit: TableHitInput,
  op: { kind: 'insertColumn'; where: 'left' | 'right' },
  t: ParsedTable,
  text: string,
): TableSurgeryResult {
  const at = clamp(hit.col + (op.where === 'right' ? 1 : 0), 0, t.columns)
  const sep = sepOf(text)
  const out: string[] = []
  let hitTexts: string[] = []
  t.rows.forEach((r, ri) => {
    const texts = r.cells.map((c) => c.text)
    const cellText = ri === t.delimiterIndex ? '---' : ''
    if (at >= texts.length) texts.push(cellText)
    else texts.splice(at, 0, cellText)
    if (ri === hit.row) hitTexts = texts
    out.push(renderRow(texts))
  })
  let rowStart = 0
  for (let i = 0; i < hit.row; i++) rowStart += out[i]!.length + sep.length
  const focus = rowStart + cellContentStart(hitTexts, Math.min(at, hitTexts.length - 1))
  return { text: out.join(sep), focus }
}

function deleteRow(hit: TableHitInput, t: ParsedTable, text: string): TableSurgeryResult | null {
  if (hit.row < 2) return null // 表头/分隔行拒绝（菜单置灰兜底）
  const r = t.rows[hit.row]!
  const cutFrom = r.end >= text.length ? swallowLeadingTerminator(text, r.from) : r.from
  const newText = text.slice(0, cutFrom) + text.slice(r.end)
  return { text: newText, focus: clamp(r.from, 0, newText.length) }
}

function deleteColumn(hit: TableHitInput, t: ParsedTable, text: string): TableSurgeryResult | null {
  if (t.columns <= 1) return null
  const at = clamp(hit.col, 0, t.columns - 1)
  const sep = sepOf(text)
  const out: string[] = []
  t.rows.forEach((r) => {
    const texts = r.cells.map((c) => c.text)
    if (at >= texts.length) {
      out.push(text.slice(r.from, r.contentEnd)) // ragged 没有该列：原样保留
      return
    }
    texts.splice(at, 1)
    out.push(renderRow(texts))
  })
  const texts = t.rows[hit.row]!.cells.map((c) => c.text)
  if (at < texts.length) texts.splice(at, 1)
  let rowStart = 0
  for (let i = 0; i < hit.row; i++) rowStart += out[i]!.length + sep.length
  const focus = rowStart + cellContentStart(texts, clamp(at, 0, texts.length - 1))
  return { text: out.join(sep), focus }
}

const MARKER_RE = /^(:?)(-+)(:?)$/

function align(
  hit: TableHitInput,
  op: { kind: 'align'; align: TableAlign },
  t: ParsedTable,
  text: string,
): TableSurgeryResult | null {
  const delim = t.rows[t.delimiterIndex]!
  if (hit.col < 0 || hit.col >= delim.cells.length) return null
  const cell = delim.cells[hit.col]!
  const m = MARKER_RE.exec(cell.text)
  if (!m) return null
  const dashes = m[2]!
  const target = op.align === 'left' ? `:${dashes}` : op.align === 'center' ? `:${dashes}:` : `${dashes}:`
  if (cell.text === target) return { text } // 幂等：已是目标对齐，原文返回、光标不动
  // 最小替换：只动这一个 cell，宿主按 replace 区间 dispatch，表格其余选区原地跟随。
  return {
    text: text.slice(0, cell.from) + target + text.slice(cell.to),
    replace: { from: cell.from, to: cell.to, insert: target },
  }
}

function deleteTable(t: ParsedTable, text: string): TableSurgeryResult {
  const lastEnd = t.rows[t.rows.length - 1]!.end
  const cutFrom = lastEnd >= text.length ? swallowLeadingTerminator(text, t.rows[0]!.from) : t.rows[0]!.from
  const newText = text.slice(0, cutFrom) + text.slice(lastEnd)
  return { text: newText, focus: clamp(t.rows[0]!.from, 0, newText.length) }
}

/** 表格手术总入口：hit 来自 locateTableCell（对当前 text 定位），失败/拒绝返回 null。 */
export function performTableSurgery(hit: TableHitInput, op: TableSurgery): TableSurgeryResult | null {
  const t = parseTableSource(hit.text)
  if (!t) return null
  if (!Number.isInteger(hit.row) || hit.row < 0 || hit.row >= t.rows.length) return null
  switch (op.kind) {
    case 'insertRow':
      return insertRow(hit, op, t, hit.text)
    case 'insertColumn':
      return insertColumn(hit, op, t, hit.text)
    case 'deleteRow':
      return deleteRow(hit, t, hit.text)
    case 'deleteColumn':
      return deleteColumn(hit, t, hit.text)
    case 'align':
      return align(hit, op, t, hit.text)
    case 'deleteTable':
      return deleteTable(t, hit.text)
  }
}
