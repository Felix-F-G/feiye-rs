/**
 * M1-143 reload 回顶部 e2e（QA 终证腿，契约终版＝Chief 2026-11-21 UTC 第三版）。
 *
 * 为什么单开一个文件、不混进大文档 spec：这测的是**另一条路径**——不是「切标签回来
 * 恢复锚点」，而是「按磁盘文本重建活动文档后回顶部」。混在一起任一红都分不清是哪条
 * 路径红了（M1-134 判据⑤ 的教训同款）。
 *
 * 装置事实（机读，写进来防后人重踩）：
 *   - 浏览器腿**没有** `fileService.readText`（`contracts.ts:70` 有声明、只有 Electron
 *     适配器实现），所以 `App.reloadActive` 第一行 `if (!id || !tab?.pathHint || !readText) return`
 *     会早退。用桥 `reloadFromDisk()` 绕开那条读盘链，落笔点仍是横幅按钮同一个
 *     `applyReload`（`reloadDocument` ＋ `dispatch({type:'reloaded'})` ＋ `eolOverrides.delete`）。
 *     该缺口另立 backlog 票 M1-144，不在本票补产品面能力。
 *   - `reloadApp`（`page.reload()` 整页刷新）**不能**用来验这条：刷新后文档面是空的、
 *     账本全空，`scrollTop ≈ 0` 天然成立——假绿（M1-87 spec :415 同款注释）。
 *     所以本文件一条 `reloadApp` 都不用。
 *
 * 反假绿四件（票面验收第 5 条子行，Chief 令）：
 *   ① 前置 `scrollTop > 500`，且文档**必须真能滚**（`scrollHeight − clientHeight > 2000`）；
 *   ② `setFiles` 换文 → `reloadFromDisk()` → 读回文本**确已换**（新旧逐字比较，不只看长度）；
 *   ③ `reloadFromDisk()` 返回 `true`（`false` ＝ 键没命中／没活动文档，本用例什么都没测到）；
 *   ④ 稳定后 `scrollTop ≈ 0`，**且新文档同样可滚**——新文档若变短，`0` 只是夹取产物。
 *
 * 键口径（Chief 令）：虚拟表 `path` 与 `openTab` 的 `pathHint` 用**同一串**
 * （`/qa/m1-143-reload.md`），逐字同串才命中；不折反斜杠、不建映射表。
 *
 * 跑法（显式 spec，不裸跑；e2e 单跑道，先持锁）：
 *   bash tests/e2e/lock.sh acquire QA-m1-143
 *   eval "$(bash tests/e2e/setup-container.sh)"
 *   PLAYWRIGHT_BROWSERS_PATH=$PWD/node_modules/.cache/ms-playwright \
 *     pnpm exec playwright test -c tests/playwright.config.ts \
 *     tests/e2e/m1-143-reload-scroll-top.spec.ts --workers=1
 */
import { expect, test, type Page } from '@playwright/test'

import {
  assertNoPageError,
  getMarkdown,
  openApp,
  openTab,
  reloadFromDisk,
  requireBridge,
  setSearchFiles,
  toLf,
} from './bridge'

const RELOAD_PATH = '/qa/m1-143-reload.md'
const TAB_NAME = 'm1-143-reload.md'
/** 新旧两版同规模生成：回顶部不能是「内容变短被夹到 0」的产物。 */
const BLOCKS = 140

/** 长文档生成：每块「标题＋正文」，高度按块数线性长，两种文本都可滚。 */
function buildDoc(tag: string): string {
  const lines: string[] = [`# ${tag}版文档（M1-143 reload 回顶部）`, '']
  for (let i = 1; i <= BLOCKS; i += 1) {
    lines.push(
      `## ${tag}版第 ${i} 块`,
      '',
      `${tag}版正文第 ${i} 段：这一行只为把文档撑高，让「回到顶部」不是夹取产物。`,
      '',
    )
  }
  return lines.join('\n')
}

/** 滚动静止采样：两读一致（reload 后还有 measure 回调，单读可能与稳定值差几像素）。 */
async function settledScrollTop(page: Page): Promise<number> {
  const scroller = page.locator('.cm-scroller')
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  const first = await scroller.evaluate((el) => el.scrollTop)
  await page.waitForTimeout(200)
  const second = await scroller.evaluate((el) => el.scrollTop)
  expect(Math.abs(second - first), `滚动位仍在动：${first} → ${second}`).toBeLessThanOrEqual(2)
  return second
}

test('M1-143 按磁盘文本重载活动文档：文本已换 + 视图回到顶部', async ({ page }) => {
  const oldText = buildDoc('旧')
  const newText = buildDoc('新')

  await openApp(page)
  await requireBridge(page)

  // 键口径：虚拟表 path 与 openTab 的 pathHint 同一串（逐字，不折反斜杠）。
  await setSearchFiles(page, [{ path: RELOAD_PATH, text: oldText }])
  await openTab(page, TAB_NAME, oldText, RELOAD_PATH)
  await expect.poll(() => getMarkdown(page)).toBe(toLf(oldText))
  // 首建后的 measure／高亮／异步 widget 先沉淀，免得把首建抖动读成滚动位。
  await page.waitForTimeout(800)

  const scroller = page.locator('.cm-scroller')
  await expect(scroller).toHaveCount(1)

  // ① 前置：把视图滚下去。文档滚不动就是装置红——不可滚文档里「回到顶部」天然成立。
  const before = await scroller.evaluate((el) => {
    el.scrollTop = Math.floor(el.scrollHeight / 2)
    return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight }
  })
  expect(before.max, '装置红：旧文档撑不出可滚高度，① 前置不成立').toBeGreaterThan(2000)
  expect(before.top, '装置红：旧文档滚不下去，① 前置不成立').toBeGreaterThan(500)

  // ② 换文：虚拟表整张换成新版（同规模、逐字不同）。
  await setSearchFiles(page, [{ path: RELOAD_PATH, text: newText }])

  // ③ 返回 true：false ＝ 虚拟表没命中／没有活动文档，那样本用例什么都没测到。
  const reloaded = await reloadFromDisk(page)
  expect(reloaded, 'reloadFromDisk() 返回 false：虚拟表键没命中或没有活动文档').toBe(true)

  // ② 续：读回文本确已换（不是「重载了但仍是旧文」的假绿）。
  await expect.poll(() => getMarkdown(page)).toBe(toLf(newText))
  expect(await getMarkdown(page), '重载后仍是旧文：reload 没走到编辑器').not.toBe(toLf(oldText))

  // ④ 稳定后回顶部。先证新文档仍可滚——否则 scrollTop=0 可能只是夹取天花板。
  const afterMax = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight)
  expect(afterMax, '装置红：新文档撑不出可滚高度，④ 的 0 可能只是夹取产物').toBeGreaterThan(2000)
  const topAfter = await settledScrollTop(page)
  expect(topAfter, `重载后没回到顶部：scrollTop=${Math.round(topAfter)}`).toBeLessThanOrEqual(2)

  console.log(
    `M1-143 RELOAD READOUT ${JSON.stringify({
      scrollBefore: Math.round(before.top),
      scrollableBefore: Math.round(before.max),
      reloadReturned: reloaded,
      docLengthAfter: (await getMarkdown(page)).length,
      scrollableAfter: Math.round(afterMax),
      scrollAfter: Math.round(topAfter),
    })}`,
  )

  await assertNoPageError(page, 'M1-143 reload 回顶部')
})
