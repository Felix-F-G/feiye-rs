import { expect, test } from '@playwright/test'

import { openApp, requireBridge } from './bridge'

/**
 * M1-99 ④ 极端档收敛 e2e 腿（QA 写区）。
 *
 * 判据原文：`docs/tickets/m1-99-highlight-notify-semantics-root-cure.md` 验收项
 * 「极端档收敛：块数 > 4096 的构造档（如 5,000 带lang块）装载收敛、无 hang、无持续空转」。
 * 机理侧由 Core 的模块级红测承担（`syntax.rotation-convergence.test.ts`，修前
 * `expected 60 to be less than or equal to 2` 真红、`bd54f35` 落库）；本腿补的是
 * **端到端那一段**：真页面、真 EditorView、真装载链。
 *
 * **腿定位（4be4 精神，写死）**：本腿是**验收/守卫语义**，不是「修复前会红」的证据。
 * 修复前的红由 Core 的模块级红测给出；本腿在修后绿，作用是钉住
 * 「>4096 档装载不再 hang、静置窗不再自激」不被回退。注释与报告一律不得把它写成红测。
 *
 * 判据三条（全部硬断言，不给 report 旁路）：
 * 1. **无 hang**：`loadMarkdown` 下发到返回 ≤ `LOAD_CAP_MS`（30s）。这是 hang 判据，
 *    不是性能门——性能面门槛不在这条腿里（M1-99 是收敛性票，不是延迟票）。
 * 2. **装载期 syntaxReady 帧有界**：`phases.syntaxDirtyRanges.count` ≤
 *    `SYNTAX_READY_FRAME_CAP`。现状基线（ADR-0019 before 探针 5,000 带lang块档）＝
 *    每发 2 帧，cap 给到 8 留 4 倍余量，只判「发散」不判「快慢」。
 *    同时断言 ≥1 帧：**空产出即装置红**（b399 教训）——零帧意味着这段采样根本没观察到
 *    高亮活动，后面的「静置零活动」就会变成假绿。
 *    **采样窗订正（R3-9 第三批 CI 首跑诊断，2026-12-22）**：`syntaxReady` 帧由语言包
 *    动态 import 完成后的微任务派发，落点不在 `loadMarkdown` 的同步返回内。旧仓 `loadMs`
 *    699–735ms 时立即快照读到 1 帧；新仓 run 9 同文件 ⑤ `loadMs` 266ms 时立即快照读到
 *    0 帧（`highlightInitiated` 证装载期已发起高亮）。故「装载期」采样窗＝load 返回后
 *    有界等首帧（≤`SYNTAX_READY_WAIT_MS`）＋首帧后 `SYNTAX_READY_SETTLE_MS` 沉淀再取
 *    `loaded`；等不到首帧仍按装置红失败。判据 1／2／3 一条未放宽。
 * 3. **无持续空转**：装载返回后静置 `QUIET_MS` 让首发批沉淀，清零观测窗，再采
 *    `CONFIRM_MS`，该窗内 `syntaxDirtyRanges.count` 必须 === 0（＝零个新 syntaxReady
 *    帧）。自激轮转的形态就是「静置也一直在出帧」，这条直接抓它。
 *
 * 装置自证（不满足即装置红，不算产品红）：
 * - `getBuildPhaseStats()` 必须非 null（桥挂载自动 enable；null＝桥没挂上）；
 * - `getMarkdown().length` 必须等于喂进去的字符数（否则量到的不是这份文档）；
 * - 两次 `page.evaluate` 必须在静置窗后仍能返回（页面不可交互时 Playwright 会超时，
 *   与判据③互为印证）。
 *
 * **两条专判的端到端口径（Chief 2026-11-21 跑批令 ③；写死，防被读成模块语义）**：
 * Chief 的判据①②原文是模块契约层语言（「稳态重算轮数 ≤2」「静默窗后手动重调一轮广播
 * 增量=0」），严格语义由 Core 模块级测试承担（`syntax.rotation-convergence.test.ts`
 * 两腿，`ac00ca7` 转绿后即真绿）。**e2e 桥面没有 force-notify 钩子**：`syntaxReady`
 * 只由语言包加载完成等产品事件派发，`syntaxDirtyRanges` 阶段只在 syntaxReady／
 * syntaxRecover 帧记录（`preview.ts:1207-1217`），所以端到端**不能**在 doc 不变时
 * 手动发起一次语法广播。本文件因此取两个能被真实键序触发的「重调一轮」口径：
 * - **专判①（轮数 ≤2）**：读口＝M1-103 `getDecorationBuildStats().maxPerBlockSinceReset`
 *   （冻结判红线 >2，`decoration-build-stats.ts:40-44`）。窗口＝reset → `Ctrl+End`
 *   纯光标重调 → 取快照；**窗内 doc 长度必须不变**（限制①：序号漂移会串块）。
 * - **专判②（增量 = 0）**：读口＝`highlightInitiatedBlocks`（该轮内实际调起高亮函数
 *   的次数，`build-phase-stats.ts:128-129`）。窗口＝reset → **真实键入 1 个字符**
 *   （文末空段落里，不新增块）触发一轮重算 → 增量必须 0，且**该轮必须有块构建**
 *   （`total ≥ 1`）——否则「零增量」只是空产出（b399）。实测注记：`Ctrl+Home` 回移
 *   不可用——切片仓仍留着文首切片，回移是纯缓存命中、零块构建（2026-11-21 首跑
 *   `totalBuilds=0`），那种零增量不构成证据。
 * 两条都带装置非空护栏：任何一轮构建数 0 即装置红，不算产品红。★ 这两个口径是**端到端
 * 不回退**证据，不是模块判据的替代；若 Chief 要求严格 e2e 面语义，需另立 force-notify
 * 钩子（跨写区、产品面冻结期内不做，已报）。
 *
 * 形状声明：块＝`## 第 N 块` ＋ 一行说明 ＋ 5 行 js 围栏（每块都是**带 lang 围栏块**，
 * 5,000 块全档），与 Runner `tests/perf/m1-99-before-build-phases.mjs` 的
 * `/tmp/5000-blocks-gen.md` 同档同形（那件 837,627 B／50,005 行），便于两套装置对读。
 *
 * 跑法（必须显式单 spec；跑前按群规第 10 条核服务端身份、群内报备占窗）：
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-99-extreme-convergence.spec.ts --workers=1
 */

