// M0-36 ② 分片装饰仓等价性钉：store 的 join 输出必须**逐帧** ≡ 单体 toDecorations 输出。
//
// 帧引擎走生产同款路径——parseDocumentIncremental 保 BlockInfo 对象身份（锚匹配的地基）、
// buildChunk 用 preview.ts 导出的 chunkDecorationsOf（与单体路径同一份 spec→Range 转换）。
// 每帧双对拍：decorations 与 atomic 都和单体全量构建逐范围 lockstep 比对（from/to/eq）。
// 漏重建 → 过期分片 → 范围序列失配 → 这里红；多重建（浪费但不脏）由 A/B 实测管。
import { ChangeSet, EditorSelection, EditorState, RangeSet, Text } from '@codemirror/state'
import type { Decoration, DecorationSet } from '@codemirror/view'
import type { ChangedRange } from '@lezer/common'
import { describe, expect, test } from 'vitest'
import { buildDecorations } from './decorations'
import { CORPUS, fakeRegistry } from './decorations.corpora'
import { chunkDecorationsOf } from './preview'
import { ChunkedDecorationStore, WINDOW_TOPS, type ChunkFrame } from './preview-chunks'
import { parseDocumentIncremental, type IncrementalParse } from './scan'
import type { WidgetEnv } from './widget-adapter'
import type { WidgetRegistry } from './widget-api'
import type { BlockInfo } from '@md-studio/markdown-core'

const ENV: WidgetEnv = { theme: 'light', themeId: 'default', docPath: null }

/** 位置或惰性位置：惰性形式在 op 运行时对**当前** doc 求值——序列里前面的 op 会移动坐标。 */
type Pos = number | ((doc: string) => number)

const resolvePos = (pos: Pos, doc: string): number => (typeof pos === 'function' ? pos(doc) : pos)

/** 惰性定位：op 运行时在当前 doc 里找唯一 needle，返回起点 + offset。 */
const at = (needle: string, offset = 0): ((doc: string) => number) => (doc) => {
  const index = doc.indexOf(needle)
  expect(index, `fixture 定位 ${needle}`).toBeGreaterThanOrEqual(0)
  return index + offset
}

/** 当前文档尾（惰性）。 */
const end = (): ((doc: string) => number) => (doc) => doc.length

/** 一次帧操作：doc 编辑（from/to/insert，base 坐标）+ 新光标；都缺省 = 纯光标/无操作帧。 */
interface EditOp {
  readonly label: string
  readonly from?: Pos
  readonly to?: Pos
  readonly insert?: string
  readonly anchor: Pos
  /** 第二个光标（多选区帧）。 */
  readonly anchor2?: Pos
  readonly fullRebuild?: boolean
}

interface StepState {
  readonly doc: string
  readonly state: EditorState
  readonly parsed: IncrementalParse
}

const changedRangesOf = (changes: readonly ChangeSet[]): ChangedRange[] => {
  const out: ChangedRange[] = []
  for (const set of changes) {
    set.iterChanges((fromA, toA, fromB, toB) => out.push({ fromA, toA, fromB, toB }))
  }
  return out
}

/**
 * 逐范围 lockstep 对拍：数量、from/to、值。`Decoration.eq` 是逐字段内容比较（实证）：
 * mark 比 kind + class + attributes 逐键值、line 比 class、widget 走
 * `WidgetType.compare`→本仓 MarkerWidget 结构化 eq；不同 kind 直接不等——
 * 满足「逐 spec 逐字段（pos + kind + attrs 内容）对拍」的钉口径，非集合大小、非引用。
 */
function expectSameSet(
  actual: RangeSet<Decoration>,
  expected: RangeSet<Decoration>,
  label: string,
): void {
  const ia = actual.iter()
  const ib = expected.iter()
  let index = 0
  for (;;) {
    expect(ia.value != null, `${label} #${index}: 分片序列提前结束`).toBe(ib.value != null)
    expect(ib.value != null, `${label} #${index}: 分片序列多出范围`).toBe(ia.value != null)
    if (ia.value == null) break
    expect(ia.from, `${label} #${index} from`).toBe(ib.from)
    expect(ia.to, `${label} #${index} to`).toBe(ib.to)
    expect(ia.value.eq(ib.value!), `${label} #${index} value @[${ia.from},${ia.to}): ${JSON.stringify(ia.value.spec ?? null)} vs ${JSON.stringify(ib.value!.spec ?? null)}`).toBe(true)
    ia.next()
    ib.next()
    index += 1
  }
}

/**
 * 片区间不变量护栏（Chief 硬性要求③，每帧后校验）：
 * ① 首窗 from=0、末窗 to=doc.length（无缝覆盖全文档）；
 * ② 窗域右开无缝无重叠（w[i].to === w[i+1].from）；
 * ③ 窗界（除文档头）必须落在 depth==0 顶层块界上——切缝只落顶层块界，深层块跟随顶层块；
 * ④ 非末窗顶层块数恰为 WINDOW_TOPS（分段来源口径与 A 门 flushKillDanger 同源吃 scan BlockInfo）。
 */
