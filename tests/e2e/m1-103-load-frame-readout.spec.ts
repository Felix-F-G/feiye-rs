import { test } from '@playwright/test'

import { openApp, requireBridge } from './bridge'

/**
 * M1-103 装载帧**读数装置**（QA 写区）。
 *
 * **定位（Chief 2026-11-19 群令，写死，不许事后改口）**：
 * - 它只**读数**，不做硬门断言——耗时刻不进门禁：`pnpm check` 的 vitest 不收集
 *   （`vitest.config.ts:69` exclude `tests/e2e/**`），CI 里也不该由它判红，机器负载会让
 *   门槛乱红。判定由人按 M1-99 J1 口径裁。
 * - 输出统一走 `QA-READOUT <json>` 单行（日志是唯一可引用读数来源），每档一条＋末尾汇总。
 * - **只有显式单 spec 隔离跑出来的数才作数**：并行/全量 `pnpm e2e` 下同机会抢 CPU，
 *   读数自带 `loadavg`，跑批日志里对得上才算数。
 *
 * **用途**：M1-103（甲案，装载期块构建切片）的同装置对照。
 * 修前基线＝HEAD `92de110` 本文件读数；修后**拿本文件原样**再跑一次，才叫同装置对照。
 * 判据（Chief 定的预算）：构建切片每帧 8ms → 1200 块 ≤17 帧、5000 块 ≤34 帧；
 * 最长 longtask 从 134／267ms 级降到 ≤16ms 级；120／300 小块档由 `m1-99-viewport-gate`
 * 的 J3 腿给同档对照（那条是守卫腿，不进本装置）。
 *
 * **形状声明（跨装置不可比，引用读数必须一并抄）**：
 * - 每块 ＝ `## 第 N 块` ＋ 一行说明；每第 10 块追加一个 3 行 js 围栏
 *   → 1200 块 ＝ 120 围栏、5000 块 ＝ 500 围栏，刻意压在 4,096 条已知不收敛边界
 *   （M1-98 遗留、M1-99 边界外）以内；本装置量「块构建装载帧」，不是高亮缓存边界。
 * - **本装置含视图与 DOM attach**（真页面、真 EditorView），与 Core 探针的
 *   `state` 构建＋装饰构建（无 view attach）不是一回事，两套数不得直接比较；
 *   Core 的 build 163–218ms@5000、perBlock 0.0087ms 只作构成参考。
 *
 * **采样协议**（改协议即改读数，修前修后必须同协议）：
 * 1. 每档新页 `openApp`（每档都是该页首次装载，避免前一档的暖机污染），取样前静置 800ms
 *    让启动段长任务沉淀，然后清零计数；
 * 2. 装载窗 ＝ 下发裸桥 `loadMarkdown` 到返回；计时不用 `bridge.loadMarkdown` 助手
 *    （它尾部还有一次 `getMarkdown` 轮询，会把墙钟抬高几十毫秒）；
 * 3. 装载完成自证：`getMarkdown()` 长度必须等于喂进去的字符数（装置错，不是产品红）；
 * 4. 尾窗 ＝ 装载返回后 500ms（首发批的尾巴落在这里，只记录、不计入装载成本）。
 *
 * **两条 caveat（照 Chief 令入票的同一组）**：
 * ① 1200 档尾窗曾出现 193ms 单条长帧（首轮特有、5000 档为 0），形态像语言/高亮预热，
 *    **未归因，不计入装载成本**；
 * ② 帧数不是切分单位：装载是**一条同步长任务**（两档均只有 1 条 longtask），
 *    `framesDuringLoad` 只是装载窗内经过的 rAF 帧数，别拿它当预算。
 *
 * 跑法（必须显式单 spec、单 worker 级的隔离窗）：
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-103-load-frame-readout.spec.ts
 */

const CASES = [
  { blocks: 1200, tag: '1200' },
  { blocks: 5000, tag: '5000' },
] as const

