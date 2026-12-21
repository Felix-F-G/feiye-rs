/**
 * M1-103 dev-only 装载阶段计时——开关语义与字段形状单测（Chief 令 2026-11-20：
 * 形制照 decoration-build-stats，独立单测钉住）。
 *
 * 钉住面：①未开启 getter 返 null、记录点哨兵直通；②幂等开启即清零；③reset 保留
 * 开启态清窗；④phases 键集冻结（22 名）；⑤计时数值＝performance.now 差值（mock
 * 脚本化，不依赖真实时钟）；⑥异步跨段 'na' 语义（无闭合跨段不填 0）；⑦rAF 闭合
 * 路径（stub 注入）；⑧viewToFirstFrame 独立槽；⑨高亮发起计数。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  enableBuildPhaseStats,
  getBuildPhaseStats,
  phaseBegin,
  phaseEnd,
  phaseFrameBegin,
  phaseViewBegin,
  recordHighlightInitiated,
  resetBuildPhaseStats,
} from './build-phase-stats'

const EXPECTED_PHASES = [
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
  'tabSwitchReconfigure',
  'focusModeSync',
  'typewriterModeSync',
] as const

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('build-phase-stats 开关语义', () => {
  it('未开启：getter 返 null、phaseBegin 返 0 哨兵、计数 no-op', () => {
    expect(getBuildPhaseStats()).toBeNull()
    expect(phaseBegin('fieldUpdate')).toBe(0)
    recordHighlightInitiated()
    // 开启后计数必须仍为 0——上面的 no-op 不留残账。
    enableBuildPhaseStats()
    expect(getBuildPhaseStats()!.highlightInitiatedBlocks).toBe(0)
  })

  it('phaseEnd 收到 0 哨兵 no-op（未开启直通的终点）', () => {
    enableBuildPhaseStats()
    expect(() => phaseEnd('fieldUpdate', 0)).not.toThrow()
    expect(getBuildPhaseStats()!.phases.fieldUpdate).toEqual({ totalMs: 0, count: 0, maxMs: 0 })
  })

  it('幂等开启即清零', () => {
    enableBuildPhaseStats()
    const t = phaseBegin('parseIncremental')
    phaseEnd('parseIncremental', t)
    recordHighlightInitiated()
    expect(getBuildPhaseStats()!.phases.parseIncremental.count).toBe(1)
    enableBuildPhaseStats()
    const stats = getBuildPhaseStats()!
    expect(stats.phases.parseIncremental).toEqual({ totalMs: 0, count: 0, maxMs: 0 })
    expect(stats.highlightInitiatedBlocks).toBe(0)
  })

  it('reset 保留开启态清窗', () => {
    enableBuildPhaseStats()
    const t = phaseBegin('decorateBuild')
    phaseEnd('decorateBuild', t)
    resetBuildPhaseStats()
    const stats = getBuildPhaseStats()!
    expect(stats).not.toBeNull()
    expect(stats.phases.decorateBuild).toEqual({ totalMs: 0, count: 0, maxMs: 0 })
  })
})

describe('build-phase-stats 字段形状', () => {
  it('phases 键集冻结：恰 22 名、无多余键', () => {
    enableBuildPhaseStats()
    const keys = Object.keys(getBuildPhaseStats()!.phases)
    expect(keys.sort()).toEqual([...EXPECTED_PHASES].sort())
  })

  it('计时数值＝performance.now 差值，totalMs/count/maxMs 累计正确', () => {
    enableBuildPhaseStats()
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValueOnce(100) // parseIncremental begin
    now.mockReturnValueOnce(150) // parseIncremental end
    const t1 = phaseBegin('parseIncremental')
    phaseEnd('parseIncremental', t1)
    now.mockReturnValueOnce(200) // parseIncremental begin #2
    now.mockReturnValueOnce(230) // parseIncremental end #2
    const t2 = phaseBegin('parseIncremental')
    phaseEnd('parseIncremental', t2)
    const e = getBuildPhaseStats()!.phases.parseIncremental
    expect(e.count).toBe(2)
    expect(e.totalMs).toBeCloseTo(80, 6)
    expect(e.maxMs).toBeCloseTo(50, 6)
  })

  it('嵌套阶段各自独立累计（fieldUpdate 包 parseIncremental）', () => {
    enableBuildPhaseStats()
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValueOnce(1000) // fieldUpdate begin
    now.mockReturnValueOnce(1010) // parseIncremental begin
    now.mockReturnValueOnce(1040) // parseIncremental end
    const tField = phaseBegin('fieldUpdate')
    const tParse = phaseBegin('parseIncremental')
    phaseEnd('parseIncremental', tParse)
    now.mockReturnValueOnce(1060) // fieldUpdate end
    phaseEnd('fieldUpdate', tField)
    const stats = getBuildPhaseStats()!.phases
    expect(stats.parseIncremental.totalMs).toBeCloseTo(30, 6)
    expect(stats.fieldUpdate.totalMs).toBeCloseTo(60, 6)
    expect(stats.fieldUpdate.count).toBe(1)
  })
})

describe('build-phase-stats 异步跨段', () => {
  it('无闭合跨段：dispatchToFirstFrameMs 报 na，不填 0', () => {
    enableBuildPhaseStats()
    phaseFrameBegin()
    const stats = getBuildPhaseStats()!
    expect(stats.dispatchToFirstFrameMs).toBe('na')
    expect(stats.dispatchToFirstFrame.count).toBe(0)
    expect(stats.dispatchToFirstFrame.firstMs).toBe('na')
  })

  it('rAF 闭合路径：stub 注入，首段值与计数正确', () => {
    enableBuildPhaseStats()
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      callbacks.push(cb)
      return 1
    })
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValueOnce(500) // frameBegin 起点
    phaseFrameBegin()
    now.mockReturnValueOnce(1500) // rAF 回调闭合
    expect(callbacks.length).toBe(1)
    callbacks[0]!(1500)
    const stats = getBuildPhaseStats()!
    expect(stats.dispatchToFirstFrameMs).toBeCloseTo(1000, 6)
    expect(stats.dispatchToFirstFrame.count).toBe(1)
    expect(stats.dispatchToFirstFrame.firstMs).toBeCloseTo(1000, 6)
    // 跨段已闭合：后续帧可开新跨段（slot 释放）。
    now.mockReturnValueOnce(2000)
    phaseFrameBegin()
    expect(callbacks.length).toBe(2)
  })

  it('跨段开口期间重复 begin 保留最早（装载帧优先）', () => {
    enableBuildPhaseStats()
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      callbacks.push(cb)
      return 1
    })
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValueOnce(100)
    phaseFrameBegin()
    phaseFrameBegin() // 应被忽略：slot 被占，早退且不消耗时钟脚本
    now.mockReturnValueOnce(300)
    callbacks[0]!(300)
    const stats = getBuildPhaseStats()!
    expect(stats.dispatchToFirstFrame.count).toBe(1)
    expect(stats.dispatchToFirstFrame.firstMs).toBeCloseTo(200, 6)
  })

  it('viewToFirstFrame 独立槽，不与 dispatchToFirstFrame 串账', () => {
    enableBuildPhaseStats()
    const callbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      callbacks.push(cb)
      return 1
    })
    const now = vi.spyOn(performance, 'now')
    now.mockReturnValueOnce(10) // frameBegin
    phaseFrameBegin()
    now.mockReturnValueOnce(20) // viewBegin
    phaseViewBegin()
    expect(callbacks.length).toBe(2)
    now.mockReturnValueOnce(120)
    callbacks[0]!(120) // dispatch 闭合：110
    now.mockReturnValueOnce(70)
    callbacks[1]!(70) // view 闭合：50
    const stats = getBuildPhaseStats()!
    expect(stats.dispatchToFirstFrame.firstMs).toBeCloseTo(110, 6)
    expect(stats.viewToFirstFrameMs).toBeCloseTo(50, 6)
  })
})

describe('build-phase-stats 高亮发起计数', () => {
  it('计数累计且随开启清零', () => {
    enableBuildPhaseStats()
    recordHighlightInitiated()
    recordHighlightInitiated()
    recordHighlightInitiated()
    expect(getBuildPhaseStats()!.highlightInitiatedBlocks).toBe(3)
    enableBuildPhaseStats()
    expect(getBuildPhaseStats()!.highlightInitiatedBlocks).toBe(0)
  })
})
