/**
 * M1-87 打字机模式：产品入口 e2e（QA 写区）。
 *
 * 定位：随实现后补的**守卫件**，不是修复证据——红→绿证由 Core 的模块红
 * （`/tmp/core-m187-red.log`，模块缺失型）与 Host 的接线红（5 failed | 1 passed，
 * `/tmp/m187-wire-red.log`，唯一绿是关态守卫条、不计入修复证据）承担。
 * 本 spec 只钉「真浏览器 + 真键序 + 真布局」这条腿：全部走真实产品入口
 * （窗口级 `F9`，App.tsx keydown 分支），量测全是 DOM rect，不用桥读数
 * （桥只用于装载文档与刷新页面，见 bridge.ts 契约注释）。
 *
 * 对应票面 spec（docs/tickets/m1-87-typewriter-mode.md「spec」节）与验收项：
 * - spec 2 居中判线（验收①）→ 用例 1：光标行垂直中心与视口中心偏差
 *   ≤ max(行高, 24px)＋1px 舍入（量法与实现 defaultProbe 同构，见 snapshot 注释）；
 *   方向键连续移动多行后仍回居中带。
 * - spec 3 死区（验收①同段面）→ 用例 2：居中带内同段连续输入（不换行）scrollTop
 *   同值；同时断言文本真的进去了，防「没打进去导致不滚动」的空转假绿。
 * - spec 4 边界 clamp（验收③）→ 用例 3：**M1-95 起开态首/末行入 30% 视口带**（上下
 *   余量让首末行也能居中，该语义由 M1-95 有意取代 spec 4「不制造空白滚动区」，见票面
 *   契约取代记账）；**关态仍贴边 clamp**——首行 scrollTop 0／末行 maxScroll，这半边管
 *   的是「关态不造空白滚动区」，「一字不许删」（M1-95 票面 m1-87 冲击面）。
 * - spec 5 关闭不跳（验收②）→ 用例 4：关闭瞬间**光标行在视口内位置不变（±2px 锚定）**；
 *   关态方向键移动多行后偏差不被拉回居中带（恢复原生滚动，不再强制居中）。注：关闭时
 *   ±P 余量对冲本就会合法改动 scrollTop，故不再断「scrollTop 同值」；又因类翻转会改
 *   `clientHeight`（量测分母），「不跳」以 caret 在视口内的绝对位置为锚，不用 deviation
 *   （M1-95 取代句；探针实证 2026-11-21）。
 * - spec 7 即时跟随（验收⑥容器可测面）→ 用例 1 顺钉：.cm-scroller 无 smooth
 *   scroll-behavior、无 transition（动画帧在容器无 GPU 合成下不可比，票面 spec 7）。
 * - spec 8 与 M1-86 共存 → 用例 6：两扩展同开，dim 装饰照常、打字机照常居中。
 * - 验收④持久化 → 用例 5：开态刷新后跟随仍在（浏览器腿 localStorage 后端旁证；
 *   userData 落盘那条腿在 packages/host settings 单测钉，M1-86 同款分工）。
 *
 * 分工（与 M1-86 同款三层）：滚动语义本体（居中纯函数/死区/clamp/计数/关态零开销）
 * 在 Core `typewriter-mode.test.ts`（15 条）；jsdom 装配在 Host
 * `markdown-editor-typewriter-mode.test.tsx`（6 条，typewriterModeOn 观察点）；
 * 本 spec 补 jsdom 落不了的真布局腿。性能护栏（验收⑤）归 Core counters 单测与
 * QA 基线脚本（33/50 门线只在最终 HEAD 由基线脚本判），不在本 spec。
 */
import { expect, test, type Page } from '@playwright/test'

import { editorText, loadMarkdown, openApp, reloadApp, requireBridge } from './bridge'

/** 40 段短行文档（段间空行）：总高远超视口，顶部/底部边界都可构造；全中文＋句号＋行号，无拉丁字母。 */
const lines: string[] = []
for (let i = 1; i <= 40; i += 1) lines.push(`第${i}行。`, '')
const DOC = lines.join('\n')

