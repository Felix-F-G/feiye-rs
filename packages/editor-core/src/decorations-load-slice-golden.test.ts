/**
 * M1-103 甲案 golden（Chief 令②，2026-11-19：「排空终态 ≡ 整篇 buildDecorations 逐项
 * 相等」）。视图层在 jsdom 里受视口封顶（探针实证，见 preview-load-slicing.test.ts
 * 头注），整篇对拍落在 decorations 层：切片缝 `buildDecorationsSlice` 按装载帧的
 * 窗口序列分窗拼接（首窗 `docStreams:true`，余窗 false——文档级流整篇一次），与整篇
 * `buildDecorationsCached` 在 `resolveFlatSpecs` 后逐项 toEqual；StateField 消费的
 * 块级 spec（blockOut，已解析为绝对位）三片拼接与全量逐项相等。
 *
 * fixture 刻意把切口钉在列表块上：跨块输入（列表松紧/引用发射权）必须来自**全量**
 * input 预计算的 ctx 且跨片复用（十七②硬约束），切片面收窄不得改变松紧判定——
 * 窗口边界两侧各压一个列表/围栏邻域就是这条约束的对拍面。
 *
 * 本文件 import 甲案新缝 `buildDecorationsSlice`，只在实现后的树上可运行；红证据
 * 由 preview-load-slicing.test.ts 在「实现前提交」的 detached worktree 承担（该文件
 * 不 import 任何新面）——两文件分工是让红跑可收集，不是豁免对拍。
 */
import { describe, expect, test } from 'vitest'
import {
  blockDecorationContext,
  buildDecorationsCached,
  buildDecorationsSlice,
  createDecorationBlockCache,
  resolveFlatSpecs,
  type BuildDecorationsInput,
  type DecorationSpec,
} from './decorations'
import { parseDocument } from './scan'

/** 覆盖文档级流（引用/脚注定义）＋松列表＋引用块＋围栏的 golden 文档。 */
function goldenDoc(blocks: number): string {
  const parts = [
    '[ref]: https://example.com "示例"',
    '',
    '正文含 [引用链接][ref] 与脚注[^1]。',
    '',
    '[^1]: 脚注定义内容。',
    '',
  ]
  for (let i = 1; i <= blocks; i++) {
    parts.push(`## 第 ${i} 块`, '', `段落 ${i}，**强调** 与 \`码\` 与 [链][ref]。`, '')
    if (i % 3 === 0) parts.push('- 项目 A', '- 项目 B', '', '  续行让列表变宽松。', '')
    if (i % 7 === 0) parts.push('> 引用行', '')
    if (i % 11 === 0) parts.push('```js', `console.log(${i})`, '```', '')
  }
  return parts.join('\n')
}

describe('M1-103 甲：切片拼接终态 ≡ 整篇构建（golden）', () => {
  test('分窗拼接（首窗 docStreams，余窗跳过）与整篇 buildDecorationsCached 逐项相等', () => {
    const doc = goldenDoc(240)
    const parsed = parseDocument(doc)
    const input: BuildDecorationsInput = {
      doc,
      blocks: parsed.blocks,
      selection: [],
      widgets: new Map(),
      tree: parsed.tree,
      references: parsed.links.references,
      definitions: parsed.links.definitions,
      footnotes: parsed.footnotes,
    }
    const ctx = blockDecorationContext(input)
    const fullCache = createDecorationBlockCache()
    const fullOut: DecorationSpec[] = []
    const full = buildDecorationsCached(input, fullCache, fullOut)

    // 切口钉在列表块上（跨块输入面跨边界），窗口序列与排空引擎一致：首窗 + 两余窗。
    const listFrom = (from: number): number => {
      for (let i = from; i < parsed.blocks.length; i += 1) {
        if (parsed.blocks[i]?.kind === 'list') return i
      }
      throw new Error('golden fixture 漂移：找不到列表块，切口钉不上去')
    }
    const cut1 = listFrom(Math.floor(parsed.blocks.length / 3))
    const cut2 = listFrom((2 * parsed.blocks.length) / 3)
    expect(cut1, '切口必须落在文档中段（防 0=0 假绿）').toBeGreaterThan(0)
    expect(cut2, '两切口必须隔开（防 0=0 假绿）').toBeGreaterThan(cut1 + 1)
    const bounds: Array<[number, number]> = [
      [0, cut1],
      [cut1, cut2],
      [cut2, parsed.blocks.length],
    ]
    const sliceCache = createDecorationBlockCache()
    const results = bounds.map(([from, to], index) => {
      const blockOut: DecorationSpec[] = []
      return {
        blockOut,
        flat: buildDecorationsSlice(input, sliceCache, blockOut, ctx, from, to, index === 0),
      }
    })
    const merged = results.flatMap((result) => [...resolveFlatSpecs(result.flat)])

    // 前置面：两侧都不是空流（防 0=0 假绿）。
    expect(full.specs.length, '整篇流非空').toBeGreaterThan(0)
    expect(merged.length, '切片拼接流非空').toBeGreaterThan(0)
    // ① 行内/块级混合流：逐项且顺序相等（拼接序 = 文档序，与整篇 k 路归并一致）。
    expect(merged).toEqual([...resolveFlatSpecs(full)])
    // ② StateField 消费的块级 spec（绝对位）三片拼接 ≡ 全量。
    expect(
      results.flatMap((result) => result.blockOut),
      '块级 spec 三片拼接 ≡ 全量 blockOut',
    ).toEqual(fullOut)
    // ③ 构建面守卫：切片路径与全量路径构建同一组键（同文块共享键，misses=去重键数）。
    expect(sliceCache.misses, '切片路径构建面 ≡ 全量构建面').toBe(fullCache.misses)
    // ④ 行内与块级同票重算的护栏惯例：两计数同涨（（十八）①）。
    expect(sliceCache.inlineMisses).toBe(sliceCache.misses)
    expect(fullCache.inlineMisses).toBe(fullCache.misses)
  })
})
