import { expect, test, type Page } from '@playwright/test'
import { assertNoPageError, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-40 空行垂直节奏（QA 审定入库——草稿 Host 落，QA 按票面 + Chief 必钉清单补齐后提交）。
 *
 * 票面验收（docs/tickets/m0-40-blank-line-vertical-rhythm.md）：
 *  - 空行 computed height ≈ 12px（--md-blank-line-height）、正文行仍 ≈27.2px、H1/H2 不动；
 *  - 光标落空行行高不跳：真实鼠标点击 + 上下方向键进出（票面认定最险的一条）、点击定位正确、跨空行选区完好；
 *  - 空行打字变回正文高（≈27.2）、撤销回 12px（高度迁移双向往返）；
 *  - 代码块内空行高度不变（≈23.8，0.9em 自然高）、表格行零命中（排除项钉）；
 *  - 不动清单零漂移（--md-line-height、标题 padding、block gap 的既有钉在各自文件，不在此重复）。
 *
 * **测量时机（Chief 2026-11-14 警示，勿回退成固定 sleep）**：CM6 的装饰/measure 异步落，
 * Host 首跑按键后只等 150ms 就量到 27.19 旧值。本文件所有量高都先走 `awaitStableHeight`
 * （双 rAF 两次读数相等）或 `awaitHeightNear`（等到期望值进入容差），不用固定短 sleep。
 *
 * **DOM 行表 ≠ 文档行号（QA 2026-11-14 dump，/tmp/m040-dump.mjs；断言按行表取 .cm-line）**：
 * 围栏行折叠后仍是 .cm-line（--fence--collapsed，自然高 16px）；表格三行源码被 block widget
 * （.md-widget--table，.cm-content 直接子元素、**不占 .cm-line**）替换，其后的行整体前移 3。
 * 本 DOC（19 文档行）的 .cm-line 序号表：0 H1(91.2)、1/3/5/11/12/14 空(12)、2/4/13 段落(27.2)、
 * 6 围栏开(16)、7/9 代码行(34.3)、8 块内空行(23.8)、10 围栏闭(16)、[表格 widget ≈73.4 无行]、15 H2。
 *
 * 实现侧（Host `99ce7af`）已用 vite dev + Playwright 探针自检同口径数字：
 * 空行 27.2→12、代码块内空行 23.8 不变（0.9em 自然高）、非空行高度集合零漂移。
 * 规则同时压 height 与 line-height——「零命中」用 line-height ≠ 12 作信号。
 *
 * 视觉存证（票面验收④）：首屏截图 /tmp/m0-40-blank-line-rhythm.png（同 m0-35 口径：
 * /tmp 稳定路径 + 报告附件，test-results 会被下一轮全量跑清空）。中文截图不出现
 * 「豆腐块」需 CJK 字体旁路——配方见 m0-35-active-table-visual.spec.ts 头注释与
 * tests/e2e/README.md；不设 CJK 时断言仍全绿（计算样式与字形无关）。
 */

// 文档行号（0 基，**≠ .cm-line 序号**，取行请对照头注释行表）：
// 1/3/5/11/15/17 空行；2/4/16 段落；0 H1、18 H2；6-10 代码块（8 为块内空行）；12-14 表格源码行。
const DOC = [
  '# 标题',
  '',
  '段落一',
  '',
  '段落二',
  '',
  '```js',
  'const a = 1',
  '',
  'const b = 2',
  '```',
  '',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '段落三',
  '',
  '## 二级标题',
].join('\n')

async function lineHeight(page: Page, index: number): Promise<number> {
  return page.evaluate((i) => {
    const el = document.querySelectorAll<HTMLElement>('.cm-line')[i]
    if (!el) throw new Error(`no .cm-line #${i}`)
    return parseFloat(getComputedStyle(el).height)
  }, index)
}

/**
 * 正文行高的运行时期望值：根上 `--md-font-size` × `--md-line-height` 现算，不写死绝对值。
 *
 * 出处（Chief 2026-11-27 甲案裁定，随 M1-216 记账）：M1-216 把行距从 1.7 改成 1.8
 * （16×1.7＝27.2 → 16×1.8＝28.8）后，本 spec 三处 27.2 与 26..28.5 区间集体过期，直到
 * 0.32.0 出包门前跑全量 e2e 才暴露。token 定义见 `themes/light.css:11-12`（dark.css 同值）。
 * 浏览器把 line-height 量化到 1/64 px（28.8 实测 28.796875），故容差按 ±0.05 取。
 */
const BODY_HEIGHT_TOL = 0.05

async function bodyLineHeight(page: Page): Promise<number> {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const rawFontSize = root.getPropertyValue('--md-font-size')
    const rawLineHeight = root.getPropertyValue('--md-line-height').trim()
    const fontSize = parseFloat(rawFontSize)
    const factor = parseFloat(rawLineHeight)
    if (!Number.isFinite(fontSize) || !Number.isFinite(factor)) {
      throw new Error(
        `根上取不到正文尺寸 token：--md-font-size="${rawFontSize}" --md-line-height="${rawLineHeight}"`,
      )
    }
    // --md-line-height 是无单位倍数（1.8）；万一将来给 px，值本身即行高
    return rawLineHeight.endsWith('px') ? factor : fontSize * factor
  })
}

