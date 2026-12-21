/**
 * M1-99 红测：>cap 轮转不收敛（Chief 2026-11-21 UTC 18:41 令）。
 *
 * 机理——syntax.ts 自激闭环四件套，缺一不转：
 * ① miss 即自启（syntaxSpans syntax.ts:144-150）→ ② fill 即单条淘汰（:162-168）
 * → ③ fill 即广播（notifyBatched :169、:120-127 微任务合批）→ ④ 广播即全量重算。
 * N > cap：每轮重算产生 N−cap 个 miss（洞集），洞回填又淘汰别的条目造新洞——洞集
 * 大小不变、位置轮转 ⇒ 通知次数无界；N=cap+1 即无限轮转（每轮恰一洞移动一位）。
 * 全程微任务链、无宏任务边界 ⇒ 主线程饥饿（M1-88 死亡档形态）。
 *
 * 消费方形状＝违约消费方（门失效/未来绕门调用点）：产品内 today 视口门
 * （preview.ts:186 gatedHighlighter，ADR-0016 契约 1）拦住全篇请求，真消费方
 * 复现不了——本测 listener 就是「广播→全量重调」形状，与 M1-98 红测
 * syntax.cache-capacity.test.ts 同构。设计草案＝DESIGN.md §10（推荐甲案：
 * 淘汰登记＋重填静默）。
 *
 * 判「不收敛」不判「慢」（Chief 令）：60 轮活锁闸保证有限时间结束，红因只出在
 * 断言。假红红线（票面 Notes）：红因必须 AssertionError，运行时抛出不算红。
 *
 * 判据：
 * ①（红判据）重算触发轮数 ≤ 2——红＝60 轮闸打满；
 * ②（红判据）静默窗后再全量重调一轮，广播增量＝0——红＝fill→广播自激 ≥1；
 * ③（守卫语义，群纪律 4be4：不当修复证据）界内 key 真高亮（438c 形状面）；
 * ④（守卫语义）非空命中 ≥ cap——降级有界（裸 ≤ N−cap），不是整表失效。
 *
 * 根治（ADR-0020 裁定落地）后转绿：expected-to-fail-but-passed 已确认（2026-11-21
 * 两腿红因均为 `Error: Expect test to fail`、壳内零 AssertionError），Chief 确认后
 * 摘壳：断言与标题一字未改，仅 `it.fails` → `it`（M1-98／M1-126 先例同构）。
 */
import { afterEach, expect, it, vi } from 'vitest'
import { clearLanguageCache, findLanguage, type CodeLanguage } from './languages'
import { clearSyntaxCache, onSyntaxUpdate, syntaxSpans, type SyntaxSpan } from './syntax'

const jsFound = findLanguage('js')
if (!jsFound) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')
// 显式注解：模块级函数声明（提升）体内 TS 不保留外层窄化，钉死非空类型（M1-98 同款守卫语义）。
const js: CodeLanguage = jsFound

/** 缓存上限现值（syntax.ts:104，Chief 令：4096 是最后一次，不许抬）。 */
const CAP = 4096

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

/**
 * 轮转场景共享装置：listener 模拟违约消费方「收到广播→全篇重调 syntaxSpans」，
 * 60 轮活锁闸保证微任务链可耗尽、测试有限时间结束（与 M1-98 红测同构）。
 */
async function runRotationCase(n: number): Promise<{
  rounds: number
  delta: number
  nonNull: number
  sample: readonly SyntaxSpan[] | null
  texts: string[]
}> {
  const texts = Array.from({ length: n }, (_, i) => `let v${i} = ${i}`)
  let calls = 0
  let rounds = 0
  let locked = false

  const off = onSyntaxUpdate(() => {
    calls += 1
    if (locked) return
    // 违约消费方：全量重调（修后此轮洞集重填应静默，不再自激）。
    for (const t of texts) syntaxSpans(js, t)
    rounds += 1
    if (rounds >= 60) locked = true
  })

  // 装载轮：n 块全 miss，同一 loadLanguage promise 上等完成。
  for (const t of texts) expect(syntaxSpans(js, t)).toBeNull()

  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  // 收敛窗：宏任务只在微任务链耗尽后执行——收敛实现即刻到点；轮转下触闸后到点。
  await new Promise((resolve) => setTimeout(resolve, 400))

  // 判据②装置：静默窗后再全量重调一轮，量广播增量（红：自激 ≥1；绿：重填静默 =0）。
  const before = calls
  for (const t of texts) syntaxSpans(js, t)
  await new Promise((resolve) => setTimeout(resolve, 200))
  const delta = calls - before
  off()

  // 守卫③④观测面：非空命中数与形状（438c；守卫语义，不当修复证据）。
  let nonNull = 0
  let sample: readonly SyntaxSpan[] | null = null
  for (const t of texts) {
    const spans = syntaxSpans(js, t)
    if (spans !== null) {
      nonNull += 1
      if (sample === null) sample = spans
    }
  }
  return { rounds, delta, nonNull, sample, texts }
}

it(
  'M1-99 红测：N=cap+1（4097）块，违约消费方下轮转不收敛（轮数无界＋静默被自激打破）',
  { timeout: 30_000 },
  async () => {
    const { rounds, delta, nonNull, sample, texts } = await runRotationCase(CAP + 1)
    // 判据①（红判据）：修后 ≤2 轮静默；红＝60 轮活锁闸打满。
    expect(rounds).toBeLessThanOrEqual(2)
    // 判据②（红判据）：静默后再重调一轮，广播增量 =0（红：fill→广播自激 ≥1）。
    expect(delta).toBe(0)
    // 守卫③（438c 形状面）：界内 key 是真高亮，不是空降级。
    expect(sample).not.toBeNull()
    expect(
      sample!.some(
        (s) => s.className === 'cm-md-syn-keyword' && texts[0].slice(s.from, s.to) === 'let',
      ),
    ).toBe(true)
    // 守卫④：降级有界——非空命中 ≥ cap（≤ N−cap 条裸），不是整表失效。
    expect(nonNull).toBeGreaterThanOrEqual(CAP)
  },
)

it('M1-99 红测：N=5000（探针档同数）块，同判据', { timeout: 30_000 }, async () => {
  const { rounds, delta, nonNull, sample, texts } = await runRotationCase(5000)
  expect(rounds).toBeLessThanOrEqual(2)
  expect(delta).toBe(0)
  expect(sample).not.toBeNull()
  expect(
    sample!.some(
      (s) => s.className === 'cm-md-syn-keyword' && texts[0].slice(s.from, s.to) === 'let',
    ),
  ).toBe(true)
  expect(nonNull).toBeGreaterThanOrEqual(CAP)
})
