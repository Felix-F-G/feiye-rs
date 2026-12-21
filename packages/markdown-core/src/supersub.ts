/**
 * `^上标^`／`~下标~` 行内扩展（M1-287）：micromark 语法 + from-markdown AST。
 *
 * 语义与 editor-core 的 Lezer 扩展（`packages/editor-core/src/supersub.ts`）逐条同源：
 * - 单字符定界符；内容不得含空白／换行；空内容不算；跨行不配对；
 * - **不做嵌套**：定界符内整段按字面收进节点（`^**x**^` 的内容就是 `**x**`），
 *   与 Lezer 侧「整段消费、只留定界符与转义子节点」一致；
 * - `~~` 永远归 GFM 删除线：本扩展在扫描中遇到同符 run 立即整段作废，
 *   绝不把 `~~` 拆成两个下标（`~a~~b~~c~` → 字面 `~a` + 删除线 `b` + 字面 `c~`，
 *   前提是 remark-gfm 走 `singleTilde: false`，见 parse.ts 的装配注释）；
 * - `[^1]` 脚注引用里的 `^` 不开上标；`$…$` 由 remark-math 先行吞掉，本扩展进不去；
 * - 转义 `\^`／`\~` 出字面；内容里的 `\` 按 characterEscape 事件落值。
 *
 * AST 节点自带 `data.hName: 'sup' | 'sub'`（ADR-0010 同款契约）：导出侧按 hName
 * 直接出原生 `<sup>`／`<sub>`，本票不走行内 HTML、不扩 sanitizer。
 */
import type { Data, PhrasingContent } from 'mdast'
import {
  isLineEndingOrSpace,
  isUnicodeWhitespace,
  type FromCompileContext,
  type FromMarkdownExtension,
  type MdCode,
  type MdConstruct,
  type MdExtension,
  type MdEvent,
  type MdPosition,
  type MdToken,
  type State,
  type TokenizerThis,
  type UnifiedThis,
} from './micromark-shim'

/** codes.caret。 */
const CODE_CARET = 94
/** codes.tilde。 */
const CODE_TILDE = 126
/** codes.leftSquareBracket。 */
const CODE_OPEN_BRACKET = 91
/** codes.backslash。 */
const CODE_BACKSLASH = 92
/** types.data。 */
const TYPE_DATA = 'data'
/** types.characterEscape。 */
const TYPE_CHARACTER_ESCAPE = 'characterEscape'
/** types.characterEscapeValue。 */
const TYPE_CHARACTER_ESCAPE_VALUE = 'characterEscapeValue'

interface SupersubSpec {
  readonly marker: number
  readonly node: 'superscript' | 'subscript'
  readonly mark: string
}

const SUPERSCRIPT_SPEC: SupersubSpec = { marker: CODE_CARET, node: 'superscript', mark: 'SuperscriptMark' }
const SUBSCRIPT_SPEC: SupersubSpec = { marker: CODE_TILDE, node: 'subscript', mark: 'SubscriptMark' }

/**
 * 单字符定界符 tokenizer（`~` 与 `^` 共用）。
 *
 * 关键判定都在 `start`／`afterCloser`：
 * - `previous === marker` → 这是 `~~`／`^^` run 的右半，不开；
 * - 内容里遇到 marker 先消费再看来者：又是一个 marker 就整段 `nok`（run 留给 GFM），
 *   否则才是合法闭合。`nok` 会回滚本次构造的全部事件与游标，字面保住。
 */
