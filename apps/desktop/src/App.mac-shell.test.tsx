// @vitest-environment jsdom
/**
 * m1-306：mac 外壳平台门控 —— App 级 jsdom 腿（命令栏摘除 ＋ 标题行不重复文件名）。
 *
 * 为什么在 App 层：这一笔的验收一半是**否定式**的（mac 上 `.app__commandbar` 整排
 * 在 DOM 里根本不存在、也不留溢出／量测空壳），只能在挂载后的 DOM 上证；另一半是
 * 反向腿（win 侧一字未动）。平台读数走 editor-core 的 seam（`main.tsx` 生产路径里由
 * preload 平台设一次，与键位、`html[data-platform]` 同一来源），测试直接设 seam，
 * 不碰 `navigator.platform`（那会是第二套判据，题面明禁）。
 *
 * 不在这里钉的：mac 上「入口在哪」由 `shared/app-menu.test.ts` 的 id 集合与
 * `main/menu-template.test.ts` 的顶层结构钉死；窗口 chrome（hiddenInset）由
 * `main/window-chrome.test.ts` 的 darwin 腿钉死。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setKeymapPlatform } from '@md-studio/editor-core'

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

/** 命令栏整排（含屏外量测行与「⋯ 更多」）。 */
function commandbar(): HTMLElement | null {
  return container?.querySelector<HTMLElement>('.app__commandbar') ?? null
}

/** 屏外量测行里的量测钮个数（栏上按钮与它同构，`data-measure-id` 只有量测行有）。 */
function measureIds(): number {
  return container?.querySelectorAll('[data-measure-id]').length ?? 0
}

function seedSettings(): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'light',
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
  document.documentElement.removeAttribute('data-theme')
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  setKeymapPlatform(null)
  vi.restoreAllMocks()
})

describe('m1-306 mac 外壳：命令栏整排不渲染', () => {
  it('mac：无 .app__commandbar、无量测行、无「⋯ 更多」，外壳其余部分照旧', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    expect(commandbar()).toBeNull()
    // 屏外量测行随栏一起消失：没有 `.app__cmd-measure` 就没有 `[data-measure-id]`。
    expect(container?.querySelector('.app__cmd-measure')).toBeNull()
    expect(measureIds()).toBe(0)
    // 「⋯ 更多」只在 overflowCollapsed 非空时渲染且在栏内 —— 栏没了它自然没有空壳。
    expect(container?.querySelector('.app__more')).toBeNull()

    // 外壳其余部分不许被这一笔带走：顶栏、侧栏、标签条、状态栏、正文编辑器都在。
    expect(container?.querySelector('.app__bar')).not.toBeNull()
    expect(container?.querySelector('.app__sidebar')).not.toBeNull()
    expect(container?.querySelector('.tabs')).not.toBeNull()
    expect(container?.querySelector('.app__statusbar')).not.toBeNull()
    expect(container?.querySelector('.cm-editor')).not.toBeNull()
  })

  it('mac：标题行不再重复文件名与脏标记（系统标题栏已有 document.title，脏点归标签条）', async () => {
    setKeymapPlatform('mac')
    seedSettings()
    await mount()

    expect(container?.querySelector('.app__title')).toBeNull()
    expect(container?.querySelector('.app__dirty')).toBeNull()
    // 文件名没有丢：仍由系统标题栏显示（`document.title` ＝ 「名 — 扉页」，
    // 空启动时那篇空白文档叫「未命名.md」）。
    expect(document.title).toBe('未命名.md — 扉页')
  })
})

describe('m1-306 反向腿：win 侧栏面一字未动', () => {
  it('win：命令栏在、量测行在、标题行与脏点位原样', async () => {
    setKeymapPlatform('win')
    seedSettings()
    await mount()

    expect(commandbar()).not.toBeNull()
    // jsdom 量不到布局（clientWidth 恒 0）⇒ 不收项，与 HEAD 行为相同：栏上全量、「⋯ 更多」不渲染。
    expect(measureIds()).toBeGreaterThanOrEqual(9)
    expect(container?.querySelector('.app__title')?.textContent).toBe('未命名.md')
    expect(document.title).toBe('未命名.md — 扉页')
  })
})
