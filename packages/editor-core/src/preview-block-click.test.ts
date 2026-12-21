// @vitest-environment jsdom
// ─── M1-55：块级 widget 单击进源码（红测骨架，壳语义照 M1-21）───────────────
//
// 依据：ADR-0013 修订笔 5812257 + 回填笔 cf6dbd0（kind 定案 mermaid/math-block/html、
// 判序＝先 findAction 后查表、落点＝块内容区间起点、失败回退＝吞链不动）。
// 壳内 = 待实现面预期红（Chief 派令三条之一）；壳外 = 对照钉（现状已绿、实现后必须
// 保持绿，不许混进壳——M1-21 教训）。实现落地时先确认「expected to fail, but
// passed」再拆壳，断言一字不改。
// 断言面贴 doc 坐标与源码可见（M1-34 纪律：红测必须同时断言 doc 形状与渲染结果），
// 不贴 jsdom 拿不到的布局面（Chief 令）。事件路径 = 真实 tile DOM mousedown
// （preview.test.ts:159 Ctrl+点击链接同款真实事件壳，M1-10 纪律）。
// fake instance 必须复刻 registry/instance.ts:271-273 的真实 ignoreEvent 契约
// （findAction==null 即吞，findAction＝closest('[data-md-action]')，instance.ts:30-32）：
// 首跑实证，不带它红会红在 `?? false` 放行的假病根上，测不到真判序。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import { REAL_PLACEMENT } from './real-registry-placement'
import type { WidgetDescriptor, WidgetInstance, WidgetKind, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
// （preview.test.ts 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const MERMAID_DOC = '```mermaid\ngraph TD\n  A --> B\n```\n\ntext\n'
// 内容首行起点（ADR 回填 4：fenced 跳过开围栏行）＝ '```mermaid\n' 之后。
const MERMAID_CONTENT_START = 11

/** 复刻 registry/instance.ts:30-32 的 findAction（测内无真实 action 元素，语义同源）。 */
function fakeFindAction(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest('[data-md-action]') : null
}

function blockWidgetRegistry(kind: WidgetKind, mark: string): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind,
    // M1-34 契约（M1-71 订正）：placement 从真声明位 fixture 表取，禁硬编——
    // 本工厂只服务声明 'block' 的 kind（mermaid/table），能力位与真 registry 对齐。
    placement: REAL_PLACEMENT[kind],
    create: () => {
      const dom = document.createElement('div')
      dom.className = `fake-${kind}`
      dom.textContent = mark
      const instance: WidgetInstance = {
        dom,
        destroy: () => {},
        ignoreEvent: (event) => fakeFindAction(event.target) == null,
      }
      return instance
    },
  }
  return new Map([[kind, descriptor]])
}

function makeView(doc: string, widgets: WidgetRegistry, openLink?: (href: string) => void): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), createPreviewExtension({ widgets, openLink })],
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

