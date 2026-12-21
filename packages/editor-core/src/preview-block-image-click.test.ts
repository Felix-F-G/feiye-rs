// @vitest-environment jsdom
// ─── M1-69：块级图片 plain 左键单击落光标＋露源码（红→绿一坐，M1-62 模式不留壳）──
//
// 票面：docs/tickets/m1-69-block-image-plain-click-to-source.md；判据＝独占段图片
// 升格 block decoration（ADR-0013 修订节条款 1，含 Link 包裹形态），块级表扩 image
// （条款 2，同 mermaid/math-block/html 一条路，不为 image 另开表）；盖戳不动（条款 5
// ＝M1-71 验收，本票红测零块戳断言）。Chief 令：红测按兜底路径钉端态、不依赖映射——
// 光标断言用区间（兜底＝CM6 内建落区间两端，jsdom posAtCoords 实测落 0；M1-71 改戳
// 后映射腿落 blockContentStartOf('image')＝spec.from），三者都在块源码区间内。
// fake 契约三件（与真 registry 对齐，不复刻 M1-55 fake 的 placement:'block' 硬编）：
// ① image descriptor 用真声明位 placement:'inline'（registry/index.ts:104，html 同
//   :112）——块级布局靠 ctx.block 升格（registry/index.ts:89-91），不在声明位；
// ② 实例吞咽复刻 registry/instance.ts:271-273（findAction==null 即吞，:30-32）；
// ③ ctx.block 布局分叉复刻 instance.ts:82（.md-widget--block → fake 用
//   fake-image--block 类），升格是否到达实例层由此可观。
// 事件路径 = 真实 tile DOM mousedown（M1-10 纪律，preview-block-click.test.ts 同壳）。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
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

// 独占段图片：整段只有这一个图片单位（裸图 / Link 包裹）。区间断言用行尾，不手数。
const BLOCK_IMG_DOC = '![alt](./pics/a.png)\n\ntext\n'
const IMG_UNIT_END = BLOCK_IMG_DOC.indexOf('\n')
const LINK_IMG_DOC = '[![alt](./pics/a.png)](https://e.example/x)\n\ntext\n'
const LINK_LINE_END = LINK_IMG_DOC.indexOf('\n')
// 行内形态（守卫钉）：图不在独占段。M1-60 契约变更后行内 plain 端态＝光标落本行
// 内（行区间断言，M1-69 同款纪律）：真浏览器落点∈{图源码区间起点,终点}（探针①），
// jsdom 无布局 posAtCoords 兜底落行首 0（红→绿首跑实证）；吞链原位（行外）被上界排除。
const INLINE_IMG_DOC = 'text ![alt](./pics/a.png) tail\n'
const IMG_SRC = '![alt](./pics/a.png)'
const INLINE_IMG_LINE_END = INLINE_IMG_DOC.indexOf('\n')
const INLINE_HTML_DOC = 'a <kbd>Ctrl</kbd> b\n'
const HTML_SRC = '<kbd>Ctrl</kbd>'
const INLINE_HTML_LINE_END = INLINE_HTML_DOC.indexOf('\n')

/** 复刻 registry/instance.ts:30-32 的 findAction（tile 内无 action 元素，语义同源）。 */
function fakeFindAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

/**
 * image fake：真声明位 placement:'inline'；布局分叉按 ctx.block（复刻
 * registry/index.ts:89-91 ＋ instance.ts:82）；吞咽复刻 instance.ts:271-273。
 * root 带 data-md-src（Widgets 戳 1de505c，M1-61 tile 腿同款）。
 */
function imageRegistry(src: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'image',
    placement: 'inline',
    create: (ctx: WidgetContext) => {
      const dom = document.createElement('span')
      dom.className = ctx.block ? 'fake-image fake-image--block' : 'fake-image'
      dom.setAttribute('data-md-src', src)
      dom.textContent = '[img]'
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

/** html fake：真声明位 placement:'inline'（registry/index.ts:112），契约同上。 */
function inlineHtmlRegistry(): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'html',
    placement: 'inline',
    create: (ctx: WidgetContext) => {
      const dom = document.createElement('span')
      dom.className = ctx.block ? 'fake-html fake-html--block' : 'fake-html'
      dom.textContent = '[html]'
      const instance: WidgetInstance = {
        dom,
        destroy: () => {},
        ignoreEvent: (event) => fakeFindAction(event.target) == null,
      }
      return instance
    },
  }
  return new Map([['html', descriptor]])
}

function makeView(
  doc: string,
  widgets: WidgetRegistry,
  openImage?: (src: string) => void,
): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), createPreviewExtension({ widgets, openImage })],
    }),
    parent: document.body,
  })
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function tileOf(view: EditorView, selector: string): HTMLElement {
  const tile = view.contentDOM.querySelector(selector)
  if (!(tile instanceof HTMLElement)) throw new Error(`tile 未挂载：${selector}`)
  return tile
}

function clickTile(view: EditorView, selector: string, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    detail: 1,
    button: 0,
    ...init,
  })
  tileOf(view, selector).dispatchEvent(event)
  return event
}

