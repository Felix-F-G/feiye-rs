/**
 * M1-241 恢复出厂设置的单测（Node 腿，无 jsdom）。
 *
 * 钉三件事：
 * 1. 改乱 → 恢复 → **逐键**等于 `DEFAULT_SETTINGS`（不是「看起来像默认」）；
 * 2. 最近打开列表不属于恢复面，值原样保留；
 * 3. 形状轴（M1-251）也归这份出厂表：设置风 → 恢复 → 邮件风，且落盘同值。
 */
import { DEFAULT_SETTINGS, serializeSettings, type SettingsStore } from '@md-studio/host'
import { describe, expect, it } from 'vitest'

import {
  SETTINGS_STORAGE_KEY,
  createLocalSettingsStore,
  type KeyValueStorage,
} from './local-settings'
import { defaultSettingsPatch, resetSettingsToDefaults } from './reset-settings'

function fakeStorage(
  initial: Record<string, string> = {},
): KeyValueStorage & { raw: Map<string, string> } {
  const raw = new Map<string, string>(Object.entries(initial))
  return {
    raw,
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => void raw.set(key, value),
    removeItem: (key) => void raw.delete(key),
  }
}

/** 把每一组都改成非默认值（照「用户折腾过一轮再点恢复」的样子造）。 */
function messUp(store: SettingsStore): void {
  store.update({
    // 形状轴（M1-250）：出厂是邮件风，这里改到设置风，恢复必须能把它拉回来
    style: 'settings',
    theme: 'dark',
    sidebar: { width: 377, collapsed: true },
    autosave: { enabled: false, intervalMs: 9000 },
    editor: { fontSize: 21, focusMode: true, typewriterMode: true },
    recentFiles: ['C:\\docs\\b.md', 'C:\\docs\\a.md'],
  })
}

describe('M1-241 恢复出厂设置', () => {
  it('改乱后恢复：每一组设置逐键回到出厂值', () => {
    const store = createLocalSettingsStore(fakeStorage())
    messUp(store)
    expect(store.get().theme).toBe('dark')
    expect(store.get().style).toBe('settings')

    const restored = resetSettingsToDefaults(store)

    // 逐键比对——先钉值，再钉「get() 与 update 的返回值一致」
    expect(restored.style).toBe(DEFAULT_SETTINGS.style)
    expect(restored.theme).toBe(DEFAULT_SETTINGS.theme)
    expect(restored.sidebar.width).toBe(DEFAULT_SETTINGS.sidebar.width)
    expect(restored.sidebar.collapsed).toBe(DEFAULT_SETTINGS.sidebar.collapsed)
    expect(restored.autosave.enabled).toBe(DEFAULT_SETTINGS.autosave.enabled)
    expect(restored.autosave.intervalMs).toBe(DEFAULT_SETTINGS.autosave.intervalMs)
    expect(restored.editor.fontSize).toBe(DEFAULT_SETTINGS.editor.fontSize)
    expect(restored.editor.focusMode).toBe(DEFAULT_SETTINGS.editor.focusMode)
    expect(restored.editor.typewriterMode).toBe(DEFAULT_SETTINGS.editor.typewriterMode)
    expect(store.get()).toEqual(restored)
  })

  it('恢复后除最近打开外每一项都等于默认表（防「只恢复了一半」）', () => {
    const store = createLocalSettingsStore(fakeStorage())
    messUp(store)
    resetSettingsToDefaults(store)
    expect({ ...store.get(), recentFiles: DEFAULT_SETTINGS.recentFiles }).toEqual(DEFAULT_SETTINGS)
  })

  it('最近打开列表不在恢复面：值原样保留', () => {
    const store = createLocalSettingsStore(fakeStorage())
    messUp(store)
    resetSettingsToDefaults(store)
    expect(store.get().recentFiles).toEqual(['C:\\docs\\b.md', 'C:\\docs\\a.md'])
  })

  it('恢复会写回后端：存储里的 JSON 就是恢复后的整份设置', () => {
    const storage = fakeStorage()
    const store = createLocalSettingsStore(storage)
    messUp(store)
    resetSettingsToDefaults(store)
    const persisted = storage.raw.get(SETTINGS_STORAGE_KEY) ?? ''
    expect(JSON.parse(persisted)).toEqual(store.get())
    expect(persisted).toBe(serializeSettings(store.get()))
  })

  it('出厂补丁不含最近打开这个键（补丁层面就碰不到它）', () => {
    const patch = defaultSettingsPatch()
    expect('recentFiles' in patch).toBe(false)
  })

  it('M1-251：当前是设置风 → 恢复出厂 → 回到邮件风（形状轴不漏）', () => {
    const storage = fakeStorage()
    const store = createLocalSettingsStore(storage)
    // 用户只切过皮：其余组仍是出厂值，恢复必须**照样**把形状轴拉回默认
    store.update({ style: 'settings' })
    expect(store.get().style).toBe('settings')

    resetSettingsToDefaults(store)

    expect(store.get().style).toBe('outlook')
    expect(store.get().style).toBe(DEFAULT_SETTINGS.style)
    // 不只是内存值：落盘那份也必须是邮件风，否则下次启动又回到设置风
    const persisted = JSON.parse(storage.raw.get(SETTINGS_STORAGE_KEY) ?? '{}') as {
      style?: string
    }
    expect(persisted.style).toBe('outlook')
  })
})
