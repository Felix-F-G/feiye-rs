/**
 * M1-234 跨文档带锚点打开（`a.md#sec` 打开后滚到 `sec`）——浏览器腿。
 *
 * 写区说明：本文件在 `tests/e2e/**`（QA 写区）。本票（#W112）Chief 令由 Host 新写这条
 * spec 作验收件，按「实现方可以写自己票的 e2e 草稿，由 QA 审过再提交」的约定，提交后
 * 请 QA 复核认领。
 *
 * 为什么浏览器腿需要一个桥面入口：菜单/链接面的 `a.md#sec` 在 Electron 腿经 menuHost
 * 的 document 分档进 `openDocument(path,{fragment})`；浏览器腿不装配 menuHost，点击链落
 * `rendererHost.openExternal`，进不到文档通道。所以 e2e 直接调桥的
 * `openDocumentWithFragment(path, fragment)`——它指向**同一个**产品真身
 * （`App.openDocumentRef.current`），不是另一条实现。判定层「剥不剥锚点」由
 * `services/menu-host.test.ts` 的 jsdom 单测覆盖，本 spec 只测渲染侧行为。
 *
 * 四条判据：
 * 1. 带锚打开 → **等首屏就绪后**滚到目标标题，且大致居中（不是文档还没换上就按旧坐标滚）；
 * 2. 同一篇再带锚跳（目标已是激活标签）→ 滚了，但 `selection.main.from/to` 与
 *    `document.activeElement` **前后不变**（与 M1-208 共用「只滚不改光标」口径）；
 * 3. 目标标签脏（`openWithReread` 只激活不覆盖）→ **不立刻滚**，且状态栏一句明确提示；
 * 4. 锚点未命中 → 状态栏「没有找到这一节：…」，不静默、不滚。
 * 5.（D-058②，2026-11-28 加固）**已开、非激活、不脏**的标签带锚打开 → 切过去后视口停在
 *    目标；切标签的 M1-143 锚点恢复（收敛循环）与锚点滚动共享同一个 `scrollDOM`，本腿要
 *    真断得出「没有被收敛循环拉回旧落点」。票面 M1-234 的覆盖栏对这条写「待验」，不写
 *    「已覆盖」——关票前不自证。
 *
 * 依赖声明（D-058③）：判据③与判据⑤搭台时用**空串 fragment `''`** 打开文档，依赖产品
 * 「空串 fragment → null（不携锚，等价于普通打开）」这一写死的语义（`App.openDocument`
 * 里 `meta.fragment !== ''` 那半个判据）。**该语义若变，这两条腿跟着变**；本 spec 不为此
 * 另加断言、也不改实现（避免把「空串」当成被测行为，它只是搭台手段）。
 */

import { expect, test, type Page } from '@playwright/test'
import {
  assertNoPageError,
  getEditorFocusDom,
  getEditorSelection,
  getMarkdown,
  getScrollRestoreCounters,
  openApp,
  requireBridge,
  setSearchFiles,
} from './bridge'

