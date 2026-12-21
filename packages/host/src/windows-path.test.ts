import { describe, expect, it } from 'vitest'
import {
  MAX_PATH,
  baseName,
  dirName,
  isLongPath,
  isWindowsAbsolutePath,
  joinWindows,
  splitLongPrefix,
  toLongPath,
} from './windows-path'

/** 长到必须加 `\\?\` 前缀的盘符路径。 */
const LONG_DRIVE_PATH = `C:\\very\\${'nested\\'.repeat(40)}file.md`
/** 同样长的 UNC 路径。 */
const LONG_UNC_PATH = `\\\\server\\share\\${'nested\\'.repeat(40)}file.md`

describe('isWindowsAbsolutePath', () => {
  it('认盘符、正反斜杠、UNC 与已加前缀的长路径', () => {
    expect(isWindowsAbsolutePath('C:\\a\\b.md')).toBe(true)
    expect(isWindowsAbsolutePath('c:/a/b.md')).toBe(true)
    expect(isWindowsAbsolutePath('\\\\server\\share\\b.md')).toBe(true)
    expect(isWindowsAbsolutePath('\\\\?\\C:\\a\\b.md')).toBe(true)
  })

  it('相对路径与裸盘符不算绝对路径', () => {
    expect(isWindowsAbsolutePath('a\\b.md')).toBe(false)
    expect(isWindowsAbsolutePath('.\\b.md')).toBe(false)
    expect(isWindowsAbsolutePath('C:')).toBe(false)
    expect(isWindowsAbsolutePath('')).toBe(false)
  })
})

describe('toLongPath', () => {
  it(`短路径（<${MAX_PATH}）原样返回`, () => {
    expect(toLongPath('C:\\docs\\a.md')).toBe('C:\\docs\\a.md')
  })

  it('超长盘符路径加 \\\\?\\ 前缀', () => {
    expect(LONG_DRIVE_PATH.length).toBeGreaterThanOrEqual(MAX_PATH)
    expect(toLongPath(LONG_DRIVE_PATH)).toBe(`\\\\?\\${LONG_DRIVE_PATH}`)
  })

  it('超长 UNC 路径转成 \\\\?\\UNC\\ 形式', () => {
    const result = toLongPath(LONG_UNC_PATH)
    expect(result.startsWith('\\\\?\\UNC\\')).toBe(true)
    // 不能再套一层 \\?\ 变成非法路径
    expect(result).toBe(`\\\\?\\UNC\\${LONG_UNC_PATH.slice(2)}`)
  })

  it('已带前缀不重复加', () => {
    const already = `\\\\?\\${LONG_DRIVE_PATH}`
    expect(toLongPath(already)).toBe(already)
    expect(toLongPath('\\\\?\\UNC\\server\\share\\a.md')).toBe('\\\\?\\UNC\\server\\share\\a.md')
  })

  it('相对路径不加前缀（加了就没有语义了）', () => {
    const relative = `${'nested\\'.repeat(60)}a.md`
    expect(toLongPath(relative)).toBe(relative)
  })
})

describe('isLongPath / splitLongPrefix', () => {
  it('识别两种长路径前缀', () => {
    expect(isLongPath('\\\\?\\C:\\a.md')).toBe(true)
    expect(isLongPath('\\\\?\\UNC\\s\\share\\a.md')).toBe(true)
    expect(isLongPath('C:\\a.md')).toBe(false)

    expect(splitLongPrefix('\\\\?\\UNC\\s\\share\\a.md')).toEqual({
      prefix: '\\\\?\\UNC\\',
      unqualified: 's\\share\\a.md',
    })
    expect(splitLongPrefix('\\\\?\\C:\\a.md')).toEqual({
      prefix: '\\\\?\\',
      unqualified: 'C:\\a.md',
    })
    expect(splitLongPrefix('C:\\a.md')).toEqual({ prefix: '', unqualified: 'C:\\a.md' })
  })
})

describe('baseName', () => {
  it('取最后一段，盘符/UNC/长路径都对', () => {
    expect(baseName('C:\\docs\\a.md')).toBe('a.md')
    expect(baseName('C:\\docs\\a.md\\')).toBe('a.md')
    expect(baseName('\\\\server\\share\\a.md')).toBe('a.md')
    expect(baseName(`\\\\?\\${LONG_DRIVE_PATH}`)).toBe('file.md')
    expect(baseName('C:\\')).toBe('C:')
  })
})

describe('dirName', () => {
  it('盘符路径回到上级目录，盘根保留反斜杠', () => {
    expect(dirName('C:\\docs\\a.md')).toBe('C:\\docs')
    expect(dirName('C:\\a.md')).toBe('C:\\')
    expect(dirName('C:/docs/a.md')).toBe('C:/docs')
  })

  it('UNC 与长路径保持原风格与前缀', () => {
    expect(dirName('\\\\server\\share\\docs\\a.md')).toBe('\\\\server\\share\\docs')
    expect(dirName('\\\\server\\share\\a.md')).toBe('\\\\server\\share')
    expect(dirName(`\\\\?\\${LONG_DRIVE_PATH}`)).toBe(
      `\\\\?\\${LONG_DRIVE_PATH.slice(0, -'file.md'.length - 1)}`,
    )
  })

  it('没有分隔符时返回原值', () => {
    expect(dirName('a.md')).toBe('a.md')
  })
})

describe('joinWindows', () => {
  it('只在缺分隔符时补反斜杠', () => {
    expect(joinWindows('C:\\docs', 'a.md')).toBe('C:\\docs\\a.md')
    expect(joinWindows('C:\\docs\\', 'a.md')).toBe('C:\\docs\\a.md')
    expect(joinWindows('', 'a.md')).toBe('a.md')
  })
})
