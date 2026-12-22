import { expect, test, type Page } from '@playwright/test'

import { assertNoPageError, openApp, requireBridge } from './bridge'

/**
 * M1-202 条 1（唯一 P1）判据腿：**满内容设置面板不得越窗**，底边控件必须点得到。
 *
 * 缺陷形态（`ce0efd1d` 之前的 `styles.css`）：面板顶距写死 84px（标题行 40 ＋ 命令栏 40 ＋ 间隙 4），
 * `max-height: calc(100% - 60px)`——两段像素各自成家，于是满内容时
 * `面板底边 ＝ 84 + (H − 60) ＝ H + 24`，**恒越窗 24px**，底部控件被视口裁掉、点不到。
 * 修法（`ce0efd1d`）把顶距提成单源 `--settings-top`，`max-height` 由它反算
 * （`calc(100% - var(--settings-top) - 16px)`），底边距视口底恒 16px。**旧算式只写在这条注释里，
 * 不跑旧树**（判据只看现行树的读数；旧值是缺陷说明，不是断言）。
 *
 * 本腿断三件，全部取 computed／rect，**不写死像素档**：
 * ① 顶距三源一致：`--settings-top` 解析值 ＝ 标题行高 ＋ 命令栏高 ＋ 4 ＝ 面板实际 `rect.top`。
 *    断言里不出现 `84`——高度常量哪天从 40 改成别的，这条腿应当跟着绿而不是红。
 * ② 底边距视口底 **16px（容差 ±1）**：满内容时面板被 `max-height` 卡住，所以 gap 有上下界
 *    （只断下界会被「内容刚好短」蒙过去；上界把「max-height 真的参与」一起钉住）。
 * ③ 滚到底后**最后一个控件完整落在面板可视区内**（`rect` 不被面板边框/视口裁切）。
 *
 * **为什么注入 filler**：真实面板只有三组控件（浏览器腿还没有 Electron 的版本行），自然高度
 * 约 400px，在 860 档撑不满、造不出「满内容」形态——不撑满时 max-height 根本不参与，gap 会
 * 是十几倍 16px，断言看着绿其实没量到缺陷面。filler 是**测试侧 DOM 注入**（`flex:0 0 auto` 的
 * 高块，插在 `.settings__foot` 之前，让真实最后一个控件仍在末尾），**不碰产品码**：注入后先断
 * `scrollHeight > clientHeight`，注入没生效就红，不会静默退化成假绿。
 *
 * 两档窗高＝`BrowserWindow` 口径：860（常用）与 480（`minHeight` 下限；480 档下
 * `--settings-top 84 + 16` 只剩 380px 面板高，是最容易越窗的一档）。
 */

const PANEL = '[data-testid="settings-panel"]'

const VIEW_WIDTH = 1280

/** `.settings` 的 `--settings-top` 里的弹出间隙（`styles.css` 那段注释口径：标题行＋命令栏＋4px）。 */
const POP_GAP = 4
/** 判据口径：面板底边距视口底 16px，容差 ±1（`ce0efd1d` 的 `max-height` 反算值）。 */
const BOTTOM_GAP = 16
const TOLERANCE = 1

interface PanelReadout {
  /** 摆进去的窗高（装置自证用：量到的 innerHeight 必须等于它）。 */
  requestedHeight: number
  viewportHeight: number
  /** `--settings-top` 在 `.settings` 作用域内的解析值（px）。 */
  settingsTop: number
  titlebarHeight: number
  commandbarHeight: number
  panelTop: number
  panelBottom: number
  panelHeight: number
  /** computed `max-height` 原样串（`calc(100% - var(--settings-top) - 16px)`，浏览器不求值成 px；
   * 只进读数、不参与断言——机制面由 panelHeight／gapBottom 两条读数间接证）。 */
  maxHeightRaw: string
  /** 视口底 − 面板底边；正数＝面板在窗内。 */
  gapBottom: number
  scrollHeight: number
  clientHeight: number
  /** 滚到底后 `scrollTop + clientHeight` 与 `scrollHeight` 的差（≤1 视为到底）。 */
  scrollSlack: number
  /** 面板可视区（border 内侧）的上下边。 */
  viewTop: number
  viewBottom: number
  /** 最后一个真实控件（`.settings__foot`）的 rect。 */
  footTop: number
  footBottom: number
  footFullyVisible: boolean
}

