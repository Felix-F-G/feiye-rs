/**
 * M1-254 点回正文 e2e（QA 写区；Chief #W197／#W199 令，承 Host #W198 真机腿）
 *
 * **盯的是哪条回归**：1.3.1 真机回填格 1 备注（锋哥 2026-11-29 原话）——「新开一个空白
 * 文档，鼠标点击非编辑区，那么就无法写字了。只有切换到别的 tab，再切换回来才行」。
 * 根因：CM6 给 `scrollDOM` 设了 `tabIndex = -1`（@codemirror/view dist:7969），点正文下方
 * 空白时浏览器在 **mousedown 的默认动作**里把焦点交给 `.cm-scroller`，Core `blank-click`
 * 在 pointerdown 里刚设好的光标被整帧盖掉，随后键入全部落空。修复在 `22869a92`
 * （scrollDOM capture 上掐掉默认聚焦）；本 spec 是那条修复的浏览器腿回归网。
 *
 * 两条用例：
 *   ① **真机路径**：新建空白文档 → 点侧栏（焦点离开正文）→ 点正文下方空白 → 直接打字。
 *   ② **组字卡住态**：合成 `compositionstart` 之后真实键入一笔（产品计数 0 → 1，
 *      `view.composing` 为真），再走 ① 的「离开 → 点空白 → 打字」。旧树上 `blank-click.ts:48`
 *      的组字挡板会 early-return，光标与焦点一起丢；修好后空白点击照样把焦点留在正文。
 *
 * 装置事实（先读再改）：
 *   - 落点必须是 `.cm-content` **下方**、`.cm-scroller` 内的空白：坐标由 DOM 现算
 *     （内容底边下 40px，夹在 scroller 底边之上 24px），并断言 `elementFromPoint` 不在
 *     `.cm-content` 内。点在正文文字上走的是 CM6 自己的 mousedown，测不到 `blank-click`
 *     那条兜底——这正是本条用例的关键。
 *   - 焦点断言**分两拍**：点完立刻断一次，再连等两帧 rAF 断一次。修复前的病灶恰好是
 *     「pointerdown 结束时是 `.cm-content`、下一帧被默认动作改回 `.cm-scroller`」，
 *     只断一拍会把红看成绿。
 *   - 「离开编辑器」点 `.app__sidebar-title`（span，不可聚焦），断 `activeElement` 已不在
 *     正文，与锋哥「点非编辑区」同形；不点文件树行（那会开档，换了被测对象）。
 *   - 组字是**合成模型**：浏览器腿里没有真 IME，`dispatch` 一个 `compositionstart` 让产品
 *     计数归零，再真实键入一笔把计数抬到 1。真 IME 的 CDP 腿归 Host #W198，本 spec 不冒充。
 *   - **复位取证面**：用例②在 `.cm-line` 上打 `data-qa-m1-254-mark`，点空白后该标记必须
 *     消失——说明 `healStuckComposition` 真的重建了 DocView（焦点离场＋计数卡住才复位）。
 *     只看「还能打字」分不清是真复位了还是焦点压根没丢。
 *   - 一律真实键盘／真实鼠标；等条件用 `expect.poll`，不设 `waitForTimeout`；本文件
 *     **无 `test.fail()`、无 skip**，不含任何未完成票号的绊线。
 *
 * 红证据归属 M1-254 票面（Host #W196 的 jsdom 红测＋QA #W197 的四条探针读数）；
 * 本文件只负责「修好后不许再红」。
 *
 * 跑法（e2e 单跑道；锁与窗由 Chief 点，本文件不自己开窗）：
 *   bash tests/e2e/lock.sh acquire --window "Chief | <群原话> | <时刻>" QA-m1-254
 *   export E2E_HOLDER=QA-m1-254
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-254-editor-refocus.spec.ts --workers=1
 */
import { expect, test, type Page } from '@playwright/test'

import {
  assertNoPageError,
  getEditorFocusDom,
  getMarkdown,
  getTabs,
  openApp,
  requireBridge,
} from './bridge'

/** 新开一篇空白文档（与锋哥同一条路：Ctrl+N），并断它确实是空白。 */
async function newBlankDocument(page: Page): Promise<void> {
  const before = (await getTabs(page)).length
  await page.keyboard.press('Control+n')
  await expect.poll(async () => (await getTabs(page)).length).toBe(before + 1)
  const active = (await getTabs(page)).find((tab) => tab.active)
  expect(active, 'Ctrl+N 之后没有激活标签').toBeDefined()
  expect(await getMarkdown(page)).toBe('')
}

/** 点侧栏标题（不可聚焦的 span）离开编辑器，并断焦点确实已经不在正文。 */
async function leaveEditorViaSidebar(page: Page): Promise<void> {
  const title = page.locator('.app__sidebar-title')
  await expect(title).toHaveCount(1)
  await title.click()
  expect((await getEditorFocusDom(page)).editorHasFocus).toBe(false)
}

interface BlankPoint {
  x: number
  y: number
  atTag: string
  atClass: string
  inContent: boolean
  inScroller: boolean
  contentBottom: number
}

