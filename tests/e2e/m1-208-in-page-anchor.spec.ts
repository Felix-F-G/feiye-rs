/**
 * M1-208 文内锚点跳转（预览里 Ctrl+点击 `[文字](#中文标题)`）——浏览器腿。
 *
 * 写区说明：本文件在 `tests/e2e/**`（QA 写区）。本票（#W109/#W111）Chief 明确令由 Host
 * 新写这条 spec 作验收件，按「实现方可以写自己票的 e2e 草稿，由 QA 审过再提交」的约定，
 * 提交后请 QA 复核认领。
 *
 * 为什么浏览器腿能测：`#slug` 分支放在 `App.openLink` 的 **menuHost 判空之前**，两个
 * runtime 都进得去（Electron 腿另有一条右键菜单入口，经 menuHost 的 in-page 分档回到
 * 同一个 `revealAnchor`；那条入口的输出端单测在 `services/menu-host.test.ts`）。
 *
 * 四条判据（票面原样）：
 * 1. 点 `[文字](#中文标题)` 能滚到该标题处、滚动后标题大致居中；
 * 2. 滚动前后 `selection`／`activeElement`／光标位置不变（只滚不改光标）；
 * 3. 锚点没命中时状态栏给一句人话提示，不许静默；
 * 4. 中文 slug 能命中（slug 口径只走 markdown-core `headingIds()`）。
 *
 * 装置口径：
 * - ctrl+点击必须 `keyboard.down('Control')` 包裹——`mouse.click(…, { modifiers })` 在
 *   本容器 headless-shell 丢 modifier（M1-37 定案，M1-61 沿用）；
 * - 滚动读数取 `.cm-scroller.scrollTop`，目标行位置取该行 `.cm-line` 的 rect 与滚动容器
 *   中心的差值（CM6 `scrollIntoView(pos,{y:'center'})` 的可见结果，不是内部状态）。
 * 判据①要「滚得动」，所以目标标题必须被推到首屏之外：用占位段落当 filler（合成文档）。
 * 判据④ 的真夹具 `格6-无障碍.md` 里目标标题（第 9 行）在链接（第 18 行）**上方** 9 行，
 * 默认视口下本来就在屏内。那一腿不改容器高度（D-063：压到 1200×160 时 CM6 的渲染窗口
 * 放不进第 18 行，链接连元素都找不到），改为默认视口加载后用**原生滚动**把链接行顶到
 * 滚动容器上沿——第 9 行的目标因此落到视口上方之外，同时满足「链接点得到」与「目标初始
 * 不可见」两个前提；点击后断视口真的动了，否则「点击根本没被处理」也会全绿。
 */

import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  assertNoPageError,
  getEditorFocusDom,
  getEditorSelection,
  loadMarkdown,
  openApp,
  requireBridge,
} from './bridge'

/** 0.30.0 真机清单格 6 夹具（锋哥真机点的就是它，原样载入不改一个字）。 */
const FIXTURE_6 = readFileSync(
  fileURLToPath(new URL('../manual/fixtures-0.30.0/格6-无障碍.md', import.meta.url)),
  'utf8',
)

