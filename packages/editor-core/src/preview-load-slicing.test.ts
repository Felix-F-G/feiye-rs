// @vitest-environment jsdom
/**
 * M1-103 甲案：装载帧构建切片（红测先行，红因＝AssertionError，非编译错）。
 *
 * 病根（笔A/笔A2 分解探针，HEAD `80b8aca`/`92de110`）：装载帧 `field.create`（preview.ts
 * StateField create → blockFieldOf，prev=null）全量 parse＋全量 buildDecorationsCached
 * 同帧同步跑完，build 段 O(块数)（致密形状 163–218ms@5000）。
 *
 * 甲案语义（Chief 2026-11-19 预算令）：
 *   - 阈值：块数 <600（或预测装载 ≤50ms）不切片，同步全量，行为与今日逐字节一致；
 *   - 装载帧 parse 照旧全量（地板，甲不解决，票面既定）；构建按 8ms/帧预算切块；
 *   - 未建块短暂纯文本、滚到/排空即补色（票面甲案前置②，J1 变色帧 ≤2 且无闪白判）；
 *   - 切片三守则：视口块让位 must-build、docLength 身份、效果不进 history
 *     （chunk 事务零变更，undo 天然不入）。
 *
 * 量测面换装（Chief 2026-11-19 拍板）：原 R1 断言「facet 装饰条数 < 排空后条数」，
 * 探针实证 jsdom 无布局 → `view.visibleRanges` 恒 `{from:0,to:323}` → facet 计数受
 * 视口封顶（720/1200/5000 档 initial==drained==403，breakdown #0:0 #1:403），装置
 * 结构性盲区——**期望写错（装置红），非实现让步**。排空进度改读构建侧
 * `blockCache.misses`（观测面只用现有 M1-76 注入位，不加测试钩子）；渲染面由两条
 * 守卫＋golden 文件承担：
 *   - 本文件：首视口装饰快照排空前后逐项相等（排空不扰动已上彩面）＋doc 逐字节不变；
 *   - decorations-load-slice-golden.test.ts：切片拼接终态 ≡ 整篇 buildDecorationsCached
 *     逐项相等（golden 需 import 甲案新缝 buildDecorationsSlice，本文件刻意不 import
 *     任何新面，保证在「实现前提交」的 detached worktree 里可收集、可取得断言级真红）。
 *
 * 本文件红测面（对齐 438c：断言 doc 形状与渲染结果，不只断言抛/不抛）：
 *   R1（红）  ≥600 块：装载帧只建头部子片，排空帧补齐余块 → `misses` 跨帧增量；
 *             修复前（装载帧全量构建，一次性建完全部块）两数相等 → 断言失败即红。
 *   R2（守卫）<600 块：阈值以下零行为变化——挂载即全量（misses>0）、排空零增量、
 *             渲染快照不变（120/300 档不退化）。
 *   G1（守卫）切片档键入每键命中不塌坑：命中消费必须标记 built（builtBlocks 缝②），
 *             平移块被误 defer 时 hits 塌至邻域量级（探针实测退化态 767→36）。
 *   G2（守卫）rebase 帧编辑块不晚一帧：编辑块当帧渲染，不得 defer 交排空（builtBlocks
 *             缝①的渲染面证据，探针实测大文档码块逐键闪源码即此形态）。
 *             G1/G2 只用公共面（createPreviewExtension＋blockCache 注入缝），不 import
 *             甲案新缝——在实现前树上同样可收集可运行（守卫绿不掩 R1 红，两不相扰）。
 *
 * fixture 形状对齐 QA 首次装载读数装置（2026-11-19 群报）：每块 = `## 第 N 块` +
 * 一行说明，每 10 块追加 3 行 js 围栏（720 块档 72 个围栏，刻意压在 M1-98 已知
 * 4096 不收敛边界以内）。跨装置绝对时长不可比，本文件只断言形状与等值，不断言时长。
 */
import { Compartment, EditorState, type StateField } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  enableDecorationBuildStats,
  getDecorationBuildStats,
  resetDecorationBuildStats,
} from './decoration-build-stats'
import { createDecorationBlockCache, type DecorationBlockCache } from './decorations'
import { clearLanguageCache } from './languages'
import { createPreviewExtension } from './preview'
import { parseMarkdownTree, scanBlocks } from './scan'
import { clearSyntaxCache } from './syntax'

// M1-121 红测装置：真载语言计数器（syntax.viewport-gate.test.ts 同款 vi.hoisted
// 单例；透传包装不改变 loadLanguage 行为，本文件既有用例零影响）。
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

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现
//（同 decorations-blockcache-default.test.ts:23 的装置补丁）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** QA 装置同形 fixture：标题块＋说明行，每 10 块一个 3 行 js 围栏。 */
function fixtureDoc(blocks: number): string {
  const parts: string[] = []
  for (let i = 1; i <= blocks; i++) {
    parts.push(`## 第 ${i} 块`, '', `段落文本 ${i}，含 **强调** 与 \`行内码\`。`, '')
    if (i % 10 === 0) parts.push('```js', `console.log(${i})`, '```', '')
  }
  return parts.join('\n')
}

/** typing-cost 探针同形文档（G1 复刻装置）：标题＋段落＋双条目列表。 */
function genBlocks(groups: number): string {
  const lines: string[] = []
  for (let i = 0; i < groups; i++) {
    lines.push(`## 段落标题 ${i}`, '', `段落 ${i} 的正文，含 *强调* 与 \`code\`。`, '', `- 条目 ${i}-1`, `- 条目 ${i}-2`, '')
  }
  return lines.join('\n')
}

/** typing-cost 同序 8 键（G1）：插字×2、换行拆块、插字、退格还原、光标移位、插字。 */
const TYPING_SEQUENCE = [
  { type: 'insert', text: '键' },
  { type: 'insert', text: '入' },
  { type: 'insert', text: '\n' },
  { type: 'insert', text: 'w' },
  { type: 'delete' },
  { type: 'move', to: 'docStart' },
  { type: 'move', to: 'editPoint' },
  { type: 'insert', text: 'z' },
] as const

/** jsdom 缺 rAF 时落 setTimeout，调度面与产品缺省一致（不注入、走公开缺省路径）。 */
function nextFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()))
  }
  return new Promise((resolve) => setTimeout(resolve, 0))
}

async function settle(frames = 30): Promise<void> {
  for (let i = 0; i < frames; i++) await nextFrame()
}

function mount(doc: string, blockCache?: DecorationBlockCache): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache })],
    }),
    parent: document.body,
  })
}

