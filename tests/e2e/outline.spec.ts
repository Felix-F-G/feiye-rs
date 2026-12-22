/**
 * M0-6 大纲侧栏：浏览器模式 E2E（QA 写区 `tests/**`）。
 *
 * 覆盖票面最后一条验收：「浏览器模式 E2E 覆盖点击标题 → 滚动/聚焦」。
 * 四条用例对应四个真实风险：
 *   1. 跳转：点第二个大纲节点 → 光标落到该标题、编辑区真的滚了；
 *   2. 折叠：收起侧栏 → 叫回条接管 → `reload()` 仍收着（设置落了 localStorage，不是内存态）
 *      → 点叫回条复原；另有一条反向守卫钉「命令栏不得再有 toggle-sidebar」（M1-192 撤钮）；
 *   3. 空态：空文档 vs 有内容没标题，两种提示文案不同，且都不渲染空树；
 *   4. 多标签 key：两个标签各写 `# A` 时大纲 key 必须带 tabId，否则高亮/展开串标签。
 *
 * 断言只用 DOM 事实（`aria-current`、`data-outline-*`、`scrollTop`），不猜像素位置：
 * 像素受字体与主题影响，容器里也是近似字体。
 *
 * 桥（`window.__mdstudioTest`）未就绪时整条用例 skip，见 `bridge.ts`。
 */
import { expect, test } from '@playwright/test'

import { activateTab, getTabs, loadMarkdown, openApp, openTab, requireBridge } from './bridge'

/** 折起来的侧栏在 DOM 里是不存在的（条件渲染），所以断言 `count === 0` 而不是 hidden。 */
const sidebar = (page: import('@playwright/test').Page) => page.locator('aside.app__sidebar')
/**
 * M1-192 撤钮后的两件式侧栏开关（不再是命令栏那颗 `toggle-sidebar`）：
 *   - `sidebar-collapse`：侧栏头部里那颗「«」，只在侧栏展开时存在；
 *   - `sidebar-reveal`：收起后浮在正文左缘的叫回条，带 `aria-expanded="false"`。
 * 旧 `toggle-sidebar` 已随撤钮删除，见本文件末尾的反向守卫。
 */
const collapseBtn = (page: import('@playwright/test').Page) =>
  page.locator('[data-testid="sidebar-collapse"]')
const revealBtn = (page: import('@playwright/test').Page) =>
  page.locator('[data-testid="sidebar-reveal"]')

/** 60 个标题：超过 900px 视口，点最后一个必然要滚动，才能证明「跳转真的滚了」。 */
const LONG_DOC = Array.from({ length: 60 }, (_, i) => `# H${String(i + 1).padStart(2, '0')}`).join(
  '\n',
)

