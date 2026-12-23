// node 环境：Tauri 搜索服务全链路（真 Tauri 桥 + fake invoke/listen + host://search/batch 事件）。
import { describe, expect, it, vi } from 'vitest'
import type { SearchEvent, SearchSession } from '@md-studio/host'
import { createTauriSearchService } from './search-service'
import { createTauriHostBridge, type TauriHostBridgeDeps } from './tauri-host-bridge'

/**
 * R4-2b：`createTauriSearchService`（复用 `createElectronSearchService` 桥语义）——
 * 钉：start 平铺入参 → host_search_start；cancel → host_search_cancel { generation }；
 * onEvent 订阅 host://search/batch 且按 generation 过滤；终态后解绑；空 root 本地 done；
 * start 失败给终态不吊死。
 */

interface InvokeCall {
  readonly command: string
  readonly args: unknown
}

function harness(handler: (command: string, args?: unknown) => unknown = () => null): {
  service: ReturnType<typeof createTauriSearchService>
  calls: InvokeCall[]
  events: { event: string; handler: (payload: unknown) => void; active: boolean }[]
  emit: (payload: SearchEvent) => void
} {
  const calls: InvokeCall[] = []
  const events: { event: string; handler: (payload: unknown) => void; active: boolean }[] = []
  const invoke = (async (command: string, args?: unknown) => {
    calls.push({ command, args })
    return handler(command, args)
  }) as unknown as TauriHostBridgeDeps['invoke']
  const listen = (async (event: string, h: (payload: unknown) => void) => {
    const entry = { event, handler: h, active: true }
    events.push(entry)
    return vi.fn(() => {
      entry.active = false
    })
  }) as unknown as TauriHostBridgeDeps['listen']
  const bridge = createTauriHostBridge({ invoke, listen })
  const service = createTauriSearchService(bridge.search!)
  const emit = (payload: SearchEvent): void => {
    for (const entry of events.filter((e) => e.active && e.event === 'host://search/batch')) {
      entry.handler(payload)
    }
  }
  return { service, calls, events, emit }
}

function collect(session: SearchSession): { events: SearchEvent[]; done: Promise<void> } {
  const events: SearchEvent[] = []
  let resolve!: () => void
  const done = new Promise<void>((resolveDone) => {
    resolve = resolveDone
  })
  session.onEvent((event) => {
    events.push(event)
    if (event.type === 'done' || event.type === 'cancelled' || event.type === 'invalid-query') resolve()
  })
  return { events, done }
}

const MATCH = { path: 'a.md', line: 1, from: 0, to: 5, preview: 'alpha', previewFrom: 0, previewTo: 5 }

describe('R4-2b：createTauriSearchService（Tauri 桥 + host://search/batch）', () => {
  it('run：host_search_start 平铺 {generation,query,root}；batch/progress 事件原样回流；generation 过滤；done 终态后不再收', async () => {
    const { service, calls, events, emit } = harness()
    const { events: seen, done } = collect(service.run({ query: 'alpha', root: 'C:\\work' }))

    expect(calls).toEqual([
      { command: 'host_search_start', args: { generation: 1, query: 'alpha', root: 'C:\\work' } },
    ])
    expect(events.map((e) => e.event)).toContain('host://search/batch')
    // 让 listen() 的 Promise 落定（subscribeEvent 在 then 里拿到 unlisten，终态解绑才能生效）
    await Promise.resolve()
    await Promise.resolve()

    // 旧轮/别轮（generation 不符）丢弃
    emit({ type: 'batch', generation: 0, matches: [MATCH] })
    // 本轮：batch + progress 原样回流
    emit({ type: 'batch', generation: 1, matches: [MATCH] })
    emit({ type: 'progress', generation: 1, scanned: 10, total: 20 })
    // 终态
    emit({ type: 'done', generation: 1, matchCount: 1, fileCount: 1, truncated: false })
    // 终态之后（已解绑）：不再进监听者
    emit({ type: 'batch', generation: 1, matches: [MATCH] })
    await done

    expect(seen).toEqual([
      { type: 'batch', generation: 1, matches: [MATCH] },
      { type: 'progress', generation: 1, scanned: 10, total: 20 },
      { type: 'done', generation: 1, matchCount: 1, fileCount: 1, truncated: false },
    ])
  })

  it('cancel：host_search_cancel { generation }；新轮开始后旧轮迟到事件丢弃', async () => {
    const h = harness()
    // 第一轮 generation=1：不 await，模拟进行中
    const first = h.service.run({ query: 'a', root: 'C:\\w' })
    const firstEvents: SearchEvent[] = []
    first.onEvent((e) => firstEvents.push(e))
    // 第二轮 generation=2（新轮开始）：旧轮迟到事件丢弃
    const second = h.service.run({ query: 'b', root: 'C:\\w' })
    const secondEvents: SearchEvent[] = []
    second.onEvent((e) => secondEvents.push(e))
    expect(h.calls.filter((c) => c.command === 'host_search_start').map((c) => c.args)).toEqual([
      { generation: 1, query: 'a', root: 'C:\\w' },
      { generation: 2, query: 'b', root: 'C:\\w' },
    ])
    await Promise.resolve()
    await Promise.resolve()
    // 别轮（generation 0）两边都丢；generation 1 只进第一轮；generation 2 只进第二轮
    h.emit({ type: 'batch', generation: 0, matches: [MATCH] })
    h.emit({ type: 'batch', generation: 1, matches: [MATCH] })
    h.emit({ type: 'batch', generation: 2, matches: [MATCH] })
    expect(firstEvents).toEqual([{ type: 'batch', generation: 1, matches: [MATCH] }])
    expect(secondEvents).toEqual([{ type: 'batch', generation: 2, matches: [MATCH] }])

    // cancel 本轮：host_search_cancel { generation: 2 } 单向
    second.cancel()
    expect(h.calls.filter((c) => c.command === 'host_search_cancel')).toEqual([
      { command: 'host_search_cancel', args: { generation: 2 } },
    ])
  })

  it('空 root（无工作区）：不发 host_search_start，本地 done 0（generation 回显）；不发 cancel', async () => {
    const { service, calls } = harness()
    const { events, done } = collect(service.run({ query: 'q', root: null }))
    await done
    expect(events.at(-1)).toMatchObject({ type: 'done', matchCount: 0, fileCount: 0 })
    expect(calls).toEqual([])
  })

  it('start 失败：给 done 终态（不吊死）', async () => {
    const { service } = harness((command) => {
      if (command === 'host_search_start') throw new Error('未注册')
      return null
    })
    const { events, done } = collect(service.run({ query: 'q', root: 'C:\\w' }))
    await done
    expect(events.at(-1)).toMatchObject({ type: 'done', matchCount: 0, fileCount: 0, generation: 1 })
  })
})
