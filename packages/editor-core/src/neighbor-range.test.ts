/**
 * M1-230：增量对位邻域纯函数 `neighborRange`（TDD 先红）。
 *
 * 语义：被变更区间（A 侧 [changeFrom, changeTo]，闭端点）「碰到」的顶层子树，
 * 下标区间向两侧各扩 1 棵（clamp 到首尾）；一棵都没碰到时返回 null；
 * 尚未接入，接线后由调用方沿旧路回退全量对位。每条用例只钉一条分支，
 * 断言到精确的 start/end。
 */
import { describe, expect, test } from 'vitest'
import { neighborRange } from './scan'

const fiveBlocks = [
  { from: 0, to: 10 },
  { from: 12, to: 22 },
  { from: 24, to: 40 },
  { from: 42, to: 50 },
  { from: 52, to: 60 },
]

describe('neighborRange', () => {
  test('块内变更只命中该块：输出恰为该块 ±1 棵', () => {
    expect(neighborRange(fiveBlocks, 27, 29)).toEqual({ start: 1, end: 3 })
  })

  test('点插入恰落在块尾边界（=spans[2].to）：该块被命中', () => {
    expect(neighborRange(fiveBlocks, 40, 40)).toEqual({ start: 1, end: 3 })
  })

  test('点插入恰落在后一块首边界（=spans[3].from）：该块被命中', () => {
    expect(neighborRange(fiveBlocks, 42, 42)).toEqual({ start: 2, end: 4 })
  })

  test('删掉两块之间的换行缝：两侧块都命中', () => {
    // spans[2].to=40、spans[3].from=42，删除 [40,42] 两条边界都被闭端点碰到
    expect(neighborRange(fiveBlocks, 40, 42)).toEqual({ start: 1, end: 4 })
  })

  test('变更横跨两块：命中 = 两块及其间所有块', () => {
    expect(neighborRange(fiveBlocks, 15, 45)).toEqual({ start: 0, end: 4 })
  })

  test('点变更严格落在空行缝内（两块间 ≥2 换行）：无块命中 → null', () => {
    // "abc\n\n### h"：段 [0,3)，空行位 4，标题 [5,11)
    const spans = [
      { from: 0, to: 3 },
      { from: 5, to: 11 },
    ]
    expect(neighborRange(spans, 4, 4)).toBeNull()
  })

  test('空块序列 → null', () => {
    expect(neighborRange([], 0, 5)).toBeNull()
  })

  test('文档首：变更命中首块 → 下界 clamp 到 0', () => {
    expect(neighborRange(fiveBlocks, 0, 1)).toEqual({ start: 0, end: 1 })
  })

  test('文档尾：变更命中末块 → 上界 clamp 到末下标', () => {
    expect(neighborRange(fiveBlocks, 55, 60)).toEqual({ start: 3, end: 4 })
  })

  test('单块文档：±1 两侧都 clamp 到 [0,0]', () => {
    expect(neighborRange([{ from: 0, to: 9 }], 3, 4)).toEqual({ start: 0, end: 0 })
  })
})
