/**
 * Markdown 格式命令注册表（M0-12）。
 *
 * 设计要点：**命令按名字登记、键位是数据**。外壳或设置页要改键时只传 `overrides`，
 * 不动命令实现——这是 Q9「快捷键可配」的 seam。命令本身是纯 CM6 `Command`：
 * 只读 `view.state`、只走 `view.dispatch`，不碰 DOM、不 import Electron/Node/widgets。
 *
 * 命令分区：行内格式（`format.*`）、块级（`block.*`）、列表缩进（`list.indent*`）。
 * Enter 续行不在注册表里——它绑定优先级更高，见 `shortcuts.ts`。
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection, Prec } from '@codemirror/state'
import type { EditorState, SelectionRange } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import type { Command } from '@codemirror/view'
import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { isHtmlCommentOnly } from '@md-studio/markdown-core'
import { PHYSICAL_CODES, currentKeymapPlatform, parseKeyName, resolveKey } from './keymap'
import type { ParsedKey } from './keymap'
import {
  INLINE_MARKUP_SPECS,
  applyFontFamilyInText,
  clearInlineMarks,
  insertLinkMarkup,
  selectFormatSpan,
  toggleInlineMarkup,
  type InlineMarkupCommand,
  type WrapMarkupOptions,
} from './inline-format'
import { pastePlainText } from './paste-plain'
import { parseDocument, parseMarkdownTree } from './scan'

/** 列表缩进单位：与代码块一致，两个空格（不用 `\t`，Typora 同口径）。 */
export const LIST_INDENT = '  '

export interface EditorCommand {
  /** 稳定名字，Q9 的配置键；改动等于破坏配置，别重命名。 */
  readonly name: string
  /** 设置页展示用中文短名。 */
  readonly label: string
  /**
   * **win 列**（m1-295）：CM6 keymap 键位串，例如 `Ctrl-b`，一律 Ctrl 体系、不写 `Mod-`。
   * 语义与数值都是 Windows 1.10.1 现网逐字（改了就是 Windows 行为变更）。
   * 可缺省：菜单增补的命令允许暂无裁定键位（只走菜单路径，键盘路径 = 菜单内方向键+Enter），
   * 直达键另票排——键位是 Q9 的数据 seam，不在命令实现里长死。
   */
  readonly key?: string
  /**
   * **mac 列**（m1-295，scope §5.2／§5.3）：Typora 官方 macOS 表逐条照抄，CM6 写法
   * `Cmd-`＝Meta（Command）、`Alt-`＝Option、`Ctrl-`＝Control。`null`＝官方表无据、
   * 首版不绑（任务列表，§5.9-B）——显式留空，不是「忘了填」。缺省＝无键命令，
   * mac 侧同样无键。装配时按平台取一列（`commandRegistry()` 内 `resolveKey`），
   * 判断不散落到命令实现里。
   */
  readonly macKey?: string | null
  readonly run: Command
}

/** 按命令名覆盖键位；未知名字忽略（不让错字静默改键）。 */
export type KeyOverrides = Readonly<Record<string, string>>

export interface CommandRegistry {
  readonly commands: readonly EditorCommand[]
  keyFor(name: string): string | undefined
  keys(): readonly string[]
  keymap(): import('@codemirror/state').Extension
}

function lineStarts(state: EditorState): number[] {
  const starts: number[] = []
  for (const range of state.selection.ranges) {
    const first = state.doc.lineAt(range.from).number
    const last = state.doc.lineAt(range.to).number
    for (let number = first; number <= last; number += 1) {
      const from = state.doc.line(number).from
      if (!starts.includes(from)) starts.push(from)
    }
  }
  return starts.sort((a, b) => a - b)
}

interface LineChange {
  readonly from: number
  readonly to: number
  readonly insert: string
}

/**
 * 容器前缀（m1-293，L8 单点定义）：从行首起重复匹配的引用标记串。
 *
 * `> a` → `> `；`> > a` → `> > `；`  > a` → `  > `。只认引用标记——列表标记、
 * 标题、任务框都算「内容」，是命令要增删的对象，不是前缀。
 * 判定范围：本文件里所有需要「引用内按内容定位」的命令都走这一份实现（L9 seam）。
 */
const CONTAINER_PREFIX = /^(?:[ \t]*>[ \t]?)+/

/** 一行容器前缀的字符数（物理行首到内容之间）。 */
export function containerPrefixLength(line: string): number {
  return CONTAINER_PREFIX.exec(line)?.[0].length ?? 0
}

/**
 * 列表项标记（m1-304）：bullet 或 1–9 位序号，后接空白；前面最多 3 个空格缩进。
 *
 * 与容器前缀分开定义，是因为两者块级语义不同：引用标记是**外壳**（命令不碰），
 * 列表标记是**块级结构**（标题等块命令要落在它之后，而不是把它挤到后面）。
 */
