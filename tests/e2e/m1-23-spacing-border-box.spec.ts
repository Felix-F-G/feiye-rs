/**
 * M1-23 px 断言新口径——几何层（widget↔line）+ 行为层（QA 写区，普通回归钉）。
 *
 * 口径来源（Chief 2026-11-15 定死，票 docs/tickets/m1-23-hit-region-offset.md:109）：
 * 「QA px 断言两层：① 几何层——间距全部体现在 padding 上，相邻 rect 间距固定为 0，
 * line↔line 与 widget↔line 两种相邻都要断言，数值 computed 读取：tight 0 / loose 4 /
 * block widget 16；② 行为层——点击每块视觉中心后行差全 0（本票主判据，不变）。」
 * line↔line 半边在 m1-17-list-loose.spec.ts（同日按本口径二改）；本文件补 widget↔line
 * 半边 + 行为层。
 *
 * 机理背景：块间距旧走 margin（494d2cd 前），CM6 高度图量不到盒外 margin →
 * 命中链路 y 面偏差（本票主症状）。494d2cd（themes/widgets.css：.md-widget--block
 * margin-block → padding-block + 相邻让位规则）与 c1a184c（editor-core/theme.ts：
 * loose 行 marginBlockStart → paddingBlockStart）把间距改进 border-box 后，y 面
 * 偏移未再复现（判别测量 v4，假设 A/B 均否定，README「M1-23」条目）。
 *
 * 命中契约（Chief 令 2026-11-15 写死防再犯）：widget DOM 的真实契约是
 * `data-md-widget=<kind>` 属性 + 块级 `data-md-widget-block`（widget-adapter.ts:60-61
 * 落、find.ts 按属性查询）；`.md-widget--block` 是伴随样式类（与属性同步落，M1-3 起），
 * 本文件主循环用它分拣 kind 合法，但**属性才是契约**——选择器失效先查属性再查类。
 * 此前探针写错过类名绕了一轮（探针已删），教训落本注释；后面谁都可能再犯。
 *
 * 已知边界（票 :106-108，Chief 裁定「接受 20px 不加 calc」）：块 widget 紧邻宽松
 * 列表行时可见间距 16+4=20px（padding 不塌缩），前后两方向都算——本文件断言
 * computed 值各归各位（widget 16 / loose 4），不断言 calc。
 *
 * 范围边界：widget↔widget 让位规则（padding-block-start: 0）由 themes 单测
 * tokens.test.ts「块 widget 间距进 border-box」文本钉覆盖，e2e 不重复；表格 cell
 * 点击 no-op（绊线②）归 m1-23-hit-region-offset.spec.ts，本文件行为层不点 cell。
 */
import { expect, test } from '@playwright/test'
import { getEditorSelection, loadMarkdown, openApp, requireBridge, toLf } from './bridge'

// 段落↔表格↔宽松列表（表格与列表首行之间无空行 = 20px 已知边界现场）↔段落↔
// 围栏代码块↔段落。围栏不是 registry 块 widget——探针实测（_probe-m1-23-spacing，
// 2026-11-15）：围栏渲染为 cm-md-code-block 行（围栏行 hide + 塌缩、内容行
// 0.75em padding），全文档只有表格一个 .md-widget--block，缝断言由主循环覆盖。
// 行 16「备注行文字。」只为给行为层预置一个非活动行（光标初始落文档头，
// 行 0 会以源码态渲染；先把活动行挪到文档尾，几何测量时全部缝都在渲染态）。
const GEO_DOC = [
  '段落上行文字。',
  '',
  '| 表头甲 | 表头乙 |',
  '| --- | --- |',
  '| 格一 | 格二 |',
  '- 列表一',
  '',
  '  续段内容',
  '',
  '段落中行文字。',
  '',
  '```',
  '代码块内容',
  '```',
  '段落下行文字。',
  '',
  '备注行文字。',
].join('\n')

type Block = {
  kind: 'line' | 'widget'
  text: string
  top: number
  bottom: number
  paddingBlockStart: string
  paddingBlockEnd: string
  marginBlockStart: string
  marginBlockEnd: string
}

