/**
 * M1-236 源码模式切换（Ctrl+/，hybrid ↔ source）——浏览器腿。
 *
 * 判据来源＝票面「容器侧自动检查」①③＋菜单项勾选态（①③本文件新写，勾选态部分由
 * `App.source-mode.test.tsx` 单测面钉住，这里补真实入口的端到端一次）。
 *
 * 三条腿各守一件事：
 * ① 原文可见／预览特例卸下／再按回恢复：**文本面**（隐藏的标记回到 DOM）＋
 *    **装饰面**（`cm-md-h*`／`cm-md-strong` 类退场）逐条断，两面向独立——只断一面
 *    的话，装饰没了但原文仍被 hide decoration 吃掉（或反之）都会被放过去。
 * ② 切换瞬间光标与滚动位保持：长文档、真滚动位（先证 scrollTop>200 不是 0 对 0）、
 *    光标落在中段某行（滚到中部后从视口内已渲染的行里挑，不写死段落号；取切换前实测值对比）；
 *    滚动位按**文档锚定**判——「视口最上方那个段落行的段号」双向 |Δ|≤1 段，不用像素相等
 *    （两种模式下同一段上方的累计高度不同，像素本来就差几百）。
 * ③ 菜单项勾选态镜像＋菜单入口与快捷键同一通道（点菜单也能来回）。
 *
 * 装置事实：`mode==='source'` 时 preview 不出任何装饰（`preview.ts:1000` 契约），
 * 装饰只在视口内发射——所以②的长文档腿用「视口里有没有 `cm-md-h2`」当模式判据，
 * 不用全量文本来判。
 *
 * 读数史：2026-11-29 三扇批次窗全红在②的**定位装置**（#W157 滚动只在 poll 前设一次；
 * #W158 判据把视口外的活动块算进「已渲染」——光标在 pos 0，第 1 段以源码形态常驻 DOM）。
 * #W160 第四扇窗（全量 400 条 399 过）②首次跑到产品面并把真 bug 抓出来：Ctrl+/ 撞
 * `@codemirror/commands` defaultKeymap 的 `Mod-/`（toggleComment），光标行被包进 `<!-- … -->`,
 * 于是②里新增「切模式前后正文逐字节相等」与「不出现 `<!--`」两条；内核绑定摘除归 #W159。
 * #W161 第五扇窗（400 条 399 过）红在②的像素判据 `scrollTop` ±1（Received 417）：临时探针实测
 * 混合 3925 → 源码 3508 → 混合 4014，视口最上方三次恒为「第 59 段」、选区恒 `{anchor:745}`——
 * CM6 按文档位置锚定视口，像素差来自两模式行高差，故像素判据作废、改文档锚定 ±1 段；
 * 真 bug 已由 Host `1192eaa8` 修掉，doc 逐字节与两处选区两条均绿。
 */
import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = ['# 源码模式标题', '', '**加粗** 与 *斜体* 和 `行内码`', '', '尾段。', ''].join('\n')

const viewButton = (page: Page) => page.getByTestId('view-menu')
const panel = (page: Page) => page.getByRole('menu')
const sourceItem = (page: Page) => page.getByTestId('view-source-mode')
const scroller = (page: Page) => page.locator('.cm-scroller')

const bodyText = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')

/** 两帧落定：装饰重算与布局在同一批 rAF 内完成，取读数前先等落定。 */
const settle = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-236.md')
  // 光标放尾段：标题行一活动就会露 `#`（ADR-0002 当前行展开），会把 hybrid 的
  // 「原文不可见」断言污染成假绿。
  await page.locator('.cm-content .cm-line', { hasText: '尾段。' }).click()
  await settle(page)
}

