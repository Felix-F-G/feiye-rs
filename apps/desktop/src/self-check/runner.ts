/**
 * M1-270 自检运行器：hb → raf → recv 依序跑，任一项判红不中断后续项（真机要一次
 * 拿到全部读数）。三项的阈值与文案全部取自 `format.ts`（判据单源），这里只负责取样。
 *
 * 三条硬约束（spec §0／§5）：
 * ① 不写文档——运行器不持有 view、不派发事务，观测腿只由宿主挂（`SelfCheckTarget`）；
 * ② 不注入按键——raf 腿的模式往返走 `App` 既有的 `toggleSourceMode`（与 Ctrl+/ 同一
 *    处理器），不做任何键盘事件合成；
 * ③ 按需运行——不跑时本模块零注册：rAF 循环、监听器、`updateListener` 只在
 *    `runSelfCheck` 内部存活，返回前全部注销。
 */
import {
  formatSelfCheckLine,
  hbFreezeFailure,
  HB_FREEZE_MS,
  HB_LONG_FRAME_MS,
  HB_LONG_FRAME_RED_COUNT,
  HB_WINDOW_MS,
  hbLongFrameFailure,
  hbReading,
  RAF_HANG_MS,
  RAF_HANG_RED_COUNT,
  RAF_HOLD_SOURCE_MS,
  RAF_IDLE_MS,
  RAF_SINGLE_FRAME_MS,
  RAF_SLACK_ALLOWED,
  RAF_SLACK_MS,
  RAF_TAIL_MS,
  rafHangFailure,
  rafIdleFailure,
  rafNotRestoredFailure,
  rafReading,
  rafSlackFailure,
  RECV_MIN_EVENTS,
  RECV_POLL_MS,
  RECV_WINDOW_MS,
  recvLegAFailure,
  recvLegBFailure,
  recvReading,
  type HbResult,
  type RafResult,
  type RecvResult,
} from './format'
import type {
  EditorSelfCheckProbe,
  SelfCheckItem,
  SelfCheckReport,
  SelfCheckRuntime,
  SelfCheckTarget,
} from './types'

/** 浏览器全局的那份运行时（产品路径用；单测整份替身）。 */
export const browserRuntime: SelfCheckRuntime = {
  now: () => performance.now(),
  raf: (callback) => requestAnimationFrame(callback),
  cancelRaf: (id) => cancelAnimationFrame(id),
  setTimeout: (callback, ms) => setTimeout(callback, ms) as unknown as number,
  clearTimeout: (id) => clearTimeout(id),
  isVisible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
}

/** 过程态回调：每项开始/结束时推一次全量三项（面板据此画三行）。 */
export type SelfCheckProgress = (items: readonly SelfCheckItem[]) => void

export interface RunSelfCheckOptions {
  readonly runtime?: SelfCheckRuntime
  readonly version: string
  readonly onProgress?: SelfCheckProgress
  /** 中止探针（面板关掉时用）：为真就停在当前项，返回已得的读数，不留监听。 */
  readonly isAborted?: () => boolean
}

function sleep(runtime: SelfCheckRuntime, ms: number): Promise<void> {
  return new Promise((resolve) => {
    runtime.setTimeout(() => resolve(), ms)
  })
}

/** 逐帧收集到 `windowMs` 为止的相邻帧间隔（首帧间隔从窗口起点算）。 */
function collectGaps(
  runtime: SelfCheckRuntime,
  start: number,
  windowMs: number,
  isAborted?: () => boolean,
): Promise<number[]> {
  return new Promise((resolve) => {
    const gaps: number[] = []
    let previous = start
    let pending = 0
    const finish = (): void => {
      // 收窗时把还挂着的那一帧撤掉：跑完不留一次性回调查询（§5.2 零残留）。
      runtime.cancelRaf(pending)
      resolve(gaps)
    }
    const tick = (time: number): void => {
      if (isAborted?.() === true) {
        finish()
        return
      }
      const gap = time - previous
      if (gap >= 0) gaps.push(gap)
      previous = time
      if (time - start >= windowMs) {
        finish()
        return
      }
      pending = runtime.raf(tick)
    }
    pending = runtime.raf(tick)
  })
}

