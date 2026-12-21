/**
 * HTML 字符引用（实体）的**源码级**解码（M0-20 CI-8）。
 *
 * 为什么在 markdown-core：编辑期（editor-core 的装饰管线）与将来任何源码级消费者
 * 需要同一条规则；这里不碰 DOM、不碰 remark，只吃源码切片、吐字符。
 *
 * 口径（对齐 CommonMark / HTML）：
 * - 只认**完整**引用：`&name;`、`&#123;`、`&#x1F600;`。残缺、夹空格、多个 `&` 一律 `null`，
 *   调用方保留源码（绝不吞字）。
 * - 命名实体复用 micromark 的实体表（`decode-named-character-reference`，2000+ 条），
 *   不在这里手写；未知命名实体返回 `null`。
 * - 数字实体自己转：0、代理区、> U+10FFFF 按 HTML 规范换成 U+FFFD；
 *   0x80–0x9F 的 C1 控制字符按 Windows-1252 映射（`&#128;` → `€`）。
 */
import { decodeNamedCharacterReference } from 'decode-named-character-reference'

/** `&` + 十进制(1–7) / 十六进制(1–6) / 命名(1–32) + `;`，整串恰好一个引用。 */
const REFERENCE = /^&(?:#([0-9]{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,31}));$/

/**
 * C1 控制字符（U+0080–U+009F）按 HTML 规范的 Windows-1252 映射表。
 * 与浏览器、CommonMark 参考实现一致；表里没有的码位（0x81/0x8D/0x8F/0x90/0x9D）保持原码位。
 */
const C1_REPLACEMENTS: Readonly<Record<number, number>> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
}

function decodeNumeric(codePoint: number): string {
  if (
    !Number.isInteger(codePoint) ||
    codePoint === 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return '\uFFFD'
  }
  return String.fromCodePoint(C1_REPLACEMENTS[codePoint] ?? codePoint)
}

/**
 * 解码一个**完整的**字符引用切片（含首尾 `&` / `;`）。
 *
 * @param raw 源码切片，例如 `&amp;` / `&#65;` / `&#x41;`；零基、半开区间由调用方切好。
 * @returns 解码后的字符；不是完整引用、或命名实体不认识时返回 `null`（调用方保留源码）。
 */
export function decodeCharacterReference(raw: string): string | null {
  const match = REFERENCE.exec(raw)
  if (!match) return null
  const [, decimal, hexadecimal, named] = match
  if (decimal !== undefined) return decodeNumeric(Number(decimal))
  if (hexadecimal !== undefined) return decodeNumeric(Number.parseInt(hexadecimal, 16))
  if (named === undefined) return null
  const decoded = decodeNamedCharacterReference(named)
  return decoded === false ? null : decoded
}
