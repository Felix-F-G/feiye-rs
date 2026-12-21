// @vitest-environment jsdom
// M1-30：跨行 replace 装饰禁入插件通道（CM6 硬约束）——通道守卫 + 降级可观测。
// 机理（票面事实链）：lezer 无数学扩展把列表项后的 `$$…$$` 折进段落当惰性续行，
// scanInlineMath 把跨三行 `$$…$$` 配成行内公式 → 行内 widget 的跨行 replace 走
// ViewPlugin 通道 → `RangeError: Decorations that replace line breaks may not be
// specified via plugins`。守卫在通道层兜住全部行内 replace（math/HTML/image 同面），
// 跨行一律降级源码展示并留 console.warn（按区间内容签名节流，告警不随帧刷屏）。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history } from '@codemirror/commands'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** math-inline + math-block 都注册（产品注册表常态：KaTeX 两种都挂）。 */
function mathRegistries(): WidgetRegistry {
  const inline: WidgetDescriptor = {
    kind: 'math-inline',
    placement: 'inline',
    create: () => {
      const span = document.createElement('span')
      span.className = 'fake-katex'
      return { dom: span, destroy: () => {} }
    },
  }
  const block: WidgetDescriptor = {
    kind: 'math-block',
    placement: 'block',
    create: () => {
      const div = document.createElement('div')
      div.className = 'fake-math'
      return { dom: div, destroy: () => {} }
    },
  }
  return new Map([
    ['math-inline', inline],
    ['math-block', block],
  ])
}

function makeView(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), history(), createPreviewExtension({ widgets: mathRegistries() })],
    }),
    parent: document.body,
  })
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('M1-30：跨行 replace 禁入插件通道', () => {
  test('四行最小复现：列表项后无空行紧跟块公式，装载与打字路径不抛 RangeError', () => {
    // QA 六臂臂1 最小复现件（票面事实链 3）；修前 `new EditorView` 即抛。
    const doc = '- 项 7\n$$\nx=8\n$$\n'
    const view = makeView(doc)
    expect(view.state.doc.toString()).toBe(doc)
    view.dispatch({ selection: { anchor: 1 } }) // 打字路径前置帧：选区变更不许抛
    view.dispatch({})
    view.destroy()
  })

  test('普通段落软换行的跨行行内公式：同样不炸，降级为源码展示（无 widget DOM）', () => {
    // 该类比列表更宽（票面机理段）：`$x\ny$` 软换行同走插件通道，理论同炸。
    const doc = '设 $x\ny$ 为实数\n\n后段\n'
    const view = makeView(doc)
    expect(view.state.doc.toString()).toBe(doc)
    view.dispatch({ selection: { anchor: 13 } }) // 光标落「后段」，公式段保持渲染态
    view.dispatch({})
    expect(view.contentDOM.querySelector('.fake-katex')).toBeNull() // 跨行 → 源码露出
    view.destroy()
  })

  test('降级可观测（Chief 验收条）：守卫丢弃跨行装饰时留 console.warn 痕迹', () => {
    // M1-31 换防（Chief 裁定 2026-11-15）：原构造 `- 甲\n$$\ny=1\n$$\n` 属列表打断件，
    // 拆段后跨行行内 replace 从源头消失、守卫不再触发——前提翻转＝M1-31 验收①预期，
    // 非放宽断言。warn 机制钉换到软换行族（`$…$` 跨软换行仍走守卫降级路径），
    // 机制断言一字不动：守卫丢弃时必须留 console.warn。
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const doc = '甲段 $p\nq$ 乙段\n\n丙段\n' // 与其他用例不同文，签名互不节流
    const view = makeView(doc)
    view.dispatch({ selection: { anchor: 13 } }) // 光标落「丙段」：跨行 span 全在渲染侧才进守卫
    view.dispatch({})
    expect(spy).toHaveBeenCalled()
    view.destroy()
    spy.mockRestore()
  })

  test('降级痕迹节流：连续重建与多帧 dispatch 后 warn 不随帧数增长（环不复发）', () => {
    // 钉「降级痕迹不随帧数/重建次数刷屏、环不复发」：同一降级按签名只告一次，内容
    // 不变则连续重建与多帧 dispatch 都不再告。末层形态归属未判不再判（Chief 终版
    // 口径）——两种形态的共同触发前提是跨行 replace 发射，已被守卫拆除。
    // M1-31 换防（Chief 裁定 2026-11-15）：构造族同钉3 换到软换行族（前提翻转＝
    // M1-31 验收①预期，非放宽断言），节流断言一字不动。
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const doc = '丁段 $r\ns$ 戊段\n\n己段\n' // 与其他用例不同文，签名互不节流
    const view = makeView(doc)
    view.dispatch({ selection: { anchor: 13 } }) // 光标落「己段」：跨行 span 全在渲染侧才进守卫
    for (let i = 0; i < 10; i += 1) view.dispatch({ selection: { anchor: 13 + (i % 3) } })
    const afterFirst = spy.mock.calls.length
    expect(afterFirst).toBeGreaterThan(0)
    for (let i = 0; i < 10; i += 1) view.dispatch({ selection: { anchor: (i % 3) + 1 } })
    expect(spy.mock.calls.length).toBe(afterFirst) // 同签名节流：不随帧数/重建次数增长
    view.destroy()
    spy.mockRestore()
  })
})