interface ScrollSnapshot {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  maxScroll: number
  /** 光标行中心与视口中心偏差 px；光标不可量（未聚焦/无布局）时为 null。 */
  deviation: number | null
  /** 判线：max(光标盒高, 24)＋1px 舍入余量（票面 spec 2「不足 24px 按 24px 兜底」）。 */
  tolerance: number | null
  /**
   * 光标行中心相对 `.cm-scroller` 视口顶边偏移 px＝翻转锚定量。用它而不是偏差算
   * 「开关瞬间视觉不跳」：M1-95 开态类翻转会改 `clientHeight`（实测 735→900），
   * 偏差的分母随之变，光标明明一动不动也会算出 ~80px 差；而 caret 在视口内的
   * 绝对位置在锚定成立时应逐字节不变（探针实证 365→365、490→490）。
   */
  caretCenterRel: number | null
  /**
   * 可视帧偏差：光标中心 vs「编辑器可见区中心」（`.cm-editor` ∩ scroller ∩ 窗口）。
   * 与 deviation 的区别：deviation 以 `sc.clientHeight` 为视口，滚动盒被撑高时会
   * 自洽地判绿；visible 帧才是用户眼睛看到的中心（M1-95 反转实测差 82.5px）。
   */
  visualDeviation: number | null
  /** 可视帧高 px（同上交集）。 */
  visualFrameHeight: number | null
  /** 滚动盒溢出可视帧 px（>0＝盒子被撑高、内容溢出编辑器容器）。 */
  boxOverflow: number
}

/** caret 量测齐备的快照（mustSnapshot 抛掉 null 后的类型面，判线断言直接用）。 */
type MeasuredSnapshot = ScrollSnapshot & {
  deviation: number
  tolerance: number
  caretCenterRel: number
  visualDeviation: number
}

/**
 * 停帧量 rect（M1-15 关票口径风格：停帧读、容差只留舍入余量）。
 * 量测锚：**原生选区 caret rect**——本仓 CM6 扩展集未挂 drawSelection（editor-core
 * 无此导出，theme.ts 选区注释明说「drawSelection 的层 + 浏览器原生选区两条路径都要
 * 覆盖」），DOM 里没有 .cm-cursor 元素（首跑六红实证：/tmp/qa-m187-e2e.log 全数
 * 「光标量测缺失/判线不满足」，属量测锚选错、非产品红）。原生 caret 与实现
 * defaultProbe 的 coordsAtPos 读的是同一光标行盒；量法同构：
 * deviation = |cursorCenter − viewportCenter|，scrollTop 在两式中相消，落成纯视口
 * 坐标（m1-15 量法教训：单帧判读用视口相对量；跨 scrollTop 比较才需要文档坐标）。
 */
const snapshot = (page: Page): Promise<ScrollSnapshot | null> =>
  page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    const sel = window.getSelection()
    let rect: DOMRect | null = null
    let boxH = 0
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0).getBoundingClientRect()
      if (r.bottom > r.top) {
        rect = r
        boxH = r.bottom - r.top
      }
    }
    if (!rect) {
      // 折叠 caret 在行首等边界可能给出零矩形：退到 caret 所在 .cm-line 行盒
      // （短行单行显示时与 caret 行盒同高；本 spec 文档全为短行）
      const anchor = sel ? sel.anchorNode : null
      const lineEl = (
        anchor instanceof Element ? anchor : (anchor?.parentElement ?? null)
      )?.closest('.cm-line')
      if (lineEl) {
        rect = lineEl.getBoundingClientRect()
        boxH = rect.height
      }
    }
    let deviation: number | null = null
    let tolerance: number | null = null
    let caretCenterRel: number | null = null
    let visualDeviation: number | null = null
    // 可视帧＝「用户真能看见的编辑区」：scroller 与 .cm-editor 与窗口三者的交集
    const edEl = document.querySelector('.cm-editor')
    const edRect = edEl ? edEl.getBoundingClientRect() : scRect
    const frameTop = Math.max(scRect.top, edRect.top, 0)
    const frameBottom = Math.min(scRect.bottom, edRect.bottom, window.innerHeight)
    const visualFrameHeight = Math.max(0, frameBottom - frameTop)
    if (rect && boxH > 0) {
      deviation = Math.abs(rect.top - scRect.top + boxH / 2 - sc.clientHeight / 2)
      tolerance = Math.max(boxH, 24) + 1
      caretCenterRel = rect.top - scRect.top + boxH / 2
      visualDeviation = Math.abs(rect.top + boxH / 2 - (frameTop + visualFrameHeight / 2))
    }
    return {
      scrollTop: sc.scrollTop,
      clientHeight: sc.clientHeight,
      scrollHeight: sc.scrollHeight,
      maxScroll: Math.max(0, sc.scrollHeight - sc.clientHeight),
      deviation,
      tolerance,
      caretCenterRel,
      visualDeviation,
      visualFrameHeight,
      boxOverflow: Math.max(0, scRect.bottom - Math.min(edRect.bottom, window.innerHeight)),
    }
  })

