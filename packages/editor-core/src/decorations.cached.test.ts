// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import {
  buildDecorations,
  buildDecorationsCached,
  createDecorationBlockCache,
  resolveFlatSpecs,
  type BuildDecorationsInput,
  type DecorationBlockCache,
  type DecorationSpec,
} from './decorations'
import { CORPUS, fakeRegistry } from './decorations.corpora'
import { createPreviewExtension } from './index'
import { parseDocument } from './scan'
import type { BlockInfo } from '@md-studio/markdown-core'
import type { WidgetDescriptor, WidgetRegistry } from './widget-api'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** 统一构造整篇输入：与 `decorations.block.test.ts` 的 `cases()` 同一形状。 */
function inputOf(doc: string, anchor: number, widgets: WidgetRegistry): BuildDecorationsInput {
  const parsed = parseDocument(doc)
  const at = Math.max(0, Math.min(anchor, doc.length))
  return {
    doc,
    blocks: parsed.blocks,
    selection: [{ anchor: at, head: at }],
    widgets,
    tree: parsed.tree,
    references: parsed.links.references,
    definitions: parsed.links.definitions,
    footnotes: parsed.footnotes,
  }
}

interface EditStep {
  readonly label: string
  readonly doc: string
  readonly anchor: number
}

/**
 * 一组通用编辑步：插入 / 还原 / 同文复制 / 光标移动 / 删行。
 * 「还原」步与「原文」步同 doc 同 anchor，保证缓存命中；
 * 「中部插块」让插入点以下的块整体位移，走 delta 复用路径。
 */
function editSteps(doc: string): readonly EditStep[] {
  const mid = Math.max(0, doc.lastIndexOf('\n', Math.max(0, Math.floor(doc.length / 2) - 1)) + 1)
  const firstLineEnd = doc.indexOf('\n')
  const firstLine = firstLineEnd < 0 ? doc : doc.slice(0, firstLineEnd + 1)
  const inserted = '\n\n缓存探针段落 *em* 与 `code`\n'
  return [
    { label: '原文', doc, anchor: 0 },
    { label: '中部插块', doc: doc.slice(0, mid) + inserted + doc.slice(mid), anchor: 0 },
    { label: '还原（应命中位移复用）', doc, anchor: 0 },
    {
      label: '复制首块（同文双块）',
      doc: doc.slice(0, mid) + firstLine + doc.slice(mid),
      anchor: 0,
    },
    { label: '还原', doc, anchor: 0 },
    { label: '光标到文末', doc, anchor: doc.length },
    { label: '删首行', doc: firstLineEnd < 0 ? doc : doc.slice(firstLineEnd + 1), anchor: 0 },
  ]
}

function tocSpecOf(specs: readonly DecorationSpec[]) {
  return specs.find((spec): spec is Extract<DecorationSpec, { type: 'toc' }> => spec.type === 'toc')
}

