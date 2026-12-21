// @vitest-environment jsdom
/**
 * M1-143 大文档标签切换滚动恢复（ADR-0021 路A：锚点行恢复＋校验再派发）。
 *
 * 载体＝ADR-0021「Decision 1 修订·载体策略」终版（Chief 2026-11-21 UTC 15:07 令，
 * 15:13 占位写撤回后定稿）：首笔 `EditorView.scrollIntoView` effect 同 tick 派发、
 * 收敛循环＝校验再派发（>1px 即派，无 sh 前置）、锚点路径零像素写。
 *
 * 断言面：
 * - 首笔同步派发（同一测量拍）：applyScrollRestore 返回时派发已完成、无内部 rAF；
 * - 目标为文档坐标绝对值：派发桩只收 (view, anchor)，全程无任何 scrollTop 写入
 *   （含无注桩真载体冒烟——anti-backdoor，缺省路径 scrollTop 恒不变）；
 * - 校验再派发：>1px 逐帧重派（静默跳过门由重派即重试覆盖）、≤1px 连续两帧停；
 * - 硬约束①：frameCap 90、可注入缩小值，超限 'frame-cap'、停后零测量零派发；
 * - 硬约束②：wheel／滚动键 keydown 立即 'user-scroll'（Space 除外——打字键非
 *   滚动意图，Chief 2026-11-21 判移除并钉「不停」）；**生效后落点被滚动条拖拽
 *   带走判 'user-scroll'**（ADR 评审附注⑴验收用例）；生效窗内本机制位移与
 *   sh 在变下的 CM6 重锚位移不定罪（ADR 评审附注⑴两宽免路径）；**收敛窗内
 *   拖离＝方向判别定罪 'user-scroll'**（Architect 必修洞回归钉，修复前打到
 *   frameCap）；单例守卫：同 view 二次 apply 自动 cancel 旧 handle（P2）；
 * - 停机不变量（Chief 2026-11-21 ③令）：cancel() 后 writes/frames 全冻结、
 *   事件不再改写 stopReason；wheel／pointerdown 事件当拍同步 user-scroll
 *   （同一事件派发内翻牌，QA 页内 stopReasonAtWheel 的引擎级等价）、之后
 *   零帧零派发；
 * - 硬约束③：measure 每帧恰一次（lineBlockAt 计数的代理）；
 * - 分支 B：docLength 失配 → 'doc-changed'，零派发零测量；循环中每帧复验；
 * - capture：视口顶锚点形状＋docLength＋块顶↔文字顶差值 deltaPx（8px 补偿·变体
 *   a：量测不可得降级、派发 yMargin＋deltaPx）；同高度图 round-trip 零重派（核心不变量）；
 * - counters 机读：frames/writes（派发次数，含首笔）/stopReason 逐值断言；
 *   终证回显 lastAnchorTop/lastScrollTop/lastTarget/lastError（每帧四项）＋
 *   anchorFrom/yMargin/deltaPx/lineNumber（capture 入口），Chief 2026-11-21 批，
 *   只读零行为改动。
 *
 * jsdom 无布局：几何全部走注入 measure 缝（喂假几何）；派发缝（dispatch 桩）
 * 只作观察点、不驱动世界——effect「生效」由测试在 measure 缝侧改变几何模拟。
 * 世界自洽：误差 = anchorTop − yMargin − scrollTop。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  applyScrollRestore,
  captureScrollRestore,
  SCROLL_RESTORE_EPSILON_PX,
  SCROLL_RESTORE_FRAME_CAP,
  SCROLL_RESTORE_SETTLE_FRAMES,
  type ScrollRestoreAnchor,
  type ScrollRestoreCounters,
  type ScrollRestoreMeasure,
} from './scroll-restore'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects（typewriter-mode 同款防线）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const mounted: EditorView[] = []
function mount(doc: string): EditorView {
  const view = new EditorView({ state: EditorState.create({ doc }), parent: document.body })
  mounted.push(view)
  return view
}
afterEach(() => {
  for (const view of mounted.splice(0)) view.destroy()
})

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))

/** 锚点字面量（seam 测试用；anchorFrom 0 对任意 doc 合法）。 */
const anchorOf = (docLength: number, yMargin = 0): ScrollRestoreAnchor => ({
  anchorFrom: 0,
  yMargin,
  docLength,
})

