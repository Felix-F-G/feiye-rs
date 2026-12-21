// @vitest-environment jsdom
/**
 * M1-76 ②：键入路径装饰输出等值证明（Chief 批准令硬条件②，2026-11-17 09:06 北京）。
 *
 * golden 由**修复前**的实现生成（pristine 键入路径，HEAD `fecb61d`——bacfa2d..fecb61d
 * 只动 docs/design，键入路径源码逐位同 bacfa2d）：本文件落地后、任何产品码修改前，
 * `REGEN=1 pnpm exec vitest run packages/editor-core/src/decorations-typing-parity.test.ts`
 * 生成并随本票一笔提交；修复笔落地后直接复跑，`DecorationSpec` 全量（from/to/attrs、
 * 顺序）与修复前逐项相等，不一致即红。评审与 QA 直接复跑即可，不依赖 /tmp。
 *
 * 等值链（写死在此，QA 照查）：键入走**真实 view.dispatch 带 selection**（M1-10 纪律）；
 * 解析走与 field 同一条 `parseDocumentIncremental`（prev 链＋单变更区间，与
 * `changedRangesOf(tr.changes)` 对单变更事务逐位同形）；构建走与 field 同一个
 * `buildDecorationsCached`，缓存与 field 同类同寿命（扩展实例一份、跨帧携带）；
 * `toDecorations` 与装配层本票不动，spec 层逐项相等 ⟹ `DecorationSet` 逐项相等
 * （M0-32 同款口径）。语料带真 registry（table / math-block，CORPUS 验证过的组合，
 * M1-69 教训：不造漂移 fake）；spec 层全是可序列化纯数据。
 *
 * 双跑确定性护栏常开：同一键序两轮独立挂载，逐帧全等——golden 比较前先自证确定性，
 * 排除环境噪声冒充差异。兼作 M1-76 ③的跨构建腿：golden 冻结的是**默认路径**
 * （不注入 blockCache）的输出，修复后默认路径必须逐位重放。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import {
  buildDecorationsCached,
  resolveFlatSpecs,
  createDecorationBlockCache,
  type BuildDecorationsInput,
  type DecorationSpec,
} from './decorations'
import { createPreviewExtension } from './preview'
import { parseDocumentIncremental, type IncrementalParse } from './scan'
import { fakeRegistry } from './decorations.corpora'
import type { WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

// 不写 `new URL('<字面量>', import.meta.url)`：vite 会静态改写这一模式，jsdom 下把它
// 改写成 http://localhost:3000/...，writeFileSync 报「The URL must be of scheme file」
// （探针实证：只读 import.meta.url 是 file://，进该模式即 http:）。运行期拼接绕开静态匹配。
const GOLDEN = new URL(import.meta.url.replace(/[^/]+$/, '') + '__fixtures__/m1-76-typing-parity.json')

interface TypingDoc {
  readonly name: string
  readonly doc: string
  readonly widgets: WidgetRegistry
  /** 每步的锚都按「当时的 doc」现算（子串锚＋偏移），后续步的坐标不被前步位移污染。 */
  readonly ops: readonly Op[]
}

type Op =
  | { readonly k: 'insert'; readonly a: string; readonly o: number; readonly t: string }
  | { readonly k: 'delete'; readonly a: string; readonly o: number }
  | { readonly k: 'move'; readonly a: string; readonly o: number }