const LIST_MARKER = /^[ \t]{0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/

/** 任务框，只在列表标记之后算数（CommonMark 里 `[ ] 甲` 单独一行不是任务项）。 */
const TASK_BOX = /^\[[ xX]\][ \t]+/

/**
 * 分隔线（`---`／`* * *`／`___` 及其变体）。
 *
 * 分隔线与「三枚列表标记串起来」同形（`- - -` 既是分隔线也能被读成三层列表项），
 * 块命令遇到它按**整块标记**处理——否则标题符号会被塞到最后一枚符号后面，把一条
 * 视觉分隔线写成一串列表。
 */
const THEMATIC_BREAK =
  /^[ \t]*(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/

/**
 * 一行「块标记」的字符数（m1-304）：容器前缀 ＋ 列表项标记 ＋ 任务框，可交替嵌套
 * （`> - > 甲`、`- > 甲` 都收敛到最后一段真正的内容上）。
 *
 * 与 `containerPrefixLength` 的分工：那个只剥引用（块命令里的「外壳」口径），
 * 这个是「这行的正文从第几列开始」——标题命令的落点用它。
 */
export function blockPrefixLength(line: string): number {
  if (THEMATIC_BREAK.test(line)) return 0
  let at = 0
  for (;;) {
    const rest = line.slice(at)
    const quote = CONTAINER_PREFIX.exec(rest)
    if (quote) {
      at += quote[0].length
      continue
    }
    const list = LIST_MARKER.exec(rest)
    if (!list) return at
    at += list[0].length
    const task = TASK_BOX.exec(line.slice(at))
    if (task) at += task[0].length
  }
}

interface LineContent {
  /** 物理行首。 */
  readonly lineFrom: number
  /** 容器前缀之后的第一个字符；无前缀时等于 `lineFrom`。 */
  readonly contentFrom: number
  /** 整行文本（含前缀）。 */
  readonly text: string
  /** 前缀之后的文本。 */
  readonly content: string
  /** 块标记（容器前缀＋列表项＋任务框）之后的第一个字符；行首无块标记时等于 `lineFrom`。 */
  readonly blockFrom: number
  /** 块标记之后的文本——命令要增删的「这行的正文」。 */
  readonly block: string
}

function lineContent(state: EditorState, lineFrom: number): LineContent {
  const text = state.doc.lineAt(lineFrom).text
  const prefixLength = containerPrefixLength(text)
  const blockLength = blockPrefixLength(text)
  return {
    lineFrom,
    contentFrom: lineFrom + prefixLength,
    text,
    content: text.slice(prefixLength),
    blockFrom: lineFrom + blockLength,
    block: text.slice(blockLength),
  }
}

function applyLineChanges(view: EditorView, changes: readonly LineChange[]): boolean {
  if (changes.length === 0) return true
  const spec = { changes: changes.map((change) => ({ ...change })) }
  // assoc = 1：光标停在插入的标记**之后**（空行上按列表键，光标要落在 `- ` 后面）。
  const tr = view.state.update(spec)
  view.dispatch({
    ...spec,
    selection: view.state.selection.map(tr.changes, 1),
    userEvent: 'input.format',
  })
  return true
}

/**
 * 用成对标记包裹选区（薄适配，m1-308）：判定在 `inline-format.ts` 的纯函数里写一份，
 * 两个调用面（CM6 命令／表格格内 textarea）共用；这里只把结果翻成 `view.dispatch`。
 *
 * 语义照旧：选中已被包裹时再按一次是**脱壳**；无选区插成对标记、光标居中；
 * 多 range 各自判一次，同一个事务落笔。
 */
export function wrapMarkup(
  before: string,
  after = before,
  options: WrapMarkupOptions = {},
): Command {
  return (view: EditorView) => {
    if (view.state.readOnly) return false
    const doc = view.state.doc.toString()
    const results = view.state.selection.ranges.map((range) =>
      toggleInlineMarkup(doc, range.from, range.to, before, after, options),
    )
    if (results.every((result) => !result.changed)) return false
    const spec = view.state.changeByRange((range) => {
      const result = toggleInlineMarkup(doc, range.from, range.to, before, after, options)
      if (!result.changed) return { range: EditorSelection.range(range.from, range.to) }
      return {
        changes: { from: result.editFrom, to: result.editTo, insert: result.insert },
        range: EditorSelection.range(result.from, result.to),
      }
    })
    view.dispatch(spec, { userEvent: 'input.format' })
    return true
  }
}

/**
 * R7-6 2.1.1 选区字体：`family` 非空＝给选区包/换 `<span style="font-family: 'X'">`；
 * 空串＝清除选区里的字体 span（留文字）。无选区且 `family` 非空＝插一对空 span、光标落中间。
 * 判定全在 `inline-format.ts` 的 `applyFontFamilyInText`（纯函数，单测直喂文本）。
 */
export function applyFontFamily(view: EditorView, family: string): boolean {
  if (view.state.readOnly) return false
  const doc = view.state.doc.toString()
  const results = view.state.selection.ranges.map((range) =>
    applyFontFamilyInText(doc, range.from, range.to, family),
  )
  if (results.every((result) => !result.changed)) return false
  const spec = view.state.changeByRange((range) => {
    const result = applyFontFamilyInText(doc, range.from, range.to, family)
    if (!result.changed) return { range: EditorSelection.range(range.from, range.to) }
    return {
      changes: { from: result.editFrom, to: result.editTo, insert: result.insert },
      range: EditorSelection.range(result.from, result.to),
    }
  })
  view.dispatch(spec, { userEvent: 'input.format' })
  return true
}

/** 选中文本进 `[]`，光标落到 `()` 里；无选区时插 `[]()`，光标在方括号内（判定在 `inline-format.ts`）。 */
export const insertLink: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const range = view.state.selection.main
  const result = insertLinkMarkup(view.state.doc.toString(), range.from, range.to)
  view.dispatch({
    changes: { from: result.editFrom, to: result.editTo, insert: result.insert },
    selection: { anchor: result.from },
    userEvent: 'input.format',
  })
  return true
}

/** 图片语法：无选区插 `![]()`，有选区文字进 alt 位＝`![选区]()`；光标都落 URL 括号内（与 insertLink 同型，m1-278）。 */
export const insertImage: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const range = view.state.selection.main
  const selected = view.state.doc.sliceString(range.from, range.to)
  const insert = `![${selected}]()`
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: {
      // URL 括号内＝`(` 之后：`!`+`[`+选区+`]`+`(` 共 selected.length+4 字符。
      // （m1-278 回归订正：空选区原写 from+3，落在 `(` 之前，键入 URL 得 `![]url()`。）
      anchor: range.from + 2 + selected.length + 2,
    },
    userEvent: 'input.format',
  })
  return true
}

