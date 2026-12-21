// @vitest-environment jsdom
/**
 * M1-76 ①：键入路径逐键装饰重建的机制红测（Chief 批准令硬条件①，2026-11-17 09:06 北京）。
 *
 * 主判据（尺寸无关，机理断言）：50 块档与 5000 块档、同一敲击序列（编辑点钉在同一
 * 相对块位），每键 ΔkeyMemoMisses 与 ΔrekeySliceCalls **逐键相等**。机理：键入帧里
 * 键输入真变了（内容 / active / 相对偏移 / 动态值）的块只有编辑点邻域——与文档总
 * 块数无关；计数随档位放大就说明编辑点之后的平移块在逐键重拼键（`doc.slice` O(doc)
 * 重建），机制没修。两档计数相等不是性能断言，是「每键只动邻域」的机理断言。
 *
 * 次判据（常量上界从机理推出，不许事后拟合）：每键 Δ ≤ B=4。推导（写死在此，测试
 * 失败时先复核推导再改码，不许倒过来拿实测值定 B）：缓存键 =
 * (kind, from−lineStart, content, active, level, quoteLine, quoteMarker)。
 * 单字符插入/删除帧：内容变化的块 ≤2（换行拆块帧：旧块失效＋两新块；普通帧 1）；
 * active 变化块 ≤2（光标离开块＋进入块；键入帧与编辑块重合，只取小）；level /
 * quoteLine / quoteMarker 是树结构动态值，本序列不含结构字符与脚注，变化块 =0。
 * 纯光标帧：≤2（active 换块）或 0（投影不变整帧复用）。合计上界 B=4。
 * 实测值只记录进票面 Notes，不当判据。
 *
 * 计数消费纪律（先例 `decorations.cached.test.ts` 的 cache.hits/misses）：
 * blockCache 经 PreviewOptions.blockCache 注入缝挂进真 field（M1-76 硬条件③，
 * 保持可选、默认自建）。`cache.misses > 0` 守卫挡「缝没接上」的假绿——缝未落地
 * 时注入的缓存实例不会被扩展用到，计数恒 0，两档「相等」会是 0=0 假绿。
 * 红测运行时序（Chief 令）：仪器化＋缝落地后、修复笔之前跑红，红数字（两档每键
 * miss/slice 计数）记进票面，作为「修复真动了机制」的证据。
 *
 * 键入路径纪律（M1-10）：真实 `view.dispatch` 带 selection 的事务，禁手造 doc 快照。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createDecorationBlockCache, type DecorationBlockCache } from './decorations'
import { createPreviewExtension } from './index'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/**
 * 确定性生成 n 组「标题＋段落＋双条目列表」，组间空行分隔；编辑靶钉在第 2 组。
 *
 * M1-121 面1 装置适配（2026-11-20）：编辑靶从第 5 组挪第 1 组，判据逐字不动——
 * 面1 后装载帧首建集＝光标邻域窗（±8 块），锚在第 5 组时第 5 组虽在窗内、但其
 * 「选区门释放」判定面（move docStart 帧）要求编辑块**已建且流在 assemble**；
 * 大档切片下窗外的块不进 spec 集，Δ 计数两档失同（红因：large 第 6 键 0 ≠
 * small 1）。锚取第 1 组另有一条硬理由：move docStart 帧重投影视口头（jsdom
 * 视口 ≈ 块 0..8），头块块流必须在装载帧已建——组 2 锚（≈块 11）窗 [1,17)
 * 不含块 0，头帧投影重建无对象、两档失同（同红因）；组 1 锚（≈块 6）窗
 * [0,15) 含块 0，两档同位不变。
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

/**
 * 同一敲击序列（两档共用）：插字×2、换行拆块、插字、退格还原、光标移位、
 * 插字、光标移回。普通帧 / 拆块帧 / 还原（应命中）帧 / 纯光标帧都覆盖。
 */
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

interface KeyDeltas {
  readonly memoMisses: number
  readonly rekeySlices: number
}

function mount(doc: string, cache: DecorationBlockCache): EditorView {
  return new EditorView({
    state: EditorState.create({
      doc,
      selection: { anchor: editPoint(doc) },
      extensions: [createPreviewExtension({ widgets: new Map(), blockCache: cache })],
    }),
    parent: document.body,
  })
}

/** 跑完整序列，逐键采 ΔkeyMemoMisses / ΔrekeySliceCalls（含纯光标帧）。 */
function runSequence(doc: string): readonly KeyDeltas[] {
  const cache = createDecorationBlockCache()
  const view = mount(doc, cache)
  try {
    // 缝守卫：注入的缓存必须真被扩展消费（mount 即 create 帧全量构建）。防假绿。
    expect(cache.misses).toBeGreaterThan(0)
    const deltas: KeyDeltas[] = []
    let cursor = editPoint(doc)
    // move 回靶不重算文本锚：序列里的换行拆块会把锚串切碎（『段落 1 的正文』被拆成
    // 两行），逐键跟踪数值位置才是「移回原编辑邻域」的真语义，且两档天然同位。
    let returnTo = cursor
    for (const step of SEQUENCE) {
      const before = { memo: cache.keyMemoMisses, slice: cache.rekeySliceCalls }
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
      deltas.push({ memoMisses: cache.keyMemoMisses - before.memo, rekeySlices: cache.rekeySliceCalls - before.slice })
    }
    return deltas
  } finally {
    view.destroy()
  }
}

describe('M1-76 ①：键入路径每键装饰重建计数——尺寸无关（机制红测）', () => {
  // 显式余量（放宽一次，Lead 纪律）：jsdom 真视图 5500 块档 mount 全量构建 ×9 帧，
  // 远超 vitest 默认 5s；余量给的是「全量构建慢」，不是给被测的每键 O(doc) 开脱——
  // 被测断言是计数相等，不受时长影响。同 describe 再撞超时按产品问题立票。
  test('50 块档与 5000 块档：每键 ΔmemoMisses / ΔrekeySlices 逐键相等，且每键 ≤ 机理上界 4', () => {
    const small = runSequence(genBlocks(11)) // ≈55 块
    const large = runSequence(genBlocks(1100)) // ≈5500 块

    expect(small).toHaveLength(SEQUENCE.length)
    expect(large).toHaveLength(SEQUENCE.length)
    // 主判据：尺寸无关。今日两档计数随块数放大（编辑点之后的平移块逐键重拼键），红。
    expect(large).toEqual(small)
    // 次判据：机理推导上界（推导见文件头；实测值只进票面，不当判据）。
    for (const [i, delta] of small.entries()) {
      expect(
        Math.max(delta.memoMisses, delta.rekeySlices),
        `第 ${i + 1} 键超出机理上界`,
      ).toBeLessThanOrEqual(4)
    }
  }, 30_000)
})
