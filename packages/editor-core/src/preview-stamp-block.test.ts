// @vitest-environment jsdom
// ─── M1-71：stampWidget 盖块戳按实布局（声明 'block' ∪ spec.block，Chief 判据）──
//
// 票面：docs/tickets/m1-71-stampwidget-block-stamp.md；红→绿一坐（M1-62 模式不留壳）。
// fake 契约（验收 2/3「不许 fake 硬编」）：placement 一律按真 registry 声明位抄
//（packages/widgets/src/registry/index.ts:104-112）。editor-core 不能 import
// @md-studio/widgets（depcruise `editor-core-boundaries`，ADR-0001 包图），fixture 表
// file:line 锚定＋registry 侧钉测对账（票面 Notes「依赖墙」节）。
// 判据：声明 'block'（math-block/table/mermaid）∪ spec.block → 盖 data-md-widget-block；
// 行内形态（math-inline/行内 image/行内 html，spec.block=false）恒无戳。
// 块级 html＝HTMLBlock 整块发射 block:true（decorations.ts:1705-1713）；M1-69 升格
// image 块 spec 同为 block:true——改戳前两者都因声明 'inline' 漏盖（本票病灶）。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { describe, expect, test } from 'vitest'
import { createPreviewExtension } from './index'
import { findExtension, findSnapshot, openFind, setFindQuery } from './find'
import { REAL_PLACEMENT } from './real-registry-placement'
import type { WidgetDescriptor, WidgetInstance, WidgetKind, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
//（preview.test.ts 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 真 registry 声明位见 ./real-registry-placement（M1-71 共享 fixture 表，单源）。

function fakeRegistry(kind: WidgetKind, mark: string, fail = false): WidgetRegistry {
  const descriptor: WidgetDescriptor = {
    kind,
    placement: REAL_PLACEMENT[kind],
    create: () => {
      if (fail) throw new Error('boom')
      const dom = document.createElement('div')
      dom.className = `fake-${kind}`
      dom.textContent = mark
      const instance: WidgetInstance = { dom, destroy: () => {} }
      return instance
    },
  }
  return new Map([[kind, descriptor]])
}

// 块级形态：html＝HTMLBlock 独块；image＝M1-69 独占段升格；mermaid/math-block/table＝
// 声明 'block' 的既有块级 kind。
const HTML_BLOCK_DOC = '<div class="x">hi</div>\n\ntext\n'
const BLOCK_IMG_DOC = '![alt](./pics/a.png)\n\ntext\n'
const MERMAID_DOC = '```mermaid\ngraph TD\n  A --> B\n```\n\ntext\n'
// math 两腿照 find.test.ts 模式：光标必须落在块外（前段），块内 active 即露源码不挂 tile。
const MATH_BLOCK_DOC = '前段\n\n$$\nmc^2\n$$'
const TABLE_DOC = '前段\n\n| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |'
// 行内形态（守卫钉）：spec.block=false，改戳前后都不得有块戳。图/HTML 句前置一段，
// 光标落前段——所在段 active 即不发行内 widget（decorations active 早退）。
const INLINE_IMG_DOC = 'first\n\nbefore ![alt](./pics/a.png) tail\n'
const INLINE_HTML_DOC = '前段\n\na <kbd>Ctrl</kbd> b\n'
const MATH_INLINE_DOC = '隔壁\n\n公式 $E=mc^2$ 样本'

function makeView(doc: string, widgets: WidgetRegistry): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), createPreviewExtension({ widgets }), findExtension()],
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

