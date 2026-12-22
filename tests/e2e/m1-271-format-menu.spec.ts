/**
 * m1-271 命令栏「格式 ▾」e2e（五条腿）。
 *
 * 入库：Host 起草、Chief 代写入库并跑（#W485 发 QA 后 21 分钟未接，按「关键路径代写记档」办）；
 * 此后本文件的维护归 QA。
 *
 * 钉面（票面验收 1～4 的浏览器腿）：
 * 1. 栏上有「格式」钮，点开两栏三段小标题＝格式／插入／段落（左栏两段、右栏一段），
 *    项数＝单源组表合计（不写死常数，随 1.7 各票加行自动跟）；
 * 2. 键位提示串＝命令表现取值，**逐字不美化**（加粗→`Ctrl-b`，不是 `Ctrl+B`）；
 *    无键位的条目（分割线）不渲染提示节点，不留空壳；
 * 3. 点「加粗」→ 正文被包 `**` 且面板关；Esc 关且焦点回触发钮；
 * 4. 点外关；重载后不复原开合（不落设置、不记忆）；
 * 5. 尺寸实测（jsdom 无布局，只有窗内跑得出）：
 *    - 「更多」改图标-only 后就地量 `[data-testid="overflow-more"]` ＝ 42px
 *      （克隆到 body 外量会丢祖先宽度、得 32px 假值——Designer 踩过）；
 *    - 面板宽 344、条目高 28、544 档面板右缘 ≤ 视口右−16；
 *    - **面板无横向溢出**：`scrollWidth === clientWidth`。两栏 167＋168＋分隔线 1＝336，
 *      而 border-box 下内容盒＝344−边框 2−内距 8＝334，差 2px；`overflow-y:auto` 会把
 *      横轴算成 auto，2px 溢出会常驻一条横向滚动条。这条腿就是钉它。
 *
 * 装置事实：
 *   - 浏览器腿的组合根里 `exportPdf` 为 null，可收序只剩 选择文件夹／导出 HTML；
 *     所以本文件**不写死**收起集合，只按「更多是否出现」自适应收窄，尺寸判据读实测。
 *   - 两栏是同组视觉排版、不是二级菜单：不测 ←→ 跨列跳（设计上不实现）。
 */
import { expect, test, type Page } from '@playwright/test'

import { COMMAND_MENU_GROUPS } from '../../apps/desktop/src/shared/editor-command-menu'

import { getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

const DOC = '加粗这句\n'

/**
 * 面板项数不写死：直接读单源组表合计（m1-275～278 各票加行，写死会逐票过期）。
 * 这里断言的是「面板项数 === 组表合计」，写死一个常数就测不出漏登记／多渲染。
 *
 * 但**不能拿组表全量合计**：`FormatMenu.tsx` 只渲染 格式／插入／段落 三段（左栏两段、
 * 右栏一段），「编辑」组只喂效率指南——m1-288 的 `edit.pastePlainText` 落在那组，
 * 剪贴板动作不进「格式 ▾」面板（`command-groups.ts` 头注写明）。所以取面板实际渲染
 * 的那几组之和；组名拼错就在模块加载时抛，绝不静默算成 0 项或少数一组。
 */
const PANEL_GROUP_LABELS = ['格式', '插入', '段落'] as const
const PANEL_ITEMS = PANEL_GROUP_LABELS.map((label) => {
  const group = COMMAND_MENU_GROUPS.find((candidate) => candidate.label === label)
  if (!group) throw new Error(`命令栏「格式」面板缺组：${label}`)
  return group.commands.length
}).reduce((sum, count) => sum + count, 0)

const trigger = (page: Page) => page.getByTestId('format-menu')
const panel = (page: Page) => page.getByTestId('format-panel')

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-271-format.md')
}

/** 文档正文（编辑器内归一化 \n）。 */
async function docOf(page: Page): Promise<string> {
  return getMarkdown(page)
}