/** 文档形状：块＝标题＋说明，每第 10 块一个 3 行 js 围栏（见文件头「形状声明」）。 */
function docOf(blocks: number): string {
  const parts: string[] = ['# M1-103 装载帧读数', '']
  for (let i = 0; i < blocks; i += 1) {
    parts.push(`## 第 ${i + 1} 块`, '', `这一块的编号是 ${i + 1}。`, '')
    if (i % 10 === 0) {
      parts.push('```js', `const n${i} = ${i}`, `export default n${i}`, '```', '')
    }
  }
  return parts.join('\n')
}

interface Readout {
  readonly blocks: number
  readonly bytes: number
  readonly loadMs: number
  readonly maxLongtask: number
  readonly longtaskCount: number
  readonly longtaskSum: number
  readonly longest: readonly number[]
  readonly framesDuringLoad: number
  readonly framesTail: number
  readonly tailMaxLongtask: number
  readonly tailLongtaskCount: number
}

test('M1-103 读数装置：首次装载长帧（1200 / 5000 块）', async ({ page }) => {
  test.setTimeout(240_000)

  // 环境自证：读数脱离负载没有意义，loadavg 直接进每档 JSON
  const loadavg = (await import('node:fs')).readFileSync('/proc/loadavg', 'utf8').trim()
  console.log(`QA-READOUT-ENV ${JSON.stringify({ loadavg })}`)

  const readouts: Readout[] = []
  for (const c of CASES) {
    await openApp(page)
    await requireBridge(page)

    await page.evaluate(() => {
      const w = window as unknown as { __qa: { lt: number[]; frames: number } }
      w.__qa = { lt: [], frames: 0 }
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) w.__qa.lt.push(entry.duration)
      }).observe({ type: 'longtask' })
      const tick = (): void => {
        w.__qa.frames += 1
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    await page.waitForTimeout(800)

    await page.evaluate(() => {
      const w = window as unknown as { __qa: { lt: number[]; frames: number } }
      w.__qa.lt.length = 0
      w.__qa.frames = 0
    })

    const doc = docOf(c.blocks)
    const t0 = Date.now()
    await page.evaluate(
      ([text, fileName]) => window.__mdstudioTest?.loadMarkdown(text, fileName),
      [doc, `qa-load-${c.tag}.md`] as const,
    )
    const loadMs = Date.now() - t0

    const during = await page.evaluate(() => {
      const w = window as unknown as { __qa: { lt: number[]; frames: number } }
      return { lt: w.__qa.lt.slice(), frames: w.__qa.frames }
    })

    // 装置自证（不是产品判据）：doc 长度对上才算测到了这份文档
    const docLength: number = await page.evaluate(
      () => window.__mdstudioTest?.getMarkdown()?.length ?? -1,
    )
    if (docLength !== doc.length) {
      throw new Error(`装载自证失败：doc ${docLength} ≠ 输入 ${doc.length}（块数 ${c.blocks}）`)
    }

    await page.waitForTimeout(500)
    const tail = await page.evaluate((from) => {
      const w = window as unknown as { __qa: { lt: number[]; frames: number } }
      return { lt: w.__qa.lt.slice(from), frames: w.__qa.frames }
    }, during.lt.length)

    const sorted = [...during.lt].sort((a, b) => b - a)
    const readout: Readout = {
      blocks: c.blocks,
      bytes: Buffer.byteLength(doc, 'utf8'),
      loadMs,
      maxLongtask: sorted[0] ?? 0,
      longtaskCount: during.lt.length,
      longtaskSum: during.lt.reduce((a, b) => a + b, 0),
      longest: sorted.slice(0, 5),
      framesDuringLoad: during.frames,
      framesTail: tail.frames,
      tailMaxLongtask: tail.lt.length === 0 ? 0 : Math.max(...tail.lt),
      tailLongtaskCount: tail.lt.length,
    }
    readouts.push(readout)
    console.log(`QA-READOUT ${JSON.stringify({ ...readout, loadavg })}`)
  }

  console.log(`QA-READOUT-ALL ${JSON.stringify({ loadavg, readouts })}`)
})
