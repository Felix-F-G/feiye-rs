/**
 * `==高亮==` 行内高亮扩展（M1-9 / ADR-0010）。
 *
 * remark 侧三件套打包为 unified 插件 `remarkHighlight`：micromark 语法扩展 +
 * from-markdown AST 扩展 + to-markdown 序列化扩展（export 侧消费）。
 * 语义结构与 `==` 固定双符判定参照上游实物（MIT）：micromark-extension-gfm-strikethrough@2.1.0、
 * mdast-util-gfm-strikethrough@2.0.1。
 *
 * **零新增运行时依赖（ADR-0010 口径 b）**：micromark-util-* 是 remark-parse 的传递依赖，
 * pnpm 严格隔离下本包不可 import，加声明即新增依赖。故内联等价实现——常量与判定语义
 * 照 micromark-util-symbol@2.0.1、micromark-util-classify-character@2.0.1、
 * micromark-util-resolve-all@2.0.1、micromark-util-character@2.x 实物抄录（unicode 类
 * 即原生 property escape 正则）。
 */
import type { Data, PhrasingContent } from 'mdast'
import {
  CODE_EOF,
  TYPE_CHARACTER_ESCAPE,
  TYPE_DATA,
  isLineEndingOrSpace,
  isUnicodeWhitespace,
  type FromCompileContext,
  type FromMarkdownExtension,
  type MdCode,
  type MdConstruct,
  type MdEffects,
  type MdEvent,
  type MdExtension,
  type MdPosition,
  type MdToken,
  type State,
  type TokenizerThis,
  type UnifiedThis,
} from './micromark-shim'

// ---------------------------------------------------------------------------
// 本扩展专属常量（micromark-util-symbol@2.0.1 实物值）与判定
// ---------------------------------------------------------------------------

/** codes.equalSign：`=` 的字符码。 */
const CODE_EQUAL_SIGN = 61
/** constants.characterGroupWhitespace。 */
const GROUP_WHITESPACE = 1
/** constants.characterGroupPunctuation == constants.attentionSideAfter。 */
const GROUP_PUNCTUATION = 2

/** unicodePunctuation（micromark-util-character@2.x：/\p{P}|\p{S}/u）。 */
function isUnicodePunctuation(code: MdCode): boolean {
  return code !== null && code > -1 && /\p{P}|\p{S}/u.test(String.fromCodePoint(code))
}

/**
 * micromark-util-classify-character 实物语义：eof 与行尾/空格/unicode 空白 →
 * whitespace；unicode 标点/符号 → punctuation；其余 → undefined。
 */
function classifyCharacter(code: MdCode): number | undefined {
  if (code === CODE_EOF || isLineEndingOrSpace(code) || isUnicodeWhitespace(code)) {
    return GROUP_WHITESPACE
  }
  if (isUnicodePunctuation(code)) {
    return GROUP_PUNCTUATION
  }
  return undefined
}

/** micromark-util-resolve-all@2.0.1 实物语义。 */
function resolveAllMd(
  constructs: readonly MdConstruct[],
  events: MdEvent[],
  context: unknown,
): MdEvent[] {
  const called: ((events: MdEvent[], context: unknown) => MdEvent[])[] = []
  let index = -1
  while (++index < constructs.length) {
    const resolve = constructs[index].resolveAll
    if (resolve && !called.includes(resolve)) {
      events = resolve(events, context)
      called.push(resolve)
    }
  }
  return events
}

// ---------------------------------------------------------------------------
// micromark 语法扩展（结构与 micromark-extension-gfm-strikethrough@2.1.0 同构，`==` 固定双符）
// ---------------------------------------------------------------------------

interface HighlightContext {
  parser: { constructs: { insideSpan: { null: MdConstruct[] | undefined } | undefined } }
}

