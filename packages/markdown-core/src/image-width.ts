/**
 * `![alt](src =W)` 图片宽度语法（M1-239 第一段：markdown-core 宽度面）。
 *
 * 为什么是 parse 后拼接而不是 micromark 扩展（探针实证）：CommonMark 的 dest 之后
 * 只认引号 title（`"=300"` 才产 image），裸 `=W` 让整个构造失败成纯 text；而 title
 * 解析在 micromark 内部是 factory 函数，construct 层不可注入。所以与 `mergeUnclosedHtml`
 * 同层：parse 之后把 text 节点里完整匹配 `![alt](dest =W)` 的源切片拼成真 `Image`
 * 节点，url/alt 解码口径对齐 micromark（去反斜杠转义＋解完整字符引用，残缺保留源码）。
 *
 * 只加不删（不误伤红线）：没有合法 `=W` 后缀的失败构造一律不碰（维持原 text）；
 * 已原生解析的 image 一律不碰——`img.png?v=5` 的查询串、`"=5"` 形式 title 都不是
 * 本语法。`WxH`、百分比、负数、`=W "title"` 一律不匹配。
 *
 * 已知限界（钉在 image-width.test.ts）：label 含行内构造（emphasis/code）、以及
 * angle dest 与行内 HTML 标签同形（探针：`<b c.png>` 就是合法的 `<b …>` 标签写法）
 * 时，失败构造已被 micromark 回退撕成多个节点，跨节点不重扫，该形态保持原样
 * （与今日行为一致）；`parseFragmentWithReferences` 的 literalText 还原文本同样不重扫。
 * serializeImage 因此把 url 空白一律 %20 化（探针：micromark 对 `%20` 原样透传、
 * 不二次解码），保证产物总能被本模块再识别。
 *
 * data 契约：`image.data.mdImageWidth = { width, attrFrom, attrTo }`——width 是 px 数
 * （等比缩放只持久化这一个量）；attrFrom/attrTo 是 `=W` 记号（含 `=`、不含前导空白）
 * 在**本次 parse 输入源**里的半开区间，与 node.position 同一坐标系（parseDocument＝
 * 文档绝对、parseFragment＝片段、表格 cell 重解析＝拼接文档），写回方按各自坐标基
 * 换算后做事务级替换。`Data` 是空接口（@types/unist 无索引签名），写入经白名单形状
 * cast（与 `mdFootnoteIndex` 同一先例），消费方一律走 `imageWidthOf`。
 */
import type { Image, Nodes, Root, Text } from 'mdast'
import type { Point } from 'unist'

import { decodeCharacterReference } from './char-ref'

/** 宽度记号：`=` + 非负整数或小数（sticky，锚定 lastIndex）。 */
const WIDTH = /=[0-9]+(?:\.[0-9]+)?/y
/** 完整字符引用形状（命名/十进制/十六进制），与 char-ref.ts 同一口径。 */
const REFERENCE = /&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/y
/** CommonMark 反斜杠转义只认 ASCII 标点。 */
const ASCII_PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/

/** `=W` 记号的源区间与宽度值；attrFrom/attrTo 与 node.position 同一坐标系。 */
export interface ImageWidthAttr {
  /** 宽度（px）；等比缩放只持久化这一个量。 */
  width: number
  /** `=` 的偏移（含）。 */
  attrFrom: number
  /** 末位数字之后的偏移（不含）。 */
  attrTo: number
}

interface WidthMatch {
  /** 构造在 text 源切片内的起点（`!` 处）。 */
  start: number
  /** 构造终点（`)` 之后，切片内）。 */
  end: number
  url: string
  alt: string
  width: number
  /** `=W` 记号区间（切片内；调用方加基偏移换算绝对）。 */
  attrFrom: number
  attrTo: number
}

/**
 * 在 text 源切片的 `bang` 处（`![`）尝试匹配 `![label](dest =W)`。
 *
 * 语法判定比 CommonMark 收紧处均为「不发明新形态」：label 允许嵌套 `[` 与反斜杠
 * 转义、允许跨行；`]` 后必须紧邻 `(`；dest 走 bare（平衡括号、不吃空白）或 angle
 * （`<...>`，不许换行）；dest 与 `=W` 之间只认行内空白，`=W` 之后到 `)` 也只认
 * 行内空白——夹别的字符（`x50`、`%`、`"t"`）整体不匹配、留在 text。
 */