/** 正文行高断言：|实测 − 期望| ≤ ±0.05，失败信息里带期望、实测与 token 来源。 */
function expectBodyHeight(actual: number, expected: number, label: string): void {
  expect(
    Math.abs(actual - expected),
    `${label}行高应≈正文（期望 ${expected}＝--md-font-size×--md-line-height，实测 ${actual}）`,
  ).toBeLessThanOrEqual(BODY_HEIGHT_TOL)
}

async function lineClass(page: Page, index: number): Promise<string> {
  return page.evaluate((i) => {
    const el = document.querySelectorAll<HTMLElement>('.cm-line')[i]
    if (!el) throw new Error(`no .cm-line #${i}`)
    return el.className
  }, index)
}

/** 读任意 computed 样式（排除项用 line-height 作「规则零命中」信号）。 */
async function lineStyle(page: Page, index: number, prop: string): Promise<string> {
  return page.evaluate(
    ({ i, prop }) => {
      const el = document.querySelectorAll<HTMLElement>('.cm-line')[i]
      if (!el) throw new Error(`no .cm-line #${i}`)
      return getComputedStyle(el).getPropertyValue(prop)
    },
    { i: index, prop },
  )
}

/**
 * 等某行高度稳定（双 rAF 两次读数相等）再交给调用方去量——CM6 measure 异步落，
 * 固定短 sleep 会量到旧值（Host 首跑 150ms 事故，Chief 2026-11-14 警示）。
 */
async function awaitStableHeight(page: Page, index: number): Promise<void> {
  await page.waitForFunction(
    (i) => {
      const read = () => {
        const el = document.querySelectorAll<HTMLElement>('.cm-line')[i]
        return el ? parseFloat(getComputedStyle(el).height) : null
      }
      return new Promise<number | null>((resolve) => {
        requestAnimationFrame(() => {
          const a = read()
          requestAnimationFrame(() => {
            const b = read()
            resolve(a != null && a === b ? a : null)
          })
        })
      })
    },
    index,
    { timeout: 5_000 },
  )
}

/** 等某行高度进入 [expected−tol, expected+tol]（打字/撤销这类高度迁移用）。 */
async function awaitHeightNear(
  page: Page,
  index: number,
  expected: number,
  tol = 1,
): Promise<void> {
  await page.waitForFunction(
    ({ i, expected, tol }) => {
      const el = document.querySelectorAll<HTMLElement>('.cm-line')[i]
      if (!el) return false
      return Math.abs(parseFloat(getComputedStyle(el).height) - expected) <= tol
    },
    { i: index, expected, tol },
    { timeout: 5_000 },
  )
}

/** 光标锚点落在第几行（原生 selection，CM6 不画背景 rect 时也成立）。 */
async function anchoredLine(page: Page): Promise<number> {
  return page.evaluate(() => {
    const node = window.getSelection()?.anchorNode ?? null
    return Array.from(document.querySelectorAll('.cm-line')).findIndex(
      (l) => l === node || l.contains(node),
    )
  })
}

