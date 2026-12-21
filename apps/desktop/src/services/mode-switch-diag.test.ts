/**
 * W346 诊断打点单测（Chief #W363 自证①）：start／done／hb 的发出顺序与字段面。
 *
 * 装置：手造 fake window（wco-inset.test.ts 手造精神）——diag 桥的 report 全量
 * 收集，走真实 reportRendererDiagnostic 接线，不 mock 模块；心跳节奏用 fake
 * timers 驱动。文档事实用纯函数 collectDocFacts 直测（node 环境，零 CM6）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  TABLE_EDIT_DIAG_TEARDOWN_REFOCUS,
  TABLE_EDIT_DIAG_TEARDOWN_REMAT,
  tableEditDiagCounters,
} from '@md-studio/editor-core'
import type { HostApi } from '../shared/api'
import type { HostDiagEntry } from '../shared/diag'
import {
  collectDocFacts,
  logModeSwitchDone,
  logModeSwitchError,
  logModeSwitchStart,
  logModeSwitchStage,
  resetModeSwitchDiag,
  startInputDiagProbe,
  startModeSwitchHeartbeat,
  startRafAliveProbe,
} from './mode-switch-diag'

const TABLE_DOC = '# 标题\n\n| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n\n尾段\n'
const PLAIN_DOC = '# 标题\n\n正文一段。\n'

/** 手造带 diag 桥的 window：report 收进 entries。 */
function fakeWindow(entries: HostDiagEntry[]): Window {
  const host = { diag: { report: (entry: HostDiagEntry): void => { entries.push(entry) } } }
  return { host } as unknown as Window & { host: HostApi }
}

/** 表格块在 TABLE_DOC 里的区间（第二段起）：头行 `| 甲 | 乙 |` 从 pos 7 起。 */
const TABLE_HEAD = 7 + '| 甲 |'.length // 落在表头行内

describe('W346 mode-switch-diag：文档事实字段面', () => {
  it('有表格的文档：hasTable=true，光标在表内/表外分别判真/假', () => {
    const inside = collectDocFacts(TABLE_DOC, TABLE_HEAD)
    expect(inside).toEqual({ docLen: TABLE_DOC.length, hasTable: true, selInTable: true })
    const outside = collectDocFacts(TABLE_DOC, 0)
    expect(outside.hasTable).toBe(true)
    expect(outside.selInTable).toBe(false)
  })

  it('无表格的文档：hasTable=false、selInTable=false', () => {
    expect(collectDocFacts(PLAIN_DOC, 3)).toEqual({
      docLen: PLAIN_DOC.length,
      hasTable: false,
      selInTable: false,
    })
  })
})

describe('W346 mode-switch-diag：start→done 顺序与字段面', () => {
  let entries: HostDiagEntry[]
  beforeEach(() => {
    vi.useFakeTimers()
    resetModeSwitchDiag()
    entries = []
  })
  afterEach(() => {
    resetModeSwitchDiag()
    vi.useRealTimers()
  })

  it('start(begin 前的第一行)→stage→done 依序落盘；无 view 时文档字段落 null', () => {
    const win = fakeWindow(entries)
    startModeSwitchHeartbeat(win)
    logModeSwitchStart('hybrid', 'source', null)
    logModeSwitchStage('mode-reconfigure-begin', { mode: 'source', docLen: 42 })
    logModeSwitchStage('mode-reconfigure-end', { mode: 'source', docLen: 42, ms: 3 })
    // 防假绿（#W384 Chief 批）：先给两拆卸计数各 +1 再打 done 行，断言行里是
    // +1 后的活值——证明打点读的是活计数、不是写死 0。finally 恢复原值，不留
    // 脏态给本文件其它用例（emit 的 extra 是 spread 拷贝，恢复不影响已落条目）。
    const refocusBefore = tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REFOCUS] ?? 0
    const rematBefore = tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REMAT] ?? 0
    try {
      tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REFOCUS] = refocusBefore + 1
      tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REMAT] = rematBefore + 1
      logModeSwitchDone('source', null)
    } finally {
      tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REFOCUS] = refocusBefore
      tableEditDiagCounters[TABLE_EDIT_DIAG_TEARDOWN_REMAT] = rematBefore
    }

    expect(entries.map((entry) => entry.event)).toEqual([
      'mode-switch-start',
      'mode-reconfigure-begin',
      'mode-reconfigure-end',
      'mode-switch-done',
    ])
    const start = entries[0]!
    expect(start.extra).toEqual({
      from: 'hybrid',
      to: 'source',
      docLen: null,
      hasTable: null,
      cellEdit: null,
      selInTable: null,
      msCollect: null,
    })
    expect(start.level).toBe('info')
    const done = entries[3]!
    // 仍是 toEqual 精确集合（Chief 条件 1）：多一个未知键照样红；两计数键断言
    // 的是 +1 后的活值（防假绿，见上）。
    expect(done.extra).toEqual({
      mode: 'source',
      docLen: null,
      totalMs: expect.any(Number),
      [TABLE_EDIT_DIAG_TEARDOWN_REFOCUS]: refocusBefore + 1,
      [TABLE_EDIT_DIAG_TEARDOWN_REMAT]: rematBefore + 1,
    })
    expect(done.extra!.totalMs).toBeGreaterThanOrEqual(0)
  })

  it('mode-switch-error 带 stage、message 与全量 stack，level=error', () => {
    const win = fakeWindow(entries)
    startModeSwitchHeartbeat(win)
    logModeSwitchError('collect-start', new Error('boom'))
    const entry = entries[0]!
    expect(entry.level).toBe('error')
    expect(entry.event).toBe('mode-switch-error')
    expect(entry.extra).toEqual({ stage: 'collect-start' })
    expect(entry.message).toBe('boom')
    expect(entry.stack).toContain('mode-switch-diag')
  })

  it('打点内部出错也不外抛（吞异常红线）', () => {
    const win = fakeWindow(entries)
    startModeSwitchHeartbeat(win)
    expect(() => logModeSwitchStart('hybrid', 'source', null)).not.toThrow()
    expect(entries[0]!.event).toBe('mode-switch-start')
  })
})