describe('M0-34 步骤③：块级装饰缓存（ADR-0001 修订十七）', () => {
  test('缓存跨编辑步携带：每一步都与整篇 fresh build 逐项相等（33 语料 × 7 步）', () => {
    let totalHits = 0
    let totalMisses = 0
    for (const entry of CORPUS) {
      const widgets = fakeRegistry(entry.widgets ?? [])
      const cache = createDecorationBlockCache()
      for (const step of editSteps(entry.doc)) {
        const input = inputOf(step.doc, step.anchor, widgets)
        const fresh = buildDecorations(input)
        // A1：缓存路径返回 base 锚定平面流，对拍前解析回绝对位（与整篇逐项相等语义不变）。
        const cached = resolveFlatSpecs(buildDecorationsCached(input, cache))
        expect(cached, `${entry.name} · ${step.label}`).toEqual(fresh)
      }
      totalHits += cache.hits
      totalMisses += cache.misses
    }
    // 护栏：语料必须真的走到「命中复用」与「失效重建」两条路，否则等价断言在空集上恒真。
    expect(totalHits).toBeGreaterThan(0)
    expect(totalMisses).toBeGreaterThan(0)
  })

  test('失效探针（ADR 修订十七①）：改脚注定义 / 改链接定义，他块与 fresh 逐项相等', () => {
    const widgets = fakeRegistry([])
    // 脚注定义文本变化：seam 不消费 footnotes，缓存不许因此漂移。
    const fnDoc = '正文[^a] 与尾段[^b]\n\n[^a]: 定义 A\n\n[^b]: 定义 B\n'
    const fnCache = createDecorationBlockCache()
    const fnBase = inputOf(fnDoc, 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(fnBase, fnCache))).toEqual(buildDecorations(fnBase))
    const fnEdited = inputOf(fnDoc.replace('定义 A', '定义 A 改'), 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(fnEdited, fnCache)), '脚注定义文本').toEqual(
      buildDecorations(fnEdited),
    )
    // 编号位移（更狠的一条）：改第一段、给后面段落让编号——第二段源码不变却换了编号，
    // 它的部件走缓存复用；若有人把脚注发射挪进 seam 而忘了改键，这里立刻红。
    const twoDoc = '第一段[^b]\n\n第二段[^a]\n\n[^a]: 定义 A\n\n[^b]: 定义 B\n'
    const twoCache = createDecorationBlockCache()
    const twoBase = inputOf(twoDoc, 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(twoBase, twoCache))).toEqual(buildDecorations(twoBase))
    const twoEdited = inputOf(twoDoc.replace('第一段[^b]', '第一段[^c][^b]'), 0, widgets)
    expect(
      resolveFlatSpecs(buildDecorationsCached(twoEdited, twoCache)),
      '脚注编号位移（他块源码不变）',
    ).toEqual(buildDecorations(twoEdited))
    // 链接定义 URL 变化：定义行隐藏归 assemble 每帧重算，缓存部件里根本没有它。
    const linkDoc = '[r]: https://ref.example\n\n[see https://x.example][r]\n'
    const linkCache = createDecorationBlockCache()
    const linkBase = inputOf(linkDoc, 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(linkBase, linkCache))).toEqual(buildDecorations(linkBase))
    const linkEdited = inputOf(linkDoc.replace('ref.example', 'ref.example/v2'), 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(linkEdited, linkCache)), '链接定义 URL').toEqual(
      buildDecorations(linkEdited),
    )
  })

  test('命中计数：编辑中间一块，只重算该块，其余全部命中', () => {
    const doc = 'alpha\n\nbravo\n\ncharlie\n\ndelta\n\necho\n'
    const widgets = fakeRegistry([])
    const cache = createDecorationBlockCache()
    const blockCount = parseDocument(doc).blocks.length
    buildDecorationsCached(inputOf(doc, doc.indexOf('charlie') + 1, widgets), cache)
    const baseline = { hits: cache.hits, misses: cache.misses }
    const edited = doc.replace('charlie', 'charlie!')
    const editedInput = inputOf(edited, edited.indexOf('charlie!') + 1, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(editedInput, cache))).toEqual(
      buildDecorations(editedInput),
    )
    expect(cache.misses - baseline.misses).toBe(1)
    expect(cache.hits - baseline.hits).toBe(blockCount - 1)
  })

  test('命中计数：doc 不变、光标换块，只重算新旧活动块（38.7ms 场景的计数版）', () => {
    const doc = 'alpha\n\nbravo\n\ncharlie\n\ndelta\n\necho\n'
    const widgets = fakeRegistry([])
    const cache = createDecorationBlockCache()
    const blockCount = parseDocument(doc).blocks.length
    buildDecorationsCached(inputOf(doc, doc.indexOf('alpha') + 1, widgets), cache)
    const baseline = { hits: cache.hits, misses: cache.misses }
    const moved = inputOf(doc, doc.indexOf('echo') + 1, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(moved, cache))).toEqual(buildDecorations(moved))
    expect(cache.misses - baseline.misses).toBe(2)
    expect(cache.hits - baseline.hits).toBe(blockCount - 2)
  })

  test('TOC 不进缓存：标题与目录之间编辑，item.from 不错位（ADR 修订十七③）', () => {
    const widgets = fakeRegistry([])
    const cache = createDecorationBlockCache()
    const base = '# A\n\n正文段落\n\n[TOC]\n\n尾段\n'
    buildDecorationsCached(inputOf(base, 0, widgets), cache)
    // 标题在上、编辑在中、TOC 在下：目录项必须还指向未动的标题（from = 0）。
    // 内容指纹挡不住这条——TOC 位移了、标题没动，指纹相同而 item.from 全错。
    const between = base.replace('正文段落', '正文段落改')
    const betweenInput = inputOf(between, 0, widgets)
    const cachedBetween = resolveFlatSpecs(buildDecorationsCached(betweenInput, cache))
    expect(cachedBetween).toEqual(buildDecorations(betweenInput))
    expect(tocSpecOf(cachedBetween)?.items[0]?.from, '标题未动，目录项不得随 TOC 位移').toBe(0)
    // 编辑在标题上方：标题整体位移，目录项跟着新位置走。
    const above = `前言\n\n${base}`
    const aboveInput = inputOf(above, 0, widgets)
    const cachedAbove = resolveFlatSpecs(buildDecorationsCached(aboveInput, cache))
    expect(cachedAbove).toEqual(buildDecorations(aboveInput))
    expect(tocSpecOf(cachedAbove)?.items[0]?.from).toBe(above.indexOf('# A'))
  })

  test('⑥ 编辑无关段落：块级 widget 实例不销毁不重建（计数器断言）', async () => {
    let created = 0
    let destroyed = 0
    const descriptor: WidgetDescriptor = {
      kind: 'table',
      placement: 'block',
      create: () => {
        created += 1
        const dom = document.createElement('div')
        dom.className = 'fake-table'
        return { dom, destroy: () => void (destroyed += 1) }
      },
    }
    const registry: WidgetRegistry = new Map([[descriptor.kind, descriptor]])
    const doc = 'text\n\n| a | b |\n| - | - |\n| 1 | 2 |\n'
    const view = new EditorView({
      state: EditorState.create({
        doc,
        extensions: [createPreviewExtension({ widgets: registry })],
      }),
      parent: document.body,
    })
    const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
    await flush()
    expect(created, '初始挂载恰好一次').toBe(1)
    expect(destroyed).toBe(0)
    // 编辑表格**上方**的段落：表格整体位移。现状按 (kind, from, to, source) 复用实例，
    // 位移即换键 → 重建 + 销毁 → 本断言红；实例键去掉位置后才绿（ADR 修订十七⑥）。
    view.dispatch({ changes: { from: 0, to: 4, insert: 'text!' } })
    await flush()
    expect(created, '编辑上方文本不许重建表格 widget').toBe(1)
    expect(destroyed, '不许销毁旧实例').toBe(0)
    // 编辑表格**下方**追加：位置不变，现状就该绿，钉住不退化。
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n\n尾段\n' } })
    await flush()
    expect(created).toBe(1)
    expect(destroyed).toBe(0)
    view.destroy()
  })
})

