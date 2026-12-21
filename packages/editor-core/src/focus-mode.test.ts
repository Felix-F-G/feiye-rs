// @vitest-environment jsdom
/**
 * M1-86 专注模式红测（先红后绿；Chief 批准令四附加条件的断言面，2026-11-17）。
 *
 * 四条附加条件的落点：
 * ① 纯 CSS：所有装饰必须是 Decoration.line 且 spec 只有 class（无 attributes /
 *    widget / replace / mark）——防将来有人改成包 wrapper 元素抖动组合态（断言钉死）；
 * ② 上限保护：>FOCUS_FULL_MODE_MAX_LINES 退化窗口模式，断言窗口外无装饰；
 * ③ 关闭零成本：关闭态下事务前后 field 值同一引用（toBe）＋重建/局部计数恒 0——
 *    不是「应该没有开销」，是结构断言；
 * ④ 写区：本模块只在 editor-core；菜单/快捷键/settings 归 Host。
 *
 * 主证（Chief 令：同段打字事务计数断言）：同段打字 Δfull=0 且 Δpartial=0——
 * 装饰只 map 透传，不重算。计数经 FocusModeOptions 缝注入（blockCache 缝先例，
 * M1-76）；守卫断言防 0=0 假绿：开启瞬间 full 计数必须 ≥1。
 * 键入路径纪律（M1-10）：真实 view.dispatch 带 selection 的事务。
 */
import { history, undo } from '@codemirror/commands'
import { forceParsing } from '@codemirror/language'
import { markdown } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { beforeEach, describe, expect, test } from 'vitest'
import {
  FOCUS_FULL_MODE_MAX_LINES,
  focusField,
  focusMode,
  setFocusMode,
  type FocusCounters,
} from './focus-mode'

// jsdom 没有布局：CM6 在 rAF 里 measure 时会调 getClientRects，不补会在测试末尾抛未捕获异常。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

function makeView(doc: string, counters?: FocusCounters): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: 0 },
      // 生产形态：挂真 markdown parser（块语义走真实 Lezer 树，不测退化路径）
      extensions: [markdown(), counters ? focusMode({ counters }) : focusMode()],
    }),
    parent: document.body,
  })
}

/** 真实输入事务（带 selection，M1-10 纪律）：在 pos 处插入 text。 */
function type(view: EditorView, pos: number, text: string): void {
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
    userEvent: 'input.type',
  })
}

/** 按文本找行号（第 occurrence 次出现）。 */
function lineNumAt(doc: EditorState['doc'], needle: string, occurrence = 0): number {
  const s = doc.toString()
  let at = -1
  for (let k = 0; k <= occurrence; k += 1) at = s.indexOf(needle, at + 1)
  if (at < 0) throw new Error(`lineNumAt 未找到：${JSON.stringify(needle)}`)
  return doc.lineAt(at).number
}

/** between() 给的是装饰对象本体，原始 spec 在 .spec 字段（实测 CM6 6.43 形态）。 */
function rawSpec(spec: unknown): Record<string, unknown> {
  const d = spec as { spec?: Record<string, unknown> }
  return (d.spec ?? d) as Record<string, unknown>
}

/** 收集淡化行号集合（装饰起点所在行）。 */
function dimLines(view: EditorView): Set<number> {
  const lines = new Set<number>()
  const doc = view.state.doc
  view.state.field(focusField).decorations.between(0, doc.length, (from, _to, spec) => {
    if (rawSpec(spec).class === 'md-focus-dim') lines.add(doc.lineAt(from).number)
  })
  return lines
}

/** 白盒：装饰 spec 形态断言（纯 CSS 条件①）。 */
function assertLineClassOnly(view: EditorView): void {
  view.state.field(focusField).decorations.between(0, view.state.doc.length, (_f, _t, spec) => {
    const raw = rawSpec(spec)
    expect(raw.class).toBe('md-focus-dim')
    expect(Object.keys(raw).sort()).toEqual(['class']) // 无 attributes / widget / tagName —— 不许包元素
  })
}

