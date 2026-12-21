/**
 * 数学公式的**源码级**判定规则（两个解析路线共用）。
 *
 * 为什么规则在这里：lezer 没有数学扩展，编辑期只能按文本识别 `$`/`$$`；
 * remark 走 `remark-math`，两边的结论必须一致。规则逐条对齐
 * `micromark-extension-math@3.1.0` 的 `mathText` / `mathFlow` tokenizer 与
 * `mdast-util-math@3.0.0` 的 `value` 组装，`math.test.ts` 直接拿 remark 当裁判。
 *
 * 偏移语义与 `blocks.ts` 一致：UTF-16 code unit、0 基、半开区间。
 */

const LINE_BREAK = /\r\n|\n|\r/

/** 块级公式开围栏：≤3 空格 + `$$`…（run ≥ 2）+ 可选的 meta（meta 里不能再有 `$`）。 */
const OPEN_FENCE = /^ {0,3}(\$+)[^$\r\n]*$/
/** 块级公式闭围栏：≤3 空格 + `$` run + 行尾空白。 */
const CLOSE_FENCE = /^ {0,3}(\$+)[ \t]*$/

function linesOf(source: string): string[] {
  return source.split(LINE_BREAK)
}

function runLength(prefix: RegExpExecArray | null): number {
  return prefix?.[1]?.length ?? 0
}

/**
 * 是否块级公式：首行是开围栏，末行是闭围栏（run 长度 ≥ 开围栏），至少两行。
 *
 * 与 remark 的已知差异（有意收窄，方向是「少渲染」）：remark 的 `mathFlow` 在文档末尾
 * 没有闭围栏时会一路吞到 EOF；编辑期把这种半成品当段落处理、源码可见，用户补上
 * 闭围栏后自动变公式。空行夹在中间的公式 remark 仍算一个 `math`，但 lezer 会切成两个
 * 段落，那类写法由 widget 侧兜底，不在这里识别。
 */
export function isMathBlockSource(source: string): boolean {
  const lines = linesOf(source.replace(/(?:\r?\n|\r)+$/, ''))
  if (lines.length < 2) return false
  const open = OPEN_FENCE.exec(lines[0])
  if (runLength(open) < 2) return false
  const close = CLOSE_FENCE.exec(lines[lines.length - 1])
  return runLength(close) >= runLength(open)
}

/**
 * 块级公式的内容：开围栏行之后、闭围栏行之前，去掉闭围栏前面那个换行（`\r\n` 的 `\r`
 * 一起去掉），其余（缩进、空行）原样保留——逐条对齐 `remark-math` 产出的 `math.value`，
 * `math.test.ts` 直接拿 remark 当裁判。
 */
export function mathBlockTex(source: string): string {
  if (!isMathBlockSource(source)) return ''
  const trimmed = source.replace(/(?:\r?\n|\r)+$/, '')
  const firstBreak = trimmed.indexOf('\n')
  const lastBreak = trimmed.lastIndexOf('\n')
  if (firstBreak < 0) return ''
  if (lastBreak <= firstBreak) return ''
  const raw = trimmed.slice(firstBreak + 1, lastBreak)
  return raw.endsWith('\r') ? raw.slice(0, -1) : raw
}

/** `splitMathSegments` 产出的一段：块级公式段或其余正文段。 */
export interface MathSegment {
  /** `'math'` = 恰一对围栏的块级公式段；`'text'` = 其余正文段。 */
  readonly kind: 'text' | 'math'
  /** 半开区间起点，UTF-16 code unit，相对传入的 `source`。 */
  readonly from: number
  /** 半开区间终点；math 段的 `to` = 闭围栏行终点（不含换行）。 */
  readonly to: number
}

interface LineSpan {
  readonly start: number
  readonly end: number
}

/** 按行切出 `[start, end)`（`end` 不含换行符本身），断行语义与 `LINE_BREAK` 一致。 */
function lineSpans(source: string): LineSpan[] {
  const spans: LineSpan[] = []
  let start = 0
  let index = 0
  while (index < source.length) {
    const ch = source[index]
    if (ch === '\n' || ch === '\r') {
      spans.push({ start, end: index })
      index += ch === '\r' && source[index + 1] === '\n' ? 2 : 1
      start = index
    } else {
      index += 1
    }
  }
  spans.push({ start, end: source.length })
  return spans
}

/** 从 `openIndex` 的下一行起找第一条 run ≥ `openRun` 的闭围栏行；找不到返回 -1。 */
function closeLineIndex(lines: LineSpan[], source: string, openIndex: number, openRun: number): number {
  for (let index = openIndex + 1; index < lines.length; index += 1) {
    const close = CLOSE_FENCE.exec(source.slice(lines[index].start, lines[index].end))
    if (close !== null && runLength(close) >= openRun) return index
  }
  return -1
}