/** ATX 标题：最多 3 个空格缩进（CommonMark 允许），标记后须有空白，`#tag` 不算。 */
const ATX = /^([ \t]{0,3})(#{1,6})([ \t]+)/

/**
 * 标题 1–6：同级别再按一次去掉前缀；换级别是替换，不叠加。
 *
 * m1-304：「这行的正文」从 `blockFrom` 起算（块标记之后），不是物理行首、也不是
 * 容器前缀之后——列表项与引用是结构，标题命令只改正文，不许把 `-`／`>` 挤到标记后面。
 * 缩进（≤3 空格）属于正文自身的排版，换级时保留、只换 `#` 段。
 */
export function toggleHeading(level: number): Command {
  return (view: EditorView) => {
    if (view.state.readOnly) return false
    const marker = `${'#'.repeat(level)} `
    const changes: LineChange[] = []
    for (const lineFrom of lineStarts(view.state)) {
      // m1-293 把落点从物理行首让到容器前缀之后（`> # 甲` 的 `#` 在内容开头，锚行首
      // 会插成 `# > 甲`）；m1-304 再往后让到块标记之后，`- `／`> ` 一律留在原位。
      const { blockFrom, block } = lineContent(view.state, lineFrom)
      const heading = ATX.exec(block)
      if (heading) {
        const markerFrom = blockFrom + heading[1].length
        const markerTo = markerFrom + heading[2].length + heading[3].length
        changes.push({
          from: markerFrom,
          to: markerTo,
          insert: heading[2].length === level ? '' : marker,
        })
        continue
      }
      const indent = /^[ \t]*/.exec(block)?.[0].length ?? 0
      changes.push({ from: blockFrom + indent, to: blockFrom + indent, insert: marker })
    }
    return applyLineChanges(view, changes)
  }
}

/** 代码块：有选区时把选区包进围栏，无选区时插空围栏并把光标放中间空行。 */
export const insertCodeBlock: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const range = view.state.selection.main
  const fence = '```'
  if (range.empty) {
    const insert = `${fence}\n\n${fence}`
    view.dispatch({
      changes: { from: range.from, insert },
      selection: { anchor: range.from + fence.length + 1 },
      userEvent: 'input.format',
    })
    return true
  }
  const body = view.state.doc.sliceString(range.from, range.to)
  const insert = `${fence}\n${body}\n${fence}`
  view.dispatch({
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: range.from + insert.length },
    userEvent: 'input.format',
  })
  return true
}

/**
 * 行首标记开关工厂：同一类标记全在时去掉，否则补上；已有别类标记就替换。
 * M0-18 的列表/引用 marker 复用这一套，不做第二套。
 *
 * `options.contentAnchored`：在剥掉容器前缀后的**内容**上判定、按 `contentFrom`
 * 回填位移（引用内的列表／标题，m1-293）。缺省锚物理行首——引用开关自身要锚行首，
 * 否则 `> > 一` 去掉一层会被判成「内容里已有 `> `」而插成 `> > > 一`。
 */
export function toggleLineMarker(
  detect: RegExp,
  marker: () => string,
  other: RegExp | null,
  options: { readonly contentAnchored?: boolean } = {},
): Command {
  const contentAnchored = options.contentAnchored === true
  return (view: EditorView) => {
    if (view.state.readOnly) return false
    const lines = lineStarts(view.state).map((from) => lineContent(view.state, from))
    const subjects = lines.map((line) => (contentAnchored ? line.content : line.text))
    const bases = lines.map((line) => (contentAnchored ? line.contentFrom : line.lineFrom))
    const present = subjects.map((text) => detect.exec(text))
    const remove = present.every((match) => match !== null)
    const changes: LineChange[] = []
    for (let index = 0; index < lines.length; index += 1) {
      const base = bases[index]
      const current = present[index]
      if (remove && current) {
        changes.push({ from: base, to: base + current[0].length, insert: '' })
        continue
      }
      if (current) {
        changes.push({
          from: base,
          to: base + current[0].length,
          insert: marker(),
        })
        continue
      }
      const alternate = other?.exec(subjects[index]) ?? null
      if (alternate) {
        changes.push({
          from: base,
          to: base + alternate[0].length,
          insert: marker(),
        })
        continue
      }
      const indent = /^[ \t]*/.exec(subjects[index])?.[0].length ?? 0
      changes.push({
        from: base + indent,
        to: base + indent,
        insert: marker(),
      })
    }
    return applyLineChanges(view, changes)
  }
}

const QUOTE = /^(>)([ \t]?)/
const BULLET = /^([ \t]*)([-*+])([ \t]+)/
const ORDERED = /^([ \t]*)(\d+)([.)])([ \t]+)/

const toggleQuote = toggleLineMarker(QUOTE, () => '> ', null)
const toggleBulletList = toggleLineMarker(BULLET, () => '- ', ORDERED, { contentAnchored: true })
const toggleOrderedList = toggleLineMarker(ORDERED, () => '1. ', /^([ \t]*)([-*+])([ \t]+)/, {
  contentAnchored: true,
})

/** 任务项标记（含勾选框与尾空格；空任务项 `- [ ]` 行尾无空格也算，退回正文）。 */
const TASK_MARK = /^[ \t]*[-*+][ \t]+\[[ xX]\](?:[ \t]+|$)/

/** 普通列表标记（无序 / 有序），任务列表的替换来源。 */
const LIST_MARK = /^[ \t]*(?:[-*+][ \t]+|\d+[.)][ \t]+)/

const toggleTaskList = toggleLineMarker(TASK_MARK, () => '- [ ] ', LIST_MARK, {
  contentAnchored: true,
})

/**
 * 列表内 Tab / Shift+Tab：每行缩进 / 反缩进两个空格。
 * 只在列表项里接键；段落里返回 `false`，把 Tab 交还给外壳。
 *
 * m1-293：引用内物理行首是 `>` 的位置，落不进 Lezer 的 `listItem` 区间（区间从前缀
 * 之后开始），所以判定与落点都挪到容器前缀之后。守卫仍「全有或全无」；比较用严格
 * `<`——引用内空行 `>` 的内容起点恰好等于上一项的 `listItem.to`（lezer 把下一行的
 * `>` 算进上一项），用 `<=` 会把空行误判成列表内、给它补两空格。
 */
export function listIndent(direction: 1 | -1): Command {
  return (view: EditorView) => {
    if (view.state.readOnly) return false
    const lines = lineStarts(view.state).map((from) => lineContent(view.state, from))
    const blocks = parseDocument(view.state.doc.toString()).blocks
    const inList = (pos: number): boolean =>
      blocks.some((block) => block.kind === 'listItem' && block.from <= pos && pos < block.to)
    if (!lines.every((line) => inList(line.contentFrom))) return false
    const changes: LineChange[] = []
    for (const line of lines) {
      if (direction === 1) {
        changes.push({ from: line.contentFrom, to: line.contentFrom, insert: LIST_INDENT })
        continue
      }
      const leading = /^[ \t]{1,2}/.exec(line.content)
      if (leading) {
        changes.push({
          from: line.contentFrom,
          to: line.contentFrom + leading[0].length,
          insert: '',
        })
      }
    }
    return applyLineChanges(view, changes)
  }
}

const TASK_ITEM = /^([ \t]*)([-*+][ \t]+)\[[ xX]\][ \t]+(.*)$/