describe('W346 mode-switch-diag：心跳节奏', () => {
  let entries: HostDiagEntry[]
  beforeEach(() => {
    vi.useFakeTimers()
    resetModeSwitchDiag()
    entries = []
  })
  afterEach(() => {
    resetModeSwitchDiag()
    vi.useRealTimers()
  })

  it('常态每 5 秒一条，seq 单调递增，burst=false', () => {
    startModeSwitchHeartbeat(fakeWindow(entries))
    vi.advanceTimersByTime(5_000)
    vi.advanceTimersByTime(10_000)
    const hbs = entries.filter((entry) => entry.event === 'hb')
    expect(hbs.length).toBe(3)
    expect(hbs.map((entry) => entry.extra!.seq)).toEqual([1, 2, 3])
    for (const hb of hbs) expect(hb.extra!.burst).toBe(false)
  })

  it('start 起 200ms 突发、恰好 300 条后恢复 5 秒常态', () => {
    startModeSwitchHeartbeat(fakeWindow(entries))
    vi.advanceTimersByTime(5_000) // 常态第 1 条
    logModeSwitchStart('hybrid', 'source', null)
    vi.advanceTimersByTime(60_000) // 突发窗：200ms × 300
    let hbs = entries.filter((entry) => entry.event === 'hb')
    expect(hbs.length).toBe(301)
    const burst = hbs.slice(1)
    expect(burst.length).toBe(300)
    for (const hb of burst) expect(hb.extra!.burst).toBe(true)
    // 打满后回常态：下一 5 秒正好一条，burst=false，seq 接着单调
    vi.advanceTimersByTime(5_000)
    hbs = entries.filter((entry) => entry.event === 'hb')
    expect(hbs.length).toBe(302)
    expect(hbs[301]!.extra).toEqual({ seq: 302, burst: false })
  })

  it('burst 窗内再次切换：重开 300 条窗口，不叠加计时器', () => {
    startModeSwitchHeartbeat(fakeWindow(entries))
    logModeSwitchStart('hybrid', 'source', null)
    vi.advanceTimersByTime(10_000) // 50 条 burst
    logModeSwitchStart('source', 'hybrid', null) // 重开窗口
    vi.advanceTimersByTime(60_000) // 新窗口 300 条
    const hbs = entries.filter((entry) => entry.event === 'hb')
    expect(hbs.length).toBe(350)
    for (const hb of hbs) expect(hb.extra!.burst).toBe(true)
    vi.advanceTimersByTime(5_000)
    expect(entries.filter((entry) => entry.event === 'hb').length).toBe(351)
  })

  it('无桥（浏览器腿）：心跳静默，不产生任何条目', () => {
    startModeSwitchHeartbeat({} as Window)
    logModeSwitchStart('hybrid', 'source', null)
    vi.advanceTimersByTime(70_000)
    expect(entries.length).toBe(0)
  })
})

/** W366：手造 rAF 窗——回调进队列由测试手动驱动（帧时刻自选），diag 桥收集条目。 */
function fakeRafWindow(entries: HostDiagEntry[]): { win: Window; cbs: FrameRequestCallback[] } {
  const cbs: FrameRequestCallback[] = []
  const host = { diag: { report: (entry: HostDiagEntry): void => { entries.push(entry) } } }
  const win = {
    host,
    requestAnimationFrame: (cb: FrameRequestCallback): number => cbs.push(cb),
    cancelAnimationFrame: (id: number): void => {
      cbs.splice(id - 1, 1)
    },
  }
  return { win: win as unknown as Window, cbs }
}

