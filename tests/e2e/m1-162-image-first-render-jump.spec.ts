/**
 * M1-162 image 首开跳幅护栏（Widgets 出稿 /tmp，QA 审后定稿并入库）。
 *
 * 判据（票面 `1c2b47b`）：跳幅 = load 后 tile **内容高** − 未 load 占位**内容高**；
 * 断言 跳幅 ≤ `THRESHOLD_LINEBOXES` × 行盒（行盒同跑自校准，不跨环境写死 px）。
 *
 * ## 阈值单人单源＝**25.8 行盒**（Chief 2026-11-27T03:24Z 批门；随 1.8 行高 token 重校）
 *
 * 1.8 行盒＝28.8px（`themes/light.css` `--md-line-height: 1.8` × `--md-font-size: 16px`）。
 * 占位写入面＝`ceil(MIN_LINES × 行盒 + 2×blockGap)`（`instance.ts:371-378`，blockGap 16px），
 * border-box 减上下 padding 得内容高：
 * - **（a）现状**（`IMAGE_LOADING_MIN_LINES=3`）：min-height `ceil(86.4+32)=119px`、
 *   占位内容高 87px、真高 800px、跳幅 713px ＝ **24.76 行盒**。
 * - **（b）红自证形态**（同文件注入 3→1）：min-height `ceil(28.8+32)=61px`、
 *   占位内容高 29px、跳幅 771px ＝ **26.77 行盒**。
 * 故阈值落在 **(24.76, 26.77)** 开区间；取 **25.8**：距下界 1.04、距上界 0.97 行盒，
 * 两侧都过 0.3 余量（门值 ≡742.96px〔实测行盒 28.796875px〕、≡743.04px〔理论 28.8px〕，
 * 比 1.7 时代的 761.25px 紧 ~2.4%——「只许收紧」靠这条）。
 *
 * **以上两端是实测跑批读数（非推算）**：窗内两腿各跑一遍，读数与事前沿 (a)/(b) 算式
 * 逐位一致、差 0.00 行盒：
 * - 腿A（`IMAGE_LOADING_MIN_LINES=3`，作准腿）：`minHeightInline=119px`、占位内容高 87px、
 *   跳幅 **713px**、同跑正文行盒 **28.796875px** → **24.7599 行盒**（记 24.76）；
 *   `2 passed / EXIT=0`。
 * - 红自证腿（副本内 3→1）：`minHeightInline=61px`、占位内容高 29px、跳幅 **771px** →
 *   **26.7744 行盒**（记 26.774）；`2 failed / EXIT=1`。
 * 门值换算：`25.8 × 28.796875px = 742.96px`（距两端 1.04 / 0.97 行盒）。
 * 装置：`/tmp` 隔离副本（`git archive e298d99` ＋ 拷入 node_modules，跑完销毁），共享树
 * 一笔未碰；`packages/widgets/src/registry/instance.ts` sha256 `eac4c239…7440d`（改前）→
 * `e8d4d803…13ab6`（改后），副本内本 spec sha256 与 `e298d99` 版同值 `8a11b1fc…2e83`。
 * 逐条读数与哈希见 `/tmp/qa-m1-216-measure-20261127T0345Z/`（两份 run 日志＋
 * `readouts.txt`＋`hashes.txt`）。
 * 实测与推算差 >0.3 行盒就停手报 Chief，不自行改数（本轮 0.00，未触发）。
 *
 * **判读（作准记法，勿读成「门值已被红证明」）**：红腿的红**先落在**「占位内容高 >
 * 1.2×行盒」那条自证断言（29 ≤ 34.56px），门值那行断言并未执行到；算术上若执行到也会红
 * （771 > 742.96）。1.7 时代同型（27.19 < 32.63 时亦为占位自证先红），**非本次引入**。
 * 即门值行至今缺一条独立真红证据——缺口已报 Chief、由 Architect 立票跟踪；本文件不动
 * 断言、也不据此改阈值。
 *
 * **前一轮的 28 行盒作废**：28 是 1.7 行盒（27.1875px）下的标定值；token 升到 1.8 后同
 * 形态跳幅整体下移，判别力被撕开——红自证腿 26.77 会低于旧门值 28，出现「该红不红」，
 * 护栏对 ≤26.7 行盒的真回归静默放行。故随 M1-216 一并重校。
 * 再早的旧稿 27 作废原因是量错了两端（把 border-box 的 82px 当内容高），见下「已知产品
 * 缺陷」第 2 条（该缺陷 M1-164 已修）。
 *
 * 阈值**不设 env 覆写**（QA 定稿）：「能被环境变量改掉的阈值不算门」。改阈值＝改本文件，
 * 须在票面记账并重跑红绿两档。
 *
 * 阈值是护栏不是目标：它固定的是「**不许更坏**」，真正达标（首开零跳／个位数 px）要等
 * ②b 根治票。每跑必输出 info 行 `M1-162 READOUT`＋`IMAGE_FIRST_JUMP_BOXES=<实测>`，
 * 数值自己说话（Chief 2026-11-22 令）。
 *
 * ## 红自证（票面验收③，不改本文件）
 *
 * 把 `packages/widgets/src/registry/instance.ts` 的 `IMAGE_LOADING_MIN_LINES` 3→1，重跑本
 * spec 必须红（跳幅 ≈26.77 > 25.8，数值见上「（b）红自证形态」）。**必须在 `git worktree` 或 `/tmp` 副本里做，不许在共享树
 * 注掉再改回**（Chief 2026-11-22 令：11-21 `scrollTop = 0` 差点被提交进去的教训）。
 * 副本内改动前后各存一份 `sha256sum` 与 `cmp` 结论；共享树一笔不碰。
 *
 * ## 已知产品缺陷（本 spec 只护栏、不修）
 *
 * 1. **首屏远处的 sole-image 不升格块级**：图前垫几十段（图落在首屏之下很远）时，tile 常驻
 *    `md-widget--inline`、`block=false`、`loading=null`，滚到该屏停 10s 仍 inline——占位
 *    永不生效，这条路测不到跳幅。**故腿B 不写成「图前垫几十段」形态**，改用「三条前置段落
 *    ＋视口压到 300px 让图落到折叠线下」，滚动 200px 触发 lazy（探针实证：此形态
 *    `block=true`、`minH=82px`〔1.7 时代读数〕、`loading=true` 全在）。归 Widgets 立票。
 * 2. **占位高度按 border-box 计算**（1.7 时代病史，**M1-164 已修**）：`styles.css` 的
 *    `* { box-sizing: border-box }` 让 `minHeight = IMAGE_LOADING_MIN_LINES × lineHeight ×
 *    fontSize = 81.6→82px` 连 padding 一起算，占位内容区只剩 50px＝1.84 行盒，与常量语义
 *    「3 个行盒内容高」差 1.18 行盒——这正是 1.7 下 27.59 行盒跳幅的来源。M1-164 在写入面
 *    补了 2×blockGap 并改 ceil 取整（`instance.ts:371-378`），内容区已回归 3 行盒；此条留作
 *    病史，勿据其推算现行门值。
 *
 * 纯 Chromium 腿，跑法（显式 spec、先持锁；e2e 单跑道；他人跑批窗内禁跑）：
 *   bash tests/e2e/lock.sh acquire QA-m1-162-<pid>
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts tests/e2e/m1-162-image-first-render-jump.spec.ts
 */
