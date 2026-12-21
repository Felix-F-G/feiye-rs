import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { WorkspaceMutationResult } from './contracts'
import { createWorkspaceOps } from './workspace-node'

/**
 * M1-189 写盘执行器单测（ADR-0025 裁决③④）。
 *
 * 用真 fs 跑（容器临时目录、POSIX 分隔符），只把 `shell.trashItem` 注入成假件——
 * 容器没有回收站，trash 的成功/失败两条腿只能靠注入考。`beforeWrite` 收集调用序列，
 * 钉住「系统调用前拿到最终路径」这条（main 侧靠它喂 `markSelfWrite`）。
 */

let sandbox = ''
/** 根外的临时目录（专供「越界」用例）；sandbox 的子目录不算根外。 */
const extras: string[] = []

beforeEach(async () => {
  sandbox = await mkdtemp(join(tmpdir(), 'md-mut-'))
})

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true })
  while (extras.length > 0) {
    const extra = extras.pop()
    if (extra !== undefined) await rm(extra, { recursive: true, force: true })
  }
})

/** 建一个**不在 sandbox 下**的真目录，用来考越界。 */
async function makeOutsideDir(): Promise<string> {
  const outside = await mkdtemp(join(tmpdir(), 'md-mut-out-'))
  extras.push(outside)
  return outside
}

interface OpsHarness {
  readonly ops: ReturnType<typeof createWorkspaceOps>
  /** `beforeWrite` 收到过的路径，按调用顺序。 */
  readonly marked: string[]
  /** `shell.trashItem` 收到过的路径。 */
  readonly trashed: string[]
}

function makeOps(trashImpl?: (path: string) => Promise<void>): OpsHarness {
  const marked: string[] = []
  const trashed: string[] = []
  const ops = createWorkspaceOps({
    beforeWrite: (path) => {
      marked.push(path)
    },
    trashItem: async (path) => {
      trashed.push(path)
      if (trashImpl) await trashImpl(path)
    },
  })
  return { ops, marked, trashed }
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function okPath(result: WorkspaceMutationResult): string {
  if (result.kind !== 'ok') throw new Error(`期望 ok，实际 ${JSON.stringify(result)}`)
  return result.path
}

describe('createFile', () => {
  it('新文件：落空文件、返回最终路径、系统调用前先标自写', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    const { ops, marked } = makeOps()

    const result = await ops.createFile(sandbox, { dir: docs, name: '笔记.md' })

    expect(okPath(result)).toBe(join(docs, '笔记.md'))
    expect(await exists(join(docs, '笔记.md'))).toBe(true)
    expect(marked).toEqual([join(docs, '笔记.md')])
  })

  it('撞名且 unique=false：conflict，原文件一个字节不动', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), '原有内容', 'utf8')
    const { ops, marked } = makeOps()

    const result = await ops.createFile(sandbox, { dir: docs, name: 'a.md' })

    expect(result.kind).toBe('conflict')
    expect(marked).toEqual([])
    expect(await readdir(docs)).toEqual(['a.md'])
  })

  it('撞名且 unique=true：自动定序号（未命名.md → 未命名 2.md）', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, '未命名.md'), '', 'utf8')
    const { ops, marked } = makeOps()

    const result = await ops.createFile(sandbox, { dir: docs, name: '未命名.md', unique: true })

    expect(okPath(result)).toBe(join(docs, '未命名 2.md'))
    expect(marked).toEqual([join(docs, '未命名 2.md')])
  })

  it('大小写不同也算撞名（Readme.md vs readme.md）', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'Readme.md'), '', 'utf8')
    const { ops } = makeOps()

    expect((await ops.createFile(sandbox, { dir: docs, name: 'readme.md' })).kind).toBe('conflict')
  })

  it('同命名空间跨类型撞名：先有同名文件夹，建同名文件判 conflict', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(join(docs, 'notes'), { recursive: true })
    const { ops } = makeOps()

    expect((await ops.createFile(sandbox, { dir: docs, name: 'notes' })).kind).toBe('conflict')
  })

  it('目标目录不存在：not-found，且不标自写', async () => {
    const { ops, marked } = makeOps()

    const result = await ops.createFile(sandbox, { dir: join(sandbox, 'nope'), name: 'a.md' })

    expect(result.kind).toBe('not-found')
    expect(marked).toEqual([])
  })

  it('非法名：invalid-name 带原因，不落盘', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    const { ops } = makeOps()

    const result = await ops.createFile(sandbox, { dir: docs, name: 'a:b.md' })

    expect(result.kind).toBe('invalid-name')
    if (result.kind === 'invalid-name') expect(result.reason.length).toBeGreaterThan(0)
    expect(await readdir(docs)).toEqual([])
  })

  it('根未登记（null）与根外目录：一律 outside-root', async () => {
    const outside = await makeOutsideDir()
    const { ops, marked } = makeOps()

    expect((await ops.createFile(null, { dir: outside, name: 'a.md' })).kind).toBe('outside-root')
    expect((await ops.createFile(sandbox, { dir: outside, name: 'a.md' })).kind).toBe('outside-root')
    expect(marked).toEqual([])
  })
})

