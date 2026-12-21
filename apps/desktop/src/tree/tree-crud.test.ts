/**
 * 文件树的路径与行算术（M1-190）。纯函数，Node 环境即可。
 *
 * 这里钉的是「树里的 `path` 可能是盘符反斜杠绝对路径、也可能是虚拟腿的 `/` 相对串」
 * 这一个前提下的比较口径：分隔符折叠、大小写折叠、**返回原串**。改名跟随
 * （`followRename`）单独钉一条容易错的：目录命中时尾巴必须从原串切，保住分隔符风格。
 */
import { describe, expect, it } from 'vitest'

import type { WorkspaceEntry } from '@md-studio/host'

import {
  ancestorsOf,
  findEntry,
  followRename,
  initialSelection,
  isUnderPath,
  nearestVisiblePath,
  samePath,
  treePathKey,
  visibleRows,
} from './tree-crud'

function dir(path: string, children?: readonly WorkspaceEntry[]): WorkspaceEntry {
  return children === undefined
    ? { name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'directory' }
    : { name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'directory', children }
}

function file(path: string): WorkspaceEntry {
  return { name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'file' }
}

describe('treePathKey / samePath：Win32 比较口径', () => {
  it('把 / 折成 \\ 并折大小写', () => {
    expect(treePathKey('C:/Docs/Readme.md')).toBe('c:\\docs\\readme.md')
    expect(treePathKey('C:\\Docs\\Readme.md')).toBe('c:\\docs\\readme.md')
  })

  it('尾分隔符不算区别', () => {
    expect(samePath('C:\\docs\\', 'C:\\docs')).toBe(true)
    expect(samePath('C:\\docs\\', 'C:/DOCS')).toBe(true)
  })

  it('不同条目不同', () => {
    expect(samePath('C:\\docs', 'C:\\docs2')).toBe(false)
  })
})

describe('isUnderPath：文件只认自身，目录认后代但守分隔符边界', () => {
  it('文件：同一路径命中，其他都不算', () => {
    expect(isUnderPath('C:\\d\\a.md', 'C:\\d\\a.md', 'file')).toBe(true)
    expect(isUnderPath('C:\\d\\a.md', 'C:\\d', 'file')).toBe(false)
  })

  it('目录：自身与后代命中', () => {
    expect(isUnderPath('C:\\docs', 'C:\\docs', 'directory')).toBe(true)
    expect(isUnderPath('C:\\docs\\a\\b.md', 'C:\\docs', 'directory')).toBe(true)
    expect(isUnderPath('C:/docs/a/b.md', 'C:\\docs', 'directory')).toBe(true)
  })

  it('C:\\docs2 不是 C:\\docs 的后代（前缀比较不加边界的经典错）', () => {
    expect(isUnderPath('C:\\docs2', 'C:\\docs', 'directory')).toBe(false)
    expect(isUnderPath('C:\\docs2\\a.md', 'C:\\docs', 'directory')).toBe(false)
  })

  it('向上不算命中', () => {
    expect(isUnderPath('C:\\docs', 'C:\\docs\\sub', 'directory')).toBe(false)
  })
})

describe('followRename：改名跟随，不命中 null', () => {
  it('文件只命中原路径，返回目标原串', () => {
    expect(followRename('C:\\d\\a.md', 'C:\\d\\a.md', 'C:\\d\\b.md', 'file')).toBe('C:\\d\\b.md')
    expect(followRename('C:\\d\\a.md', 'C:\\d\\A.MD', 'C:\\d\\b.md', 'file')).toBe('C:\\d\\b.md')
    expect(followRename('C:\\d\\other.md', 'C:\\d\\a.md', 'C:\\d\\b.md', 'file')).toBeNull()
  })

  it('目录：自身换名、后代按前缀替换', () => {
    expect(followRename('C:\\docs', 'C:\\docs', 'C:\\notes', 'directory')).toBe('C:\\notes')
    expect(followRename('C:\\docs\\sub\\a.md', 'C:\\docs', 'C:\\notes', 'directory')).toBe(
      'C:\\notes\\sub\\a.md',
    )
  })

  it('虚拟腿：尾巴保 / 分隔符风格（不是用比较键拼回 \\）', () => {
    expect(followRename('docs/sub/a.md', 'docs', 'notes', 'directory')).toBe('notes/sub/a.md')
  })

  it('目录前缀边界：docs2 不跟 docs 的改名', () => {
    expect(followRename('C:\\docs2\\a.md', 'C:\\docs', 'C:\\notes', 'directory')).toBeNull()
  })

  it('大小写不同的同一目录也算命中（改名后按目标串落地）', () => {
    expect(followRename('C:\\Docs\\a.md', 'C:\\docs', 'C:\\notes', 'directory')).toBe(
      'C:\\notes\\a.md',
    )
  })
})