import { expect, test, type Locator, type Page } from '@playwright/test'

import { assertNoPageError, loadMarkdown, openApp } from './bridge'

/** 远程图假主机（CSP `img-src` 放行 https:，请求全被 `page.route` 接管）。 */
const IMG_HOST = 'https://img.example.test'

/** 护栏阈值（行盒）。QA 定稿单源；理由与区间见文件头（1.8 行高 token 下重校）。 */
const THRESHOLD_LINEBOXES = 25.8

/** 高图 SVG 供体：内在尺寸 560×800（naturalHeight=800 直接可断）。 */
function svgBody(width = 560, height = 800): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#cfe8ff"/></svg>`
}

/**
 * 夹具：三条前置段落 → 图 → 四十条后续段落。
 * - 腿A（默认视口）：图在首屏内，首开即加载；
 * - 腿B（视口压到 300px）：图落到折叠线下，滚动 200px 才挂载并触发 lazy。
 * 后续段落把整篇内容撑过视口——短文档 `.cm-content` 被 flex 拉满视口，高度增量读不出
 * （m1-146 2026-11-22 首跑实证）。**图前不垫几十段**：那条形态测不到占位，见文件头缺陷 1。
 */
function docWith(src: string): string {
  const head = ['# 图', '', '前置段落 1。', '', '前置段落 2。', '', '前置段落 3。', '']
  const tail = Array.from({ length: 40 }, (_, i) => `后续段落 ${i + 1}，把整篇内容撑过视口高度。`)
  return [...head, `![高图](${src})`, '', '图后面的段落。', '', ...tail, ''].join('\n')
}

