/**
 * `^上标^`／`~下标~` 的 Lezer 扩展（M1-287）。
 *
 * 与 markdown-core `supersub.ts`（remark 侧 micromark 扩展）逐条同源：
 * - 单字符定界符、内容不得含空白／换行、空内容不算、跨行不配对；
 * - 整段消费、**不做嵌套**（`^**x**^` 内容按字面，无 StrongEmphasis）；
 * - `~~` 归 GFM Strikethrough：起点在 run 内、扫描途中撞到同符 run 一律放弃，
 *   绝不把 `~~` 拆成两个下标；
 * - `^` 紧跟 `[`（脚注引用 `[^1]`）不开节点；`$…$` 行内公式内的定界符不开节点
 *   （remark-math 在 AST 侧先吞，树侧用 `scanInlineMath` 同判；行内代码／转义先遮罩）。
 *
 * 节点名与 `@lezer/markdown` 自带的 Pandoc 扩展同名（`Superscript`／`Subscript`），
 * 但判定更严：上游会把 `~a~~b~~c~` 拆成三个下标、会把 `[^1]x^2^`／`$a^b^c$` 误配，
 * 这三处正是本扩展与上游的差别（故不复用上游 config）。
 */
import type { Element, InlineContext, MarkdownConfig } from '@lezer/markdown'
import { scanInlineMath, type InlineMathSpan } from '@md-studio/markdown-core'

/** codes.caret。 */
const CODE_CARET = 94
/** codes.tilde。 */
const CODE_TILDE = 126
/** codes.leftSquareBracket。 */
const CODE_OPEN_BRACKET = 91
/** codes.backslash。 */
const CODE_BACKSLASH = 92
const WHITESPACE = /\s/

function isWhitespaceCode(code: number): boolean {
  return code >= 0 && WHITESPACE.test(String.fromCodePoint(code))
}

/** pos 前紧邻的连续反斜杠个数为奇数 ⇒ pos 处字符是转义产物。 */
function precededByOddBackslashes(cx: InlineContext, pos: number): boolean {
  let backslashes = 0
  let index = pos - 1
  while (index >= cx.offset && cx.char(index) === CODE_BACKSLASH) {
    backslashes += 1
    index -= 1
  }
  return backslashes % 2 === 1
}

/** 行内公式跨度按 inline section 记忆化：一段里只算一次，后续定界符 O(1) 查。 */
const mathSpanCache = new WeakMap<InlineContext, readonly InlineMathSpan[]>()

/**
 * 把行内代码与转义遮罩成空格（等长，偏移不变）：`scanInlineMath` 的调用约定要求
 * 调用方先剔除不透明范围，否则 `` `$` `` 这类代码内的 `$` 会造出假公式段，
 * 把代码外的 `^x^` 误判进公式。
 */
function maskOpaque(text: string): string {
  const chars = [...text]
  const length = chars.length

  for (let index = 0; index < length; index += 1) {
    if (chars[index] === '\\' && index + 1 < length) {
      chars[index] = ' '
      chars[index + 1] = ' '
      index += 1
    }
  }

  let index = 0
  while (index < length) {
    if (chars[index] !== '`') {
      index += 1
      continue
    }
    let size = 0
    while (index + size < length && chars[index + size] === '`') size += 1
    let close = -1
    let scan = index + size
    while (scan < length) {
      if (chars[scan] !== '`') {
        scan += 1
        continue
      }
      let closeSize = 0
      while (scan + closeSize < length && chars[scan + closeSize] === '`') closeSize += 1
      if (closeSize === size) {
        close = scan
        break
      }
      scan += closeSize
    }
    if (close < 0) {
      index += size
      continue
    }
    for (let blank = index; blank < close + size; blank += 1) chars[blank] = ' '
    index = close + size
  }

  return chars.join('')
}

function inlineMathSpans(cx: InlineContext): readonly InlineMathSpan[] {
  const cached = mathSpanCache.get(cx)
  if (cached) return cached
  const spans = scanInlineMath(maskOpaque(cx.text))
  mathSpanCache.set(cx, spans)
  return spans
}

/** 定界符是否落在行内公式段内（含 `$` 本身；AST 侧 remark-math 整段吃掉）。 */
function insideInlineMath(cx: InlineContext, pos: number): boolean {
  const index = pos - cx.offset
  return inlineMathSpans(cx).some((span) => index >= span.from && index < span.to)
}

/**
 * 单个 marker 的 inline parser：成功时整段消费并产 `node`（子节点只有两枚 `mark`
 * 与内容里的 `Escape`），失败返 -1 让既有解析器（Strikethrough／InlineCode／Escape）
 * 按原位接手。
 */
function parseSupersub(marker: number, node: string, mark: string) {
  return (cx: InlineContext, next: number, pos: number): number => {
    if (next !== marker) return -1
    // `~~`／`^^` run：起点右边紧跟同符，交给 GFM（删除线）或保持字面。
    if (cx.char(pos + 1) === marker) return -1
    // run 的右半（`~~` 的第二枚）：除非左边那枚是转义产物 `\~`，否则不开。
    if (cx.char(pos - 1) === marker && !precededByOddBackslashes(cx, pos - 1)) return -1
    // 脚注引用 `[^1]` 的 `^`（`[` 本身被转义时不算）。
    if (
      marker === CODE_CARET &&
      cx.char(pos - 1) === CODE_OPEN_BRACKET &&
      !precededByOddBackslashes(cx, pos - 1)
    ) {
      return -1
    }
    if (insideInlineMath(cx, pos)) return -1

    const children: Element[] = [cx.elt(mark, pos, pos + 1)]
    for (let index = pos + 1; index < cx.end; index += 1) {
      const code = cx.char(index)
      if (code === marker) {
        // 闭合符右边还有同符 ⇒ 撞上 run（`~~`），整段不作数，run 留给 Strikethrough。
        if (cx.char(index + 1) === marker) return -1
        children.push(cx.elt(mark, index, index + 1))
        return cx.addElement(cx.elt(node, pos, index + 1, children))
      }
      if (code === CODE_BACKSLASH) {
        if (index + 1 >= cx.end) return -1
        children.push(cx.elt('Escape', index, index + 2))
        index += 1
        continue
      }
      if (isWhitespaceCode(code)) return -1
    }
    return -1
  }
}

export const Supersub: MarkdownConfig = {
  defineNodes: [
    { name: 'Superscript' },
    { name: 'SuperscriptMark' },
    { name: 'Subscript' },
    { name: 'SubscriptMark' },
  ],
  parseInline: [
    { name: 'Superscript', parse: parseSupersub(CODE_CARET, 'Superscript', 'SuperscriptMark') },
    { name: 'Subscript', parse: parseSupersub(CODE_TILDE, 'Subscript', 'SubscriptMark') },
  ],
}