/** 判据汇总：hb。 */
function judgeHeartbeat(gaps: readonly number[]): HbResult {
  const frames = gaps.length
  const maxGapMs = frames === 0 ? 0 : Math.max(...gaps)
  const longFrames = gaps.filter((gap) => gap > HB_LONG_FRAME_MS).length
  const red = longFrames >= HB_LONG_FRAME_RED_COUNT || maxGapMs >= HB_FREEZE_MS
  return { status: red ? 'red' : 'green', frames, maxGapMs, longFrames }
}

/** 判据汇总：raf。 */
function judgeRoundTrip(
  gaps: readonly number[],
  roundTripMs: number,
  restored: boolean,
): RafResult {
  const frames = gaps.length
  const maxGapMs = frames === 0 ? roundTripMs : Math.max(...gaps)
  const slackFrames = gaps.filter((gap) => gap > RAF_SLACK_MS && gap <= RAF_HANG_MS).length
  const hangFrames = gaps.filter((gap) => gap > RAF_HANG_MS).length
  const idle = frames === 0 && roundTripMs > RAF_IDLE_MS
  const red =
    idle ||
    hangFrames >= RAF_HANG_RED_COUNT ||
    maxGapMs > RAF_SINGLE_FRAME_MS ||
    slackFrames > RAF_SLACK_ALLOWED ||
    !restored
  return {
    status: red ? 'red' : 'green',
    roundTripMs,
    frames,
    maxGapMs,
    slackFrames,
    hangFrames,
    restored,
  }
}

function hbFailureOf(result: HbResult): string | null {
  if (result.status !== 'red') return null
  if (result.maxGapMs >= HB_FREEZE_MS) return hbFreezeFailure(result.maxGapMs)
  return hbLongFrameFailure(result.longFrames, result.maxGapMs)
}

function rafFailureOf(result: RafResult): string | null {
  if (result.status !== 'red') return null
  if (!result.restored) return rafNotRestoredFailure()
  if (result.frames === 0) return rafIdleFailure(result.roundTripMs)
  if (result.hangFrames === 0 && result.slackFrames > RAF_SLACK_ALLOWED) {
    return rafSlackFailure(result.slackFrames, result.maxGapMs)
  }
  if (result.hangFrames >= RAF_HANG_RED_COUNT || result.maxGapMs > RAF_SINGLE_FRAME_MS) {
    return rafHangFailure(result.hangFrames, result.maxGapMs)
  }
  return rafIdleFailure(result.roundTripMs)
}

function recvLegAFailureOf(result: RecvResult): string | null {
  if (result.status !== 'red') return null
  const diff = Math.abs(result.inputEvents - result.transactions)
  if (diff > 0) return recvLegAFailure(result.inputEvents, result.transactions, diff)
  return null
}

function recvLegBFailureOf(result: RecvResult): string | null {
  if (result.status !== 'red' || result.skippedNetChars) return null
  if (result.netChars === result.legBExpected) return null
  return recvLegBFailure(result.netChars, result.legBExpected)
}

function makeItem(
  name: SelfCheckItem['name'],
  status: SelfCheckItem['status'],
  reading: string,
  failure: string | null = null,
): SelfCheckItem {
  return { name, status, reading, failure }
}

/**
 * 跑一次完整自检。返回时三项监听、rAF 循环、`updateListener` 全部已注销；
 * 判红不抛异常（读数本身就是产物）。
 */
export async function runSelfCheck(
  target: SelfCheckTarget,
  options: RunSelfCheckOptions,
): Promise<SelfCheckReport> {
  const runtime = options.runtime ?? browserRuntime
  const items: SelfCheckItem[] = [
    makeItem('hb', 'waiting', ''),
    makeItem('raf', 'waiting', ''),
    makeItem('recv', 'waiting', ''),
  ]
  const emit = (): void => options.onProgress?.(items.slice())
  const set = (index: number, item: SelfCheckItem): void => {
    items[index] = item
    emit()
  }
  emit()

  // ① hb：主线程心跳。窗内不足 2000ms 的取样作废重取一次（理论不发生）。
  set(0, makeItem('hb', 'running', ''))
  const heartbeat = await measureHeartbeat(runtime, options.isAborted)
  set(
    0,
    heartbeat
      ? makeItem('hb', heartbeat.status, hbReading(heartbeat), hbFailureOf(heartbeat))
      : makeItem('hb', 'grey', hbReading({ status: 'grey', frames: 0, maxGapMs: 0, longFrames: 0 })),
  )

  // ② raf：Ctrl+/ 往返帧连续（程序驱动同一处理器，不合成键盘事件）。
  set(1, makeItem('raf', 'running', ''))
  const roundTrip = await measureRoundTrip(runtime, target)
  set(1, makeItem('raf', roundTrip.status, rafReading(roundTrip), rafFailureOf(roundTrip)))

  // ③ recv：输入接收对账（被动观察，不自写不注入）。
  set(2, makeItem('recv', 'running', ''))
  const recv = await measureInputRecv(runtime, target, options.isAborted)
  set(
    2,
    makeItem('recv', recv.status, recvReading(recv), recvLegAFailureOf(recv) ?? recvLegBFailureOf(recv)),
  )

  return { items: items.slice(), line: formatSelfCheckLine(options.version, items) }
}