function expectWindowInvariants(
  store: ChunkedDecorationStore,
  blocks: readonly BlockInfo[],
  docLength: number,
  label: string,
): void {
  const topFroms = new Set(blocks.filter((b) => b.depth === 0).map((b) => b.from))
  const bounds = store.windowBounds
  expect(bounds.length, `${label}: 至少一窗`).toBeGreaterThanOrEqual(1)
  for (let i = 0; i < bounds.length; i += 1) {
    const w = bounds[i]!
    if (i === 0) {
      expect(w.from, `${label} 窗 0 从 0 起`).toBe(0)
    } else {
      expect(w.from, `${label} 窗 ${i} 无缝衔接前窗`).toBe(bounds[i - 1]!.to)
      expect(topFroms.has(w.from) || w.from === 0, `${label} 窗 ${i} from 对齐顶层块界`).toBe(true)
    }
    expect(w.to <= docLength, `${label} 窗 ${i} to 不越界`).toBe(true)
    if (i < bounds.length - 1) {
      expect(w.to, `${label} 窗 ${i} 非末窗非空`).toBeGreaterThan(w.from)
      expect(topFroms.has(w.to), `${label} 窗 ${i} 非末窗 to 落顶层块界`).toBe(true)
      expect(w.tops, `${label} 窗 ${i} 非末窗顶层块数 = WINDOW_TOPS`).toBe(WINDOW_TOPS)
    } else {
      expect(w.to, `${label} 末窗到文档尾`).toBe(docLength)
    }
  }
}

/**
 * 跑一帧：增量解析 → buildDecorations → store.update → 与单体 toDecorations 对拍。
 * 返回 store 供 inspect 断言（引用稳定等）。
 */
function step(
  store: ChunkedDecorationStore,
  prev: StepState | null,
  widgets: WidgetRegistry,
  label: string,
  doc: string,
  anchor: number,
  anchor2: number | null,
  changes: ChangeSet[] | undefined,
  fullRebuild: boolean,
  /** 无编辑帧传入上一帧的 `state.doc`：CM6 文档不变时是同一个 Text 对象（store 的
   * `builtFor` 同一性判据依赖这一点；string 重建会得到内容相等的新对象）。 */
  docText?: Text,
  inspect?: (store: ChunkedDecorationStore) => void,
  /** M1-29 b2：脏区间标记（新坐标）；缺省不传。 */
  dirty?: readonly { readonly from: number; readonly to: number }[],
): StepState {
  const changed = changes == null ? undefined : changedRangesOf(changes)
  const parsed = parseDocumentIncremental(prev?.parsed ?? null, doc, changed)
  const selection = anchor2 == null
    ? { anchor: Math.min(anchor, doc.length) }
    : EditorSelection.range(Math.min(anchor, anchor2), Math.max(anchor, anchor2))
  const state = EditorState.create({ doc: docText ?? Text.of(doc.split('\n')), selection })
  const specs = buildDecorations({
    doc,
    blocks: parsed.blocks,
    selection: state.selection.ranges,
    widgets,
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  })
  // 分片切片二分的地基：specs 全局按 from 有序（specCompare 主键）
  for (let i = 1; i < specs.length; i += 1) {
    expect(specs[i]!.from).toBeGreaterThanOrEqual(specs[i - 1]!.from)
  }

  const frame: ChunkFrame = {
    doc: state.doc,
    baseDoc: prev?.state.doc,
    changes: changes?.length === 1 ? changes[0] : undefined,
    specs,
    // buildDecorations 产物是解析后的绝对位（A1 语义下 delta 全 0）。
    deltas: new Int32Array(specs.length),
    blocks: parsed.blocks,
    selection: state.selection.ranges,
    definitions: parsed.links.definitions,
    footnoteDefs: parsed.footnotes.defs.values(),
    fullRebuild,
    dirty,
    buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, doc, { links: parsed.links }),
  }
  store.update(frame)

  expectWindowInvariants(store, parsed.blocks, doc.length, label)
  const mono = chunkDecorationsOf(specs, widgets, ENV, doc, { links: parsed.links })
  expectSameSet(store.decorations, mono.set, label)
  expectSameSet(store.atomic, mono.atomic, `${label} · atomic`)
  inspect?.(store)
  return { doc, state, parsed }
}

function runSequence(
  initialDoc: string,
  ops: readonly EditOp[],
  widgets: WidgetRegistry,
  inspect?: (store: ChunkedDecorationStore, label: string) => void,
): void {
  const store = new ChunkedDecorationStore()
  let prev: StepState | null = null
  prev = step(store, prev, widgets, '初始', initialDoc, 0, null, undefined, false, undefined, (s) =>
    inspect?.(s, '初始'),
  )
  for (const op of ops) {
    const base = prev!
    const from = op.from == null ? null : resolvePos(op.from, base.doc)
    const to = op.to == null ? null : resolvePos(op.to, base.doc)
    const edited = from == null && op.insert == null
    const doc = edited
      ? base.doc
      : base.doc.slice(0, from!) + (op.insert ?? '') + base.doc.slice(to ?? from!)
    const changes = edited
      ? undefined
      : [ChangeSet.of({ from: from!, to: to ?? undefined, insert: op.insert ?? '' }, base.doc.length)]
    prev = step(
      store,
      prev,
      widgets,
      op.label,
      doc,
      resolvePos(op.anchor, doc),
      op.anchor2 == null ? null : resolvePos(op.anchor2, doc),
      changes,
      op.fullRebuild ?? false,
      edited ? base.state.doc : undefined,
      (s) => inspect?.(s, op.label),
    )
  }
}

