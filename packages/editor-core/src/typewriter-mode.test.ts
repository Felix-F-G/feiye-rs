// @vitest-environment jsdom
/**
 * M1-87 打字机模式红测（先红后绿，2026-11-17）。
 *
 * 断言面按票面 spec（m1-87-typewriter-mode.md「spec」节）钉数值：
 * - 居中判线＝光标行垂直中心与视口中心偏差 ≤ 1 行行高；死区内不滚动（防抖）；
 * - 边界 clamp [0, scrollHeight − clientHeight]（顶部/底部贴边，不制造空白滚动区）；
 * - 关闭不跳：关闭事务不碰 scrollDOM.scrollTop、applyScroll 不被调；
 * - 关态零开销：常驻注册＋关态首行早退（零 facet 读、零 measure、零滚动），measures 恒 0（结构断言，不是「应该没有」）；
 * - 每事务最多一次 measure 请求（计数缝钉死，守卫防 0=0 假绿）。
 *
 * 缝设计（M1-76 blockCache 缝、M1-86 counters 缝先例）：scrollProbe / applyScroll /
 * counters 经 options 注入。生产默认走 coordsAtPos 与 scrollDOM 赋值；测试注入
 * 假 probe（喂固定 ScrollInput）＋ spy applyScroll，jsdom 无 layout 也能全测
 * probe→centeredScrollTop→apply 的集成路径。
 *
 * 键入路径纪律（M1-10）：真实 view.dispatch 带 selection 的事务。
 */
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
  centeredScrollTop,
  setTypewriterMode,
  typewriterMode,
  typewriterModeOn,
  type ScrollInput,
  type TypewriterCounters,
} from './typewriter-mode'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** 纯函数组：直接喂坐标，不经过 view。 */
describe('centeredScrollTop（纯函数，spec 判线钉死）', () => {
  const base: ScrollInput = {
    cursorCenter: 1000, // 光标行垂直中心（scrollDOM 内容坐标）
    lineHeight: 24,
    scrollTop: 100,
    clientHeight: 600,
    scrollHeight: 5000,
  }

  test('偏差超死区：目标＝cursorCenter − clientHeight/2（居中）', () => {
    // 当前视口中心＝scrollTop + 300 ＝ 400；光标中心 1000，偏差 600 > 24 → 滚到 700
    expect(centeredScrollTop(base)).toBe(700)
  })

  test('死区内（偏差恰＝行高）：返回原 scrollTop，不滚动', () => {
    // 视口中心 400，cursorCenter＝424 → 偏差 24＝行高，死区内
    expect(centeredScrollTop({ ...base, cursorCenter: 424 })).toBe(100)
  })

  test('死区下边界外 1px：滚动', () => {
    // cursorCenter＝425 → 偏差 25 > 24 → 目标 125
    expect(centeredScrollTop({ ...base, cursorCenter: 425 })).toBe(125)
  })

  test('顶部 clamp：目标 < 0 取 0（首行贴边，不制造上方空白）', () => {
    // cursorCenter＝100 → 目标 −200 → clamp 0
    expect(centeredScrollTop({ ...base, cursorCenter: 100 })).toBe(0)
  })

  test('底部 clamp：目标 > maxScroll 取 maxScroll（末行贴边）', () => {
    // scrollHeight − clientHeight ＝ 4400；cursorCenter＝4900 → 目标 4600 → clamp 4400
    expect(centeredScrollTop({ ...base, cursorCenter: 4900 })).toBe(4400)
  })

  test('已居中且 scrollTop 合法：原值原样返回（同段打字视图不动）', () => {
    expect(centeredScrollTop({ ...base, cursorCenter: 380 })).toBe(100)
  })

  test('24px 兜底在：lineHeight 10、偏差 20 < 24 → 不滚（M1-87 QA 必改：兜底分支此前零测试面）', () => {
    // 若兜底失效（死区按 lineHeight=10 算），偏差 20 > 10 会滚到 720——断言不滚即钉住 Math.max
    expect(centeredScrollTop({ ...base, lineHeight: 10, cursorCenter: 420 })).toBe(100)
  })

  test('24px 兜底没过界：lineHeight 10、偏差 25 > 24 → 滚到居中目标', () => {
    // 钉兜底不虚高：偏差 25 必须滚（若兜底误写成更大值此条红）；目标＝425 − 300＝125
    expect(centeredScrollTop({ ...base, lineHeight: 10, cursorCenter: 425 })).toBe(125)
  })
})

/** 等一帧 measure 周期过去（write 阶段在 rAF 里跑）。 */
function flushFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
}

/** 生命周期装置：注入 probe（固定坐标）＋applyScroll spy＋measures 计数缝。 */
interface Rig {
  view: EditorView
  scrolls: number[]
  counters: TypewriterCounters
}

function makeView(
  doc: string,
  probe: () => ScrollInput | null,
  initial?: boolean,
): Rig {
  const scrolls: number[] = []
  const counters: TypewriterCounters = { measures: 0 }
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: 0 },
      extensions: [
        markdown(),
        typewriterMode({
          ...(initial === undefined ? {} : { initial }),
          scrollProbe: probe,
          applyScroll: (_view, top) => scrolls.push(top),
          counters,
        }),
      ],
    }),
    parent: document.body,
  })
  return { view, scrolls, counters }
}

