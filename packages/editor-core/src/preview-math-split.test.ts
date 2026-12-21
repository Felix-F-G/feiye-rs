// @vitest-environment jsdom
// M1-31：列表/段落后无空行紧跟块公式——拆段后走块级 widget，不再触发 M1-30 守卫。
// 机理：scan 改判层把混合段拆成 paragraph + mathBlock（与 remark 的 mathFlow 打断
// 语义对齐），行内链路不再产生跨三行的行内 span，跨行 replace 从源头消失——
// 守卫本体不动，只是该构造族不再需要它（M1-30 票面登记的「已知差距」由本票补上）。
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

describe('M1-31：混合段拆分后走块级 widget', () => {
  test('四行最小复现件：mathBlock 出块 widget DOM，M1-30 守卫零告警、零 RangeError', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const doc = '- 项 7\n$$\nx=8\n$$\n'
    const view = makeView(doc)
    expect(view.state.doc.toString()).toBe(doc)
    // 列表行保留渲染态（光标不在公式内）：块 widget 在场、行内 widget 不误出。
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({})
    expect(view.contentDOM.querySelector('.fake-math')).not.toBeNull()
    expect(warn).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    view.destroy()
    warn.mockRestore()
    error.mockRestore()
  })

  test('对照：普通段落软换行的跨行行内公式仍走 M1-30 降级（守卫在岗，无块 widget）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const doc = '设 $x\ny$ 为实数\n\n后段\n'
    const view = makeView(doc)
    view.dispatch({ selection: { anchor: 13 } })
    view.dispatch({})
    expect(view.contentDOM.querySelector('.fake-math')).toBeNull()
    expect(view.contentDOM.querySelector('.fake-katex')).toBeNull()
    expect(warn).toHaveBeenCalled()
    view.destroy()
    warn.mockRestore()
  })
})
