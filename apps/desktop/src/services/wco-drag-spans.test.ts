/**
 * M1-157 标题行拖动区几何（Chief #25126 ①）：按钮矩形一个像素都不进拖动区。
 *
 * 病根：`.app__bar` 整条 `-webkit-app-region: drag`，drag 区不把 click 交给子元素。
 * 处置配套两处——按钮声明 `no-drag`（styles.css，AppMenuBar.test.tsx 机读），
 * 可拖区域几何扣掉按钮矩形（本文件）。两条任一缺一条，顶栏按钮就是点不开。
 */
import { describe, expect, it } from 'vitest'

import { computeTitlebarDragSpans } from './wco-inset'

describe('computeTitlebarDragSpans', () => {
  it('按钮在左侧：可拖区域只剩按钮右边一段，左边缘到按钮左边为止', () => {
    // 标题行 1200px，按钮左 16 宽 28（padding 16 + 28）
    const spans = computeTitlebarDragSpans(1200, 16, 28)
    expect(spans).toEqual([
      { left: 0, width: 16 },
      { left: 44, width: 1156 },
    ])
  })

  it('按钮贴左边缘：只剩右边一段（不产生零宽区间）', () => {
    expect(computeTitlebarDragSpans(800, 0, 28)).toEqual([{ left: 28, width: 772 }])
  })

  it('按钮贴右边缘：只剩左边一段', () => {
    expect(computeTitlebarDragSpans(100, 72, 28)).toEqual([{ left: 0, width: 72 }])
  })

  it('任何一段都不与按钮矩形重叠（逐段核）', () => {
    const spans = computeTitlebarDragSpans(1000, 16, 28)
    for (const span of spans) {
      const spanEnd = span.left + span.width
      expect(spanEnd <= 16 || span.left >= 44).toBe(true)
    }
  })

  it('按钮越界（超出标题行宽）时按标题行裁剪，不给负数区间', () => {
    const spans = computeTitlebarDragSpans(60, 40, 100)
    expect(spans).toEqual([{ left: 0, width: 40 }])
    for (const span of spans) expect(span.width).toBeGreaterThan(0)
  })

  it('按钮左坐标为负：按 0 裁剪（防拖动区被算出空隙）', () => {
    expect(computeTitlebarDragSpans(100, -8, 20)).toEqual([{ left: 12, width: 88 }])
  })

  it('非法按钮入参按「整条可拖」防御（宁可整条拖，也不把按钮算进去）', () => {
    const whole = [{ left: 0, width: 900 }]
    expect(computeTitlebarDragSpans(900, Number.NaN, 28)).toEqual(whole)
    expect(computeTitlebarDragSpans(900, 16, 0)).toEqual(whole)
    expect(computeTitlebarDragSpans(900, 16, Number.POSITIVE_INFINITY)).toEqual(whole)
  })

  it('标题行宽度非法 → 空（没量到就不给区域）', () => {
    expect(computeTitlebarDragSpans(0, 16, 28)).toEqual([])
    expect(computeTitlebarDragSpans(Number.NaN, 16, 28)).toEqual([])
    expect(computeTitlebarDragSpans(-10, 16, 28)).toEqual([])
  })
})
