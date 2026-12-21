/**
 * 块级「源码可见、渲染态不产出内容」的区域（M0-31）：HTML 块（CommonMark type 1–7，
 * 含未闭合合并）与缩进代码块，外加围栏代码区间（merge 判定的不透明前置，footnotes
 * 直接复用，不再各写一份 fence 状态机）。
 *
 * 为什么在 markdown-core：编辑期脚注计号（footnotes.ts）与 remark 块解析（parse.ts 的
 * `mergeUnclosedHtml`）必须同口径——remark 把哪些区域「吞掉不产脚注引用」，编辑期文本
 * 扫描就要遮掉同样的区域，否则上标编号与导出侧错位（M0-31 的缺陷本体）。判定规则以
 * micromark 实测为准（QA 探针预埋，probe-m031 系列）：type 1–5 到闭合标记所在行（含）、
 * type 6 到空行前、type 7 需「完整标签后只空白」且不打断段落（`<span>x</span>` 独行
 * 是段落+行内流，**不遮**——remark 在里面照样产 `footnoteReference`）。
 *
 * 未闭合合并与 parse.ts 的 `mergeUnclosedHtml` 完全同口径：unclosed 栈非空 + 后文有
 * 同名闭合 + 逐行吞到清空；吞不完整体放弃，保持 CommonMark 边界。代码区（围栏、
 * 行内代码，外加调用方经 `opaque` 传入的区间）对标签扫描不透明，与 parse.ts 的
 * `maskCodeRegions` 机制共用。
 *
 * 偏移语义与 `blocks.ts` 一致：UTF-16 code unit、0 基、半开区间，输出是**原文偏移**，
 * 遮蔽方按区间跳过、不改文本。纯函数、无全局状态、不认识脚注/定义语法——def 标记
 * 等上层语义由调用方（footnotes.ts）处理。
 */
import { htmlUnclosedTags, maskCodeRegions, readTag } from './html'

export interface SourceRegion {
  readonly from: number
  readonly to: number
  /** `html`：HTML 块（type 1–7）；`indent`：缩进代码块；`fence`：围栏代码块。 */
  readonly kind: 'html' | 'indent' | 'fence'
}

export interface LineInfo {
  readonly start: number
  readonly text: string
}

/** 按行切分（去尾 `\r`，保持偏移）：regions 与 footnotes 共用的行视图。 */
export function lines(text: string): LineInfo[] {
  const out: LineInfo[] = []
  let start = 0
  while (start <= text.length) {
    const breakAt = text.indexOf('\n', start)
    const end = breakAt === -1 ? text.length : breakAt
    out.push({ start, text: text.slice(start, end).replace(/\r$/, '') })
    if (breakAt === -1) break
    start = end + 1
  }
  return out
}