/**
 * 摆窗高 → 开面板 → 撑满 → 量几何。全部在一个 `page.evaluate` 里做完：
 * React 若在测量中途重渲染会把注入的 filler 摘掉，一次 evaluate 内不会给这个窗口。
 */
async function measurePanel(page: Page, height: number): Promise<PanelReadout> {
  await page.setViewportSize({ width: VIEW_WIDTH, height })
  await page.getByTestId('open-settings').click()
  await expect(page.getByTestId('settings-panel')).toBeVisible()

  return page.evaluate(
    ([panelSel, requestedHeight]) => {
      const panel = document.querySelector(panelSel as string) as HTMLElement | null
      if (panel === null) throw new Error('设置面板未挂载（缺 [data-testid="settings-panel"]）')

      const titlebar = document.querySelector('.app__bar') as HTMLElement | null
      const commandbar = document.querySelector('.app__commandbar') as HTMLElement | null
      if (titlebar === null || commandbar === null) {
        throw new Error('外壳三层缺失（.app__bar / .app__commandbar）')
      }

      // ① `--settings-top` 解析值：自定义属性定义在 `.settings` 上，探针必须挂进面板作用域；
      //    直接读 computed custom property 只会拿到未求值的 `calc(...)` 串，不能当 px 用。
      const probe = document.createElement('div')
      probe.style.cssText =
        'position:absolute;top:0;left:0;width:0;height:var(--settings-top);pointer-events:none;visibility:hidden'
      panel.appendChild(probe)
      const settingsTop = probe.getBoundingClientRect().height
      probe.remove()

      // ③ 真实最后一个控件＝`.settings__foot`（浏览器腿没有版本行）。filler 插在它**之前**。
      const foot = panel.querySelector('.settings__foot') as HTMLElement | null
      if (foot === null) throw new Error('设置面板缺最后一个控件（.settings__foot）')

      const filler = document.createElement('div')
      filler.dataset.e2eFiller = '1'
      // flex:0 0 auto 是硬要求：flex 列容器里默认可收缩，filler 一旦被压缩就撑不满、测不到 max-height 面。
      filler.style.cssText = 'flex:0 0 auto;height:900px;border:1px dashed transparent'
      panel.insertBefore(filler, foot)

      void panel.offsetHeight // 读一次布局，让注入 + max-height 生效

      const style = getComputedStyle(panel)
      const panelRect = panel.getBoundingClientRect()
      const borderTop = Number.parseFloat(style.borderTopWidth)
      const borderBottom = Number.parseFloat(style.borderBottomWidth)
      const viewTop = panelRect.top + borderTop
      const viewBottom = panelRect.bottom - borderBottom

      // ④ 滚到底，再量最后一个控件
      panel.scrollTop = panel.scrollHeight
      void panel.offsetHeight
      const footRect = foot.getBoundingClientRect()

      return {
        requestedHeight: requestedHeight as number,
        viewportHeight: window.innerHeight,
        settingsTop,
        titlebarHeight: titlebar.getBoundingClientRect().height,
        commandbarHeight: commandbar.getBoundingClientRect().height,
        panelTop: panelRect.top,
        panelBottom: panelRect.bottom,
        panelHeight: panelRect.height,
        maxHeightRaw: style.maxHeight,
        gapBottom: window.innerHeight - panelRect.bottom,
        scrollHeight: panel.scrollHeight,
        clientHeight: panel.clientHeight,
        scrollSlack: Math.abs(panel.scrollTop + panel.clientHeight - panel.scrollHeight),
        viewTop,
        viewBottom,
        footTop: footRect.top,
        footBottom: footRect.bottom,
        footFullyVisible:
          footRect.top >= viewTop - 0.5 && footRect.bottom <= viewBottom + 0.5,
      }
    },
    [PANEL, height] as const,
  )
}

