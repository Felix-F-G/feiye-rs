// @vitest-environment jsdom
// ─── M1-60：行内 image／html plain 单击进源码（红→绿一坐，M1-62 模式不留壳）──
//
// 票面：docs/tickets/m1-60-inline-image-html-click-semantics.md；判据＝ADR-0013
// 修订节（2026-11-16 定稿）条款 1/3：第三张具名表 MOUSE_SOURCE_EDIT_INLINE_KINDS
// （image/html 行内形态），分支判据 `!spec.block` 与块级表对称、互不越界；定案
// 「放给内建、不自接映射」——探针①（Core 2026-11-16，dist 实读）：放行后内建落点
// ∈{区间起点, 区间终点}，无第三种落点；探针②：两端落点都露源码（blockIsActive×
// intersects 块级判据不分侧）。math-inline 不入表（Chief 2026-11-16 群令：有
// atomic 装饰 decorations.ts:2064、形态不同、无实证需求，真机验到点不动再立票）。
// fake 契约三件（照 M1-69 订正版，不复刻 M1-55 的 placement:'block' 硬编）：
// ① image/html descriptor 用真声明位 placement:'inline'（registry/index.ts:104/:112）；
// ② 实例吞咽复刻 registry/instance.ts:334-345（findAction==null 即吞；open-link 戳
//   plain 吞／Ctrl 放行分诊在 placeholder fake 逐行同构）；
// ③ ctx.block 布局分叉复刻 instance.ts:82（.md-widget--block → fake 用
//   fake-*-block 类），块级是否到达实例层由此可观。
// 事件路径 = 真实 tile DOM mousedown（M1-10 纪律，M1-69 同壳）。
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

// 行内形态 doc（M1-69 守卫同款）。光标落点断言用「行区间」不钉具体端点（M1-69
// 同款纪律，不依赖映射/环境落点）：真浏览器落点∈{图源码区间起点,终点}（ADR-0013
// M1-60 条款 3 探针①，dist 实读）；jsdom 无布局，posAtCoords 兜底实测落行首 0
// （红→绿首跑实证，M1-69 块级腿同款环境差异）——两端都在本行内，M0-17 当前行
// 展开同效；吞链原位（doc 末，行外）被区间上界排除。
const INLINE_IMG_DOC = 'text ![alt](./pics/a.png) tail\n'
const IMG_SRC = '![alt](./pics/a.png)'
const INLINE_IMG_LINE_END = INLINE_IMG_DOC.indexOf('\n')
const INLINE_HTML_DOC = 'a <kbd>Ctrl</kbd> b\n'
const HTML_SRC = '<kbd>Ctrl</kbd>'
const INLINE_HTML_LINE_END = INLINE_HTML_DOC.indexOf('\n')
// 块级 html（守卫钉用，doc 形状同 M1-55 preview-block-click.test.ts:262）：
// html 无围栏 → 块源码区间＝首行 [0, 行尾]。
const BLOCK_HTML_DOC = '<div class="x">hi</div>\n\ntext\n'
const BLOCK_HTML_LINE_END = BLOCK_HTML_DOC.indexOf('\n')

/** 复刻 registry/instance.ts:48-50 的 findAction（语义同源）。 */
function fakeFindAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

/**
 * image fake：真声明位 placement:'inline'；布局分叉按 ctx.block（复刻
 * registry/index.ts:89-91 ＋ instance.ts:82）；吞咽复刻 instance.ts:334-336 的
 * findAction==null 即吞（本 fake 的 tile 无戳，open-link 分诊在 placeholder fake）。
 * root 带 data-md-src（M1-61 imageOpen 腿同款）。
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
function htmlRegistry(): WidgetRegistry {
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

/**
 * unresolved 占位 fake：复刻 image 占位锚自带 open-link 戳（instance.ts:58 注记）
 * ＋ignoreEvent 的 open-link 分诊全分支（instance.ts:334-345 逐行同构）：戳内
 * plain mousedown 返回 true（吞）——这是落码面 `!hasActionStamp` 前置排除的靶子。
 */
function placeholderRegistry(src: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'image',
    placement: 'inline',
    create: (ctx: WidgetContext) => {
      const dom = document.createElement('span')
      dom.className = ctx.block ? 'fake-image fake-image--block' : 'fake-image'
      dom.setAttribute('data-md-src', src)
      const link = document.createElement('a')
      link.className = 'fake-image-link'
      link.setAttribute('data-md-action', 'open-link')
      dom.appendChild(link)
      const instance: WidgetInstance = {
        dom,
        destroy: () => {},
        ignoreEvent: (event) => {
          const action = fakeFindAction(event.target)
          if (action == null) return true
          const value = action.getAttribute('data-md-action')
          if (value === 'native') return true
          if (value === 'open-link') {
            if (event.type === 'mousedown' && event instanceof MouseEvent && event.ctrlKey)
              return false
            if (event.type === 'contextmenu') return false
            return true
          }
          return false
        },
      }
      return instance
    },
  }
  return new Map([['image', descriptor]])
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

