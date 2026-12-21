// @vitest-environment jsdom
/**
 * M1-89 A2 机制红测（Chief 令 2026-11-18：A2＝assemble 逐帧全量项收敛，判据＝计数
 * 「每帧全量物化次数」，不按毫秒算；红测先行）。
 *
 * 靶面（M1-89 票尾 C 案结论②）：assemble 拼接段 :2314 对**每路流**（含全部缓存命中
 * 的块流）做 `[...specs]` 浅拷贝＋逐流原位 sort——打字帧里未变块也逐帧付全量拷贝与
 * 排序（47k 档 ≈4 万项/帧），与 shiftSpecs 同层的写法病；C 案读数 assembleBlock-
 * Decorations 32.7–41.5＋(anonymous)@decorations 53.7–96.3 whole/69 键。
 *
 * 主判据（尺寸无关，机理断言）：50 块档与 5500 块档、同一敲击序列，每键
 * ΔassemblerCopiedSpecs／ΔassemblerBlockSortedSpecs **逐键相等且 ≤ 64**（64＝受影响
 * 块流项数的保守上限；现状两档分别 ≈ 数百／数万 → 双红）。机理：未变块流的 specs
 * 数组引用跨帧稳定（缓存条目复用），引用相同⇒排序序相同——排序产物按引用复用后
 * 未变块流零拷贝零排序，计数只剩 miss 块流。计数只量块流（文档级 11 路每帧 fresh
 * 构建，不属缓存物化；ctx.instrument 缝，非缓存路径不计）。
 *
 * 红测断言面（[438c]：不许只断言计数）：① doc 形状——序列后 `state.doc` 逐字等于
 * 手推期望串；② 渲染结果——真视图 DOM 上标题/列表行类在位；③ 缝守卫——注入缓存
 * `misses > 0`。等值语义由 decorations-equivalence-guard.test.ts 按值护栏盖（A2 改动
 * 必须全绿），本文件不拿对象身份当等值判据（Widgets 口径）。
 *
 * 红证数字（两档每键 Δ 计数）记入 M1-89 票面，作为「修复真动了机制」的证据。
 * 结构仿 M1-89 A1 先例 `decorations-shift-copies.test.ts`（两档尺寸无关＋缝守卫）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createDecorationBlockCache } from './decorations'
import { createPreviewExtension } from './index'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * 确定性生成 n 组「标题＋段落＋双条目列表」，组间空行分隔；编辑靶钉在第 1 组。
 *
 * M1-121 面1 装置适配（2026-11-20）：编辑靶从第 5 组挪第 1 组，判据逐字不动——
 * 面1 后大档切片装载只建首建窗（光标邻域 ±8 块），窗外的编辑块不进 spec 集，
 * 「选区门释放」帧（move docStart）的块流重物化在大档失同（红因：large 第 6 键
 * 0 ≠ small 1）。锚取第 1 组另有一条硬理由：move docStart 帧重投影视口头
 * （jsdom 视口 ≈ 块 0..8），头块块流必须在装载帧已建——组 2 锚（≈块 11）窗
 * [1,17) 不含块 0，头帧投影重建无对象、两档失同（同红因）；组 1 锚（≈块 6）
 * 窗 [0,15) 含块 0，两档同位不变。
 */
function genBlocks(groups: number): string {
  const lines: string[] = []
  for (let i = 0; i < groups; i++) {
    lines.push(`## 段落标题 ${i}`)
    lines.push('')
    lines.push(`段落 ${i} 的正文，含 *强调* 与 \`code\`。`)
    lines.push('')
    lines.push(`- 条目 ${i}-1`)
    lines.push(`- 条目 ${i}-2`)
    lines.push('')
  }
  return lines.join('\n')
}

/** 第 1 组段落正文内部的一个稳定编辑点（两档文档同位，M1-121 装置适配见 genBlocks 注）。 */
function editPoint(doc: string): number {
  const at = doc.indexOf('段落 1 的正文')
  if (at < 0) throw new Error('genBlocks 未生成第 1 组，编辑点失锚')
  return at + 3
}

type Step =
  | { readonly type: 'insert'; readonly text: string }
  | { readonly type: 'delete' }
  | { readonly type: 'move'; readonly to: 'editPoint' | 'docStart' }

/** 同一敲击序列（两档共用）：插字×2、换行拆块、插字、退格还原、光标移位、插字、光标移回。 */
const SEQUENCE: readonly Step[] = [
  { type: 'insert', text: '键' },
  { type: 'insert', text: '入' },
  { type: 'insert', text: '\n' },
  { type: 'insert', text: 'w' },
  { type: 'delete' },
  { type: 'move', to: 'docStart' },
  { type: 'move', to: 'editPoint' },
  { type: 'insert', text: 'z' },
]

/** 序列的净文本效果（对任一档 doc 逐字成立）：『段落 1 的正文』→『段落 键入\nz1 的正文』。 */
function expectedDoc(doc: string): string {
  return doc.replace('段落 1 的正文', '段落 键入\nz1 的正文')
}