/** 光标焦点落在第几行（选区有方向，anchor ≠ focus 时用）。 */
async function focusLine(page: Page): Promise<number> {
  return page.evaluate(() => {
    const node = window.getSelection()?.focusNode ?? null
    return Array.from(document.querySelectorAll('.cm-line')).findIndex(
      (l) => l === node || l.contains(node),
    )
  })
}

test.describe('M0-40 空行垂直节奏（27.2px → 12px）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1200 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm0-40-rhythm.md')
    await assertNoPageError(page, 'm0-40 load')
  })

  test('空行 computed height ≈12px，正文行仍 ≈27.2px，H1/H2 不动（附截图）', async ({ page }, testInfo) => {
    await awaitStableHeight(page, 1)
    // 空行按 DOM 行表取：1/3/5/11/12/14（12 是表格 widget 之后的空行，不是文档行 15）
    for (const i of [1, 3, 5, 11, 12, 14]) {
      const h = await lineHeight(page, i)
      expect(h, `blank line ${i}`).toBeGreaterThanOrEqual(11)
      expect(h, `blank line ${i}`).toBeLessThanOrEqual(13)
    }
    // 正文行高：运行时读根 token 现算（--md-font-size 16px × --md-line-height 1.8），容差 ±0.05。
    // 不再写死 27.2——M1-216 把行距改成 1.8 后就过期了（Chief 2026-11-27 甲案）。
    const bodyH = await bodyLineHeight(page)
    expectBodyHeight(await lineHeight(page, 2), bodyH, '段落一（.cm-line 2）')
    expectBodyHeight(await lineHeight(page, 4), bodyH, '段落二（.cm-line 4）')
    expectBodyHeight(await lineHeight(page, 13), bodyH, '表格之后段落三（.cm-line 13）')
    // 标题不在本票动清单里：H1、H2 都明显高于**正文实测值**（票面「不许动」钉）
    expect(await lineHeight(page, 0), 'H1 高于正文').toBeGreaterThan(bodyH)
    expect(await lineHeight(page, 15), 'H2 高于正文').toBeGreaterThan(bodyH)

    // 视觉存证：首屏一图看清——空行收紧、代码块内部与表格未误伤。
    await page.screenshot({ path: '/tmp/m0-40-blank-line-rhythm.png' })
    await testInfo.attach('m0-40-blank-line-rhythm', {
      path: '/tmp/m0-40-blank-line-rhythm.png',
    })
  })

  test('光标落空行：行高不跳、点击定位正确', async ({ page }) => {
    await page.locator('.cm-line').nth(1).click()
    // 不跳高：点击前后都是 12px（实现侧 stash A/B 实测 12→12）；先等稳再量
    await awaitStableHeight(page, 1)
    const h = await lineHeight(page, 1)
    expect(h).toBeGreaterThanOrEqual(11)
    expect(h).toBeLessThanOrEqual(13)
    // 定位：原生 selection 锚点落进被点行。
    // 注意 CM6 用原生选区绘制，.cm-selectionBackground 计数可为 0，别用背景 rect 判。
    expect(await anchoredLine(page)).toBe(1)
  })

  test('上下方向键进出空行：行高不跳（Chief 必钉）', async ({ page }) => {
    await page.locator('.cm-line').nth(2).click() // 段落一（点击落行尾，dump 实证 anchorOffset=3）
    expect(await anchoredLine(page)).toBe(2)
    await awaitStableHeight(page, 1)
    // ↑ 进入上方空行 1：仍 12px，光标真进去了
    await page.keyboard.press('ArrowUp')
    await awaitStableHeight(page, 1)
    expect(await anchoredLine(page)).toBe(1)
    expect(await lineHeight(page, 1)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 1)).toBeLessThanOrEqual(13)
    // ↓ 离开回段落一，空行保持 12px
    await page.keyboard.press('ArrowDown')
    await awaitStableHeight(page, 1)
    expect(await anchoredLine(page)).toBe(2)
    expect(await lineHeight(page, 1)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 1)).toBeLessThanOrEqual(13)
    // 再从下方进入空行 3、退出——两个方向都覆盖
    await page.keyboard.press('ArrowDown')
    await awaitStableHeight(page, 3)
    expect(await anchoredLine(page)).toBe(3)
    expect(await lineHeight(page, 3)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 3)).toBeLessThanOrEqual(13)
    await page.keyboard.press('ArrowUp')
    await awaitStableHeight(page, 3)
    expect(await lineHeight(page, 3)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 3)).toBeLessThanOrEqual(13)
  })

  test('跨空行选区完好，空行保持 12px', async ({ page }) => {
    await page.locator('.cm-line').nth(2).click() // 段落一（点击落行尾）
    expect(await anchoredLine(page)).toBe(2)
    await page.keyboard.press('Shift+ArrowDown')
    await page.keyboard.press('Shift+ArrowDown') // 越过空行 3 进入段落二
    // 锚点在段落一行尾，toString 从锚点之后开始（dump 实测 "\n\n段落二"）——「段落一」不进
    // 选区文本是点击落点的几何事实、不是回归；跨空行用 anchor/focus 行号钉，文本只钉尾行。
    expect(await anchoredLine(page)).toBe(2)
    expect(await focusLine(page)).toBe(4)
    const selText = await page.evaluate(() => window.getSelection()?.toString() ?? '')
    expect(selText).toContain('段落二')
    await awaitStableHeight(page, 3)
    expect(await lineHeight(page, 3)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 3)).toBeLessThanOrEqual(13)
  })

  test('空行打字变回正文高、撤销回 12px（高度迁移往返，Chief 必钉）', async ({ page }) => {
    await page.locator('.cm-line').nth(3).click()
    await awaitStableHeight(page, 3)
    expect(await lineHeight(page, 3)).toBeLessThanOrEqual(13) // 点击后仍是 12px 再动手
    // 打一个字符（单步 undo，两字可能被合并或拆步）：空行 → 正文行（期望值由根 token 现算）
    const bodyH = await bodyLineHeight(page)
    await page.keyboard.type('x')
    await awaitHeightNear(page, 3, bodyH, 0.2)
    // 区间＝正文期望 ±0.2（原 26..28.5 是 1.7 行距时代写死的，同批改掉）
    const typedH = await lineHeight(page, 3)
    expect(
      Math.abs(typedH - bodyH),
      `空行打字后行高 ${typedH} 应落在正文期望 ${bodyH} ±0.2`,
    ).toBeLessThanOrEqual(0.2)
    // 撤销：回空行，规则重新命中，回 12px
    await page.keyboard.press('Control+z')
    await awaitHeightNear(page, 3, 12)
    expect(await lineHeight(page, 3)).toBeGreaterThanOrEqual(11)
    expect(await lineHeight(page, 3)).toBeLessThanOrEqual(13)
    expect(await lineClass(page, 3)).not.toContain('cm-md-code-block')
  })

  test('排除项：代码块内空行不被压扁，折叠围栏行与表格零命中', async ({ page }) => {
    await awaitStableHeight(page, 8)
    // 代码块行挂 cm-md-code-block 基类（排除生效的前提）
    expect(await lineClass(page, 8)).toContain('cm-md-code-block')
    // 块内空行 line 8：保持代码行自然高（0.9em ≈ 23.79px），不得落到 12
    const codeBlank = await lineHeight(page, 8)
    expect(codeBlank).toBeGreaterThanOrEqual(22)
    expect(codeBlank).toBeLessThanOrEqual(26)
    // 规则同时压 height 与 line-height 到 12px——line-height ≠ 12 即未命中
    expect(parseFloat(await lineStyle(page, 8, 'line-height'))).toBeGreaterThan(16)
    // 折叠围栏行（.cm-line 6/10，自然高 16）：行内有 widget 子元素、br 非仅子，结构上不命中
    expect(await lineHeight(page, 6)).toBeGreaterThan(12.5)
    expect(await lineHeight(page, 10)).toBeGreaterThan(12.5)
    // 表格：非活动态三行源码被 block widget 替换（不是 .cm-line，没有行可量）；
    // 活动 | 源码行恒含 | 结构上不命中（GFM 空行断表）。钉 widget 本体未被压扁（实测 ≈73.4）。
    const table = page.locator('.md-widget--table')
    await expect(table).toHaveCount(1)
    const tableH = await table.evaluate((el) => el.getBoundingClientRect().height)
    expect(tableH, '表格 widget 保持满高').toBeGreaterThan(16)
  })
})
