/**
 * 大纲异步调度器（M1-64）：把「整篇解析」从键入路径挪进 worker 腿的主管。
 *
 * 三条腿，按可用性择一（App 装配时注入，单测注入假件）：
 * 1. **IPC 腿**：preload 的 `host.outline`（Electron 产线 file:// 下渲染层 Web
 *    Worker 被 Chromium 拦，唯一可行腿）→ main 的 worker_threads；
 * 2. **浏览器腿**：Vite `?worker` 的渲染层 Web Worker（http 同源：e2e / 静态产物）；
 * 3. **同步兜底**：两腿都不可用（jsdom 单测 / worker 构造失败）或单条请求失败时
 *    落 `buildOutlineView`（正确性优先：宁可一次同步解析，不给错树）。
 *
 * 状态安全三守卫（防串标签、防旧文本盖新树）：
 * - 每个 `request` 领一个单调 seq；worker 回包按 seq 对账，`sent` 里没有就丢；
 * - `seq < appliedSeq` 丢（已被更新的结果或缓存命中盖过）；
 * - 回包 `tabId !== currentTabId` 丢（迟到结果不许写进别的标签的树）。
 *
 * 缓存：`tabId → { text, view }` 精确文本等值命中——切回未变的标签零解析即时切回；
 * 切到 cache miss 的标签先给 `loading` 空态（旧标签的树绝不为新标签所用，防树点击
 * 跳错），同标签键入期间保持旧树可见。
 */
import type { OutlineData } from '@md-studio/host'
import type { HostOutlineBridge, HostOutlineWorkerIn, HostOutlineWorkerOut } from '../shared/api'
import type { HostDiagEntry } from '../shared/diag'
import type { OutlineView } from './outline-model'

const CACHE_LIMIT = 12

/** 浏览器腿的最小接口（真件由 Vite `?worker` 构造器适配；单测注入假 worker）。 */
interface WorkerLeg {
  request(input: HostOutlineWorkerIn): void
  dispose(): void
}

export interface OutlineAsyncDeps {
  /** Electron 腿：preload 暴露的大纲桥；浏览器 runtime 为 null。 */
  readonly bridge: HostOutlineBridge | null
  /** 浏览器腿工厂：`?worker` 构造器；jsdom（无 Worker）传 null。 */
  readonly createWorker: (() => Worker) | null
  /** 同步兜底（`buildOutlineView`），也是失败请求的落点。 */
  readonly fallback: (tabId: string, text: string) => OutlineView
  /** 应用回调（App 的 setOutline）：只有调度器允许写大纲状态。 */
  readonly apply: (view: OutlineView) => void
  /**
   * 死亡留痕出口（M1-91 修法 2）：App 传 `reportRendererDiagnostic`（有桥落盘、
   * 无桥 console.warn）。不传时调度器自己退 console.warn——不许静默。
   */
  readonly report?: (entry: HostDiagEntry) => void
}

/** worker 腿健康读数（M1-91）：死亡次数与最近一次失败原因，单测/e2e 取证据用。 */
export interface OutlineSchedulerHealth {
  readonly workerDeaths: number
  readonly workerBroken: boolean
  readonly lastWorkerFailure: string | null
}

export interface OutlineScheduler {
  /** 请求（重）计算某标签的大纲。缓存命中同步回填，否则走腿。 */
  request(tabId: string, text: string): void
  /** 没有激活标签：清当前标签，在途回包全部作废。 */
  reset(): void
  /** 卸载：终止浏览器腿 worker。 */
  dispose(): void
  /** worker 腿健康读数（只读快照）：死亡次数据此可观测，不靠翻日志猜。 */
  health(): OutlineSchedulerHealth
}

interface SentEntry {
  readonly tabId: string
  readonly text: string
}