describe('M0-36 钉②：规格对象不可变（Object.freeze 护栏）', () => {
  /**
   * specs 的不变式（QA 双轴照查）：`DecorationSpec` 自构建起不可变——缓存命中
   * `delta === 0` 时 `shiftSpecs` 原样返回缓存数组，跨帧共享的是**同一批对象**；
   * delta ≠ 0 与 miss 恒产新对象。谁在管线里原地改 spec（`spec.from = …`、
   * `marker.sourceFrom = …` 一类），冻结对象上一写即 TypeError（ESM strict mode），
   * 测试直接炸，而不是悄悄渲错。语料覆盖本票涉及的块型：列表（活动/非活动两态）、
   * 引用、行内强调/代码、脚注引用+定义、引用式链接定义、围栏代码块。
   */
  const doc = [
    '- 项目 *强调* 与 `代码`',
    '',
    '> 引用一段',
    '',
    '正文带脚注[^1]与引用链接[label]。',
    '',
    '[label]: https://example.com',
    '',
    '[^1]: 脚注定义',
    '',
    '```ts',
    'const a = 1',
    '```',
    '',
  ].join('\n')

  function deepFreeze(value: unknown): void {
    if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return
    // Int32Array（A1 的 deltas）是带元素的 buffer view，Object.freeze 会抛
    // 「Cannot freeze array buffer views with elements」；位移量的不变性由
    // 位移帧「解析位 = 旧值 + delta」等式罩住，不进冻结面。
    if (ArrayBuffer.isView(value)) return
    Object.freeze(value)
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key])
    }
  }

  test('冻结 spec 后跑缓存帧序列（命中/平移/miss 全路径）：不炸且产出与 fresh 逐帧相等', () => {
    const widgets = fakeRegistry([])
    const appended = `${doc}\n新段落 *x* 与脚注[^1]\n`
    const frames = [
      // 同块内光标移动：活动块走同键命中，共享数组跨帧复用（B 短路依赖的帧类）。
      { doc, anchor: doc.indexOf('项目') + 1 },
      { doc, anchor: doc.indexOf('项目') + 3 },
      // 跨块到引用：新旧活动块重算，旧活动块键回缓存。
      { doc, anchor: doc.indexOf('引用一段') },
      // 编辑追加：他块 delta 位移（A1 平移零拷贝，位移落在 deltas）+ 新块 miss。
      { doc: appended, anchor: appended.length },
      // 还原：回到原文，全部走 delta=0 命中——被冻结的缓存对象再次全程被读。
      { doc, anchor: 0 },
    ]

    const frozenCache = createDecorationBlockCache()
    const frozenOutputs = frames.map((frame) => {
      // A1：缓存路径返回 base 锚定平面流；冻结它连带冻结归并输出数组与元素（元素里
      // delta=0 命中的 spec 对象与缓存共享——冻结它们等于冻结缓存驻留对象，后续帧
      // 任何原地写都炸）。位移帧 delta≠0 的项经 resolveFlatSpecs/shiftOne 只读构造
      // 新对象，不写冻结体。
      const flat = buildDecorationsCached(inputOf(frame.doc, frame.anchor, widgets), frozenCache)
      deepFreeze(flat)
      return flat
    })

    // 冻结序列跑完没炸（能到这里），再对拍：全新缓存不冻结重跑，逐帧结构相等——
    // 冻结本身不改变产出，写不进去也不会被静默吞掉。
    const freshCache = createDecorationBlockCache()
    frames.forEach((frame, index) => {
      const fresh = buildDecorationsCached(inputOf(frame.doc, frame.anchor, widgets), freshCache)
      expect(fresh).toEqual(frozenOutputs[index])
    })
    // 护栏别空转：语料确实产出了 spec（序列里至少一帧非空）。
    expect(frozenOutputs.some((flat) => flat.specs.length > 0)).toBe(true)
  })
})

