import { expect, test, type Page } from '@playwright/test'
import {
  answerCloseConfirm,
  armSaveFailure,
  editorText,
  getCloseConfirmState,
  getMarkdown,
  getTabs,
  openApp,
  openCloseConfirm,
  requireBridge,
  requireCloseConfirmBridge,
  restoreSaveFailure,
} from './bridge'

/**
 * M1-152：关窗未保存确认框自绘——L2 浏览器腿（7 格）。
 *
 * 唯一口径源：`docs/parity/m1-152-close-confirm-criteria.md` §2（Chief 2026-11-22
 * 核准）。本文件只翻译该表，不改语义；三层分立——L2 绿**不等于**窗口关闭验证，
 * 窗口真关与第二个 close 不叠加在 L3（判据红线：L3 未回最高 ready-for-human）。
 *
 * 装置三条硬约束（判据 §2 装置前置＋§5⑤）：
 * 1. 浏览器腿没有主进程、收不到 `host:close:prompt`，弹窗一律由 `?e2e=1` 桥组
 *    `closeConfirm.open()` 直接拉起——本文件的绿不许绑在 App.tsx 的 close 事件上。
 * 2. 每格都在「本来能用」的路径上跑：真脏标签靠真打字造（`open` 的 `unsaved` 只是
 *    文案计数，序列永远按真脏标签现算——假脏会让 `save-all` 跑空序列、绿是假的）。
 * 3. 保存失败注入复用既有 `saveFailure` 组（不新增 seam）；`saveDelayMs` 只为把
 *    `saving` 帧停住取断言，生产无此洞。
 */

const DOC = '# 关窗确认\n\n正文第一段。\n'
const TAB_NAME = 'm1-152-a.md'
const TAB_PATH = 'C:/e2e/m1-152-a.md'
const MSG = '磁盘只读（M1-152 注入）'

