// @vitest-environment jsdom
/**
 * M1-244 Ctrl+N 从未绑定（验收清单自 0.6.1 起一直写它，实际按键无效果）。
 *
 * 为什么是 App 级：绑定落在 `App.tsx` 的 window keydown 上，与 `s/o/w/p` 同一段；
 * 单独测 newTab 等于绕过键位面。这里从真实 window keydown 走，断言标签数与
 * `defaultPrevented`（命中就该吃掉默认行为，避免 Chromium 再开它的空白窗口）。
 *
 * 边界（票面已写）：菜单「新建」不进 1.3.1，本文件不碰菜单。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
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

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function tabNames(): string[] {
  return bridge()
    .getTabs()
    .map((tab) => tab.name)
}

function pressKey(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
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
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-244 Ctrl+N 新建', () => {
  it('Ctrl+N 触发新建（标签 +1、默认行为被吃掉）', async () => {
    await mount()
    expect(tabNames()).toHaveLength(1)

    const event = pressKey('n', { ctrlKey: true })
    await flush()

    expect(tabNames()).toHaveLength(2)
    expect(event.defaultPrevented).toBe(true)
    expect(container?.textContent).toContain('已新建标签')
  })

  it('⌘N 同入口（与 Ctrl+S／Ctrl+P 同一条 mod 判定）', async () => {
    await mount()

    const event = pressKey('n', { metaKey: true })
    await flush()

    expect(tabNames()).toHaveLength(2)
    expect(event.defaultPrevented).toBe(true)
  })

  it('Ctrl+Shift+N 不新建（不占 shift 段，交给别名键位）', async () => {
    await mount()

    pressKey('n', { ctrlKey: true, shiftKey: true })
    await flush()

    expect(tabNames()).toHaveLength(1)
  })

  it('Alt+Ctrl+N 不新建（函数开头按既有口径排除 Alt）', async () => {
    await mount()

    pressKey('n', { ctrlKey: true, altKey: true })
    await flush()

    expect(tabNames()).toHaveLength(1)
  })

  it('无 Ctrl 的裸 n 不新建（键入正文不能被抢）', async () => {
    await mount()

    pressKey('n')
    await flush()

    expect(tabNames()).toHaveLength(1)
  })
})
