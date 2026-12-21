import { describe, expect, it } from 'vitest'

import {
  RECENT_FILES_LIMIT,
  hasRecentFile,
  normalizeRecentFiles,
  pushRecentFile,
  recentFileKey,
  removeRecentFile,
} from './recent-files'

const LIMIT = RECENT_FILES_LIMIT

describe('recentFileKey（Windows 不区分大小写）', () => {
  it('反斜杠与大小写都归一，两种写法同键', () => {
    expect(recentFileKey('C:\\Users\\A\\Note.MD')).toBe(recentFileKey('c:/users/a/note.md'))
  })

  it('不同文件不同键', () => {
    expect(recentFileKey('C:\\a\\b.md')).not.toBe(recentFileKey('C:\\a\\c.md'))
  })
})

describe('normalizeRecentFiles（坏数据不许抛）', () => {
  it('非数组一律空列表', () => {
    expect(normalizeRecentFiles(undefined)).toEqual([])
    expect(normalizeRecentFiles(null)).toEqual([])
    expect(normalizeRecentFiles('C:\\a.md')).toEqual([])
    expect(normalizeRecentFiles({ 0: 'C:\\a.md' })).toEqual([])
  })

  it('非字符串与空串项丢弃，顺序保留', () => {
    expect(normalizeRecentFiles(['C:\\a.md', 42, '', '   ', null, 'C:\\b.md'])).toEqual([
      'C:\\a.md',
      'C:\\b.md',
    ])
  })

  it('不区分大小写去重，保留首次出现（更近的那条）', () => {
    expect(normalizeRecentFiles(['C:\\A\\x.md', 'c:/a/X.md', 'C:\\b.md'])).toEqual([
      'C:\\A\\x.md',
      'C:\\b.md',
    ])
  })

  it('超上限截断，多一个都不留', () => {
    const input = Array.from({ length: LIMIT + 3 }, (_, i) => `C:\\n${i}.md`)
    expect(normalizeRecentFiles(input)).toHaveLength(LIMIT)
    expect(normalizeRecentFiles(input)[0]).toBe('C:\\n0.md')
  })

  it('上限就是 10', () => {
    expect(LIMIT).toBe(10)
  })
})

describe('pushRecentFile（倒序 / 上限 / 去重）', () => {
  it('新条目进头部，最近时间倒序', () => {
    const a = pushRecentFile([], 'C:\\a.md')
    const b = pushRecentFile(a, 'C:\\b.md')
    expect(b).toEqual(['C:\\b.md', 'C:\\a.md'])
  })

  it('重开旧文件只前移不重复，且改写为新写法', () => {
    const list = ['C:\\b.md', 'C:\\A\\x.md']
    expect(pushRecentFile(list, 'c:/a/X.md')).toEqual(['c:/a/X.md', 'C:\\b.md'])
  })

  it('超上限丢最旧的那条', () => {
    let list: string[] = []
    for (let i = 0; i < LIMIT + 1; i += 1) list = pushRecentFile(list, `C:\\n${i}.md`)
    expect(list).toHaveLength(LIMIT)
    expect(list[0]).toBe(`C:\\n${LIMIT}.md`)
    expect(list).not.toContain('C:\\n0.md')
  })

  it('空串不进列表（打开失败的路径不许污染）', () => {
    expect(pushRecentFile(['C:\\a.md'], '')).toEqual(['C:\\a.md'])
    expect(pushRecentFile(['C:\\a.md'], '   ')).toEqual(['C:\\a.md'])
  })

  it('不改入参（设置对象不可变，靠引用变化触发重渲染）', () => {
    const list = ['C:\\a.md']
    pushRecentFile(list, 'C:\\b.md')
    expect(list).toEqual(['C:\\a.md'])
  })
})

describe('removeRecentFile（失效路径剔除）', () => {
  it('大小写不敏感地剔掉', () => {
    expect(removeRecentFile(['C:\\A\\x.md', 'C:\\b.md'], 'c:/a/X.md')).toEqual(['C:\\b.md'])
  })

  it('不在列表里就是原样', () => {
    expect(removeRecentFile(['C:\\a.md'], 'C:\\zzz.md')).toEqual(['C:\\a.md'])
  })

  it('剔掉无效项顺带归一（列表永远干净）', () => {
    expect(removeRecentFile(['C:\\a.md', 'C:\\a.md'], 'C:\\zzz.md')).toEqual(['C:\\a.md'])
  })

  it('剔空后是空数组，不是 null（菜单据此置灰）', () => {
    expect(removeRecentFile(['C:\\a.md'], 'C:\\a.md')).toEqual([])
  })
})

describe('hasRecentFile', () => {
  it('同文件不同写法算在场', () => {
    expect(hasRecentFile(['C:\\A\\x.md'], 'c:/a/x.md')).toBe(true)
  })

  it('不在场为 false', () => {
    expect(hasRecentFile(['C:\\a.md'], 'C:\\b.md')).toBe(false)
  })
})
