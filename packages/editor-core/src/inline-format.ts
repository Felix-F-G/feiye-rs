/**
 * 行内格式判定（m1-308）：**纯函数单源**。
 *
 * 两处调用面：
 * - CM6 命令（`commands.ts` 的 `wrapMarkup`／`clearInlineFormatting`／`selectFormatText`／
 *   `insertLink`）——作用在 `view.state.doc` 的选区上；
 * - 表格格内 `textarea`（`table-edit.ts` 的编辑面）——格内文字活在 `textarea.value` 里，
 *   不在 doc 里，命令的 CM6 选区路径碰不到它。
 *
 * 判定（定界符要不要插、要不要脱壳、run 守卫、run 奇偶、剥标记区间）**只在本模块写一份**，
 * 两处各一层薄适配：CM6 侧把结果翻成 `view.dispatch`，textarea 侧翻成一次文本替换。
 * 复制两份判定的做法明确禁止（Chief #W756 令面 ①）。
 *
 * 纯模块纪律：不 import `@codemirror/*`，不碰 DOM（`applyInlineFormatToCell` 吃的是
 * textarea 的最小接口），单测可直接喂字符串。
 */

export interface WrapMarkupOptions {
  /**
   * 单字符定界符专用（m1-287 上标／下标）：紧邻定界符属于**同符更长 run** 时整条命令不落笔。
   *
   * `~~a~~` 两侧的 `~` 是 GFM 删除线的定界符，不是本命令落的：脱壳会静默删掉用户写的
   * 删除线（`~~a~~` → `~a~`），而在 run 上再插一枚会拼出 `~~~`——实测行首 `~~~a~~~`
   * 被解析成**代码围栏**（`FencedCode[0,7]`），行中则塌成单层删除线、下标不出。
   * 两种都是坏的，故此种情况直接不落笔，文本一字不动。
   */
  readonly guardRuns?: boolean
  /**
   * 单字符定界符且与**更强的同符标记**共用字符时（m1-304 腿 c：`*` 同时是斜体与加粗）：
   * 脱壳前先数选区两侧的同符 run，取较小者——**奇数**才是本命令自己落的那层包裹（脱壳），
   * **偶数**说明外层是更强的那个标记（`**`），本命令该做的是**再包一层**。
   *
   * 与 `guardRuns` 分工不同：那条是「做不到就一字不动」（`~~~` 会拼代码围栏），
   * 这条是「换一种落笔方式」——`*` 叠出来的是 `***`，合法的粗＋斜，不必返 false。
   */
  readonly runParity?: boolean
}

/** 一次格式命令在文本上的结果：**一处连续替换** ＋ 替换后的选区。 */
export interface InlineFormatResult {
  /** false＝判定为不动笔（守卫命中／无可清标记／光标不在格式里）；此时 text 原文原样。 */
  readonly changed: boolean
  /** 替换后的整段文本。 */
  readonly text: string
  /** 连续替换区间（原文坐标）：`text = 原文.slice(0, editFrom) + insert + 原文.slice(editTo)`。 */
  readonly editFrom: number
  readonly editTo: number
  readonly insert: string
  /** 替换后的选区（新文本坐标）。 */
  readonly from: number
  readonly to: number
}

function unchanged(text: string, from: number, to: number): InlineFormatResult {
  return { changed: false, text, editFrom: from, editTo: from, insert: '', from, to }
}

/** 按一次连续替换把原文变成新文本（textarea 侧与单测共用，避免各写一遍切片）。 */
export function applyInlineEdit(
  text: string,
  result: Pick<InlineFormatResult, 'editFrom' | 'editTo' | 'insert'>,
): string {
  return text.slice(0, result.editFrom) + result.insert + text.slice(result.editTo)
}

/** 选区坐标按一次连续替换（区间等长或不等长都按「替换成 insert」）映射到新文本。 */
function mapPosition(pos: number, editFrom: number, editTo: number, insertLength: number): number {
  if (pos <= editFrom) return pos
  if (pos >= editTo) return pos + insertLength - (editTo - editFrom)
  return editFrom + insertLength
}

