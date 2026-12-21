// @vitest-environment jsdom
/**
 * M1-97 帧级门红测：code-lang 徽标直接量测计数（先红后改）。
 *
 * 判据（Widgets #15233 精钉，票面 `m1-97-code-lang-badge-frame-gate.md` 冻结）：
 * - 现状：每帧 **2N**——N×`coordsAtPos`（coordsOf）＋N×`view.dom.getBoundingClientRect`
 *   （position 循环内）；不是 N+1（rect 写在循环内是 2N 的病根，期望不按 N+1 写）。
 * - 帧 A（徽标集未变＋变更区间不碰徽标块＋无 viewport/geometry 变化）修后目标 **0**（整帧跳过）。
 * - 帧 B（变更碰徽标块）修后目标 **≤ 受影响徽标数＋1**（editorRect 提出循环后全局 1 次）。
 * 计数按**直接调用**（经 `measureCounters` 缝，接线行为不变）；不数 CM6 内部位图读。
 * 红因必须是断言（现状计数 2N），不是编译/参数错。
 * 每条同时断 doc 形状与徽标渲染结果（M1-34 红测纪律：不许只断计数）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import { codeLangExtension, type CodeLangMeasureCounters } from './code-lang'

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

/** 构造期 refresh→position 的量测不算打字帧：mount 后清零。 */
const reset = (counters: CodeLangMeasureCounters) => {
  counters.coordsAtPos = 0
  counters.editorRect = 0
}

const total = (counters: CodeLangMeasureCounters) => counters.coordsAtPos + counters.editorRect

describe('M1-97 帧 A：变更不碰徽标块 → 整帧 0 次直接量测', () => {
  test('打字帧（徽标块下方打字）：现状 2N=2 钉红，修后 0', async () => {
    const doc = ['```js', 'const a = 1', '```', '', '尾段光标在', ''].join('\n')
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const cursor = doc.indexOf('尾段光标在') + 2
    const view = mount(doc, cursor, counters)
    reset(counters)

    view.dispatch({
      changes: { from: cursor, insert: 'x' },
      selection: { anchor: cursor + 1 },
      userEvent: 'input.type',
    })

    // 判据①（帧 A 目标 0）。现状：refresh→position 无条件 2N=2 → 此断言红。
    expect(total(counters)).toBe(0)
    // 等一帧后复断（Widgets 复核 2026-11-18 必改：同步读 0 会把「排程后再量」的
    // 退步洗成真空绿——量测排进 requestMeasure 后结果面在下一动画帧，须等帧再钉）。
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(total(counters)).toBe(0)

    // M1-34：同断 doc 形状与渲染结果面。
    // （期望写错订正 2026-11-18：cursor=indexOf+2 落在「光」字位，插入在其前＝
    // 「尾段x光标在」；首跑红因即此，非实现让步/放宽断言——量测断言toBe(0)已过。）
    expect(view.state.doc.toString()).toBe(doc.replace('尾段光标在', '尾段x光标在'))
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('JavaScript')
    expect(badge?.dataset.lang).toBe('js')
    view.destroy()
  })

  test('纯光标移动（徽标集未变）：现状 2N=2 钉红，修后 0', async () => {
    const doc = ['```js', 'const a = 1', '```', '', '尾段光标在', ''].join('\n')
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const cursor = doc.indexOf('尾段光标在') + 2
    const view = mount(doc, cursor, counters)
    reset(counters)

    view.dispatch({ selection: { anchor: cursor + 1 } })

    expect(total(counters)).toBe(0)
    // 等一帧后复断（同打字帧：防「排程后再量」被同步 0 洗成真空绿）。
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(total(counters)).toBe(0)
    // 渲染结果面：光标没进块，胶囊仍在。
    expect(view.dom.querySelector('.md-code-lang')).not.toBeNull()
    expect(view.state.selection.main.anchor).toBe(cursor + 1)
    view.destroy()
  })
})

describe('M1-97 帧 B：变更碰徽标块 → ≤ 受影响徽标数＋1', () => {
  test('两块之间插行：只影响下方块，现状 2N=4 钉红，修后 ≤2', async () => {
    const doc = [
      '```js',
      'const a = 1',
      '```',
      '',
      '段落中',
      '',
      '```python',
      'b = 2',
      '```',
      '',
      '尾段',
      '',
    ].join('\n')
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const cursor = doc.indexOf('段落中') + 3
    const view = mount(doc, cursor, counters)
    expect(view.dom.querySelectorAll('.md-code-lang')).toHaveLength(2)
    reset(counters)

    // 在「段落中」后插行：变更区间在块 1（js）之后、块 2（python）之前——
    // 块 2 被平移＝受影响徽标数 1；块 1 不受影响。
    view.dispatch({
      changes: { from: cursor, insert: '\n新行' },
      selection: { anchor: cursor + 3 },
      userEvent: 'input.type',
    })

    // 判据②（帧 B ≤ 受影响＋1 = 2）——量测排进 requestMeasure，**等一帧后**读数
    // （Widgets 复核 2026-11-18 必改：dispatch 后同步读时 read 根本没跑、计数恒 0，
    // 「≤2」从未被真验＝真空绿；等帧后现状全量 read＝2 coords＋1 rect＝3 → 红）。
    await new Promise((resolve) => requestAnimationFrame(resolve))
    expect(total(counters)).toBeLessThanOrEqual(2)
    // 只量受影响：受影响的 python 块 1 次 coords，未受影响的 js 块不量（退回全量＝2 红）。
    expect(counters.coordsAtPos).toBe(1)

    // M1-34：doc 形状＋两个徽标都在（集未删）。
    expect(view.state.doc.toString()).toBe(doc.replace('段落中', '段落中\n新行'))
    const badges = view.dom.querySelectorAll('.md-code-lang')
    expect(badges).toHaveLength(2)
    const labels = Array.from(badges).map((b) => b.textContent)
    expect(labels).toContain('JavaScript')
    expect(labels).toContain('Python')
    view.destroy()
  })
})

