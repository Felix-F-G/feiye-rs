/**
 * 跨文件全局搜索引擎（M1-5）——纯函数，Node worker 与浏览器适配器共用。
 *
 * 职责边界（Chief 裁定「读盘与匹配解耦」）：本模块只吃 `SearchFileInput`，
 * 谁给它 `read()` 它就搜谁。Node worker 负责读盘 + 构造输入；浏览器适配器用
 * 虚拟文件表构造同一输入——两路构造性跑同一个引擎，「一套匹配逻辑」
 * （markdown-core `compileMatcher` 单源）是结构保证，不靠读代码约定。
 *
 * 跳过判定单源（QA 铁律，2026-11-14 冻结）：二进制 NUL / 超尺寸判定只在这里做；
 * worker 只 `stat` 供 `size` 数，不做决策。size 双轨的已知边界差：`size` 按
 * 字节、无 size 兜底按 `text.length` 按字符，同一文件在 10M 边界上可能
 * 「有 size 被跳、无 size 被搜」——v1 接受，勿当 bug 修；超阈文件读进来即弃
 * （OOM 边界记票面）。NUL 判定取解码后前 8K 字符（U+0000 ≈ 字节 0x00）：
 * 非法编码但无 NUL 的文件按文本处理，最坏乱码命中，不崩。
 *
 * matcher 纪律：按行喂文本、命中不跨行；每行 exec 前重置 `lastIndex`
 * （`compileMatcher` 返回 g 正则，跨行复用不清状态会漏配，单测钉死）。
 * 查询含换行 → 不支持（invalid-query{newline}）；空 / 纯空白 → empty。
 *
 * emit 契约（冻结）：终态事件（invalid-query / cancelled / done）之后不再
 * emit 任何事件；取消丢弃未 flush 的缓冲——已出的批次留在面板（Esc 两段式
 * 「取消留结果」），不留半截结果。
 *
 * **M4 定位（R4-6，2026-12-23，仅注释不改逻辑）**：本模块是 **browser/e2e 腿（`search-service.ts:1` 的
 * `scanTexts`）**的搜索引擎，按行对原文匹配（`compileMatcher`）；Tauri 真壳的跨文件搜索由 **R4-2**
 * 接入 Rust 后端（`host_search_start`/`host_search_cancel` + `host://search/batch`；`crates/host` +
 * `crates/md-core`），**本文件保留不删**（R4-6 2a；R4-2 跨文件搜索语义 targets vs 行级原文待 Lead
 * 拍板，见 `docs/status/r4-2-search-targets.md` §5 P1）。
 */
import { compileMatcher } from '@md-studio/markdown-core'
import type { SearchEvent, SearchFileInput, SearchMatch } from './contracts'

// 数据形状单源在 ./contracts（contracts 零运行时依赖，引擎从这里 import type）；
// 这里转发导出，消费方（worker / 浏览器适配器 / 测试）只认引擎入口。
export type { SearchEvent, SearchFileInput, SearchMatch } from './contracts'

/** 结果硬指标：命中条数上限（Chief 七条，冻结）。 */
export const SEARCH_MAX_HITS = 1000
/** 结果硬指标：命中文件数上限。 */
export const SEARCH_MAX_MATCH_FILES = 200
/** 进度上报间隔：每 N 个文件一报（Chief 裁定 500）。 */
export const SEARCH_PROGRESS_EVERY = 500
/** 批次聚合大小：缓冲到 N 条即 flush（文件边界也会 flush，一批不跨文件）。 */
export const SEARCH_BATCH_SIZE = 50
/** 二进制嗅探窗：解码后前 8K 字符含 U+0000 即按二进制跳过（Chief 七条定数）。 */
export const SEARCH_BINARY_SNIFF_CHARS = 8000
/**
 * 超尺寸阈值：单文件字符数上限，v1 不做设置项（Chief 裁定）。定数依据
 * （2026-11-14 实测，20MB 单文件混入 await 链）：匹配 292ms、主进程一顿
 * 242ms；改 worker_threads 后主线程 maxLag 2ms。10M chars 把单文件匹配
 * 代价封在 ~150ms 级，worker 侧不再有主线程卡顿问题。
 */
export const SEARCH_MAX_FILE_CHARS = 10_000_000
/** 命中行 preview 截窗上限（超长行按命中位置截窗，防 IPC / 渲染巨串）。 */
export const SEARCH_MAX_PREVIEW_CHARS = 500
/** 截窗时命中前保留的上下文字符数。 */
const SEARCH_PREVIEW_CONTEXT = 100

export interface ScanTextsOptions {
  readonly caseSensitive?: boolean
  readonly word?: boolean
  readonly regex?: boolean
  readonly maxHits?: number
  readonly maxMatchFiles?: number
  readonly progressEvery?: number
  readonly batchSize?: number
  /** 轮次令牌，原样回显到每个事件；由调用方用于丢弃旧轮次的迟到事件。 */
  readonly generation?: number
  /** 每个文件开扫前询问；返回 false → cancelled 终态（真实停止）。 */
  readonly shouldContinue?: () => boolean
}

export type ScanTextsEmit = (event: SearchEvent) => void

/**
 * 有序扫描文件表并产出批次 / 进度 / 终态事件。
 *
 * 组序 = 文件表扫描序，组内命中按行升序（QA 冻结口径）。批次按 `batchSize`
 * 聚合且不跨文件；进度每 `progressEvery` 个文件一报（跳过的文件也计入
 * `scanned`）。上限触发即停：`truncated` 置真，后续文件不再扫描。
 */
