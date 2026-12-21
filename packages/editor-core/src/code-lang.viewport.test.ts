// @vitest-environment jsdom
/**
 * m1-262 红测：徽标重建按可见范围求交（230 报告方案一落地）。
 *
 * 机理：`CodeLangOverlay.refresh()` 只给与 `view.viewport` 相交的块建徽标（视口自带
 * CodeMirror 预取余量），且视口变化必须触发重建——CM6 两条路径（事务路径
 * scrollIntoView effect、measure 路径真滚动）都保证 viewportChanged 送达插件
 * （dist 实证 :8256-8265 `ViewUpdate.create` 带 flags → `updatePlugins(update)`）。
 *
 * jsdom 边界（探针实证 2026-12-01，/tmp 口径同 M1-97）：裸 scroll 事件不动 viewport
 * （jsdom 无布局、scrollTop 不驱动 measure 重算），但**真实事务携带
 * `EditorView.scrollIntoView` effect 时 viewport 真移动**（探针：viewport [0,197] →
 * [2170,2619]）——这就是本文件驱动「滚动带块进视野」的真实事务路径，带 selection，
 * 符合 M1-10 真实路径纪律。滚入腿的纯滚轮路径仍归 e2e（与 M1-99 划界同式）。
 *
 * 红测三面（修前红、修后绿）：
 * ① 初始徽标数＝与视口相交块数（±2 容差，同 syntax.viewport-gate 预算口径）——
 *    修前全文档 119 个 ≫ 视口 ~8 个；
 * ② 远处指纹块（python，块 100）初始不建徽标——修前恒建；
 * ③ 跳回后远处块徽标被摘除（不留残）——修前恒在。
 * 护卫面（修前就绿、修后必须仍绿，防「看不见就不建、看见了也不管」）：
 * ④ scrollIntoView 把块 100 带进视野后其徽标必须出现。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { codeLangBadges, codeLangExtension } from './code-lang'
import { parseMarkdownTree, scanBlocks } from './scan'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const N = 120
/** 块 100 用 python 当唯一指纹：按钮 `data-lang` 就是「哪个块有徽标」的 DOM 身份面。 */
const makeDoc = () =>
  Array.from({ length: N }, (_, i) => [
    i === 100 ? '```python' : '```js',
    `let v${i} = ${i}`,
    '```',
    '',
  ].join('\n')).join('\n')

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 100))

function mount(doc: string, cursor: number) {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [codeLangExtension({ widgets: new Map() })],
    }),
    parent: document.body,
  })
}

/** 预算基數：与 view.viewport 相交的非活动围栏块数（端点相切算相交，同 M1-99 预算口径）。 */
function expectedInViewport(view: EditorView): number {
  const doc = view.state.doc.toString()
  const anchor = view.state.selection.main.anchor
  const vp = view.viewport
  let base = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (block.kind !== 'code') continue
    if (block.attrs.fenced !== true) continue
    if (block.to < vp.from || block.from > vp.to) continue
    if (anchor >= block.from && anchor <= block.to) continue
    base += 1
  }
  return base
}

function badgesOf(view: EditorView): HTMLElement[] {
  const layer = view.dom.querySelector('[data-md-layer="code-lang"]')
  if (!layer) throw new Error('code-lang 浮层不存在')
  return [...layer.querySelectorAll('button.md-code-lang')] as HTMLElement[]
}

const hasPython = (view: EditorView): boolean =>
  badgesOf(view).some((button) => button.dataset.lang === 'python')

const caret = (pos: number) => [{ anchor: pos, head: pos }]

describe('codeLangBadges：visible 求交（m1-262 纯函数面）', () => {
  const doc = ['```js', 'a', '```', '', '```python', 'b', '```', '', '```ts', 'c', '```', ''].join('\n')
  const blocks = scanBlocks(parseMarkdownTree(doc), doc)
  const codeBlocks = blocks.filter((b) => b.kind === 'code')

  test('visible 只罩中段：只出相交块的徽标，两端不建', () => {
    const second = codeBlocks[1]
    const badges = codeLangBadges(doc, blocks, caret(doc.length), new Map(), {
      from: second.from,
      to: second.to,
    })
    expect(badges).toHaveLength(1)
    expect(badges[0].lang).toBe('python')
  })

  test('端点相切算相交（与 syntax.viewport-gate 预算口径同式）', () => {
    const first = codeBlocks[0]
    const badges = codeLangBadges(doc, blocks, caret(doc.length), new Map(), {
      from: first.to,
      to: first.to,
    })
    expect(badges.map((b) => b.lang)).toEqual(['js'])
  })

  test('缺省（不传 visible）＝全文档，M0-25 老契约不变', () => {
    const badges = codeLangBadges(doc, blocks, caret(doc.length), new Map())
    expect(badges.map((b) => b.lang)).toEqual(['js', 'python', 'ts'])
  })
})

describe('m1-262：徽标重建按可见范围求交', () => {
  test('初始只给视口相交块建徽标，远处指纹块不建（红面①②）', () => {
    const doc = makeDoc()
    const view = mount(doc, 0)
    const base = expectedInViewport(view)
    expect(base).toBeGreaterThan(0)
    expect(base).toBeLessThan(N) // 前提：初始视口确实只罩一部分块
    expect(badgesOf(view).length).toBeLessThanOrEqual(base + 2)
    expect(hasPython(view)).toBe(false)
    view.destroy()
  })

  test('滚动把远处块带进视野：徽标照样出来（护卫面④，真实 scrollIntoView 事务）', async () => {
    const doc = makeDoc()
    const view = mount(doc, 0)
    const blocks = scanBlocks(parseMarkdownTree(doc), doc)
    const py = blocks.find((b) => doc.slice(b.from, b.from + 9) === '```python')
    if (!py) throw new Error('夹具里没有 python 块')
    const next = blocks.find((b) => b.from > py.from)
    if (!next) throw new Error('夹具里 python 块后没有后继块')
    // 光标落 python 块的后继块内（后继块＝活动块豁免；python 块保持非活动态），
    // scrollIntoView 瞄 python 块内容行：viewport 覆盖 python 块 → 其徽标必须出现。
    view.dispatch({
      selection: { anchor: next.from + 10 },
      effects: EditorView.scrollIntoView(py.from + 12, { y: 'start' }),
    })
    await flush()
    expect(hasPython(view)).toBe(true)
    // 徽标集必须跟住新视口（修前 119 个 ≫ 新视口预算，红面①的滚动面）
    expect(badgesOf(view).length).toBeLessThanOrEqual(expectedInViewport(view) + 2)
    view.destroy()
  })

  test('跳回后远处块徽标被摘除，不留残（红面③）', async () => {
    const doc = makeDoc()
    const view = mount(doc, 0)
    const blocks = scanBlocks(parseMarkdownTree(doc), doc)
    const py = blocks.find((b) => doc.slice(b.from, b.from + 9) === '```python')
    if (!py) throw new Error('夹具里没有 python 块')
    const next = blocks.find((b) => b.from > py.from)
    if (!next) throw new Error('夹具里 python 块后没有后继块')
    view.dispatch({
      selection: { anchor: next.from + 10 },
      effects: EditorView.scrollIntoView(py.from + 12, { y: 'start' }),
    })
    await flush()
    expect(hasPython(view)).toBe(true)
    view.dispatch({
      selection: { anchor: 0 },
      effects: EditorView.scrollIntoView(0, { y: 'start' }),
    })
    await flush()
    expect(hasPython(view)).toBe(false)
    expect(badgesOf(view).length).toBeLessThanOrEqual(expectedInViewport(view) + 2)
    view.destroy()
  })
})