test.describe('M1-152: 关窗确认弹窗（L2 浏览器腿）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await requireCloseConfirmBridge(page)
  })

  test.afterEach(async ({ page }) => {
    await restoreSaveFailure(page)
  })

  test('L2-1 经桥拉起：prompt 态 + 三按钮文案与顺序', async ({ page }) => {
    await openCloseConfirm(page, { unsaved: 2 })

    const card = page.getByTestId('close-confirm')
    await expect(card).toBeVisible()
    await expect(card).toHaveAttribute('data-mode', 'prompt')
    // alertdialog 语义（不靠点外部关闭的前提是它是 alertdialog，Chief 决定）
    await expect(card).toHaveAttribute('role', 'alertdialog')
    await expect(card).toHaveAttribute('aria-modal', 'true')
    await expect(card).toHaveAttribute('aria-labelledby', 'close-confirm-title')

    // 文案与顺序＝取消／不保存，直接关闭／全部保存并关闭（锋哥 2026-11-22 定稿）
    const labels = await page.locator('[data-testid="close-confirm"] button').allTextContents()
    expect(labels.map((label) => label.trim())).toEqual([
      '取消',
      '不保存，直接关闭',
      '全部保存并关闭',
    ])

    // 桥的状态机与 DOM 同源（`unsaved` 是文案计数，此处原样回读）
    const state = await getCloseConfirmState(page)
    expect(state.mode).toBe('prompt')
    expect(state.unsaved).toBe(2)
    expect(state.saveRuns).toBe(0)
  })

  test('L2-2 默认焦点在主按钮；危险色只在「不保存，直接关闭」', async ({ page }) => {
    await openCloseConfirm(page, { unsaved: 1 })

    await expect(
      page.getByTestId('close-confirm-save-all'),
      '默认焦点必须在非破坏性动作（全部保存并关闭）上',
    ).toBeFocused()
    await expect(page.getByTestId('close-confirm-cancel')).not.toBeFocused()

    // 危险色只给 discard：主按钮背景取 --shell-accent，取消键是普通前景色
    const { danger, accent, discard, cancel, saveAll } = await page.evaluate(() => {
      const read = (testId: string): { color: string; background: string } => {
        const el = document.querySelector(`[data-testid="${testId}"]`)
        if (!el) throw new Error(`按钮缺失：${testId}`)
        const cs = getComputedStyle(el)
        return { color: cs.color, background: cs.backgroundColor }
      }
      const probe = document.createElement('span')
      document.body.appendChild(probe)
      const token = (name: string, prop: 'color' | 'background-color'): string => {
        probe.style.setProperty(prop, `var(${name})`)
        const value = getComputedStyle(probe).getPropertyValue(prop)
        probe.style.removeProperty(prop)
        return value
      }
      const danger = token('--md-danger', 'color')
      const accent = token('--shell-accent', 'background-color')
      probe.remove()
      const result = {
        danger,
        accent,
        discard: read('close-confirm-discard'),
        cancel: read('close-confirm-cancel'),
        saveAll: read('close-confirm-save-all'),
      }
      return result
    })

    expect(discard.color, '危险色必须取 --md-danger token').toBe(danger)
    expect(saveAll.background, '主按钮背景必须取 --shell-accent token').toBe(accent)
    expect(cancel.color, '取消键不该用危险色').not.toBe(danger)
    expect(discard.background, '危险动作不做实心红（压权重）').not.toBe(accent)
  })

  test('L2-3 Esc＝取消：弹窗消失、脏状态一个不丢', async ({ page }) => {
    await seedDirtyTab(page)
    const before = await getMarkdown(page)

    await openCloseConfirm(page, { unsaved: 1 })
    await expect(page.getByTestId('close-confirm')).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('close-confirm'), 'Esc 等价取消：弹窗收起').toHaveCount(0)

    // 脏状态不变：标签仍脏、文本一字未少（取消不是「保存」也不是「丢弃」）
    const tabs = await getTabs(page)
    expect(tabs.find((tab) => tab.name === TAB_NAME)?.dirty).toBe(true)
    expect(await getMarkdown(page)).toBe(before)

    const state = await getCloseConfirmState(page)
    expect(state.mode, '收起后 mode 回 idle').toBe('idle')
    expect(state.saveRuns, 'Esc 没跑保存序列').toBe(0)
  })

  test('L2-4 失败态：点名文件与原因、按钮退化取消／重试、重试可再存一遍', async ({ page }) => {
    await seedDirtyTab(page)
    await armSaveFailure(page, 'once', MSG)
    await openCloseConfirm(page, { unsaved: 1 })

    await page.getByTestId('close-confirm-save-all').click()

    const card = page.getByTestId('close-confirm')
    await expect(card, '保存失败必须停在失败态，不许关窗').toHaveAttribute('data-mode', 'failed')
    await expect(page.getByTestId('close-confirm-failures')).toBeVisible()

    const failure = page.getByTestId('close-confirm-failure')
    await expect(failure).toHaveCount(1)
    await expect(failure, '失败行必须点名哪个文件').toHaveAttribute('data-file', TAB_NAME)
    await expect(failure, '失败行必须带原因原文').toContainText(MSG)

    // 按钮退化：没有「全部保存并关闭」可点，只剩取消／重试
    await expect(page.getByTestId('close-confirm-save-all')).toHaveCount(0)
    await expect(page.getByTestId('close-confirm-discard')).toHaveCount(0)
    await expect(page.getByTestId('close-confirm-retry')).toBeVisible()
    await expect(page.getByTestId('close-confirm-cancel')).toBeVisible()
    await expect(page.getByTestId('close-confirm-retry'), '失败态焦点跟到重试').toBeFocused()

    const failed = await getCloseConfirmState(page)
    expect(failed.mode).toBe('failed')
    expect(failed.saveRuns, '失败也算跑过一次序列').toBe(1)
    expect(failed.failures[0]?.file).toBe(TAB_NAME)

    // 失败后窗口不动：标签仍脏、文本仍在（红线第 1／3 条）
    const tabs = await getTabs(page)
    expect(tabs.find((tab) => tab.name === TAB_NAME)?.dirty).toBe(true)

    // 重试＝同一条序列再跑一遍（fault 已被 once 消费 → 这次真的存上了）
    await page.getByTestId('close-confirm-retry').click()
    await expect(card, '全部成功后才收起弹窗').toHaveCount(0)

    const retried = await getCloseConfirmState(page)
    expect(retried.mode).toBe('idle')
    expect(retried.saveRuns, '重试是第二次启动序列').toBe(2)
    const after = await getTabs(page)
    expect(after.find((tab) => tab.name === TAB_NAME)?.dirty, '存完脏态清零').toBe(false)
  })

  test('L2-5 saving 帧：三键 disabled、连点不叠加（saveRuns 仍 1）', async ({ page }) => {
    await seedDirtyTab(page)
    // 每文件延迟一次（Host 口径）：只为把 saving 帧停住，序列本身仍是真保存
    await openCloseConfirm(page, { unsaved: 1, saveDelayMs: 900 })

    await page.getByTestId('close-confirm-save-all').click()

    const card = page.getByTestId('close-confirm')
    await expect(card).toHaveAttribute('data-mode', 'saving')
    await expect(card, 'saving 必须有 aria-busy').toHaveAttribute('aria-busy', 'true')

    const keys = ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all']
    for (const testId of keys) {
      await expect(page.getByTestId(testId), `saving 期间 ${testId} 必须 disabled`).toBeDisabled()
    }

    // 真点坐标（disabled 元素吞掉 click，最接近真人连点）
    for (const testId of keys) {
      const box = await page.getByTestId(testId).boundingBox()
      if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    }
    // 另一条入口（桥口与按钮同一条路径）也不许开第二条序列
    await answerCloseConfirm(page, 'save-all')
    await answerCloseConfirm(page, 'save-all')

    await expect(card, 'saving 期间连点不该把弹窗点掉').toHaveAttribute('data-mode', 'saving')
    expect((await getCloseConfirmState(page)).saveRuns, '连点只跑一条序列').toBe(1)

    // 序列跑完：全部成功才收起（dismiss 保留 saveRuns 供读）
    await expect(card).toHaveCount(0)
    const done = await getCloseConfirmState(page)
    expect(done.mode).toBe('idle')
    expect(done.saveRuns).toBe(1)

    const tabs = await getTabs(page)
    expect(tabs.find((tab) => tab.name === TAB_NAME)?.dirty, '真保存生效：脏态清零').toBe(false)
    expect(await getMarkdown(page), '保存不改文本').toContain('M1-152-DIRTY')
  })

  test('L2-6 遮罩：点遮罩弹窗仍在、覆盖编辑区、不改变窗口尺寸', async ({ page }) => {
    const viewportBefore = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }))

    await openCloseConfirm(page, { unsaved: 1 })

    const scrim = page.getByTestId('close-confirm-scrim')
    await expect(scrim).toBeVisible()

    // 遮罩铺满视口、在应用根之上（z-index 40 ＞ 设置面板 20）
    const geometry = await page.evaluate(() => {
      const scrimEl = document.querySelector('[data-testid="close-confirm-scrim"]')
      const cardEl = document.querySelector('[data-testid="close-confirm"]')
      if (!scrimEl || !cardEl) throw new Error('遮罩或卡片缺失')
      const scrimBox = scrimEl.getBoundingClientRect()
      const cardBox = cardEl.getBoundingClientRect()
      return {
        scrim: { top: scrimBox.top, left: scrimBox.left, width: scrimBox.width, height: scrimBox.height },
        cardInsideScrim:
          cardBox.top >= scrimBox.top &&
          cardBox.left >= scrimBox.left &&
          cardBox.right <= scrimBox.right &&
          cardBox.bottom <= scrimBox.bottom,
        scrimPosition: getComputedStyle(scrimEl).position,
        scrimZ: Number(getComputedStyle(scrimEl).zIndex),
        cardZ: Number(getComputedStyle(cardEl).zIndex || 0),
      }
    })
    expect(geometry.scrimPosition).toBe('fixed')
    expect(geometry.scrim.width).toBe(viewportBefore.width)
    expect(geometry.scrim.height).toBe(viewportBefore.height)
    expect(geometry.cardInsideScrim, '卡片在遮罩内（居中）').toBe(true)
    expect(geometry.scrimZ).toBeGreaterThan(20)

    // 点遮罩（角落，避开卡片）＝无动作：alertdialog 不靠点外部关闭
    await page.mouse.click(geometry.scrim.left + 5, geometry.scrim.top + 5)
    await expect(page.getByTestId('close-confirm'), '点遮罩后弹窗必须仍在').toBeVisible()
    expect((await getCloseConfirmState(page)).mode).toBe('prompt')

    const viewportAfter = await page.evaluate(() => ({
      width: window.innerWidth,
      height: window.innerHeight,
    }))
    expect(viewportAfter).toEqual(viewportBefore)
  })

  test('L2-7 与主界面同源：字体／圆角／背景／阴影取同一批 token（不是原生框）', async ({
    page,
  }) => {
    await openCloseConfirm(page, { unsaved: 1 })

    // 装置同步（run 17 60s 超时红因）：桥 `open()` 只是 setState；弹窗的「默认焦点」与
    // 「Esc 取消」监听都在 passive effect 里。不先等它们落定就按 Esc，按键会落空 → 弹窗不关 →
    // 遮罩盖住 `open-settings` → click 等到 60s 超时。等主按钮获焦（与 keydown 监听同一批
    // effect，同 L2-2 口径）再取样式/按 Esc；Esc 后等弹窗消失再点设置。断言一字未改。
    const dialog = page.getByTestId('close-confirm')
    await expect(dialog, '弹窗必须先挂载').toBeVisible()
    await expect(
      page.getByTestId('close-confirm-save-all'),
      'effect 落定（默认焦点在主按钮）',
    ).toBeFocused()

    const dialogStyle = await computedStyleOf(page, '[data-testid="close-confirm"]')
    // Esc 收起后开设置面板对照（同一批 token 的既有消费者）
    await page.keyboard.press('Escape')
    await expect(dialog, 'Esc 收起后弹窗消失（否则遮罩会盖住设置按钮）').toHaveCount(0)
    await page.getByTestId('open-settings').click()
    const settingsStyle = await computedStyleOf(page, '[data-testid="settings-panel"]')

    for (const prop of ['borderTopLeftRadius', 'backgroundColor', 'boxShadow', 'fontFamily', 'fontSize']) {
      expect(
        dialogStyle[prop],
        `${prop} 必须与设置面板同源（同一 token），弹窗不许自带一套视觉`,
      ).toBe(settingsStyle[prop])
    }
    // 自绘实证：原生框没有 DOM，取不到 testid；这里能读到同一批 token 的卡片即自绘
    expect(dialogStyle.borderTopLeftRadius).not.toBe('0px')
  })
})

