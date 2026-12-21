/**
 * M1-233 快速打开的候选摊平与打分（纯函数腿）。
 *
 * 这里钉的是「子串必中」这条不能让步的口径：子序列模糊只做加分项，任何连续片段
 * 命中都必须出现在结果里且排在纯模糊命中之前。断言的路径口径按 Windows 真盘写
 * （绝对路径 + 反斜杠），归一的事在模块里做，调用方不需要预处理。
 */
import type { WorkspaceEntry } from '@md-studio/host'
import { describe, expect, it } from 'vitest'

import {
  directoryOf,
  fileNameOf,
  flattenWorkspaceFiles,
  scoreMatch,
  searchQuickOpen,
} from './filter'

function file(name: string, path: string): WorkspaceEntry {
  return { name, path, kind: 'file' }
}

function dir(name: string, path: string, children: readonly WorkspaceEntry[]): WorkspaceEntry {
  return { name, path, kind: 'directory', children }
}

/** 一棵两层的工作区树：编辑器目录 + 根层两篇笔记。 */
const TREE: readonly WorkspaceEntry[] = [
  dir('editor', 'C:\\notes\\editor', [
    file('co.md', 'C:\\notes\\editor\\co.md'),
    file('quick-open.ts.md', 'C:\\notes\\editor\\quick-open.ts.md'),
  ]),
  file('周报.md', 'C:\\notes\\周报.md'),
]

const FILES = flattenWorkspaceFiles(TREE, 'C:\\notes')

describe('flattenWorkspaceFiles：只收文件，展示路径相对工作区根', () => {
  it('递归摊平，目录不进候选，路径原样保留', () => {
    expect(FILES.map((item) => item.path)).toEqual([
      'C:\\notes\\editor\\co.md',
      'C:\\notes\\editor\\quick-open.ts.md',
      'C:\\notes\\周报.md',
    ])
    expect(FILES.map((item) => item.name)).toEqual(['co.md', 'quick-open.ts.md', '周报.md'])
  })

  it('searchText 去掉工作区根、统一成 `/`，文件名照旧可读', () => {
    expect(FILES.map((item) => item.searchText)).toEqual([
      'editor/co.md',
      'editor/quick-open.ts.md',
      '周报.md',
    ])
  })

  it('根不同（不是这根下的路径）时原样保留，不硬剥前缀', () => {
    const other = flattenWorkspaceFiles([file('a.md', 'D:\\other\\a.md')], 'C:\\notes')
    expect(other[0]?.searchText).toBe('D:/other/a.md')
  })

  it('空树 → 空清单', () => {
    expect(flattenWorkspaceFiles([], null)).toEqual([])
  })
})

describe('scoreMatch：子串必中，子序列只加分', () => {
  it('文件名子串命中（大小写不敏感）', () => {
    expect(scoreMatch('CO', 'editor/co.md')).not.toBeNull()
  })

  it('不连续的模糊命中（qck → quick-open.ts）', () => {
    expect(scoreMatch('qck', 'editor/quick-open.ts.md')).not.toBeNull()
  })

  it('路径片段命中（含反斜杠归一）', () => {
    expect(scoreMatch('editor/co', 'editor\\co.md')).not.toBeNull()
  })

  it('只在目录段命中也算命中', () => {
    expect(scoreMatch('editor', 'editor/co.md')).not.toBeNull()
  })

  it('完全不沾边 → null', () => {
    expect(scoreMatch('zzz', 'editor/co.md')).toBeNull()
  })

  it('子串命中恒高于纯子序列命中（「子串必中」不被模糊挤掉的机读面）', () => {
    const substring = scoreMatch('ab', 'zzab.md')
    const fuzzy = scoreMatch('ab', 'a_middle_b.md')
    expect(substring).not.toBeNull()
    expect(fuzzy).not.toBeNull()
    expect(substring ?? 0).toBeGreaterThan(fuzzy ?? 0)
  })

  it('文件名命中优先于仅目录命中', () => {
    const inName = scoreMatch('co', 'editor/co.md')
    const inDir = scoreMatch('co', 'code/notes.md')
    expect(inDir).not.toBeNull()
    expect(inName ?? 0).toBeGreaterThan(inDir ?? 0)
  })
})

describe('searchQuickOpen：过滤与排序', () => {
  it('空查询返回空列表（此时面板走最近打开，另一个数据源）', () => {
    expect(searchQuickOpen(FILES, '')).toEqual([])
    expect(searchQuickOpen(FILES, '   ')).toEqual([])
  })

  it('子串命中全部在结果里，且排在纯模糊命中之前', () => {
    const files = flattenWorkspaceFiles(
      [
        file('a_middle_b.md', 'notes\\a_middle_b.md'),
        file('ab.md', 'notes\\ab.md'),
        file('quick-open.ts.md', 'notes\\quick-open.ts.md'),
      ],
      'notes',
    )
    // `ab`：ab.md 是子串命中，a_middle_b.md 是子序列命中；两个都要在，子串在前。
    const results = searchQuickOpen(files, 'ab')
    expect(results.map((match) => match.file.name)).toEqual(['ab.md', 'a_middle_b.md'])

    // 纯模糊也照旧能搜到（`qck` → quick-open.ts.md），不然「模糊更好」这半句就丢了。
    expect(searchQuickOpen(files, 'qck').map((match) => match.file.name)).toEqual([
      'quick-open.ts.md',
    ])
  })

  it('没有命中 → 空列表（面板据此显示那句人话）', () => {
    expect(searchQuickOpen(FILES, '不存在的文件')).toEqual([])
  })

  it('用相对路径片段也能命中（用户输入 editor/co，子串命中排第一）', () => {
    const results = searchQuickOpen(FILES, 'editor/co')
    expect(results.map((match) => match.file.name)).toContain('co.md')
    // quick-open.ts.md 会被同一条输入以子序列命中（模糊允许），但子串命中必须在前。
    expect(results[0]?.file.name).toBe('co.md')
  })

  it('反斜杠输入与正斜杠等价', () => {
    expect(searchQuickOpen(FILES, 'editor\\co')[0]?.file.name).toBe('co.md')
  })
})

describe('路径小工具', () => {
  it('fileNameOf / directoryOf 两种斜杠都认', () => {
    expect(fileNameOf('C:\\notes\\周报.md')).toBe('周报.md')
    expect(fileNameOf('editor/co.md')).toBe('co.md')
    expect(directoryOf('editor/co.md')).toBe('editor')
    expect(directoryOf('周报.md')).toBe('')
  })
})
