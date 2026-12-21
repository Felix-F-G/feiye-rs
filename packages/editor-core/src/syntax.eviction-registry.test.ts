/**
 * M1-99 甲案守卫面：cappedOut 淘汰登记（ADR-0020，Chief accepted 2026-11-21 UTC）。
 *
 * Decision 1（甲案）：FIFO 淘汰的 key 登记进 `cappedOut`，其重填批**不广播**（终止
 * 自激轮转的唯一燃料面）；重填完成即出集恢复正式身份。Decision 2（硬条款）：
 * cappedOut 与 cache 同生命周期，`clearSyntaxCache`（换文档／整表重建）同清——
 * 跨文档逐字节相同块的碰撞面靠同清堵死，换文档腿是验收必含项。Decision 4：
 * 混批照常广播（批内合法 fill 排的 flush 覆盖本批，最坏多一次），全重填批才静默。
 *
 * 守卫语义标注（群纪律 4be4）：本文件各腿在甲案落地前均无红跑日志（≤cap 腿现状
 * 已绿、登记机制落地前不存在），一律按守卫语义维护、不计入修复证据；修复证据链
 * 在 syntax.rotation-convergence.test.ts（红跑 AssertionError 存档 `bd54f35`，
 * 转绿以 expected-to-fail-but-passed 确认后另笔删壳）。
 *
 * Chief 硬条款②（≤cap 守卫腿）的机读形态＝断言合法路径 cappedOut 永不命中：
 * 装载通知次数与现状逐位一致（==1）、静默重调增量 ==0、全命中。
 */
import { afterEach, expect, it, vi } from 'vitest'
import { clearLanguageCache, findLanguage, type CodeLanguage } from './languages'
import { clearSyntaxCache, onSyntaxUpdate, syntaxSpans } from './syntax'

const jsFound = findLanguage('js')
if (!jsFound) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')
// 显式注解：模块级函数声明（提升）体内 TS 不保留外层窄化（M1-98 同款守卫语义）。
const js: CodeLanguage = jsFound

/** 缓存上限现值（syntax.ts，Chief 令：4096 是最后一次，不许抬）。 */
const CAP = 4096

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

it('≤cap 守卫腿：210 块装载通知==1、静默重调增量==0、全命中（Chief 硬条款②）', { timeout: 30_000 }, async () => {
  const texts = Array.from({ length: 210 }, (_, i) => `let v${i} = ${i}`)
  let calls = 0
  const off = onSyntaxUpdate(() => {
    calls += 1
  })

  // 装载轮：210 < cap，单语言一批，通知与现状逐位一致。
  for (const t of texts) expect(syntaxSpans(js, t)).toBeNull()
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(calls, '装载通知 ==1（单语言一批）').toBe(1)

  // 静默窗后全量重调：全部命中、零 fill、零广播（合法路径 cappedOut 永不命中）。
  const before = calls
  for (const t of texts) syntaxSpans(js, t)
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(calls - before, '重调增量 ==0').toBe(0)

  // 全命中：210 < cap，无淘汰、无降级。
  let nonNull = 0
  for (const t of texts) if (syntaxSpans(js, t) !== null) nonNull += 1
  expect(nonNull, '全命中（无淘汰史）').toBe(210)
  off()
})

it('换文档腿（Decision 2 硬条款）：>cap 淘汰史 → clearSyntaxCache 同清 → 新文档同文块合法 fill 必广播', { timeout: 30_000 }, async () => {
  // 造淘汰史：CAP+1 块装载，末次 fill 淘汰最老 key0（登记进 cappedOut）。
  const texts = Array.from({ length: CAP + 1 }, (_, i) => `let v${i} = ${i}`)
  for (const t of texts) syntaxSpans(js, t)
  await vi.waitFor(
    async () => {
      // 装载完成的机读面：末块 spans 就绪（fill 链走完、淘汰已发生）。
      expect(syntaxSpans(js, texts[CAP]!)).not.toBeNull()
    },
    { timeout: 10_000 },
  )
  await new Promise((resolve) => setTimeout(resolve, 300))

  // 换文档：clearSyntaxCache 同清（cache＋pending＋cappedOut）。
  clearSyntaxCache()

  // 新文档装载与被淘汰 key 逐字节相同的块（跨文档碰撞形状）：合法 miss → fill。
  let calls = 0
  const off = onSyntaxUpdate(() => {
    calls += 1
  })
  expect(syntaxSpans(js, texts[0]!), 'cache 已清 → miss 自启').toBeNull()
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(syntaxSpans(js, texts[0]!), 'fill 完成、真高亮').not.toBeNull()
  off()
})

it('Decision 4：混批照常广播（合法 fill 覆盖本批）、全重填批静默＋出集恢复正式身份', { timeout: 30_000 }, async () => {
  // 造淘汰史：CAP+1 块装载，末次 fill 淘汰 key0。
  const texts = Array.from({ length: CAP + 1 }, (_, i) => `let v${i} = ${i}`)
  let calls = 0
  const off = onSyntaxUpdate(() => {
    calls += 1
  })
  for (const t of texts) syntaxSpans(js, t)
  await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(calls, '装载通知 ==1').toBe(1)

  // 混批：重填 key0（曾淘汰，应静默）＋合法 miss keyY（应广播）——同批恰一次广播。
  const before = calls
  syntaxSpans(js, texts[0]!) // 重填：静默（key0 的 key0-fill 先挤出 key1，出集自身）
  syntaxSpans(js, 'let vNEW-mixed = 999') // 合法 miss：广播（flush 由它排）
  await vi.waitFor(() => expect(calls).toBeGreaterThan(before), { timeout: 10_000 })
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(calls - before, '混批恰一次广播').toBe(1)

  // 全重填批：key1 被 key0 重填挤出（登记在册），单独重填零广播；完成后出集。
  const before2 = calls
  expect(syntaxSpans(js, texts[1]!), 'key1 在淘汰史中 → miss').toBeNull()
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(calls - before2, '全重填批静默').toBe(0)
  expect(syntaxSpans(js, texts[1]!), '重填完成、恢复正式身份（再次请求命中）').not.toBeNull()
  off()
})

it('③ 守卫（ADR-0019 Decision 5③）：装载期通知 ≤ 语言批次数（单语言 js：N=120 与 N=5000 两档均 ==1）', { timeout: 30_000 }, async () => {
  for (const n of [120, 5000]) {
    clearSyntaxCache()
    clearLanguageCache()
    let calls = 0
    const off = onSyntaxUpdate(() => {
      calls += 1
    })
    const texts = Array.from({ length: n }, (_, i) => `let w${i} = ${i}`)
    for (const t of texts) syntaxSpans(js, t)
    await vi.waitFor(() => expect(calls).toBeGreaterThan(0), { timeout: 10_000 })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(calls, `N=${n} 装载通知（现状逐位一致，判据 ≤1）`).toBe(1)
    off()
  }
})