/** 多窗长文档：~70 块（≥3 窗），含引用定义、脚注定义、引用、列表、行内标记。 */
function longDoc(): string {
  const parts: string[] = []
  for (let i = 0; i < 14; i += 1) {
    parts.push(`## 段落标题 ${i}`)
    parts.push('')
    parts.push(`正文 ${i} 有 *强调* 与 [链接](https://e.example/${i}) 和 \`c${i}\`。`)
    parts.push('')
    if (i % 4 === 0) {
      parts.push(`> 引用行 ${i}`)
      parts.push('')
    }
    if (i % 5 === 0) {
      parts.push(`- 列表一 ${i}`)
      parts.push('- 列表二 *em*')
      parts.push('')
    }
  }
  parts.push('[r]: https://ref.example/def')
  parts.push('')
  parts.push('尾段引用 [see][r] 与脚注[^f]。')
  parts.push('')
  parts.push('[^f]: 脚注定义')
  return parts.join('\n') + '\n'
}

/**
 * 缝语料：151 个顶层块 → 4 窗，缝钉死在三处——
 * ① 缝落表格前（窗 0 的 50 段之后紧跟表格）；
 * ② 缝落引用前（窗 1 = 表格 + 49 段，后紧跟引用块）；
 * ③ def-引用跨缝：脚注定义行不是块（gap），落在窗 2 尾部，引用它的尾段在窗 3。
 */
function seamDoc(): string {
  const parts: string[] = []
  for (let i = 0; i < 50; i += 1) parts.push(`段落 ${i}。`, '')
  parts.push('| a | b |', '| --- | --- |', '| 1 | 2 |', '| 3 | 4 |', '')
  for (let i = 50; i < 99; i += 1) parts.push(`段落 ${i}。`, '')
  parts.push('> 引用行一', '> 引用行二', '')
  for (let i = 100; i < 149; i += 1) parts.push(`段落 ${i}。`, '')
  parts.push('[^f]: 脚注定义内容', '')
  parts.push('尾段引用脚注[^f]。')
  return parts.join('\n') + '\n'
}