const DOC_MIXED: TypingDoc = {
  name: '综合混排（标题/TOC/引用/列表/表格/公式/围栏/脚注/引用定义）',
  doc: [
    '# 大标题',
    '',
    '引言段落，*强调*、**加粗**、`code`、[链接](https://a.example/x) 与脚注[^1]。',
    '',
    '## 小节',
    '',
    '[TOC]',
    '',
    '> 引用第一行',
    '> > 嵌套引用',
    '',
    '- 一',
    '- 二',
    '  - 二点一',
    '- [ ] 待办',
    '',
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
    '',
    '$$',
    '\\frac{1}{2}',
    '$$',
    '',
    '```js',
    'const a = 1',
    '```',
    '',
    'Setext 标题',
    '===',
    '',
    '收尾段落。',
    '',
    '[^1]: 定义 A',
    '',
    '[r]: https://ref.example',
  ].join('\n'),
  widgets: fakeRegistry(['table', 'math-block']),
  ops: [
    { k: 'insert', a: '引言段落', o: 4, t: '而' },
    { k: 'insert', a: '引言段落', o: 5, t: '且' },
    { k: 'insert', a: 'const a = 1', o: 11, t: ' 注' },
    { k: 'move', a: '二点一', o: 3 },
    { k: 'insert', a: '二点一', o: 3, t: '!' },
    { k: 'delete', a: '二点一!', o: 3 },
    { k: 'insert', a: '收尾段落', o: 2, t: '\n' },
    { k: 'move', a: '# 大标题', o: 2 },
  ],
}

const DOC_FOOTNOTES: TypingDoc = {
  name: '脚注与引用定义动态（编号/未定义/定义文本编辑）',
  doc: [
    '正文[^a] 与未定义[^x]，另见[^b]。',
    '',
    '[^a]: 定义 A',
    '[^b]: 定义 B',
    '',
    '[r]: https://ref.example',
    '',
    '[see https://x.example][r]',
  ].join('\n'),
  widgets: new Map(),
  ops: [
    { k: 'insert', a: '定义 A', o: 4, t: '补' },
    { k: 'delete', a: '定义 A补', o: 4 },
    { k: 'insert', a: '正文', o: 2, t: '（注）' },
    { k: 'insert', a: '正文（注）[^a]', o: 8, t: 'c' },
    { k: 'delete', a: '[^ac]', o: 3 },
    { k: 'move', a: '定义 B', o: 0 },
    { k: 'insert', a: '定义 B', o: 3, t: '!' },
    { k: 'move', a: '[see', o: 0 },
  ],
}

const DOC_NESTED: TypingDoc = {
  name: '嵌套引用与多层列表动态（层级/引用发射）',
  doc: [
    '> 1',
    '> > 2',
    '> > > 3',
    '',
    '> 引用第一行',
    '',
    '- 一',
    '  - 二',
    '    - 三',
    '',
    '1. 有序',
    '2. [x] 完',
    '',
    '段前',
    '',
    '    const indented = 1',
    '',
    '上一行\\',
    '下一行',
  ].join('\n'),
  widgets: new Map(),
  ops: [
    { k: 'insert', a: '> > 2', o: 4, t: '里' },
    { k: 'insert', a: '- 一', o: 3, t: '甲' },
    { k: 'insert', a: '  - 二', o: 5, t: '乙' },
    { k: 'move', a: '    const', o: 9 },
    { k: 'insert', a: 'const indented', o: 14, t: 'X' },
    { k: 'delete', a: 'indentedX', o: 8 },
    { k: 'insert', a: '上一行', o: 3, t: '段' },
    { k: 'move', a: '2. [x]', o: 0 },
  ],
}

const DOCS: readonly TypingDoc[] = [DOC_MIXED, DOC_FOOTNOTES, DOC_NESTED]

interface FrameDump {
  readonly doc: string
  readonly selection: readonly { anchor: number; head: number }[]
  readonly specs: readonly DecorationSpec[]
}

interface DocFrames {
  readonly name: string
  readonly frames: readonly FrameDump[]
}

function locate(doc: string, op: Op): number {
  const at = doc.indexOf(op.a)
  if (at < 0) throw new Error(`锚 ${JSON.stringify(op.a)} 不在当前 doc 中`)
  return at + op.o
}

