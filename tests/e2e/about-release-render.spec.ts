import { expect, test, type Page } from '@playwright/test'

import { compareVersionDesc, historyFor, notesFor, RELEASE_NOTES } from '../../apps/desktop/src/shared/release-notes'

import { assertNoPageError, openApp } from './bridge'

/**
 * 关于页渲染 e2e（0.30.0 候选①；补「格 2 全靠真机肉眼」的零覆盖窟窿）。
 *
 * 为什么必须在浏览器腿：关于页此前**一条 e2e 都没有**——`AboutDialog.test.tsx` 只喂 props
 * 测纯组件，测不到 `App.tsx` 的 `showAbout` 有没有真的把 notes／history 取到并渲染出来。
 * 2026-11-25 06:56 那份坏包正是 `notesFor('0.29.0')` 拿不到键 → 主区空白，而单测全绿。
 * 本文件补的就是「数据表 → 桥取版本 → 渲染」这条缝。
 *
 * **期望值不写死文案**：从产品数据表 `release-notes.ts` 现取（`notesFor`／`historyFor`）。
 * 写死字面的话，下一版一改文案这条 spec 就在出包窗口里必红，等于给批次埋雷；而
 * 「DOM 与数据表逐字一致」才是这里要钉的契约——数据表与 DOM 由两个不同的人写（文案归
 * Architect／Host，渲染归 App 侧），契约式断言仍能抓住「取到了但没渲染」「渲染丢条」
 * 「历史渗进主区」「顺序反了」这四类真回归。
 *
 * 版本号注入：浏览器腿没有 preload，`window.host.appInfo` 不存在，`showAbout` 会把版本置
 * null、主区不渲染（第 3 条对照腿钉这个）。这里用 `addInitScript` 在**产品代码启动前**注入
 * 一个只有 `appInfo.version` 的 host 桩——注入的是**版本号来源**，不是渲染结果；文案仍由
 * 产品数据表现算。桩里其他能力（files／shell／diag／appMenu…）一律不给，`window.host` 在场
 * 但各能力 undefined，与浏览器腿原有降级路径等价（`hasNativeFiles()` 仍 false）。
 *
 * 不在此文件：暗色下关于页浮起观感归真机格；dist 来源门归 `scripts/verify-dist-provenance.mjs`。
 */

/** 表里最新的那个键＝本 spec 的「当前版本」。升级版本号不用改本文件。 */
const CURRENT = Object.keys(RELEASE_NOTES).sort(compareVersionDesc)[0] ?? ''
const CURRENT_NOTES = notesFor(CURRENT)
const HISTORY = historyFor(CURRENT)

