/**
 * M1-61：Ctrl+单击图片＝打开图片——浏览器腿真鼠标回归（QA 写区）。
 *
 * 码面四件（本 spec 写作时全部在树，装壳必空转，故红相不在本文件取证——
 * M1-54/M1-63 同款口径）：戳 `1de505c`（tile root 挂 `data-md-src`＝raw markdown src）
 * → handler `c996d09`（preview.ts imageOpen：`closest('[data-md-src], .cm-md-image-alt[data-src]')`
 * → `options.openImage(rawSrc)`＋preventDefault＋return true）→ 放行 `bcae884`
 * （widget-adapter `MOUSE_OPEN_DISPATCH_KINDS`：ignoreEvent 只放行 image＋mousedown＋ctrlKey）
 * → 装配 `9be9252`（App 无条件传 `openImage`，浏览器腿回调内 menuHost 为 null 吞）。
 * 红相由 Core 单测腿取证：`preview-image-open.test.ts` 9 条中 2 红正好在 tile Ctrl 腿
 * （红因＝放行缺失时事件在 `eventBelongsToEditor` 整链丢弃：openImage 不被调、光标不动）。
 * 本文件是普通回归钉（无 `test.fail`）。
 *
 * 观测点（Chief 2026-11-16 定＋修正读法时机；Core 补机理）：
 *   document capture 监听**只存 event 引用**，`setTimeout(0)` 后读 `defaultPrevented`
 *   终值——capture/at-target 阶段早于 contentDOM 上 CM6 的 bubble handler（mousedown
 *   落在 tile 子元素时下潜先跑；正落 tile root 时 at-target 也先于祖先 handler），
 *   当下读恒 false。dispatch 全程同步，宏任务时终值已定，不必 rAF。差分判据：
 *   - Ctrl+单击 tile ⇒ `defaultPrevented=true`：放行＋handler 接管（这条链上
 *     preventDefault 只有 handler 调；return true 短路 CM6 内建，光标不动）。
 *   - plain click tile ⇒ `true`（M1-74 迁移，2026-11-16）：M1-60 放行契约下行内
 *     plain 交内建移光标，内建 preventDefault（dist :5046，Core 实证）；旧
 *     「有意吞 ⇒ false」对照随 ADR-0013 修订作废。放行分支丢失（退回吞链、
 *     无人 preventDefault）⇒ false 即红——差分獠牙改钉「放行分支在场」。
 *   獠牙边界（如实记）：放行支丢失 → Ctrl 臂退回 false 即红；plain 臂在放行分支
 *   丢失退回吞链时翻 false 即红（M1-74 迁移后语义）。handler 漏 preventDefault 的形态本差分
 *   **不**獠牙——事件穿 CM6 内建移光标，内建移光标时同样 preventDefault（dist :5046，
 *   Core 实证），Ctrl 臂仍读 true；光标面归 Core jsdom 单测钉（preview-image-open
 *   守卫臂），本 e2e 不钉光标（Chief 2026-11-16 令：e2e 只跑 defaultPrevented 差分；
 *   plain-click 行为面归 M1-60，不越界）。
 *
 * 边界如实记：本 spec 观测不到 `openImage` 回调参数——App 回调在浏览器腿吞，
 * Chief 2026-11-16 裁定不加测试注入点（产品代码不留只给测试的面）；rawSrc 原值
 * 上交口径由 Core jsdom 腿钉（`preview-image-open.test.ts` 9/9，含 alt-mark 降级腿），
 * 「系统看图器真弹出」归真机 0.6.3 腿。
 *
 * 装置注记（M1-37 定案）：本容器 chromium-headless-shell 下
 * `mouse.click(…, { modifiers: ['Control'] })` 的 modifier 不到达页面事件，
 * 一律 `keyboard.down('Control')` 包裹；探针顺带自证 `ctrlKey` 真到达。
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  assertNoPageError,
  getMarkdown,
  loadMarkdown,
  openApp,
  requireBridge,
} from './bridge'

const PNG_1PX =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

// M1-74 迁移（照 M1-69 单测先例 IMG_DOC→INLINE_PLAIN_DOC）：独占段图升格块级后
// 不再承载行内吞守卫（M1-69 契约），fixture 换真行内形态图、钉 M1-60 行内放行契约。
const INLINE_PLAIN_DOC = ['行前文字', '', `看图 ![测试图](${PNG_1PX}) 看完`, '', '尾行'].join('\n')

/** image widget tile root（`data-md-kind` 挂在 root，instance.ts:43；戳 `data-md-src` :174-178）。 */
const TILE = '.cm-content [data-md-kind="image"]'