/** `from` 左、`to` 右侧各有一枚单字符定界符，且其中任一枚处于同符更长 run 里。 */
function delimitersInLongerRun(doc: string, from: number, to: number, char: string): boolean {
  if (from < 1 || doc[from - 1] !== char || doc[to] !== char) return false
  return doc[from - 2] === char || doc[to + 1] === char
}

/** 选区两侧紧邻的同符 run 长度（不紧邻一侧为 0）。 */
function surroundingRun(
  doc: string,
  from: number,
  to: number,
  char: string,
): { before: number; after: number } {
  let before = 0
  while (from - before > 0 && doc[from - before - 1] === char) before += 1
  let after = 0
  while (to + after < doc.length && doc[to + after] === char) after += 1
  return { before, after }
}

/**
 * 用成对标记包裹选区；选中已被包裹时再按一次是**脱壳**（去掉外层标记），
 * 所以同一个键既可加也可减，不叠第二层。
 *
 * `text` 是整段文本，`from`/`to` 是其中一段选区（CM6 一个 range ／ textarea 的
 * selectionStart/End）。多 range 的 CM6 命令由调用方各自调一次再合并。
 */
export function toggleInlineMarkup(
  text: string,
  from: number,
  to: number,
  before: string,
  after: string = before,
  options: WrapMarkupOptions = {},
): InlineFormatResult {
  const single = before.length === 1 && after === before
  if (single && options.guardRuns === true && delimitersInLongerRun(text, from, to, before)) {
    return unchanged(text, from, to)
  }
  const outerBefore = text.slice(from - before.length, from)
  const outerAfter = text.slice(to, to + after.length)
  const wrapped = from >= before.length && outerBefore === before && outerAfter === after
  // m1-304 腿 c：紧邻各有一枚同类定界符 ≠「这层包裹是本命令落的」。`*` 与 `**` 共用
  // 字符时按 run 奇偶判归属：偶数（`**`）是加粗的，本命令得再包一层而不是脱壳。
  const run = single && options.runParity === true ? surroundingRun(text, from, to, before) : null
  const ownMark = run === null || Math.min(run.before, run.after) % 2 === 1

  if (wrapped && ownMark) {
    const editFrom = from - before.length
    const editTo = to + after.length
    const insert = text.slice(from, to)
    return {
      changed: true,
      text: applyInlineEdit(text, { editFrom, editTo, insert }),
      editFrom,
      editTo,
      insert,
      from: from - before.length,
      to: to - before.length,
    }
  }
  if (from === to) {
    const insert = before + after
    return {
      changed: true,
      text: applyInlineEdit(text, { editFrom: from, editTo: from, insert }),
      editFrom: from,
      editTo: from,
      insert,
      from: from + before.length,
      to: from + before.length,
    }
  }
  const insert = before + text.slice(from, to) + after
  return {
    changed: true,
    text: applyInlineEdit(text, { editFrom: from, editTo: to, insert }),
    editFrom: from,
    editTo: to,
    insert,
    from: from + before.length,
    to: to + before.length,
  }
}

// ---------------------------------------------------------------------------
// R7-6 2.1.1：选区字体（行内 HTML `<span style="font-family: '…'">…</span>`）
// ---------------------------------------------------------------------------
//
// Markdown 无字体语法，Typora 同款走行内 HTML（与 `<u>` 下划线同一路线）：
// 选中文字 → 右键「格式 → 字体」/ 设置面板选字体 → 包一层 `<span style="font-family: 'X'">`。
// 编辑期行内 HTML 由 html widget 净化后投影（sanitizer 的 allowInlineStyle 已放 font-family），
// 导出走同一净化器（editorSanitize）；清除＝把选区里已有的字体 span 剥掉、留文字。
// 纯函数判定在文本上完成（与 toggleInlineMarkup 同型），CM6 侧只是薄适配。

const FONT_SPAN_RE = /<span style="font-family: '([^']*)'">([^\n]*?)<\/span>/g

