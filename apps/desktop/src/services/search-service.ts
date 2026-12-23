import { scanTexts } from '@md-studio/host'
import type {
  SearchEvent,
  SearchFileInput,
  SearchRunOptions,
  SearchSession,
} from '@md-studio/host'
import type { HostSearchBridge } from '../shared/api'
import type { VirtualWorkspaceStore } from './virtual-workspace'

/**
 * 全局搜索服务（M1-5）：FileService.search 组的两路实现，组合根把它挂到
 * `fileService.search` 上（契约里 `?` 可缺——其它运行时缺省即不支持）。
 *
 * - Electron：generation 递增 → main → worker 扫真盘；事件原样回流，会话按
 *   generation 自滤（新轮开始后旧轮迟到事件全部丢弃）。
 * - 浏览器：虚拟表快照喂同一个引擎（结构上「一套匹配逻辑」，见引擎头注）。
 *   「进行中改 setFiles/setDelay 不影响本轮、下轮生效」由 **start 时刻快照**
 *   实现——这是 QA 冻结的桥语义，不靠约定。
 */

export interface SearchService {
  /** FileService.search 的实现体。 */
  readonly run: (options: SearchRunOptions) => SearchSession
  /** 虚拟工作区表：只有浏览器 runtime 装配（Electron 有真盘，恒 null）。 */
  readonly virtual: VirtualWorkspaceStore | null
}

function runEngine(
  inputs: readonly SearchFileInput[],
  options: SearchRunOptions,
  generation: number,
  shouldContinue: () => boolean,
): Pick<SearchSession, 'onEvent'> {
  const listeners = new Set<(event: SearchEvent) => void>()
  const emit = (event: SearchEvent): void => {
    for (const listener of listeners) listener(event)
  }
  // 引擎启动推迟一个微任务：空表 / 非法查询时 scanTexts 在首个 await 前**同步**
  // emit 终态，run() 返回时调用方还没来得及 onEvent，终态会整个丢掉（面板永远
  // running）。推迟后调用方同步订阅必在首事件之前；start 前取消也安全
  // （shouldContinue 在首轮边界就为 false → cancelled）。
  queueMicrotask(() => {
    void scanTexts(inputs, options.query, {
      caseSensitive: options.caseSensitive,
      word: options.word,
      regex: options.regex,
      generation,
      shouldContinue,
    }, emit).catch((error: unknown) => {
      // 引擎是纯函数不该抛；万一抛了也要给终态，面板不能永远挂在 running
      console.error('[search] 引擎异常', error)
      emit({ type: 'done', matchCount: 0, fileCount: 0, truncated: false, generation })
    })
  })
  // 无 cancel：取消语义在调用方（浏览器包装层持有 cancelled 状态、Electron 包装层
  // bridge.cancel）——这里再放一个空壳只会让人误以为有第二条取消路径。
  return {
    onEvent(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** 浏览器实现：虚拟表快照 → 引擎。 */
export function createBrowserSearchService(virtual: VirtualWorkspaceStore): SearchService {
  let generation = 0
  return {
    virtual,
    run(options) {
      const current = ++generation
      // start 时刻快照：之后 setFiles/setDelay 改的是下一轮（QA 冻结桥语义）
      const files = virtual.getFiles() ?? []
      const delay = virtual.getReadDelay()
      const inputs: SearchFileInput[] = files.map((file) => ({
        path: file.path,
        read: async () => {
          if (delay > 0) await sleep(delay)
          return file.text
        },
      }))
      let cancelled = false
      const session = runEngine(inputs, options, current, () => !cancelled)
      return {
        onEvent: session.onEvent,
        cancel() {
          // shouldContinue 在下个文件/行边界变 false → 引擎回 cancelled{scanned}；
          // 已出批次留面板（引擎契约：cancel 丢未 flush 缓冲）。终态后引擎不再
          // emit，再 cancel 是 no-op。
          cancelled = true
        },
      }
    },
  }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

/** Electron 实现：main → worker 通道，generation 回显过滤。 */
export function createElectronSearchService(bridge: HostSearchBridge): SearchService {
  let generation = 0
  return {
    virtual: null,
    run(options) {
      const current = ++generation
      const listeners = new Set<(event: SearchEvent) => void>()
      let offEvent: (() => void) | null = bridge.onEvent((event) => {
        if (event.generation !== current) return // 别的轮次的迟到事件
        for (const listener of listeners) listener(event)
        if (isTerminal(event)) {
          // 一轮会话的桥订阅只活到终态（防泄漏）
          offEvent?.()
          offEvent = null
        }
      })
      const emit = (event: SearchEvent): void => {
        for (const listener of listeners) listener(event)
      }

      if (!options.root) {
        // 没有工作区：本地终态不打扰 main（parseSearchStart 也不收空 root）
        queueMicrotask(() => {
          emit({ type: 'done', matchCount: 0, fileCount: 0, truncated: false, generation: current })
          offEvent?.()
          offEvent = null
        })
        return {
          onEvent(listener) {
            listeners.add(listener)
            return () => {
              listeners.delete(listener)
            }
          },
          cancel() {
            /* 本地终态已在路上 */
          },
        }
      }

      void bridge
        .start({
          generation: current,
          query: options.query,
          ...(options.caseSensitive === undefined ? {} : { caseSensitive: options.caseSensitive }),
          ...(options.word === undefined ? {} : { word: options.word }),
          ...(options.regex === undefined ? {} : { regex: options.regex }),
          root: options.root,
        })
        .catch((error: unknown) => {
          // start 失败（装配缺失等）：给终态，面板不能永远 running；留日志取证
          console.error('[search] start 失败', error)
          emit({ type: 'done', matchCount: 0, fileCount: 0, truncated: false, generation: current })
          offEvent?.()
          offEvent = null
        })

      return {
        onEvent(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        cancel() {
          bridge.cancel(current) // 幂等：终态后 worker 侧是 no-op
        },
      }
    },
  }
}

/**
 * Tauri 实现（R4-2b）：与 Electron 共用同一套桥语义（`HostSearchBridge`：start/cancel/onEvent）——
 * generation 回显过滤、终态（done/cancelled/invalid-query）后解绑、空 root 本地 done 不打扰宿主、
 * start 失败给终态不吊死。差异只在 Tauri 桥：`start` 平铺 `{generation, query, caseSensitive?,
 * word?, regex?, root}` → `host_search_start`；`cancel(generation)` → `host_search_cancel { generation }`；
 * `onEvent` 订阅 `host://search/batch`（payload `SearchEvent`，含 generation）。
 * 注意：Rust regex 与 JS RegExp 的已知差异（lookaround/反向引用等）已登记，不在 TS 侧修。
 */
export function createTauriSearchService(bridge: HostSearchBridge): SearchService {
  return createElectronSearchService(bridge)
}

function isTerminal(event: SearchEvent): boolean {
  return event.type === 'done' || event.type === 'cancelled' || event.type === 'invalid-query'
}