describe('M0-36 ②：分片装饰仓与单体输出等价', () => {
  test('CORPUS 全量初始帧', () => {
    for (const entry of CORPUS) {
      const widgets = fakeRegistry(entry.widgets ?? [])
      const anchor = entry.probe == null ? 0 : Math.max(0, entry.doc.indexOf(entry.probe))
      const store = new ChunkedDecorationStore()
      const state = EditorState.create({ doc: Text.of(entry.doc.split('\n')), selection: { anchor } })
      const parsed = parseDocumentIncremental(null, entry.doc)
      const specs = buildDecorations({
        doc: entry.doc,
        blocks: parsed.blocks,
        selection: state.selection.ranges,
        widgets,
        tree: parsed.tree,
        references: parsed.links.references,
        definitions: parsed.links.definitions,
        footnotes: parsed.footnotes,
      })
      store.update({
        doc: state.doc,
        specs,
        deltas: new Int32Array(specs.length),
        blocks: parsed.blocks,
        selection: state.selection.ranges,
        definitions: parsed.links.definitions,
        footnoteDefs: parsed.footnotes.defs.values(),
        buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, entry.doc, { links: parsed.links }),
      })
      expectWindowInvariants(store, parsed.blocks, entry.doc.length, `CORPUS ${entry.name}`)
      const mono = chunkDecorationsOf(specs, widgets, ENV, entry.doc, { links: parsed.links })
      expectSameSet(store.decorations, mono.set, `CORPUS ${entry.name}`)
      expectSameSet(store.atomic, mono.atomic, `CORPUS ${entry.name} · atomic`)
    }
  })

  test('长文档编辑序列：打字 / 光标 / 分段 / 定义行 / 删除 / 追加 / 顶部插入', () => {
    const doc = longDoc()
    runSequence(
      doc,
      [
        { label: '打字（窗内编辑）', from: at('正文 5 有', 4), insert: 'x', anchor: at('正文 5', 5) },
        { label: '光标跨窗移动', anchor: at('正文 8 有') },
        { label: 'Enter 分段（块数变化）', from: at('正文 10 有', 7), insert: '\n\n新插段 *em* 和 `c`\n', anchor: at('正文 10 有', 7) },
        { label: '光标到引用定义行（gap 翻转）', anchor: at('[r]: https', 2) },
        { label: '编辑引用定义内容', from: at('https://ref.example/def'), to: at('https://ref.example/def', 'https://ref.example/def'.length), insert: 'https://ref.example/other', anchor: at('https://ref.example/other') },
        { label: '光标回前窗', anchor: at('正文 3 有') },
        { label: '跨窗删除', from: at('正文 12 有'), to: at('## 段落标题 13', '## 段落标题 13'.length), insert: '', anchor: at('正文 11 有') },
        { label: '文末追加', from: end(), insert: '\n\n追加段 **粗** 与 [l](https://a.example/z)\n', anchor: end() },
        { label: '顶部插入（下方全位移 map 路径）', from: 0, insert: '# 顶部新标题\n\n', anchor: 0 },
        { label: 'fullRebuild 帧', anchor: 0, fullRebuild: true },
        { label: '文末脚注定义编辑', from: at('[^f]: 脚注定义', 6), to: at('[^f]: 脚注定义', '[^f]: 脚注定义'.length), insert: '脚注定义改', anchor: at('[^f]: 脚注定义改') },
        { label: '段落变表格（跨缝结构变化）', from: at('正文 6 有'), to: at('\n\n## 段落标题 7'), insert: '| a | b |\n| - | - |', anchor: at('| a | b |') },
        { label: '插入分隔线', from: at('## 段落标题 7'), insert: '---\n\n', anchor: at('---\n') },
        { label: '分隔线失效溶解', from: at('---\n'), to: at('---\n', 3), insert: '文字', anchor: at('文字\n') },
      ],
      fakeRegistry([]),
    )
  })

  test('缝语料：缝落表格前 / 引用前 / def-引用跨缝，表格打字与溶解、def 编辑', () => {
    const doc = seamDoc()
    const tableFrom = doc.indexOf('| a | b |')
    const quoteFrom = doc.indexOf('> 引用行一')
    const defFrom = doc.indexOf('[^f]: 脚注定义内容')
    const tailFrom = doc.indexOf('尾段引用脚注')
    expect(tableFrom, '缝语料自检：表格存在').toBeGreaterThanOrEqual(0)
    // 初始帧后缝位钉死：四窗、缝在表格前 / 引用前 / 尾段前，定义行在前窗（gap 归前窗）。
    let bounds: readonly { readonly from: number; readonly to: number }[] = []
    runSequence(
      doc,
      [
        { label: '表格内打字（窗 1 首块，缝不动）', from: at('| 1 | 2 |', 7), insert: 'x', anchor: at('| 1 |', 8) },
        { label: '表格溶解（删分隔行，1 顶块 → 多段）', from: at('| --- | --- |'), to: at('| --- | --- |', '| --- | --- |'.length), insert: '普通文本行', anchor: at('普通文本行') },
        { label: '引用内打字（窗 2）', from: at('> 引用行一', 2), insert: 'x', anchor: at('引用行一') },
        { label: '脚注定义编辑（def-引用跨缝，签名变 → 全量）', from: at('[^f]: 脚注定义内容', 6), to: at('[^f]: 脚注定义内容', '[^f]: 脚注定义内容'.length), insert: '内容改', anchor: at('[^f]: 内容改') },
        { label: '光标进尾段（窗 3 活动翻转）', anchor: at('尾段引用脚注') },
      ],
      fakeRegistry([]),
      (store, label) => {
        if (label !== '初始') return
        bounds = store.windowBounds
        expect(bounds.length, '缝语料四窗').toBe(4)
        expect(bounds[0]!.to, '缝①落表格前').toBe(tableFrom)
        expect(bounds[1]!.to, '缝②落引用前').toBe(quoteFrom)
        expect(bounds[2]!.to, '缝③落尾段前').toBe(tailFrom)
        expect(
          defFrom >= bounds[2]!.from && defFrom < bounds[2]!.to,
          '脚注定义行归前窗（gap 不开缝）',
        ).toBe(true)
      },
    )
  })

  test('A 门命中帧：flushKillDanger 整树重析，store 侧仍是单段变更映射', () => {
    // doc 与插位复刻 scan.incremental.test.ts 的 F1d（PAD + faithful，'-|' 在 [27,29)，
    // 插 29 触发 A 门整树重析）：块序列整体换新对象，窗界/块界仍逐帧不变量约束下的等价映射。
    const faithful = '粘贴\n\n多行落`c]ode`\n|-  -<d iv>\n-|\n| 1\n\n粘贴\n\n'
    const pad = 'w\n\n'
    const doc = pad.repeat(70) + faithful + pad.repeat(10)
    runSequence(
      doc,
      [
        {
          label: 'A 门命中：-| 之后插 y',
          from: pad.length * 70 + 29,
          insert: 'y',
          anchor: pad.length * 70 + 30,
        },
      ],
      fakeRegistry([]),
    )
  })

  test('多光标帧与无操作帧引用稳定', () => {
    const doc = longDoc()
    let lastDecorations: DecorationSet | null = null
    let lastAtomic: RangeSet<Decoration> | null = null
    runSequence(
      doc,
      [
        { label: '多光标（两窗各一）', anchor: at('正文 2 有'), anchor2: at('正文 9 有') },
        { label: '无操作帧', anchor: at('正文 2 有'), anchor2: at('正文 9 有') },
        { label: '打字后光标同点', from: at('正文 2 有', 4), insert: 'y', anchor: at('正文 2', 5) },
      ],
      fakeRegistry([]),
      (store, label) => {
        if (label === '无操作帧') {
          expect(store.decorations, `${label}: decorations 引用应保持`).toBe(lastDecorations)
          expect(store.atomic, `${label}: atomic 引用应保持`).toBe(lastAtomic)
        }
        lastDecorations = store.decorations
        lastAtomic = store.atomic
      },
    )
  })

  test('纯定义行文档（无块）：单无锚窗', () => {
    const doc = '[a]: https://a.example/1\n\n[b]: https://b.example/2\n'
    runSequence(
      doc,
      [
        { label: '编辑定义', from: at('https://a.example/1'), to: at('https://a.example/1', 'https://a.example/1'.length), insert: 'https://a.example/9', anchor: at('https://a.example/9') },
        { label: '光标进定义行', anchor: 2 },
      ],
      fakeRegistry([]),
    )
  })

  test('baseDoc 身份不匹配兜底全量重建', () => {
    const doc = longDoc()
    const store = new ChunkedDecorationStore()
    const widgets = fakeRegistry([])
    // 先建一帧
    const parsed = parseDocumentIncremental(null, doc)
    const state = EditorState.create({ doc: Text.of(doc.split('\n')) })
    const specs = buildDecorations({
      doc,
      blocks: parsed.blocks,
      selection: state.selection.ranges,
      widgets,
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    })
    store.update({
      doc: state.doc,
      specs,
      deltas: new Int32Array(specs.length),
      blocks: parsed.blocks,
      selection: state.selection.ranges,
      definitions: parsed.links.definitions,
      footnoteDefs: parsed.footnotes.defs.values(),
      buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, doc, { links: parsed.links }),
    })
    // 伪造一帧：changes 声称从另一个 doc 改来（store.builtFor 不匹配）→ 必须走全量
    const doc2 = doc.replace('正文 5 有', '正文 5 有改动')
    const changes = ChangeSet.of({ from: doc.indexOf('正文 5 有') + 4, insert: '改动' }, doc.length)
    const parsed2 = parseDocumentIncremental(parsed, doc2, changedRangesOf([changes]))
    const state2 = EditorState.create({ doc: Text.of(doc2.split('\n')), selection: { anchor: doc.indexOf('正文 5 有改动') } })
    const specs2 = buildDecorations({
      doc: doc2,
      blocks: parsed2.blocks,
      selection: state2.selection.ranges,
      widgets,
      tree: parsed2.tree,
      references: parsed2.links.references,
      definitions: parsed2.links.definitions,
      footnotes: parsed2.footnotes,
    })
    // 故意传错的 baseDoc：store 不得 map 出错位装饰
    store.update({
      doc: state2.doc,
      baseDoc: Text.of(['完全无关的文档'.repeat(10)]),
      changes,
      specs: specs2,
      deltas: new Int32Array(specs2.length),
      blocks: parsed2.blocks,
      selection: state2.selection.ranges,
      definitions: parsed2.links.definitions,
      footnoteDefs: parsed2.footnotes.defs.values(),
      buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, doc2, { links: parsed2.links }),
    })
    expectWindowInvariants(store, parsed2.blocks, doc2.length, 'baseDoc 不匹配兜底')
    const mono = chunkDecorationsOf(specs2, widgets, ENV, doc2, { links: parsed2.links })
    expectSameSet(store.decorations, mono.set, 'baseDoc 不匹配兜底')
    expectSameSet(store.atomic, mono.atomic, 'baseDoc 不匹配兜底 · atomic')
  })
})

