/**
 * M1-146 图片加载前占位盒与会话内尺寸缓存（QA 侧 e2e，先红后绿）。
 *
 * 票面判据（docs/tickets/m1-146-image-placeholder-box.md）落成五条腿：
 *   ① **未 load 占位盒**（红腿）：图还没解码时，块级 tile 的**内容高度**必须高于
 *      一个空行盒的 1.2 倍——量的是「去掉 tile 自身 `.md-widget--block` padding 之后」
 *      的盒子，因为那块 padding（`--md-block-gap`，两倍约 32px）现行就有，拿 tile 总高
 *      会假绿；而 img 盒高 0 时 tile 内容高还剩**行盒 strut**（实测 27.19px＝正文行高），
 *      拿「> 0」也会假绿。下限按同一次跑测到的行盒高自校准，不写死 px。
 *   ② **load 后重测补偿链**：真高替换占位高，整篇内容高度跟着长（ResizeObserver →
 *      `requestMeasureKeepingAnchor` 链路走通），且图后段落仍在图下方（不重叠）。
 *      判据取「最终内容高≈图渲染高」＋「`.cm-scroller` 滚动高增量＝图渲染高−加载前
 *      占位内容高」——修法若把估高占位留着不换真高、或高度图没重测，这条就红。
 *      长夹具撑过视口才量得到高度增量（短文档 flex 拉满视口，读数恒等）。
 *   ③ **会话内尺寸缓存**（红腿）：同 URL 二次渲染的 `<img>` 带 `width`/`height`
 *      属性且等于自然尺寸（票面原话：Tab 切换受益）。
 *   ④ **`loading="lazy"` 不变**（绿腿）：lazy 本身不是缺陷，修法不许把它摘掉。
 *   ⑤ **M1-92 失败降级不破**（绿腿）：加载失败仍换 `unresolved` 占位、不留破图。
 *
 * 装置要点（不用真网络）：
 *   - 远程图用 `https://img.example.test/**`，页面 CSP `img-src` 放行 `https:`；
 *     请求由 `page.route` 接管，配「闸门」让图停在「未 load」态——这是①③能观测的
 *     唯一办法（`data:` 图瞬时装完，观测不到占位）。
 *   - 图用 SVG 供体（240×160 内在尺寸），避免二进制夹具，`naturalWidth` 可直接断言。
 *   - 未 load 的**自证**用 `naturalWidth === 0`（`complete` 在 lazy 未起请求时语义含糊，
 *     只作 readout 不作判据）。
 *
 * 本稿不带 `test.fail` 壳：①②③ 在 `render/image.ts` 出占位盒之前自然为红，
 * 修好后自动转绿；④⑤ 现在就该绿，属守卫腿。红绿读数逐条进 M1-146 票面。
 *
 * 跑法（显式 spec、不裸跑、先持锁；e2e 单跑道）：
 *   bash tests/e2e/lock.sh acquire QA-m1-146-<pid>
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-146-image-placeholder.spec.ts
 */
import { expect, test, type Locator, type Page } from '@playwright/test'

import { assertNoPageError, getMarkdown, loadMarkdown, openApp, requireBridge } from './bridge'

/** 远程图假主机（CSP `img-src` 放行 https:，请求全被 `page.route` 接管）。 */
const IMG_HOST = 'https://img.example.test'

/** 基础夹具：图独占一段（soleImage → 块级 tile），前后各有段落（文末不贴边）。 */
function docWith(src: string, alt = '慢图'): string {
  return ['# 图', '', `![${alt}](${src})`, '', '图后面的段落，用来验不重叠。', ''].join('\n')
}

/**
 * 长夹具：图前 3 段把图顶进视口（lazy 才会起请求），图后 40 段把整篇内容撑过视口。
 *
 * 为什么要撑过视口：短文档里 `.cm-content` 被 flex 拉满视口高，量总高读不出
 * 「widget 从 0 长到 160」这件事（2026-11-22 首跑实测：tile 涨 133px，`.cm-content`
 * scrollHeight 一根不差还是 735）。内容高 > 视口才看得到高度图增长。
 */