describe('M1-55：块级 widget 单击进源码', () => {
  // 红壳已拆（2026-11-16 实现笔：新表判序＋preview mousedown 映射）：曾为 test.fails，
  // 实现落地首跑实证「expected to fail, but passed」后拆壳，断言一字未改。
  test('[M1-55] 单击渲染态 mermaid tile：光标落内容首行、源码露出、doc 不变', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-mermaid').getAttribute('data-md-widget')).toBe('mermaid')

    clickTile(view, '.fake-mermaid')
    await flush()

    // 裁定四：fenced 跳过开围栏行，光标落内容首行起点，不展开选区。
    expect(view.state.selection.main.anchor).toBe(MERMAID_CONTENT_START)
    expect(view.state.selection.main.head).toBe(MERMAID_CONTENT_START)
    // 渲染结果：M0-17 光标在块内 → 块整块露源码，tile 拆除。
    expect(view.contentDOM.textContent).toContain('graph TD')
    expect(view.contentDOM.querySelector('.fake-mermaid')).toBeNull()
    // doc 形状不变。
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })

  // 对照钉（现状绿，实现后必须保持绿）：映射失败 → 吞链不动（ADR 回填：决议 5），
  // 不许回退到块边界落点（票面 seam 3「点了跳一下」禁令）。
  // 失败注入（跟着实现笔映射键换键，骨架注释预留通道；断言「吞链不动」不改）：把
  // kind 戳改成本表内另一个 kind（math-block），造「戳↔spec 失步」——tile 名义上属
  // math-block，但 field specs 里没有覆盖它的 math-block 块区间（本 doc 只有
  // mermaid），即票面 seam 3 的「tile 无对应块区间」。剥戳（removeAttribute）不复用：
  // 无块戳的事件实现笔不认成块单击、交内建（posAtCoords 兜底落 0），那是另一条路径，
  // 不是映射失败面。
  test('[M1-55] 映射失败：吞链不动（光标与渲染态零变化）', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    const tile = tileOf(view, '.fake-mermaid')
    tile.setAttribute('data-md-widget', 'math-block')

    tile.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1, button: 0 }),
    )
    await flush()

    expect(view.state.selection.main.head).toBe(MERMAID_DOC.length)
    expect(view.contentDOM.querySelector('.fake-mermaid')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })

  // 对照钉：table 走旧表 MOUSE_PASSTHROUGH_KINDS（M1-27 通道），普通 code 块
  // blockWidgetKind 返回 null 天然无 widget——两者都不得进新表映射（Chief：两表
  // 命中同一 kind 是双放行冲突；新表命中分支必须显式排除 table）。
  // jsdom 无布局：放行后的内建选区走 posAtCoords 兜底（实测落 0），本钉不钉兜底值，
  // 只钉「事件进了编辑器链（选区变了＝没被吞）＋doc 不变」；table 真实光标手感归
  // M1-27 六条 e2e（浏览器腿）。
  test('[M1-55] table 与普通 code 块：点击零变化', async () => {
    const tableDoc = '| a | b |\n| - | - |\n| 1 | 2 |\n\ntext\n'
    const tableView = makeView(tableDoc, blockWidgetRegistry('table', 'fake table'))
    tableView.dispatch({ selection: { anchor: tableDoc.length } })
    await flush()
    clickTile(tableView, '.fake-table')
    await flush()
    // 没被吞：放行链照旧（若回归成吞链，光标停在 doc.length → 此断言红）。
    expect(tableView.state.selection.main.head).not.toBe(tableDoc.length)
    expect(tableView.state.doc.toString()).toBe(tableDoc)
    tableView.destroy()

    // 普通 code 块：无 tile、无新表映射，点击走内建路径，doc 不变、源码照常可见。
    const codeDoc = '```js\nlet v = 1\n```\n\ntext\n'
    const codeView = makeView(codeDoc, new Map())
    codeView.contentDOM.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1, button: 0 }),
    )
    await flush()
    expect(codeView.state.doc.toString()).toBe(codeDoc)
    expect(codeView.contentDOM.textContent).toContain('let v = 1')
    codeView.destroy()
  })
})

