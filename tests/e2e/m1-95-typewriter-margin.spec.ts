/**
 * M1-95 打字机模式文首/文末余量（±50vh padding）e2e（QA 写区）。
 *
 * 定位：**随实现后补的守卫件＋验收①③的浏览器腿机读证据**（m1-87 spec 同款分工：
 * 模块红由 TDD 单测承担，本 spec 只钉「真浏览器 + 真键序 + 真布局」这条腿）。
 * 实现笔 `e4ae4fd`（`.cm-scroller.md-typewriter` 严格类门 padding-block＋±P 锚定对冲）。
 *
 * **判线两条并存（票面 e2e 草稿「判线两条并存」，QA 审定 2026-11-21）**：
 * - **M1-95 带宽线 `0.3 × 可视帧高`**：只管首/中/末三档「入带」（验收①「距视口
 *   垂直中心 ≤ 视口高 30%」的机读定义）。首末行本就靠余量才能居中，紧线在那儿
 *   判不了，故三档用带宽线，每档 ≥20 键、逐键采样、0 例外。
 * - **M1-87 紧线 `max(光标盒高, 24) + 1px` 一字不动**：管中部居中跟手（用例②终态）。
 *   M1-95 不借新判线放宽既有验收。
 * - **可视帧中心 ±2px（Chief 2026-11-21 群令）**：开态居中点必须真的落在**用户看得见的
 *   帧中心**（用例⑦单钉，严格紧于上面那条，只收紧不放宽）。明令不许把实测偏低
 *   82.5px 写进期望值，也不许以 clientHeight 帧自洽收绿；红就是 M1-95 实现缺陷红。
 *
 * **量测帧（2026-11-21 首跑后订正，这是本 spec 的关键口径）**：偏差必须量到
 * **可视帧**＝`.cm-scroller` ∩ `.cm-editor` ∩ 窗口的交集，不能拿 `sc.clientHeight`
 * 当视口——M1-95 的 padding 挂在 `.cm-scroller` 上，实测把滚动盒从 735 撑到 900
 * （`.cm-editor` 仍 735、盒子底边溢出到 1025 > 窗口 900），此时以 clientHeight 为
 * 分母的偏差是**自洽的假绿**：光标在 900 高的盒里「居中」，在用户眼里却低了 82.5px
 * （探针 `/tmp/qa-m195-probe2.log`：caretY 575 vs 可视中心 492.5）。故：
 * - 带宽/紧线一律用 `visualDeviation`（相对可视帧中心）；
 * - 另钉 `boxOverflow ≤ 1px`——滚动盒不许被 padding 撑出编辑器容器；
 * - 开关瞬间「不跳」用 `caretCenterRel`（caret 在视口内的绝对位置，不随盒子高度变），
 *   探针实证 490→490、365→365，即裁定③的锚定本身是成立的。
 *
 * **fixture（票面钦定，弃 `release/` 大文件）**：spec 内确定性合成 **20,000 行**，
 * 标题/列表/段落按行号固定混合；判「远长于视口」即够，打字机余量不吃内容语义。
 * 不读 `release/`（被根 .gitignore 忽略，依赖它会干净检出红或被迫 skip），**不带 sha
 * 断言**；载入前 `\n` 归一化（bridge `toLf`，同既有口径）。
 *
 * **焦点前置**：`loadMarkdown` 不保证编辑器持焦，而 `Ctrl+Home/End`、`insertText`
 * 都走 CM6 键位与原生选区——不持焦时选区不在编辑器内，量测会拿不到 caret（首跑
 * ①③⑥ 即此型假红）。beforeEach 统一点视口中心行一次取得焦点。
 *
 * 七条用例（票面 e2e 草稿六条 ＋ QA 增设的第 ⑦ 条 ±2px 精度）：
 * ① 文首档：Ctrl+Home→开→≥20 键每键入带 0 例外；顺钉 paddingTop≈innerHeight/2
 *    （50vh 按窗口解析）＋ scrollHeight 显著大于视口（余量真存在）。
 * ② 中部档：点死区外（0.25 带，迫使稳态腿真执行居中）→≥20 键入带；终态加 M1-87
 *    紧线，并钉「居中点在可视帧内、滚动盒不溢出容器」（M1-95 首跑红点即此条）。
 *    注：点在中心带测不出居中——M1-87 spec 3 死区（±1 行高，兜底 24px）故意不滚，
 *    点中心带的落点残差固定 9.34px（5/5 同值），那是死区合法吸收，不是居中算错；
 *    换 0.25 带后真居中实测 −0.08px（探针 `/tmp/qa-m195-probe7.log`）。
 * ③ 文末档：Ctrl+End→开→≥20 键入带 0 例外。
 * ④ 切换锚定（修法裁定③）：中部定住→开关两侧 caret 视位不变（±2px），视觉零跳。
 * ⑤ 关态回归（验收③）：关后类门摘净、两处 paddingTop 回基（scroller 0px／content 4px）、
 *    滚动盒高度回编辑区（不残留撑高）、关态方向键不再被拉回居中带。**判据对象 2026-11-24
 *    换版**（M1-185 关票令 2026-11-24T05:37Z：该项定性「量测口径误读，非产品回归」）：
 *    旧的「顶部冷装载 ＋ scrollHeight 锚1 ≤150／锚2 ≤1」作废——那两个锚量的是 CM6 lazy
 *    measure 的一次性账面修正（未修与修后同为 +288，纯滚动对照 +480 更大），落在用户
 *    不可见面上，永远红。新判据只问**用户看得见的那一跳**：B0＝翻转前、B1＝一轮 ON→OFF 的
 *    +300ms、B2＝二轮同样采一拍；中部格唯一数值门
 *    `|caretTopAbs(B1) − caretTopAbs(B0)| ≤ 1`（视口系光标盒顶边位移，滚动补偿之后的净
 *    位移）；顶部格**不设数值判据**，只跑并落 READOUT（`anchorLine=0`＋两拍 `scrollTop`
 *    原值）——顶部 anchor=0／scrollTop 0→0／caretTop Δ0，换什么阈值都恒绿，留着比没有更坏
 *    （会让人以为它在测）。`scrollHeight`／heightMap 高度量**只进 `[M1-185-READOUT]`，绝不
 *    进断言**（Chief 2026-11-24 05:44Z 令）。点位自证：`Control+Home` 后断言选区 anchor=0
 *    且 `scrollTop ≤ 1`（Chief 04:22Z 立的「点位必须自证」纪律——「中部」这类称谓不算
 *    证据）。⑤b＝同一支序列的中部光标格（M1-185 四格表，只换首步光标位，判据同一支函数）。
 * ⑦ 居中点精度：开态稳态光标盒中心落在可视帧中心 ±2px（Chief 2026-11-21 群令）。
 *    **真断言，非绊线**（2026-11-21 定性订正）：此前记的「稳态残差 9.34375px
 *    ＝半个光标盒、实现按盒底边对中」是**点中心带**的落点——M1-87 spec 3 死区
 *    （±1 行高、兜底 24px）在那儿合法不滚，9.34 就是那一停，`waitCentered` 的
 *    25px 容差也照收。换成死区外的 0.25 带激励后，稳态 scrollTop 让光标盒中心
 *    真落在帧中心（rect 473.66–492.66 → 482.92–501.92，帧中心 492.5）：探针
 *    `/tmp/qa-m195-probe7.log` 实测 dev **−0.08px**，点击落地当帧即定、连打 20 键
 *    逐键恒 −0.08（零漂移）。故 ±2px 按 Chief 令固定、不放宽；`test.fail` 壳按门禁
 *    口径删（先见 run5「expected to fail, but passed」＋本探针轨迹），断言未改一字。
 * ⑥ 边界 toggle：文首/文末开启后**首个输入键**即入 30% 带（余量存在的直接行为面）。
 *    注：开关事务本身按裁定③**锚定不跳位**（光标保持原视位、不主动居中），所以
 *    「入带」的采样点在开启后的首个输入键——这是票面语义的机读落点，不是放宽。
 */