function matchImageWidth(s: string, bang: number): WidthMatch | null {
  let i = bang + 2
  let depth = 1
  while (i < s.length) {
    const ch = s[i]!
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '[') {
      depth += 1
    } else if (ch === ']') {
      depth -= 1
      if (depth === 0) break
    }
    i += 1
  }
  if (depth !== 0 || i >= s.length) return null
  const labelEnd = i
  if (s[labelEnd + 1] !== '(') return null

  const destStart = labelEnd + 2
  let k = destStart
  let urlRaw: string
  if (s[k] === '<') {
    const contentStart = k + 1
    k = contentStart
    while (k < s.length && s[k] !== '>') {
      if (s[k] === '\\') {
        k += 2
        continue
      }
      if (s[k] === '\n') return null
      k += 1
    }
    if (s[k] !== '>') return null
    urlRaw = s.slice(contentStart, k)
    k += 1
  } else {
    const contentStart = k
    let parenDepth = 0
    while (k < s.length) {
      const ch = s[k]!
      if (ch === '\\') {
        k += 2
        continue
      }
      if (ch === '(') {
        parenDepth += 1
      } else if (ch === ')') {
        if (parenDepth === 0) break
        parenDepth -= 1
      } else if (ch === ' ' || ch === '\t' || ch === '\n') {
        break
      }
      k += 1
    }
    if (parenDepth !== 0 || k >= s.length) return null
    urlRaw = s.slice(contentStart, k)
  }

  while (s[k] === ' ' || s[k] === '\t') k += 1
  WIDTH.lastIndex = k
  const width = WIDTH.exec(s)
  if (!width) return null
  const attrFrom = k
  let close = k + width[0].length
  while (s[close] === ' ' || s[close] === '\t') close += 1
  if (s[close] !== ')') return null

  return {
    start: bang,
    end: close + 1,
    url: decodeInline(urlRaw),
    alt: decodeInline(s.slice(bang + 2, labelEnd)),
    width: Number.parseFloat(width[0].slice(1)),
    attrFrom,
    attrTo: attrFrom + width[0].length,
  }
}

/**
 * 行内解码：去反斜杠转义（仅 ASCII 标点）＋解完整字符引用。与 micromark 对
 * dest/label 的解码同口径；残缺引用、未知命名实体保留源码。
 */
function decodeInline(raw: string): string {
  let out = ''
  let i = 0
  while (i < raw.length) {
    const ch = raw[i]!
    if (ch === '\\' && i + 1 < raw.length && ASCII_PUNCTUATION.test(raw[i + 1]!)) {
      out += raw[i + 1]!
      i += 2
      continue
    }
    if (ch === '&') {
      REFERENCE.lastIndex = i
      const ref = REFERENCE.exec(raw)
      if (ref) {
        out += decodeCharacterReference(ref[0]) ?? ref[0]
        i = REFERENCE.lastIndex
        continue
      }
    }
    out += ch
    i += 1
  }
  return out
}

/** 从 point 起跨过 text 的换行推进 line/column/offset（offset 逐字对齐是硬不变量）。 */
function advance(point: Point, text: string): Point {
  let line = point.line
  let column = point.column
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      line += 1
      column = 1
    } else {
      column += 1
    }
  }
  return { line, column, offset: point.offset! + text.length }
}

/**
 * 拼接一个 text 节点里的宽度图：返回替换节点序列（pre-text / Image / post-text…），
 * 无匹配返回 null。前后 text 的 value 用源切片（`literalText` 同口径：原样文本，
 * 含转义前形态），position 从原 text 起点逐段推进，保持与原文逐字对齐。
 */
function spliceTextNode(node: Text, source: string): Array<Text | Image> | null {
  const base = node.position?.start.offset
  const stop = node.position?.end.offset
  if (base == null || stop == null) return null
  const s = source.slice(base, stop)

  const matches: WidthMatch[] = []
  let i = 0
  while (i < s.length) {
    const ch = s[i]!
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '!' && s[i + 1] === '[') {
      const match = matchImageWidth(s, i)
      if (match) {
        matches.push(match)
        i = match.end
        continue
      }
    }
    i += 1
  }
  if (matches.length === 0) return null

  const out: Array<Text | Image> = []
  let point: Point = { ...node.position!.start }
  let cursor = 0
  for (const match of matches) {
    if (match.start > cursor) {
      const value = s.slice(cursor, match.start)
      const end = advance(point, value)
      out.push({ type: 'text', value, position: { start: point, end } })
      point = end
    }
    const end = advance(point, s.slice(match.start, match.end))
    const image: Image = {
      type: 'image',
      url: match.url,
      alt: match.alt,
      title: null,
      position: { start: point, end },
    }
    ;(image as { data?: Record<string, unknown> }).data = {
      mdImageWidth: {
        width: match.width,
        attrFrom: base + match.attrFrom,
        attrTo: base + match.attrTo,
      },
    }
    out.push(image)
    point = end
    cursor = match.end
  }
  if (cursor < s.length) {
    const value = s.slice(cursor)
    const end = advance(point, value)
    out.push({ type: 'text', value, position: { start: point, end } })
  }
  return out
}

