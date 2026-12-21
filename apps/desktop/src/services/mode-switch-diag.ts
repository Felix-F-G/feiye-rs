/**
 * W346 诊断构建：模式切换（Ctrl+/）全链路打点 + 心跳（Chief #W363）。
 *
 * 纪律：只加日志，不改任何行为逻辑；本模块所有出口都吞异常——打点绝不影响应用。
 * 落盘沿用现有 renderer.log JSONL 通道（services/diagnostics 的 `host.diag.report`
 * → main `host:diag:report` → diag-log 追加），不另造写入器。字段面只记布尔与
 * 长度，**不记文档内容**（shared/diag.ts 红线）。
 *
 * 事件清单（全部进 renderer.log，ts 由 diag-log 写入时统一加）：
 * - `mode-switch-start`：切换处理第一行（App toggleSourceMode）。extra：
 *   from/to（切换前后模式）、docLen、hasTable（文档里有没有 kind==='table' 的块）、
 *   cellEdit（格内编辑会话是否活着）、selInTable（主光标是否在表格块内）、
 *   msCollect（收集这组字段的耗时——大文档全量扫描的成本自己报出来）。
 * - `mode-reconfigure-begin` / `mode-reconfigure-end`：compartment 重配前后
 *   （MarkdownEditor 的预览选项 effect——实际结构是重配不是拆建，阶段名照实取）。
 *   extra：mode、docLen；end 另带 ms（重配耗时）与 teardown-refocus／teardown-remat 两计数现值（调用方 spread，#W384）。
 * - `mode-switch-done`：重配 dispatch 后的下一个 measure 周期（新视图可交互）。
 *   extra：mode、docLen、totalMs（距 start）、teardown-refocus／teardown-remat（#W384 拆卸链计数现值）。
 * - `mode-switch-error`：任一环节 catch 到就记，level=error，带 stage 与全量 stack。
 * - `hb`：心跳。常态 5 秒一条；mode-switch-start 起 200ms 一条，最多 300 条
 *   （约 60 秒）后恢复常态。extra：seq（全程单调递增）、burst（是否处于突发窗）。
 *   浏览器腿（无桥，无 JSONL 落盘面）心跳静默，不打 console 噪音；阶段行照走
 *   reportRendererDiagnostic 保可见。
 * - `raf-alive`（W366）：rAF 自循环每秒一条。extra：frames（装机起累计帧数，两行
 *   相减即这段画了几帧）、maxGapMs（上一秒窗内最大帧间隔，取整——主线程卡多久它
 *   就报多大）。只在有桥时落（无桥不打 console 噪音，与 hb 同款）；循环内零分配，
 *   对象只在每秒那条 emit 上构造一次。
 * - `input-recv`（W366）：document 捕获阶段（capture+passive，绝不 preventDefault、
 *   不改任何行为）记 pointerdown/keydown/wheel。pointerdown/keydown 常态全记；
 *   wheel 常态 500ms 限一条，mode-switch-start 起 60 秒突发窗内不限流。extra：
 *   ev、tag（target.tagName）、cls（className 前 80 字）、inEditor
 *   （target.closest('.cm-editor') 有无——编辑器外的点击也记，分「没进页面」与
 *   「进了页面没落到正文」）。无桥静默（与 hb 同款）。
 * - `key-recv`（W366）：keydown 且 key==='/' 且 (ctrlKey||metaKey) 时另记一条，
 *   同 input-recv 字段外加 key 与 ctrlKey/metaKey/altKey/shiftKey。
 */
import type { EditorView } from '@codemirror/view'
import { isCellEditActive, parseMarkdownTree, scanBlocks, tableEditDiagCounters } from '@md-studio/editor-core'
import type { HostApi } from '../shared/api'
import { reportRendererDiagnostic } from './diagnostics'

type WindowWithHost = Window & { readonly host?: HostApi }
type EditorModeName = 'hybrid' | 'source'

