// @vitest-environment jsdom
/**
 * M1-258 两个对话框的「上次目录」在渲染层的接线（jsdom 腿，App 级）。
 *
 * 主进程那半（`dialog-dir.ts` 的 stat 判活、`dialog-default-path.test.ts` 的 options 形状）
 * 已经在 `apps/desktop/src/main/` 各自测过。这里补的是**只有 App 才看得到的那条链**：
 * 打开前把设置里的记录读出来传下去、确认后把这次所在目录写回、取消一个字不写。
 *
 * 为什么不能只测适配器：传参与写回都挂在 App 的 `openFile` / `chooseWorkspace` 上，
 * 适配器单测只能证「给了就往下传」，证不了「给的是不是那个值」「回来有没有记账」。
 *
 * 手法：两条腿各包一层假服务（`createBrowserFileService` / `createBrowserWorkspaceService`），
 * 只替换 `openFile` / `choose` 并记下入参；其余装配链照旧走 `services/index.ts` 真代码。
 * 用的是浏览器腿（`hasNativeFiles()` 恒 false），但**入参口径与 Electron 腿完全一样**——
 * 这正是本票要盯的那一段。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { OpenFile } from '@md-studio/host'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'

/** 两次对话框的人参记录（hoisted：`vi.mock` 工厂先于 import 求值）。 */
const calls = vi.hoisted(() => ({
  open: [] as (string | undefined)[],
  choose: [] as (string | undefined)[],
  /** 下一条 `openFile` 的返回值：`null` ＝用户取消。 */
  nextOpen: null as OpenFile | null,
  /** 下一条 `choose` 的返回值。 */
  nextChoose: null as string | null,
  reset(): void {
    this.open.length = 0
    this.choose.length = 0
    this.nextOpen = null
    this.nextChoose = null
  },
}))

vi.mock('./services/browser-file-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/browser-file-service')>()
  const withFakeDialog: typeof actual.createBrowserFileService = (...args) => {
    const base = actual.createBrowserFileService(...args)
    return {
      ...base,
      async openFile(defaultDir?: string): Promise<OpenFile | null> {
        calls.open.push(defaultDir)
        return calls.nextOpen
      },
    }
  }
  return { ...actual, createBrowserFileService: withFakeDialog }
})

vi.mock('./services/workspace-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/workspace-service')>()
  const withFakeDialog: typeof actual.createBrowserWorkspaceService = (...args) => {
    const base = actual.createBrowserWorkspaceService(...args)
    return {
      ...base,
      async choose(defaultDir?: string): Promise<string | null> {
        calls.choose.push(defaultDir)
        return calls.nextChoose
      },
    }
  }
  return { ...actual, createBrowserWorkspaceService: withFakeDialog }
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

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function clickTestId(id: string): Promise<void> {
  await act(async () => {
    testid(id)?.click()
  })
  await flush()
}

/**
 * 「打开…」没有命令栏 testid（M1-51 那排按钮里它是 `open-file` 但没挂 testid），
 * 走顶栏菜单的 `file.open`——这也正是产品里的主入口之一。
 */
async function openFileViaMenu(): Promise<void> {
  const trigger = testid('appmenu-trigger')
  if (!trigger) throw new Error('顶栏菜单按钮不在场')
  await act(async () => {
    trigger.click()
  })
  const panel = testid('appmenu-panel')
  if (!panel) throw new Error('菜单面板未打开')
  const item = panel.querySelector<HTMLElement>('[data-menu-id="file.open"]')
  if (!item) throw new Error('菜单里没有「打开…」项')
  await act(async () => {
    item.click()
  })
  await flush()
}

/** 设置种子必须在 `mount()` 之前写：App 在挂载时读一次。 */
function seedSettings(lastOpenDirs: { file?: string; workspace?: string }): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      style: 'outlook',
      sidebar: { width: 300, collapsed: false },
      theme: 'light',
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
      lastOpenDirs,
    }),
  )
}

function storedDirs(): { file?: string; workspace?: string } {
  const raw = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) ?? '{}') as {
    lastOpenDirs?: { file?: string; workspace?: string }
  }
  return raw.lastOpenDirs ?? {}
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

beforeEach(() => {
  calls.reset()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.history.replaceState(null, '', '/?e2e=1')
  // 「选择文件夹」的入口在腿不支持时是置灰的（`WorkspaceService.available`）；本文件把
  // `choose` 整条换成了假实现，这里只需要一个在场的选择器让入口可点。
  ;(window as Window & { showDirectoryPicker?: () => Promise<unknown> }).showDirectoryPicker =
    () => Promise.resolve({ name: 'fake', kind: 'directory', values: async function* () {} })
  vi.mocked(readHostBridge).mockReturnValue({
    describe: vi.fn(() => Promise.resolve({ version: '1.5.0' })),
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
  Reflect.deleteProperty(window, 'showDirectoryPicker')
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-258 打开文件：记录传下去、确认后写回父目录', () => {
  it('第二次起把记录里的目录交给对话框', async () => {
    seedSettings({ file: 'D:\\笔记\\周报' })
    await mount()
    calls.nextOpen = { name: 'a.md', text: '# a', pathHint: 'D:\\笔记\\周报\\a.md', mtimeMs: 1 }
    await openFileViaMenu()
    expect(calls.open).toEqual(['D:\\笔记\\周报'])
  })

  it('确认后写回的是文件父目录，下一次就用新值', async () => {
    seedSettings({ file: 'D:\\旧目录' })
    await mount()
    calls.nextOpen = {
      name: 'b.md',
      text: '# b',
      pathHint: 'E:\\另一处\\深一层\\b.md',
      mtimeMs: 1,
    }
    await openFileViaMenu()
    expect(storedDirs().file).toBe('E:\\另一处\\深一层')

    calls.nextOpen = { name: 'c.md', text: '# c', pathHint: 'E:\\另一处\\深一层\\c.md', mtimeMs: 2 }
    await openFileViaMenu()
    expect(calls.open).toEqual(['D:\\旧目录', 'E:\\另一处\\深一层'])
  })

  it('取消不记：记录原样、下一次仍用旧值', async () => {
    seedSettings({ file: 'D:\\旧目录' })
    await mount()
    calls.nextOpen = null
    await openFileViaMenu()
    expect(storedDirs().file).toBe('D:\\旧目录')

    calls.nextOpen = { name: 'd.md', text: '', pathHint: 'D:\\旧目录\\d.md', mtimeMs: 1 }
    await openFileViaMenu()
    expect(calls.open).toEqual(['D:\\旧目录', 'D:\\旧目录'])
  })

  it('没有记录时传 undefined（＝让主进程退回系统默认，不写死任何目录）', async () => {
    seedSettings({})
    await mount()
    await openFileViaMenu()
    expect(calls.open).toEqual([undefined])
  })
})

describe('M1-258 选择文件夹：记录传下去、确认后写回所选目录本身', () => {
  it('传记录、写回目录本身（不是父目录）', async () => {
    seedSettings({ workspace: 'D:\\项目\\旧' })
    await mount()
    calls.nextChoose = 'E:\\项目\\新'
    await clickTestId('open-folder')
    expect(calls.choose).toEqual(['D:\\项目\\旧'])
    expect(storedDirs().workspace).toBe('E:\\项目\\新')
  })

  it('取消不记', async () => {
    seedSettings({ workspace: 'D:\\项目\\旧' })
    await mount()
    calls.nextChoose = null
    await clickTestId('open-folder')
    expect(storedDirs().workspace).toBe('D:\\项目\\旧')
  })
})