/**
 * 正文下方空白点：`.cm-content` 底边下 40px、夹在 `.cm-scroller` 底边之上 24px。
 * 现算而不是写死坐标——行高、字体、侧栏宽度变了也不会点到别处去。
 */
async function blankPointBelowContent(page: Page): Promise<BlankPoint> {
  const point = await page.evaluate(() => {
    const scroller = document.querySelector('.cm-scroller')
    const content = document.querySelector('.cm-content')
    if (!(scroller instanceof HTMLElement) || !(content instanceof HTMLElement)) {
      throw new Error('编辑器未就绪：缺 .cm-scroller / .cm-content')
    }
    const scrollerBox = scroller.getBoundingClientRect()
    const contentBox = content.getBoundingClientRect()
    const y = Math.round(Math.min(contentBox.bottom + 40, scrollerBox.bottom - 24))
    const x = Math.round(scrollerBox.left + scrollerBox.width / 2)
    const hit = document.elementFromPoint(x, y)
    return {
      x,
      y,
      atTag: hit instanceof HTMLElement ? hit.tagName : '',
      atClass: hit instanceof HTMLElement ? hit.className.toString() : '',
      inContent: hit instanceof Node && content.contains(hit),
      inScroller: hit instanceof Node && scroller.contains(hit),
      contentBottom: contentBox.bottom,
    }
  })
  expect(point.y, '落点没在内容区下方').toBeGreaterThan(point.contentBottom)
  expect(
    point.inScroller,
    `落点 ${point.x},${point.y} 不在编辑器滚动容器内（命中 ${point.atTag}.${point.atClass}）`,
  ).toBe(true)
  expect(
    point.inContent,
    `落点 ${point.x},${point.y} 落在正文文字上（命中 ${point.atTag}.${point.atClass}）：` +
      '那样走的是 CM6 自己的 mousedown，测不到 blank-click 兜底',
  ).toBe(false)
  return point
}

/** 连等两帧 rAF：修复前的「默认动作改焦点」就发生在 mousedown 之后的那几帧里。 */
async function waitTwoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
}

test('M1-254 点侧栏再点正文下方空白，直接打字能落进文档', async ({ page }) => {
  await openApp(page)
  await requireBridge(page)
  await newBlankDocument(page)

  // ① 离开编辑器：锋哥那句「鼠标点击非编辑区」。
  await leaveEditorViaSidebar(page)

  // ② 点正文下方空白（不是文字上）——必须走 blank-click 那条兜底。
  const point = await blankPointBelowContent(page)
  await page.mouse.click(point.x, point.y)

  await expect.poll(async () => (await getEditorFocusDom(page)).editorHasFocus).toBe(true)
  await waitTwoFrames(page)
  expect((await getEditorFocusDom(page)).editorHasFocus, '两帧后焦点又被抢走了').toBe(true)

  // ③ 不切 tab、不点别处，直接打字。
  await page.keyboard.type('abcd')
  await expect.poll(() => getMarkdown(page)).toBe('abcd')
  await assertNoPageError(page, '点回正文后键入')
})

test('M1-254 组字计数卡住时点回正文，光标与键入都不丢', async ({ page }) => {
  await openApp(page)
  await requireBridge(page)
  await newBlankDocument(page)

  // 合成组字开始：浏览器腿没有真 IME，dispatch 一个 compositionstart 让产品计数归零。
  await page.evaluate(() => {
    const content = document.querySelector('.cm-content')
    if (!(content instanceof HTMLElement)) throw new Error('缺 .cm-content')
    content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })

  // 真实键入一笔：计数 0 → 1，view.composing 为真（旧树上这之后点空白会被组字挡板拦下）。
  await page.keyboard.type('ni')
  await expect.poll(() => getMarkdown(page)).toBe('ni')
  expect((await getEditorFocusDom(page)).editorHasFocus).toBe(true)

  // 复位取证面：给当前行打标记，点空白后它必须消失（DocView 被 heal 重建过）。
  await page.evaluate(() => {
    const line = document.querySelector('.cm-line')
    if (!(line instanceof HTMLElement)) throw new Error('缺 .cm-line')
    line.setAttribute('data-qa-m1-254-mark', '1')
  })
  await expect(page.locator('[data-qa-m1-254-mark="1"]')).toHaveCount(1)

  await leaveEditorViaSidebar(page)

  const point = await blankPointBelowContent(page)
  await page.mouse.click(point.x, point.y)

  await expect.poll(async () => (await getEditorFocusDom(page)).editorHasFocus).toBe(true)
  await waitTwoFrames(page)
  expect((await getEditorFocusDom(page)).editorHasFocus, '两帧后焦点又被抢走了').toBe(true)

  // 计数卡住态的复位：DocView 重建 → 打的标记没了，但正文一字不丢。
  await expect(page.locator('[data-qa-m1-254-mark="1"]')).toHaveCount(0)
  expect(await getMarkdown(page)).toBe('ni')

  await page.keyboard.type('abc')
  await expect.poll(() => getMarkdown(page)).toBe('niabc')
  await assertNoPageError(page, '组字卡住态点回正文后键入')
})