/** 真实输入事务（带 selection，M1-10 纪律）：在 pos 处插入 text。 */
function type(view: EditorView, pos: number, text: string): void {
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
    userEvent: 'input.type',
  })
}

const LINES = Array.from({ length: 80 }, (_, i) => `line ${i} content`).join('\n')

describe('开关生命周期与缝（jsdom，结构断言）', () => {
  beforeEach(() => {
    document.body.textContent = ''
  })

  test('守卫：开态首次输入事务至少发起 1 次 measure（防 0=0 假绿）', () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 1000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }))
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    const before = rig.counters.measures
    type(rig.view, 10, 'x')
    expect(rig.counters.measures).toBeGreaterThan(before)
  })

  test('开态输入：applyScroll 恰收 clamp 后目标（probe→纯函数→apply 集成）', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 1000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }))
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    const n0 = rig.scrolls.length
    const m0 = rig.counters.measures
    type(rig.view, 10, 'x')
    // write 阶段在 rAF measure 里跑，等它落地（vi.waitFor 自带超时失败语义）
    await vi.waitFor(() => expect(rig.scrolls.length).toBe(n0 + 1))
    // 一次事务最多一次滚动调整（spec 6），目标＝1000 − 300＝700
    expect(rig.scrolls[n0]).toBe(700)
    // M1-87 QA 建议落实：measures 恰 +1 的直证（每事务一次 requestMeasure 的上界，不再只靠 scrolls 间接承载）
    expect(rig.counters.measures).toBe(m0 + 1)
  })

  test('死区内：applyScroll 不被调（长段落内微动不抖）', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 380, lineHeight: 24, scrollTop: 100, clientHeight: 600, scrollHeight: 5000 }))
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    const n0 = rig.scrolls.length
    type(rig.view, 10, 'x')
    await flushFrame()
    expect(rig.scrolls.length).toBe(n0)
  })

  test('关闭事务：applyScroll 不被调且 scrollDOM.scrollTop 字面不变（关闭不跳）', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 1000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }))
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    type(rig.view, 10, 'x')
    // 先让开态事务的 write 落地，n0 才是干净基线
    await vi.waitFor(() => expect(rig.scrolls.length).toBeGreaterThan(0))
    const n0 = rig.scrolls.length
    const domTop = rig.view.scrollDOM.scrollTop
    rig.view.dispatch({ effects: setTypewriterMode.of(false) })
    await flushFrame()
    expect(rig.scrolls.length).toBe(n0)
    expect(rig.view.scrollDOM.scrollTop).toBe(domTop)
  })

  test('关态连打：measures 恒 0 且 applyScroll 不被调（零每事务开销）', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 1000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }))
    for (let k = 0; k < 10; k += 1) type(rig.view, 10 + k, 'x')
    await flushFrame()
    expect(rig.counters.measures).toBe(0)
    expect(rig.scrolls.length).toBe(0)
  })

  test('probe 返 null（光标不可量，如行不在渲染树）：不滚动不抛', async () => {
    const rig = makeView(LINES, () => null)
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    const n0 = rig.scrolls.length
    expect(() => type(rig.view, 10, 'x')).not.toThrow()
    await flushFrame()
    expect(rig.scrolls.length).toBe(n0)
  })
})

describe('typewriterModeOn（只读信号，Host 接线红测消费）', () => {
  beforeEach(() => {
    document.body.textContent = ''
  })

  test('初值 false；包 effects 的 effect 派发后 true；再派 false 回 false（读的是 field 真值）', () => {
    const view = makeView(LINES, () => null).view
    expect(typewriterModeOn(view.state)).toBe(false)
    view.dispatch({ effects: setTypewriterMode.of(true) })
    expect(typewriterModeOn(view.state)).toBe(true)
    view.dispatch({ effects: setTypewriterMode.of(false) })
    expect(typewriterModeOn(view.state)).toBe(false)
  })

  test('守卫：裸传 StateEffect 不翻开关（M1-86 同款坑，静默丢弃不报错）', () => {
    const view = makeView(LINES, () => null).view
    // @ts-expect-error 故意裸传：运行时被静默丢掉，typecheck 面另由 tsc 拦规范写法
    view.dispatch(setTypewriterMode.of(true))
    expect(typewriterModeOn(view.state)).toBe(false)
  })

  test('无扩展的裸 state：返回 false 不抛（field 缺位走 fallback）', () => {
    const state = EditorState.create({ doc: 'x' })
    expect(typewriterModeOn(state)).toBe(false)
  })
})

/** M1-95 翻转腿的滚动度量 stub：scrollHeight 随类翻转 ±2P（jsdom 无布局，补出对冲可测的数值面）。 */
function stubScrollMetrics(view: EditorView, base: number, client: number, pad: number): void {
  const sd = view.scrollDOM
  Object.defineProperty(sd, 'clientHeight', { configurable: true, get: () => client })
  Object.defineProperty(sd, 'scrollHeight', {
    configurable: true,
    get() {
      return (this as HTMLElement).classList.contains('md-typewriter') ? base + 2 * pad : base
    },
  })
}

