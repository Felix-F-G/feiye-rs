// @vitest-environment jsdom
/**
 * M1-76 ③：注入缝默认路径等价（Chief 批准令硬条件③，2026-11-17 09:06 北京）。
 *
 * `PreviewOptions.blockCache?` 保持可选、默认自建（M1-76 硬条件③）：本测试证明
 * 注入只换缓存实例、不造第二套构造路径——同一文档同一键序，默认路径（不注入，
 * 扩展自建缓存）与注入全新缓存路径的每帧 `EditorView.decorations` facet 全量
 * 逐项相等（from/to + spec 结构）。spec 全为 mark / line / 空替换：语料不带
 * widget / TOC / 脚注，facet 里没有 widget 实例，可结构化序列化后深比较
 * （跨实例的 `Decoration.eq` 语义不在本测试依赖面内）。
 *
 * 与 `decorations-typing-parity.test.ts` 的分工：那边证「跨构建（修复前后）默认
 * 路径逐位相同」（golden 钉死 before 输出）；这边证「同一构建内注入 ≡ 默认」。
 * 两条合起来 = 缝收紧的完整面。键入路径纪律（M1-10）：真实 view.dispatch 带 selection。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createDecorationBlockCache } from './decorations'
import { createPreviewExtension } from './index'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 无 widget / 无 TOC / 无脚注：facet 全部是 mark / line / 空替换，spec 可结构化比较。
const DOC = [
  '# 标题',
  '',
  '段落 *强调* **加粗** `code` [链接](https://a.example/x) 与 $x^2$。',
  '',
  '> 引用行',
  '',
  '- 一',
  '- 二',
  '  - 二点一',
  '',
  '```js',
  'const a = 1',
  '```',
  '',
  'Setext 标题',
  '===',
  '',
  '收尾段落。',
].join('\n')

const TAIL = DOC.indexOf('收尾段落') + 2
const MID = DOC.indexOf('二点一') + 2

type Step =
  | { readonly type: 'insert'; readonly text: string }
  | { readonly type: 'delete' }
  | { readonly type: 'move'; readonly to: number }

const SEQUENCE: readonly Step[] = [
  { type: 'insert', text: 'A' },
  { type: 'insert', text: 'B' },
  { type: 'insert', text: '\n' },
  { type: 'delete' },
  { type: 'move', to: MID },
  { type: 'insert', text: 'C' },
]

/**
 * spec 结构化快照：本仓装饰 spec 全是普通对象（Decoration.mark/line/replace 的入参
 * 原样进 DecorationSet），按「构造名＋原始值字段」序列化——对象值只记构造名
 * （widget 实例不落语料，且本测试语料不含 widget）。两侧同法序列化，等值语义对称。
 */
function jsonSafe(spec: unknown): unknown {
  if (typeof spec !== 'object' || spec === null) return { __prim: spec }
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(spec as Record<string, unknown>)) {
    // undefined 值键（如可选 attrs 显式带 undefined）：两侧同法序列化为同一标记，等值语义不受损。
    if (value === undefined) out[key] = { __undef: true }
    else if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) out[key] = value
    else out[key] = { __ctor: (value as object).constructor?.name ?? 'object' }
  }
  return { __ctor: (spec as object).constructor?.name ?? 'object', __spec: out }
}

/** facet 全量展开（plugin 函数形态同法求值），顺序保持 CM6 消费序。 */
function decoDump(view: EditorView): { from: number; to: number; spec: unknown }[] {
  const out: { from: number; to: number; spec: unknown }[] = []
  for (const entry of view.state.facet(EditorView.decorations)) {
    const set = typeof entry === 'function' ? entry(view) : entry
    const iter = set.iter()
    while (iter.value) {
      out.push({ from: iter.from, to: iter.to, spec: jsonSafe(iter.value.spec) })
      iter.next()
    }
  }
  return out
}

function mount(withInjection: boolean): { view: EditorView; cache: ReturnType<typeof createDecorationBlockCache> | null } {
  const cache = withInjection ? createDecorationBlockCache() : null
  const view = new EditorView({
    state: EditorState.create({
      doc: DOC,
      selection: { anchor: TAIL },
      extensions: [
        createPreviewExtension(
          cache ? { widgets: new Map(), blockCache: cache } : { widgets: new Map() },
        ),
      ],
    }),
    parent: document.body,
  })
  return { view, cache }
}

/** 跑同一键序，逐帧收两视图 facet 全量；返回帧对数组。 */
function runPair(): { byDefault: unknown; injected: unknown }[] {
  const a = mount(false)
  const b = mount(true)
  try {
    // 缝守卫：注入路径的缓存必须真被消费（mount 即 create 帧全量构建）。
    expect(b.cache?.misses ?? 0).toBeGreaterThan(0)
    const frames: { byDefault: unknown; injected: unknown }[] = []
    let cursor = TAIL
    for (const step of SEQUENCE) {
      if (step.type === 'insert') {
        a.view.dispatch({ changes: { from: cursor, insert: step.text }, selection: { anchor: cursor + step.text.length } })
        b.view.dispatch({ changes: { from: cursor, insert: step.text }, selection: { anchor: cursor + step.text.length } })
        cursor += step.text.length
      } else if (step.type === 'delete') {
        a.view.dispatch({ changes: { from: cursor - 1, to: cursor }, selection: { anchor: cursor - 1 } })
        b.view.dispatch({ changes: { from: cursor - 1, to: cursor }, selection: { anchor: cursor - 1 } })
        cursor -= 1
      } else {
        a.view.dispatch({ selection: { anchor: step.to } })
        b.view.dispatch({ selection: { anchor: step.to } })
        cursor = step.to
      }
      expect(a.view.state.doc.toString()).toBe(b.view.state.doc.toString())
      frames.push({ byDefault: decoDump(a.view), injected: decoDump(b.view) })
    }
    return frames
  } finally {
    a.view.destroy()
    b.view.destroy()
  }
}

describe('M1-76 ③：blockCache 注入缝——默认路径等价', () => {
  test('同一键序每帧：默认路径（自建缓存）与注入路径 facet 全量逐项相等（两轮复跑验确定性）', () => {
    const run1 = runPair()
    const run2 = runPair()
    expect(run1).toHaveLength(SEQUENCE.length)
    // 注入 ≡ 默认（缝不改行为），且跨复跑确定性。
    for (let i = 0; i < SEQUENCE.length; i++) {
      expect(run1[i]?.injected, `第 ${i + 1} 帧注入 vs 默认`).toEqual(run1[i]?.byDefault)
      expect(run2[i]?.byDefault, `第 ${i + 1} 帧默认复跑`).toEqual(run1[i]?.byDefault)
      expect(run2[i]?.injected, `第 ${i + 1} 帧注入复跑`).toEqual(run1[i]?.injected)
    }
  })
})