/** hb：2000ms 整窗的 rAF 帧间隔。不可见时记灰（后台节流是环境假红）。 */
async function measureHeartbeat(
  runtime: SelfCheckRuntime,
  isAborted?: () => boolean,
): Promise<HbResult | null> {
  if (!runtime.isVisible()) return null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const start = runtime.now()
    const gaps = await collectGaps(runtime, start, HB_WINDOW_MS, isAborted)
    if (gaps.length > 0) return judgeHeartbeat(gaps)
  }
  return null
}

/** raf：切 source → 停 300ms → 切回 hybrid → 尾窗 500ms，全程逐帧记 gap。 */
async function measureRoundTrip(
  runtime: SelfCheckRuntime,
  target: SelfCheckTarget,
): Promise<RafResult> {
  const start = runtime.now()
  const gaps: number[] = []
  let previous = start
  let active = true
  // 帧句柄放对象里而不是裸变量：它由回调内自增、由窗外读取消，闭包读在 lint 的
  // 变量流分析里看不到，会误报 `no-useless-assignment`。
  const frame = { pending: 0 }
  const tick = (time: number): void => {
    const gap = time - previous
    if (gap >= 0) gaps.push(gap)
    previous = time
    if (active) frame.pending = runtime.raf(tick)
  }
  frame.pending = runtime.raf(tick)

  target.toggleMode()
  await sleep(runtime, RAF_HOLD_SOURCE_MS)
  target.toggleMode()
  await sleep(runtime, RAF_TAIL_MS)
  active = false
  runtime.cancelRaf(frame.pending)

  const roundTripMs = runtime.now() - start
  let restored = true
  if (!target.isHybrid()) {
    // 净零保证：往返结束没回混合模式，先自恢复再判红（不留副作用给用户）。
    target.toggleMode()
    restored = false
  }
  return judgeRoundTrip(gaps, roundTripMs, restored)
}

/** recv：窗 10s 或收满 5 个输入事件（先到先收），0 个事件记灰。 */
async function measureInputRecv(
  runtime: SelfCheckRuntime,
  target: SelfCheckTarget,
  isAborted?: () => boolean,
): Promise<RecvResult> {
  const grey: RecvResult = {
    status: 'grey',
    inputEvents: 0,
    transactions: 0,
    netChars: 0,
    skippedNetChars: false,
    legBExpected: 0,
  }
  const probe = target.beginProbe()
  if (!probe) return grey

  const startLength = probe.docLength()
  const start = runtime.now()
  try {
    while (
      probe.inputEvents() < RECV_MIN_EVENTS &&
      runtime.now() - start < RECV_WINDOW_MS &&
      isAborted?.() !== true
    ) {
      await sleep(runtime, RECV_POLL_MS)
    }
  } finally {
    probe.stop()
  }

  const endLength = probe.docLength()
  const netChars = endLength - startLength
  const inputEvents = probe.inputEvents()
  const transactions = probe.transactions()
  const skippedNetChars = probe.sawDeletion()
  const legBExpected = probe.insertedChars()
  if (inputEvents === 0) return grey

  const legAOk = inputEvents === transactions
  const legBOk = skippedNetChars || netChars === legBExpected
  return {
    status: legAOk && legBOk ? 'green' : 'red',
    inputEvents,
    transactions,
    netChars,
    skippedNetChars,
    legBExpected,
  }
}

/** 供面板复用的空读数占位（未跑时的空态行）。 */
export function emptyReport(version: string): SelfCheckReport {
  const items: SelfCheckItem[] = [
    makeItem('hb', 'waiting', ''),
    makeItem('raf', 'waiting', ''),
    makeItem('recv', 'waiting', ''),
  ]
  return { items, line: formatSelfCheckLine(version, items) }
}

export type { EditorSelfCheckProbe }
