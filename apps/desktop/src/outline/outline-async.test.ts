import { describe, expect, it, vi } from 'vitest'
import type { OutlineData } from '@md-studio/host'
import type { HostOutlineBridge, HostOutlineWorkerOut } from '../shared/api'
import type { HostDiagEntry } from '../shared/diag'
import { buildOutlineView, type OutlineView } from './outline-model'
import { createOutlineScheduler } from './outline-async'

/**
 * 调度器三分腿与守卫面（M1-64）。M1-5 教训：装配层必须有针对性单测，双轴按「腿」核——
 * 这里每条腿、每个守卫都指到自己的用例。
 */

function makeBridgeHarness() {
  const calls: { input: { tabId: string; text: string }; resolve: (d: OutlineData) => void; reject: (e: Error) => void }[] = []
  const bridge: HostOutlineBridge = {
    build: (input) =>
      new Promise<OutlineData>((resolve, reject) => {
        calls.push({ input, resolve, reject })
      }),
  }
  return { bridge, calls }
}

class FakeWorker {
  private readonly listeners = new Map<string, ((event: { data?: unknown }) => void)[]>()
  readonly posted: unknown[] = []
  terminated = false
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }
  postMessage(message: unknown): void {
    this.posted.push(message)
  }
  terminate(): Promise<unknown> {
    this.terminated = true
    return Promise.resolve()
  }
  emit(message: HostOutlineWorkerOut): void {
    for (const listener of this.listeners.get('message') ?? []) listener({ data: message })
  }
  die(): void {
    for (const listener of this.listeners.get('error') ?? []) listener({})
  }
}

function makeWorkerHarness() {
  const workers: FakeWorker[] = []
  return {
    workers,
    createWorker: () => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker as unknown as Worker
    },
  }
}

function makeHarness(overrides?: {
  bridge?: HostOutlineBridge | null
  createWorker?: (() => Worker) | null
  report?: (entry: HostDiagEntry) => void
}) {
  const applied: OutlineView[] = []
  const apply = vi.fn((view: OutlineView) => applied.push(view))
  const scheduler = createOutlineScheduler({
    bridge: null,
    createWorker: null,
    fallback: buildOutlineView,
    apply,
    ...overrides,
  })
  return { scheduler, applied, apply }
}

const DOC_A = '# 甲\n\n正文\n'
const VIEW_A = (tabId: string): OutlineData => buildOutlineView(tabId, DOC_A)

describe('outline-async 三分腿', () => {
  it('IPC 腿：request → bridge.build，回包应用；同文本二刷走缓存零解析', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler, applied, apply } = makeHarness({ bridge })
    scheduler.request('t1', DOC_A)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.input).toEqual({ tabId: 't1', text: DOC_A })
    expect(applied).toEqual([{ tabId: 't1', roots: [], flat: [], empty: 'loading' }])
    calls[0]!.resolve(VIEW_A('t1'))
    await Promise.resolve() // bridge 是 Promise：让 .then(settle) 微任务落地
    expect(applied[1]).toEqual(VIEW_A('t1'))
    scheduler.request('t1', DOC_A)
    expect(calls).toHaveLength(1) // 缓存命中：不再发请求
    expect(applied[2]).toEqual(VIEW_A('t1'))
    expect(apply).toHaveBeenCalledTimes(3)
  })

  it('浏览器腿：无 bridge 时走 ?worker，postMessage 形状同协议，回包应用', () => {
    const { createWorker, workers } = makeWorkerHarness()
    const { scheduler, applied } = makeHarness({ createWorker })
    scheduler.request('t1', DOC_A)
    expect(workers).toHaveLength(1)
    expect(workers[0]!.posted).toEqual([{ kind: 'build', requestId: 1, tabId: 't1', text: DOC_A }])
    workers[0]!.emit({ kind: 'result', requestId: 1, data: VIEW_A('t1') })
    expect(applied[0]).toEqual({ tabId: 't1', roots: [], flat: [], empty: 'loading' })
    expect(applied[1]).toEqual(VIEW_A('t1'))
  })

  it('同步兜底：两腿全不可用（jsdom）时立即应用 fallback 视图', () => {
    const { scheduler, applied } = makeHarness({ bridge: null, createWorker: null })
    scheduler.request('t1', DOC_A)
    expect(applied).toEqual([VIEW_A('t1')])
  })

  it('worker 构造即抛（file://）：本会话改走同步兜底', () => {
    const { scheduler, applied } = makeHarness({ createWorker: () => { throw new Error('no worker') } })
    scheduler.request('t1', DOC_A)
    expect(applied).toEqual([VIEW_A('t1')])
  })
})

