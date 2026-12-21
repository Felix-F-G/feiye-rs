/**
 * 状态栏字数（M1-238）的计数口径，纯函数。
 *
 * 票面写死，别在这里「顺手优化」口径：
 * - 汉字：CJK 统一表意文字每字计 1（U+4E00–U+9FFF 及扩展 A 区 U+3400–U+4DBF，
 *   全角空白 U+3000 不算汉字）；
 * - 英文／数字：连续拉丁字母或数字串计 1 词——`hello`＝1、`hello123`＝1、`v2`＝1；
 * - 空白（空格、制表、换行、全角空格）与中英标点一律不计（标点只起分隔作用）。
 *
 * 不做字符数／行数／段数／选中区间字数：状态栏只有一个「字数」。
 */
const CJK_IDEOGRAPH = /[\u3400-\u4DBF\u4E00-\u9FFF]/g

/** 拉丁字母与数字的连续串——`foo-bar` 断成两串，计 2。 */
const LATIN_DIGIT_RUN = /[A-Za-z0-9]+/g

export function countWords(text: string): number {
  const han = text.match(CJK_IDEOGRAPH)?.length ?? 0
  const words = text.match(LATIN_DIGIT_RUN)?.length ?? 0
  return han + words
}