const HB_NORMAL_MS = 5_000
const HB_BURST_MS = 200
const HB_BURST_MAX = 300
const RAF_ALIVE_EMIT_MS = 1_000
const INPUT_WHEEL_THROTTLE_MS = 500
const INPUT_BURST_MS = 60_000

let hbTimer: ReturnType<typeof setInterval> | null = null
let hbWindow: Window | undefined
let hbSeq = 0
let hbBurstLeft = 0
let hbInstalled = false
let switchStartedAt: number | null = null

// -- W366 探针态：raf-alive 与 input-recv/key-recv（常态即活，不等突发窗） --
let rafInstalled = false
let rafWin: Window | undefined
let rafHandle = 0
let rafFrames = 0
let rafMaxGapMs = 0
let rafLastAt = 0
let rafEmitAt = -1 // -1 = 首帧未锚定（now=0 时 0 哨兵会歧义）

let inputInstalled = false
let inputWin: Window | undefined
let inputDetach: (() => void) | null = null
let wheelLastAt = -1 // -1 = 尚未记过（首条不受限流；时钟起点无关）
let wheelBurstUntil = 0

function bridgeOf(win: Window | undefined): boolean {
  const target = (win ?? window) as WindowWithHost
  return Boolean(target.host?.diag)
}

/** 打点唯一出口：构造条目 + 吞异常（diag-log 同款「写失败绝不影响应用」）。
 *  win 未传走 hbWindow（心跳装配窗），再退全局 window——raf/输入探针传自己的窗。 */
function emitOn(
  win: Window | undefined,
  event: string,
  extra?: Record<string, string | number | boolean | null>,
  level: 'info' | 'warn' | 'error' = 'info',
  message?: string,
  stack?: string,
): void {
  try {
    reportRendererDiagnostic(
      {
        level,
        event,
        ...(message === undefined ? {} : { message }),
        ...(stack === undefined ? {} : { stack }),
        ...(extra === undefined ? {} : { extra }),
      },
      win ?? hbWindow ?? window,
    )
  } catch {
    // 打点绝不影响应用
  }
}

function emit(
  event: string,
  extra?: Record<string, string | number | boolean | null>,
  level: 'info' | 'warn' | 'error' = 'info',
  message?: string,
  stack?: string,
): void {
  emitOn(undefined, event, extra, level, message, stack)
}

/**
 * 模式切换时点上的文档事实（纯函数，单测直接吃）：hasTable 用 scanBlocks 的
 * kind==='table'（与预览同一解析源），selInTable 按主光标落在哪个块区间判定。
 */
export interface ModeSwitchDocFacts {
  readonly docLen: number
  readonly hasTable: boolean
  readonly selInTable: boolean
}

export function collectDocFacts(doc: string, head: number | null): ModeSwitchDocFacts {
  const blocks = scanBlocks(parseMarkdownTree(doc), doc)
  return {
    docLen: doc.length,
    hasTable: blocks.some((block) => block.kind === 'table'),
    selInTable:
      head !== null && blocks.some((block) => block.kind === 'table' && head >= block.from && head <= block.to),
  }
}

function schedule(period: number): void {
  if (hbTimer !== null) clearInterval(hbTimer)
  hbTimer = setInterval(tick, period)
}

function tick(): void {
  const burst = hbBurstLeft > 0
  if (burst) hbBurstLeft -= 1
  if (bridgeOf(hbWindow)) emit('hb', { seq: (hbSeq += 1), burst })
  // 突发窗打满（本轮把最后一个 burst 名额用掉）就回常态节奏。
  if (burst && hbBurstLeft === 0) schedule(HB_NORMAL_MS)
}

/** 常态心跳装配（main.tsx 模块顶，与 installRendererDiagnostics 同区）。幂等。 */
export function startModeSwitchHeartbeat(win: Window = window): void {
  if (hbInstalled) return
  hbInstalled = true
  hbWindow = win
  schedule(HB_NORMAL_MS)
}

