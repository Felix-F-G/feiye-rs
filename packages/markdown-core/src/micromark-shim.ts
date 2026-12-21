/**
 * 内联的 micromark 生态「类型面 + 字符判定」薄片（highlight／supersub 共用）。
 *
 * **零新增运行时依赖（ADR-0010 口径 b）**：`micromark-util-*` 是 remark-parse 的传递
 * 依赖，pnpm 严格隔离下本包不可 import，加声明即新增依赖。故此处内联等价物——常量与
 * 判定语义照 `micromark-util-symbol@2.0.1`、`micromark-util-character@2.x` 实物抄录
 * （unicode 类即原生 property escape 正则）。类型面照 `micromark-util-types` 的最小
 * 子集，够本包的 tokenizer 与 from-markdown 扩展用即可。
 */
// ---------------------------------------------------------------------------
// 常量（micromark-util-symbol@2.0.1 实物值）
// ---------------------------------------------------------------------------

/** codes.carriageReturn（虚拟码）。 */
export const CODE_CR = -5
/** codes.lineFeed（虚拟码）。 */
export const CODE_LF = -4
/** codes.carriageReturnLineFeed（虚拟码）。 */
export const CODE_CRLF = -3
/** codes.space。 */
export const CODE_SPACE = 32
/** codes.eof。 */
export const CODE_EOF = null
/** types.data。 */
export const TYPE_DATA = 'data'
/** types.characterEscape。 */
export const TYPE_CHARACTER_ESCAPE = 'characterEscape'

// ---------------------------------------------------------------------------
// 字符判定（micromark-util-character 实物语义）
// ---------------------------------------------------------------------------

export type MdCode = number | null

/** micromark-util-character 的 regexCheck 实物语义。 */
function regexCheck(regex: RegExp): (code: MdCode) => boolean {
  return (code) => code !== null && code > -1 && regex.test(String.fromCodePoint(code))
}

/** unicodeWhitespace（micromark-util-character@2.x：/\s/）。 */
export const isUnicodeWhitespace = regexCheck(/\s/)

/** markdownLineEndingOrSpace：CR / LF / CRLF（虚拟码）或空格。 */
export function isLineEndingOrSpace(code: MdCode): boolean {
  return code === CODE_CR || code === CODE_LF || code === CODE_CRLF || code === CODE_SPACE
}

// ---------------------------------------------------------------------------
// micromark 事件最小类型面（micromark-util-types 未声明，本模块局部定义）
// ---------------------------------------------------------------------------

export interface MdToken {
  type: string
  start: { line: number; column: number; offset: number }
  end: { line: number; column: number; offset: number }
  /** attention 判定临时标记（resolveAll 消费）。 */
  _open?: boolean | undefined
  _close?: boolean | undefined
}

export type MdEvent = ['enter' | 'exit', MdToken, unknown]

export interface TokenizerThis {
  previous: MdCode
  events: MdEvent[]
}

export interface MdEffects {
  enter(type: string): MdToken
  exit(type: string): MdToken
  consume(code: MdCode): void
}

export type State = (code: MdCode) => State

export interface MdConstruct {
  name?: string | undefined
  tokenize?: ((this: TokenizerThis, effects: MdEffects, ok: State, nok: State) => State) | undefined
  resolveAll?: ((events: MdEvent[], context: unknown) => MdEvent[]) | undefined
}

export interface MdExtension {
  text?: Record<number, MdConstruct> | undefined
  insideSpan?: Record<'null', MdConstruct[]> | undefined
  attentionMarkers?: Record<'null', number[]> | undefined
}

// ---------------------------------------------------------------------------
// from-markdown / unified 扩展最小类型面
// ---------------------------------------------------------------------------

export interface FromCompileContext {
  enter(node: Record<string, unknown>, token: MdToken): unknown
  exit(token: MdToken): unknown
}

export interface FromMarkdownExtension {
  canContainEols?: string[] | undefined
  enter?: Record<string, (this: FromCompileContext, token: MdToken) => void> | undefined
  exit?: Record<string, (this: FromCompileContext, token: MdToken) => void> | undefined
}

/** unified processor 的 data 访问最小面（unified 未声明 import）。 */
export interface UnifiedThis {
  data(field?: string): unknown
}

// ---------------------------------------------------------------------------
// unist position 的本地结构等价（@types/unist 不在本包依赖面，结构兼容 mdast）
// ---------------------------------------------------------------------------

/** unist Point 的本地结构等价。 */
export interface MdPoint {
  line: number
  column: number
  offset?: number | undefined
}

/** unist Position 的本地结构等价。 */
export interface MdPosition {
  start: MdPoint
  end: MdPoint
}
