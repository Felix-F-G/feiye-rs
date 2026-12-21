/**
 * 小 JSON 文件的同步原子读写（M0-8）。
 *
 * 只服务「设置」与「崩溃恢复日志」这两个小文件：内容在几 KB 量级，
 * 主进程里同步写一下（< 1ms）比排异步队列简单，也不会和渲染层抢事件循环。
 *
 * 原子写 = 同目录临时文件 + rename 替换（和 `text-file.ts` 同一个思路）：
 * 半截写入会让设置文件变成坏 JSON，下次启动又得回退默认值。
 */
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface AppDataFileOptions {
  /** 出问题时通知（告警到控制台/UI）；不抛异常。 */
  readonly warn?: (message: string) => void
}

/** 读文本；文件不存在、读不了都返回 null（调用方按「没有」处理）。 */
export function readTextFileSync(path: string, options: AppDataFileOptions = {}): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== 'ENOENT') {
      options.warn?.(`读取 ${path} 失败：${(error as Error).message}`)
    }
    return null
  }
}

/** 原子写：先写同目录临时文件再 rename；失败时清掉临时文件并把错误抛给调用方判定。 */
export function writeTextFileSyncAtomic(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.${Date.now()}.tmp`
  try {
    writeFileSync(temp, text, 'utf8')
    renameSync(temp, path)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // 临时文件可能压根没建起来：忽略
    }
    throw error
  }
}