function rafTick(now: number): void {
  try {
    // 循环内零分配：只累加数字；对象只在每秒那条 emit 上构造一次。
    if (rafLastAt > 0) {
      const gap = now - rafLastAt
      if (gap > rafMaxGapMs) rafMaxGapMs = gap
    }
    rafLastAt = now
    rafFrames += 1
    if (rafEmitAt < 0) rafEmitAt = now
    if (now - rafEmitAt >= RAF_ALIVE_EMIT_MS) {
      rafEmitAt = now
      const frames = rafFrames
      const maxGapMs = Math.round(rafMaxGapMs)
      rafMaxGapMs = 0
      if (bridgeOf(rafWin)) emitOn(rafWin, 'raf-alive', { frames, maxGapMs })
    }
  } catch {
    // 打点绝不影响应用
  }
  rafHandle = (rafWin ?? window).requestAnimationFrame(rafTick)
}

/** raf-alive 探针（main.tsx 装配区，幂等）：rAF 自循环每秒一条，画面还在不在画。 */
export function startRafAliveProbe(win: Window = window): void {
  if (rafInstalled) return
  rafInstalled = true
  rafWin = win
  rafHandle = win.requestAnimationFrame(rafTick)
}

/** input 探针的目标面：tag / cls（前 80 字）/ inEditor（closest('.cm-editor')）。 */
function inputProbeInfo(target: EventTarget | null): {
  tag: string | null
  cls: string | null
  inEditor: boolean
} {
  try {
    const el = target as Element | null
    if (!el || typeof el.closest !== 'function') return { tag: null, cls: null, inEditor: false }
    const className = (el as { className?: unknown }).className
    return {
      tag: el.tagName,
      cls: typeof className === 'string' ? className.slice(0, 80) : null,
      inEditor: el.closest('.cm-editor') !== null,
    }
  } catch {
    return { tag: null, cls: null, inEditor: false }
  }
}

function onPointerDown(ev: Event): void {
  try {
    if (!bridgeOf(inputWin)) return
    emitOn(inputWin, 'input-recv', { ev: ev.type, ...inputProbeInfo(ev.target) })
  } catch {
    // 打点绝不影响应用
  }
}

function onKeyDown(ev: Event): void {
  try {
    if (!bridgeOf(inputWin)) return
    emitOn(inputWin, 'input-recv', { ev: ev.type, ...inputProbeInfo(ev.target) })
    const kev = ev as KeyboardEvent
    if (kev.key === '/' && (kev.ctrlKey || kev.metaKey)) {
      emitOn(inputWin, 'key-recv', {
        ev: ev.type,
        key: kev.key,
        ctrlKey: kev.ctrlKey,
        metaKey: kev.metaKey,
        altKey: kev.altKey,
        shiftKey: kev.shiftKey,
        ...inputProbeInfo(ev.target),
      })
    }
  } catch {
    // 打点绝不影响应用
  }
}

function onWheel(ev: Event): void {
  try {
    const now = Date.now()
    if (now < wheelBurstUntil) {
      // start 起 60 秒突发窗：不限流。
    } else if (wheelLastAt >= 0 && now - wheelLastAt < INPUT_WHEEL_THROTTLE_MS) {
      return
    } else {
      wheelLastAt = now
    }
    if (!bridgeOf(inputWin)) return
    emitOn(inputWin, 'input-recv', { ev: ev.type, ...inputProbeInfo(ev.target) })
  } catch {
    // 打点绝不影响应用
  }
}

/** input-recv/key-recv 探针（main.tsx 装配区，幂等）：document 捕获阶段 true+passive，
 *  绝不 preventDefault、不改任何行为——只看输入进没进页面。 */
export function startInputDiagProbe(win: Window = window): void {
  if (inputInstalled) return
  inputInstalled = true
  inputWin = win
  const doc = win.document
  const opts: AddEventListenerOptions = { capture: true, passive: true }
  doc.addEventListener('pointerdown', onPointerDown, opts)
  doc.addEventListener('keydown', onKeyDown, opts)
  doc.addEventListener('wheel', onWheel, opts)
  inputDetach = () => {
    doc.removeEventListener('pointerdown', onPointerDown, opts)
    doc.removeEventListener('keydown', onKeyDown, opts)
    doc.removeEventListener('wheel', onWheel, opts)
  }
}

