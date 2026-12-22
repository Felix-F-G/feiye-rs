/**
 * M1-161 表格估高 × 实测对账 e2e 腿（Widgets 出稿 /tmp，QA 审后定稿并入库）。
 *
 * 判据（票面：Chief 2026-11-22 差分式定案，k≥2 整组）：同一夹具 0→3 个 `<br>`，
 * |Δ实测 − 3×行盒| ≤ **0.5 行盒**；不设绝对值门、不设 env 覆写。
 *
 * ## 两腿分工与这条腿的真实牙口（不许写强主张）
 *
 * Δ估高＝k×行盒由**单测腿**精确钉死（`registry.test.ts` 差分③：0→3 恰 3 行盒、
 * padding 项不随 br 走）。**本腿量的是 Δ实测**，读不到估高本体：CM6 的
 * `WidgetType.estimatedHeight` 只用于测量前的 HeightMap，真 DOM 一测量就换成真值，
 * 页面上没有稳定的估高读数（widget 实例不在测试桥暴露面）。
 * 所以本腿钉的是「**3 个 `<br>` 在 cell 内恰等于 3 个正文行盒**」这一**单位假设**——
 * 估高公式用的是正文行盒，若 cell 实际行高与它不一致，这里会红（单位错），这是真牙口；
 * 它**抓不到**「padding 项跟着 br 走」这类估高侧算错（那是单测腿）。
 *
 * ## 覆盖路：行内 html `<br>`（GFM 表格 cell 里不存在 mdast `break`）
 *
 * 实测（2026-11-22，`remark-parse`＋`remark-gfm` 探针，cwd＝`packages/markdown-core`）：
 * - `| r1 | r2<br>l1<br>l2<br>l3 |` → cell 子节点 `text,html,text,html,…`，**无 `break`**；
 * - 行尾反斜杠 `| r1 | r2\` → cell 文本原样是字面 `r2\`（后面没有管道，不构成转义，也不是硬换行）；
 * - 行尾双空格 → 被 cell 解析裁掉，仍是 `text "r2"`。
 * 根因：**GFM 管道表一行就是一个 `<tr>`，cell 内容不允许跨行**，故 cell 内不可能出现
 * `break` 节点；`break` 渲染路（`inline.ts:72-73`）与行内 html 路（`:88-92`）的覆盖分工是：
 * 本腿走 html 路，`break` 路由单测腿夹具覆盖。
 *
 * ## 线性化与夹具
 *
 * 每个 br 后必跟文本（`<br>l1`），排除浏览器对「行尾连续 br」的空行盒折减
 * （`x<br><br><br>` 的尾部空行盒数与 br 数不等，夹具不踩这个坑）。
 * 表格紧跟在标题后（首屏内，CM6 虚拟化不裁）；尾部 40 段把内容撑过视口
 * （短文档 `.cm-content` 被 flex 拉满视口，高度增量读不出——m1-146 实证教训）。
 *
 * ## 自证
 *
 * 本腿红不起来「接回旧算法」那种红——判别力在单测腿。本腿的自证＝**夹具对照**：
 * 0→3 的 Δ实测必须显著大于 0（>2 行盒），否则是夹具失效的假绿。
 *
 * 跑法（显式 spec、先持锁；e2e 单跑道；他人跑批窗内禁跑）：
 *   bash tests/e2e/lock.sh acquire QA-m1-161-br-<pid>
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts tests/e2e/m1-161-table-br-reconcile.spec.ts
 */
import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, loadMarkdown, openApp } from './bridge'

/** 整组步长（Chief 令：k≥2，单步不进判据）。 */
const BR_COUNT = 3

/** 容差（行盒）。Chief 2026-11-22 已批 0.5：1 行盒会把单位错整个放过去。 */
const TOLERANCE_BOXES = 0.5

/**
 * 3 行 2 列表（表头＋2 数据行），紧跟标题（首屏内）；r2c1 放 nb 个 `<br>`（每个 br 后跟
 * 文本，线性化）；尾部 40 段把内容撑过视口。
 */
function tableDoc(nb: number): string {
  const brs = Array.from({ length: nb }, (_, i) => `<br>l${i + 1}`).join('')
  return [
    '# 对账表',
    '',
    '| a | b |',
    '| - | - |',
    '| r1c0 | r1c1 |',
    `| r2c0 | r2c1${brs} |`,
    '',
    ...Array.from({ length: 40 }, (_, i) => `后续段落 ${i + 1}，把整篇内容撑过视口高度。`),
    '',
  ].join('\n')
}

