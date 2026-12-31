import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, serializeSettings } from '@md-studio/host'
import type { HostSettingsBridge } from '../shared/api'
import { createSettingsRuntime, resolveTheme } from './settings-runtime'
import { SETTINGS_STORAGE_KEY, type KeyValueStorage } from './local-settings'

function fakeBridge(
  initial: string | null,
  overrides: Partial<HostSettingsBridge> = {},
): HostSettingsBridge & { writes: string[]; emitChanged(raw: string): void } {
  const writes: string[] = []
  const listeners = new Set<(raw: string) => void>()
  return {
    snapshot: () => initial,
    read: () => Promise.resolve({ raw: initial, problem: 'ok' }),
    write: (raw: string) => {
      writes.push(raw)
      return Promise.resolve(raw)
    },
    onChanged: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    writes,
    emitChanged(raw: string): void {
      for (const listener of listeners) listener(raw)
    },
    ...overrides,
  }
}

function fakeStorage(initial: Record<string, string> = {}): KeyValueStorage & {
  dump(): Record<string, string>
} {
  const data = { ...initial }
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value
    },
    removeItem: (key) => {
      delete data[key]
    },
    dump: () => ({ ...data }),
  }
}

describe('resolveTheme', () => {
  it('light/dark 原样；system 跟随系统偏好', () => {
    expect(resolveTheme('light', true)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })
})

describe('createSettingsRuntime（Electron：userData 经 IPC）', () => {
  it('首帧用同步快照：宽度/主题立刻生效，不需要等异步 IPC', () => {
    const bridge = fakeBridge(
      serializeSettings({
        version: 3,
        style: DEFAULT_SETTINGS.style,
        sidebar: { width: 340, collapsed: true },
        theme: 'dark',
        autosave: { enabled: true, intervalMs: 2000 },
        editor: { ...DEFAULT_SETTINGS.editor, fontSize: 18 },
        recentFiles: [],
        eyeCare: false,
        lastOpenDirs: DEFAULT_SETTINGS.lastOpenDirs,
      }),
    )
    const runtime = createSettingsRuntime({ bridge })
    expect(runtime.backend).toBe('userData')
    expect(runtime.store.get().sidebar.width).toBe(340)
    expect(runtime.store.get().theme).toBe('dark')
    expect(runtime.store.get().editor.fontSize).toBe(18)
  })

  it('快照为空（首次启动）→ 默认值', () => {
    const runtime = createSettingsRuntime({ bridge: fakeBridge(null) })
    expect(runtime.store.get()).toEqual(DEFAULT_SETTINGS)
  })

  it('update 会经 IPC 把整份 JSON 递给 main（落盘由 main 负责）', () => {
    const bridge = fakeBridge(null)
    const runtime = createSettingsRuntime({ bridge })
    runtime.store.update({ editor: { fontSize: 20 } })
    expect(bridge.writes).toHaveLength(1)
    expect(JSON.parse(bridge.writes[0] ?? '{}').editor.fontSize).toBe(20)
  })

  it('IPC 写失败不许把设置 UI 炸掉（磁盘满/只读盘）', async () => {
    const bridge = fakeBridge(null, { write: () => Promise.reject(new Error('EACCES')) })
    const runtime = createSettingsRuntime({ bridge })
    expect(() => runtime.store.update({ theme: 'dark' })).not.toThrow()
    expect(runtime.store.get().theme).toBe('dark')
    await Promise.resolve()
  })

  it('别的窗口广播改动 → 本窗口回流，且不再写回 main（不 ping-pong）', () => {
    const bridge = fakeBridge(null)
    const runtime = createSettingsRuntime({ bridge })
    const seen: string[] = []

    const off = runtime.subscribeExternal((settings) => {
      seen.push(settings.theme)
    })
    bridge.emitChanged(
      serializeSettings({ ...DEFAULT_SETTINGS, theme: 'dark', sidebar: { width: 300, collapsed: false } }),
    )

    expect(seen).toEqual(['dark'])
    expect(runtime.store.get().sidebar.width).toBe(300)
    expect(bridge.writes).toHaveLength(0)

    off()
    bridge.emitChanged(serializeSettings({ ...DEFAULT_SETTINGS, theme: 'light' }))
    expect(seen).toEqual(['dark'])
  })

  it('广播来的坏 JSON 不改动当前设置', () => {
    const bridge = fakeBridge(null)
    const runtime = createSettingsRuntime({ bridge })
    runtime.store.update({ theme: 'dark' })
    runtime.subscribeExternal(() => undefined)
    bridge.emitChanged('{')
    expect(runtime.store.get().theme).toBe('dark')
  })

  it('diagnose 把启动问题原样透出（损坏 / 迁移）', async () => {
    const corrupt = createSettingsRuntime({ bridge: fakeBridge(null, { read: () => Promise.resolve({ raw: '{', problem: 'corrupt' }) }) })
    await expect(corrupt.diagnose()).resolves.toBe('corrupt')

    const broken = createSettingsRuntime({ bridge: fakeBridge(null, { read: () => Promise.reject(new Error('ipc 挂了')) }) })
    await expect(broken.diagnose()).resolves.toBe('empty')
  })
})

describe('createSettingsRuntime（浏览器：localStorage）', () => {
  it('没有 Electron 桥时退回 localStorage，改动能跨「重启」读回', () => {
    const storage = fakeStorage()
    const runtime = createSettingsRuntime({ bridge: undefined, storage })
    expect(runtime.backend).toBe('localStorage')

    runtime.store.update({ theme: 'dark', sidebar: { width: 311 } })
    expect(JSON.parse(storage.dump()[SETTINGS_STORAGE_KEY] ?? '{}').sidebar.width).toBe(311)

    const restarted = createSettingsRuntime({ bridge: undefined, storage })
    expect(restarted.store.get().theme).toBe('dark')
    expect(restarted.store.get().sidebar.width).toBe(311)
  })

  it('隐私模式（localStorage 访问即抛）退回内存后端，设置本次会话仍生效', () => {
    const runtime = createSettingsRuntime({ bridge: undefined, storage: null })
    expect(runtime.backend).toBe('memory')
    expect(() => runtime.store.update({ theme: 'dark' })).not.toThrow()
    expect(runtime.store.get().theme).toBe('dark')
  })

  it('浏览器模式没有跨窗口广播：subscribeExternal 是 no-op', () => {
    const runtime = createSettingsRuntime({ bridge: undefined, storage: fakeStorage() })
    const off = runtime.subscribeExternal(vi.fn())
    expect(() => off()).not.toThrow()
  })

  it('浏览器模式 diagnose 恒为 ok', async () => {
    await expect(createSettingsRuntime({ bridge: undefined, storage: fakeStorage() }).diagnose()).resolves.toBe('ok')
  })
})
