// @vitest-environment jsdom
/**
 * M1-231 正文字号：设置值必须落到 `<html>` 内联的 `--editor-font-size` 与 `--md-font-size`
 * 上，正文（`.cm-content` 读后者）与版心（40em 基于后者）才真的跟着变。
 *
 * 为什么断根变量、而不是只断 `.cm-editor`：这条缺陷的假绿就出在断错元素——旧实现把字号写在
 * `.app` 的内联样式上，只被 `.cm-editor` 外壳消费，正文恒读主题的 `--md-font-size`，于是
 * 「改字号」只改了外壳行高、正文纹丝不动。jsdom 没有排版，这里只锁三件事：两个键都写、
 * 写在同一个元素（根）、且只有一个写入点（`.app` 不再自带）；真实像素由 e2e 腿证。
 */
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

type WindowWithBridge = Window & { __mdstudioTest?: unknown }

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

/** 根上内联的变量值（空串＝没写）。 */
function rootVar(name: string): string {
  return document.documentElement.style.getPropertyValue(name).trim()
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

/** 全形设置种子：读取发生在 App 挂载时，所以必须在 `mount()` 之前写。 */
function seedSettings(fontSize: number): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'system',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
}

/** 在设置面板里把数字输入框改成新值（走 React 的 onChange）。 */
async function typeFontSize(px: number): Promise<void> {
  const input = testid('font-size')
  if (!(input instanceof HTMLInputElement)) throw new Error('字号输入框未就绪')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  if (!setValue) throw new Error('拿不到 input.value setter')
  await act(async () => {
    setValue.call(input, String(px))
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await flush()
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    // 设置面板底部版本行（M1-33）挂载时会读一次 describe，缺了会抛 TypeError
    describe: vi.fn(() => Promise.resolve({ version: '1.1.0' })),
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
  Reflect.deleteProperty(window, 'matchMedia')
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-231 正文字号写到根：两个键、同一个元素、单一写入点', () => {
  it('读到的设置写成根内联变量：--editor-font-size 与 --md-font-size 同值', async () => {
    seedSettings(20)
    await mount()

    expect(rootVar('--editor-font-size')).toBe('20px')
    // 正文读的是这个键（editor-core theme.ts 的 .cm-content）：缺了这条，设置就只改外壳
    expect(rootVar('--md-font-size')).toBe('20px')
  })

  it('默认 16px 也照写（默认态与主题 token 同值，视觉零变化）', async () => {
    seedSettings(16)
    await mount()

    expect(rootVar('--editor-font-size')).toBe('16px')
    expect(rootVar('--md-font-size')).toBe('16px')
  })

  it('在设置里改字号：根变量跟着变、落进设置（不是只改外壳）', async () => {
    seedSettings(16)
    await mount()

    await act(async () => {
      testid('open-settings')?.click()
    })
    await flush()

    await typeFontSize(20)

    expect(rootVar('--editor-font-size')).toBe('20px')
    expect(rootVar('--md-font-size')).toBe('20px')
    const stored = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as {
      editor?: { fontSize?: number }
    }
    expect(stored.editor?.fontSize).toBe(20)
  })

  it('.app 不再自带 --editor-font-size（两套写入点会互相压，只留根这一处）', async () => {
    seedSettings(20)
    await mount()

    const app = container?.querySelector<HTMLElement>('.app')
    expect(app).not.toBeNull()
    expect(app?.style.getPropertyValue('--editor-font-size').trim() ?? '').toBe('')
  })
})
