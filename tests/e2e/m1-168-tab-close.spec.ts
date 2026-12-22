import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  editorText,
  getMarkdown,
  getTabCloseState,
  getTabs,
  openApp,
  requireBridge,
  requireTabCloseBridge,
} from './bridge'

/**
 * M1-168：单标签关闭（× 命中区间隙 ＋ 脏标签自绘确认框）——L2 浏览器腿（七格）。
 *
 * 口径源：Chief 2026-11-22 派单原话的六条腿（本文件逐条翻译，不改语义）＋
 * 票面 `docs/tickets/m1-168-tab-close-hitarea-and-confirm.md`。实现提交 `7f18a14`。
 *
 * 装置四条硬约束：
 * 1. **弹窗只能由真实 × 点击拉起**：`tabClose` 桥组刻意没有 `open`（Chief 硬口径），
 *    本文件六格全部从 `.tab__close` 的真实点击链进入；桥只做读数（`state`）与作答
 *    （`answer`）。谁在这里加一条「桥拉起」，第一格的判据就同时被绕空。
 * 2. 脏标签靠**真打字**造（`openTab` 只给文本，不加脏）；判脏只认 `getTabs()` 的
 *    `dirty` 字段，不看 `.tab__dirty` 装饰（后者是渲染结果，不是状态）。
 * 3. 第 5 格是**布局读数**，不是观感：rect 实测 + 命中区本体尺寸，断言里给的是
 *    像素口径（相交面积 0、最近距离 ≥4px、× 本体 = `--shell-hit-target-min`）。
 *    读数每跑一次都进控制台与 annotation **带数**（Chief 2026-11-22 口径：不许只写
 *    「不相交了」），绿跑的数就是证据本身。
 * 4. `M168_RED_PROOF=1` 时第 5 格会把旧 `margin:-6px -4px` 注回运行时，**该格必须
 *    变红**——这是「这条断言能红」的自证开关，默认关（不进 CI 的绿口径）。产品码
 *    一行不动（`addStyleTag` 只在页面里追加一条样式）。
 * 5. 第 7 格补齐单标签口径的三支：取消（M168-2）／不保存直接关闭（M168-3）／
 *    保存并关闭（M168-7，走真保存再下线，证据＝产品自己的成功分支文案；tab 作用域
 *    第三键是「保存并关闭」，「全部保存并关闭」只属窗口作用域）。
 *
 * 层级：`?e2e=1` 下的浏览器腿（Vite dev server）。窗口真关、Electron 菜单与原生
 * 快捷键不在这里冒充——L3 真机腿另算。
 */

const A_NAME = 'm1-168-a.md'
const A_PATH = 'C:/e2e/m1-168-a.md'
const A_DOC = '# 标签关闭 A\n\n正文第一段。\n'
const B_NAME = 'm1-168-b.md'
const B_PATH = 'C:/e2e/m1-168-b.md'
const B_DOC = '# 标签关闭 B\n\n正文第一段。\n'
const DIRTY = 'M1-168-DIRTY'
/** 旧样式（改动前）：`--shell-hit-target-min` 命中区左边界被 `-4px` 抵到脏点上。 */
const RED_PROOF = process.env.M168_RED_PROOF === '1'

