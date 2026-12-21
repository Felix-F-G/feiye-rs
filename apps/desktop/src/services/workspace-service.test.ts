import { describe, expect, it, vi } from 'vitest'
import {
  createBrowserWorkspaceService,
  type DirectoryHandleLike,
  type WorkspaceFileHandleLike,
} from './workspace-service'
import { createVirtualWorkspaceStore } from './virtual-workspace'

type Child = DirectoryHandleLike | WorkspaceFileHandleLike

function dir(name: string, children: Child[]): DirectoryHandleLike {
  return {
    name,
    kind: 'directory',
    values: async function* values(): AsyncGenerator<DirectoryHandleLike> {
      for (const child of children) yield child as DirectoryHandleLike
    },
  }
}

function file(name: string, text: string): WorkspaceFileHandleLike & { getFile: ReturnType<typeof vi.fn> } {
  const getFile = vi.fn(async () => ({ text: async () => text }))
  return { name, getFile }
}

function makeRoot(children: Child[]): DirectoryHandleLike {
  return dir('workspace', children)
}

describe('createBrowserWorkspaceService', () => {
  it('没有目录选择器时 available=false，choose 返回 null', async () => {
    const service = createBrowserWorkspaceService({ pickDirectory: undefined })

    expect(service.available).toBe(false)
    await expect(service.choose()).resolves.toBeNull()
  })

  it('用户取消（AbortError）返回 null', async () => {
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.reject(Object.assign(new Error('cancel'), { name: 'AbortError' })),
    })

    await expect(service.choose()).resolves.toBeNull()
  })

  it('扫描只读元数据：建出目录树但不调用 getFile', async () => {
    const a = file('a.md', 'AAA')
    const b = file('b.markdown', 'BBB')
    const ignored = file('node_modules/pkg/x.md', 'XXX')
    const txt = file('draft.txt', 'TXT')
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([dir('sub', [b]), a, dir('node_modules', [ignored]), txt])),
    })

    const root = await service.choose()
    const scan = await service.scan(root!)

    expect(scan.entries.map((entry) => entry.name)).toEqual(['sub', 'a.md'])
    expect(scan.entries[0]?.children?.map((entry) => entry.name)).toEqual(['b.markdown'])
    // 内容一次都没读
    expect(a.getFile).not.toHaveBeenCalled()
    expect(b.getFile).not.toHaveBeenCalled()
    expect(ignored.getFile).not.toHaveBeenCalled()
  })

  it('readFile 才读内容，点开哪个读哪个', async () => {
    const a = file('a.md', 'AAA')
    const b = file('b.md', 'BBB')
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([a, b])),
    })
    const root = await service.choose()
    await service.scan(root!)

    const opened = await service.readFile('b.md')

    expect(opened).toMatchObject({ name: 'b.md', text: 'BBB' })
    expect(b.getFile).toHaveBeenCalledTimes(1)
    expect(a.getFile).not.toHaveBeenCalled()
  })

  it('同名目录选两次得到两个不同的 root 标识', async () => {
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([])),
    })

    const first = await service.choose()
    const second = await service.choose()

    expect(first).toBe('workspace')
    expect(second).toBe('workspace (2)')
  })

  it('换工作区不清空旧 root 的文件句柄，同名路径以最近选择的优先', async () => {
    const outer = file('a.md', 'OUTER')
    const inner = file('a.md', 'INNER')
    const handles = [makeRoot([outer]), makeRoot([inner])]
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(handles.shift()!),
    })

    const first = await service.choose()
    await service.scan(first!)
    const second = await service.choose()
    await service.scan(second!)

    await expect(service.readFile('a.md')).resolves.toMatchObject({ text: 'INNER' })
    await expect(service.readFile('a.md')).resolves.toMatchObject({ text: 'INNER' })
    // 旧 root 的扫描结果仍可用（root 标识没被顶掉）
    await expect(service.scan(first!)).resolves.toMatchObject({ root: first })
  })

  it('未知 root 返回空树，未知路径读文件抛中文错误', async () => {
    const service = createBrowserWorkspaceService({ pickDirectory: undefined })

    await expect(service.scan('nope')).resolves.toMatchObject({ root: 'nope', entries: [] })
    await expect(service.readFile('nope/a.md')).rejects.toThrow(/找不到文件/)
  })
})