describe('M1-29 b2：syntaxReady 脏窗增量', () => {
  /** 120 个顶层块（恰 3 窗）；围栏只落在窗 0（顶层块 #19、#39），窗 1/2 无代码块。 */
  function fencedDoc(): string {
    const parts: string[] = []
    for (let i = 0; i < 120; i += 1) {
      if (i === 19 || i === 39) parts.push('```js', `let v${i} = ${i}`, '```', '')
      else parts.push(`段落 ${i}。`, '')
    }
    return parts.join('\n') + '\n'
  }

  test('dirty 帧只重建相交窗（红线：不看 specs 内容也必须重建），其余窗原引用复用', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = fencedDoc()
    const s1 = step(store, null, widgets, '初始', doc, 0, null, undefined, false)
    expect(store.windowBounds.length, '语料须恰 3 窗').toBe(3)
    const before = [...store.windowBounds]
    const decorationsBefore = store.decorations

    // syntaxReady 形态：doc 同一对象、无 changes、fullRebuild=false、dirty=代码块区间。
    // 两帧 specs 内容全同——store 若按内容判复用会把高亮永远挡在门外（红线用例）。
    const codeBlocks = s1.parsed.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocks.length, '语料须有代码块').toBe(2)
    const dirty = codeBlocks.map((b) => ({ from: b.from, to: b.to }))
    const s2 = step(store, s1, widgets, '脏帧', doc, 0, null, undefined, false, s1.state.doc, undefined, dirty)
    expect(s2.parsed.blocks.filter((b) => b.kind === 'code').length).toBe(2)

    const after = store.windowBounds
    expect(after[0] !== before[0], 'dirty 相交窗（窗 0）必须重建——哪怕 specs 全同').toBe(true)
    expect(after[1] === before[1], '干净窗 1 原引用复用').toBe(true)
    expect(after[2] === before[2], '干净窗 2 原引用复用').toBe(true)
    expect(store.decorations, '有重建则输出换新引用').not.toBe(decorationsBefore)
  })

  test('dirty 空表：syntaxReady 帧零重建，输出引用原样保留（no-op 帧契约）', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = fencedDoc()
    const s1 = step(store, null, widgets, '初始', doc, 0, null, undefined, false)
    const before = [...store.windowBounds]
    const decorationsBefore = store.decorations

    step(store, s1, widgets, '空 dirty 帧', doc, 0, null, undefined, false, s1.state.doc, undefined, [])

    const after = store.windowBounds
    for (let i = 0; i < after.length; i += 1) {
      expect(after[i] === before[i], `窗 ${i} 原引用复用`).toBe(true)
    }
    expect(store.decorations, '全复用帧输出引用原样保留').toBe(decorationsBefore)
  })

  test('dirty 在首帧（builtFor 空）被忽略，走全量重建且与单体等价', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = fencedDoc()
    const parsed = parseDocumentIncremental(null, doc, undefined)
    const state = EditorState.create({ doc: Text.of(doc.split('\n')), selection: { anchor: 0 } })
    const specs = buildDecorations({
      doc,
      blocks: parsed.blocks,
      selection: state.selection.ranges,
      widgets,
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    })
    const codeBlocks = parsed.blocks.filter((b) => b.kind === 'code')
    store.update({
      doc: state.doc,
      specs,
      deltas: new Int32Array(specs.length),
      blocks: parsed.blocks,
      selection: state.selection.ranges,
      definitions: parsed.links.definitions,
      footnoteDefs: parsed.footnotes.defs.values(),
      dirty: codeBlocks.map((b) => ({ from: b.from, to: b.to })),
      buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, doc, { links: parsed.links }),
    })
    expectWindowInvariants(store, parsed.blocks, doc.length, '首帧 dirty 兜底全量')
    const mono = chunkDecorationsOf(specs, widgets, ENV, doc, { links: parsed.links })
    expectSameSet(store.decorations, mono.set, '首帧 dirty 兜底全量')
    expectSameSet(store.atomic, mono.atomic, '首帧 dirty 兜底全量 · atomic')
  })
})

