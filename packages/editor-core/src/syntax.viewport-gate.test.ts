// @vitest-environment jsdom
/**
 * M1-99 红测（甲案：视口拉取门，ADR-0016，Chief 拍板 2026-11-19）。
 *
 * 机理（方案页 docs/design/m1-99-syntax-viewport-gate.md §一＋探针实证 2026-11-19）：
 * spec 构建整篇遍历（preview.ts `specsOf` → decorations.ts ctx.highlight）——修前
 * 装载 N 块文档＝全篇发起（探针：loadLanguage 119/120，少 1＝活动块豁免）。甲案把
 * 拉取集收窄为「非活动带 lang 块与 `view.visibleRanges` 相交」（契约 1），syntax.ts
 * 零改动（契约 5），cap 4096 降为护栏。
 *
 * 红壳语义（2cd4）：红壳一条 `test.fails` 只装待实现面（装载拉取计数），
 * expected fail 计通过、共享树不染红；实现落地先确认「expected to fail, but
 * passed」再删壳，断言一字不改。对照组（视口内真高亮形状，438c）壳外，修前即绿。
 * 染色渲染上界壳（原②）两个断言面被观测特性先后否定，已删、留档见 describe 内
 * 注记，渲染面归 e2e J2（方案页 §六）。
 *
 * 首跑修正（2026-11-19，红因原话见票）：壳误写成 `test(`（vitest 红壳 API 是
 * `test.fails`，写 `test.fail` 还会 TypeError 整跑收集失败），已订正。
 *
 * 预算口径（ADR-0016 契约 2，评审修订）：测试现场从 `view.visibleRanges` 算拉取集
 * 基数（块区间相交、端点相切算相交、活动块豁免）±2 固定容差——容差抗帧间抖动，
 * 非放宽契约。本档实值：基数 8＋2＝预算 10；修前红因预实证：发起 119 ≫ 10
 * （探针 loadLanguage 119/120；早先 ~27 的粗估按旧 ±2×跨度缓冲，作废）。
 *
 * 4be4 三条排除：M1-98 cap 抬升不触碰本断言面（N=120<4096，cap 不介入、无淘汰）；
 * M1-15 分片仓分的是装饰组装、specs 构建整篇（探针 119/120 即反证）；M1-29 合批
 * 只合通知不改拉取面。修前真红因由干净 worktree 挂 HEAD 无壳机读红核取证入票。
 *
 * jsdom 边界（探针实证，契约 4）：`visibleRanges` 为部分区间（本档 [0,197]）但
 * 不随滚动变化——本文件只钉「装载拉取有界」；滚入补建腿归 e2e（方案页 §六 J1）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import { clearLanguageCache, findLanguage } from './languages'
import { clearSyntaxCache } from './syntax'
import { parseMarkdownTree, scanBlocks } from './scan'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const loadCalls = vi.hoisted(() => ({ count: 0 }))

vi.mock('./languages', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./languages')>()
  return {
    ...actual,
    loadLanguage: (...args: Parameters<typeof actual.loadLanguage>) => {
      loadCalls.count += 1
      return actual.loadLanguage(...args)
    },
  }
})

const js = findLanguage('js')
if (!js) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')

const N = 120
const makeDoc = () =>
  Array.from({ length: N }, (_, i) => ['```js', `let v${i} = ${i}`, '```', ''].join('\n')).join(
    '\n',
  )

/**
 * ADR-0016 契约 1/2/3：拉取集基数＝非活动带 lang 块与 `view.visibleRanges` 相交
 * （端点相切算相交），±2 固定容差。块边界用真实 `scanBlocks`（不手算 offset）。
 */
function budgetOf(view: EditorView): number {
  const doc = view.state.doc.toString()
  const anchor = view.state.selection.main.anchor
  const ranges = view.visibleRanges
  let base = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (block.kind !== 'code') continue
    if ((block.attrs.lang ?? '').trim() === '') continue
    const intersects = ranges.some((r) => block.from <= r.to && block.to >= r.from)
    if (!intersects) continue
    if (anchor >= block.from && anchor <= block.to) continue // 契约 3：活动块豁免
    base += 1
  }
  return base + 2
}

/**
 * 现场拉取集基数（不含 ±2 容差）：「同一块不重复发起」断言用——键一致（ensure 与
 * 块循环共用 `codeBlockPartsOf`、同一 cache 键）⟹ 装载收敛后的发起数必须**精确等**
 * 这个基数；键漂移（重复发起＋永不命中）立即以 +N 现形。
 */