/** facet 全量装饰条数（field 块级 + plugin 行内，与消费序无关，只数形状）。 */
function facetRanges(view: EditorView): number {
  let n = 0
  for (const entry of view.state.facet(EditorView.decorations)) {
    const set = typeof entry === 'function' ? entry(view) : entry
    n += set.size
  }
  return n
}

type DecoRow = {
  from: number
  to: number
  side: number
  block: boolean
  widget: string | null
  spec: unknown
}

/**
 * M1-116 读数面：从扩展数组里取 StateField 定义（带 init 的项，QA v4b 装置同法），
 * 读 field 值的 spec 流。行内上标（脚注 sup）的装饰归 plugin 行内面，那条面按视口
 * 窗建装饰（store.update 的 visible），jsdom 视口钉在文首——尾块 spec 永不进
 * facet，facet 上数 ref 恒 0 是窗语义不是排空缺失；spec 流是排空的直接产物，作
 * 「尾部块已建且带引用上标」的读数面。
 */
function fieldSpecsOf(view: EditorView, ext: unknown): readonly unknown[] {
  const fieldDef = (Array.isArray(ext) ? ext : [ext]).find(
    (x) => typeof (x as { init?: unknown }).init === 'function',
  ) as unknown as StateField<{ specs?: readonly unknown[] }>
  return view.state.field(fieldDef, false)?.specs ?? []
}

/** 首视口装饰快照：全 facet 逐条 (from,to,side,block,widget 构造名,spec)，供排空前后对拍。 */
function snapshotDecorations(view: EditorView): DecoRow[] {
  const rows: DecoRow[] = []
  for (const entry of view.state.facet(EditorView.decorations)) {
    const set = typeof entry === 'function' ? entry(view) : entry
    const cursor = set.iter()
    while (cursor.value) {
      const deco = cursor.value
      // CM6 的 Decoration 实例类型不暴露 side/block/widget（在未导出子类上），
      // 统一从创建时带回的 spec 读，语义等同。
      const spec = deco.spec as {
        side?: number
        block?: boolean
        widget?: { constructor: { name: string } }
      }
      rows.push({
        from: cursor.from,
        to: cursor.to,
        side: spec.side ?? 0,
        block: spec.block ?? false,
        widget: spec.widget ? spec.widget.constructor.name : null,
        spec: deco.spec,
      })
      cursor.next()
    }
  }
  return rows
}

/**
 * 排空只增不改（M1-121 面1 口径，Chief 2026-11-20 拍板改形）：drained 的位置五元组
 * 集（from,to,side,block,widget 构造名）必须是 mount 帧快照的逐项超集。spec 内容
 * 不比——syntaxReady 轮裸→彩升级是设计内（同位置 spec 换新），守卫面是
 * 「排空不缩面、不挪位、不删已上彩装饰」。
 */
function drainedSupersetOf(initial: DecoRow[], drained: DecoRow[], label: string): void {
  const key = (r: DecoRow) => `${r.from}:${r.to}:${r.side}:${r.block}:${r.widget}`
  const drainedKeys = new Set(drained.map(key))
  for (const row of initial) {
    expect(
      drainedKeys.has(key(row)),
      `${label}：排空删改了已上彩装饰 ${key(row)}`,
    ).toBe(true)
  }
}

/** settle 后首视口建齐（M1-121 面1 守卫）：视口交叠的每个块至少有一条装饰与其相交
 * （端点相切算相交——line 类装饰是点装饰，from==to==行首＝块首，严格内含判定会漏）。 */
function viewportCoverageOf(view: EditorView, label: string): void {
  const doc = view.state.doc.toString()
  const rows = snapshotDecorations(view)
  let covered = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (!view.visibleRanges.some((r) => block.from <= r.to && block.to >= r.from)) continue
    covered += 1
    const hit = rows.some((row) => row.from <= block.to && row.to >= block.from)
    expect(
      hit,
      `${label}：视口交叠块（${doc.slice(block.from, block.from + 16)}…）无任何装饰覆盖——首视口未建齐`,
    ).toBe(true)
  }
  expect(covered, '装置失效：视口交叠块数为 0，覆盖判据失锚').toBeGreaterThan(0)
}

/**
 * 视口内在途段（块序口径）：pendingBlocks 段是块序区间（M1-103 fix① 口径，
 * blockPendingAt(blockIndex) 同源），与 visibleRanges（字符）比对必须先换成
 * 块序号——对 scanBlocks 序号出的视口交叠块序集合，段内任一块序命中即算在途。
 */
function pendingInViewportOf(
  view: EditorView,
  segs: readonly { from: number; to: number }[],
): { from: number; to: number }[] {
  const doc = view.state.doc.toString()
  const ranges = view.visibleRanges
  const viewportBlocks = new Set<number>()
  let i = 0
  for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
    if (ranges.some((r) => block.from <= r.to && block.to >= r.from)) viewportBlocks.add(i)
    i += 1
  }
  return segs.filter((seg) => {
    for (let b = seg.from; b < seg.to; b++) if (viewportBlocks.has(b)) return true
    return false
  })
}

