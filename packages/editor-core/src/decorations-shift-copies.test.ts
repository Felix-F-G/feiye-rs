// @vitest-environment jsdom
/**
 * M1-89 A1 机制红测（Chief 令 2026-11-18 群令：A1＝shiftSpecs 平移零拷贝，红测判据＝
 * `delta≠0` 帧的 spec 新建计数归 0；硬条件①红测先行，不许只断言「不抛」）。
 *
 * 主判据（尺寸无关，机理断言）：50 块档与 5500 块档、同一敲击序列（编辑点钉在同一
 * 相对块位），每键 ΔshiftCopies **逐键相等且为 0**。机理：键入帧里缓存命中且
 * `lineStart − base ≠ 0` 的块（编辑点之后的所有平移块）今日在 `BlockDecorationCache.get`
 * 里经 `shiftSpecs` 逐 spec 新建对象——计数随档位放大说明平移块在逐键重造 spec，
 * 机制没修；A1 落地（命中返回 base 锚定数组、平移下沉到消费端）后 delta≠0 帧命中
 * 路径零新建，两档恒 0 相等。计数器 `shiftCopies` 只增不改行为（M1-89 仪器化）。
 *
 * 红测断言面（[438c]：不许只断言「抛/不抛」，须同时断言 doc 形状与渲染结果）：
 * ① doc 形状——序列后 `state.doc` 逐字等于手推期望串；② 渲染结果——真视图 DOM 上
 * 标题行类（`cm-md-h2`）与列表行类（`cm-md-li`）在位（装饰管线真出活）；
 * ③ 缝守卫——注入缓存 `misses > 0`（扩展真消费了注入缓存，防 0=0 假绿）。
 * 红数字（两档每键 ΔshiftCopies）记入 M1-89 票面，作为「修复真动了机制」的证据。
 *
 * 键入路径纪律（M1-10）：真实 `view.dispatch` 带 selection 的事务，禁手造 doc 快照。
 * 结构仿 M1-76 先例 `decorations-typing-cost.test.ts`（两档尺寸无关 + 缝守卫）。
 */
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { createDecorationBlockCache } from './decorations'
import { createPreviewExtension } from './index'

// jsdom 没有布局：CM6 在 rAF 里 measure 会调 `Range.getClientRects`，补一个空实现。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

/** 确定性生成 n 组「标题＋段落＋双条目列表」，组间空行分隔；编辑靶钉在第 5 组。 */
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

/** 第 5 组段落正文内部的一个稳定编辑点（两档文档同位）。 */
function editPoint(doc: string): number {
  const at = doc.indexOf('段落 5 的正文')
  if (at < 0) throw new Error('genBlocks 未生成第 5 组，编辑点失锚')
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

/** 序列的净文本效果（对任一档 doc 逐字成立）：『段落 5 的正文』→『段落 键入\nz5 的正文』。 */
function expectedDoc(doc: string): string {
  return doc.replace('段落 5 的正文', '段落 键入\nz5 的正文')
}

interface RunResult {
  readonly deltas: readonly number[]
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
    const deltas: number[] = []
    let cursor = editPoint(doc)
    // move 回靶不重算文本锚：序列里的换行拆块会把锚串切碎，逐键跟踪数值位置
    // 才是「移回原编辑邻域」的真语义，且两档天然同位（同 M1-76）。
    let returnTo = cursor
    for (const step of SEQUENCE) {
      const before = cache.shiftCopies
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
      deltas.push(cache.shiftCopies - before)
    }
    return {
      deltas,
      finalDoc: view.state.doc.toString(),
      // 渲染结果（[438c]）：标题行类与列表行类必须真挂在 DOM 上（装饰管线真出活）。
      h2Lines: view.dom.querySelectorAll('.cm-md-h2').length,
      liLines: view.dom.querySelectorAll('.cm-md-li').length,
    }
  } finally {
    view.destroy()
  }
}

describe('M1-89 A1：delta≠0 帧命中路径 spec 新建计数——尺寸无关且归零（机制红测）', () => {
  // 显式余量（放宽一次，Lead 纪律）：jsdom 真视图 5500 块档 mount 全量构建 ×9 帧，
  // 远超 vitest 默认 5s；余量给的是「全量构建慢」，不是给被测的逐键 O(doc) 重建开脱。
  test('50 块档与 5500 块档：每键 ΔshiftCopies 逐键相等且为 0；doc 形状与渲染结果逐值在位', () => {
    const small = runSequence(genBlocks(11)) // ≈55 块
    const large = runSequence(genBlocks(1100)) // ≈5500 块

    // [438c] ①：doc 形状——两档序列后逐字等于手推期望。
    expect(small.finalDoc).toBe(expectedDoc(genBlocks(11)))
    expect(large.finalDoc).toBe(expectedDoc(genBlocks(1100)))
    // [438c] ②：渲染结果——标题行类与列表行类真在 DOM。首次跑批红因订正（期望写错，
    // 不是实现让步/放宽断言）：jsdom 无布局，CM6 只渲染可视视口，DOM 类只存在于
    // 视口内行——精确计数（11/1100）断错了对象，改钉在位性；doc 形状仍逐字钉全文。
    expect(small.h2Lines).toBeGreaterThan(0)
    expect(large.h2Lines).toBeGreaterThan(0)
    expect(small.liLines).toBeGreaterThan(0)
    expect(large.liLines).toBeGreaterThan(0)

    expect(small.deltas).toHaveLength(SEQUENCE.length)
    expect(large.deltas).toHaveLength(SEQUENCE.length)
    // 主判据（今日红）：两档计数随档位放大（编辑点之后的平移块逐键重造 spec）。
    expect(large.deltas).toEqual(small.deltas)
    // 主判据（今日红）：A1 机理归零——delta≠0 帧命中路径 spec 新建 = 0。
    for (const [i, delta] of small.deltas.entries()) {
      expect(delta, `第 ${i + 1} 键平移拷贝数`).toBe(0)
    }
  }, 30_000)
})