/** 块级图片 tile（soleImage 升格口径同 m1-146）。 */
function imageTile(page: Page): Locator {
  return page.locator('.cm-content .md-widget[data-md-widget="image"][data-md-widget-block]')
}

interface TileBox {
  /** tile 总高（border-box）。 */
  readonly height: number
  /** 内容高 = 总高 − `.md-widget--block` 上下 padding；占位/跳幅判据量这个，不量总高。 */
  readonly content: number
}

async function tileBox(tile: Locator): Promise<TileBox> {
  return tile.evaluate((el) => {
    const node = el as HTMLElement
    const styles = getComputedStyle(node)
    const height = node.getBoundingClientRect().height
    const padBlock =
      (Number.parseFloat(styles.paddingTop) || 0) + (Number.parseFloat(styles.paddingBottom) || 0)
    return { height, content: height - padBlock }
  })
}

/**
 * 行盒同跑自校准。**必须取正文行盒，不许取首条 `.cm-line`**：块级 widget 所在的
 * `.cm-line` 高度是「widget 高＋行盒 strut」，拿它当行盒会让判据整体失真（M1-162
 * 首跑实证：1.7 时代首条 `.cm-line` 读到 91.17px，正文行盒实为 27.19px，跳幅比被摊薄 3.3 倍）。
 * 口径：跳过含 `.md-widget` 的行，对余下非空行取高度中位数；量不到再退
 * `getComputedStyle(p).lineHeight`，最后退 字号×1.8（M1-216 正文行高 token 1.7→1.8）。
 */
async function calibrateLineBox(page: Page): Promise<{ text: number; first: number }> {
  return page.evaluate(() => {
    const lines = Array.from(document.querySelectorAll('.cm-content .cm-line')) as HTMLElement[]
    const firstRect = lines[0]?.getBoundingClientRect().height ?? 0
    const heights = lines
      .filter((el) => el.querySelector('.md-widget') == null && (el.textContent ?? '').trim().length > 0)
      .map((el) => el.getBoundingClientRect().height)
      .filter((h) => Number.isFinite(h) && h > 0)
      .sort((a, b) => a - b)
    if (heights.length > 0) {
      const mid = Math.floor(heights.length / 2)
      const text =
        heights.length % 2 === 0 ? (heights[mid - 1]! + heights[mid]!) / 2 : heights[mid]!
      return { text, first: firstRect }
    }
    const probe = document.querySelector('.cm-content p')
    const styles = probe != null ? getComputedStyle(probe) : getComputedStyle(document.body)
    const lineHeight = Number.parseFloat(styles.lineHeight)
    if (Number.isFinite(lineHeight) && lineHeight > 0) return { text: lineHeight, first: firstRect }
    return { text: Number.parseFloat(styles.fontSize) * 1.8, first: firstRect }
  })
}