/**
 * 切换处理第一行（App toggleSourceMode 调）。view 为 null（无激活标签）时文档面
 * 字段落 null——字段缺位本身就是信息。内部全吞异常，绝不影响切换本身。
 */
export function logModeSwitchStart(from: EditorModeName, to: EditorModeName, view: EditorView | null): void {
  switchStartedAt = performance.now()
  // W366：input 探针的 wheel 突发窗从 start 起开 60 秒（没装探针也只是没人读，无害）。
  wheelBurstUntil = Date.now() + INPUT_BURST_MS
  // 突发心跳只对装了心跳的进程生效（main.tsx 装配）；单测等未装配路径零计时器。
  if (hbInstalled) {
    hbBurstLeft = HB_BURST_MAX
    schedule(HB_BURST_MS)
  }
  try {
    let docLen: number | null = null
    let hasTable: boolean | null = null
    let selInTable: boolean | null = null
    let cellEdit: boolean | null = null
    let msCollect: number | null = null
    if (view !== null) {
      const t0 = performance.now()
      const facts = collectDocFacts(view.state.doc.toString(), view.state.selection.main.head)
      docLen = facts.docLen
      hasTable = facts.hasTable
      selInTable = facts.selInTable
      cellEdit = isCellEditActive(view.state)
      msCollect = Math.round(performance.now() - t0)
    }
    emit('mode-switch-start', { from, to, docLen, hasTable, cellEdit, selInTable, msCollect })
  } catch (error) {
    logModeSwitchError('collect-start', error)
  }
}

/** 重配阶段行（MarkdownEditor 预览选项 effect 调）。 */
export function logModeSwitchStage(
  event: 'mode-reconfigure-begin' | 'mode-reconfigure-end',
  extra: Record<string, string | number | boolean | null>,
): void {
  emit(event, extra)
}

/** done：重配 dispatch 后的下一个 measure 周期（新视图可交互）由 MarkdownEditor 调。 */
export function logModeSwitchDone(mode: EditorModeName, view: EditorView | null): void {
  const totalMs = switchStartedAt === null ? null : Math.round(performance.now() - switchStartedAt)
  emit('mode-switch-done', { mode, docLen: view?.state.doc.length ?? null, totalMs, ...tableEditDiagCounters })
}

/** 任一环节 catch 到就记：stage 标明环节，message + 全量 stack。 */
export function logModeSwitchError(stage: string, error: unknown): void {
  emit(
    'mode-switch-error',
    { stage },
    'error',
    error instanceof Error ? error.message : String(error),
    error instanceof Error ? (error.stack ?? undefined) : undefined,
  )
}

/** 测试复位：清计时器与全部模块态（生产零调用；decoration-build-stats 的 reset 同款先例）。 */
export function resetModeSwitchDiag(): void {
  if (hbTimer !== null) clearInterval(hbTimer)
  hbTimer = null
  hbWindow = undefined
  hbSeq = 0
  hbBurstLeft = 0
  hbInstalled = false
  switchStartedAt = null
  if (rafHandle !== 0) {
    try {
      ;(rafWin ?? window).cancelAnimationFrame(rafHandle)
    } catch {
      // 忽略：测试复位不外抛
    }
  }
  rafHandle = 0
  rafInstalled = false
  rafWin = undefined
  rafFrames = 0
  rafMaxGapMs = 0
  rafLastAt = 0
  rafEmitAt = -1
  if (inputDetach !== null) {
    try {
      inputDetach()
    } catch {
      // 忽略：测试复位不外抛
    }
  }
  inputDetach = null
  inputInstalled = false
  inputWin = undefined
  wheelLastAt = -1
  wheelBurstUntil = 0
}