function fetchBaseOf(view: EditorView): number {
  const doc = view.state.doc.toString()
  const anchor = view.state.selection.main.anchor
  const ranges = view.visibleRanges
  let base = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (block.kind !== 'code') continue
    if ((block.attrs.lang ?? '').trim() === '') continue
    const intersects = ranges.some((r) => block.from <= r.to && block.to >= r.from)
    if (!intersects) continue
    if (anchor >= block.from && anchor <= block.to) continue // 契约 3：活动块豁免
    base += 1
  }
  return base
}

/**
 * 红壳②断言面（数据层，非 DOM）：对每个带 lang code 块，检查块区间在
 * `EditorView.decorations` facet 的 DecorationSet 里是否含 `cm-md-syn-*` mark
 * 装饰，返回染色块数。DOM 数不出全篇（CM6 jsdom 只把视口内染色画进 DOM，首跑
 * 实证修前 DOM keyword≈8），DecorationSet 数据层不裁剪、全篇可观测。
 */
function mount(doc: string): EditorView {
  return new EditorView({
    state: EditorState.create({ doc, extensions: [createPreviewExtension({ widgets: new Map() })] }),
    parent: document.body,
  })
}

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

describe('M1-99 视口拉取门（甲案，ADR-0016）', () => {
  // 壳已按流程删（2026-11-19：先确认「expected to fail, but passed」——vitest 报
  // Error: Expect test to fail 即断言已过、壳要求红，再删；断言一字不改）。
  test(
    'M1-99 红壳①：装载拉取有界——发起数 ≤ 现场拉取集基数±2（修前全篇 119 必红）',
    { timeout: 30_000 },
    async () => {
      const doc = makeDoc()
      const view = mount(doc)
      const budget = budgetOf(view)

      // 装载帧 + 完成批收敛窗（cache-capacity 同款口径）。
      await vi.waitFor(() => expect(loadCalls.count).toBeGreaterThan(0), { timeout: 10_000 })
      await new Promise((resolve) => setTimeout(resolve, 800))

      // M1-34 形状面伴随：文档形状未被装饰管线动过。
      expect(view.state.doc.toString()).toBe(doc)
      // 待实现断言：拉取集有界（修前红因原话：expected 119 to be less than or
      // equal to 10）。
      expect(loadCalls.count).toBeLessThanOrEqual(budget)
      view.destroy()
    },
  )

  // 红壳②已按流程删（2026-11-19，红壳语义留档，断言一字不留）：
  // 「染色渲染上界——染色块数 ≤ 基数±2」。两个断言面先后被观测特性否定，均非实现
  // 让步：① DOM 面——CM6 在 jsdom 只把视口内染色画进 DOM，修前 DOM keyword≈8 ≤
  // 预算 10，全篇染色测不出（首跑实证）；② 数据层 facet 面——
  // EditorView.decorations facet 只收 StateField 的块级装饰（between 实证数到 0），
  // 语法 mark 在 ViewPlugin 的 decorations 里、无公开口子可达（iterRange 版曾报
  // expected fail，实为 RangeSet.iterRange 不存在的 TypeError 假红，装置红非断言
  // 红，2cd4 纪律不许计入）。渲染面归 e2e J2（方案页 §六，300 块静置染色块数上界
  // ＋getViewport 只读桥，QA 判据已定稿存证）。红壳收一条（①），与 Architect
  // 评审口径一致：单测只守 119→10 量级收敛。

  test(
    'M1-99 对照组（壳外）：视口内块真高亮，非空降级',
    { timeout: 30_000 },
    async () => {
      const doc = makeDoc()
      const view = mount(doc)

      await vi.waitFor(
        () => expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
        { timeout: 10_000 },
      )
      await new Promise((resolve) => setTimeout(resolve, 800))

      const kw = view.dom.querySelector('.cm-md-syn-keyword')
      expect(kw).not.toBeNull()
      expect(kw!.textContent).toBe('let')
      view.destroy()
    },
  )

  test(
    'M1-99：同一块不重复发起——收敛后计数精确等于现场拉取集基数，键入不增量',
    { timeout: 30_000 },
    async () => {
      // 计数器文件级共享（vi.mock hoisted 单例，afterEach 只清语言/语法缓存）——
      // 精确等断言必须自清零，否则吃前两个测试的累计（8+8+8=24 的假红形态）。
      loadCalls.count = 0
      const doc = makeDoc()
      const view = mount(doc)
      // 装载帧 + 完成批收敛窗：field init（fail-closed，快照 null）→ constructor
      // 首帧 ensure 发起 → 语言加载完成 field 重算命中。重复发起（键漂移）会让
      // 计数大于基数（8 可见块 → 16 的形态）。
      await vi.waitFor(() => expect(loadCalls.count).toBeGreaterThan(0), { timeout: 10_000 })
      await new Promise((resolve) => setTimeout(resolve, 800))

      const settled = loadCalls.count
      expect(settled).toBe(fetchBaseOf(view))
      // 二次扰动（文档尾追加一空行）不新增发起：视口块已回填、语言已载。
      view.dispatch({ changes: { from: view.state.doc.length, insert: '\n' } })
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(loadCalls.count).toBe(settled)
      view.destroy()
    },
  )

  test(
    'M1-99：滚入补门（jsdom 单元面）——语言已载、块面裸 → 重门恢复染色，零重发起',
    { timeout: 30_000 },
    async () => {
      // 场景同型于 e2e J1 的「js 已载后滚入从未可见的块」：field init 时快照 null
      // （上一 view destroy 已清）→ fail-closed 裸条目入缓存 → constructor ensure 检测
      // 块面裸 → codeHighlighter **命中**（语言已载、syntax 缓存命中）→ 重门恢复
      // （失效代码块条目＋微任务派 syntaxReady）→ field 重算 → 染色。
      // jsdom 的 visibleRanges 不随滚动变（文件头注记），真滚动腿归 e2e J1——
      // QA 01:19 红跑（滚入块 152 出现后 120 帧无 cm-md-syn-*）＝修前证据，
      // 补门后的 J1 复跑归 QA，本文件不预支其绿。
      loadCalls.count = 0
      const doc = makeDoc()
      const view = mount(doc)
      // 预热：等首轮染色收敛（语言真正加载完成）。
      await vi.waitFor(
        () => expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
        { timeout: 10_000 },
      )
      view.destroy()

      // 第二 mount：语言已载（不清 syntax/language 缓存），断言零重发起＋恢复染色。
      loadCalls.count = 0
      const second = mount(doc)
      const fetchesAfterMount = loadCalls.count
      expect(fetchesAfterMount, '语言已载：新视图装载帧不得重发起 loadLanguage').toBe(0)
      await vi.waitFor(
        () => expect(second.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
        { timeout: 10_000 },
      )
      expect(loadCalls.count, '重门恢复走缓存命中，全程零 fetch').toBe(0)
      const kw = second.dom.querySelector('.cm-md-syn-keyword')
      expect(kw).not.toBeNull()
      expect(kw!.textContent).toBe('let')
      second.destroy()
    },
  )

  test(
    'M1-99：同一区域二次滚入零重发起——振荡收敛到零（红线④滚入面）',
    { timeout: 30_000 },
    async () => {
      loadCalls.count = 0
      const doc = makeDoc()
      const view = mount(doc)
      await vi.waitFor(
        () => expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
        { timeout: 10_000 },
      )
      await new Promise((resolve) => setTimeout(resolve, 500))
      // 跳到文档中部：滚入帧对从未可见的块按需补建（jsdom 无布局，viewport 由 CM
      // 选区跳转驱动）。探针实证（scratch 键映射，用后即删）：往返跳转时 jsdom 的
      // viewport 估算会**变宽**——第一次跳中拉 v52–v70，跳回再跳中拉的是变宽视口
      // 新进入的 v43–v51＋v71–v79（首滚入，非重复），原 v52–v70 全部命中缓存。
      // 所以「二次跳中零发起」不能按固定块集断言；改用振荡收敛判据：反复
      // 「跳顶→跳中」，每次只记跳中腿的增量。无重复发起时增量随视口收敛到 0
      // （区域全部进缓存）；若同一块反复发起（红线④破），增量恒 ≈ 视口块数、
      // 永不归零，两断言同时红。
      const mid = Math.floor(view.state.doc.length / 2)
      loadCalls.count = 0
      view.dispatch({ selection: { anchor: mid }, scrollIntoView: true })
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(loadCalls.count).toBeGreaterThan(0) // sanity：首跳确有补建发起
      const increments: number[] = []
      for (let cycle = 0; cycle < 10 && (increments.length === 0 || increments[increments.length - 1] !== 0); cycle += 1) {
        view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
        await new Promise((resolve) => setTimeout(resolve, 300))
        loadCalls.count = 0
        view.dispatch({ selection: { anchor: mid }, scrollIntoView: true })
        await new Promise((resolve) => setTimeout(resolve, 500))
        increments.push(loadCalls.count)
      }
      console.log(`[m1-99] 振荡增量序列=${JSON.stringify(increments)}`)
      // 判据对象＝**零增量**（末轮跳中零发起＝已染块零重发起，红线④）；轮次预算
      // 只是 jsdom 装置容差（收敛轮数依赖视口变宽形状，Host 真机复跑观测序列
      // [18,18,8,0] 4 轮收敛、距旧上界 6 只剩 2 轮余量），6→10 不是判据放宽。
      // 永不收敛时 length 触顶 10 照样红，churn 仍有界可捕。
      expect(increments.length).toBeLessThan(10) // 10 轮内收敛（装置容差）
      expect(increments[increments.length - 1]).toBe(0) // 末轮跳中零发起（硬判据）
      view.destroy()
    },
  )

  test(
    'M1-99：热语言滚入判别器——同窗复跳零重发起，任意跳转发起有界（红线④滚入面）',
    { timeout: 30_000 },
    async () => {
      // 诊断结论（Chief 裁决①的诊断腿，2026-11-19 探针栈实证，探针用后即删）：
      // 377 行版「语言已热：全程零重发起」红的 1 次，既不是重发起也不是首帧特例
      // ——是跳回腿上 jsdom 变宽视口新纳入 1 个未染块的**首染发起**。调用栈指认：
      // highlight（preview.ts）→ highlightLanguage（preview.ts）→ syntaxSpans
      // （syntax.ts）→ loadLanguage。机理：syntaxSpans 只在「lang+text」块键
      // miss 时调 loadLanguage（每块首染恰好一次）；loadLanguage 语言层 memoize
      // （languages.ts `loaded` 表），热态下每次调用都是缓存命中、零真重载。
      // 干净计数窗读数：首跳 mid＝19（19 个新进入块首染）、同窗立即复跳＝0、
      // 跳回顶＝1（新纳入块）。故 377 版「全程＝0」的断言面**期望写错，非实现
      // 让步**——把首染允许的 memoize 命中调用计成了重发起。判据改写为两条
      // 判别器面：① 同窗复跳（不隔腿）必须 0——只有重复发起才可能 >0（红线④）；
      // ② 跳转后的发起数 ≤ 现场拉取集基数±2——全篇重发起回归（119 形态）在此
      // 现形。首跳的精确计数不作断言：jsdom 视口估算随跳变宽（见上一测试注记），
      // 新块数本身是装置形状。
      loadCalls.count = 0
      const doc = makeDoc()
      const view = mount(doc)
      // 预热：首轮染色收敛——语言进入 loaded 表（热态起点）。
      await vi.waitFor(
        () => expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0),
        { timeout: 10_000 },
      )
      await new Promise((resolve) => setTimeout(resolve, 500))

      // 首跳 mid：新进入块首染，允许发起（sanity：滚入补建确在工作）。
      const mid = Math.floor(view.state.doc.length / 2)
      loadCalls.count = 0
      view.dispatch({ selection: { anchor: mid }, scrollIntoView: true })
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(loadCalls.count, '热语言首跳：新进入块首染发起').toBeGreaterThan(0)

      // 判别器①：不隔腿立即复跳同锚——视口未变，已染块零重发起（红线④滚入面）。
      loadCalls.count = 0
      view.dispatch({ selection: { anchor: mid }, scrollIntoView: true })
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(loadCalls.count, '同窗复跳：已染块零重发起（红线④）').toBe(0)

      // 判别器②：跳回顶——发起只允许来自变宽视口新纳入的未染块，且有界。
      loadCalls.count = 0
      view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true })
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(loadCalls.count, '跳回顶：发起 ≤ 现场拉取集基数±2（非全篇重发起）').toBeLessThanOrEqual(
        budgetOf(view),
      )
      view.destroy()
    },
  )
})
