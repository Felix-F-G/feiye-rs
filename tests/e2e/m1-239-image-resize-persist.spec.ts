import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  closeTab,
  getMarkdown,
  getTabs,
  loadMarkdown,
  openApp,
  openTab,
  requireBridge,
} from './bridge'

/**
 * M1-239 图片宽度：浏览器腿三条（票面容器侧验收条，
 * `docs/tickets/m1-239-image-drag-resize.md:25`「重开文档宽度仍生效（解析往返）；
 * e2e：拖角→源码含 `=W`→关闭重开仍缩放」）。
 *
 * 产品面三件都已在树上（HEAD 时）：markdown-core 认 `![alt](src =W)` 并 `serializeImage`
 * 往返（`acaf60d8`）；editor-core 预览态右下角拖角把手、松手单事务写回（`4b4c7002`，
 * `packages/editor-core/src/preview-image-resize.ts`）；widgets 有宽度注记时出
 * `style="width:min(Wpx, 100%)"`（`a2d2efd8`）。本文件只钉这三件的接缝，
 * **不改产品码、不加 `test.fail()` / `test.skip()`**。
 *
 * 夹具自足（硬规矩：测试素材不依赖外部图片文件）：图片一律 data URI 内嵌。
 * 这里用 240×120 的 SVG 而不是 1×1 PNG——本条要的是「拖得动、改得出数字」，
 * 1px 固有宽拖多远都只有 1px 量纲，读不出宽度变化。
 *
 * 装置两条要点：
 * 1. 拖拽走真实输入链（`page.mouse` down → steps 分步 move → up），不派发合成事件、
 *    不用 `force:true`；把手坐标从 `boundingBox()` 现场取，不点名未渲染的元素。
 * 2. 落点取 `box.x + 4, box.y + 4`：把手 12×12、`right/bottom: -5px` 各探出 tile
 *    1px 多一点，几何中心其实落在 tile 边界外；偏内 4px 才既在把手内、又在 tile 内，
 *    命中元素不歧义（探出那一像素压在谁身上取决于相邻块，不做赌注）。
 *
 * 读数状态：本文件落库时**没有绿读数**（Chief 统一点窗跑全量，QA 不起 serve、不开浏览器）。
 */

/** 240×120 纯色 SVG（base64，内无空格/括号/反斜杠，裸 dest 形态原样可解析）。 */
const IMAGE_URI =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIyNDAiIGhlaWdodD0iMTIwIj48cmVjdCB3aWR0aD0iMjQwIiBoZWlnaHQ9IjEyMCIgZmlsbD0iIzdhYTJmNyIvPjwvc3ZnPg=='
/** 图的固有宽（SVG 自带 width=240）：无注记时渲染宽就应是它，拖拽的起点量纲。 */
const NATURAL_WIDTH = 240
const TAB_NAME = 'm1-239-image-resize.md'
/** 光标默认停在文首标题块——图片独占段不活动，才出 tile 与把手。 */
const DOC = ['# 图片宽度', '', `![图](${IMAGE_URI})`, '', '尾段。', ''].join('\n')
/** 横向拖拽位移：360px 远小于 1440 视口下的内容宽，不会被 `maxWidth` 夹住。 */
const DRAG_DX = 120

function imageOf(page: Page): Locator {
  return page.locator('.cm-content img.md-image')
}

function handleOf(page: Page): Locator {
  return page.locator('.cm-content [data-md-resize-handle]')
}

/**
 * 等图真画出来并返回当前渲染宽：widget 已出（1 个 img）＋固有宽到位＋盒宽 > 0。
 * 三个条件缺一，产品侧 `startWidth <= 0` 直接不拖（`preview-image-resize.ts`
 * 取不到布局宽就回退源码里的宽度、再没有就放弃），红会落在错误的层上。
 */
async function waitImageReady(page: Page): Promise<number> {
  const image = imageOf(page)
  await expect(image).toHaveCount(1)
  await expect
    .poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBe(NATURAL_WIDTH)
  await expect
    .poll(() => image.evaluate((el) => el.getBoundingClientRect().width))
    .toBeGreaterThan(0)
  return image.evaluate((el) => el.getBoundingClientRect().width)
}

/** 从 doc 文本取图片行的宽度注记（`![alt](src =W)` 的 W）；无注记返回 null。 */
function writtenWidthOf(markdown: string): number | null {
  const line = markdown.split('\n').find((text) => text.startsWith('![图]('))
  if (line === undefined) return null
  const matched = / =([0-9]+(?:\.[0-9]+)?)\)$/.exec(line)
  if (matched === null) return null
  const width = Number(matched[1] ?? '')
  return Number.isFinite(width) ? width : null
}

