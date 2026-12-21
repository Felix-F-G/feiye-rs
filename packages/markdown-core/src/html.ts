/**
 * 原始 HTML 的**源码级**判定规则（M0-23，两个解析路线共用）。
 *
 * 两件事：
 * 1. **块级**：CommonMark 的 HTML block type 6（`<div>`/`<table>`/`<details>` …）在空行处结束，
 *    `<details>` 里夹空行就会被 remark 切成「html 块 + 若干段落 + 一段 `</details>` 正文」。
 *    Typora 的口径是整块到自己的闭合标签，所以这里给出「块是否还欠闭合标签」的判定，
 *    `parse.ts` 据此合并相邻兄弟节点（AST 与 `BlockInfo` 同时只剩一个块）。
 * 2. **行内**：`<kbd>Ctrl</kbd>`、`<sup>2</sup>` 这类平衡元素要连内容一起成一个行内节点，
 *    注释（`<!-- … -->`）要从文本流里剔除；编辑期与导出期用同一套扫描。
 *
 * 偏移语义与 `blocks.ts` 一致：UTF-16 code unit、0 基、半开区间。
 * 这里只有纯文本规则，不认识 Markdown 结构——调用方负责先剔掉代码/链接等不透明范围。
 */

/** `<tag` / `</tag` / `<tag …>` 的标签名：字母开头，后续字母数字与 `-`。 */
const TAG_START = /<(\/?)([A-Za-z][A-Za-z0-9-]*)/y

/** HTML void 元素：没有闭合标签，`<br>` 本身就是完整的。 */
const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

export interface InlineHtmlSpan {
  /** 含开标签；元素含闭合标签。 */
  readonly from: number
  /** 半开区间终点。 */
  readonly to: number
  readonly raw: string
  /** `element`（含内容，配对成立）或 `comment`（整段剔除）。 */
  readonly kind: 'element' | 'comment'
}

interface Tag {
  readonly name: string
  readonly closing: boolean
  readonly selfClosing: boolean
  /** `>` 之后的位置。 */
  readonly end: number
}

/**
 * `\` 紧挨着字符时是转义：数一下前面连续反斜杠的个数，奇数个才算转义。
 * （footnotes.ts 有一份同逻辑的本地副本用于 `\[`；这里导出给 regions.ts 复用。）
 */
export function isEscaped(text: string, index: number): boolean {
  let backslashes = 0
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) backslashes += 1
  return backslashes % 2 === 1
}

/** 反引号 run 的长度（行内代码的开关）。 */
function backtickRun(text: string, index: number): number {
  let end = index
  while (text[end] === '`') end += 1
  return end - index
}

/**
 * 跳过一段行内代码：返回闭合 run 之后的位置；没有闭合时只跳过开 run。
 *
 * 没有闭合的反引号在 Markdown 里就是字面量，跳过它继续扫才对（里面的 `<` 仍可能是 HTML）。
 */
function skipInlineCode(text: string, index: number): number {
  const size = backtickRun(text, index)
  let cursor = index + size
  while (cursor < text.length) {
    const next = text.indexOf('`', cursor)
    if (next < 0) return index + size
    const run = backtickRun(text, next)
    if (run === size) return next + run
    cursor = next + run
  }
  return index + size
}

/**
 * 从 `index`（指向 `<`）解析一个标签；不是标签返回 null。
 *
 * 属性区允许 `>` 出现在引号里（`title="a>b"`），所以按引号状态扫到真正的 `>`。
 * 导出给 regions.ts：块级行走器判定 type 6/7 起始行要读同一套标签。
 */
export function readTag(text: string, index: number): Tag | null {
  TAG_START.lastIndex = index
  const head = TAG_START.exec(text)
  if (!head) return null
  const name = head[2].toLowerCase()
  let cursor = TAG_START.lastIndex

  while (cursor < text.length) {
    const ch = text[cursor]
    if (ch === '"' || ch === "'") {
      const close = text.indexOf(ch, cursor + 1)
      if (close < 0) return null
      cursor = close + 1
      continue
    }
    if (ch === '<') return null
    if (ch === '\n' || ch === '\r') return null
    if (ch === '>') {
      const selfClosing = text[cursor - 1] === '/'
      return { name, closing: head[1] === '/', selfClosing, end: cursor + 1 }
    }
    cursor += 1
  }
  return null
}

/** 注释 span：`<!-- … -->`；没有闭合返回 null（按字面文本处理）。 */
function readComment(text: string, index: number): { to: number } | null {
  const close = text.indexOf('-->', index + 4)
  return close < 0 ? null : { to: close + 3 }
}

/**
 * 找同名闭合标签（允许同名嵌套，其它标签忽略）。
 *
 * 找不到返回 null：半成品标签按源码显示，绝不吞掉后面的内容。
 */
function findClosing(text: string, from: number, name: string): number | null {
  let depth = 1
  let index = from
  while (index < text.length) {
    const lt = text.indexOf('<', index)
    if (lt < 0) return null
    if (text.startsWith('<!--', lt)) {
      const comment = readComment(text, lt)
      index = comment ? comment.to : lt + 4
      continue
    }
    if (isEscaped(text, lt)) {
      index = lt + 1
      continue
    }
    const tag = readTag(text, lt)
    if (!tag) {
      index = lt + 1
      continue
    }
    if (tag.closing && tag.name === name) {
      depth -= 1
      if (depth === 0) return tag.end
    } else if (!tag.closing && !tag.selfClosing && !VOID_TAGS.has(tag.name) && tag.name === name) {
      depth += 1
    }
    index = tag.end
  }
  return null
}

