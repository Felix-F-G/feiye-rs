/**
 * M1-103 装载阶段计时桥工厂（`createBuildPhaseStatsBridge`）单测。
 *
 * 只钉**桥这一层**的三条纪律（Chief 2026-11-20 令）：
 * ① 构造即 `enableBuildPhaseStats()` 一次——「桥挂载自动开启」的机器可读面；
 * ② get 纯透传：返回的就是实现侧那一个快照对象（`toBe` 同一引用），桥内不派生、不改写；
 * ③ reset 原样转发；桥对象只有三个方法键，不自留计时状态。
 *
 * 计数语义（19 阶段累计、跨段 `'na'`、未开启 null、enable 幂等开启即清零）归
 * editor-core 自己的 `build-phase-stats.test.ts`；本文件不重复造第二份。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BuildPhaseStats } from '@md-studio/editor-core'

const PHASE_NAMES = [
  'docMaterialize',
  'parseIncremental',
  'parseTree',
  'scanBlocks',
  'linkFootnoteIndex',
  'buildInput',
  'decorateBuild',
  'specsSort',
  'consumeBlockSpecs',
  'decorationSet',
  'fieldUpdate',
  'stateCreate',
  'syncViewportSnapshot',
  'ensureVisibleSyntax',
  'syntaxDirtyRanges',
  'chunkWindowMap',
  'syntaxInvalidate',
  'codeExtract',
  'lezerHighlight',
] as const

/** 夹具：19 阶段全零，`viewToFirstFrame` 与高亮计数给非零值——任一字段被改写这里必红。 */
const FIXTURE: BuildPhaseStats = {
  phases: Object.fromEntries(
    PHASE_NAMES.map((name) => [name, { totalMs: 0, count: 0, maxMs: 0 }]),
  ) as BuildPhaseStats['phases'],
  dispatchToFirstFrameMs: 'na',
  dispatchToFirstFrame: { totalMs: 0, count: 0, maxMs: 0, firstMs: 'na' },
  viewToFirstFrameMs: 12.5,
  viewToFirstFrame: { totalMs: 12.5, count: 1, maxMs: 12.5, firstMs: 12.5 },
  highlightInitiatedBlocks: 42,
}

const hooks = vi.hoisted(() => ({
  enable: vi.fn<() => void>(),
  reset: vi.fn<() => void>(),
  get: vi.fn<() => BuildPhaseStats | null>(),
}))

vi.mock('@md-studio/editor-core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@md-studio/editor-core')>()
  return {
    ...actual,
    enableBuildPhaseStats: () => hooks.enable(),
    getBuildPhaseStats: () => hooks.get(),
    resetBuildPhaseStats: () => hooks.reset(),
  }
})

const { createBuildPhaseStatsBridge } = await import('./test-bridge')
type MdStudioTestBridge = import('./test-bridge').MdStudioTestBridge

type BridgeStats = NonNullable<ReturnType<MdStudioTestBridge['getBuildPhaseStats']>>
type OneWayAssignable<A, B> = [A] extends [B] ? true : false

describe('createBuildPhaseStatsBridge（M1-103 桥面）', () => {
  beforeEach(() => {
    hooks.enable.mockClear()
    hooks.reset.mockClear()
    hooks.get.mockReset()
    hooks.get.mockReturnValue(FIXTURE)
  })

  it('构造即 enable（先 enable 再挂方法），且只调一次', () => {
    createBuildPhaseStatsBridge()
    expect(hooks.enable).toHaveBeenCalledTimes(1)
    expect(hooks.get).not.toHaveBeenCalled()
    expect(hooks.reset).not.toHaveBeenCalled()
  })

  it('get 纯透传：返回实现侧同一快照对象，不改写字段', () => {
    const bridge = createBuildPhaseStatsBridge()
    const snapshot = bridge.getBuildPhaseStats()

    expect(snapshot).toBe(FIXTURE)
    expect(snapshot?.viewToFirstFrameMs).toBe(12.5)
    expect(snapshot?.dispatchToFirstFrameMs).toBe('na')
    expect(snapshot?.highlightInitiatedBlocks).toBe(42)
    expect(
      Object.values(snapshot?.phases ?? {}).every(
        (entry) => entry.totalMs === 0 && entry.count === 0 && entry.maxMs === 0,
      ),
    ).toBe(true)
  })

  it('未开启（实现侧返 null）时原样透传 null，不顶替零值', () => {
    hooks.get.mockReturnValue(null)
    const bridge = createBuildPhaseStatsBridge()
    expect(bridge.getBuildPhaseStats()).toBeNull()
  })

  it('reset 原样转发，不清空桥面', () => {
    const bridge = createBuildPhaseStatsBridge()
    bridge.resetBuildPhaseStats()
    expect(hooks.reset).toHaveBeenCalledTimes(1)
    expect(bridge.getBuildPhaseStats()).toBe(FIXTURE)
  })

  it('桥对象只有三个方法键，不自留计时状态', () => {
    const bridge = createBuildPhaseStatsBridge()
    expect(Object.keys(bridge).sort()).toEqual([
      'enableBuildPhaseStats',
      'getBuildPhaseStats',
      'resetBuildPhaseStats',
    ])
  })

  it('结构钉：Pick<MdStudioTestBridge, 三方法>，读数形状与 editor-core 双向可赋值', () => {
    const bridge: Pick<
      MdStudioTestBridge,
      'enableBuildPhaseStats' | 'resetBuildPhaseStats' | 'getBuildPhaseStats'
    > = createBuildPhaseStatsBridge()
    expect(bridge.enableBuildPhaseStats).toBeTypeOf('function')
    expect(bridge.resetBuildPhaseStats).toBeTypeOf('function')
    expect(bridge.getBuildPhaseStats).toBeTypeOf('function')

    const bridgeToEditor: OneWayAssignable<BridgeStats, BuildPhaseStats> = true
    const editorToBridge: OneWayAssignable<BuildPhaseStats, BridgeStats> = true
    expect(bridgeToEditor && editorToBridge).toBe(true)
  })
})