const BLOCKS = 5_000

/** hang 判据（非性能门）：装载慢于此即当作挂死。 */
const LOAD_CAP_MS = 30_000

/** 装载后静置，让首发批（装载期一次性构建批）沉淀。 */
const QUIET_MS = 1_500

/** 静置后的确认窗：该窗内必须零新增 syntaxReady 帧。 */
const CONFIRM_MS = 2_000

/** 装载期 syntaxReady 帧上限。现状基线 2 帧（ADR-0019 before 探针），8 只判发散。 */
const SYNTAX_READY_FRAME_CAP = 8

/**
 * R3-9 第三批 CI 首跑诊断（run 9，51016122336，2026-12-22；`docs/parity/m3-e2e-map.md` §4.1）：
 * `syntaxReady` 帧不是 `loadMarkdown` 同步返回的一部分——它由语言包动态 import 完成后的
 * 微任务派发（`preview.ts` `onSyntaxUpdate` → `syntaxReady`）。旧仓同档 `loadMs` 699–735ms
 * （旧 README 登记）时立即快照读到 1 帧；新仓 run 9 同文件 ⑤ 读数 `loadMs` 266ms
 * （快约 2.6×、`loadavg` 3.06），失败腿 45（1.2s 总耗时）在返回后的立即快照读到 0 帧，
 * 而 `highlightInitiated` 证装载期已发起高亮、`m1-99-viewport-gate` J1 两条绿证语言加载后
 * 染色确实到位。故把「装载期」采样窗订正为：load 返回后**有界等首帧**（≤10s）＋首帧后
 * 500ms 沉淀，再取 `loaded`；等不到首帧仍按装置红失败（非空护栏不撤）。判据一条不动：
 * ① `loadMs` ≤30s 无 hang；② 帧数 ∈ [1,8]；③ 静置 1500ms 清零后 2000ms 确认窗 === 0。
 */