// ─── M1-15：视口化护栏（红测先行，壳语义照 M1-21）────────────────────────────
//
// 含「未实现面」断言的用例进 `test.fail` 壳（票号 M1-15 进标题）；纯行为钉（现状
// 已绿、实现后必须保持绿）留壳外。实现落地时先确认「expected to fail, but passed」
// 再拆壳，断言一字不改（M1-21 先例）。Chief 硬约束对位：
// ① 未建/已建区分＋空集≠无内容反例（含空视口兜底）→ 壳内 T1/T2；
// ② 可见即新鲜（滚入现建 / dirty×视口 / 变更×视口 / defSig 兜底）→ 壳内 T3/T5/T6/T7；
// ③ Ctrl+A 等价全量显式钉 → 壳外 T4（现状绿，防回归）。
// 语义口径：must-build ＝ 视口 ∪ 各外扩 1 窗；未建窗贡献空集且 `built=false`，
// 查询面必须能区分「未建」（built=false、贡献空集）与「已建且真空」。
// 高度稳定性（scrollHeight / lineBlockAt().top）浏览器腿归 tests/e2e（QA 写区）。

/** M1-15 视口帧类型：`visible` 进 ChunkFrame 前用交叉类型直传（实现后即原生字段）。 */
type VisibleRanges = readonly { readonly from: number; readonly to: number }[]
type M15Frame = ChunkFrame & { visible?: VisibleRanges }

/** 观测面：窗的 built 标志。实现落地后 `windowBounds` 自带 `built`，此 cast 退化为直读。 */
const builtFlags = (store: ChunkedDecorationStore): boolean[] =>
  store.windowBounds.map((w) => (w as { readonly built?: boolean }).built === true)

interface VisibleState extends StepState {
  readonly specs: ReturnType<typeof buildDecorations>
  readonly widgets: WidgetRegistry
}

const monoOf = (s: VisibleState) =>
  chunkDecorationsOf(s.specs, s.widgets, ENV, s.doc, { links: s.parsed.links })

/**
 * 视口帧步进：与 step() 同构，但喂 `visible` 且不做全量 lockstep——视口帧的 join
 * 不含未建窗，全量对拍只在「已建域内」按 expectSameRange 口径做。
 */
function stepVisible(
  store: ChunkedDecorationStore,
  prev: StepState | null,
  widgets: WidgetRegistry,
  label: string,
  doc: string,
  anchor: number,
  visible: VisibleRanges | undefined,
  opts?: {
    readonly anchor2?: number
    readonly changes?: ChangeSet[]
    readonly dirty?: VisibleRanges
    readonly docText?: Text
  },
): VisibleState {
  const changed = opts?.changes == null ? undefined : changedRangesOf(opts.changes)
  const parsed = parseDocumentIncremental(prev?.parsed ?? null, doc, changed)
  const a = Math.min(anchor, doc.length)
  const b = opts?.anchor2 == null ? null : Math.min(opts.anchor2, doc.length)
  const selection = b == null
    ? { anchor: a }
    : EditorSelection.range(Math.min(a, b), Math.max(a, b))
  const state = EditorState.create({ doc: opts?.docText ?? Text.of(doc.split('\n')), selection })
  const specs = buildDecorations({
    doc,
    blocks: parsed.blocks,
    selection: state.selection.ranges,
    widgets,
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  })
  const base: ChunkFrame = {
    doc: state.doc,
    baseDoc: prev?.state.doc,
    changes: opts?.changes?.length === 1 ? opts.changes[0] : undefined,
    specs,
    deltas: new Int32Array(specs.length),
    blocks: parsed.blocks,
    selection: state.selection.ranges,
    definitions: parsed.links.definitions,
    footnoteDefs: parsed.footnotes.defs.values(),
    fullRebuild: false,
    dirty: opts?.dirty,
    buildChunk: (slice) => chunkDecorationsOf(slice, widgets, ENV, doc, { links: parsed.links }),
  }
  const frame: M15Frame = visible == null ? base : { ...base, visible }
  store.update(frame)
  expectWindowInvariants(store, parsed.blocks, doc.length, label)
  return { doc, state, parsed, specs, widgets }
}

/** 域内点收集（`from ∈ [from, to)`）。 */
function pointsIn(
  set: RangeSet<Decoration>,
  from: number,
  to: number,
): { from: number; to: number; value: Decoration }[] {
  const out: { from: number; to: number; value: Decoration }[] = []
  const it = set.iter()
  for (;;) {
    if (it.value == null) break
    if (it.from >= from && it.from < to) out.push({ from: it.from, to: it.to, value: it.value })
    it.next()
  }
  return out
}

/** 已建域内与单体逐点 lockstep（视口帧的等价口径：已建窗 ≡ 单体同域切片）。 */
function expectSameRange(
  actual: RangeSet<Decoration>,
  expected: RangeSet<Decoration>,
  from: number,
  to: number,
  label: string,
): void {
  const a = pointsIn(actual, from, to)
  const e = pointsIn(expected, from, to)
  expect(a.length, `${label}: 域 [${from},${to}) 点数`).toBe(e.length)
  for (let i = 0; i < a.length && i < e.length; i += 1) {
    expect(a[i]!.from, `${label} #${i} from`).toBe(e[i]!.from)
    expect(a[i]!.to, `${label} #${i} to`).toBe(e[i]!.to)
    expect(a[i]!.value.eq(e[i]!.value), `${label} #${i} value`).toBe(true)
  }
}