/** 假几何世界：measure 读几何快照；dispatch 桩只观察（不驱动世界）。 */
function fakeWorld(init: { scrollTop: number; anchorTop: number; scrollHeight: number }) {
  const geo = { ...init }
  const measure = vi.fn((_v: EditorView, _f: number): ScrollRestoreMeasure => ({ ...geo }))
  const dispatch = vi.fn((_v: EditorView, _a: ScrollRestoreAnchor) => {})
  return { geo, measure, dispatch }
}

const freshCounters = (): ScrollRestoreCounters => ({ frames: 0, writes: 0, stopReason: 'cancelled' })

describe('常量（硬约束①③，Chief 协同方案）', () => {
  test('frameCap 90／epsilon 1px／settle 2 帧钉死', () => {
    expect(SCROLL_RESTORE_FRAME_CAP).toBe(90)
    expect(SCROLL_RESTORE_EPSILON_PX).toBe(1)
    expect(SCROLL_RESTORE_SETTLE_FRAMES).toBe(2)
  })
})

describe('captureScrollRestore', () => {
  test('视口顶锚点：docLength 同步、scrollTop 0 时锚点为首块、yMargin ≤0', () => {
    const view = mount('a\nb\nc')
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    expect(anchor!.docLength).toBe(view.state.doc.length)
    expect(anchor!.anchorFrom).toBe(0)
    expect(anchor!.yMargin).toBeLessThanOrEqual(0)
  })

  test('round-trip（核心不变量）：同高度图下恢复原位——仅首笔派发、零重派、2 帧停', async () => {
    const view = mount('x\n'.repeat(400))
    view.scrollDOM.scrollTop = 1234
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    // 真 lineBlockAt 高度图（锚点数学走 CM 实装）＋受控几何（jsdom scrollHeight 恒 0）。
    const measure = vi.fn((v: EditorView, from: number): ScrollRestoreMeasure => ({
      anchorTop: v.lineBlockAt(from).top,
      scrollTop: v.scrollDOM.scrollTop,
      scrollHeight: 100000,
    }))
    const dispatch = vi.fn()
    const handle = applyScrollRestore(view, anchor!, { measure, dispatch })
    await nextFrame()
    await nextFrame()
    await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(1) // 仅首笔；误差恒 0 ⇒ 零重派
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledWith(view, anchor!)
  })
})

