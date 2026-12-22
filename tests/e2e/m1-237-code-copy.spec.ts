import { expect, test, type Page } from '@playwright/test'
import { getEditorSelection, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-237 代码块复制键——浏览器腿（Core 起草，QA 审定修改；tests/** 提交权在 QA）。
 *
 * 单元腿 `code-lang.copy.test.ts` 已钉块集合、剪贴板调用与轻提示文案；本腿补 jsdom
 * 落不了的三件：
 * ① 真布局下复制键与语言胶囊**互不遮挡**——两者 right 偏移不同（胶囊 10+sb，
 *    复制键 10+sb+胶囊宽+6），所以复制键整体落在胶囊**左侧**，间隙≈6px。jsdom
 *    offsetWidth=0 量不到真宽，只有浏览器腿能验这条。
 * ② 剪贴板内容＝整块代码原文（不含围栏行与 info string）；config 已授
 *    clipboard-read/clipboard-write（同 context-menu.spec 先例，不用 execCommand 绕）。
 * ③ 点击后文档与选区不变（复制是纯读动作；实现里有 view.focus()，要证它不动选区）。
 *
 * 定位时序（M1-97 先例）：浮层定位走 requestMeasure＝下一动画帧生效，点击前先等
 * 两钮的盒都出来（expect.poll 到非零宽），不写死 sleep。
 *
 * 首跑读数待 Chief 点开的批次窗（本笔入库时窗未开，未跑）。
 */

const DOC = ['```js title="a.js"', 'const a = 1', 'let b = 2', '```', '', '尾段', ''].join('\n')

/** 复制键与胶囊的约定间距（px，code-lang.ts COPY_GAP_PX）。 */
const COPY_GAP_PX = 6

async function openWithDoc(page: Page): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, DOC, 'm1-237.md')
  // 光标放块外（尾段行真点击，m1-97 先例），保证块处于非活动态。
  await page.locator('.cm-content .cm-line', { hasText: '尾段' }).click()
}

interface RectSnapshot {
  badge: { left: number; right: number; top: number }
  copy: { left: number; right: number; top: number }
}

async function overlayRects(page: Page): Promise<RectSnapshot | null> {
  return page.evaluate(() => {
    const badge = document.querySelector<HTMLElement>('.cm-md-code-lang-badge')
    const copy = document.querySelector<HTMLElement>('button[data-md-action="code-copy"]')
    if (!badge || !copy) return null
    const rectOf = (el: HTMLElement) => {
      const r = el.getBoundingClientRect()
      return { left: r.left, right: r.right, top: r.top }
    }
    return { badge: rectOf(badge), copy: rectOf(copy) }
  })
}

/** 两钮都出且真宽就绪（定位在下一动画帧，poll 掉时序）。 */
async function waitOverlay(page: Page): Promise<RectSnapshot> {
  await expect
    .poll(async () => {
      const rects = await overlayRects(page)
      return (
        rects !== null && rects.copy.right > rects.copy.left && rects.badge.right > rects.badge.left
      )
    })
    .toBe(true)
  return (await overlayRects(page))!
}

test('非活动围栏块：复制键与胶囊并存、互不遮挡（真布局）', async ({ page }) => {
  await openWithDoc(page)
  const rects = await waitOverlay(page)

  // 不遮挡：复制键整体落在胶囊左侧，两盒间留出约定间距（偏移差＝胶囊宽＋间距，
  // 宽度取 offsetWidth 整数、亚像素取整各让 1px）。
  expect(rects.copy.right).toBeLessThanOrEqual(rects.badge.left)
  const gap = rects.badge.left - rects.copy.right
  expect(gap).toBeGreaterThanOrEqual(COPY_GAP_PX - 2)
  expect(gap).toBeLessThanOrEqual(COPY_GAP_PX + 2)

  // 同行顶对齐（同一锚点同一遍读数）。
  expect(Math.abs(rects.copy.top - rects.badge.top)).toBeLessThanOrEqual(1)
})

test('点击复制键：剪贴板收到整块原文（不含围栏行与 info string），文档与选区不动', async ({
  page,
}) => {
  await openWithDoc(page)
  await waitOverlay(page)

  const before = {
    doc: await getMarkdown(page),
    selection: await getEditorSelection(page),
  }
  await page.click('button[data-md-action="code-copy"]')
  // 轻提示先断（反馈只挂 1200ms，先读剪贴板会把窗口耗掉），随后自动恢复「复制」。
  await expect(page.locator('button[data-md-action="code-copy"]')).toHaveText('已复制')
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe('const a = 1\nlet b = 2')
  await expect(page.locator('button[data-md-action="code-copy"]')).toHaveText('复制', {
    timeout: 3000,
  })
  expect(await getMarkdown(page)).toBe(before.doc)
  expect(await getEditorSelection(page)).toEqual(before.selection)
})

test('容器内围栏块：胶囊在、复制键不在（本票边界）', async ({ page }) => {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(
    page,
    ['> ```js', '> code', '> ```', '', '尾段', ''].join('\n'),
    'm1-237-quote.md',
  )
  await page.locator('.cm-content .cm-line', { hasText: '尾段' }).click()
  await expect(page.locator('.cm-md-code-lang-badge')).toHaveCount(1)
  await expect(page.locator('button[data-md-action="code-copy"]')).toHaveCount(0)
})