/** 快照缺 caret 量测即抛（不许把 null 当 0 洗成假绿）。 */
async function mustSnapshot(page: Page, why: string): Promise<MeasuredSnapshot> {
  const snap = await snapshot(page)
  if (
    !snap ||
    snap.deviation === null ||
    snap.tolerance === null ||
    snap.caretCenterRel === null ||
    snap.visualDeviation === null
  ) {
    throw new Error(`caret 量测缺失（${why}）：选区不在编辑器内或行盒不可量`)
  }
  // 守卫后各字段已收窄为 number；重建对象让类型面跟上（TS 不回写属性收窄）
  return {
    ...snap,
    deviation: snap.deviation,
    tolerance: snap.tolerance,
    caretCenterRel: snap.caretCenterRel,
    visualDeviation: snap.visualDeviation,
  }
}

/**
 * 点视口内某个带的可见行（真实鼠标点击 → CM6 posAtCoords → selectionSet）。
 * band：'top'＝首条可见行；'center'＝中心最近的可见行；'bottom'＝末条可见行；
 * 数字＝视口高度分数带内首条 top ≥ 该位置的可见行（0.75＝下带，负控/触发居中用）。
 * 返回被点行文本。
 */
async function clickLineAt(
  page: Page,
  band: 'top' | 'center' | 'bottom' | number,
): Promise<{ x: number; y: number; text: string }> {
  const point = await page.evaluate((frac) => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    const centerOf = (el: Element): number => {
      const r = el.getBoundingClientRect()
      return r.top + r.height / 2
    }
    const visible = (Array.from(document.querySelectorAll('.cm-content .cm-line')) as HTMLElement[]).filter(
      (el) => {
        const r = el.getBoundingClientRect()
        return r.height > 0 && r.bottom > scRect.top && r.top < scRect.bottom
      },
    )
    if (visible.length === 0) return null
    // 偏好非空行：段间空行没有文字，文本类判据（⑥ 的 dim 对照）会退化成 ''，
    // 而 dim 集合里必然也含 ''（空行），断言就会假红（2026-11-21 实测）。
    const nonEmpty = visible.filter((el) => (el.textContent ?? '').trim() !== '')
    const pool = nonEmpty.length > 0 ? nonEmpty : visible
    let target: HTMLElement
    if (frac === 'top') {
      target = pool[0]
    } else if (frac === 'bottom') {
      target = pool[pool.length - 1]
    } else if (frac === 'center') {
      const mid = scRect.top + scRect.height / 2
      target = pool.reduce((best, el) =>
        Math.abs(centerOf(el) - mid) < Math.abs(centerOf(best) - mid) ? el : best,
      )
    } else {
      const edge = scRect.top + scRect.height * frac
      target = pool.find((el) => el.getBoundingClientRect().top >= edge) ?? pool[pool.length - 1]
    }
    const r = target.getBoundingClientRect()
    // 点位夹回视口内（贴边行半裁时仍点在行内，不点到编辑器外）
    const y = Math.min(Math.max(r.top + r.height / 2, scRect.top + 2), scRect.bottom - 2)
    return { x: r.left + r.width / 2, y, text: (target.textContent ?? '').trim() }
  }, band)
  if (!point) throw new Error(`band=${String(band)} 视口内无可点行`)
  await page.mouse.click(point.x, point.y)
  return point
}

/** 轮询到「光标行在居中带内」（真实 rect 判线，票面 spec 2）。 */
async function waitCentered(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const snap = await snapshot(page)
        if (!snap || snap.deviation === null || snap.tolerance === null) return false
        return snap.deviation <= snap.tolerance
      },
      { message: '开态光标行应回居中带（deviation ≤ max(行高,24)+1，真实 rect）', timeout: 5_000 },
    )
    .toBe(true)
}

/** 负控：等可能的异步 measure 落地后，断言「没有被拉回居中带」。 */
async function expectNotCentered(page: Page, why: string): Promise<void> {
  await page.waitForTimeout(300)
  const snap = await mustSnapshot(page, why)
  expect(snap.deviation, why).toBeGreaterThan(snap.tolerance)
}

/** DOC 无拉丁字母：快捷键若吞不住往文档插字符，一眼可辨（键序不吞/不插字符）。 */
async function expectNoKeyLeak(page: Page): Promise<void> {
  const text = (await editorText(page).textContent()) ?? ''
  expect(text, '快捷键不许往文档插字符').not.toMatch(/[a-zA-Z]/)
}