describe('M1-103 甲：装载帧构建切片（≥600 块启用）', () => {
  test('R1（红）：≥600 块装载帧只建头部子片（misses 跨帧增量）；排空零变更且渲染面不变', async () => {
    const doc = fixtureDoc(720) // 720 标题 + 720 段落 + 72 围栏 = 1512 块（探针同数）
    const cache = createDecorationBlockCache()
    const view = mount(doc, cache)
    const missesMount = cache.misses
    const initialCount = facetRanges(view)
    const initialRows = snapshotDecorations(view)
    expect(
      initialCount,
      '首视口（文档头）随头部片即时上彩，不得空白到排空才见色',
    ).toBeGreaterThan(0)
    await settle()
    // ① 红腿（构建侧）：装载帧只建头部子片，排空帧补齐余块。
    //    修复前（装载帧全量构建）：挂载一次建完全部 1512 块，排空零增量 → 两数相等即红。
    expect(
      cache.misses,
      `装载帧切片未生效：挂载时 misses=${missesMount}，排空后=${cache.misses}——当前实现装载帧全量构建，两数相等即红（探针实测修复后 256→1512）`,
    ).toBeGreaterThan(missesMount)
    // ② 守则③：排空事务零变更（doc 逐字节不变，效果不进 history 的前置面）。
    expect(view.state.doc.toString()).toBe(doc)
    // ③ 渲染面守卫（M1-121 面1 口径改形，Chief 2026-11-20 拍板）：排空只增不改——
    //    drained 是 mount 帧快照的逐项超集（spec 内容允许 ready 轮裸→彩升级），
    //    条数不减；旧「逐项相等」判据与面1 排空语义（视口窗补齐＋ready 升级）冲突退役。
    drainedSupersetOf(initialRows, snapshotDecorations(view), 'R1')
    expect(facetRanges(view), '排空后首视口装饰条数不减（只增不改）').toBeGreaterThanOrEqual(
      initialCount,
    )
    // ④ settle 后首视口建齐：视口交叠块全部有装饰覆盖（面1 首建窗＝光标邻域 ±8 块
    //    恰盖 jsdom 视口；此守卫防未来窗语义变化致视口裸——首建窗若不再盖视口即红）。
    viewportCoverageOf(view, 'R1 settle 后')
    view.destroy()
  })

  test('R2（守卫）：<600 块不切片：挂载即全量、排空零增量、渲染面不变（120/300 档不退化）', async () => {
    // fixtureDoc(120) = 252 块；fixtureDoc(260) = 546 块（含围栏），均压在 600 阈值下。
    for (const blocks of [120, 260]) {
      const doc = fixtureDoc(blocks)
      const cache = createDecorationBlockCache()
      const view = mount(doc, cache)
      const missesMount = cache.misses
      const initialCount = facetRanges(view)
      const initialRows = snapshotDecorations(view)
      expect(missesMount, `${blocks} 块档：阈值下挂载即全量构建`).toBeGreaterThan(0)
      expect(initialCount, `${blocks} 块档：阈值下挂载即全量上彩`).toBeGreaterThan(0)
      await settle()
      expect(
        cache.misses,
        `${blocks} 块档：阈值下零行为变化——排空不得追加构建`,
      ).toBe(missesMount)
      expect(view.state.doc.toString()).toBe(doc)
      expect(snapshotDecorations(view), `${blocks} 块档：渲染快照排空前后不变`).toEqual(
        initialRows,
      )
      expect(facetRanges(view)).toBe(initialCount)
      view.destroy()
    }
  })

  test('G1（守卫）：切片档键入每键命中不塌坑（命中消费必须标记 built）', () => {
    // 装置同 typing-cost 探针（重建复刻）：genBlocks 编辑点钉第 5 组（已建头部片内），
    // 同序 8 键（插字×2／换行拆块／插字／退格还原／光标移位／插字）。每键 Δhits：
    // 正常态平移键同形全部命中已建块（终版实测 767/键，波动 ≤0.3%）；退化态（命中
    // 消费不标记 built → shift 块新引用被误 defer）hits 塌至邻域量级 36（≈4.7%）。
    // 判别面取首键一半：两端实测 99.9% vs 4.7%，1/2 位于两态正中，余量充分。
    const doc = genBlocks(1100) // ≈5500 块，切片档
    const cache = createDecorationBlockCache()
    const view = mount(doc, cache)
    try {
      expect(cache.misses, '缓存缝守卫：注入缓存必须真被消费').toBeGreaterThan(0)
      let cursor = doc.indexOf('段落 5 的正文') + 3
      let returnTo = cursor
      const hitsByKey: number[] = []
      for (const step of TYPING_SEQUENCE) {
        const before = cache.hits
        if (step.type === 'insert') {
          view.dispatch({ changes: { from: cursor, insert: step.text }, selection: { anchor: cursor + step.text.length } })
          cursor += step.text.length
        } else if (step.type === 'delete') {
          view.dispatch({ changes: { from: cursor - 1, to: cursor }, selection: { anchor: cursor - 1 } })
          cursor -= 1
        } else if (step.to === 'docStart') {
          returnTo = cursor
          view.dispatch({ selection: { anchor: 0 } })
          cursor = 0
        } else {
          view.dispatch({ selection: { anchor: returnTo } })
          cursor = returnTo
        }
        hitsByKey.push(cache.hits - before)
      }
      const first = hitsByKey[0]
      expect(first, '首键命中面非空（shift 平移键应命中全部已建块）').toBeGreaterThan(0)
      for (const [i, hits] of hitsByKey.entries()) {
        expect(
          hits,
          `第 ${i + 1} 键命中塌坑：命中消费未标记 built，平移块被误 defer（探针实测退化态 767→36，正常态 ≥ 首键 99.9%）`,
        ).toBeGreaterThanOrEqual(Math.floor(first / 2))
      }
    } finally {
      view.destroy()
    }
  }, 30_000)

  test('G2（守卫）：编辑块不晚一帧（光标移开当帧行内面上齐，不 defer 交排空）', async () => {
    const doc = fixtureDoc(720) // 1512 块，切片档
    const cache = createDecorationBlockCache()
    const view = mount(doc, cache)
    try {
      await settle()
      // 编辑点钉首视口已建块（第 1 块段落句尾）；插入自带 **…** 的新强调文本。
      const at = doc.indexOf('`行内码`。') + '`行内码`。'.length
      const inserted = '**新强调**'
      const to = at + inserted.length
      view.dispatch({ changes: { from: at, insert: inserted }, selection: { anchor: to } })
      // 注：块级 widget 面在 jsdom 恒空（无布局，preview-load-slicing 头注既记的装置
      // 结构性盲区），块级 defer 守卫由 golden 终态等值＋真机 J1 承担；本文件只守
      // 行内面。
      // 光标移开（纯 selection 事务，走投影重建分支）：编辑块行内面必须当帧上齐——
      // 若 rebase 把编辑块 defer 交排空（jsdom 无 rAF 排空不跑），新强调晚帧 → 红。
      // 438c：断言渲染结果（强调 mark 在场），不只断计数。
      view.dispatch({ selection: { anchor: 0 } })
      const rows = snapshotDecorations(view)
      const strong = rows.filter((r) => {
        const spec = r.spec as { class?: string }
        return spec.class === 'cm-md-strong' && r.from < to && r.to > at
      })
      expect(
        strong.length,
        '编辑块行内面晚一帧：rebase 帧把编辑块 defer 交排空，光标移开当帧强调未上（探针实测大文档码块逐键闪源码即此形态）',
      ).toBeGreaterThan(0)
      expect(view.state.doc.toString()).toBe(doc.slice(0, at) + inserted + doc.slice(at))
    } finally {
      view.destroy()
    }
  })

  test('M1-116（红）：整扩展重配帧不弃自建排空队列——纯 rAF 排空跑完视口请求、视口内装饰齐', async () => {
    // 装置同 MarkdownEditor.tsx:584（compartmentOf(key).reconfigure(previewExtension())）：
    // 同一 Compartment 整体换装新扩展实例（共用同一 blockCache），全程无点击/滚动/键入，
    // 只靠 rAF 排空。0.12.0 回归真凶（v4b-i2 机读日志实证，2026-11-20）：CM6 两段式重配
    // （applyTransaction 先建中间态跑新 field 的 create，再在终态对同 field 跑 update，
    // tr.reconfigured=true）——create 刚注册的活队列被 update 里 :1488 的无条件
    // `sliceHost.queue = null` 清掉，构造帧补调度扑空（queue==null），纯 rAF 下排空
    // 永不跑完，pendingBlocks 帧快照冻结非空，文档尾部永久渲源码。
    // fixture 取 3000 档（≈6302 块）：同文件先行用例（R1/G2 同形 fixture）会焐热
    // 模块级构建面，小文档的重配 create 能在 8ms 预算内全量建完（pending 为空，
    // 场景失效——v4b-i3 探针对照实证）；3000 档热缓存也必然预算溢出，pending
    // 确定性非空。
    // M1-121 面1 装置适配（2026-11-20 Chief 拍板改形）：光标锚挪第 12 块段落——
    // 面1 后装载首建集＝光标邻域窗 ±8 块；锚在文档头时窗恰盖 jsdom 视口 {0,323}，
    // 视口内无未建块，判别面退化。锚在第 12 块 ⇒ 头段（块 0..14，≈15 块）未建且与
    // 视口相交：带修法时队列活、排空泵逐帧把头段建完（素段 1–2 帧）；摘修法
    // （0.12.0 真凶形态）时队列弃、头段冻结在途 ⇒ 视口内 pending 不归零＋视口裸
    // ——双断言判别力恢复。
    // Chief 两锁（2026-11-20 审票要求）全在本用例：① V4b 形态＝重配打在排空中途
    // （下方前提断言 pendingAfter 非空即证），② 反例锁＝重配后不发 docChanged、
    // 不发 selection、零用户事务，只等 rAF（settle 是本用例重配后唯一驱动；结尾
    // doc/selection 双断言锁死「没靠用户操作救」）。pendingAfter 非空同时是身份
    // 判废的锁：清空分支若在 !docChanged 重配帧被进，快照当场清空、此前提即红
    // （可达性定理见 preview.ts 身份判废注：清空 ⟹ docChanged 同帧）。
    const doc = fixtureDoc(3000) + '正文引用见[^1]。\n\n[^1]: 定义内容\n'
    const anchor = doc.indexOf('段落文本 12，')
    const cache = createDecorationBlockCache()
    let hooks!: { pendingBlocksOf: (state: EditorState) => readonly { from: number; to: number }[] | null }
    const makeExt = () => {
      const ext = createPreviewExtension({
        widgets: new Map(),
        blockCache: cache,
        testHooks: (h) => {
          hooks = h as unknown as typeof hooks
        },
      })
      return ext
    }
    const whole = new Compartment()
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [whole.of(makeExt())], selection: { anchor } }),
      parent: document.body,
    })
    try {
      const pendingMount = hooks.pendingBlocksOf(view.state)
      expect(pendingMount !== null && pendingMount.length > 0, '前提：装载帧确实切片在途（≥600 块阈值已过）').toBe(true)
      const ext2 = makeExt()
      view.dispatch({ effects: whole.reconfigure(ext2) })
      const pendingAfter = hooks.pendingBlocksOf(view.state)
      expect(
        pendingAfter !== null && pendingAfter.length > 0,
        '前提：重配帧后有在途块——为空则本用例测不到回归；同时是「!docChanged 重配帧不进清空分支」的锁（清空 ⟹ docChanged 同帧，见 preview.ts 身份判废注）',
      ).toBe(true)
      await settle(60)
      // 主断言（面1 口径改形，Chief 2026-11-20 拍板）：纯 rAF 下排空跑完**视口请求**
      // ——pending 段与 visibleRanges 无交叠。回归态（0.12.0 真凶）：重配帧弃自建
      // 队列且无人重注册，头段（视口内未建块）冻结在途 → 红。旧「pending 全清零」
      // 判据随视口化退役：视口外段按视口请求语义本就常驻队列（不弃不冻结）。
      const pendingInViewport = pendingInViewportOf(
        view,
        hooks.pendingBlocksOf(view.state) ?? [],
      )
      expect(
        pendingInViewport,
        `重配后纯 rAF 排空未跑完视口请求：视口内仍有在途段（块序） ${JSON.stringify(pendingInViewport)}——重配帧弃了自建队列且无人重建`,
      ).toEqual([])
      // 零变更守卫：排空事务不进 doc（守则③同面）；selection 未动（反例锁的另一
      // 半——全程没有光标帧参与救援；锚在第 12 块段落）。
      expect(view.state.doc.toString()).toBe(doc)
      expect(view.state.selection.main.from).toBe(anchor)
      // 恢复腿（面1 口径）：视口内装饰齐——头段块排空后全部上彩（逐块覆盖判定）。
      // 旧「尾部脚注引用上彩」判据随视口化退役：尾部块在视口外，等滚动请求建。
      viewportCoverageOf(view, 'M1-116 重配后排空')
    } finally {
      view.destroy()
    }
  }, 30_000)

  test('M1-116（B 锁）：重配＋docChanged 同帧——清空分支可达形态，重算分支当帧接管、纯 rAF 排空跑完视口请求', async () => {
    // 身份判废的清空分支只在 docChanged 同帧重配可达（可达性定理见 preview.ts
    // 身份判废注）：create 在中间态按旧文档注册队列 → 终态 tr.newDoc 已换 → 必不
    // 符 → 连队列带快照清。本用例锁「清完必有人接管」：同帧重算分支（docChanged）
    // 走装载/drainAware 重注册，纯 rAF 排空跑完视口请求、视口内装饰齐——清空
    // 分支不许留孤儿（Chief 风险点①「必须保证重建路径一定接管」的用例面）。
    // M1-121 面1 口径（2026-11-20 拍板改形）：排空终点＝视口内 pending 归零＋视口
    // 交叠块全覆盖；旧「pending 全清零＋尾部 ref 上彩」判据随视口化退役。装置同
    // 主锁适配：光标锚第 12 块段落（头段＝视口内未建面，接管后的排空请求有对象）。
    const doc = fixtureDoc(3000) + '正文引用见[^1]。\n\n[^1]: 定义内容\n'
    const anchor = doc.indexOf('段落文本 12，')
    const cache = createDecorationBlockCache()
    let hooks!: { pendingBlocksOf: (state: EditorState) => readonly { from: number; to: number }[] | null }
    const makeExt = () =>
      createPreviewExtension({
        widgets: new Map(),
        blockCache: cache,
        testHooks: (h) => {
          hooks = h as unknown as typeof hooks
        },
      })
    const whole = new Compartment()
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [whole.of(makeExt())], selection: { anchor } }),
      parent: document.body,
    })
    try {
      const pendingMount = hooks.pendingBlocksOf(view.state)
      expect(pendingMount !== null && pendingMount.length > 0, '前提：装载帧确实切片在途').toBe(true)
      const ext3 = makeExt()
      // 同帧：编辑打在文首标题行内（docChanged）＋整扩展重配。文首在视口内，重算
      // 分支的 drainRebase 邻域恰覆盖视口请求面；尾部块断言面已随视口化退役。
      // 编辑点选标题行内而非文首裸插：裸插任意字符会把 '## 第 1 块' 打成无行内
      // 标记的裸段落——裸段落零装饰 spec 是设计态（decorations.ts 无段落级类），
      // coverage 判据会假红（2026-11-20 首跑实证：'X## 第 1 块' 块 0 裸段红、
      // pendingInViewport 已绿＝块已建零 spec）。行内插保住块型，docChanged 不变。
      const nextDoc = doc.slice(0, 3) + 'X' + doc.slice(3)
      view.dispatch({ changes: { from: 3, insert: 'X' }, effects: whole.reconfigure(ext3) })
      expect(view.state.doc.toString()).toBe(nextDoc)
      const pendingAfter = hooks.pendingBlocksOf(view.state)
      expect(
        pendingAfter !== null && pendingAfter.length > 0,
        '前提：重算分支重注册后仍有在途块（drainRebase 交还未建尾部）',
      ).toBe(true)
      await settle(60)
      const pendingInViewport = pendingInViewportOf(
        view,
        hooks.pendingBlocksOf(view.state) ?? [],
      )
      expect(
        pendingInViewport,
        `清空分支接管失败：docChanged 同帧重配后纯 rAF 排空未跑完视口请求，视口内仍有在途段（块序） ${JSON.stringify(pendingInViewport)}`,
      ).toEqual([])
      viewportCoverageOf(view, 'M1-116 B 锁接管后排空')
    } finally {
      view.destroy()
    }
  }, 30_000)

  test('M1-119（红→绿）：装载帧 def 流只随首个落地子片发射——def 份数恒为 1，不随落地子片数翻倍', () => {
    // 根因（M1-119 票面照录 Core review）：装载帧 sliceBuildBounded(..., true, ...) 把同一个
    // true 传给 8ms 预算内落地的每个 256 块子片，而引用/脚注定义行是文档级流、每片整篇重发
    // （ctx 全量预计算）——decorations.ts「docStreams 只在首个落地的片传 true」的设计契约被
    // 调用点违反；份数＝装载帧落地子片数（墙钟决定）⇒ QA 读数 def 1/2/3/4 份 flaky。
    // 确定性论证：绿侧主断言「def 份数 === 1」对任意落地子片数 k 成立（修后与墙钟无关）；
    // 红侧前提只锁「装载帧走切片档＋预算截断＋首建窗 < 全篇」（pending 恰 1 段、
    // 尾段起点 >0＝首建窗至少建了头部非零块；M1-121 面1 后首建集＝光标邻域窗
    // ±8 块，不再是 256 整片——前提锁改形 2026-11-20 Chief 拍板），修法只门
    // docStreams 发射、不改构建进度，此前提修前修后同真。有意不把
    // 「落地 ≥2 子片」写进断言：整仓并发（188 worker）下墙钟 k 会掉到 1（Host 整仓跑实证
    // 假红），k≥2 的红证据由修法前实证跑承担——k=3，红因原文留票面（/tmp/m119-red4.log）。
    // 装置：20480 个素段（每段恰 1 块、无围栏/标题重内容）⇒ 单子片构建远小于 8ms、
    // 80 子片总量远大于 8ms，截断在冷热/轻重载下都必然发生（pending===1 与墙钟无关）；
    // 读数面＝field specs（装载帧 flat 直进 field 值，concatFlat 纯拼接不去重），
    // 与 M1-116 读数面同源。
    // def 行放文档尾：mount 默认光标在 0 位，def 若在文首会被 active 判定跳过发射
    // （intersects(definition, range) continue——非重复发射、是装置自蔽），装置必须
    // 让 def 与初始光标不相交。
    const defText = '[b]: https://x'
    const lines: string[] = []
    for (let i = 1; i <= 20480; i++) lines.push(`段落文本 ${i}。`, '')
    lines.push(defText)
    const doc = lines.join('\n')
    const defFrom = doc.length - defText.length
    // 焐热（同 M1-116 用例「先行用例焐热模块级构建面」的机理由，但本用例须自带焐热，
    // 不依赖同文件先行用例的执行序）：冷启动 lezer/构建面首子片即可吃满 8ms 预算
    // （机读实证 pending.from=256，k=1），前提锁会假红在装置上。挂小档烧一遍解析与
    // 构建路径，正装置单子片成本降一个量级（定向跑 k 稳落 ≥2；整仓重载下可掉 1，
    // 红侧有意不锁 k≥2，见下方确定性论证）。
    const warm = mount(fixtureDoc(2000))
    warm.destroy()
    let hooks!: { pendingBlocksOf: (state: EditorState) => readonly { from: number; to: number }[] | null }
    const ext = createPreviewExtension({
      widgets: new Map(),
      testHooks: (h) => {
        hooks = h as unknown as typeof hooks
      },
    })
    const view = new EditorView({
      state: EditorState.create({ doc, extensions: [ext] }),
      parent: document.body,
    })
    try {
      // 前提锁（修前修后同真，与墙钟无关）：装载帧走切片档、预算截断、首建窗
      // < 全篇。pending 段是块序区间（fix① 口径）：恰 1 段＝窗后尾段（面1 rest
      // 段构成 {winTo,N}）；首段起点 >0＝首建窗至少建了头部非零块（首建窗非空、
      // 也非全篇）。
      // 有意不锁 k≥2：整仓并发下墙钟 k 可掉到 1（见上方确定性论证），k≥2 红证据在票面留档。
      const pending = hooks.pendingBlocksOf(view.state)
      expect(pending?.length ?? 0, '装载帧未走切片档或预算内全量建完（装置失效）').toBe(1)
      expect(
        pending![0]!.from,
        '首建窗零块（pending 首段从块 0 起＝首建集没建任何头部块，装置失效，与墙钟无关）',
      ).toBeGreaterThan(0)
      // 主断言：文档级 def 流整篇一次——份数 === 1，与落地子片数无关。
      const specs = fieldSpecsOf(view, ext)
      const defLineSpecs = specs.filter((s) => {
        const shape = s as { type?: string; className?: string }
        return shape.type === 'line' && shape.className === 'cm-md-link-def--hidden'
      })
      expect(
        defLineSpecs.length,
        '装载帧 def 流重复发射：份数随落地子片数翻倍（docStreams 每子片传 true）',
      ).toBe(1)
      const defHideSpecs = specs.filter((s) => {
        const shape = s as { type?: string; from?: number; to?: number }
        return shape.type === 'hide' && shape.from === defFrom
      })
      expect(defHideSpecs.length, 'def 行 hide 装饰同因翻倍').toBe(1)
    } finally {
      view.destroy()
    }
  }, 30_000)
})