describe('8px 补偿（变体 a，Chief 2026-11-21 令）：capture δ 与派发补偿', () => {
  test('capture 记块顶↔文字顶差值（视口系换算）：文字顶 doc 系 1008、视口系 −3992 ⇒ deltaPx 8', () => {
    const view = mount('x\n'.repeat(400))
    view.scrollDOM.scrollTop = 5000
    vi.spyOn(view, 'lineBlockAtHeight').mockReturnValue({
      from: 400,
      top: 1000,
      bottom: 1024,
    } as unknown as ReturnType<EditorView['lineBlockAtHeight']>)
    // coordsAtPos 真契约＝视口（client）系：doc 系 1008 − scrollTop 5000 ＝ −3992。
    // 旧 mock 直接喂文档系数值 1008，量纲混用被测试掩盖——M1-143 终证 738 的病根。
    vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 0, right: 10, top: -3992, bottom: -3978 })
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    expect(anchor!.anchorFrom).toBe(400)
    expect(anchor!.yMargin).toBe(-4000) // 块顶系，同 CM scrollSnapshot 原式
    expect(anchor!.deltaPx).toBe(8) // (−3992 − 0 ＋ 5000) − 1000 ＝ 8：行高量级
  })

  test('δ 坐标系回归钉（M1-143 终证 738）：视口系读数＋scrollDOM 页内偏移 ⇒ 换算文档系 δ 行高量级', () => {
    // QA 直对账读数原值（HEAD 5f80229，400 行腿）：scrollTop 5497、块顶 5491.875、
    // coordsAtPos 视口顶 127.875、scrollDOM 页内偏移 125 ⇒ 文档系文字顶 5499.875。
    const view = mount('x\n'.repeat(4000))
    view.scrollDOM.scrollTop = 5497
    vi.spyOn(view, 'lineBlockAtHeight').mockReturnValue({
      from: 3326,
      top: 5491.875,
      bottom: 5519.875,
    } as unknown as ReturnType<EditorView['lineBlockAtHeight']>)
    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({
      top: 125,
    } as unknown as DOMRect)
    vi.spyOn(view, 'coordsAtPos').mockReturnValue({ left: 0, right: 10, top: 127.875, bottom: 141.875 })
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    expect(anchor!.anchorFrom).toBe(3326)
    // 修复前：127.875 − 5491.875 ＝ −5364（视口系直接减文档系）→ yMargin′ −5369.125
    // 被 dist :3510 钳到 −offsetHeight → 落点恒 6234.875、误差恒 738 打满 frameCap。
    expect(anchor!.deltaPx).toBeCloseTo(8, 5) // 行高量级：5499.875 − 5491.875
  })

  test('coordsAtPos 不可得（null）⇒ deltaPx 缺省、退纯块顶语义（8px 源头回归面）', () => {
    const view = mount('x\n'.repeat(400))
    view.scrollDOM.scrollTop = 5000
    vi.spyOn(view, 'coordsAtPos').mockReturnValue(null)
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    expect('deltaPx' in anchor!).toBe(false)
    expect(anchor!.yMargin).toBeLessThanOrEqual(0)
  })

  test('派发补偿：deltaPx 8 ⇒ 真载体 effect yMargin＝yMargin＋8（−4000 → −3992）', () => {
    const view = mount('x\n'.repeat(50))
    const dispatchSpy = vi.spyOn(view, 'dispatch')
    const anchor: ScrollRestoreAnchor = {
      anchorFrom: 0,
      yMargin: -4000,
      docLength: view.state.doc.length,
      deltaPx: 8,
    }
    const handle = applyScrollRestore(view, anchor) // 缺省 dispatch＝真载体
    expect(handle.counters.writes).toBe(1)
    const spec = dispatchSpy.mock.calls[0]![0]!
    const value = (spec.effects as unknown as { value: { yMargin: number; isSnapshot: boolean } })
      .value
    expect(value.yMargin).toBe(-3992) // 块顶系 yMargin ＋ δ：对齐面搬回块顶系
    expect(value.isSnapshot).toBe(false) // 非快照支（dist :3482 分支面，机读钉）
    handle.cancel()
  })

  test('派发补偿缺省：无 deltaPx 的锚点 ⇒ effect yMargin 原值（向后兼容）', () => {
    const view = mount('x\n'.repeat(50))
    const dispatchSpy = vi.spyOn(view, 'dispatch')
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length, -4000))
    expect(handle.counters.writes).toBe(1)
    const spec = dispatchSpy.mock.calls[0]![0]!
    const value = (spec.effects as unknown as { value: { yMargin: number } }).value
    expect(value.yMargin).toBe(-4000)
    handle.cancel()
  })
})