function tallDocWith(src: string, alt = '慢图'): string {
  const head = ['# 图', '', '前置段落 1：把图片顶进视口。', '', '前置段落 2：把图片顶进视口。', '', '前置段落 3：把图片顶进视口。', '']
  const tail = Array.from({ length: 40 }, (_, i) => `后续段落 ${i + 1}：把整篇内容撑过视口高度。`)
  return [...head, `![${alt}](${src})`, '', '图后面的段落，用来验不重叠。', '', ...tail, ''].join(
    '\n',
  )
}

/** SVG 供体：内在尺寸 = 自然尺寸（`naturalWidth/Height` 直接可断）。 */
function svgBody(width = 240, height = 160): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#cfe8ff"/></svg>`
}

/** 块级图片 tile（soleImage 升格：`data-md-widget="image"` + `data-md-widget-block`）。 */
function imageTile(page: Page): Locator {
  return page.locator('.cm-content .md-widget[data-md-widget="image"][data-md-widget-block]')
}

interface TileBox {
  /** tile 总高（border-box，CM6 量高同一口径）。 */
  readonly height: number
  /** 上下 `padding-block` 之和（`.md-widget--block` 自带，不算占位）。 */
  readonly padBlock: number
  /** **内容高度**＝总高 − 块间距 padding；占位盒判据量这个。 */
  readonly content: number
}

async function tileBox(tile: Locator): Promise<TileBox> {
  return tile.evaluate((el) => {
    const node = el as HTMLElement
    const styles = getComputedStyle(node)
    const height = node.getBoundingClientRect().height
    const padBlock =
      (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0)
    return { height, padBlock, content: height - padBlock }
  })
}

interface ImgReadout {
  readonly present: boolean
  readonly src: string | null
  readonly loading: string | null
  readonly width: string | null
  readonly height: string | null
  readonly naturalWidth: number
  readonly naturalHeight: number
  readonly complete: boolean
  /** 渲染后的 CSS 盒子高（`max-width:100%` 缩放后）。 */
  readonly boxHeight: number
}

async function imgReadout(tile: Locator): Promise<ImgReadout> {
  const img = tile.locator('img.md-image')
  if ((await img.count()) === 0) {
    return {
      present: false,
      src: null,
      loading: null,
      width: null,
      height: null,
      naturalWidth: 0,
      naturalHeight: 0,
      complete: false,
      boxHeight: 0,
    }
  }
  return img.evaluate((node) => {
    const el = node as HTMLImageElement
    return {
      present: true,
      src: el.getAttribute('src'),
      loading: el.getAttribute('loading'),
      width: el.getAttribute('width'),
      height: el.getAttribute('height'),
      naturalWidth: el.naturalWidth,
      naturalHeight: el.naturalHeight,
      complete: el.complete,
      boxHeight: el.getBoundingClientRect().height,
    }
  })
}

/**
 * 整篇内容高的可靠读数：`.cm-scroller` 的 `scrollHeight`（内容高 > 视口时才有意义）。
 * CM6 的文档高在高度图里，越出视口才会体现在滚动高度上——①② 用它验重测链路。
 * （短文档不能用：首跑实测 tile 涨 133px，`.cm-content` scrollHeight 一步没动，
 * 那是 flex 把内容区拉满视口高造成的假读数。）
 */
async function scrollerScrollHeight(page: Page): Promise<number> {
  return page.locator('.cm-scroller').evaluate((el) => (el as HTMLElement).scrollHeight)
}

/** 正文行盒高（用于自校准「占位盒必须高于一个空行盒」的阈值，不写死 px）。 */
async function lineBoxHeight(page: Page): Promise<number> {
  const line = page
    .locator('.cm-content .cm-line')
    .filter({ hasText: '图后面的段落' })
    .first()
  return line.evaluate((el) => (el as HTMLElement).getBoundingClientRect().height)
}

function logReadout(tag: string, value: unknown): void {
  console.log(`M1-146 READOUT ${tag} ${JSON.stringify(value)}`)
}

/** 闸门：route 处理器停在 `promise` 上，让图保持「已请求、未完成」。 */
function gate(): { promise: Promise<void>; open: () => void } {
  let open!: () => void
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { promise, open }
}