import { expect, test, type Page } from '@playwright/test'

import { getEditorSelection, loadMarkdown, openApp, requireBridge, toLf } from './bridge'

/** 合成 20,000 行（标题/列表/段落按行号固定，确定性；远长于视口）。 */
const FIXTURE_LINES = 20_000
const fixtureLines: string[] = []
for (let i = 1; i <= FIXTURE_LINES; i += 1) {
  if (i % 7 === 1) fixtureLines.push(`## 第${i}节`)
  else if (i % 5 === 0) fixtureLines.push(`- 第${i}项列表`)
  else fixtureLines.push(`第${i}行正文，用于合成长文档的排版与滚动测试。`)
}
/** 归一化后喂桥（编辑器内部只见 `\n`）。 */
const DOC = toLf(fixtureLines.join('\n'))

/** 验收①「视口中带」机读定义：偏差 ≤ 30% × 可视帧高。 */
const BAND_RATIO = 0.3
/** 每档连续输入键数（票面：三档各 ≥20 键）。 */
const KEYS_PER_LEG = 20

interface ScrollSnapshot {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
  maxScroll: number
  /** 光标行中心相对 `.cm-scroller` 顶边偏移 px（翻转锚定量）。 */
  caretCenterRel: number | null
  /** 光标盒顶边在**视口坐标系**里的 `rect.top` px（负值＝该行已滚出视口上沿）。加性字段，
   *  M1-185 中部格「确实离开首屏」自证用，不改既有字段与阈值。 */
  caretTopAbs: number | null
  /** 光标中心 vs 可视帧中心偏差 px（带宽/紧线判据量）。 */
  visualDeviation: number | null
  /** 光标中心 vs `sc.clientHeight` 中心的偏差 px（M1-87 原口径，只作等待/对照）。 */
  scrollerDeviation: number | null
  /** 可视帧高 px（scroller ∩ .cm-editor ∩ 窗口）。 */
  visualFrameHeight: number
  /** 滚动盒溢出可视帧 px（>0＝盒子被撑高、内容溢出编辑器容器）。 */
  boxOverflow: number
  /** M1-87 紧线：max(光标盒高, 24)＋1px 舍入余量。 */
  tolerance: number | null
}

type MeasuredSnapshot = ScrollSnapshot & {
  caretCenterRel: number
  caretTopAbs: number
  visualDeviation: number
  tolerance: number
}

/** 停帧量 rect（m1-87 同款量法：原生选区 caret rect；折叠 caret 退到行盒）。 */
const snapshot = (page: Page): Promise<ScrollSnapshot | null> =>
  page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    const edEl = document.querySelector('.cm-editor')
    const edRect = edEl ? edEl.getBoundingClientRect() : scRect
    const frameTop = Math.max(scRect.top, edRect.top, 0)
    const frameBottom = Math.min(scRect.bottom, edRect.bottom, window.innerHeight)
    const visualFrameHeight = Math.max(0, frameBottom - frameTop)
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
      const anchor = sel ? sel.anchorNode : null
      const lineEl = (anchor instanceof Element ? anchor : (anchor?.parentElement ?? null))?.closest(
        '.cm-line',
      )
      if (lineEl) {
        rect = lineEl.getBoundingClientRect()
        boxH = rect.height
      }
    }
    let caretCenterRel: number | null = null
    let caretTopAbs: number | null = null
    let visualDeviation: number | null = null
    let scrollerDeviation: number | null = null
    let tolerance: number | null = null
    if (rect && boxH > 0) {
      caretCenterRel = rect.top - scRect.top + boxH / 2
      caretTopAbs = rect.top
      visualDeviation = Math.abs(rect.top + boxH / 2 - (frameTop + visualFrameHeight / 2))
      scrollerDeviation = Math.abs(rect.top + boxH / 2 - (scRect.top + sc.clientHeight / 2))
      tolerance = Math.max(boxH, 24) + 1
    }
    return {
      scrollTop: sc.scrollTop,
      clientHeight: sc.clientHeight,
      scrollHeight: sc.scrollHeight,
      maxScroll: Math.max(0, sc.scrollHeight - sc.clientHeight),
      caretCenterRel,
      caretTopAbs,
      visualDeviation,
      scrollerDeviation,
      visualFrameHeight,
      boxOverflow: Math.max(0, scRect.bottom - Math.min(edRect.bottom, window.innerHeight)),
      tolerance,
    }
  })

