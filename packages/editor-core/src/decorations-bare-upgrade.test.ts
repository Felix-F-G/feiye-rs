// @vitest-environment jsdom
/**
 * M1-126 裸条目原位升级＋索引引用陈旧窗口（jsdom 行为锁，先红后绿）：
 *
 * 首版升级链（代码 9bef247）修复了「删条目等 syntaxReady 帧重算」的 perBlock=2
 * （裸集＝bareByKey 反向索引、删条目收敛 private deleteEntry、upgrade 原位升级），
 * Chief 复核判回其真缺陷窗口：**索引里的块引用只写不刷**——键串第二段是
 * from − lineStart（相对量）、第三段是内容，块整体位移后两者都不变 → 键不变、
 * 条目照常命中，而索引里 put 那刻的旧引用 from/to 已移位；升级腿
 * `codeBlockPartsOf(ctx.doc, 旧块)` 按旧坐标切新 doc → 错位色拼回活键。且条目
 * specs 是文档绝对坐标、消费端按 `lineStart − base` 平移，位移帧原位升级即使引用
 * 新鲜也会被二次平移。
 *
 * 修法（Chief 2026-11-20 两道令收敛）：①命中分支刷新索引引用（bareByKey.size > 0
 * 快退、只刷已在索引的键）；②升级前校验块引用对位——引用所指行首 ≠ 条目 base
 * （坐标系变）或键串内容段 ≠ 引用切出的文本（内容变）一律 deleteEntry 一次性重算，
 * **禁写 rebase 算术**；原位升级只在条目坐标系未变（位移量 0）时做。残量语义：
 * 位移帧该块建两遍（perBlock=2）＝设计结果，A 腿探针是纯装载窗不敲字，仍应为 0。
 *
 * 断言分账（4be4 纪律）：
 * - 真链红腿：「每块 perBlock ≤ 1」——首版缺陷（删条目等重算）修复前 perBlock=2。
 * - 判回红腿三条（修复前红，红因＝索引引用陈旧／坐标失配本身）：位移逐位相等（①）／
 *   引用失配不留永久裸（②内容臂）／不错色不留永久裸（②行为契约）。
 * - 守卫腿（修复前即绿，锁住不漂）：DOM 里 `cm-md-syn-*` class 最终在位；升级 vs
 *   「ready 后直建」逐位相等；hits/misses 护栏；clear/evict 索引同步清；降级终态
 *   出索引不再重试。
 *
 * 真链主用例走 createPreviewExtension（接线 preview.ts onSyntaxLoaded 一并覆盖）；
 * 等价性与索引一致性走 decorations 层直测（BlockInfo 引用可控，keyOfBlock 才有键）。
 *
 * 装置坑（探针实证 2026-11-20）：语言加载器经 timer 宏任务回填 spans 缓存——中途
 * 失败的用例留下的在途加载会在 afterEach 清缓存之后才 cache.set，把下一个用例的首建
 * 喂成热态（裸窗消失、前置假挂）。beforeEach 双清（syntax＋language）兜住，裸窗逐
 * 用例确定。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createPreviewExtension } from './preview'
import {
  enableDecorationBuildStats,
  getDecorationBuildStats,
} from './decoration-build-stats'
import {
  buildDecorationsCached,
  createDecorationBlockCache,
} from './decorations'
import { fakeRegistry } from './decorations.corpora'
import { clearLanguageCache, findLanguage, normalizeInfoLang } from './languages'
import { clearSyntaxCache, onSyntaxUpdate, syntaxSpans } from './syntax'
import { parseDocument } from './scan'
import type { BuildDecorationsInput, DecorationSpec } from './decorations'
import type { BlockInfo } from '@md-studio/markdown-core'
import type { WidgetRegistry } from './widget-api'

Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

if (!findLanguage('js')) throw new Error('语言表里没有 js，M0-25 的 fixture 失效')

/** 等一次「语言加载完成」通知（照 syntax.test.ts 的装置）。 */
function nextUpdate(): Promise<void> {
  return new Promise((resolve) => {
    const off = onSyntaxUpdate(() => {
      off()
      resolve()
    })
  })
}

afterEach(() => {
  clearSyntaxCache()
  clearLanguageCache()
})

