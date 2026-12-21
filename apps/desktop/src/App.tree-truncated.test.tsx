// @vitest-environment jsdom
/**
 * M1-194：文件树截断态**常驻可见**，App 级 jsdom 腿。
 *
 * 为什么在 App 层：票面 ②要的三条腿（rescan／切标签／重开工作区）全是编排——提示源必须
 * 是「当前扫描结果」的标志，不是一次性事件态，组件级测法只能把这套编排抄进测试自证。
 * 这里一律从 DOM 的真实入口驱动（侧栏刷新钮／树行／命令栏「选择文件夹」），断言只看 DOM。
 *
 * 夹具走真实 `showDirectoryPicker` → `scan()` 链路（同 `App.tree-refresh.test.tsx`）。
 * 浏览器适配器不设 `truncated`，所以文件数腿用真实条目数（>5,000）驱动，深度腿用
 * 13 层嵌套驱动——宿主侧那两种触顶的形状，这里各造一个。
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

type WindowWithBridge = Window & {
  __mdstudioTest?: MdStudioTestBridge
  showDirectoryPicker?: () => Promise<unknown>
}

interface FakeDir {
  readonly name: string
  readonly kind: 'directory'
  values(): AsyncIterable<unknown>
}

function dir(name: string, children: () => Promise<readonly unknown[]>): FakeDir {
  return {
    name,
    kind: 'directory',
    async *values(): AsyncIterable<unknown> {
      for (const child of await children()) yield child
    },
  }
}

function file(name: string): unknown {
  return {
    name,
    kind: 'file',
    getFile: async () => ({ name, text: async () => `# ${name}` }),
  }
}

/** 5,001 个 Markdown 文件（藏在子目录里，根层只出一行，jsdom 不用铺 5,001 行）。 */
function manyFiles(): FakeDir {
  return dir('many', async () => [
    dir('docs', async () => Array.from({ length: 5001 }, (_, index) => file(`f${index}.md`))),
  ])
}

/**
 * 13 层嵌套目录：第 13 层就是两个腿共同的上限之外那一层（宿主与浏览器适配器都只
 * 列到第 12 层以下），所以它的 children 必为空——正是渲染层反推深度顶的形状。
 * 另在根层放两篇可达文件，供「切标签」腿打开。
 */
function deepChain(level: number): FakeDir {
  return dir(`d${level}`, async () => (level >= 13 ? [] : [deepChain(level + 1)]))
}

function deepWorkspace(): FakeDir {
  return dir('deep', async () => [file('a.md'), file('b.md'), deepChain(1)])
}

/**
 * 选择器只在服务创建时被捕获一次（`createBrowserWorkspaceService` 的 `pick`），
 * 所以「换一个文件夹」必须换**返回值**，不能重装 `window.showDirectoryPicker`。
 */
function pickerFor(next: () => FakeDir): void {
  ;(window as WindowWithBridge).showDirectoryPicker = async () => next()
}

let root: Root | null = null
let container: HTMLDivElement | null = null

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function rows(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('.tree [role="treeitem"]') ?? [])]
}

function rowByPath(path: string): HTMLButtonElement {
  const found = rows().find((row) => row.dataset.path === path) ?? null
  if (!found) throw new Error(`行不在场：${path}`)
  return found
}

function noticeText(): string {
  return testid('files-truncated')?.textContent?.trim() ?? ''
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let tick = 0; tick < 20; tick += 1) await Promise.resolve()
  })
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 250))
  })
  await flush()
}

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await flush()
}

async function openWorkspace(): Promise<void> {
  click(testid('files-open-folder'))
  await flush()
}

/** 已开工作区后换一个文件夹：命令栏那颗「选择文件夹」（`open-folder`）。 */
async function switchWorkspace(): Promise<void> {
  click(testid('open-folder'))
  await flush()
  await settle()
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
  delete (window as WindowWithBridge).showDirectoryPicker
  localStorage.clear()
  window.history.replaceState(null, '/')
  vi.restoreAllMocks()
})

describe('m1-194 树截断态常驻可见', () => {
  it('① 文件数触顶：树上方常驻提示带 5,000，等一拍仍在（无 toast 生命周期）', async () => {
    pickerFor(manyFiles)
    await mount()
    await openWorkspace()
    await settle()

    expect(rowByPath('docs')).toBeTruthy()
    const notice = testid('files-truncated')
    expect(notice).not.toBeNull()
    expect(noticeText()).toContain('5,000')
    // 「常驻」的机械锚：等过一段真实时间（含 App 的 250ms 级定时器）后节点还在，
    // 且是同一个节点——不是被摘了又挂上新的一次性闪现。
    expect(testid('files-truncated')).toBe(notice)
  })

  it('② rescan 后提示仍在（标志随重扫重放，不是一次性事件）', async () => {
    pickerFor(manyFiles)
    await mount()
    await openWorkspace()
    await settle()
    expect(testid('files-truncated')).not.toBeNull()

    click(testid('files-refresh'))
    await settle()

    expect(testid('files-truncated')).not.toBeNull()
    expect(noticeText()).toContain('5,000')
  })

  it('② 切激活标签（tab id 变更）后提示仍在', async () => {
    pickerFor(deepWorkspace)
    await mount()
    await openWorkspace()
    await settle()
    expect(testid('files-truncated')).not.toBeNull()

    // 开第一篇、再开第二篇：激活标签 id 由此变更（提示是工作区级的，不跟着标签走）
    click(rowByPath('a.md'))
    await flush()
    click(rowByPath('b.md'))
    await flush()

    const tabs = bridge().getTabs()
    expect(tabs.length).toBeGreaterThanOrEqual(2)
    expect(tabs.find((tab) => tab.active)?.name).toBe('b.md')
    expect(testid('files-truncated')).not.toBeNull()
    expect(noticeText()).toContain('12 层')
  })

  it('② 重开工作区（状态重建）后，只要新结果仍触顶，提示仍在', async () => {
    let current: FakeDir = manyFiles()
    pickerFor(() => current)
    await mount()
    await openWorkspace()
    await settle()
    expect(testid('files-truncated')).not.toBeNull()

    current = deepWorkspace()
    await switchWorkspace()

    expect(testid('files-truncated')).not.toBeNull()
    expect(noticeText()).toContain('12 层')
  })

  it('③ 深度顶与文件数顶文案互异：13 层夹具带「12 层」、不提 5,000', async () => {
    let current: FakeDir = manyFiles()
    pickerFor(() => current)
    await mount()
    await openWorkspace()
    await settle()
    const filesText = noticeText()

    current = deepWorkspace()
    await switchWorkspace()
    const depthText = noticeText()

    expect(depthText).toContain('12 层')
    expect(depthText).not.toContain('5,000')
    expect(filesText).not.toBe(depthText)
  })

  it('④ 换开不触顶的工作区：提示消失（DOM 查询为 null）', async () => {
    let current: FakeDir = manyFiles()
    pickerFor(() => current)
    await mount()
    await openWorkspace()
    await settle()
    expect(testid('files-truncated')).not.toBeNull()

    current = dir('simple', async () => [file('a.md')])
    await switchWorkspace()

    expect(rowByPath('a.md')).toBeTruthy()
    expect(testid('files-truncated')).toBeNull()
  })
})
