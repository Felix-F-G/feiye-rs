// @vitest-environment jsdom
import { EditorSelection, EditorState, type Extension, type StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { tableScrollGuard } from './table-scroll-guard'
import { parseDocument } from './scan'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const TABLE = '| a | b |\n|---|---|\n| c | d |\n'
// 后置行必须可区分（不能贴文末钳位）：断言读数要能分清「跳到表格块」还是「落在后置行」。
const TRAILING = '尾行甲\n尾行乙\n'
const DOC = TABLE + TRAILING

const tableBlock = parseDocument(DOC).blocks.find((b) => b.kind === 'table')
if (!tableBlock) throw new Error('fixture 无表格块')

/** 表格块内一个内容位（首格 'a'），表格外取文档尾（尾行乙末尾）。 */
const INNER = tableBlock.from + 2
const OUTER = DOC.length

function blocksOf(state: EditorState) {
  return parseDocument(state.doc.toString()).blocks
}

/** 建视图并收集此后所有事务的 effects（守卫按需挂）。 */
function mkView(doc: string, cursor: number, guard: boolean | { blocksOf: () => null } = false) {
  const effects: StateEffect<unknown>[] = []
  const ext: Extension[] = [
    EditorView.updateListener.of((u) => {
      for (const tr of u.transactions) effects.push(...tr.effects)
    }),
  ]
  if (guard === true) ext.push(tableScrollGuard({ blocksOf }))
  else if (guard) ext.push(tableScrollGuard({ blocksOf: guard.blocksOf }))
  const v = new EditorView({
    state: EditorState.create({ doc, selection: { anchor: cursor }, extensions: ext }),
    parent: document.body,
  })
  return { v, effects }
}

/**
 * 挑出 scrollIntoView effect。`EditorView.scrollIntoView` 是工厂函数而非
 * StateEffectType（其主类型是 view dist 模块私有量，`effect.is()` 用不上），
 * 按 ScrollTarget.value 形状判读（dist :1366 实证：{range, y, x, yMargin, …}）。
 */
function scrollIntoViewEffects(effects: StateEffect<unknown>[]) {
  return effects.filter((e) => {
    const value = e.value as { range?: unknown; y?: unknown } | null
    return !!value && typeof value === 'object' && 'range' in value && 'y' in value
  })
}

/** 指针纯选区事务（CM6 内建 MouseSelection 的 userEvent 契约值，dist :4888 实证）。 */
function pointerSelect(v: EditorView, pos: number): void {
  v.dispatch({ selection: { anchor: pos }, userEvent: 'select.pointer' })
}

describe('m1-266 表格内点击跳页守卫（编辑器层 scrollIntoView 抑制锚块补偿）', () => {
  test('表格内指针纯选区事务：附加 scrollIntoView effect（head＝新 head，y=nearest 默认边距）', () => {
    const { v, effects } = mkView(DOC, 0, true)
    pointerSelect(v, INNER)
    const hits = scrollIntoViewEffects(effects)
    expect(hits).toHaveLength(1)
    const target = hits[0].value as { range: { head: number }; y: string; yMargin: number }
    expect(target.range.head).toBe(INNER)
    expect(target.y).toBe('nearest')
    expect(target.yMargin).toBe(5)
    v.destroy()
  })

  test('对照组：守卫未挂时同一事务零 effect（守卫缺席即真红位）', () => {
    const { v, effects } = mkView(DOC, 0, false)
    pointerSelect(v, INNER)
    expect(scrollIntoViewEffects(effects)).toHaveLength(0)
    v.destroy()
  })

  test('doc 变化事务不附加（写回/输入面不受守卫触碰）', () => {
    const { v, effects } = mkView(DOC, 0, true)
    v.dispatch({
      changes: { from: OUTER, to: OUTER, insert: 'x' },
      selection: { anchor: INNER },
      userEvent: 'select.pointer',
    })
    expect(scrollIntoViewEffects(effects)).toHaveLength(0)
    v.destroy()
  })

  test('非指针 userEvent（键盘/程序性选区）不附加', () => {
    const { v, effects } = mkView(DOC, 0, true)
    v.dispatch({ selection: { anchor: INNER }, userEvent: 'select.keyboard' })
    v.dispatch({ selection: { anchor: OUTER } })
    expect(scrollIntoViewEffects(effects)).toHaveLength(0)
    v.destroy()
  })

  test('head 落表格外（后置行）不附加', () => {
    const { v, effects } = mkView(DOC, 0, true)
    pointerSelect(v, OUTER)
    expect(scrollIntoViewEffects(effects)).toHaveLength(0)
    v.destroy()
  })

  test('事务已携带 scrollIntoView 时不重复附加', () => {
    const { v, effects } = mkView(DOC, 0, true)
    v.dispatch({
      selection: { anchor: INNER },
      effects: EditorView.scrollIntoView(OUTER),
      userEvent: 'select.pointer',
    })
    const hits = scrollIntoViewEffects(effects)
    expect(hits).toHaveLength(1)
    expect((hits[0].value as { range: { head: number } }).range.head).toBe(OUTER)
    v.destroy()
  })

  test('blocksOf 不可用（null）时静默穿过，不附加不抛', () => {
    const { v, effects } = mkView(DOC, 0, { blocksOf: () => null })
    pointerSelect(v, INNER)
    expect(scrollIntoViewEffects(effects)).toHaveLength(0)
    v.destroy()
  })
})

describe('m1-266 真因：守卫那枚 scrollTarget 必须被认领吞掉（否则 nearest 把整表拖进视口）', () => {
  /**
   * 表格是块级 widget，表内位置的 `coordsAt` 拿到整张表的矩形（dist :3502 → :546）：
   * `y:'nearest'` 于是把表底对齐视口底——scroller 被写走一大截，观感就是「点第 4 行
   * 跳到第 8 行」。守卫的 scrollTarget 只为挡锚块补偿而存在，不许真滚。
   */
  const opts = (target: { y: string; xMargin: number; yMargin: number }) => ({
    x: 'nearest' as const,
    y: target.y as 'nearest',
    xMargin: target.xMargin,
    yMargin: target.yMargin,
  })

  test('守卫发的 scrollTarget 被 scrollHandler 认领（返回 true ＝ 不再走 scrollRectIntoView）', () => {
    const { v, effects } = mkView(DOC, 0, true)
    pointerSelect(v, INNER)
    const hits = scrollIntoViewEffects(effects)
    expect(hits).toHaveLength(1)
    const target = hits[0].value as { y: string; xMargin: number; yMargin: number }
    const handlers = v.state.facet(EditorView.scrollHandler)
    expect(handlers.length, '守卫必须自带一枚 scrollHandler').toBeGreaterThan(0)
    const claimed = handlers.map((h) =>
      h(v, EditorSelection.cursor(INNER), opts(target)),
    )
    expect(claimed, '守卫自己的目标要被吞掉').toContain(true)
    v.destroy()
  })

  test('令牌一次性：同一位置再来的滚动请求走默认行为（不吞别人的滚动）', () => {
    const { v, effects } = mkView(DOC, 0, true)
    pointerSelect(v, INNER)
    const target = scrollIntoViewEffects(effects)[0].value as {
      y: string
      xMargin: number
      yMargin: number
    }
    const handlers = v.state.facet(EditorView.scrollHandler)
    handlers.forEach((h) => h(v, EditorSelection.cursor(INNER), opts(target)))
    const second = handlers.map((h) => h(v, EditorSelection.cursor(INNER), opts(target)))
    expect(second, '吞过一次就再没有令牌').not.toContain(true)
    v.destroy()
  })

  test('守卫事务没发生时零认领（表格外／对照组的滚动请求照旧）', () => {
    const { v } = mkView(DOC, 0, true)
    const handlers = v.state.facet(EditorView.scrollHandler)
    const claimed = handlers.map((h) =>
      h(v, EditorSelection.cursor(INNER), {
        x: 'nearest',
        y: 'nearest',
        xMargin: 5,
        yMargin: 5,
      }),
    )
    expect(claimed).not.toContain(true)
    v.destroy()
  })

  test('守卫缺席时不挂 scrollHandler（对照：真红位）', () => {
    const { v } = mkView(DOC, 0, false)
    expect(v.state.facet(EditorView.scrollHandler)).toHaveLength(0)
    v.destroy()
  })
})

describe('W594 认领不误伤：只吞本守卫自己那一发（三条判据的 jsdom 腿）', () => {
  type Target = { x: 'nearest' | 'center' | 'start'; y: 'nearest' | 'center' | 'start'; xMargin: number; yMargin: number }
  /** 按 ScrollTarget 的公开面（x/y/xMargin/yMargin，dist :1239）造一个目标。 */
  const shape = (o: Partial<Target> = {}): Target => ({
    x: 'nearest',
    y: 'nearest',
    xMargin: 5,
    yMargin: 5,
    ...o,
  })

  test('判据②：同 head 但形态是目录/查找跳转（y:center）不许吞，且令牌随即作废', () => {
    const { v } = mkView(DOC, 0, true)
    pointerSelect(v, INNER)
    const handlers = v.state.facet(EditorView.scrollHandler)
    const center = handlers.map((h) => h(v, EditorSelection.cursor(INNER), shape({ y: 'center' })))
    expect(center, 'y:center 带的是真位置，守卫不许吞').not.toContain(true)
    const own = handlers.map((h) => h(v, EditorSelection.cursor(INNER), shape()))
    expect(own, '令牌被外来的滚动请求顶掉后立刻作废').not.toContain(true)
    v.destroy()
  })

  test('判据②：不同位置（表格外真位置）的滚动请求不许吞', () => {
    const { v } = mkView(DOC, 0, true)
    pointerSelect(v, INNER)
    const handlers = v.state.facet(EditorView.scrollHandler)
    const claimed = handlers.map((h) => h(v, EditorSelection.cursor(OUTER), shape()))
    expect(claimed).not.toContain(true)
    v.destroy()
  })

  test('判据①：滚轮/滚动条不经 scrollHandler、scrollTop 不被守卫改写（守卫挂与不挂同读数）', () => {
    const probe = (guard: boolean) => {
      const calls: number[] = []
      const ext: Extension[] = [
        EditorView.scrollHandler.of((_view, range) => {
          calls.push(range.head)
          return false
        }),
      ]
      if (guard) ext.push(tableScrollGuard({ blocksOf }))
      const v = new EditorView({
        state: EditorState.create({ doc: DOC, selection: { anchor: 0 }, extensions: ext }),
        parent: document.body,
      })
      const s = v.scrollDOM
      s.scrollTop = 120
      const wheel = new WheelEvent('wheel', { deltaY: 160, bubbles: true, cancelable: true })
      s.dispatchEvent(wheel)
      s.dispatchEvent(new Event('scroll'))
      const afterWheel = s.scrollTop
      s.scrollTop = 0
      const out = {
        prevented: wheel.defaultPrevented,
        afterWheel,
        afterProgrammatic: s.scrollTop,
        handlerCalls: calls.length,
      }
      v.destroy()
      return out
    }
    const on = probe(true)
    const off = probe(false)
    expect(on.prevented, '滚轮不许被 preventDefault').toBe(false)
    expect(on.handlerCalls, '滚轮/滚动条路径根本不进 scrollHandler').toBe(0)
    expect(on, '守卫挂与不挂的滚动读数必须一致').toEqual(off)
  })

  test('判据③：表格内外普通点选落点与守卫缺席时一致（选区、文档、光标范围全等）', () => {
    const run = (guard: boolean) => {
      const { v, effects } = mkView(DOC, 0, guard)
      pointerSelect(v, INNER)
      const innerEffects = scrollIntoViewEffects(effects).length
      const inner = { ...v.state.selection.main }
      effects.length = 0
      pointerSelect(v, OUTER)
      const outerEffects = scrollIntoViewEffects(effects).length
      const outer = { ...v.state.selection.main }
      const doc = v.state.doc.toString()
      v.destroy()
      return { inner, outer, innerEffects, outerEffects, doc }
    }
    const on = run(true)
    const off = run(false)
    expect(on.inner).toEqual(off.inner)
    expect(on.outer).toEqual(off.outer)
    expect(on.doc).toEqual(off.doc)
    expect(on.outerEffects, '表格外的点选守卫不附加 effect').toBe(0)
    expect(off.innerEffects, '对照组（修前）表格内点选零 effect').toBe(0)
    expect(on.innerEffects, '守卫只在表格内点选附加那一枚').toBe(1)
  })
})