// ————————————————————————————————————————————————————————————————————————————
// M1-121：装载首建视口化（先红后绿）。两条红测只加不改，红因原文贴票。
//
// 机理（preview.ts 现树）：装载帧 sliceBuildBounded 全篇切片（SLICE_MIN_BLOCKS=600
// 档首片 256 块起步，rAF 泵全尾排空），视口概念只在 chunk 消费层——jsdom 视口恒钉
// {from:0,to:323} 而构建面照建全篇 1512 块；syntaxReady 轮裸面失效（当时 API 名
// invalidateBareCodeBlocks，M1-126 起为 upgradeBareCodeBlocks 原位升级、不再删条目，
// preview.ts:1675）→ field 重算轮把 72 条围栏窗全部裸→彩重建（全
// miss）。修后（面1＋面2）：装载首建集＝视口交叠窗±邻域，失效重算窗集⊆视口窗。
//
// 读数面＝decoration-build-stats（M1-103 计数桥，enableDecorationBuildStats 单测
// 可开）：计数点＝块装饰真实构建（缓存 miss → buildBlockDecorations），缓存命中
// 不计。两条链的失效面都先删条目再重建 ⟹ 重建全 miss ⟹ 计数可见：
// - onSyntaxLoaded（:1675）＝裸面失效（当时 API 名 invalidateBareCodeBlocks，见上注）；
// - 重门恢复（:1679）＝keyOfBlock 精确删（本用例不触发：无编辑、无光标进块）。
// 现树读数推演（fixtureDoc(720)=1512 块、72 围栏）：用例② mount 首建 ≈256；
// 用例①全窗 ≈720（排空泵全篇首建）＋72（ready 轮裸→彩重建）≈792。修后 ≈视口
// 交叠块数＋邻域（≈20 量级）。真值以红跑实测为准（ Chief 判据 v1.6 的 G1 B/V
// 同形：B=观测窗构建总量，V=visibleRanges 现场值）。
// ————————————————————————————————————————————————————————————————————————————
describe('M1-121：装载首建视口化（先红后绿）', () => {
  afterEach(() => {
    clearSyntaxCache()
    clearLanguageCache()
    loadCalls.count = 0
  })

  /** 视口交叠块数（机读真值面）：与 visibleRanges 相交的 parse.blocks 数（端点相切算相交，viewport-gate budgetOf 同口径）。 */
  function overlapCountOf(view: EditorView): number {
    const doc = view.state.doc.toString()
    const ranges = view.visibleRanges
    let n = 0
    for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
      if (ranges.some((r) => block.from <= r.to && block.to >= r.from)) n += 1
    }
    return n
  }

  /** 视口交叠的带 lang 围栏块数（用例①染色收敛判据的下界真值面）。 */
  function viewportFenceCountOf(view: EditorView): number {
    const doc = view.state.doc.toString()
    const ranges = view.visibleRanges
    let n = 0
    for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
      if (block.kind !== 'code') continue
      if ((block.attrs.lang ?? '').trim() === '') continue
      if (ranges.some((r) => block.from <= r.to && block.to >= r.from)) n += 1
    }
    return n
  }

  test(
    'M1-121 用例②：mount 同步首建集＝视口交叠窗（面1；修前首片 256 块必红）',
    () => {
      enableDecorationBuildStats()
      resetDecorationBuildStats()
      const view = mount(fixtureDoc(720), createDecorationBlockCache())
      try {
        // 同步读：mount 内 constructor commit 首建已完成；无 rAF 帧、syntax 轮异步
        // 未跑 ⟹ total 纯装载首建，无排空泵与 ready 轮混入。
        const stats = getDecorationBuildStats()
        expect(stats).not.toBeNull()
        const overlap = overlapCountOf(view)
        expect(overlap, '装置失效：视口交叠块数为 0，读数面失锚').toBeGreaterThan(0)
        expect(
          stats!.total,
          `装载首建集超出视口交叠窗：total=${stats!.total} > 视口交叠 ${overlap}＋8（首片 256 块全量起步，未视口化）`,
        ).toBeLessThanOrEqual(overlap + 8)
      } finally {
        view.destroy()
      }
    },
  )

  test(
    'M1-121 用例①：装载观测窗构建总量收敛到视口量级（面1＋面2；修前 ≈792 必红）',
    { timeout: 30_000 },
    async () => {
      enableDecorationBuildStats()
      resetDecorationBuildStats()
      // 装置：头部 3 条 js 围栏（字符 0–80 内，jsdom 视口 {0,323} 必中——视口内无
      // 带 lang 围栏时 gatedHighlighter 门拒全裸、loadLanguage 永不发起，红跑实证
      // 过一次）＋ fixtureDoc(720) 长尾（1512 块 ≥600 保切片档语义、尾 72 围栏）。
      const doc =
        '```js\nconsole.log(0)\n```\n\n```js\nconsole.log(1)\n```\n\n```js\nconsole.log(2)\n```\n\n' +
        fixtureDoc(720)
      const view = mount(doc, createDecorationBlockCache())
      try {
        // 真载发起（vi.mock 计数），再等染色收敛：数据层视口围栏块全部带上
        // cm-md-syn-* mark ＝ syntaxReady 轮裸→彩重建已回填（裸建无染色）。
        await vi.waitFor(() => expect(loadCalls.count).toBeGreaterThan(0), { timeout: 10_000 })
        const fences = viewportFenceCountOf(view)
        expect(fences, '装置失效：视口内无带 lang 围栏，染色判据失锚').toBeGreaterThan(0)
        await vi.waitFor(
          () => {
            const colored = view.dom.querySelectorAll('[class*="cm-md-syn-"]').length
            expect(colored).toBeGreaterThanOrEqual(fences)
          },
          { timeout: 30_000 },
        )
        // 残余帧排净（jsdom 无 rAF 落 setTimeout）：ready 轮收尾微任务不再产构建。
        await settle(5)
        const stats = getDecorationBuildStats()
        expect(stats).not.toBeNull()
        const overlap = overlapCountOf(view)
        expect(
          stats!.total,
          `观测窗构建总量未收敛到视口量级：total=${stats!.total} > 视口交叠 ${overlap}＋16（排空泵全篇首建＋ready 轮全量裸面重建）`,
        ).toBeLessThanOrEqual(overlap + 16)
      } finally {
        view.destroy()
      }
    },
  )
})