describe('首笔派发（载体策略①：同测量拍、文档坐标绝对值）', () => {
  test('applyScrollRestore 返回时首笔已派发：无内部 rAF、frames 0、writes 1', () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 5100, scrollHeight: 100000 })
    const anchor = anchorOf(view.state.doc.length)
    const handle = applyScrollRestore(view, anchor, { measure: w.measure, dispatch: w.dispatch })
    // 不 await 任何帧——同步断言（Chief：首笔压进 switchTo 后紧邻同一测量拍）。
    expect(w.dispatch).toHaveBeenCalledTimes(1)
    expect(w.dispatch).toHaveBeenCalledWith(view, anchor)
    expect(handle.counters.writes).toBe(1)
    expect(handle.counters.frames).toBe(0)
    handle.cancel()
  })

  test('真载体缺省路径（无注桩）jsdom 冒烟：effect 派发、scrollTop 全程零写入、2 帧停', async () => {
    const view = mount('x\n'.repeat(50))
    const anchor = captureScrollRestore(view)
    expect(anchor).not.toBeNull()
    const dispatchSpy = vi.spyOn(view, 'dispatch')
    const handle = applyScrollRestore(view, anchor!)
    await nextFrame()
    await nextFrame()
    await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(1)
    // anti-backdoor：像素写在锚点路径不存在——scrollTop 原值未动。
    expect(view.scrollDOM.scrollTop).toBe(0)
    // 首笔只派发一个 effect（EditorView.scrollIntoView 静态方法，d.ts :1129）。
    expect(dispatchSpy).toHaveBeenCalledTimes(1)
    const spec = dispatchSpy.mock.calls[0]![0]!
    expect(spec.effects).toBeTruthy()
  })
})

