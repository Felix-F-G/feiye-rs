/**
 * M1-273 效率指南浮层 e2e（QA 写区：Host 起草的 /tmp 草稿由 QA 认领、复核判据后入库）。
 *
 * 四条钉面（票面验收 2＋4 的浏览器腿，逐条独立成 case 以便红了能点名）：
 * 1. 状态栏右下角有**纯文字**入口「效率指南」；点它浮层开，三列表头＝功能／快捷键／Markdown，
 *    面板向上弹（底边在入口之上），非 modal（无遮罩、不设 aria-modal）。
 * 2. 五组小标题按定稿顺序可见（行内格式／段落／插入／编辑／查找替换），每组至少一行数据；
 *    键位是命令表现取的值——取两条真值：加粗 → `Ctrl＋B`、斜体 → `Ctrl＋I`。
 *    「编辑」组是 m1-288 起新增的（粘贴为纯文本落在那里，见
 *    `services/command-groups.ts` 与 `efficiency-guide.ts` 的 `resolveGuideGroups`）。
 * 3. Esc 关且**焦点回入口按钮**（键盘关必须给焦点归宿，否则 Tab 从文档头重来）；点外也关；
 *    浮层 computed z-index ＝ 30（`--shell-z-menu`）——这条钉的是实测坑：不给会被
 *    `.tabs`(z:1) 吃掉表头那行。
 *    **「点外关」只断开合复位，不断焦点回入口**（2026-12-04 实测）：`closeGuide()` 在
 *    pointerdown 里 `focus(entry)`，随后浏览器对鼠标点击的默认行为 blur 掉它（点状态栏
 *    inert 文字 → 焦点落 body；点正文 → 焦点给正文）。点正文还把焦点夺回入口本就是抢错，
 *    故此处断可测等价面：面板关掉、aria-expanded 复位、入口没被盖住、再点还能开。
 * 4. 重载后开合态不恢复（不落设置、不记忆）。
 *
 * 装置事实（先读再改）：
 *   - 面板挂在底部状态栏右侧区里、`position:absolute; bottom:calc(100% + 8px)` 向上弹，
 *     固定 380 宽；窄窗自适应**明确不做**（GUIDE-PLAN §6），所以这里不设窄视口用例。
 *   - 键位真值唯一真相是 `packages/editor-core/src/commands.ts`，同源由
 *     `services/efficiency-guide.test.ts` 的四条断言钉着（表内不存 key，渲染时现取）。
 *     浏览器腿拿不到那条门，只断**显示面真值**：`Ctrl-b` 排版成 `Ctrl＋B`（修饰键原样、
 *     末段单字符大写）。所以这里断两条已知真值，不断表结构、不复制命令表。
 *   - 重载用 `reloadApp`（bridge 里带崩溃防护），不是裸 `page.reload()`。
 *   - 点外用状态栏左侧 `.app__meta`（同一行、在面板外、又不是入口钮）——比点正文稳：
 *     不依赖正文是否滚到哪、也不会顺手把光标落进编辑器。
 *
 * 跑法（e2e 单跑道；锁与窗由 Chief 点，本文件不自己开窗）：
 *   bash tests/e2e/lock.sh acquire --window "Chief | <群原话> | <时刻>" QA-m1-273
 *   export E2E_HOLDER=QA-m1-273
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-273-efficiency-guide.spec.ts --workers=1
 */
import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, openApp, reloadApp } from './bridge'

const entry = (page: Page) => page.getByTestId('guide-entry')
const panel = (page: Page) => page.getByTestId('guide')
const statusbar = (page: Page) => page.locator('footer.app__statusbar')