test.describe('M1-87：打字机模式（产品入口）', () => {
  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-87.md')
  })

  test('① 居中跟随：默认关不居中；F9 开后点击下行回居中带；方向键连续移动仍回带；无平滑动画', async ({
    page,
  }) => {
    // 默认关闭：点击视口下带行，不被强行居中（负控＝「默认关闭，不悄悄开」的行为面）
    await clickLineAt(page, 0.75)
    await expectNotCentered(page, '默认关：点击偏心行不应被强行居中')

    await page.keyboard.press('F9')
    // 等 React prop → syncTypewriterMode 派发沉淀（窗口级键序先行，点击随后）
    await page.waitForTimeout(150)

    // spec 7：容器腿即时跟随——无 smooth 滚动、无 transition（票面：动画帧容器不可比）
    const motion = await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (!sc) return null
      const cs = getComputedStyle(sc)
      return { scrollBehavior: cs.scrollBehavior, transitionDuration: cs.transitionDuration }
    })
    if (!motion) throw new Error('.cm-scroller 不在位')
    expect(motion.scrollBehavior, 'spec 7：禁 smooth 滚动').toBe('auto')
    expect(motion.transitionDuration, 'spec 7：无 transition 动画').toBe('0s')

    // 开态：点击视口 0.25 带行（与负控不同位、必换行 → 必发 selectionSet）→ 回居中带（主判据）。
    // 带位为什么是 0.25 而不是 0.6：负控在**关态**按 0.75×735 取点，M1-95 的 +50vh 锚定
    // 对冲在开关瞬间把 scrollTop 同步抬了 +450，开态 0.6×900 换算回来的像素与关态 0.75
    // 落在**同一行**（探针 `/tmp/qa-m195-probe3.log`：两次点击都是「第15行」、caretCenter
    // 691.1 一动未动）——同位点击不发 selectionSet，居中腿等于空转。0.25 带在两种帧高下
    // 都稳定落在光标行上方，必换行。抓「点击真的换了行」的断言见下。
    const clicked = await clickLineAt(page, 0.25)
    await waitCentered(page)
    const caretLine = await page.evaluate(() => {
      const sel = window.getSelection()
      const node = sel?.anchorNode ?? null
      const el = (node instanceof Element ? node : (node?.parentElement ?? null))?.closest('.cm-line')
      return el ? (el.textContent ?? '').trim() : null
    })
    expect(caretLine, '点击必须真的换行（同位点击不发 selectionSet＝空转，2026-11-21 探针实证）').toBe(
      clicked.text,
    )

    // 验收①「方向键移动多行 → 回到居中带」：连按 8 次仍回带
    for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowDown')
    await waitCentered(page)

    await expectNoKeyLeak(page)
  })

  test('② 死区：居中带内同段连续输入不滚动（spec 3，防长段微抖）', async ({ page }) => {
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)
    await clickLineAt(page, 'center')
    await waitCentered(page)
    const before = await mustSnapshot(page, '输入前基线')

    // 同段连续输入：不换行 → 光标行不变 → 每键都在死区内 → 视图不动
    await page.keyboard.insertText('同段连续输入防抖测试')

    // 文本真的进去了（防空转假绿：没打进去导致的「不滚动」不算数）
    await expect(editorText(page)).toContainText('同段连续输入防抖测试')
    await page.waitForTimeout(200)
    const after = await mustSnapshot(page, '输入后')
    expect(after.scrollTop, '同段输入在死区内：scrollTop 不动').toBe(before.scrollTop)
    expect(after.deviation, '输入后仍在居中带').toBeLessThanOrEqual(after.tolerance)
  })

  test('③ clamp：关态首行 scrollTop 0／末行 maxScroll（不造空白）＋开态首/末行入 30% 视口带（M1-95 取代）', async ({
    page,
  }) => {
    // A. 关态半边（默认关）：这半边管「关态不造空白滚动区」，M1-95 有意取代的是
    // 开态语义，这里一字不许删。
    await clickLineAt(page, 'top')
    await page.waitForTimeout(300)
    const offTop = await mustSnapshot(page, '关态首行场景')
    expect(offTop.scrollTop, '关态首行：scrollTop 保持 0（不造上方空白）').toBe(0)

    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = sc.scrollHeight
    })
    await page.waitForTimeout(300)
    await clickLineAt(page, 'bottom')
    await page.waitForTimeout(300)
    const offBottom = await mustSnapshot(page, '关态末行场景')
    expect(offBottom.scrollTop, '关态末行：scrollTop 保持 maxScroll（贴边不造空白）').toBe(
      offBottom.maxScroll,
    )

    // B. 开态半边（M1-95）：±P 余量让首/末行也能进视口中带（30% × clientHeight）。
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)

    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = 0
    })
    await page.waitForTimeout(200)
    await clickLineAt(page, 'top')
    await page.waitForTimeout(300)
    const onTop = await mustSnapshot(page, '开态首行场景')
    expect(
      onTop.deviation,
      '开态首行：入 30% 视口带（M1-95 余量生效，取代 spec 4 贴边语义）',
    ).toBeLessThanOrEqual(onTop.clientHeight * 0.3)
    // 不再断「开态首行 scrollTop > 0」：实测（/tmp/qa-m195-probe.log）开态文首
    // scrollTop 可合法为 0——50vh 上余量本身就把首行放进死区，居中无需滚动。
    // 「余量真的存在」由 m1-95 spec ① 的 paddingTop ≈ innerHeight/2 机读钉住；
    // 断 scrollTop>0 是 QA 首版的过断言，已撤（不是放宽，见群报）。

    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (sc) sc.scrollTop = sc.scrollHeight
    })
    await page.waitForTimeout(300)
    await clickLineAt(page, 'bottom')
    await page.waitForTimeout(300)
    const onBottom = await mustSnapshot(page, '开态末行场景')
    expect(
      onBottom.deviation,
      '开态末行：入 30% 视口带（M1-95 余量生效，取代 spec 4 贴边语义）',
    ).toBeLessThanOrEqual(onBottom.clientHeight * 0.3)
  })

  test('④ 关闭不跳：关闭瞬间光标行偏差不变（±2px 锚定）；关态恢复原生不再强制居中（spec 5）', async ({
    page,
  }) => {
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)
    await clickLineAt(page, 'center')
    await waitCentered(page)
    const on = await mustSnapshot(page, '关闭前基线')

    // 关（编辑器持焦：窗口级 keydown＋preventDefault，同 M1-86 的 F8 路径）
    await page.keyboard.press('F9')
    await page.waitForTimeout(200)
    const off = await mustSnapshot(page, '关闭后')
    // M1-95 起判「光标行视觉不跳」＝**caret 在视口内的绝对位置不变**（±2px），
    // 不再断 deviation 同值：类翻转会改 clientHeight（实测 735→900），deviation
    // 的分母随之变，光标不动也会算出 ~80px 差（探针实证 caretCenterRel 365→365）。
    expect(
      Math.abs(off.caretCenterRel - on.caretCenterRel),
      '关闭瞬间光标行在视口内位置不变（±2px 锚定；±P 对冲合法改 scrollTop）',
    ).toBeLessThanOrEqual(2)

    // 恢复原生：关态方向键移动多行，不再被拉回居中带（若开关没真关，这里必红）
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown')
    await expectNotCentered(page, '关态移动后不被拉回居中带（恢复原生滚动）')

    await expectNoKeyLeak(page)
  })

  test('⑤ 持久化：开态刷新后跟随仍在；关掉后不再居中（验收④，浏览器腿旁证）', async ({ page }) => {
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)

    await reloadApp(page)
    await requireBridge(page)
    // 刷新后文档面是空的（标签不跨刷新，M1-86 同款）——重载同一份 doc 再判行为
    await loadMarkdown(page, DOC, 'm1-87.md')
    await clickLineAt(page, 0.75)
    await waitCentered(page) // 刷新后仍开：点击偏心行被拉回居中带

    await page.keyboard.press('F9') // 关
    await page.waitForTimeout(150)
    await clickLineAt(page, 0.75)
    await expectNotCentered(page, '关掉后点击偏心行不再居中')
  })

  test('⑥ 与专注模式同开：dim 装饰照常、打字机照常居中（spec 8，两扩展无耦合）', async ({ page }) => {
    await page.keyboard.press('F9')
    await page.keyboard.press('F8')
    await page.waitForTimeout(200)

    const clicked = await clickLineAt(page, 0.75)
    await waitCentered(page) // 87 面照常

    // 86 面照常：有淡化行，且被点行（当前段）不在其中
    await expect
      .poll(async () => (await page.locator('.cm-line.md-focus-dim').allTextContents()).length, {
        message: '专注淡化不因打字机同开消失',
      })
      .toBeGreaterThan(0)
    const dims = await page.locator('.cm-line.md-focus-dim').allTextContents()
    expect(dims, '当前段不被淡化（86 语义不因 87 同开变形）').not.toContain(clicked.text)

    await expectNoKeyLeak(page)
  })
})
