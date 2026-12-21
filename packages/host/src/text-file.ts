/**
 * 文本文件读写（W0-5）：原子写 + Windows 语义 + 类型化错误。
 *
 * 只做「文本进、文本出」：**不做换行归一化**，CRLF / 混合换行原样写回（票面验收）。
 * 原子写 = 同目录临时文件 + rename 替换；Windows 上杀软/OneDrive 会短暂占用目标文件，
 * rename 失败要短重试，不能直接报错吓用户。
 */
import { randomBytes } from 'node:crypto'
import { readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { toHostFileError } from './errors'
import { toLongPath } from './windows-path'

export interface TextFileStore {
  /** 读全文（utf8）。OneDrive 占位文件在这里触发按需下载。 */
  readText(path: string): Promise<string>
  /** 原子写：临时文件 + rename，任何一步失败都不留半个文件。 */
  writeTextAtomic(path: string, text: string): Promise<void>
  exists(path: string): Promise<boolean>
}

/** 可注入的文件系统操作，单测用它造 rename 重试、读失败的场景。 */
export interface TextFileStoreDeps {
  readFileText(path: string): Promise<string>
  writeFileText(path: string, text: string): Promise<void>
  rename(from: string, to: string): Promise<void>
  stat(path: string): Promise<void>
  remove(path: string): Promise<void>
  sleep(ms: number): Promise<void>
  tempSuffix(): string
}

export interface TextFileStoreOptions {
  /** rename 重试次数（不含首次），默认 4。 */
  readonly renameRetries?: number
  /** 重试线性退避基数，默认 15ms。 */
  readonly retryDelayMs?: number
  readonly deps?: Partial<TextFileStoreDeps>
}

const defaultDeps: TextFileStoreDeps = {
  readFileText: (path) => readFile(path, 'utf8'),
  writeFileText: (path, text) => writeFile(path, text, 'utf8'),
  rename: (from, to) => rename(from, to),
  stat: async (path) => {
    await stat(path)
  },
  remove: (path) => unlink(path),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms)
    }),
  tempSuffix: () => `${process.pid}.${randomBytes(4).toString('hex')}`,
}

/** Windows 上这些错误是「暂时占用」，重试就好；其余直接失败。 */
const RETRYABLE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'EEXIST', 'EAGAIN'])

function isRetryable(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code != null && RETRYABLE_CODES.has(code)
}

export function createTextFileStore(options: TextFileStoreOptions = {}): TextFileStore {
  const deps: TextFileStoreDeps = { ...defaultDeps, ...options.deps }
  const renameRetries = options.renameRetries ?? 4
  const retryDelayMs = options.retryDelayMs ?? 15

  async function renameWithRetry(from: string, to: string): Promise<void> {
    let lastError: unknown
    for (let attempt = 0; attempt <= renameRetries; attempt += 1) {
      try {
        await deps.rename(from, to)
        return
      } catch (error) {
        lastError = error
        if (!isRetryable(error) || attempt === renameRetries) break
        await deps.sleep(retryDelayMs * (attempt + 1))
      }
    }
    throw lastError
  }

  return {
    async readText(path: string): Promise<string> {
      const target = toLongPath(path)
      try {
        return await deps.readFileText(target)
      } catch (error) {
        // OneDrive/杀软按需读取偶发 EBUSY：等一拍再读一次，仍失败才报错
        if (!isRetryable(error)) throw toHostFileError(error, path)
        try {
          await deps.sleep(retryDelayMs)
          return await deps.readFileText(target)
        } catch (retryError) {
          throw toHostFileError(retryError, path)
        }
      }
    },

    async writeTextAtomic(path: string, text: string): Promise<void> {
      const target = toLongPath(path)
      // 临时文件必须和目标同目录：跨盘/跨卷 rename 不是原子操作
      const temp = toLongPath(`${path}.${deps.tempSuffix()}.tmp`)

      try {
        await deps.writeFileText(temp, text)
      } catch (error) {
        throw toHostFileError(error, path)
      }

      try {
        await renameWithRetry(temp, target)
      } catch (error) {
        // 失败就把临时文件清掉，别在用户目录里留垃圾（清不掉也不掩盖原始错误）
        await deps.remove(temp).catch(() => undefined)
        throw toHostFileError(error, path)
      }
    },

    async exists(path: string): Promise<boolean> {
      try {
        await deps.stat(toLongPath(path))
        return true
      } catch (error) {
        if ((error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return false
        throw toHostFileError(error, path)
      }
    },
  }
}
