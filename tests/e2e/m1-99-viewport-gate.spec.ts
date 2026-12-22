import { expect, test } from '@playwright/test'

import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-99 视口门 e2e 腿（QA 写区）。
 *
 * 判据原文：`docs/design/m1-99-syntax-viewport-gate.md` §六 J1／J3；
 * 契约以 `docs/adr/0016-highlight-viewport-fetch-gate.md` 为准。
 *
 * **腿定位（4be4 精神，写死在文件头，不许事后改口）**：
 * - J1（本文件）＝**守卫语义**。修前全篇一次性拉取，滚入的块早已染色，所以本腿在修复前
 *   就是绿的；它的作用是防修复引入「滚入后迟迟不补色」的退化。注释与报告一律不得把它
 *   写成「修复前会红」。
 * - J3（主线程 longtask）＝**首发归因腿（守卫语义）**。Chief 2026-11-19 裁定 M1-99 不重开：
 *   装载期 `onSyntaxLoaded` 全量失效触发的一次性构建批是本票边界外的已知行为（归因由 Core
 *   交、Chief 采纳：只出现在 `loadMarkdown` 期间、静置段零新增、同块二次发起为零、块数标度
 *   5:0／30:0／120:1／300:2 单调）。本腿钉的是「首发批有界且不越界到静置段」，**不是修复
 *   证据、也不得写成「修复前会红」**。根治另立票（装载期 O(块数) 成本：失效增量＋构建分帧）。
 *
 * 判据禁止死数：块数上界一律现场按 `view.visibleRanges` 算（方案页 §六 末条）。
 */

/** 300 块同语言文档：块间距足够大，滚动中段必然换出全新块。 */
const BLOCKS = 300

function fence(lang: string, index: number): string[] {
  return [
    '```' + lang,
    `const n${index} = ${index}`,
    `console.log("block ${index}", n${index})`,
    `export default n${index}`,
    '```',
  ]
}

function bigDoc(blocks: number, lang = 'js'): string {
  const parts: string[] = ['# M1-99 视口门', '']
  for (let i = 0; i < blocks; i += 1) {
    parts.push(`## 第 ${i + 1} 块`, '', `这一块的编号是 ${i + 1}。`, '', ...fence(lang, i), '')
  }
  return parts.join('\n')
}

interface ScrollProbe {
  /** 滚动后「新进入 DOM」的块编号首次出现的帧序号（1 起） */
  readonly appearFrame: number
  /** 同一块出现 `cm-md-syn-*` 染色的帧序号（1 起） */
  readonly coloredFrame: number
  /** 观察的块编号（取滚动后第一个新块） */
  readonly target: number | null
  /** 观察上限帧数内是否跑完 */
  readonly settled: boolean
}

/** 当前视口里已出现的块编号集合（用于区分「滚入的新块」与残留旧块）。 */
async function visibleBlockIndices(page: import('@playwright/test').Page): Promise<number[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('.cm-md-code-block'))
      .map((el) => /block (\d+)/.exec(el.textContent ?? ''))
      .map((m) => (m === null ? -1 : Number(m[1])))
      .filter((i) => i >= 0),
  )
}

/** 横跨高度比例 `ratio` 处滚动，并按帧观测「新块出现 → 该块染色」的帧差。 */
async function probeScrollTo(
  page: import('@playwright/test').Page,
  ratio: number,
  previous: number[],
): Promise<ScrollProbe> {
  return page.evaluate(
    async ({ ratio: r, previous: prev }) => {
      const seen = new Set(prev)
      const scroller = document.querySelector('.cm-scroller')
      if (scroller === null) return { appearFrame: -1, coloredFrame: -1, target: null, settled: false }
      const tick = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))
      const indexOf = (el: Element): number | null => {
        const match = /block (\d+)/.exec(el.textContent ?? '')
        return match === null ? null : Number(match[1])
      }
      scroller.scrollTop = (scroller.scrollHeight * r) / 1

      let frame = 0
      let appearFrame = -1
      let coloredFrame = -1
      let target: number | null = null
      while (frame < 120) {
        await tick()
        frame += 1
        for (const block of Array.from(document.querySelectorAll('.cm-md-code-block'))) {
          const index = indexOf(block)
          if (index === null || seen.has(index)) continue
          if (target === null) {
            target = index
            appearFrame = frame
          }
          if (index === target && block.querySelector('[class*="cm-md-syn-"]') !== null) {
            coloredFrame = frame
            break
          }
        }
        if (coloredFrame >= 0) break
      }
      return { appearFrame, coloredFrame, target, settled: coloredFrame >= 0 }
    },
    { ratio, previous },
  )
}