test.describe('m1-271 命令栏「格式 ▾」', () => {
  test('点「格式」→ 两栏三段、项数＝单源组表合计、小标题与组表同序', async ({ page }) => {
    await openWithDoc(page)

    await expect(trigger(page)).toBeVisible()
    await expect(trigger(page)).toHaveAttribute('aria-haspopup', 'menu')
    await expect(panel(page)).toBeHidden()

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()
    await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true')

    const heads = await panel(page)
      .locator('.app__format-heading')
      .evaluateAll((nodes) => nodes.map((node) => node.textContent ?? ''))
    expect(heads).toEqual(['格式', '插入', '段落'])

    await expect(panel(page).locator('[data-format-item]')).toHaveCount(PANEL_ITEMS)
    // 两栏 ＋ 一条分隔线：两栏只是排版，不是二级菜单。
    await expect(panel(page).locator('.app__format-col')).toHaveCount(2)
    await expect(panel(page).locator('.app__format-divider')).toHaveCount(1)
  })

  test('键位提示串来自命令表：加粗原样 Ctrl-b、无键位的分割线不渲染提示节点', async ({ page }) => {
    await openWithDoc(page)
    await trigger(page).click()

    const boldKey = panel(page).locator('[data-format-key="format.bold"]')
    await expect(boldKey).toHaveCount(1)
    // 逐字取 commandByName('format.bold').key＝'Ctrl-b'，不做大小写美化。
    await expect(boldKey).toHaveText('Ctrl-b')

    // insert.thematicBreak 命令表里无键位：不许出现空提示节点。
    await expect(
      panel(page).locator('[data-format-item="insert.thematicBreak"] [data-format-key]'),
    ).toHaveCount(0)
  })

  test('点「加粗」→ 正文包 ** 且面板关；Esc 关且焦点回触发钮', async ({ page }) => {
    await openWithDoc(page)
    await trigger(page).click()
    await panel(page).locator('[data-format-item="format.bold"]').click()
    await expect(panel(page)).toBeHidden()
    await expect.poll(() => docOf(page)).toContain('**')

    await trigger(page).click()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    await expect(trigger(page)).toBeFocused()
  })

  test('点外关；重开不记忆上次开合（不落设置）', async ({ page }) => {
    await openWithDoc(page)
    await trigger(page).click()
    await expect(panel(page)).toBeVisible()
    await page.locator('.cm-content').click()
    await expect(panel(page)).toBeHidden()

    await page.reload()
    await openWithDoc(page)
    await expect(panel(page)).toBeHidden()
  })

  test('尺寸实测：「更多」42px、面板 344、条目高 28、无横向溢出', async ({ page }) => {
    await openWithDoc(page)

    // 收窄到「更多」出现（不写死档位：浏览器 runtime 的可收项只有两颗）。
    const more = page.getByTestId('overflow-more')
    for (const width of [560, 544, 520, 480, 420]) {
      await page.setViewportSize({ width, height: 800 })
      await page.evaluate(
        () =>
          new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      )
      if (await more.isVisible()) break
    }
    await expect(more).toBeVisible()
    // 就地量：克隆到 body 外会丢祖先宽度而量出 32px。
    const moreBox = await more.evaluate((el) => el.getBoundingClientRect().width)
    expect(moreBox).toBe(42)

    await page.setViewportSize({ width: 544, height: 800 })
    await trigger(page).click()
    await expect(panel(page)).toBeVisible()

    const geometry = await panel(page).evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const item = el.querySelector('[data-format-item]')
      const style = getComputedStyle(el)
      const cols = Array.from(el.querySelectorAll<HTMLElement>('.app__format-col')).map(
        (col) => col.getBoundingClientRect().width,
      )
      const divider = el.querySelector<HTMLElement>('.app__format-divider')
      return {
        width: rect.width,
        right: rect.right,
        viewport: window.innerWidth,
        itemHeight: item ? item.getBoundingClientRect().height : 0,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        // 内容盒可用宽：border-box 下扣掉左右边框与内距（实测 344−2−8＝334）。
        contentWidth:
          rect.width -
          parseFloat(style.borderLeftWidth) -
          parseFloat(style.borderRightWidth) -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight),
        cols,
        divider: divider ? divider.getBoundingClientRect().width : 0,
      }
    })

    expect(geometry.width).toBe(344)
    expect(geometry.itemHeight).toBe(28)
    // 544 档：触发钮左缘 184 ＋ 面板 344 ＝ 528，右侧留 16px 窗边距。
    expect(geometry.right).toBeLessThanOrEqual(geometry.viewport - 16 + 0.5)
    // 两栏＋分隔线必须装进内容盒（装不进就常驻一条横向滚动条）；
    // 这条不写死列宽数字：以后调列宽也算得对，只要还在盒内。
    const columns = geometry.cols.reduce((sum, width) => sum + width, 0) + geometry.divider
    expect(columns).toBeLessThanOrEqual(geometry.contentWidth)
    // 无横向溢出：scrollWidth 不许大于 clientWidth。
    expect(geometry.scrollWidth).toBe(geometry.clientWidth)
  })
})
