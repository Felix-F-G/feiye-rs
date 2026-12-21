// @vitest-environment jsdom
// ─── M1-239：预览态图片拖角等比缩放（第二段：editor-core 拖角交互）──
//
// 票面：docs/tickets/m1-239-image-drag-resize.md。三面钉死：
// ① 出键：非活动块有 tile 即有把手（Chief 2026-11-29 更正令——容器内〔引用/列表〕
//   不额外禁止；活动块整块露源码、无 tile，天然无把手）；
// ② 写回：松手单事务把 W 写进源码（markdown-core serializeImage 单点，isolate
//   history 单步 undo）；ESC／写回失败恢复渲染、无事务；
// ③ Lezer 缺口合成：`![a](b.png =100)` 在 @lezer/markdown 只出无 dest 的 Image
//   （URL 子节点缺失），`(b.png =100)` 落裸文本——宽度图必须由 editor-core 合成
//   进 image widget 通道，否则拖角无对象。
// 事件路径 = 真实 tile DOM mousedown + window 级 mousemove/mouseup/keydown
// （M1-10 纪律；拖拽监听在 window，不走 CM 事件链）。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { history, undo } from '@codemirror/commands'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import type {
  WidgetContext,
  WidgetDescriptor,
  WidgetInstance,
  WidgetRegistry,
} from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
// （preview.test.ts 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 独占段宽度图：拖角写回的主判据面。宽度 100 → 拖 +30 → 130，undo 一步回 100。
const WIDTH_DOC = '![a](b.png =100)\n\ntext\n'
const WIDTH_WRITTEN = '![a](b.png =130)\n\ntext\n'

/** 复刻 registry/instance.ts:30-32 的 findAction（tile 内无 action 元素，语义同源）。 */
function fakeFindAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

/**
 * image fake：真声明位 placement:'inline'；吞咽复刻 instance.ts:271-273。root 带
 * <img> 子元素（拖角的作用对象）＋data-md-src 用 ctx.source——widget 源面＝完整
 * 构造 `![a](b.png =100)`，尾串是否收进合成区间由此可观。
 */
function imageRegistry(): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'image',
    placement: 'inline',
    create: (ctx: WidgetContext) => {
      const dom = document.createElement('span')
      dom.className = ctx.block ? 'fake-image fake-image--block' : 'fake-image'
      const img = document.createElement('img')
      img.setAttribute('data-md-src', ctx.source)
      dom.appendChild(img)
      const instance: WidgetInstance = {
        dom,
        destroy: () => {},
        ignoreEvent: (event) => fakeFindAction(event.target) == null,
      }
      return instance
    },
  }
  return new Map([['image', descriptor]])
}

function makeView(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      // 光标钉文尾：判据面全在非活动块渲染（活动块露源码、不挂 widget，M0-17）。
      selection: { anchor: doc.length },
      // history 由本测试显式挂（createPreviewExtension 不含 history，undo 判据需要）。
      extensions: [markdown(), history(), createPreviewExtension({ widgets: imageRegistry() })],
    }),
    parent: document.body,
  })
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function tileOf(view: EditorView): HTMLElement {
  const tile = view.contentDOM.querySelector('[data-md-widget="image"]')
  if (!(tile instanceof HTMLElement)) throw new Error('image tile 未挂载')
  return tile
}

function handleOf(view: EditorView): HTMLElement {
  const handle = view.contentDOM.querySelector('[data-md-resize-handle]')
  if (!(handle instanceof HTMLElement)) throw new Error('拖角把手未挂载')
  return handle
}

function mouse(type: string, init: MouseEventInit = {}): MouseEvent {
  return new MouseEvent(type, { bubbles: true, cancelable: true, ...init })
}

/** 拖角全程：把手 mousedown（clientX 0）→ window mousemove/mouseup（clientX dx）。 */
async function drag(view: EditorView, dx: number): Promise<void> {
  handleOf(view).dispatchEvent(mouse('mousedown', { button: 0, clientX: 0 }))
  window.dispatchEvent(mouse('mousemove', { clientX: dx }))
  window.dispatchEvent(mouse('mouseup', { clientX: dx }))
  await flush()
}

