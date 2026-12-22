import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-51 判据②／§8.6 e2e 腿：**窄视口命令栏收起＋菜单项触发同一 handler**。
 *
 * 单测（`services/overflow-menu.test.ts` 决策、`OverflowMenu.test.tsx` 键盘/关闭）用
 * 手造宽度与 jsdom 事件；本文件补真实页那半：真窗口 resize → ResizeObserver → 屏外
 * 量测行实测自然宽 → 纯函数决策 → DOM 真把按钮挪进菜单，然后**点菜单项跑原命令**。
 *
 * 口径（票面＋Chief 开工令⑥）：
 *  1. 可收序初值＝选择文件夹 → 导出 HTML → 导出 PDF → 查找替换（末位 M1-272 新增）；
 *     打开/保存/设置**永不收**；
 *  2. 收起的按钮从栏上移除 DOM（同一时刻只有一份容器元素，testid 随按钮整体迁移）；
 *  3. 无收项时「⋯ 更多」整体不渲染：不占位、不可 Tab、不进可访问树；
 *  4. 键序＝Tab→Enter→方向键→Enter（§3 硬规则），Esc／外点／选中即关。
 *
 * ⚠ 浏览器腿的服务面与 Electron 不同（`services/index.ts` 组合根，ADR-0006）：
 * `exportPdf` 在 browser runtime **一律 null**（打印能力不伪装），所以本文件的可收项
 * 是 选择文件夹、导出 HTML、查找替换**三颗**（`export-pdf` 缺席）；`export-pdf` 缺席时
 * 纯函数按「不在栏上」跳过（`widthOf.has(id)` 过滤），收起序不漂——这点由下面的集合
 * 断言反向钉住。查找替换是 M1-272 在命令栏新增的可收项，产品 `OVERFLOW_COLLAPSE_ORDER`
 * 把它排在**末位**（先收它），所以浏览器腿可收序＝选择文件夹 → 导出 HTML → 查找替换。
 * 注意它**不等于菜单序**：菜单条目排在栏序上（选择文件夹 → 查找替换 → 导出 HTML），
 * 见下面 `MENU_BAR_ORDER`——两串分开写，收哪些与怎么排各钉各的。
 *
 * 不设魔法断点：临界窗宽由**量测行实测自然宽**当场算出来（按钮和＋gap×(n-1)＋
 * 命令栏水平 padding），再逐档收窄，避免「写死 640 却因字体/文案变化假绿」。
 * 「必留」按按钮文案认：打开／保存 两颗 def 没有 testid（产品既有面），拿 testid
 * 断言会把「没有 data-testid」误判成「不在栏上」——这条是本文件首跑红因，留档。
 */

const DOC = '# 溢出收起\n\n窄视口下命令栏按钮让位，收进「⋯ 更多」。\n'

/** 浏览器腿可收项（按可收序＝产品 OVERFLOW_COLLAPSE_ORDER 去掉缺席的 export-pdf）。 */
const COLLAPSIBLE_ORDER = ['open-folder', 'export-html', 'find-replace'] as const
/**
 * 「⋯ 更多」菜单里的条目顺序＝**栏序**：App.tsx 的 `overflowEntries` 由 `commandDefs`
 * 派生再按已收过滤，所以进菜单的顺序是栏上顺序，不是可收序。M1-272 的查找替换在栏上
 * 位于「格式」之后、导出 HTML 之前，可收序里却排末位——两串分开钉，「收哪些」与
 * 「怎么排」各归各，任一处漂了都判红。
 */
const MENU_BAR_ORDER = ['open-folder', 'find-replace', 'export-html'] as const
/** 必留三项的栏面文案（M1-192 撤钮后侧栏开关不再进操作栏，见下方反向守卫）。 */
const KEEP_TEXTS = ['打开', '保存', '设置'] as const
/**
 * 反向守卫（Chief 2026-11-24 定，M1-192 连带）：侧栏开关**不许放操作栏**。
 * 锋哥 2026-11-24 拍板撤掉命令栏那颗钮，展开／收起改由侧栏内 `sidebar-collapse`
 * 与侧栏外 `sidebar-reveal` 承担（`outline.spec.ts` 另有整链断言）。
 * 本文件钉的是「栏上不许再长回来」——加回任一颗都判红，防止判据随判据一起回退。
 */
