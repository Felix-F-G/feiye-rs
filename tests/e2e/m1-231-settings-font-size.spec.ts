import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, loadMarkdown, openApp, reloadApp, requireBridge } from './bridge'

/**
 * M1-231 判据腿（票面验收①）：设置里的「正文字号」必须真的流到**正文**。
 *
 * 断言一律落在 `.cm-content` 上——**只读 `.cm-editor` 不算覆盖**：本缺陷的假绿正是
 * `settings.spec.ts:39-40` 只读外壳造成的（旧实现把字号写在 `.app` 的
 * `--editor-font-size`，只被 `.cm-editor` 消费；正文 `.cm-content` 恒读主题的
 * `--md-font-size`，于是「改字号」只改外壳行高，正文与版心纹丝不动）。
 *
 * 写入路径＝**设置面板控件**（`data-testid="font-size"`，与用户路径一致，settings.spec
 * 同款）。不用「直接改 CSS 变量」：变量是实现面，不是验收面；走控件才证明「设置值真的
 * 流到正文」。
 *
 * 期望值两种来源都断（1.4 起「一处钉 token、其余全相对」，Chief D-115 ①）：
 * ① 绝对量（票面口径）：默认皮 outlook 版心 = 正文字号 × 42.5em → 16px／680px、
 *    20px／850px、24px／1020px（24＝夹取上界，⑤ 例专测）；
 * ② 相对量：版心 = 当场读到的 `.cm-content` 字号 × `--editor-measure` 解析值（42.5em）——
 *    证明版心仍由 token 决定（写死 px 或用外壳字号算，都会在这条上红）。
 * 全文件只有一处钉 token 字面（`expectMeasure` 里那条 `42.5em`）：按皮换倍数只改那一处，
 * 绝对量与相对量都由它现算。
 *
 * **已知缺口（本文件不假装覆盖）**：迁移横幅 `settings-warning` 只在 Electron 路径出现。
 * 浏览器模式的 settings runtime 把 `diagnose()` 硬编码成 `'ok'`
 * （`apps/desktop/src/renderer/src/settings/settings-runtime.ts` 非 bridge 分支），且
 * 浏览器后端不回写迁移结果（`local-settings.ts` → `createSettingsStore` 只读不写；
 * 回写在 `packages/host/src/settings-file.ts:50-57`，由 `app-data.test.ts` 单测钉）。
 * 所以「横幅出现／只出一次」与「迁移立刻落盘」归 Electron 单测＋真机手检；本文件只证
 * 解析期迁移的用户可见结果（正文 16px／版心 680px）与「下一次设置落盘写的是 16 不是 15」。
 */

const CONTENT = '.cm-content'
const STORAGE_KEY = 'hehymd:settings:v1'

const panel = (page: Page) => page.getByTestId('settings-panel')

interface Box {
  /** `.cm-content` 自身 computed font-size（正文真实字号）。 */
  fontSize: number
  /** 版心 max-width 的 computed 解析值（em 已折算成 px）。 */
  maxWidth: number
  /** 版心 rect 宽（与 maxWidth 同量面，用来报读数）。 */
  width: number
  /** `--editor-measure` 的 computed 值（token 原样，如 `42.5em`）。 */
  measureToken: string
  /** 正文可用宽＝`.cm-scroller` clientWidth − `.cm-content` 左右 padding（版心最多能占多宽）。 */
  availableWidth: number
  /** `.cm-scroller` clientWidth 原值（读数用）。 */
  scrollerClientWidth: number
  /** `.cm-content` computed 左右 padding 之和（读数用）。 */
  contentPaddingInline: number
}

function box(page: Page): Promise<Box> {
  return page.evaluate((contentSel) => {
    const content = document.querySelector(contentSel) as HTMLElement | null
    if (content === null) throw new Error('编辑器未挂载（缺 .cm-content）')
    const scroller = document.querySelector('.cm-scroller') as HTMLElement | null
    if (scroller === null) throw new Error('编辑器滚动面缺席（缺 .cm-scroller）')
    const style = getComputedStyle(content)
    const padLeft = Number.parseFloat(style.paddingLeft)
    const padRight = Number.parseFloat(style.paddingRight)
    return {
      fontSize: Number.parseFloat(style.fontSize),
      maxWidth: Number.parseFloat(style.maxWidth),
      width: content.getBoundingClientRect().width,
      measureToken: style.getPropertyValue('--editor-measure').trim(),
      availableWidth: scroller.clientWidth - padLeft - padRight,
      scrollerClientWidth: scroller.clientWidth,
      contentPaddingInline: padLeft + padRight,
    }
  }, CONTENT)
}

async function openSettings(page: Page): Promise<void> {
  await page.getByTestId('open-settings').click()
  await expect(panel(page)).toBeVisible()
}

async function stored(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate((key) => {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
  }, STORAGE_KEY)
}

