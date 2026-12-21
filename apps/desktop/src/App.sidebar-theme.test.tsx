// @vitest-environment jsdom
/**
 * M1-192 侧栏收起／叫回与主题亮暗直切，jsdom 腿、App 级。
 *
 * 键位（win 列；本文件默认跑 win 列，平台 seam 未设时按环境探测取 win）：
 * - 侧栏：`Ctrl+Shift+L`（m1-294／1.12.0 起；此前是 `Ctrl+\`）
 * - 主题：`Ctrl+Shift+T`（m1-294／1.12.0 起；此前是 `Ctrl+Shift+L`）
 *
 * 为什么是 App 级：两条快捷键都挂在 App 的 window keydown 监听上，折叠状态存在
 * 设置里、焦点搬家依赖「按键那一刻焦点在哪」，单独测组件等于把这些判定抄进测试
 * 自证。这里一律从真实键盘事件与 DOM 状态走（键帽、`aria-expanded`、`data-theme`、
 * 状态栏文案），不直调内部 toggle 函数。
 *
 * 状态栏文案是本票的用户可见面：切主题必须留一句「已切换为深色主题（Ctrl+Shift+T）」，
 * 从「跟随系统」出发还要追一句「，已退出「跟随系统」」——不然用户不知道系统跟随被关了。
 *
 * 反斜杠：1.12.0 起侧栏与「清除格式」互换过键——`Ctrl+\`（`KeyboardEvent.key` 里就是
 * 单个 `\`）现在是 editor-core 键位表里的清除格式，`Ctrl+Shift+\`（键帽 `|`）不再绑侧栏。
 * 这里只钉「按这两枚键侧栏都不动」，清格式本身在 editor-core 的腿里测。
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

/** 侧栏收起钮的 `aria-label`／`title`（在 `.outline__head` 里）。 */
const HIDE_LABEL = '隐藏侧栏（Ctrl+Shift+L）'
/** 侧栏叫回条的 `aria-label`／`title`（收起后浮在正文左缘）。 */
const SHOW_LABEL = '显示侧栏（Ctrl+Shift+L）'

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

function storedTheme(): unknown {
  const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
  return raw === null ? null : (JSON.parse(raw) as { theme?: unknown }).theme
}

/** 等 React 把设置回流的 setState 落完。 */
async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** 派发一次 window keydown（App 的监听就挂在 window 上），返回事件本体取 `defaultPrevented`。 */
async function press(key: string, init: KeyboardEventInit = {}): Promise<KeyboardEvent> {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  await act(async () => {
    window.dispatchEvent(event)
  })
  await flush()
  return event
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

/** 全形设置种子：读取发生在 App 挂载时，所以必须在 `mount()` 之前写。 */
function seedSettings(theme: 'light' | 'dark' | 'system', collapsed = false): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed },
      theme,
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
}

