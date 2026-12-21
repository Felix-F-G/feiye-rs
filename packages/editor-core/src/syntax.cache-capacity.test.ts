/**
 * M1-88 承接红测（Chief 群令 2026-11-18）：高亮缓存容量活锁。
 *
 * 机理（syntax.ts:95 `MAX_CACHED_BLOCKS = 200` ＋ :153 落缓存前整表 `cache.clear()`）：
 * 带语言围栏块 N>200 时——装载批落满 200 条后每落一块先清表，尾部块独占缓存；
 * `notifyBatched()` 通知预览管线重算，重算时 200 块 miss → 重新加载落缓存 →
 * 再清表 → 再通知——微任务级无限循环，renderer 主线程烧满（QA 实测悬崖
 * (200,203]，201+ 块 loadDoc 挂死）。
 *
 * 判据（Chief 令原话）：N=205 个同语言代码块，连续两轮 `syntaxSpans` 全命中
 * （第二轮不应再有 miss，也不应再触发 `notifyBatched`）。整表清空实现下必红。
 *
 * 测试形态＝真实闭环：listener 模拟预览管线「收到通知 → 全篇重算（全量重调
 * syntaxSpans）」；活锁保护闸（60 轮封顶）保证微任务链可耗尽、测试有限时间结束，
 * 红因只出在断言。修后应 1 轮重算全命中即静默。
 *
 * 红测纪律（438c）：不只断计数——同时断重算轮命中块的 spans 形状
 * （keyword 类名＋区间切片落在文本界内）。
 *
 * 第二条 N=2255（2026-11-18 Chief 令追加）：50k 实体档实测带 lang 块数（QA 机读
 * `fafcbe95…`）。cap 2048 时代它出界必活锁；cap 抬至 4096 后入界、一轮收敛。
 */
import { afterEach, expect, it, vi } from 'vitest'
import { clearLanguageCache, findLanguage } from './languages'
import { clearSyntaxCache, onSyntaxUpdate, syntaxSpans } from './syntax'

const js = findLanguage('js')
if (!js) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')

const N = 205
const texts = Array.from({ length: N }, (_, i) => `let v${i} = ${i}`)

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

it('N=205 块：装载后重算全命中、通知有限次（缓存容量活锁）', { timeout: 30_000 }, async () => {
  let calls = 0
  let rounds = 0
  let lastMisses = N
  let locked = false

  const off = onSyntaxUpdate(() => {
    calls += 1
    if (locked) return
    // 模拟预览管线重算：全量重调（修后此轮应全命中，不再产生新 pending）。
    let misses = 0
    for (const t of texts) if (syntaxSpans(js, t) === null) misses += 1
    lastMisses = misses
    rounds += 1
    // 活锁保护：修后 ≤2 轮收敛；触闸后停止重调，让微任务链耗尽。
    if (rounds >= 60) locked = true
  })

  // 装载轮：205 块全 miss（pending），同一 loadLanguage promise 上等完成。
  for (const t of texts) expect(syntaxSpans(js, t)).toBeNull()

  // 等装载批完成的通知到达（真实 import js 模块，CI 慢机不误伤）。
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  // 收敛窗：宏任务只在微任务链耗尽后执行——修后即刻到点；活锁下触闸后到点。
  await new Promise((resolve) => setTimeout(resolve, 400))
  off()

  // 判据①（Chief 令）：第二轮（重算轮）不应再有 miss。
  expect(lastMisses).toBe(0)
  // 判据②（Chief 令）：不应再循环触发 notifyBatched（修后 ≤2 轮静默）。
  expect(rounds).toBeLessThanOrEqual(2)

  // 判据③（438c 形状面）：重算轮后缓存里抽验——spans 是真高亮，不是空降级。
  const spans = syntaxSpans(js, texts[0])
  expect(spans).not.toBeNull()
  expect(
    spans!.some(
      (s) => s.className === 'cm-md-syn-keyword' && texts[0].slice(s.from, s.to) === 'let',
    ),
  ).toBe(true)
})

it('N=2255 块（50k 实体档带 lang 块数，Chief 令）：装载后重算一轮全命中（cap 4096 入界）', { timeout: 30_000 }, async () => {
  const texts50k = Array.from({ length: 2255 }, (_, i) => `let v${i} = ${i}`)
  let calls = 0
  let rounds = 0
  let lastMisses = 2255
  let locked = false

  const off = onSyntaxUpdate(() => {
    calls += 1
    if (locked) return
    // 模拟预览管线重算：全量重调。cap 4096 下 2255 块全进缓存，此轮应全命中。
    let misses = 0
    for (const t of texts50k) if (syntaxSpans(js, t) === null) misses += 1
    lastMisses = misses
    rounds += 1
    if (rounds >= 60) locked = true
  })

  // 装载轮：2255 块全 miss（pending），同一 loadLanguage promise 上等完成。
  for (const t of texts50k) expect(syntaxSpans(js, t)).toBeNull()

  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 400))
  off()

  // 判据①：重算轮零 miss（cap 2048 时代 2255>2048 出界必红；4096 入界必绿）。
  expect(lastMisses).toBe(0)
  // 判据②：一轮收敛即静默，不再循环触发 notifyBatched。
  expect(rounds).toBeLessThanOrEqual(2)

  // 判据③（438c 形状面）。
  const spans = syntaxSpans(js, texts50k[0])
  expect(spans).not.toBeNull()
  expect(
    spans!.some(
      (s) => s.className === 'cm-md-syn-keyword' && texts50k[0].slice(s.from, s.to) === 'let',
    ),
  ).toBe(true)
})