// ————————————————————————————————————————————————————————————————————————————
// M1-121 面1 续（M1-103 A 腿／L2-B 回归，`a1b2e9b` 的行为锁）：整篇替换走装载语义
// （先红后绿，摘除实验红证据随提交留档）。
//
// 病根（红跑实证，HEAD `e2d1072`）：整篇替换（`setText`／`loadMarkdown`）是 docChanged
// 事务 → rebase 分支把 `changedRangesOf` 的 [0,newLen] 整段喂 drainAware ⇒ 全篇当
// 「编辑邻域」同步建（e2e 红跑：120 块档 B=241、1200 块档 B=2401、5000 档
// buildsAtReturn=15003）；排空泵吃同一巨大 range 时预算截断后不自续，静置无 update
// 即停摆（e2e 红跑：逐屏 952/958 屏露源码、触底静置仍剩 2 块）。
//
// 修后语义（`a1b2e9b`，一条语义两处落地）：①整篇替换（新文档侧变更跨度 ≥ 新文档
// 全长）的同步首建集收窄为光标邻域窗（`loadFirstWindowOf` ±8 块，与装载帧同一道门，
// 不另起第二套门），窗外块交排空队列、由既有 M1-99 视口门驱动（`nextSliceRange`
// 无交叠不建）；②排空帧预算截断后自续追视口，视口追平（`nextSliceRange` 返回 null）
// 即 starved 补一帧停，窗外块留队等滚动——静置零增量（L4 红线），不再全篇排空。
//
// 装置三件事：
// ① 无围栏长段 fixture：syntaxReady 轮不存在（无带 lang 围栏可染），静置零增量断言
//    不被染色轮污染（对照 M1-121 用例①注）；段落加长使 ±8 块窗（文首 ≈9 块）字符
//    跨度覆盖 jsdom 视口，窗外剩余段与真实视口零交叠。
// ② 新旧文档内容按 tag 区分（甲/乙）：缓存键按内容命中，若只平移内容则替换帧的窗
//    内块大量缓存命中、构建计数失真（探针实测 replaceTotal=2）；区分后窗内全 miss，
//    读数＝窗块数（修前＝全篇）。
// ③ 视口钉：jsdom 无布局，整篇替换后 CM6 视口退化为全篇（探针实测
//    `visibleRanges={0,docLen}` 且 12 帧恒定）——视口门在装置上全通、静置泵把窗外
//    块全建，属装置红非产品洞（真机视口是实值，门成立；Runner 生产证据：5000 档
//    真开档只建 12 块）。显式把公开读数面 `view.visibleRanges` 钉回装载帧自然值
//    {0,323}（真机语义：视口＝屏上可见范围），泵门与交叠计数同源同值。
// ————————————————————————————————————————————————————————————————————————————
describe('M1-121 面1 续：整篇替换走装载语义（先红后绿）', () => {
  afterEach(() => {
    clearSyntaxCache()
    clearLanguageCache()
    loadCalls.count = 0
  })

  /** 无围栏长段 fixture：每组 2 块 ≈90 字符，文首 ±8 块窗字符跨度 > 视口钉 323。 */
  function plainDoc(groups: number, tag: string): string {
    const parts: string[] = []
    for (let i = 1; i <= groups; i++) {
      parts.push(
        `## 段落标题 ${tag} ${i}`,
        '',
        `段落文本 ${tag} ${i}，含 **强调** 与 \`行内码\`，再加一段长度确保每块字符数覆盖视口窗判定。`,
        '',
      )
    }
    return parts.join('\n')
  }

  /** 视口交叠块数（M1-121 overlapCountOf 同口径，本 describe 自持免跨域引用）。 */
  function overlapCountOf(view: EditorView): number {
    const doc = view.state.doc.toString()
    const ranges = view.visibleRanges
    let n = 0
    for (const block of scanBlocks(parseMarkdownTree(doc), doc)) {
      if (ranges.some((r) => block.from <= r.to && block.to >= r.from)) n += 1
    }
    return n
  }

  /** 行 DOM 元素（读真实绘制面）：facet/spec 读数在修前就有装饰（commit 写进实例
   *  字段后状态面即更新），钉不住「commit 在 update 周期外、CM6 不重绘」——只能读
   *  DOM。domAtPos 在行首边界可能落「contentDOM＋子节点下标」，先取 offset 处子
   *  元素（恰为 .cm-line 才取），再向上爬。 */
  function closestLineOf(view: EditorView, pos: number): Element | null {
    const at = view.domAtPos(pos)
    let node: Node = at.node
    if (node.nodeType === Node.TEXT_NODE) node = node.parentElement ?? node
    let el = node as Element | null
    if (el && !el.classList.contains('cm-line') && el.childNodes.length > 0) {
      const child = el.childNodes[Math.min(at.offset, el.childNodes.length - 1)]
      if (child?.nodeType === Node.ELEMENT_NODE) {
        const cand = child as Element
        if (cand.classList.contains('cm-line')) el = cand
      }
    }
    while (el && !el.classList.contains('cm-line')) el = el.parentElement
    return el
  }

  test(
    'M1-121 A 腿：整篇替换同步首建＝光标邻域窗、窗外交排空队列、静置零增量（修前静置排空泵全篇偷跑必红）',
    { timeout: 30_000 },
    async () => {
      enableDecorationBuildStats()
      resetDecorationBuildStats()
      // 焐热（M1-116/M1-119 用例同机理）：冷启动墙钟不稳，先挂同形中档烧一遍解析与构建。
      const warm = mount(plainDoc(600, '甲'), createDecorationBlockCache())
      warm.destroy()
      let hooks!: { pendingBlocksOf: (state: EditorState) => readonly { from: number; to: number }[] | null }
      const ext = createPreviewExtension({
        widgets: new Map(),
        blockCache: createDecorationBlockCache(),
        testHooks: (h) => {
          hooks = h as unknown as typeof hooks
        },
      })
      const view = new EditorView({
        state: EditorState.create({ doc: plainDoc(600, '甲'), extensions: [ext] }),
        parent: document.body,
      })
      // 装置视口钉（原理见 banner ③）：实例级公开读数面覆盖，CM6 内部视口态不受扰。
      const pinnedRanges: readonly { from: number; to: number }[] = [{ from: 0, to: 323 }]
      Object.defineProperty(view, 'visibleRanges', {
        get: () => pinnedRanges,
        configurable: true,
      })
      try {
        // 装载帧排空安顿：首建窗已盖住视口钉，窗外段零交叠，泵无活（修前同）。
        await settle(10)
        resetDecorationBuildStats()
        // 整篇替换（open/setText 同形）：全篇换血（甲→乙，缓存全 miss）＋光标回文档头。
        // 扩展类单测规矩＝真 view.dispatch 且显式带 selection（不带 selection 的事务
        // 会走回退分支）。
        const nextDoc = plainDoc(600, '乙')
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: nextDoc },
          selection: { anchor: 0 },
        })
        const replaceTotal = getDecorationBuildStats()!.total
        const overlap = overlapCountOf(view)
        expect(overlap, '装置失效：替换后视口交叠块数为 0，读数面失锚').toBeGreaterThan(0)
        expect(
          replaceTotal,
          `整篇替换被当「编辑邻域」同步建：total=${replaceTotal} > 视口交叠 ${overlap}＋8（rebase 分支把 [0,${nextDoc.length}] 整段喂 drainAware，未收窄到光标窗）`,
        ).toBeLessThanOrEqual(overlap + 8)
        // 装载语义面：窗外块交排空队列（pending 非空），不是当帧建完。
        const pending = hooks.pendingBlocksOf(view.state)
        expect(
          pending !== null && pending.length > 0,
          `整篇替换当帧全篇建完（pending=${pending ? JSON.stringify(pending) : 'null'}），未交排空队列`,
        ).toBe(true)
        // L4 红线（结构上限，非墙钟）：静置泵只准补「视口交叠尾差」——nextSliceRange
        // 是严格相交门（preview.ts :1842，无 margin），钉下视口 {0,323} 之外的块一块
        // 不许建；同步首建窗至多 ±8+1=9 块 ⇒ 静置总建上限＝视口交叠块数＋9。修前
        // 无此门，静置排空 ~1182 块（本 describe 首跑红因原文），必红。
        await settle(60)
        const idleTotal = getDecorationBuildStats()!.total
        expect(
          idleTotal,
          `静置期排空泵偷跑：替换帧 ${replaceTotal} → 静置后 ${idleTotal}（上限 ${overlap + 9}＝视口交叠＋同步窗 9 块，顶红 L4 静置 2s 增量=0）`,
        ).toBeLessThanOrEqual(overlap + 9)
        // starved 停锁：视口追平后自续必须停（nextSliceRange 返回 null → 补一帧即
        // 停），再静置 60 帧必须零增量——堵「慢速细流排空」型假绿。
        await settle(60)
        const after = getDecorationBuildStats()!.total
        expect(
          after,
          `静置排空未收敛：${idleTotal} → ${after}（视口追平后自续未停，窗外块被细流排空）`,
        ).toBe(idleTotal)
      } finally {
        view.destroy()
      }
    },
  )

  test(
    'M1-121 L3 行为锁：静置无新事务，排空补建块也必须落到 DOM（修前 commit 在 update 周期外，CM6 不重绘必红）',
    { timeout: 30_000 },
    async () => {
      // 焐热（同 A 腿装置纪律）：冷解析墙钟会拖慢泵帧节奏，先挂同形中档烧一遍。
      const warm = mount(plainDoc(300, '甲'), createDecorationBlockCache())
      warm.destroy()
      const doc = plainDoc(600, '乙')
      const blocks = scanBlocks(parseMarkdownTree(doc), doc)
      // 装置：光标钉第 30 块（≈字符 942，第 16 组标题）⇒ 活动块与选区 intersects
      // 门远离断言面。视口钉回装载帧自然值 {0,323}（A 腿 banner ③ 同理：泵门与
      // 交叠计数读公开读数面；jsdom 挂载帧自然值即此，CM6 内部视口态不受扰）。
      // 探针实证（scratch v2，`8664fcc` 树）：挂载同步拍片时钉窗行**全裸**（行在、
      // '##'/'**' 可见）——钉窗的 inline 面全部由排空泵补建，正好构造 L3 面：泵建
      // 的块、静置后零用户事务，只看 DOM 落不落。
      const anchor = blocks[30]!.from
      const view = new EditorView({
        state: EditorState.create({
          doc,
          selection: { anchor },
          extensions: [
            createPreviewExtension({
              widgets: new Map(),
              blockCache: createDecorationBlockCache(),
            }),
          ],
        }),
        parent: document.body,
      })
      const pinnedRanges: readonly { from: number; to: number }[] = [{ from: 0, to: 323 }]
      Object.defineProperty(view, 'visibleRanges', {
        get: () => pinnedRanges,
        configurable: true,
      })
      try {
        // 钉窗行集：与 {0,323} **严格相交**的解析块——与泵门 nextSliceRange 同口径
        // （preview.ts :1842 严格相交、无 margin；端点相切的块不建，裸是设计内）。
        const pinRows = blocks.filter((b) => b.from < 323 && b.to > 0)
        expect(pinRows.length, '装置失效：视口钉内无解析块，L3 面失锚').toBeGreaterThan(0)
        // 装载帧排空安顿：泵把钉窗交叠段建完即 starved 停；全程零用户事务——
        // 「靠敲字救回来」在本装置里根本不存在（反例锁的 jsdom 同形）。
        await settle(60)
        await settle(60)
        // L3 行为锁（逐行、全窗）：静置无新事务，排空补建块也必须落到 DOM。
        // 机制（`8664fcc` 注）：CM6 插件装饰条目是函数、只在 view.update() 内求值，
        // 没有外部推送、没有 measure 重读——旧序 dispatch→commit 让本片装饰落在
        // 两次 update 之间，滚动一停就没有下一个 update，**末批恒裸**（e2e 红跑
        // screensWithRaw=952/958、L3 coloredFrame=-1 的 jsdom 同形红面）。修序后
        // commit 先于 dispatch，dispatch 引发的那次 update 求值到的已是本片装饰，
        // 同帧上色。断言读绘制面：标题 '##' 与强调 '**' 都走 inline hide 面
        // （Decoration.replace），摘除才算落到 DOM——窗内任一行露源码即红。
        for (const block of pinRows) {
          const el = closestLineOf(view, block.from)
          const text = el?.textContent ?? ''
          expect(
            text,
            `装置坏：钉窗行不在 DOM（${doc.slice(block.from, block.from + 16)}…）——内部视口没盖住钉窗`,
          ).not.toBe('')
          expect(
            text,
            `静置无新事务，排空补建块未落到 DOM（inline 面仍裸）：'${text.slice(0, 48)}' @[${block.from},${block.to})——本片装饰落在两次 update 之间，末批无下一个 update 重读`,
          ).not.toContain('**')
          expect(
            text,
            `静置无新事务，排空补建块未落到 DOM（标题源码仍裸）：'${text.slice(0, 48)}' @[${block.from},${block.to})——同上`,
          ).not.toContain('##')
        }
      } finally {
        view.destroy()
      }
    },
  )
})