test.describe('M0-6 大纲侧栏', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('跳转：点第二个标题，光标落到该行且编辑区滚动', async ({ page }) => {
    await loadMarkdown(page, LONG_DOC)

    const items = page.locator('[data-outline-key]')
    await expect(items).toHaveCount(60)
    // 大纲顺序 = 文档顺序，第二条就是 H02
    await expect(items.nth(1)).toHaveText('H02')

    const scroller = page.locator('.cm-scroller')
    const before = await scroller.evaluate((el) => el.scrollTop)

    // 点最后一个标题：短文档看不出滚动，这条才是有意义的「滚了」
    await items.nth(59).click()

    // 可见完成点 1：光标在该标题上（App 由光标 offset 反推当前标题）
    await expect(items.nth(59)).toHaveAttribute('aria-current', 'location')
    // 可见完成点 2：DOM 选区确实落在 H60 那一行。
    // 不用 `.cm-activeLine`——本编辑器没装 `highlightActiveLine()`（混合预览自己管活动行），
    // 那个类根本不会出现；直接读 Selection 的 anchor 所属 `.cm-line` 才是光标真位置。
    await expect
      .poll(() =>
        page.evaluate(() => {
          const anchor = window.getSelection()?.anchorNode
          const el = anchor instanceof Element ? anchor : anchor?.parentElement
          return el?.closest('.cm-line')?.textContent ?? null
        }),
      )
      .toContain('H60')
    // 可见完成点 3：编辑区滚动位置确实变了
    await expect.poll(async () => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(before)
  })

  test('折叠：收起侧栏 → 叫回条接管 → reload 仍收着 → 叫回（设置持久化）', async ({ page }) => {
    await expect(sidebar(page)).toHaveCount(1)
    // 展开态：侧栏内收起钮在、叫回条不在（两件式开关的互斥面）。
    await expect(collapseBtn(page)).toBeVisible()
    await expect(revealBtn(page)).toHaveCount(0)

    await collapseBtn(page).click()
    await expect(sidebar(page)).toHaveCount(0)
    // 撤钮后收起态由叫回条表达：在场且明说 aria-expanded=false。
    await expect(revealBtn(page)).toBeVisible()
    await expect(revealBtn(page)).toHaveAttribute('aria-expanded', 'false')

    // 刷新一次：设置必须来自 localStorage（key: hehymd:settings:v1，M0-49 定名迁移），不是 React 内存态
    await page.reload()
    await expect(page.locator('#root')).toBeVisible()
    await requireBridge(page)
    await expect(sidebar(page)).toHaveCount(0)
    await expect(revealBtn(page)).toBeVisible()
    await expect(revealBtn(page)).toHaveAttribute('aria-expanded', 'false')
    // 收起态下侧栏内那颗「»」不该残留（条件渲染）。
    await expect(collapseBtn(page)).toHaveCount(0)

    // 叫回：点叫回条 → 侧栏回来、叫回条退场。
    await revealBtn(page).click()
    await expect(sidebar(page)).toHaveCount(1)
    await expect(revealBtn(page)).toHaveCount(0)
  })

  test('撤钮守卫：命令栏不得再有 toggle-sidebar（M1-192，锋哥 2026-11-24 令）', async ({
    page,
  }) => {
    // 反向守卫：侧栏开关曾被放回操作栏，锋哥 2026-11-24 拍板撤掉。
    // 这里钉「不许长回来」——栏上再出现 toggle-sidebar 即红，防止判据随判据一起回退。
    await expect(page.locator('.app__commands [data-testid="toggle-sidebar"]')).toHaveCount(0)
    await expect(page.locator('[data-testid="toggle-sidebar"]')).toHaveCount(0)
    // 正向面：撤钮后两件式开关各在其位（展开态：侧栏内收起钮在）。
    await expect(collapseBtn(page)).toBeVisible()
    await expect(revealBtn(page)).toHaveCount(0)
  })

  // 1.12.0（m1-294）侧栏键位搬迁的反向腿：`Ctrl+\` 自本版起不再收／叫侧栏
  // （那个键让给「清除格式」，见 editor-core `format.clear` 的 `Ctrl-\`）。
  // 同测跑 `Ctrl+Shift+L` 正控：先证量测尺对侧栏真有反应，否则「老键没反应」
  // 在开关接线全断的死装置上也会空过（M1-10 对照组纪律）。
  test('反向腿：Ctrl+\\ 不再收侧栏（Ctrl+Shift+L 正控仍可收、可叫回）', async ({ page }) => {
    await loadMarkdown(page, LONG_DOC)
    await expect(sidebar(page)).toHaveCount(1)

    // 焦点落在编辑区：`Ctrl+\` 现在是「清除格式」键，按下后侧栏必须一动不动。
    await page.locator('.cm-content').click()
    await page.keyboard.press('Control+Backslash')
    await expect(sidebar(page), 'Ctrl+\\ 自 1.12.0 起不再收侧栏').toHaveCount(1)
    await expect(collapseBtn(page)).toBeVisible()
    await expect(revealBtn(page)).toHaveCount(0)

    // 正控：真键 `Ctrl+Shift+L` 收 → 再按叫回（证明上面那条不是死装置空过）。
    await page.keyboard.press('Control+Shift+L')
    await expect(sidebar(page)).toHaveCount(0)
    await expect(revealBtn(page)).toBeVisible()
    await page.keyboard.press('Control+Shift+L')
    await expect(sidebar(page)).toHaveCount(1)
    await expect(revealBtn(page)).toHaveCount(0)
  })

  test('空态：空文档与「有内容没标题」文案不同，且都不渲染空树', async ({ page }) => {
    await loadMarkdown(page, '')
    await expect(page.getByTestId('outline-empty')).toContainText('空文档')
    await expect(page.locator('.outline__tree')).toHaveCount(0)

    await loadMarkdown(page, '只是一段普通正文，没有任何标题。\n\n还有第二段。')
    await expect(page.getByTestId('outline-empty')).toContainText('这个文档还没有标题')
    await expect(page.locator('.outline__tree')).toHaveCount(0)
  })

  test('多标签 key：两个标签各写 `# A`，大纲 key 带 tabId 且随标签重建', async ({ page }) => {
    await openTab(page, '甲.md', '# A\n\n甲的内容')
    await openTab(page, '乙.md', '# A\n\n乙的内容')

    const tabs = await getTabs(page)
    const jia = tabs.find((tab) => tab.name === '甲.md')
    const yi = tabs.find((tab) => tab.name === '乙.md')
    expect(jia, '甲.md 标签应存在').toBeTruthy()
    expect(yi, '乙.md 标签应存在').toBeTruthy()
    expect(jia?.id).not.toBe(yi?.id)

    // 乙是后开的，当前活动标签是乙：树里只有一条，key 是 `乙:tabId:a`
    const items = page.locator('[data-outline-key]')
    await expect(items).toHaveCount(1)
    await expect(items.first()).toHaveAttribute('data-outline-key', `${yi?.id}:a`)

    // 切回甲：树按甲重建，key 换成甲的 tabId——只按 `id` 做 key 的实现这里会露馅
    await activateTab(page, '甲.md')
    await expect(items).toHaveCount(1)
    await expect(items.first()).toHaveAttribute('data-outline-key', `${jia?.id}:a`)
    await expect(items.first()).toHaveText('A')
  })
})