/** 字体族名归一：去掉会破坏 HTML/CSS 的字符（`;{}<>`、引号、反斜杠），压空白、限长。 */
export function sanitizeFontFamilyName(family: string): string {
  return family
    .replace(/[;{}<>"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

/** 字体 span 的开标签（空串＝无字体）。 */
export function fontFamilySpanOpen(family: string): string {
  const name = sanitizeFontFamilyName(family)
  return name === '' ? '' : `<span style="font-family: '${name}'">`
}

interface FontSpan {
  readonly openFrom: number
  readonly openTo: number
  readonly contentFrom: number
  readonly contentTo: number
  readonly closeFrom: number
  readonly closeTo: number
}

function collectFontSpans(text: string): FontSpan[] {
  const spans: FontSpan[] = []
  FONT_SPAN_RE.lastIndex = 0
  for (let m = FONT_SPAN_RE.exec(text); m; m = FONT_SPAN_RE.exec(text)) {
    const openFrom = m.index
    const openTo = openFrom + m[0].indexOf('>') + 1
    const contentFrom = openTo
    const contentTo = contentFrom + m[2]!.length
    const closeFrom = contentTo
    const closeTo = closeFrom + '</span>'.length
    spans.push({ openFrom, openTo, contentFrom, contentTo, closeFrom, closeTo })
  }
  return spans
}

/**
 * 选区字体：`family` 非空＝给选区包/换字体 span；空串＝清除选区里的字体 span（留文字）。
 *
 * 语义（与菜单/设置面板共用一份判定）：
 * - 先把与选区重叠的既有字体 span 剥掉（换字体＝替换，不叠第二层；清除＝只剥）；
 * - `family` 非空时再包一层 `<span style="font-family: 'X'">…</span>`；
 * - 空选区：`family` 非空＝插一对空 span、光标落中间；空串＝无可清、不动笔；
 * - 只认本模块生成的单引号形态（手写其它形态不猜，避免误伤用户 HTML）。
 */
export function applyFontFamilyInText(
  text: string,
  from: number,
  to: number,
  family: string,
): InlineFormatResult {
  const open = fontFamilySpanOpen(family)
  const spans = collectFontSpans(text)
  const overlapping = spans.filter((span) =>
    from === to
      ? from >= span.openFrom && from <= span.closeTo
      : span.openFrom < to && span.closeTo > from,
  )
  if (open === '' && overlapping.length === 0) return unchanged(text, from, to)
  // 剥掉的区间：每个重叠 span 的开标签与闭标签（内容保留）。
  const removals: { from: number; to: number }[] = []
  for (const span of overlapping) {
    removals.push({ from: span.openFrom, to: span.openTo })
    removals.push({ from: span.closeFrom, to: span.closeTo })
  }
  removals.sort((a, b) => a.from - b.from)
  const editFrom = Math.min(from, removals.length > 0 ? removals[0]!.from : from)
  const editTo = Math.max(to, removals.length > 0 ? removals[removals.length - 1]!.to : to)
  // 在 [editFrom, editTo) 里剔掉 removal 区间，得到 inner。
  let inner = ''
  let cursor = editFrom
  for (const removal of removals) {
    if (removal.from > cursor) inner += text.slice(cursor, removal.from)
    cursor = Math.max(cursor, removal.to)
  }
  if (cursor < editTo) inner += text.slice(cursor, editTo)
  const removedBefore = (pos: number): number =>
    removals.reduce((sum, removal) => (removal.to <= pos ? sum + (removal.to - removal.from) : sum), 0)
  const newFrom = from - editFrom - removedBefore(from)
  const newTo = to - editFrom - removedBefore(to)
  let insert: string
  let selFrom: number
  let selTo: number
  if (open === '') {
    insert = inner
    selFrom = newFrom
    selTo = newTo
  } else {
    insert = inner.slice(0, newFrom) + open + inner.slice(newFrom, newTo) + '</span>' + inner.slice(newTo)
    selFrom = newFrom + open.length
    selTo = newTo + open.length
  }
  return {
    changed: true,
    text: applyInlineEdit(text, { editFrom, editTo, insert }),
    editFrom,
    editTo,
    insert,
    from: selFrom,
    to: selTo,
  }
}

// ---------------------------------------------------------------------------
// 清除格式（m1-276）与「选中当前格式文本」（m1-289）
// ---------------------------------------------------------------------------

/**
 * 清除格式：把行内标记剥掉、只留文字（m1-276，语义由 Chief 定死）。
 * 只清行内七种（`**` `*` `~~` `` ` `` `==` `[]()` `![]()`），块级与围栏块内一律不碰；
 * 有选区＝清覆盖范围内的行内标记，无选区＝清光标所在的那个行内节点；
 * 留文字、不留空括号，空链整段清空。文本级扫描（不走语法树），围栏内外按行判定。
 */
const INLINE_CLEAR_RULES: readonly { re: RegExp; openLen: number; code?: boolean }[] = [
  { re: /!\[([^\]\n]*)\]\([^)\n]*\)/g, openLen: 2 },
  { re: /\[([^\]\n]*)\]\([^)\n]*\)/g, openLen: 1 },
  { re: /\*\*([^*\n]+)\*\*/g, openLen: 2 },
  // em 内文首尾非空格（保守侧翼约束）：防 `**a** *b*` 里吃到 `* *`（强收符＋空格＋弱开符）假跨度。
  { re: /\*(\S(?:[^*\n]*\S)?)\*/g, openLen: 1 },
  { re: /~~([^~\n]+)~~/g, openLen: 2 },
  { re: /`([^`\n]+)`/g, openLen: 1, code: true },
  { re: /==([^=\n]+)==/g, openLen: 2 },
]

/**
 * 「选中当前格式文本」（m1-289）比「清除格式」多认三种现行标签：行内 HTML 下划线
 * （`<u>`，m1-286）、上标 `^x^`、下标 `~x~`。后两者眼下还没进 Lezer 语法（m1-287
 * 独立一票），这里按字面形态识别；单 `~` 用前后否定环视，防吃到 `~~删除线~~` 里。
 */
const INLINE_SELECT_RULES: readonly { re: RegExp; openLen: number; code?: boolean }[] = [
  ...INLINE_CLEAR_RULES,
  { re: /<u>([^\n]*?)<\/u>/g, openLen: 3 },
  { re: /\^([^^\n]+)\^/g, openLen: 1 },
  { re: /(?<!~)~([^~\n]+)~(?!~)/g, openLen: 1 },
]

function fencedRanges(text: string): readonly { from: number; to: number }[] {
  const ranges: { from: number; to: number }[] = []
  let open = false
  let start = 0
  let offset = 0
  for (const line of text.split('\n')) {
    const from = offset
    const to = offset + line.length
    offset = to + 1
    if (/^\s{0,3}(?:```|~~~)/.test(line)) {
      if (open) {
        ranges.push({ from: start, to })
        open = false
      } else {
        start = from
        open = true
      }
    }
  }
  if (open) ranges.push({ from: start, to: text.length })
  return ranges
}

