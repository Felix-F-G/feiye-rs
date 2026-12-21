/**
 * M1-3 查找/替换——模型侧搜索（纯函数，无 CM6 依赖）。
 *
 * 口径（票面写死）：**搜索查渲染文本（所见即所搜），替换写回源码**。
 * 本模块产出每块的「渲染文本 + 渲染 offset → 源码区间」映射与命中列表；
 * 编辑器侧（editor-core find.ts）决定每块用模型文本（渲染态）还是源码直搜（活动态）。
 *
 * 抽取口径（票尾实现设计，2026-11-14）：
 * - 段落/标题/引用/列表 → inline 走子：text/emphasis/strong/delete 取内层值、
 *   link 只搜链接文本、inlineCode 取值；mdast position 给源码映射。
 * - 表格 → cell 文本（复用 table 模块切分器 span，源码侧列真值）；分隔行不可搜。
 * - 代码块 → 内容行（围栏行不可搜；缩进块全行原样、含前导缩进，M1-11）；
 *   lang=mermaid 渲染成 widget → dom-only。
 * - 数学块/HTML 块 → dom-only：模型侧不产文本，命中只从挂载 widget DOM 抽
 *   （DOM 即真相，`mc^2` 源码形态天然 0/0）。
 * - inline math / 原始 HTML / 脚注引用 → 跳过并标 `lossy`：这些节点的 DOM
 *   文本（KaTeX 渲染文本等）与模型文本不一致，编辑器侧需 DOM 兜底。
 * - 命中不跨 segment 边界（替换写回不吞记号）；word 边界按整块渲染文本判定。
 */
import type { BlockInfo } from './blocks'
import type { Root, RootContent, PhrasingContent } from 'mdast'
import { parseDocument, type ParsedDocument } from './parse'
import { parseTableSource } from './table'

/** 一段可搜索文本：渲染 offset 区间 ↔ 源码 offset 区间 */
export interface SearchSegment {
  /** 渲染文本（target.text）内的起点/终点 */
  rFrom: number
  rTo: number
  /** 源码绝对区间（UTF-16 offset） */
  sFrom: number
  sTo: number
}

export type SearchTargetKind = 'inline' | 'table' | 'code' | 'dom-only'

export interface SearchTarget {
  kind: SearchTargetKind
  /** 所属块；查不到对应 BlockInfo 时为 null（不影响纯函数用法） */
  block: BlockInfo | null
  /** 渲染文本（dom-only 为 ''）；cell/行间以 \n 分隔（分隔符不可搜） */
  text: string
  segments: SearchSegment[]
  /** 模型文本不完整（含 inline math / 原始 HTML / 脚注引用 / 行内记号 cell），编辑器侧需 DOM 兜底 */
  lossy: boolean
}

export interface FindOptions {
  regex?: boolean
  word?: boolean
  /** 默认 false（大小写不敏感，Typora 语义） */
  caseSensitive?: boolean
}

export interface SearchHit {
  targetIndex: number
  /** target.text 内的渲染区间 */
  renderedFrom: number
  renderedTo: number
  /** 源码绝对区间（替换写回用） */
  sourceFrom: number
  sourceTo: number
}

export interface SearchResult {
  hits: SearchHit[]
  /** regex 模式下查询串非法：hits 恒空（面板 0/0 + 红字提示） */
  invalid: boolean
}

interface Piece {
  text: string
  sFrom: number
  sTo: number
  /** 仅作分隔（\n），无源码映射、不可搜 */
  separator?: boolean
}

const CONTAINER = new Set(['blockquote', 'list', 'listItem'])

