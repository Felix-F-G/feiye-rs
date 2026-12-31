// @vitest-environment jsdom
/**
 * R7-6 2.1.0 双栏对比（第一版）：右键标签「在右侧打开（双栏）」→ 右栏出现第二编辑器
 * （`.app__split`），左栏标签条不再显示该标签；右栏「× 关闭」退出双栏；关闭右栏标签自动退出。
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

function testid(id: string): HTMLElement | null {
  return container?.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? null
}
function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上')
  return installed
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
function click(el: HTMLElement | null): void {
  if (!el) throw new Error('元素不在场')
  act(() => {
    el.click()
  })
}
function rightClick(el: HTMLElement | null): void {
  if (!el) throw new Error('元素不在场')
  act(() => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
  })
}
function tabEl(name: string): HTMLElement | null {
  return (
    [...(container?.querySelectorAll<HTMLElement>('.tab') ?? [])].find((el) =>
      el.textContent?.includes(name),
    ) ?? null
  )
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  localStorage.setItem(
    'hehymd:settings:v1',
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'light',
      autosave: { enabled: false, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false, activeLineHighlight: true },
      recentFiles: [],
      lastOpenDirs: {},
    }),
  )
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

describe('R7-6 双栏对比（第一版）', () => {
  it('右键标签「在右侧打开（双栏）」→ 右栏出现、左栏标签隐藏；× 退出双栏', async () => {
    await mount()
    // 新建两个标签，分别为 A.md / B.md（不用文件系统：直接 openTab 走桥）
    act(() => {
      bridge().openTab('A.md', '# A\n')
      bridge().openTab('B.md', '# B\n')
    })
    await flush()
    expect(tabEl('B.md')).not.toBeNull()

    rightClick(tabEl('B.md'))
    await flush()
    const splitItem = container?.querySelector<HTMLElement>('[data-testid="context-menu-item-tab.split"]') ?? null
    expect(splitItem).not.toBeNull()
    click(splitItem)
    await flush()

    // 右栏出现，标题 B.md；左栏标签条不再含 B.md
    const split = container?.querySelector('.app__split')
    expect(split).not.toBeNull()
    expect(split?.textContent).toContain('B.md')
    const leftTabNames = [...(container?.querySelectorAll('.tabs .tab') ?? [])].map(
      (el) => el.textContent ?? '',
    )
    expect(leftTabNames.join('|')).not.toContain('B.md')
    expect(leftTabNames.join('|')).toContain('A.md')
    // 两个编辑器（左 + 右）
    expect(container?.querySelectorAll('.cm-editor').length).toBeGreaterThanOrEqual(2)

    // 点右栏 × 退出双栏
    click(testid('split-close'))
    await flush()
    expect(container?.querySelector('.app__split')).toBeNull()
  })
})
