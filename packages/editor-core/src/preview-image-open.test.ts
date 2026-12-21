// @vitest-environment jsdom
// ─── M1-61：图片 Ctrl+单击＝「打开图片」（alt mark 腿）────────────────────────
//
// 票面：docs/tickets/m1-61-image-ctrl-click-open.md（方案 A 条款 2/3/5，Chief 拍板）。
// 命中面两条腿一个约定，值都是 raw markdown src：widget tile root 的 `data-md-src`
// （Widgets 戳 1de505c）与无 widget 降级 alt mark 的 `data-src`（decorations.ts:1996）。
// tile 腿的事件到 handler 还差放行面（widget-adapter ignoreEvent ctrl 分支，随
// ADR-0013 M1-60 修订节落码，票面验收第 1 条）——本文件先钉 alt 腿（mark 装饰不经
// ignoreEvent，事件天然到 domEventHandler）；tile 腿红测随放行分支一笔落（红→绿一坐）。
// 事件路径 = 真实 DOM mousedown（preview.test.ts:159 Ctrl+点击链接同款，M1-10 纪律）；
// composing 置真照 preview-block-click.test.ts:204-208 先例（inputState.composing 计数，
// 即 dist 6.43.15 view.composing getter 读的同一内部状态）。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import type { WidgetDescriptor, WidgetInstance, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
// （preview.test.ts 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 图片段落不在首块：选区放别处让图片块保持非活动，alt mark 才渲染（M0-17 活动块显源码）。
const IMG_DOC = 'first\n\n![alt text](./pics/a.png)\n'
// 行内形态（M1-69 契约变更后 plain 守卫专用）：图与前后文本同段＝真行内图；光标停
// 另一段防活动块摘 tile。IMG_DOC 的图是独占段，M1-69 升格后属块级语义，不再承载
// 「行内 plain 维持吞」的对照面。
const INLINE_PLAIN_DOC = 'first\n\nbefore ![alt text](./pics/a.png) tail\n'
const REF_DOC = '![alt][logo]\n\n[logo]: https://i.example/x.png\n'

function makeView(
  doc: string,
  openImage?: (src: string) => void,
  widgets: WidgetRegistry = new Map(),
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

function altMarkOf(view: EditorView): HTMLElement {
  const mark = view.contentDOM.querySelector('.cm-md-image-alt')
  if (!(mark instanceof HTMLElement)) throw new Error('alt mark 未挂载')
  return mark
}

/**
 * 真实事件壳：单击 mousedown 冒泡派发。detail:1＝真单击（jsdom 默认 detail:0，
 * CM6 内建 getClickType 按 event.detail 判击数，0 会被当非单击走「立即应用选区」
 * 分支——preview-block-click.test.ts:76 先例）；button:0 左键同先例。
 */
function clickOn(mark: HTMLElement, init: MouseEventInit = {}): MouseEvent {
  const event = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    detail: 1,
    button: 0,
    ...init,
  })
  mark.dispatchEvent(event)
  return event
}