describe('M1-60：行内 plain 单击进源码（放给内建，ADR-0013 修订节条款 3）', () => {
  test('[M1-60] 行内图片 plain 单击：光标落图源码区间、露源码、doc 不变', async () => {
    const view = makeView(INLINE_IMG_DOC, imageRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: INLINE_IMG_DOC.length } })
    await flush()
    // 行内形态不升格（M1-69 联动：ctx.block=false → 无块级布局类）。
    expect(tileOf(view, '.fake-image').classList.contains('fake-image--block')).toBe(false)

    clickTile(view, '.fake-image')
    await flush()

    // 端态（探针①②＋行区间断言）：光标离开吞链原位、落本行内；M0-17 行内露
    // 源码 → tile 摘除、源码上屏。落点两端差异见上方常量注。
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(INLINE_IMG_LINE_END)
    expect(view.contentDOM.querySelector('.fake-image')).toBeNull()
    expect(view.contentDOM.textContent).toContain(IMG_SRC)
    // doc 形状不变。
    expect(view.state.doc.toString()).toBe(INLINE_IMG_DOC)
    view.destroy()
  })

  test('[M1-60] 行内 html plain 单击：同语义（同名 kind 两形态各归各表）', async () => {
    const view = makeView(INLINE_HTML_DOC, htmlRegistry())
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
})

describe('M1-60 守卫：块级、Ctrl、占位戳三面零回归（ADR-0013 修订节条款 5）', () => {
  // 双放行冲突钉（验收②）：html 同名 kind 块/行内两形态同点查表，`spec.block`
  // 互斥保证至多命中一表（条款 1）——块级 plain 单击端态必须仍走块级表链
  // （M1-55），行内表不得越界接走。块级形态到达实例层先钉（复刻 instance.ts:82）。
  test('[M1-60 守卫] 块级 html plain 单击：仍走块级表进源码（双放行冲突不发生）', async () => {
    const view = makeView(BLOCK_HTML_DOC, htmlRegistry())
    view.dispatch({ selection: { anchor: BLOCK_HTML_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-html').classList.contains('fake-html--block')).toBe(true)

    clickTile(view, '.fake-html')
    await flush()

    // 端态（M1-69 同口径）：光标落块源码区间、块露源码、tile 摘除、doc 不变。
    const head = view.state.selection.main.head
    expect(head).toBeGreaterThanOrEqual(0)
    expect(head).toBeLessThanOrEqual(BLOCK_HTML_LINE_END)
    expect(view.contentDOM.querySelector('.fake-html')).toBeNull()
    expect(view.contentDOM.textContent).toContain('<div class="x">hi</div>')
    expect(view.state.doc.toString()).toBe(BLOCK_HTML_DOC)
    view.destroy()
  })

  // Ctrl 维持 M1-61 通道不动（条款 3 落码注意②）：行内分支在 M1-61 分支之后，
  // Ctrl+行内 image 由 M1-61 先接（打开图片），不得落进行内放行。
  test('[M1-60 守卫] Ctrl+行内图片：仍走打开图片（M1-61 不回归）', async () => {
    const opened: string[] = []
    const view = makeView(INLINE_IMG_DOC, imageRegistry('./pics/a.png'), (src) => opened.push(src))
    view.dispatch({ selection: { anchor: INLINE_IMG_DOC.length } })
    await flush()

    const event = clickTile(view, '.fake-image', { ctrlKey: true })
    await flush()

    expect(opened).toEqual(['./pics/a.png'])
    expect(event.defaultPrevented).toBe(true)
    // M1-34 双轴：doc 形状与渲染结果同钉；tile 仍在＝没进源码态（M0-17 未激活）。
    expect(view.state.doc.toString()).toBe(INLINE_IMG_DOC)
    expect(view.contentDOM.querySelector('.fake-image')).not.toBeNull()
    view.destroy()
  })

  // unresolved 占位（open-link 戳）plain 单击维持吞（M1-65 QA e2e 钉「光标不动」）：
  // 落码面 `!hasActionStamp` 前置排除的靶子——无此守卫，占位 plain 单击被放给内建
  // 落光标块首 → 活动块露源码摘 widget（QA 截图 sha256 d9bc58ec 的病根）。
  test('[M1-60 守卫] 占位 open-link 戳 plain 单击：维持吞（光标不动、tile 在）', async () => {
    const view = makeView(INLINE_IMG_DOC, placeholderRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: INLINE_IMG_DOC.length } })
    await flush()

    const event = clickTile(view, '.fake-image-link')
    await flush()

    // 吞链不动：光标原位、事件未被任何 handler 接管（defaultPrevented=false）、
    // tile 在、doc 不变。
    expect(event.defaultPrevented).toBe(false)
    expect(view.state.selection.main.head).toBe(INLINE_IMG_DOC.length)
    expect(view.contentDOM.querySelector('.fake-image')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(INLINE_IMG_DOC)
    view.destroy()
  })
})