/**
 * 判据 §4 第 5 条：生产路径不挂测试桥（Chief 2026-11-22 明令「光写注释不算」）。
 *
 * 分岔点是 `isE2E()`（`?e2e=1`）。容器腿跑 Vite dev server，与 prod bundle 用同一处
 * 守卫，所以本格能机读钉住产品侧守卫成立；prod bundle 的装配面另有批次门禁与 L3
 * 真机腿，本格不冒充那一层。
 */
test.describe('M1-152: 不变量⑤ 生产路径不挂 closeConfirm 桥', () => {
  test('L2-8 不带 ?e2e=1 取不到 closeConfirm、弹窗一帧不出；带 ?e2e=1 对照取反', async ({
    page,
  }) => {
    const pageErrorsList: string[] = []
    page.on('pageerror', (error) => pageErrorsList.push(error.message))

    // A 腿：生产入口——不带 ?e2e=1
    await page.goto('/')
    await expect
      .poll(
        () => page.evaluate(() => document.getElementById('root')?.innerHTML.trim().length ?? 0),
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0)
    const prod = await page.evaluate(() => ({
      bridge: typeof window.__mdstudioTest,
      closeConfirm: typeof window.__mdstudioTest?.closeConfirm,
      dialogNodes: document.querySelectorAll('[data-testid="close-confirm"]').length,
    }))
    expect(prod.bridge, '生产入口整个测试桥都不许挂').toBe('undefined')
    expect(prod.closeConfirm, '§4 第 5 条：closeConfirm 生产路径必须取不到').toBe('undefined')
    expect(prod.dialogNodes).toBe(0)
    // 「host:close:prompt 首帧不出现」的渲染层可观察面：等一个可观察窗，弹窗仍为 0
    await page.waitForTimeout(300)
    expect(await page.locator('[data-testid="close-confirm"]').count()).toBe(0)
    expect(pageErrorsList).toEqual([])

    // B 腿（对照）：同一页面带 ?e2e=1，桥组三个入口必须在
    await page.goto('/?e2e=1')
    await expect
      .poll(() => page.evaluate(() => typeof window.__mdstudioTest?.closeConfirm?.open), {
        timeout: 15_000,
      })
      .toBe('function')
    expect(await page.evaluate(() => typeof window.__mdstudioTest?.closeConfirm?.state)).toBe(
      'function',
    )
    expect(await page.evaluate(() => typeof window.__mdstudioTest?.closeConfirm?.answer)).toBe(
      'function',
    )
    expect(pageErrorsList).toEqual([])
  })
})

