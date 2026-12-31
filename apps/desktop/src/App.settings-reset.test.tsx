// @vitest-environment jsdom
/**
 * M1-241 恢复出厂设置，App 级 jsdom 腿。
 *
 * 为什么是 App 级：本票的用户可见面全在接线层——「设置」面板里点入口、确认框问一句、
 * 取消／确认两条路怎么走、恢复后面板是否**当场**反映出厂值、状态栏有没有留那句轻提示。
 * 单测 `settings/reset-settings.test.ts` 已经钉住「写什么值」；这里钉「点下去发生什么」，
 * 不重复抄数值。
 *
 * 取消路径是票面点名的验收件：破坏性动作的对话框，最容易坏的恰恰是「没点确认也改了」。
 * 所以这条用例断言 localStorage 里的整份设置**一字未动**，而不只是看面板按钮的亮灭。
 */
import { DEFAULT_SETTINGS, serializeSettings } from '@md-studio/host'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function statusText(): string {
  return container?.querySelector('.app__statusbar')?.textContent ?? ''
}

function storedSettings(): unknown {
  const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
  return raw === null ? null : JSON.parse(raw)
}

async function flush(): Promise<void> {
  await act(async () => {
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

async function click(id: string): Promise<void> {
  const element = testid(id)
  if (!element) throw new Error(`找不到 ${id}`)
  await act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

async function pressEscape(): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await flush()
}

/** 非默认的「用户折腾过一轮」设置；读取发生在挂载时，所以必须在 `mount()` 之前写。 */
const MESSED = {
  ...DEFAULT_SETTINGS,
  theme: 'dark' as const,
  sidebar: { width: 300, collapsed: false },
  autosave: { enabled: false, intervalMs: 5000 },
  // M1-261 起 editor 多一个 activeLineHighlight（关档＝用户折腾成「不想看淡底色」）
  editor: {
    fontSize: 22,
    focusMode: true,
    typewriterMode: true,
    activeLineHighlight: false,
    fontFamily: '',
    codeFontFamily: '',
  },
  recentFiles: ['C:\\docs\\b.md', 'C:\\docs\\a.md'],
  eyeCare: false,
}

function seedMessed(): void {
  localStorage.setItem(SETTINGS_STORAGE_KEY, serializeSettings(MESSED))
}

/** 打开设置面板（顶栏「设置」按钮 = `open-settings`），再点本票的入口。 */
async function openResetDialog(): Promise<void> {
  await click('open-settings')
  expect(testid('settings-panel')).not.toBeNull()
  await click('reset-settings-open')
  expect(testid('reset-settings-dialog')).not.toBeNull()
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    // 设置面板里挂着 AppVersionRow，它只读 `describe()`；桩上免得面板一开就抛。
    describe: vi.fn(() => Promise.resolve({ version: '1.3.0' })),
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
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-241 恢复出厂设置：确认弹窗与两条路径', () => {
  it('设置面板里点「恢复默认设置…」：出确认框，焦点落在「取消」', async () => {
    seedMessed()
    await mount()
    await openResetDialog()

    const dialog = testid('reset-settings-dialog')
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(testid('reset-settings-title')?.textContent).toBe('恢复默认设置？')
    expect(testid('reset-settings-message')?.textContent).toContain('回到出厂值')
    expect(testid('reset-settings-cancel')?.textContent).toBe('取消')
    expect(testid('reset-settings-confirm')?.textContent).toBe('恢复默认')
    expect(document.activeElement).toBe(testid('reset-settings-cancel'))
  })

  it('取消路径：点「取消」后框消失，整份设置一字未动', async () => {
    seedMessed()
    await mount()
    const before = storedSettings()
    await openResetDialog()

    await click('reset-settings-cancel')

    expect(testid('reset-settings-dialog')).toBeNull()
    expect(storedSettings()).toEqual(before)
    // 面板上的控件也还是折腾后的值（没有「界面先跳回去」的半截状态）
    expect(testid('theme-dark')?.getAttribute('aria-pressed')).toBe('true')
    expect((testid('autosave-toggle') as HTMLInputElement).checked).toBe(false)
    expect((testid('font-size') as HTMLInputElement).value).toBe('22')
  })

  it('取消路径：Esc 等同取消，设置同样一字未动', async () => {
    seedMessed()
    await mount()
    const before = storedSettings()
    await openResetDialog()

    await pressEscape()

    expect(testid('reset-settings-dialog')).toBeNull()
    expect(storedSettings()).toEqual(before)
  })

  it('确认路径：整份回出厂、面板当场反映、状态栏留一句、最近打开不动', async () => {
    seedMessed()
    await mount()
    await openResetDialog()

    await click('reset-settings-confirm')

    expect(testid('reset-settings-dialog')).toBeNull()
    // 除最近打开外逐项等于出厂表（存储层，不是只看面板）
    expect({ ...(storedSettings() as object), recentFiles: DEFAULT_SETTINGS.recentFiles }).toEqual(
      DEFAULT_SETTINGS,
    )
    // 最近打开列表不在恢复面
    expect((storedSettings() as { recentFiles: string[] }).recentFiles).toEqual([
      'C:\\docs\\b.md',
      'C:\\docs\\a.md',
    ])
    // 设置面板立即反映出厂值（不用关面板重开）
    expect(testid('theme-system')?.getAttribute('aria-pressed')).toBe('true')
    expect((testid('autosave-toggle') as HTMLInputElement).checked).toBe(true)
    expect((testid('autosave-interval') as HTMLInputElement).value).toBe('2')
    expect((testid('font-size') as HTMLInputElement).value).toBe(
      String(DEFAULT_SETTINGS.editor.fontSize),
    )
    // 轻提示：本仓没有 toast 腿，走状态栏这一行
    expect(statusText()).toContain('已恢复默认设置')
  })
})
