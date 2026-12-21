// @vitest-environment jsdom
/**
 * M1-99 视口读数桥（`getViewport`）单测。
 *
 * Chief 2026-11-19 群令「允许甲：只读扩桥」三条件的机器可读面：
 * ① 只新增、不改既有方法——结构钉 `Pick<MdStudioTestBridge, 'getViewport'>`；
 * ② 仅 `?e2e=1` 挂载、非 e2e 返回 null 且 window 上无入口——`isE2E()` 门断言；
 * ③ 纯只读——调用前后 doc 不变、不 dispatch、不 requestMeasure。
 *
 * 数据面照 ADR-0016 契约 4：J2 要现场按 `visibleRanges` 算块数上界，禁死数；
 * 本文件只钉「读数形状与不变项」，**不钉具体区间值**——jsdom 有布局读数但滚动
 * 不更新（方案页第六节），真实滚动行为归 e2e 腿，单测不假装测得到。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createViewportBridge,
  isE2E,
  type MdStudioTestBridge,
  type MdStudioTestBridgeViewport,
} from './test-bridge'

// jsdom 无布局：CM6 建 view 需要（test-bridge.menu.test.ts 同款 stub）
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

type OneWayAssignable<A, B> = [A] extends [B] ? true : false

const DOC = ['# 标题', '', '```ts', 'const a = 1', '```', '', '正文段落一二三。'].join('\n')

const views: EditorView[] = []

function makeView(doc = DOC): EditorView {
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: [markdown()] }),
    parent: document.body,
  })
  views.push(view)
  return view
}

afterEach(() => {
  while (views.length > 0) views.pop()?.destroy()
  history.replaceState(null, '', '/')
})

describe('视口桥结构钉', () => {
  it('工厂返回值单向可赋值给桥面（只新增，不碰既有方法）', () => {
    const pin: OneWayAssignable<
      ReturnType<typeof createViewportBridge>,
      Pick<MdStudioTestBridge, 'getViewport'>
    > = true
    expect(pin).toBe(true)
  })
})

describe('getViewport 读数形状', () => {
  it('docLength 与 doc 一致，visibleRanges 是合法区间数组', () => {
    const view = makeView()
    const read = createViewportBridge({ getView: () => view }).getViewport()

    expect(read).not.toBeNull()
    const readout = read as MdStudioTestBridgeViewport
    expect(readout.docLength).toBe(view.state.doc.length)
    expect(readout.docLength).toBe(DOC.length)
    expect(Array.isArray(readout.visibleRanges)).toBe(true)
    expect(readout.visibleRanges.length).toBeGreaterThan(0)
    for (const range of readout.visibleRanges) {
      // 区间自洽：0 ≤ from ≤ to ≤ docLength（J2 拿它算拉取集，越界即判据失效）
      expect(range.from).toBeGreaterThanOrEqual(0)
      expect(range.from).toBeLessThanOrEqual(range.to)
      expect(range.to).toBeLessThanOrEqual(readout.docLength)
      expect(Number.isInteger(range.from)).toBe(true)
      expect(Number.isInteger(range.to)).toBe(true)
    }
  })

  it('区间覆盖文首（文档起点落在某个可见区间内）', () => {
    const readout = createViewportBridge({ getView: () => makeView() }).getViewport()
    const covered = (readout as MdStudioTestBridgeViewport).visibleRanges.some(
      ({ from, to }) => from === 0 || (from <= 0 && to >= 0),
    )
    expect(covered).toBe(true)
  })

  it('读数是普通对象（跨结构克隆安全，e2e 序列化往返相等）', () => {
    const readout = createViewportBridge({ getView: () => makeView() }).getViewport()
    const cloned = JSON.parse(JSON.stringify(readout)) as MdStudioTestBridgeViewport
    expect(cloned).toEqual(readout)
    // 不得把 CM6 的 RangeSet 活对象漏出去（那是视图内部结构）
    expect(Array.isArray((readout as MdStudioTestBridgeViewport).visibleRanges)).toBe(true)
  })

  it('每次调用给新数组（调用方改动不污染视图）', () => {
    const bridge = createViewportBridge({ getView: () => makeView() })
    const first = bridge.getViewport() as MdStudioTestBridgeViewport
    const second = bridge.getViewport() as MdStudioTestBridgeViewport
    expect(first).not.toBe(second)
    expect(first.visibleRanges).not.toBe(second.visibleRanges)
    first.visibleRanges.length = 0
    expect((bridge.getViewport() as MdStudioTestBridgeViewport).visibleRanges.length).toBeGreaterThan(0)
  })
})

describe('getViewport 空态（编辑器未就绪）', () => {
  it('getView 返回 null 时返回 null，不抛错', () => {
    const bridge = createViewportBridge({ getView: () => null })
    expect(bridge.getViewport()).toBeNull()
  })
})

describe('getViewport 纯只读（不改 editor state）', () => {
  it('调用前后 doc 与选区逐字不变，且不 dispatch、不 requestMeasure', () => {
    const view = makeView()
    const beforeDoc = view.state.doc.toString()
    const beforeSelection = view.state.selection.main

    const dispatchSpy = vi.spyOn(view, 'dispatch')
    const measureSpy = vi.spyOn(view, 'requestMeasure')

    createViewportBridge({ getView: () => view }).getViewport()
    createViewportBridge({ getView: () => view }).getViewport()

    expect(dispatchSpy).not.toHaveBeenCalled()
    expect(measureSpy).not.toHaveBeenCalled()
    expect(view.state.doc.toString()).toBe(beforeDoc)
    expect(view.state.selection.main.anchor).toBe(beforeSelection.anchor)
    expect(view.state.selection.main.head).toBe(beforeSelection.head)
  })
})

describe('挂载门（仅 ?e2e=1）', () => {
  it('默认（无 ?e2e=1）isE2E() 为 false，window 上无桥入口', () => {
    expect(isE2E()).toBe(false)
    expect((window as Window & { __mdstudioTest?: unknown }).__mdstudioTest).toBeUndefined()
  })

  it('?e2e=1 时 isE2E() 为 true', () => {
    history.replaceState(null, '', '/?e2e=1')
    expect(isE2E()).toBe(true)
  })

  it('其它 e2e 取值不算 e2e（只认精确 1）', () => {
    for (const value of ['0', 'true', '']) {
      history.replaceState(null, '', `/?e2e=${value}`)
      expect(isE2E()).toBe(false)
    }
  })
})
