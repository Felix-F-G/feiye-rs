// @vitest-environment jsdom
/**
 * M1-233 Ctrl+P 快速打开的 App 级编排（jsdom 腿）。
 *
 * 为什么在 App 层：面板本身只报路径，真正要钉的是「按了 Ctrl+P 之后 app 会怎样」——
 * 打开面板、把路径交回既有打开链路、已开标签只激活、Esc 回焦编辑器、导航期间不动盘。
 * 这几条全都跨组件（keydown 面 + 面板 + 打开链路 + 焦点归还），组件级测试碰不到。
 *
 * 工作区腿走虚拟表（M1-5 注入面）：`search.setFiles` 之后文件树、快速打开候选、
 * 打开时的读档都落在同一张内存表上，所以这里不需要 `showDirectoryPicker`，也不需要
 * 真机；读档与写盘都对着桥读数断言。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EditorView } from '@codemirror/view'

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

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function items(): HTMLElement[] {
  return [...(container?.querySelectorAll<HTMLElement>('[data-testid="quick-open-item"]') ?? [])]
}

function typeInto(node: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function pressOn(target: EventTarget, key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  })
}

/** Ctrl+P：跟用户按键一样打在 window 上（App 的键位面挂在 window）。 */
function ctrlP(): void {
  pressOn(window, 'p', { ctrlKey: true })
}

function quickOpenInput(): HTMLInputElement {
  const node = testid('quick-open-input')
  if (!(node instanceof HTMLInputElement)) throw new Error('快速打开输入框不在场')
  return node
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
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

async function openWorkspace(
  files: readonly { readonly path: string; readonly text: string }[],
): Promise<void> {
  const search = bridge().search
  if (!search) throw new Error('桥没有 search 面（浏览器腿应装）')
  act(() => {
    search.setFiles(files)
  })
  await flush()
}

/** 开面板 → 键入 → 回车，走完整条「用户按键」链。 */
async function openViaQuickOpen(query: string): Promise<void> {
  ctrlP()
  await flush()
  typeInto(quickOpenInput(), query)
  await flush()
  pressOn(quickOpenInput(), 'Enter')
  await flush()
}

function tabNames(): string[] {
  return bridge()
    .getTabs()
    .map((tab) => tab.name)
}

function activeTabName(): string | null {
  return (
    bridge()
      .getTabs()
      .find((tab) => tab.active)?.name ?? null
  )
}

function tabIdOf(name: string): string | null {
  return (
    bridge()
      .getTabs()
      .find((tab) => tab.name === name)?.id ?? null
  )
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

/** 标签条上的「未命名.md」标签（真实点击切标签，不走桥）。 */
function clickTab(name: string): void {
  const tabs = [...(container?.querySelectorAll<HTMLElement>('.tabs [role="tab"]') ?? [])]
  const tab = tabs.find((node) => node.querySelector('.tab__name')?.textContent === name)
  // 可点的是里面的 `.tab__label` 按钮（外层 role=tab 只是语义容器）
  const label = tab?.querySelector<HTMLElement>('.tab__label') ?? null
  if (!label) throw new Error(`标签不在场：${name}`)
  click(label)
}

function editorHasFocus(): boolean {
  const editor = container?.querySelector<HTMLElement>('.cm-editor') ?? null
  return editor !== null && editor.contains(document.activeElement)
}

function editorView(): EditorView {
  const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
  const view = content ? EditorView.findFromDOM(content) : null
  if (!view) throw new Error('CM6 view 未就绪')
  return view
}

const WORKSPACE_FILES = [
  { path: 'editor/co.md', text: '# co' },
  { path: 'notes/alpha.md', text: '# alpha' },
  { path: 'notes/周报.md', text: '# 周报' },
]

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

describe('① Ctrl+P 开面板', () => {
  it('按 Ctrl+P 出面板，焦点落输入框，且不改动任何标签', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)

    ctrlP()
    await flush()

    expect(testid('quick-open')).not.toBeNull()
    expect(document.activeElement).toBe(quickOpenInput())
    expect(tabNames()).toEqual(['未命名.md'])
  })

  it('没有工作区时面板也开，空态提示先打开文件夹', async () => {
    await mount()

    ctrlP()
    await flush()

    expect(testid('quick-open')).not.toBeNull()
    expect(testid('quick-open-empty')?.textContent ?? '').toContain('打开文件夹')
  })
})

describe('② 输入过滤 / ④ Enter 打开', () => {
  it('键入文件名过滤后回车 → 打开发起文件，标签与内容都对', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)

    await openViaQuickOpen('co')

    expect(items()).toHaveLength(0) // 面板已关（列表随之移除）
    expect(tabNames()).toEqual(['未命名.md', 'co.md'])
    expect(activeTabName()).toBe('co.md')
    expect(editorView().state.doc.toString()).toBe('# co')
  })

  it('没有匹配时面板给一句话，回车不打开任何东西', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)

    ctrlP()
    await flush()
    typeInto(quickOpenInput(), '不存在的文件')
    await flush()

    expect(testid('quick-open-empty')?.textContent ?? '').toContain('不存在的文件')
    pressOn(quickOpenInput(), 'Enter')
    await flush()

    expect(tabNames()).toEqual(['未命名.md'])
  })
})

describe('⑤ Esc 关闭且不打开文件', () => {
  it('Esc 关面板、不打标签、焦点回编辑器', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)

    ctrlP()
    await flush()
    typeInto(quickOpenInput(), 'co')
    await flush()
    pressOn(quickOpenInput(), 'Escape')
    await flush()

    expect(testid('quick-open')).toBeNull()
    expect(tabNames()).toEqual(['未命名.md'])
    expect(editorHasFocus()).toBe(true)
  })
})

describe('⑥ 空查询列最近打开', () => {
  it('打开过 co.md 后，再开面板（不输入）第一条就是它', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)
    await openViaQuickOpen('co')

    ctrlP()
    await flush()

    expect(items()[0]?.dataset.path).toBe('editor/co.md')
  })
})

describe('⑦ 已开标签只激活、不重开', () => {
  it('同一路径第二次走 Ctrl+P 回车 → 标签数不变、同一个 id、没有重复标签', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)
    await openViaQuickOpen('co')
    const idBefore = tabIdOf('co.md')
    expect(idBefore).not.toBeNull()

    clickTab('未命名.md')
    await flush()
    expect(activeTabName()).toBe('未命名.md')

    await openViaQuickOpen('co')

    expect(tabNames()).toEqual(['未命名.md', 'co.md'])
    expect(tabIdOf('co.md')).toBe(idBefore)
    expect(activeTabName()).toBe('co.md')
  })
})

describe('⑧ 面板只是导航：不动盘', () => {
  it('开面板、过滤、Esc 全程不写盘、不新建文件、不改工作区表', async () => {
    await mount()
    await openWorkspace(WORKSPACE_FILES)
    const before = bridge().workspace?.getTable().length ?? 0
    const mutationsBefore = bridge().workspace?.getMutationCount() ?? 0

    ctrlP()
    await flush()
    typeInto(quickOpenInput(), 'alpha')
    await flush()
    pressOn(quickOpenInput(), 'Escape')
    await flush()

    expect(bridge().workspace?.getTable().length ?? 0).toBe(before)
    expect(bridge().workspace?.getMutationCount() ?? 0).toBe(mutationsBefore)
    expect(tabNames()).toEqual(['未命名.md'])
  })
})