describe('M1-86 专注模式：关闭态零成本（附加条件③，主证）', () => {
  let counters: FocusCounters
  beforeEach(() => {
    counters = { full: 0, partial: 0 }
  })

  test('默认关闭：无任何装饰；千次打字事务 field 值同一引用、计数恒 0', () => {
    const doc = '## 标题\n\n段落一。\n\n段落二。\n\n段落三。'
    const view = makeView(doc, counters)
    expect(view.state.field(focusField).enabled).toBe(false)
    expect(view.state.field(focusField).decorations.size).toBe(0)

    const before = view.state.field(focusField)
    const letters = 'abcdefghijklmnopqrstuvwxyz'
    let pos = view.state.selection.main.anchor
    for (let i = 0; i < 1000; i += 1) {
      type(view, pos, letters[i % 26])
      pos = view.state.selection.main.anchor
    }
    const after = view.state.field(focusField)
    expect(after).toBe(before) // update 直接返回共享关闭态常量：同一引用＝零 map、零构造
    expect(after.decorations.size).toBe(0)
    expect(counters.full).toBe(0)
    expect(counters.partial).toBe(0)
    view.destroy()
  })
})

describe('M1-86 专注模式：开启与块语义（附加条件①④）', () => {
  let counters: FocusCounters
  beforeEach(() => {
    counters = { full: 0, partial: 0 }
  })

  test('开启：当前块全亮，其余块逐行淡化；计数守卫 full≥1（防缝没接上的 0=0 假绿）', () => {
    const doc = '## 标题\n\n段落一的正文。\n\n段落二的正文。'
    const view = makeView(doc, counters)
    // 光标钉在「段落一」块内
    const at = doc.indexOf('段落一') + 2
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ effects: setFocusMode.of(true) })

    expect(view.state.field(focusField).enabled).toBe(true)
    expect(counters.full).toBeGreaterThanOrEqual(1) // 守卫：缝未接上时恒 0 会把后续 0=0 洗成假绿

    const dim = dimLines(view)
    const doc2 = view.state.doc
    expect(dim.has(lineNumAt(doc2, '段落一的正文。'))).toBe(false) // 当前块全亮
    expect(dim.has(lineNumAt(doc2, '## 标题'))).toBe(true)
    expect(dim.has(lineNumAt(doc2, '段落二的正文。'))).toBe(true)
    assertLineClassOnly(view)
    view.destroy()
  })

  test('块语义：列表项各自独立（光标在条目 2 → 条目 1 行淡化）；代码块/引用整块；空行不算段', () => {
    const doc = [
      '- 条目一',
      '- 条目二',
      '',
      '```js',
      'const a = 1',
      'const b = 2',
      '```',
      '',
      '> 引用行一',
      '> 引用行二',
      '',
      '普通段落。',
    ].join('\n')
    const view = makeView(doc, counters)
    const at = doc.indexOf('条目二') + 1
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ effects: setFocusMode.of(true) })

    const dim = dimLines(view)
    const d = view.state.doc
    expect(dim.has(lineNumAt(d, '- 条目二'))).toBe(false) // 当前列表项全亮
    expect(dim.has(lineNumAt(d, '- 条目一'))).toBe(true) // 同列表的其他项淡化（列表项独立）
    // 代码块整块：光标不在其中 → 全淡化
    expect(dim.has(lineNumAt(d, 'const a = 1'))).toBe(true)
    expect(dim.has(lineNumAt(d, 'const b = 2'))).toBe(true)
    // 引用整块淡化
    expect(dim.has(lineNumAt(d, '> 引用行一'))).toBe(true)
    expect(dim.has(lineNumAt(d, '> 引用行二'))).toBe(true)
    // 空行：不属于任何块 → 淡化（空行不单独算段，不单独亮）；空行钉在代码块前一行
    expect(dim.has(lineNumAt(d, '```') - 1)).toBe(true)
    assertLineClassOnly(view)
    view.destroy()
  })
})