/**
 * Enter 续任务列表：`- [ ] ` / `- [x] ` 都续成未勾选的新项。
 *
 * `@codemirror/lang-markdown` 的 `insertNewlineContinueMarkup` 不认任务标记
 * （它只按 ListItem 续 `- `，复选框会丢），所以这一层由本包补。
 * 空任务项不接：交给 `insertNewlineContinueMarkup` 走「退出列表」的既有逻辑。
 */
export const continueTaskList: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const range = view.state.selection.main
  if (!range.empty) return false
  const line = view.state.doc.lineAt(range.from)
  if (range.from !== line.to) return false
  const match = TASK_ITEM.exec(line.text)
  if (!match) return false
  const [, indent, marker, content] = match
  if (content.trim() === '') return false
  const insert = `\n${indent}${marker}[ ] `
  view.dispatch({
    changes: { from: range.from, insert },
    selection: { anchor: range.from + insert.length },
    userEvent: 'input',
  })
  return true
}

/**
 * 块级模板插入的落点与分隔规则（#W342，表格/分割线/公式块/Mermaid 四命令共用）：
 * - 光标行非空 → 行尾后补 `\n\n` 再插模板（上文隔一个空行；原本就有的下一空行
 *   保留在模板后，作模板与下文的分隔）。
 * - 光标行为空且上一行非空 → 行首补 `\n` 再插模板（原空行成为分隔行，模板落其下）。
 * - 光标行为空且上一行空或为首行 → 在光标行行首就地插模板。
 * 保证模板前总隔着一个空行：`---` 紧贴段落行会被解析成 Setext 二级标题
 * （「占用下一空行」的写法恰会产出这种形态，已否），表格/围栏同样要与上文隔开。
 * 模板末尾不带换行；选区非空按 head 所在行处理，不删选区内容（块插入是位置操作，
 * 不是选区操作）。返回插入点与实际插入文本；`templateFrom(from, insert, template)`
 * 给出模板首行在 doc 中的起点，供光标落点换算。
 */
interface BlockSlot {
  readonly from: number
  readonly insert: string
}

function blockInsertSlot(view: EditorView, template: string): BlockSlot {
  const head = view.state.selection.main.head
  const line = view.state.doc.lineAt(head)
  if (line.text.trim() !== '') return { from: line.to, insert: `\n\n${template}` }
  if (line.number > 1 && view.state.doc.line(line.number - 1).text.trim() !== '') {
    return { from: line.from, insert: `\n${template}` }
  }
  return { from: line.from, insert: template }
}

function templateFrom(slot: BlockSlot, template: string): number {
  return slot.from + slot.insert.length - template.length
}

/** 3×3 空表（表头＋分隔＋1 数据行）；光标落表头第一格（`| ` 之后）。 */
export const insertTable: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const template = '|  |  |  |\n| --- | --- | --- |\n|  |  |  |'
  const slot = blockInsertSlot(view, template)
  view.dispatch({
    changes: { from: slot.from, insert: slot.insert },
    selection: { anchor: templateFrom(slot, template) + 2 },
    userEvent: 'input.format',
  })
  return true
}

/** 分割线 `---`；光标落模板尾。落点规则保证 `---` 前总有一个空行（Setext 防线）。 */
export const insertThematicBreak: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const template = '---'
  const slot = blockInsertSlot(view, template)
  view.dispatch({
    changes: { from: slot.from, insert: slot.insert },
    selection: { anchor: slot.from + slot.insert.length },
    userEvent: 'input.format',
  })
  return true
}

/** 公式块 `$$\n\n$$`；光标落中间空行（公式区行首）。 */
export const insertMathBlock: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const template = '$$\n\n$$'
  const slot = blockInsertSlot(view, template)
  view.dispatch({
    changes: { from: slot.from, insert: slot.insert },
    selection: { anchor: templateFrom(slot, template) + 3 },
    userEvent: 'input.format',
  })
  return true
}

/** Mermaid 图表：```mermaid 围栏＋流程图模板；光标落 `flowchart` 行首方便直接改图。 */
export const insertMermaid: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const template = '```mermaid\nflowchart LR\n    A[开始] --> B[结束]\n```'
  const slot = blockInsertSlot(view, template)
  view.dispatch({
    changes: { from: slot.from, insert: slot.insert },
    selection: { anchor: templateFrom(slot, template) + '```mermaid\n'.length },
    userEvent: 'input.format',
  })
  return true
}

const EMPTY_ITEM = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s*)?$/

/**
 * Enter 退出空列表项。
 *
 * `insertNewlineContinueMarkup` 的默认口径是把紧列表撑成松列表（多插一行、标记留着），
 * Typora 是**直接退出列表**，所以这一层由本包抢先处理：整行标记删掉，光标回到行首。
 * 只认「整行只剩标记」的行；有内容的项照常交给 lang-markdown 续行。
 */
export const exitEmptyListItem: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const range = view.state.selection.main
  if (!range.empty) return false
  const line = view.state.doc.lineAt(range.from)
  if (range.from !== line.to) return false
  if (!EMPTY_ITEM.test(line.text)) return false
  view.dispatch({
    changes: { from: line.from, to: line.to, insert: '' },
    selection: { anchor: line.from },
    userEvent: 'delete',
  })
  return true
}

/**
 * 选区是否落在表格里。表格的 Enter 归 M0-2（表格编辑），续行不能抢。
 *
 * 用 `parseDocument` 而不是 CM6 的 `syntaxTree`：视图里的语言扩展不一定挂了 GFM，
 * 表格会被当成 Paragraph；本包的扫描器固定开 GFM，和 markdown-core 的 remark-gfm 对齐。
 */
function inTable(view: EditorView): boolean {
  const { tree } = parseDocument(view.state.doc.toString())
  const pos = view.state.selection.main.head
  let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, -1)
  while (node) {
    if (node.name === 'Table') return true
    node = node.parent
  }
  return false
}

/** Enter：任务列表续行 → 空列表项退出 → 其余交给 lang-markdown 的列表/引用续行。 */
export const continueMarkup: Command = (view: EditorView) =>
  // 表格内一律放行给浏览器默认行为：`insertNewlineContinueMarkup` 只认 Quote/List，
  // 在表格末行回车会塞进 `> ` / 缩进，把表格拆掉（M0-12 回归）。
  inTable(view)
    ? false
    : continueTaskList(view) || exitEmptyListItem(view) || insertNewlineContinueMarkup(view)

