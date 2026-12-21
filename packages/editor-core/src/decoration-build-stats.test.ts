// M1-103 第二笔（Chief 令 2026-11-19）：e2e 只读构建计数器的行为钉。
// 六个断言面对应 Chief 清单：未开启 get()=null、enable 幂等且开启即清零、reset 后
// 立即取全零、perBlock 按块索引、max 由 perBlock 派生、命中不计数（与 store 的
// hits/misses 交叉验证）。
// 模块态是单例（enabled 无关闭 API）：本文件首条用例必须在 enable 之前跑（vitest
// 文件内按定义序执行）；vitest 每文件独立模块图，不污染其他测试文件。
import { describe, expect, test } from 'vitest'
import {
  enableDecorationBuildStats,
  getDecorationBuildStats,
  recordDecorationBlockBuild,
  resetDecorationBuildStats,
} from './decoration-build-stats'
import { buildDecorationsCached, createDecorationBlockCache } from './decorations'
import { fakeRegistry } from './decorations.corpora'
import { parseDocument } from './scan'
import type { BuildDecorationsInput } from './decorations'
import type { WidgetRegistry } from './widget-api'

/** 与 decorations.cached.test.ts 的 inputOf 同形状：整篇输入构造。 */
function inputOf(doc: string, anchor: number, widgets: WidgetRegistry): BuildDecorationsInput {
  const parsed = parseDocument(doc)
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
  }
}

test('未开启时 get() 返回 null（桥降级路径：读数判 invalid，不当死仪器）', () => {
  expect(getDecorationBuildStats()).toBeNull()
})

describe('开启后的计数行为', () => {
  test('enable 幂等，且开启即清零', () => {
    enableDecorationBuildStats()
    recordDecorationBlockBuild(0)
    recordDecorationBlockBuild(1)
    expect(getDecorationBuildStats()!.total).toBe(2)
    // 幂等重入：不累加，且把观测窗清零（桥挂载语义——每次挂载从干净窗开始）。
    enableDecorationBuildStats()
    const stats = getDecorationBuildStats()
    expect(stats).not.toBeNull()
    expect(stats!.total).toBe(0)
    expect(stats!.perBlock).toEqual([])
    expect(stats!.maxPerBlockSinceReset).toBe(0)
  })

  test('reset 后立即取快照必须全零（保留开启态）', () => {
    recordDecorationBlockBuild(2)
    recordDecorationBlockBuild(2)
    expect(getDecorationBuildStats()!.total).toBe(2)
    resetDecorationBuildStats()
    const stats = getDecorationBuildStats()
    expect(stats).not.toBeNull()
    expect(stats!.total).toBe(0)
    expect(stats!.perBlock).toEqual([])
  })

  test('perBlock 按块索引累计；快照是拷贝，改快照不串内部', () => {
    resetDecorationBuildStats()
    recordDecorationBlockBuild(0)
    recordDecorationBlockBuild(0)
    recordDecorationBlockBuild(3)
    const stats = getDecorationBuildStats()!
    expect(stats.perBlock[0]).toBe(2)
    expect(stats.perBlock[1]).toBe(0)
    expect(stats.perBlock[3]).toBe(1)
    stats.perBlock[0] = 99
    expect(getDecorationBuildStats()!.perBlock[0]).toBe(2)
  })

  test('maxPerBlockSinceReset 由 perBlock 派生（不另设计数）', () => {
    resetDecorationBuildStats()
    recordDecorationBlockBuild(5)
    recordDecorationBlockBuild(1)
    recordDecorationBlockBuild(5)
    recordDecorationBlockBuild(5)
    const stats = getDecorationBuildStats()!
    expect(stats.maxPerBlockSinceReset).toBe(3)
    expect(stats.total).toBe(4)
  })

  test('命中不计数：第二遍构建全命中，total 不动（与 store.hits/misses 交叉）', () => {
    resetDecorationBuildStats()
    const doc = '```js\nlet a = 1\n```\n\n```js\nlet b = 2\n```\n'
    const widgets = fakeRegistry([])
    const cache = createDecorationBlockCache()
    // 第一遍：全 miss 重建——每块真实构建 +1，与 misses 同涨。
    buildDecorationsCached(inputOf(doc, 0, widgets), cache)
    const firstStats = getDecorationBuildStats()!
    const firstMisses = cache.misses
    expect(firstStats.total, '首遍真实构建必须逐块计数').toBe(firstMisses)
    expect(firstMisses).toBeGreaterThan(0)
    // 第二遍：同 doc 同键全命中——hits 同涨、misses 不动、计数器不动（环的病理是
    // 反复构建不是命中，Chief 口径）。
    buildDecorationsCached(inputOf(doc, 0, widgets), cache)
    expect(cache.hits).toBeGreaterThan(0)
    expect(cache.misses).toBe(firstMisses)
    expect(getDecorationBuildStats()!.total).toBe(firstStats.total)
  })
})