describe('M0-36 ①b：同引用跨帧不变式（拼键 memo 的护栏）', () => {
  /**
   * 现有用例每步都 `parseDocument`（BlockInfo 全新对象），走的一直是「字符串键」路，
   * 拼键 memo 的快路一条都碰不到。真 field 里 scan（`buildParsedIncremental`）对
   * 编辑点之前的块**原引用复用**（`scan.incremental.test.ts` 钉住的同一份契约），
   * 块对象跨帧活着。本组用 `nextBlocksLikeScan` 模拟 scan 的复用形状，把
   * 「同引用跨帧」钉进护栏：memo 落地前后这些断言必须原样绿。
   */
  function deepFreeze(value: unknown): void {
    if (value == null || typeof value !== 'object' || Object.isFrozen(value)) return
    // Int32Array（A1 的 deltas）是带元素的 buffer view，Object.freeze 会抛
    // 「Cannot freeze array buffer views with elements」；位移量的不变性由
    // 位移帧「解析位 = 旧值 + delta」等式罩住，不进冻结面。
    if (ArrayBuffer.isView(value)) return
    Object.freeze(value)
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key])
    }
  }

  /**
   * scan 契约的最小复刻（1 字符插入于 p）：`scan.ts` 的 `isBefore = child.to + 1 <
   * ch.fromB` 之前的子树原引用复用；其余子树 `{ ...block, from/to 平移 }` 新对象。
   * 被编辑子树里的块在真 scan 里是重扫的新对象，这里的浅拷贝与它同形（新引用、
   * 新坐标），对「缓存按引用走不走 memo」来说等价。
   */
  function nextBlocksLikeScan(prev: readonly BlockInfo[], p: number): BlockInfo[] {
    return prev.map((block) =>
      block.to + 1 < p
        ? block
        : { ...block, from: block.from + (block.from >= p ? 1 : 0), to: block.to + 1 },
    )
  }

  /** 与 `inputOf` 同形，但块序列由调用方给定（模拟 scan 的跨帧引用复用）。 */
  function inputWith(
    doc: string,
    parsed: ReturnType<typeof parseDocument>,
    blocks: readonly BlockInfo[],
    anchor: number,
    widgets: WidgetRegistry,
  ): BuildDecorationsInput {
    const at = Math.max(0, Math.min(anchor, doc.length))
    return {
      doc,
      blocks,
      selection: [{ anchor: at, head: at }],
      widgets,
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    }
  }

  test('钉①（逐条引用比对）：编辑点前同一批对象、之后恒新对象且恰为旧值+delta', () => {
    const widgets = fakeRegistry([])
    const doc0 = '# 甲\n\n# 乙\n\n> 引\n\n- 列表项\n\n# 丁\n'
    const parsed0 = parseDocument(doc0)
    const p = doc0.indexOf('乙')
    const doc1 = `${doc0.slice(0, p)}!${doc0.slice(p)}`
    const parsed1 = parseDocument(doc1)
    const blocks1 = nextBlocksLikeScan(parsed0.blocks, p)

    const cache = createDecorationBlockCache()
    // 光标两帧都在乙行内：编辑点前的块（甲）活动态跨帧不变——这才是能走 memo 快路的帧。
    const out1 = buildDecorationsCached(inputWith(doc0, parsed0, parsed0.blocks, p, widgets), cache)
    const in2 = inputWith(doc1, parsed1, blocks1, p + 1, widgets)
    const out2 = buildDecorationsCached(in2, cache)
    expect(resolveFlatSpecs(out2), '同引用帧与 fresh 逐项相等（正确性底座）').toEqual(
      buildDecorations(in2),
    )
    expect(out1.specs.length).toBeGreaterThan(0)

    const delta = 1
    // 编辑点前（甲）：两帧引用相同、键含动态全等 → delta=0 命中原引用直通，逐条 toBe。
    // `hide`/`mark` 不在此列：它们从不进缓存，是 assemble 每帧从缓存的行内 span
    // 重建的（（十八）① 设计，引用解析必须每帧查 references）——永远新对象。
    const cached = (spec: DecorationSpec): boolean =>
      spec.type !== 'hide' && spec.type !== 'mark'
    let beforeCount = 0
    for (let i = 0; i < out1.specs.length; i += 1) {
      const spec = out1.specs[i]!
      if (spec.to > p || !cached(spec)) continue
      expect(out2.specs[i], `out1[${i}]（${spec.type}）编辑点前须引用相同`).toBe(spec)
      expect(out2.deltas[i], `out1[${i}]（${spec.type}）编辑点前平移量为 0`).toBe(0)
      beforeCount += 1
    }
    expect(beforeCount, '编辑点前必须真的有缓存载体 spec，否则断言空转').toBeGreaterThan(0)
    // 编辑点后（引/列表项/丁）：A1 平移零拷贝——引用保持（缓存条目原样，不许原地改
    // 由冻结护栏钉住），位移逐位落在 deltas，解析位恰为旧值 + delta。`hide`/`mark`
    // 是文档级流，恒绝对位（delta 0）且位置随编辑平移，同一等式罩住。marker 的嵌套
    // sourceFrom/sourceTo 随解析平移（shiftOne 契约），内容字段（text/kind/level）原样。
    let afterCount = 0
    for (let i = 0; i < out1.specs.length; i += 1) {
      const old = out1.specs[i]!
      if (old.from < p + delta) continue
      const neu = out2.specs[i]!
      const d = out2.deltas[i]!
      expect(neu.from + d, `out1[${i}]（${old.type}）解析 from 恰为旧值 + delta`).toBe(
        old.from + delta,
      )
      expect(neu.to + d, `out1[${i}]（${old.type}）解析 to 恰为旧值 + delta`).toBe(old.to + delta)
      if (old.type === 'marker' && neu.type === 'marker') {
        expect(neu.marker.sourceFrom + d).toBe(old.marker.sourceFrom + delta)
        expect(neu.marker.sourceTo + d).toBe(old.marker.sourceTo + delta)
        expect(neu.marker.text).toBe(old.marker.text)
        expect(neu.marker.kind).toBe(old.marker.kind)
      }
      afterCount += 1
    }
    expect(afterCount, '编辑点后必须真的有 spec（marker 至少一条）').toBeGreaterThan(0)
  })

  test('钉②（同引用跨帧计数）：doc 不变、光标换块，只重算新旧活动块（真 scan 的引用形状）', () => {
    const doc = 'alpha\n\nbravo\n\ncharlie\n\ndelta\n\necho\n'
    const widgets = fakeRegistry([])
    const parsed = parseDocument(doc) // ← 只 parse 一次，两帧共用块引用
    const input = (anchor: number): BuildDecorationsInput => ({
      doc,
      blocks: parsed.blocks,
      selection: [{ anchor, head: anchor }],
      widgets,
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    })
    const cache = createDecorationBlockCache()
    const blockCount = parsed.blocks.length
    buildDecorationsCached(input(doc.indexOf('alpha') + 1), cache)
    const baseline = { hits: cache.hits, misses: cache.misses }
    const moved = input(doc.indexOf('echo') + 1)
    expect(resolveFlatSpecs(buildDecorationsCached(moved, cache))).toEqual(buildDecorations(moved))
    expect(cache.misses - baseline.misses).toBe(2)
    expect(cache.hits - baseline.hits).toBe(blockCount - 2)
  })

  test('钉③（冻结 × 同引用）：memo 快路读冻结缓存不炸、位移帧仍逐项相等', () => {
    const widgets = fakeRegistry([])
    const doc0 = '# 甲\n\n> 引\n\n# 丁\n'
    const parsed0 = parseDocument(doc0)
    const p = doc0.indexOf('引')
    const doc1 = `${doc0.slice(0, p)}!${doc0.slice(p)}`
    const parsed1 = parseDocument(doc1)
    const blocks1 = nextBlocksLikeScan(parsed0.blocks, p)
    const cache = createDecorationBlockCache()
    const in0 = inputWith(doc0, parsed0, parsed0.blocks, p, widgets)
    const out0 = buildDecorationsCached(in0, cache)
    // 冻结首帧产出（FlatSpecs 连同其 specs/deltas 数组与数组元素）：delta=0 命中的
    // spec 对象与缓存条目共享——冻结它们等于冻结缓存驻留对象。此后 memo 快路
    // （同引用重放）与位移帧（A1 平移零拷贝，位移落在 deltas，不改对象）读的全是
    // 冻结对象，任何原地写（排序、回写、复用位）立刻 TypeError。
    deepFreeze(out0)
    const out0b = buildDecorationsCached(in0, cache)
    expect(out0b).toEqual(out0)
    // `hide`/`mark` 每帧由 assemble 重建，不在此列；取首个缓存载体变体（甲的行 spec）钉同一性。
    const lineSpec = out0.specs.find((spec): spec is Extract<DecorationSpec, { type: 'line' }> => spec.type === 'line')
    expect(lineSpec, '语料里得有缓存载体的 line spec').toBeDefined()
    const lineSpecB = out0b.specs.find((spec) => spec.type === 'line')
    expect(lineSpecB, 'delta=0 重放须原样返回冻结对象').toBe(lineSpec)
    const in1 = inputWith(doc1, parsed1, blocks1, p + 1, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(in1, cache)), '位移帧与 fresh 逐项相等').toEqual(
      buildDecorations(in1),
    )
  })

  test('M1-29 b1：invalidateCodeBlocks 只失效代码块条目，其余块继续命中', () => {
    const widgets = fakeRegistry([])
    // 两个段落 + 一个围栏；光标在首段（围栏非活动、走高亮缓存路径）。
    const doc = '正文段落 *em*\n\n再一段 `c`。\n\n```js\nconst a = 1\n```\n'
    const cache = createDecorationBlockCache()
    const input = inputOf(doc, 0, widgets)
    expect(resolveFlatSpecs(buildDecorationsCached(input, cache))).toEqual(buildDecorations(input))
    expect(cache.misses).toBe(3)
    expect(cache.hits).toBe(0)

    // 语言包加载完成（syntaxReady）：高亮 spec 只影响代码块条目。
    cache.invalidateCodeBlocks()

    // 重跑同一输入：恰代码块一条 miss，两个段落条目命中。
    expect(resolveFlatSpecs(buildDecorationsCached(input, cache))).toEqual(buildDecorations(input))
    expect(cache.misses, '只有代码块条目重建').toBe(4)
    expect(cache.hits, '段落条目继续命中').toBe(2)
    // （十八）护栏同涨：块级 miss 必然伴随行内重扫。
    expect(cache.inlineMisses).toBe(4)
  })
})