// ── 键鼠四语义（票面「照 ADR-0013 修订节条款 2」）──────────────────────────────
// jsdom 可钉四条：多击、修饰键、IME 组合态、右键——共性是「映射不偷内建／既有
// 语义的手势」。IME 置真走 preview-composing.test.ts:53-57 先例（inputState 计数，
// 与 dist 6.43.15 :7921 的 view.composing getter 同源），compositionstart 事件驱动
// 仍归 e2e／真机腿；拖拽选字优先无单测面（本票零指针捕获接触），同 M1-27 口径。
describe('M1-55 键鼠四语义：映射不偷手势', () => {
  test('detail≥2 多击不算单击进源码（映射不触发，交内建）', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    tileOf(view, '.fake-mermaid').dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 2, button: 0 }),
    )
    await flush()
    // 映射未触发：光标没落内容首行（内建在 jsdom 无布局兜底、真机为词选——两界共同
    // 点都不是 11 的映射落点）。
    expect(view.state.selection.main.head).not.toBe(MERMAID_CONTENT_START)
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })

  test('修饰键不映射（M1-37 ctrl 加选 / shift 扩选语义保留）', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    tileOf(view, '.fake-mermaid').dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        detail: 1,
        button: 0,
        ctrlKey: true,
      }),
    )
    await flush()
    expect(view.state.selection.main.head).not.toBe(MERMAID_CONTENT_START)
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })

  test('IME 组合态不打断：composing 中单击不映射，整事件交回既有链路', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    // 置真照 preview-composing.test.ts:53-57 先例：inputState.composing 是
    // view.composing getter（dist 6.43.15 :7921）读的同一内部计数，置位即走真
    // getter，不 shadow；compositionstart 事件驱动归 e2e／真机腿。
    ;(view as unknown as { inputState: { composing: number } }).inputState.composing = 1
    expect(view.composing).toBe(true)

    clickTile(view, '.fake-mermaid')
    await flush()

    // ADR-0013 决议 5 IME 条款（Chief 修笔 2026-11-16）：组合态整事件交回既有链路，
    // 本 handler 不映射。修前映射落内容首行 11——此断言即红相（Spec 轴 FAIL 项的行为面）。
    expect(view.state.selection.main.head).not.toBe(MERMAID_CONTENT_START)
    // jsdom 无布局：门放行后内建兜底落点不在本 handler 控制内（实测落 0，0 仍在块
    // 区间内、块照 M0-17 露源码），「组合不被打断」的真机手感 jsdom 钉不住，归
    // e2e／真机腿；此处钉「不经本 handler 映射」＋doc 形状不变（M1-34 双断言）。
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })

  test('右键不变：button=2 mousedown 不映射，contextmenu 维持吞链', async () => {
    const view = makeView(MERMAID_DOC, blockWidgetRegistry('mermaid', 'fake mermaid'))
    view.dispatch({ selection: { anchor: MERMAID_DOC.length } })
    await flush()
    const tile = tileOf(view, '.fake-mermaid')
    tile.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, detail: 1, button: 2 }),
    )
    await flush()
    // button=2：仅左键映射，内建对非左键 mousedown 不动选区 → 光标原位。
    expect(view.state.selection.main.head).toBe(MERMAID_DOC.length)
    tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await flush()
    // contextmenu：新表只放行 mousedown，右键整链吞（现状），选区仍原位。
    expect(view.state.selection.main.head).toBe(MERMAID_DOC.length)
    expect(view.state.doc.toString()).toBe(MERMAID_DOC)
    view.destroy()
  })
})