describe('visibleRows：先序，只展开已展开且有子项的目录', () => {
  const tree: WorkspaceEntry[] = [
    dir('C:\\w\\a', [file('C:\\w\\a\\1.md'), dir('C:\\w\\a\\deep', [file('C:\\w\\a\\deep\\2.md')])]),
    file('C:\\w\\b.md'),
  ]

  it('全收起只有根两层', () => {
    expect(visibleRows(tree, new Set()).map((row) => row.path)).toEqual(['C:\\w\\a', 'C:\\w\\b.md'])
  })

  it('展开一层带上直接子项，子目录未展开不继续', () => {
    expect(visibleRows(tree, new Set(['C:\\w\\a'])).map((row) => row.path)).toEqual([
      'C:\\w\\a',
      'C:\\w\\a\\1.md',
      'C:\\w\\a\\deep',
      'C:\\w\\b.md',
    ])
  })

  it('两层都展开时先序到底', () => {
    expect(
      visibleRows(tree, new Set(['C:\\w\\a', 'C:\\w\\a\\deep'])).map((row) => row.path),
    ).toEqual(['C:\\w\\a', 'C:\\w\\a\\1.md', 'C:\\w\\a\\deep', 'C:\\w\\a\\deep\\2.md', 'C:\\w\\b.md'])
  })

  it('展开集合里的文件路径不影响结果', () => {
    expect(visibleRows(tree, new Set(['C:\\w\\b.md'])).map((row) => row.path)).toEqual([
      'C:\\w\\a',
      'C:\\w\\b.md',
    ])
  })
})

describe('ancestorsOf：根在前、不含自身', () => {
  const tree: WorkspaceEntry[] = [
    dir('C:\\w\\a', [dir('C:\\w\\a\\deep', [file('C:\\w\\a\\deep\\2.md')])]),
  ]

  it('深条目两层祖先', () => {
    expect(ancestorsOf(tree, 'C:\\w\\a\\deep\\2.md')).toEqual(['C:\\w\\a', 'C:\\w\\a\\deep'])
  })

  it('根条目没有祖先', () => {
    expect(ancestorsOf(tree, 'C:\\w\\a')).toEqual([])
  })

  it('找不到返回 null（含未展开目录的后代也要能找到）', () => {
    expect(ancestorsOf(tree, 'C:\\w\\nope.md')).toBeNull()
  })
})

describe('nearestVisiblePath：共享前缀最长的可见行', () => {
  const rows: WorkspaceEntry[] = [
    dir('C:\\w\\a'),
    dir('C:\\w\\b'),
    file('C:\\w\\b\\x.md'),
    dir('C:\\w\\b\\gone'),
  ]

  it('优先更深的共享前缀（段数最多者）', () => {
    expect(nearestVisiblePath(rows, 'C:\\w\\b\\gone\\x.md')).toBe('C:\\w\\b\\gone')
  })

  it('段数并列时取先出现的那行（同级优先落回父目录而不是同名文件）', () => {
    expect(nearestVisiblePath(rows, 'C:\\w\\b\\deleted.md')).toBe('C:\\w\\b')
  })

  it('没有更深时退回上级目录', () => {
    expect(nearestVisiblePath(rows, 'C:\\w\\a\\gone.md')).toBe('C:\\w\\a')
  })

  it('一段都不共享返回 null', () => {
    expect(nearestVisiblePath(rows, 'D:\\other\\x.md')).toBeNull()
  })
})

describe('initialSelection：文件选主名，目录全选', () => {
  it('.md 只选主名', () => {
    expect(initialSelection('周报.md', 'file')).toEqual({ value: '周报.md', start: 0, end: 2 })
  })

  it('.markdown 与大小写都认', () => {
    expect(initialSelection('notes.MARKDOWN', 'file')).toEqual({
      value: 'notes.MARKDOWN',
      start: 0,
      end: 5,
    })
  })

  it('非 md 全选（不猜扩展名）', () => {
    expect(initialSelection('a.b.txt', 'file')).toEqual({ value: 'a.b.txt', start: 0, end: 7 })
  })

  it('目录全选', () => {
    expect(initialSelection('草稿', 'directory')).toEqual({ value: '草稿', start: 0, end: 2 })
  })
})

describe('findEntry：含未展开目录的后代', () => {
  const tree: WorkspaceEntry[] = [
    dir('C:\\w\\a', [file('C:\\w\\a\\deep.md')]),
    file('C:\\w\\b.md'),
  ]

  it('顶层与深层都能取到', () => {
    expect(findEntry(tree, 'C:\\w\\b.md')?.kind).toBe('file')
    expect(findEntry(tree, 'C:\\w\\a\\deep.md')?.name).toBe('deep.md')
  })

  it('大小写不同也能取到（返回原条目，path 不改写）', () => {
    expect(findEntry(tree, 'c:/W/A/DEEP.MD')?.path).toBe('C:\\w\\a\\deep.md')
  })

  it('取不到返回 null', () => {
    expect(findEntry(tree, 'C:\\w\\zzz.md')).toBeNull()
  })
})