/** 快照缺 caret 量测即抛（不许把 null 当 0 洗成假绿）。 */
async function mustSnapshot(page: Page, why: string): Promise<MeasuredSnapshot> {
  const snap = await snapshot(page)
  if (
    !snap ||
    snap.caretCenterRel === null ||
    snap.caretTopAbs === null ||
    snap.visualDeviation === null ||
    snap.tolerance === null
  ) {
    throw new Error(`caret 量测缺失（${why}）：选区不在编辑器内或行盒不可量`)
  }
  return {
    ...snap,
    caretCenterRel: snap.caretCenterRel,
    caretTopAbs: snap.caretTopAbs,
    visualDeviation: snap.visualDeviation,
    tolerance: snap.tolerance,
  }
}

/**
 * 点可视帧内某个带的可见行（真实鼠标点击 → CM6 posAtCoords → selectionSet）。
 * band：'top'＝首条可见行；'center'＝中心最近的可见行；'bottom'＝末条可见行；
 * 数字＝可视帧内首条 top ≥ 该分数位置的行（0.25＝上带，用于「离中心足够远、迫使稳态腿
 * 真执行一次居中」——M1-87 spec 3 死区 ±1 行高内故意不滚，点在中心带上测不到居中）。
 * 偏好非空行（空行没有文字，文本类对照会退化成 ''）。
 */
async function clickLineAt(
  page: Page,
  band: 'top' | 'center' | 'bottom' | number,
): Promise<{ x: number; y: number; text: string }> {
  const point = await page.evaluate((where) => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const scRect = sc.getBoundingClientRect()
    const edEl = document.querySelector('.cm-editor')
    const edRect = edEl ? edEl.getBoundingClientRect() : scRect
    const frameTop = Math.max(scRect.top, edRect.top, 0)
    const frameBottom = Math.min(scRect.bottom, edRect.bottom, window.innerHeight)
    const centerOf = (el: Element): number => {
      const r = el.getBoundingClientRect()
      return r.top + r.height / 2
    }
    const visible = (Array.from(document.querySelectorAll('.cm-content .cm-line')) as HTMLElement[]).filter(
      (el) => {
        const r = el.getBoundingClientRect()
        return r.height > 0 && r.bottom > frameTop && r.top < frameBottom
      },
    )
    if (visible.length === 0) return null
    const nonEmpty = visible.filter((el) => (el.textContent ?? '').trim() !== '')
    const pool = nonEmpty.length > 0 ? nonEmpty : visible
    let target: HTMLElement
    if (where === 'top') {
      target = pool[0]
    } else if (where === 'bottom') {
      target = pool[pool.length - 1]
    } else if (where === 'center') {
      const mid = frameTop + (frameBottom - frameTop) / 2
      target = pool.reduce((best, el) =>
        Math.abs(centerOf(el) - mid) < Math.abs(centerOf(best) - mid) ? el : best,
      )
    } else {
      const edge = frameTop + (frameBottom - frameTop) * where
      target = pool.find((el) => el.getBoundingClientRect().top >= edge) ?? pool[pool.length - 1]
    }
    const r = target.getBoundingClientRect()
    // 点位夹回可视帧内（贴边行半裁时仍点在行内，不点到编辑器外）
    const y = Math.min(Math.max(r.top + r.height / 2, frameTop + 2), frameBottom - 2)
    return { x: r.left + r.width / 2, y, text: (target.textContent ?? '').trim() }
  }, band)
  if (!point) throw new Error(`band=${band} 可视帧内无可点行`)
  await page.mouse.click(point.x, point.y)
  return point
}

/** 轮询到「光标行在 M1-87 紧带内」（scroller 帧，M1-87 原始口径，一字不动）。 */
async function waitCentered(page: Page): Promise<void> {
  await expect
    .poll(
      async () => {
        const snap = await snapshot(page)
        if (!snap || snap.visualDeviation === null || snap.tolerance === null) return false
        // M1-87 紧线用 scroller 帧（deviation）判；这里只有 visualDeviation，故按
        // 同一容差先判可视帧——两者在正确几何下同值（滚动盒＝可视帧）。
        return snap.visualDeviation <= snap.tolerance
      },
      { message: '开态中部：光标行应回 M1-87 紧带（≤ max(行高,24)+1，可视帧口径）', timeout: 5_000 },
    )
    .toBe(true)
}

/**
 * 每键后 settle：两帧 rAF（等 requestMeasure 的 read→write 落地）＋120ms 余量，
 * 单点采样（票面「每键后 settle≈120ms 单点采样」）。
 */
async function settle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      }),
  )
  await page.waitForTimeout(120)
}

interface BandException {
  key: number
  deviation: number
  band: number
}

/** 开态下逐键输入并采样；返回偏差 > 30% 可视帧的例外清单（0 例外才算过）。 */
async function typeAndCollect(page: Page, keys: number, label: string): Promise<BandException[]> {
  const exceptions: BandException[] = []
  for (let i = 1; i <= keys; i += 1) {
    await page.keyboard.insertText('测')
    await settle(page)
    const snap = await mustSnapshot(page, `${label} 第${i}键`)
    const band = snap.visualFrameHeight * BAND_RATIO
    if (snap.visualDeviation > band) {
      exceptions.push({ key: i, deviation: snap.visualDeviation, band })
    }
  }
  return exceptions
}

