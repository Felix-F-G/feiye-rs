import { expect, test, type Page } from '@playwright/test'
import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-10 表格下输入侧自动补空行（防粘连）——e2e 两钉（QA）。
 *
 * 票面 :27（e2e 钉归 QA）：紧贴表格末行下方输入正文后，该行为独立段落——
 * 断言不进表格 widget 的 `tbody td`。GFM 粘连语义下若无辅助，该行会被吸成
 * 单 cell tableRow（M1-2 `ecae186` remark/lezer 双探针实证，⑦-b 删表连删
 * 同因），届时「正文」出现在 widget 内 td、且 .cm-line 消失——两断言在特性
 * 失效时必红，不是恒绿装饰。
 *
 * 约束③（Lead 裁定）：一步 Ctrl+Z 回「表格末行、无空行」原态。单测钉的是
 * 同事务组合与分组凭据；本钉验**真实键序**（Enter 开行 + 连续两字符 type）
 * 下的撤销手感——CM history 对 filter 改写事务的分组若与设计不符，这里红。
 *
 * 输入路径 = 真实键序：点击 H1 行聚焦（表格三行源码被 block widget
 * `.md-widget--table` 替换、不占 .cm-line，无行可点——m0-40 dump 先例；
 * 表格必须留在文档末尾保住「紧贴」形状）→ Control+End 落表末行行尾 →
 * Enter 开新空行（该事务落点行 trim 非空、不触发辅助）→ keyboard.type
 * 打正文（首字符事务触发补行；第二字符落在已补的正文行、豁免穿过）。
 */

const TABLE_DOC = ['| a | b |', '|---|---|', '| 1 | 2 |'].join('\n')
// 表格上方带一个 H1：只为点击聚焦，不动「表格紧贴文档末尾」的验收形状。
const DOC = ['# 表格在前', '', TABLE_DOC].join('\n')

/** 真实键序走到「表末行下方已打出正文」：两钉共用。 */
async function typeBodyAfterTable(page: Page): Promise<void> {
  await page.locator('.cm-content .cm-line', { hasText: '表格在前' }).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('正文')
}

test.describe('M1-10 表格下自动补空行', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-10-blank-line.md')
  })

  test('表下输入正文：空行自动补入，正文成独立段落不进 tbody td', async ({ page }) => {
    await typeBodyAfterTable(page)

    // 补行生效：表格与正文之间恰好隔一个空行（无辅助时是「| 1 | 2 |\n正文」紧贴）。
    expect(await getMarkdown(page)).toBe(DOC + '\n\n正文')

    // 票面点名判据：正文不在表格 widget 的 tbody td 里（粘连即红）。
    await expect(page.locator('.cm-content table.md-table__grid')).not.toContainText('正文')

    // 独立段落：正文以 .cm-line 存在（widget 内是原生 table DOM、无 .cm-line，
    // 故粘连态本断言同样红）。恰 1 行，防正文被复制进多处。
    await expect(page.locator('.cm-content .cm-line').filter({ hasText: '正文' })).toHaveCount(1)
  })

  test('约束③：一步 Ctrl+Z 回「表格末行、无空行」原态', async ({ page }) => {
    await typeBodyAfterTable(page)
    expect(await getMarkdown(page)).toBe(DOC + '\n\n正文')

    // 一步撤销：空行 + 正文同组消失，回到输入前原态（表末行、无空行）。
    // 撤两步才干净 = 分组断成两段，真机手感不达标，本钉必红。
    await page.keyboard.press('Control+z')
    expect(await getMarkdown(page)).toBe(DOC)

    // 撤销后渲染面同步：正文行零残留。不拿 widget 断言——undo 后光标落回表格
    // 下方紧贴空行，按活动判定的段粒度口径（M1-5 gs-mark 同源教训）表格处于
    // 源码态，.md-widget--table 本就不在 DOM，查它会恒红而非抓回归。
    await expect(page.locator('.cm-content .cm-line').filter({ hasText: '正文' })).toHaveCount(0)
  })
})