test.describe('M1-168: 标签关闭（× 命中区 + 脏标签确认）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await requireTabCloseBridge(page)
  })

  test('M168-1 点脏标签的 × → 自绘 alertdialog 带文件名，标签不关', async ({ page }) => {
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)

    await tabCloseButton(page, A_NAME).click()

    // 自绘（有 DOM 有 testid，不是原生框）＋ alertdialog 语义
    const dialogs = page.locator('[role="alertdialog"]')
    await expect(dialogs, '脏标签点 × 必须弹一张 alertdialog').toHaveCount(1)
    const card = page.getByTestId('close-confirm')
    await expect(card).toBeVisible()
    await expect(card).toHaveAttribute('data-mode', 'prompt')
    await expect(card).toHaveAttribute('aria-modal', 'true')

    await expect(page.getByTestId('close-confirm-title'), '标题必须点名被关的标签').toContainText(
      A_NAME,
    )
    await expect(page.getByTestId('close-confirm-message')).toContainText(A_NAME)

    // 标签还在（这是本票的主判据：× 不再直关）
    const tabs = await getTabs(page)
    expect(
      tabs.some((tab) => tab.name === A_NAME),
      '弹窗出现时标签必须还在——× 直关就是本票要修的那个缺陷',
    ).toBe(true)

    const state = await getTabCloseState(page)
    expect(state.open, '桥读数：正有一张单标签关闭弹窗').toBe(true)
    expect(state.target, '桥读数：被问的是这个标签').toBe(A_NAME)
    expect(state.mode).toBe('prompt')
    expect(state.saveRuns, '还没作答，不该有保存序列').toBe(0)
  })

  test('M168-2 「取消」→ 标签还在、弹窗消失、内容一字未少', async ({ page }) => {
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)
    const before = await getMarkdown(page)

    await tabCloseButton(page, A_NAME).click()
    await expect(page.getByTestId('close-confirm')).toBeVisible()

    await page.getByTestId('close-confirm-cancel').click()

    await expect(page.getByTestId('close-confirm'), '取消后弹窗收起').toHaveCount(0)
    await expect(page.locator('[role="alertdialog"]')).toHaveCount(0)

    const tabs = await getTabs(page)
    const tab = tabs.find((candidate) => candidate.name === A_NAME)
    expect(tab, '取消后标签必须还在').toBeDefined()
    expect(tab?.dirty, '取消既不是保存也不是丢弃：脏状态保留').toBe(true)
    expect(await getMarkdown(page), '取消不许动文档内容').toBe(before)

    const state = await getTabCloseState(page)
    expect(state.open).toBe(false)
    expect(state.target).toBeNull()
    expect(state.mode, '收起后 mode 回 idle').toBe('idle')
    expect(state.saveRuns, '取消没跑保存序列').toBe(0)
  })

  test('M168-3 「不保存，直接关闭」→ 标签关掉、修改丢弃', async ({ page }) => {
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)
    // 先看清脏标记真的进了文档，避免「本来就没改」混过丢弃的判据
    expect(await getMarkdown(page)).toContain(DIRTY)

    await tabCloseButton(page, A_NAME).click()
    await expect(page.getByTestId('close-confirm')).toBeVisible()

    await page.getByTestId('close-confirm-discard').click()

    await expect(page.getByTestId('close-confirm'), '丢弃后弹窗收起').toHaveCount(0)
    await expect
      .poll(async () => (await getTabs(page)).some((tab) => tab.name === A_NAME))
      .toBe(false)

    // 丢弃＝不落盘：切回默认标签后读到的文本里没有那段脏改动
    expect(await getMarkdown(page), '丢弃的修改不许跟着活动标签跑').not.toContain(DIRTY)

    const state = await getTabCloseState(page)
    expect(state.open).toBe(false)
    expect(state.mode).toBe('idle')
    expect(state.saveRuns, '「不保存」不该跑保存序列').toBe(0)
  })

  test('M168-4 干净标签点 × → 直接关，不弹（防给所有标签加门）', async ({ page }) => {
    await openTabWithPath(page, B_NAME, B_DOC, B_PATH)
    // 只开着、没打字：干净
    expect((await getTabs(page)).find((tab) => tab.name === B_NAME)?.dirty).toBe(false)

    await tabCloseButton(page, B_NAME).click()

    await expect
      .poll(async () => (await getTabs(page)).some((tab) => tab.name === B_NAME))
      .toBe(false)

    // 「不弹」要经得住时间：等一个可观察窗后仍是 0 张（不是抢先读到的 0）
    await page.waitForTimeout(300)
    await expect(
      page.locator('[role="alertdialog"]'),
      '干净标签不许被加门——多了这道门就是给所有标签加摩擦',
    ).toHaveCount(0)
    await expect(page.getByTestId('close-confirm')).toHaveCount(0)

    const state = await getTabCloseState(page)
    expect(state.open).toBe(false)
    expect(state.target).toBeNull()
    expect(state.mode).toBe('idle')
  })

  test('M168-5 × 命中区与脏点不相交、间隙 ≥4px，本体仍是 32×32', async ({ page }) => {
    // 让被测标签成为**第一个**标签：`styles.css` 注释里的绝对读数（脏点右 169 / × 左 173）
    // 是「首个标签」口径，这里按同一口径量，读数才能跟注释对上。默认标签是干净的，
    // 点它自己的 × 走直关分支（顺带证明干净标签那条路还在）。
    await closeCleanTab(page, '未命名.md')
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)

    if (RED_PROOF) {
      // 能红自证（第 5 格专用）：把改动前的 `margin: -6px -4px` 注回页面 —
      // 命中区左边界重新贴上脏点（gap 0），下面那条 4px 断言**必须**变红。
      // 只在页面里追加样式，产品码零改动；这里也不吞异常，红就是红。
      await page.addStyleTag({ content: '.tab__close { margin: -6px -4px; }' })
    }

    const geometry = await page.evaluate((name) => {
      const tabs = Array.from(document.querySelectorAll('.tabs .tab'))
      const tab = tabs.find((element) => (element.textContent ?? '').includes(name))
      if (!tab) throw new Error(`标签未找到：${name}`)
      const dirtyEl = tab.querySelector('.tab__dirty')
      const closeEl = tab.querySelector('.tab__close')
      if (!dirtyEl) throw new Error('脏点缺失：先造脏标签再量（脏点只在 dirty 时渲染）')
      if (!closeEl) throw new Error('× 按钮缺失')
      const dirty = dirtyEl.getBoundingClientRect()
      const close = closeEl.getBoundingClientRect()
      // token 现取，不写死 32：ued.md §1.7 的命中区门槛是 token 值，不是数字巧合
      const probe = document.createElement('span')
      document.body.appendChild(probe)
      probe.style.setProperty('width', 'var(--shell-hit-target-min)')
      const hitTarget = getComputedStyle(probe).width
      probe.remove()
      return {
        dirty: { left: dirty.left, right: dirty.right, top: dirty.top, bottom: dirty.bottom },
        close: {
          left: close.left,
          right: close.right,
          top: close.top,
          bottom: close.bottom,
          width: close.width,
          height: close.height,
        },
        hitTarget,
        // rect 宽高是数字，token 是 "32px" 字符串：这里就地取数值，避免两处各转一次
        hitTargetPx: Number.parseFloat(hitTarget),
        closeMargin: getComputedStyle(closeEl).margin,
      }
    }, A_NAME)

    // 两个 rect 的实测关系就地算（Chief 2026-11-22 口径：几何读数必须给 rect 实测数
    // ——相交面积或最近距离，不能只写一句「不相交」）。相交面积要求两轴同时重叠；
    // 最近距离是两 rect 之间的欧氏最短距（分离时 >0，贴合或相交时 0）。
    const gap = geometry.close.left - geometry.dirty.right
    const overlapW =
      Math.min(geometry.dirty.right, geometry.close.right) -
      Math.max(geometry.dirty.left, geometry.close.left)
    const overlapH =
      Math.min(geometry.dirty.bottom, geometry.close.bottom) -
      Math.max(geometry.dirty.top, geometry.close.top)
    const overlapArea = Math.max(0, overlapW) * Math.max(0, overlapH)
    const dx = Math.max(
      0,
      geometry.close.left - geometry.dirty.right,
      geometry.dirty.left - geometry.close.right,
    )
    const dy = Math.max(
      0,
      geometry.close.top - geometry.dirty.bottom,
      geometry.dirty.top - geometry.close.bottom,
    )
    const nearest = Math.hypot(dx, dy)
    const rects =
      `脏点 rect (${geometry.dirty.left.toFixed(2)},${geometry.dirty.top.toFixed(2)})–` +
      `(${geometry.dirty.right.toFixed(2)},${geometry.dirty.bottom.toFixed(2)}) / ` +
      `× rect (${geometry.close.left.toFixed(2)},${geometry.close.top.toFixed(2)})–` +
      `(${geometry.close.right.toFixed(2)},${geometry.close.bottom.toFixed(2)})`

    // 读数每跑都留痕（不只在 `M168_GEOM_LOG=1` 时）：绿跑也要有可对账的数。
    // 绝对坐标随标签内容/窗口而变，可复现的是 gap 0→4px 与相交面积 0；
    // `styles.css` 注释里那组 169/173 是写者在另一份树上的口径，对不上不判红。
    const reading =
      `dirty.right=${geometry.dirty.right.toFixed(2)} ` +
      `close.left=${geometry.close.left.toFixed(2)} ` +
      `gap=${gap.toFixed(2)} nearest=${nearest.toFixed(2)} ` +
      `overlapArea=${overlapArea.toFixed(2)} ` +
      `close=${geometry.close.width.toFixed(2)}x${geometry.close.height.toFixed(2)} ` +
      `hitTarget=${geometry.hitTarget} margin=${geometry.closeMargin}`
    console.log(`[M168-5 geometry] ${reading}`)
    test.info().annotations.push({ type: 'M1-168 几何读数', description: reading })

    // ① 相交面积必须是 0（判据①「两元素 rect 不重叠」的可计量形态）
    expect(overlapArea, `${rects} 相交面积必须为 0（实测 ${overlapArea.toFixed(2)}px²）`).toBe(0)

    // ② 最近距离必须 ≥4px：本条是本票修的这轴（负 margin 归零后命中区不再贴脏点），
    //    也是红自证要打中的那条——旧 margin 下实测为 0.00。
    expect(
      nearest,
      `${rects} 最近距离必须 ≥4px（实测 ${nearest.toFixed(2)}px：水平 ${dx.toFixed(2)}、` +
        `垂直 ${dy.toFixed(2)}；命中区 margin 实测 ${geometry.closeMargin}）`,
    ).toBeGreaterThanOrEqual(4)

    // ③ 水平间隙单独钉一次（同一根轴的正向读数，失败消息写清是哪个边界贴上了）
    expect(
      gap,
      `${rects} 脏点右边界 ${geometry.dirty.right.toFixed(2)} 与 × 左边界 ` +
        `${geometry.close.left.toFixed(2)} 必须留 ≥4px 间隙（实测 ${gap.toFixed(2)}px；` +
        `相交面积 ${overlapArea.toFixed(2)}px²；命中区 margin 实测 ${geometry.closeMargin}）`,
    ).toBeGreaterThanOrEqual(4)

    // 水平不相交（本票修的这轴）：负 margin 归零后 32px 命中区不许再压到脏点上
    expect(
      geometry.close.left >= geometry.dirty.right || geometry.close.right <= geometry.dirty.left,
      '× 命中区与脏点水平边界不许相交',
    ).toBe(true)

    // 判据①原文「两元素 rect 不重叠」逐字对上：AABB 相交要求**两轴同时**重叠，
    // 水平已分离 → 两 rect 不重叠成立；纵向重叠是同一行常态（见下条注释）。
    const rectsOverlap = !(
      geometry.dirty.right <= geometry.close.left ||
      geometry.close.right <= geometry.dirty.left ||
      geometry.dirty.bottom <= geometry.close.top ||
      geometry.close.bottom <= geometry.dirty.top
    )
    expect(
      rectsOverlap,
      `脏点 rect (${geometry.dirty.left.toFixed(2)},${geometry.dirty.top.toFixed(2)})–` +
        `(${geometry.dirty.right.toFixed(2)},${geometry.dirty.bottom.toFixed(2)}) 与 × rect ` +
        `(${geometry.close.left.toFixed(2)},${geometry.close.top.toFixed(2)})–` +
        `(${geometry.close.right.toFixed(2)},${geometry.close.bottom.toFixed(2)}) 不许重叠（判据①）`,
    ).toBe(false)

    // 垂直方向**不能**断言「不相交」：`.tab` 是 `align-items: center` 的 inline-flex，
    // 脏点（font-size 11px／line-height 1 ≈ 11px 高）与 ×（token 32px 高、上下 -6px 负
    // margin）是同一条 flex 行上的两个项，纵向必然重叠约 11px——盒模型决定的常态，与本票
    // 修的水平轴无关；断言「不相交」等于永远红（2026-11-22 QA 静态审查发现）。
    // 这里断言真正的意图：两者纵向同心（同一行、不上下错位），容差 1px。
    const dirtyCenterY = (geometry.dirty.top + geometry.dirty.bottom) / 2
    const closeCenterY = (geometry.close.top + geometry.close.bottom) / 2
    expect(
      Math.abs(closeCenterY - dirtyCenterY),
      `脏点中心 y=${dirtyCenterY.toFixed(2)} 与 × 中心 y=${closeCenterY.toFixed(2)} ` +
        '必须纵向同心（同一行、容差 1px）',
    ).toBeLessThanOrEqual(1)

    // 本体尺寸不回缩：命中区仍是 token 值（`-6px -4px -6px 0` 只挪位置不缩本体）
    expect(geometry.hitTarget, '命中区 token 必须可读').toMatch(/^\d+(\.\d+)?px$/)
    expect(geometry.close.width, '× 本体宽度必须等于 --shell-hit-target-min').toBe(
      geometry.hitTargetPx,
    )
    expect(geometry.close.height, '× 本体高度必须等于 --shell-hit-target-min').toBe(
      geometry.hitTargetPx,
    )
  })

  test('M168-6 弹窗开着再点另一个标签的 × → 页面上 alertdialog 只有 1 张', async ({ page }) => {
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)
    await seedDirtyTab(page, B_NAME, B_DOC, B_PATH)

    await tabCloseButton(page, A_NAME).click()
    await expect(page.getByTestId('close-confirm')).toBeVisible()
    expect((await getTabCloseState(page)).target).toBe(A_NAME)

    // ① 真人路径：弹窗遮罩铺满视口，点另一个 × 的坐标大概率先命中遮罩——
    //    先把「这一下到底落在谁身上」记下来，再断言结果（不许把遮罩挡住当成产品行为）。
    const hit = await page.evaluate((name) => {
      const tabs = Array.from(document.querySelectorAll('.tabs .tab'))
      const tab = tabs.find((element) => (element.textContent ?? '').includes(name))
      const closeEl = tab?.querySelector('.tab__close')
      if (!closeEl) throw new Error(`× 未找到：${name}`)
      const box = closeEl.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      const landed = document.elementFromPoint(x, y) as HTMLElement | null
      return {
        x,
        y,
        landedTag: landed?.tagName ?? null,
        landedTestId: landed?.dataset?.testid ?? null,
        landedClass: landed?.className ?? null,
      }
    }, B_NAME)
    await page.mouse.click(hit.x, hit.y)

    await expect
      .poll(() => page.locator('[role="alertdialog"]').count())
      .toBe(1)
    await expect(
      page.getByTestId('close-confirm'),
      `只许一张弹窗；这一次点击落在 ${hit.landedTag ?? '?'}.${String(hit.landedClass ?? '')} ` +
        `(testid=${hit.landedTestId ?? '无'})`,
    ).toHaveCount(1)
    await expect(page.getByTestId('close-confirm-scrim')).toHaveCount(1)
    expect(
      (await getTabCloseState(page)).target,
      '第二下不许把弹窗的目标换掉',
    ).toBe(A_NAME)
    const afterHuman = await getTabs(page)
    expect(afterHuman.some((tab) => tab.name === A_NAME)).toBe(true)
    expect(afterHuman.some((tab) => tab.name === B_NAME)).toBe(true)

    // ② 处理链路径（绕开遮罩的指针拦截，直接让产品 onClick 跑起来）：这是
    //    `openTabCloseConfirm` 单飞语义的判据——已在问另一个标签时不叠第二条。
    //    仍然走产品自己的点击处理器，不是桥的 `open`（本组本来就没有 `open`）。
    await tabCloseButton(page, B_NAME).evaluate((element) => {
      if (!(element instanceof HTMLElement)) throw new Error('× 不是 HTML 元素，装置失败')
      element.click()
    })

    await expect(
      page.locator('[role="alertdialog"]'),
      '第二个关闭请求不许叠出第二张弹窗',
    ).toHaveCount(1)
    expect((await getTabCloseState(page)).target, '第一张弹窗的目标不许被覆盖').toBe(A_NAME)
    const afterDirect = await getTabs(page)
    expect(
      afterDirect.some((tab) => tab.name === B_NAME),
      '被问的第二个标签也不许被静默关掉',
    ).toBe(true)

    // 收尾：取消后两张标签都还在
    await page.getByTestId('close-confirm-cancel').click()
    await expect(page.getByTestId('close-confirm')).toHaveCount(0)
    const settled = await getTabs(page)
    expect(settled.some((tab) => tab.name === A_NAME)).toBe(true)
    expect(settled.some((tab) => tab.name === B_NAME)).toBe(true)
  })

  test('M168-7 「保存并关闭」→ 真存一次再关，标签消失且状态栏报已保存并关闭', async ({
    page,
  }) => {
    await seedDirtyTab(page, A_NAME, A_DOC, A_PATH)
    // 脏改动确实在文档里：否则「存完关掉」与「直接关掉」在下游无从区分
    expect(await getMarkdown(page)).toContain(DIRTY)

    await tabCloseButton(page, A_NAME).click()
    await expect(page.getByTestId('close-confirm')).toBeVisible()

    await page.getByTestId('close-confirm-save-all').click()

    await expect(page.getByTestId('close-confirm'), '存完才关：弹窗收起').toHaveCount(0)
    await expect
      .poll(async () => (await getTabs(page)).some((tab) => tab.name === A_NAME))
      .toBe(false)

    // 保存腿的证据＝产品自己的成功分支文案：`runTabCloseSave` 只在 `saveById` 返回
    // 非 null 时走这一句（返回 null 走 revert、IO 错走 failed），所以这句出现即
    // 「先存后关」，不是静默直关、也不是丢弃。
    await expect(
      page.locator('.app__statusbar'),
      '必须是保存成功分支下线；没有这句就是绕过了保存',
    ).toContainText(`已保存并关闭「${A_NAME}」`)

    await expect(page.locator('[role="alertdialog"]')).toHaveCount(0)
    const state = await getTabCloseState(page)
    expect(state.open).toBe(false)
    expect(state.target).toBeNull()
    expect(state.mode, '成功后状态机归零（clearTabClose）').toBe('idle')
  })
})