describe('createFolder', () => {
  it('新目录：mkdir 成功、返回最终路径', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    const { ops, marked } = makeOps()

    const result = await ops.createFolder(sandbox, { dir: docs, name: 'notes' })

    expect(okPath(result)).toBe(join(docs, 'notes'))
    expect((await stat(join(docs, 'notes'))).isDirectory()).toBe(true)
    expect(marked).toEqual([join(docs, 'notes')])
  })

  it('撞同名目录、撞同名无扩展名文件都判 conflict', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(join(docs, 'notes'), { recursive: true })
    await writeFile(join(docs, 'plain'), '', 'utf8')
    const { ops } = makeOps()

    expect((await ops.createFolder(sandbox, { dir: docs, name: 'notes' })).kind).toBe('conflict')
    expect((await ops.createFolder(sandbox, { dir: docs, name: 'plain' })).kind).toBe('conflict')
  })

  it('notes.md 在场不挡建名为 notes 的文件夹（不同名）', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'notes.md'), '', 'utf8')
    const { ops } = makeOps()

    expect((await ops.createFolder(sandbox, { dir: docs, name: 'notes' })).kind).toBe('ok')
  })

  it('unique=true：撞名文件夹 → notes 2', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(join(docs, 'notes'), { recursive: true })
    const { ops } = makeOps()

    const result = await ops.createFolder(sandbox, { dir: docs, name: 'notes', unique: true })

    expect(okPath(result)).toBe(join(docs, 'notes 2'))
  })
})

describe('rename', () => {
  it('改名成功：源消失、目标在，源与目标两条都先标自写', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'x', 'utf8')
    const { ops, marked } = makeOps()

    const result = await ops.rename(sandbox, join(docs, 'a.md'), 'b.md')

    expect(okPath(result)).toBe(join(docs, 'b.md'))
    expect(await exists(join(docs, 'a.md'))).toBe(false)
    expect(await exists(join(docs, 'b.md'))).toBe(true)
    expect(marked).toEqual([join(docs, 'a.md'), join(docs, 'b.md')])
  })

  it('目标已存在：conflict，两边都还在、不标自写', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'a', 'utf8')
    await writeFile(join(docs, 'b.md'), 'b', 'utf8')
    const { ops, marked } = makeOps()

    expect((await ops.rename(sandbox, join(docs, 'a.md'), 'b.md')).kind).toBe('conflict')
    expect(marked).toEqual([])
  })

  it('纯大小写改名放行（case-only 不算撞名）', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'x', 'utf8')
    const { ops } = makeOps()

    const result = await ops.rename(sandbox, join(docs, 'a.md'), 'A.md')

    expect(okPath(result)).toBe(join(docs, 'A.md'))
    expect(await readdir(docs)).toEqual(['A.md'])
  })

  it('源不存在：not-found；根自身改名：outside-root；根外路径：outside-root', async () => {
    const docs = join(sandbox, 'docs')
    const outside = await makeOutsideDir()
    await mkdir(docs)
    await writeFile(join(outside, 'x.md'), '', 'utf8')
    const { ops, marked } = makeOps()

    expect((await ops.rename(sandbox, join(docs, 'nope.md'), 'a.md')).kind).toBe('not-found')
    expect((await ops.rename(sandbox, sandbox, 'renamed')).kind).toBe('outside-root')
    expect((await ops.rename(sandbox, join(outside, 'x.md'), 'y.md')).kind).toBe('outside-root')
    expect((await ops.rename(null, join(docs, 'nope.md'), 'a.md')).kind).toBe('outside-root')
    expect(marked).toEqual([])
  })

  it('非法新名：invalid-name，源文件原样', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'x', 'utf8')
    const { ops } = makeOps()

    expect((await ops.rename(sandbox, join(docs, 'a.md'), 'b|c.md')).kind).toBe('invalid-name')
    expect(await exists(join(docs, 'a.md'))).toBe(true)
  })
})