describe('M1-239：拖角出键（非活动块即有把手，容器内不额外禁止）', () => {
  test('[M1-239] 宽度图预览态出 image widget 与把手（Lezer 缺口合成）', async () => {
    const view = makeView(WIDTH_DOC)
    await flush()
    // widget 源面＝完整构造（含宽度尾串）：合成把 `(b.png =100)` 收进区间。
    expect(tileOf(view).querySelector('img')?.getAttribute('data-md-src')).toBe('![a](b.png =100)')
    expect(handleOf(view)).toBeTruthy()
    view.destroy()
  })

  test('[M1-239] 无宽度行内图也出把手', async () => {
    const view = makeView('text ![alt](./pics/a.png) tail\n')
    await flush()
    expect(handleOf(view)).toBeTruthy()
    view.destroy()
  })

  test('[M1-239] 容器内可拖：引用块内写回、列表内出把手', async () => {
    const quote = makeView('> ![a](b.png =100)\n\ntext\n')
    await flush()
    expect(handleOf(quote)).toBeTruthy()
    await drag(quote, 30)
    expect(quote.state.doc.toString()).toBe('> ![a](b.png =130)\n\ntext\n')
    quote.destroy()

    const list = makeView('- ![a](b.png =100)\n\ntext\n')
    await flush()
    expect(handleOf(list)).toBeTruthy()
    list.destroy()
  })
})

describe('M1-239：拖角写回与取消', () => {
  test('[M1-239] 松手单事务把 =W 写进源码，undo 一步回原宽', async () => {
    const view = makeView(WIDTH_DOC)
    await flush()
    await drag(view, 30)
    expect(view.state.doc.toString()).toBe(WIDTH_WRITTEN)
    // 一步回原宽：isolate history 单事务——一次 undo 必须回到原文（拆多事务即红）。
    expect(undo(view)).toBe(true)
    await flush()
    expect(view.state.doc.toString()).toBe(WIDTH_DOC)
    view.destroy()
  })

  test('[M1-239] 拖拽实时改渲染宽，ESC 取消恢复且 doc 不变', async () => {
    const view = makeView(WIDTH_DOC)
    await flush()
    const img = tileOf(view).querySelector('img') as HTMLImageElement
    handleOf(view).dispatchEvent(mouse('mousedown', { button: 0, clientX: 0 }))
    window.dispatchEvent(mouse('mousemove', { clientX: 30 }))
    // 起始宽取不到布局时回退源码已写宽度（jsdom 无布局 → 100 + 30 = 130）。
    expect(img.style.width).toBe('130px')
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    await flush()
    expect(view.state.doc.toString()).toBe(WIDTH_DOC)
    expect(img.style.width).toBe('')
    view.destroy()
  })

  test('[M1-239] 引用式图片写回通道不成立：拖角无操作、doc 不变', async () => {
    const view = makeView('![a][ref]\n\n[ref]: b.png\n')
    await flush()
    // 解析命中的引用式图片走 image widget 通道（含把手）；serializeImage 吃
    // Image 节点、写不回引用式——无操作（形态改写与否待 Chief 裁定，回执报备）。
    expect(tileOf(view).querySelector('img')?.getAttribute('data-md-src')).toBe('![a][ref]')
    await drag(view, 30)
    expect(view.state.doc.toString()).toBe('![a][ref]\n\n[ref]: b.png\n')
    view.destroy()
  })
})

describe('M1-239：交互面与现状守卫', () => {
  test('[M1-239] 拖角按下光标不跳、不翻源码', async () => {
    const view = makeView(WIDTH_DOC)
    await flush()
    const head = view.state.selection.main.head
    handleOf(view).dispatchEvent(mouse('mousedown', { button: 0, clientX: 0 }))
    await flush()
    expect(view.state.selection.main.head).toBe(head)
    // 把手还在＝块没进源码态（M0-17 未激活，块级/行内放行分支没把拖角接走）。
    expect(view.contentDOM.querySelector('[data-md-resize-handle]')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(WIDTH_DOC)
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    )
    view.destroy()
  })

  test('[M1-239] 把手颜色走主题 token：样式含 var(--md-*)、不含字面色', async () => {
    const view = makeView(WIDTH_DOC)
    await flush()
    // 1.3 批次窗回归钉：颜色必须裸引用 var(--md-*)（ADR-0005，禁字面色与兜底）；
    // 半透明观感由 opacity 承载（opacity 不是颜色，不进主题色检测）。断言吃
    // getAttribute 原串——jsdom 序列化不丢 var()（探针实证），rgba 带空格也命中。
    const style = handleOf(view).getAttribute('style') ?? ''
    expect(style).toMatch(/var\(--md-/)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(style).not.toMatch(/hsla?\(/)
    view.destroy()
  })

  test('[M1-239] 非宽度尾串维持现状：空格分隔与非法宽度不出 widget', async () => {
    // 两形态 @lezer/markdown 同样只出无 dest Image；合成探针不命中 → 维持 refs
    // 回退路径（无定义 → 保留源码），不出 widget、不渲染空图。
    for (const doc of ['![a] (b.png =5)\n\ntext\n', '![a](b.png =abc)\n\ntext\n']) {
      const view = makeView(doc)
      await flush()
      expect(view.contentDOM.querySelector('[data-md-widget="image"]')).toBeNull()
      view.destroy()
    }
  })
})