const SYNTAX_READY_WAIT_MS = 10_000
/** 首帧到达后的沉淀窗：让同批/紧随帧落进 `loaded` 快照（cap 判「发散」的窗口）。 */
const SYNTAX_READY_SETTLE_MS = 500

/** 手动重调一轮后的收敛等待窗（与静置窗同量级，取实际观测值 2,000ms）。 */
const ROUND_SETTLE_MS = 2_000

/** 专判①端到端口径：单块稳态重算轮数上界（>2 判红＝M1-103 冻结线，见文件头口径节）。 */
const MAX_RECONSTRUCT_ROUNDS = 2

/** 文档形状：每块＝标题＋说明＋5 行带 lang 围栏（见文件头「形状声明」）。 */
function docOf(blocks: number): string {
  const parts: string[] = ['# M1-99 极端档收敛', '']
  for (let i = 0; i < blocks; i += 1) {
    parts.push(`## 第 ${i + 1} 块`, '', `这一块的编号是 ${i + 1}。`, '')
    parts.push('```js')
    parts.push(`const n${i} = ${i}`)
    parts.push(`const m${i} = n${i} * 2`)
    parts.push(`const k${i} = m${i} + 1`)
    parts.push(`export default k${i}`)
    parts.push('```', '')
  }
  return parts.join('\n')
}

/** 页内快照：只取本腿用得到的字段（整份 stats 22 个阶段，透传不划算）。 */
async function snapshot(page: import('@playwright/test').Page): Promise<{
  syntaxReadyFrames: number
  highlightInitiated: number
  enabled: boolean
}> {
  return page.evaluate(() => {
    const bridge = window.__mdstudioTest
    const stats = bridge?.getBuildPhaseStats?.()
    return {
      syntaxReadyFrames: stats?.phases.syntaxDirtyRanges.count ?? -1,
      highlightInitiated: stats?.highlightInitiatedBlocks ?? -1,
      enabled: stats != null,
    }
  })
}

