// node 环境：纯服务层装配，不碰 DOM / Electron。
import { describe, expect, it, vi } from 'vitest'
import type { SearchEvent, SearchSession } from '@md-studio/host'
import { createBrowserSearchService, createElectronSearchService } from './search-service'
import { createVirtualWorkspaceStore } from './virtual-workspace'

/**
 * 浏览器搜索服务（M1-5）：这里钉 QA 冻结的桥语义——「进行中改 setFiles/setDelay
 * 不影响本轮、下轮生效」的实现是 start 时刻快照（不是约定，是测试对象）；
 * cancel 靠 shouldContinue 在文件边界让引擎回 cancelled，已出批次不回收。
 */

/** 收集一轮会话的全部事件，终态 resolve。 */
function collect(session: SearchSession): { events: SearchEvent[]; done: Promise<void> } {
  const events: SearchEvent[] = []
  let resolve!: () => void
  const done = new Promise<void>((resolveDone) => {
    resolve = resolveDone
  })
  session.onEvent((event) => {
    events.push(event)
    if (event.type === 'done' || event.type === 'cancelled' || event.type === 'invalid-query') {
      resolve()
    }
  })
  return { events, done }
}

describe('浏览器搜索服务：start 时刻快照（QA 冻结桥语义）', () => {
  it('进行中改 setFiles 不影响本轮，下一轮用新表', async () => {
    const virtual = createVirtualWorkspaceStore()
    const service = createBrowserSearchService(virtual)
    virtual.setFiles([{ path: 'a.md', text: 'alpha alpha' }])
    virtual.setReadDelay(15)

    const first = collect(service.run({ query: 'alpha' }))
    // 本轮在跑时改表：本轮结果必须还是旧快照的
    virtual.setFiles([{ path: 'b.md', text: 'beta beta beta' }])
    await first.done
    const firstMatches = first.events.flatMap((event) =>
      event.type === 'batch' ? event.matches : [],
    )
    expect(firstMatches.map((match) => match.path)).toEqual(['a.md', 'a.md'])

    // 下轮：新表生效
    virtual.setReadDelay(0)
    const second = collect(service.run({ query: 'beta' }))
    await second.done
    const secondMatches = second.events.flatMap((event) =>
      event.type === 'batch' ? event.matches : [],
    )
    expect(secondMatches.map((match) => match.path)).toEqual(['b.md', 'b.md', 'b.md'])
  })

  it('取消：引擎回 cancelled，已出批次不回收', async () => {
    const virtual = createVirtualWorkspaceStore()
    const service = createBrowserSearchService(virtual)
    virtual.setFiles([
      { path: 'a.md', text: 'hit' },
      { path: 'b.md', text: 'hit hit' },
      { path: 'c.md', text: 'hit hit hit' },
    ])
    virtual.setReadDelay(15)

    // 第一批一到就在事件回调里同步取消：不走轮询，没有竞态
    const events: SearchEvent[] = []
    let resolveTerminal!: () => void
    const terminal = new Promise<void>((resolve) => {
      resolveTerminal = resolve
    })
    const session = service.run({ query: 'hit' })
    session.onEvent((event) => {
      events.push(event)
      if (event.type === 'batch') session.cancel()
      if (event.type === 'cancelled' || event.type === 'done') resolveTerminal()
    })
    await terminal
    expect(events.at(-1)?.type).toBe('cancelled')
    // 已出批次留在事件流里（引擎契约：cancel 丢未 flush 缓冲，不回收已出批次）
    expect(events.some((event) => event.type === 'batch')).toBe(true)
  })

  it('空表 run：done 0，不抛错', async () => {
    const virtual = createVirtualWorkspaceStore()
    const service = createBrowserSearchService(virtual)
    const { events, done } = collect(service.run({ query: 'anything' }))
    await done
    expect(events.at(-1)).toMatchObject({ type: 'done', matchCount: 0, fileCount: 0 })
  })
})

describe('Electron 搜索服务：空 root 本地终态', () => {
  it('root 为 null：直接 done 0，不打扰 main', async () => {
    const start = vi.fn(async () => undefined)
    const cancel = vi.fn()
    const service = createElectronSearchService({
      start,
      cancel,
      onEvent: () => () => {},
    })
    const { events, done } = collect(service.run({ query: 'q', root: null }))
    await done
    expect(events.at(-1)).toMatchObject({ type: 'done', matchCount: 0, fileCount: 0 })
    expect(start).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
  })
})
