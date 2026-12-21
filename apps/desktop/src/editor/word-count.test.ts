/**
 * 状态栏字数口径（M1-238 票面写死）：汉字按字、英文与数字的连续串按词、空白与
 * 标点不计。每例都断具体数——只断「大于 0」的话，口径做歪也照样绿。
 */
import { describe, expect, it } from 'vitest'
import { countWords } from './word-count'

describe('countWords（M1-238 状态栏字数口径）', () => {
  it('纯中文：每个汉字计 1', () => {
    expect(countWords('中文测试内容')).toBe(6)
    expect(countWords('一')).toBe(1)
  })

  it('扩展 A 区汉字同样每字计 1（U+3400–U+4DBF）', () => {
    expect(countWords('㐀㐁㐂')).toBe(3)
  })

  it('纯英文：连续拉丁字母串计 1 词，不分大小写', () => {
    expect(countWords('hello')).toBe(1)
    expect(countWords('hello world')).toBe(2)
    expect(countWords('HELLO')).toBe(1)
  })

  it('数字串：连续数字计 1 词；字母与数字连写也只计 1', () => {
    expect(countWords('2026')).toBe(1)
    expect(countWords('hello123')).toBe(1)
    expect(countWords('v2')).toBe(1)
    // 2026(1)＋年(1)＋v2(1)＋hello123(1)
    expect(countWords('2026 年 v2 hello123')).toBe(4)
  })

  it('中英混排：汉字逐字＋英文数字按串，互不干扰', () => {
    // 你好(2)＋hello(1)＋世界(2)
    expect(countWords('你好 hello 世界')).toBe(5)
    // 中(1)＋A(1)＋文(1)
    expect(countWords('中A文')).toBe(3)
  })

  it('空白不计：空格、制表、换行、全角空格都不计', () => {
    expect(countWords('   \n\t\u3000  ')).toBe(0)
    // a(1)＋b(1)＋c(1)，空白只起分隔
    expect(countWords('a\tb\nc')).toBe(3)
    expect(countWords('a\u3000b')).toBe(2)
  })

  it('标点不计：中英文标点都不计，也起分隔作用', () => {
    // 你好世界(4)＋Hello(1)＋world(1)
    expect(countWords('你好，世界！Hello, world.')).toBe(6)
    expect(countWords('—— …… 、。')).toBe(0)
    // 标点不能把两串字母粘成一串，也不能把它们算成额外的词
    expect(countWords('foo-bar')).toBe(2)
  })

  it('空文档计 0', () => {
    expect(countWords('')).toBe(0)
  })
})