describe('M1-95 类门与锚定对冲（翻转腿，先红后绿）', () => {
  beforeEach(() => {
    document.body.textContent = ''
  })

  test('翻转腿排在两个 early-return 之前：裸 effect 事务（doc/selection 皆未变）也翻转类', () => {
    const rig = makeView(LINES, () => null)
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(false)
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(true)
    rig.view.dispatch({ effects: setTypewriterMode.of(false) })
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(false)
  })

  test('翻转开：一次对冲 measure，scrollTop += P（P＝单侧 padding，clamp 用翻转后新 max）', async () => {
    const rig = makeView(LINES, () => null)
    stubScrollMetrics(rig.view, 5000, 600, 600)
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    await flushFrame()
    expect(rig.view.scrollDOM.scrollTop).toBe(600)
    // 翻转腿不走稳态计数缝（counters 语义＝稳态 requestMeasure 事务数，M1-87 spec 6 不变）
    expect(rig.counters.measures).toBe(0)
  })

  test('翻转开·近底不被旧 max clamp：prevTop＝旧 max，目标＝prevTop+P 落在新 max 内', async () => {
    const rig = makeView(LINES, () => null)
    stubScrollMetrics(rig.view, 5000, 600, 600)
    rig.view.scrollDOM.scrollTop = 4400 // 旧 max＝5000−600
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    await flushFrame()
    // 旧 max clamp 会得 4400；按翻转后布局算＝5000（新 max 5600 内）——钉 requestMeasure 校正
    expect(rig.view.scrollDOM.scrollTop).toBe(5000)
  })

  test('翻转关：一次对冲 measure，scrollTop −= P，clamp 到翻转后新 max（关态贴边不造空白）', async () => {
    const rig = makeView(LINES, () => null)
    stubScrollMetrics(rig.view, 5000, 600, 600)
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    await flushFrame()
    rig.view.scrollDOM.scrollTop = 5600 // 开态新 max，贴底
    rig.view.dispatch({ effects: setTypewriterMode.of(false) })
    await flushFrame()
    // 理想锚 5600−600＝5000，但关后新 max＝5000−600＝4400 → clamp 4400
    expect(rig.view.scrollDOM.scrollTop).toBe(4400)
  })

  test('关态稳态零开销面（M1-95 扩）：翻转回关后连打——类缺席、measures 0、scrolls 0', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 1000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }))
    rig.view.dispatch({ effects: setTypewriterMode.of(true) })
    rig.view.dispatch({ effects: setTypewriterMode.of(false) })
    for (let k = 0; k < 10; k += 1) type(rig.view, 10 + k, 'x')
    await flushFrame()
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(false)
    expect(rig.counters.measures).toBe(0)
    expect(rig.scrolls.length).toBe(0)
  })
})

/**
 * M1-174 初值烘入：出生态就是开态。
 *
 * 类门是打字机模式唯一的 DOM 产物（padding 严格 .md-typewriter 类门），此前只在
 * 「模式值真变化」的事务里翻——出生即开要等 Host 补一次派发才点亮，首帧没有余量、
 * 光标行贴顶。烘入后要求：**建 view 那一刻类门就在**，不需要任何事务。
 */
describe('M1-174 初值烘入：出生即开（类门当场到位）', () => {
  beforeEach(() => {
    document.body.textContent = ''
  })

  test('initial:true：无任何派发，state 即开态且 .md-typewriter 类在建 view 时已在', () => {
    const rig = makeView(LINES, () => null, true)
    expect(typewriterModeOn(rig.view.state)).toBe(true)
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(true)
    rig.view.destroy()
  })

  test('初值缺省＝关：出生态与改前一致（不加类、不计数）', () => {
    const rig = makeView(LINES, () => null)
    expect(typewriterModeOn(rig.view.state)).toBe(false)
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(false)
    expect(rig.counters.measures).toBe(0)
    rig.view.destroy()
  })

  test('出生即开只翻类门、不居中滚动（与今天 mount 那条派发同口径）', async () => {
    const rig = makeView(LINES, () => ({ cursorCenter: 4000, lineHeight: 24, scrollTop: 0, clientHeight: 600, scrollHeight: 5000 }), true)
    await flushFrame()
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(true)
    expect(rig.scrolls.length).toBe(0) // 出生不抢滚动位置（居中仍只由打字/移动光标触发）
    expect(rig.counters.measures).toBe(0) // 居中性 measure 计数不因初值烘入而加
    rig.view.destroy()
  })

  test('出生即开仍可关：一次真派发后类摘净，关态不残留', async () => {
    const rig = makeView(LINES, () => null, true)
    stubScrollMetrics(rig.view, 5000, 600, 600)
    rig.view.dispatch({ effects: setTypewriterMode.of(false) })
    await flushFrame()
    expect(typewriterModeOn(rig.view.state)).toBe(false)
    expect(rig.view.scrollDOM.classList.contains('md-typewriter')).toBe(false)
    rig.view.destroy()
  })
})