/**
 * 清除格式（m1-276 语义一字不改；m1-308 起判定搬进 `inline-format.ts` 的单源纯函数）：
 * 只清行内标记、留文字；有选区＝清覆盖范围内的行内标记，无选区＝清光标所在的那个行内节点；
 * 围栏块内一律不碰。多 range 各自判一次，合并成一个事务落笔。
 */
export const clearInlineFormatting: Command = (view) => {
  if (view.state.readOnly) return false
  const text = view.state.doc.toString()
  const results = view.state.selection.ranges.map((range) =>
    clearInlineMarks(text, range.from, range.to),
  )
  if (results.every((result) => !result.changed)) return false
  const changes = results
    .filter((result) => result.changed)
    .map((result) => ({ from: result.editFrom, to: result.editTo, insert: result.insert }))
  const tr = view.state.update({ changes })
  view.dispatch({ changes, selection: view.state.selection.map(tr.changes), userEvent: 'input.format' })
  return true
}

/**
 * 选中当前格式文本（m1-289，Typora `Ctrl+E`）：光标在某段行内格式**内容**里时，
 * 把选区换成该内容区间（不含定界符）；嵌套取最内层。无格式、跨行选区、
 * 或内容本身跨行时返 false——不动选区、不 preventDefault，键位链继续下落。
 * 判定在 `inline-format.ts` 的 `selectFormatSpan`（格内 textarea 共用同一条）。
 */
export const selectFormatText: Command = (view) => {
  const range = view.state.selection.main
  const result = selectFormatSpan(view.state.doc.toString(), range.from, range.to)
  if (!result.changed) return false
  if (range.from === result.from && range.to === result.to) return true
  view.dispatch({
    selection: EditorSelection.single(result.from, result.to),
    userEvent: 'select',
  })
  return true
}

/** ATX 标题节点：`ATXHeading1`…`ATXHeading6`（Setext 是另一种节点，不归「正文」）。 */
const ATX_HEADING_NODE = /^ATXHeading[1-6]$/

type LezerTree = ReturnType<typeof parseMarkdownTree>

/**
 * 判标题用的语法树（m1-284）。优先 CM6 的增量树——它随编辑维护、常已解析到视口外，
 * 取它零成本；未挂 Markdown 语言（纯命令装置、探针装置）或还没解析到目标行时，退回
 * decorators 同一份解析器（`scan.ts` 的 `parseMarkdownTree`），保证「命令看到的块结构」
 * 与「渲染看到的」是同一套语法。
 */
function blockTree(state: EditorState, upto: number): LezerTree {
  const live = syntaxTree(state)
  if (live.length > 0) {
    if (live.length >= upto) return live
    const forced = ensureSyntaxTree(state, upto, 100)
    if (forced) return forced
  }
  return parseMarkdownTree(state.doc.toString())
}

/**
 * 本行 ATX 标题的「`#…` ＋ 紧随空白」删除区间（m1-284）。
 *
 * 判据只看语法树：树里有 `ATXHeading*` 才算合法标题——行首 1–3 空格缩进、列表项内、
 * 引用内的标题在树里都有这个节点，而缩进空格与列表／引用标记都在节点之外，天然不动，
 * 不用按列猜。代码围栏里的 `# 甲`、`#tag`（无空格）、`#######`（七个井号）树里都没有
 * 该节点，故一律不落笔。`###`（无尾随空白）同样跳过：删完只剩空行不符本命令语义，
 * 与旧行为一致。
 */
function atxHeadingPrefixRange(
  tree: LezerTree,
  state: EditorState,
  lineFrom: number,
  lineTo: number,
): { readonly from: number; readonly to: number } | null {
  let headingFrom = -1
  let markFrom = -1
  let markTo = -1
  tree.iterate({
    from: lineFrom,
    to: lineTo,
    enter(node) {
      if (headingFrom < 0) {
        if (ATX_HEADING_NODE.test(node.name)) headingFrom = node.from
        return undefined
      }
      // 闭合标记也是 HeaderMark：只取第一枚（开头那枚）。
      if (node.name === 'HeaderMark' && markFrom < 0) {
        markFrom = node.from
        markTo = node.to
        return false
      }
      return undefined
    },
  })
  if (headingFrom < 0 || markFrom < 0) return null
  let cursor = markTo
  while (cursor < lineTo) {
    const char = state.doc.sliceString(cursor, cursor + 1)
    if (char !== ' ' && char !== '\t') break
    cursor += 1
  }
  return cursor > markTo ? { from: markFrom, to: cursor } : null
}

/** 正文：去掉当前行／选中各行行首 ATX 标题前缀（#～###### 全清，含尾随空格）；非标题行不动（m1-277）。 */
export const blockBody: Command = (view) => {
  if (view.state.readOnly) return false
  const lines: { from: number; to: number }[] = []
  for (const lineFrom of lineStarts(view.state)) {
    const line = view.state.doc.lineAt(lineFrom)
    lines.push({ from: line.from, to: line.to })
  }
  if (lines.length === 0) return false
  const tree = blockTree(view.state, Math.max(...lines.map((line) => line.to)))
  const changes: LineChange[] = []
  for (const line of lines) {
    const prefix = atxHeadingPrefixRange(tree, view.state, line.from, line.to)
    if (prefix) changes.push({ from: prefix.from, to: prefix.to, insert: '' })
  }
  // applyLineChanges 空表返 true；本命令对齐 CM6 惯例：没改文就返 false 让键位链下落。
  if (changes.length === 0) return false
  return applyLineChanges(view, changes)
}

/**
 * 注释节点名（m1-285）：独立成块的注释在 lezer 里是 `CommentBlock`，段落／列表／表格里
 * 的行内注释是 `Comment`（探针实测：`<!-- 乙 -->` 独占一行 → CommentBlock@2-12，
 * `前文 <!--丙--> 后文` → Comment@3-11）。两种都认，其余 HTML 节点不认。
 */
const COMMENT_NODE = /^Comment(Block)?$/

type Range = { readonly from: number; readonly to: number }

/**
 * 选区（或光标）所在的注释节点。**整串必须是注释**（复用导出侧同一个
 * `isHtmlCommentOnly`，`markdown-core` 单源），否则不认——这是「正文里落单的 `<!--`
 * 不是注释节点时按原样包、不吃掉后面 `-->`」的判据：不靠正则猜配对，只信语法树。
 * 空选区要求光标严格在节点内部（`node.from < pos < node.to`），站在注释右边界上
 * 再按一次仍视为「想注释后面的文字」，不会误脱邻居的壳。
 */