describe('M1-86 专注模式：性能机理（附加条件③，事务计数主证）', () => {
  let counters: FocusCounters
  beforeEach(() => {
    counters = { full: 0, partial: 0 }
  })

  test('同段打字：23 键 Δfull=0 且 Δpartial=0（装饰只 map 透传，零重建）', () => {
    const doc = '## 标题\n\n段落一的正文。\n\n段落二的正文。'
    const view = makeView(doc, counters)
    // 光标钉在「段落一」块末尾（词中间打字会把锚文本打碎，lineNumAt 找不到）
    const at = doc.indexOf('段落一的正文。') + '段落一的正文。'.length
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ effects: setFocusMode.of(true) })
    const fullAfterOn = counters.full

    const dimBefore = dimLines(view)
    const letters = 'abcdefghijklmnopqrstuvwxyz'
    for (let i = 0; i < 23; i += 1) type(view, view.state.selection.main.anchor, letters[i % 26])

    expect(counters.full).toBe(fullAfterOn) // 同段打字零全量重建
    expect(counters.partial).toBe(0) // 同段打字零局部增删
    // 行为等价：淡化行整体正确位移（当前块仍全亮，其余仍淡化）
    const dimAfter = dimLines(view)
    expect(dimAfter.size).toBe(dimBefore.size)
    expect(dimAfter.has(lineNumAt(view.state.doc, '段落一的正文。'))).toBe(false)
    expect(dimAfter.has(lineNumAt(view.state.doc, '## 标题'))).toBe(true)
    view.destroy()
  })

  test('跨段移动：Δfull=0（局部增删不走全量构造）；旧块淡化、新块全亮、第三方块不动', () => {
    const doc = '段落甲的正文。\n\n段落乙的正文。\n\n段落丙的正文。'
    const view = makeView(doc, counters)
    view.dispatch({ selection: { anchor: doc.indexOf('段落甲') + 1 } })
    view.dispatch({ effects: setFocusMode.of(true) })
    const fullAfterOn = counters.full
    const dim0 = dimLines(view)

    // 光标跨到「段落乙」（真实带 selection 的事务）
    view.dispatch({ selection: { anchor: doc.indexOf('段落乙') + 1 } })

    expect(counters.full).toBe(fullAfterOn) // 跨块不触发全量构造
    expect(counters.partial).toBeGreaterThan(0) // 局部增删确实发生（缝接上的旁证）
    const dim1 = dimLines(view)
    const d = view.state.doc
    expect(dim1.has(lineNumAt(d, '段落甲的正文。'))).toBe(true) // 旧块转淡化
    expect(dim1.has(lineNumAt(d, '段落乙的正文。'))).toBe(false) // 新块全亮
    expect(dim1.has(lineNumAt(d, '段落丙的正文。'))).toBe(dim0.has(lineNumAt(d, '段落丙的正文。'))) // 第三方块不动
    assertLineClassOnly(view)
    view.destroy()
  })

  test('关闭切换：装饰清空回到 Decoration.none，恢复零成本态', () => {
    const doc = '段落甲。\n\n段落乙。'
    const view = makeView(doc, counters)
    view.dispatch({ effects: setFocusMode.of(true) })
    expect(view.state.field(focusField).decorations.size).toBeGreaterThan(0)
    view.dispatch({ effects: setFocusMode.of(false) })
    const st = view.state.field(focusField)
    expect(st.enabled).toBe(false)
    expect(st.decorations.size).toBe(0)
    // 关闭后再打字：引用不变（回到共享关闭态常量）
    const before = view.state.field(focusField)
    type(view, 0, 'x')
    expect(view.state.field(focusField)).toBe(before)
    view.destroy()
  })
})

describe('M1-86 专注模式：上限保护（附加条件②）', () => {
  test('行数超阈值（FOCUS_FULL_MODE_MAX_LINES）退化为窗口模式：窗口外无装饰', () => {
    const counters: FocusCounters = { full: 0, partial: 0 }
    // 阈值行数 + 200 行的文档：每行一个标题（单行成块，避免连续行被并成一个段落）
    const lines: string[] = []
    for (let i = 0; i < FOCUS_FULL_MODE_MAX_LINES + 200; i += 1) lines.push(`## 第 ${i} 行段落`)
    const doc = lines.join('\n')
    const view = makeView(doc, counters)
    // 光标钉在文档中段
    const at = doc.indexOf(`## 第 ${Math.floor(FOCUS_FULL_MODE_MAX_LINES / 2)} 行段落`)
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ effects: setFocusMode.of(true) })

    const dim = dimLines(view)
    const d = view.state.doc
    // 当前块全亮
    expect(dim.has(d.lineAt(at).number)).toBe(false)
    // 窗口内有淡化（窗口模式在工作）
    expect(dim.size).toBeGreaterThan(0)
    // 窗口外（文档开头附近）无装饰——窗口模式退化的核心断言
    expect(dim.has(1)).toBe(false)
    // 窗口有界：淡化行数远小于总行数
    expect(dim.size).toBeLessThan(600)
    view.destroy()
  })

  test('阈值本身钉进模块导出且注释写依据（防误改）', () => {
    expect(typeof FOCUS_FULL_MODE_MAX_LINES).toBe('number')
    expect(FOCUS_FULL_MODE_MAX_LINES).toBeGreaterThan(0)
  })
})