/** jsdom 没有 `matchMedia`；App 有 `typeof === 'function'` 守卫，桩上才走跟随系统。 */
function stubMatchMedia(dark: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: dark,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }),
  })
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
  Reflect.deleteProperty(window, 'matchMedia')
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-192 侧栏收起与叫回：Ctrl+Shift+L 双向（m1-294 起）', () => {
  it('默认展开：侧栏在场、叫回条不在场；按一次 Ctrl+Shift+L 收起、再按一次叫回', async () => {
    seedSettings('system')
    await mount()

    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()

    const first = await press('l', { ctrlKey: true, shiftKey: true })
    expect(first.defaultPrevented).toBe(true) // 不许把 `l` 打进文档
    expect(sidebar()).toBeNull()
    expect(testid('sidebar-reveal')).not.toBeNull()

    await press('l', { ctrlKey: true, shiftKey: true })
    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()
  })

  it('Ctrl+Shift+L 只收侧栏、不切主题（主题自 1.12.0 起是 Ctrl+Shift+T）', async () => {
    seedSettings('light')
    await mount()
    expect(themeAttr()).toBe('light')

    await press('l', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).toBeNull()
    expect(themeAttr()).toBe('light')
    expect(statusText()).not.toContain('已切换为')
  })

  it('收起后的叫回条：aria-label／title 指到真实快捷键、aria-expanded=false', async () => {
    seedSettings('system')
    await mount()
    await press('l', { ctrlKey: true, shiftKey: true })

    const reveal = testid('sidebar-reveal')
    expect(reveal).not.toBeNull()
    expect(reveal?.tagName).toBe('BUTTON')
    expect(reveal?.getAttribute('aria-label')).toBe(SHOW_LABEL)
    expect(reveal?.getAttribute('title')).toBe(SHOW_LABEL)
    expect(reveal?.getAttribute('aria-expanded')).toBe('false')
  })

  it('编辑器聚焦时按 Ctrl+Shift+L：只切侧栏，正文一个字都不动（`l` 没落笔）', async () => {
    seedSettings('system')
    await mount()

    const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
    expect(content).not.toBeNull()
    act(() => {
      content?.focus()
    })
    const before = content?.textContent ?? ''

    await press('l', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).toBeNull()
    expect(content?.textContent ?? '').toBe(before)
    // 焦点留在编辑器：焦点被抢走会让用户下一键打到别处
    expect(document.activeElement).toBe(content)
  })

  it('Ctrl+\\ 不再碰侧栏（1.12.0 起这枚键是「清除格式」）', async () => {
    seedSettings('system')
    await mount()

    await press('\\', { ctrlKey: true })

    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()
  })

  it('Ctrl+Shift+\\（键帽 `|`）也不碰侧栏', async () => {
    seedSettings('system')
    await mount()

    await press('|', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()
  })

  it('裸 `\\`（无 Ctrl）不碰侧栏', async () => {
    seedSettings('system')
    await mount()

    await press('\\')

    expect(sidebar()).not.toBeNull()
  })

  it('Alt+\\ 不碰侧栏（Alt 组合留给菜单，不许与收起抢）', async () => {
    seedSettings('system')
    await mount()

    await press('\\', { ctrlKey: true, altKey: true })

    expect(sidebar()).not.toBeNull()
  })

  it('折叠状态写进设置（重挂载后仍是收起态），不是只活在内存里', async () => {
    seedSettings('system')
    await mount()
    await press('l', { ctrlKey: true, shiftKey: true })

    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect((JSON.parse(raw as string) as { sidebar: { collapsed: boolean } }).sidebar.collapsed).toBe(
      true,
    )
  })
})

describe('M1-192 焦点搬家：侧栏内外三路', () => {
  it('焦点在侧栏收起钮上按收起 → 焦点落到叫回条（不丢到 body）', async () => {
    seedSettings('system')
    await mount()

    const collapse = testid('sidebar-collapse')
    expect(collapse).not.toBeNull()
    act(() => {
      collapse?.focus()
    })
    expect(document.activeElement).toBe(collapse)

    await press('l', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).toBeNull()
    const reveal = testid('sidebar-reveal')
    expect(reveal).not.toBeNull()
    expect(document.activeElement).toBe(reveal)
  })

  it('焦点在叫回条上按 Ctrl+Shift+L → 侧栏回来且焦点落到侧栏收起钮', async () => {
    seedSettings('system', true)
    await mount()

    const reveal = testid('sidebar-reveal')
    expect(reveal).not.toBeNull()
    act(() => {
      reveal?.focus()
    })

    await press('l', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).not.toBeNull()
    expect(testid('sidebar-reveal')).toBeNull()
    expect(document.activeElement).toBe(testid('sidebar-collapse'))
  })

  it('焦点不在侧栏里（在别处）时收起，焦点不动', async () => {
    seedSettings('system')
    await mount()

    const statusbar = container?.querySelector<HTMLElement>('.app__statusbar') ?? null
    expect(statusbar).not.toBeNull()
    // 状态栏不可聚焦，用一个可聚焦的非侧栏元素：设置钮
    const settingsButton = container?.querySelector<HTMLElement>('[data-testid="open-settings"]')
    const anchor = settingsButton ?? statusbar
    if (anchor) {
      anchor.setAttribute('tabindex', '-1')
      act(() => {
        anchor.focus()
      })
    }

    await press('l', { ctrlKey: true, shiftKey: true })

    expect(sidebar()).toBeNull()
    expect(document.activeElement).toBe(anchor)
  })

  it('侧栏里没有打开文档时，收起钮依然可用（空态的侧栏也能收）', async () => {
    seedSettings('system')
    await mount()

    const collapse = testid('sidebar-collapse')
    expect(collapse).not.toBeNull()
    expect(collapse?.getAttribute('aria-label')).toBe(HIDE_LABEL)
    expect(collapse?.closest('.outline__head')).not.toBeNull()
  })
})