beforeEach(() => {
  // 探针实证（2026-11-20）：语言加载器经 timer 宏任务回填 spans 缓存，中途失败的
  // 用例留下的在途加载会在 afterEach 清缓存之后才 cache.set，把下一个用例的首建喂成
  // 热态（裸窗消失、前置假挂）。逐用例开跑前双清，裸窗确定。
  clearSyntaxCache()
  clearLanguageCache()
})

/** decorations 层直测输入构造（照 decoration-build-stats.test.ts 的 inputOf）。 */
function inputOf(
  doc: string,
  anchor: number,
  parsed: ReturnType<typeof parseDocument>,
  widgets: WidgetRegistry,
  highlight?: BuildDecorationsInput['highlight'],
): BuildDecorationsInput {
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
    highlight,
  }
}

/**
 * 白盒读缓存条目（entries 直取）：`get` 带 hits 计数副作用且不上接口（热路径
 * 契约），护栏断言用它读会污染 hits 读数——等价性对比走这里，hits 护栏保持纯。
 */
const entryOf = (
  cache: unknown,
  key: string,
): { readonly specs: readonly DecorationSpec[]; readonly gated: boolean } | undefined =>
  (
    cache as unknown as {
      entries: Map<
        string,
        { specs: readonly DecorationSpec[]; base: number; gated: boolean }
      >
    }
  ).entries.get(key)

const hasSynMark = (specs: readonly DecorationSpec[]): boolean =>
  specs.some((s) => s.type === 'mark' && typeof s.className === 'string' && s.className.startsWith('cm-md-syn-'))

// ---------------------------------------------------------------------------
// 真链主用例（红腿）
// ---------------------------------------------------------------------------

test('M1-126 裸建→装载完成：围栏块原位升级，不进第二遍构建（修复前 perBlock=2）', async () => {
  enableDecorationBuildStats()
  const cache = createDecorationBlockCache()
  const fence = ['```js', 'let m126 = 1', '```'].join('\n')
  const doc = [fence, '光标段落', '尾段落'].join('\n\n')
  const blockIndex = parseDocument(doc).blocks.findIndex((b) => b.kind === 'code')
  expect(blockIndex, '前置：装置里必须有且围栏块是 code 块').toBeGreaterThanOrEqual(0)

  // 光标在构造时即落非代码段落：围栏块首建就是非活动（active=0），避免
  // 「活动态切换改键」的合法二次构建污染 perBlock 读数。
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: doc.indexOf('光标段落') + 1 },
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
    }),
    parent: document.body,
  })

  // 守卫腿：装载链走完后染色必须真在位（修复前走「删条目→重算」也过）。
  await vi.waitFor(
    () => {
      expect(view.dom.querySelectorAll('.cm-md-syn-keyword').length).toBeGreaterThan(0)
    },
    { timeout: 5000, interval: 10 },
  )

  // 红腿：观测窗内没有任何块被建到第二遍。修复前 onSyntaxLoaded 删裸条目、
  // syntaxReady 帧围栏块 miss 重建 → perBlock[blockIndex] = 2。
  const stats = getDecorationBuildStats()
  expect(stats).not.toBeNull()
  const maxPerBlock = Math.max(...(stats!.perBlock.length ? stats!.perBlock : [0]))
  expect(
    maxPerBlock,
    `M1-126：装载窗内每块最多建一遍（修复前围栏块 perBlock=2；实测=${JSON.stringify(stats!.perBlock)}）`,
  ).toBeLessThanOrEqual(1)

  view.destroy()
})

// ---------------------------------------------------------------------------
// decorations 层直测：等价性 + 索引一致性（BlockInfo 引用可控，keyOfBlock 才有键）
// ---------------------------------------------------------------------------