function walk(children: Nodes[], source: string): void {
  for (let index = 0; index < children.length; index += 1) {
    const node = children[index]!
    if (node.type === 'text') {
      const replacement = spliceTextNode(node, source)
      if (replacement) {
        children.splice(index, 1, ...replacement)
        index += replacement.length - 1
      }
      continue
    }
    const kids = (node as { children?: Nodes[] }).children
    if (kids) walk(kids, source)
  }
}

/** 在整棵树上原位拼接宽度图；`parseDocument` 与 `parseFragment` 各调一次（唯一识别点）。 */
export function spliceImageWidths(root: Root, source: string): void {
  walk(root.children as Nodes[], source)
}

/**
 * 读 image 节点的宽度注记（Widgets 渲染面、editor-core 写回方的唯一读法）。
 * 形状不对（外来 data、旧快照）一律 null，不信任形状。
 */
export function imageWidthOf(node: { data?: unknown } | null | undefined): ImageWidthAttr | null {
  const data = node?.data
  if (typeof data !== 'object' || data === null) return null
  const attr = (data as Record<string, unknown>).mdImageWidth
  if (typeof attr !== 'object' || attr === null) return null
  const { width, attrFrom, attrTo } = attr as Record<string, unknown>
  if (typeof width !== 'number' || !Number.isFinite(width)) return null
  if (typeof attrFrom !== 'number' || typeof attrTo !== 'number') return null
  return { width, attrFrom, attrTo }
}

const LABEL_ESCAPES: ReadonlySet<string> = new Set(['\\', '[', ']'])
const BARE_DEST_ESCAPES: ReadonlySet<string> = new Set(['\\'])
const ANGLE_DEST_ESCAPES: ReadonlySet<string> = new Set(['\\', '<', '>'])

/**
 * Image 节点 → 原文形态源码：`![alt](url)` / `![alt](url =W)`。
 *
 * canonical 规则：url 里的空白一律 `%20` 等百分号编码（bare dest 承载空白的唯一
 * 可再识别形态；angle dest 含空格且与 HTML 标签同形时会被行内 HTML 回退撕开，
 * 见头注已知限界）；编码后仅 `<` `>` 或括号不平衡才走 angle 形式（内层转义
 * `\` `<` `>`，转义后的内容不再像标签），否则 bare 形式（只转义 `\`）。alt 转义
 * `\` `[` `]`；`&` 仅在构成完整引用形状时转 `\&`。不变量：`parse(serialize(x))`
 * 在 {url, alt, width} 上恒等——url 那维的「恒等」指再识别后的值（原空白已编码），
 * 含 alt 字面含 `&amp;` 的情形。width 省略 → 不带后缀（去宽度）。
 */
export function serializeImage(node: { alt?: string | null; url: string }, width?: number): string {
  const url = node.url.replace(/[ \t\n\v\f\r]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
  const dest = needsAngleForm(url)
    ? `<${escapeInline(url, ANGLE_DEST_ESCAPES)}>`
    : escapeInline(url, BARE_DEST_ESCAPES)
  const suffix = width == null ? '' : ` =${formatWidth(width)}`
  return `![${escapeInline(node.alt ?? '', LABEL_ESCAPES)}](${dest}${suffix})`
}

function needsAngleForm(url: string): boolean {
  if (/[<>]/.test(url)) return true
  let depth = 0
  for (const ch of url) {
    if (ch === '(') {
      depth += 1
    } else if (ch === ')') {
      depth -= 1
      if (depth < 0) return true
    }
  }
  return depth !== 0
}

/** 单遍逃逸：完整引用形状的 `&` 一律 `\&`（防二次解码），集合内字符前置 `\`。 */
function escapeInline(text: string, extra: ReadonlySet<string>): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const ch = text[i]!
    if (ch === '&') {
      REFERENCE.lastIndex = i
      const ref = REFERENCE.exec(text)
      if (ref) {
        out += `\\${ref[0]}`
        i = REFERENCE.lastIndex
        continue
      }
    }
    out += extra.has(ch) ? `\\${ch}` : ch
    i += 1
  }
  return out
}

function formatWidth(width: number): string {
  const text = String(width)
  return /^[0-9]+(?:\.[0-9]+)?$/.test(text) ? text : String(Math.round(width))
}