const TARGET = '## 目标小节：终点'
const FILLER = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 段占位文字。`)
const TAIL = Array.from({ length: 12 }, (_, i) => `尾声第 ${i + 1} 段。`)

/** 判据①/②：目标标题被 60 段 filler 推到首屏之外，滚动距离可测。 */
const SCROLL_DOC = [
  '# 顶部标题',
  '',
  '到这里 [跳到终点](#目标小节终点) 看终点。',
  '',
  ...FILLER,
  '',
  TARGET,
  '',
  ...TAIL,
  '',
].join('\n')

/** 判据③：坏锚点。 */
const MISS_DOC = ['# 顶部标题', '', '到这里 [坏链接](#根本没有这一节) 看看。', ''].join('\n')

/** 元素中心（viewport 坐标；m1-37/m1-54/m1-61 同款 helper）。 */
async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox()
  expect(box, '目标元素有布局盒（未渲染/不可见时 boundingBox 为 null）').not.toBeNull()
  return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }
}

/** ctrl+点击：keyboard.down 包裹（modifiers 参数在本容器 headless-shell 丢失，M1-37 定案）。 */
async function ctrlClick(page: Page, locator: Locator): Promise<void> {
  const { x, y } = await centerOf(locator)
  await page.keyboard.down('Control')
  await page.mouse.click(x, y)
  await page.keyboard.up('Control')
}

/**
 * 滚动读数：`scrollTop` ＋ 目标行是否在视口内 ＋ 目标行中心离滚动容器中心多远。
 * 只读 DOM 事实，不读 CM6 内部状态。
 */
interface ScrollRead {
  readonly scrollTop: number
  readonly lineVisible: boolean
  readonly centerDelta: number | null
  readonly scrollerHeight: number
}

async function readScroll(page: Page, needle: string): Promise<ScrollRead> {
  return page.evaluate((text) => {
    const scroller = document.querySelector('.cm-scroller')
    if (!(scroller instanceof HTMLElement)) throw new Error('缺 .cm-scroller，编辑器没挂上')
    const line = [...document.querySelectorAll('.cm-line')].find((el) =>
      (el.textContent ?? '').includes(text),
    )
    const sRect = scroller.getBoundingClientRect()
    const lRect = line ? line.getBoundingClientRect() : null
    return {
      scrollTop: scroller.scrollTop,
      lineVisible: lRect !== null && lRect.bottom > sRect.top + 1 && lRect.top < sRect.bottom - 1,
      centerDelta: lRect ? lRect.top + lRect.height / 2 - (sRect.top + sRect.height / 2) : null,
      scrollerHeight: sRect.height,
    }
  }, needle)
}

/**
 * 判据④的搭台前置读数（m1-303）：该腿的隐式前提是「第 18 行已进 CM6 渲染窗口」——以前
 * 既没建立也没断言，搭台一塌，主断言就报 `element(s) not found`，读起来像产品把链接渲染
 * 丢了。这里只把前提显式化：红了报「搭台塌了」，主断言一个字不放宽。
 */
const LINE18_NEEDLE = '第二个链接：'
const STAGING_MIN_HEIGHT = 300
const STAGING_MIN_LINES = 18
const STAGING_SETTLE_MS = 2000

interface StagingRead {
  readonly scrollerWidth: number
  readonly scrollerHeight: number
  readonly renderedLines: number
  readonly line18Rendered: boolean
  readonly line18Text: string | null
}

async function readStaging(page: Page): Promise<StagingRead> {
  return page.evaluate((needle) => {
    const scroller = document.querySelector('.cm-scroller')
    if (!(scroller instanceof HTMLElement)) throw new Error('缺 .cm-scroller，编辑器没挂上')
    const rect = scroller.getBoundingClientRect()
    const lines = [...document.querySelectorAll('.cm-line')]
    const line18 = lines.find((el) => (el.textContent ?? '').includes(needle)) ?? null
    return {
      scrollerWidth: Math.round(rect.width),
      scrollerHeight: Math.round(rect.height),
      renderedLines: lines.length,
      line18Rendered: line18 !== null,
      line18Text: line18 ? (line18.textContent ?? '').slice(0, 32) : null,
    }
  }, LINE18_NEEDLE)
}

/**
 * 搭台前置断言：编辑区可见高度 > 300、已渲染行数 ≥ 18、第 18 行确实在渲染窗口里。
 * 首帧渲染给 2s 稳定窗（只防「渲染慢」被误判成「塌陷」），稳定后仍不足即报搭台塌了。
 * 三断共用同一份读数，红时把读数原文带进 message，便于区分「搭台塌陷」与「产品缺陷」。
 */
async function expectStagingIntact(page: Page): Promise<StagingRead> {
  const settled = (s: StagingRead): boolean =>
    s.line18Rendered && s.renderedLines >= STAGING_MIN_LINES
  const deadline = Date.now() + STAGING_SETTLE_MS
  let s = await readStaging(page)
  while (!settled(s) && Date.now() < deadline) {
    await page.waitForTimeout(100)
    s = await readStaging(page)
  }
  const dump =
    `读数：编辑区 ${s.scrollerWidth}×${s.scrollerHeight}、已渲染行 ${s.renderedLines}、` +
    `第 18 行渲染态 ${s.line18Rendered}` +
    (s.line18Text === null ? '' : `（「${s.line18Text}…」）`)
  console.log(
    `M208-STAGING scroller=${s.scrollerWidth}x${s.scrollerHeight} ` +
      `lines=${s.renderedLines} line18=${s.line18Rendered}`,
  )
  expect(
    s.scrollerHeight,
    `搭台塌了：编辑区可见高度 ${s.scrollerHeight}px ≤ ${STAGING_MIN_HEIGHT}px——${dump}`,
  ).toBeGreaterThan(STAGING_MIN_HEIGHT)
  expect(
    s.renderedLines,
    `搭台塌了：已渲染行 ${s.renderedLines} < ${STAGING_MIN_LINES}——${dump}`,
  ).toBeGreaterThanOrEqual(STAGING_MIN_LINES)
  expect(s.line18Rendered, `搭台塌了：第 18 行（链接行）不在渲染窗口内——${dump}`).toBe(true)
  return s
}

/**
 * 判据④ 的粗滚（装置前提）：第 18 行比首屏多出一点（今日实测 top≈625 ＞ 视口 586），CM6
 * 首帧只渲视口 ⇒ 拿不到链接 span；而 `scrollLinkLineToTop` 又要链接在场才能滚——要滚得先
 * 有链接、要链接得先滚。这里按行粗滚（步长＝半个视口、次数封顶）把它送进渲染窗口，精细
 * 对齐仍交给 `scrollLinkLineToTop`；送不进来时不在这里报错，交给 `expectStagingIntact` 出读数。
 */
const COARSE_SCROLL_MAX_STEPS = 20

async function coarseScrollToLinkLine(page: Page): Promise<void> {
  for (let step = 0; step < COARSE_SCROLL_MAX_STEPS; step += 1) {
    const read = await readStaging(page)
    if (read.line18Rendered) return
    await page.evaluate(
      (delta) => {
        const scroller = document.querySelector('.cm-scroller')
        if (!(scroller instanceof HTMLElement)) throw new Error('缺 .cm-scroller，编辑器没挂上')
        scroller.scrollTop += delta
      },
      Math.max(50, Math.round(read.scrollerHeight / 2)),
    )
    await page.waitForTimeout(50)
  }
}

/** 光标停在文档首行：首行变活动行（源码态），链接所在行保持渲染态。 */
async function placeCursorAtTop(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await page.keyboard.press('Control+Home')
  await expect.poll(() => getEditorSelection(page)).toEqual({ anchor: 0, head: 0 })
}

/** 链接行顶上滚之后留的余量：让它完整落在滚动容器里（不压在上沿被裁掉一条）。 */
const LINK_LINE_TOP_MARGIN = 24

/**
 * 把某个链接行顶到滚动容器上沿（纯原生滚动：不写选区、不写 CM6 状态，搭台专用）。
 * 判据④ 用它把「目标标题在链接上方」这个夹具事实变成「目标初始不在视口内」。
 */
async function scrollLinkLineToTop(page: Page, href: string): Promise<void> {
  const applied = await page.evaluate(
    ({ selector, margin }) => {
      const scroller = document.querySelector('.cm-scroller')
      const link = document.querySelector(selector)
      if (!(scroller instanceof HTMLElement) || !(link instanceof HTMLElement)) {
        throw new Error(`缺 .cm-scroller 或链接 ${selector}：编辑器没挂上／链接没渲染出来`)
      }
      const delta = link.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      const before = scroller.scrollTop
      scroller.scrollTop = Math.max(0, before + delta - margin)
      return { before, next: scroller.scrollTop }
    },
    { selector: `.cm-md-link[data-href="${href}"]`, margin: LINK_LINE_TOP_MARGIN },
  )
  expect(applied.next, '链接行顶上滚没有生效（scrollTop 没变，搭台没做成）').not.toBe(
    applied.before,
  )
}

test.describe('M1-208：预览内 #anchor 文内锚点跳转（浏览器腿，真鼠标）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('判据①：Ctrl+点击中文锚点 → 视口滚到目标标题且大致居中，状态栏不报错', async ({ page }) => {
    await loadMarkdown(page, SCROLL_DOC, 'm1-208-scroll.md')
    await placeCursorAtTop(page)

    const link = page.locator('.cm-md-link[data-href="#目标小节终点"]')
    await expect(link, '渲染态链接在场（data-href 为 `#目标小节终点`）').toBeVisible()

    const before = await readScroll(page, '目标小节：终点')
    expect(before.scrollTop, '起始视口在文档顶部（否则滚动距离测不出来）').toBeLessThan(50)
    expect(before.lineVisible, '目标标题起始时必须在首屏之外——这是本用例的前提').toBe(false)

    const pagesBefore = page.context().pages().length
    await ctrlClick(page, link)

    // 判据①：滚了，且目标行进入视口中央带（|偏差| 小于视口高度的 1/4 即「大致居中」）
    // 居中判据是松口径：|偏差| < 视口高 1/4（900px 视口 ≈225px），只断「落在中央带」，
    // 不断「整行不被裁」——scrollIntoView(y:'center') 的实际留白由编辑器自己决定。
    await expect
      .poll(async () => (await readScroll(page, '目标小节：终点')).scrollTop)
      .toBeGreaterThan(before.scrollTop + 200)
    const after = await readScroll(page, '目标小节：终点')
    expect(after.lineVisible, '目标标题滚进视口').toBe(true)
    expect(after.centerDelta, '目标行有 rect').not.toBeNull()
    expect(Math.abs(after.centerDelta!), '目标行大致居中（scrollIntoView y:center）').toBeLessThan(
      after.scrollerHeight / 4,
    )

    // 锚点走的是 in-page 分支，没被当成网页链接丢给宿主（浏览器腿 openExternal=window.open）
    expect(page.context().pages().length, '不新开页面/窗口').toBe(pagesBefore)
    await expect(page.locator('.app__statusbar')).not.toContainText('没有找到这一节')
    await assertNoPageError(page, '锚点跳转')
  })

  test('判据②：滚动前后 selection / activeElement / 光标位置不变（只滚不改光标）', async ({
    page,
  }) => {
    await loadMarkdown(page, SCROLL_DOC, 'm1-208-cursor.md')
    await placeCursorAtTop(page)

    const link = page.locator('.cm-md-link[data-href="#目标小节终点"]')
    await expect(link).toBeVisible()

    const selectionBefore = await getEditorSelection(page)
    const focusBefore = await getEditorFocusDom(page)
    expect(selectionBefore).toEqual({ anchor: 0, head: 0 })
    expect(focusBefore.editorHasFocus, '点之前焦点在编辑器里').toBe(true)
    const scrollBefore = (await readScroll(page, '目标小节：终点')).scrollTop

    await ctrlClick(page, link)
    await expect
      .poll(async () => (await readScroll(page, '目标小节：终点')).scrollTop)
      .toBeGreaterThan(scrollBefore + 200)

    // 判据②：这一跳只许动滚动，光标/选区/焦点一律原样（禁用 goToBlock 的理由）
    expect(await getEditorSelection(page), '选区与光标不动').toEqual(selectionBefore)
    const focusAfter = await getEditorFocusDom(page)
    expect(focusAfter.editorHasFocus, '焦点仍在编辑器里（既不抢走也不丢）').toBe(true)
    expect(focusAfter.activeClass, 'activeElement 的类名不变').toBe(focusBefore.activeClass)
    expect(focusAfter.activeTag, 'activeElement 的标签名不变').toBe(focusBefore.activeTag)
    await assertNoPageError(page, '只滚不改光标')
  })

  test('判据③：锚点没命中 → 状态栏一句人话，不静默、不滚动', async ({ page }) => {
    await loadMarkdown(page, MISS_DOC, 'm1-208-miss.md')
    await placeCursorAtTop(page)

    const link = page.locator('.cm-md-link[data-href="#根本没有这一节"]')
    await expect(link).toBeVisible()

    const selectionBefore = await getEditorSelection(page)
    // 装置前置：桥返 null 时下面「光标不动」的前后比较会两侧同 null 空过
    expect(selectionBefore, 'bridge 取不到选区（null）会让「光标不动」空过').not.toBeNull()

    await ctrlClick(page, link)

    // 判据③：可见的人话（走 App 现成的状态栏，不新造弹窗）
    await expect(page.locator('.app__statusbar')).toContainText(
      '没有找到这一节：「根本没有这一节」',
    )
    // 本腿不断「不滚动」：MISS_DOC 仅 4 行、无滚动空间，scrollTop 前后恒 0，该断无判别力；
    // 本腿判别力来自逐字文案＋selection 不动。
    expect(await getEditorSelection(page), '没命中也不动光标').toEqual(selectionBefore)
    await assertNoPageError(page, '未命中提示')
  })

  test('判据④：真夹具 格6-无障碍.md 的中文锚点命中（`#一级标题本篇的起点`）', async ({ page }) => {
    // 夹具里目标标题在第 9 行、链接在第 18 行（目标在链接**上方**）。默认视口下两者同屏、
    // 滚动量为 0，「点击根本没被处理」也会全绿。搭台不改容器高度（压到 1200×160 时 CM6
    // 的渲染窗口放不进第 18 行，链接连元素都找不到——D-063 实测），改为默认视口加载后把
    // 链接行顶到滚动容器上沿：链接点得到，目标标题被推到视口上方之外。
    await loadMarkdown(page, FIXTURE_6, '格6-无障碍.md')
    await placeCursorAtTop(page)

    // 装置前提：先粗滚把第 18 行送进渲染窗口（否则「要滚得先有链接、要链接得先滚」），
    // 再断搭台三读数。主断言与精细对齐都不放宽。
    await coarseScrollToLinkLine(page)
    await expectStagingIntact(page)

    const link = page.locator('.cm-md-link[data-href="#一级标题本篇的起点"]')
    await expect(link, '格6 第二行链接（第 18 行）的渲染态 span 在场').toBeVisible()
    await scrollLinkLineToTop(page, '#一级标题本篇的起点')
    // CM6 按新视口重渲染，等读数稳下来再取基准（之后到点击前不许再有滚动写）。
    await expect
      .poll(async () => (await readScroll(page, '一级标题：本篇的起点')).scrollTop)
      .toBeGreaterThan(LINK_LINE_TOP_MARGIN)

    const before = await readScroll(page, '一级标题：本篇的起点')
    expect(before.scrollerHeight, '编辑区仍有可见高度（否则读数无意义）').toBeGreaterThan(24)
    expect(before.lineVisible, '目标标题起始时必须在首屏之外——这是本用例的前提').toBe(false)

    const selectionBefore = await getEditorSelection(page)
    expect(selectionBefore, 'bridge 取不到选区（null）会让「光标不动」空过').not.toBeNull()
    const pagesBefore = page.context().pages().length
    await ctrlClick(page, link)

    // 命中＝解析出目标、且不是「没找到」；标题 `## 一级标题：本篇的起点` 的 slug 是
    // github-slugger 去掉全角冒号后的 `一级标题本篇的起点`——命中就证明标点剥离走的是
    // markdown-core 的同一份引擎，没有第二套 slugger。
    await expect(page.locator('.app__statusbar')).not.toContainText('没有找到这一节')
    // 目标在链接上方 → 这一滚是向上（scrollTop 减少）；这一断是本腿的判别力所在：
    // 「链接点击根本没被处理」时 scrollTop 原地不动，必须红。
    await expect
      .poll(async () => (await readScroll(page, '一级标题：本篇的起点')).scrollTop, {
        message: '点击后视口必须真的动（否则「点击没被处理」也会全绿）',
      })
      .toBeLessThan(before.scrollTop)
    const after = await readScroll(page, '一级标题：本篇的起点')
    expect(after.lineVisible, '目标标题进入视口').toBe(true)
    expect(
      Math.abs(after.scrollTop - before.scrollTop),
      '滚动增量 >0（本腿不靠「本来就在屏内」过）',
    ).toBeGreaterThan(0)
    expect(page.context().pages().length, '中文锚点没被丢给宿主开外链').toBe(pagesBefore)
    // 判据②在这份真夹具上同样成立：只滚不改光标
    expect(await getEditorSelection(page)).toEqual(selectionBefore)
    await assertNoPageError(page, '真夹具锚点')
  })
})