/** 标签条里某个标签的 ×（真实点击入口；本文件所有弹窗都从这里进）。 */
function tabCloseButton(page: Page, name: string): Locator {
  return page.locator('.tabs .tab').filter({ hasText: name }).locator('.tab__close')
}

/** 干净标签点 × 直关（不弹）：也给第 5 格腾出「首个标签」的位置。 */
async function closeCleanTab(page: Page, name: string): Promise<void> {
  await tabCloseButton(page, name).click()
  await expect
    .poll(async () => (await getTabs(page)).some((tab) => tab.name === name))
    .toBe(false)
}

/** 造一个**真脏**标签：开标签 → 激活 → 真打字 → 判脏。 */
async function seedDirtyTab(page: Page, name: string, doc: string, path: string): Promise<void> {
  await openTabWithPath(page, name, doc, path)
  await editorText(page).click()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(DIRTY)
  await expect
    .poll(async () => (await getTabs(page)).find((tab) => tab.name === name)?.dirty ?? false)
    .toBe(true)
}

/** `openTab` 只换文档文本、不造脏；带路径的标签用它开 + 激活。 */
async function openTabWithPath(
  page: Page,
  name: string,
  doc: string,
  path: string,
): Promise<void> {
  await page.evaluate(
    ([tabName, text, tabPath]) => window.__mdstudioTest?.openTab(tabName, text, tabPath),
    [name, doc, path] as const,
  )
  await expect.poll(async () => (await getTabs(page)).some((tab) => tab.name === name)).toBe(true)
  await page.evaluate((tabName) => window.__mdstudioTest?.activateTab(tabName), name)
  await expect
    .poll(async () => (await getTabs(page)).find((tab) => tab.name === name)?.active ?? false)
    .toBe(true)
  await expect.poll(() => getMarkdown(page)).toBe(doc)
}
