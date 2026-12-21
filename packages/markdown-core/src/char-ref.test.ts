/**
 * M0-20 CI-8：HTML 字符引用的源码级解码。
 *
 * 口径（票面）：
 * - 只认**完整**的字符引用（`&` + 名/数字 + `;`），残缺的返回 `null`，调用方保留源码。
 * - 未知命名实体返回 `null`（不吞字符）；lezer 会把 `&notarealentity;` 也标成 `Entity`，
 *   所以这条必须靠解码结果判定，不能靠节点存在。
 * - 数字实体自己转，非法码位（0、代理区、> 0x10FFFF）按 HTML 规范换成 U+FFFD；
 *   C1 控制字符按 HTML 规范的 Windows-1252 映射表（`&#128;` → `€`）。
 */
import { describe, expect, test } from 'vitest'
import { decodeCharacterReference } from './char-ref'

describe('decodeCharacterReference：合法引用', () => {
  test('命名实体', () => {
    expect(decodeCharacterReference('&amp;')).toBe('&')
    expect(decodeCharacterReference('&lt;')).toBe('<')
    expect(decodeCharacterReference('&nbsp;')).toBe('\u00a0')
    expect(decodeCharacterReference('&copy;')).toBe('©')
    expect(decodeCharacterReference('&hellip;')).toBe('…')
  })

  test('十进制数字实体', () => {
    expect(decodeCharacterReference('&#65;')).toBe('A')
    expect(decodeCharacterReference('&#32;')).toBe(' ')
    expect(decodeCharacterReference('&#20320;')).toBe('你')
  })

  test('十六进制数字实体（大小写 `x` 都认）', () => {
    expect(decodeCharacterReference('&#x41;')).toBe('A')
    expect(decodeCharacterReference('&#X41;')).toBe('A')
    expect(decodeCharacterReference('&#x1F600;')).toBe('😀')
  })

  test('C1 控制字符按 Windows-1252 映射（`&#128;` → 欧元符号）', () => {
    expect(decodeCharacterReference('&#128;')).toBe('€')
    expect(decodeCharacterReference('&#150;')).toBe('–')
  })
})

describe('decodeCharacterReference：未知 / 非法 → null（调用方保留源码）', () => {
  test('未知命名实体', () => {
    expect(decodeCharacterReference('&notarealentity;')).toBeNull()
    expect(decodeCharacterReference('&NOSUCHNAME;')).toBeNull()
  })

  test('残缺引用', () => {
    expect(decodeCharacterReference('&amp')).toBeNull()
    expect(decodeCharacterReference('&#')).toBeNull()
    expect(decodeCharacterReference('&#;')).toBeNull()
    expect(decodeCharacterReference('&#x;')).toBeNull()
    expect(decodeCharacterReference('&;')).toBeNull()
    expect(decodeCharacterReference('&')).toBeNull()
    expect(decodeCharacterReference('')).toBeNull()
  })

  test('夹带其它字符（不是一个引用）', () => {
    expect(decodeCharacterReference('&amp; ')).toBeNull()
    expect(decodeCharacterReference(' &amp;')).toBeNull()
    expect(decodeCharacterReference('&&amp;')).toBeNull()
    expect(decodeCharacterReference('&am p;')).toBeNull()
  })

  test('非法码位换成 U+FFFD，不抛错', () => {
    expect(decodeCharacterReference('&#0;')).toBe('\uFFFD')
    expect(decodeCharacterReference('&#xD800;')).toBe('\uFFFD')
    expect(decodeCharacterReference('&#x110000;')).toBe('\uFFFD')
  })

  test('超出 CommonMark 上限的数字实体（>7 位十进制 / >6 位十六进制）不认', () => {
    expect(decodeCharacterReference('&#00000065;')).toBeNull()
    expect(decodeCharacterReference('&#x0000041;')).toBeNull()
  })
})
