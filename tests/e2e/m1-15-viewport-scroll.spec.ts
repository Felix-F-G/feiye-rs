import { expect, test } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-15 验收 4（e2e 腿）：视口化装饰——滚动到位渲染正确＋停帧稳定（「无闪白」量化）。
 *
 * 判据来源：
 * - 「停帧后视口首行 rect.top 漂移 ≤2px」：Chief 2026-11-15 认可的像素上限（亚像素
 *   舍入余量，不掩盖真位移）；QA 前基线（2026-11-15，prod 口径三遍往返，
 *   /tmp/qa-m1-15-scroll-baseline.json）实测现状停帧后视口内容 0 漂移。
 *   Core 确认像素判据在 jsdom 单测落不了（无布局，lineBlockAt().top 恒 0），归本腿。
 * - 量法教训（基线 v1→v2 实测，防重蹈）：行位置一律用文档坐标
 *   docY = rect.top − scrollerRect.top + scrollTop；「相对 .cm-content 顶的偏移」
 *   受虚拟化渲染窗口影响，不是文档坐标，不可用于跨遍比较。
 * - 量法教训 2（本 spec v1 首跑红点，2026-11-15 探针定性，/tmp/qa-m1-15-probe.log）：
 *   「DOM 序首行」≠「视口首行」——CM6 大跳后 DOM 保留远端锚行＋cm-gap 占位（探针实测：
 *   DOM 首行「标题 3」在视口上方 13374px，冷热皆然；健康 CM6 本就有 VP.Margin=1000
 *   的上外扩，@codemirror/view dist:6500），v1 的「DOM 序首行 rect.top ≥ 0」对健康
 *   编辑器结构性必红，非产品回归（失败截图＋探针 topEdge 双证视口顶边被真实渲染行
 *   覆盖、600ms 零漂移）。视口首行 = 第一个与 scroller 视口相交的 .cm-line；
 *   「无闪白」正量 = 顶边覆盖 + 视口内已渲染行数 ≥1。两读同 scrollTop，视口相对
 *   坐标即可判漂移；docY 留给跨 scrollTop 比较（上一条教训）。
 * - 视口化后风险面：未建窗滚入现建若改上方行高，会把视口内容顶下——「停帧稳定」
 *   正是该风险的直接断言（Core 方案承诺同 update 循环先建后画，本钉防退化）。
 */

/** 多窗大文档：500 标题段 ≈2200 行，沿途表格＋围栏代码块制造块级行高差。 */
function bigDoc(): string {
  const parts: string[] = []
  for (let i = 0; i < 500; i += 1) {
    parts.push(`## 标题 ${i}`)
    parts.push('')
    parts.push(`段落 ${i} 有 *强调* 与 **加粗** 和 \`code\` 与 [链接](https://e.example/${i})。`)
    parts.push('')
    if (i % 100 === 99) {
      parts.push(`| 列 A | 列 B |`, `| --- | --- |`, `| a${i} | b${i} |`, `| c${i} | d${i} |`, '')
      parts.push('```js', `const x${i} = ${i};`, '```', '')
    }
  }
  // 文末收尾：表格＋行内加粗段，保证滚到文末时视口同时含 widget 与行内渲染面。
  parts.push(`| 尾列 A | 尾列 B |`, `| --- | --- |`, `| 尾a | 尾b |`, '')
  parts.push('**尾部加粗收尾段**', '')
  return parts.join('\n')
}

/** 视口内首行：第一个与 scroller 视口相交的 .cm-line（量法教训 2：DOM 序首行在
 * cm-gap 占位下可以是视口上方数千 px 的远端锚行，不是视口首行）。 */
const viewportFirstLine = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    for (const el of Array.from(document.querySelectorAll('.cm-content .cm-line'))) {
      const r = el.getBoundingClientRect()
      if (r.bottom > scRect.top && r.top < scRect.bottom) {
        return { top: r.top - scRect.top, text: (el.textContent ?? '').slice(0, 24) }
      }
    }
    return null
  })

/** 无白屏量化：视口顶边（±2px 舍入容差）被某个已渲染 .cm-line 覆盖。 */
const topEdgeCovered = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return false
    const scTop = sc.getBoundingClientRect().top
    for (const el of Array.from(document.querySelectorAll('.cm-content .cm-line'))) {
      const r = el.getBoundingClientRect()
      if (r.top <= scTop + 2 && r.bottom >= scTop - 2) return true
    }
    return false
  })

test.describe('M1-15 视口化滚动（验收 4 e2e 腿）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('滚动到文末渲染正确：装饰齐全（widget 投影＋定界符隐藏），零错误态零 pageerror', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(String(e)))
    const doc = bigDoc()
    await loadMarkdown(page, doc, 'm1-15-scroll.md')

    const content = page.locator('.cm-content')
    await content.click()
    // 分步滚到文末：每步触发滚入现建，末步长等让滚入窗现建与 widget 挂载完成。
    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * 0.5
    })
    await page.waitForTimeout(200)
    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = sc.scrollHeight
    })
    await page.waitForTimeout(500)

    await expect(content.locator('.md-widget-error')).toHaveCount(0)
    // 文末表格已投影（widget 类不缺）；行内定界符已隐藏（hide/mark 面不缺）。
    await expect(content.locator('.md-table')).not.toHaveCount(0)
    await expect(content).not.toContainText('**尾部加粗收尾段**')
    await expect(content).toContainText('尾部加粗收尾段')
    expect(errors, 'pageerror 计数').toEqual([])
  })

  test('停帧稳定：25%/50%/75% 停住后视口首行 rect.top 漂移 ≤2px（无闪白量化）', async ({ page }) => {
    await loadMarkdown(page, bigDoc(), 'm1-15-scroll.md')
    const content = page.locator('.cm-content')
    await content.click()

    for (const frac of [0.25, 0.5, 0.75]) {
      await page.evaluate((f) => {
        const sc = document.querySelector('.cm-scroller')
        if (sc) sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * f
      }, frac)
      // 先等滚入现建与挂载沉淀，再取首读；两读间隔内若无异步重建，视口坐标应不动。
      await page.waitForTimeout(300)
      const a = await viewportFirstLine(page)
      await page.waitForTimeout(300)
      const b = await viewportFirstLine(page)
      expect(a, `frac=${frac} 视口内应有已渲染行`).not.toBeNull()
      expect(
        Math.abs((a?.top ?? 0) - (b?.top ?? 0)),
        `frac=${frac} 停帧后视口首行漂移 px（a=${JSON.stringify(a)} b=${JSON.stringify(b)}）`,
      ).toBeLessThanOrEqual(2)
      expect(await topEdgeCovered(page), `frac=${frac} 视口顶边应被真实渲染行覆盖（无白屏）`).toBe(true)
    }
    void content
  })
})