/** 逐档断三件 + 打读数（workers=4 并行，读数必须带档位才认得出是哪条腿）。 */
async function expectPanelFits(page: Page, height: number, stage: string): Promise<void> {
  const read = await measurePanel(page, height)

  // 装置自证：量到的视口高就是摆进去的窗高（不对说明 setViewportSize 没生效，读数作废）
  expect(read.viewportHeight, `摆 ${height} 档后 window.innerHeight`).toBe(height)

  // ① 顶距：三源一致，不写死 84（--settings-top 解析值 = 标题行 + 命令栏 + 4 = 面板 rect.top）
  const expectedTop = read.titlebarHeight + read.commandbarHeight + POP_GAP
  expect(
    Math.abs(read.settingsTop - expectedTop),
    `--settings-top 解析值 ${read.settingsTop}px ≠ 标题行 ${read.titlebarHeight} + 命令栏 ${read.commandbarHeight} + ${POP_GAP}`,
  ).toBeLessThanOrEqual(TOLERANCE)
  expect(
    Math.abs(read.panelTop - read.settingsTop),
    `面板 rect.top=${read.panelTop}px ≠ --settings-top 解析值 ${read.settingsTop}px`,
  ).toBeLessThanOrEqual(TOLERANCE)

  // ② 底边：满内容时必须被 max-height 卡住，距视口底 16px（±1）——上下界都断
  expect(
    read.scrollHeight,
    `面板未真的撑满（scrollHeight=${read.scrollHeight} ≤ clientHeight=${read.clientHeight}），max-height 面没量到`,
  ).toBeGreaterThan(read.clientHeight)
  expect(
    read.gapBottom,
    `面板底边距视口底 ${read.gapBottom}px < ${BOTTOM_GAP - TOLERANCE}px：满内容面板越窗（旧算式 84+(H−60)=H+24）`,
  ).toBeGreaterThanOrEqual(BOTTOM_GAP - TOLERANCE)
  expect(
    read.gapBottom,
    `面板底边距视口底 ${read.gapBottom}px > ${BOTTOM_GAP + TOLERANCE}px：max-height 没把面板卡到底边 16px`,
  ).toBeLessThanOrEqual(BOTTOM_GAP + TOLERANCE)

  // ③ 滚到底后最后一个控件完整落在面板可视区内（不被面板边框或视口裁切）
  expect(read.scrollSlack, `面板没滚到底（余量 ${read.scrollSlack}px）`).toBeLessThanOrEqual(TOLERANCE)
  expect(
    read.footFullyVisible,
    `最后一个控件被裁：rect=[${read.footTop}, ${read.footBottom}] 可视区=[${read.viewTop}, ${read.viewBottom}]`,
  ).toBe(true)

  console.log(
    `[M1-202-READOUT] ${test.info().title} :: H=${height} settingsTop=${read.settingsTop.toFixed(1)}px ` +
      `titlebar=${read.titlebarHeight}px commandbar=${read.commandbarHeight}px ` +
      `panelTop=${read.panelTop.toFixed(1)} panelBottom=${read.panelBottom.toFixed(1)} panelH=${read.panelHeight.toFixed(1)} ` +
      `maxHeightRaw="${read.maxHeightRaw}" gapBottom=${read.gapBottom.toFixed(1)}px ` +
      `scroll=${read.scrollHeight}/${read.clientHeight} foot=[${read.footTop.toFixed(1)},${read.footBottom.toFixed(1)}] ` +
      `view=[${read.viewTop.toFixed(1)},${read.viewBottom.toFixed(1)}] footFullyVisible=${read.footFullyVisible}`,
  )

  await assertNoPageError(page, stage)
}

test.describe('M1-202 条 1：满内容设置面板不越窗', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
  })

  test('① 窗高 860：底边距视口底 16px（±1），顶距＝--settings-top，滚到底末控件完整可见', async ({
    page,
  }) => {
    await expectPanelFits(page, 860, '① 860 档量面板几何')
  })

  test('② 窗高 480（BrowserWindow minHeight）：同上，底边仍留 16px、末控件可点到', async ({
    page,
  }) => {
    await expectPanelFits(page, 480, '② 480 档量面板几何')
  })
})
