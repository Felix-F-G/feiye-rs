import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, serializeSettings } from '@md-studio/host'
import {
  LEGACY_SETTINGS_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  createLocalSettingsStore,
  type KeyValueStorage,
} from './local-settings'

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
    dump: () => data,
  }
}

describe('createLocalSettingsStore', () => {
  it('没有可用存储时退成默认值 + 内存生效（不抛）', () => {
    const store = createLocalSettingsStore(null)
    expect(store.get()).toEqual(DEFAULT_SETTINGS)
    expect(() => store.update({ sidebar: { width: 320 } })).not.toThrow()
    expect(store.get().sidebar.width).toBe(320)
  })

  it('宽度落到 localStorage 的固定 key，重新建 store 能读回来（重启恢复）', () => {
    const storage = fakeStorage()
    createLocalSettingsStore(storage).update({ sidebar: { width: 377, collapsed: false } })
    expect(storage.dump()[SETTINGS_STORAGE_KEY]).toContain('377')
    expect(createLocalSettingsStore(storage).get().sidebar.width).toBe(377)
  })

  it('存储里是坏 JSON / 别人的东西时退回默认值，不抛', () => {
    const storage = fakeStorage({ [SETTINGS_STORAGE_KEY]: '{not json' })
    expect(createLocalSettingsStore(storage).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('getItem 抛错（存储被禁用）时按无设置处理，不抛', () => {
    const storage = fakeStorage()
    storage.getItem = () => {
      throw new Error('SecurityError')
    }
    expect(() => createLocalSettingsStore(storage)).not.toThrow()
    expect(createLocalSettingsStore(storage).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('定名迁移：旧 key 有值、新 key 无 → 建 store 时新 key 接管同值，旧 key 字节原样保留', () => {
    const legacyRaw = serializeSettings({ ...DEFAULT_SETTINGS, sidebar: { width: 411, collapsed: false } })
    const storage = fakeStorage({ [LEGACY_SETTINGS_STORAGE_KEY]: legacyRaw })

    const store = createLocalSettingsStore(storage)

    expect(storage.dump()[SETTINGS_STORAGE_KEY]).toBe(legacyRaw)
    expect(store.get().sidebar.width).toBe(411)
    expect(storage.dump()[LEGACY_SETTINGS_STORAGE_KEY]).toBe(legacyRaw)
  })

  it('定名迁移：新 key 已有值 → 新值优先，旧 key 一个字节都不动', () => {
    const legacyRaw = serializeSettings({ ...DEFAULT_SETTINGS, sidebar: { width: 411, collapsed: false } })
    const currentRaw = serializeSettings({ ...DEFAULT_SETTINGS, sidebar: { width: 500, collapsed: false } })
    const storage = fakeStorage({
      [LEGACY_SETTINGS_STORAGE_KEY]: legacyRaw,
      [SETTINGS_STORAGE_KEY]: currentRaw,
    })

    expect(createLocalSettingsStore(storage).get().sidebar.width).toBe(500)
    expect(storage.dump()[LEGACY_SETTINGS_STORAGE_KEY]).toBe(legacyRaw)
  })

  it('定名迁移之后改设置只写新 key，旧 key 字节不变', () => {
    const legacyRaw = serializeSettings({ ...DEFAULT_SETTINGS, sidebar: { width: 411, collapsed: false } })
    const storage = fakeStorage({ [LEGACY_SETTINGS_STORAGE_KEY]: legacyRaw })
    createLocalSettingsStore(storage)

    createLocalSettingsStore(storage).update({ sidebar: { width: 377, collapsed: false } })

    expect(storage.dump()[SETTINGS_STORAGE_KEY]).toContain('377')
    expect(storage.dump()[LEGACY_SETTINGS_STORAGE_KEY]).toBe(legacyRaw)
  })

  it('定名迁移是字节级照抄：旧 key 是坏 JSON 也原样复制，读取侧照常退默认值', () => {
    const storage = fakeStorage({ [LEGACY_SETTINGS_STORAGE_KEY]: '{not json' })

    expect(createLocalSettingsStore(storage).get()).toEqual(DEFAULT_SETTINGS)
    expect(storage.dump()[SETTINGS_STORAGE_KEY]).toBe('{not json')
  })
})