describe('outline-async 守卫面', () => {
  it('串标签丢弃：切标签后旧标签迟到回包不写入', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler, applied } = makeHarness({ bridge })
    scheduler.request('t1', DOC_A)
    scheduler.request('t2', '# 乙\n')
    calls[1]!.resolve(buildOutlineView('t2', '# 乙\n')) // t2 先落定
    calls[0]!.resolve(VIEW_A('t1')) // t1 迟到：currentTabId 已是 t2
    await Promise.resolve()
    await Promise.resolve()
    expect(applied.map((view) => view.tabId)).toEqual(['t1', 't2', 't2'])
    expect(applied[2]).toEqual(buildOutlineView('t2', '# 乙\n'))
  })

  it('同标签旧 seq 不盖新：seq2 先回后，seq1 的迟到回包被丢', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler, applied, apply } = makeHarness({ bridge })
    scheduler.request('t1', DOC_A) // seq1
    scheduler.request('t1', '# 甲\n\n正文二\n') // seq2（cache miss，同标签无 loading）
    calls[1]!.resolve(buildOutlineView('t1', '# 甲\n\n正文二\n'))
    calls[0]!.resolve(VIEW_A('t1')) // 旧文本迟到
    await Promise.resolve()
    await Promise.resolve()
    // 期望写错订正（原 1 次，非实现让步）：seq1 是 t1 的首个请求，切到无缓存标签先给
    // 诚实 loading（与「串标签丢弃」绿用例同口径），原断言漏计了它。两份 doc 只差正文、
    // 大纲同形，守卫的判别证据就是次数本身：守卫失效会多出第 3 次（旧树回写）。
    expect(apply).toHaveBeenCalledTimes(2) // loading(t1) → seq2 新树
    expect(apply.mock.calls.map((call) => call[0].tabId)).toEqual(['t1', 't1'])
    expect(applied[1]).toEqual(buildOutlineView('t1', '# 甲\n\n正文二\n'))
  })

  it('缓存命中后旧在途回包不盖缓存视图', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler, applied, apply } = makeHarness({ bridge })
    scheduler.request('t1', DOC_A) // seq1 发出
    scheduler.request('t2', '# 乙\n') // seq2 发出并切走
    calls[1]!.resolve(buildOutlineView('t2', '# 乙\n')) // t2 落定
    await Promise.resolve()
    scheduler.request('t1', DOC_A) // seq3：t1 cache miss（seq1 结果从未落定）
    calls[2]!.resolve(VIEW_A('t1')) // seq3 落定 → 缓存
    calls[0]!.resolve(VIEW_A('t1')) // seq1 迟到：appliedSeq 已是 3
    await Promise.resolve()
    await Promise.resolve()
    // 期望写错订正（原 4 次，非实现让步）：seq3 切回 t1 时 t1 cache miss（seq1 结果
    // 从未落定），必先给诚实 loading 再落树——原断言漏计了这次 loading(t1)。
    // 守卫的判别证据同样是次数：seq1 迟到若没被丢会多出第 6 次。
    expect(apply).toHaveBeenCalledTimes(5) // loading(t1) → loading(t2) → t2 树 → loading(t1) → t1 树
    expect(apply.mock.calls.map((call) => call[0].tabId)).toEqual(['t1', 't2', 't2', 't1', 't1'])
    expect(applied[4]).toEqual(VIEW_A('t1'))
  })

  it('reset 后在途回包全部作废', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler, apply } = makeHarness({ bridge })
    scheduler.request('t1', DOC_A)
    scheduler.reset()
    calls[0]!.resolve(VIEW_A('t1'))
    await Promise.resolve()
    expect(apply).toHaveBeenCalledTimes(1) // 只有 loading
  })

  it('worker 死亡：在途按兜底落，之后改走同步腿不再 fork', () => {
    const { createWorker, workers } = makeWorkerHarness()
    const { scheduler, applied } = makeHarness({ createWorker })
    scheduler.request('t1', DOC_A)
    workers[0]!.die()
    expect(applied[1]).toEqual(VIEW_A('t1')) // 兜底补上
    scheduler.request('t1', DOC_A)
    expect(workers).toHaveLength(1) // 不再 fork
    scheduler.dispose()
    expect(workers[0]!.terminated).toBe(true)
  })

  it('worker 死亡留痕：warn 一次＋计数＋diag，降级保留（M1-91 修法 2）', () => {
    const { createWorker, workers } = makeWorkerHarness()
    const report = vi.fn()
    const { scheduler, applied } = makeHarness({ createWorker, report })
    scheduler.request('t1', DOC_A)
    workers[0]!.die()
    // 留痕三件：warn 级 diag 条目、计数可读、降级照旧（大纲不丢）
    expect(report).toHaveBeenCalledTimes(1)
    const entry = report.mock.calls[0]![0]
    expect(entry.level).toBe('warn')
    expect(entry.event).toBe('outline-worker-death')
    expect(entry.message).toContain('同步兜底')
    expect(entry.extra).toMatchObject({ reason: 'error', deaths: 1 })
    expect(scheduler.health()).toMatchObject({ workerDeaths: 1, workerBroken: true })
    expect(applied[1]).toEqual(VIEW_A('t1'))
    // 死亡只发生一次：后续请求走同步腿，不再重复上报（不刷屏）
    scheduler.request('t1', DOC_A)
    expect(report).toHaveBeenCalledTimes(1)
    expect(scheduler.health().workerDeaths).toBe(1)
  })

  it('worker 构造即抛同样留痕：reason=construct，计数 1，同步兜底可用', () => {
    const report = vi.fn()
    const { scheduler, applied } = makeHarness({
      createWorker: () => {
        throw new Error('no worker')
      },
      report,
    })
    scheduler.request('t1', DOC_A)
    expect(report).toHaveBeenCalledTimes(1)
    expect(report.mock.calls[0]![0]).toMatchObject({
      level: 'warn',
      event: 'outline-worker-death',
      extra: { reason: 'construct', deaths: 1 },
    })
    expect(report.mock.calls[0]![0].message).toContain('no worker')
    expect(scheduler.health()).toMatchObject({ workerDeaths: 1, workerBroken: true })
    expect(applied).toEqual([VIEW_A('t1')])
  })

  it('未注入 report 时退 console.warn（[diag] 口径），不静默', () => {
    const { createWorker, workers } = makeWorkerHarness()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const { scheduler } = makeHarness({ createWorker })
      scheduler.request('t1', DOC_A)
      workers[0]!.die()
      expect(warn).toHaveBeenCalledWith(
        '[diag]',
        expect.objectContaining({ level: 'warn', event: 'outline-worker-death' }),
      )
      expect(scheduler.health().workerDeaths).toBe(1)
    } finally {
      warn.mockRestore()
    }
  })

  it('缓存逐出：超上限后最早标签的缓存失效（重新发请求）', async () => {
    const { bridge, calls } = makeBridgeHarness()
    const { scheduler } = makeHarness({ bridge })
    for (let i = 0; i < 13; i++) {
      scheduler.request(`t${i}`, DOC_A)
      calls[calls.length - 1]!.resolve(buildOutlineView(`t${i}`, DOC_A))
      await Promise.resolve()
    }
    scheduler.request('t0', DOC_A)
    expect(calls).toHaveLength(14) // t0 已被逐出，重发
  })
})