/** 关态负控：等可能的异步 measure 落地后，断言「没有被拉回居中带」。 */
async function expectNotCentered(page: Page, why: string): Promise<void> {
  await page.waitForTimeout(300)
  const snap = await mustSnapshot(page, why)
  expect(snap.visualDeviation, why).toBeGreaterThan(snap.tolerance)
}

/**
 * 容器度量（50vh 按 window.innerHeight 解析）。
 *
 * 修复笔 `77ea55c` 起余量挂点从滚动盒挪到 `.cm-content`（撑高机理：全局 box-sizing:
 * border-box＋CM6 base `.cm-scroller{height:100%}`，padding 总量 2×50vh=100vh 超过盒高，
 * 内容高度被钳 0、盒膨胀到 padding 总量＝735→900；`min-height:0` 对钳位无效）。
 * 故两处都读：余量真实落点＝content；滚动盒自身 padding 恒 0（严格类门不许回填）。
 */
interface ScrollerMetrics {
  /** `.cm-scroller` 自身 paddingTop（修复后开态也应为 0：padding 已挪到 content）。 */
  paddingTop: number
  paddingTopText: string
  /** `.cm-content` 的 paddingTop——50vh 余量的真实落点（关态回 CM6 基线 4px）。 */
  contentPaddingTop: number
  contentPaddingTopText: string
  scrollHeight: number
  innerHeight: number
  editorHeight: number
  typewriterClass: boolean
}

const scrollerMetrics = (page: Page) =>
  page.evaluate((): ScrollerMetrics | null => {
    const sc = document.querySelector('.cm-scroller')
    if (!sc) return null
    const cs = getComputedStyle(sc)
    const content = sc.querySelector('.cm-content')
    const ccs = content ? getComputedStyle(content) : null
    const ed = document.querySelector('.cm-editor')
    return {
      paddingTop: parseFloat(cs.paddingTop),
      paddingTopText: cs.paddingTop,
      contentPaddingTop: ccs ? parseFloat(ccs.paddingTop) : Number.NaN,
      contentPaddingTopText: ccs ? ccs.paddingTop : 'missing',
      scrollHeight: sc.scrollHeight,
      innerHeight: window.innerHeight,
      editorHeight: ed ? ed.getBoundingClientRect().height : sc.getBoundingClientRect().height,
      typewriterClass: sc.classList.contains('md-typewriter'),
    }
  })

async function mustMetrics(page: Page, why: string): Promise<ScrollerMetrics> {
  const m = await scrollerMetrics(page)
  if (!m) throw new Error(`.cm-scroller 不在位（${why}）`)
  return m
}

/**
 * M1-185 四格表（Chief 2026-11-24 群令：{未修／修后} × {顶部冷装载／中部光标}）的采法位。
 * 两个格共用同一支序列函数，**唯一差异就是这处光标定位**：
 * - 'top'：冷装载 `Control+Home`（无滚动，票面 ⑤ 现行主采法）；
 * - 'mid'：滚动盒滚到文档中部再点可视帧中心行（票面复现口径「中部光标」）。
 * 点位必须自证（Chief 04:22Z 纪律）：顶部断 `anchor=0`＋`scrollTop≤1`；中部断 anchorLine
 * 落在文档 40%–60% 带内＋`scrollTop` 真滚过（>1/4 视口高）——称谓不算证据。
 */
type ColdCursorSpot = 'top' | 'mid'

const DOC_LINE_COUNT = DOC.split('\n').length

/** doc 坐标 →行号（1 基；只看 `\n`，与 CM6 归一化同系）。 */
function lineOfDocPos(pos: number): number {
  let line = 1
  const end = Math.min(Math.max(pos, 0), DOC.length)
  for (let i = 0; i < end; i += 1) if (DOC.charCodeAt(i) === 10) line += 1
  return line
}

interface ColdToggleReadout {
  /** 格标签（`⑤-top`／`⑤-mid`）：READOUT 靠它把 tag=top／tag=mid 两格分开取，不靠称。 */
  tag: string
  spot: ColdCursorSpot
  anchor: number
  anchorLine: number
  docLines: number
  scrollTopB0: number
  scrollTopB1: number
  scrollTopB2: number
  /** B0／B1／B2 三拍的 content `scrollHeight`——**仅诊断读数、不入任何断言**（高度量，
   *  M1-185 关票令 05:44Z 口径：它量的是 CM6 lazy measure 的账面修正，与用户可见面无关）。 */
  b0: number
  b1: number
  b2: number
  /** 暖机（滚底→回顶）后的 scrollHeight，**仅诊断读数、不入判据**（A 机制已被否）。 */
  hNorm: number
  /** 视口系光标盒顶边 px（B0／B1／B2），加性取证字段：与 scrollTop 一起说明点位是怎么过的。 */
  caretTopAbsB0: number
  caretTopAbsB1: number
  caretTopAbsB2: number
  /** 中部格伪中部门实际走通的支路；顶部格为 n/a。 */
  midGuardBranch: string
}

/** 冷装载光标定位（两格唯一差异）。 */
async function placeColdCursor(page: Page, spot: ColdCursorSpot): Promise<void> {
  if (spot === 'top') {
    await page.keyboard.press('Control+Home')
  } else {
    await page.evaluate(() => {
      const sc = document.querySelector('.cm-scroller')
      if (!sc) return
      sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight) / 2
    })
    await page.waitForTimeout(300)
    await clickLineAt(page, 'center')
  }
  await page.waitForTimeout(300)
}