interface InlineMarkSpan {
  from: number
  to: number
  edits: { from: number; to: number }[]
}

function collectInlineMarks(text: string): InlineMarkSpan[] {
  const spans: InlineMarkSpan[] = []
  for (const rule of INLINE_CLEAR_RULES) {
    rule.re.lastIndex = 0
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      const from = m.index
      const to = from + m[0].length
      const innerStart = from + rule.openLen
      const innerEnd = innerStart + m[1]!.length
      const edits =
        m[1]!.trim() === ''
          ? [{ from, to }]
          : [
              { from, to: innerStart },
              { from: innerEnd, to },
            ]
      spans.push({ from, to, edits })
    }
  }
  // 嵌套去重：`**a**` 里的 `*a*`、`![alt](s)` 里的 `[alt](s)` 都是外层真标记，
  // 内层只是外层的子串，只清外层一层。
  return spans.filter(
    (span) =>
      !spans.some((other) => other !== span && other.from <= span.from && span.to <= other.to && other.to - other.from > span.to - span.from),
  )
}

/**
 * 清除格式的**判定**：给定整段文本与一段选区，返回要剥掉的标记区间（合并成一次连续替换）。
 * 供 CM6 命令（多 range 时各自调用后合并）与格内 textarea（单区间）共用。
 */