describe('M1-61：图片 Ctrl+单击打开（alt mark 腿）', () => {
  test('Ctrl+单击 alt mark → openImage 收 raw src，事件被接管，doc 不变', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src))
    view.dispatch({ selection: { anchor: 0 } })
    await flush()

    const mark = altMarkOf(view)
    expect(mark.getAttribute('data-src')).toBe('./pics/a.png')
    const event = clickOn(mark, { ctrlKey: true })
    expect(opened).toEqual(['./pics/a.png'])
    expect(event.defaultPrevented).toBe(true)
    // M1-34 双轴：doc 形状与渲染结果同时钉。
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    expect(view.contentDOM.querySelector('.cm-md-image-alt')).not.toBeNull()
    view.destroy()
  })

  test('引用式图片：data-src 取定义 URL，Ctrl+单击交同一值', async () => {
    const opened: string[] = []
    const view = makeView(REF_DOC, (src) => opened.push(src))
    view.dispatch({ selection: { anchor: REF_DOC.length } })
    await flush()

    const mark = altMarkOf(view)
    expect(mark.getAttribute('data-src')).toBe('https://i.example/x.png')
    const event = clickOn(mark, { ctrlKey: true })
    expect(opened).toEqual(['https://i.example/x.png'])
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe(REF_DOC)
    view.destroy()
  })

  // 「不接管」的可观测量＝openImage 未被调 + 光标交内建选区语义。CM6 内建 mousedown
  // 移光标本就 preventDefault（dist :5046 `return mouseSel.dragging === false`，选区外
  // 落点恒 true），断「不 preventDefault」不可满足——Chief 2026-11-16 定性：期望写错，
  // 不是实现让步。jsdom 无布局，内建 posAtCoords 兜底落 0：照 preview-block-click
  // .test.ts:132 先例不钉兜底值，钉「光标离开原位＝事件进了内建链」。锚点 5＝"first"
  // 末，不在图片块（M0-17 活动块露源码会拆 mark）。
  test('未注入 openImage → 不接管：openImage 未调、光标交内建', async () => {
    const view = makeView(IMG_DOC)
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    const mark = altMarkOf(view)
    clickOn(mark, { ctrlKey: true })
    expect(view.state.selection.main.head).not.toBe(5)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })

  test('plain click（无 ctrl）→ 不接管：openImage 未调、光标交内建', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src))
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    const mark = altMarkOf(view)
    clickOn(mark)
    expect(opened).toEqual([])
    expect(view.state.selection.main.head).not.toBe(5)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })

  test('composing 中 Ctrl+单击 → 不打断组合（M1-55 同款门，事件交回原链）', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src))
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    const inputState = view as unknown as { inputState: { composing: number } }
    inputState.inputState.composing = 1
    try {
      expect(view.composing).toBe(true)
      const mark = altMarkOf(view)
      clickOn(mark, { ctrlKey: true })
      expect(opened).toEqual([])
      // 门生效＝本 handler 零介入：不调 openImage、不截停（截停则内建不跑、光标原位）。
      // CM6 只对 key 事件 ignoreDuringComposition（dist :4699），mousedown 组合中照走
      // 内建选区（兜底落 0）——光标动＝事件真交回了原链。
      expect(view.state.selection.main.head).not.toBe(5)
    } finally {
      inputState.inputState.composing = 0
    }
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })
})

