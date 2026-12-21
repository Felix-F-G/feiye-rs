import { describe, expect, it } from 'vitest'
import {
  collectNodeSearchFiles,
  createNodeSearch,
  type NodeSearchDeps,
} from './search-node'
import type { DirentLike, ReadDirectory } from './workspace-scan'

/**
 * 全部走注入假 fs：不碰真盘。spec 的键是 POSIX 绝对路径，值：
 * - 'dir' → 目录；'symlink' → 符号链接；number → 文件（字节数）；
 * - string → 文件（内容，size = 字符长度）。
 */
function dirent(name: string, kind: 'file' | 'dir' | 'symlink'): DirentLike {
  return {
    name,
    isDirectory: () => kind === 'dir',
    isFile: () => kind === 'file',
    isSymbolicLink: () => kind === 'symlink',
  }
}

function fakeDeps(spec: Record<string, string | number | 'dir' | 'symlink'>): NodeSearchDeps & {
  reads: { paths: string[] }
  stats: { paths: string[] }
} {
  const paths = Object.keys(spec).sort()
  const reads: { paths: string[] } = { paths: [] }
  const stats: { paths: string[] } = { paths: [] }
  // 中间目录自动入册：specs 里只写叶子，readdir 也要能列出每一层目录
  const allDirs = new Set<string>()
  for (const path of paths) {
    const segments = path.split('/')
    for (let index = 1; index < segments.length; index += 1) {
      allDirs.add(segments.slice(0, index).join('/'))
    }
  }
  const kindOf = (path: string): 'file' | 'dir' | 'symlink' => {
    const value = spec[path]
    if (value === 'dir') return 'dir'
    if (value === 'symlink') return 'symlink'
    // 显式声明之外：凡是别的路径的真前缀 → 隐式目录（省得每层都手写 'dir'）
    const prefix = `${path}/`
    if (paths.some((other) => other.startsWith(prefix))) return 'dir'
    return 'file'
  }
  const readdir: ReadDirectory = async (dir) => {
    const prefix = dir.endsWith('/') ? dir : `${dir}/`
    const byName = new Map<string, DirentLike>()
    for (const path of paths) {
      if (!path.startsWith(prefix)) continue
      const rest = path.slice(prefix.length)
      if (rest.includes('/')) continue
      byName.set(rest, dirent(rest, kindOf(path)))
    }
    for (const dirPath of allDirs) {
      if (!dirPath.startsWith(prefix)) continue
      const rest = dirPath.slice(prefix.length)
      if (rest.includes('/') || byName.has(rest)) continue
      byName.set(rest, dirent(rest, 'dir'))
    }
    return [...byName.values()]
  }
  return {
    readdir,
    stat: async (path) => {
      stats.paths.push(path)
      const value = spec[path]
      if (value === undefined) throw new Error(`ENOENT: ${path}`)
      return { size: typeof value === 'number' ? value : value.length }
    },
    readFile: async (path) => {
      reads.paths.push(path)
      const value = spec[path]
      if (typeof value !== 'string') throw new Error(`EISDIR/EACCES: ${path}`)
      return value
    },
    reads,
    stats,
  }
}

const ROOT = '/ws'

