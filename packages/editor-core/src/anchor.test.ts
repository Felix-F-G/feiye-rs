import { describe, expect, test } from 'vitest'
import { adjustScrollForAnchor, stackTop, type BlockBox } from './anchor'

function boxes(heights: readonly number[]): BlockBox[] {
  return stackTop(heights.map((height, index) => ({ from: index * 10, height })))
}

/** 锚点块在视口里的相对位置 = 块顶 - scrollTop；补偿正确时前后相等。 */
function viewportOffset(list: readonly BlockBox[], anchorFrom: number, scrollTop: number): number {
  const box = list.find((b) => b.from === anchorFrom)
  return (box?.top ?? Number.NaN) - scrollTop
}

describe('adjustScrollForAnchor（ADR-0001 §适配与生命周期 第 6 条）', () => {
  test('字体到达后上方占位块变高：锚点块视口相对位置不变', () => {
    const before = boxes([100, 200, 300])
    const after = boxes([150, 200, 300])
    const scrollTop = 50
    const result = adjustScrollForAnchor({
      anchorFrom: 10,
      scrollTop,
      before,
      after,
    })
    expect(result.delta).toBe(50)
    expect(result.scrollTop).toBe(100)
    expect(viewportOffset(after, 10, result.scrollTop)).toBe(viewportOffset(before, 10, scrollTop))
  })

  test('锚点块自身变高：不动 scrollTop', () => {
    const before = boxes([100, 200])
    const after = boxes([100, 260])
    const result = adjustScrollForAnchor({ anchorFrom: 10, scrollTop: 40, before, after })
    expect(result.delta).toBe(0)
    expect(result.scrollTop).toBe(40)
  })

  test('锚点块在 before/after 里都找不到：不动，也不甩到文档开头', () => {
    const result = adjustScrollForAnchor({
      anchorFrom: 999,
      scrollTop: 120,
      before: boxes([100]),
      after: boxes([200]),
    })
    expect(result).toEqual({ scrollTop: 120, delta: 0 })
  })

  test('向上修正不会变成负 scrollTop', () => {
    const result = adjustScrollForAnchor({
      anchorFrom: 10,
      scrollTop: 20,
      before: boxes([100, 200]),
      after: boxes([40, 200]),
    })
    expect(result.delta).toBe(-60)
    expect(result.scrollTop).toBe(0)
  })
})

describe('stackTop', () => {
  test('按高度累加出文档坐标 top', () => {
    expect(boxes([10, 20, 30]).map((box) => box.top)).toEqual([0, 10, 30])
  })
})
