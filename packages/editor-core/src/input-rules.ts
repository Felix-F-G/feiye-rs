/**
 * 输入规则（M0-12）：成对符号自动闭合 + 闭合符跳过。
 *
 * 只用 `EditorView.inputHandler`（CM6 公开 API），不拦 `beforeinput`、不改 DOM。
 * 规则本体是纯函数 `autoPairInput`：给它 state 与待插入文本，返回要派发的事务；
 * 返回 `null` 表示「这条输入不归我们管」，交回默认输入路径。
 *
 * 两条硬约束（票面）：不在代码里生效（围栏 / 行内代码内原样输入），
 * 不触发无限循环（一次输入最多推进一步，闭包不递归派发）。
 */
import type { EditorState, Extension } from '@codemirror/state'
import { syntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'

export interface InputRuleResult {
  readonly changes: { readonly from: number; readonly to: number; readonly insert: string }
  /** 事务派发后光标应落的位置。 */
  readonly cursor: number
  /**
   * M1-85：包裹场景保留选区（随插入整体右移一位；对称插入，方向不保留）。
   * 缺省 = 光标落在 `cursor`。
   */
  readonly selection?: { readonly anchor: number; readonly head: number }
}

/** 开符 → 闭符。只收 Markdown 里有语义的几种，`"` `'` 不碰。 */
const PAIRS: ReadonlyMap<string, string> = new Map([
  ['(', ')'],
  ['[', ']'],
  ['`', '`'],
  ['*', '*'],
  ['_', '_'],
])

/** 光标后已是同一个闭合符时直接跳过，不插第二个。 */
const CLOSERS: ReadonlySet<string> = new Set([')', ']', '`', '*', '_'])

/**
 * 这些符号在**行首**（光标前到行首只有空白）不自动闭合。
 *
 * `*` 是列表入口：`* ` 必须能开出无序列表，自动配成 `**` 会让它变成 `* *`。
 * `_` 不在行首闭合是同一口径（Typora 里 `_` 起头也不参与成对），保持一致更好记。
 * 句中输入 `**bold**` 不受影响。
 */
const LIST_START_MARKERS: ReadonlySet<string> = new Set(['*', '_'])

const CODE_NODES: ReadonlySet<string> = new Set([
  'InlineCode',
  'FencedCode',
  'CodeBlock',
  'CodeText',
  'CodeMark',
  'CodeInfo',
])

function inCode(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state)
  let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1)
  while (node) {
    if (CODE_NODES.has(node.name)) return true
    node = node.parent
  }
  return false
}

/** 光标前到本行开头只有空白（含空行）时为 true。 */
function atLineStart(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos)
  return /^[ \t]*$/.test(state.doc.sliceString(line.from, pos))
}

/**
 * 纯规则：`null` = 不接管；否则给出一处插入（`insert: ''` 即跳过闭合符）。
 *
 * 有选区（`from !== to`）仅 `*` 包裹接管（M1-85：选中文字敲 `*` 得 `*选区*`，
 * 选区保持在内）；其余配对符不接管——五标准键 `( [ { " '` 的包裹归 closeBrackets
 * （`autoclose.ts`），反引号两套都不接（原生替换选中文字）。包裹任一端落在
 * 代码里（inCode(from) || inCode(to)）也不接管：代码内不生成强调标记。
 */
export function autoPairInput(
  state: EditorState,
  from: number,
  to: number,
  text: string,
): InputRuleResult | null {
  if (from !== to) {
    if (text !== '*' || inCode(state, from) || inCode(state, to)) return null
    return {
      changes: { from, to, insert: '*' + state.doc.sliceString(from, to) + '*' },
      cursor: to + 1,
      selection: { anchor: from + 1, head: to + 1 },
    }
  }
  if (text.length !== 1) return null
  if (inCode(state, from)) return null

  const next = state.doc.sliceString(from, from + 1)
  if (next === text && CLOSERS.has(text)) {
    return { changes: { from, to, insert: '' }, cursor: from + 1 }
  }

  if (LIST_START_MARKERS.has(text) && atLineStart(state, from)) return null

  const closing = PAIRS.get(text)
  if (!closing) return null
  return { changes: { from, to, insert: text + closing }, cursor: from + 1 }
}

/** 挂进视图的输入规则扩展。 */
export function autoPairExtension(): Extension {
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (view.state.readOnly) return false
    const result = autoPairInput(view.state, from, to, text)
    if (result) {
      view.dispatch({
        changes: result.changes,
        selection: result.selection ?? { anchor: result.cursor },
        userEvent: 'input.type',
      })
      return true
    }
    // M1-85：closeBrackets（autoclose.ts）入链后的硬约束执行点。autoPair 拥有的
    // 五个字符在代码里必须「原样落下」——纯规则 declining（null/false）会把输入
    // 漏给链上后来的 closeBrackets，它没有 inCode 守卫，会在代码里配对。这里吞下
    // 输入派发单字符插入，行为与 closeBrackets 入链前的原生路径完全一致。
    if (
      from !== to ||
      text.length !== 1 ||
      !PAIRS.has(text) ||
      !inCode(view.state, from)
    ) {
      return false
    }
    view.dispatch({
      changes: { from, to, insert: text },
      selection: { anchor: from + 1 },
      userEvent: 'input.type',
    })
    return true
  })
}