const FORBIDDEN_BAR_TEXTS = ['隐藏侧栏', '显示侧栏'] as const

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-51-overflow.md')
}

/** 栏上（直接子按钮）的 testid 序列——收起的按钮不在其中，DOM 已移除。 */
async function barTestids(page: Page): Promise<string[]> {
  return page
    .locator('.app__commands > button')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid') ?? ''))
}

/** 栏上按钮文案（认「必留」用：打开/保存 无 testid）。 */
async function barTexts(page: Page): Promise<string[]> {
  return page
    .locator('.app__commands > button')
    .evaluateAll((els) => els.map((el) => (el.textContent ?? '').trim()))
}

/** 等两帧：让 resize → ResizeObserver → rAF 重算这条链真正落地，再读栏面。 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  )
}

/** 量测行实测：全量自然宽、gap、命令栏水平 padding（决定「刚好放得下」的窗宽）。 */
async function measureBar(page: Page): Promise<{
  total: number
  count: number
  gap: number
  sidePadding: number
}> {
  return page.evaluate(() => {
    const measure = document.querySelector('.app__cmd-measure')
    const bar = document.querySelector('.app__commandbar')
    if (!measure || !bar) throw new Error('量测行或命令栏缺席：溢出量测面未挂')
    // 屏外量测行里除去「⋯ 更多」的按钮＝命令栏全量按钮（同 class、同文案）。
    const buttons = [...measure.querySelectorAll<HTMLElement>('[data-measure-id]')].filter(
      (el) => el.getAttribute('data-measure-id') !== '__more',
    )
    const style = getComputedStyle(bar)
    return {
      total: buttons.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0),
      count: buttons.length,
      gap: Number.parseFloat(getComputedStyle(measure).columnGap) || 0,
      sidePadding:
        (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0),
    }
  })
}

/** 全量按钮刚好放得下的最小窗宽（按钮自然宽＋间距＋命令栏左右 padding）。 */
function allFitWidth(m: {
  total: number
  count: number
  gap: number
  sidePadding: number
}): number {
  return Math.ceil(m.total + m.gap * Math.max(m.count - 1, 0) + m.sidePadding)
}

/** 栏上必留三项（文案口径）＋侧栏开关反向守卫（锋哥 2026-11-24：不许放操作栏）。 */
function expectKeepOnBar(texts: string[], where: string): void {
  for (const text of KEEP_TEXTS) expect(texts, `${where}：必留「${text}」应在栏上`).toContain(text)
  for (const text of FORBIDDEN_BAR_TEXTS)
    expect(texts, `${where}：侧栏开关不许放操作栏（锋哥 2026-11-24），栏上不得出现「${text}」`).not.toContain(
      text,
    )
}

/**
 * 收起集合必须恒为可收序**前缀**：收第 2 位不收第 1 位＝序漂，纯函数或 DOM 映射坏了。
 * 这条对任意窗宽都成立，不依赖某个具体断点——比「640px 时应收两颗」有牙且不脆。
 */
function collapsedPrefix(bar: string[]): string[] {
  const collapsed = COLLAPSIBLE_ORDER.filter((id) => !bar.includes(id))
  const expectedPrefix = COLLAPSIBLE_ORDER.slice(0, collapsed.length)
  expect(collapsed, '收起集合必须是可收序的前缀（不许跳收/乱序）').toEqual([...expectedPrefix])
  return [...collapsed]
}