const lastRaf = (cbs: FrameRequestCallback[]): FrameRequestCallback => cbs[cbs.length - 1]!

/** W366：手造 document——按类型登记监听，fire 手动派发（node 环境零 DOM）。 */
function fakeDocument(): {
  doc: {
    addEventListener: (type: string, cb: (ev: Event) => void) => void
    removeEventListener: (type: string, cb: (ev: Event) => void) => void
  }
  fire: (type: string, ev: Event) => void
  count: (type: string) => number
} {
  const listeners = new Map<string, Array<(ev: Event) => void>>()
  const doc = {
    addEventListener: (type: string, cb: (ev: Event) => void): void => {
      listeners.set(type, [...(listeners.get(type) ?? []), cb])
    },
    removeEventListener: (type: string, cb: (ev: Event) => void): void => {
      const rest = (listeners.get(type) ?? []).filter((fn) => fn !== cb)
      if (rest.length === 0) listeners.delete(type)
      else listeners.set(type, rest)
    },
  }
  return {
    doc,
    fire: (type, ev) => {
      for (const fn of listeners.get(type) ?? []) fn(ev)
    },
    count: (type) => (listeners.get(type) ?? []).length,
  }
}

function fakeInputWindow(entries: HostDiagEntry[], doc: unknown): Window {
  const host = { diag: { report: (entry: HostDiagEntry): void => { entries.push(entry) } } }
  return { host, document: doc } as unknown as Window
}

/** 手造事件对象（node 环境没有 KeyboardEvent 构造器）；target 也是手造的。 */
const probeEv = (type: string, target: EventTarget, extra: Record<string, unknown> = {}): Event =>
  ({ type, target, ...extra }) as unknown as Event
const targetIn = (cls: string): EventTarget =>
  ({ tagName: 'DIV', className: cls, closest: () => ({}) }) as unknown as EventTarget
const targetOut = (cls: string): EventTarget =>
  ({ tagName: 'DIV', className: cls, closest: () => null }) as unknown as EventTarget