const FENCE = /^(`{3,}|~{3,})/

/** CommonMark 条件 6 的标签名单（case-insensitive）。 */
const TYPE6_TAGS = new Set([
  'address', 'article', 'aside', 'base', 'basefont', 'blockquote', 'body', 'caption',
  'center', 'col', 'colgroup', 'dd', 'details', 'dialog', 'dir', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frame', 'frameset', 'h1',
  'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hr', 'html', 'iframe', 'legend',
  'li', 'link', 'main', 'menu', 'menuitem', 'nav', 'noframes', 'ol', 'optgroup',
  'option', 'p', 'param', 'search', 'section', 'summary', 'table', 'tbody', 'td',
  'tfoot', 'th', 'thead', 'title', 'tr', 'track', 'ul',
])

/** type 1 起始标签（闭合标记用完整形式 `</script>`）。 */
const TYPE1_START = /^<(script|style|pre)(?=[\s/>]|$)/i
/** type 6 起始：名单内标签，不要求完整（micromark 实测 `<div` + 行尾也开块）。 */
const TYPE6_START = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)(?=[\s/>]|$)/
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]/
const QUOTE_MARKER = /^>[ \t]?/

/** HTML 块激活期间的行内状态。 */
interface HtmlState {
  readonly type: 1 | 2 | 3 | 4 | 5 | 6 | 7
  readonly from: number
  /** type 1/3/4/5 的闭合标记（行内含即收，该行含在块内）；6/7 靠空行断。 */
  readonly close?: string
  /** 块内最后一个非空行的行尾（type 6/7 的块终点；merge 的起点）。 */
  lastEnd: number
}

/** 行首前导空白的宽度（tab 展开到 4 列倍数）与终点。 */
function leadingBlank(text: string, from: number, to: number): { end: number; col: number } {
  let col = 0
  let index = from
  while (index < to) {
    const ch = text[index]
    if (ch === ' ') col += 1
    else if (ch === '\t') col = (Math.floor(col / 4) + 1) * 4
    else break
    index += 1
  }
  return { end: index, col }
}

/** 从 `from` 起消费 `count` 列的空白（tab 不跨边界整吞），返回新 offset。 */
function advanceBlank(text: string, from: number, count: number, to: number): number {
  let col = 0
  let index = from
  while (index < to && col < count) {
    const ch = text[index]
    if (ch === ' ') col += 1
    else if (ch === '\t') {
      const next = (Math.floor(col / 4) + 1) * 4
      if (next > count) break
      col = next
    } else break
    index += 1
  }
  return index
}

/** 开放容器层：行首剥除宽度（列）。 */
interface Container {
  readonly width: number
}

/**
 * 对一行做容器剥除：逐层消费开放容器（前导空白够到层宽），关掉续不上的层，再把
 * 行首的新容器标记入栈。返回内容起点（剥除后）。
 *
 * 简化口径（红测试钉住的形状）：单层列表/引用与 `> -` 组合按「标记宽 + 后随空白」剥，
 * tab 在容器边界按 4 列近似——嵌套容器与 tab stop 的完整规则是 parser 的活，这里
 * 宁可少剥（少遮 → 计号照旧），不引入「把正文误遮」的新错。
 */
function stripContainers(
  text: string,
  rowStart: number,
  rowEnd: number,
  containers: Container[],
): number {
  let offset = rowStart
  let width = 0
  let index = 0
  while (index < containers.length) {
    const need = containers[index]!.width
    const blank = leadingBlank(text, offset, rowEnd)
    if (width + blank.col >= need) {
      offset = advanceBlank(text, offset, need - width, rowEnd)
      width = need
      index += 1
    } else break
  }
  containers.length = index
  for (let guard = 0; guard < 16; guard += 1) {
    const rest = text.slice(offset, rowEnd)
    if (rest.startsWith('<!--')) break
    const quote = QUOTE_MARKER.exec(rest)
    if (quote) {
      offset += quote[0].length
      width += quote[0].length
      containers.push({ width })
      continue
    }
    const list = LIST_MARKER.exec(rest)
    if (list) {
      const blank = leadingBlank(text, offset + list[0].length, rowEnd)
      offset = blank.end
      width += list[0].length + blank.col
      containers.push({ width })
      continue
    }
    break
  }
  return offset
}

/** 把调用方 `opaque` 与内部区间合并成升序不相交列表（`maskCodeRegions` 前置条件）。 */
function mergeRanges(
  ranges: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): Array<{ from: number; to: number }> {
  const sorted = [...ranges].filter(({ from, to }) => to > from).sort((a, b) => a.from - b.from)
  const out: Array<{ from: number; to: number }> = []
  for (const range of sorted) {
    const last = out[out.length - 1]
    if (last && range.from <= last.to) last.to = Math.max(last.to, range.to)
    else out.push({ from: range.from, to: range.to })
  }
  return out
}

const fenceClose = (row: LineInfo, fence: { char: string; length: number }): boolean => {
  const open = FENCE.exec(row.text)
  return (
    open != null &&
    open[1]![0] === fence.char &&
    open[1].length >= fence.length &&
    row.text.slice(open[1]!.length).trim() === ''
  )
}

/** 围栏区间 + 内容边界（M0-37：widgets 回填 `<pre><code>` 用，识别单点在 core）。 */
export interface FenceRange {
  from: number
  to: number
  /** 闭合标记行是否找到；false = 未闭合（ADR-0008 Decision 1：整段按代码呈现）。 */
  readonly closed: boolean
  /** 代码内容半开区间（原文偏移）：不含开/闭标记行；未闭合含到 `end`。每行内容自带行尾终止符（LF 文档是 `\n`，CRLF 是 `\r\n`）。 */
  readonly contentFrom: number
  readonly contentTo: number
}

/**
 * 围栏代码区间独立一趟（M0-37 起 widgets 也消费）：行视图 → `` ``` ``/`~~~` 开闭配对，
 * 未闭合吞到 `end`。输出原文偏移、半开区间。识别口径与 `scanHtmlBlockRegions` 主扫描
 * 完全同源（同一个函数，不再各写一份 fence 状态机——M0-31 的合并初衷）。
 *
 * `closed` / `contentFrom` / `contentTo`（M0-37，widgets 请求）：`to === 文本长度`
 * 时「闭合于末行」与「未闭合吞到尾」端点相同，调用方无从区分——由识别点直接给出
 * 闭合与否与内容边界，免得 widgets 自己写行边界手术（ADR-0008 Decision 2：不另写
 * 围栏匹配）。`contentFrom` 取开栏行的下一行 `start`，分隔符宽度（`\n` / `\r\n`）
 * 由行布局自明，不猜。
 */
export function scanFenceRanges(rows: readonly LineInfo[], end: number): FenceRange[] {
  const out: FenceRange[] = []
  let fenceMark: {
    char: string
    length: number
    from: number
    /** 开栏行的下一行 start（行布局自明，免猜分隔符宽度）；无下一行退化为开栏行行尾。 */
    contentFrom: number
  } | null = null
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]!
    const open = FENCE.exec(row.text)
    if (fenceMark) {
      if (
        open &&
        open[1]![0] === fenceMark.char &&
        open[1].length >= fenceMark.length &&
        row.text.slice(open[1]!.length).trim() === ''
      ) {
        out.push({
          from: fenceMark.from,
          to: row.start + row.text.length,
          closed: true,
          contentFrom: fenceMark.contentFrom,
          contentTo: row.start,
        })
        fenceMark = null
      }
    } else if (open) {
      fenceMark = {
        char: open[1]![0]!,
        length: open[1].length,
        from: row.start,
        contentFrom:
          rows[rowIndex + 1]?.start ?? row.start + row.text.length,
      }
    }
  }
  if (fenceMark) {
    out.push({
      from: fenceMark.from,
      to: end,
      closed: false,
      contentFrom: fenceMark.contentFrom,
      contentTo: Math.max(end, fenceMark.contentFrom),
    })
  }
  return out
}

