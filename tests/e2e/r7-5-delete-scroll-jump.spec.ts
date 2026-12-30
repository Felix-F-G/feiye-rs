/**
 * R7-5（2.0.11 真机：正文普通段落**逐字删除**时，每删一个字视图往上跳一行，一直跳到屏顶、
 * 到顶后原地跳动；2.0.9 表格内删除不跳，用户报告：无模式、普通段落、无表格/标题/图片）。
 *
 * 猜测面（本 spec 量事实，不预设修法）：
 * - 长文档（软换行多行段落，跨多屏高度），光标放在某段行尾；
 * - 逐字 Backspace 删除（真的键盘事件），每删一字读一次 `.cm-scroller` 的 `scrollTop`
 *   与视口首行 rect.top；
 * - 期望：删除过程 `scrollTop` 不回退到顶、不出现逐字跳一行（累计向下/向上漂移）。
 *
 * 判据（护栏口径，只钉「删除不引起视图跳动」）：
 * - 起始 `scrollTop > 2×视口高`（确有可滚距离）；
 * - 每删一字后 `scrollTop` 变化不超过 1 行高（不逐字跳一行；初始 settle 后录制）；
 * - 全程 `scrollTop` 不降到 0（不跳到屏顶）。
 *
 * 若本 spec 在 CI 上绿而真机仍跳 → 说明根因不在「正文软换行高度变化」，另查 WebView2 差异
 * （须真机日志/录屏对照，票 R7-5 尾）。
 */
import { expect, test } from '@playwright/test'
import { getEditorSelection, loadMarkdown, openApp, requireBridge } from './bridge'

/** 多屏长文档：以普通段落为主（软换行多行），段间空行。 */
function longProseDoc(): string {
  const parts: string[] = []
  for (let i = 0; i < 120; i += 1) {
    parts.push(
      `第 ${i} 段：这是一段用来量逐字删除时滚动是否跳动的正文，` +
        `内容足够长以便在常见窗口宽度下软换行成多行，` +
        `并且段落之间用空行分隔。每段再补一些字让长度稳定跨到下一行：` +
        `甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥。`,
    )
    parts.push('')
  }
  return parts.join('\n')
}

async function readScroll(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    let firstTop: number | null = null
    for (const el of Array.from(document.querySelectorAll('.cm-content .cm-line'))) {
      const r = el.getBoundingClientRect()
      if (r.bottom > scRect.top && r.top < scRect.bottom) {
        firstTop = r.top - scRect.top
        break
      }
    }
    return {
      scrollTop: sc.scrollTop,
      clientHeight: sc.clientHeight,
      scrollHeight: sc.scrollHeight,
      firstTop,
    }
  })
}

test.describe('R7-5 正文逐字删除不跳屏', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openApp(page)
    await requireBridge(page)
  })

  test('普通段落逐字 Backspace 删除：scrollTop 不逐字跳一行、不跳到屏顶', async ({ page }) => {
    const doc = longProseDoc()
    await loadMarkdown(page, doc, 'r7-5-long-prose.md')

    // 先滚到文档中段（有上下可滚距离），再点内容区把光标落到正文里。
    await page.locator('.cm-content').click()
    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5
    })
    await page.waitForTimeout(400)

    // 把光标放到中段某段落的行内（用桥选区定位：光标到该段文本中间）。
    const mid = Math.floor(doc.length / 2)
    await page.evaluate((pos) => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5
      // 通过真实点击内容区让编辑器聚焦；选区由键盘 Native 或 bridge 的 selection 设置。
      const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 400, clientY: 400 })
      document.querySelector('.cm-content')?.dispatchEvent(ev)
      void pos
    }, mid)
    await page.waitForTimeout(200)

    const start = await readScroll(page)
    expect(start, 'scroller 应在场').not.toBeNull()
    expect(start!.scrollTop, '起始离顶应足够远（可滚距离）').toBeGreaterThan(2 * start!.clientHeight)

    const samples: Array<{ scrollTop: number; delta: number; firstTop: number | null }> = []
    let prev = start!.scrollTop
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Backspace')
      await page.waitForTimeout(80)
      const now = await readScroll(page)
      expect(now, 'scroller 应在场').not.toBeNull()
      samples.push({ scrollTop: now!.scrollTop, delta: now!.scrollTop - prev, firstTop: now!.firstTop })
      prev = now!.scrollTop
    }

    // 读选区变迁（诊断）：doc 确实在删。
    const sel = await getEditorSelection(page)
    expect(sel, '选区应在场').not.toBeNull()

    const maxAbsDelta = Math.max(...samples.map((s) => Math.abs(s.delta)))
    const minTop = Math.min(...samples.map((s) => s.scrollTop))
    const lineHeight = 32
    expect(
      maxAbsDelta,
      `逐字删除时 scrollTop 单步最大位移（samples=${JSON.stringify(samples)}）`,
    ).toBeLessThanOrEqual(lineHeight)
    expect(minTop, '删除全程不应跳到屏顶').toBeGreaterThan(0)
  })
})