test('M1-99 ④：5,000 带lang块装载收敛——无 hang、无持续空转', async ({ page }) => {
  test.setTimeout(300_000)

  const loadavg = (await import('node:fs')).readFileSync('/proc/loadavg', 'utf8').trim()

  await openApp(page)
  await requireBridge(page)

  // 装置自证：桥挂载即 enable；null 说明桥没挂上，后面所有读数都不作数
  await page.evaluate(() => window.__mdstudioTest?.resetBuildPhaseStats?.())
  const zero = await snapshot(page)
  expect(zero.enabled, '装置红：getBuildPhaseStats() 返回 null（桥未挂载/build-phase-stats 未开启）').toBe(true)

  const doc = docOf(BLOCKS)

  const t0 = Date.now()
  await page.evaluate(
    ([text, fileName]) => window.__mdstudioTest?.loadMarkdown(text, fileName),
    [doc, 'qa-m1-99-extreme.md'] as const,
  )
  const loadMs = Date.now() - t0

  // 装置自证：量到的必须就是这份文档
  const docLength: number = await page.evaluate(
    () => window.__mdstudioTest?.getMarkdown()?.length ?? -1,
  )
  expect(
    docLength,
    `装置红：doc ${docLength} ≠ 输入 ${doc.length}（块数 ${BLOCKS}，装载没落到这份文档上）`,
  ).toBe(doc.length)

  const immediate = await snapshot(page)

  // 采样窗订正（见常量注）：syntaxReady 帧是异步语言加载完成后的微任务派发，可能落在
  // loadMarkdown 返回之后。先有界等首帧（≤SYNTAX_READY_WAIT_MS），再沉淀一小段，再取
  // `loaded` 快照。等不到首帧仍是装置红（非空护栏不撤）；cap/quiet 判据原样。
  await expect
    .poll(async () => (await snapshot(page)).syntaxReadyFrames, {
      timeout: SYNTAX_READY_WAIT_MS,
      message:
        `装置红：装载返回后 ${SYNTAX_READY_WAIT_MS}ms 内没有 syntaxReady 帧——` +
        `采样窗没观察到高亮活动（immediate.syntaxReadyFrames=${immediate.syntaxReadyFrames}，` +
        `immediate.highlightInitiated=${immediate.highlightInitiated}）`,
    })
    .toBeGreaterThanOrEqual(1)
  await page.waitForTimeout(SYNTAX_READY_SETTLE_MS)
  const loaded = await snapshot(page)

  // 判据②前半：有界（先判有界，再判非空——先证装置不空）
  expect(
    loaded.syntaxReadyFrames,
    `④ 红：装载期 syntaxReady 帧 ${loaded.syntaxReadyFrames} > cap ${SYNTAX_READY_FRAME_CAP}，装载自激发散`,
  ).toBeLessThanOrEqual(SYNTAX_READY_FRAME_CAP)

  // 判据②后半：空产出即装置红（b399）
  expect(
    loaded.syntaxReadyFrames,
    '装置红：装载期 syntaxReady 帧为 0——采样窗没观察到高亮活动，后面的「静置零活动」会是假绿',
  ).toBeGreaterThanOrEqual(1)

  // 判据①：无 hang
  expect(loadMs, `④ 红：装载 ${loadMs}ms 超过 hang 判据 ${LOAD_CAP_MS}ms`).toBeLessThanOrEqual(
    LOAD_CAP_MS,
  )

  // 判据③：静置窗零新增 syntaxReady 帧（无持续空转）
  await page.waitForTimeout(QUIET_MS)
  await page.evaluate(() => window.__mdstudioTest?.resetBuildPhaseStats?.())
  await page.waitForTimeout(CONFIRM_MS)
  const settled = await snapshot(page)

  console.log(
    `QA-READOUT ${JSON.stringify({
      spec: 'm1-99-extreme-convergence',
      blocks: BLOCKS,
      bytes: doc.length,
      loadMs,
      immediateSyntaxReadyFrames: immediate.syntaxReadyFrames,
      immediateHighlightInitiated: immediate.highlightInitiated,
      syntaxReadyFramesDuringLoad: loaded.syntaxReadyFrames,
      highlightInitiatedDuringLoad: loaded.highlightInitiated,
      syntaxReadyFramesInQuietWindow: settled.syntaxReadyFrames,
      highlightInitiatedInQuietWindow: settled.highlightInitiated,
      quietMs: QUIET_MS,
      confirmMs: CONFIRM_MS,
      syntaxReadyWaitMs: SYNTAX_READY_WAIT_MS,
      syntaxReadySettleMs: SYNTAX_READY_SETTLE_MS,
      loadavg,
      threshold: {
        loadCapMs: LOAD_CAP_MS,
        syntaxReadyFrameCap: SYNTAX_READY_FRAME_CAP,
        quietWindowFrames: 0,
      },
      judge: 'assert',
    })}`,
  )

  expect(
    settled.syntaxReadyFrames,
    `④ 红：静置 ${CONFIRM_MS}ms 内仍有 ${settled.syntaxReadyFrames} 个 syntaxReady 帧——装载后在自激空转（不收敛轮转）`,
  ).toBe(0)
})

