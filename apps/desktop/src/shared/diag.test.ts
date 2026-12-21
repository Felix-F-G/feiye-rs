/**
 * 诊断条目白名单（M1-24）：sanitize 是渲染层构造与主进程校验的唯一单源，
 * 这里钉死「能进日志的字段」与「不可用整条丢弃」两个面。
 */
import { describe, expect, it } from 'vitest'
import {
  DIAG_EVENT_MAX,
  DIAG_EXTRA_KEYS_MAX,
  DIAG_EXTRA_VALUE_MAX,
  DIAG_KEY_MAX,
  DIAG_MESSAGE_MAX,
  DIAG_STACK_MAX,
  sanitizeDiagEntry,
} from './diag'

describe('sanitizeDiagEntry', () => {
  it('合法条目逐字段原样通过', () => {
    const raw = {
      level: 'error',
      event: 'renderer-error',
      message: 'boom',
      stack: 'Error: boom\n    at x',
      extra: { source: 'app.js', lineno: 3, colno: 7 },
    }
    expect(sanitizeDiagEntry(raw)).toEqual(raw)
  })

  it('level 不在三档 → 整条 null', () => {
    expect(sanitizeDiagEntry({ level: 'fatal', event: 'x' })).toBeNull()
  })

  it('event 空串或非字符串 → 整条 null', () => {
    expect(sanitizeDiagEntry({ level: 'info', event: '' })).toBeNull()
    expect(sanitizeDiagEntry({ level: 'info', event: 123 })).toBeNull()
  })

  it('非对象来路 → 整条 null', () => {
    expect(sanitizeDiagEntry(null)).toBeNull()
    expect(sanitizeDiagEntry('renderer-error')).toBeNull()
    expect(sanitizeDiagEntry(42)).toBeNull()
  })

  it(`message 超 ${DIAG_MESSAGE_MAX} 截断并留标记`, () => {
    const long = 'x'.repeat(DIAG_MESSAGE_MAX + 500)
    const entry = sanitizeDiagEntry({ level: 'error', event: 'e', message: long })
    expect(entry?.message).toBe(`${'x'.repeat(DIAG_MESSAGE_MAX)}…(+500 字符截断)`)
  })

  it(`event 超 ${DIAG_EVENT_MAX} 截断、stack 超 ${DIAG_STACK_MAX} 截断`, () => {
    const entry = sanitizeDiagEntry({
      level: 'warn',
      event: 'e'.repeat(DIAG_EVENT_MAX + 36),
      stack: 's'.repeat(DIAG_STACK_MAX + 1000),
    })
    expect(entry?.event).toBe(`${'e'.repeat(DIAG_EVENT_MAX)}…(+36 字符截断)`)
    expect(entry?.stack).toBe(`${'s'.repeat(DIAG_STACK_MAX)}…(+1000 字符截断)`)
  })

  it(`extra 只收标量值，对象/数组/undefined 键整键丢弃`, () => {
    const entry = sanitizeDiagEntry({
      level: 'info',
      event: 'e',
      extra: { bad1: { x: 1 }, bad2: [1, 2], bad3: undefined, ok1: null, ok2: '文本' },
    })
    expect(entry?.extra).toEqual({ ok1: null, ok2: '文本' })
  })

  it('extra 全被丢干净 → extra 字段整个缺失，不产空对象', () => {
    const entry = sanitizeDiagEntry({
      level: 'info',
      event: 'e',
      extra: { only: { nested: true } },
    })
    expect(entry).toEqual({ level: 'info', event: 'e', message: undefined, stack: undefined })
  })

  it(`extra 超 ${DIAG_EXTRA_KEYS_MAX} 键只收前 ${DIAG_EXTRA_KEYS_MAX} 个`, () => {
    const extra: Record<string, number> = {}
    for (let i = 0; i < DIAG_EXTRA_KEYS_MAX + 2; i += 1) extra[`k${i}`] = i
    const entry = sanitizeDiagEntry({ level: 'info', event: 'e', extra })
    expect(Object.keys(entry?.extra ?? {})).toEqual(
      Array.from({ length: DIAG_EXTRA_KEYS_MAX }, (_, i) => `k${i}`),
    )
  })

  it(`extra 键名超 ${DIAG_KEY_MAX} 截断（无标记）、值超 ${DIAG_EXTRA_VALUE_MAX} 截断留标记`, () => {
    const longKey = 'k'.repeat(DIAG_KEY_MAX + 10)
    const longValue = 'v'.repeat(DIAG_EXTRA_VALUE_MAX + 100)
    const entry = sanitizeDiagEntry({ level: 'info', event: 'e', extra: { [longKey]: longValue } })
    expect(Object.keys(entry?.extra ?? {})).toEqual(['k'.repeat(DIAG_KEY_MAX)])
    expect(entry?.extra?.[longKey.slice(0, DIAG_KEY_MAX)]).toBe(
      `${'v'.repeat(DIAG_EXTRA_VALUE_MAX)}…(+100 字符截断)`,
    )
  })

  it('message/stack 缺失不炸，落 undefined', () => {
    expect(sanitizeDiagEntry({ level: 'info', event: 'e' })).toEqual({
      level: 'info',
      event: 'e',
      message: undefined,
      stack: undefined,
    })
  })
})