describe('M1-71：块戳按实布局（∪ spec.block）', () => {
  test('[M1-71] html 块 tile 有块戳：真声明 inline、按 spec.block 盖（∪ 腿）', async () => {
    const view = makeView(HTML_BLOCK_DOC, fakeRegistry('html', 'hi'))
    view.dispatch({ selection: { anchor: HTML_BLOCK_DOC.length } })
    await flush()
    const tile = tileOf(view, '.fake-html')
    expect(tile.getAttribute('data-md-widget')).toBe('html')
    expect(tile.hasAttribute('data-md-widget-block')).toBe(true)
    view.destroy()
  })

  test('[M1-71] M1-69 升格 image 块 tile 有块戳（验收 5 联动）', async () => {
    const view = makeView(BLOCK_IMG_DOC, fakeRegistry('image', '[img]'))
    view.dispatch({ selection: { anchor: BLOCK_IMG_DOC.length } })
    await flush()
    const tile = tileOf(view, '.fake-image')
    expect(tile.getAttribute('data-md-widget')).toBe('image')
    expect(tile.hasAttribute('data-md-widget-block')).toBe(true)
    view.destroy()
  })

  test('[M1-71] 渲染失败 fallback 同判据盖戳：html 块 create 抛错 → fallback 有块戳', async () => {
    const view = makeView(HTML_BLOCK_DOC, fakeRegistry('html', '', true))
    view.dispatch({ selection: { anchor: HTML_BLOCK_DOC.length } })
    await flush()
    const fallback = tileOf(view, '.cm-md-widget-error')
    expect(fallback.getAttribute('data-md-widget')).toBe('html')
    expect(fallback.hasAttribute('data-md-widget-block')).toBe(true)
    view.destroy()
  })

  // find 连坐（验收 6，find.ts:183/:471 消费同一戳）：未盖戳 → 块不进 mounted →
  // 模型腿对块源码再搜一次 → 双计；盖戳后 mounted 跳过模型 → total=1。find 零改动。
  test('[M1-71 连坐] find 渲染态 html 块命中不双计：盖戳 → mounted → 模型跳过', async () => {
    const view = makeView(HTML_BLOCK_DOC, fakeRegistry('html', 'hi'))
    view.dispatch({ selection: { anchor: HTML_BLOCK_DOC.length } }) // 光标落 text 段，块保持渲染态
    view.dispatch({}) // 块 widget 挂载晚一帧（find.test.ts 同款）
    await flush()
    openFind(view)
    setFindQuery(view, 'hi')
    expect(findSnapshot(view).total).toBe(1)
    expect(view.contentDOM.querySelector('.md-find-hit')?.closest('.fake-html')).not.toBeNull()
    expect(tileOf(view, '.fake-html').hasAttribute('data-md-widget-block')).toBe(true)
    view.destroy()
  })
})

describe('M1-71 等价守卫：既有 kind 零变化（对照，现状绿，改后必须仍绿）', () => {
  test('[M1-71 等价] 声明 block 的 kind（mermaid/math-block/table）块 tile 戳照旧', async () => {
    for (const [doc, kind, selector, anchor] of [
      [MERMAID_DOC, 'mermaid', '.fake-mermaid', MERMAID_DOC.length],
      [MATH_BLOCK_DOC, 'math-block', '.fake-math-block', 1], // 光标落「前段」
      [TABLE_DOC, 'table', '.fake-table', 1], // 光标落「前段」
    ] as const) {
      const view = makeView(doc, fakeRegistry(kind, 'x'))
      view.dispatch({ selection: { anchor } })
      await flush()
      const tile = tileOf(view, selector)
      expect(tile.getAttribute('data-md-widget')).toBe(kind)
      expect(tile.hasAttribute('data-md-widget-block')).toBe(true)
      view.destroy()
    }
  })

  test('[M1-71 等价] 行内形态恒无戳（math-inline/行内 image/行内 html）', async () => {
    for (const [doc, kind, selector, anchor] of [
      [MATH_INLINE_DOC, 'math-inline', '.fake-math-inline', 1], // 光标落「隔壁」
      [INLINE_IMG_DOC, 'image', '.fake-image', 0], // 光标落「first」
      [INLINE_HTML_DOC, 'html', '.fake-html', 0], // 光标落「前段」
    ] as const) {
      const view = makeView(doc, fakeRegistry(kind, 'x'))
      view.dispatch({ selection: { anchor } })
      await flush()
      const tile = tileOf(view, selector)
      expect(tile.getAttribute('data-md-widget')).toBe(kind)
      expect(tile.hasAttribute('data-md-widget-block')).toBe(false)
      view.destroy()
    }
  })
})