describe('trash（shell.trashItem 注入）', () => {
  it('成功：把路径交给 trashItem、先标自写、返回 ok', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'x', 'utf8')
    const { ops, marked, trashed } = makeOps()

    const result = await ops.trash(sandbox, join(docs, 'a.md'))

    expect(okPath(result)).toBe(join(docs, 'a.md'))
    expect(trashed).toEqual([join(docs, 'a.md')])
    expect(marked).toEqual([join(docs, 'a.md')])
  })

  it('trashItem 抛错：trash-failed，原因带原始信息（191 靠它走到二次确认）', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'a.md'), 'x', 'utf8')
    const { ops } = makeOps(async () => {
      throw new Error('回收站不可用')
    })

    const result = await ops.trash(sandbox, join(docs, 'a.md'))

    expect(result.kind).toBe('trash-failed')
    if (result.kind === 'trash-failed') expect(result.reason).toContain('回收站不可用')
    // 失败时文件必须还在
    expect(await exists(join(docs, 'a.md'))).toBe(true)
  })

  it('根自身、根外、不存在、未登记根：各自判红且不碰 trashItem', async () => {
    const docs = join(sandbox, 'docs')
    const outside = await makeOutsideDir()
    await mkdir(docs)
    await writeFile(join(outside, 'x.md'), '', 'utf8')
    const { ops, trashed, marked } = makeOps()

    expect((await ops.trash(sandbox, sandbox)).kind).toBe('outside-root')
    expect((await ops.trash(sandbox, join(outside, 'x.md'))).kind).toBe('outside-root')
    expect((await ops.trash(sandbox, join(docs, 'nope.md'))).kind).toBe('not-found')
    expect((await ops.trash(null, join(docs, 'nope.md'))).kind).toBe('outside-root')
    expect(trashed).toEqual([])
    expect(marked).toEqual([])
  })
})

describe('deleteHard（唯一合法入口：trash-failed 后二次确认）', () => {
  it('递归删目录：子文件一起清掉、先标自写', async () => {
    const docs = join(sandbox, 'docs')
    await mkdir(join(docs, 'dir'), { recursive: true })
    await writeFile(join(docs, 'dir', 'child.md'), 'x', 'utf8')
    const { ops, marked } = makeOps()

    const result = await ops.deleteHard(sandbox, join(docs, 'dir'))

    expect(okPath(result)).toBe(join(docs, 'dir'))
    expect(await exists(join(docs, 'dir'))).toBe(false)
    expect(marked).toEqual([join(docs, 'dir')])
  })

  it('根自身、根外、不存在、未登记根：一律拒（根不许被删掉）', async () => {
    const docs = join(sandbox, 'docs')
    const outside = await makeOutsideDir()
    await mkdir(docs)
    await writeFile(join(outside, 'x.md'), '', 'utf8')
    const { ops, marked } = makeOps()

    expect((await ops.deleteHard(sandbox, sandbox)).kind).toBe('outside-root')
    expect((await ops.deleteHard(sandbox, join(outside, 'x.md'))).kind).toBe('outside-root')
    expect((await ops.deleteHard(sandbox, join(docs, 'nope.md'))).kind).toBe('not-found')
    expect((await ops.deleteHard(null, join(docs, 'nope.md'))).kind).toBe('outside-root')
    expect(await exists(join(outside, 'x.md'))).toBe(true)
    expect(marked).toEqual([])
  })
})