describe('M1-190 §5：available 的三种形态（不新增第二个布尔）', () => {
  it('既没有选择器也没有虚拟表 → false', () => {
    const service = createBrowserWorkspaceService({ pickDirectory: undefined })
    expect(service.available).toBe(false)
  })

  it('只有选择器 → true', () => {
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([])),
    })
    expect(service.available).toBe(true)
  })

  it('只有虚拟表（没有选择器）→ true：树扫得出、也改得动', () => {
    const virtual = createVirtualWorkspaceStore()
    virtual.setFiles([{ path: 'docs/a.md', text: '' }])
    const service = createBrowserWorkspaceService({ pickDirectory: undefined, virtual })
    expect(service.available).toBe(true)
  })

  it('虚拟表存在但 files=null（表是空壳）也算 false', () => {
    const virtual = createVirtualWorkspaceStore()
    virtual.setFiles(null)
    const service = createBrowserWorkspaceService({ pickDirectory: undefined, virtual })
    expect(service.available).toBe(false)
  })
})

describe('M1-190 写通道：虚拟表腿转发、其余腿如实回 failed', () => {
  it('有表：五条通道都转到表上，scan 立刻看得见新条目', async () => {
    const virtual = createVirtualWorkspaceStore()
    virtual.setFiles([{ path: 'docs/a.md', text: '' }])
    const service = createBrowserWorkspaceService({ pickDirectory: undefined, virtual })

    expect(await service.createFile({ dir: '', name: '新.md' })).toEqual({
      kind: 'ok',
      path: '新.md',
    })
    expect(await service.createFolder({ dir: '', name: '草稿' })).toEqual({
      kind: 'ok',
      path: '草稿',
    })
    expect(await service.rename('docs/a.md', 'b.md')).toEqual({
      kind: 'ok',
      path: 'docs/b.md',
    })
    expect((await service.scan('任意 root')).entries.map((entry) => entry.path)).toEqual([
      'docs',
      '新.md',
      '草稿',
    ])
    expect(await service.trash('docs/b.md')).toEqual({ kind: 'ok', path: 'docs/b.md' })
    expect(await service.deleteHard('新.md')).toEqual({ kind: 'ok', path: '新.md' })
  })

  it('只有选择器（没有表）：五条通道都回 failed，中文原因说清「不能改动磁盘」', async () => {
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([])),
    })
    const results = [
      await service.createFile({ dir: '', name: 'a.md' }),
      await service.createFolder({ dir: '', name: 'a' }),
      await service.rename('a.md', 'b.md'),
      await service.trash('a.md'),
      await service.deleteHard('a.md'),
    ]
    for (const result of results) {
      expect(result).toEqual({ kind: 'failed', reason: '浏览器预览包不能改动磁盘文件夹' })
    }
  })

  it('表是空壳（setFiles(null)）时同样不冒充成功', async () => {
    const virtual = createVirtualWorkspaceStore()
    virtual.setFiles(null)
    const service = createBrowserWorkspaceService({ pickDirectory: undefined, virtual })
    expect(await service.createFile({ dir: '', name: 'a.md' })).toEqual({
      kind: 'failed',
      reason: '浏览器预览包不能改动磁盘文件夹',
    })
  })

  it('setRoot 在浏览器腿是空实现（不抛、不做第二份真相）', () => {
    const service = createBrowserWorkspaceService({
      pickDirectory: () => Promise.resolve(makeRoot([])),
    })
    expect(() => service.setRoot('C:\\w')).not.toThrow()
    expect(() => service.setRoot(null)).not.toThrow()
  })
})
