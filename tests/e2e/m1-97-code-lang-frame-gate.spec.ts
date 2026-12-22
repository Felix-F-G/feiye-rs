import { expect, test, type Page } from '@playwright/test'
import { loadMarkdown, openApp, requireBridge } from './bridge'

/**
 * M1-97 code-lang 徽标帧级门——护栏浏览器腿（Core 起草，QA 审定修改并首跑入库；
 * tests/** 提交权在 QA）。QA 首跑（2026-11-18，产品码 a08f959 在树）：2 passed /
 * 0 failed / 0 skipped、EXIT=0（持 e2e 通道锁轮）。红绿链如实记：
 * ① 冒烟轮（未持锁，按通道锁条款作废）绿＝空转绿——原稿收窄 240px 不会引起重排
 *   （首行 23 字 ≈345px，远小于收窄后的内容宽），贴随不变量没有变化可贴；
 * ② 订正后持锁首跑红：几何腿贴随漂移 54.375px＝单 nextFrame 读到 vp 变化链中途态
 *   （resize → ResizeObserver → requestMeasure → 再下一帧，比 dispatch 多一帧）；
 *   同轮真变化护栏绿，证明重排确实发生、红在测试读数不在产品；
 * ③ 加「沉淀后两读」协议（M1-15 先例；drift 判据一字未动，另加稳定性两钉）后 2/2 绿。
 *
 * 覆盖面（票面验收②里 jsdom 落不了的部分）：
 * - 「②缩放/几何变化后徽标贴回新行顶」：jsdom 无布局（先例 M1-87，coordsAtPos 返
 *   null），几何变化无法在单元面构造——落本腿。量法用「贴随不变量」：徽标 docY 与
 *   块下方参照行 docY 的差在几何变化前后保持 ≤2px（M1-15 像素容差先例），不钉绝对
 *   像素（行高随字体/缩放漂移，钉死必假红）。
 * - 「③上方插行徽标下移对应行高」的浏览器复核腿：单元面已用 spy 喂坐标钉过
 *   （code-lang.frame-gate.test.ts 护栏②），本腿用真布局复核「下移量＝块下方参照
 *   行的下移量」。
 * - 时序（Widgets 复核提醒①，dist 实证）：更新通道量测排进 requestMeasure＝CM6
 *   下一动画帧生效。dispatch 路径（Enter 腿）等一帧就够；视口变化路径还要多走
 *   ResizeObserver 一帧——几何腿用 settleRead 沉淀两读，单帧读会吃到中途态（见头注②）。
 *
 * docY 量法沿用 M1-15 教训：docY = rect.top − scrollerRect.top + scrollTop，
 * 相对 .cm-content 的偏移受虚拟化影响不可跨遍比较。
 */

/**
 * 引导段在码块上方（首行刻意拉长，默认 1440×900 下折 2–3 行；收窄到 600 后实测多折 ≈4 行、
 * 参照行下移 115.19px——几何变化必须真的改变布局，防空转绿），尾段在码块下方作参照行。
 */
const LONG_INTRO =
  '引导段第一行，' + '后续内容刻意拉长，收窄视口后本行折行数量增加，码块随之整体下移，'.repeat(6) + '结尾。'
const DOC = [LONG_INTRO, '第二行引导。', '', '```js', 'const a = 1', '```', '', '尾段参照行', ''].join('\n')

/** 等一帧：更新通道的定位落在 requestMeasure＝下一动画帧（见文件头时序注）。 */
const nextFrame = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

/**
 * 沉淀后两读（M1-15 先例）。视口变化链是 resize → ResizeObserver → CM6 requestMeasure
 * → 下一动画帧，比 dispatch 路径多走一帧：首跑（持锁轮）单 nextFrame 读到中途态、
 * 贴随漂移 54.375px 假红，沉淀后复测定性。两读一致才作数，防「读太早」与「还在动」两种假象。
 */
