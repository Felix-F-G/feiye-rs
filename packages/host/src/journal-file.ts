/**
 * 崩溃恢复日志的文件后端（M0-8）：userData 下的 `journal.json`。
 *
 * 与设置文件同一套原子写。journal 是兜底：读写失败只告警，**不许**让主进程起不来。
 */
import { readTextFileSync, writeTextFileSyncAtomic, type AppDataFileOptions } from './app-data-file'
import { emptyJournal, parseJournal, serializeJournal, type JournalState } from './journal'

export interface JournalFileStore {
  readonly path: string
  read(): JournalState
  write(state: JournalState): void
  clear(): void
}

export function createJournalFileStore(
  path: string,
  options: AppDataFileOptions = {},
): JournalFileStore {
  // 闭包而不是对象方法：调用方可能解构（`const { clear } = store`），那时 `this` 就丢了。
  function write(state: JournalState): void {
    try {
      writeTextFileSyncAtomic(path, serializeJournal(state))
    } catch (error) {
      options.warn?.(`写崩溃恢复日志失败：${(error as Error).message}`)
    }
  }

  return {
    path,

    read(): JournalState {
      return parseJournal(readTextFileSync(path, options))
    },

    write,

    clear(): void {
      write(emptyJournal())
    },
  }
}