test.describe('M1-146：图片占位盒与尺寸缓存', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('① 未 load 时块级 tile 有非零占位盒（高于一个空行盒）', async ({ page }) => {
    const slowUrl = `${IMG_HOST}/slow.svg`
    const g = gate()
    let requested = false
    await page.route(`${IMG_HOST}/**`, async (route) => {
      if (!requested) requested = true
      await g.promise
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgBody() })
    })

    await loadMarkdown(page, docWith(slowUrl), 'm1-146-slow.md')

    const tile = imageTile(page)
    await expect(tile).toHaveCount(1)
    // 未 load 自证：还没解码（naturalWidth 为 0）才算观测到占位态
    await expect.poll(async () => (await imgReadout(tile)).naturalWidth).toBe(0)
    const img = await imgReadout(tile)
    const box = await tileBox(tile)
    const lineH = await lineBoxHeight(page)
    const floor = lineH * 1.2
    logReadout('①-placeholder', { requested, tile: box, img, lineH, floor })

    // 红点（修复前首跑实测 27.19px）：`render/image.ts` 原本没有占位盒，img 盒高 0 时
    // tile 内容高只剩**行盒 strut**（正文字行高 27.19px）——这就是票面「tile 盒高 > 0」
    // 那句判据会假绿的原因（tile 自带 32px 上下 padding，总高恒为正）。
    // 占位盒必须明显高于一个空行盒：行盒高同跑自校准，取 1.2 倍作下限，不写死像素。
    expect(
      box.content,
      `未 load 时块级图片 tile 内容高必须高于空行盒（占位盒），下限 ${floor.toFixed(2)}px`,
    ).toBeGreaterThan(floor)
    // 图确实还在等（不是加载失败降级）
    expect(img.present, '未 load 阶段应仍是真 <img>，不是 unresolved 占位').toBe(true)
    expect(await getMarkdown(page)).toBe(docWith(slowUrl))

    g.open()
    await assertNoPageError(page, '①占位盒')
  })

  test('② load 后真高替换占位、整篇内容高度跟着长、图后段落在图下方（补偿链）', async ({
    page,
  }) => {
    const slowUrl = `${IMG_HOST}/slow2.svg`
    const g = gate()
    await page.route(`${IMG_HOST}/**`, async (route) => {
      await g.promise
      await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgBody() })
    })

    await loadMarkdown(page, tallDocWith(slowUrl), 'm1-146-slow2.md')
    const tile = imageTile(page)
    await expect(tile).toHaveCount(1)
    await expect.poll(async () => (await imgReadout(tile)).naturalWidth).toBe(0)

    const before = await tileBox(tile)
    const scrollBefore = await scrollerScrollHeight(page)
    logReadout('②-before-load', { tile: before, scrollBefore })

    g.open()
    await expect.poll(async () => (await imgReadout(tile)).naturalWidth).toBe(240)

    // 真高替换：最终内容高 ≈ 图渲染高（把估高占位留着不换真高会红在这条）
    await expect
      .poll(async () => Math.abs((await tileBox(tile)).content - (await imgReadout(tile)).boxHeight))
      .toBeLessThanOrEqual(2)
    const after = await tileBox(tile)
    const imgAfter = await imgReadout(tile)
    const scrollAfter = await scrollerScrollHeight(page)
    logReadout('②-after-load', { tile: after, img: imgAfter, scrollAfter })

    // 补偿链走通：整篇内容高度增量 = 图渲染高 − 加载前占位内容高（±4px 容差）
    const expectedDelta = imgAfter.boxHeight - before.content
    expect(
      Math.abs(scrollAfter - scrollBefore - expectedDelta),
      `内容高度增量应≈${expectedDelta}px（实测 ${scrollAfter - scrollBefore}px）——差大＝高度图没重测`,
    ).toBeLessThanOrEqual(4)

    // 图后段落仍在该 tile 下方（不重叠）
    const overlap = await page.evaluate(() => {
      const tileEl = document.querySelector(
        '.cm-content .md-widget[data-md-widget="image"][data-md-widget-block]',
      )
      if (tileEl == null) return null
      const tileBottom = tileEl.getBoundingClientRect().bottom
      const line = Array.from(document.querySelectorAll('.cm-content .cm-line')).find((el) =>
        (el.textContent ?? '').includes('图后面的段落'),
      )
      if (line == null) return null
      return { tileBottom, lineTop: line.getBoundingClientRect().top }
    })
    expect(overlap, '图后段落必须还在 DOM（定位自证）').not.toBeNull()
    expect(overlap!.lineTop, '图后段落顶不得压进图 tile（不重叠）').toBeGreaterThanOrEqual(
      overlap!.tileBottom - 1,
    )

    await assertNoPageError(page, '②补偿链')
  })

  test('③ 会话内尺寸缓存：同 URL 二次渲染带 width/height 属性（= 自然尺寸）', async ({
    page,
  }) => {
    const url = `${IMG_HOST}/cached.svg`
    await page.route(`${IMG_HOST}/**`, (route) =>
      route.fulfill({ status: 200, contentType: 'image/svg+xml', body: svgBody() }),
    )

    // 第一次渲染：让图真加载完（自然尺寸进会话缓存）
    await loadMarkdown(page, docWith(url, '首画'), 'm1-146-cache-a.md')
    const first = imageTile(page)
    await expect(first).toHaveCount(1)
    await expect.poll(async () => (await imgReadout(first)).naturalWidth).toBe(240)
    logReadout('③-first-render', { img: await imgReadout(first) })

    // 第二次渲染（换文件、同 URL）：新 <img> 应带 width/height
    await loadMarkdown(page, docWith(url, '二画'), 'm1-146-cache-b.md')
    const second = imageTile(page)
    await expect(second).toHaveCount(1)
    const cached = await imgReadout(second)
    logReadout('③-second-render', { img: cached })

    // 红点：现行渲染不带 width/height 属性
    expect(cached.width, '同 URL 二次渲染的 <img> 必须带 width 属性（会话内尺寸缓存）').not.toBeNull()
    expect(cached.height, '同 URL 二次渲染的 <img> 必须带 height 属性（会话内尺寸缓存）').not.toBeNull()

    const dims = await second.locator('img.md-image').evaluate((node) => {
      const el = node as HTMLImageElement
      return {
        width: Number(el.getAttribute('width')),
        height: Number(el.getAttribute('height')),
        naturalWidth: el.naturalWidth,
        naturalHeight: el.naturalHeight,
      }
    })
    // 属性值必须来自真实测量（= 自然尺寸），不是写死的审美值
    if (dims.naturalWidth > 0) {
      expect(dims.width).toBe(dims.naturalWidth)
      expect(dims.height).toBe(dims.naturalHeight)
    }

    await assertNoPageError(page, '③尺寸缓存')
  })

  test('④ `loading="lazy"` 保持不变（lazy 本身不是缺陷）', async ({ page }) => {
    const png =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    await loadMarkdown(page, docWith(png, '懒图'), 'm1-146-lazy.md')
    const tile = imageTile(page)
    await expect(tile).toHaveCount(1)
    const img = await imgReadout(tile)
    logReadout('④-lazy', { img })
    expect(img.loading, 'img 必须保留 loading="lazy"').toBe('lazy')
  })

  test('⑤ M1-92 失败降级不破：加载失败换 unresolved 占位、不留破图', async ({ page }) => {
    const brokenUrl = `${IMG_HOST}/broken.svg`
    await page.route(`${IMG_HOST}/**`, (route) => route.abort('failed'))

    await loadMarkdown(page, docWith(brokenUrl, '坏图'), 'm1-146-broken.md')
    const tile = imageTile(page)
    await expect(tile).toHaveCount(1)
    // 降级后 tile 里的真 <img> 必须消失，换 unresolved 占位（M1-92 现有行为）
    await expect(tile.locator('.md-image--unresolved')).toHaveCount(1)
    await expect(tile.locator('img.md-image')).toHaveCount(0)
    // 占位保留 alt 与原始地址（点开看源的路没断）
    await expect(tile.locator('.md-image--unresolved')).toContainText('坏图')
    await expect(tile.locator('a.md-image-src')).toHaveAttribute('href', brokenUrl)
  })
})