/** 诊断读数：占位盒自己怎么来的（min-height 内联值＋主题三变量）。 */
async function placeholderDebug(tile: Locator): Promise<Record<string, unknown>> {
  return tile.evaluate((el) => {
    const node = el as HTMLElement
    const root = getComputedStyle(document.documentElement)
    const styles = getComputedStyle(node)
    return {
      minHeightInline: node.style.minHeight,
      height: node.getBoundingClientRect().height,
      padTop: styles.paddingTop,
      padBottom: styles.paddingBottom,
      mdLineHeight: root.getPropertyValue('--md-line-height').trim(),
      mdFontSize: root.getPropertyValue('--md-font-size').trim(),
      mdBlockGap: root.getPropertyValue('--md-block-gap').trim(),
    }
  })
}

/** Chief 令（M1-162 票面）：每跑必输出一行实测，数值自己说话。 */
function logJump(leg: string, readout: {
  placeholder: number
  loaded: number
  jump: number
  lineBoxText: number
  lineBoxFirst: number
  debug: Record<string, unknown>
}): void {
  const boxes = readout.jump / readout.lineBoxText
  // 两种行盒都打出来：`lineBoxFirst`＝首条 `.cm-line`（含 widget 行，作反例留档），
  // 判据一律用 `lineBoxText`（正文行盒）。
  console.log(`M1-162 READOUT ${leg} ${JSON.stringify({ ...readout, boxes: Number(boxes.toFixed(3)) })}`)
  // 门值量的是「行盒」不是像素，故同一行必须同时打当次行盒像素值（Chief 2026-11-22 令）：
  // 换 DPR 或主题字体时 28 不再等于同一个 px，读这条能立刻看出量的是哪一套。
  console.log(
    `IMAGE_FIRST_JUMP_BOXES=${boxes.toFixed(2)} M1-162_LINEBOX_PX=${readout.lineBoxText.toFixed(4)}`,
  )
}

/** load 后图的内在尺寸：证明 tile 真高来自图本身，而不是别的撑高来源。 */
async function naturalSize(tile: Locator): Promise<{ width: number; height: number }> {
  return tile.evaluate((el) => {
    const img = el.querySelector('img')
    return { width: img?.naturalWidth ?? -1, height: img?.naturalHeight ?? -1 }
  })
}

/**
 * 量一次「占位→真高」跳幅。前置：tile 已挂 `data-md-image-loading`（占位在位），
 * route 闸门扣着响应；本函数放闸并等 load 完成（占位属性摘除＝load 补偿链走完）。
 */
async function readJump(page: Page, release: () => void, trigger?: () => Promise<void>) {
  const tile = imageTile(page)
  // 顺序要紧：腿B 的 tile 在视口外时 CM6 根本不挂，先等 tile 会等到超时；
  // 必须先滚动触发挂载，再断言 tile 就位（M1-162 首跑腿B `toHaveCount` 得 0 即此）。
  if (trigger != null) await trigger()
  await expect(tile).toHaveCount(1)
  // 未 load 自证：占位属性在、naturalWidth=0（complete 在 lazy 下语义含糊，不作判据）
  await expect(tile).toHaveAttribute('data-md-image-loading', 'true')
  const before = await naturalSize(tile)
  expect(before.width).toBe(0)
  const placeholder = (await tileBox(tile)).content
  const debug = await placeholderDebug(tile)

  release()
  await expect(tile).not.toHaveAttribute('data-md-image-loading', 'true')
  // 真高来源自证：图确实解出 560×800（否则跳幅读数可能来自别的路径）
  const after = await naturalSize(tile)
  expect(after).toEqual({ width: 560, height: 800 })
  const loaded = (await tileBox(tile)).content

  const lineBox = await calibrateLineBox(page)
  return {
    placeholder,
    jump: loaded - placeholder,
    lineBoxText: lineBox.text,
    lineBoxFirst: lineBox.first,
    debug,
  }
}

