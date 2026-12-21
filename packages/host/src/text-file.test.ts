import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HostFileError } from './errors'
import { createTextFileStore, type TextFileStoreDeps } from './text-file'

let workDir: string

beforeEach(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'md-studio-host-'))
})

afterEach(async () => {
  await rm(workDir, { recursive: true, force: true })
})

function deps(overrides: Partial<TextFileStoreDeps> = {}): Partial<TextFileStoreDeps> {
  return overrides
}

describe('createTextFileStore.readText', () => {
  it('读回原文，CRLF 与混合换行不做归一化', async () => {
    const path = join(workDir, 'crlf.md')
    const mixed = '# 标题\r\n\r\n第一段\n第二段\r\n'
    await writeFile(path, mixed, 'utf8')

    const store = createTextFileStore()
    expect(await store.readText(path)).toBe(mixed)
  })

  it('文件不存在抛类型化错误，message 带路径', async () => {
    const path = join(workDir, 'missing.md')
    const store = createTextFileStore()

    await expect(store.readText(path)).rejects.toBeInstanceOf(HostFileError)
    await expect(store.readText(path)).rejects.toMatchObject({ code: 'not-found', path })
    await expect(store.readText(path)).rejects.toThrow(`文件不存在：${path}`)
  })

  it('首次 EBUSY（OneDrive 按需读取）重试一次后成功', async () => {
    const path = join(workDir, 'onedrive.md')
    await writeFile(path, 'online', 'utf8')

    let attempts = 0
    const store = createTextFileStore({
      retryDelayMs: 0,
      deps: deps({
        sleep: async () => undefined,
        readFileText: async (target) => {
          attempts += 1
          if (attempts === 1) {
            const error = new Error('resource busy') as NodeJS.ErrnoException
            error.code = 'EBUSY'
            throw error
          }
          return readFile(target, 'utf8')
        },
      }),
    })

    expect(await store.readText(path)).toBe('online')
    expect(attempts).toBe(2)
  })
})

describe('createTextFileStore.writeTextAtomic', () => {
  it('写入不存在的文件会创建，且内容逐字节等于原文', async () => {
    const path = join(workDir, 'new.md')
    const text = '第一行\r\n第二行\n第三行\r\n'
    const store = createTextFileStore()

    await store.writeTextAtomic(path, text)

    expect(await readFile(path, 'utf8')).toBe(text)
    // 不留临时文件
    expect(await readdir(workDir)).toEqual(['new.md'])
  })

  it('替换已有文件：rename 覆盖，旧内容不残留', async () => {
    const path = join(workDir, 'existing.md')
    await writeFile(path, '旧内容'.repeat(100), 'utf8')

    await createTextFileStore().writeTextAtomic(path, '新内容')

    expect(await readFile(path, 'utf8')).toBe('新内容')
    expect(await readdir(workDir)).toEqual(['existing.md'])
  })

  it('rename 撞上 EBUSY 会重试，临时文件最终被 rename 掉', async () => {
    const path = join(workDir, 'locked.md')
    await writeFile(path, 'old', 'utf8')

    let renames = 0
    const store = createTextFileStore({
      renameRetries: 3,
      retryDelayMs: 0,
      deps: deps({
        sleep: async () => undefined,
        rename: async (from, to) => {
          renames += 1
          if (renames < 3) {
            const error = new Error('busy') as NodeJS.ErrnoException
            error.code = 'EBUSY'
            throw error
          }
          const text = await readFile(from, 'utf8')
          await writeFile(to, text, 'utf8')
          await rm(from, { force: true })
        },
      }),
    })

    await store.writeTextAtomic(path, 'new')
    expect(renames).toBe(3)
    expect(await readFile(path, 'utf8')).toBe('new')
    expect(await readdir(workDir)).toEqual(['locked.md'])
  })

  it('rename 一直失败：抛类型化错误并清掉临时文件', async () => {
    const path = join(workDir, 'always-busy.md')

    const store = createTextFileStore({
      renameRetries: 1,
      retryDelayMs: 0,
      deps: deps({
        sleep: async () => undefined,
        rename: async () => {
          const error = new Error('busy') as NodeJS.ErrnoException
          error.code = 'EBUSY'
          throw error
        },
      }),
    })

    await expect(store.writeTextAtomic(path, 'x')).rejects.toMatchObject({ code: 'busy', path })
    expect(await readdir(workDir)).toEqual([])
  })

  it('目录不存在时写临时文件失败，错误归类为 not-found', async () => {
    const path = join(workDir, 'no-such-dir', 'a.md')
    const store = createTextFileStore()

    await expect(store.writeTextAtomic(path, 'x')).rejects.toMatchObject({ code: 'not-found' })
  })

  it('写失败不会产生半个目标文件', async () => {
    const path = join(workDir, 'partial.md')
    const store = createTextFileStore({
      renameRetries: 0,
      retryDelayMs: 0,
      deps: deps({
        writeFileText: async () => {
          const error = new Error('disk full') as NodeJS.ErrnoException
          error.code = 'ENOSPC'
          throw error
        },
      }),
    })

    await expect(store.writeTextAtomic(path, 'x')).rejects.toMatchObject({ code: 'no-space' })
    expect(await readdir(workDir)).toEqual([])
  })
})

describe('createTextFileStore.exists', () => {
  it('存在 / 不存在 / 目录都分得清', async () => {
    const path = join(workDir, 'a.md')
    await writeFile(path, 'x', 'utf8')
    const store = createTextFileStore()

    expect(await store.exists(path)).toBe(true)
    expect(await store.exists(join(workDir, 'nope.md'))).toBe(false)
    expect(await store.exists(workDir)).toBe(true)
  })
})