/**
 * ⑤ 序列主体（顶部/中部两格共用同一支函数）：
 * B0＝翻转前、B1＝一轮 ON→OFF 的 +300ms、B2＝二轮 ON→OFF 的 +300ms。
 * 结构性断言两格都跑：类门摘净、padding 回基线、滚动盒不残留撑高、关态方向键不被拉回。
 * **数值判据只有中部一格一条**（Chief 2026-11-24 05:44Z 令）：
 * `|caretTopAbs(B1) − caretTopAbs(B0)| ≤ 1`——可见位移门。顶部格不设数值判据（恒绿面，
 * 留着比没有更坏）；`scrollHeight` 三拍只落 READOUT，不进断言。返回值落 READOUT 绝对数
 * （每发都要报 tag＋anchorLine＋三拍 caretTopAbs＋scrollTop）。
 */
async function runColdToggleSequence(
  page: Page,
  spot: ColdCursorSpot,
  tag: string,
): Promise<ColdToggleReadout> {
  await placeColdCursor(page, spot)

  const b0 = await mustMetrics(page, `${tag} B0 翻转前`)
  const b0Snap = await mustSnapshot(page, `${tag} B0 翻转前`)
  const at0 = await getEditorSelection(page)
  expect(at0, `${tag} B0 点位自证：选区快照必须可读`).not.toBeNull()
  const anchor0 = at0 ? at0.anchor : -1
  const anchorLine = lineOfDocPos(anchor0)
  /** 中部格伪中部门实际由哪条支路通过（顶部格记 n/a）；判线时照此明写，不靠称。 */
  let midGuardBranch = 'n/a（顶部格无伪中部门）'
  if (spot === 'top') {
    expect(anchor0, `${tag} B0 点位自证：选区 anchor=0（doc 第 1 行，Control+Home 真生效）`).toBe(0)
    expect(b0Snap.scrollTop, `${tag} B0 采法：顶部光标、无滚动（scrollTop 应≈0）`).toBeLessThanOrEqual(
      1,
    )
  } else {
    expect(
      anchorLine,
      `${tag} B0 点位自证：中部光标须落文档 40%–60% 带（anchorLine=${anchorLine}，docLines=${DOC_LINE_COUNT}）`,
    ).toBeGreaterThanOrEqual(Math.floor(DOC_LINE_COUNT * 0.4))
    expect(
      anchorLine,
      `${tag} B0 点位自证：中部光标须落文档 40%–60% 带（anchorLine=${anchorLine}，docLines=${DOC_LINE_COUNT}）`,
    ).toBeLessThanOrEqual(Math.ceil(DOC_LINE_COUNT * 0.6))
    // 伪中部双门（Chief 04:22Z 令 ＋ 04:45Z 加严）：行号在 40%–60% 带内，**并且**该行确实
    // 不在首屏可视范围内——两条都过才算真中部。走的是哪条支路必须落 READOUT（midGuardBranch），
    // 判线时照此明写，不许用「中部」这个称替代证据。
    const offFirstScreen = b0Snap.caretTopAbs < 0 || b0Snap.scrollTop > b0Snap.clientHeight
    expect(
      offFirstScreen,
      `${tag} B0 采法：中部光标必须离开首屏可视范围（caretTopAbs=${b0Snap.caretTopAbs} 应为负，或 scrollTop=${b0Snap.scrollTop} > clientHeight=${b0Snap.clientHeight}）`,
    ).toBe(true)
    midGuardBranch =
      b0Snap.caretTopAbs < 0 && b0Snap.scrollTop > b0Snap.clientHeight
        ? 'caretTopAbs<0 && scrollTop>clientHeight'
        : b0Snap.caretTopAbs < 0
          ? 'caretTopAbs<0'
          : 'scrollTop>clientHeight'
  }
  expect(b0.typewriterClass, `${tag} B0：无 md-typewriter 类`).toBe(false)
  expect(b0.paddingTopText, `${tag} B0：滚动盒 paddingTop 恰 0px`).toBe('0px')
  expect(b0.contentPaddingTopText, `${tag} B0：.cm-content paddingTop 为 CM6 基线 4px`).toBe('4px')

  // 第一轮：ON → OFF（+300ms 采样，不等 1s）
  await page.keyboard.press('F9')
  await page.waitForTimeout(300)
  const on = await mustMetrics(page, `${tag} 第一轮开态`)
  expect(on.typewriterClass, `${tag} 开态：类门已挂`).toBe(true)
  expect(on.contentPaddingTop, `${tag} 开态：.cm-content paddingTop 为 50vh 余量`).toBeGreaterThan(0)
  expect(on.paddingTopText, `${tag} 开态：滚动盒 paddingTop 仍 0px`).toBe('0px')

  await page.keyboard.press('F9')
  await page.waitForTimeout(300)
  const b1 = await mustMetrics(page, `${tag} B1 第一轮关后 +300ms`)
  const b1Snap = await mustSnapshot(page, `${tag} B1 第一轮关后`)
  expect(b1.typewriterClass, `${tag} B1：类门已摘`).toBe(false)
  expect(b1.paddingTopText, `${tag} B1：滚动盒 paddingTop 恒 0px`).toBe('0px')
  expect(b1.contentPaddingTopText, `${tag} B1：.cm-content paddingTop 回基线 4px（无残留）`).toBe(
    '4px',
  )
  // 旧锚1（`|B1.scrollHeight − B0.scrollHeight| ≤ 150`）已删，不是放宽而是判据对象换掉：
  // 它量的是 CM6 lazy measure 的一次性账面修正（未修/修后同为 +288，纯滚动对照 +480 更大），
  // 落在用户不可见面上，恒红。M1-185 关票令 2026-11-24T05:37Z 定「量测口径误读，非产品回归」，
  // 新判据是可见位移，见 B2 拍之后的 `if (spot === 'mid')`。
  expect(b1Snap.boxOverflow, `${tag} B1：滚动盒不残留撑高`).toBeLessThanOrEqual(1)

  // 第二轮：ON → OFF，防累积
  await page.keyboard.press('F9')
  await page.waitForTimeout(300)
  await page.keyboard.press('F9')
  await page.waitForTimeout(300)
  const b2 = await mustMetrics(page, `${tag} B2 第二轮关后 +300ms`)
  const b2Snap = await mustSnapshot(page, `${tag} B2 第二轮关后`)
  expect(b2.typewriterClass, `${tag} B2：类门已摘`).toBe(false)
  expect(b2.contentPaddingTopText, `${tag} B2：.cm-content paddingTop 回基线 4px`).toBe('4px')
  expect(b2Snap.boxOverflow, `${tag} B2：滚动盒不残留撑高`).toBeLessThanOrEqual(1)

  // **中部格唯一数值门**（Chief 2026-11-24 05:44Z 令）：滚动补偿之后的可见位移。
  // 顶部格不设判据——`anchor=0`／`scrollTop 0→0`／`caretTop Δ0`，任何阈值都恒绿。
  // 失败串带齐判线要用的五样：三拍 caretTopAbs＋两拍 scrollTop＋anchorLine＋midGuardBranch。
  // 旧锚2（`|B2.scrollHeight − B1.scrollHeight| ≤ 1`）是高度量，按「高度量绝不进断言」出断言、
  // 只落 READOUT；二轮零累积在可见面上的读数一并写进本门失败串（B2 拍）。
  if (spot === 'mid') {
    expect(
      Math.abs(b1Snap.caretTopAbs - b0Snap.caretTopAbs),
      `${tag} 可见位移门：一轮关后光标盒顶边视口位移 ≤1px（caretTopAbs B0=${b0Snap.caretTopAbs}／B1=${b1Snap.caretTopAbs}／B2=${b2Snap.caretTopAbs}；scrollTop B0=${b0Snap.scrollTop}／B1=${b1Snap.scrollTop}；anchorLine=${anchorLine}；docLines=${DOC_LINE_COUNT}；midGuardBranch=${midGuardBranch}）`,
    ).toBeLessThanOrEqual(1)
  }

  // 关态恢复原生：方向键移动不被拉回居中带（若开关没真关，这里必红）
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown')
  await expectNotCentered(page, `${tag} 关态方向键移动后不被拉回居中带（恢复原生滚动）`)

  // 诊断尾巴（断言全部跑完才动，绝不回喂判据）：暖机（滚底→回顶）后再测一次，只落读数。
  // `hNorm` 严禁进入任何断言串／失败消息／票面判据——只许出现在 `[M1-185-READOUT]` 读数列里
  // （Chief 04:42Z 令；A 机制「归一化暖机基线」已被否，暖机只作诊断）。
  await page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (sc) sc.scrollTop = Math.max(0, sc.scrollHeight - sc.clientHeight)
  })
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const sc = document.querySelector('.cm-scroller')
    if (sc) sc.scrollTop = 0
  })
  await page.waitForTimeout(300)
  const warmed = await mustMetrics(page, `${tag} hNorm 暖机后（仅诊断）`)

  return {
    tag,
    spot,
    anchor: anchor0,
    anchorLine,
    docLines: DOC_LINE_COUNT,
    scrollTopB0: b0Snap.scrollTop,
    scrollTopB1: b1Snap.scrollTop,
    scrollTopB2: b2Snap.scrollTop,
    b0: b0.scrollHeight,
    b1: b1.scrollHeight,
    b2: b2.scrollHeight,
    hNorm: warmed.scrollHeight,
    caretTopAbsB0: b0Snap.caretTopAbs,
    caretTopAbsB1: b1Snap.caretTopAbs,
    caretTopAbsB2: b2Snap.caretTopAbs,
    midGuardBranch,
  }
}