describe('收敛循环（校验再派发）', () => {
  test('已落位：误差 ≤1px 连续两帧停——settled、frames 2、writes 1、measure 每帧恰一次', async () => {
    const view = mount('x\n'.repeat(50))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
      counters: freshCounters(),
    })
    await nextFrame()
    await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(1)
    expect(w.measure).toHaveBeenCalledTimes(2) // 硬约束③
  })

  test('首笔未即效→重派即重试：f1 误差 50 重派、生效后连续两帧停', async () => {
    const view = mount('x\n'.repeat(50))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 150, scrollHeight: 100000 })
    let call = 0
    w.measure.mockImplementation(() => {
      call += 1
      if (call >= 2) w.geo.anchorTop = 100 // 首笔＋f1 重派生效：f2 起落位
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
      counters: freshCounters(),
    })
    for (let i = 0; i < 5; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.frames).toBe(3)
    expect(handle.counters.writes).toBe(2) // 首笔＋f1 重派
    expect(w.dispatch).toHaveBeenCalledTimes(2)
  })

  test('epsilon 边界：恰 1px 不重派（≤1 即静默）', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 101, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.writes).toBe(1)
  })

  test('epsilon 边界：1.5px 必重派（无 sh 前置——像素写时代防抢写规则已废）', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 101.5, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
      frameCap: 3,
    })
    for (let i = 0; i < 5; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('frame-cap')
    expect(handle.counters.frames).toBe(3)
    expect(handle.counters.writes).toBe(4) // 首笔＋每帧各一派
  })

  test('硬约束①：持续误差 → frameCap 到点即弃（stopReason frame-cap）、停后零测量零派发', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100 // 永远追不上（震荡）
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
      frameCap: 5,
    })
    for (let i = 0; i < 8; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('frame-cap')
    expect(handle.counters.frames).toBe(5)
    expect(handle.counters.writes).toBe(6)
    const afterStop = w.measure.mock.calls.length
    await nextFrame()
    await nextFrame()
    expect(w.measure.mock.calls.length).toBe(afterStop) // 停后零测量
    expect(w.dispatch).toHaveBeenCalledTimes(6) // 停后零派发
  })

  test('硬约束②：wheel → 立即 user-scroll、零后续帧', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame()
    view.scrollDOM.dispatchEvent(new Event('wheel'))
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('user-scroll')
    expect(handle.counters.frames).toBe(1)
    expect(handle.counters.writes).toBe(2)
  })

  test.each(['PageUp', 'ArrowDown'])('硬约束②：滚动键 %s → 立即 user-scroll', async (key) => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame()
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('user-scroll')
  })

  test('硬约束②边界：Space＝打字键非滚动意图（Chief 2026-11-21 判移除）→ 不停循环', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    await nextFrame()
    await nextFrame()
    expect(handle.counters.stopReason).toBe('settled') // 切完即打字不打断收敛复验
  })

  test('硬约束②（ADR 附注⑴验收用例）：生效后落点被滚动条拖拽带走 → user-scroll', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：误差 0 落位确认（alignedSinceDispatch=true）
    // 用户拖滚动条：生效后的位移＋sh 稳定 ⇒ 定罪。
    w.geo.scrollTop = 200
    view.scrollDOM.scrollTop = 200
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await nextFrame()
    expect(handle.counters.stopReason).toBe('user-scroll')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(1) // 零重派——让路不抢
  })

  test('宽免（ADR 附注⑴）：生效窗内本机制位移不算用户滚动——回声后照常收敛', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 150, scrollHeight: 100000 })
    let call = 0
    w.measure.mockImplementation(() => {
      call += 1
      if (call >= 2) w.geo.anchorTop = 100 // f1 重派生效
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：误差 50 → 重派（生效窗开启）
    view.scrollDOM.scrollTop = 100 // DOM 与 geo 同步——方向判别读真 DOM 值，不一致会被当拖离
    view.scrollDOM.dispatchEvent(new Event('scroll')) // effect 应用回声（零位移：距离不变 → 宽免）
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('settled') // 不判 user-scroll
    expect(handle.counters.writes).toBe(2)
  })

  test('宽免（ADR 附注⑴）：sh 在变下的 CM6 重锚位移不定罪——重派后照常收敛', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    let call = 0
    w.measure.mockImplementation(() => {
      call += 1
      if (call === 2) {
        // CM6 重锚：sh 增长、scrollTop 被带走
        w.geo.scrollTop = 150
        w.geo.scrollHeight = 100010
      } else if (call >= 3) {
        w.geo.scrollTop = 100 // f2 重派生效
        w.geo.scrollHeight = 100020
      }
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：落位确认
    view.scrollDOM.scrollTop = 150
    view.scrollDOM.dispatchEvent(new Event('scroll')) // 重锚位移（生效后）
    await nextFrame() // f2：suspect 但 sh 在变 → 放行；误差 50 → 重派
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('settled') // 不判 user-scroll
    expect(handle.counters.writes).toBe(2)
  })

  test('必修洞回归钉（Architect 2026-11-21）：收敛窗内拖离 → 方向判别定罪 user-scroll', async () => {
    // 旧实现在此场景整段忽略 scroll 事件：每帧「误差>1px→重派→窗口重开→拖拽被
    // 吞」，一路打到 frameCap 90（≈1.5s 跟手抢）。方向判别后首帧拖离即定罪让路。
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 150, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：误差 50 → 重派、生效窗重开
    // 用户拖滚动条、拖离目标（lastTarget=150）：距离 50 → 200，反增超 ε ⇒ suspect。
    w.geo.scrollTop = 350
    view.scrollDOM.scrollTop = 350
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await nextFrame() // f2：suspect＋sh 稳定 → user-scroll（修复前：重派吞掉 → frame-cap）
    expect(handle.counters.stopReason).toBe('user-scroll')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(2) // 首笔＋f1 重派；f2 让路零派发
  })

  test('宽免（方向判别正面）：收敛窗内向目标移动＝effect 回声，不定罪照常收敛', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 150, scrollHeight: 100000 })
    let call = 0
    w.measure.mockImplementation(() => {
      call += 1
      if (call >= 2) w.geo.scrollTop = 150 // f1 重派生效：effect 向目标移（距离缩）
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：误差 50 → 重派
    w.geo.scrollTop = 150
    view.scrollDOM.scrollTop = 150
    view.scrollDOM.dispatchEvent(new Event('scroll')) // 回声：距目标 50 → 0
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('settled')
    expect(handle.counters.writes).toBe(2)
  })

  test('分支 B（入口）：docLength 失配 → doc-changed，零派发零测量', () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    const counters = freshCounters()
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length + 5), {
      measure: w.measure,
      dispatch: w.dispatch,
      counters,
    })
    expect(handle.counters.stopReason).toBe('doc-changed')
    expect(counters.frames).toBe(0)
    expect(counters.writes).toBe(0)
    expect(w.measure).not.toHaveBeenCalled()
    expect(w.dispatch).not.toHaveBeenCalled()
  })

  test('分支 B（循环中）：docLength 每帧复验 → 中途改文即 doc-changed', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：误差 → 重派
    view.dispatch({ changes: { from: 0, insert: 'x' } }) // 文档被外部覆盖
    await nextFrame()
    expect(handle.counters.stopReason).toBe('doc-changed')
    expect(handle.counters.frames).toBe(2)
    expect(handle.counters.writes).toBe(2) // f1 重派；f2 零派发
  })

  test('cancel：中途取消 → cancelled、停后零测量零派发', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame()
    handle.cancel()
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('cancelled')
    expect(handle.counters.frames).toBe(1)
    expect(handle.counters.writes).toBe(2)
  })
})

