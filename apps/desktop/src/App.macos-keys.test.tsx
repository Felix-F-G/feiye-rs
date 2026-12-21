// @vitest-environment jsdom
/**
 * m1-296（mac 让位）＋ m1-294（win 对齐 Typora）：渲染层键位，App 级 jsdom 腿。
 *
 * 为什么在 App 层：这些键全部挂在 App 的 `window` keydown 上，且「让位」的验收
 * 一半是**旧组合不再触发**——只测新键生效会漏掉「两边都还活着」这种最糟的形态。
 * 平台读数走 editor-core 的 seam（`main.tsx` 生产路径里由 preload 平台设一次），
 * 测试直接设 seam，不碰 `navigator.platform`（那会是第二套判据）。
 *
 * 表（win 列自 m1-294／1.12.0 起照 Typora Windows 官方表，两列同一枚）：
 * - 专注模式：win `F8`／mac `F8`
 * - 打字机：win `F9`／mac `F9`
 * - 侧栏：win `Ctrl+Shift+L`／mac `Cmd+Shift+L`
 * - 主题直切：win `Ctrl+Shift+T`／mac `Cmd+Option+L`
 * - 快速打开：win `Ctrl+P`／mac `Cmd+Shift+O`
 * mac 上 Windows 老组合不留第二入口；win 上 1.12.0 之前的老组合
 * （`Ctrl+Shift+D`／`Ctrl+Shift+T`／`Ctrl+\`）同样不留第二入口。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setKeymapPlatform } from '@md-studio/editor-core'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function sidebar(): HTMLElement | null {
  return container?.querySelector<HTMLElement>('.app__sidebar') ?? null
}

function statusText(): string {
  return container?.querySelector('.app__statusbar')?.textContent ?? ''
}

function themeAttr(): string | null {
  return document.documentElement.getAttribute('data-theme')
}

interface StoredEditor {
  readonly focusMode?: boolean
  readonly typewriterMode?: boolean
}

function storedEditor(): StoredEditor {
  const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
  if (raw === null) return {}
  return (JSON.parse(raw) as { editor?: StoredEditor }).editor ?? {}
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

/** 派发一次 window keydown（App 的键位面就挂在 window 上）。 */
async function press(key: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  await act(async () => {
    window.dispatchEvent(event)
  })
  await flush()
  return event
}

function seedSettings(theme: 'light' | 'dark' | 'system' = 'light'): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme,
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
  } as unknown as HostApi)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  const current = root
  root = null
  if (current) {
    await act(async () => {
      current.unmount()
    })
  }
  container?.remove()
  container = null
  delete (window as WindowWithBridge).__mdstudioTest
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  setKeymapPlatform(null)
  vi.restoreAllMocks()
})

describe('m1-296 mac 让位：新键生效', () => {
  it('F8 切专注、F9 切打字机（无修饰键，不进编辑器）', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    const f8 = await press('F8')
    expect(f8.defaultPrevented).toBe(true)
    expect(storedEditor().focusMode).toBe(true)
    expect(storedEditor().typewriterMode).toBe(false)

    await press('F9')
    expect(storedEditor().typewriterMode).toBe(true)
  })

  it('Cmd+Shift+L 收侧栏；Cmd+Option+L 切主题并报出 mac 键帽', async () => {
    setKeymapPlatform('mac')
    seedSettings('light')
    await mount()

    await press('l', { metaKey: true, shiftKey: true })
    expect(sidebar()).toBeNull()
    expect(testid('sidebar-reveal')).not.toBeNull()

    await press('l', { metaKey: true, altKey: true })
    expect(themeAttr()).toBe('dark')
    expect(statusText()).toContain('Cmd+Option+L')
  })

  it('Cmd+Shift+O 打开快速打开面板', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    const event = await press('o', { metaKey: true, shiftKey: true })
    expect(event.defaultPrevented).toBe(true)
    expect(testid('quick-open-input')).not.toBeNull()
  })
})

describe('m1-296 mac 让位：Windows 老组合不留第二入口', () => {
  it('Cmd+Shift+D／Cmd+Shift+T 不切模式', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    await press('d', { metaKey: true, shiftKey: true })
    await press('t', { metaKey: true, shiftKey: true })

    expect(storedEditor().focusMode).toBe(false)
    expect(storedEditor().typewriterMode).toBe(false)
  })

  it('Cmd+\\ 不碰侧栏、Cmd+P 不开快速打开', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    await press('\\', { metaKey: true })
    expect(sidebar()).not.toBeNull()

    await press('p', { metaKey: true })
    expect(testid('quick-open-input')).toBeNull()
  })
})

describe('m1-294 Windows 列：Typora 键生效、1.12.0 前的老组合不留第二入口', () => {
  it('F8／F9 双向切模式，Ctrl+Shift+D／Ctrl+Shift+T 不再触发', async () => {
    setKeymapPlatform('win')
    seedSettings()
    await mount()

    const f8 = await press('F8')
    expect(f8.defaultPrevented).toBe(true)
    expect(storedEditor().focusMode).toBe(true)
    expect(storedEditor().typewriterMode).toBe(false)

    await press('F8')
    expect(storedEditor().focusMode).toBe(false)

    await press('F9')
    expect(storedEditor().typewriterMode).toBe(true)
    expect(storedEditor().focusMode).toBe(false)

    await press('F9')
    expect(storedEditor().typewriterMode).toBe(false)

    // 老组合两列都不认：不 preventDefault（与 mac 侧 m1-296 的处置一致），也不留入口。
    const oldFocus = await press('d', { ctrlKey: true, shiftKey: true })
    expect(oldFocus.defaultPrevented).toBe(false)
    const oldTypewriter = await press('t', { ctrlKey: true, shiftKey: true })
    // `Ctrl+Shift+T` 在 win 上已改切主题（判据 5），所以这里看的是「不再切打字机」
    expect(oldTypewriter.defaultPrevented).toBe(true)
    expect(storedEditor().focusMode).toBe(false)
    expect(storedEditor().typewriterMode).toBe(false)
  })

  it('Ctrl+Shift+L 收侧栏（不再切主题），Ctrl+Shift+T 切主题并报出 win 键帽', async () => {
    setKeymapPlatform('win')
    seedSettings('light')
    await mount()
    expect(themeAttr()).toBe('light')

    await press('l', { ctrlKey: true, shiftKey: true })
    expect(sidebar()).toBeNull()
    expect(testid('sidebar-reveal')).not.toBeNull()
    expect(themeAttr()).toBe('light')

    await press('l', { ctrlKey: true, shiftKey: true })
    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()
    expect(themeAttr()).toBe('light')

    await press('t', { ctrlKey: true, shiftKey: true })
    expect(themeAttr()).toBe('dark')
    expect(statusText()).toContain('Ctrl+Shift+T')
    // 主题这一下不许顺带动侧栏
    expect(sidebar()).not.toBeNull()
  })

  it('Ctrl+\\ 不再碰侧栏，Ctrl+P 仍开快速打开（win 未动）', async () => {
    setKeymapPlatform('win')
    seedSettings()
    await mount()

    await press('\\', { ctrlKey: true })
    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()

    await press('p', { ctrlKey: true })
    expect(testid('quick-open-input')).not.toBeNull()
  })
})
