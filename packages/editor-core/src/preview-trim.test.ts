import { ChangeSet, EditorState } from '@codemirror/state'
import { Decoration, type DecorationSet, WidgetType } from '@codemirror/view'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { trimCrossLineReplaces } from './preview'

/**
 * M1-34 兜底纯函数直测（Chief 判定的红测主对象）：插件通道装饰集里的跨行/块级
 * replace 与退化区间必须整条丢弃，镜像 CM6 消费判据（@codemirror/view 6.43.15
 * `TileUpdate.emit`，dist index.js:2802-2804）。不依赖编辑器运行路径、必然能跑
 * 到——扩展级 jsdom 复现（preview-composing.test.ts）是次要证据。
 * 判别式实证（6.43.15 dist index.js:322/339/369）：MarkDecoration.prototype.point
 * = false，LineDecoration / PointDecoration.prototype.point = true；PointDecoration
 * 另带 block / isReplace。
 */

const docOf = (text: string) => EditorState.create({ doc: text }).doc

function spansOf(set: DecorationSet): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  const iter = set.iter()
  while (iter.value) {
    spans.push({ from: iter.from, to: iter.to })
    iter.next()
  }
  return spans
}

class DeadWidget extends WidgetType {
  override eq(): boolean {
    return true
  }

  toDOM(): HTMLElement {
    throw new Error('兜底直测不渲染 DOM')
  }
}

describe('M1-34：trimCrossLineReplaces 兜底纯函数（红测主对象）', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('跨行 replace：整条丢弃并留一次告警（M1-34 组合帧兜底签名）', () => {
    const doc = docOf('标题\n正文')
    const poison = Decoration.set([Decoration.replace({}).range(0, 5)], true)
    const warn = vi.spyOn(console, 'warn')
    const result = trimCrossLineReplaces(poison, doc, 'trim-cross')
    expect(result.dropped).toBe(1)
    expect(spansOf(result.set)).toEqual([])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('M1-34 组合帧兜底')
  })

  test('零长 replace 不可构造（CM6 range() 验证）：插件通道没有退化 replace 的来源', () => {
    // CM6 6.43.15 dist 实证（node 探针，2026-11-15）：Decoration.replace 的
    // range(from, to) 对 from === to 抛 `Invalid range for replacement decoration`
    //（带不带 widget 同样拒）——退化零长 replace 在插件通道连构造都不可能。
    expect(() => Decoration.replace({}).range(1, 1)).toThrow(
      'Invalid range for replacement decoration',
    )
    expect(() => Decoration.replace({ widget: new DeadWidget() }).range(1, 1)).toThrow(
      'Invalid range for replacement decoration',
    )
  })

  test('退化零长 replace（区间被整段删空的 map 产物）：map 直接产出空集，trim 对空集 no-op', () => {
    // CM6 6.43.15 实证（node 探针，2026-11-15）：被整段删除的区间经 RangeSet.map
    // 直接产出空集，零长残留不落地——插件通道不存在退化 replace，trim 不可能
    // 见到它，退化语义由 map 空集达成（trim 的 collapsed 分支因不可达已删）。
    // 期望修正史（Chief 红测纪律）：初版断言 trim 返回 dropped=1——事实基座写错，
    // 假设了「map 会产出零长 replace 交给 trim 丢弃」，实际 map 层已消化为空集。
    // 修为 map 语义钉（map 空集 + trim no-op），不是实现让步/放宽断言。
    const base = Decoration.set([Decoration.replace({}).range(1, 2)], true)
    const degenerate = base.map(ChangeSet.of({ from: 1, to: 2 }, 2))
    expect(spansOf(degenerate)).toEqual([])
    const result = trimCrossLineReplaces(degenerate, docOf('a'), 'trim-degenerate')
    expect(result.dropped).toBe(0)
    expect(result.set).toBe(degenerate)
  })

  test('块级 point replace：整条丢弃（镜像 dist index.js:2802「Block decorations may not be specified via plugins」）', () => {
    const blockSpan = Decoration.set(
      [Decoration.replace({ block: true, widget: new DeadWidget() }).range(0, 2)],
      true,
    )
    const result = trimCrossLineReplaces(blockSpan, docOf('ab'), 'trim-block')
    expect(result.dropped).toBe(1)
    expect(spansOf(result.set)).toEqual([])
  })

  test('行内单行 replace：合法保留，快路径原集原样返回（稳态帧零成本）', () => {
    const fine = Decoration.set([Decoration.replace({}).range(0, 1)], true)
    const warn = vi.spyOn(console, 'warn')
    const result = trimCrossLineReplaces(fine, docOf('ab'), 'trim-inline')
    expect(result.dropped).toBe(0)
    expect(result.set).toBe(fine)
    expect(warn).not.toHaveBeenCalled()
  })

  test('跨行 mark：合法保留（CM6 只禁 replace 跨行，mark 跨行不裁）', () => {
    const marks = Decoration.set([Decoration.mark({ class: 'x' }).range(0, 5)], true)
    const result = trimCrossLineReplaces(marks, docOf('标题\n正文'), 'trim-mark')
    expect(result.dropped).toBe(0)
    expect(result.set).toBe(marks)
  })

  test('告警签名节流：同区域重复裁剪只 warn 一次（复用 M1-30 节流环，不随帧刷屏）', () => {
    const build = () => Decoration.set([Decoration.replace({}).range(0, 5)], true)
    const warn = vi.spyOn(console, 'warn')
    trimCrossLineReplaces(build(), docOf('标题\n正文'), 'trim-throttle')
    trimCrossLineReplaces(build(), docOf('标题\n正文'), 'trim-throttle')
    expect(warn).toHaveBeenCalledTimes(1)
  })
})