describe('collectNodeSearchFiles', () => {
  it('只收 Markdown，相对路径正斜杠，忽略目录与 symlink 跳过', async () => {
    const deps = fakeDeps({
      '/ws/readme.md': '# a',
      '/ws/notes.markdown': '# b',
      '/ws/draft.txt': 'x',
      '/ws/img.png': 'x',
      '/ws/node_modules/pkg/index.md': 'x',
      '/ws/.git/COMMIT_EDITMSG': 'x',
      '/ws/dist/out.md': 'x',
      '/ws/docs/guide.md': '# c',
      '/ws/docs/deep/z.md': 'x',
      '/ws/link-target.md': 'x',
      '/ws/link.md': 'symlink',
      '/ws/sub.link': 'symlink',
    })

    const files = await collectNodeSearchFiles(ROOT, deps)

    // readdir 假序：本层文件先于子目录，故 guide.md 在 deep 之前
    expect(files.map((file) => file.path)).toEqual([
      'link-target.md',
      'notes.markdown',
      'readme.md',
      'docs/guide.md',
      'docs/deep/z.md',
    ])
    const readme = files.find((file) => file.path === 'readme.md')!
    expect(readme.absPath).toBe('/ws/readme.md')
    expect(readme.size).toBe(3)
  })

  it('深度 12 以下不收（与 scanWorkspace 上限一致）', async () => {
    const spec: Record<string, string | number | 'dir' | 'symlink'> = {}
    // 每层目录放一个 .md：第 13 层目录 d13 里的 f.md 不收，d12 里的 d13.md 要收
    let path = ROOT
    for (let level = 1; level <= 13; level += 1) {
      path = `${path}/d${level}`
      spec[`${path}.md`] = 'x'
    }
    spec[`${path}/f.md`] = 'hit'
    spec[`${path}/f.txt`] = 'x'
    const deps = fakeDeps(spec)

    const files = await collectNodeSearchFiles(ROOT, deps)

    const mdPaths = files.map((file) => file.path)
    expect(mdPaths).toHaveLength(13)
    expect(mdPaths[12]).toBe('d1/d2/d3/d4/d5/d6/d7/d8/d9/d10/d11/d12/d13.md')
    expect(mdPaths.some((p) => p.endsWith('f.md'))).toBe(false)
  })

  it('收集只 stat 不读（OneDrive 纪律：元数据扫描不预取内容）', async () => {
    const deps = fakeDeps({ '/ws/a.md': 'needle' })
    await collectNodeSearchFiles(ROOT, deps)
    expect(deps.reads.paths).toEqual([])
    expect(deps.stats.paths).toEqual(['/ws/a.md'])
  })

  it('stat 失败 → 不带 size 字段（引擎读后按字符口径兜底）', async () => {
    const deps = fakeDeps({ '/ws/a.md': 'x' })
    deps.stat = async () => {
      throw new Error('EACCES')
    }
    const files = await collectNodeSearchFiles(ROOT, deps)
    expect(files[0]!.path).toBe('a.md')
    expect('size' in files[0]!).toBe(false)
  })

  it('读不了的目录跳过，不让一个坏分支断全搜', async () => {
    const deps = fakeDeps({
      '/ws/a.md': 'x',
      '/ws/bad/b.md': 'x',
    })
    const realReaddir = deps.readdir!
    deps.readdir = async (dir) => {
      if (dir === '/ws/bad') throw new Error('EACCES')
      return realReaddir(dir, { withFileTypes: true })
    }

    const files = await collectNodeSearchFiles(ROOT, deps)

    expect(files.map((file) => file.path)).toEqual(['a.md'])
  })

  it('根读不了 → 空表（done 0，不是抛错）', async () => {
    const deps = fakeDeps({})
    const files = await collectNodeSearchFiles('/nope', deps)
    expect(files).toEqual([])
  })
})

describe('createNodeSearch', () => {
  it('收集 + 引擎全链：命中带相对路径，事件带 generation 回显，终态 done', async () => {
    const deps = fakeDeps({
      '/ws/a.md': 'hello\nfind me here\nbye',
      '/ws/docs/b.md': 'no match',
    })
    const search = createNodeSearch(deps)
    const events: unknown[] = []
    await search({ root: ROOT, query: 'find', generation: 3 }, (event) => {
      events.push(JSON.parse(JSON.stringify(event)))
    })
    const batches = events.filter((event) => (event as { type: string }).type === 'batch')
    const matches = batches.flatMap((event) => (event as { matches: { path: string }[] }).matches)
    expect(matches.map((match) => match.path)).toEqual(['a.md'])
    expect(events.every((event) => (event as { generation?: number }).generation === 3)).toBe(true)
    expect((events.at(-1) as { type: string }).type).toBe('done')
  })

  it('query 含换行 → invalid-query 终态（校验单源在引擎）', async () => {
    const deps = fakeDeps({ '/ws/a.md': 'x' })
    const search = createNodeSearch(deps)
    const types: string[] = []
    await search({ root: ROOT, query: 'a\nb' }, (event) => types.push(event.type))
    expect(types).toEqual(['invalid-query'])
  })

  it('装配层取消：首文件读后翻 false → cancelled 终态，无 done 无后续批次，不再发起新 read', async () => {
    const deps = fakeDeps({
      '/ws/a.md': 'find me here',
      '/ws/b.md': 'find me too',
    })
    let live = true
    const baseRead = deps.readFile!
    deps.readFile = async (path) => {
      if (path === '/ws/a.md') live = false // 首文件读完后取消（worker 收 cancel 的等价时序）
      return baseRead(path)
    }
    const search = createNodeSearch(deps)
    const types: string[] = []
    let scannedAtCancel = -1
    await search({ root: ROOT, query: 'find', shouldContinue: () => live }, (event) => {
      types.push(event.type)
      if (event.type === 'cancelled') scannedAtCancel = event.scanned
    })
    expect(types).toEqual(['batch', 'cancelled']) // a.md 批次已出留流，b.md 无批次、无 done
    expect(scannedAtCancel).toBe(1)
    expect(deps.reads.paths).toEqual(['/ws/a.md']) // 取消后不再发起新 read（read 次数封顶）
  })

  it('装配层取消：开跑前已取消 → 首个文件边界即 cancelled{scanned:0}，零读取', async () => {
    const deps = fakeDeps({ '/ws/a.md': 'find me' })
    const search = createNodeSearch(deps)
    const types: string[] = []
    await search({ root: ROOT, query: 'find', shouldContinue: () => false }, (event) =>
      types.push(event.type),
    )
    expect(types).toEqual(['cancelled'])
    expect(deps.reads.paths).toEqual([])
  })
})
