// @vitest-environment jsdom
/**
 * R7-1 2.0.8：标签重命名（A+B：双击标签名 / 标签聚焦 F2 / 右键标签「重命名」）。
 * 走虚拟工作区表（M1-5 注入面，与 App.tree-crud.test.tsx 同一套装置）：workspace.rename
 * 落在虚拟表上，标签 name/pathHint 跟、tab id 不动、树重扫、状态栏报；失败留输入框+报错。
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
  if (!installed) throw new Error('桥未装上')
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
function rightClick(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 24, clientY: 48 }),
    )
  })
}
function press(target: HTMLElement, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}
function typeInto(node: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function rowByPath(path: string): HTMLButtonElement {
  const found = [...(container?.querySelectorAll<HTMLButtonElement>('.tree [role="treeitem"]') ?? [])].find(
    (row) => row.dataset.path === path,
  )
  if (!found) throw new Error(`行不在场：${path}`)
  return found
}
function tabLabels(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('.tab__label') ?? [])]
}
function tabLabel(name: string): HTMLButtonElement {
  const found = tabLabels().find((label) => label.textContent?.includes(name))
  if (!found) throw new Error(`标签不在场：${name}`)
  return found
}
function tabNames(): string[] {
  return bridge().getTabs().map((tab) => tab.name)
}
function tabIds(): string[] {
  return bridge().getTabs().map((tab) => tab.id)
}
function statusText(): string {
  return container?.textContent ?? ''
}
function renameInput(): HTMLInputElement | null {
  return container?.querySelector<HTMLInputElement>('[data-testid="tab-rename-input"]') ?? null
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
async function openWorkspace(files: readonly { readonly path: string; readonly text: string }[]): Promise<void> {
  const search = bridge().search
  if (!search) throw new Error('桥没有 search 面')
  act(() => {
    search.setFiles(files)
  })
  await flush()
}
async function openDoc(path: string): Promise<void> {
  const parts = path.split('/')
  if (parts.length > 1) {
    const hasRow = [...(container?.querySelectorAll<HTMLButtonElement>('.tree [role="treeitem"]') ?? [])].some(
      (row) => row.dataset.path === path,
    )
    if (!hasRow) {
      click(rowByPath(parts[0] ?? ''))
      await flush()
    }
  }
  click(rowByPath(path))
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

describe('R7-1 2.0.8 标签重命名（A+B）', () => {
  it('双击标签名 → 就地输入（选中主干、扩展名保留）→ Enter 提交：标签/树跟、id 不动', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    await openDoc('docs/a.md')
    const ids = tabIds()

    act(() => {
      tabLabel('a.md').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    const input = renameInput()
    expect(input?.value).toBe('a.md')
    expect(input?.selectionStart).toBe(0)
    expect(input?.selectionEnd).toBe(1)

    typeInto(input as HTMLInputElement, 'c.md')
    press(input as HTMLInputElement, 'Enter')
    await flush()

    expect(renameInput()).toBeNull()
    expect(tabNames()).toEqual(expect.arrayContaining(['c.md']))
    expect(tabNames()).not.toContain('a.md')
    expect(tabIds()).toEqual(ids)
    expect(rowByPath('docs/c.md')).not.toBeNull()
    expect(statusText()).toContain('已重命名为「c.md」')
  })

  it('右键标签 → 菜单「重命名」；Esc 取消不改名', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    await openDoc('docs/a.md')

    rightClick(tabLabel('a.md').closest('.tab'))
    expect(testid('context-menu')).not.toBeNull()
    click(testid('context-menu-item-tab.rename'))
    const input = renameInput() as HTMLInputElement
    expect(input?.value).toBe('a.md')
    typeInto(input, 'zzz.md')
    press(input, 'Escape')
    await flush()

    expect(renameInput()).toBeNull()
    expect(tabNames()).toContain('a.md')
    expect(tabNames()).not.toContain('zzz.md')
  })

  it('标签聚焦 F2 → 就地输入；重名失败留在输入框 + 状态栏报错，不改名', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    await openDoc('docs/a.md')
    await openDoc('docs/b.md')
    await openDoc('docs/a.md')

    press(tabLabel('a.md'), 'F2')
    const input = renameInput() as HTMLInputElement
    expect(input).not.toBeNull()
    typeInto(input, 'b.md')
    press(input, 'Enter')
    await flush()

    const still = renameInput()
    expect(still).not.toBeNull()
    expect(still?.value).toBe('b.md')
    expect(still?.getAttribute('aria-invalid')).toBe('true')
    expect(statusText()).toContain('重命名失败：这个名字已经有了')
    expect(tabNames()).toContain('a.md')
    expect(tabNames()).toContain('b.md')
  })

  it('未保存新文档（无 pathHint）：双击不进入输入，提示先保存；右键菜单「重命名」置灰', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    click(container?.querySelector<HTMLButtonElement>('.tabs__new') ?? null)
    await flush()
    const before = tabNames()
    const newLabel = tabLabels().at(-1)
    expect(newLabel).toBeTruthy()
    act(() => {
      newLabel?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    })
    expect(renameInput()).toBeNull()
    expect(statusText()).toContain('未保存的文档请先保存再重命名')

    rightClick(newLabel?.closest('.tab') ?? null)
    const item = testid('context-menu-item-tab.rename') as HTMLButtonElement | null
    expect(item).not.toBeNull()
    expect(item?.disabled).toBe(true)
    expect(tabNames()).toEqual(before)
  })
})