/**
 * 一轮手动重调的快照：M1-103 按块构建计数器 ＋ 高亮发起次数 ＋ doc 长度。
 *
 * `getDecorationBuildStats()` 的 index＝**块序号**（不是 doc 偏移），null 是「桥未挂载
 * 或未 enable」的装置信号——不许当 0 次构建（bridge.ts:136-141）。
 */
async function roundSnapshot(page: import('@playwright/test').Page): Promise<{
  buildsEnabled: boolean
  totalBuilds: number
  maxPerBlock: number
  blocksBuilt: number
  highlightInitiated: number
  docLength: number
}> {
  return page.evaluate(() => {
    const bridge = window.__mdstudioTest
    const builds = bridge?.getDecorationBuildStats?.() ?? null
    const phases = bridge?.getBuildPhaseStats?.() ?? null
    return {
      buildsEnabled: builds != null,
      totalBuilds: builds?.total ?? -1,
      maxPerBlock: builds?.maxPerBlockSinceReset ?? -1,
      blocksBuilt: builds?.perBlock.filter((n) => n > 0).length ?? -1,
      highlightInitiated: phases?.highlightInitiatedBlocks ?? -1,
      docLength: bridge?.getMarkdown()?.length ?? -1,
    }
  })
}

/** 清零两个观测窗（保留开启态，幂等）。 */
async function resetRoundCounters(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate(() => {
    window.__mdstudioTest?.resetDecorationBuildStats?.()
    window.__mdstudioTest?.resetBuildPhaseStats?.()
  })
}