const TARGET = '## 目标小节：终点'
const SECOND = '## 另一个小节：末尾'
const FILLER = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 段占位文字。`)
const TAIL = Array.from({ length: 12 }, (_, i) => `尾声第 ${i + 1} 段。`)

/** 判据①②：目标标题被 60 段 filler 推到首屏之外，滚动距离可测。 */
const A_DOC = [
  '# A 文档顶部',
  '',
  '到这里 [跳到终点](#目标小节终点) 看终点。',
  '',
  ...FILLER,
  '',
  TARGET,
  '',
  ...TAIL,
  '',
  SECOND,
  '',
  ...TAIL,
  '',
].join('\n')

/** 判据③：首行是普通段落——在文首打一行脏标记不会改动任何标题的 slug。 */
const DIRTY_DOC = [
  '脏标签用例的开头段落。',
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

/** 判据④：篇幅够长（可滚动），但根本没有这个 slug。 */
const MISS_DOC = ['# 顶部标题', '', ...FILLER, '', '## 尾声小节', ''].join('\n')

const OTHER_DOC = ['# 另一篇文档', '', '切走用的短文档。', ''].join('\n')

interface ScrollRead {
  readonly scrollTop: number
  readonly lineVisible: boolean
  readonly centerDelta: number | null
  readonly scrollerHeight: number
}

/** 滚动读数：只读 DOM 事实（`scrollTop` ＋ 目标行 rect 与容器中心的差值）。 */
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
 * 跨文档带锚打开的唯一入口。桥上的这条缝在渲染层 `test-bridge.ts` 声明（`tests/e2e/
 * bridge.ts` 是 QA 写区、本票未动），所以这里局部断言形状，缺字段就硬红、不 skip。
 */
async function openWithFragment(page: Page, path: string, fragment: string): Promise<void> {
  await page.evaluate(
    async ({ p, f }) => {
      const bridge = (
        window as unknown as {
          __mdstudioTest?: {
            openDocumentWithFragment?: (path: string, fragment: string) => Promise<void>
          }
        }
      ).__mdstudioTest
      if (typeof bridge?.openDocumentWithFragment !== 'function') {
        throw new Error('M1-234 跨文档带锚桥面未挂（openDocumentWithFragment 缺）——接线缺失硬红')
      }
      await bridge.openDocumentWithFragment(p, f)
    },
    { p: path, f: fragment },
  )
}

/** 编辑器里装上某份文本（首屏就绪）——产品侧同一判据是整串相等。 */
async function expectDocumentLoaded(page: Page, needle: string): Promise<void> {
  await expect.poll(async () => (await getMarkdown(page)).includes(needle)).toBe(true)
}

/** 光标停在文档首行（首行进源码态，标题行保持渲染态），并把视口带回顶部。 */
async function placeCursorAtTop(page: Page): Promise<void> {
  await page.locator('.cm-line').first().click()
  await page.keyboard.press('Control+Home')
  await expect.poll(() => getEditorSelection(page)).toEqual({ anchor: 0, head: 0 })
}

test.describe('M1-234：跨文档带锚点打开（浏览器腿）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await setSearchFiles(page, [
      { path: 'docs/a.md', text: A_DOC },
      { path: 'docs/dirty.md', text: DIRTY_DOC },
      { path: 'docs/miss.md', text: MISS_DOC },
      { path: 'docs/other.md', text: OTHER_DOC },
    ])
  })

  test('判据①：a.md#目标小节终点 → 等首屏就绪后滚到标题且大致居中，状态栏不报错', async ({
    page,
  }) => {
    await openWithFragment(page, 'docs/a.md', '目标小节终点')

    // 首屏就绪＝编辑器里确实是 a.md（不是上一份残影），随后才滚
    await expectDocumentLoaded(page, 'A 文档顶部')
    await expect
      .poll(async () => (await readScroll(page, '目标小节：终点')).scrollTop, {
        message: '文档就绪后应滚到深埋的目标标题（起点在顶部，距离 >200px）',
      })
      .toBeGreaterThan(200)

    const read = await readScroll(page, '目标小节：终点')
    expect(read.lineVisible, '目标标题滚进视口').toBe(true)
    expect(read.centerDelta, '目标行有 rect（渲染态可测）').not.toBeNull()
    expect(Math.abs(read.centerDelta!), '目标行大致居中（scrollIntoView y:center）').toBeLessThan(
      read.scrollerHeight / 4,
    )

    const status = page.locator('.app__statusbar')
    await expect(status).toContainText('已打开 a.md')
    await expect(status, '命中就不许冒「没有找到」').not.toContainText('没有找到这一节')
    await expect(status, '也不许冒「文档还没就绪」').not.toContainText('文档还没就绪')
    await assertNoPageError(page, '跨文档带锚打开')
  })

  test('判据②：同一篇再带锚跳 → 滚了，但选区与 activeElement 前后不变（只滚不改光标）', async ({
    page,
  }) => {
    await openWithFragment(page, 'docs/a.md', '目标小节终点')
    await expectDocumentLoaded(page, 'A 文档顶部')
    await expect
      .poll(async () => (await readScroll(page, '目标小节：终点')).scrollTop)
      .toBeGreaterThan(200)

    // 回到文首并钉住光标：这一跳只许动滚动
    await placeCursorAtTop(page)
    const scrollBefore = (await readScroll(page, '目标小节：终点')).scrollTop
    expect(scrollBefore, '回到顶部后目标行必须在首屏之外').toBeLessThan(50)
    const selectionBefore = await getEditorSelection(page)
    const focusBefore = await getEditorFocusDom(page)
    expect(selectionBefore).toEqual({ anchor: 0, head: 0 })
    expect(focusBefore.editorHasFocus, '跳之前焦点在编辑器里').toBe(true)

    // 目标已是激活标签 → 走「就地跳」那一支（不重开文件）
    await openWithFragment(page, 'docs/a.md', '另一个小节末尾')

    await expect
      .poll(async () => (await readScroll(page, '另一个小节：末尾')).scrollTop, {
        message: '同一篇的第二次锚点跳转必须真的滚',
      })
      .toBeGreaterThan(scrollBefore + 200)

    expect(await getEditorSelection(page), '选区与光标不动').toEqual(selectionBefore)
    const focusAfter = await getEditorFocusDom(page)
    expect(focusAfter.editorHasFocus, '焦点仍在编辑器里（既不抢走也不丢）').toBe(true)
    expect(focusAfter.activeClass, 'activeElement 的类名不变').toBe(focusBefore.activeClass)
    expect(focusAfter.activeTag, 'activeElement 的标签名不变').toBe(focusBefore.activeTag)
    await expect(page.locator('.app__statusbar')).not.toContainText('没有找到这一节')
    await assertNoPageError(page, '只滚不改光标')
  })

  test('判据③：目标标签脏 → 不立刻滚，状态栏明确提示，未保存内容不被覆盖', async ({ page }) => {
    // 先正常打开 dirty.md，并在文首打一行脏标记（首行是段落，不动任何标题 slug）
    await openWithFragment(page, 'docs/dirty.md', '')
    await expectDocumentLoaded(page, '脏标签用例的开头段落')
    await page.locator('.cm-line').first().click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.type('脏标记')
    await expect.poll(async () => (await getMarkdown(page)).includes('脏标记')).toBe(true)
    expect((await readScroll(page, '目标小节：终点')).scrollTop, '脏之前视口在顶部').toBeLessThan(
      50,
    )

    // 切走再带锚打开 → 目标标签有未保存修改，只能激活不能覆盖，更不能按新内容滚
    await openWithFragment(page, 'docs/other.md', '')
    await expectDocumentLoaded(page, '另一篇文档')
    await openWithFragment(page, 'docs/dirty.md', '目标小节终点')

    await expect(page.locator('.app__statusbar')).toContainText(
      '已打开 dirty.md（这个标签有未保存的修改，先不跳到「目标小节终点」）',
    )
    expect((await getMarkdown(page)).includes('脏标记'), '未保存内容原样保留').toBe(true)
    expect(
      (await readScroll(page, '目标小节：终点')).lineVisible,
      '脏标签不立刻滚：目标标题仍在首屏之外',
    ).toBe(false)
    await assertNoPageError(page, '脏标签不滚')
  })

  test('判据④：锚点未命中 → 状态栏一句人话，不静默、不滚', async ({ page }) => {
    await openWithFragment(page, 'docs/miss.md', '根本没有这一节')
    await expectDocumentLoaded(page, '顶部标题')

    const status = page.locator('.app__statusbar')
    await expect(status).toContainText('没有找到这一节：「根本没有这一节」')
    expect(
      (await readScroll(page, '顶部标题')).scrollTop,
      '没命中就不滚（文档停在顶部）',
    ).toBeLessThan(50)
    await assertNoPageError(page, '未命中提示')
  })

  /**
   * 判据⑤（D-058②）：**已开、非激活、不脏**的标签带锚打开。
   *
   * 为什么这条要单独一腿：切回标签时 `MarkdownEditor` 会按 M1-143 的锚点快照跑收敛循环
   * （`applyScrollRestore`：首笔派发 + 每帧校验、超 1px 重派），它和锚点滚动写的是**同一个**
   * 共享 `scrollDOM`。若收敛循环在锚点落位之后又重派一次，视口就被拉回「切走时的旧落点」——
   * 这正是本腿要抓的抢写。搭台把旧落点做成**文首**：拉回文首时目标标题必然掉出视口，与
   * 「停在目标」区分得开。
   */
  test('判据⑤：已开、非激活、不脏的标签带锚 → 切过去后视口停在目标，没被 M1-143 收敛循环拉回旧落点', async ({
    page,
  }) => {
    const target = '目标小节：终点'

    // 搭台一：a.md 带锚打开（此时滚到目标）→ 把光标与视口都带回文首
    await openWithFragment(page, 'docs/a.md', '目标小节终点')
    await expectDocumentLoaded(page, 'A 文档顶部')
    await expect.poll(async () => (await readScroll(page, target)).scrollTop).toBeGreaterThan(200)
    await placeCursorAtTop(page)
    const atTop = await readScroll(page, target)
    expect(atTop.scrollTop, '搭台红：切走前没能回到文首，收敛恢复的旧落点就不是顶部').toBeLessThan(
      50,
    )
    expect(atTop.lineVisible, '搭台红：文首时目标不在首屏外，拉回文首与停在目标分不开').toBe(false)

    // 搭台二：切走 → a.md 变成「已开、非激活、不脏」，它的滚动落点账本记的就是文首
    await openWithFragment(page, 'docs/other.md', '')
    await expectDocumentLoaded(page, '另一篇文档')

    // 被测：带锚打开这个后台标签（不重读覆盖，只激活；等首屏就绪再滚）
    await openWithFragment(page, 'docs/a.md', '目标小节终点')
    await expectDocumentLoaded(page, 'A 文档顶部')
    await expect(page.locator('.app__statusbar')).toContainText('已打开 a.md')

    await expect
      .poll(async () => (await readScroll(page, target)).scrollTop, {
        message: '切回后台标签后必须落到锚点，而不是收敛恢复到文首的旧落点',
      })
      .toBeGreaterThan(200)

    // 装置前提：这一趟切换**确实**走过 M1-143 的锚点恢复（首笔派发是同步的，writes ≥ 1）。
    // 不走恢复就等于本腿没摸到抢写面，绿了也不算数。
    const counters = await getScrollRestoreCounters(page)
    expect(counters, '切回标签必须有过一次锚点恢复（M1-143），否则本腿没测到抢写面').not.toBeNull()
    expect(counters?.writes ?? 0, '锚点恢复必须真的派发过（writes ≥ 1）').toBeGreaterThan(0)

    // 收敛循环是逐帧跑的：它在随后的帧里若还重派，就会把视口拽回文首。等它静默再复核。
    // 这里不钉 `stopReason`：它的初值 'cancelled' 同时表示「尚未落定」，钉死会把装置状态
    // 混进判据——判据只认「静默之后视口在哪」。
    const beforeSettle = (await readScroll(page, target)).scrollTop
    await page.waitForTimeout(400)
    const settled = await readScroll(page, target)
    expect(settled.scrollTop, '静默之后仍停在目标（没被收敛循环拉回文首）').toBeGreaterThan(200)
    expect(
      Math.abs(settled.scrollTop - beforeSettle),
      '静默前后滚动位不再漂（被收敛循环重派过就会差出几百像素）',
    ).toBeLessThan(24)
    expect(settled.lineVisible, '目标标题仍在视口内').toBe(true)
    expect(settled.centerDelta, '目标行仍有 rect（渲染态可测）').not.toBeNull()
    expect(Math.abs(settled.centerDelta!), '仍大致居中（不是被拖到只剩一角）').toBeLessThan(
      settled.scrollerHeight / 4,
    )

    // 只滚不改光标：切回后光标停在自己账本里的位置（文首），锚点滚动不许 dispatch 选区
    expect(await getEditorSelection(page), '锚点跳转不 dispatch 选区（只滚不改光标）').toEqual({
      anchor: 0,
      head: 0,
    })
    await expect(page.locator('.app__statusbar')).not.toContainText('没有找到这一节')
    await assertNoPageError(page, '后台标签带锚跳转')
  })
})