/**
 * 在应用启动前预置 localStorage（等价「上个版本留下的设置文件」）。
 *
 * **只预置首启**：`addInitScript` 每次导航都会跑，reload 腿若让它再写一遍旧文件，
 * 就把「迁移后落盘的 v3」当场擦回 v2——量到的会是装置，不是产品。
 * 用 sessionStorage 做一次性守卫（同标签页跨 reload 保留）。
 */
async function presetSettings(page: Page, json: string): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (window.sessionStorage.getItem('m1-231-preset-done') !== null) return
      window.localStorage.setItem(key, value)
      window.sessionStorage.setItem('m1-231-preset-done', '1')
    },
    [STORAGE_KEY, json] as const,
  )
}

/** 等正文 computed 字号真的落到期望（设置更新走 React state，不是同步生效）。 */
async function expectFontSize(page: Page, expected: number): Promise<void> {
  await expect.poll(async () => (await box(page)).fontSize).toBeCloseTo(expected, 1)
}

/**
 * 版心读数三条一起断：绝对量、相对量（字号 × token）、rect 宽＝min(max-width, 正文可用宽)。
 *
 * 入参是**期望正文字号**（1.4 起不再传死像素）：绝对量 = 该字号 × 上面钉住的 token 字面，
 * 相对量 = 当场字号 × 当场 token。理由见 Chief D-115 ①：钉一处 token，其余全现算，
 * 下次按皮换倍数只改这一处，不必再逐个调用点改像素。
 */
async function expectMeasure(page: Page, expectedFontSize: number): Promise<Box> {
  const read = await box(page)
  // ⚠ 本文件唯一钉死的 token 字面：默认皮 outlook（data-style 缺省即邮件向），
  // 42.5em × 16px = 680px。按皮换倍数只改这一处。
  expect(read.measureToken, '版心 token 被改过（默认皮 outlook 应恒为 42.5em）').toBe('42.5em')
  const expectedPx = expectedFontSize * Number.parseFloat(read.measureToken)
  expect(
    Math.abs(read.maxWidth - expectedPx),
    `版心 computed max-width=${read.maxWidth}px，期望 ${expectedPx}px（字号 ${expectedFontSize}px × ${read.measureToken}）`,
  ).toBeLessThanOrEqual(0.5)
  // 相对腿：期望值由当场字号 × token 算出，证明 42.5em 仍在起作用（写死 px 会红）
  const relative = read.fontSize * Number.parseFloat(read.measureToken)
  expect(
    Math.abs(read.maxWidth - relative),
    `版心 ${read.maxWidth}px ≠ 字号 ${read.fontSize}px × ${read.measureToken} = ${relative}px`,
  ).toBeLessThanOrEqual(0.5)
  // 版心 rect 宽＝min(max-width, 正文可用宽)：卡片风（默认 outlook）正文卡内衬
  // 上 44／左右 48／下 96 把可用宽压到窗口给的那点，字号一大列就被窗口压窄——
  // 这是几何面，不是 token 错。可用宽按现场 DOM 算（scroller clientWidth 减
  // `.cm-content` 左右 padding），不写死 996；窗口足够宽时 min 取 max-width，
  // 这条与「同量面」等价，收窄时才区分得开。
  const expectedWidth = Math.min(read.maxWidth, read.availableWidth)
  expect(
    Math.abs(read.width - expectedWidth),
    `版心 rect 宽 ${read.width}px，期望 min(max-width ${read.maxWidth}px, 可用宽 ${read.availableWidth}px) = ${expectedWidth}px`,
  ).toBeLessThanOrEqual(0.5)
  // 读数进跑批日志（workers=4 并行，带用例名才认得出是哪条腿）
  console.log(
    `[M1-231-READOUT] ${test.info().title} :: 正文=${read.fontSize}px 版心max-width=${read.maxWidth}px rect=${read.width}px min=${expectedWidth}px 可用宽=${read.availableWidth}px（scroller clientWidth=${read.scrollerClientWidth}px − content paddingInline=${read.contentPaddingInline}px） token=${read.measureToken}`,
  )
  return read
}