function commentSpanAt(tree: LezerTree, state: EditorState, range: SelectionRange): Range | null {
  // 非空选区取 `+1` 侧：起点正好压在注释左边界时，`-1` 会偏向左侧兄弟节点而漏认。
  let node: ReturnType<LezerTree['resolveInner']> | null = tree.resolveInner(range.from, range.empty ? -1 : 1)
  while (node) {
    if (COMMENT_NODE.test(node.name)) {
      const contains = range.empty
        ? node.from < range.from && range.from < node.to
        : node.from <= range.from && range.to <= node.to
      if (!contains) return null
      const text = state.doc.sliceString(node.from, node.to)
      return isHtmlCommentOnly(text) ? { from: node.from, to: node.to } : null
    }
    node = node.parent
  }
  return null
}

/**
 * 脱壳删除区间：把 span 里每条注释的 `<!--`／`-->` 删掉，并去掉一层单空格留白
 * （本命令插入的空注释是 `<!--  -->`，C1 手写形状是 `<!-- 文字 -->`；不删留白的话
 * 脱壳后正文两侧会多出两个空格）。整串只有空白的内层（空注释）连空白一起删。
 * 注释不支持嵌套，按 `-->` 顺序扫即可；区间天然升序、互不重叠，可直接喂 ChangeSet。
 */
function commentUnwrapCuts(doc: string, span: Range): Range[] {
  const text = doc.slice(span.from, span.to)
  const cuts: Range[] = []
  let index = 0
  for (;;) {
    const open = text.indexOf('<!--', index)
    if (open < 0) break
    const close = text.indexOf('-->', open + 4)
    if (close < 0) {
      // 树说它是注释但 `-->` 在 span 外（理论上不发生）：只删开标记，绝不乱吃正文。
      cuts.push({ from: span.from + open, to: span.from + open + 4 })
      break
    }
    cuts.push({ from: span.from + open, to: span.from + open + 4 })
    const inner = text.slice(open + 4, close)
    if (inner.trim().length === 0) {
      if (inner.length > 0) cuts.push({ from: span.from + open + 4, to: span.from + close })
    } else if (inner.length >= 2 && inner.startsWith(' ') && inner.endsWith(' ')) {
      cuts.push({ from: span.from + open + 4, to: span.from + open + 5 })
      cuts.push({ from: span.from + close - 1, to: span.from + close })
    }
    cuts.push({ from: span.from + close, to: span.from + close + 3 })
    index = close + 3
  }
  return cuts
}

/** 空注释插什么：`<!-- ` ＋光标＋ ` -->`（两个空格留白，与 Typora 观感一致）。 */
const EMPTY_COMMENT = '<!--  -->'
const EMPTY_COMMENT_CURSOR = '<!-- '.length

/**
 * 注释（m1-285）：把选区包进 HTML 注释，或把光标所在的注释脱壳。零键位（Typora 无默认键），
 * 只走命令栏「格式」组入口。
 *
 * - 有选区 → `<!--选区-->`，选区仍盖住原文（再按一次即脱壳，与 `wrapMarkup` 同型）。
 * - 无选区 → 插 `<!--  -->`，光标落在两个空格之间。
 * - 光标／选区已在一条完整注释里 → 去掉 `<!--`／`-->`（含一层空格留白），文字回正文。
 *   跨行注释整段包／整段脱，不按行硬拆。
 * - 只信语法树：落单的 `<!--`（不是注释节点）按原样再包一层，绝不吃掉后面的 `-->`。
 */
export const toggleComment: Command = (view: EditorView) => {
  if (view.state.readOnly) return false
  const state = view.state
  const doc = state.doc.toString()
  const tree = blockTree(state, state.doc.length)
  const spec = state.changeByRange((range) => {
    const span = commentSpanAt(tree, state, range)
    if (span) {
      const cuts = commentUnwrapCuts(doc, span)
      if (cuts.length === 0) return { changes: [], range: EditorSelection.range(range.from, range.to) }
      const changes = state.changes(cuts)
      return {
        changes: cuts,
        range: EditorSelection.range(changes.mapPos(range.from, -1), changes.mapPos(range.to, 1)),
      }
    }
    if (range.empty) {
      return {
        changes: { from: range.from, insert: EMPTY_COMMENT },
        range: EditorSelection.cursor(range.from + EMPTY_COMMENT_CURSOR),
      }
    }
    return {
      changes: [
        { from: range.from, insert: '<!--' },
        { from: range.to, insert: '-->' },
      ],
      range: EditorSelection.range(range.from + 4, range.to + 4),
    }
  })
  view.dispatch(spec, { userEvent: 'input.format' })
  return true
}

/**
 * 命令表。**键位是两列单表（m1-295）**：`key`＝win 列（Windows 1.10.1 现网逐字，
 * 一条不动），`macKey`＝mac 列（Typora 官方 macOS 表逐条照抄，`Cmd-`＝Command、
 * `Alt-`＝Option、`Ctrl-`＝Control）。两列同行，装配时按平台取一列（`commandRegistry`）。
 * 无键命令两列都空；官方表无据的命令 mac 列写 `null`（显式不绑，§5.9-B）。
 */
/**
 * 成对标记类行内命令（m1-308）：定界符与守卫开关的真值只有一份，在
 * `inline-format.ts` 的 `INLINE_MARKUP_SPECS`——CM6 命令与表格格内编辑面共用同一张表，
 * 这里只把表项装成命令。格内 `keydown` 也按本表的命令名找键位，无私自加键。
 */
function markupCommand(name: InlineMarkupCommand): Command {
  const spec = INLINE_MARKUP_SPECS[name]
  return wrapMarkup(spec.open, spec.close ?? spec.open, spec.options ?? {})
}