test('M1-99 J1：滚入新块 ≤2 帧补色（语言已预热；守卫语义）', async ({ page }) => {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, bigDoc(BLOCKS), 'm199-j1-warm.md')

  // J1 前提：静置 ≥1s，语言已加载、缓存已热（方案页 §六）
  await page.waitForTimeout(1500)

  const before = await visibleBlockIndices(page)
  expect(before.length, '滚动前视口内应已有染色代码块（否则观测对象不存在）').toBeGreaterThan(0)

  const probe = await probeScrollTo(page, 0.5, before)
  // 必须 await：附加失败要被抛出来，不许静默吞掉（Chief 2026-11-19 复核令：不用 void 压住）
  await test.info().attach('scroll-into-block', {
    body: await page.screenshot({ fullPage: false }),
    contentType: 'image/png',
  })

  expect(probe.target, '滚动中段应换出全新块（否则本腿没观测到「滚入」这件事）').not.toBeNull()
  expect(probe.settled, `滚入块 ${String(probe.target)} 在 120 帧内未出现 cm-md-syn-* 染色`).toBe(true)
  const frames = probe.coloredFrame - probe.appearFrame
  // 读数留痕：断言失败时消息里有，绿时靠这行日志（跑批日志是唯一可引用的读数来源）
  console.log(
    `[M199-J1] target=${String(probe.target)} appearFrame=${probe.appearFrame} ` +
      `coloredFrame=${probe.coloredFrame} frames=${frames}`,
  )
  expect(
    frames,
    `滚入块 ${String(probe.target)} 补色帧差 ${frames}（出现帧 ${probe.appearFrame}／染色帧 ${probe.coloredFrame}），J1 上界 2 帧`,
  ).toBeLessThanOrEqual(2)
})

test('M1-99 J1：未预热语言只断 ≤1s 最终补色（不进帧数判据）', async ({ page }) => {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, bigDoc(40, 'rust'), 'm199-j1-cold.md')
  await page.waitForTimeout(1200)

  const before = await visibleBlockIndices(page)
  expect(before.length).toBeGreaterThan(0)

  const probe = await probeScrollTo(page, 0.6, before)
  expect(probe.target).not.toBeNull()

  // 语言加载时长不受编辑器控制：不数帧，只断最终补色出现
  await expect
    .poll(
      async () =>
        page.evaluate((target) => {
          for (const block of Array.from(document.querySelectorAll('.cm-md-code-block'))) {
            const match = /block (\d+)/.exec(block.textContent ?? '')
            if (match === null || Number(match[1]) !== target) continue
            return block.querySelector('[class*="cm-md-syn-"]') !== null
          }
          return false
        }, probe.target),
      { timeout: 1000, message: '未预热语言的滚入块应在 1s 内最终补色' },
    )
    .toBe(true)
})

interface LongtaskLeg {
  /** 装载指令下发前一刻的采样长度（启动段到此为止，不进判据） */
  readonly preCount: number
  /** 装载期（`loadMarkdown` 调用内）落下的 longtask 时长 */
  readonly duringLoad: number[]
  /** 装载返回后 500ms 首帧窗（首发批的尾巴会落在这里） */
  readonly firstFrames: number[]
  /** 首帧窗之后的 2.5s 长静置段（真正的「静止后是否仍在计算」判据面） */
  readonly quiet: number[]
  /** 顶→底→顶穿越段的 longtask 时长（只记录读数，不判据） */
  readonly traversal: number[]
}

/**
 * J3 采样：窗口起点＝装载指令下发前一刻（Chief 2026-11-19 裁定：排除 preLoad 启动段），
 * 窗口内按段切开——装载期／静置段／穿越段——三段分别判读，避免把「首发批」和「静止后仍在算」
 * 混成一个数（2026-11-19 QA 首版只给总数，看不出长任务落在哪一段）。
 */