describe('M1-86 专注模式：换篇/结构变化正确性（2026-11-17 Host 接线撞到 field 缺口，红→绿）', () => {
  let counters: FocusCounters
  beforeEach(() => {
    counters = { full: 0, partial: 0 }
  })

  test('空文档开态下整篇插入：不得按同块 map 透传——新结构必须全量淡化（undo/redo 无 Host 入口，field 是唯一卡点）', () => {
    const view = makeView('', counters)
    view.dispatch({ effects: setFocusMode.of(true) })
    const fullAfterOn = counters.full
    view.dispatch({
      changes: { from: 0, to: 0, insert: '甲的正文。\n\n乙的正文。\n\n丙的正文。' },
      selection: { anchor: 2 },
    })
    expect(counters.full).toBe(fullAfterOn + 1) // 覆盖型变更必须走全量重建，不许 map 透传
    const dim = dimLines(view)
    const d = view.state.doc
    expect(dim.has(lineNumAt(d, '甲的正文。'))).toBe(false) // 当前块全亮
    expect(dim.has(lineNumAt(d, '乙的正文。'))).toBe(true)
    expect(dim.has(lineNumAt(d, '丙的正文。'))).toBe(true)
    assertLineClassOnly(view)
    view.destroy()
  })

  test('选中整篇替换成多块文本：替换产生的新块淡化、当前块全亮', () => {
    const doc = '甲的正文。\n\n乙的正文。'
    const view = makeView(doc, counters)
    view.dispatch({ selection: { anchor: doc.indexOf('甲') + 1 } })
    view.dispatch({ effects: setFocusMode.of(true) })
    view.dispatch({
      changes: { from: 0, to: doc.length, insert: '新甲。\n\n新乙。\n\n新丙。' },
      selection: { anchor: 1 },
    })
    const dim = dimLines(view)
    const d = view.state.doc
    expect(dim.has(lineNumAt(d, '新甲。'))).toBe(false)
    expect(dim.has(lineNumAt(d, '新乙。'))).toBe(true)
    expect(dim.has(lineNumAt(d, '新丙。'))).toBe(true)
    view.destroy()
  })

  test('全删后 undo 恢复多块文档：淡化随之恢复（Host 四入口补派发盖不住 undo 腿）', () => {
    const doc = '甲的正文。\n\n乙的正文。\n\n丙的正文。'
    const view = new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf('甲') + 1 },
        extensions: [markdown(), history(), focusMode({ counters })],
      }),
      parent: document.body,
    })
    view.dispatch({ effects: setFocusMode.of(true) })
    const d0 = view.state.doc
    expect(dimLines(view).has(lineNumAt(d0, '乙的正文。'))).toBe(true)

    view.dispatch({ changes: { from: 0, to: doc.length, insert: '' }, selection: { anchor: 0 } })
    expect(view.state.doc.length).toBe(0)
    undo(view)

    expect(view.state.doc.toString()).toBe(doc) // undo 真的回来了
    const dim = dimLines(view)
    const d = view.state.doc
    expect(dim.has(lineNumAt(d, '甲的正文。'))).toBe(false) // 当前块（undo 恢复的光标所在）
    expect(dim.has(lineNumAt(d, '乙的正文。'))).toBe(true)
    expect(dim.has(lineNumAt(d, '丙的正文。'))).toBe(true)
    view.destroy()
  })

  test('段间合并（删掉段间空行）：合并后的当前块整块全亮，不得残留旧块淡化', () => {
    const doc = 'AAAA\n\nBBBB'
    const view = makeView(doc, counters)
    view.dispatch({ selection: { anchor: doc.indexOf('BBBB') + 1 } })
    view.dispatch({ effects: setFocusMode.of(true) })
    view.dispatch({ changes: { from: 4, to: 6, insert: '' }, selection: { anchor: 4 } })
    expect(view.state.doc.toString()).toBe('AAAABBBB')
    expect(dimLines(view).size).toBe(0) // 合并块＝当前块，一行都不许淡化
    view.destroy()
  })

  test('段落拆分（段中插空行）：拆出的前块淡化、空行淡化、当前块全亮', () => {
    const doc = '段落正文甲乙'
    const view = makeView(doc, counters)
    view.dispatch({ selection: { anchor: 3 } })
    view.dispatch({ effects: setFocusMode.of(true) })
    view.dispatch({ changes: { from: 3, to: 3, insert: '\n\n' }, selection: { anchor: 5 } })
    const dim = dimLines(view)
    expect(dim.has(1)).toBe(true) // 拆出的前块「段落」淡化
    expect(dim.has(2)).toBe(true) // 空行淡化（不算独立段）
    expect(dim.has(3)).toBe(false) // 当前块「正文甲乙」全亮
    view.destroy()
  })
})

