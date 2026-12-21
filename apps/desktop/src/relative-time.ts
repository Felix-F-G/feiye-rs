/**
 * 相对时间短语（M1-215 P7／Q5，口径见 `design-lab/look-dev-v1/IMPL-B.md` §5）。
 *
 * 纯函数、无副作用、不读盘：`now` 与 `mtime` 都由调用方给，这里只做六档格式化
 * （刚刚／N 分钟前／N 小时前／N 天前／M 月 D 日／YYYY-MM-DD）。
 *
 * 不设「自动刷新」定时器（Q5 裁定）：`now` 只在 `focus`／`visibilitychange` 重算，
 * 窗挂后台时不白跑；列表重渲染复用当次 `now`，不另起计时。
 */

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000
const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS

/**
 * 相对时间短语。判据写死在票面（单测照此）：
 * - `now - mtime < 1 分钟` → 「刚刚」；
 * - `< 1 小时` → 「N 分钟前」（向下取整）；`< 1 天` → 「N 小时前」；`< 7 天` → 「N 天前」；
 * - 更早：同年「M 月 D 日」，跨年「YYYY-MM-DD」；
 * - 输入非有限数、或 mtime 晚于 now（负差值）→ **空串**，不显示时间，也不抛错。
 *
 * 空串是唯一「不知道」的表示：调用方据此整格不渲染，不写「未知」也不写 0。
 */
export function formatRelative(now: number, mtime: number | null | undefined): string {
  if (typeof mtime !== 'number' || !Number.isFinite(mtime) || !Number.isFinite(now)) return ''
  const delta = now - mtime
  // 负差值＝文件时间在未来（时钟漂移/手工改时间），没有可说的短语，静默不显示。
  if (delta < 0) return ''
  if (delta < MINUTE_MS) return '刚刚'
  if (delta < HOUR_MS) return `${Math.floor(delta / MINUTE_MS)} 分钟前`
  if (delta < DAY_MS) return `${Math.floor(delta / HOUR_MS)} 小时前`
  if (delta < WEEK_MS) return `${Math.floor(delta / DAY_MS)} 天前`
  const when = new Date(mtime)
  const timestamp = when.getTime()
  if (!Number.isFinite(timestamp)) return ''
  const month = when.getMonth() + 1
  const day = when.getDate()
  if (when.getFullYear() === new Date(now).getFullYear()) return `${month} 月 ${day} 日`
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${when.getFullYear()}-${pad(month)}-${pad(day)}`
}