async function runLongtaskLeg(
  page: import('@playwright/test').Page,
  blocks: number,
  tag: string,
): Promise<LongtaskLeg> {
  await openApp(page)
  await requireBridge(page)

  const countOf = async (): Promise<number> =>
    page.evaluate(() => (window as unknown as { __lt: number[] }).__lt.length)
  const sliceOf = async (from: number, to: number): Promise<number[]> =>
    page.evaluate(([a, b]) => (window as unknown as { __lt: number[] }).__lt.slice(a, b), [from, to])

  await page.evaluate(() => {
    const store: number[] = []
    ;(window as unknown as { __lt: number[] }).__lt = store
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) store.push(entry.duration)
    }).observe({ type: 'longtask', buffered: true })
  })

  // 启动段沉淀：这段里的 longtask 与 M1-99 无关（5 块对照腿同样出现），不判据、只记录
  await page.waitForTimeout(800)
  const preLongtasks: number = await countOf()

  await loadMarkdown(page, bigDoc(blocks), `m199-j3-${tag}.md`)
  const loadEnd: number = await countOf()

  // 首发批的尾巴会落在返回后的头几帧（实测 300 块档 2 次里有 1 次落在返回后 1 帧内），
  // 所以先切 500ms 首帧窗、再切 2.5s 长静置段：判「静止后仍在计算」要看后者。
  await page.waitForTimeout(500)
  const firstFramesEnd: number = await countOf()
  await page.waitForTimeout(2500)
  const quietEnd: number = await countOf()

  // 顶→底→顶穿越（20 步下行 ＋ 20 步上行，每步等一帧）
  for (let i = 1; i <= 20; i += 1) {
    await page.evaluate((step) => {
      const scroller = document.querySelector('.cm-scroller')
      if (scroller !== null) scroller.scrollTop = (scroller.scrollHeight * step) / 20
    }, i)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  }
  for (let i = 19; i >= 0; i -= 1) {
    await page.evaluate((step) => {
      const scroller = document.querySelector('.cm-scroller')
      if (scroller !== null) scroller.scrollTop = (scroller.scrollHeight * step) / 20
    }, i)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))
  }
  const traversalStart: number = await countOf()
  // 收尾沉淀 1s（不判据），只为让穿越段的异步尾巴落进采样里
  await page.waitForTimeout(1000)

  return {
    preCount: preLongtasks,
    duringLoad: await sliceOf(preLongtasks, loadEnd),
    firstFrames: await sliceOf(loadEnd, firstFramesEnd),
    quiet: await sliceOf(firstFramesEnd, quietEnd),
    traversal: await sliceOf(quietEnd, traversalStart),
  }
}

/**
 * 已知首发批的天花板（**不是达标线**）：2026-11-19 实测修前 3 次／累计 195ms、修后 2 次
 * ／152ms。取 4 次作天花板——超了说明新增了计算面（churn 或新构建批），按红处理；
 * 降到 2 次不是达标要求。计数口径＝装载期 ＋ 返回后 500ms 首帧窗（首发批的尾巴落在首帧窗）。
 */
const KNOWN_LOAD_TASKS_CEILING = 4

/**
 * 首发归因腿（300 块）：**守卫语义，不是修复证据，也不得写成「修复前会红」**。
 *
 * 判据两条（Chief 2026-11-19 裁定口径）：
 *  ① 装载期＋首帧窗 longtask ≤ 天花板——首发批有界，不随块数失控；
 *  ② 其后的 2.5s 长静置段 0 次——首发批不得越界到长静置（「静止后仍在计算」才是回归信号）。
 * 穿越段只记录读数：滚动成本归 J1 与 M1-89 线，本腿不预支。
 */
test('M1-99 J3：首发归因腿（装载期一次性构建，已知行为；守卫语义，300 块）', async ({ page }) => {
  const leg = await runLongtaskLeg(page, BLOCKS, 'big300')
  const firstPaint = [...leg.duringLoad, ...leg.firstFrames]
  const max = firstPaint.length === 0 ? 0 : Math.max(...firstPaint)
  const sum = firstPaint.reduce((a, b) => a + b, 0)
  console.log(
    `[M199-J3] big300 preCount=${leg.preCount} firstPaintCount=${firstPaint.length} ` +
      `max=${max.toFixed(1)} sum=${sum.toFixed(1)} ` +
      `loadAll=${JSON.stringify(leg.duringLoad.map((d) => Math.round(d)))} ` +
      `firstFramesAll=${JSON.stringify(leg.firstFrames.map((d) => Math.round(d)))} ` +
      `quietCount=${leg.quiet.length} traversalCount=${leg.traversal.length}`,
  )
  expect(
    firstPaint.length,
    `首发批（装载期＋首帧窗）longtask ${firstPaint.length} 次（最长 ${max.toFixed(1)}ms、累计 ${sum.toFixed(1)}ms），` +
      `超已知天花板 ${KNOWN_LOAD_TASKS_CEILING} 次——按新增计算面／churn 嫌疑红`,
  ).toBeLessThanOrEqual(KNOWN_LOAD_TASKS_CEILING)
  expect(
    leg.quiet.length,
    `长静置段 2.5s 内 longtask ${leg.quiet.length} 次——首发批越界到长静置，静止后仍在计算`,
  ).toBe(0)
})

test('M1-99 J3：5 块对照腿（噪声守卫，排除装置自身造 longtask）', async ({ page }) => {
  const leg = await runLongtaskLeg(page, 5, 'small5')
  console.log(
    `[M199-J3] small5 preCount=${leg.preCount} loadCount=${leg.duringLoad.length} ` +
      `loadAll=${JSON.stringify(leg.duringLoad.map((d) => Math.round(d)))} ` +
      `firstFramesAll=${JSON.stringify(leg.firstFrames.map((d) => Math.round(d)))} ` +
      `quietCount=${leg.quiet.length} traversalCount=${leg.traversal.length}`,
  )
  expect(
    leg.duringLoad.length + leg.firstFrames.length,
    `5 块对照腿装载期 longtask ${leg.duringLoad.length} 次——装置自身在造长任务，300 块腿读数不可信`,
  ).toBe(0)
})