test.describe('关于页渲染（更新内容 → 历史折叠）', () => {
  // 数据表本身缺件时直接红在测试文件顶部，不要落到断言里变成「渲染坏了」的假象。
  test.beforeAll(() => {
    expect(CURRENT, 'RELEASE_NOTES 至少要有一个版本键').not.toBe('')
    expect(CURRENT_NOTES, `数据表里 ${CURRENT} 必须有条目`).not.toBeNull()
    expect(CURRENT_NOTES?.length ?? 0).toBeGreaterThan(0)
  })

  test('主区＝数据表当前版本条目逐字且顺序一致，历史折叠钮数字＝历史版数', async ({ page }) => {
    await openAbout(page, CURRENT)

    await expect(page.getByTestId('about-version')).toHaveText(`版本 ${CURRENT}`)

    const release = page.getByTestId('about-release')
    await expect(release).toBeVisible()
    await expect(release).toHaveAttribute('aria-label', `更新内容 ${CURRENT}`)

    // ① 条数＋逐字＋顺序：`toHaveText` 拿渲染后的可见文本，不是源码字符串比对。
    // 选择器必须钉「主区那份列表」：历史容器 `about-history` 就在同一个 region 内，
    // 里面每组历史版也各有一份 `.about__release-list`——用后代选择器会把历史条目一起数进来
    // （2026-11-25 第二窗实证：期望 3、实收 15＝3 当前＋3 版历史×4 条），所以走直接子选择器。
    const mainList = page.locator('[data-testid="about-release"] > .about__release-list')
    const items = mainList.locator('li.about__release-item')
    await expect(items).toHaveCount(CURRENT_NOTES?.length ?? 0)
    await expect(items).toHaveText([...(CURRENT_NOTES ?? [])])

    // 文案纪律（数据表头注释写着的）：单条非空、没有换行（换行＝源码串漏进渲染）。
    for (const note of CURRENT_NOTES ?? []) {
      expect(note.trim(), '条目不能是空串').not.toBe('')
      expect(note, '单条文案不能带换行').not.toContain('\n')
    }

    // ② 主区只显示当前版本：历史两版不得渗进主区。
    const mainText = (await mainList.innerText()).trim()
    for (const entry of HISTORY) {
      expect(mainText, `主区不该出现历史版本 ${entry.version}`).not.toContain(entry.version)
      for (const note of entry.notes) {
        expect(mainText, `主区不该出现 ${entry.version} 的条目`).not.toContain(note)
      }
    }

    // ③ 历史折叠钮：数字＝历史版数，默认收起；展开后按新→旧分组、每组条数与文案对表。
    const toggle = page.getByTestId('about-history-toggle')
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle.locator('.about__history-count')).toHaveText(String(HISTORY.length))

    const history = page.getByTestId('about-history')
    await expect(history).toBeHidden()

    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(history).toBeVisible()

    const entries = history.locator('.about__history-entry')
    await expect(entries).toHaveCount(HISTORY.length)
    for (const [index, entry] of HISTORY.entries()) {
      const block = entries.nth(index)
      await expect(block.locator('.about__history-version')).toHaveText(entry.version)
      const rows = block.locator('.about__release-list > li')
      await expect(rows).toHaveCount(entry.notes.length)
      if (entry.notes.length > 0) {
        await expect(rows).toHaveText([...entry.notes])
      }
    }

    // 历史里不得重复出现当前版本（`historyFor()` 的过滤口径，机制不是文案）。
    await expect(history).not.toContainText(`更新内容 ${CURRENT}`)
  })

  test('关窗再开，历史折叠自动回落收起（常驻挂载的复位口径）', async ({ page }) => {
    await openAbout(page, CURRENT)

    const toggle = page.getByTestId('about-history-toggle')
    await toggle.click()
    await expect(page.getByTestId('about-history')).toBeVisible()

    await page.getByTestId('about-close').click()
    await expect(page.getByTestId('about-dialog')).toBeHidden()

    await page.getByTestId('appmenu-trigger').click()
    await page.locator('[data-menu-id="help.about"]').click()
    await expect(page.getByTestId('about-dialog')).toBeVisible()
    await expect(page.getByTestId('about-history-toggle')).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByTestId('about-history')).toBeHidden()
  })

  test('对照腿：没有 appInfo 桩时主区不渲染（版本号唯一来源是运行时桥）', async ({ page }) => {
    // 这条红了说明版本号来源被改（例如渲染层内置版本或 import package.json）——
    // 那是关于页「运行时取值」这条机制的变更，必须回票面重裁，不许把本腿删掉了事。
    await openAbout(page, null)

    await expect(page.getByTestId('about-version')).toHaveText('版本 —')
    await expect(page.getByTestId('about-release')).toHaveCount(0)
    await expect(page.getByTestId('about-history-toggle')).toHaveCount(0)
  })
})

/**
 * 打开关于页。`version === null` 时不注入桩（对照腿）。
 * 注入必须发生在 `page.goto` 之前，所以桩先挂、再 `openApp`。
 */
async function openAbout(page: Page, version: string | null): Promise<void> {
  if (version !== null) {
    const injected = version
    // 契约是 `version(): Promise<string>`（`HostAppInfoBridge`），App.tsx 直接 `request.then`。
    // 桩若返回裸字符串，整页抛 `request.then is not a function`（2026-11-25 首跑两条红即此），
    // 属装置红、不是产品崩溃；桩必须与真实桥同形——异步给值。
    await page.addInitScript((value: string) => {
      ;(window as unknown as { host?: unknown }).host = {
        appInfo: { version: () => Promise.resolve(value) },
      }
    }, injected)
  }
  await openApp(page)
  await page.getByTestId('appmenu-trigger').click()
  await page.locator('[data-menu-id="help.about"]').click()
  await expect(page.getByTestId('about-dialog')).toBeVisible()
  await assertNoPageError(page, '打开关于页')
}