// ─── M1-65：盖标目标不放行进源码（ADR-0013 M1-65 修订节条款 4＋打回轮）──────────
// 病灶：html 块内 summary/a 是真交互元素但不盖 data-md-action（render/html.ts 不盖），
// 被 instance 判「无交互元素」吞掉后又被 M1-55 分支放行进源码映射（QA S07 details
// toggle 红）。修法＝Widgets 盖标（instance DOM 层）＋本侧放行面前置排除：native 腿
// 排除 M1-61 Ctrl 派发，M1-55 源码映射面排除「任何 data-md-action 戳」（打回轮扩面，
// Chief 终裁 2026-11-16——吞咽分裂后「有交互元素但 plain 要吞」也走吞链，判序前提
// 「实例吞咽＝无交互元素」对盖标目标失真）。preview:1258 的排除线只挡 blockSourceEdit
// 接手，挡不住放行后内建把光标落块边界——放行面必须截停。
// fake 复刻 Widgets 契约（盖标：summary → native、a[href] → open-link＋data-href，
// 均在 instance DOM 层；吞咽按 2026-11-16 打回轮 Chief 终裁：无标吞＝instance.ts
// :277-279 现状、native 维持吞、open-link 分 ctrlKey——plain mousedown 吞・Ctrl 放
// 行）。Widgets 实现笔落库后与 registry/instance.ts 核对齐。
describe('M1-65：native 目标不放行进源码', () => {
  const HTML_DOC = '<div class="x">hi</div>\n\ntext\n'

  function nativeHtmlRegistry(): WidgetRegistry {
    const descriptor: WidgetDescriptor = {
      kind: 'html',
      // M1-34 契约变更（M1-71 验收 3）：html 真声明位是 'inline'（registry/index.ts:112，
      // 能力位；块级实布局看 spec.block/ctx.block）。原硬编 'block' 与真 registry 漂移，
      // 正是单测假绿病根——盖块戳改按实布局（∪ spec.block）后，块级 html 照旧有块戳、
      // M1-55 语义不变；端态断言原样绿（映射→兜底两路等价），语义断言一字未松。
      placement: REAL_PLACEMENT.html,
      create: () => {
        const dom = document.createElement('div')
        dom.className = 'fake-html'
        const summary = document.createElement('summary')
        summary.setAttribute('data-md-action', 'native')
        summary.textContent = 'toggle'
        const link = document.createElement('a')
        link.className = 'fake-html-link'
        link.setAttribute('data-md-action', 'open-link')
        link.setAttribute('data-href', 'https://i.example/x')
        link.textContent = 'link'
        const plain = document.createElement('div')
        plain.className = 'fake-html-plain'
        plain.textContent = 'plain'
        dom.append(summary, link, plain)
        const instance: WidgetInstance = {
          dom,
          destroy: () => {},
          // 打回轮吞咽契约（Chief 终裁 2026-11-16）：无标吞（:277-279 现状）／
          // native 维持吞（光标不动＝M1-55 之前 details 的既有链）／open-link 分
          // ctrlKey——plain mousedown 吞（光标不动、widget 在、导航由 instance
          // click :220 preventDefault 拦）、Ctrl 放行进 links handler；未知戳值默认吞。
          ignoreEvent: (event) => {
            const action =
              event.target instanceof Element
                ? event.target.closest('[data-md-action]')
                : null
            if (!action) return true
            const value = action.getAttribute('data-md-action')
            if (value === 'open-link') {
              return !(
                event instanceof MouseEvent &&
                event.type === 'mousedown' &&
                event.ctrlKey
              )
            }
            return true
          },
        }
        return instance
      },
    }
    return new Map([['html', descriptor]])
  }

  test('[M1-65] 单击 native 目标（summary）：整链不认领，光标与渲染态零变化', async () => {
    const view = makeView(HTML_DOC, nativeHtmlRegistry())
    view.dispatch({ selection: { anchor: HTML_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-html')).not.toBeNull()

    clickTile(view, '.fake-html [data-md-action="native"]')
    await flush()

    // native 语义：放行面截停 → eventBelongsToEditor 整链丢弃 → 光标不动（真机
    // 也不落块边界）；原生 toggle 由 instance click 分支不 preventDefault 保留。
    expect(view.state.selection.main.anchor).toBe(HTML_DOC.length)
    expect(view.state.selection.main.head).toBe(HTML_DOC.length)
    // M1-34 双轴：doc 形状与渲染结果同钉——tile 仍在＝没进源码态（M0-17 未激活）。
    expect(view.state.doc.toString()).toBe(HTML_DOC)
    expect(view.contentDOM.querySelector('.fake-html')).not.toBeNull()
    view.destroy()
  })

  // 对照守卫（现状绿，落守卫后必须仍绿，注释标明不是红）：块级 html 非交互区单击
  // 仍进源码——M1-55 不回退（Chief 约束①）；盖标按元素不按块（wrapper 盖标案否决）。
  test('[M1-55 不回退] 单击块级 html 非交互区仍进源码', async () => {
    const view = makeView(HTML_DOC, nativeHtmlRegistry())
    view.dispatch({ selection: { anchor: HTML_DOC.length } })
    await flush()

    clickTile(view, '.fake-html-plain')
    await flush()

    // html 无围栏 → 内容首行＝块起点 0（preview.ts blockContentStartOf）。
    expect(view.state.selection.main.anchor).toBe(0)
    // 进源码态：tile 摘除、源码露出（M0-17 活动块）。
    expect(view.contentDOM.querySelector('.fake-html')).toBeNull()
    expect(view.contentDOM.textContent).toContain('<div class="x">hi</div>')
    expect(view.state.doc.toString()).toBe(HTML_DOC)
    view.destroy()
  })

  // 打回轮红腿（QA e2e :151 plain 腿的单元面，Chief 终裁 2026-11-16）：open-link
  // plain mousedown 实例吞咽后，排除若只认 native 值会被 M1-55 分支接出放行 →
  // :1258 排除线退回映射 → 内建兜底动光标 → 活动块露源码、widget 摘除（判序前提
  // 「实例吞咽＝无交互元素」失真）。扩成「任何 data-md-action 戳不接出」后吞链丢弃。
  test('[M1-65 打回] 单击 open-link（plain）：不被 M1-55 接出，光标与渲染态零变化', async () => {
    const opened: string[] = []
    const view = makeView(HTML_DOC, nativeHtmlRegistry(), (href) => opened.push(href))
    view.dispatch({ selection: { anchor: HTML_DOC.length } })
    await flush()
    expect(tileOf(view, '.fake-html [data-md-action="open-link"]')).not.toBeNull()

    const event = clickTile(view, '.fake-html [data-md-action="open-link"]')
    await flush()

    // 吞链丢弃：links 不开（只认 ctrlKey）、无人 preventDefault、光标不动（真机也
    // 不落块边界）；导航由 instance click :220 preventDefault 拦（Widgets 面）。
    expect(opened).toEqual([])
    expect(event.defaultPrevented).toBe(false)
    expect(view.state.selection.main.anchor).toBe(HTML_DOC.length)
    expect(view.state.selection.main.head).toBe(HTML_DOC.length)
    // M1-34 双轴：doc 形状与渲染结果同钉——tile 仍在＝没进源码态（M0-17 未激活）。
    expect(view.state.doc.toString()).toBe(HTML_DOC)
    expect(view.contentDOM.querySelector('.fake-html')).not.toBeNull()
    view.destroy()
  })

  // 打回轮对照守卫（现状绿，扩面后必须仍绿，注释标明不是红）：Ctrl+单击 open-link
  // 实例放行（吞咽分裂新契约）→ swallowed=false → 分支全跳 → 事件进 links handler
  // （Ctrl+mousedown→[data-href]→preventDefault+openLink，preview.ts:1108-1120）。
  // 扩排除不得误伤 Ctrl 腿——若有人把排除上提到 ignoreEvent 层或 M1-61 面，此腿即红。
  test('[M1-65 打回守卫] Ctrl+单击 open-link 照常进 links handler：开链、不误伤', async () => {
    const opened: string[] = []
    const view = makeView(HTML_DOC, nativeHtmlRegistry(), (href) => opened.push(href))
    view.dispatch({ selection: { anchor: HTML_DOC.length } })
    await flush()

    const event = clickTile(view, '.fake-html [data-md-action="open-link"]', { ctrlKey: true })

    expect(opened).toEqual(['https://i.example/x'])
    expect(event.defaultPrevented).toBe(true)
    // links handler return true 截停内建：光标不动、widget 不摘除。
    expect(view.state.selection.main.head).toBe(HTML_DOC.length)
    expect(view.contentDOM.querySelector('.fake-html')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(HTML_DOC)
    view.destroy()
  })
})