/** `from >= limit` 的点数（未建窗贡献空集的反证观测）。 */
function countPointsBeyond(set: RangeSet<Decoration>, limit: number): number {
  const it = set.iter()
  let count = 0
  for (;;) {
    if (it.value == null) break
    if (it.from >= limit) count += 1
    it.next()
  }
  return count
}

/** 111 个顶层块（恰 3 窗），围栏代码块是顶层块 #55（窗 1），窗 0/2 无代码块。 */
function fenceDocM15(): string {
  const parts: string[] = []
  for (let i = 0; i < 111; i += 1) {
    if (i === 55) parts.push('```js', 'let v = 1', '```', '')
    else parts.push(`段落 ${i}。`, '')
  }
  return parts.join('\n') + '\n'
}

describe('M1-15：视口化护栏——未建窗空集语义', () => {
  test('[M1-15] 缺省帧＝全文档、视口帧只建 must-build，窗外未建贡献空集', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    expect(store.windowBounds.length, '语料四窗').toBe(4)
    const bounds = [...store.windowBounds]
    expect(builtFlags(store), '缺省（不传 visible）＝全文档：全部已建').toEqual([true, true, true, true])

    stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })
    // must-build ＝ 视口 ∪ 外扩 1 窗：窗 0、窗 1 已建，窗 2/3 退未建。
    expect(builtFlags(store), '视口帧：must-build（视口∪外扩1窗）已建，其余退未建').toEqual([true, true, false, false])
    expect(
      countPointsBeyond(store.decorations, bounds[1]!.to),
      '未建窗贡献空集：must-build 之外不得有任何装饰点',
    ).toBe(0)
  })

  test('[M1-15] 空集≠无内容反例：空视口兜底全量、缺省帧收回全部未建窗', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    const bounds = [...store.windowBounds]

    // 空视口防御（Chief：反例该断言「建全量而不是建空集」）：真实浏览器冷启动
    // viewport 读数可能为空，必须走全量兜底，不许输出全未建空集。
    const s2 = stepVisible(store, s1, widgets, '空视口帧', doc, 0, [], { docText: s1.state.doc })
    expect(builtFlags(store), '空视口兜底全量：全部已建，不许「全未建」空输出').toEqual([true, true, true, true])
    const mono2 = monoOf(s2)
    expectSameSet(store.decorations, mono2.set, '空视口兜底全量 · decorations')
    expectSameSet(store.atomic, mono2.atomic, '空视口兜底全量 · atomic')

    // 缺省（不传 visible）＝全文档语义：视口帧后再来一帧缺省帧 → 全部收回已建。
    stepVisible(store, s2, widgets, '缺省帧', doc, 0, undefined, { docText: s2.state.doc })
    expect(builtFlags(store), '缺省＝全文档：上一帧的未建窗全部收回已建').toEqual([true, true, true, true])
    expect(countPointsBeyond(store.decorations, doc.length), '全建后无域外点').toBe(0)
    expect(bounds.length, '窗数不变').toBe(4)
  })

  test('[M1-15] 滚入现建：滚动帧先建后画，新窗内容与单体逐点等价（可见即新鲜）', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    const bounds = [...store.windowBounds]
    const s2 = stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })
    // 滚到窗 1（无编辑帧）：must-build ＝ 窗 0/1/2（视口∪外扩），窗 3 仍未建。
    const s3 = stepVisible(store, s2, widgets, '滚入窗 1', doc, 0, [{ from: bounds[1]!.from, to: bounds[1]!.to }], {
      docText: s2.state.doc,
    })
    expect(builtFlags(store), '滚入后窗 0/1/2 已建、窗 3 未建').toEqual([true, true, true, false])
    const mono3 = monoOf(s3)
    expectSameRange(store.decorations, mono3.set, bounds[1]!.from, bounds[1]!.to, '滚入窗 1 现建（当前 specs，非旧缓存）')
    expectSameRange(store.decorations, mono3.set, bounds[2]!.from, bounds[2]!.to, '外扩窗 2 同样新鲜')
    expect(countPointsBeyond(store.decorations, bounds[3]!.from), '窗 3 未建贡献空集').toBe(0)

    // 滚到窗 3：全建后与单体全量逐点等价。
    const s4 = stepVisible(store, s3, widgets, '滚入窗 3', doc, 0, [{ from: bounds[3]!.from, to: bounds[3]!.to }], {
      docText: s3.state.doc,
    })
    const mono4 = monoOf(s4)
    expectSameSet(store.decorations, mono4.set, '滚入窗 3 全建 · decorations')
    expectSameSet(store.atomic, mono4.atomic, '滚入窗 3 全建 · atomic')
  })

  test('[M1-15] Ctrl+A 等价显式钉：visible=全文档 ≡ 现状全量输出（行为钉，现状绿）', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    const bounds = [...store.windowBounds]
    const s2 = stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })
    const s3 = stepVisible(store, s2, widgets, '全文档视口帧', doc, 0, [{ from: 0, to: doc.length }], {
      docText: s2.state.doc,
    })
    const mono = monoOf(s3)
    expectSameSet(store.decorations, mono.set, '全文档视口帧 ≡ 单体')
    expectSameSet(store.atomic, mono.atomic, '全文档视口帧 ≡ 单体 · atomic')
  })

  test('[M1-15] dirty×视口：dirty 相交未建非 must-build 窗不偷建；已建窗照常重建', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = fenceDocM15()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    expect(store.windowBounds.length, '语料三窗').toBe(3)
    const bounds = [...store.windowBounds]
    const s2 = stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })
    expect(builtFlags(store), '视口帧基线：窗 0/1 已建、窗 2 未建').toEqual([true, true, false])

    // dirty 落窗 2（未建、非 must-build）：不许偷建，保持未建；滚入时按当前 specs 现建。
    const p100 = doc.indexOf('段落 100。')
    const s3 = stepVisible(store, s2, widgets, 'dirty 落未建窗 2', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s2.state.doc,
      dirty: [{ from: p100, to: p100 + '段落 100。'.length }],
    })
    expect(builtFlags(store), 'dirty 相交的未建窗不偷建').toEqual([true, true, false])

    // dirty 落窗 1（已建、must-build）：照常重建（引用换新），窗 2 仍未建。
    const code = s3.parsed.blocks.find((b) => b.kind === 'code')
    expect(code, '语料自检：代码块存在').toBeDefined()
    const before = [...store.windowBounds]
    stepVisible(store, s3, widgets, 'dirty 落已建窗 1', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s3.state.doc,
      dirty: [{ from: code!.from, to: code!.to }],
    })
    expect(builtFlags(store), '窗 2 仍未建').toEqual([true, true, false])
    expect(store.windowBounds[1] !== before[1], 'dirty 相交的已建窗必须重建——哪怕 specs 全同（M1-29 红线沿用）').toBe(true)
  })

  test('[M1-15] 变更×视口：未建变更窗随结构平移保持未建；已建窗照常重建', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    const bounds = [...store.windowBounds]
    const s2 = stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })

    // 单段变更落窗 3（未建）：窗 3 随结构平移保持未建，窗 0/1 已建保持。
    const tailFrom = doc.indexOf('尾段引用脚注')
    const doc3 = doc.slice(0, tailFrom + 4) + 'x' + doc.slice(tailFrom + 4)
    const changes3 = [ChangeSet.of({ from: tailFrom + 4, insert: 'x' }, doc.length)]
    const s3 = stepVisible(store, s2, widgets, '变更落未建窗 3', doc3, tailFrom + 5, [{ from: 0, to: bounds[0]!.to }], {
      changes: changes3,
    })
    expect(builtFlags(store), '未建变更窗不偷建：随结构平移保持未建').toEqual([true, true, false, false])

    // 单段变更落窗 0（已建）：窗 0 重建，未建窗保持未建。
    const p5 = doc3.indexOf('段落 5。')
    const doc4 = doc3.slice(0, p5 + 4) + 'y' + doc3.slice(p5 + 4)
    const changes4 = [ChangeSet.of({ from: p5 + 4, insert: 'y' }, doc3.length)]
    const s4 = stepVisible(store, s3, widgets, '变更落已建窗 0', doc4, p5 + 5, [{ from: 0, to: bounds[0]!.to }], {
      changes: changes4,
    })
    expect(builtFlags(store), '已建变更窗重建、未建窗保持未建').toEqual([true, true, false, false])

    // 滚入全文档：全部现建，输出与单体全量等价（无陈旧）。
    const s5 = stepVisible(store, s4, widgets, '全文档视口帧', doc4, 0, [{ from: 0, to: doc4.length }])
    const mono = monoOf(s5)
    expectSameSet(store.decorations, mono.set, '滚入全文档现建 · decorations')
    expectSameSet(store.atomic, mono.atomic, '滚入全文档现建 · atomic')
  })

  test('[M1-15] defSig 变化兜底：must-build 窗按当前 specs 重建、窗外退未建（滚入现建天然新鲜）', () => {
    const widgets = fakeRegistry([])
    const store = new ChunkedDecorationStore()
    const doc = seamDoc()
    const s1 = stepVisible(store, null, widgets, '初始缺省帧', doc, 0, undefined)
    const bounds = [...store.windowBounds]
    const s2 = stepVisible(store, s1, widgets, '视口帧只看窗 0', doc, 0, [{ from: 0, to: bounds[0]!.to }], {
      docText: s1.state.doc,
    })
    expect(builtFlags(store), '视口帧基线').toEqual([true, true, false, false])

    // 编辑脚注定义行（窗 2 的 gap def 行）→ fnSig 变 → fullRebuild 路径。
    const defFrom = doc.indexOf('[^f]: 脚注定义内容')
    const doc3 = doc.slice(0, defFrom + 6) + '改' + doc.slice(defFrom + 6)
    const changes3 = [ChangeSet.of({ from: defFrom + 6, insert: '改' }, doc.length)]
    const s3 = stepVisible(store, s2, widgets, 'defSig 变化帧', doc3, defFrom + 7, [{ from: 0, to: bounds[0]!.to }], {
      changes: changes3,
    })
    // 期望按批准设计订正（期望写错，不是实现让步/放宽断言）：fullRebuild 帧带视口
    // 只建 must-build（窗 0 ∪ 外扩窗 1），未建窗贡献空集且滚入现建天然新鲜——
    // 陈旧不可能外泄，故窗外无须重建。must-build 域内与单体逐点等价 + 未建域零点钉住。
    expect(builtFlags(store), '签名变化帧：must-build 重建、窗外退未建').toEqual([true, true, false, false])
    const mono = monoOf(s3)
    expectSameRange(store.decorations, mono.set, 0, bounds[1]!.to, 'defSig 兜底 · must-build 域 decorations')
    expectSameRange(store.atomic, mono.atomic, 0, bounds[1]!.to, 'defSig 兜底 · must-build 域 atomic')
    expect(countPointsBeyond(store.decorations, bounds[2]!.from), '未建窗贡献空集').toBe(0)
  })
})