describe('M1-58 ②：buildDecorationsCached 块级 spec 分流（第三参 out-param）', () => {
  const isFieldConsumed = (spec: DecorationSpec): boolean =>
    spec.type === 'blockHide' ||
    spec.type === 'toc' ||
    (spec.type === 'widget' && spec.block === true)

  test('第三参只收集 field 消费的块级 spec，顺序与整篇数组一致，主数组不受影响', () => {
    // 语料同时产出三类：front matter（blockHide，光标在文末 ⇒ 非活动）、[TOC]、带注册表的表格（块级 widget）。
    const widgets = fakeRegistry(['table'])
    const doc = '---\ntitle: "x"\n---\n\n# 标题\n\n[TOC]\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n正文\n'
    const cache = createDecorationBlockCache()
    const blockOut: DecorationSpec[] = []
    const specs = buildDecorationsCached(inputOf(doc, doc.length, widgets), cache, blockOut)

    expect(blockOut.length, '语料须产出 field 消费的块级 spec，out-param 不得为空').toBeGreaterThan(0)
    for (const spec of blockOut) {
      expect(isFieldConsumed(spec), `混入 field 不消费的 spec：${JSON.stringify(spec)}`).toBe(true)
    }
    expect(
      blockOut,
      '块级分流顺序须与整篇数组里的相对顺序逐项一致（widget 出现序号保序）',
    ).toEqual(resolveFlatSpecs(specs).filter(isFieldConsumed))
    const pristine = buildDecorationsCached(
      inputOf(doc, doc.length, widgets),
      createDecorationBlockCache(),
    )
    expect(specs, '带第三参与不带第三参的整篇产物逐项相等（零行为变化）').toEqual(pristine)
  })
})