describe('upgradeBareCodeBlocks（decorations 直测）', () => {
  /** 双围栏 + 普通段落：键互不相同（内容不同），裸建腿与对照腿同 doc 同键。 */
  const doc = [
    '引子段落',
    ['```js', 'let alpha = 1', '```'].join('\n'),
    ['```js', 'const beta = 2', '```'].join('\n'),
  ].join('\n\n')

  /** 高亮通道：照 preview.ts highlightLanguage 语义复刻（认不出→[] 降级）＋真实 syntaxSpans。 */
  function makeHighlight() {
    let calls = 0
    const highlight = (lang: string, text: string) => {
      calls += 1
      const language = findLanguage(normalizeInfoLang(lang))
      if (!language) return []
      return syntaxSpans(language, text)
    }
    return { highlight, callsOf: () => calls }
  }

  test('升级后块级 specs 与「syntax ready 后直建」逐位相等，同 key 仍命中（等价性）', async () => {
    const parsedA = parseDocument(doc)
    const cacheA = createDecorationBlockCache()
    // 裸建腿带真实高亮通道：首建时 syntaxSpans 首调 null（发起加载）→ 裸条目，
    // 与真链 preview 注入 gatedHighlighter 的时序同形。
    const bare = makeHighlight()
    buildDecorationsCached(inputOf(doc, 0, parsedA, fakeRegistry([]), bare.highlight), cacheA)

    // 前置：syntax 未就绪的首建必是裸条目（无 syn mark）——红因前提。
    const codeBlocks = parsedA.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocks).toHaveLength(2)
    for (const block of codeBlocks) {
      const key = cacheA.keyOfBlock(block)
      expect(key, '裸建腿 keyMemo 必须已回写键串').not.toBeNull()
      const entry = entryOf(cacheA, key!)
      expect(entry).toBeDefined()
      expect(hasSynMark(entry!.specs), '前置：装载窗首建必须是裸条目').toBe(false)
    }

    // 语言就绪（syntaxSpans cache 已落），原位升级。
    await nextUpdate()
    // 期望订正（第二轮绿跑暴露，438c 纪律：期望写错，不是实现让步/放宽断言）：
    // 原断言「maxPerBlock ≤ 1」把用例内合法的多次构建（裸建腿＋对照腿）也算进
    // 了分母，红跑时该断言挂在 TypeError 上、语义从未被真实验证。perBlock 护栏
    // 的正确语义是**差量**：升级动作本身、升级后重跑，都不得新增任何块级构建。
    // 快照对比（stats 是全局累积态，绝对值跨用例不可比）。
    const perBlockBeforeUpgrade = getDecorationBuildStats()?.perBlock.slice() ?? []
    const { highlight, callsOf } = makeHighlight()
    cacheA.upgradeBareCodeBlocks({ doc, highlight })
    expect(callsOf(), '升级必须真调 highlight（裸集非空）').toBe(2)
    expect(
      getDecorationBuildStats()?.perBlock.slice() ?? [],
      '升级路径不进 recordDecorationBlockBuild（perBlock 逐位不动）',
    ).toEqual(perBlockBeforeUpgrade)

    // 对照腿：fresh cache、syntax 已热直建——每块首建即彩。
    // 装置订正（首轮绿跑暴露）：对照腿漏传 highlight，直建腿成了纯文本、
    // 等价性断言方向反了（升级腿 9 项 vs 对照腿 5 项）。对照腿必须与升级腿
    // 同源高亮通道——这是装置错，不是实现让步/放宽断言。
    const parsedB = parseDocument(doc)
    const cacheB = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc, 0, parsedB, fakeRegistry([]), makeHighlight().highlight), cacheB)

    // ① 同 key 逐位相等（结构面不变：升级只是尾部追加染色段，等价性论证的机读面）。
    for (const block of codeBlocks) {
      const keyA = cacheA.keyOfBlock(block)!
      const keyB = cacheB.keyOfBlock(parsedB.blocks[parsedA.blocks.indexOf(block)]!)!
      expect(keyA).toBe(keyB)
      const a = entryOf(cacheA, keyA)
      const b = entryOf(cacheB, keyB)
      expect(a).toBeDefined()
      expect(b).toBeDefined()
      expect(hasSynMark(a!.specs), '升级后同 key 条目必须含 cm-md-syn-* mark').toBe(true)
      expect(a!.specs, '升级后 specs 必须与 ready 后直建逐位相等').toEqual(b!.specs)
      expect(a!.gated).toBe(b!.gated)
    }

    // ② hits/misses 护栏：升级后重跑同一输入全命中——misses 不动、计数器不动。
    const missesBefore = cacheA.misses
    const hitsBefore = cacheA.hits
    // 基线取在重跑腿前（对照腿在升级后已合法构建过，差量只看重跑腿本身）。
    const perBlockBeforeRerun = getDecorationBuildStats()?.perBlock.slice() ?? []
    buildDecorationsCached(inputOf(doc, 0, parsedA, fakeRegistry([])), cacheA)
    expect(cacheA.misses, '升级后同输入重跑不许再 miss').toBe(missesBefore)
    expect(cacheA.hits).toBeGreaterThan(hitsBefore)
    expect(
      getDecorationBuildStats()?.perBlock.slice() ?? [],
      '重跑腿全命中零重建（perBlock 逐位不动）',
    ).toEqual(perBlockBeforeRerun)

    // ③ 索引一致性（Chief ②）：升级完成后裸集空——二次升级零 highlight 调用。
    const callsAfterFirst = callsOf()
    cacheA.upgradeBareCodeBlocks({ doc, highlight })
    expect(callsOf(), '裸集已空，二次升级必须早退（索引单源， Chief 裁定①）').toBe(callsAfterFirst)
  })

  test('纯文本降级（spans=[]）也是终态：升级完成后出索引，不再滞留重试', () => {
    // 认不出的语言：highlightLanguage 返回 []＝纯文本降级终态（高亮通道语义，
    // 非 pending）——这条条目升级一次后必须出索引，不得每批通知反复重试。
    // 裸建时 highlight 已认不出 nojs（返回 []，不发起加载），无需等通知。
    const docPlain = ['引子段落', ['```nojs', 'text only', '```'].join('\n')].join('\n\n')
    const parsed = parseDocument(docPlain)
    const cache = createDecorationBlockCache()
    const bare = makeHighlight()
    buildDecorationsCached(inputOf(docPlain, 0, parsed, fakeRegistry([]), bare.highlight), cache)
    const { highlight, callsOf } = makeHighlight()
    cache.upgradeBareCodeBlocks({ doc: docPlain, highlight })
    expect(callsOf(), '升级必须真调 highlight（裸集含降级条目）').toBe(1)
    const callsAfterFirst = callsOf()
    cache.upgradeBareCodeBlocks({ doc: docPlain, highlight })
    expect(callsOf(), '降级终态出索引后二次升级必须早退').toBe(callsAfterFirst)
  })

  test('clear() / evict() 后索引同步清空（Chief ②断言：删条目路径无漏）', () => {
    // 索引（bareByKey）是裁定①引入的裸集单源，clear/evict 同步清是 Chief 点名的
    // 断言面；升级对「条目已不在」的死键自愈（deleteEntry）在行为上不可观察，
    // 这里以白盒断言索引尺寸为主断言，行为断言（升级零 highlight 调用）防误做事。
    const bareOf = (cache: unknown) =>
      (cache as unknown as { bareByKey: Map<string, unknown> }).bareByKey
    const buildBare = () => {
      const parsed = parseDocument(doc)
      const cache = createDecorationBlockCache()
      buildDecorationsCached(inputOf(doc, 0, parsed, fakeRegistry([])), cache)
      expect(bareOf(cache).size, '前置：裸建后索引必须收着裸条目').toBeGreaterThan(0)
      return { parsed, cache }
    }

    // clear() 后：索引空。
    const a = buildBare()
    a.cache.clear()
    expect(bareOf(a.cache).size, 'clear() 后裸集必须为空').toBe(0)
    const { highlight, callsOf } = makeHighlight()
    a.cache.upgradeBareCodeBlocks({ doc, highlight })
    expect(callsOf(), 'clear() 后升级必须零动作').toBe(0)

    // evict() 后：同断言（删条目路径收敛 deleteEntry，索引在那一点同步清）。
    const b = buildBare()
    ;(b.cache as unknown as { evict: (cap: number) => void }).evict(0)
    expect(bareOf(b.cache).size, 'evict() 后裸集必须为空').toBe(0)
    b.cache.upgradeBareCodeBlocks({ doc, highlight })
    expect(callsOf(), 'evict() 后升级必须零动作').toBe(0)
  })

  // -------------------------------------------------------------------------
  // 判回修复（Chief 2026-11-20 复核令①②③＋两道令收敛）：索引里的块引用只写不刷，
  // 块整体位移后键串（相对量＋内容）不变、条目照常命中，但旧引用 from/to 已移位——
  // 升级腿按旧坐标切新 doc → 错位色拼回活键；且位移帧原位升级本身会被消费端
  // delta 二次平移。修法：①命中帧刷新索引引用；②升级前校验对位，失配一律
  // deleteEntry（条目＋索引同点清），禁写 rebase 算术。红测三条先行，修复前必须红。
  // -------------------------------------------------------------------------

  const bareIndexOf = (cache: unknown) =>
    (cache as unknown as { bareByKey: Map<string, BlockInfo> }).bareByKey
  const baseOf = (cache: unknown, key: string): number | undefined =>
    (cache as unknown as { entries: Map<string, { base: number }> }).entries.get(key)?.base

  test('块整体位移后升级：命中刷新索引引用，坐标变 deleteEntry 重算、逐位等于直建（修复①②）', async () => {
    // 位移装置：块上方插一行 → 块整体下移。键串第二段是 from − lineStart（相对
    // 量）、第三段是内容，整体平移两者都不变 → 键串不变、条目照常命中；索引里
    // put 那刻的块引用不刷新的话 from/to 已移位（修复前的缺陷窗口）。
    const insertion = '新增行\n\n'
    const doc2 = insertion + doc
    expect(doc2.length).toBe(doc.length + insertion.length)

    // 裸建腿：syntax 未就绪首建 → 裸条目入索引（引用＝第一帧块对象）。
    const parsed1 = parseDocument(doc)
    const cache = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc, 0, parsed1, fakeRegistry([]), makeHighlight().highlight), cache)
    const codeBlocks1 = parsed1.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocks1).toHaveLength(2)
    for (const block of codeBlocks1) {
      const key = cache.keyOfBlock(block)!
      expect(bareIndexOf(cache).get(key), '前置：裸建后索引必须收着第一帧块引用').toBe(block)
    }

    // 位移帧：新块引用、键串不变 → 命中。修复①在此把索引引用刷新为当前块。
    const parsed2 = parseDocument(doc2)
    buildDecorationsCached(inputOf(doc2, 0, parsed2, fakeRegistry([]), makeHighlight().highlight), cache)
    const codeBlocks2 = parsed2.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocks2).toHaveLength(2)
    for (let i = 0; i < codeBlocks2.length; i++) {
      const key = cache.keyOfBlock(codeBlocks2[i]!)!
      expect(key, '整体位移后键串必须不变（命中前提）').toBe(cache.keyOfBlock(codeBlocks1[i]!)!)
      expect(
        bareIndexOf(cache).get(key),
        '修复①：命中必须刷新索引引用到当前块（修复前滞留第一帧旧引用）',
      ).toBe(codeBlocks2[i])
    }

    // 就绪通知 → 升级：条目 base 是第一帧行首 ≠ 位移后行首 → 坐标系已变，按 Chief
    // 两道令不原位升级：deleteEntry 一次性重算（禁 rebase 算术），也不消费 highlight。
    await nextUpdate()
    const { highlight, callsOf } = makeHighlight()
    cache.upgradeBareCodeBlocks({ doc: doc2, highlight })
    for (let i = 0; i < codeBlocks2.length; i++) {
      const key = cache.keyOfBlock(codeBlocks2[i]!)!
      expect(
        entryOf(cache, key),
        '坐标系已变（条目 base 是第一帧行首）：升级不得原位写彩条目（消费端 delta 会二次平移）',
      ).toBeUndefined()
      expect(
        bareIndexOf(cache).has(key),
        'deleteEntry 必须同步出索引（单源，不留无主裸键）',
      ).toBe(false)
    }
    expect(callsOf(), '升级腿校验失配即弃，不消费 highlight').toBe(0)

    // 下一帧 miss 重算：specs／base 与「就绪后直建」逐位相等——错位色的最终防线。
    // 对照腿块映射用 filter（parsed1→parsedB 直接 indexOf 会因插入块索引漂移取错块）。
    const parsedB = parseDocument(doc2)
    const cacheB = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc2, 0, parsedB, fakeRegistry([]), makeHighlight().highlight), cacheB)
    const codeBlocksB = parsedB.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocksB).toHaveLength(2)
    buildDecorationsCached(inputOf(doc2, 0, parsed2, fakeRegistry([]), makeHighlight().highlight), cache)
    for (let i = 0; i < codeBlocksB.length; i++) {
      const key = cache.keyOfBlock(codeBlocks2[i]!)!
      const keyB = cacheB.keyOfBlock(codeBlocksB[i]!)!
      expect(keyB, '重算帧与直建腿键串必须一致').toBe(key)
      const a = entryOf(cache, key)
      const b = entryOf(cacheB, keyB)
      expect(a).toBeDefined()
      expect(b).toBeDefined()
      expect(hasSynMark(a!.specs), '重算后必须含 cm-md-syn-*（不错色）').toBe(true)
      expect(a!.specs, '重算 specs 必须与就绪后直建逐位相等').toEqual(b!.specs)
      expect(
        baseOf(cache, key),
        '重算 base 必须落当前坐标系（消费端 delta=0，无二次平移）',
      ).toBe(baseOf(cacheB, keyB))
    }
  })

  test('引用对位校验（修复②）：引用切不出键串内容段 → deleteEntry，不停永久裸态', async () => {
    const parsed = parseDocument(doc)
    const cache = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc, 0, parsed, fakeRegistry([]), makeHighlight().highlight), cache)
    const block1 = parsed.blocks.find((b) => b.kind === 'code')!
    const key = cache.keyOfBlock(block1)!
    expect(bareIndexOf(cache).get(key), '前置：裸条目必须在索引里').toBe(block1)

    // 白盒模拟「引用陈旧到切不出键串内容段」：引用指向块间空行（零长文本段）。
    // 修复前 upgrade 按空内容走 [] 降级分支，把裸条目原样 put 回、只出索引——
    // 条目从此「无 syn mark 又不在索引」＝永久裸态，正是本票要消灭的东西。
    const blank = doc.indexOf('\n\n') + 1
    expect(doc.slice(blank, blank)).toBe('')
    bareIndexOf(cache).set(key, { ...block1, from: blank, to: blank })

    await nextUpdate()
    cache.upgradeBareCodeBlocks({ doc, highlight: makeHighlight().highlight })

    const entry = entryOf(cache, key)
    expect(
      entry === undefined || hasSynMark(entry.specs),
      '契约（Chief ③b）：引用对不上时要么升级成彩、要么条目被删后重建，不得滞留裸态',
    ).toBe(true)
    expect(
      entry,
      '零长引用无可升级面，正确处置是 deleteEntry（条目与索引一起删，下一帧 miss 重建）',
    ).toBeUndefined()
    expect(bareIndexOf(cache).size, '删除必须同步清索引（deleteEntry 单源）').toBe(0)
  })

  test('位移＋就绪（无命中帧）：升级不出错色、不留永久裸（Chief ③）', async () => {
    // 与上一条的差异：插字后**不过构建帧**——索引引用保持 put 那刻的旧坐标，就绪
    // 通知直接到。无论升级腿走哪条失配路（内容对不上／坐标系变），终态契约只有两种
    // 合法形态：条目被删（下一帧 miss 重算），或滞留条目与直建逐位相等的彩条目。
    const insertion = '新增行\n\n'
    const doc2 = insertion + doc
    const parsed1 = parseDocument(doc)
    const cache = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc, 0, parsed1, fakeRegistry([]), makeHighlight().highlight), cache)
    const codeBlocks1 = parsed1.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocks1).toHaveLength(2)
    const keys1 = codeBlocks1.map((b) => cache.keyOfBlock(b)!)
    expect(bareIndexOf(cache).size, '前置：两条裸条目都在索引里').toBe(2)

    await nextUpdate()
    cache.upgradeBareCodeBlocks({ doc: doc2, highlight: makeHighlight().highlight })

    // 不留永久裸：本装置语言已就绪，升级要么成彩要么删——索引必须空（pending 键
    // 除外，本装置没有）。
    expect(bareIndexOf(cache).size, '升级后索引必须空（不留永久裸）').toBe(0)

    // 不错色：每个键的条目要么已删（deleteEntry，下一帧重算），要么与直建逐位相等。
    const parsedB = parseDocument(doc2)
    const cacheB = createDecorationBlockCache()
    buildDecorationsCached(inputOf(doc2, 0, parsedB, fakeRegistry([]), makeHighlight().highlight), cacheB)
    const codeBlocksB = parsedB.blocks.filter((b) => b.kind === 'code')
    expect(codeBlocksB).toHaveLength(2)
    for (let i = 0; i < codeBlocksB.length; i++) {
      const entry = entryOf(cache, keys1[i]!)
      if (entry === undefined) continue // deleteEntry 路径：合法终态
      const b = entryOf(cacheB, cacheB.keyOfBlock(codeBlocksB[i]!)!)
      expect(b).toBeDefined()
      expect(
        entry.specs,
        '不错色：滞留条目必须与直建逐位相等（修复前是旧坐标切新 doc 的错位彩）',
      ).toEqual(b!.specs)
      expect(hasSynMark(entry.specs), '滞留条目必须是彩条目，不是裸壳').toBe(true)
    }
  })
})