/**
 * 渲染结果护栏（票面 Chief 令②，全断结果面 style.top/display，不碰计数）：
 * 「调用次数少了」不单独构成功能证据。jsdom 无布局，coordsAtPos 用 spy 喂假坐标
 * （落点断言的双腿之一；浏览器腿 e2e 由 QA 审后提交）。
 */
describe('M1-97 渲染结果护栏（三条＋负控）', () => {
  const DOC = ['```js', 'const a = 1', '```', '', '尾段光标在', ''].join('\n')
  const coords = (top: number) => ({ top, bottom: top + 20, left: 0, right: 10 })

  test('护栏①滚动：可见徽标 top 随 Δ 移，滚出屏（视口上方）保持 display:none', () => {
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const view = mount(DOC, DOC.indexOf('尾段光标在') + 2, counters)
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')!
    expect(badge).not.toBeNull()

    // jsdom coordsAtPos 无布局返 null（M1-87 先例）——spy 喂假坐标走真实定位路径。
    const spy = vi.spyOn(view, 'coordsAtPos').mockReturnValue(coords(100))

    // scroll 通道走同步 position()：随动。
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    expect(badge.style.display).toBe('')
    expect(badge.style.top).toBe('100px')

    spy.mockReturnValue(coords(64))
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    expect(badge.style.top).toBe('64px')

    // 滚出屏：行顶在编辑器视口上方 → display:none（现行为不变）。
    spy.mockReturnValue(coords(-30))
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    expect(badge.style.display).toBe('none')
    spy.mockRestore()
    view.destroy()
  })

  test('护栏②＋负控：帧 B（上方插行）后徽标贴回新行顶——门若误跳该帧，落点保持旧值必红', async () => {
    const doc = ['```js', 'const a = 1', '```', '', '段落中', '', '尾段', ''].join('\n')
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const view = mount(doc, doc.indexOf('段落中') + 3, counters)
    const anchorPos = doc.indexOf('const a = 1')

    // （fixture 写错订正 2026-11-18：原版插在「段落中」后＝徽标块**下方**（fromA=26 >
    // block.to≈18），门按帧 A 跳过属正确分类，负控红是 fixture 自相矛盾——注释称
    // 「上方插行」而插行在块下，mock 的 120 档永远喂不到 anchor。非实现让步。
    // 改为 doc 最前插入＝真·块上方，fromA=0 < block.to 必入 touches 路径。）
    // 上方插行：anchor 平移 +3，行高 20px/行：anchor 行顶 100 → 120。
    const spy = vi
      .spyOn(view, 'coordsAtPos')
      .mockImplementation((pos: number) => coords(pos >= anchorPos ? 120 : 100))

    view.dispatch({
      changes: { from: 0, insert: '新行\n' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })

    // 更新通道量测排进 requestMeasure＝CM6 **下一动画帧**执行（dist 实证 :8399-8401
    // rAF 排程、:8236-8280 measure() 循环、:8065-8092 dispatch 路径无循环不消费
    // measureRequests——此前「同 dispatch 同步执行」的读法是误读）。Widgets 复核提醒①：
    // 结果面「下一测量帧」生效，断言前等那一帧，别同帧读旧值误报红。
    await new Promise((resolve) => requestAnimationFrame(resolve))

    // 变更在徽标块上方＝帧 B：门放行量测，落点贴回新行顶（下移一行 20px）。
    // 插行使 block.from 平移（0→3）→ refresh 按 from 键**重建** button（M1-97 前
    // 现行为不变，护栏③同款机制）：断言打在重建后的新 button 上，不能复用旧引用
    // （旧节点已游离、停在 mount 值——首跑红因即此，非实现问题）。
    // 负控语义：若门把该帧误跳（schedulePosition 不跑），新 button 存在但 style 停
    // 在初始空值——**top==='120px' 是承重断言**（display 对新节点恒 ''，无判别力）。
    const relocated = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(relocated).not.toBeNull()
    expect(relocated?.textContent).toBe('JavaScript')
    expect(relocated?.style.display).toBe('')
    expect(relocated?.style.top).toBe('120px')
    expect(anchorPos).toBeGreaterThan(0)
    spy.mockRestore()
    view.destroy()
  })

  test('护栏③：光标进块徽标隐藏（集变通道：refresh 删 button，现行为不变）', () => {
    const counters: CodeLangMeasureCounters = { coordsAtPos: 0, editorRect: 0 }
    const cursor = DOC.indexOf('尾段光标在') + 2
    const view = mount(DOC, cursor, counters)
    const spy = vi.spyOn(view, 'coordsAtPos').mockReturnValue(coords(100))
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    expect(view.dom.querySelector('.md-code-lang')).not.toBeNull()

    // 光标进块 → 活动块无徽标：refresh 徽标集变化，button 从浮层删除。
    view.dispatch({ selection: { anchor: DOC.indexOf('const') + 1 } })
    expect(view.dom.querySelector('.md-code-lang')).toBeNull()

    // 退出块 → 徽标回来（帧 B：集变放行，重新定位）。
    view.dispatch({ selection: { anchor: cursor } })
    const badge = view.dom.querySelector<HTMLButtonElement>('.md-code-lang')
    expect(badge).not.toBeNull()
    expect(badge?.textContent).toBe('JavaScript')
    spy.mockRestore()
    view.destroy()
  })
})
