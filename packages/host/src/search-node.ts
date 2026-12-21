/**
 * Node 工作区扫描器（M1-5）——全局搜索的读盘半边，跑在 worker 线程。
 *
 * 职责边界（Chief 裁定「读盘与匹配解耦」）：这里只遍历 + stat + 惰性读，
 * 构造 `SearchFileInput` 喂引擎；跳过判定（二进制 / 超尺寸）单源在引擎，
 * 本模块不做决策——worker 只 stat 供 `size` 数（QA 铁律）。
 *
 * 遍历纪律对齐 workspace-scan：IGNORED_DIRECTORIES + isMarkdownFile +
 * symlink 跳过 + 深度上限 12 + joinPath 随父分隔符（容器 POSIX 单测 /
 * Windows 真机两不误）。两处刻意不同：
 * - 不做 5000 条目截断（那是树扫描的 UI 保护）：搜索的上限是引擎的
 *   maxHits/maxMatchFiles，全量元数据遍历才算「整个工作区搜一遍」；
 * - 不排序：组序 = 文件表扫描序（QA 冻结口径），readdir 给什么序就是什么序。
 *
 * deps 全注入：单测不碰真盘（search-node.test.ts）。
 */
import { readFile as readFileReal, readdir as readdirReal, stat as statReal } from 'node:fs/promises'
import type { SearchEvent, SearchFileInput } from './contracts'
import { scanTexts } from './search-engine'
import {
  IGNORED_DIRECTORIES,
  isMarkdownFile,
  joinPath,
  type DirentLike,
  type ReadDirectory,
} from './workspace-scan'
import { toLongPath } from './windows-path'

/** 深度上限，与 scanWorkspace 默认值一致（12 层以下不搜）。 */
const MAX_SEARCH_DEPTH = 12

export interface NodeSearchDeps {
  readdir?: ReadDirectory
  stat?: (path: string) => Promise<{ readonly size: number }>
  readFile?: (path: string) => Promise<string>
}

/** 一次 Node 侧搜索任务：主进程拆包后原样传入。 */
export interface NodeSearchJob {
  readonly root: string
  readonly query: string
  readonly caseSensitive?: boolean
  readonly word?: boolean
  readonly regex?: boolean
  readonly generation?: number
  /** 每个文件开扫前询问；返回 false → 引擎 cancelled 终态（装配层取消的落点）。 */
  readonly shouldContinue?: () => boolean
}

export type NodeSearchEmit = (event: SearchEvent) => void

/**
 * 收集工作区全部 Markdown 文件为引擎输入表（不读内容——read 惰性，
 * OneDrive 占位文件纪律：扫描只拿元数据，读发生在引擎消费 read() 时）。
 */
export async function collectNodeSearchFiles(
  root: string,
  deps: NodeSearchDeps = {},
): Promise<SearchFileInput[]> {
  const readdir = deps.readdir ?? readdirReal
  const stat = deps.stat ?? statReal

  const files: SearchFileInput[] = []
  await walk(root, '', 0)
  return files

  async function walk(directory: string, relPrefix: string, depth: number): Promise<void> {
    if (depth > MAX_SEARCH_DEPTH) return
    let dirents: readonly DirentLike[]
    try {
      dirents = await readdir(toLongPath(directory), { withFileTypes: true })
    } catch {
      return // 读不了的目录跳过（权限/离线）；根读不了 → 空表 → done 0，不是错误
    }
    for (const dirent of dirents) {
      if (dirent.isSymbolicLink()) continue
      const abs = joinPath(directory, dirent.name)
      const rel = relPrefix === '' ? dirent.name : `${relPrefix}/${dirent.name}`
      if (dirent.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(dirent.name.toLowerCase())) continue
        await walk(abs, rel, depth + 1)
        continue
      }
      if (!dirent.isFile() || !isMarkdownFile(dirent.name)) continue
      let size: number | undefined
      try {
        size = (await stat(toLongPath(abs))).size
      } catch {
        size = undefined // stat 失败不带 size：引擎读后按字符口径兜底，不当错误
      }
      files.push(makeInput(abs, rel, size, deps))
    }
  }
}

function makeInput(
  abs: string,
  rel: string,
  size: number | undefined,
  deps: NodeSearchDeps,
): SearchFileInput {
  // 默认读强制 utf8：node:fs/promises 的 readFile 不带编码返回 Buffer，
  // 会把 `Promise<string>` 的 read 契约撞成 string | Buffer。
  const readFile = deps.readFile ?? ((path: string) => readFileReal(path, 'utf8'))
  return {
    path: rel,
    absPath: abs,
    ...(size === undefined ? {} : { size }),
    read: async () => readFile(toLongPath(abs)),
  }
}

/**
 * 组合入口：收集 → 喂引擎 → 转发事件。worker 每轮 scan 消息调一次；
 * 取消由调用方在 job.shouldContinue 里表达（worker 持 generation 状态），
 * 引擎在每个文件边界询问——返回 false 即 cancelled 终态，后续文件不再读。
 */
export function createNodeSearch(
  deps: NodeSearchDeps = {},
): (job: NodeSearchJob, emit: NodeSearchEmit) => Promise<void> {
  return async function nodeSearch(job, emit): Promise<void> {
    const files = await collectNodeSearchFiles(job.root, deps)
    await scanTexts(files, job.query, {
      caseSensitive: job.caseSensitive,
      word: job.word,
      regex: job.regex,
      generation: job.generation,
      shouldContinue: job.shouldContinue,
    }, emit)
  }
}
