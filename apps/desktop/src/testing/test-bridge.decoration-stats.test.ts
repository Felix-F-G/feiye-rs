/**
 * M1-103 装饰构建计数器桥工厂（`createDecorationBuildStatsBridge`）单测。
 *
 * 本文件只钉**桥这一层**的三条纪律（Chief 2026-11-19 令：挂载先 enable，再挂 get/reset；
 * 纯透传零派生；null 不顶替）：
 * ① 构造即调用 `enableDecorationBuildStats()` 一次——「先 enable」的机器可读面；
 * ② get 原样返回实现侧读数——故意给一份「max 与 perBlock 不一致」的夹具，若桥内另算
 *    `maxPerBlockSinceReset` 就会改写字段、这里必红；
 * ③ reset 调用原样转发；桥对象只有两个方法键，不自留计数状态。
 *
 * 计数语义（未开启 null、enable 幂等开启即清零、reset 后全零、perBlock 索引、
 * 命中不计数）归 editor-core 自己的 `decoration-build-stats.test.ts`；真树上的
 * `resetVerified` 全零门归 e2e 探针——本文件不重复造第二份。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** 夹具：`maxPerBlockSinceReset` 故意不等于 `max(perBlock)`——只为抓「桥内另算」。 */
const FIXTURE = { total: 9, maxPerBlockSinceReset: 7, perBlock: [2, 1] } as const

const counters = vi.hoisted(() => ({
  enable: vi.fn<() => void>(),
  reset: vi.fn<() => void>(),
  get: vi.fn<() => { total: number; maxPerBlockSinceReset: number; perBlock: number[] }>(),
}))

vi.mock('@md-studio/editor-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@md-studio/editor-core')>()
  return {
    ...actual,
    enableDecorationBuildStats: () => counters.enable(),
    getDecorationBuildStats: () => counters.get(),
    resetDecorationBuildStats: () => counters.reset(),
  }
})

const { createDecorationBuildStatsBridge } = await import('./test-bridge')
type MdStudioTestBridge = import('./test-bridge').MdStudioTestBridge

type BridgeStats = NonNullable<ReturnType<MdStudioTestBridge['getDecorationBuildStats']>>
type OneWayAssignable<A, B> = [A] extends [B] ? true : false

describe('createDecorationBuildStatsBridge（M1-103 桥面）', () => {
  beforeEach(() => {
    counters.enable.mockClear()
    counters.reset.mockClear()
    counters.get.mockReset()
    counters.get.mockImplementation(() => ({
      total: FIXTURE.total,
      maxPerBlockSinceReset: FIXTURE.maxPerBlockSinceReset,
      perBlock: [...FIXTURE.perBlock],
    }))
  })

  it('构造即 enable（先 enable 再挂 get/reset），且只调一次', () => {
    createDecorationBuildStatsBridge()
    expect(counters.enable).toHaveBeenCalledTimes(1)
    expect(counters.get).not.toHaveBeenCalled()
    expect(counters.reset).not.toHaveBeenCalled()
  })

  it('get 纯透传：字段原样、不另算 max', () => {
    const bridge = createDecorationBuildStatsBridge()
    const snapshot = bridge.getDecorationBuildStats()

    expect(snapshot).not.toBeNull()
    // 核心断言：max 原样 7，而不是按 perBlock 重算出来的 2（桥内派生即红）
    expect(snapshot).toEqual(FIXTURE)
    expect(snapshot?.maxPerBlockSinceReset).toBe(7)
    expect(Math.max(...(snapshot?.perBlock ?? []))).toBe(2)
    // 与实现侧同一次调用的读数深度相等（同一份形状，不加工字段）
    expect(snapshot).toEqual(counters.get())
    expect(counters.get).toHaveBeenCalledTimes(2)
  })

  it('reset 原样转发，不清空桥面', () => {
    const bridge = createDecorationBuildStatsBridge()
    bridge.resetDecorationBuildStats()
    expect(counters.reset).toHaveBeenCalledTimes(1)
    expect(bridge.getDecorationBuildStats()).not.toBeNull()
  })

  it('桥对象只有两个方法键，不自留计数状态', () => {
    const bridge = createDecorationBuildStatsBridge()
    expect(Object.keys(bridge).sort()).toEqual(['getDecorationBuildStats', 'resetDecorationBuildStats'])
  })

  it('结构钉：Pick<MdStudioTestBridge, 两方法>，读数形状双向可赋值', () => {
    const bridge: Pick<MdStudioTestBridge, 'getDecorationBuildStats' | 'resetDecorationBuildStats'> =
      createDecorationBuildStatsBridge()
    expect(bridge.getDecorationBuildStats).toBeTypeOf('function')
    expect(bridge.resetDecorationBuildStats).toBeTypeOf('function')

    type EditorStats = NonNullable<ReturnType<typeof counters.get>> & {}
    const bridgeToEditor: OneWayAssignable<BridgeStats, EditorStats> = true
    const editorToBridge: OneWayAssignable<EditorStats, BridgeStats> = true
    expect(bridgeToEditor && editorToBridge).toBe(true)
  })
})