/** inline 走子：产 piece 序列；返回 lossy 表示模型文本不完整。text 为文档全文（inlineCode 取值区定位用） */
function inlineWalk(children: readonly PhrasingContent[], lossyBox: { value: boolean }, text: string): Piece[] {
  const pieces: Piece[] = []
  const push = (p: Piece | null): void => {
    if (p) pieces.push(p)
  }
  for (const child of children) {
    switch (child.type) {
      case 'text':
        if (child.value) push({ text: child.value, sFrom: child.position!.start.offset!, sTo: child.position!.end.offset! })
        break
      case 'emphasis':
      case 'strong':
      case 'delete':
        pieces.push(...inlineWalk(child.children, lossyBox, text))
        break
      case 'link':
        pieces.push(...inlineWalk(child.children, lossyBox, text))
        break
      case 'inlineCode': {
        // mdast position 含围栏反引号（`npm i` 全 span）；渲染文本是 value。
        // segment 钉在值区＝首尾反引号 run 之间，value 在内容区 indexOf 定位
        // （内容被剥离首尾空格时仍精确），保证源码切片与渲染文本逐字一致（线性映射）。
        const start = child.position!.start.offset!
        const end = child.position!.end.offset!
        const span = text.slice(start, end)
        const fence = /^`+/.exec(span)
        const openLen = fence ? fence[0].length : 0
        const rawFrom = start + openLen
        const rawTo = end - openLen // 闭合 run 与开头等长（CommonMark）
        const at = rawTo > rawFrom && child.value !== '' ? text.slice(rawFrom, rawTo).indexOf(child.value) : -1
        if (at >= 0) push({ text: child.value, sFrom: rawFrom + at, sTo: rawFrom + at + child.value.length })
        else lossyBox.value = true
        break
      }
      case 'break':
        push({ text: '\n', sFrom: 0, sTo: 0, separator: true })
        break
      case 'inlineMath':
      case 'html':
      case 'footnoteReference':
        // KaTeX 渲染文本 / 原始标签 / 脚注序号：DOM 文本与模型文本不一致 → DOM 兜底
        lossyBox.value = true
        break
      default:
        // image 等：alt 不进 DOM textContent，跳过即与 DOM 对齐
        break
    }
  }
  return pieces
}

interface TextAndSegments {
  text: string
  segments: SearchSegment[]
  lossy: boolean
}

/** piece 序列 → 拼接文本 + 段映射 */
function assemble(pieces: readonly Piece[], lossy: boolean): TextAndSegments {
  let text = ''
  const segments: SearchSegment[] = []
  for (const p of pieces) {
    const rFrom = text.length
    text += p.text
    if (!p.separator) segments.push({ rFrom, rTo: text.length, sFrom: p.sFrom, sTo: p.sTo })
  }
  return { text, segments, lossy }
}

function blockAt(parsed: ParsedDocument, offset: number | undefined): BlockInfo | null {
  if (offset == null) return null
  return parsed.blocks.find((b) => b.from === offset) ?? null
}

/** 表格 cell 是否只含纯文本（无行内记号） */
type Nest = { type: string; children?: readonly Nest[] }
function cellIsPlain(node: { children?: readonly Nest[] }): boolean {
  for (const row of node.children ?? []) {
    for (const cell of row.children ?? []) {
      for (const child of cell.children ?? []) {
        if (child.type !== 'text') return false
      }
    }
  }
  return true
}

function tableTarget(node: Extract<RootContent, { type: 'table' }>, parsed: ParsedDocument, text: string): SearchTarget | null {
  const block = blockAt(parsed, node.position?.start.offset)
  if (!block) return null
  const parsedTable = parseTableSource(text.slice(block.from, block.to))
  if (!parsedTable) return null
  const pieces: Piece[] = []
  parsedTable.rows.forEach((row, rowIndex) => {
    if (rowIndex === parsedTable.delimiterIndex) return // 分隔行渲染为边框，不可搜
    for (const cell of row.cells) {
      // cell 之间（含同行内）一律 '\n' 分隔：分隔符不可搜，行边界与 cell 边界同权
      if (pieces.length > 0 && !pieces[pieces.length - 1]!.separator) {
        pieces.push({ text: '\n', sFrom: 0, sTo: 0, separator: true })
      }
      if (cell.to > cell.from) {
        pieces.push({ text: cell.text, sFrom: block.from + cell.from, sTo: block.from + cell.to })
      }
    }
  })
  const { text: targetText, segments } = assemble(pieces, false)
  return {
    kind: 'table',
    block,
    text: targetText,
    segments,
    // cell 含行内记号时模型文本（带 ** 等）≠ DOM cell textContent → DOM 兜底
    lossy: !cellIsPlain(node as never),
  }
}

function codeTarget(node: Extract<RootContent, { type: 'code' }>, parsed: ParsedDocument, text: string): SearchTarget | null {
  const block = blockAt(parsed, node.position?.start.offset)
  if (!block) return null
  if (/^mermaid\b/i.test(node.lang ?? '')) {
    return { kind: 'dom-only', block, text: '', segments: [], lossy: false }
  }
  const slice = text.slice(block.from, block.to)
  // 内容行 = 首行（围栏 + info）之后的行；末行是同款闭合围栏则去掉
  const lines: Array<{ from: number; content: string }> = []
  let at = 0
  while (at <= slice.length) {
    let nl = slice.indexOf('\n', at)
    if (nl === -1) nl = slice.length
    lines.push({ from: at, content: slice.slice(at, nl).replace(/\r$/, '') })
    if (nl === slice.length) break
    at = nl + 1
  }
  // M1-11：缩进代码块（fenced=false；判定单源 parse.ts isFenced，spaces-only
  // `/^ {0,3}/`，tab/混合缩进本处不自判）没有围栏可剥——target 文本 = 全部行
  // 原样、含前导缩进（Chief 裁定：node.position 原始切片，不用 node.value）。
  // piece 与源码切片逐字相等 ⇒ mapToSource 线性映射、替换按源码精确 splice，
  // 匹配段不含换行/缩进基准 ⇒ 缩进与块结构构造性保持。引用/列表内由
  // collectSearchTargets 的容器递归自然覆盖，零特判。
  if (block.attrs.fenced === false) {
    const pieces: Piece[] = []
    lines.forEach((line, i) => {
      if (i > 0) pieces.push({ text: '\n', sFrom: 0, sTo: 0, separator: true })
      pieces.push({ text: line.content, sFrom: block.from + line.from, sTo: block.from + line.from + line.content.length })
    })
    const { text: targetText, segments } = assemble(pieces, false)
    return { kind: 'code', block, text: targetText, segments, lossy: false }
  }
  // 围栏判定与 parse.ts isFenced 对齐：{0,3} 个空格。原 `\s{0,3}` 会把 tab
  // 开头的伪围栏行（'\t```js'，按 CommonMark 是缩进代码块内容）误剥。
  // fenced=true 的块首行必匹配（isFenced 同款锚定），!open 仅防御 attrs 缺失。
  const fenceRe = /^ {0,3}(```|~~~)/
  const open = fenceRe.exec(lines[0]!.content)
  if (!open) return null
  const contentLines = lines.slice(1)
  const last = contentLines[contentLines.length - 1]
  if (last && new RegExp(`^ {0,3}${open[1]![0] === '~' ? '~~~' : '```'}`).test(last.content)) contentLines.pop()
  const pieces: Piece[] = []
  contentLines.forEach((line, i) => {
    if (i > 0) pieces.push({ text: '\n', sFrom: 0, sTo: 0, separator: true })
    pieces.push({ text: line.content, sFrom: block.from + line.from, sTo: block.from + line.from + line.content.length })
  })
  const { text: targetText, segments } = assemble(pieces, false)
  return { kind: 'code', block, text: targetText, segments, lossy: false }
}

function inlineTarget(node: Extract<RootContent, { type: 'paragraph' | 'heading' }>, parsed: ParsedDocument, text: string): SearchTarget | null {
  const lossyBox = { value: false }
  const pieces = inlineWalk(node.children, lossyBox, text)
  const { text: targetText, segments, lossy } = assemble(pieces, lossyBox.value)
  return { kind: 'inline', block: blockAt(parsed, node.position?.start.offset), text: targetText, segments, lossy }
}

/** 文档 → 搜索目标序列（文档序）。可传已解析的 `parseDocument` 结果复用缓存。 */
export function collectSearchTargets(text: string, parsed: ParsedDocument = parseDocument(text)): SearchTarget[] {
  const targets: SearchTarget[] = []
  const walk = (nodes: readonly RootContent[]): void => {
    for (const node of nodes) {
      if (CONTAINER.has(node.type)) {
        walk((node as Extract<RootContent, { type: 'blockquote' | 'list' | 'listItem' }>).children)
        continue
      }
      if (node.type === 'paragraph' || node.type === 'heading') {
        const target = inlineTarget(node, parsed, text)
        if (target && target.segments.length > 0) targets.push(target)
        continue
      }
      if (node.type === 'table') {
        const target = tableTarget(node, parsed, text)
        if (target) targets.push(target)
        continue
      }
      if (node.type === 'code') {
        const target = codeTarget(node, parsed, text)
        if (target) targets.push(target)
        continue
      }
      if (node.type === 'math' || node.type === 'html') {
        targets.push({ kind: 'dom-only', block: blockAt(parsed, node.position?.start.offset), text: '', segments: [], lossy: false })
      }
    }
  }
  walk((parsed.ast as Root).children)
  return targets
}

export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WORD_CHAR = 'A-Za-z0-9_'

/** 查询串 → 全局匹配器；非法正则返回 null。word 边界按宿主文本判定。 */
export function compileMatcher(query: string, opts: FindOptions): RegExp | null {
  if (query === '') return new RegExp('(?!)', 'gm') // 恒不匹配的合法正则（空查询面板态）
  const flags = 'gm' + (opts.caseSensitive ? '' : 'i')
  let body: string
  if (opts.regex) {
    try {
      void new RegExp(query) // 仅校验合法性
    } catch {
      return null
    }
    body = query
  } else {
    body = escapeRegExp(query)
  }
  try {
    return opts.word
      ? new RegExp(`(?<![${WORD_CHAR}])(?:${body})(?![${WORD_CHAR}])`, flags)
      : new RegExp(body, flags)
  } catch {
    return null // lookbehind 不可用等极端环境：按无命中处理，面板不崩
  }
}

/**
 * 在目标序列上执行匹配。命中按源码位置升序；不跨 segment 边界
 * （替换写回不吞记号）；word/大小写选项按整块渲染文本判定。
 */
export function searchTargets(targets: readonly SearchTarget[], query: string, opts: FindOptions = {}): SearchResult {
  if (query === '') return { hits: [], invalid: false }
  const matcher = compileMatcher(query, opts)
  if (!matcher) return { hits: [], invalid: true }
  const hits: SearchHit[] = []
  targets.forEach((target, targetIndex) => {
    if (target.kind === 'dom-only') return // 模型不产文本，命中由编辑器侧从 widget DOM 抽
    matcher.lastIndex = 0
    for (let m = matcher.exec(target.text); m; m = matcher.exec(target.text)) {
      const renderedFrom = m.index
      const renderedTo = m.index + m[0].length
      if (renderedTo > renderedFrom) {
        const seg = target.segments.find((s) => s.rFrom <= renderedFrom && renderedTo <= s.rTo)
        if (seg) {
          const sourceFrom = mapToSource(target.text, seg, renderedFrom)
          const sourceTo = mapToSource(target.text, seg, renderedTo)
          if (sourceFrom >= 0 && sourceTo >= 0) {
            hits.push({ targetIndex, renderedFrom, renderedTo, sourceFrom, sourceTo })
          }
        }
      }
      if (m[0].length === 0) matcher.lastIndex++ // 空匹配防死循环（空串已被上层拦，防御正则如 a*）
    }
  })
  hits.sort((a, b) => a.sourceFrom - b.sourceFrom)
  return { hits, invalid: false }
}

/**
 * 渲染 offset → 源码 offset。segment 源码切片与渲染文本逐字一致时线性映射；
 * 不一致（转义/实体解码）时按匹配文本在源码切片内定位，定位不到返回 -1（放弃该命中）。
 */
function mapToSource(targetText: string, seg: SearchSegment, renderedOffset: number): number {
  const delta = renderedOffset - seg.rFrom
  const sourceSlice = targetText.slice(seg.rFrom, seg.rTo)
  if (sourceSlice.length === seg.sTo - seg.sFrom) return seg.sFrom + delta
  const matched = targetText.slice(renderedOffset, seg.rTo)
  const at = sourceSlice.indexOf(matched)
  return at === -1 ? -1 : seg.sFrom + at
}