// ─── tile 腿（widget 渲染态）──────────────────────────────────────────────────
// 前提＝放行面（ADR-0013 修订节条款 2，Chief 令 2026-11-16）：image tile 无
// `[data-md-action]` → 实例 ignoreEvent 吞（registry/instance.ts:277-279）→
// mousedown 被 eventBelongsToEditor 整链丢弃，domEventHandler 根本收不到——红腿
// 红在此（放行面缺失），不在 handler。放行分支落地后红→绿一坐（M1-62 模式，
// 不留长期壳）；红相预期：前两条红，后两条对照守卫现状绿。
// fake tile 复刻两个真实契约：Widgets 戳 `1de505c`（root 带 `data-md-src`＝raw src）
// 与 instance.ts:277-279 的 ignoreEvent（findAction==null 即吞，:30-32）。
function imageWidgetRegistry(src: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'image',
    placement: 'inline',
    create: () => {
      const dom = document.createElement('span')
      dom.className = 'fake-image-tile'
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

/** 复刻 registry/instance.ts:30-32 的 findAction（tile 内无真实 action 元素，语义同源）。 */
function fakeFindAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

function tileOf(view: EditorView): HTMLElement {
  const tile = view.contentDOM.querySelector('.fake-image-tile')
  if (!(tile instanceof HTMLElement)) throw new Error('image tile 未挂载')
  return tile
}

describe('M1-61：图片 Ctrl+单击打开（tile 腿，放行面落地后红→绿）', () => {
  test('Ctrl+单击 tile → openImage 收 raw src，事件被接管，不进源码态', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src), imageWidgetRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 0 } })
    await flush()

    const tile = tileOf(view)
    expect(tile.getAttribute('data-md-src')).toBe('./pics/a.png')
    const event = clickOn(tile, { ctrlKey: true })
    expect(opened).toEqual(['./pics/a.png'])
    expect(event.defaultPrevented).toBe(true)
    // M1-34 双轴：doc 形状与渲染结果同时钉；tile 仍在＝没进源码态（M0-17 未激活）。
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    expect(view.contentDOM.querySelector('.fake-image-tile')).not.toBeNull()
    view.destroy()
  })

  test('composing 中 Ctrl+单击 tile → 事件交回原链（openImage 未调、光标走内建）', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src), imageWidgetRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    const inputState = view as unknown as { inputState: { composing: number } }
    inputState.inputState.composing = 1
    try {
      expect(view.composing).toBe(true)
      const tile = tileOf(view)
      clickOn(tile, { ctrlKey: true })
      // 放行面无 composing 门（照 M1-55 同构：门在 handler 的 preventDefault 前）；
      // handler 门 return false → 内建选区接管（兜底落 0）＝交回原链。
      expect(opened).toEqual([])
      expect(view.state.selection.main.head).not.toBe(5)
    } finally {
      inputState.inputState.composing = 0
    }
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })

  // 对照守卫（不进红相）：行内图 plain click 不派发 openImage（M1-61 是 Ctrl 面）。
  // 光标面两段契约：M1-60 放行分支（ADR-0013 修订节条款 3/4）落地前「吞链丢弃＝
  // 光标不动」，落地后放行交内建选区——旧钉 toBe(0) 随放行过期，且 jsdom 兜底落 0
  // 与初始 anchor:0 重合＝假绿（真浏览器落点击处必红；Chief 2026-11-16 放行补迁移）。
  // fixture 原用 IMG_DOC（独占段图），M1-69 升格后属块级语义——按 M1-34 契约变更换
  // 真行内形态（前后有文本），不是放宽断言。照 :112 先例不钉兜底值：初始锚挪 5
  // （"first" 末，不在图片块），钉「光标离开原位＝事件进了内建链」。
  test('plain click tile 不派发：openImage 未调、光标交内建选区', async () => {
    const opened: string[] = []
    const view = makeView(
      INLINE_PLAIN_DOC,
      (src) => opened.push(src),
      imageWidgetRegistry('./pics/a.png'),
    )
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    clickOn(tileOf(view))
    expect(opened).toEqual([])
    expect(view.state.selection.main.head).not.toBe(5)
    expect(view.state.doc.toString()).toBe(INLINE_PLAIN_DOC)
    view.destroy()
  })

  // 对照守卫：未注入 openImage 的 Ctrl+单击 tile 光标不动＝放行配对义务（条款 5）。
  // 现状绿靠的是放行面缺失（整链丢弃）；落地后绿靠的是 handler 对 tile 腿 return true
  // 截停——若实现漏了截停，内建接管光标会动，此守卫即红。
  test('未注入 openImage＋Ctrl+单击 tile → 截停不落内建（条款 5 配对义务）', async () => {
    const view = makeView(IMG_DOC, undefined, imageWidgetRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    clickOn(tileOf(view), { ctrlKey: true })
    expect(view.state.selection.main.head).toBe(5)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })
})

