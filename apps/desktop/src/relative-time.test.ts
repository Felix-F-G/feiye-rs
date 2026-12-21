/**
 * `formatRelative` 的六档判据（M1-215 P7／Q5）。票面口径照抄：
 * 刚刚／N 分钟前／N 小时前／N 天前／M 月 D 日／YYYY-MM-DD，
 * 输入非有限数或负差值 → 空串（「读不到就不显示时间」那条静默分支）。
 */
import { describe, expect, it } from 'vitest'

import { formatRelative } from './relative-time'

const MINUTE = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

/** 用本地时间构造「现在」，日期期望值也从同一个 Date 取，避免时区把断言带偏。 */
const NOW = new Date(2026, 10, 27, 10, 0, 0).getTime()

describe('formatRelative', () => {
  it('一分钟以内说「刚刚」（含 0 与 59.999 秒）', () => {
    expect(formatRelative(NOW, NOW)).toBe('刚刚')
    expect(formatRelative(NOW, NOW - 1)).toBe('刚刚')
    expect(formatRelative(NOW, NOW - (MINUTE - 1))).toBe('刚刚')
  })

  it('一小时以内说「N 分钟前」，向下取整', () => {
    expect(formatRelative(NOW, NOW - MINUTE)).toBe('1 分钟前')
    expect(formatRelative(NOW, NOW - (MINUTE + 59_999))).toBe('1 分钟前')
    expect(formatRelative(NOW, NOW - (HOUR - 1))).toBe('59 分钟前')
  })

  it('一天以内说「N 小时前」', () => {
    expect(formatRelative(NOW, NOW - HOUR)).toBe('1 小时前')
    expect(formatRelative(NOW, NOW - (DAY - 1))).toBe('23 小时前')
  })

  it('七天以内说「N 天前」', () => {
    expect(formatRelative(NOW, NOW - DAY)).toBe('1 天前')
    expect(formatRelative(NOW, NOW - (7 * DAY - 1))).toBe('6 天前')
  })

  it('更早且同年说「M 月 D 日」', () => {
    const earlier = new Date(2026, 2, 9, 8, 30)
    expect(formatRelative(NOW, earlier.getTime())).toBe(
      `${earlier.getMonth() + 1} 月 ${earlier.getDate()} 日`,
    )
  })

  it('跨年说「YYYY-MM-DD」，月日补零', () => {
    const lastYear = new Date(2025, 11, 31, 23, 59)
    expect(formatRelative(NOW, lastYear.getTime())).toBe('2025-12-31')
    const springLastYear = new Date(2025, 0, 5, 0, 0)
    expect(formatRelative(NOW, springLastYear.getTime())).toBe('2025-01-05')
  })

  it('读不到时间就返回空串：非有限数、缺值、负差值都不抛错', () => {
    expect(formatRelative(NOW, Number.NaN)).toBe('')
    expect(formatRelative(NOW, Number.POSITIVE_INFINITY)).toBe('')
    expect(formatRelative(Number.NaN, NOW - DAY)).toBe('')
    expect(formatRelative(NOW, undefined)).toBe('')
    expect(formatRelative(NOW, null)).toBe('')
    // mtime 在未来（时钟漂移／手工改时间）：没有可说的短语，同样静默。
    expect(formatRelative(NOW, NOW + MINUTE)).toBe('')
    expect(formatRelative(NOW, NOW + 400 * DAY)).toBe('')
  })

  it('空串是唯一「不知道」的表示，任何可解析的 mtime 都至少给一个短语', () => {
    for (const delta of [0, MINUTE, HOUR, DAY, 7 * DAY, 40 * DAY]) {
      expect(formatRelative(NOW, NOW - delta)).not.toBe('')
    }
  })
})