function highlightTokenizer(this: TokenizerThis, effects: MdEffects, ok: State, nok: State): State {
  const previous = this.previous
  const events = this.events
  let size = 0

  return start

  function start(code: MdCode): State {
    if (code !== CODE_EQUAL_SIGN) return nok(code)
    // 前一字符也是 `=`（即三连以上的开头）且不是转义产物：交给上一段处理。
    if (previous === CODE_EQUAL_SIGN && events[events.length - 1]![1].type !== TYPE_CHARACTER_ESCAPE) {
      return nok(code)
    }
    effects.enter('highlightSequenceTemporary')
    return more(code)
  }

  function more(code: MdCode): State {
    const before = classifyCharacter(previous)

    if (code === CODE_EQUAL_SIGN) {
      // 固定双符：第三个 `=` 使本段作废（`====` 不误染）。
      if (size > 1) return nok(code)
      effects.consume(code)
      size++
      return more
    }

    if (size < 2) return nok(code)
    const token = effects.exit('highlightSequenceTemporary')
    const after = classifyCharacter(code)
    // flanking 判定照 strikethrough 实物（attention 规则）。
    token._open = !after || (after === GROUP_PUNCTUATION && Boolean(before))
    token._close = !before || (before === GROUP_PUNCTUATION && Boolean(after))
    return ok(code)
  }
}

function resolveAllHighlight(events: MdEvent[], context: unknown): MdEvent[] {
  let index = -1

  while (++index < events.length) {
    if (
      events[index]![0] === 'enter' &&
      events[index]![1].type === 'highlightSequenceTemporary' &&
      events[index]![1]._close
    ) {
      let open = index

      while (open--) {
        if (
          events[open]![0] === 'exit' &&
          events[open]![1].type === 'highlightSequenceTemporary' &&
          events[open]![1]._open
        ) {
          events[index]![1].type = 'highlightSequence'
          events[open]![1].type = 'highlightSequence'

          const highlight: MdToken = {
            type: 'highlight',
            start: { ...events[open]![1].start },
            end: { ...events[index]![1].end },
          }
          const text: MdToken = {
            type: 'highlightText',
            start: { ...events[open]![1].end },
            end: { ...events[index]![1].start },
          }

          const nextEvents: MdEvent[] = [
            ['enter', highlight, context],
            ['enter', events[open]![1], context],
            ['exit', events[open]![1], context],
            ['enter', text, context],
          ]

          const ctx = context as HighlightContext
          const insideSpan = ctx.parser.constructs.insideSpan?.null

          if (insideSpan) {
            const middle = resolveAllMd(insideSpan, events.slice(open + 1, index), context)
            nextEvents.splice(nextEvents.length, 0, ...middle)
          }

          nextEvents.splice(nextEvents.length, 0, [
            'exit',
            text,
            context,
          ], ['enter', events[index]![1], context], ['exit', events[index]![1], context], [
            'exit',
            highlight,
            context,
          ])

          events.splice(open - 1, index - open + 3, ...nextEvents)

          index = open + nextEvents.length - 2
          break
        }
      }
    }
  }

  index = -1

  // 未配对的 sequence 降级为普通文本（data）。
  while (++index < events.length) {
    if (events[index]![1].type === 'highlightSequenceTemporary') {
      events[index]![1].type = TYPE_DATA
    }
  }

  return events
}

const micromarkHighlight: MdExtension = {
  text: { [CODE_EQUAL_SIGN]: { name: 'highlight', tokenize: highlightTokenizer, resolveAll: resolveAllHighlight } },
  insideSpan: { null: [{ name: 'highlight', tokenize: highlightTokenizer, resolveAll: resolveAllHighlight }] },
  attentionMarkers: { null: [CODE_EQUAL_SIGN] },
}

// ---------------------------------------------------------------------------
// from-markdown AST 扩展（结构与 mdast-util-gfm-strikethrough@2.0.1 同构）
// ---------------------------------------------------------------------------