/** .cm-content 顶层块序列（行 + 块 widget root），带 rect 与 computed padding。 */
const readBlocks = (page: import('@playwright/test').Page): Promise<Block[]> =>
  page.evaluate(() => {
    const pick = (el: Element) => {
      const c = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return {
        kind: el.classList.contains('md-widget--block') ? ('widget' as const) : ('line' as const),
        text: (el.textContent ?? '').replace(/\s+/g, '').slice(0, 10),
        top: r.top,
        bottom: r.bottom,
        paddingBlockStart: c.paddingBlockStart,
        paddingBlockEnd: c.paddingBlockEnd,
        marginBlockStart: c.marginBlockStart,
        marginBlockEnd: c.marginBlockEnd,
      }
    }
    return [...(document.querySelector('.cm-content')?.children ?? [])].map(pick)
  })

// 文档形状锚（探针实测契约）：表格 widget 1 个 + 围栏行 3 条（两条塌缩围栏 + 内容行）。
// 不等 .md-widget--block ≥ 2——围栏不是 widget，那是写 spec 初稿时的错误前提。
const blocksToWait = (page: import('@playwright/test').Page) =>
  page.waitForFunction(
    () =>
      document.querySelectorAll('table.md-table__grid').length >= 1 &&
      document.querySelectorAll('.cm-md-code-block').length >= 3,
    undefined,
    { timeout: 10_000 },
  )

