import { describe, expect, it } from 'vitest'
import { applyLineEndings, captureLineEndings } from './eol'

describe('captureLineEndings', () => {
  it('CRLF 文件归一成 LF，并记住每行换行', () => {
    const captured = captureLineEndings('a\r\nb\r\n')

    expect(captured.normalized).toBe('a\nb\n')
    expect(captured.dominant).toBe('\r\n')
    expect(captured.lines).toEqual(['a', 'b', ''])
    expect(captured.separators).toEqual(['\r\n', '\r\n', null])
  })

  it('LF / CR / 混合换行都按行记录', () => {
    const captured = captureLineEndings('a\nb\rc\r\nd')

    expect(captured.normalized).toBe('a\nb\nc\nd')
    expect(captured.mixed).toBe(true)
    expect(captured.lines).toEqual(['a', 'b', 'c', 'd'])
    expect(captured.separators).toEqual(['\n', '\r', '\r\n', null])
  })

  it('主导换行取出现最多的；打平按 CRLF（Windows 目标）', () => {
    expect(captureLineEndings('a\nb\r\nc\r\n').dominant).toBe('\r\n')
    expect(captureLineEndings('a\tb').dominant).toBe('\r\n')
  })

  it('空文件不崩', () => {
    const captured = captureLineEndings('')
    expect(captured.normalized).toBe('')
    expect(captured.lines).toEqual([''])
    expect(captured.separators).toEqual([null])
  })
})

describe('applyLineEndings', () => {
  it('没改过时逐字节还原（CRLF）', () => {
    const raw = '# 标题\r\n\r\n正文\r\n'
    const captured = captureLineEndings(raw)

    expect(applyLineEndings(captured.normalized, captured)).toBe(raw)
  })

  it('混合换行没改过也能逐行还原', () => {
    const raw = 'a\r\nb\nc\rd'
    const captured = captureLineEndings(raw)

    expect(applyLineEndings(captured.normalized, captured)).toBe(raw)
  })

  it('混合换行改过之后统一成主导换行', () => {
    const captured = captureLineEndings('a\r\nb\nc\r\n')

    // 编辑器里把 b 改成 B（LF 表示）；混合 + 已改 → 全部主导换行
    expect(applyLineEndings('a\nB\nc\n', captured)).toBe('a\r\nB\r\nc\r\n')
  })

  it('纯 CRLF 文件改一行，其余行仍是 CRLF', () => {
    const captured = captureLineEndings('a\r\nb\r\nc\r\n')

    expect(applyLineEndings('a\nB\nc\n', captured)).toBe('a\r\nB\r\nc\r\n')
  })

  it('新增行用主导换行', () => {
    const captured = captureLineEndings('a\r\nb')

    expect(applyLineEndings('a\nb\nnew', captured)).toBe('a\r\nb\r\nnew')
  })

  it('原文件末尾没有换行时不硬加', () => {
    const captured = captureLineEndings('a\r\nb')

    expect(applyLineEndings('a\nb', captured)).toBe('a\r\nb')
  })

  it('CRLF 文件末尾换行保留', () => {
    const captured = captureLineEndings('a\r\n')

    expect(applyLineEndings('a\n', captured)).toBe('a\r\n')
  })

  it('BOM 与内容一起原样还原', () => {
    const raw = '\uFEFFa\r\nb\r\n'
    const captured = captureLineEndings(raw)

    expect(captured.normalized).toBe('\uFEFFa\nb\n')
    expect(applyLineEndings(captured.normalized, captured)).toBe(raw)
  })

  it('未捕获（null）时原样返回', () => {
    expect(applyLineEndings('a\nb', null)).toBe('a\nb')
  })
})

/**
 * m1-296：新文档换行的平台缺省。
 *
 * 缺省参数 `'\r\n'` 让既有调用逐字不变；mac 把 `'\n'` 传进来时，只有**没有换行可循**
 * 的文本（空文档／单行文件）才落到这一档，已有换行的文件仍尊重文件自己。
 */
describe('captureLineEndings：无换行时的平台缺省（m1-296）', () => {
  it('空文本取调用方给的缺省', () => {
    expect(captureLineEndings('', '\n').dominant).toBe('\n')
    expect(captureLineEndings('', '\r\n').dominant).toBe('\r\n')
    // 缺省参数仍是 CRLF（Windows 现网）
    expect(captureLineEndings('').dominant).toBe('\r\n')
  })

  it('单行无换行文件同样取缺省', () => {
    expect(captureLineEndings('一行字', '\n').dominant).toBe('\n')
    expect(captureLineEndings('一行字', '\n').normalized).toBe('一行字')
  })

  it('文件里已有换行时缺省不生效（打开始终尊重原文件）', () => {
    expect(captureLineEndings('a\r\nb', '\n').dominant).toBe('\r\n')
    expect(captureLineEndings('a\nb', '\r\n').dominant).toBe('\n')
  })

  it('mac 缺省下 applyLineEndings 把新敲的行写成 LF', () => {
    const captured = captureLineEndings('a', '\n')
    expect(applyLineEndings('a\nb', captured)).toBe('a\nb')
  })
})
