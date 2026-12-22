import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M0-11 接线的溢出/内边距回归（Lead 指派，随接线一起加）。
 *
 * `table-styles.spec.ts`（QA 所有）守的是「规则有没有被应用」：边框宽度、对齐、
 * token 换色。这里补的是**几何**那半：`getComputedStyle` 全对但内容仍然溢出的话，
 * 用户看到的还是坏表格，而像素级断言只有真浏览器能给。
 *
 * 三条断言对应票面验收：
 * 1. `th` 的 `border-bottom` 非 `none`、`td` 四边 `padding` 非零 —— 接线前是 UA 默认
 *    （`border-style: none` + `padding: 1px`），肉眼看就是「没有表格」。
 * 2. 长单元格的 `scrollWidth <= clientWidth` —— 单元格有折行策略，长词在格子里断开，
 *    不会顶到隔壁列（M0-15 验收第 5 条）。只断言行为不断言 CSS 关键字：`anywhere` 与
 *    `break-word` 都能断长词，区别是前者参与 min-content，属于实现选择。
 * 3. 不可断行的宽内容不得把编辑区裁掉：`.app__body` 不产生溢出，横向滚动留在
 *    `.cm-scroller` 里。接线时补的 `.editor { min-width: 0 }` 就是这条。
 *    **触发源用注入元素，不是 markdown**：现在三种宽内容都被设计接住了——图片
 *    `max-width: 100%` 随容器缩放、正文行 `white-space: break-spaces` 折行、宽表在
 *    `.md-table--scroll` 里横滚——所以 markdown 写不出真正不可断行的内容了，而
 *    `.editor { min-width: 0 }` 这条 CSS 链仍然要有人守（见第 3 个用例）。
 *
 * 用 `?e2e=1` 的测试桥载入，不直开 `file://`（见 AGENTS.md「测试约定」）。
 */

/** 72 个 `A`：没有断点的长词，只能靠单元格的折行策略断开。 */
const LONG_WORD = 'A'.repeat(72)

const MARKDOWN = [
  '表格只在活动块之外才渲染成 widget。',
  '',
  '| 左 | 中 | 右 |',
  '| :--- | :----: | ----: |',
  `| ${LONG_WORD} | 一段够长的中文单元格内容，用来确认表格宽度由容器决定 | \`code\` |`,
  '',
].join('\n')

/** 2400px 宽的 SVG（data URI）：用来证明宽图在容器里按 `max-width: 100%` 缩放。 */
const WIDE_IMAGE =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0naHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmcnIHdpZHRoPScyNDAwJyBoZWlnaHQ9JzEyJz48cmVjdCB3aWR0aD0nMjQwMCcgaGVpZ2h0PScxMicgZmlsbD0nIzg4OCcvPjwvc3ZnPg=='

const WIDE_MARKDOWN = [
  '宽图不撑破编辑区。',
  '',
  '| 宽图 | 说明 |',
  '| :--- | :--- |',
  `| ![宽图](${WIDE_IMAGE}) | 2400px 的图在单元格里，按容器缩放 |`,
  '',
].join('\n')

/** 注入进 `.cm-content` 的宽度：任何 markdown 构造都折行/缩放了，只剩合成元素能测 CSS 链。 */
const INJECTED_WIDTH = 4000

interface CellMetrics {
  readonly borderBottomStyle: string
  readonly borderBottomWidth: string
  readonly padding: readonly string[]
  readonly overflowWrap: string
  readonly clientWidth: number
  readonly scrollWidth: number
}

/** 载入文档并等表格渲染完成（文档首行留给「活动块」，让表格落到 widget 态）。 */
async function mountTable(page: Page, markdown: string): Promise<void> {
  await openApp(page)
  await requireBridge(page)
  await loadMarkdown(page, markdown, 'table-overflow.md')
  await expect(page.locator('.cm-content .md-table__grid')).toHaveCount(1)
}