/** HTML 块起始判定（type 1–7）；命中返回状态，否则 null。 */
function startHtmlBlock(rest: string, rowEnd: number, paraOpen: boolean): HtmlState | null {
  if (rest.startsWith('<!--')) return { type: 2, from: 0, close: '-->', lastEnd: rowEnd }
  if (rest.startsWith('<?')) return { type: 3, from: 0, close: '?>', lastEnd: rowEnd }
  if (rest.startsWith('<![CDATA[')) return { type: 5, from: 0, close: ']]>', lastEnd: rowEnd }
  if (/^<![A-Za-z]/.test(rest)) return { type: 4, from: 0, close: '>', lastEnd: rowEnd }
  const type1 = TYPE1_START.exec(rest)
  if (type1) {
    return { type: 1, from: 0, close: `</${type1[1]!.toLowerCase()}>`, lastEnd: rowEnd }
  }
  const type6 = TYPE6_START.exec(rest)
  if (type6 && TYPE6_TAGS.has(type6[2]!.toLowerCase())) {
    return { type: 6, from: 0, lastEnd: rowEnd }
  }
  if (!paraOpen) {
    const tag = readTag(rest, 0)
    if (tag && rest.slice(tag.end).trim() === '') {
      return { type: 7, from: 0, lastEnd: rowEnd }
    }
  }
  return null
}

/**
 * 一趟行扫描产出全部块级区域。状态优先级：fence > HTML 块 > 空行 > 缩进代码 >
 * HTML 起始 > 正文段落；容器剥除只在无块激活时更新。
 */
