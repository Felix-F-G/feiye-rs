// @vitest-environment jsdom
/**
 * M1-236 源码模式（Ctrl+/，hybrid ↔ source）的 App 级编排。
 *
 * 为什么在 App 层：引擎侧的 `mode: 'source'` 早已存在（editor-core 的 preview 扩展），
 * 缺的是「谁把 source 传下去、从哪几个入口传」。快捷键、顶栏下拉、原生菜单三条入口
 * 必须落到同一份 App 状态、同一条 compartment 重配通道（`MarkdownEditor` 的 `mode` prop），
 * 组件级测试碰不到这层接线。
 *
 * 编辑器本体在这里换成记录 props 的桩：本票要钉的是「App 传了哪个 mode、切了几次」，
 * 不是 CM6 的渲染结果（源码/预览的渲染差异归 editor-core 的测试与 e2e 腿）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'

const captured = vi.hoisted(() => ({ modes: [] as (string | undefined)[] }))

vi.mock('@renderer/editor/MarkdownEditor', async () => {
  const React = await import('react')
  const MarkdownEditor = React.forwardRef(function MockMarkdownEditor(
    props: { readonly mode?: string },
    ref: React.Ref<unknown>,
  ) {
    captured.modes.push(props.mode)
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
    return React.createElement('div', {
      'data-testid': 'mock-editor',
      'data-mode': props.mode ?? '',
    })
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

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

/** 编辑器最近一次收到的 mode（桩逐次记录，取最后一次）。 */
function lastMode(): string | undefined {
  return captured.modes.at(-1)
}

/** 当前被传下去的 mode：直接读桩渲染出的 DOM，防止只看记录数组造成自证。 */
function renderedMode(): string {
  const node = testid('mock-editor')
  if (!node) throw new Error('编辑器未渲染')
  return node.dataset.mode ?? ''
}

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

/** 跟用户按键一样打在 window 上（App 的键位面挂在 window）。 */
function pressOnWindow(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => {
    window.dispatchEvent(event)
  })
  return event
}

function ctrlSlash(): KeyboardEvent {
  return pressOnWindow('/', { ctrlKey: true })
}

async function openAppMenu(): Promise<HTMLElement> {
  const trigger = testid('appmenu-trigger')
  if (!trigger) throw new Error('顶栏菜单按钮不在场')
  await act(async () => {
    trigger.click()
  })
  const panel = testid('appmenu-panel')
  if (!panel) throw new Error('菜单面板未打开')
  return panel
}

function sourceModeItem(panel: HTMLElement): HTMLElement {
  const item = panel.querySelector<HTMLElement>('[data-menu-id="view.source-mode"]')
  if (!item) throw new Error('视图菜单里没有「源码模式」项')
  return item
}

async function clickMenuItem(item: HTMLElement): Promise<void> {
  await act(async () => {
    item.click()
  })
  await flush()
}

beforeEach(() => {
  // 仓库既有 App 级 jsdom 腿同款：不设这个标记，React 19 会对每个 act 打印
  // "not configured to support act(...)" 的告警（行为不变，纯噪音）。
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  captured.modes.length = 0
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    describe: vi.fn(() => Promise.resolve({ version: '1.1.0' })),
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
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

describe('M1-236 源码模式：Ctrl+/ 往返，同一个 mode prop 落到编辑器', () => {
  it('启动是 hybrid；Ctrl+/ 切到 source，再按回 hybrid', async () => {
    await mount()
    expect(renderedMode()).toBe('hybrid')

    const first = ctrlSlash()
    await flush()
    expect(first.defaultPrevented).toBe(true)
    expect(renderedMode()).toBe('source')

    ctrlSlash()
    await flush()
    expect(renderedMode()).toBe('hybrid')
  })

  it('Ctrl+Shift+/ 不触发（shift 段只认 s/e/f/d/t/l，不许顺手多接一条）', async () => {
    await mount()
    pressOnWindow('/', { ctrlKey: true, shiftKey: true })
    await flush()
    expect(renderedMode()).toBe('hybrid')
  })

  it('Alt+/ 不触发（函数开头把 Alt 组合整体排除，留给菜单）', async () => {
    await mount()
    pressOnWindow('/', { ctrlKey: true, altKey: true })
    await flush()
    expect(renderedMode()).toBe('hybrid')
  })

  it('每次切换只推一次 mode：进 source 后编辑器不会再被推成 source 的第二份记录', async () => {
    await mount()
    captured.modes.length = 0
    ctrlSlash()
    await flush()
    expect(lastMode()).toBe('source')
    expect(captured.modes.filter((mode) => mode === 'source')).toHaveLength(1)
  })
})

describe('M1-236 源码模式：视图菜单项与快捷键同一条命令通道', () => {
  it('视图菜单有「源码模式」勾选项，勾选态跟当前模式走', async () => {
    await mount()

    let panel = await openAppMenu()
    let item = sourceModeItem(panel)
    expect(item.getAttribute('aria-checked')).toBe('false')

    // 快捷键进入 source 后再看菜单：勾选态必须已经是 true（同一份状态）
    await clickMenuItem(item)
    expect(renderedMode()).toBe('source')

    panel = await openAppMenu()
    item = sourceModeItem(panel)
    expect(item.getAttribute('aria-checked')).toBe('true')
  })

  it('点菜单项切到 source，再点一次回 hybrid（与 Ctrl+/ 同一 toggle）', async () => {
    await mount()

    let panel = await openAppMenu()
    await clickMenuItem(sourceModeItem(panel))
    expect(renderedMode()).toBe('source')

    panel = await openAppMenu()
    await clickMenuItem(sourceModeItem(panel))
    expect(renderedMode()).toBe('hybrid')
  })
})