test.describe('M0-11：表格内边距与溢出', () => {
  test.beforeEach(async ({ page }) => {
    await mountTable(page, MARKDOWN)
  })

  test('表头有下边框、单元格有内边距、长单元格不溢出', async ({ page }) => {
    const metrics = await page.evaluate(() => {
      const read = (selector: string) => {
        const element = document.querySelector(selector)
        if (element === null) return null
        const computed = getComputedStyle(element)
        return {
          borderBottomStyle: computed.borderBottomStyle,
          borderBottomWidth: computed.borderBottomWidth,
          padding: [
            computed.paddingTop,
            computed.paddingRight,
            computed.paddingBottom,
            computed.paddingLeft,
          ],
          overflowWrap: computed.overflowWrap,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
        }
      }
      const wrapper = document.querySelector('.cm-content .md-table--scroll')
      const content = document.querySelector('.cm-content')
      const doc = document.scrollingElement
      // 长词单元格按文本定位：列序由 fixture 决定，但断言不该依赖「第一格就是长词」
      const longCellElement = Array.from(
        document.querySelectorAll('.cm-content .md-table__cell'),
      ).find((cell) => (cell.textContent ?? '').startsWith('A'.repeat(8)))
      const longCell =
        longCellElement === undefined
          ? null
          : (() => {
              const computed = getComputedStyle(longCellElement)
              return {
                borderBottomStyle: computed.borderBottomStyle,
                borderBottomWidth: computed.borderBottomWidth,
                padding: [
                  computed.paddingTop,
                  computed.paddingRight,
                  computed.paddingBottom,
                  computed.paddingLeft,
                ],
                overflowWrap: computed.overflowWrap,
                clientWidth: longCellElement.clientWidth,
                scrollWidth: longCellElement.scrollWidth,
              }
            })()
      return {
        head: read('th.md-table__cell--head'),
        body: read('td.md-table__cell'),
        longCell,
        wrapper: {
          overflowX: wrapper === null ? null : getComputedStyle(wrapper).overflowX,
          clientWidth: wrapper?.clientWidth ?? 0,
          scrollWidth: wrapper?.scrollWidth ?? 0,
        },
        content: { clientWidth: content?.clientWidth ?? 0, scrollWidth: content?.scrollWidth ?? 0 },
        document: { clientWidth: doc?.clientWidth ?? 0, scrollWidth: doc?.scrollWidth ?? 0 },
      }
    })

    const head = metrics.head as CellMetrics | null
    const body = metrics.body as CellMetrics | null
    expect(head, '表格表头单元格').not.toBeNull()
    expect(body, '表格正文单元格').not.toBeNull()

    // 1. `th` 的下边框：接线前是 computed `none` / `0px`（UA 默认）
    expect(head?.borderBottomStyle).not.toBe('none')
    expect(Number.parseFloat(head?.borderBottomWidth ?? '0')).toBeGreaterThan(0)

    // 2. `td` 四边内边距：接线前是 UA 的 1px，视觉上等于贴边
    for (const padding of body?.padding ?? []) {
      expect(Number.parseFloat(padding), `td padding=${padding}`).toBeGreaterThan(1)
    }

    // 3. 长单元格：内容在格子里换行，不顶到隔壁列。行为断言为主；
    //    关键字只查「有折行策略」，`anywhere` / `break-word` 都算（实测两者都能断）
    expect(
      ['anywhere', 'break-word'],
      `td overflow-wrap=${body?.overflowWrap}，单元格必须有折行策略，否则长词按 min-content 撑宽整表`,
    ).toContain(body?.overflowWrap)
    const longCell = metrics.longCell as CellMetrics | null
    expect(longCell, '长词单元格').not.toBeNull()
    expect(longCell?.scrollWidth ?? 0).toBeLessThanOrEqual(longCell?.clientWidth ?? 0)

    // 4. 表格宽度由容器决定：不撑破内容区，也不产生页面级横向滚动
    expect(metrics.wrapper.overflowX, '.md-table--scroll 必须横滚').toBe('auto')
    expect(metrics.content.scrollWidth).toBeLessThanOrEqual(metrics.content.clientWidth)
    expect(metrics.document.scrollWidth).toBeLessThanOrEqual(metrics.document.clientWidth)
  })
})

