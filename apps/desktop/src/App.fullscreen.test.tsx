// @vitest-environment jsdom
/**
 * M1-240 全屏（F11）的 App 级接线：真值在主进程窗口上。
 *
 * 钉三件事：① 挂载时向主进程问一次现状（不靠猜）；② 主进程 `enter/leave-full-screen`
 * 推来的勾选态要能落到顶栏下拉（原生菜单栏隐藏后，可见勾选态只有这一处）；
 * ③ 点下拉「切换全屏」只发命令 id 回主进程，渲染层不许自己 toggle 本地状态——
 * 状态永远来自 `win.isFullScreen()`，否则连按两次就会与窗口真实状态脱钩。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'

const bridge = vi.hoisted(() => ({
  invoke: [] as { id: string }[],
  /** 主进程推全屏变化用的回调（App 挂载时注册进来）。 */
  listener: null as ((fullscreen: boolean) => void) | null,
  /** 挂载那一刻窗口是否已全屏（首查询的返回值）。 */
  initialFullscreen: { value: false },
  isFullScreenCalls: { value: 0 },
}))

vi.mock('@renderer/editor/MarkdownEditor', async () => {
  const React = await import('react')
  const MarkdownEditor = React.forwardRef(function MockMarkdownEditor(
    _props: unknown,
    ref: React.Ref<unknown>,
  ) {
    React.useImperativeHandle(ref, () => ({
      focus: () => undefined,
      getView: () => null,
      getText: () => '',
      sliceText: () => '',
      setText: () => undefined,
      reloadDocument: () => undefined,
      disposeDocument: () => undefined,
      goToBlock: () => false,
      revealBlock: () => false,
      getScrollRestoreCounters: () => null,
    }))
    return React.createElement('div', { 'data-testid': 'mock-editor' })
  })
  return { MarkdownEditor }
})

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

/** 面板已开就原样用（再点一次触发钮会把它关掉）。 */
async function openAppMenu(): Promise<HTMLElement> {
  if (!container) throw new Error('未挂载')
  const opened = container.querySelector<HTMLElement>('[data-testid="appmenu-panel"]')
  if (opened) return opened
  const trigger = container.querySelector<HTMLElement>('[data-testid="appmenu-trigger"]')
  if (!trigger) throw new Error('顶栏菜单按钮不在场')
  await act(async () => {
    trigger.click()
  })
  const panel = container.querySelector<HTMLElement>('[data-testid="appmenu-panel"]')
  if (!panel) throw new Error('菜单面板未打开')
  return panel
}

async function fullscreenItem(): Promise<HTMLElement> {
  const panel = await openAppMenu()
  const item = panel.querySelector<HTMLElement>('[data-menu-id="view.toggle-fullscreen"]')
  if (!item) throw new Error('视图菜单里没有「切换全屏」项')
  return item
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  bridge.invoke.length = 0
  bridge.listener = null
  bridge.initialFullscreen.value = false
  bridge.isFullScreenCalls.value = 0
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    describe: vi.fn(() => Promise.resolve({ version: '1.1.0' })),
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
    appMenu: {
      invoke: vi.fn((request: { id: string }) => {
        bridge.invoke.push(request)
        return Promise.resolve({ ok: true })
      }),
      onRequested: vi.fn(() => () => undefined),
      onRecentMissing: vi.fn(() => () => undefined),
      isFullScreen: vi.fn(() => {
        bridge.isFullScreenCalls.value += 1
        return Promise.resolve(bridge.initialFullscreen.value)
      }),
      onFullScreenChanged: vi.fn((listener: (fullscreen: boolean) => void) => {
        bridge.listener = listener
        return () => {
          bridge.listener = null
        }
      }),
    },
  } as unknown as HostApi)
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'system',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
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

describe('M1-240 全屏：挂载时问现状，之后只跟主进程推来的真值', () => {
  it('挂载即向主进程问一次 isFullScreen（窗口已在全屏时下拉就该是勾上的）', async () => {
    bridge.initialFullscreen.value = true
    await mount()

    expect(bridge.isFullScreenCalls.value).toBe(1)
    expect((await fullscreenItem()).getAttribute('aria-checked')).toBe('true')
  })

  it('主进程推 enter-full-screen → 勾上；推 leave-full-screen → 取消勾选', async () => {
    await mount()
    expect((await fullscreenItem()).getAttribute('aria-checked')).toBe('false')
    expect(bridge.listener).toBeTypeOf('function')

    await act(async () => {
      bridge.listener?.(true)
    })
    await flush()
    expect((await fullscreenItem()).getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      bridge.listener?.(false)
    })
    await flush()
    expect((await fullscreenItem()).getAttribute('aria-checked')).toBe('false')
  })

  it('点下拉「切换全屏」只发命令 id 回主进程，渲染层不自己改勾选态', async () => {
    await mount()
    const item = await fullscreenItem()
    await act(async () => {
      item.click()
    })
    await flush()

    expect(bridge.invoke).toEqual([{ id: 'view.toggle-fullscreen' }])
    // 主进程还没推回来：本地状态不许自己翻
    expect((await fullscreenItem()).getAttribute('aria-checked')).toBe('false')
  })
})