/** 造真脏标签：打开带路径的标签 → 真打字（`open({unsaved})` 只是文案，序列按真脏现算）。 */
async function seedDirtyTab(page: Page): Promise<void> {
  await openTabWithPath(page)
  await editorText(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type('M1-152-DIRTY')
  await expect
    .poll(async () => (await getTabs(page)).find((tab) => tab.name === TAB_NAME)?.dirty ?? false)
    .toBe(true)
}

/** `loadMarkdown` 只换活动文档文本（不造脏），带路径的标签用 `openTab`＋激活。 */
async function openTabWithPath(page: Page): Promise<void> {
  await page.evaluate(
    ([name, text, path]) => window.__mdstudioTest?.openTab(name, text, path),
    [TAB_NAME, DOC, TAB_PATH] as const,
  )
  await expect
    .poll(async () => (await getTabs(page)).some((tab) => tab.name === TAB_NAME))
    .toBe(true)
  await page.evaluate((name) => window.__mdstudioTest?.activateTab(name), TAB_NAME)
  await expect
    .poll(async () => (await getTabs(page)).find((tab) => tab.name === TAB_NAME)?.active ?? false)
    .toBe(true)
  await expect.poll(() => getMarkdown(page)).toBe(DOC)
}

async function computedStyleOf(
  page: Page,
  selector: string,
): Promise<Record<string, string>> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) throw new Error(`元素缺失：${sel}`)
    const cs = getComputedStyle(el)
    return {
      borderTopLeftRadius: cs.borderTopLeftRadius,
      backgroundColor: cs.backgroundColor,
      boxShadow: cs.boxShadow,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
    }
  }, selector)
}