/** 探针读数：modifier 自证＋defaultPrevented 终值。 */
interface ProbeRead {
  ctrlKey: boolean
  defaultPrevented: boolean
}

type ProbeWindow = { __qaM161?: MouseEvent[] }

/** document capture 只存引用（Chief 2026-11-16 修正：当下读 defaultPrevented 恒 false）。 */
function installProbe(page: Page): Promise<void> {
  return page.evaluate(() => {
    const w = window as unknown as ProbeWindow
    w.__qaM161 = []
    document.addEventListener(
      'mousedown',
      (event) => {
        const events = (window as unknown as ProbeWindow).__qaM161
        events?.push(event)
      },
      { capture: true },
    )
  })
}

function probeCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as ProbeWindow).__qaM161?.length ?? 0)
}

/** 读最后一条事件的终值：dispatch 完成后（setTimeout(0) 宏任务）再读。 */
function probeLast(page: Page): Promise<ProbeRead> {
  return page.evaluate(
    () =>
      new Promise<ProbeRead>((resolve, reject) => {
        setTimeout(() => {
          const events = (window as unknown as ProbeWindow).__qaM161
          const event = events?.[events.length - 1]
          if (!event) {
            reject(new Error('探针无 mousedown 记录——点击未到达 document capture'))
            return
          }
          resolve({ ctrlKey: event.ctrlKey, defaultPrevented: event.defaultPrevented })
        }, 0)
      }),
  )
}

/** image tile 定位（每测试现取，不跨用例持引用）。 */
function tileOf(page: Page): Locator {
  return page.locator(TILE)
}

/** 元素中心（viewport 坐标；m1-37/context-menu 同款 helper）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/** ctrl+点击：keyboard.down 包裹（modifiers 参数在本容器 headless-shell 丢失，M1-37 定案）。 */
async function ctrlClick(page: Page, x: number, y: number): Promise<void> {
  await page.keyboard.down('Control')
  await page.mouse.click(x, y)
  await page.keyboard.up('Control')
}

test.describe('M1-61：Ctrl+单击图片＝打开图片（浏览器腿，真鼠标）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, INLINE_PLAIN_DOC, 'm1-61.md')

    // 装置自证：tile 戳齐（Widgets `1de505c` 契约）＋图真解码（点的是活图，不是占位壳）
    const tile = tileOf(page)
    await expect(tile).toHaveCount(1)
    await expect(tile).toHaveAttribute('data-md-src', PNG_1PX)
    const img = tile.locator('img.md-image')
    await expect(img).toHaveCount(1)
    await expect
      .poll(async () => img.evaluate((node) => (node as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)

    await installProbe(page)
  })

  test('plain click 不走打开链：放行给内建接管，defaultPrevented=true（M1-60 放行契约）', async ({ page }) => {
    await tileOf(page).click()
    await expect.poll(() => probeCount(page)).toBe(1)
    const arm = await probeLast(page)
    // M1-74 迁移（探针 P5 实证 2026-11-16）：行内图 plain click 经 M1-60 放行分支
    // （MOUSE_SOURCE_EDIT_INLINE_KINDS）交内建，内建移光标时 preventDefault ⇒ 终值
    // true。旧对照 {ctrlKey:false, defaultPrevented:false} 钉的是 M1-61 时代「有意吞」
    // 定案，已被 ADR-0013 修订改口——契约迁移、非放宽；吞链端态若回潮（放行分支
    // 丢失、无人 preventDefault）⇒ false 即红。「行内 plain 露源码」行为面归
    // m0-acceptance 场景 3，本 e2e 只跑 defaultPrevented 差分（Chief 2026-11-16 令）。
    expect(arm, 'plain click 放行内建接管：内建移光标 preventDefault（探针 P5 同款端态）').toEqual({
      ctrlKey: false,
      defaultPrevented: true,
    })
    await assertNoPageError(page, '臂① plain click')
  })

  test('Ctrl+单击图块＝接管：defaultPrevented=true（放行＋handler 接管差分）', async ({ page }) => {
    const at = await centerOf(tileOf(page))
    await ctrlClick(page, at.x, at.y)
    await expect.poll(() => probeCount(page)).toBe(1)
    const arm = await probeLast(page)
    expect(
      arm,
      'modifier 必须真到达页面（M1-37 装置教训）＋handler 接管 preventDefault（Chief 主证组）',
    ).toEqual({
      ctrlKey: true,
      defaultPrevented: true,
    })
    expect(await getMarkdown(page), '整臂不伤 doc').toBe(INLINE_PLAIN_DOC)
    await assertNoPageError(page, '臂② ctrl+click')
  })
})