describe('单例守卫（P2，Chief 2026-11-21 定：引擎侧收口，Host ref 写法不动）', () => {
  test('同 view 二次 apply：旧 handle 自动 cancel、停转零派发；新 handle 在役', async () => {
    const view = mount('x\n'.repeat(10))
    const w1 = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w1.measure.mockImplementation(() => {
      w1.geo.anchorTop += 100 // 旧循环永不落位，持续在跑
      return { ...w1.geo }
    })
    const first = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w1.measure,
      dispatch: w1.dispatch,
    })
    await nextFrame() // 旧循环跑 1 帧
    expect(first.counters.frames).toBe(1)
    const w2 = fakeWorld({ scrollTop: 0, anchorTop: 0, scrollHeight: 100000 })
    const second = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w2.measure,
      dispatch: w2.dispatch,
    })
    expect(first.counters.stopReason).toBe('cancelled') // 被顶掉即 cancel
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(first.counters.frames).toBe(1) // 旧循环停转：零后续帧
    expect(w1.dispatch).toHaveBeenCalledTimes(2) // 首笔＋f1；停后零派发
    expect(second.counters.stopReason).toBe('settled') // 新循环正常收敛
    expect(second.counters.writes).toBe(1)
  })

  test('不同 view 互不干扰：各自在役各自收敛', async () => {
    const viewA = mount('x\n'.repeat(10))
    const viewB = mount('x\n'.repeat(10))
    const wa = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    const wb = fakeWorld({ scrollTop: 100, anchorTop: 100, scrollHeight: 100000 })
    const a = applyScrollRestore(viewA, anchorOf(viewA.state.doc.length), {
      measure: wa.measure,
      dispatch: wa.dispatch,
    })
    const b = applyScrollRestore(viewB, anchorOf(viewB.state.doc.length), {
      measure: wb.measure,
      dispatch: wb.dispatch,
    })
    await nextFrame()
    await nextFrame()
    expect(a.counters.stopReason).toBe('settled')
    expect(b.counters.stopReason).toBe('settled')
  })
})