// ─── M1-65：tile 内 native 目标不放行 Ctrl 派发（红→绿一坐，M1-62 模式不留壳）──
// 病灶：Widgets 按 M1-65 条款 1 在 tile 内交互子元素盖 `data-md-action="native"`
// 后，该子元素的 Ctrl+单击仍走 M1-61 放行分支——imageOpen 的
// closest('[data-md-src]') 会从子元素命中 tile root 误派发（点的是子元素，不是
// 图片本体）。修法＝放行面（widget-adapter M1-61 分支）前置 native 排除：native
// 目标不放行，事件维持吞链丢弃（openImage 不调、无 preventDefault、光标不动）。
// fake 复刻 Widgets 契约：root `data-md-src`＝1de505c 戳；子元素 `data-md-action=
// "native"`＝M1-65 条款 1 盖标；ignoreEvent＝M1-65 条款 2 吞咽（无标吞＝:277-279
// 现状、native 维持吞）。Widgets 实现笔落库后与 registry/instance.ts 核对齐。
function imageWithNativeRegistry(src: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind: 'image',
    placement: 'inline',
    create: () => {
      const dom = document.createElement('span')
      dom.className = 'fake-image-tile'
      dom.setAttribute('data-md-src', src)
      const img = document.createElement('img')
      img.alt = 'a'
      const native = document.createElement('span')
      native.className = 'fake-native'
      native.setAttribute('data-md-action', 'native')
      native.textContent = 'native'
      dom.append(img, native)
      const instance: WidgetInstance = {
        dom,
        destroy: () => {},
        ignoreEvent: (event) => {
          const action =
            event.target instanceof Element
              ? event.target.closest('[data-md-action]')
              : null
          if (!action) return true
          return action.getAttribute('data-md-action') === 'native'
        },
      }
      return instance
    },
  }
  return new Map([['image', descriptor]])
}

function nativeChildOf(view: EditorView): HTMLElement {
  const el = view.contentDOM.querySelector('.fake-image-tile .fake-native')
  if (!(el instanceof HTMLElement)) throw new Error('native 子元素未挂载')
  return el
}

describe('M1-65：tile 内 native 目标不放行 Ctrl 派发', () => {
  test('[M1-65] Ctrl+单击 tile 内 native 子元素：不放行，openImage 未调、整链丢弃', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src), imageWithNativeRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 0 } })
    await flush()
    const tile = tileOf(view)
    expect(tile.getAttribute('data-md-src')).toBe('./pics/a.png')
    expect(tile.querySelector('.fake-native')).not.toBeNull()

    // 红因：M1-61 分支放行 → imageOpen closest('[data-md-src]') 从子元素命中 root
    // → 误派发＋preventDefault。守卫后：native 排除前置 → 吞链丢弃 → 两者皆不发生。
    const event = clickOn(nativeChildOf(view), { ctrlKey: true })
    expect(opened).toEqual([])
    expect(event.defaultPrevented).toBe(false)
    // M1-34 双轴：doc 形状与渲染结果同钉；光标不动＝吞链语义。
    expect(view.state.selection.main.head).toBe(0)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    expect(view.contentDOM.querySelector('.fake-image-tile')).not.toBeNull()
    view.destroy()
  })

  // 对照守卫（现状绿，落守卫后必须仍绿，注释标明不是红）：tile root 本体 Ctrl+单击
  // 照常派发——M1-61 主行为不回退；root 无 native 戳，closest 语义不受子元素影响。
  test('[M1-61 不回退] Ctrl+单击 tile root 照常派发 openImage', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src), imageWithNativeRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 0 } })
    await flush()

    const event = clickOn(tileOf(view), { ctrlKey: true })
    expect(opened).toEqual(['./pics/a.png'])
    expect(event.defaultPrevented).toBe(true)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })

  // 对照守卫（现状绿）：plain click native 子元素维持吞——无 ctrl 本就不进 M1-61
  // 分支，吞链丢弃＝光标不动；落守卫后语义不变。
  test('[M1-65 对照] plain click native 子元素维持吞：openImage 未调、光标不动', async () => {
    const opened: string[] = []
    const view = makeView(IMG_DOC, (src) => opened.push(src), imageWithNativeRegistry('./pics/a.png'))
    view.dispatch({ selection: { anchor: 5 } })
    await flush()

    clickOn(nativeChildOf(view))
    expect(opened).toEqual([])
    expect(view.state.selection.main.head).toBe(5)
    expect(view.state.doc.toString()).toBe(IMG_DOC)
    view.destroy()
  })
})