function supersubTokenizer(spec: SupersubSpec): MdConstruct {
  return {
    name: spec.node,
    tokenize(this: TokenizerThis, effects, ok, nok): State {
      const previous = this.previous
      const events: MdEvent[] = this.events
      const marker = spec.marker
      /** 前一字符是转义产物（`\~`／`\^`）时为真：此时它不算 run 的一半、也不算脚注 `[`。 */
      const previousIsEscape =
        events.length > 0 && events[events.length - 1]![1].type === TYPE_CHARACTER_ESCAPE

      return start

      function start(code: MdCode): State {
        if (code !== marker) return nok(code)
        // run 的右半（`~~` 的第二枚）：左侧同符不是转义产物时才作数。
        if (previous === marker && !previousIsEscape) return nok(code)
        // 脚注引用 `[^1]`：`^` 紧跟未转义的 `[` 时不开上标（与 Lezer 侧同判）。
        if (marker === CODE_CARET && previous === CODE_OPEN_BRACKET && !previousIsEscape) {
          return nok(code)
        }
        effects.enter(spec.node)
        effects.enter(spec.mark)
        effects.consume(code)
        effects.exit(spec.mark)
        return contentStart
      }

      /** 至少一个内容字符：空内容 `^^`／`~~` 不算。 */
      function contentStart(code: MdCode): State {
        if (code === null || isLineEndingOrSpace(code) || isUnicodeWhitespace(code)) {
          return nok(code)
        }
        if (code === marker) return nok(code)
        if (code === CODE_BACKSLASH) {
          effects.enter(TYPE_CHARACTER_ESCAPE)
          effects.consume(code)
          return escapeValue
        }
        effects.enter(TYPE_DATA)
        effects.consume(code)
        effects.exit(TYPE_DATA)
        return content
      }

      function content(code: MdCode): State {
        if (code === null || isLineEndingOrSpace(code) || isUnicodeWhitespace(code)) {
          return nok(code)
        }
        if (code === marker) {
          effects.enter(spec.mark)
          effects.consume(code)
          return afterCloser
        }
        if (code === CODE_BACKSLASH) {
          effects.enter(TYPE_CHARACTER_ESCAPE)
          effects.consume(code)
          return escapeValue
        }
        effects.enter(TYPE_DATA)
        effects.consume(code)
        effects.exit(TYPE_DATA)
        return content
      }

      function afterCloser(code: MdCode): State {
        // 闭合符紧邻同符 ⇒ 这一对是 `~~`／`^^` run 的一半，整段作废。
        if (code === marker) return nok(code)
        effects.exit(spec.mark)
        effects.exit(spec.node)
        return ok(code)
      }

      function escapeValue(code: MdCode): State {
        if (code === null || isLineEndingOrSpace(code)) return nok(code)
        effects.enter(TYPE_CHARACTER_ESCAPE_VALUE)
        effects.consume(code)
        effects.exit(TYPE_CHARACTER_ESCAPE_VALUE)
        effects.exit(TYPE_CHARACTER_ESCAPE)
        return content
      }
    },
  }
}

const micromarkSupersub: MdExtension = {
  text: {
    [CODE_CARET]: supersubTokenizer(SUPERSCRIPT_SPEC),
    [CODE_TILDE]: supersubTokenizer(SUBSCRIPT_SPEC),
  },
}

// ---------------------------------------------------------------------------
// from-markdown AST 扩展
// ---------------------------------------------------------------------------

function enterSupersub(
  this: FromCompileContext,
  type: 'superscript' | 'subscript',
  hName: 'sup' | 'sub',
  token: MdToken,
): void {
  this.enter({ type, children: [], position: undefined, data: { hName } }, token)
}

function supersubFromMarkdown(): FromMarkdownExtension {
  return {
    enter: {
      superscript(this: FromCompileContext, token: MdToken) {
        enterSupersub.call(this, 'superscript', 'sup', token)
      },
      subscript(this: FromCompileContext, token: MdToken) {
        enterSupersub.call(this, 'subscript', 'sub', token)
      },
    },
    exit: {
      superscript(this: FromCompileContext, token: MdToken) {
        this.exit(token)
      },
      subscript(this: FromCompileContext, token: MdToken) {
        this.exit(token)
      },
    },
  }
}

// ---------------------------------------------------------------------------
// unified 插件（remark-gfm 同款 this.data() push 分发）
// ---------------------------------------------------------------------------

/**
 * unified 插件：`^上标^`／`~下标~`。
 *
 * **必须排在 remarkGfm 之后注册**：micromark 合并扩展时把后注册的 `text[code]`
 * 构造前置，本扩展才在 `~` 上先试；`~~` 由自身 run 守卫让回删除线。配套口径是
 * remark-gfm 的 `singleTilde: false`（`~x~` 归下标），见 parse.ts 装配处注释。
 */
export function remarkSupersub(this: UnifiedThis): void {
  const data = this.data() as Record<string, unknown[]>
  ;(data.micromarkExtensions ||= []).push(micromarkSupersub)
  ;(data.fromMarkdownExtensions ||= []).push(supersubFromMarkdown())
}

// ---------------------------------------------------------------------------
// mdast 类型面
// ---------------------------------------------------------------------------

export interface Superscript {
  type: 'superscript'
  children: PhrasingContent[]
  data?: Data | undefined
  position?: MdPosition | undefined
}

export interface Subscript {
  type: 'subscript'
  children: PhrasingContent[]
  data?: Data | undefined
  position?: MdPosition | undefined
}

declare module 'mdast' {
  interface RootContentMap {
    superscript: Superscript
    subscript: Subscript
  }
  interface PhrasingContentMap {
    superscript: Superscript
    subscript: Subscript
  }
}