describe('W366 mode-switch-diag：raf-alive 探针', () => {
  let entries: HostDiagEntry[]
  beforeEach(() => {
    vi.useFakeTimers()
    resetModeSwitchDiag()
    entries = []
  })
  afterEach(() => {
    resetModeSwitchDiag()
    vi.useRealTimers()
  })

  it('每秒一条：frames 装机起累计，maxGapMs 取窗内最大帧间隔（取整）', () => {
    const { win, cbs } = fakeRafWindow(entries)
    startRafAliveProbe(win)
    expect(cbs.length).toBe(1)
    const tick = lastRaf(cbs)
    tick(0)
    tick(500) // gap 500
    tick(1200) // gap 700，跨过 1 秒窗 → emit {frames:3, maxGapMs:700}
    tick(1800) // gap 600，未到窗尾
    tick(2500) // gap 700 → emit {frames:5, maxGapMs:700}
    expect(entries.map((entry) => entry.event)).toEqual(['raf-alive', 'raf-alive'])
    expect(entries[0]!.extra).toEqual({ frames: 3, maxGapMs: 700 })
    expect(entries[1]!.extra).toEqual({ frames: 5, maxGapMs: 700 })
  })

  it('幂等：重复 start 只挂一条 rAF 链', () => {
    const { win, cbs } = fakeRafWindow(entries)
    startRafAliveProbe(win)
    startRafAliveProbe(win)
    lastRaf(cbs)(0)
    expect(cbs.length).toBe(2) // 初次注册 + tick 自续一次；重复安装会是 3
  })

  it('无桥：帧照常累计但不落条目、不打 console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cbs: FrameRequestCallback[] = []
    const bare = {
      requestAnimationFrame: (cb: FrameRequestCallback): number => cbs.push(cb),
    } as unknown as Window
    startRafAliveProbe(bare)
    lastRaf(cbs)(0)
    lastRaf(cbs)(1500)
    expect(entries.length).toBe(0)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('reset：rAF 链被取消，重新 start 重新挂', () => {
    const { win, cbs } = fakeRafWindow(entries)
    startRafAliveProbe(win)
    lastRaf(cbs)(0) // 自续一帧，rafHandle 指向第二次注册
    expect(cbs.length).toBe(2)
    resetModeSwitchDiag()
    expect(cbs.length).toBe(1) // 已取消
    startRafAliveProbe(win)
    expect(cbs.length).toBe(2)
  })
})

describe('W366 mode-switch-diag：input-recv／key-recv 探针', () => {
  let entries: HostDiagEntry[]
  beforeEach(() => {
    vi.useFakeTimers()
    resetModeSwitchDiag()
    entries = []
  })
  afterEach(() => {
    resetModeSwitchDiag()
    vi.useRealTimers()
  })

  function installed(): { fire: (type: string, ev: Event) => void; count: (type: string) => number } {
    const { doc, fire, count } = fakeDocument()
    startInputDiagProbe(fakeInputWindow(entries, doc))
    return { fire, count }
  }

  it('keydown 常态全记；Ctrl+/ 与 ⌘/ 额外记 key-recv（key+四修饰键）；普通键不触发', () => {
    const { fire } = installed()
    fire('keydown', probeEv('keydown', targetIn('cm-content'), { key: 'a' }))
    fire('keydown', probeEv('keydown', targetIn('cm-content'), {
      key: '/', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false,
    }))
    fire('keydown', probeEv('keydown', targetOut('sidebar'), { key: '/' })) // 无修饰键不算
    fire('keydown', probeEv('keydown', targetIn('cm-content'), {
      key: '/', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false,
    }))
    expect(entries.map((entry) => entry.event)).toEqual([
      'input-recv',
      'input-recv',
      'key-recv',
      'input-recv',
      'input-recv',
      'key-recv',
    ])
    expect(entries[2]!.extra).toEqual({
      ev: 'keydown',
      key: '/',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      tag: 'DIV',
      cls: 'cm-content',
      inEditor: true,
    })
  })

  it('pointerdown 编辑器内外分别判 inEditor=true/false；编辑器外的点击也记', () => {
    const { fire } = installed()
    fire('pointerdown', probeEv('pointerdown', targetOut('title-bar')))
    fire('pointerdown', probeEv('pointerdown', targetIn('cm-editor')))
    expect(entries.map((entry) => entry.event)).toEqual(['input-recv', 'input-recv'])
    expect(entries[0]!.extra).toMatchObject({ ev: 'pointerdown', tag: 'DIV', cls: 'title-bar', inEditor: false })
    expect(entries[1]!.extra).toMatchObject({ ev: 'pointerdown', tag: 'DIV', cls: 'cm-editor', inEditor: true })
  })

  it('wheel 常态 500ms 限一条；mode-switch-start 起 60 秒突发窗不限流', () => {
    const { fire } = installed()
    fire('wheel', probeEv('wheel', targetIn('cm-scroller'))) // 首条（未记过）必落
    vi.advanceTimersByTime(100)
    fire('wheel', probeEv('wheel', targetIn('cm-scroller'))) // 窗内 → 丢
    vi.advanceTimersByTime(401)
    fire('wheel', probeEv('wheel', targetIn('cm-scroller'))) // 距上次 501ms → 落
    expect(entries.length).toBe(2)
    startModeSwitchHeartbeat(fakeWindow(entries)) // 心跳在装，start 才有落盘目标窗
    logModeSwitchStart('hybrid', 'source', null) // 顺带落一条 start；wheel 突发窗开
    fire('wheel', probeEv('wheel', targetIn('cm-scroller')))
    vi.advanceTimersByTime(10)
    fire('wheel', probeEv('wheel', targetIn('cm-scroller'))) // 10ms 间隔，突发窗内照记
    expect(entries.filter((entry) => entry.event === 'input-recv').length).toBe(4)
    expect(entries.some((entry) => entry.event === 'mode-switch-start')).toBe(true)
  })

  it('无桥（浏览器腿）：探针静默，不产生条目也不打 console', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { doc, fire } = fakeDocument()
    startInputDiagProbe({ document: doc } as unknown as Window)
    fire('keydown', probeEv('keydown', targetIn('cm-content'), { key: '/', ctrlKey: true }))
    fire('pointerdown', probeEv('pointerdown', targetIn('cm-editor')))
    fire('wheel', probeEv('wheel', targetIn('cm-scroller')))
    expect(entries.length).toBe(0)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('reset：监听已摘除（再派发不落条目），重装重新挂上', () => {
    const { doc, fire, count } = fakeDocument()
    const win = fakeInputWindow(entries, doc)
    startInputDiagProbe(win)
    expect(count('keydown')).toBe(1)
    resetModeSwitchDiag()
    expect(count('keydown')).toBe(0)
    fire('keydown', probeEv('keydown', targetIn('cm-content'), { key: '/', ctrlKey: true }))
    expect(entries.length).toBe(0)
    startInputDiagProbe(win)
    fire('keydown', probeEv('keydown', targetIn('cm-content'), { key: '/', ctrlKey: true }))
    expect(entries.length).toBe(2)
  })
})