describe('M1-192 主题亮暗直切：Ctrl+Shift+T 四态（m1-294 起）', () => {
  it('亮 → 暗：data-theme、设置、状态栏三处同步', async () => {
    seedSettings('light')
    await mount()
    expect(themeAttr()).toBe('light')

    await press('t', { ctrlKey: true, shiftKey: true })

    expect(themeAttr()).toBe('dark')
    expect(storedTheme()).toBe('dark')
    expect(statusText()).toContain('已切换为深色主题（Ctrl+Shift+T）')
    // 显式选过亮／暗之后，「跟随系统」已经被关掉，但不该对用户念这句
    expect(statusText()).not.toContain('已退出「跟随系统」')
  })

  it('暗 → 亮：反方向同样三处同步', async () => {
    seedSettings('dark')
    await mount()
    expect(themeAttr()).toBe('dark')

    await press('t', { ctrlKey: true, shiftKey: true })

    expect(themeAttr()).toBe('light')
    expect(storedTheme()).toBe('light')
    expect(statusText()).toContain('已切换为浅色主题（Ctrl+Shift+T）')
  })

  it('跟随系统（系统亮）→ 切到暗，并明说已退出系统跟随', async () => {
    stubMatchMedia(false)
    seedSettings('system')
    await mount()
    expect(themeAttr()).toBe('light')

    await press('t', { ctrlKey: true, shiftKey: true })

    expect(themeAttr()).toBe('dark')
    expect(storedTheme()).toBe('dark') // 必须落成显式值，不能存 'system'
    expect(statusText()).toContain('已切换为深色主题（Ctrl+Shift+T），已退出「跟随系统」')
  })

  it('跟随系统（系统暗）→ 切到亮，同样明说已退出系统跟随', async () => {
    stubMatchMedia(true)
    seedSettings('system')
    await mount()
    expect(themeAttr()).toBe('dark')

    await press('t', { ctrlKey: true, shiftKey: true })

    expect(themeAttr()).toBe('light')
    expect(storedTheme()).toBe('light')
    expect(statusText()).toContain('已切换为浅色主题（Ctrl+Shift+T），已退出「跟随系统」')
  })

  it('连切两次回到原档，状态栏跟着翻（不是只报一句固定文案）', async () => {
    seedSettings('light')
    await mount()

    await press('t', { ctrlKey: true, shiftKey: true })
    await press('t', { ctrlKey: true, shiftKey: true })

    expect(themeAttr()).toBe('light')
    expect(storedTheme()).toBe('light')
    expect(statusText()).toContain('已切换为浅色主题（Ctrl+Shift+T）')
  })

  it('Ctrl+Shift+T 不碰侧栏，也不把 `t` 打进正文', async () => {
    seedSettings('light')
    await mount()
    const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
    expect(content).not.toBeNull()
    const before = content?.textContent ?? ''

    const event = await press('t', { ctrlKey: true, shiftKey: true })

    expect(event.defaultPrevented).toBe(true)
    expect(content?.textContent ?? '').toBe(before)
    expect(sidebar()).not.toBeNull()
    expect(themeAttr()).toBe('dark')
  })
})