export function clearInlineMarks(
  text: string,
  from: number,
  to: number,
): InlineFormatResult {
  const fenced = fencedRanges(text)
  const isFenced = (spanFrom: number, spanTo: number): boolean =>
    fenced.some((range) => spanFrom < range.to && range.from < spanTo)
  const spans = collectInlineMarks(text).filter((span) => !isFenced(span.from, span.to))
  const targets: InlineMarkSpan[] = []
  if (from === to) {
    const inside = spans
      .filter((span) => span.from < from && from < span.to)
      .sort((a, b) => a.to - a.from - (b.to - b.from))[0]
    if (inside) targets.push(inside)
  } else {
    for (const span of spans) {
      if (span.from < to && from < span.to) targets.push(span)
    }
  }
  const unique = targets.filter(
    (span, index) => targets.findIndex((other) => other.from === span.from && other.to === span.to) === index,
  )
  // 防重叠清扫：真嵌套（`*a **b** c*` 型）里两组匹配只部分交叠，编辑区间相交会打崩
  // ChangeSet；按起点排序、长者优先，起点落在前一个区间内的丢弃。
  const ordered = unique.slice().sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from))
  const kept: InlineMarkSpan[] = []
  let lastTo = -1
  for (const span of ordered) {
    if (span.from >= lastTo) {
      kept.push(span)
      lastTo = span.to
    }
  }
  const edits = kept.flatMap((span) => span.edits).sort((a, b) => a.from - b.from)
  if (edits.length === 0) return unchanged(text, from, to)

  // 合并成一处连续替换：区间取最小到最大，中间的删除逐条落在切片上。
  const editFrom = edits[0]!.from
  const editTo = edits[edits.length - 1]!.to
  let insert = text.slice(editFrom, editTo)
  for (const edit of edits.slice().sort((a, b) => b.from - a.from)) {
    insert = insert.slice(0, edit.from - editFrom) + insert.slice(edit.to - editFrom)
  }
  const newFrom = mapPosition(from, editFrom, editTo, insert.length)
  const newTo = mapPosition(to, editFrom, editTo, insert.length)
  return {
    changed: true,
    text: applyInlineEdit(text, { editFrom, editTo, insert }),
    editFrom,
    editTo,
    insert,
    from: newFrom,
    to: newTo,
  }
}

interface InlineFormatSpan {
  from: number
  to: number
  innerFrom: number
  innerTo: number
  code: boolean
}

/**
 * 全部行内格式跨度（m1-289）：与「清除格式」共用同一套 `INLINE_SELECT_RULES`，
 * 但**不淘汰嵌套**——光标处要自己挑最内层。行内代码内部识别出的格式一律丢弃：
 * 代码里的 `**`／`==`／`<u>` 是字面，不是格式。
 */
function collectInlineFormatSpans(text: string): InlineFormatSpan[] {
  const spans: InlineFormatSpan[] = []
  for (const rule of INLINE_SELECT_RULES) {
    rule.re.lastIndex = 0
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      const from = m.index
      const innerFrom = from + rule.openLen
      spans.push({
        from,
        to: from + m[0].length,
        innerFrom,
        innerTo: innerFrom + m[1]!.length,
        code: rule.code === true,
      })
    }
  }
  const codeSpans = spans.filter((span) => span.code)
  return spans.filter(
    (span) => span.code || !codeSpans.some((code) => code.from < span.from && span.to < code.to),
  )
}

/**
 * 选中当前格式文本（m1-289，Typora `Ctrl+E`）：光标在某段行内格式**内容**里时，
 * 把选区换成该内容区间（不含定界符）；嵌套取最内层。无格式、跨行选区、
 * 或内容本身跨行时不动（返回 changed=false，调用方不 preventDefault、键位链继续下落）。
 */