test.describe('M0-11：宽内容不被裁切', () => {
  test('注入的不可断行内容把编辑区撑宽时，横向滚动留在编辑区内部，不被裁掉', async ({ page }) => {
    await mountTable(page, MARKDOWN)

    const metrics = await page.evaluate((width) => {
      const content = document.querySelector('.cm-content')
      if (content !== null) {
        const probe = document.createElement('div')
        probe.id = 'wide-probe'
        probe.style.width = `${String(width)}px`
        probe.style.height = '4px'
        content.appendChild(probe)
      }
      const body = document.querySelector('.app__body') as HTMLElement | null
      const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
      const doc = document.scrollingElement
      return {
        injected: document.querySelector('#wide-probe') !== null,
        injectedWidth: document.querySelector('#wide-probe')?.getBoundingClientRect().width ?? 0,
        body: { clientWidth: body?.clientWidth ?? 0, scrollWidth: body?.scrollWidth ?? 0 },
        scroller: {
          clientWidth: scroller?.clientWidth ?? 0,
          scrollWidth: scroller?.scrollWidth ?? 0,
          overflowX: scroller === null ? null : getComputedStyle(scroller).overflowX,
        },
        document: { clientWidth: doc?.clientWidth ?? 0, scrollWidth: doc?.scrollWidth ?? 0 },
      }
    }, INJECTED_WIDTH)

    expect(metrics.injected, '探针元素必须插进 .cm-content 才能测这条 CSS 链').toBe(true)
    expect(metrics.injectedWidth).toBe(INJECTED_WIDTH)

    // `.app__body` 是 overflow:hidden 的 flex 容器：.editor 不钉 min-width:0 时整条链
    // 被撑到内容宽度再被裁掉——没有滚动条，内容永久不可达。这条断言就是那次修复。
    expect(metrics.body.scrollWidth, '.editor 不得把 .app__body 撑出裁切').toBeLessThanOrEqual(
      metrics.body.clientWidth,
    )
    // 横向溢出被编辑区自己的滚动容器接住（CM6 的 .cm-scroller），不是页面
    expect(metrics.scroller.overflowX).toBe('auto')
    expect(metrics.scroller.scrollWidth).toBeGreaterThan(metrics.scroller.clientWidth)
    expect(metrics.document.scrollWidth).toBeLessThanOrEqual(metrics.document.clientWidth)
  })

  test('2400px 的宽图在表格单元格里按容器缩放，既不撑破也不被裁', async ({ page }) => {
    await mountTable(page, WIDE_MARKDOWN)

    const image = page.locator('.cm-content .md-table img.md-image')
    await expect(image).toHaveCount(1)
    // 图片解码完成才有真实尺寸（loading="lazy" + data URI）
    await expect
      .poll(() => image.evaluate((element) => (element as HTMLImageElement).complete), {
        message: '宽图应已解码',
      })
      .toBe(true)

    const metrics = await page.evaluate(() => {
      const img = document.querySelector('.cm-content .md-table img.md-image')
      const cell = img?.closest('td')
      const content = document.querySelector('.cm-content') as HTMLElement | null
      const body = document.querySelector('.app__body') as HTMLElement | null
      const doc = document.scrollingElement
      return {
        imageWidth: img?.getBoundingClientRect().width ?? 0,
        naturalWidth: (img as HTMLImageElement | null)?.naturalWidth ?? 0,
        cellWidth: cell === null || cell === undefined ? 0 : (cell as HTMLElement).clientWidth,
        content: { clientWidth: content?.clientWidth ?? 0, scrollWidth: content?.scrollWidth ?? 0 },
        body: { clientWidth: body?.clientWidth ?? 0, scrollWidth: body?.scrollWidth ?? 0 },
        document: { clientWidth: doc?.clientWidth ?? 0, scrollWidth: doc?.scrollWidth ?? 0 },
      }
    })

    // 原图 2400px 解码成功，但排版宽度被 `max-width: 100%` 压到单元格以内：
    // 这就是 Typora 的「图片不超过版心」语义，也是它替掉旧 fixture 的原因。
    expect(metrics.naturalWidth, '原图必须是 2400px，否则这条断言没有意义').toBe(2400)
    expect(metrics.imageWidth, '宽图应缩到单元格宽度以内').toBeLessThanOrEqual(metrics.cellWidth)
    expect(metrics.content.scrollWidth, '内容区不得横向溢出').toBeLessThanOrEqual(
      metrics.content.clientWidth,
    )
    expect(metrics.body.scrollWidth, '.app__body 不得被撑出裁切').toBeLessThanOrEqual(
      metrics.body.clientWidth,
    )
    expect(metrics.document.scrollWidth).toBeLessThanOrEqual(metrics.document.clientWidth)
  })
})