/** 真起鼠标链把右下角把手横拖 `dx` 像素（负值＝缩窄）。 */
async function dragCornerBy(page: Page, dx: number): Promise<void> {
  const corner = handleOf(page)
  await expect(corner).toHaveCount(1)
  const box = await corner.boundingBox()
  expect(box, '把手没有布局盒：装置问题（widget 未渲染/未点名），不是产品缺陷').not.toBeNull()
  if (box === null) return
  const x = box.x + 4
  const y = box.y + 4
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 8 })
  await page.mouse.up()
}

test.describe('M1-239: 预览态图片拖角缩放（宽度注记写回与往返）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('[M1-239] 拖右下角把手：源码写回 =W，W 由拖拽位移推出', async ({ page }) => {
    await loadMarkdown(page, DOC, TAB_NAME)

    const startWidth = await waitImageReady(page)
    // 起点自证：无注记＝按固有宽渲染（否则「拖后变宽」可能只是本来就这样）
    expect(startWidth).toBeCloseTo(NATURAL_WIDTH, 0)
    expect(writtenWidthOf(await getMarkdown(page))).toBeNull()

    await dragCornerBy(page, DRAG_DX)
    const expected = Math.round(startWidth + DRAG_DX)

    // 松手后单事务写回：等 doc 文本出现宽度注记，值＝起始宽＋横向位移（±1 留亚像素）
    await expect.poll(async () => writtenWidthOf(await getMarkdown(page))).toBe(expected)
    const markdown = await getMarkdown(page)
    const written = writtenWidthOf(markdown)
    expect(written).not.toBeNull()
    expect(Math.abs((written ?? 0) - (startWidth + DRAG_DX))).toBeLessThanOrEqual(1)
    // 写回只加注记：原 data URI 一字不差（base64 里没有要转义的字符，序列化必须原样）
    expect(markdown).toContain(`![图](${IMAGE_URI} =`)

    // 渲染面跟着换宽——不是只改了源码文本
    const rendered = await waitImageReady(page)
    expect(Math.abs(rendered - expected)).toBeLessThanOrEqual(1)
  })

  test('[M1-239] 关闭重开：宽度从注记解析回来，渲染仍按 =W', async ({ page }) => {
    await loadMarkdown(page, DOC, TAB_NAME)
    const startWidth = await waitImageReady(page)

    await dragCornerBy(page, DRAG_DX)
    const expected = Math.round(startWidth + DRAG_DX)
    await expect.poll(async () => writtenWidthOf(await getMarkdown(page))).toBe(expected)
    const persisted = await getMarkdown(page)
    expect(persisted).not.toBe(DOC)

    // 关闭重开：走真实关标签链（桥的 closeTab 是产品 close，force 关＝脏文档不弹框），
    // 再用同一份文本新开——这一趟才是「解析往返」，不是同一份 DOM 留着没动。
    expect(await closeTab(page, TAB_NAME)).toBe(true)
    await expect
      .poll(async () => (await getTabs(page)).some((tab) => tab.name === TAB_NAME))
      .toBe(false)
    await openTab(page, TAB_NAME, persisted)
    await expect.poll(() => getMarkdown(page)).toBe(persisted)

    // 断真宽度：渲染宽 ≈ W，且明确不是固有宽 240（断到真宽度而非「属性存在」）
    const reopened = await waitImageReady(page)
    expect(Math.abs(reopened - expected)).toBeLessThanOrEqual(1)
    expect(Math.abs(reopened - NATURAL_WIDTH)).toBeGreaterThan(1)
    const styleWidth = await imageOf(page).evaluate((el) => el.getAttribute('style') ?? '')
    expect(styleWidth).toContain(`${expected}px`)
  })

  test('[M1-239] 活动块不出把手：点图露源码把手撤，点回标题把手回来', async ({ page }) => {
    await loadMarkdown(page, DOC, TAB_NAME)
    await waitImageReady(page)
    await expect(handleOf(page)).toHaveCount(1)

    // 块级图片 plain 单击＝光标落进图块、该块转源码面（M1-69 契约，widget-adapter 对
    // image 放行 mousedown 就是为此）；tile 撤掉，把手跟着撤。
    await imageOf(page).click()
    await expect(handleOf(page)).toHaveCount(0)
    await expect(page.locator('.cm-content')).toContainText('![图](')

    // 点回标题行：图块退出活动态，tile 与把手回来——证明撤把手是活动态驱动的，
    // 不是一次性摘除（后者在真机上就是「拖过一次就再也不能拖」）。
    await page.locator('.cm-line', { hasText: '图片宽度' }).click()
    await expect(handleOf(page)).toHaveCount(1)
  })
})