interface RunResult {
  readonly copied: readonly number[]
  readonly sorted: readonly number[]
  readonly finalDoc: string
  readonly h2Lines: number
  readonly liLines: number
}

function runSequence(doc: string): RunResult {
  const cache = createDecorationBlockCache()
  const view = new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: editPoint(doc) },
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
    }),
    parent: document.body,
  })
  try {
    // 缝守卫：注入的缓存必须真被扩展消费（mount 即 create 帧全量构建）。防假绿。
    expect(cache.misses).toBeGreaterThan(0)
    const copied: number[] = []
    const sorted: number[] = []
    let cursor = editPoint(doc)
    // move 回靶不重算文本锚：序列里的换行拆块会把锚串切碎，逐键跟踪数值位置
    // 才是「移回原编辑邻域」的真语义，且两档天然同位（同 M1-76）。
    let returnTo = cursor
    for (const step of SEQUENCE) {
      const copiedBefore = cache.assemblerCopiedSpecs
      const sortedBefore = cache.assemblerBlockSortedSpecs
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
      copied.push(cache.assemblerCopiedSpecs - copiedBefore)
      sorted.push(cache.assemblerBlockSortedSpecs - sortedBefore)
    }
    return {
      copied,
      sorted,
      finalDoc: view.state.doc.toString(),
      // 渲染结果（[438c]）：标题行类与列表行类必须真挂在 DOM 上（装饰管线真出活）。
      // jsdom 无布局，CM6 只渲染可视视口，类只存在于视口内行——钉在位性不钉精确数
      // （M1-89 A1 红因订正先例：期望写错不是实现让步）。
      h2Lines: view.dom.querySelectorAll('.cm-md-h2').length,
      liLines: view.dom.querySelectorAll('.cm-md-li').length,
    }
  } finally {
    view.destroy()
  }
}

describe('M1-89 A2：打字帧块流逐帧全量拷贝/排序——尺寸无关且收敛到受影响面（机制红测）', () => {
  // 显式余量（放宽一次，Lead 纪律）：jsdom 真视图 5500 块档 mount 全量构建 ×9 帧，
  // 远超 vitest 默认 5s；余量给的是「全量构建慢」，不是给被测的逐键 O(doc) 重建开脱。
  test('50 块档与 5500 块档：每键 Δ拷贝/Δ排序逐键相等且 ≤64；doc 形状与渲染结果逐值在位', () => {
    const small = runSequence(genBlocks(11)) // ≈55 块
    const large = runSequence(genBlocks(1100)) // ≈5500 块

    // 红证读数先行落日志（票尾抄数后 /tmp 日志用讫即删）。
    console.log('[m1-89-a2] small copied:', small.copied.join(','))
    console.log('[m1-89-a2] small sorted:', small.sorted.join(','))
    console.log('[m1-89-a2] large copied:', large.copied.join(','))
    console.log('[m1-89-a2] large sorted:', large.sorted.join(','))

    // [438c] ①：doc 形状——两档序列后逐字等于手推期望。
    expect(small.finalDoc).toBe(expectedDoc(genBlocks(11)))
    expect(large.finalDoc).toBe(expectedDoc(genBlocks(1100)))
    // [438c] ②：渲染结果——标题行类与列表行类真在 DOM。
    expect(small.h2Lines).toBeGreaterThan(0)
    expect(large.h2Lines).toBeGreaterThan(0)
    expect(small.liLines).toBeGreaterThan(0)
    expect(large.liLines).toBeGreaterThan(0)

    expect(small.copied).toHaveLength(SEQUENCE.length)
    expect(large.copied).toHaveLength(SEQUENCE.length)
    expect(small.sorted).toHaveLength(SEQUENCE.length)
    expect(large.sorted).toHaveLength(SEQUENCE.length)

    // 主判据（今日红）：两档计数随档位放大（未变块流逐帧全量拷贝＋排序）。
    expect(large.copied).toEqual(small.copied)
    expect(large.sorted).toEqual(small.sorted)
    // 守卫语义（[4be4]，非主判据）：红跑在上方 toEqual 先红中止、本循环未执行到；
    // 小档 33≤64 修复前本就绿——修复证据与回归牙都在 toEqual（将来全量回归
    // 3300≠33 必红）。此处只钉受影响块流项数的保守上限：
    // 64＝受影响块流项数的保守上限（miss 块＋拆块邻块的 spec 总量，实测远低于此）。
    for (const [i, delta] of small.copied.entries()) {
      expect(delta, `第 ${i + 1} 键块流拷贝项数`).toBeLessThanOrEqual(64)
    }
    for (const [i, delta] of small.sorted.entries()) {
      expect(delta, `第 ${i + 1} 键块流排序项数`).toBeLessThanOrEqual(64)
    }
  }, 30_000)
})