export const DEFAULT_COMMANDS: readonly EditorCommand[] = [
  { name: 'format.bold', label: '加粗', key: 'Ctrl-b', macKey: 'Cmd-b', run: markupCommand('format.bold') },
  {
    name: 'format.italic',
    label: '斜体',
    key: 'Ctrl-i',
    macKey: 'Cmd-i',
    // m1-304 腿 c：`*` 与加粗共用字符，脱壳前先看两侧 run 的奇偶（`**` 是加粗的，不许吃掉）。
    run: markupCommand('format.italic'),
  },
  // m1-279 增补（Lead 令）：按 Typora 补键 Alt-Shift-5。mac 列照官方 Format 表：
  // Strike＝Control+Shift+`（不是 Alt+Shift+5，§5.1 那 9 条结构差异之一）。
  {
    name: 'format.strike',
    label: '删除线',
    key: 'Alt-Shift-5',
    macKey: 'Ctrl-Shift-`',
    run: markupCommand('format.strike'),
  },
  {
    name: 'format.inlineCode',
    label: '行内代码',
    key: 'Ctrl-Shift-`',
    macKey: 'Cmd-Shift-`',
    run: markupCommand('format.inlineCode'),
  },
  // m1-286 增补：下划线走行内 HTML（Markdown 无下划线语法，Typora 同款）。`<u>`/`</u>`
  // 长度不同，复用 wrapMarkup 的双标记形态；toggle 语义与 `**` 族一致。
  {
    name: 'format.underline',
    label: '下划线',
    key: 'Ctrl-u',
    macKey: 'Cmd-u',
    run: markupCommand('format.underline'),
  },
  // m1-289：Typora 的 Ctrl+E 是「选中当前格式文本」，从高亮手里让回；高亮本身
  // 在 Typora 零默认键，按「空键不加备用键」归零键，只留命令栏／菜单入口。
  { name: 'format.highlight', label: '高亮', run: markupCommand('format.highlight') },
  // m1-287：上标 `^x^`／下标 `~x~`（语法与两侧 AST 已在 1.8.0 出包）。Typora 没给这两条
  // 默认键 ⇒ 零键位，只走命令栏／菜单入口；定界符是单字符，复用 wrapMarkup 的 toggle
  // 语义（有选区包裹、空选区插一对、已在包裹里再按一次脱壳），与 `**`／`==` 同型。
  // 单字符定界符多一道 run 守卫：`~~a~~` 里的 `~` 属于删除线，不脱壳也不叠 `~~~`
  // （`~~~a~~~` 行首解析成代码围栏，见 `WrapMarkupOptions.guardRuns`）。
  { name: 'format.superscript', label: '上标', run: markupCommand('format.superscript') },
  { name: 'format.subscript', label: '下标', run: markupCommand('format.subscript') },
  // Clear Format：m1-294 判据 4 把 win 列从 `Ctrl-Shift-\` 让回 Typora 原键 `Ctrl-\`
  // （侧栏改 `Ctrl+Shift+L`，见 `apps/desktop` 的 window keydown）；mac 列 `Cmd-\` 不动。
  {
    name: 'format.clear',
    label: '清除格式',
    key: 'Ctrl-\\',
    macKey: 'Cmd-\\',
    run: clearInlineFormatting,
  },
  {
    name: 'format.selectFormatText',
    label: '选中当前格式文本',
    key: 'Ctrl-e',
    macKey: 'Cmd-e',
    run: selectFormatText,
  },
  // m1-285：注释（`<!-- … -->`）。Typora 无默认键 ⇒ 零键位，只走命令栏「格式」组；
  // 绝不复用 CM 的 Ctrl-/（那是代码注释，语义不同）。命令表与组表都排在「格式」族末位。
  { name: 'format.comment', label: '注释', run: toggleComment },
  { name: 'format.link', label: '链接', key: 'Ctrl-k', macKey: 'Cmd-k', run: insertLink },
  // Image：官方 mac 表是 Cmd+Control+I（不是 Cmd+Shift+I，§5.1 九条之一）。
  {
    name: 'insert.image',
    label: '图片',
    key: 'Ctrl-Shift-i',
    macKey: 'Cmd-Ctrl-i',
    run: insertImage,
  },
  // m1-282：正文键回 Typora 原键 Ctrl-0；无 Shift，键名路径直达，不入物理键兜底。
  { name: 'block.body', label: '正文', key: 'Ctrl-0', macKey: 'Cmd-0', run: blockBody },
  {
    name: 'block.heading1',
    label: '一级标题',
    key: 'Ctrl-1',
    macKey: 'Cmd-1',
    run: toggleHeading(1),
  },
  {
    name: 'block.heading2',
    label: '二级标题',
    key: 'Ctrl-2',
    macKey: 'Cmd-2',
    run: toggleHeading(2),
  },
  {
    name: 'block.heading3',
    label: '三级标题',
    key: 'Ctrl-3',
    macKey: 'Cmd-3',
    run: toggleHeading(3),
  },
  {
    name: 'block.heading4',
    label: '四级标题',
    key: 'Ctrl-4',
    macKey: 'Cmd-4',
    run: toggleHeading(4),
  },
  {
    name: 'block.heading5',
    label: '五级标题',
    key: 'Ctrl-5',
    macKey: 'Cmd-5',
    run: toggleHeading(5),
  },
  {
    name: 'block.heading6',
    label: '六级标题',
    key: 'Ctrl-6',
    macKey: 'Cmd-6',
    run: toggleHeading(6),
  },
  // Code Fences／Quote／两个列表／Table／Math Block：官方 mac 表全是 Cmd+Option+…，
  // 与 win 列的 Ctrl+Shift+… 不同构（§5.1 九条里的五条）。
  {
    name: 'block.codeBlock',
    label: '代码块',
    key: 'Ctrl-Shift-k',
    macKey: 'Cmd-Alt-c',
    run: insertCodeBlock,
  },
  {
    name: 'block.quote',
    label: '引用',
    key: 'Ctrl-Shift-q',
    macKey: 'Cmd-Alt-q',
    run: toggleQuote,
  },
  {
    name: 'block.bulletList',
    label: '无序列表',
    key: 'Ctrl-Shift-]',
    macKey: 'Cmd-Alt-u',
    run: toggleBulletList,
  },
  {
    name: 'block.orderedList',
    label: '有序列表',
    key: 'Ctrl-Shift-[',
    macKey: 'Cmd-Alt-o',
    run: toggleOrderedList,
  },
  // m1-279 增补（Lead 令）：按 Typora 补键 Ctrl-Shift-x。
  // m1-295：官方 mac 表 Format／Paragraph 两节都没有 Task List 行 ⇒ 无据不绑，
  // mac 列显式 null（scope §5.9-B）。不猜、不加备用键、不挪到别的组合。
  {
    name: 'block.taskList',
    label: '任务列表',
    key: 'Ctrl-Shift-x',
    macKey: null,
    run: toggleTaskList,
  },
  // #W342 增补（Lead 令）：插入子菜单五条新命令；m1-279 给 table／mathBlock 补键，
  // 其余三条（分割线／行内公式／Mermaid）暂无裁定键位，只走菜单路径。
  // 行内公式复用 wrapMarkup（空选区插 `$$` 光标居中、有选区包裹），与 format 族同型。
  {
    name: 'insert.table',
    label: '表格',
    key: 'Ctrl-t',
    macKey: 'Cmd-Alt-t',
    run: insertTable,
  },
  { name: 'insert.thematicBreak', label: '分割线', run: insertThematicBreak },
  { name: 'format.inlineMath', label: '行内公式', run: markupCommand('format.inlineMath') },
  {
    name: 'insert.mathBlock',
    label: '公式块',
    key: 'Ctrl-Shift-m',
    macKey: 'Cmd-Alt-b',
    run: insertMathBlock,
  },
  { name: 'insert.mermaid', label: 'Mermaid 图表', run: insertMermaid },
  // m1-288：粘贴为纯文本（Ctrl-Shift-V，Typora 原值；mac 官方表同为 Cmd+Shift+V）。
  // 只取 `text/plain` 原文插入，绝不走 HTML→Markdown 转换；实现与「run 返回 false
  // 不吞键」的契约见 paste-plain.ts。
  {
    name: 'edit.pastePlainText',
    label: '粘贴为纯文本',
    key: 'Ctrl-Shift-v',
    macKey: 'Cmd-Shift-v',
    run: pastePlainText,
  },
]