test.describe('M1-162 image 首开跳幅护栏（阈值 28 行盒，护栏不是目标）', () => {
  test('腿A 首开：高图占位→真高跳幅 ≤ 28 行盒', async ({ page }) => {
    let release!: () => void
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(`${IMG_HOST}/**`, async (route) => {
      await gated
      await route.fulfill({ contentType: 'image/svg+xml', body: svgBody() })
    })

    await openApp(page)
    await loadMarkdown(page, docWith(`${IMG_HOST}/tall-a.svg`))

    const { placeholder, jump, lineBoxText, lineBoxFirst, debug } = await readJump(page, release)
    logJump('legA', { placeholder, loaded: placeholder + jump, jump, lineBoxText, lineBoxFirst, debug })

    // 占位自证（M1-146 ① 口径）：必须明显高于一个空行盒，不是「tile 自带 padding 撑出来的正高」
    expect(placeholder, `placeholder=${placeholder.toFixed(2)}px lineBox=${lineBoxText.toFixed(2)}px`).toBeGreaterThan(1.2 * lineBoxText)
    // 本票判据：跳幅有界
    expect(jump, `jump=${jump.toFixed(2)}px lineBox=${lineBoxText.toFixed(2)}px`).toBeLessThanOrEqual(
      THRESHOLD_LINEBOXES * lineBoxText,
    )
    await assertNoPageError(page, '腿A 首屏图')
  })

  test('腿B lazy 途中：滚动触发加载的跳变同钉', async ({ page }) => {
    // 视口压到 300px：三条前置段落之后（图 top≈350px）图正好落到折叠线下，
    // 滚动 200px 触发 lazy 挂载与请求——这是唯一能让 sole-image 升格块级、
    // 占位真生效的形态（见文件头缺陷 1）。
    await page.setViewportSize({ width: 900, height: 300 })

    let release!: () => void
    const gated = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(`${IMG_HOST}/**`, async (route) => {
      await gated
      await route.fulfill({ contentType: 'image/svg+xml', body: svgBody() })
    })

    await openApp(page)
    await loadMarkdown(page, docWith(`${IMG_HOST}/tall-b.svg`))

    const { placeholder, jump, lineBoxText, lineBoxFirst, debug } = await readJump(page, release, async () => {
      // CM6 只渲染视口附近的块：图在视口外时 tile 根本不挂。逐步下滚到 tile 出现，
      // 请求随即被闸门扣住，占位仍在位（m1-146 ② 的 lazy 触发口径，不用 scrollIntoView：
      // 元素还没挂 DOM 时它无从滚动）。
      await expect
        .poll(
          async () => {
            if ((await imageTile(page).count()) > 0) return true
            await page.locator('.cm-scroller').evaluate((el) => {
              el.scrollTop += 200
            })
            return false
          },
          { timeout: 15_000 },
        )
        .toBe(true)
    })
    logJump('legB', { placeholder, loaded: placeholder + jump, jump, lineBoxText, lineBoxFirst, debug })

    // 腿B 同样要占位在位，否则「跳幅」变成「无占位→真高」，判据不成立
    expect(placeholder, `placeholder=${placeholder.toFixed(2)}px lineBox=${lineBoxText.toFixed(2)}px`).toBeGreaterThan(1.2 * lineBoxText)
    expect(jump, `jump=${jump.toFixed(2)}px lineBox=${lineBoxText.toFixed(2)}px`).toBeLessThanOrEqual(
      THRESHOLD_LINEBOXES * lineBoxText,
    )
    await assertNoPageError(page, '腿B lazy 途中')
  })
})