function frameOf(
  view: EditorView,
  parse: IncrementalParse,
  cache: ReturnType<typeof createDecorationBlockCache>,
  widgets: WidgetRegistry,
): FrameDump {
  const state = view.state
  const doc = state.doc.toString()
  if (parse.doc !== doc) throw new Error('解析链与视图 doc 脱钩：序列实现错，不是被测行为')
  const input: BuildDecorationsInput = {
    doc,
    blocks: parse.blocks,
    selection: state.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head })),
    widgets,
    tree: parse.tree,
    references: parse.links.references,
    definitions: parse.links.definitions,
    footnotes: parse.footnotes,
    // 谱系复用是产品真路径（preview.ts 装配点同款传 carried）；漏传则 golden 只罩重拼路，
    // 「golden 把关映射正确性」落空（QA 双轴 review 条件 1，2026-11-17）。golden 不重生成：
    // 复用键与重拼键逐位同正是本票机制等值主张，红＝真缺陷回修。
    carried: parse.carried,
  }
  return {
    doc,
    selection: input.selection,
    // A1 平移零拷贝：缓存路径返回 FlatSpecs（base 锚定＋deltas），逐帧落盘前解析为
    // 绝对位——与 golden（A1 前逐位生成）同形态；resolve 全 delta=0 项原引用返回。
    specs: resolveFlatSpecs(buildDecorationsCached(input, cache)),
  }
}

/** 一轮完整键序：真视图键入＋field 同款解析链/构建函数/缓存寿命，逐帧落 spec 全量。 */
function runTyping(entry: TypingDoc): readonly FrameDump[] {
  const view = new EditorView({
    state: EditorState.create({
      doc: entry.doc,
      selection: { anchor: 0 },
      extensions: [createPreviewExtension({ widgets: entry.widgets })],
    }),
    parent: document.body,
  })
  // 复刻链缓存：与 field 的 blockCache 同类、同寿命（扩展实例一份、跨帧携带）。
  const cache = createDecorationBlockCache()
  try {
    let parse = parseDocumentIncremental(null, view.state.doc.toString())
    const frames: FrameDump[] = [frameOf(view, parse, cache, entry.widgets)]
    for (const op of entry.ops) {
      const at = locate(view.state.doc.toString(), op)
      if (op.k === 'insert') {
        view.dispatch({ changes: { from: at, insert: op.t }, selection: { anchor: at + op.t.length } })
        parse = parseDocumentIncremental(parse, view.state.doc.toString(), [
          { fromA: at, toA: at, fromB: at, toB: at + op.t.length },
        ])
      } else if (op.k === 'delete') {
        view.dispatch({ changes: { from: at, to: at + 1 }, selection: { anchor: at } })
        parse = parseDocumentIncremental(parse, view.state.doc.toString(), [
          { fromA: at, toA: at + 1, fromB: at, toB: at },
        ])
      } else {
        view.dispatch({ selection: { anchor: at } })
      }
      frames.push(frameOf(view, parse, cache, entry.widgets))
    }
    return frames
  } finally {
    view.destroy()
  }
}

function allFrames(): DocFrames[] {
  return DOCS.map((entry) => ({ name: entry.name, frames: runTyping(entry) }))
}

describe('M1-76 ②：键入路径装饰 spec 与修复前 golden 逐项相等', () => {
  test('三语料 × 9 帧：先自证双跑确定性，再对 golden 逐项比较', () => {
    const run1 = allFrames()
    const run2 = allFrames()
    expect(run2, '双跑确定性护栏：环境噪声冒充差异先在这里炸').toEqual(run1)
    // 快照不能是空的：每个语料每帧都有装饰产出。
    expect(run1.every((d) => d.frames.every((f) => f.specs.length > 0))).toBe(true)

    if (process.env.REGEN === '1') {
      writeFileSync(GOLDEN, `${JSON.stringify(run1, null, 2)}\n`)
      return
    }
    const want = JSON.parse(readFileSync(GOLDEN, 'utf-8')) as DocFrames[]
    expect(run1.map((d) => d.name), '语料清单与 golden 一致').toEqual(want.map((d) => d.name))
    for (const [i, wantDoc] of want.entries()) {
      expect(run1[i]?.frames, `语料「${wantDoc.name}」`).toEqual(wantDoc.frames)
    }
  })
})