/** 按名字取默认命令（测试与设置页共用；找不到返回 `undefined`）。 */
export function commandByName(name: string): EditorCommand | undefined {
  return DEFAULT_COMMANDS.find((command) => command.name === name)
}

interface PhysicalBinding extends ParsedKey {
  readonly code: string
  readonly run: Command
}

/**
 * 物理键兜底（#W511）：`event.code` 与修饰位都对上就跑同一条命令，**不判帧**。
 * 挂 `Prec.lowest`，键名字符串绑定（`Prec.high`）先跑、跑中即吞事件，所以正常帧
 * 行为零变化；只有键名路径没接住（真机不可达）时才走到这里。`event.code` 为空的
 * 合成事件一律放过，绝不猜。
 */
function physicalKeyFallback(bindings: readonly PhysicalBinding[]) {
  return (event: KeyboardEvent, view: EditorView): boolean => {
    const code = event.code
    if (code.length === 0) return false
    for (const binding of bindings) {
      if (code !== binding.code) continue
      if (event.ctrlKey !== binding.ctrl) continue
      if (event.shiftKey !== binding.shift) continue
      if (event.altKey !== binding.alt) continue
      if (event.metaKey !== binding.meta) continue
      return binding.run(view)
    }
    return false
  }
}

/**
 * 建注册表；`overrides` 只改键位，不改命令实现。
 *
 * m1-295：键位按**当前平台**取一列（`currentKeymapPlatform()`，装配期取一次）。
 * `overrides` 只改当前平台的这一列——win 上改 `key`、mac 上改 `macKey`，另一列不动，
 * 所以两列单表不会因为一个平台的用户改键而漂移。
 */
export function commandRegistry(overrides: KeyOverrides = {}): CommandRegistry {
  const platform = currentKeymapPlatform()
  const columnsOf = (command: EditorCommand) => ({ win: command.key, mac: command.macKey })
  const commands = DEFAULT_COMMANDS.map((command) => {
    const override = overrides[command.name]
    if (typeof override !== 'string' || override.length === 0) return command
    return platform === 'mac' ? { ...command, macKey: override } : { ...command, key: override }
  })
  // 无默认键的命令不进 keymap（只走菜单路径）；有键位的按平台解析成一条键位串。
  const keyed = commands.flatMap((command) => {
    const key = resolveKey(columnsOf(command), platform)
    return key === undefined ? [] : [{ command, key }]
  })
  return {
    commands,
    keyFor(name) {
      const command = commands.find((entry) => entry.name === name)
      return command ? resolveKey(columnsOf(command), platform) : undefined
    },
    keys() {
      return keyed.map((entry) => entry.key)
    },
    keymap() {
      // m1-281：产品键整体包 `Prec.high`。外壳把 `defaultKeymap` 挂在我们之前
      // （MarkdownEditor.tsx），同优先级 keymap 先注册先中，`Shift-Mod-k`
      // （deleteLine）与产品 `Ctrl-Shift-k` 归一化后同名，代码块键被影子成删整行
      // （1.6.x 起的既有缺陷，m1-281 修）。`Prec.high` 让产品键稳定先于
      // defaultKeymap/historyKeymap；`shortcuts()` 的 Enter（`Prec.highest`）
      // 仍在其上，续行优先级不变。
      const named = Prec.high(
        keymap.of(keyed.map(({ command, key }) => ({ key, run: command.run }))),
      )
      // #W511：Shift＋数字/符号的键补 `event.code` 兜底（Alt-Shift-5、Ctrl-Shift-`、
      // Ctrl-Shift-[、Ctrl-Shift-]）。m1-282：正文键回 Ctrl-0（无 Shift，
      // 键名直达），退出兜底。m1-294 判据 4：清除格式回 Ctrl-\（无 Shift），同批退出。
      // 挂 `Prec.lowest`：键名
      // 字符串路径先跑、跑中即吞事件，兜底只在它没接住时出手；键位串随 `overrides`
      // 一起派生，覆盖过的键兜底也跟着走。不改任何键位值与命令语义（锋哥口径：与
      // Typora 一致，一个功能只绑一个键，兜底是同一键的第二条通道，不是备用键）。
      // m1-295：兜底同样按平台解析后的键位串派生（mac 上 `Cmd-Shift-`` 等照样有兜底）。
      const physical: PhysicalBinding[] = []
      for (const { command, key } of keyed) {
        const parsed = parseKeyName(key)
        if (!parsed || !parsed.shift || /^[a-z]$/i.test(parsed.base)) continue
        const code = PHYSICAL_CODES[parsed.base]
        if (!code) continue
        physical.push({ ...parsed, code, run: command.run })
      }
      if (physical.length === 0) return named
      return [
        named,
        Prec.lowest(EditorView.domEventHandlers({ keydown: physicalKeyFallback(physical) })),
      ]
    },
  }
}