test.describe('M1-51：命令栏溢出收起（判据②，真实页 resize）', () => {
  test('宽窗：一颗不收，「⋯ 更多」不渲染（不占位、不进可访问树）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)

    const bar = await barTestids(page)
    // 可收项都在栏上（宽窗不该提前收）。
    for (const id of COLLAPSIBLE_ORDER) expect(bar, `宽窗 ${id} 应在栏上`).toContain(id)
    expectKeepOnBar(await barTexts(page), '宽窗')
    // 无收项 → 触发钮整体不渲染（Chief 口径①：不占位 / 不可 Tab / 不进可访问树）。
    await expect(page.getByTestId('overflow-more')).toHaveCount(0)
    await expect(page.getByRole('menu')).toHaveCount(0)
    // 状态栏在宽窗同样在场（§8.6「状态栏可见」的正向面）。
    await expect(page.locator('.app__statusbar')).toBeVisible()
  })

  test('逐档收窄：收起集合恒为可收序前缀，必留三项永不收', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)
    const fit = allFitWidth(await measureBar(page))

    // 从「刚好全放得下」到极窄逐档逼近（临界窗宽当场算，不写死断点）。
    const widths = [fit + 20, fit, fit - 40, fit - 120, 620, 480, 360]
    let sawCollapsed = 0
    let sawAllCollapsed = 0
    for (const width of widths) {
      await page.setViewportSize({ width: Math.max(width, 320), height: 800 })
      await settle(page)
      const bar = await barTestids(page)
      const collapsed = collapsedPrefix(bar)
      expectKeepOnBar(await barTexts(page), `窗宽 ${width}`)

      if (collapsed.length === 0) {
        await expect(
          page.getByTestId('overflow-more'),
          `窗宽 ${width}：无收项时触发钮不渲染`,
        ).toHaveCount(0)
      } else {
        sawCollapsed += 1
        await expect(
          page.getByTestId('overflow-more'),
          `窗宽 ${width}：有收项时触发钮在场`,
        ).toBeVisible()
        // 菜单条目＝已收项，顺序沿**栏序**（App.tsx `overflowEntries` 由 commandDefs 派生），
        // 不混入必留项。
        await page.getByTestId('overflow-more').click()
        const items = await page
          .getByRole('menu')
          .locator('[role="menuitem"]')
          .evaluateAll((els) => els.map((el) => el.getAttribute('data-overflow-item') ?? ''))
        expect(
          items,
          `窗宽 ${width}：菜单条目＝已收项，顺序沿栏序（App.tsx overflowEntries 由 commandDefs 派生）`,
        ).toEqual(MENU_BAR_ORDER.filter((id) => collapsed.includes(id)))
        await page.keyboard.press('Escape')
        await expect(page.getByRole('menu')).toHaveCount(0)
      }
      if (collapsed.length === COLLAPSIBLE_ORDER.length) sawAllCollapsed += 1
    }

    // 防「全窗宽都不收」的空转绿：至少一档真收、且至少一档收到满。
    expect(sawCollapsed, '逐档收窄必须至少出现一档收起（否则断言面空转）').toBeGreaterThan(0)
    expect(sawAllCollapsed, '极窄窗必须把可收项收满（否则收起不彻底）').toBeGreaterThan(0)
  })

  test('点菜单项触发同一 handler：导出 HTML 真的走原链路（下载落到 FileService）', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)
    await page.setViewportSize({ width: 360, height: 800 })
    await expect(page.getByTestId('overflow-more')).toBeVisible()
    await page.getByTestId('overflow-more').click()

    // testid 随按钮整体迁移：菜单里的 export-html 就是栏上那颗（同一时刻仅一份 DOM）。
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.getByTestId('export-html').click()
    const download = await downloadPromise
    const savedPath = await download.path()
    expect(savedPath, '菜单项必须触发原导出链路（浏览器腿＝下载交付）').toBeTruthy()
    const html = readFileSync(savedPath!, 'utf8')
    expect(html, '导出产物应含当前文档文本，证明跑的是本文档的导出而非空壳').toContain('溢出收起')

    // 选中即关：面板卸载（不残留 tabindex 可达的幽灵菜单）。
    await expect(page.getByRole('menu')).toHaveCount(0)
    await expect(page.getByTestId('overflow-more')).toHaveAttribute('aria-expanded', 'false')
  })

  test('键盘路径：Enter 开→方向键→Enter 触发；Esc 关并回焦点', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)
    await page.setViewportSize({ width: 360, height: 800 })
    const more = page.getByTestId('overflow-more')
    await expect(more).toBeVisible()
    // 触发钮可 Tab 达（§8.6「无收项时不可 Tab」的反面：有收项时必须能 Tab 到）。
    await expect(more).toHaveAttribute('aria-haspopup', 'menu')
    await expect(more).toHaveAttribute('aria-expanded', 'false')

    await more.focus()
    await page.keyboard.press('Enter')
    const panel = page.getByRole('menu')
    await expect(panel).toBeVisible()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    // 开即 focus 首个可用项（栏序第 1 位＝选择文件夹）。
    await expect(panel.locator('[role="menuitem"]').first()).toBeFocused()
    // 方向键下移两档才到导出 HTML：中间多出的一档是 M1-272 的查找替换（栏序第 2 位）。
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('find-replace')).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByTestId('export-html')).toBeFocused()
    const downloadPromise = page.waitForEvent('download', { timeout: 30_000 })
    await page.keyboard.press('Enter')
    await downloadPromise
    await expect(page.getByRole('menu')).toHaveCount(0)

    // Esc：关且回焦点触发钮。
    await more.focus()
    await page.keyboard.press('Enter')
    await expect(panel).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(more).toBeFocused()
  })

  test('外点即关；面板只在打开时挂载（关态零 DOM）', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)
    // 取 500 而不是产品最小宽 544，如实记因（M1-272 后重算）：浏览器腿没有 export-pdf
    // （Electron 腿才装配那颗 98px 按钮），栏上实到 **8 颗**——打开 68、选择文件夹 107、
    // 保存 68、格式 83、查找替换 94、导出 HTML 108、视图 83、设置 68，盒宽和 679；加
    // 7 条 gap×8＝56，再加三颗组首（格式／导出 HTML／视图）各多 8＝24，**满排 759**。
    // 544 档可用 544−左右 padding 各 16＝512，759 > 512 → **544 现在也会溢出**、菜单照渲染；
    // 2026-11-30 记的「6 颗 427＋5×16 gap＝507，544 里刚好放得下」是 M1-271 加「格式」、
    // M1-272 加「查找替换」之前的旧账（那 6 颗＝现在这 8 颗里去掉这两颗）。
    // 单颗盒宽与 gap 的出处：`apps/desktop/src/renderer/src/services/overflow-menu.test.ts`
    // 的 `barItems()`——盒＝42（图标 16＋图标↔文字 4＋padding 10×2＋边框 2）＋汉字 13px／字，
    // 格式与视图各加 15 的 caret 增量，导出 HTML 108 为该腿实测（导出 PDF 98 本腿缺席不计）；
    // gap 取 `apps/desktop/src/shared/shell.ts` 的 `SHELL_COMMAND_GAP`＝8，组首差＝
    // `SHELL_COMMAND_GROUP_GAP` 16 − 8 ＝ 8。收起读数按上述宽喂 `computeOverflowCollapse`
    // 复算：544（可用 512）→ 三颗收满、栏上占位 460 余 52；500（可用 468）→ 三颗收满、余 8；
    // 480（可用 448）→ 余 −12 已挤。本条仍取 500：三颗收满、余量 8px 属稳定档，且正文列
    // 仍留 56px，外点落点仍落在编辑器正文区（本用例要的就是「菜单开着时点正文能关」）。
    await page.setViewportSize({ width: 500, height: 800 })
    const more = page.getByTestId('overflow-more')
    await expect(page.getByRole('menu')).toHaveCount(0)

    await more.click()
    await expect(page.getByRole('menu')).toBeVisible()
    // 外点：点编辑器正文区（pointerdown 捕获关闭）。
    await page.locator('.cm-content').click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  })
})