/**
 * 行内 HTML：平衡元素（含内容）与注释。
 *
 * 只认「开标签 + 同名闭合标签」成对的元素；void 元素（`<br>`、`<img …>`）与自闭合
 * （`<x/>`）单独成 span。开标签找不到闭合 → 不产出 span（源码可见）。
 * 行内代码里的 `<` 一律不认（与 Markdown 的行内代码优先级一致）。
 */
export function scanInlineHtml(text: string): InlineHtmlSpan[] {
  const spans: InlineHtmlSpan[] = []
  // 候选跳跃：`<` 与反引号之外的文本段用原生 indexOf 一次带过。逐字符版的地板
  // ~3.6ns/字符，1 万行文档每键 ~1.8ms（M0-38 探针实测）；本版语义与逐字符版
  // 逐位一致（候选处理顺序、转义、跳过位置都照旧）。
  let searchFrom = 0
  while (searchFrom < text.length) {
    const lt = text.indexOf('<', searchFrom)
    const tick = text.indexOf('`', searchFrom)
    if (lt < 0 && tick < 0) break
    const index = lt < 0 || (tick >= 0 && tick < lt) ? tick : lt
    if (text[index] === '`') {
      searchFrom = skipInlineCode(text, index)
      continue
    }
    if (isEscaped(text, index)) {
      searchFrom = index + 1
      continue
    }
    if (text.startsWith('<!--', index)) {
      const comment = readComment(text, index)
      if (!comment) {
        searchFrom = index + 4
        continue
      }
      spans.push({
        from: index,
        to: comment.to,
        raw: text.slice(index, comment.to),
        kind: 'comment',
      })
      searchFrom = comment.to
      continue
    }

    const tag = readTag(text, index)
    if (!tag || tag.closing) {
      searchFrom = index + 1
      continue
    }
    if (tag.selfClosing || VOID_TAGS.has(tag.name)) {
      spans.push({ from: index, to: tag.end, raw: text.slice(index, tag.end), kind: 'element' })
      searchFrom = tag.end
      continue
    }
    const to = findClosing(text, tag.end, tag.name)
    if (to == null) {
      searchFrom = tag.end
      continue
    }
    spans.push({ from: index, to, raw: text.slice(index, to), kind: 'element' })
    searchFrom = to
  }

  return spans
}

/** 只由注释组成的块（`<!-- a -->` 可多段，中间只有空白）：编辑期整块不渲染。 */
export function isHtmlCommentOnly(source: string): boolean {
  const trimmed = source.trim()
  if (!trimmed.startsWith('<!--')) return false
  let index = 0
  let comments = 0
  while (index < trimmed.length) {
    while (index < trimmed.length && /\s/.test(trimmed[index])) index += 1
    if (index >= trimmed.length) break
    if (!trimmed.startsWith('<!--', index)) return false
    const comment = readComment(trimmed, index)
    if (!comment) return false
    comments += 1
    index = comment.to
  }
  return comments > 0
}

/**
 * 等长遮罩（M0-27）：把 `text`（自文档偏移 `base` 起）里给定的不透明区间替换成空格。
 *
 * `mergeUnclosedHtml` 的两个调用方（parse.ts / scan.ts）各自从自己的解析树收集代码区
 * （行内代码、围栏/缩进代码）——**树说哪些区间不透明**，这里只做等长替换：偏移不变
 * （UTF-16 code unit），`htmlUnclosedTags` 只看到「真实的标签文本」。
 *
 * 前置条件：`ranges` 必须按文档序（`from` 升序）且互不相交——调用方从解析树 DFS
 * 收集，天然满足。乱序或相交行为未定义（拼接实现会破坏长度不变式），此处不设防
 * （Lead 2026-11-13 裁定：钉前置条件，不做内部排序去重）。区间允许越界，按
 * `[0, text.length]` 截断；前置条件下输出长度恒等于 `text.length`。
 */
export function maskCodeRegions(
  text: string,
  base: number,
  ranges: ReadonlyArray<{ readonly from: number; readonly to: number }>,
): string {
  let out = ''
  let cursor = 0
  for (const range of ranges) {
    const from = Math.max(range.from - base, 0)
    const to = Math.min(range.to - base, text.length)
    if (to <= Math.max(from, cursor)) continue
    out += text.slice(cursor, from) + ' '.repeat(to - from)
    cursor = to
  }
  return out + text.slice(cursor)
}

/** 标签平衡扫描结果：还没闭合的容器标签（小写、按出现顺序）。 */
export function htmlUnclosedTags(text: string): readonly string[] {
  const stack: string[] = []
  let index = 0
  while (index < text.length) {
    const lt = text.indexOf('<', index)
    if (lt < 0) break
    if (text.startsWith('<!--', lt)) {
      const comment = readComment(text, lt)
      index = comment ? comment.to : lt + 4
      continue
    }
    const tag = readTag(text, lt)
    if (!tag) {
      index = lt + 1
      continue
    }
    if (tag.selfClosing || VOID_TAGS.has(tag.name)) {
      index = tag.end
      continue
    }
    if (!tag.closing) {
      stack.push(tag.name)
    } else if (stack.length > 0) {
      const open = stack.lastIndexOf(tag.name)
      if (open >= 0) stack.length = open
    }
    index = tag.end
  }
  return stack
}
