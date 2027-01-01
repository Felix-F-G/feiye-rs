/**
 * R7-6 2.1.1：选区字体（行内 HTML span）纯函数判定单测。
 * 覆盖：无选区插空 span、选区包裹、换字体＝替换不叠层、清除（默认）、字族名净化、
 * 相邻/重叠 span 剥壳不改文字。
 */
import { describe, expect, it } from 'vitest'
import {
  applyFontFamilyInText,
  applyFontFamilyToCell,
  fontFamilySpanOpen,
  sanitizeFontFamilyName,
} from './inline-format'

describe('R7-6 2.1.1 选区字体（行内 span）', () => {
  it('字族名净化：去掉 ;{}<> 引号反斜杠，压空白、限长；空/纯空白 → 空串', () => {
    expect(sanitizeFontFamilyName('  Microsoft YaHei  ')).toBe('Microsoft YaHei')
    expect(sanitizeFontFamilyName('思源宋体')).toBe('思源宋体')
    expect(sanitizeFontFamilyName('a;b{c}<d>"e"\'f\\g')).toBe('abcdefg')
    expect(sanitizeFontFamilyName('   ')).toBe('')
    expect(fontFamilySpanOpen('')).toBe('')
    expect(fontFamilySpanOpen('SimSun')).toBe(`<span style="font-family: 'SimSun'">`)
  })

  it('有选区：包一层 span，选区留在文字上；空选区：插空 span、光标落中间', () => {
    const wrapped = applyFontFamilyInText('第一段普通文本', 0, 3, 'Microsoft YaHei')
    expect(wrapped.changed).toBe(true)
    expect(wrapped.text).toBe(`<span style="font-family: 'Microsoft YaHei'">第一段</span>普通文本`)
    expect(wrapped.text.slice(wrapped.from, wrapped.to)).toBe('第一段')

    const empty = applyFontFamilyInText('abcd', 2, 2, 'SimSun')
    expect(empty.changed).toBe(true)
    expect(empty.text).toBe(`ab<span style="font-family: 'SimSun'"></span>cd`)
    // 空 span 插在偏移 2 处：光标落在开、闭标签之间（开标签起点 2 + 开标签长）。
    expect(empty.from).toBe(fontFamilySpanOpen('SimSun').length)
    expect(empty.from).toBe(empty.to)
  })

  it('换字体＝替换既有 span，不叠第二层；选区在 span 内也能换', () => {
    const doc = `<span style="font-family: 'Microsoft YaHei'">第一段</span>普通文本`
    const contentFrom = doc.indexOf('第一段')
    const changed = applyFontFamilyInText(doc, contentFrom, contentFrom + 3, 'SimSun')
    expect(changed.changed).toBe(true)
    expect(changed.text).toBe(`<span style="font-family: 'SimSun'">第一段</span>普通文本`)
    expect(changed.text).not.toContain('Microsoft YaHei')
    // 重复换同一字体不产生第二层。
    const again = applyFontFamilyInText(changed.text, changed.from, changed.to, 'SimSun')
    expect(again.text).toBe(changed.text)
  })

  it('清除（family 空串）：剥掉选区内字体 span、留文字；无可清 → 不动笔', () => {
    const doc = `前<span style="font-family: 'SimSun'">第一段</span>后`
    const cleared = applyFontFamilyInText(doc, 0, doc.length, '')
    expect(cleared.changed).toBe(true)
    expect(cleared.text).toBe('前第一段后')
    const noop = applyFontFamilyInText('纯文本', 0, 2, '')
    expect(noop.changed).toBe(false)
    expect(noop.text).toBe('纯文本')
  })

  it('清除：选区内有 span 但选到文字之外一点（只包住 span 一部分）也能剥干净', () => {
    const doc = `<span style="font-family: 'SimSun'">abcd</span>`
    // 选区只覆盖「bc」——与 span 重叠即剥壳。
    const cleared = applyFontFamilyInText(doc, 40, 42, '')
    expect(cleared.changed).toBe(true)
    expect(cleared.text).toBe('abcd')
  })
})

describe('R7-6 2.1.2 表格格内选区字体（applyFontFamilyToCell）', () => {
  function fakeCell(value: string, start: number, end: number) {
    return {
      value,
      selectionStart: start,
      selectionEnd: end,
      ownerDocument: null,
      setSelectionRange(s: number, e: number) {
        this.selectionStart = s
        this.selectionEnd = e
      },
      focus() {},
    }
  }

  it('格内选中文字 → 只包选中部分；无选区不落笔；空串清除', () => {
    const cell = fakeCell('苹果派', 0, 2)
    expect(applyFontFamilyToCell(cell, 'Microsoft YaHei')).toBe(true)
    expect(cell.value).toBe(`<span style="font-family: 'Microsoft YaHei'">苹果</span>派`)
    // 选区落在「苹果」文字上（开标签之后）。
    expect(cell.value.slice(cell.selectionStart!, cell.selectionEnd!)).toBe('苹果')
    // 换字体＝替换，不叠层。
    expect(applyFontFamilyToCell(cell, 'SimSun')).toBe(true)
    expect(cell.value).toBe(`<span style="font-family: 'SimSun'">苹果</span>派`)
    expect(cell.value).not.toContain('Microsoft YaHei')
    // 清除（空串）→ 留下文字。
    const start = cell.value.indexOf('苹果')
    const cleared = fakeCell(cell.value, start, start + 2)
    expect(applyFontFamilyToCell(cleared, '')).toBe(true)
    expect(cleared.value).toBe('苹果派')
    // 无选区 → 不落笔（格内无选区时由调用方回落整篇设置）。
    const noSel = fakeCell('苹果派', 1, 1)
    expect(applyFontFamilyToCell(noSel, 'SimSun')).toBe(false)
    expect(noSel.value).toBe('苹果派')
  })
})
