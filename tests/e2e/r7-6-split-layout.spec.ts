/**
 * R7-6 2.1.1：双栏布局——左右平分「侧栏之外的剩余宽度」+ 中间分隔条可拖 + 侧栏显隐联动。
 *
 * 背景（2.1.0 真机 E-4 反馈）：双栏已出现但「不是平分的，左侧栏太小了，各自宽度无法调节
 * （中间分隔条不能拖）；隐藏左侧边栏后双栏也要跟着联动」。
 *
 * 根因：2.1.0 右栏 `flex: 1 1 50%` 按整窗 50% 取基宽，左栏只剩 50% 减侧栏 → 左小右大；
 * 且没有分隔条。
 *
 * 本 spec 钉：
 * 1. 打开双栏：`.app__body` 与 `.app__split` 宽度近似相等（误差 ≤ 8px；按剩余宽度平分）；
 * 2. 拖中间分隔条（`split-resizer`）→ 左/右比例真的改变（约 60/40）；
 * 3. 收起侧栏（`sidebar-collapse`）→ 两栏都变宽、比例保持（仍近似 60/40）；
 * 4. 双击分隔条 → 回 50/50；
 * 5. 右栏 × 退出双栏。
 */
import { expect, test, type Page } from '@playwright/test'
import { openApp, openTab, requireBridge } from './bridge'

async function widths(page: Page) {
  return page.evaluate(() => {
    const body = document.querySelector('.app__body')
    const split = document.querySelector('.app__split')
    const aside = document.querySelector('.app__sidebar')
    const w = (el: Element | null) => (el ? el.getBoundingClientRect().width : 0)
    return { body: w(body), split: w(split), aside: w(aside) }
  })
}

async function openSplit(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await openTab(page, 'A.md', '# A\n\n左栏正文。\n')
  await openTab(page, 'B.md', '# B\n\n右栏正文。\n')
  // 右键 B.md 标签 → 在右侧打开（双栏）
  await page.locator('.tabs .tab', { hasText: 'B.md' }).click({ button: 'right' })
  const item = page.getByTestId('context-menu-item-tab.split')
  await expect(item).toBeVisible()
  await item.click()
  await expect(page.locator('.app__split')).toBeVisible()
}

test.describe('R7-6 2.1.1：双栏宽度（平分 + 可拖 + 侧栏联动）', () => {
  test('默认平分；拖分隔条改比例；收起侧栏联动变宽；双击回平分；× 退出', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 })
    await openSplit(page)

    // 1) 默认平分：两栏宽度近似相等（按侧栏之外的剩余宽度平分）。
    // 失败时把量到的宽度/内联样式/容器信息带出来（读数带原因，下一轮不用猜）。
    const probe = await page.evaluate(() => {
      const pick = (sel: string) => {
        const el = document.querySelector(sel)
        if (!el) return null
        const rect = el.getBoundingClientRect()
        const style = getComputedStyle(el)
        return {
          sel,
          width: Math.round(rect.width),
          left: Math.round(rect.left),
          flexGrow: style.flexGrow,
          flexBasis: style.flexBasis,
          display: style.display,
        }
      }
      return {
        viewport: window.innerWidth,
        main: pick('.app__main'),
        body: pick('.app__body'),
        split: pick('.app__split'),
        aside: pick('.app__sidebar'),
        resizer: pick('.app__split-resizer'),
        ratioStored: localStorage.getItem('hehymd:split-ratio'),
      }
    })
    await expect
      .poll(async () => {
        const { body, split } = await widths(page)
        return Math.abs(body - split) < 8 ? 'ok' : JSON.stringify({ body, split, probe })
      })
      .toBe('ok')
    const initial = await widths(page)
    expect(initial.body).toBeGreaterThan(300)
    expect(initial.split).toBeGreaterThan(300)

    // 2) 拖中间分隔条向右 100px → 左栏变宽、右栏变窄（比例约 0.5+100/两栏合计）。
    const resizer = page.getByTestId('split-resizer')
    const box = await resizer.boundingBox()
    expect(box).not.toBeNull()
    const startX = box!.x + box!.width / 2
    const startY = box!.y + 80
    await page.mouse.move(startX, startY)
    await page.mouse.down()
    await page.mouse.move(startX + 100, startY, { steps: 5 })
    await page.mouse.up()
    await expect
      .poll(async () => {
        const { body, split } = await widths(page)
        return body / (body + split)
      })
      .toBeGreaterThan(0.57)
    const dragged = await widths(page)
    expect(dragged.body).toBeGreaterThan(initial.body + 50)
    expect(dragged.split).toBeLessThan(initial.split - 50)

    // 3) 收起侧栏 → 两栏都变宽、比例保持（侧栏隐藏联动）。
    await page.getByTestId('sidebar-collapse').click()
    await expect(page.locator('.app__sidebar')).toHaveCount(0)
    await expect
      .poll(async () => {
        const { body, split } = await widths(page)
        return body + split
      })
      .toBeGreaterThan(initial.body + initial.split + initial.aside - 8)
    const afterCollapse = await widths(page)
    const ratioBefore = dragged.body / (dragged.body + dragged.split)
    const ratioAfter = afterCollapse.body / (afterCollapse.body + afterCollapse.split)
    expect(Math.abs(ratioAfter - ratioBefore)).toBeLessThan(0.03)

    // 4) 双击分隔条 → 回 50/50。
    const resizer2 = page.getByTestId('split-resizer')
    const box2 = await resizer2.boundingBox()
    await page.mouse.dblclick(box2!.x + box2!.width / 2, box2!.y + 80)
    await expect
      .poll(async () => {
        const { body, split } = await widths(page)
        return Math.abs(body - split)
      })
      .toBeLessThan(8)

    // 5) 右栏 × 退出双栏。
    await page.getByTestId('split-close').click()
    await expect(page.locator('.app__split')).toHaveCount(0)
    await expect(page.getByTestId('split-resizer')).toHaveCount(0)
  })
})