/** 表格 widget 内 `<table>` 元素的 border-box 高（padding/border 两夹具同值，Δ 中抵消）。 */
async function tableElHeight(page: Page): Promise<number> {
  const tile = page.locator('.cm-content .md-widget[data-md-widget="table"][data-md-widget-block]')
  await expect(tile).toHaveCount(1)
  return tile.locator('table').evaluate((el) => el.getBoundingClientRect().height)
}

/** 诊断：cell 的计算行高（估高公式用的是正文行盒，这里量 cell 实高做对照）。 */
async function cellLineHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const td = document.querySelector('.cm-content .md-widget[data-md-widget="table"] table td')
    if (td == null) return 0
    const lh = Number.parseFloat(getComputedStyle(td).lineHeight)
    return Number.isFinite(lh) ? lh : 0
  })
}

/**
 * 行盒自校准：跳过含 `.md-widget` 的行，对余下非空行取高度**中位数**（偶数长取
 * s[n/2-1] 与 s[n/2] 的均值，禁手算——报告偶数中位数手算取错过位置的教训）。
 * 与 m1-162 腿同口径，不跨环境写死 px。
 */
async function calibrateLineBox(page: Page): Promise<number> {
  return page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll('.cm-content .cm-line')) as HTMLElement[]
    const heights = lines
      .filter((el) => el.querySelector('.md-widget') == null && (el.textContent ?? '').trim().length > 0)
      .map((el) => el.getBoundingClientRect().height)
      .filter((h) => Number.isFinite(h) && h > 0)
      .sort((a, b) => a - b)
    const mid = Math.floor(heights.length / 2)
    return heights.length % 2 === 0 ? (heights[mid - 1]! + heights[mid]!) / 2 : heights[mid]!
  })
}

test('M1-161 对账：cell 内 <br> 0→3，|Δ实测 − 3×行盒| ≤ 0.5 行盒', async ({ page }) => {
  await openApp(page)
  await loadMarkdown(page, tableDoc(0))
  const base = await tableElHeight(page)
  await loadMarkdown(page, tableDoc(BR_COUNT))
  const withBr = await tableElHeight(page)

  const delta = withBr - base
  const lineBox = await calibrateLineBox(page)
  const cellLh = await cellLineHeight(page)
  const readout = {
    base: Number(base.toFixed(3)),
    withBr: Number(withBr.toFixed(3)),
    delta: Number(delta.toFixed(3)),
    perBr: Number((delta / BR_COUNT).toFixed(3)),
    lineBoxPx: Number(lineBox.toFixed(4)),
    cellLineHeightPx: Number(cellLh.toFixed(4)),
    estSumPx: Number((BR_COUNT * lineBox).toFixed(3)),
    deltaBoxes: Number((delta / lineBox).toFixed(3)),
  }
  console.log(`M1-161 READOUT ${JSON.stringify(readout)}`)
  // 每次跑必打实测，数值自己说话（Chief 令：门值量行盒，故同行带行盒像素）
  console.log(
    `M1-161_BR_DELTA_BOXES=${readout.deltaBoxes.toFixed(3)} M1-161_LINEBOX_PX=${readout.lineBoxPx.toFixed(4)} M1-161_CELL_LINEHEIGHT_PX=${readout.cellLineHeightPx.toFixed(4)}`,
  )

  expect(lineBox).toBeGreaterThan(0)
  // 夹具对照（防假绿）：Δ实测 必须显著大于 0——3 个 br 至少多出 2 个行盒的视觉高度
  expect(delta, `delta=${delta.toFixed(2)}px lineBox=${lineBox.toFixed(2)}px`).toBeGreaterThan(2 * lineBox)
  // 判据：Δ实测 与「3×行盒」的差 ≤ 0.5 行盒（估高单位＝正文行盒）
  expect(Math.abs(delta - BR_COUNT * lineBox), `delta=${delta.toFixed(2)}px 3×lineBox=${(BR_COUNT * lineBox).toFixed(2)}px`).toBeLessThanOrEqual(TOLERANCE_BOXES * lineBox)

  await assertNoPageError(page, 'M1-161 对账 0→3')
})