/**
 * M1-103 极性 A（Chief 第二笔补测令 2026-11-19）：复检弃用极性的行为钉。实现面
 * `buildBlockParts` 的 `gateBare`——复检极性 `!gateKnown ∨ denied` 与写入极性
 * `denied` 有意不对称（各防一个已实证的洞，见该处长注）：
 * - 未知门帧（快照缺失/身份不符，fail-open 的 `gatedOf()=false` 不算放行）**不弃用**
 *   gated 命中——重建只会再产裸 spec 且把 gated 标洗掉＝毒化；
 * - 可信帧上门放行 ⟹ 弃用重建——别的同文块门降级时写入的裸条目由此拿到真彩条目。
 */
describe('M1-103 极性 A：gated 命中的复检弃用极性', () => {
  const doc = '```js\nlet a = 1\n```\n'

  /** 第一遍：可信帧＋门拒绝 → 条目以 gated=true 落缓存（门拒绝写入的软裸面）。 */
  function primeGatedEntry(widgets: WidgetRegistry): DecorationBlockCache {
    const cache = createDecorationBlockCache()
    const denied = {
      ...inputOf(doc, 0, widgets),
      gatedOf: () => true,
      gateKnownOf: () => true,
    } as BuildDecorationsInput
    buildDecorationsCached(denied, cache)
    expect(cache.misses, '前置：首遍必须真实重建落缓存').toBeGreaterThan(0)
    return cache
  }

  test('未知门帧（gateKnownOf=false）不弃用 gated 命中：命中消费、零重建', () => {
    const widgets = fakeRegistry([])
    const cache = primeGatedEntry(widgets)
    const baseHits = cache.hits
    const baseMisses = cache.misses
    // 未知门帧：gatedOf 的 fail-open 返 false ≠ 放行——gated 命中必须原样消费。
    const unknown = {
      ...inputOf(doc, 0, widgets),
      gatedOf: () => false,
      gateKnownOf: () => false,
    } as BuildDecorationsInput
    buildDecorationsCached(unknown, cache)
    expect(
      cache.misses,
      '未知门帧弃用 gated 命中重建＝把门拒绝写入的软裸标记洗掉（极性 A 禁止）',
    ).toBe(baseMisses)
    expect(cache.hits, 'gated 条目必须命中消费').toBe(baseHits + 1)
  })

  test('可信帧门放行：gated 命中弃用重建（门降级的同文块拿到真彩条目）', () => {
    const widgets = fakeRegistry([])
    const cache = primeGatedEntry(widgets)
    const baseMisses = cache.misses
    // 可信帧＋门放行：hit.gated && !gateBare ⟹ 弃用重建（misses +1、hits 回吐）。
    const released = {
      ...inputOf(doc, 0, widgets),
      gatedOf: () => false,
      gateKnownOf: () => true,
    } as BuildDecorationsInput
    buildDecorationsCached(released, cache)
    expect(
      cache.misses,
      '可信帧门放行必须弃用 gated 命中重建，否则门降级的块永远停在裸条目上',
    ).toBe(baseMisses + 1)
  })
})
