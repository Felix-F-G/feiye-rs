import { mkdir, mkdtemp, readdir as readdirReal, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { IGNORED_DIRECTORIES, isMarkdownFile, scanWorkspace, type DirentLike } from './workspace-scan'

const roots: string[] = []

async function makeTree(spec: Record<string, string | null>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'md-studio-scan-'))
  roots.push(root)
  for (const [path, content] of Object.entries(spec)) {
    const full = join(root, path)
    if (content === null) {
      await mkdir(full, { recursive: true })
      continue
    }
    await mkdir(join(full, '..'), { recursive: true })
    await writeFile(full, content, 'utf8')
  }
  return root
}

afterEach(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })))
  roots.length = 0
})

describe('isMarkdownFile', () => {
  it('只认 .md 与 .markdown，不区分大小写', () => {
    expect(isMarkdownFile('a.md')).toBe(true)
    expect(isMarkdownFile('a.markdown')).toBe(true)
    expect(isMarkdownFile('A.MD')).toBe(true)
    expect(isMarkdownFile('a.txt')).toBe(false)
    expect(isMarkdownFile('a.md.bak')).toBe(false)
  })
})

describe('scanWorkspace', () => {
  it('只列 Markdown 文件，忽略 node_modules / .git / 构建产物', async () => {
    const root = await makeTree({
      'readme.md': '# a',
      'notes.markdown': '# b',
      'draft.txt': 'x',
      'img.png': 'x',
      'node_modules/pkg/index.md': 'x',
      '.git/COMMIT_EDITMSG': 'x',
      'dist/out.md': 'x',
      'out/out.md': 'x',
      'build/out.md': 'x',
      'coverage/out.md': 'x',
      'docs/guide.md': '# c',
      'docs/empty': null,
    })

    const scan = await scanWorkspace(root)

    expect(scan.root).toBe(root)
    expect(scan.truncated).toBe(false)
    expect(scan.entries.map((entry) => entry.name)).toEqual([
      'docs',
      'notes.markdown',
      'readme.md',
    ])
    const docs = scan.entries[0]
    expect(docs?.kind).toBe('directory')
    expect(docs?.children?.map((child) => child.name)).toEqual(['empty', 'guide.md'])
  })

  it('目录在前，同类按名字自然序排列', async () => {
    const root = await makeTree({
      'b.md': 'x',
      'a.md': 'x',
      'file10.md': 'x',
      'file2.md': 'x',
      'zeta/inner.md': 'x',
    })

    const names = (await scanWorkspace(root)).entries.map((entry) => entry.name)

    expect(names).toEqual(['zeta', 'a.md', 'b.md', 'file2.md', 'file10.md'])
  })

  it('扫描只读元数据，不读文件内容', async () => {
    const root = await makeTree({ 'a.md': 'A'.repeat(64), 'sub/b.md': 'B'.repeat(64) })
    const visited: string[] = []
    const readdir = async (path: string): Promise<readonly DirentLike[]> => {
      visited.push(path)
      return readdirReal(path, { withFileTypes: true })
    }

    const scan = await scanWorkspace(root, { readdir })

    // 一次根目录 + 一次子目录，全部走 readdir；没有任何内容读取路径
    expect(visited).toHaveLength(2)
    expect([...visited].sort()).toEqual([root, join(root, 'sub')].sort())
    expect(scan.entries).toHaveLength(2)
  })

  it('目录读不了时保留节点并跳过子项，不整体失败', async () => {
    const root = await makeTree({ 'ok.md': 'x', 'locked/inner.md': 'x' })
    const readdir = vi.fn(async (path: string, options?: unknown) => {
      if (path === join(root, 'locked')) {
        throw Object.assign(new Error('denied'), { code: 'EACCES' })
      }
      return readdirReal(path, options as { withFileTypes: true })
    })

    const scan = await scanWorkspace(root, { readdir })

    const locked = scan.entries.find((entry) => entry.name === 'locked')
    expect(locked?.kind).toBe('directory')
    expect(locked?.children).toEqual([])
    expect(scan.entries.some((entry) => entry.name === 'ok.md')).toBe(true)
  })

  it('根目录读不了时抛出可读错误', async () => {
    const root = await makeTree({ 'a.md': 'x' })
    const readdir = vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' })
    })

    await expect(scanWorkspace(root, { readdir })).rejects.toThrow(/无法读取/)
  })

  it('条目超上限时截断并标记 truncated', async () => {
    const root = await makeTree({ 'a.md': 'x', 'b.md': 'x', 'c.md': 'x' })

    const scan = await scanWorkspace(root, { maxEntries: 2 })

    expect(scan.truncated).toBe(true)
    expect(scan.entries).toHaveLength(2)
  })

  it('对每个目录都套用长路径前缀（超 260 才加）', async () => {
    const longRoot = `C:\\${'nested\\'.repeat(40)}`
    const visited: string[] = []
    const readdir = async (path: string): Promise<readonly DirentLike[]> => {
      visited.push(path)
      return []
    }

    await scanWorkspace(longRoot, { readdir })

    expect(visited).toHaveLength(1)
    expect(visited[0]?.startsWith('\\\\?\\')).toBe(true)
    expect(visited[0]).toContain(longRoot)
  })

  it('忽略符号链接/目录联接，避免成环', async () => {
    const root = await makeTree({ 'real/a.md': 'x' })
    const readdir = vi.fn(async (path: string, options?: unknown) => {
      if (path === root) {
        return readdirReal(path, options as { withFileTypes: true })
      }
      return [
        {
          name: 'loop.md',
          isDirectory: (): boolean => false,
          isFile: (): boolean => true,
          isSymbolicLink: (): boolean => true,
        },
      ] satisfies DirentLike[]
    })

    const scan = await scanWorkspace(root, { readdir })

    const real = scan.entries.find((entry) => entry.name === 'real')
    expect(real?.children).toEqual([])
  })

  it('忽略名单覆盖 node_modules / .git / 常见构建产物', () => {
    for (const name of ['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.next']) {
      expect(IGNORED_DIRECTORIES.has(name)).toBe(true)
    }
  })
})
