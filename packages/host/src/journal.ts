/**
 * 崩溃恢复日志（M0-8）：把「还没保存到磁盘的文本」记到 userData 里，
 * 异常退出后重启能看到「恢复 / 丢弃」。
 *
 * 这个文件是**纯模型**（解析/校验/增删），不碰 fs，渲染层可以直接 import 类型；
 * 真正落盘在 `journal-file.ts`（只在 main / 单测里跑）。
 *
 * 口径：
 * - journal 是**兜底**，不是第二个真值源——正常保存成功后对应条目就该被删掉；
 * - journal 坏了必须当作空，不能拦住启动（宁可丢兜底，也不能起不来）；
 * - `savedText` 记下「上次成功落盘的基线」，用来区分「真丢了内容」和「只是没来得及清」。
 */

export const JOURNAL_VERSION = 1

export interface JournalEntry {
  /** 标签 id（`tabs` 的 id，不是文件名）。 */
  readonly id: string
  readonly name: string
  /** Electron 下是绝对路径；未保存标签为空。 */
  readonly pathHint?: string
  /** 崩溃前编辑器里的全文。 */
  readonly text: string
  /** 上次成功写盘的文本（判断是不是真丢了东西）。 */
  readonly savedText: string
  /** 写入时间戳（ms），恢复提示里按它排序/显示。 */
  readonly updatedAt: number
}

export interface JournalState {
  readonly version: 1
  readonly entries: readonly JournalEntry[]
}

export function emptyJournal(): JournalState {
  return { version: JOURNAL_VERSION, entries: [] }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseEntry(value: unknown): JournalEntry | null {
  if (!isRecord(value)) return null
  const { id, name, text, savedText, updatedAt } = value
  if (typeof id !== 'string' || id === '') return null
  if (typeof text !== 'string') return null
  return {
    id,
    name: typeof name === 'string' && name !== '' ? name : '未命名.md',
    ...(typeof value['pathHint'] === 'string' && value['pathHint'] !== ''
      ? { pathHint: value['pathHint'] }
      : {}),
    text,
    savedText: typeof savedText === 'string' ? savedText : '',
    updatedAt: typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : 0,
  }
}

/** **不抛**：读不懂就返回空 journal；单条坏只丢那一条，不牵连整份。 */
export function parseJournal(raw: string | null | undefined): JournalState {
  if (!raw) return emptyJournal()
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return emptyJournal()
  }
  if (!isRecord(value) || value['version'] !== JOURNAL_VERSION) return emptyJournal()
  const entries = Array.isArray(value['entries']) ? value['entries'] : []
  return {
    version: JOURNAL_VERSION,
    entries: entries.map(parseEntry).filter((entry): entry is JournalEntry => entry !== null),
  }
}

export function serializeJournal(state: JournalState): string {
  return JSON.stringify({ version: JOURNAL_VERSION, entries: state.entries })
}

export function upsertJournalEntry(state: JournalState, entry: JournalEntry): JournalState {
  const index = state.entries.findIndex((item) => item.id === entry.id)
  if (index === -1) return { version: JOURNAL_VERSION, entries: [...state.entries, entry] }
  const entries = state.entries.slice()
  entries[index] = entry
  return { version: JOURNAL_VERSION, entries }
}

export function removeJournalEntry(state: JournalState, id: string): JournalState {
  const entries = state.entries.filter((item) => item.id !== id)
  return entries.length === state.entries.length ? state : { version: JOURNAL_VERSION, entries }
}

/**
 * 启动时值得提示恢复的条目：`text !== savedText` 才是真的丢了内容。
 * 相等说明「写盘成功了、只是没来得及清 journal」，静默删掉即可。
 */
export function pendingRecoveries(state: JournalState): readonly JournalEntry[] {
  return state.entries.filter((entry) => entry.text !== entry.savedText)
}