test.describe('M1-236：源码模式切换', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
  })

  test('Ctrl+/：hybrid 渲染 → source 原文 → 再按回 hybrid 渲染', async ({ page }) => {
    await openWithDoc(page)

    // hybrid：标记被 hide 装饰吃掉、装饰类在。
    expect(await bodyText(page)).toContain('源码模式标题')
    expect(await bodyText(page)).not.toContain('# 源码模式标题')
    await expect(page.locator('.cm-md-h1')).toHaveCount(1)
    await expect(page.locator('.cm-md-strong')).toHaveCount(1)

    await page.keyboard.press('Control+/')
    await expect(page.locator('.cm-md-h1')).toHaveCount(0)

    // source：原文回到 DOM，预览装饰全退场。
    expect(await bodyText(page)).toContain('# 源码模式标题')
    expect(await bodyText(page)).toContain('**加粗**')
    await expect(page.locator('.cm-md-strong')).toHaveCount(0)

    await page.keyboard.press('Control+/')
    await expect(page.locator('.cm-md-h1')).toHaveCount(1)
    expect(await bodyText(page)).not.toContain('# 源码模式标题')
    await expect(page.locator('.cm-md-strong')).toHaveCount(1)
  })

  test('切换瞬间光标与滚动位保持（长文档、真滚动位）', async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    const long = Array.from({ length: 120 }, (_, i) => `## 第 ${i + 1} 段。`).join('\n\n')
    await loadMarkdown(page, `${long}\n`, 'm1-236-long.md')

    // hybrid 下视口里有多个 h2 装饰行——这是后面判「已切到 source」的现场判据。
    await expect.poll(() => page.locator('.cm-md-h2').count()).toBeGreaterThan(0)

    // 光标落在中段某行，滚动位由此产生。不能像原来那样点名「第 60 段。」直接点：
    // CM6 只渲染视口内的行（`docs/tickets/m0-14-e2e-acceptance.md` 的踩坑记录、
    // `tests/e2e/README.md`「注意 CM6 虚拟化」同款），文档中部那行初始不在 DOM，
    // Playwright 等一个永远不会渲染的元素只会等到超时——它不会替我们滚过去。
    // 所以先把编辑区滚到中部，等中段行真进视口，再从「视口内的行」里挑一行点。

    /**
     * 视口内的已渲染段落号（几何求交）。
     *
     * CM6 会把视口外的**活动块**留在 DOM 里：本用例光标在 pos 0，第 1 段以源码形态常驻，
     * 所以「已渲染」≠「在视口内」。用 `.cm-line` 全集取 min 会把第 1 段算进来、判据恒为 1
     * ——第三扇窗失败现场（#W158）DOM 里同时有第 1 段与第 50–79 段，就是这么红的。
     * 逐行 rect 与 `.cm-scroller` 的 rect 求交，才是此刻视口里真的看得见的行。
     */
    const viewportParagraphs = (): Promise<{
      numbers: number[]
      /** DOM 顺序第一个相交行的段号（视口内最上方那行）；空集＝null，由调用方判红。 */
      top: number | null
      excluded: number
    }> =>
      page.evaluate(() => {
        const scrollerEl = document.querySelector('.cm-scroller')
        if (scrollerEl === null) return { numbers: [] as number[], top: null, excluded: 0 }
        const view = scrollerEl.getBoundingClientRect()
        const numbers: number[] = []
        let excluded = 0
        for (const line of Array.from(document.querySelectorAll('.cm-content .cm-line'))) {
          const hit = /第 (\d+) 段/.exec(line.textContent ?? '')
          if (hit === null) continue
          const rect = line.getBoundingClientRect()
          // 上下各留 2px 容差：吸收亚像素取整与边框，避免「正好压线」被误判出视口。
          if (rect.bottom > view.top - 2 && rect.top < view.bottom + 2) {
            numbers.push(Number(hit[1]))
          } else {
            excluded += 1
          }
        }
        // `numbers` 按 querySelectorAll 的 DOM 顺序 push，故 [0] 就是视口内最上方那行。
        return { numbers, top: numbers.length === 0 ? null : numbers[0]!, excluded }
      })

    /**
     * 视口内最上方（DOM 顺序第一）相交段落行的段号；空集＝装置错，直接判红。
     *
     * 滚动位判据用**文档锚定**而不是像素：CM6 在 compartment 重配时按文档位置保视口，
     * 两种模式下同一段上方的累计高度不同（hybrid 每段是渲染块，比源码行高），硬拽回像素
     * 反而把阅读位置挪走。2026-11-29 第五扇窗实测 3925→3508→4014（差 417px），
     * 视口最上方三次都是「第 59 段」。
     */
    const topVisibleParagraph = async (scene: string): Promise<number> => {
      const view = await viewportParagraphs()
      expect(view.top, `${scene}视口里没有相交的已渲染段落行——装置错，不是产品缺陷`).not.toBeNull()
      return view.top as number
    }

    type ScrollReadout = {
      scrollTopBefore: number
      scrollTopAfter: number
      scrollHeight: number
      clientHeight: number
      renderedMin: number | null
      renderedMax: number | null
      renderedCount: number
      excludedOutOfViewport: number
    }

    const scrollTopBefore = await scroller(page).evaluate((el) => el.scrollTop)
    // 读数在 poll 回调里逐轮累积、finally 里打：poll 一抛，它后面的语句就不再执行，
    // 原读数写在 poll 之后，于是三扇窗 400 条日志里 `M1-236 SCROLL READOUT` 命中 0 次。
    const readout: { last: ScrollReadout | null } = { last: null }
    try {
      // 收敛判据＝**视口内**已渲染段落里最小的段号已离开文档头（>10）：它同时证了
      // 滚动已生效、视口已重渲染。空集返回 0 而不是 Infinity——0 过不了 `> 10`，
      // 空视口必红，不会静默通过。
      // 「设滚动」每轮重设（#W157 起）：幂等动作，未 measure 完时写下的值可能被裁，
      // measure 完成那一轮自然落到中部。
      await expect
        .poll(async () => {
          await scroller(page).evaluate((el) => {
            el.scrollTop = Math.floor(el.scrollHeight * 0.5)
          })
          const view = await viewportParagraphs()
          const geometry = await scroller(page).evaluate((el) => ({
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
          }))
          readout.last = {
            scrollTopBefore,
            scrollTopAfter: geometry.scrollTop,
            scrollHeight: geometry.scrollHeight,
            clientHeight: geometry.clientHeight,
            renderedMin: view.numbers.length === 0 ? null : Math.min(...view.numbers),
            renderedMax: view.numbers.length === 0 ? null : Math.max(...view.numbers),
            renderedCount: view.numbers.length,
            excludedOutOfViewport: view.excluded,
          }
          return view.numbers.length === 0 ? 0 : Math.min(...view.numbers)
        })
        .toBeGreaterThan(10)
    } finally {
      // 只补读数，不吞异常：判据、门槛、期望值一个字都没动。
      console.log(`M1-236 SCROLL READOUT ${JSON.stringify(readout.last)}`)
    }

    // 点击目标同样只取视口内的行：视口外（含常驻的活动块）点了会再等一次 click 超时。
    const inView = await viewportParagraphs()
    const target = inView.numbers[Math.floor(inView.numbers.length / 2)]
    expect(target, '中部视口里没有视口内的已渲染段落行——装置错，不是产品缺陷').toBeDefined()
    await page.locator('.cm-content .cm-line', { hasText: `第 ${target} 段。` }).click()
    await settle(page)

    // 切换前先存一份正文，只用于「切模式不许改字节」这条断言，不参与其它判据。
    const docBefore = await getMarkdown(page)
    const beforeTopParagraph = await topVisibleParagraph('切换前：')
    const before = {
      selection: await getEditorSelection(page),
      scrollTop: await scroller(page).evaluate((el) => el.scrollTop),
    }
    // 真滚动位：0 对 0 的相等没有判别力（M1-208 判据④教训）。
    expect(before.scrollTop).toBeGreaterThan(200)

    await page.keyboard.press('Control+/')
    await expect(page.locator('.cm-md-h2')).toHaveCount(0)
    await settle(page)

    // 切模式只许换呈现，不许动正文：Ctrl+/ 若撞上 `@codemirror/commands` defaultKeymap 的
    // `Mod-/`（toggleComment），会把光标所在行包成 `<!-- … -->`（2026-11-29 第四扇窗实测：
    // 长文档 doc 757→762，多出的 5 字符就是 `<!-- `）。这条排在选区断言之前——先让红点落到
    // 「正文被改」这个真因上，否则会被选区位移（同一插入的副产物）先挡住、看着像光标保持缺陷。
    const docAfter = await getMarkdown(page)
    expect(docAfter).toBe(docBefore)
    expect(docAfter).not.toContain('<!--')

    expect(await getEditorSelection(page)).toEqual(before.selection)
    // 滚动位按**文档位置**保持：切到源码后视口最上方段落不许跳（±1 段）。像素判据已作废
    // ——两种模式下同段上方的累计高度不同，像素值天然差几百（第五扇窗实测 417）。
    const sourceTopParagraph = await topVisibleParagraph('切到源码后：')
    expect(Math.abs(sourceTopParagraph - beforeTopParagraph)).toBeLessThanOrEqual(1)

    // 切回 hybrid 同样保持（双向都验，单向只证一半）。
    await page.keyboard.press('Control+/')
    await expect.poll(() => page.locator('.cm-md-h2').count()).toBeGreaterThan(0)
    await settle(page)
    expect(await getEditorSelection(page)).toEqual(before.selection)
    const hybridTopParagraph = await topVisibleParagraph('切回 hybrid 后：')
    expect(Math.abs(hybridTopParagraph - beforeTopParagraph)).toBeLessThanOrEqual(1)
  })

  test('视图菜单「源码模式」勾选态镜像 Ctrl+/，点菜单与快捷键同一通道', async ({ page }) => {
    await openWithDoc(page)

    await viewButton(page).click()
    await expect(panel(page)).toBeVisible()
    await expect(sourceItem(page)).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)

    await page.keyboard.press('Control+/')
    await expect(page.locator('.cm-md-h1')).toHaveCount(0)

    await viewButton(page).click()
    await expect(sourceItem(page)).toHaveAttribute('aria-checked', 'true')

    // 点菜单项＝同一条 toggle：关面板并回到渲染态。
    await sourceItem(page).click()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('.cm-md-h1')).toHaveCount(1)
    expect(await bodyText(page)).not.toContain('# 源码模式标题')

    await viewButton(page).click()
    await expect(sourceItem(page)).toHaveAttribute('aria-checked', 'false')
  })
})