export async function scanTexts(
  files: readonly SearchFileInput[],
  query: string,
  options: ScanTextsOptions = {},
  emit: ScanTextsEmit,
): Promise<void> {
  const maxHits = options.maxHits ?? SEARCH_MAX_HITS
  const maxMatchFiles = options.maxMatchFiles ?? SEARCH_MAX_MATCH_FILES
  const progressEvery = options.progressEvery ?? SEARCH_PROGRESS_EVERY
  const batchSize = Math.max(1, options.batchSize ?? SEARCH_BATCH_SIZE)
  const { generation } = options
  const out: ScanTextsEmit =
    generation === undefined ? emit : (event) => emit({ ...event, generation })

  if (query.includes('\n') || query.includes('\r')) {
    out({ type: 'invalid-query', reason: 'newline' })
    return
  }
  if (query.trim() === '') {
    out({ type: 'invalid-query', reason: 'empty' })
    return
  }
  const matcher = compileMatcher(query, {
    caseSensitive: options.caseSensitive,
    word: options.word,
    regex: options.regex,
  })
  if (!matcher) {
    // 非法正则：零命中收场、不读任何文件（M1-3 compileMatcher 语义：invalid → hits 恒空）。
    out({ type: 'done', matchCount: 0, fileCount: 0, truncated: false })
    return
  }

  let hits = 0
  let matchedFiles = 0
  let scanned = 0
  let truncated = false
  let buffer: SearchMatch[] = []
  const flush = (): void => {
    if (buffer.length === 0) return
    out({ type: 'batch', matches: buffer })
    buffer = []
  }

  for (const file of files) {
    if (options.shouldContinue && !options.shouldContinue()) {
      out({ type: 'cancelled', scanned })
      return // 终态：不 flush、不发 done；已出批次留面板（取消留结果）
    }

    // size 已知且超阈 → 不读（字节口径短路）；无 size 时读后按字符口径兜底。
    let text: string | null = null
    if (!(file.size !== undefined && file.size > SEARCH_MAX_FILE_CHARS)) {
      try {
        text = await file.read()
      } catch {
        text = null // 读不了（权限 / 离线 / 占位失败）：跳过，不让一个坏文件断全搜
      }
    }
    scanned += 1
    if (progressEvery > 0 && scanned % progressEvery === 0) {
      out({ type: 'progress', scanned, total: files.length })
    }
    if (text === null) continue
    if (text.length > SEARCH_MAX_FILE_CHARS) continue
    if (text.slice(0, SEARCH_BINARY_SNIFF_CHARS).includes('\0')) continue

    let fileHadMatch = false
    const lines = text.split('\n')
    for (let index = 0; index < lines.length && !truncated; index += 1) {
      const line = lines[index].replace(/\r$/, '')
      matcher.lastIndex = 0 // 跨行复用纪律：g 正则不清状态会漏配（单测钉死）
      for (let m = matcher.exec(line); m !== null; m = matcher.exec(line)) {
        if (m[0].length === 0) {
          matcher.lastIndex += 1 // 零宽匹配防死循环（同 markdown-core search.ts:321）
          continue
        }
        fileHadMatch = true
        hits += 1
        const clipped = clipPreview(line, m.index, m.index + m[0].length)
        buffer.push({
          path: file.path,
          line: index + 1,
          from: clipped.from,
          to: clipped.to,
          preview: clipped.text,
          previewFrom: clipped.previewFrom,
          previewTo: clipped.previewTo,
        })
        if (buffer.length >= batchSize) flush()
        if (hits >= maxHits) {
          truncated = true
          break
        }
      }
    }
    if (fileHadMatch) {
      matchedFiles += 1
      flush() // 文件边界 flush：一批不跨文件，UI 分组即到即渲
      if (matchedFiles >= maxMatchFiles) truncated = true
    }
    if (truncated) break
  }

  flush()
  out({ type: 'done', matchCount: hits, fileCount: matchedFiles, truncated })
}

/**
 * 超长行按命中位置截窗（窗口 ≤ SEARCH_MAX_PREVIEW_CHARS，命中恒在窗内）。
 * from/to 是**行内绝对偏移**（跳转口径，截窗不改写——QA spec 钉死：906 字符行
 * needle@[600,606) 截窗后点击仍要落到 [600,606)）；previewFrom/previewTo 是
 * 高亮在 preview 串里的窗内偏移（未截窗时 === from/to）。
 */
function clipPreview(
  line: string,
  from: number,
  to: number,
): { text: string; from: number; to: number; previewFrom: number; previewTo: number } {
  if (line.length <= SEARCH_MAX_PREVIEW_CHARS) {
    return { text: line, from, to, previewFrom: from, previewTo: to }
  }
  if (to - from >= SEARCH_MAX_PREVIEW_CHARS) {
    // 命中本身超窗：preview 取命中前段铺满窗口，绝对偏移仍是真实命中范围
    const end = Math.min(line.length, from + SEARCH_MAX_PREVIEW_CHARS)
    return { text: line.slice(from, end), from, to, previewFrom: 0, previewTo: end - from }
  }
  let start = Math.max(0, from - SEARCH_PREVIEW_CONTEXT)
  const end = Math.min(line.length, start + SEARCH_MAX_PREVIEW_CHARS)
  start = Math.min(start, end - SEARCH_MAX_PREVIEW_CHARS)
  return {
    text: line.slice(start, end),
    from,
    to,
    previewFrom: from - start,
    previewTo: to - start,
  }
}