/**
 * 把一段源码按「块级公式 vs 其余正文」拆成保序段序列，是 `isMathBlockSource`
 * 的严格推广，规则单点、两张票共用：
 *
 * - **M1-28**：无空行相邻的多对围栏会被 lezer 拼成一个 Paragraph，编辑期按这里拆成
 *   N 个 math 段（各恰一对围栏），对齐 remark 的顶层 `math` 节点序列。消费方改判门：
 *   拆出**无 text 段**（全 math）才走块路径，混合段不进。
 * - **M1-31**：文本行夹围栏行的混合段也由这里给形状，行内面接线另票。
 *
 * 契约：保序、不重叠、非空，除段间分隔换行外全覆盖（未覆盖字符必为 `\r`/`\n`）；
 * 空行只作分隔，不产空 text 段。兼容锚：输入恰一对围栏（`isMathBlockSource` 为真）
 * 时输出单 math 段 `[0, len)`，与旧的「整段改判 mathBlock」逐位同；多对围栏、
 * 对间夹正文的输入有意变（今日正是并成一个红 widget 的病灶族）。
 *
 * 已知差异（有意收窄，方向是「少渲染」）：未闭合的开围栏不成 math 段、当正文——
 * remark 的 `mathFlow` 在文档末尾会吞到 EOF，这里延续 `isMathBlockSource` 的既有
 * 口径，用户补上闭围栏后自动变公式。`math.test.ts` 的 math 段逐条拿 remark 当裁判。
 */
export function splitMathSegments(source: string): MathSegment[] {
  const segments: MathSegment[] = []
  const lines = lineSpans(source)
  let textStart: number | null = null
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const open = OPEN_FENCE.exec(source.slice(line.start, line.end))
    if (open !== null && runLength(open) >= 2) {
      const close = closeLineIndex(lines, source, index, runLength(open))
      if (close >= 0) {
        if (textStart !== null) {
          const textEnd = index > 0 ? lines[index - 1].end : 0
          if (textEnd > textStart) segments.push({ kind: 'text', from: textStart, to: textEnd })
          textStart = null
        }
        segments.push({ kind: 'math', from: line.start, to: lines[close].end })
        index = close + 1
        continue
      }
    }
    if (textStart === null) textStart = line.start
    index += 1
  }
  if (textStart !== null && source.length > textStart) {
    segments.push({ kind: 'text', from: textStart, to: source.length })
  }
  return segments
}

export interface InlineMathSpan {
  /** 含两侧 `$`。 */
  readonly from: number
  /** 半开区间终点。 */
  readonly to: number
  /** 不含 `$`，已按 remark 的 padding 规则去掉首尾各一个空白/换行。 */
  readonly tex: string
}

const WHITESPACE = /[ \r\n]/

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) backslashes += 1
  return backslashes % 2 === 1
}

/** `mathText` 的 open 前提：`$` 本身未被转义，且不是紧跟在另一个未转义的 `$` 后面。 */
function canOpen(text: string, index: number): boolean {
  if (isEscaped(text, index)) return false
  if (index === 0 || text[index - 1] !== '$') return true
  return isEscaped(text, index - 1)
}

function runEnd(text: string, index: number): number {
  let end = index
  while (text[end] === '$') end += 1
  return end
}

/** 找长度**恰好等于** `size` 的闭序列；长度不符的序列当正文（remark 同行为）。 */
function findClose(text: string, from: number, size: number): { from: number; to: number } | null {
  let index = from
  while (index < text.length) {
    if (text[index] !== '$') {
      index += 1
      continue
    }
    const end = runEnd(text, index)
    if (end - index === size) return { from: index, to: end }
    index = end
  }
  return null
}

/**
 * remark 的 padding 规则：内容首尾都是空白/换行、且中间还有非空白数据时，
 * 两侧各去掉**一个** padding token（一个空格或一个换行）。
 */
function mathTextValue(content: string): string {
  if (content === '') return content
  const headPad = WHITESPACE.test(content[0])
  const tailPad = WHITESPACE.test(content[content.length - 1])
  if (!headPad || !tailPad) return content

  const head = content.startsWith('\r\n') ? 2 : 1
  const tail = content.endsWith('\r\n') ? 2 : 1
  const body = content.slice(head, content.length - tail)
  return /[^ \r\n]/.test(body) ? body : content
}

/**
 * 行内公式：`$…$`（`$$…$$` 在行内也合法，开闭长度必须相等）。
 *
 * 调用方负责先把**不透明范围**（行内代码、URL、链接标题、图片）从文本里剔掉再调用，
 * 这里只做纯文本层面的 `$` 配对，不认识 Markdown 结构。
 */
export function scanInlineMath(text: string): InlineMathSpan[] {
  const spans: InlineMathSpan[] = []
  let index = 0

  while (index < text.length) {
    if (text[index] !== '$' || !canOpen(text, index)) {
      index += 1
      continue
    }

    const openEnd = runEnd(text, index)
    const closing = findClose(text, openEnd, openEnd - index)
    if (!closing) {
      // 开序列不成立时，从下一个字符继续扫：后面的 `$` 仍可能是新的开序列。
      index += 1
      continue
    }

    spans.push({
      from: index,
      to: closing.to,
      tex: mathTextValue(text.slice(openEnd, closing.from)),
    })
    index = closing.to
  }

  return spans
}