test.describe('M1-231 正文字号接到正文', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, '# 标题\n\n正文一行用来量正文与版心的宽度。\n', 'm1-231-font-size.md')
  })

  test('① 默认态：正文 16px、版心 680px（16 × 42.5em；断言落 .cm-content，不是 .cm-editor）', async ({
    page,
  }) => {
    await expectFontSize(page, 16)
    const read = await expectMeasure(page, 16)
    // 反证「只改了外壳」：外壳字号与正文同值时也可能全绿，所以正文系数值必须由本用例钉住
    expect(read.fontSize, '默认正文 computed font-size').toBeCloseTo(16, 1)

    await assertNoPageError(page, '① 量默认态正文与版心')
  })

  test('② 经设置面板改 20px：正文 20px、版心 850px（20 × 42.5em；用户路径，设置值真的流到正文）', async ({
    page,
  }) => {
    await openSettings(page)
    await page.getByTestId('font-size').fill('20')
    await expectFontSize(page, 20)
    const read = await expectMeasure(page, 20)

    // 值真的落了盘，且正文真的跟着变——两条一起才拦得住「值存了、链没接上」（本票缺陷形态）
    expect((await stored(page)).editor).toMatchObject({ fontSize: 20 })
    expect(read.fontSize, '改 20px 后正文 computed font-size').toBeCloseTo(20, 1)

    await assertNoPageError(page, '② 经设置面板改 20px')
  })

  test('③ 持久化：改 20px 后 reload 仍 20px／850px（旧 reload 例只盯外壳，这里补正文腿）', async ({
    page,
  }) => {
    await openSettings(page)
    await page.getByTestId('font-size').fill('20')
    await expectFontSize(page, 20)

    await reloadApp(page)
    await requireBridge(page)
    await expectFontSize(page, 20)
    await expectMeasure(page, 20)
    expect((await stored(page)).editor).toMatchObject({ fontSize: 20 })

    await assertNoPageError(page, '③ reload 后量正文与版心')
  })

  test('④ v2 旧文件（fontSize:15）迁移：正文 16px／680px，且下一次落盘写 16 不是 15', async ({
    page,
  }) => {
    // v2 形状＝上个版本的落盘形状（与 packages/host 的 DEFAULT_SETTINGS 同形，version: 2）。
    // 里面那个 15 只对 `.cm-editor` 生效过，正文从来是 16px；M1-231 按 16 读，否则升级装机
    // 正文会从 16 掉到 15、版心 680→637.5。
    const v2 = JSON.stringify({
      version: 2,
      sidebar: { width: 260, collapsed: false },
      theme: 'light',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 15 },
    })
    await presetSettings(page, v2)
    await openApp(page)
    await requireBridge(page)

    await expectFontSize(page, 16)
    await expectMeasure(page, 16)
    // 浏览器后端语义：迁移只在解析期（Electron 路径才回写文件，见 settings-file.ts:50-57），
    // 所以此刻原始字节仍是 v2。若这条变红＝Host 改了浏览器后端语义，请同步本文件与票面。
    expect((await stored(page)).version, '浏览器后端：迁移不回写原始字节').toBe(2)

    // 触发一次真实设置写入：写出去的必须是迁移后的 16（不是旧文件里的 15），版本升到 v3。
    await openSettings(page)
    await page.getByTestId('theme-dark').click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    const written = await stored(page)
    expect(written.version, '一次设置写入后落盘版本').toBe(3)
    expect(written.editor, '写入的正文号应是迁移后的 16').toMatchObject({ fontSize: 16 })

    // reload：v3＋16 原样保留（预置已停手），正文与版心不回落
    await reloadApp(page)
    await requireBridge(page)
    await expectFontSize(page, 16)
    await expectMeasure(page, 16)
    expect((await stored(page)).version, 'reload 后仍是迁移后落盘的 v3').toBe(3)
    expect((await stored(page)).editor, 'v3 文件里的正文号').toMatchObject({ fontSize: 16 })

    await assertNoPageError(page, '④ v2 迁移与落盘')
  })

  test('⑤ 24px（夹取上界）：经设置面板设 24 ⇒ 正文 24px／版心 1020px，reload 后仍 24／1020', async ({
    page,
  }) => {
    // 24 是夹取上界（`packages/host/src/settings.ts` 的 `MAX_EDITOR_FONT_SIZE`，区间 12–24）：
    // **只有从用户路径写边界值才会真的撞上 `clampEditorFontSize`**。`m1-229` 的 24 档是在
    // `:root` 上覆写 `--md-font-size` 造出来的——装置造值，既不经过设置面板也不经过 clamp，
    // 缺口就在这里（#W72 ②）。
    await openSettings(page)
    await page.getByTestId('font-size').fill('24')
    await expectFontSize(page, 24)
    const read = await expectMeasure(page, 24)
    // 边界值不许被夹成 23／25，也不许只改外壳：落盘值与正文计算字号同值
    expect((await stored(page)).editor).toMatchObject({ fontSize: 24 })
    expect(read.fontSize, '设 24px 后正文 computed font-size').toBeCloseTo(24, 1)

    // 上界也要持久化（reload 走的是落盘值 → 设置 → 根内联变量 → 正文这条链）
    await reloadApp(page)
    await requireBridge(page)
    await expectFontSize(page, 24)
    await expectMeasure(page, 24)
    expect((await stored(page)).editor, 'reload 后落盘的正文号仍是 24').toMatchObject({
      fontSize: 24,
    })

    await assertNoPageError(page, '⑤ 24px 夹取上界与 reload')
  })
})