function highlightFromMarkdown(): FromMarkdownExtension {
  return {
    canContainEols: ['highlight'],
    enter: {
      highlight(this: FromCompileContext, token: MdToken) {
        // data.hName 由 from 侧带上（ADR-0010 契约）：AST 快照自带，
        // mdast→hast 转换原生产出 `<mark>`，export 侧零特殊处理。
        this.enter(
          { type: 'highlight', children: [], position: undefined, data: { hName: 'mark' } },
          token,
        )
      },
    },
    exit: {
      highlight(this: FromCompileContext, token: MdToken) {
        this.exit(token)
      },
    },
  }
}

// ---------------------------------------------------------------------------
// to-markdown 序列化扩展（export 侧消费；本包不跑 stringify）
// ---------------------------------------------------------------------------

export interface Highlight {
  type: 'highlight'
  children: PhrasingContent[]
  data?: Data | undefined
  position?: MdPosition | undefined
}

interface ToTracker {
  move(text: string): string
  current(): { before: string; after: string }
}

interface ToState {
  createTracker(info: unknown): ToTracker
  enter(type: string): () => void
  containerPhrasing(node: Highlight, context: { before: string; after: string }): string
  stack: string[]
}

interface ToMarkdownExtension {
  handlers?: Record<string, ((node: Highlight, parent: unknown, state: ToState, info: unknown) => string) & { peek?: () => string }> | undefined
  unsafe?:
    | {
        character: string
        inConstruct: string | string[]
        notInConstruct?: string | string[] | undefined
      }[]
    | undefined
}

/** mdast-util-gfm-strikethrough 同款：这些 construct 内的 `=` 需转义防混淆。 */
const constructsWithoutHighlight = [
  'autolink',
  'destinationLiteral',
  'destinationRaw',
  'reference',
  'titleQuote',
  'titleApostrophe',
]

function handleHighlight(node: Highlight, _parent: unknown, state: ToState, info: unknown): string {
  const tracker = state.createTracker(info)
  const exit = state.enter('highlight')
  let value = tracker.move('==')
  value += state.containerPhrasing(node, {
    ...tracker.current(),
    before: value,
    after: '=',
  })
  value += tracker.move('==')
  exit()
  return value
}

function highlightToMarkdown(): ToMarkdownExtension {
  return {
    handlers: { highlight: handleHighlight },
    unsafe: [
      {
        character: '=',
        inConstruct: 'phrasing',
        notInConstruct: constructsWithoutHighlight,
      },
    ],
  }
}

// ---------------------------------------------------------------------------
// unified 插件打包（remark-gfm 同款 this.data() push 分发）
// ---------------------------------------------------------------------------

/**
 * unified 插件：`==高亮==` 行内高亮。
 *
 * 必须走 `this.data()` push（remark-gfm 同款）：unified 不 merge factory 返回对象的
 * `data` 字段，返回值形状挂不上 remark-parse 的运行时读取。
 *
 * parse 侧 `unified().use(remarkHighlight)`；export 侧的 remark-stringify 管线同样
 * `use` 本插件即可获得 to-markdown 序列化（round-trip 不丢 `==`）。
 */
export function remarkHighlight(this: UnifiedThis): void {
  const data = this.data() as Record<string, unknown[]>
  ;(data.micromarkExtensions ||= []).push(micromarkHighlight)
  ;(data.fromMarkdownExtensions ||= []).push(highlightFromMarkdown())
  ;(data.toMarkdownExtensions ||= []).push(highlightToMarkdown())
}

// mdast 4 官方注册机制：自定义节点声明合并进两个 content map（@types/mdast :264/:277）。
declare module 'mdast' {
  /** ADR-0010 跨包契约：`data.hName: 'mark'` 由本包定形、export 侧消费，类型面在此单源。 */
  interface Data {
    hName?: string | undefined
  }
  interface RootContentMap {
    highlight: Highlight
  }
  interface PhrasingContentMap {
    highlight: Highlight
  }
}