test.describe('M1-273 效率指南浮层', () => {
  test('状态栏右下角纯文字入口；点开三列表头在、面板向上弹', async ({ page }) => {
    await openApp(page)

    await expect(entry(page)).toBeVisible()
    await expect(entry(page)).toHaveText('效率指南')
    // 「纯文字」：不许是图标钮（设计定稿 60×20 文字钮，无图形子节点）
    await expect(entry(page).locator('svg, img, picture')).toHaveCount(0)
    await expect(entry(page)).toHaveAttribute('aria-expanded', 'false')

    // 入口挂在状态栏里，且落在这一行的右半边（右下角）
    await expect(statusbar(page).locator('[data-testid="guide-entry"]')).toHaveCount(1)
    const footerBox = await statusbar(page).boundingBox()
    const entryBox = await entry(page).boundingBox()
    expect(footerBox, '状态栏必须有盒子').not.toBeNull()
    expect(entryBox, '入口必须有盒子').not.toBeNull()
    expect(entryBox!.x + entryBox!.width / 2).toBeGreaterThan(footerBox!.x + footerBox!.width / 2)
    expect(entryBox!.y).toBeGreaterThanOrEqual(footerBox!.y - 1)
    expect(entryBox!.y + entryBox!.height).toBeLessThanOrEqual(footerBox!.y + footerBox!.height + 1)

    // 关着时面板不在 DOM（条件渲染，不是 display:none）
    await expect(panel(page)).toHaveCount(0)

    await entry(page).click()
    await expect(panel(page)).toBeVisible()
    await expect(entry(page)).toHaveAttribute('aria-expanded', 'true')

    // 非 modal：查得到 role=dialog，但不设 aria-modal（指南要能一边看一边按正文键）
    await expect(panel(page)).toHaveAttribute('role', 'dialog')
    await expect(panel(page)).not.toHaveAttribute('aria-modal', 'true')
    await expect(panel(page)).toHaveAttribute('aria-label', '效率指南')

    // 三列表头按语义取（th[scope=col]）
    const heads = panel(page).locator('th[scope="col"]')
    await expect(heads).toHaveCount(3)
    await expect(heads.nth(0)).toHaveText('功能')
    await expect(heads.nth(1)).toHaveText('快捷键')
    await expect(heads.nth(2)).toHaveText('Markdown')

    // 向上弹：面板底边在入口顶边之上（状态栏内向上开，不往下压状态栏）
    const panelBox = await panel(page).boundingBox()
    expect(panelBox, '面板必须有盒子').not.toBeNull()
    expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(entryBox!.y + 1)

    await assertNoPageError(page, '入口与三列表头')
  })

  test('五组可见；键位取命令表现值（加粗 Ctrl＋B、斜体 Ctrl＋I）', async ({ page }) => {
    await openApp(page)
    await entry(page).click()
    await expect(panel(page)).toBeVisible()

    // 五组小标题：每组 tbody 首行 th[scope=colgroup]，顺序照 GUIDE-PLAN §2
    // （m1-288 起「编辑」插在「插入」与「查找替换」之间，见 resolveGuideGroups）。
    const groups = panel(page).locator('th[scope="colgroup"]')
    await expect(groups).toHaveCount(5)
    await expect(groups.nth(0)).toHaveText('行内格式')
    await expect(groups.nth(1)).toHaveText('段落')
    await expect(groups.nth(2)).toHaveText('插入')
    await expect(groups.nth(3)).toHaveText('编辑')
    await expect(groups.nth(4)).toHaveText('查找替换')

    // 每组至少一行数据（组标题行 + ≥1 数据行）——防「组还在、行被过滤空了」的假绿
    const bodies = panel(page).locator('tbody')
    await expect(bodies).toHaveCount(5)
    for (let index = 0; index < 5; index += 1) {
      expect(
        await bodies.nth(index).locator('tr').count(),
        `第 ${index + 1} 组必须至少有一行数据`,
      ).toBeGreaterThan(1)
    }

    // 键位是命令表现取的：`format.bold` = `Ctrl-b` → 排版成 `Ctrl＋B`
    const boldKey = panel(page)
      .locator('tbody tr')
      .filter({ hasText: '加粗' })
      .first()
      .locator('td')
      .first()
    await expect(boldKey).toHaveText('Ctrl＋B')

    // 第二条真值：`format.italic` = `Ctrl-i` → `Ctrl＋I`
    const italicKey = panel(page)
      .locator('tbody tr')
      .filter({ hasText: '斜体' })
      .first()
      .locator('td')
      .first()
    await expect(italicKey).toHaveText('Ctrl＋I')

    await assertNoPageError(page, '五组与键位现值')
  })

  test('Esc 关（焦点回入口）、点外关；浮层压过标签条（z-index 30）', async ({ page }) => {
    await openApp(page)
    await entry(page).click()
    await expect(panel(page)).toBeVisible()

    // 压过 .tabs(z:1)：不给 --shell-z-menu 表头那行会被标签条吃掉
    expect(await panel(page).evaluate((node) => getComputedStyle(node).zIndex)).toBe('30')

    // 关法一：Esc——键盘关必须把焦点送回入口
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
    await expect(entry(page)).toBeFocused()
    await expect(entry(page)).toHaveAttribute('aria-expanded', 'false')

    // 关法二：点面板外（状态栏左侧，同一行、面板外、非入口）。
    // 焦点面照文件头说明不断「回入口」：鼠标点击的默认 blur 在后，点正文时焦点本该给正文。
    await entry(page).click()
    await expect(panel(page)).toBeVisible()
    await statusbar(page)
      .locator('.app__meta')
      .click({ position: { x: 4, y: 4 } })
    await expect(panel(page)).toHaveCount(0)
    await expect(entry(page)).toHaveAttribute('aria-expanded', 'false')
    // 等价面：入口没被盖住、状态复位后还能再开（不是「关掉就坏了」）
    await expect(entry(page)).toBeVisible()
    await entry(page).click()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)

    await assertNoPageError(page, 'Esc 与点外关')
  })

  test('重载后开合态不恢复（不落设置、不记忆）', async ({ page }) => {
    await openApp(page)
    await entry(page).click()
    await expect(panel(page)).toBeVisible()

    await reloadApp(page)
    await expect(entry(page)).toBeVisible()
    // 重载后必须是关的：开合只活在内存里
    await expect(panel(page)).toHaveCount(0)
    await expect(entry(page)).toHaveAttribute('aria-expanded', 'false')

    // 重载后还能正常开（不是「入口坏了所以关着」那种假绿），关掉收尾
    await entry(page).click()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)

    await assertNoPageError(page, '重载后不恢复')
  })
})
