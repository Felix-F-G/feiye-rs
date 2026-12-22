/**
 * M1-94：命令栏第 8 颗「视图」下拉（0.9.1 修法 b）——浏览器腿草稿。
 *
 * 提交权归 QA（`tests/**`）：本文件由 Host 写、QA 审后提交；只写不跑时不算凭据。
 *
 * 覆盖票面「容器可测」的验收面（浏览器腿，全部走真实产品入口，不碰测试桥内部）：
 * ① 点「视图」→ 面板 checkbox（`role="menuitemcheckbox"`＋`aria-checked`），勾选态与
 *    settings／本地 state 当前值一致（默认全关）；另钉项序三条真值（M1-236 落库后补，
 *    Chief 2026-11-29 令）：源码模式在专注模式之前、打字机第三。**本下拉只有这三项**
 *    ——缩放／重载／开发者工具／全屏在单入口应用菜单（`appmenu` 模型面，单测钉住），
 *    不在这颗「视图」下拉里；两处别混读（`view.devtools` 那类位次是模型面读数，
 *    不是这个面板的）；
 * ② 点「专注模式」→ 模式生效＋**面板即关**；重开见 ✓；再点关闭且勾解除；
 *    「打字机模式」同构（本文件只验入口与勾选态，不验视觉行为——光标居中滚动的
 *    观感属真机手感面，浏览器腿不断言）；
 * ③ 键盘路径（M1-51 契约）：Enter 开 → 首项获焦 → 方向键 / Home / End →
 *    Enter 执行并关 → Esc 关回焦点 → 外点关 → Tab 关回焦点。**位次一律按面板实际
 *    项数组现算**（开即 `ids[0]`、End→`ids[末]`、ArrowDown→`ids[1]`、从末位
 *    ArrowUp→`ids[末-1]`），不写死 testid 名——M1-236 加项时整段偏一位就是这条的
 *    病根（2026-11-29 QA 改）；
 * ④ **代价条款（无镜像裁决，必须验）**：F8／F9 切换后重开面板，勾选跟随；
 *    触发钮本体只有 `aria-expanded`（面板态），无任何模式态镜像（无 aria-pressed、
 *    无点亮 class、无勾号）；
 * ⑤ **窄窗 keep**：「视图」恒在栏上、不进「⋯ 更多」、可点开；可收项照旧进菜单；
 * ⑥ 持久化：开模式 → 刷新（浏览器 localStorage 后端）→ 重载同一文档 → 勾选仍在。
 * ⑦ **M1-95 守卫（QA 2026-11-18 加）**：打字机开→关往返后，关态零空白（滚动几何与
 *    开态前基线逐项相等）＋无残留跟随（**光标留在可视窗内**上移，scrollTop 纹丝不动；
 *    光标自己移出窗时 CM6 的 scrollIntoView 会滚，那不是残留跟随，见守卫腿②注释）。只量关态的
 *    容器可测面，开态居中观感仍属真机手感（见②）。**守卫语义，不是修复证据**：现状
 *    本就绿（`typewriter-mode.ts` 关态早退、树上无任何 padding/margin 面），M1-95 落
 *    「开态加对称上下余量」后，这条钉住修法裁定 1 的「关态归零、视图还原」不回退。
 *
 * 不验「Windows 原生菜单有没有」——票面机理节已判死 WCO frameless 不建菜单栏；
 * 容器无 Electron，这条永远不在此文件里假装。
 */
import { expect, test, type Page } from '@playwright/test'

import { loadMarkdown, openApp, reloadApp, requireBridge } from './bridge'

const DOC = ['# 视图入口', '', '第一段。', '', '第二段。', ''].join('\n')

const viewButton = (page: Page) => page.getByTestId('view-menu')
const panel = (page: Page) => page.getByRole('menu')
const focusItem = (page: Page) => page.getByTestId('view-focus-mode')
const typewriterItem = (page: Page) => page.getByTestId('view-typewriter-mode')

/** 被淡化的行（专注模式开态的可观测面，与 m1-86 同口径）。 */
const dimLines = (page: Page): Promise<string[]> =>
  page.locator('.cm-line.md-focus-dim').allTextContents()

const activeTestid = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null)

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
  await loadMarkdown(page, DOC, 'm1-94-view.md')
}

