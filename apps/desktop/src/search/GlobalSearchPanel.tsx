import { useCallback, useEffect, useRef, useState } from 'react'
import type { SearchEvent, SearchMatch, SearchRunOptions, SearchSession } from '@md-studio/host'

/**
 * 全局搜索面板（M1-5，DOM 契约冻结见 docs/tickets/m1-5-global-search.md「冻结契约
 * 摘要」；e2e 真值 tests/e2e/global-search.spec.ts）：
 *
 * - 挂侧栏第三区块，关面板即移除 DOM（App 条件渲染，照 FindPanel 先例）。
 * - 发起面只有两条：输入框 Enter、M1-7 变更事件防抖重扫（重跑**上一轮**参数，
 *   不是输入框现文——输入框打字不发起，契约「Enter 发起」）。三个选项开关只改
 *   参数不自动发起，等下一次 Enter。
 * - 结果按文件分组：组序 = 批次到达序（不排序，QA 冻结），组内行升序由引擎保证。
 * - Esc 两段式：进行中先取消（已出批次留面板），再按关面板。焦点在面板内才接
 *   （React onKeyDown，照 FindPanel 先例；编辑器域的 Esc 不归本面板）。
 * - 状态机 idle|running|done|cancelled|invalid 挂 status 的 data-state；引擎是
 *   事件唯一真值源，面板不自己判断合法性（空查询/换行也交给引擎回 invalid-query）。
 */

/** 面板挂载期间 App 传进来的搜索会话工厂（services.search.run）。 */
export interface GlobalSearchPanelProps {
  readonly run: (options: SearchRunOptions) => SearchSession
  /** 当前工作区根；Electron 转发进 run，浏览器虚拟表忽略。null = 没有工作区。 */
  readonly root: string | null
  /** M1-7 变更事件计数（App 在监听回调里 +1）：变化即防抖重扫上一轮。 */
  readonly watchTick: number
  /** 点命中：App 负责开文件 + 滚动选中（跨 runtime 读文件差异都收在 App）。 */
  readonly onJump: (match: SearchMatch) => void
  readonly onClose: () => void
}

interface SearchGroup {
  readonly path: string
  readonly hits: readonly SearchMatch[]
}

type SearchState = 'idle' | 'running' | 'done' | 'cancelled' | 'invalid'

interface RunParams {
  readonly query: string
  readonly caseSensitive: boolean
  readonly word: boolean
  readonly regex: boolean
}

/** M1-7 事件重扫的防抖窗（本地 setTimeout：createEventDebouncer 在 host 的 node
 * 入口，渲染层 import 不到——见 services/index.ts 装配注释）。 */
const RESCAN_DEBOUNCE_MS = 300