test.describe('M1-95：打字机模式文首/文末余量（±50vh）', () => {
  // 20,000 行合成 fixture 的装载与逐键采样比普通用例重（票面钦定 fixture），
  // 显式放宽本组超时——这是装置成本，不是拿余量盖红（票面 e2e 草稿）。
  test.describe.configure({ timeout: 120_000 })

  test.beforeEach(async ({ page }) => {
    await openApp(page)
    await requireBridge(page)
    await loadMarkdown(page, DOC, 'm1-95-margin.md')
    // 取焦点：Ctrl+Home/End 与 insertText 都要编辑器持焦（否则选区不在编辑器内）
    await clickLineAt(page, 'center')
    await page.waitForTimeout(150)
  })

  test('① 文首档：开→≥20 键每键入 30% 带 0 例外；paddingTop≈innerHeight/2、余量存在', async ({
    page,
  }) => {
    // 文首：光标落首行，再开启——余量存在的直接行为面
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)

    const opened = await mustMetrics(page, '文首开启后')
    expect(opened.typewriterClass, '开态：.cm-scroller 挂 md-typewriter 类（严格类门）').toBe(true)
    expect(
      Math.abs(opened.contentPaddingTop - opened.innerHeight / 2),
      '50vh 按窗口解析：.cm-content 的 paddingTop ≈ innerHeight / 2',
    ).toBeLessThanOrEqual(1.5)
    expect(opened.paddingTopText, '滚动盒自身 paddingTop 恒 0（余量已改挂 content，不撑盒）').toBe(
      '0px',
    )
    expect(opened.scrollHeight, '余量存在：scrollHeight 应显著大于视口').toBeGreaterThan(
      opened.innerHeight * 2,
    )
    // 不断 scrollTop > 0：实测开态文首 scrollTop 可合法为 0（50vh 上余量本身已让首行
    // 落在死区，居中无需滚动）；余量存在由上面 paddingTop 机读钉住。

    const exceptions = await typeAndCollect(page, KEYS_PER_LEG, '文首档')
    expect(exceptions, `文首档 ${KEYS_PER_LEG} 键内每键偏差 ≤ 30% 可视帧带（0 例外）`).toEqual([])
  })

  test('② 中部档：≥20 键入带 0 例外；终态紧线命中可视帧中心、滚动盒不溢出容器', async ({
    page,
  }) => {
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)
    // 激励必须**迫使实现真去居中**，不能点在中心带上：M1-87 spec 3 死区＝光标中心距
    // 视口中心 ≤1 行高（兜底 24px）时**故意不滚**（防长段微抖）。点在中心附近的命中行
    // 天然落在死区里，落点残差就是 9.34px（5/5 同值，`/tmp/qa-m195-noise.log`），那不是
    // 居中算错，是死区合法吸收——拿它去撞 ±2px 线等于判死区本身。故点 0.25 带（离中心
    // ≈166px，远在死区外），让稳态腿真的执行一次居中：实测 dev −0.08px
    // （`/tmp/qa-m195-probe7.log`）。
    await clickLineAt(page, 0.25)
    await waitCentered(page)

    const exceptions = await typeAndCollect(page, KEYS_PER_LEG, '中部档')
    expect(exceptions, `中部档 ${KEYS_PER_LEG} 键内每键偏差 ≤ 30% 可视帧带（0 例外）`).toEqual([])

    const final = await mustSnapshot(page, '中部档终态')
    expect(
      final.visualDeviation,
      '中部档终态：光标居中于**可视帧**（≤ max(行高,24)+1；M1-87 紧线一字不动）',
    ).toBeLessThanOrEqual(final.tolerance)
    // Chief 2026-11-21 令的 ±2px 那条另立用例（⑦，现为真断言）：本条只判 M1-87 紧线，
    // 既不在这里放宽、也不在这里拿 ±2px 判死；⑦ 用同一条激励单独钉精度。
    // M1-95 padding 不许把滚动盒撑出编辑器容器：撑高会让「居中」按错中心算
    expect(final.boxOverflow, '开态：滚动盒不许溢出编辑器可视帧（padding 只该加滚动余量）').toBeLessThanOrEqual(1)
  })

  test('③ 文末档：Ctrl+End→开→≥20 键每键入 30% 带 0 例外', async ({ page }) => {
    await page.keyboard.press('Control+End')
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)

    const opened = await mustMetrics(page, '文末开启后')
    expect(opened.typewriterClass, '开态：.cm-scroller 挂 md-typewriter 类').toBe(true)

    const exceptions = await typeAndCollect(page, KEYS_PER_LEG, '文末档')
    expect(exceptions, `文末档 ${KEYS_PER_LEG} 键内每键偏差 ≤ 30% 可视帧带（0 例外）`).toEqual([])
  })

  test('④ 切换锚定：开/关两侧 caret 视位不变（±2px，修法裁定③，视觉零跳）', async ({
    page,
  }) => {
    // 关态中部定住光标，量基线
    const base = await mustSnapshot(page, '切换前基线')
    const baseMetrics = await mustMetrics(page, '切换前基线')
    expect(baseMetrics.typewriterClass, '关态基线：无 md-typewriter 类').toBe(false)

    // 开：±P 对冲（scrollTop 同步 ±P）后 caret 在视口内位置不变
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)
    const on = await mustSnapshot(page, '开态')
    const onMetrics = await mustMetrics(page, '开态')
    expect(onMetrics.typewriterClass, '开态：类门已挂').toBe(true)
    expect(
      Math.abs(on.caretCenterRel - base.caretCenterRel),
      '开：caret 在视口内位置不变（±2px；裁定③不跳位；scrollTop 对冲合法改动）',
    ).toBeLessThanOrEqual(2)

    // 关：余量归零的对冲补偿，caret 视位仍不变
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)
    const off = await mustSnapshot(page, '关态')
    const offMetrics = await mustMetrics(page, '关态')
    expect(offMetrics.typewriterClass, '关态：类门已摘（严格类门，无残留）').toBe(false)
    expect(
      Math.abs(off.caretCenterRel - base.caretCenterRel),
      '关：caret 在视口内位置不变（±2px；±P 对冲合法改 scrollTop，不断 scrollTop 同值）',
    ).toBeLessThanOrEqual(2)
  })

  /**
   * ⑤ 关态回归（M1-185 判线改版，2026-11-24）——**冷装载、顶部光标、不暖机**：
   *
   * 采法锁死「顶部光标、无滚动」：`Control+Home` 后断言选区 anchor=0（第 1 行）且
   * `scrollTop ≤ 1`——点位自证（Chief 04:22Z 纪律：点位必须报行号＋scrollTop，称谓不算证据）。
   * 三道前置校验（anchor=0／scrollTop≤1／关态无类门且两处 padding 在基线）一个不删。
   *
   * **顶部格不设数值判据**（Chief 2026-11-24 05:44Z 裁定）：B0／B1／B2 三拍的可见位移恒为 0
   * （`anchor=0`、`scrollTop 0→0`、`caretTop Δ0`），换什么阈值都恒绿；那种断言留在主干里比
   * 没有更坏——以后有人会以为它在测。**但顶部仍要跑**：不判不等于不跑，跑过且点位对
   * （`anchorLine=0`＋两拍 `scrollTop` 原值）必须落 READOUT 自证。
   *
   * 旧的 `|B1.scrollHeight − B0.scrollHeight| ≤ 150`（锚1）已删：M1-185 关票令
   * 2026-11-24T05:37Z 定性「量测口径误读，非产品回归」——它量的是 CM6 lazy measure 的一次性
   * 账面修正（未修/修后同为 +288，纯滚动对照 +480 更大），落在用户不可见面上，永远红。
   * 高度量（`scrollHeight`／heightMap）自此只进 `[M1-185-READOUT]`，绝不进断言。
   *
   * 判据归属：中部格（⑤b）是唯一的数值门 `|caretTopAbs(B1) − caretTopAbs(B0)| ≤ 1`；两格的
   * padding 回基、滚动盒不残留撑高、关态方向键不被拉回居中带照旧是结构性断言。
   */
  test('⑤ 关态回归（顶部光标）：padding 回基线、滚动盒不残留撑高、关态方向键不拉回；高度量只落 READOUT 不设数值判据', async ({
    page,
  }) => {
    // 顶部是恒绿面，仍然跑：READOUT 的 anchorLine=0 与两拍 scrollTop 就是「跑过且点位对」的自证。
    const readout = await runColdToggleSequence(page, 'top', '⑤-top')
    // 绝对数落 stdout（跑批日志即证据；每发都要报 tag＋anchorLine＋scrollTop＋三拍 caretTopAbs）
    console.log(`[M1-185-READOUT] ${JSON.stringify(readout)}`)
  })

  /**
   * ⑤b 关态回归（中部光标）——**唯一的数值门在这里**。
   *
   * 判据：`|caretTopAbs(B1) − caretTopAbs(B0)| ≤ 1`，即滚动补偿之后的**可见位移**。
   * 依据（M1-185 关票令 05:37Z ＋ Core 诊断）：中部 toggle 一轮 hm +239.922 是账面修正，
   * 而 caretTop 只从 419.83 走到 419.81（Δ−0.02px）、scrollTop 的 +144 被滚动补偿吃掉——
   * 用户看不见那一跳。失败串带三拍 caretTopAbs＋两拍 scrollTop＋anchorLine＋midGuardBranch。
   */
  test('⑤b 关态回归（中部光标）：可见位移门 |caretTopAbs(B1)−caretTopAbs(B0)| ≤ 1，同协议只换首步光标位', async ({
    page,
  }) => {
    // 票面复现口径的采法位：钻到底再回顶那种「暖机」不做（那是被否的 A 机制），
    // 中部这一格只把光标真放到文档中部，其余（B0/B1/B2、+300ms、同一支函数）与 ⑤ 相同。
    const readout = await runColdToggleSequence(page, 'mid', '⑤-mid')
    console.log(`[M1-185-READOUT] ${JSON.stringify(readout)}`)
  })

  test('⑥ 边界 toggle：文首/文末开启后首个输入键即入 30% 带（toggle 本身锚定不跳位）', async ({
    page,
  }) => {
    // 注：开关事务按裁定③锚定不跳位（光标保持原视位），「入带」的采样点＝开启后
    // 首个输入键（该键触发居中 measure，余量让首/末行也能进带）。

    // 文首：Ctrl+Home → 开 → 首个输入键入带
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)
    const topMetrics = await mustMetrics(page, '文首 toggle 后')
    expect(topMetrics.typewriterClass, '文首开：类门已挂').toBe(true)
    await page.keyboard.insertText('首')
    await settle(page)
    const top = await mustSnapshot(page, '文首 toggle 后首键')
    expect(top.visualDeviation, '文首开：首个输入键后首行入 30% 可视帧带').toBeLessThanOrEqual(
      top.visualFrameHeight * BAND_RATIO,
    )

    // 关 → 文末：Ctrl+End → 开 → 首个输入键入带
    await page.keyboard.press('F9')
    await page.waitForTimeout(200)
    const midMetrics = await mustMetrics(page, '文末切换前（关）')
    expect(midMetrics.typewriterClass, '关：类门已摘').toBe(false)
    await page.keyboard.press('Control+End')
    await page.waitForTimeout(200)
    await page.keyboard.press('F9')
    await page.waitForTimeout(300)
    const bottomMetrics = await mustMetrics(page, '文末 toggle 后')
    expect(bottomMetrics.typewriterClass, '文末开：类门已挂').toBe(true)
    await page.keyboard.insertText('尾')
    await settle(page)
    const bottom = await mustSnapshot(page, '文末 toggle 后首键')
    expect(bottom.visualDeviation, '文末开：首个输入键后末行入 30% 可视帧带').toBeLessThanOrEqual(
      bottom.visualFrameHeight * BAND_RATIO,
    )
  })
  /**
   * ⑦ 居中点精度 ±2px（Chief 2026-11-21 群令）——**真断言**（2026-11-21 定性订正）。
   *
   * 订正前的旧记录「开态稳态光标盒底边落在可视帧中心、墨迹中心高 9.34375px」测的是
   * **点中心带**的落点：那一带离中线仅 9.25–9.34px，落在 M1-87 spec 3 死区（±1 行高、
   * 兜底 24px）里，`centeredScrollTop` 按设计不滚，9.34 就是那一停；`waitCentered` 的
   * 25px 容差也照收。同一条激励在修复笔前测到 82.5px，是盒子被 padding 撑高的产物。
   *
   * 真居中（点 0.25 带，离中线 ≈166px，死区外）实测：scrollTop 446→280、光标盒
   * 473.66–492.66 → 482.92–501.92、帧中心 492.5 → dev **−0.08px**；连打 20 键逐键恒
   * −0.08（探针 `/tmp/qa-m195-probe7.log`，probe6 另证 8 键零漂移）。故 ±2px 固定、
   * 不放宽；`test.fail` 壳按门禁口径删除（先见 run5「expected to fail, but passed」），
   * 断言未改一字。
   */
  test('⑦ 居中点精度：开态稳态光标盒中心落在可视帧中心 ±2px', async ({ page }) => {
    await page.keyboard.press('F9')
    await page.waitForTimeout(150)
    // 同 ②：必须点死区外，迫使稳态腿真执行一次居中
    await clickLineAt(page, 0.25)
    await waitCentered(page)
    const snap = await mustSnapshot(page, '⑦ 居中点精度')
    expect(
      snap.visualDeviation,
      '开态稳态：光标盒中心落在可视帧中心 ±2px（Chief 2026-11-21 令）',
    ).toBeLessThanOrEqual(2)
  })

})