async function openViewMenu(page: Page): Promise<void> {
  await viewButton(page).click()
  await expect(panel(page)).toBeVisible()
}

async function expectChecked(page: Page, testid: string, checked: boolean): Promise<void> {
  await expect(page.getByTestId(testid)).toHaveAttribute('aria-checked', String(checked))
}

/**
 * 面板实际渲染的项序（DOM 序的 testid 数组，虚位/分隔无 testid 自然不入）。
 * 键盘位次一律按它现算，不写死「第几项是打字机」——加项、调序都不该让整条腿偏。
 */
const panelItemIds = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[role="menu"] [role="menuitem"], [role="menu"] [role="menuitemcheckbox"]',
      ),
    ]
      .filter((el) => !(el as HTMLButtonElement).disabled)
      .map((el) => el.getAttribute('data-testid') ?? '')
      .filter(Boolean),
  )

/** 全量按钮刚好放得下的最小窗宽（量测行实测自然宽＋间距＋命令栏 padding）。 */
async function allFitWidth(page: Page): Promise<number> {
  const measured = await page.evaluate(() => {
    const measure = document.querySelector('.app__cmd-measure')
    const bar = document.querySelector('.app__commandbar')
    if (!measure || !bar) throw new Error('量测行或命令栏缺席：溢出量测面未挂')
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
  return Math.ceil(
    measured.total + measured.gap * Math.max(measured.count - 1, 0) + measured.sidePadding,
  )
}

test.describe('M1-94：命令栏「视图」下拉（入口与勾选态）', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await openWithDoc(page)
  })

  test('点「视图」→ 面板三项 checkbox，项序与初始勾选一致（默认全关）', async ({ page }) => {
    await expect(panel(page)).toHaveCount(0)
    await openViewMenu(page)

    for (const testid of ['view-source-mode', 'view-focus-mode', 'view-typewriter-mode']) {
      await expect(page.getByTestId(testid)).toHaveAttribute('role', 'menuitemcheckbox')
    }
    await expect(page.getByTestId('view-source-mode')).toContainText('源码模式')
    await expect(focusItem(page)).toContainText('专注模式')
    await expect(typewriterItem(page)).toContainText('打字机模式')
    await expectChecked(page, 'view-source-mode', false)
    await expectChecked(page, 'view-focus-mode', false)
    await expectChecked(page, 'view-typewriter-mode', false)

    // 项序三条真值（Chief 2026-11-29 令）：源码模式在专注模式之前、打字机第三。
    // 只钉这三条，不钉内部位次——面板项数以后再加也不该让这条腿整体偏。
    const ids = await panelItemIds(page)
    expect(ids.indexOf('view-source-mode')).toBeGreaterThanOrEqual(0)
    expect(ids.indexOf('view-source-mode')).toBeLessThan(ids.indexOf('view-focus-mode'))
    expect(ids[2]).toBe('view-typewriter-mode')
  })

  test('点「专注模式」→ 生效、面板即关；重开见 ✓；再点关闭且勾解除', async ({ page }) => {
    await openViewMenu(page)
    await focusItem(page).click()

    // ① 模式生效：非当前段落被淡化（真实装饰面，不是只看 aria）。
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)
    // ② 面板即关（点击即关，票面定案）。
    await expect(panel(page)).toHaveCount(0)

    // ③ 重开见 ✓。
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', true)
    await expectChecked(page, 'view-typewriter-mode', false)

    // ④ 再点一次：关闭、勾解除、面板仍即关。
    await focusItem(page).click()
    await expect(panel(page)).toHaveCount(0)
    await expect.poll(async () => (await dimLines(page)).length).toBe(0)
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', false)
  })

  test('点「打字机模式」→ 面板即关；重开见 ✓；再点关闭（只验入口与勾选态）', async ({ page }) => {
    await openViewMenu(page)
    await typewriterItem(page).click()
    await expect(panel(page)).toHaveCount(0)

    await openViewMenu(page)
    await expectChecked(page, 'view-typewriter-mode', true)
    await expectChecked(page, 'view-focus-mode', false)

    await typewriterItem(page).click()
    await expect(panel(page)).toHaveCount(0)
    await openViewMenu(page)
    await expectChecked(page, 'view-typewriter-mode', false)
  })

  test('键盘路径：Enter 开 → 首项 → 方向键 → Enter 执行关闭；Esc 关回焦点；外点关；Tab 关', async ({
    page,
  }) => {
    await viewButton(page).focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    // 位次一律按面板实际项数组现算（开即首项、End 落末位……），不写死 testid 名。
    const ids = await panelItemIds(page)
    expect(ids.length).toBeGreaterThanOrEqual(2)

    // 开即首项获焦（与「⋯ 更多」同一套 OverflowMenu 交互）。
    await expect.poll(() => activeTestid(page)).toBe(ids[0])

    await page.keyboard.press('ArrowDown')
    await expect.poll(() => activeTestid(page)).toBe(ids[1])
    await page.keyboard.press('Home')
    await expect.poll(() => activeTestid(page)).toBe(ids[0])
    await page.keyboard.press('End')
    await expect.poll(() => activeTestid(page)).toBe(ids[ids.length - 1])
    await page.keyboard.press('ArrowUp')
    await expect.poll(() => activeTestid(page)).toBe(ids[ids.length - 2])

    // Enter 执行并关：走到打字机项（按项数组定位，不按「第二项」这种会漂的位次）。
    const typewriterIndex = ids.indexOf('view-typewriter-mode')
    expect(typewriterIndex).toBeGreaterThan(0)
    await page.keyboard.press('Home')
    for (let i = 0; i < typewriterIndex; i += 1) await page.keyboard.press('ArrowDown')
    await expect.poll(() => activeTestid(page)).toBe('view-typewriter-mode')
    await page.keyboard.press('Enter')
    await expect(panel(page)).toHaveCount(0)
    await openViewMenu(page)
    await expectChecked(page, 'view-typewriter-mode', true)

    // Esc 关且回焦点触发钮。
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect.poll(() => activeTestid(page)).toBe('view-menu')

    // 外点关（pointerdown 捕获）：面板外点一下编辑器。
    await openViewMenu(page)
    await page.locator('.cm-content').click()
    await expect(panel(page)).toHaveCount(0)

    // Tab 关菜单并回触发钮（Fluent 惯例，M1-51 契约）。
    await viewButton(page).focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Tab')
    await expect(panel(page)).toHaveCount(0)
    await expect.poll(() => activeTestid(page)).toBe('view-menu')
  })

  test('代价条款：F8／F9 后勾选跟随；触发钮无模式镜像', async ({ page }) => {
    // 快捷键开专注模式 → 面板勾选必须跟上（同一 settings 真值、同一对 toggle）。
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', true)
    await page.keyboard.press('Escape')

    // 快捷键再关 → 勾选解除。
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBe(0)
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', false)
    await page.keyboard.press('Escape')

    // 打字机同构（只验勾选互认，不验视觉生效）。
    await page.keyboard.press('F9')
    await openViewMenu(page)
    await expectChecked(page, 'view-typewriter-mode', true)
    await page.keyboard.press('Escape')

    // 无镜像：触发钮只有面板态 aria-expanded，没有任何模式态表达。
    await expect(viewButton(page)).toHaveAttribute('aria-expanded', 'false')
    await expect(viewButton(page)).not.toHaveAttribute('aria-pressed', /.*/)
    await expect(viewButton(page)).not.toHaveAttribute('aria-checked', /.*/)
    await expect(viewButton(page)).toHaveText('视图')
    await expect(viewButton(page)).not.toHaveClass(/active|is-on|is-checked/)
    await expect(viewButton(page).locator('.app__overflow-check')).toHaveCount(0)
    // 面板开着时 aria-expanded 才翻 true（面板态，不是模式态）。
    await openViewMenu(page)
    await expect(viewButton(page)).toHaveAttribute('aria-expanded', 'true')
  })

  test('窄窗 keep：「视图」恒在栏上、不进「更多」、可点开；可收项照旧进菜单', async ({ page }) => {
    // 临界窗宽当场从量测行算（不写死断点，与 m1-51 同口径）：减 100px 保证必有收起项。
    const fit = await allFitWidth(page)
    await page.setViewportSize({ width: Math.max(fit - 100, 400), height: 800 })
    await settle(page)
    // 本测试的窗宽前提：确有可收项被收（否则这条验不到 keep）。
    await expect(page.getByTestId('overflow-more')).toBeVisible()

    // 「视图」在栏上（它的触发钮在 .app__commands 内，且在「更多」菜单之外）。
    await expect(viewButton(page)).toBeVisible()
    // 可收项照旧进菜单：条目非空且不含 keep 的「视图」。
    await page.getByTestId('overflow-more').click()
    const overflowItems = await page
      .getByRole('menu')
      .locator('[role="menuitem"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute('data-overflow-item') ?? ''))
    expect(overflowItems.length).toBeGreaterThan(0)
    expect(overflowItems).not.toContain('view-menu')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)

    // 窄窗下视图入口仍可开、仍可用（可发现性就是本票红的本体）。
    await openViewMenu(page)
    await expect(focusItem(page)).toBeVisible()
    await expect(typewriterItem(page)).toBeVisible()
  })

  test('持久化：开专注模式 → 刷新 → 重载同一文档 → 勾选仍在；关掉刷新后清掉', async ({ page }) => {
    await openViewMenu(page)
    await focusItem(page).click()
    await expect.poll(async () => (await dimLines(page)).length).toBeGreaterThan(0)

    await reloadApp(page)
    await requireBridge(page)
    // 刷新后标签面是空的：必须重载同一份 doc 才能量「开关留住了」。
    await loadMarkdown(page, DOC, 'm1-94-view.md')
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', true)

    // 反向：快捷键关掉再刷新，勾选必须清零（守住的是「留住的是真值」，不是默认值）。
    await page.keyboard.press('Escape')
    await page.keyboard.press('F8')
    await expect.poll(async () => (await dimLines(page)).length).toBe(0)
    await reloadApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-94-view.md')
    await openViewMenu(page)
    await expectChecked(page, 'view-focus-mode', false)
  })

  // M1-95 守卫（QA；守卫语义见文件头⑦——现状绿，钉 M1-95「关态归零、视图还原」不回退）。
  // 对照组纪律（M1-10 先例）：开态跟随腿先证明量测尺对打字机状态有反应，
  // 否则「关态不动」在开关接线全断的死装置上也会空过。
  test('M1-95 守卫：打字机开→关往返后关态零空白、光标移动无残留跟随', async ({ page }) => {
    // 80 行撑出滚动面；本用例自载文档，与 beforeEach 的 5 行 DOC 无关。
    const guardDoc = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行。`).join('\n')
    await loadMarkdown(page, guardDoc, 'm1-95-guard.md')

    /** 滚动面几何快照：关态归零的直接观测量（不钉实现面，钉 DOM 结果）。 */
    const geometry = () =>
      page.evaluate(() => {
        const scroller = document.querySelector('.cm-scroller')
        const content = document.querySelector('.cm-content')
        if (!scroller || !content) throw new Error('编辑器滚动面缺席')
        const s = getComputedStyle(scroller)
        const c = getComputedStyle(content)
        return {
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          padTop: s.paddingTop,
          padBottom: s.paddingBottom,
          contentPadTop: c.paddingTop,
          contentPadBottom: c.paddingBottom,
        }
      })
    const scrollTopOf = () =>
      page.evaluate(() => document.querySelector('.cm-scroller')?.scrollTop ?? -1)

    // 焦点先行：loadMarkdown 后 activeElement=BODY，键盘进不了编辑器（M1-86 探针教训）。
    await page.locator('.cm-content').click()
    await settle(page)
    const baseline = await geometry()
    const s0 = await scrollTopOf()

    // 对照腿（开态跟随，M1-87 现行为）：光标跳文末必须引发居中跟随。
    await openViewMenu(page)
    await typewriterItem(page).click()
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+End')
    await expect.poll(scrollTopOf).toBeGreaterThan(s0 + 150)

    // 开→关往返，两拍都走真实菜单入口（M1-94 面内完成）。
    await openViewMenu(page)
    await typewriterItem(page).click()
    await settle(page)

    // 守卫腿①关态零空白：几何与开态前基线逐项相等（M1-95 落「开态余量」后即钉归零）。
    expect(await geometry()).toEqual(baseline)

    /**
     * 每拍读数：scrollTop＋光标相对窗顶的偏移＋光标是否还在窗内。
     *
     * 光标锚用**浏览器原生选区 caret rect**：本仓 CM6 扩展集未挂 drawSelection
     * （editor-core 无此导出），DOM 里没有 `.cm-cursor` 元素（m1-87 首跑六红同款
     * 教训）。折叠 caret 在行首等边界会给零矩形，退到所在 `.cm-line` 行盒。
     */
    const guardStep = () =>
      page.evaluate(() => {
        const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
        if (scroller === null) throw new Error('编辑器滚动面缺席')
        const windowRect = scroller.getBoundingClientRect()
        const selection = window.getSelection()
        let cursorRect: DOMRect | null = null
        if (selection !== null && selection.rangeCount > 0) {
          const range = selection.getRangeAt(0).getBoundingClientRect()
          if (range.bottom > range.top) cursorRect = range
        }
        if (cursorRect === null && selection !== null) {
          const anchor = selection.anchorNode
          const node = anchor instanceof Element ? anchor : (anchor?.parentElement ?? null)
          const lineEl = node?.closest('.cm-line') ?? null
          if (lineEl !== null) cursorRect = lineEl.getBoundingClientRect()
        }
        return {
          scrollTop: scroller.scrollTop,
          focused: document.activeElement?.closest('.cm-editor') !== null,
          cursorOffsetTop:
            cursorRect === null ? null : Math.round(cursorRect.top - windowRect.top),
          cursorVisible:
            cursorRect !== null &&
            cursorRect.top >= windowRect.top - 1 &&
            cursorRect.bottom <= windowRect.bottom + 1,
        }
      })


    // 守卫腿②无残留跟随：焦点回编辑器、光标放回可视窗中部，再上移 6 行，
    // scrollTop 一动不动（开态下同样键序会触发居中跟随；关态早退必须纹丝不动）。
    //
    // 为什么先点可视窗中部：关态 s1 已被夹到 scrollTopMax（开态 2509 摘掉余量后
    // 回到 1890），从文末直接上移 6 行会让光标移出可视窗，CM6 的 scrollIntoView
    // 就会合法地滚（2026-11-30 全量首跑红 1839 即此，逐拍探针读数在案：1890 恒定
    // 到第 4 次，第 5 次 1868、第 6 次 1839，每次约一行——不是打字机残留跟随）。
    // 只把起点放进窗内、不断言窗外行为：光标在窗内时 scrollTop 一动就是残留跟随。
    const mid = await page.evaluate(() => {
      const scroller = document.querySelector('.cm-scroller')
      if (scroller === null) throw new Error('编辑器滚动面缺席')
      const rect = scroller.getBoundingClientRect()
      // 取 60% 高度：上方留够 6 行（约 180px）余量，全程不出可视窗。
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.6 }
    })
    await page.mouse.click(mid.x, mid.y)
    await settle(page)
    const s1 = await scrollTopOf()
    const g1 = await geometry()
    const start = await guardStep()
    console.log(
      `[M1-94-READOUT] 关态起点 s1=${s1} scrollHeight=${g1.scrollHeight} clientHeight=${g1.clientHeight} scrollTopMax=${g1.scrollHeight - g1.clientHeight} 光标距窗顶=${start.cursorOffsetTop}px 焦点=${start.focused}`,
    )
    // 量测点自证：不聚焦就读不到 caret，后面的「没动」会变成空转绿。
    expect(start.focused, '点可视窗后编辑器应获得焦点（否则 caret 读数空转）').toBe(true)

    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('ArrowUp')
      await settle(page)
      const step = await guardStep()
      console.log(
        `[M1-94-READOUT] ArrowUp#${i + 1} scrollTop=${step.scrollTop} 光标距窗顶=${step.cursorOffsetTop}px 在窗内=${step.cursorVisible}`,
      )
      expect(
        step.cursorVisible,
        `第 ${i + 1} 次上移后光标应仍在可视窗内（否则 scrollTop 变动属 CM6 scrollIntoView，不是打字机跟随）`,
      ).toBe(true)
      expect(step.scrollTop, `打字机关闭后光标上移第 ${i + 1} 行，scrollTop 不该动`).toBe(s1)
    }
  })
})