export function GlobalSearchPanel(props: GlobalSearchPanelProps): React.JSX.Element {
  const { run, root, watchTick, onJump, onClose } = props
  const [query, setQuery] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [word, setWord] = useState(false)
  const [regex, setRegex] = useState(false)
  const [state, setState] = useState<SearchState>('idle')
  const [groups, setGroups] = useState<readonly SearchGroup[]>([])
  const [truncated, setTruncated] = useState(false)
  const [progress, setProgress] = useState<{ scanned: number; total: number } | null>(null)
  const [doneInfo, setDoneInfo] = useState<{ matchCount: number; fileCount: number } | null>(null)
  const [cancelledScanned, setCancelledScanned] = useState<number | null>(null)
  const [invalidReason, setInvalidReason] = useState<'empty' | 'newline' | null>(null)

  const inputRef = useRef<HTMLInputElement>(null)
  const sessionRef = useRef<SearchSession | null>(null)
  const offRef = useRef<(() => void) | null>(null)
  /** 上一轮参数：M1-7 重扫重跑它，不重跑输入框现文。 */
  const lastRunRef = useRef<RunParams | null>(null)
  /** 防抖回调里判断「是否在跑」用；state state 的镜像。 */
  const stateRef = useRef<SearchState>('idle')

  useEffect(() => {
    stateRef.current = state
  }, [state])

  // 开面板焦点落输入框（键盘第一落点，照 FindPanel 先例）
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // 卸载收尾：终态退订 + 取消在跑的一轮（侧栏折叠 / 关面板都不许留悬挂会话）
  useEffect(
    () => () => {
      offRef.current?.()
      offRef.current = null
      sessionRef.current?.cancel()
      sessionRef.current = null
    },
    [],
  )

  const teardownSession = useCallback((): void => {
    offRef.current?.()
    offRef.current = null
    sessionRef.current?.cancel()
    sessionRef.current = null
  }, [])

  /** 发起一轮：参数由调用方捕获（Enter 用现值，M1-7 重扫用上一轮参数）。 */
  const startRun = useCallback(
    (params: RunParams): void => {
      teardownSession()
      lastRunRef.current = params
      setGroups([])
      setTruncated(false)
      setProgress(null)
      setDoneInfo(null)
      setCancelledScanned(null)
      setInvalidReason(null)
      setState('running')
      const session = run({
        query: params.query,
        caseSensitive: params.caseSensitive,
        word: params.word,
        regex: params.regex,
        root,
      })
      sessionRef.current = session
      const finish = (): void => {
        // 终态退订：桥/引擎在终态后不再 emit，这里是防泄漏的结构保证
        offRef.current?.()
        offRef.current = null
        sessionRef.current = null
      }
      offRef.current = session.onEvent((event: SearchEvent) => {
        switch (event.type) {
          case 'batch': {
            // 组序 = 到达序；组内行升序由引擎按行扫描保证，这里只追加
            setGroups((previous) => {
              const next = previous.slice()
              const indexByPath = new Map(next.map((group, index) => [group.path, index]))
              for (const match of event.matches) {
                const index = indexByPath.get(match.path)
                if (index === undefined) {
                  indexByPath.set(match.path, next.length)
                  next.push({ path: match.path, hits: [match] })
                } else {
                  const group = next[index]!
                  next[index] = { path: group.path, hits: [...group.hits, match] }
                }
              }
              return next
            })
            return
          }
          case 'progress':
            setProgress({ scanned: event.scanned, total: event.total })
            return
          case 'invalid-query':
            setInvalidReason(event.reason)
            setState('invalid')
            finish()
            return
          case 'cancelled':
            setCancelledScanned(event.scanned)
            setState('cancelled')
            finish()
            return
          case 'done':
            setDoneInfo({ matchCount: event.matchCount, fileCount: event.fileCount })
            setTruncated(event.truncated)
            setState('done')
            finish()
            return
        }
      })
    },
    [run, root, teardownSession],
  )

  const runCurrent = useCallback((): void => {
    startRun({ query, caseSensitive, word, regex })
  }, [startRun, query, caseSensitive, word, regex])

  // M1-7 变更事件 → 防抖重扫上一轮；运行中不打断（本轮马上落定），idle 没有可重扫的
  useEffect(() => {
    if (watchTick === 0) return
    const timer = window.setTimeout(() => {
      const currentState = stateRef.current
      if (currentState === 'running' || currentState === 'idle') return
      const last = lastRunRef.current
      if (last) startRun(last)
    }, RESCAN_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [watchTick, startRun])

  const statusText = (): string => {
    switch (state) {
      case 'idle':
        return '输入关键词，按 Enter 搜索工作区'
      case 'running':
        return progress ? `搜索中… ${progress.scanned}/${progress.total}` : '搜索中…'
      case 'done':
        return doneInfo
          ? `${doneInfo.matchCount} 条命中 · ${doneInfo.fileCount} 个文件`
          : '搜索完成'
      case 'cancelled':
        return cancelledScanned === null ? '已取消' : `已取消（已扫 ${cancelledScanned} 个文件）`
      case 'invalid':
        return invalidReason === 'newline' ? '查询不能包含换行' : '先输入要搜的内容'
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key !== 'Escape') return
    event.preventDefault()
    // 两段式：进行中先取消留结果，再按才关面板
    if (state === 'running') {
      sessionRef.current?.cancel()
      return
    }
    onClose()
  }

  const renderPreview = (match: SearchMatch): React.JSX.Element => (
    <span className="gs-hit-preview">
      {match.preview.slice(0, match.previewFrom)}
      {/* 复用 base.css 的全局 mark 规则（--md-highlight-bg）：与编辑态命中同色，
          零新令牌（票面冻结）；类名只留给 QA 与未来的微调钩子。 */}
      <mark className="gs-mark">{match.preview.slice(match.previewFrom, match.previewTo)}</mark>
      {match.preview.slice(match.previewTo)}
    </span>
  )

  return (
    <section
      className="gs-panel"
      data-testid="global-search-panel"
      role="search"
      aria-label="搜索工作区"
      onKeyDown={onKeyDown}
    >
      <div className="gs-panel-head">
        <span className="gs-panel-title">搜索</span>
        <button type="button" className="gs-close" aria-label="关闭搜索" onClick={onClose}>
          ×
        </button>
      </div>
      <input
        ref={inputRef}
        className="gs-input"
        data-testid="global-search-input"
        type="text"
        aria-label="搜索工作区"
        placeholder="搜索工作区…"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          event.preventDefault()
          runCurrent()
        }}
      />
      <div className="gs-opts">
        <label className="gs-opt">
          <input
            type="checkbox"
            data-testid="global-search-case"
            checked={caseSensitive}
            onChange={(event) => setCaseSensitive(event.currentTarget.checked)}
          />
          区分大小写
        </label>
        <label className="gs-opt">
          <input
            type="checkbox"
            data-testid="global-search-word"
            checked={word}
            onChange={(event) => setWord(event.currentTarget.checked)}
          />
          全词
        </label>
        <label className="gs-opt">
          <input
            type="checkbox"
            data-testid="global-search-regex"
            checked={regex}
            onChange={(event) => setRegex(event.currentTarget.checked)}
          />
          正则
        </label>
      </div>
      <div className="gs-status-row">
        <span
          className="gs-status"
          data-testid="global-search-status"
          data-state={state}
          aria-live="polite"
        >
          {statusText()}
        </span>
        {/* 仅运行中渲染（契约）；取消保留已出批次（引擎契约：cancel 丢未 flush 缓冲） */}
        {state === 'running' ? (
          <button
            type="button"
            className="gs-cancel"
            data-testid="global-search-cancel"
            onClick={() => sessionRef.current?.cancel()}
          >
            取消
          </button>
        ) : null}
      </div>
      <div className="gs-results" data-testid="global-search-results">
        {groups.map((group) => (
          <div key={group.path} className="gs-group" data-path={group.path}>
            <div className="gs-group-path">
              {group.path}
              <span className="gs-group-count">{group.hits.length}</span>
            </div>
            {group.hits.map((match) => (
              <button
                type="button"
                key={`${match.line}:${match.from}`}
                className="gs-hit"
                data-testid="global-search-hit"
                data-path={group.path}
                data-line={match.line}
                onClick={() => onJump(match)}
              >
                <span className="gs-hit-line">{match.line}</span>
                {renderPreview(match)}
              </button>
            ))}
          </div>
        ))}
        {state !== 'running' && groups.length === 0 ? (
          <p className="gs-empty" data-testid="global-search-empty">
            {state === 'idle'
              ? '输入关键词，按 Enter 搜索当前工作区'
              : state === 'invalid'
                ? invalidReason === 'newline'
                  ? '查询里不能有换行'
                  : '先输入要搜的内容'
                : state === 'cancelled'
                  ? '已取消，没有结果'
                  : '没有匹配结果'}
          </p>
        ) : null}
        {state === 'done' && truncated ? (
          <p className="gs-truncated" data-testid="global-search-truncated">
            还有更多结果未显示
          </p>
        ) : null}
      </div>
    </section>
  )
}
