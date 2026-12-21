// @vitest-environment jsdom
// M1-280：单块文档取消标题后行装饰不重 derive（1.7.0 阻断缺陷）。
// 症状（Chief 2026-12-04 北京 13:35 Playwright 实测，HEAD 含 m1-278）：doc 只有一个块时，
// 把标题改成正文——block.body（Ctrl-0）、toggleHeading 同级取消、手工删 `### `
// 三条路都中——doc 已变，行仍挂 `cm-md-hN`；多行文档三例都干净。既有 bug，非 m1-277 引入。
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { markdown } from '@codemirror/lang-markdown'
import { beforeEach, describe, expect, test } from 'vitest'
import { createPreviewExtension } from './preview'
import { blockBody, toggleHeading } from './commands'
import type { WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

function makeView(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [markdown(), createPreviewExtension({ widgets: new Map() as WidgetRegistry })],
    }),
    parent: document.body,
  })
}

/** 全部 .cm-line 的 class 串（行装饰类的落 DOM 读数，与浏览器腿同源）。 */
const lineClasses = (view: EditorView): string =>
  [...view.dom.querySelectorAll('.cm-line')].map((el) => el.className).join(' ')

const headingClassOf = (view: EditorView, level: number): boolean =>
  [...view.dom.querySelectorAll('.cm-line')].some((el) =>
    el.classList.contains(`cm-md-h${level}`),
  )

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('M1-280：单块文档取消标题后行装饰不残留', () => {
  test('手工删前缀：单块 doc 删掉 `### ` 后行上不再挂 cm-md-h3', () => {
    const view = makeView('### 三级标题\n')
    expect(headingClassOf(view, 3)).toBe(true)
    view.dispatch({ changes: { from: 0, to: 4 } })
    expect(view.state.doc.toString()).toBe('三级标题\n')
    expect(lineClasses(view)).not.toContain('cm-md-h3')
  })

  test('toggleHeading 同级取消：`# 甲\\n` 上取消后行上不再挂 cm-md-h1', () => {
    const view = makeView('# 甲\n')
    expect(headingClassOf(view, 1)).toBe(true)
    expect(toggleHeading(1)(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('甲\n')
    expect(lineClasses(view)).not.toContain('cm-md-h1')
  })

  test('block.body：单块标题文档取消后行上不再挂 cm-md-h3', () => {
    const view = makeView('### 三级标题\n')
    expect(headingClassOf(view, 3)).toBe(true)
    expect(blockBody(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('三级标题\n')
    expect(lineClasses(view)).not.toContain('cm-md-h3')
  })

  test('对照（修复前即绿）：多行文档首行手工删前缀，行装饰干净', () => {
    const view = makeView('### 甲\n乙\n')
    expect(headingClassOf(view, 3)).toBe(true)
    view.dispatch({ changes: { from: 0, to: 4 } })
    expect(view.state.doc.toString()).toBe('甲\n乙\n')
    expect(lineClasses(view)).not.toContain('cm-md-h3')
  })
})