export function createOutlineScheduler(deps: OutlineAsyncDeps): OutlineScheduler {
  let seqCounter = 0
  let appliedSeq = 0
  let appliedTabId: string | null = null
  let currentTabId: string | null = null
  const sent = new Map<number, SentEntry>()
  const cache = new Map<string, { text: string; view: OutlineView }>()

  let workerLeg: WorkerLeg | null = null
  let workerBroken = false
  let workerDeaths = 0
  let lastWorkerFailure: string | null = null

  /**
   * worker 腿死亡留痕（M1-91）：warn 级 diag＋计数＋最近失败原因三件齐。
   * 降级本身保留（M1-64 的同步兜底不动）——留痕是为了下次别再藏一个版本。
   */
  function noteWorkerFailure(
    reason: 'error' | 'messageerror' | 'construct',
    detail: { message?: string; filename?: string; lineno?: number } = {},
  ): void {
    workerDeaths += 1
    lastWorkerFailure = detail.message ?? reason
    const entry: HostDiagEntry = {
      level: 'warn',
      event: 'outline-worker-death',
      message:
        `大纲 worker 腿死亡（${reason}）：本会话改走同步兜底` +
        (detail.message ? `；${detail.message}` : ''),
      extra: {
        reason,
        deaths: workerDeaths,
        filename: detail.filename ?? '',
        lineno: detail.lineno ?? 0,
      },
    }
    if (deps.report) deps.report(entry)
    else console.warn('[diag]', entry)
  }

  function remember(tabId: string, text: string, view: OutlineView): void {
    cache.delete(tabId)
    cache.set(tabId, { text, view })
    if (cache.size > CACHE_LIMIT) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
  }

  /** 回包/兜底落点：三守卫过闸后缓存并应用。result 为 null 时走同步兜底。 */
  function settle(seq: number, tabId: string, text: string, result: OutlineData | null): void {
    if (!sent.has(seq)) return
    sent.delete(seq)
    if (seq < appliedSeq) return
    if (tabId !== currentTabId) return
    const view = result ?? deps.fallback(tabId, text)
    remember(tabId, text, view)
    appliedSeq = seq
    appliedTabId = tabId
    deps.apply(view)
  }

  function onWorkerOut(message: HostOutlineWorkerOut): void {
    const entry = message ? sent.get(message.requestId) : undefined
    if (!entry) return
    if (message.kind === 'result') settle(message.requestId, entry.tabId, entry.text, message.data)
    else settle(message.requestId, entry.tabId, entry.text, null)
  }

  /** 浏览器腿死亡（error/messageerror）：留痕＋在途请求按兜底落，之后本会话改走同步腿。 */
  function onWorkerDeath(
    reason: 'error' | 'messageerror',
    detail: { message?: string; filename?: string; lineno?: number } = {},
  ): void {
    if (!workerLeg) return
    noteWorkerFailure(reason, detail)
    workerLeg.dispose()
    workerLeg = null
    workerBroken = true
    let latest: SentEntry | null = null
    let latestSeq = 0
    for (const [seq, entry] of sent) {
      if (entry.tabId === currentTabId && seq > latestSeq) {
        latest = entry
        latestSeq = seq
      }
    }
    sent.clear()
    if (latest && latestSeq >= appliedSeq) {
      const view = deps.fallback(latest.tabId, latest.text)
      remember(latest.tabId, latest.text, view)
      appliedSeq = latestSeq
      appliedTabId = latest.tabId
      deps.apply(view)
    }
  }

  function ensureWorkerLeg(): WorkerLeg | null {
    if (workerLeg || workerBroken || !deps.createWorker) return workerLeg
    try {
      const worker = deps.createWorker()
      worker.addEventListener('message', (event: MessageEvent<HostOutlineWorkerOut>) => {
        onWorkerOut(event.data)
      })
      worker.addEventListener('error', (event: ErrorEvent) => {
        onWorkerDeath('error', {
          message: event.message,
          filename: event.filename,
          lineno: event.lineno,
        })
      })
      worker.addEventListener('messageerror', () => {
        onWorkerDeath('messageerror')
      })
      workerLeg = {
        request: (input) => {
          worker.postMessage(input)
        },
        dispose: () => {
          void worker.terminate()
        },
      }
    } catch (error) {
      // 构造即抛（file:// 等）：本会话改走同步兜底，但必须留痕（M1-91）
      workerBroken = true
      workerLeg = null
      noteWorkerFailure('construct', {
        message: error instanceof Error ? error.message : String(error),
      })
    }
    return workerLeg
  }

  return {
    request(tabId, text) {
      currentTabId = tabId
      const seq = ++seqCounter
      const cached = cache.get(tabId)
      if (cached && cached.text === text) {
        if (seq >= appliedSeq) {
          appliedSeq = seq
          appliedTabId = tabId
          deps.apply(cached.view)
        }
        return
      }
      // 先定腿：同步兜底不闪 loading（结果本就同步，多一帧反而脏）；异步腿才给 loading。
      // IPC 腿与 worker 腿拆两个变量：'ipc' 字面量混进 WorkerLeg 联合会让下面的
      // request() 撞 TS2339（M1-64 实证），拆开零断言即窄化，loading 语义不变。
      const bridgeLeg = deps.bridge
      const workerLegRequest = bridgeLeg ? null : ensureWorkerLeg()
      const hasAsyncLeg = bridgeLeg !== null || workerLegRequest !== null
      if (appliedTabId !== tabId && hasAsyncLeg) {
        // 切到没有可用缓存的标签：旧标签的树绝不为新标签所用，先给诚实 loading
        appliedTabId = tabId
        appliedSeq = seq
        deps.apply({ tabId, roots: [], flat: [], empty: 'loading' })
      }
      sent.set(seq, { tabId, text })
      if (bridgeLeg) {
        bridgeLeg
          .build({ tabId, text })
          .then((data) => settle(seq, tabId, text, data))
          .catch(() => settle(seq, tabId, text, null))
        return
      }
      if (workerLegRequest) {
        workerLegRequest.request({ kind: 'build', requestId: seq, tabId, text })
        return
      }
      settle(seq, tabId, text, null) // 同步兜底：jsdom / 两腿全不可用
    },

    reset() {
      currentTabId = null
      appliedTabId = null
      sent.clear()
    },

    dispose() {
      sent.clear()
      workerLeg?.dispose()
      workerLeg = null
    },

    health() {
      return { workerDeaths, workerBroken, lastWorkerFailure }
    },
  }
}