describe('M1-69：块级图片 plain 单击进源码（独占段升格）', () => {
  test('[M1-69] 独占段图片 plain 单击：光标落块源码区间、块露源码、doc 不变', async () => {
    const view = makeView(BLOCK_IMG_DOC, imageRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: BLOCK_IMG_DOC.length } })
    await flush()
    // 升格已到实例层：ctx.block=true → 块级布局类（fake 复刻 instance.ts:82）。
    expect(tileOf(view, '.fake-image').classList.contains('fake-image--block')).toBe(true)

    clickTile(view, '.fake-image')
    await flush()

    // 端态（Chief 令：不依赖映射）：光标落块源码区间 [0, 行尾]——兜底内建落区间
    // 两端（jsdom 实测落 0），M1-71 改戳后映射腿落 spec.from，两者都在区间内。
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(IMG_UNIT_END)
    // 渲染结果：M0-17 光标在块内 → 块整块露源码，tile 摘除。
    expect(view.contentDOM.querySelector('.fake-image')).toBeNull()
    expect(view.contentDOM.textContent).toContain('![alt](./pics/a.png)')
    // doc 形状不变。
    expect(view.state.doc.toString()).toBe(BLOCK_IMG_DOC)
    view.destroy()
  })

  test('[M1-69] Link 包裹独占段图片 plain 单击：同块级语义', async () => {
    const view = makeView(LINK_IMG_DOC, imageRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: LINK_IMG_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-image').classList.contains('fake-image--block')).toBe(true)

    clickTile(view, '.fake-image')
    await flush()

    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(LINK_LINE_END)
    expect(view.contentDOM.querySelector('.fake-image')).toBeNull()
    expect(view.contentDOM.textContent).toContain('[![alt](./pics/a.png)](https://e.example/x)')
    expect(view.state.doc.toString()).toBe(LINK_IMG_DOC)
    view.destroy()
  })
})

describe('M1-69：Ctrl 与行内形态守卫', () => {
  // M1-61 契约不回归（Chief 红测 ②）：升格后 Ctrl+单击块级图片仍走打开图片通道。
  // 现状绿（M1-61 分支放行）；实现后 M1-55 分支先接（同 return false），殊途同归。
  test('[M1-69 守卫] Ctrl+单击块级图片：仍走打开图片（M1-61 不回归）', async () => {
    const opened: string[] = []
    const view = makeView(BLOCK_IMG_DOC, imageRegistry('./pics/a.png'), (src) => opened.push(src))
    view.dispatch({ selection: { anchor: BLOCK_IMG_DOC.length } })
    await flush()

    const event = clickTile(view, '.fake-image', { ctrlKey: true })
    await flush()

    expect(opened).toEqual(['./pics/a.png'])
    expect(event.defaultPrevented).toBe(true)
    // M1-34 双轴：doc 形状与渲染结果同钉；tile 仍在＝没进源码态（M0-17 未激活）。
    expect(view.state.doc.toString()).toBe(BLOCK_IMG_DOC)
    expect(view.contentDOM.querySelector('.fake-image')).not.toBeNull()
    view.destroy()
  })

  // 行内形态不升格（Chief 红测 ③＋边界②）：M1-60 契约变更（2026-11-16，ADR-0013
  // 修订节条款 3/4 铁律改口）——本测试原钉「plain 单击维持吞」端态已 supersede：
  // 行内 plain 单击改放给内建落光标（非断言放宽，改口声明见 ADR 条款 4）。本测试
  // 保留 M1-69 的本体关切「行内不升格」，放行端态详钉见 preview-inline-click.test.ts。
  test('[M1-60 契约变更] 行内图片 plain 单击：不升格，端态改放行进源码', async () => {
    const view = makeView(INLINE_IMG_DOC, imageRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: INLINE_IMG_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-image').classList.contains('fake-image--block')).toBe(false)

    clickTile(view, '.fake-image')
    await flush()

    // 放行端态（M1-60 探针①②＋行区间断言）：光标离开吞链原位、落本行内；行内
    // 露源码、tile 摘除。
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(INLINE_IMG_LINE_END)
    expect(view.contentDOM.querySelector('.fake-image')).toBeNull()
    expect(view.contentDOM.textContent).toContain(IMG_SRC)
    expect(view.state.doc.toString()).toBe(INLINE_IMG_DOC)
    view.destroy()
  })

  // 行内 html 不升格（M1-55 既有契约）：M1-60 契约变更——原钉「维持吞」端态
  // supersede（同上），image 入行内表不得使行内 html 升格；端态详钉见
  // preview-inline-click.test.ts。
  test('[M1-60 契约变更] 行内 html plain 单击：不升格，端态改放行进源码', async () => {
    const view = makeView(INLINE_HTML_DOC, inlineHtmlRegistry())
    view.dispatch({ selection: { anchor: INLINE_HTML_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-html').classList.contains('fake-html--block')).toBe(false)

    clickTile(view, '.fake-html')
    await flush()

    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(INLINE_HTML_LINE_END)
    expect(view.contentDOM.querySelector('.fake-html')).toBeNull()
    expect(view.contentDOM.textContent).toContain(HTML_SRC)
    expect(view.state.doc.toString()).toBe(INLINE_HTML_DOC)
    view.destroy()
  })

  // 映射失败回退＝吞链不动（验收 6，M1-55 失败注入同手法）：块戳 kind ↔ spec 失步
  // （tile 名义 math-block、doc 无 math-block spec）→ return true 吞链，不回退块边界
  // 落点。对照守卫（现状绿，实现后必须仍绿）；零真实块戳断言（戳面归 M1-71）。
  test('[M1-69 守卫] 映射失败回退：吞链不动（失败注入 kind↔spec 失步）', async () => {
    const view = makeView(BLOCK_IMG_DOC, imageRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: BLOCK_IMG_DOC.length } })
    await flush()
    const tile = tileOf(view, '.fake-image')
    tile.setAttribute('data-md-widget-block', '')
    tile.setAttribute('data-md-widget', 'math-block')

    tile.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1, button: 0 }),
    )
    await flush()

    expect(view.state.selection.main.head).toBe(BLOCK_IMG_DOC.length)
    expect(view.contentDOM.querySelector('.fake-image')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(BLOCK_IMG_DOC)
    view.destroy()
  })
})