test.describe('M1-23 px 断言新口径：几何层 widget↔line + 行为层', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, GEO_DOC, 'm1-23-spacing-border-box.md')
    await blocksToWait(page)
    // 活动行挪到文档尾：光标初始在文档头会把首行翻成源码态，缝测量要全程渲染态。
    const tail = await page.evaluate(() => {
      const el = [...document.querySelectorAll('.cm-content > .cm-line')].find((l) =>
        (l.textContent ?? '').includes('备注行文字'),
      )
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: Math.round(r.left + Math.min(r.width / 2, 200)), y: Math.round(r.top + r.height / 2) }
    })
    expect(tail, '文档尾行必须可见（前置钉）').not.toBeNull()
    await page.mouse.click(tail!.x, tail!.y)
    await page.waitForTimeout(150)
  })

  test('几何层：全部相邻 rect 缝固定 0；widget padding 16/margin 0 computed 归位', async ({
    page,
  }) => {
    const blocks = await readBlocks(page)

    // 前置钉（探针实测契约）：registry 块 widget 只有表格 1 个；围栏是
    // cm-md-code-block 行，不算 widget（详见文件头）。
    const widgets = blocks.filter((b) => b.kind === 'widget')
    expect(widgets.length, 'registry 块 widget 数（只有表格）').toBe(1)
    const fenceLines = blocks.filter((b) => b.kind === 'line' && b.text.includes('代码块内容'))
    expect(fenceLines.length, '围栏内容行在块序列中').toBe(1)

    // 几何层主断言：任意相邻顶层块 rect 缝 ≤1px（0 实测，抗锯齿余量）——
    // 间距全部进了 border-box，rect 之间不再有 margin 盒外间隙。
    for (let i = 1; i < blocks.length; i++) {
      const gap = blocks[i].top - blocks[i - 1].bottom
      expect(
        gap,
        `缝 ${i}（${blocks[i - 1].text}→${blocks[i].text}）实测 ${gap.toFixed(1)}px`,
      ).toBeLessThanOrEqual(1)
    }

    // computed 归位：块 widget padding-block 16px（--md-block-gap）、margin 必须为 0
    // （机制钉：margin 回退 = 高度图盲区回归 = 本票主症状复发）。
    for (const w of widgets) {
      expect(w.paddingBlockStart, `widget「${w.text}」paddingBlockStart`).toBe('16px')
      expect(w.paddingBlockEnd, `widget「${w.text}」paddingBlockEnd`).toBe('16px')
      expect(w.marginBlockStart, `widget「${w.text}」marginBlockStart（机制钉）`).toBe('0px')
      expect(w.marginBlockEnd, `widget「${w.text}」marginBlockEnd（机制钉）`).toBe('0px')
    }
  })

  test('几何层：20px 已知边界（表格↔宽松列表）+ 围栏行 padding 机制钉', async ({ page }) => {
    const blocks = await readBlocks(page)
    const widgets = blocks.filter((b) => b.kind === 'widget')
    expect(widgets.length, '前置钉：registry 块 widget 只有表格').toBe(1)

    // 现场一（票 :106-108 已知边界，前后两方向）：表格 widget 底 ↔ 宽松列表首行顶，
    // 中间无行。可见间距 16+4=20px（padding 不塌缩）——断言 computed 各归各位，
    // 不断言 calc；rect 缝仍必须 0。
    const table = widgets.find((w) => w.text.includes('表头甲'))
    const liebiao = blocks.find((b) => b.kind === 'line' && b.text.includes('列表一'))
    expect(table, '表格 widget 在块序列中').toBeDefined()
    expect(liebiao, '宽松列表首行在块序列中').toBeDefined()
    if (!table || !liebiao) return
    const seamA = liebiao.top - table.bottom
    expect(seamA, `表格→列表首行 rect 缝实测 ${seamA.toFixed(1)}px`).toBeLessThanOrEqual(1)
    expect(table.paddingBlockEnd, '表格 paddingBlockEnd（--md-block-gap）').toBe('16px')
    expect(liebiao.paddingBlockStart, '列表首行 paddingBlockStart（--md-space-1）').toBe('4px')
    expect(table.marginBlockEnd, '表格 marginBlockEnd（机制钉）').toBe('0px')
    expect(liebiao.marginBlockStart, '列表首行 marginBlockStart（机制钉）').toBe('0px')

    // 围栏是行不是 widget（探针实测，见文件头）：间距走自己的机制
    // --md-code-block-padding-block（0.75em，值单源在 themes tokens，
    // tokens.test.ts 钉），上下对称；margin 必须为 0（机制钉：间距进
    // border-box，本票主症状的 margin 回退防线）。数值不写死——这里只钉机制。
    const fence = blocks.find((b) => b.kind === 'line' && b.text.includes('代码块内容'))
    expect(fence, '围栏内容行在块序列中').toBeDefined()
    if (!fence) return
    expect(fence.marginBlockStart, '围栏内容行 marginBlockStart（机制钉）').toBe('0px')
    expect(fence.marginBlockEnd, '围栏内容行 marginBlockEnd（机制钉）').toBe('0px')
    expect(
      fence.paddingBlockStart === fence.paddingBlockEnd && fence.paddingBlockStart !== '0px',
      `围栏内容行 padding 上下对称且非零（实测 ${fence.paddingBlockStart}/${fence.paddingBlockEnd}）`,
    ).toBe(true)
  })

  test('行为层：非 widget 行视觉中心单击，落点行差全 0', async ({ page }) => {
    await requireBridge(page)
    const doc = toLf(GEO_DOC)
    // 五个目标行：widget 上方段落 / 20px 边界现场列表首行 / loose 续段 /
    // 两块之间段落 / 围栏后段落（围栏是行，见文件头）。cell 点击不在此列（绊线②领域）。
    const targets = ['段落上行文字。', '列表一', '续段内容', '段落中行文字。', '段落下行文字。']
    for (const t of targets) {
      const spot = await page.evaluate((want) => {
        const el = [...document.querySelectorAll('.cm-content > .cm-line')].find((l) =>
          (l.textContent ?? '').includes(want),
        )
        if (!el) return null
        // x 取文本范围中心（Range rect），不是整行 div 中心——cm-line 铺满内容宽，
        // 行 div 中心（或固定 +200px）会落在短行文本之外，posAtCoords 停在行尾
        // （探针 C 段实测伪象：head 恒等于行尾，行差虽 0 但不是「视觉中心」本义）。
        const range = document.createRange()
        range.selectNodeContents(el)
        const tr = range.getBoundingClientRect()
        const r = el.getBoundingClientRect()
        return {
          x: Math.round(tr.left + tr.width / 2),
          y: Math.round(r.top + r.height / 2),
        }
      }, t)
      expect(spot, `目标行「${t}」必须可见（前置钉）`).not.toBeNull()

      await page.mouse.click(spot!.x, spot!.y)
      await page.waitForTimeout(150)
      const sel = await getEditorSelection(page)
      expect(sel, `单击「${t}」后必须产生选区`).not.toBeNull()

      const srcLine = doc.split('\n').find((l) => l.includes(t)) ?? ''
      const from = doc.indexOf(srcLine)
      const to = from + srcLine.length
      expect(from, `fixture 自检：「${srcLine}」必须在文档里`).toBeGreaterThanOrEqual(0)
      // 行为层断言（票 :109②，本票主判据）：落点 ∈ 该行源码区间 = 行差 0。
      expect(
        sel!.head,
        `点「${t}」视觉中心(${spot!.x},${spot!.y})，head=${sel!.head} 应落在 [${from},${to})`,
      ).toBeGreaterThanOrEqual(from)
      expect(sel!.head).toBeLessThan(to)
    }
  })
})