export function selectFormatSpan(
  text: string,
  from: number,
  to: number,
): InlineFormatResult {
  // 跨行选区不动，绝不把多段文字圈成一段。
  if (text.slice(0, from).split('\n').length !== text.slice(0, to).split('\n').length) {
    return unchanged(text, from, to)
  }
  const fenced = fencedRanges(text)
  const spans = collectInlineFormatSpans(text).filter(
    (span) => !fenced.some((fence) => span.from < fence.to && fence.from < span.to),
  )
  const lineOf = (pos: number): number => text.slice(0, pos).split('\n').length
  const inside = spans
    .filter((span) => span.innerFrom <= to && from <= span.innerTo)
    .filter((span) => lineOf(span.innerFrom) === lineOf(span.innerTo))
    .sort((a, b) => a.innerTo - a.innerFrom - (b.innerTo - b.innerFrom))[0]
  if (!inside) return unchanged(text, from, to)
  if (from === inside.innerFrom && to === inside.innerTo) return unchanged(text, from, to)
  return {
    changed: true,
    text,
    editFrom: from,
    editTo: from,
    insert: '',
    from: inside.innerFrom,
    to: inside.innerTo,
  }
}

/** 链接（m1-278 同型）：选中文本进 `[]`，光标落到 `()` 里；无选区时插 `[]()`。 */
export function insertLinkMarkup(
  text: string,
  from: number,
  to: number,
): InlineFormatResult {
  const selected = text.slice(from, to)
  const insert = `[${selected}]()`
  const caret = from + 1 + (selected.length === 0 ? 0 : selected.length + 2)
  return {
    changed: true,
    text: applyInlineEdit(text, { editFrom: from, editTo: to, insert }),
    editFrom: from,
    editTo: to,
    insert,
    from: caret,
    to: caret,
  }
}

// ---------------------------------------------------------------------------
// 命令表（格内与 CM6 共用的唯一一份定界符真值）
// ---------------------------------------------------------------------------

/** 一条成对标记命令的定界符与守卫开关。 */
export interface InlineMarkupSpec {
  readonly open: string
  readonly close?: string
  readonly options?: WrapMarkupOptions
}

/** 成对标记类行内命令名（高亮、上下标、下划线、行内公式都在内）。 */
export type InlineMarkupCommand =
  | 'format.bold'
  | 'format.italic'
  | 'format.strike'
  | 'format.inlineCode'
  | 'format.underline'
  | 'format.highlight'
  | 'format.superscript'
  | 'format.subscript'
  | 'format.inlineMath'

/** 成对标记类行内命令的定界符与守卫开关（`commands.ts` 的 `run` 由这里派生）。 */
export const INLINE_MARKUP_SPECS: Readonly<Record<InlineMarkupCommand, InlineMarkupSpec>> = {
  'format.bold': { open: '**' },
  'format.italic': { open: '*', options: { runParity: true } },
  'format.strike': { open: '~~' },
  'format.inlineCode': { open: '`' },
  'format.underline': { open: '<u>', close: '</u>' },
  'format.highlight': { open: '==' },
  'format.superscript': { open: '^', options: { guardRuns: true } },
  'format.subscript': { open: '~', options: { guardRuns: true } },
  'format.inlineMath': { open: '$' },
}

/** 表格格内编辑面**已对齐**的命令（Chief #W756 令面：行内一层全对齐，块级一条不搬）。 */
export const CELL_INLINE_COMMANDS = [
  'format.bold',
  'format.italic',
  'format.strike',
  'format.inlineCode',
  'format.underline',
  'format.highlight',
  'format.superscript',
  'format.subscript',
  'format.clear',
  'format.selectFormatText',
  'format.link',
  'format.inlineMath',
] as const

export type CellInlineCommand = (typeof CELL_INLINE_COMMANDS)[number]

const CELL_INLINE_SET: ReadonlySet<string> = new Set(CELL_INLINE_COMMANDS)