/**
 * M1-174：初值烘进 state（facet 载真值），出生态直接就是开态＋装饰到位，
 * 不再靠 Host 补一次幂等派发修复。
 *
 * 事实面（本票实测）：`Language.state` 的 create＝`LanguageState.init`，它同步
 * `work(20ms, min(3000, docLen))`——create 期语法树**不是空树**，短稿已全量、
 * 长稿到前缀。故「与出生后补派发等价」可用 dim 行集合逐项对比钉死。
 */
describe('M1-174 初值烘入：facet 载真值、create 期兑现', () => {
  let counters: FocusCounters
  beforeEach(() => {
    counters = { full: 0, partial: 0 }
  })

  const DOC = '## 标题\n\n段落一的正文。\n\n段落二的正文。'

  /** 出生即建 view；initial 缺省时等价于「出生态关、等 Host 补派发」。 */
  function born(initial?: boolean, doc = DOC): EditorView {
    return new EditorView({
      state: EditorState.create({
        doc,
        selection: { anchor: doc.indexOf('段落一') + 2 },
        extensions: [
          markdown(),
          initial === undefined ? focusMode({ counters }) : focusMode({ initial, counters }),
        ],
      }),
      parent: document.body,
    })
  }

  test('initial:true：出生态开关即真、dim 集当场有，计数缝记一次全量构造', () => {
    const view = born(true)
    const value = view.state.field(focusField)
    expect(value.enabled).toBe(true)
    expect(value.decorations.size).toBeGreaterThan(0)
    const d = view.state.doc
    expect(dimLines(view).has(lineNumAt(d, '段落一'))).toBe(false) // 当前块全亮
    expect(dimLines(view).has(lineNumAt(d, '## 标题'))).toBe(true)
    expect(dimLines(view).has(lineNumAt(d, '段落二'))).toBe(true)
    expect(counters.full).toBe(1) // 兑现是真构造，不是 0=0
    assertLineClassOnly(view)
    view.destroy()
  })

  test('与「出生后补派发」等价：同一光标位的 dim 行集合逐项相同', () => {
    const baked = born(true)
    const legacy = born(undefined)
    expect(legacy.state.field(focusField).enabled).toBe(false) // 对照面确实出生为关
    legacy.dispatch({ effects: setFocusMode.of(true) })
    const sorted = (view: EditorView) => [...dimLines(view)].sort((a, b) => a - b)
    expect(sorted(baked)).toEqual(sorted(legacy))
    baked.destroy()
    legacy.destroy()
  })

  test('初值缺省＝关：出生态与改前一致（零装饰、零构造、关闭态共享引用）', () => {
    const view = born(undefined)
    const before = view.state.field(focusField)
    expect(before.enabled).toBe(false)
    expect(before.decorations.size).toBe(0)
    expect(counters.full).toBe(0)
    expect(counters.partial).toBe(0)
    type(view, 1, 'x')
    expect(view.state.field(focusField)).toBe(before) // OFF 同一引用
    view.destroy()
  })

  test('initial:false 与不传等价（缺省关，不是「一律开」）', () => {
    const view = born(false)
    expect(view.state.field(focusField).enabled).toBe(false)
    expect(counters.full).toBe(0)
    view.destroy()
  })

  test('长稿：出生按前缀树兑现，全量解析完成后按真树重算一次', () => {
    const doc = Array.from({ length: 40 }, (_, i) => `## 第${i}节\n\n${'段落正文。'.repeat(20)}`).join('\n\n')
    expect(doc.length).toBeGreaterThan(3000) // 前提：init 只解析到前缀
    const view = born(true, doc)
    expect(counters.full).toBe(1)
    forceParsing(view, view.state.doc.length, 5000) // 公开 API：逼一次全量解析事务
    expect(counters.full).toBe(2)
    expect(dimLines(view).size).toBeGreaterThan(0)
    view.destroy()
  })

  test('无 markdown 扩展：initial:true 不抛（退化路径不炸）', () => {
    const view = new EditorView({
      state: EditorState.create({ doc: DOC, extensions: [focusMode({ initial: true, counters })] }),
      parent: document.body,
    })
    expect(view.state.field(focusField).enabled).toBe(true)
    view.destroy()
  })
})
