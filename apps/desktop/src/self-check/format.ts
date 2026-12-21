/**
 * M1-270 自检判据的单源：阈值、读数段、输出行、失败描述模板（spec §2–§4）。
 *
 * 数值与字面全部钉在这里，运行器与面板都从这里取——两处各写一遍必然漂移，而这份
 * 读数是要贴回真机验收记录的，漂一位就废一条证据。
 */
import { PRODUCT_DISPLAY_NAME } from '../shared/product'
import type { SelfCheckItem, SelfCheckItemName } from './types'

/* ── §2.1 hb（主线程心跳）────────────────────────────────────────────── */
/** 取样窗口整窗 2000ms。 */
export const HB_WINDOW_MS = 2000
/** 长帧阈值 250ms（15 倍 60Hz 帧预算）。 */
export const HB_LONG_FRAME_MS = 250
/** 单帧可感知卡死线 1000ms。 */
export const HB_FREEZE_MS = 1000
/** 判红的长帧次数下限（2 次吸收偶发 GC）。 */
export const HB_LONG_FRAME_RED_COUNT = 2

/* ── §2.2 raf-alive（Ctrl+/ 往返帧连续）──────────────────────────────── */
/** 松弛帧上界 33ms（2 帧预算 @60Hz）。 */
export const RAF_SLACK_MS = 33
/** 顿挫帧下界 100ms。 */
export const RAF_HANG_MS = 100
/** 判红的顿挫帧次数下限。 */
export const RAF_HANG_RED_COUNT = 3
/** 单帧可感知卡死线 250ms（与 hb 的长帧阈值同值、语义不同：这里是「切换中静止」）。 */
export const RAF_SINGLE_FRAME_MS = 250
/** 停留源码模式的时长。 */
export const RAF_HOLD_SOURCE_MS = 300
/** 切回 hybrid 后继续观测的尾窗。 */
export const RAF_TAIL_MS = 500
/** 窗内完全无帧的判定线：窗长超过它仍一帧未到＝静止。 */
export const RAF_IDLE_MS = 250
/** 允许的松弛帧个数。 */
export const RAF_SLACK_ALLOWED = 2

/* ── §2.3 input-recv（输入接收对账）──────────────────────────────────── */
/** 观测窗上限 10s（或收满 5 个输入事件，二者取先）。 */
export const RECV_WINDOW_MS = 10_000
/** 收满多少个输入事件即提前收窗。 */
export const RECV_MIN_EVENTS = 5
/** 收窗轮询步长。 */
export const RECV_POLL_MS = 50

export interface HbResult {
  readonly status: 'green' | 'red' | 'grey'
  readonly frames: number
  readonly maxGapMs: number
  readonly longFrames: number
}

export interface RafResult {
  readonly status: 'green' | 'red'
  readonly roundTripMs: number
  /** 窗内收到的帧数（0＝静止）。 */
  readonly frames: number
  readonly maxGapMs: number
  readonly slackFrames: number
  readonly hangFrames: number
  /** 往返结束后是否回到混合模式（false 时已自恢复）。 */
  readonly restored: boolean
}

export interface RecvResult {
  readonly status: 'green' | 'red' | 'grey'
  readonly inputEvents: number
  readonly transactions: number
  readonly netChars: number
  /** 腿 B 是否因出现删除操作而跳过。 */
  readonly skippedNetChars: boolean
  readonly legBExpected: number
}

/** 净字读数：正数带 `+`，零写 `±0`（spec §2.3/§3 的样例写法）。 */
export function signedNetChars(value: number): string {
  if (value === 0) return '±0'
  return value > 0 ? `+${value}` : String(value)
}

export function hbReading(result: HbResult): string {
  return `帧${result.frames}/最长${Math.round(result.maxGapMs)}ms/长帧${result.longFrames}`
}

export function rafReading(result: RafResult): string {
  return `往返${Math.round(result.roundTripMs)}ms/最长${Math.round(result.maxGapMs)}ms/松弛${result.slackFrames}`
}

export function recvReading(result: RecvResult): string {
  return `输入事件${result.inputEvents}/事务${result.transactions}/净字${signedNetChars(result.netChars)}`
}