describe('停机不变量（Chief 2026-11-21 ③令：cancel 后零写入／输入事件后零派发）', () => {
  test('cancel() 后 counters 全冻结：在途帧与同拍派发一律跳过、事件不再改写 stopReason', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100 // 每帧误差 → 每帧重派（作准红形态的引擎面）
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：重派（writes=2）
    expect(handle.counters.writes).toBe(2)
    handle.cancel()
    const frozenWrites = handle.counters.writes
    const frozenFrames = handle.counters.frames
    // 取消后再来输入事件＋多帧：写相与帧计数一律冻结（监听器已随 stop 拆除）。
    view.scrollDOM.dispatchEvent(new Event('wheel'))
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    view.scrollDOM.dispatchEvent(new Event('pointerdown'))
    for (let i = 0; i < 5; i += 1) await nextFrame()
    expect(handle.counters.writes).toBe(frozenWrites) // 取消后零增长
    expect(handle.counters.frames).toBe(frozenFrames)
    expect(handle.counters.stopReason).toBe('cancelled') // cancelled 终态不被改写
    expect(w.dispatch).toHaveBeenCalledTimes(frozenWrites)
    expect(w.measure).toHaveBeenCalledTimes(frozenFrames) // 在途帧零测量
  })

  test('wheel 当拍同步停（不等帧）：事件回调内 stopReason 已翻、下一帧零派发', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    w.measure.mockImplementation(() => {
      w.geo.anchorTop += 100
      return { ...w.geo }
    })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    await nextFrame() // f1：重派（writes=2）
    expect(handle.counters.writes).toBe(2)
    view.scrollDOM.dispatchEvent(new Event('wheel'))
    // 同步断言（QA 页内 stopReasonAtWheel 的引擎级等价）：同一事件派发内已停。
    expect(handle.counters.stopReason).toBe('user-scroll')
    for (let i = 0; i < 3; i += 1) await nextFrame()
    expect(handle.counters.writes).toBe(2) // 滚轮后 0 增量（判据②引擎面）
    expect(handle.counters.frames).toBe(1)
    expect(w.dispatch).toHaveBeenCalledTimes(2)
  })

  test('pointerdown（滚动条拖拽起点）当拍同步停：仅首笔、零后续帧', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
    })
    view.scrollDOM.dispatchEvent(new Event('pointerdown'))
    expect(handle.counters.stopReason).toBe('user-scroll')
    await nextFrame()
    expect(w.dispatch).toHaveBeenCalledTimes(1) // 仅首笔
    expect(handle.counters.frames).toBe(0) // 入口 guard：停后一帧都没跑
    expect(handle.counters.writes).toBe(1)
  })
})

describe('终证读数回显（Chief 2026-11-21 批：last* 每帧四项＋capture 四项，只读零行为改动）', () => {
  test('每帧回显逐帧刷新：f1 anchorTop 200 → f2 300；lastTarget/lastError 与末帧同值', async () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    let call = 0
    w.measure.mockImplementation(() => {
      call += 1
      if (call >= 2) w.geo.anchorTop = 300
      return { ...w.geo }
    })
    const counters = freshCounters() // 注入对象不带新字段 ⇒ optional 补写面
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length), {
      measure: w.measure,
      dispatch: w.dispatch,
      counters,
      frameCap: 2,
    })
    for (let i = 0; i < 4; i += 1) await nextFrame()
    expect(handle.counters.stopReason).toBe('frame-cap')
    expect(counters.frames).toBe(2)
    expect(counters.lastAnchorTop).toBe(300) // 末帧（f2）lineBlockAt 原值
    expect(counters.lastScrollTop).toBe(100)
    expect(counters.lastTarget).toBe(300) // anchorTop − yMargin(0)
    expect(counters.lastError).toBe(200) // 300 − 0 − 100
  })

  test('capture 侧回显：anchorFrom/yMargin/lineNumber 入口一次写入；无 deltaPx 锚点 ⇒ undefined', () => {
    const view = mount('x\n'.repeat(10))
    const w = fakeWorld({ scrollTop: 100, anchorTop: 200, scrollHeight: 100000 })
    const handle = applyScrollRestore(view, anchorOf(view.state.doc.length, -4000), {
      measure: w.measure,
      dispatch: w.dispatch,
      frameCap: 1,
    })
    expect(handle.counters.anchorFrom).toBe(0)
    expect(handle.counters.yMargin).toBe(-4000)
    expect(handle.counters.lineNumber).toBe(1)
    expect(handle.counters.deltaPx).toBeUndefined()
    handle.cancel()
  })
})