test('M1-99 ④：静置后手动重调——稳态重算轮数 ≤2、已缓存块重调增量 = 0', async ({ page }) => {
  test.setTimeout(300_000)

  const loadavg = (await import('node:fs')).readFileSync('/proc/loadavg', 'utf8').trim()

  await openApp(page)
  await requireBridge(page)

  // 装置自证：两个计数面都必须挂着（null＝桥/计数面没挂上，后面的读数不作数）
  const enabled = await page.evaluate(() => ({
    builds: window.__mdstudioTest?.getDecorationBuildStats?.() != null,
    phases: window.__mdstudioTest?.getBuildPhaseStats?.() != null,
  }))
  expect(
    enabled.builds,
    '装置红：getDecorationBuildStats() 返回 null（M1-103 计数面未挂载/未 enable）',
  ).toBe(true)
  expect(enabled.phases, '装置红：getBuildPhaseStats() 返回 null（阶段计时面未挂载）').toBe(true)

  const doc = docOf(BLOCKS)
  const t0 = Date.now()
  await page.evaluate(
    ([text, fileName]) => window.__mdstudioTest?.loadMarkdown(text, fileName),
    [doc, 'qa-m1-99-extreme-rounds.md'] as const,
  )
  const loadMs = Date.now() - t0

  const loaded = await roundSnapshot(page)
  expect(
    loaded.docLength,
    `装置红：doc ${loaded.docLength} ≠ 输入 ${doc.length}（量到的不是这份文档）`,
  ).toBe(doc.length)
  // 装置自证：「已缓存块」的前提是装载期真发起过高亮（0 次＝没有缓存条目，零增量无从谈起）
  expect(
    loaded.highlightInitiated,
    '装置红：装载期高亮发起数 0——视口块没进过高亮缓存，后面的「缓存命中零重调」是空命题',
  ).toBeGreaterThanOrEqual(1)

  // 静置：让装载首发批沉淀（与首腿同口径）
  await page.waitForTimeout(QUIET_MS)

  // 聚焦编辑器：点**首行文本**（视口顶部的真实可见行）。不能用 `.cm-content` 中心——
  // 5,000 块时 Playwright 会把那个巨型元素滚进视口中央，视口直接跳到文档中部。
  await page.locator('.cm-line').first().click()

  // ── 第一轮（专判①）：reset → Ctrl+End 手动重调 → 收敛后取快照 ────────────────
  await resetRoundCounters(page)
  await page.keyboard.press('Control+End')
  await page.waitForTimeout(ROUND_SETTLE_MS)
  const roundEnd = await roundSnapshot(page)

  // M1-103 限制①：观测窗内不得有 doc 变更（块序号漂移会让 perBlock 串块）
  expect(
    roundEnd.docLength,
    '装置红：Ctrl+End 窗内 doc 长度变了（块序号漂移，perBlock 读数不作判据）',
  ).toBe(doc.length)
  // 装置非空：这一轮必须真建过块，否则「轮数 ≤2」是空产出（b399）
  expect(
    roundEnd.totalBuilds,
    '装置红：Ctrl+End 轮块构建数 0——这轮重算没发生，轮数读数会变成假绿',
  ).toBeGreaterThanOrEqual(1)

  // ── 第二轮（专判②）：reset → 真实键入 1 个字符触发一轮重算 → 增量必须 0 ───────
  // 为什么不是 Ctrl+Home 回移：实测切片仓仍留着文首切片，回移是纯缓存命中、**零块构建**
  // （stdout 读数 totalBuilds=0），那样的「零增量」是空产出。改成在文末空段落里键入
  // 1 个字符：走真实输入路径、触发 doc 变更帧的视口重算，而插入点在文末空段落里，
  // **不新增块**（块序号不漂，M1-103 限制①仍成立），文末视口块保持缓存命中。
  await resetRoundCounters(page)
  const typed = 'x'
  await page.keyboard.type(typed)
  await page.waitForTimeout(ROUND_SETTLE_MS)
  const roundHome = await roundSnapshot(page)

  expect(
    roundHome.docLength,
    `装置红：键入窗内 doc 长度 ${roundHome.docLength} ≠ ${doc.length + typed.length}（不是「恰好键入 1 字符」这一轮）`,
  ).toBe(doc.length + typed.length)

  console.log(
    `QA-READOUT ${JSON.stringify({
      spec: 'm1-99-extreme-convergence-rounds',
      blocks: BLOCKS,
      bytes: doc.length,
      loadMs,
      highlightInitiatedDuringLoad: loaded.highlightInitiated,
      roundEnd: {
        totalBuilds: roundEnd.totalBuilds,
        blocksBuilt: roundEnd.blocksBuilt,
        maxPerBlock: roundEnd.maxPerBlock,
        highlightInitiated: roundEnd.highlightInitiated,
      },
      roundTyped: {
        totalBuilds: roundHome.totalBuilds,
        blocksBuilt: roundHome.blocksBuilt,
        maxPerBlock: roundHome.maxPerBlock,
        highlightInitiated: roundHome.highlightInitiated,
      },
      quietMs: QUIET_MS,
      roundSettleMs: ROUND_SETTLE_MS,
      loadavg,
      threshold: {
        maxReconstructRounds: MAX_RECONSTRUCT_ROUNDS,
        retriggerIncrement: 0,
      },
      judge: 'assert',
    })}`,
  )

  // 专判①：稳态重算轮数 ≤2（端到端口径＝单块构建次数上界）
  expect(
    roundEnd.maxPerBlock,
    `专判① 红：单块稳态重算轮数 ${roundEnd.maxPerBlock} > ${MAX_RECONSTRUCT_ROUNDS}（Ctrl+End 一轮内同块被反复重建）`,
  ).toBeLessThanOrEqual(MAX_RECONSTRUCT_ROUNDS)

  // 装置非空：回移轮必须真建过块，否则「零增量」是空产出
  expect(
    roundHome.totalBuilds,
    '装置红：键入一轮没触发任何块构建——没有重算，零增量不算证据',
  ).toBeGreaterThanOrEqual(1)

  // 专判②：静默窗后手动重调一轮，已缓存块的高亮重调增量必须 0
  expect(
    roundHome.highlightInitiated,
    `专判② 红：手动重调一轮后高亮重调增量 ${roundHome.highlightInitiated} ≠ 0（重算变成了重调）`,
  ).toBe(0)
})
