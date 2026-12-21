/**
 * 「最近打开」列表（M1-157）：纯函数，不碰 fs、不碰时钟。
 *
 * 三条口径由 Chief 定死（#25126 ②），实现不得自行发明：
 * ① 上限 `RECENT_FILES_LIMIT`（10 条）；
 * ② 按最近时间倒序——列表头部就是最近一次，新条目永远 unshift 到头部；
 * ③ 路径按 **Windows 不区分大小写**去重（同一文件经 `C:\a\B.md` 与 `c:/a/b.md`
 *    打开只留一条，且保留最后写入的那份写法）。
 *
 * 失效路径（文件被删/改名）的处置分两层：本模块只负责「剔掉」，
 * 探测文件是否存在是 Node 侧的事（main 进程），不在这里 import fs。
 */

/** 列表上限。菜单模型（`apps/desktop/src/shared/app-menu.ts`）引用这一份，不另写常量。 */
export const RECENT_FILES_LIMIT = 10

/**
 * 比较键：反斜杠归一成正斜杠 + 全小写。
 *
 * Windows 路径大小写不敏感，`C:\Users\A\x.md` 与 `c:/users/a/X.MD` 是同一文件。
 * 不做 resolve/realpath——那要碰盘，且会把用户的相对写法变成绝对路径写进设置。
 */
export function recentFileKey(path: string): string {
  return path.replace(/\\/g, '/').toLowerCase()
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * 归一任意输入：非数组 → `[]`；非字符串/空串项丢弃；不区分大小写去重（留首次出现，
 * 即更近的那条）；截到上限。**不抛**——设置文件被人手改坏是常态。
 */
export function normalizeRecentFiles(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (!isNonBlankString(item)) continue
    const key = recentFileKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= RECENT_FILES_LIMIT) break
  }
  return out
}

/** 打开成功后入列：剔掉同文件旧条目（大小写不敏感）→ 头部插入 → 截上限。 */
export function pushRecentFile(list: readonly string[], path: string): string[] {
  const rest = normalizeRecentFiles(list).filter((item) => recentFileKey(item) !== recentFileKey(path))
  return normalizeRecentFiles([isNonBlankString(path) ? path : '', ...rest])
}

/** 从列表剔除（失效路径被移除、或用户主动清某条）。不在列表里就是原样。 */
export function removeRecentFile(list: readonly string[], path: string): string[] {
  const key = recentFileKey(path)
  return normalizeRecentFiles(list).filter((item) => recentFileKey(item) !== key)
}

/** 列表里是否已有同一文件（大小写不敏感）。 */
export function hasRecentFile(list: readonly string[], path: string): boolean {
  const key = recentFileKey(path)
  return normalizeRecentFiles(list).some((item) => recentFileKey(item) === key)
}