/** 该命令在格内编辑面是否经本模块处理（含零键位、只走菜单的三条）。 */
export function isCellInlineCommand(name: string): boolean {
  return CELL_INLINE_SET.has(name)
}

/** 一次格式命令的文本判定：命令名 ＋ 文本 ＋ 选区 → 结果（不认识的名字返回 null）。 */
export function inlineFormatInText(
  name: string,
  text: string,
  from: number,
  to: number,
): InlineFormatResult | null {
  if (name === 'format.clear') return clearInlineMarks(text, from, to)
  if (name === 'format.selectFormatText') return selectFormatSpan(text, from, to)
  if (name === 'format.link') return insertLinkMarkup(text, from, to)
  if (name in INLINE_MARKUP_SPECS) {
    const spec = INLINE_MARKUP_SPECS[name as InlineMarkupCommand]
    return toggleInlineMarkup(text, from, to, spec.open, spec.close ?? spec.open, spec.options ?? {})
  }
  return null
}

/** 格内编辑面的最小接口：`table-edit` 的真 textarea 与单测替身都能喂。 */
export interface CellEditorLike {
  value: string
  selectionStart: number | null
  selectionEnd: number | null
  /** 原生 undo 通道（`execCommand`）所在文档；textarea 天生带，替身可省。 */
  readonly ownerDocument?: Document | null
  setSelectionRange(start: number, end: number): void
  focus(options?: FocusOptions): void
}

/**
 * 在格内编辑面执行一条行内格式命令（m1-308）。
 *
 * 只改 `textarea.value` 与选区：不写回、不提交、不 blur、不退编辑态（收尾手势仍归
 * Enter／Tab／focusout 三条既有路径）。撤销优先走 `document.execCommand('insertText')`
 * ——它进浏览器原生 undo 栈，按 `Ctrl+Z` 能撤到敲字的任何一步；不可用时退回直接赋值
 * （此时浏览器原生 undo 栈被清，格内自建栈不做，回执已说明）。
 */
export function applyInlineFormatToCell(editor: CellEditorLike, name: string): boolean {
  const from = editor.selectionStart ?? editor.value.length
  const to = editor.selectionEnd ?? from
  const result = inlineFormatInText(name, editor.value, from, to)
  if (!result || !result.changed) return false
  return commitInlineResultToCell(editor, result)
}

/**
 * R7-6 2.1.1：格内选区字体——把 `family` 包到 textarea 的选中文字上（空串＝清除）；
 * 无选区返回 false（不插空 span：格内无选区时改字体应走「整篇设置」）。判定复用
 * `applyFontFamilyInText`（与正文选区同一份）。
 */
export function applyFontFamilyToCell(editor: CellEditorLike, family: string): boolean {
  const from = editor.selectionStart ?? editor.value.length
  const to = editor.selectionEnd ?? from
  if (from === to) return false
  const result = applyFontFamilyInText(editor.value, from, to, family)
  if (!result.changed) return false
  return commitInlineResultToCell(editor, result)
}

/**
 * 落笔：先选中「要被替换的区间」，再让浏览器以 insertText 写一个新值——
 * 这样进的是原生 undo 栈（Ctrl+Z 可逐步回退），而不是清空栈的整值赋值。
 * execCommand 不存在（jsdom、部分内嵌浏览器）或抛错时退回整值赋值，功能语义一致。
 */
function commitInlineResultToCell(editor: CellEditorLike, result: InlineFormatResult): boolean {
  const doc = editor.ownerDocument
  if (doc !== undefined && doc !== null && typeof doc.execCommand === 'function') {
    try {
      editor.focus({ preventScroll: true })
      editor.setSelectionRange(result.editFrom, result.editTo)
      if (doc.execCommand('insertText', false, result.insert)) {
        editor.setSelectionRange(result.from, result.to)
        return true
      }
    } catch {
      // 落到下面的直接赋值
    }
  }
  editor.value = result.text
  editor.setSelectionRange(result.from, result.to)
  return true
}

