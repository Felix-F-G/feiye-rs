/**
 * Ctrl+P 快速打开的候选与过滤（M1-233）。
 *
 * 候选只来自工作区文件树——`services/workspace-service.ts` 的 `scan()` 结果已经在
 * App 里，本模块只把它摊平成文件清单，**不读盘、不调任何文件服务**：面板是导航，
 * 不是第二条文件通道。
 *
 * 匹配口径：**子串必中，模糊只是加分**。纯子序列匹配（`qck` 命中 `quick-open.ts`）
 * 用于兜住「记得几个字母、不记得顺序连着」，但只要输入是路径里的连续片段（哪怕只是
 * 文件名的一段），那条文件必须命中且排在子序列命中之前——所以子串与子序列分两档打分，
 * 而不是让一套相似度算法把子串命中挤出列表。
 */
import type { WorkspaceEntry } from '@md-studio/host'

export interface QuickOpenFile {
  /** 打开时原样交给既有打开链路的路径（Electron 绝对路径／浏览器相对路径）。 */
  readonly path: string
  /** 文件名，列表主行。 */
  readonly name: string
  /** 展示用、也是匹配用的路径：相对工作区根、`/` 分隔，含文件名。 */
  readonly searchText: string
}

/**
 * 路径比较一律先归一斜杠：工作区条目在 Windows 上是反斜杠，用户习惯输入 `/`。
 * 大小写按文件系统习惯折叠（Windows 不区分大小写）。
 */
function normalizeSlashes(text: string): string {
  return text.replace(/\\/g, '/')
}

/** 取文件名（`/` 与 `\` 都认）。 */
export function fileNameOf(path: string): string {
  const normalized = normalizeSlashes(path)
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

/** 取路径的目录部分（不含文件名）；根层文件返回空串。 */
export function directoryOf(path: string): string {
  const normalized = normalizeSlashes(path)
  const cut = normalized.lastIndexOf('/')
  return cut < 0 ? '' : normalized.slice(0, cut)
}

/**
 * 相对工作区根的展示路径。条目路径在 Electron 腿是绝对路径，直接铺在列表里太长，
 * 去掉根前缀（根本身大小写不敏感，Windows 口径）后更好读、也让匹配不被用户目录名干扰。
 * 剥不掉（不是这根下的路径）就原样保留——宁可长，不可错。
 */
function displayPath(path: string, root: string | null): string {
  const normalized = normalizeSlashes(path)
  if (root === null) return normalized
  const rootNormalized = normalizeSlashes(root).replace(/\/+$/, '')
  if (rootNormalized === '') return normalized
  if (!normalized.toLowerCase().startsWith(`${rootNormalized.toLowerCase()}/`)) return normalized
  return normalized.slice(rootNormalized.length + 1)
}

/** 把文件树摊平成快速打开的候选清单（深度优先，目录先于同级文件，与 scan 序一致）。 */
export function flattenWorkspaceFiles(
  entries: readonly WorkspaceEntry[],
  root: string | null = null,
): QuickOpenFile[] {
  const files: QuickOpenFile[] = []
  const walk = (list: readonly WorkspaceEntry[]): void => {
    for (const entry of list) {
      if (entry.kind === 'directory') {
        if (entry.children) walk(entry.children)
        continue
      }
      files.push({
        path: entry.path,
        name: entry.name,
        searchText: displayPath(entry.path, root),
      })
    }
  }
  walk(entries)
  return files
}

/** 子串命中档位的基准分；子序列命中恒低于它（「子串必中」不许被模糊挤掉）。 */
const SUBSTRING_BASE = 1000
/** 子序列命中档位的基准分。 */
const SUBSEQUENCE_BASE = 500

const BOUNDARY_CHARS = new Set(['/', '-', '_', '.', ' '])

function isBoundary(text: string, index: number): boolean {
  return index === 0 || BOUNDARY_CHARS.has(text[index - 1] ?? '')
}

/**
 * 给一条候选打分：`null`＝不命中。空查询返回 0（调用方此时另走「最近打开」）。
 *
 * 加分只看用户真正在意的东西：命中在文件名里 > 只在目录段里；命中落在词/段的边界
 * 上更好；越靠前越好；子序列命中额外按连续段数加分（`quick` 比 `q_i_c_k` 更像）。
 */
export function scoreMatch(query: string, text: string): number | null {
  const needle = normalizeSlashes(query).toLowerCase()
  if (needle === '') return 0
  const haystack = normalizeSlashes(text).toLowerCase()
  const nameStart = haystack.lastIndexOf('/') + 1

  const substringAt = haystack.indexOf(needle)
  if (substringAt >= 0) {
    let score = SUBSTRING_BASE
    if (substringAt >= nameStart) score += 300
    if (isBoundary(haystack, substringAt)) score += 100
    score += Math.max(0, 100 - substringAt)
    return score
  }

  let cursor = 0
  let first = -1
  let previous = -2
  let runs = 0
  for (const char of needle) {
    const found = haystack.indexOf(char, cursor)
    if (found < 0) return null
    if (first < 0) first = found
    if (found === previous + 1) runs += 1
    previous = found
    cursor = found + 1
  }

  let score = SUBSEQUENCE_BASE + runs * 10
  if (first >= nameStart) score += 200
  if (isBoundary(haystack, first)) score += 50
  score += Math.max(0, 50 - first)
  return score
}

export interface QuickOpenMatch {
  readonly file: QuickOpenFile
  readonly score: number
}

/**
 * 过滤候选。空查询返回空列表（面板此时用最近打开列表，那是另一个数据源）；
 * 不做条数截断——截断会让「子串命中」被别的模糊命中挤掉，宁可让 DOM 长一点。
 */
export function searchQuickOpen(files: readonly QuickOpenFile[], query: string): QuickOpenMatch[] {
  const needle = query.trim()
  if (needle === '') return []

  const matches: QuickOpenMatch[] = []
  for (const file of files) {
    const score = scoreMatch(needle, file.searchText)
    if (score === null) continue
    matches.push({ file, score })
  }

  matches.sort(
    (a, b) =>
      b.score - a.score ||
      a.file.searchText.length - b.file.searchText.length ||
      a.file.searchText.localeCompare(b.file.searchText),
  )
  return matches
}