export function scanHtmlBlockRegions(
  text: string,
  opaque: ReadonlyArray<{ readonly from: number; readonly to: number }> = [],
): SourceRegion[] {
  const rows = lines(text)
  const out: SourceRegion[] = []

  // 围栏独立一趟（footnotes 原口径）：merge 判定与缩进/HTML 状态机都需要它不透明。
  const fenceRanges = scanFenceRanges(rows, text.length)

  const opaqueAll = mergeRanges([...opaque, ...fenceRanges])

  const containers: Container[] = []
  let fence: { char: string; length: number; from: number } | null = null
  let html: HtmlState | null = null
  let indent: { from: number; lastEnd: number } | null = null
  let paraOpen = false

  const closeIndent = (): void => {
    if (indent) {
      out.push({ from: indent.from, to: indent.lastEnd, kind: 'indent' })
      indent = null
    }
  }

  /** type 6/7 收块后的未闭合合并（与 parse.ts mergeUnclosedHtml 同口径）。 */
  const tryMerge = (from: number, blockEnd: number): number | null => {
    const unclosedOf = (to: number): readonly string[] =>
      htmlUnclosedTags(maskCodeRegions(text.slice(from, to), from, opaqueAll))
    let unclosed = unclosedOf(blockEnd)
    if (unclosed.length === 0) return null
    const rest = text.slice(blockEnd).toLowerCase()
    if (!unclosed.some((name) => rest.includes(`</${name}`))) return null
    for (const row of rows) {
      if (row.start < blockEnd) continue
      const to = row.start + row.text.length
      unclosed = unclosedOf(to)
      if (unclosed.length === 0) return to
    }
    return null
  }

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex]!
    const rowEnd = row.start + row.text.length

    if (fence) {
      if (fenceClose(row, fence)) {
        out.push({ from: fence.from, to: rowEnd, kind: 'fence' })
        fence = null
        paraOpen = false
      }
      continue
    }

    if (html) {
      const block: HtmlState = html
      if (block.close) {
        if (row.text.toLowerCase().includes(block.close)) {
          out.push({ from: block.from, to: rowEnd, kind: 'html' })
          html = null
          paraOpen = false
        }
        continue
      }
      if (row.text.trim() === '') {
        const mergedEnd =
          block.type === 6 || block.type === 7 ? tryMerge(block.from, block.lastEnd) : null
        if (mergedEnd != null) {
          out.push({ from: block.from, to: mergedEnd, kind: 'html' })
          while (rowIndex + 1 < rows.length && rows[rowIndex + 1]!.start < mergedEnd) rowIndex += 1
        } else {
          out.push({ from: block.from, to: block.lastEnd, kind: 'html' })
        }
        html = null
        paraOpen = false
      } else {
        html = { ...block, lastEnd: rowEnd }
      }
      continue
    }

    if (row.text.trim() === '') {
      closeIndent()
      paraOpen = false
      continue
    }

    const contentStart = stripContainers(text, row.start, rowEnd, containers)
    const blank = leadingBlank(text, contentStart, rowEnd)
    const rest = text.slice(blank.end, rowEnd)

    if (indent) {
      if (blank.col >= 4) {
        indent = { from: indent.from, lastEnd: rowEnd }
        continue
      }
      closeIndent()
    }

    if (blank.col >= 4 && !paraOpen) {
      indent = { from: row.start, lastEnd: rowEnd }
      continue
    }

    if (blank.col <= 3) {
      const open = FENCE.exec(rest)
      if (open) {
        fence = { char: open[1]![0]!, length: open[1].length, from: row.start }
        continue
      }
      const state = startHtmlBlock(rest, rowEnd, paraOpen)
      if (state) {
        // 闭合标记就在起始行行内（如 `<!-- c --> 完`）：micromark 收在含标记的行（含），
        // 块即这一行，不开状态——否则吞到文档尾，把后续正文全遮掉。
        if (state.close !== undefined && rest.toLowerCase().includes(state.close)) {
          out.push({ from: row.start, to: rowEnd, kind: 'html' })
          paraOpen = false
        } else {
          html = { ...state, from: row.start }
        }
        continue
      }
    }

    paraOpen = true
  }

  // 未闭合块到文档尾：type 1–5 与注释按 micromark 吞到尾（comment-unclosed 实测），
  // type 6/7 与 fence 按最后一行行尾收。
  if (html) {
    out.push({ from: html.from, to: html.close ? text.length : html.lastEnd, kind: 'html' })
  }
  if (fence) out.push({ from: fence.from, to: text.length, kind: 'fence' })
  closeIndent()
  return out
}
