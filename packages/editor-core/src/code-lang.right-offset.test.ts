// @vitest-environment jsdom
/**
 * M1-101 修法甲红测：语言徽标 right 随纵向滚动条宽让位（票面 `m1-101-code-lang-badge-right-overflow.md`）。
 *
 * 机理（Widgets 静态归因 2026-11-19，Chief 拍板修法甲）：徽标层 `inset:0` 盖住含
 * 滚动条通道的整个 `.cm-editor`，唯一写点 `applyPositions` 写死 `right:'10px'`，
 * 对的是编辑器盒右缘＝滚动条**右**缘 ⇒ 真机上重叠＝滚动条宽 − 10。
 * 修法甲判据（Chief 令）：`right = 10 + sbWidth`，`sbWidth = scrollDOM.offsetWidth −
 * scrollDOM.clientWidth`；两条 read 路径（`position()` 同步通道、`schedulePosition`
 * read 帧通道）各读一次，共用一处写点。
 *
 * 红壳语义（群规 2cd4）：`test.fail` 只装「待实现面」的预期红——sbWidth>0 时
 * right 必须随 sbWidth 让位，现状写死 '10px' ⇒ 断言红（红因是断言，非 CLI/编译错，
 * e9db）；修后两壳转「expected to fail, but passed」即删壳，断言一字不改。
 * 对照组（sbWidth=0 现状行为＋量测计数基线）**留壳外**：现状本就绿，混进壳会报
 * expected to fail, but passed 把整跑染红。
 *
 * jsdom 无布局：`offsetWidth`/`clientWidth` 默认 0，用 defineProperty 在 scrollDOM
 * 实例上造 sbWidth；coordsAtPos 用 spy 喂假坐标走真实定位路径（M1-97 护栏先例）。
 * 每条同时断 doc 形状与徽标渲染结果（M1-34 红测纪律：不许只断样式）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { codeLangExtension, type CodeLangMeasureCounters } from './code-lang'

const DOC = ['```js', 'const a = 1', '```', '', '尾段光标在', ''].join('\n')

function mount(doc: string, cursor: number, counters: CodeLangMeasureCounters) {
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: cursor },
      extensions: [codeLangExtension({ widgets: new Map(), measureCounters: counters })],
    }),
    parent: document.body,
  })
  return view
}

/** 在 scrollDOM 实例上造纵向滚动条宽（sbWidth = offset − client），jsdom 默认全 0。 */
function setScrollbarWidth(view: EditorView, sbWidth: number): void {
  const el = view.scrollDOM
  Object.defineProperty(el, 'offsetWidth', { value: 100, configurable: true })
  Object.defineProperty(el, 'clientWidth', { value: 100 - sbWidth, configurable: true })
}

const coords = (top: number) => ({ top, bottom: top + 20, left: 0, right: 10 })

/**
 * 构造期 refresh→position 的量测不算 scroll 帧基线（frame-gate 先例「mount 后清零」）。
 * （期望写错订正 2026-11-19：首跑对照组 coords=2 红——构造期已计 1，漏清零；
 * 非实现让步/放宽断言，计数断言口径与 frame-gate 同源。）
 */
const reset = (counters: CodeLangMeasureCounters) => {
  counters.coordsAtPos = 0
  counters.editorRect = 0
}

describe('M1-101 sbWidth>0：徽标 right 让位滚动条通道（修法甲，待实现面＝预期红）', () => {
  test('scroll 同步通道：sbWidth=17 → right=27px（现状写死 10px ⇒ 红）', () => {
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const view = mount(DOC, DOC.indexOf('尾段光标在') + 2, counters)
    setScrollbarWidth(view, 17)
    const spy = vi.spyOn(view, 'coordsAtPos').mockReturnValue(coords(100))
    reset(counters)

    view.scrollDOM.dispatchEvent(new Event('scroll'))

    // 量测计数不因本改动变化（Chief 令）：scroll 一发的基线就是 coords 1＋rect 1，
    // sbWidth 读取不得新增 coordsAtPos / view.dom.getBoundingClientRect 调用。
    expect(counters.coordsAtPos).toBe(1)
    expect(counters.editorRect).toBe(1)

    // 渲染结果面（M1-34）：徽标可见、落点照旧、right 随 sbWidth 让位。
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('JavaScript')
    expect(badge?.style.display).toBe('')
    expect(badge?.style.top).toBe('100px')
    // 承重断言：10 + 17 = 27。现状 '10px' ⇒ 红。
    expect(badge?.style.right).toBe('27px')

    // doc 形状不变（定位是纯浮层面，不碰文档）。
    expect(view.state.doc.toString()).toBe(DOC)
    spy.mockRestore()
    view.destroy()
  })

  test('update 帧通道（帧 B 上方插行）：sbWidth=17 → 等帧后 right=27px（现状 ⇒ 红）', async () => {
    const doc = ['```js', 'const a = 1', '```', '', '段落中', ''].join('\n')
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const anchorPos = doc.indexOf('const a = 1')
    const view = mount(doc, doc.indexOf('段落中') + 3, counters)
    setScrollbarWidth(view, 17)
    const spy = vi
      .spyOn(view, 'coordsAtPos')
      .mockImplementation((pos: number) => coords(pos >= anchorPos ? 120 : 100))

    view.dispatch({
      changes: { from: 0, insert: '新行\n' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })

    // update 通道量测排进 requestMeasure＝下一动画帧（M1-97 实证），断言前等那一帧。
    await new Promise((resolve) => requestAnimationFrame(resolve))

    // 提行使徽标块平移 → button 按 from 键重建，断言打在新 button 上（护栏②先例）。
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('JavaScript')
    expect(badge?.style.display).toBe('')
    expect(badge?.style.top).toBe('120px')
    // 承重断言：帧通道的 write 同样吃到 sbWidth。现状 '10px' ⇒ 红。
    expect(badge?.style.right).toBe('27px')

    // （期望写错订正 2026-11-19：插行 dispatch 在 from:0＝文档最前，正确期望是
    // '新行\n' + doc；首跑红因是 doc 断言写错（误写 replace 到「段落中」前），
    // 非 cxp 实现问题——样式断言 right/top 同轮已过。非实现让步/放宽断言。）
    expect(view.state.doc.toString()).toBe(`新行\n${doc}`)
    spy.mockRestore()
    view.destroy()
  })
})

describe('M1-101 sbWidth=0 对照组（现状行为守卫，壳外）', () => {
  test('jsdom 默认无滚动条：right 保持 10px、计数基线 coords 1＋rect 1', () => {
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const view = mount(DOC, DOC.indexOf('尾段光标在') + 2, counters)
    const spy = vi.spyOn(view, 'coordsAtPos').mockReturnValue(coords(100))
    reset(counters)

    view.scrollDOM.dispatchEvent(new Event('scroll'))

    expect(counters.coordsAtPos).toBe(1)
    expect(counters.editorRect).toBe(1)
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('JavaScript')
    expect(badge?.style.display).toBe('')
    expect(badge?.style.top).toBe('100px')
    // 现状绿、修后须仍绿（sbWidth=0 ⇒ 10+0=10，逐值不变）。
    expect(badge?.style.right).toBe('10px')
    expect(view.state.doc.toString()).toBe(DOC)
    spy.mockRestore()
    view.destroy()
  })
})