const settleRead = async (page: Page) => {
  await page.waitForTimeout(300)
  await nextFrame(page)
  const first = await readPositions(page)
  await page.waitForTimeout(150)
  await nextFrame(page)
  const second = await readPositions(page)
  expect(first).not.toBeNull()
  expect(second).not.toBeNull()
  expect(Math.abs(second!.badgeY - first!.badgeY)).toBeLessThanOrEqual(1)
  expect(Math.abs(second!.tailY - first!.tailY)).toBeLessThanOrEqual(1)
  return second!
}

/** 徽标与参照行（「尾段参照行」所在 .cm-line）的 docY＋徽标 display。 */
const readPositions = (page: Page) =>
  page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller')
    const badge = document.querySelector<HTMLElement>('.md-code-lang')
    if (!scroller || !badge) return null
    const scRect = scroller.getBoundingClientRect()
    const scrollTop = scroller.scrollTop
    const docY = (el: Element) => el.getBoundingClientRect().top - scRect.top + scrollTop
    const tail = Array.from(document.querySelectorAll('.cm-content .cm-line')).find((el) =>
      (el.textContent ?? '').includes('尾段参照行'),
    )
    if (!tail) return null
    return { badgeY: docY(badge), tailY: docY(tail), display: badge.style.display }
  })

test.describe('M1-97 code-lang 徽标帧级门（护栏浏览器腿）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-97-frame-gate.md')
    await nextFrame(page)
  })

  test('几何变化（视口收窄重排）后徽标贴回码块新行顶', async ({ page }) => {
    const before = await settleRead(page)
    expect(before.display).not.toBe('none')

    // 收窄视口（1440→600）→ 长引导行多折 → 码块与徽标整体下移（几何变化＝帧 B）。
    // 收窄必须过 640px：m1-229 把 `.cm-content` 的宽度钉在 `--editor-measure`（16px 字号下 640px）后，
    // 1440→900 只让内容宽从 640 降到 592（48px），不够多折一行，参照行一动不动（实测 Δ=0，空转绿）；
    // 1440→600 时内容宽落到 292，实测参照行下移 115.19px（≈4 行 ×28.8px）。别把它「修回」900。
    const size = page.viewportSize()
    await page.setViewportSize({ width: 600, height: size?.height ?? 900 })
    const after = await settleRead(page)
    // 真变化护栏（防空转绿）：参照行必须真的下移（每行 ≈28.8px＝16px 字号 × 1.8 行高，
    // token 出处 themes/light.css `--md-font-size`／`--md-line-height`）。判据 >10 不放宽。
    expect(after.tailY - before.tailY).toBeGreaterThan(10)
    // 贴随不变量：徽标相对参照行的偏移保持 ≤2px（M1-15 容差先例）——徽标贴回新行顶。
    const drift = Math.abs(after.badgeY - after.tailY - (before.badgeY - before.tailY))
    expect(drift).toBeLessThanOrEqual(2)
    expect(after.display).not.toBe('none')
  })

  test('上方插行（Enter）后徽标下移量与参照行一致', async ({ page }) => {
    const before = await readPositions(page)
    expect(before).not.toBeNull()

    // 焦点先落编辑器（桥载入后 activeElement=BODY，先例 9ee1）：点「第二行引导。」行。
    await page.locator('.cm-content .cm-line', { hasText: '第二行引导。' }).click()
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await nextFrame(page)

    const after = await readPositions(page)
    expect(after).not.toBeNull()
    // 真下移（排除「根本没动」的假绿），且与参照行同幅（贴随码块，不漂移）。
    expect(after!.badgeY - before!.badgeY).toBeGreaterThan(10)
    const drift = Math.abs(after!.badgeY - after!.tailY - (before!.badgeY - before!.tailY))
    expect(drift).toBeLessThanOrEqual(2)
    expect(after!.display).not.toBe('none')
  })
})
