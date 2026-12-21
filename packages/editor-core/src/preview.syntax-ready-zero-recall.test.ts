// @vitest-environment jsdom
/**
 * M1-99 ②不变量守卫（ADR-0019 Decision 5②）：spans 引用稳定后，syntaxReady 帧
 * 对该块零 lezerHighlight 段进入。
 *
 * 装置＝真实通知链：装载收敛（旧块 highlight 过、syntaxSpans 缓存命中态）→ 文档尾
 * 追加新 js 块（新 text key miss → fill → notifyBatched）→ preview 收通知派
 * syntaxReady 帧 → 数旧块（首屏视口内）的 syntaxSpans 调用增量。观测面＝vi.mock
 * 包装 syntaxSpans 按块全文计数（调用栈 highlightLanguage → syntaxSpans，
 * decorations.ts:749 highlight 段即走这里）。
 *
 * 守卫语义（群纪律 4be4）：零实现现状已绿（探针 2026-11-21，增量=0，甲案落地前
 * 取证），本测钉住不回退，不计入甲案修复证据。形状边界照实标注：追加在文档尾、
 * 旧块在首屏视口内、jsdom 装置（visibleRanges 首屏不随滚动变）；滚动/中部编辑
 * 形状不在本腿覆盖内。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { clearLanguageCache, findLanguage, type CodeLanguage } from './languages'
import { clearSyntaxCache, type SyntaxSpan } from './syntax'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** syntaxSpans 调用计数（②观测面）：按块全文记次数，preview 内部高亮链同吃 mock。 */
const spansCalls = vi.hoisted(() => ({ byText: new Map<string, number>() }))

vi.mock('./syntax', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./syntax')>()
  return {
    ...actual,
    syntaxSpans: (language: CodeLanguage, text: string): readonly SyntaxSpan[] | null => {
      spansCalls.byText.set(text, (spansCalls.byText.get(text) ?? 0) + 1)
      return actual.syntaxSpans(language, text)
    },
  }
})

const jsFound = findLanguage('js')
if (!jsFound) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')

const N = 120
const makeDoc = () =>
  Array.from({ length: N }, (_, i) => ['```js', `let v${i} = ${i}`, '```', ''].join('\n')).join('\n')

function mount(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [createPreviewExtension({ widgets: new Map() })] }),
    parent: document.body,
  })
}

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
  spansCalls.byText.clear()
  document.body.textContent = ''
})

it('② 守卫：spans 引用稳定后，syntaxReady 帧对旧块的重调增量 ==0', { timeout: 30_000 }, async () => {
  const view = mount(makeDoc())

  // 预热：首屏染色收敛（旧块 spans 引用稳定，syntaxSpans 缓存命中态）。
  await vi.waitFor(
    () => expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
    { timeout: 10_000 },
  )
  await new Promise((resolve) => setTimeout(resolve, 800))

  // 动态选预热过的旧块（首屏发起集内的块；首屏集合随装置浮动，不钉死块号）。
  const warmed = [...spansCalls.byText.entries()].filter(
    ([t, c]) => c > 0 && /^let v\d+ = \d+$/.test(t),
  )
  expect(warmed.length, '预热后首屏至少一个块被发起过高亮（装置 sanity）').toBeGreaterThan(0)
  const [text0] = warmed[0]!

  // 触发真实通知链：文档尾追加新 js 块（新 text key miss → fill → notifyBatched）。
  spansCalls.byText.set(text0, 0)
  view.dispatch({
    changes: { from: view.state.doc.length, insert: '\n```js\nlet vNEW = 999\n```\n' },
  })
  await new Promise((resolve) => setTimeout(resolve, 800))

  expect(spansCalls.byText.get(text0) ?? 0, '② 判据：引用稳定后 syntaxReady 帧零重调').toBe(0)
  view.destroy()
})
