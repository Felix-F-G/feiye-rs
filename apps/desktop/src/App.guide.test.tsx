// @vitest-environment jsdom
/**
 * M1-273 效率指南浮层的 App 级编排（jsdom 腿）。
 *
 * 为什么在 App 层：浮层组件自己的语义与三条关法由 `guide/EfficiencyGuide.test.tsx` 钉；
 * 这里钉只有接到 App 上才成立的事——入口钮长在状态栏右侧、点了真的开、Esc 关完焦点回到
 * 入口、**重挂载后不恢复开合态**（票面「不落设置、不记忆」的机读面）。真实点击链在浏览器
 * 腿上还有一条（e2e 草稿，QA 认领入库），这里不重造浏览器。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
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

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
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
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-273 状态栏入口', () => {
  it('入口在状态栏右侧、浮层默认关；点开是三列表', async () => {
    await mount()

    const entry = testid('guide-entry')
    expect(entry).not.toBeNull()
    expect(entry?.closest('.app__statusbar')).not.toBeNull()
    expect(entry?.closest('.app__status-right')).not.toBeNull()
    expect(testid('guide')).toBeNull()

    click(entry)
    await flush()

    const panel = testid('guide')
    expect(panel).not.toBeNull()
    const heads = [...(panel?.querySelectorAll('th[scope="col"]') ?? [])].map(
      (node) => node.textContent,
    )
    expect(heads).toEqual(['功能', '快捷键', 'Markdown'])
    expect(entry?.getAttribute('aria-expanded')).toBe('true')
  })

  it('Esc 关面板，焦点回入口（非 modal 也有焦点归宿）', async () => {
    await mount()
    click(testid('guide-entry'))
    await flush()
    expect(testid('guide')).not.toBeNull()

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await flush()

    expect(testid('guide')).toBeNull()
    expect(document.activeElement).toBe(testid('guide-entry'))
    expect(testid('guide-entry')?.getAttribute('aria-expanded')).toBe('false')
  })

  it('卸掉再挂不恢复开合态（不落设置、不记忆）', async () => {
    await mount()
    click(testid('guide-entry'))
    await flush()
    expect(testid('guide')).not.toBeNull()

    await act(async () => {
      root?.unmount()
    })
    root = createRoot(container as HTMLDivElement)
    await mount()

    expect(testid('guide')).toBeNull()
    expect(testid('guide-entry')?.getAttribute('aria-expanded')).toBe('false')
  })
})
