/**
 * 退出路径 flush 接线（M1-20）。
 *
 * 病根（盘点表见票尾）：journal 投影落盘靠渲染层 1s 防抖尾巴（App.tsx journal
 * effect），「保存成功后 1s 内退出」时尾巴没跑，journal 留旧脏条 → 下次启动假恢复。
 * 接线 = pagehide（窗口真正关闭前，main 还活着）把「当前投影 + 设置原文」同步
 * send 给 main 落盘。写入的就是防抖尾巴同一份投影，时机提前，语义零变更。
 *
 * 红线（M1-25 语义不许破）：丢弃授权（close-discarded）后**不许** flush journal——
 * flush 等于把用户选择丢弃的内容记回 journal。设置与丢弃无关，照常 flush。
 *
 * 事件与窗口用假窗捕获（close-guard.test.ts 同款隔离手法），node 环境够用：
 * pagehide 只需普通 Event，不依赖 jsdom。
 */
import { describe, expect, it } from 'vitest'
import type { JournalEntry } from '@md-studio/host'
import { installExitFlush } from './exit-flush'

type Handler = (event: Event) => void

interface FakeWindow {
  handlers: Map<string, Set<Handler>>
  addEventListener(type: string, handler: Handler): void
  removeEventListener(type: string, handler: Handler): void
}

function fakeWindow(): FakeWindow {
  const handlers = new Map<string, Set<Handler>>()
  return {
    handlers,
    addEventListener(type, handler) {
      const set = handlers.get(type) ?? new Set<Handler>()
      set.add(handler)
      handlers.set(type, set)
    },
    removeEventListener(type, handler) {
      handlers.get(type)?.delete(handler)
    },
  }
}

function firePageHide(win: FakeWindow): void {
  for (const handler of win.handlers.get('pagehide') ?? []) handler(new Event('pagehide'))
}

function listenerCount(win: FakeWindow, type: string): number {
  return win.handlers.get(type)?.size ?? 0
}

function entry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return { id: 't1', name: '未命名', text: '草稿', savedText: '', updatedAt: 1, ...overrides }
}

function journalSpy() {
  const calls: JournalEntry[][] = []
  return {
    calls,
    flush: (entries: readonly JournalEntry[]): void => {
      calls.push([...entries])
    },
  }
}

function settingsSpy() {
  const calls: string[] = []
  return {
    calls,
    flush: (raw: string): void => {
      calls.push(raw)
    },
  }
}

describe('M1-20 退出路径 flush 接线', () => {
  it('pagehide 时 flush journal 投影与设置原文（两条通道都发）', () => {
    const win = fakeWindow()
    const journal = journalSpy()
    const settings = settingsSpy()
    const entries = [entry(), entry({ id: 't2', text: '第二篇' })]
    installExitFlush(win as unknown as Window, { journal, settings }, {
      discardAuthorized: () => false,
      journalProjection: () => entries,
      settingsRaw: () => '{"version":2}',
    })
    firePageHide(win)
    expect(journal.calls).toEqual([entries])
    expect(settings.calls).toEqual(['{"version":2}'])
  })

  it('丢弃授权后跳过 journal flush——不许把丢弃内容记回；设置照常', () => {
    const win = fakeWindow()
    const journal = journalSpy()
    const settings = settingsSpy()
    installExitFlush(win as unknown as Window, { journal, settings }, {
      discardAuthorized: () => true,
      journalProjection: () => [entry({ text: '将被丢弃的内容' })],
      settingsRaw: () => '{"version":2}',
    })
    firePageHide(win)
    expect(journal.calls).toEqual([])
    expect(settings.calls).toEqual(['{"version":2}'])
  })

  it('journal 投影为 null：不发 journal flush，设置不受影响', () => {
    const win = fakeWindow()
    const journal = journalSpy()
    const settings = settingsSpy()
    installExitFlush(win as unknown as Window, { journal, settings }, {
      discardAuthorized: () => false,
      journalProjection: () => null,
      settingsRaw: () => '{"version":2}',
    })
    firePageHide(win)
    expect(journal.calls).toEqual([])
    expect(settings.calls).toEqual(['{"version":2}'])
  })

  it('settingsRaw 为 null：不发 settings flush，journal 照常', () => {
    const win = fakeWindow()
    const journal = journalSpy()
    const settings = settingsSpy()
    installExitFlush(win as unknown as Window, { journal, settings }, {
      discardAuthorized: () => false,
      journalProjection: () => [entry()],
      settingsRaw: () => null,
    })
    firePageHide(win)
    expect(journal.calls.length).toBe(1)
    expect(settings.calls).toEqual([])
  })

  it('浏览器腿（无桥）：不注册 pagehide，返回的 no-op 清理可调', () => {
    const win = fakeWindow()
    const off = installExitFlush(win as unknown as Window, {}, {
      discardAuthorized: () => false,
      journalProjection: () => [entry()],
      settingsRaw: () => '{"version":2}',
    })
    expect(listenerCount(win, 'pagehide')).toBe(0)
    expect(() => off()).not.toThrow()
  })

  it('只有 journal 桥：只发 journal；只有 settings 桥：只发 settings', () => {
    const journalWin = fakeWindow()
    const journal = journalSpy()
    installExitFlush(journalWin as unknown as Window, { journal }, {
      discardAuthorized: () => false,
      journalProjection: () => [entry()],
      settingsRaw: () => '{"version":2}',
    })
    firePageHide(journalWin)
    expect(journal.calls.length).toBe(1)

    const settingsWin = fakeWindow()
    const settings = settingsSpy()
    installExitFlush(settingsWin as unknown as Window, { settings }, {
      discardAuthorized: () => false,
      journalProjection: () => [entry()],
      settingsRaw: () => '{"version":2}',
    })
    firePageHide(settingsWin)
    expect(settings.calls.length).toBe(1)
  })

  it('cleanup 后 pagehide 不再 flush（挂/卸配对，不累积）', () => {
    const win = fakeWindow()
    const journal = journalSpy()
    const settings = settingsSpy()
    const off = installExitFlush(win as unknown as Window, { journal, settings }, {
      discardAuthorized: () => false,
      journalProjection: () => [entry()],
      settingsRaw: () => '{"version":2}',
    })
    off()
    expect(listenerCount(win, 'pagehide')).toBe(0)
    firePageHide(win)
    expect(journal.calls).toEqual([])
    expect(settings.calls).toEqual([])
  })
})
