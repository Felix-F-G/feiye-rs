/**
 * `==高亮==` 行内高亮的 Lezer 扩展（M1-9 / ADR-0010）。
 *
 * 与 markdown-core 的 remark 侧（micromark highlight 扩展）两态同源，判定逐条对齐：
 * - 固定双符 `==`：三连以上不产任何分隔符（remark 侧 tokenizer `previous === '='`
 *   nok + `size > 1` nok 同判）；前一字符是转义产物 `\=` 时例外（remark 侧
 *   characterEscape 例外同判）——`\===x==` 两侧都从转义符之后的真 run 头开配对。
 * - flanking 沿 Strikethrough 同族的 addDelimiter 开闭公式，但 Punctuation 取
 *   `/\p{P}\p{S}/u`：Lezer 内置 Punctuation 只覆盖 ASCII，`==「x」==` 这类全角
 *   标点会与 remark 侧（micromark unicodePunctuation）分叉。
 * - 样式单源（ADR-0010）：编辑态类 `cm-md-highlight` 的样式在 themes/base.css 的
 *   一条规则（`mark, .cm-md-highlight`），本扩展不挂 HighlightStyle tags，
 *   不制造第二份样式来源。
 */
import type { InlineContext, MarkdownConfig } from '@lezer/markdown'

const CODE_EQUAL_SIGN = 61
const CODE_BACKSLASH = 92

const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }

/** 与 remark 侧 unicodePunctuation 同源（micromark-util-character：/\p{P}|\p{S}/u）。 */
const PUNCTUATION = /[\p{P}\p{S}]/u

export const Highlight: MarkdownConfig = {
  defineNodes: [{ name: 'Highlight' }, { name: 'HighlightMark' }],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        // 固定双符：非 `=`、后随非 `=`、三连以上的起点，都不作数。
        if (
          next !== CODE_EQUAL_SIGN ||
          cx.char(pos + 1) !== CODE_EQUAL_SIGN ||
          cx.char(pos + 2) === CODE_EQUAL_SIGN
        ) {
          return -1
        }
        // 前一字符也是 `=`：仅当它是转义产物（`\=`，奇数反斜杠）时本位才是有效 run 头。
        if (cx.char(pos - 1) === CODE_EQUAL_SIGN && !precedingEqualsEscaped(cx, pos)) {
          return -1
        }
        const before = cx.slice(pos - 1, pos)
        const after = cx.slice(pos + 2, pos + 3)
        const sBefore = /\s|^$/.test(before)
        const sAfter = /\s|^$/.test(after)
        const pBefore = PUNCTUATION.test(before)
        const pAfter = PUNCTUATION.test(after)
        // 开闭公式与 remark 侧 `_open = !after || (after === 标点 && Boolean(before))`
        // 逻辑等价（gfm-strikethrough@2.1.0 同族；doc 起点 cx.slice 串为空，两侧都按空白算）。
        return cx.addDelimiter(
          HighlightDelim,
          pos,
          pos + 2,
          !sAfter && (!pAfter || sBefore || pBefore),
          !sBefore && (!pBefore || sAfter || pAfter),
        )
      },
      after: 'Emphasis',
    },
  ],
}

/**
 * pos 前紧邻的 `=`（可连成一串）是否为转义产物：越过连续 `=` 后数连续反斜杠，
 * 奇数为转义。remark 侧以「最后一事件是 characterEscape」同判。
 * 越过块前缀下界时 `cx.char` 返回 NaN，循环自然停——块前缀不以 `=`/`\` 收尾，无歧义。
 */
function precedingEqualsEscaped(cx: InlineContext, pos: number): boolean {
  let i = pos - 1
  while (i >= cx.offset && cx.char(i) === CODE_EQUAL_SIGN) i -= 1
  let backslashes = 0
  while (i >= cx.offset && cx.char(i) === CODE_BACKSLASH) {
    backslashes += 1
    i -= 1
  }
  return backslashes % 2 === 1
}
