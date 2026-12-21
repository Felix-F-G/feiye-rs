// @vitest-environment jsdom
/**
 * M1-233 快速打开面板的键位与列表（组件腿）。
 *
 * 只钉面板自己的契约：最近打开最多 10 条且按新→旧、查询过滤、↑↓ 不环绕、
 * 回车只回调路径、Esc 只回调关闭、空态必须有话。打开文件之后的事（去重、脏标签、
 * 最近记账）归 App 的既有链路，在 `App.quick-open.test.tsx` 里钉。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QuickOpenPanel, type QuickOpenPanelProps } from './QuickOpenPanel'
import type { QuickOpenFile } from './filter'

let root: Root | null = null
let container: HTMLDivElement | null = null

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function items(): HTMLElement[] {
  if (!container) return []
  return [...container.querySelectorAll<HTMLElement>('[data-testid="quick-open-item"]')]
}

function itemPaths(): string[] {
  return items().map((item) => item.dataset.path ?? '')
}

function selectedIndex(): number {
  return items().findIndex((item) => item.dataset.selected === 'true')
}

function input(): HTMLInputElement {
  const node = testid('quick-open-input')
  if (!(node instanceof HTMLInputElement)) throw new Error('输入框不在场')
  return node
}

/** 绕开 React 的 value tracker，否则输入事件会被当成「没变」吞掉。 */
function typeInto(value: string): void {
  const node = input()
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function press(key: string): void {
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

function file(name: string, dir = 'notes'): QuickOpenFile {
  return { path: `C:\\${dir}\\${name}`, name, searchText: `${dir}/${name}` }
}

function render(overrides: Partial<QuickOpenPanelProps> = {}): {
  onOpen: ReturnType<typeof vi.fn>
  onClose: ReturnType<typeof vi.fn>
} {
  const onOpen = vi.fn()
  const onClose = vi.fn()
  const props: QuickOpenPanelProps = {
    files: [file('a.md'), file('co.md')],
    recentFiles: [],
    workspaceOpen: true,
    truncated: false,
    onOpen,
    onClose,
    ...overrides,
  }
  act(() => {
    root?.render(<QuickOpenPanel {...props} />)
  })
  return { onOpen, onClose }
}

/** 12 条最近打开：新→旧，序号越小越新。 */
function twelveRecents(): string[] {
  return Array.from({ length: 12 }, (_, index) => `C:\\notes\\f${index + 1}.md`)
}

beforeEach(() => {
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
})

describe('最近打开（空查询）', () => {
  it('最多列 10 条，按最近使用序（第 1 条最新）', () => {
    render({ recentFiles: twelveRecents(), files: [] })

    expect(items()).toHaveLength(10)
    expect(itemPaths()).toEqual(twelveRecents().slice(0, 10))
  })

  it('重复路径先去重，再截 10 条', () => {
    const recents = ['C:\\notes\\a.md', 'C:\\notes\\a.md', ...twelveRecents().slice(1)]
    render({ recentFiles: recents, files: [] })

    expect(items()).toHaveLength(10)
    expect(itemPaths()[0]).toBe('C:\\notes\\a.md')
  })
})

describe('查询过滤', () => {
  it('按文件名过滤，结果只留命中项', () => {
    render()
    typeInto('co')

    expect(itemPaths()).toEqual(['C:\\notes\\co.md'])
  })

  it('没有匹配时给一句人话，且列表为空', () => {
    render()
    typeInto('不存在的文件')

    expect(items()).toHaveLength(0)
    expect(testid('quick-open-empty')?.textContent ?? '').toContain('不存在的文件')
  })

  it('查询清空后回到最近打开', () => {
    render({ recentFiles: ['C:\\notes\\only.md'] })
    typeInto('only')
    expect(itemPaths()).toEqual(['C:\\notes\\only.md'])
    typeInto('')

    expect(itemPaths()).toEqual(['C:\\notes\\only.md'])
    expect(items()).toHaveLength(1)
  })
})

describe('键位', () => {
  it('开面板焦点落输入框', () => {
    render()

    expect(document.activeElement).toBe(input())
  })

  it('↑↓ 移动选择且不环绕', () => {
    render({ files: [file('1.md'), file('2.md'), file('3.md')] })
    typeInto('m') // 三条都命中

    expect(selectedIndex()).toBe(0)
    press('ArrowUp')
    expect(selectedIndex()).toBe(0)

    press('ArrowDown')
    press('ArrowDown')
    expect(selectedIndex()).toBe(2)

    press('ArrowDown')
    expect(selectedIndex()).toBe(2)

    press('ArrowUp')
    expect(selectedIndex()).toBe(1)
  })

  it('查询变化后选中回第一条（不错位打开）', () => {
    render({ files: [file('1.md'), file('2.md')] })
    typeInto('m')
    press('ArrowDown')
    expect(selectedIndex()).toBe(1)

    typeInto('2.m')
    expect(selectedIndex()).toBe(0)
  })

  it('回车打开所选文件，路径原样交回', () => {
    const { onOpen } = render()
    typeInto('co')
    press('Enter')

    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen).toHaveBeenCalledWith('C:\\notes\\co.md')
  })

  it('Esc 只回调关闭，绝不打开文件', () => {
    const { onOpen, onClose } = render()
    typeInto('co')
    press('Escape')

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('焦点不在输入框时，窗口级 Esc 仍能关面板', () => {
    const { onOpen, onClose } = render()
    // Tab 离开输入框、或点面板内空白之后焦点不在输入框；Esc 不能跟着失效。
    input().blur()
    expect(document.activeElement).not.toBe(input())

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onOpen).not.toHaveBeenCalled()
  })

  it('IME 组合态的 Esc 不关面板（只取消候选，不误关）', () => {
    const { onClose } = render()

    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
          isComposing: true,
        }),
      )
    })

    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('无障碍属性', () => {
  it('零结果时 aria-controls 不指向不存在的列表', () => {
    render()
    typeInto('不存在的文件')

    expect(items()).toHaveLength(0)
    expect(input().hasAttribute('aria-controls')).toBe(false)
  })

  it('有列表时 aria-controls 指向列表 id', () => {
    render({ recentFiles: ['C:\\notes\\x.md'] })

    expect(input().getAttribute('aria-controls')).toBe('quick-open-list')
    expect(testid('quick-open-list')?.id).toBe('quick-open-list')
  })
})

describe('空态与截断提示', () => {
  it('没开工作区且没有最近打开 → 提示先打开文件夹', () => {
    render({ files: [], recentFiles: [], workspaceOpen: false })

    expect(items()).toHaveLength(0)
    expect(testid('quick-open-empty')?.textContent ?? '').toContain('打开文件夹')
  })

  it('开了工作区但还没打开过文件 → 提示直接键入搜索', () => {
    render({ files: [file('a.md')], recentFiles: [], workspaceOpen: true })

    expect(testid('quick-open-empty')?.textContent ?? '').toContain('搜索当前工作区')
  })

  it('扫描被截断 → 「列表不全」可见，但不阻断选择', () => {
    render({ truncated: true, files: [file('a.md')] })

    expect(testid('quick-open-truncated')?.textContent ?? '').toContain('列表不全')
    // 截断只提示，查询照样可用
    typeInto('a.md')
    expect(itemPaths()).toHaveLength(1)
  })

  it('未截断时不出提示条', () => {
    render()
    expect(testid('quick-open-truncated')).toBeNull()
  })
})

describe('鼠标', () => {
  it('点遮罩关闭，点面板内部不关', () => {
    const { onClose } = render()

    // 点面板内部：事件冒泡到遮罩，但 target ≠ currentTarget → 不关
    act(() => {
      testid('quick-open')?.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      )
    })
    expect(onClose).not.toHaveBeenCalled()

    // 遮罩自身：target === currentTarget → 关
    act(() => {
      testid('quick-open-scrim')?.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
      )
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('点列表项直接打开该条', () => {
    const { onOpen } = render()
    typeInto('m') // .md 两条都命中
    const second = items()[1]
    if (!second) throw new Error('第二项不在场')
    act(() => {
      second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    })

    expect(onOpen).toHaveBeenCalledWith('C:\\notes\\co.md')
  })
})
