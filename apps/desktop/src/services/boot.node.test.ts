// @vitest-environment node
/**
 * R4-1a 回归（run 21 CI frontend）：`readBoot()` 在 **node 环境（无 window）** 必须安全返回
 * undefined，不能在默认参数里求值 `window` 抛 ReferenceError。
 * 现场：`anchor-link.test.ts` 是 node 环境，经 `createTauriHostBridge()` → `readBoot()` 无参。
 */
import { describe, expect, it } from 'vitest'
import { applyFirstFrame, readBoot } from './boot'
import { createTauriHostBridge, type TauriHostBridgeDeps } from './tauri-host-bridge'

describe('R4-1a readBoot（node 环境无 window）', () => {
  it('无 window：readBoot() 不抛、返回 undefined；applyFirstFrame 安全 no-op', () => {
    expect(typeof window).toBe('undefined')
    expect(() => readBoot()).not.toThrow()
    expect(readBoot()).toBeUndefined()
    expect(readBoot(undefined)).toBeUndefined()
    expect(() => applyFirstFrame(undefined)).not.toThrow()
  })

  it('node 环境经 createTauriHostBridge：readBoot() 无参安全，platform undefined / snapshot null / mica false', () => {
    const bridge = createTauriHostBridge({
      invoke: (async () => null) as unknown as TauriHostBridgeDeps['invoke'],
    })
    expect(bridge.platform).toBeUndefined()
    expect(bridge.settings?.snapshot()).toBeNull()
    expect(bridge.shell?.mica).toBe(false)
  })

  it('显式传 win（无 __FEIYE_BOOT__）仍返回 undefined；传合法对象可读', () => {
    expect(readBoot({} as unknown as Window)).toBeUndefined()
    expect(
      readBoot({
        __FEIYE_BOOT__: { platform: 'win32', settings: null, mica: false },
      } as unknown as Window),
    ).toEqual({ platform: 'win32', settings: null, mica: false })
  })
})