/* ── §4 失败描述模板（每项最多一句）──────────────────────────────────── */
export function hbLongFrameFailure(longFrames: number, maxGapMs: number): string {
  return `hb:观测窗2秒内出现${longFrames}次超过250ms的长帧（最长${Math.round(maxGapMs)}ms），主线程疑似被阻塞`
}

export function hbFreezeFailure(maxGapMs: number): string {
  return `hb:观测窗内单帧达到${Math.round(maxGapMs)}ms，主线程疑似被阻塞`
}

export function rafHangFailure(hangFrames: number, maxGapMs: number): string {
  return `raf:切换往返中帧流出现${hangFrames}个超过100ms的间隙（最长${Math.round(maxGapMs)}ms），切换疑似卡顿`
}

export function rafIdleFailure(idleMs: number): string {
  return `raf:切换往返中帧流完全中断（静止${Math.round(idleMs)}ms），切换疑似卡死`
}

/**
 * §2.2 判绿要求「全帧 ≤33ms，允许 ≤2 个 33–100ms 松弛帧」，但 §4 的红模板只覆盖
 * 「>100ms ≥3 个／任一 >250ms／无帧」——「松弛帧超过 2 个、却没有一帧超过 100ms」落在
 * 规格缝隙里（既不合判绿、也不合三条红档）。按判绿口径的反面判红，并给出对得上的读数
 * 描述，不把这种情况当绿放过去。
 */
export function rafSlackFailure(slackFrames: number, maxGapMs: number): string {
  return `raf:切换往返中帧流出现${slackFrames}个超过33ms的间隙（最长${Math.round(maxGapMs)}ms），切换疑似卡顿`
}

export function rafNotRestoredFailure(): string {
  return 'raf:切换往返结束后未回到混合模式，已自动恢复并判红'
}

export function recvLegAFailure(inputEvents: number, transactions: number, diff: number): string {
  return `recv:输入事件${inputEvents}个、文档事务${transactions}个，差${diff}个——按键疑似只落中间层未进文档`
}

export function recvLegBFailure(netChars: number, expected: number): string {
  return `recv:无删除操作下净字数${netChars}不等于插入字符数${expected}，文档疑似吞字`
}

/** 输入检查未取样（窗内 0 个输入事件）时的提示文案（§2.3 / §1）。 */
export const RECV_NOT_SAMPLED_HINT = '请在文档里打几个字'
/** 窗口不可见时的提示文案（§2.1 可见性门）。 */
export const HB_NOT_VISIBLE_HINT = '请把窗口切到前台再跑'

const RESULT_LABEL = { green: '绿', red: '红', grey: '灰' } as const

function labelOf(item: SelfCheckItem | undefined): string {
  if (!item) return RESULT_LABEL.grey
  if (item.status === 'green' || item.status === 'red' || item.status === 'grey') {
    return RESULT_LABEL[item.status]
  }
  // waiting／running 只出现在过程态；汇总行只在三项都有终态后生成，这里兜底写灰。
  return RESULT_LABEL.grey
}

function itemOf(items: readonly SelfCheckItem[], name: SelfCheckItemName): SelfCheckItem | undefined {
  return items.find((item) => item.name === name)
}

/** §3 输出行：`扉页自检 <版本> hb=… raf=… recv=… fail=…`（M1-291：显示名取共享常量），字段间单个空格。 */
export function formatSelfCheckLine(
  version: string,
  items: readonly SelfCheckItem[],
): string {
  const hb = itemOf(items, 'hb')
  const raf = itemOf(items, 'raf')
  const recv = itemOf(items, 'recv')
  const failures = items
    .filter((item) => item.status === 'red' && item.failure !== null)
    .map((item) => item.failure as string)
  return [
    `${PRODUCT_DISPLAY_NAME}自检 ${version}`,
    `hb=${labelOf(hb)}(${hb?.reading ?? ''})`,
    `raf=${labelOf(raf)}(${raf?.reading ?? ''})`,
    `recv=${labelOf(recv)}(${recv?.reading ?? ''})`,
    `fail=${failures.length > 0 ? failures.join(';') : '无'}`,
  ].join(' ')
}
