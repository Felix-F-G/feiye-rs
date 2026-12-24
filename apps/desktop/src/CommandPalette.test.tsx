// @vitest-environment jsdom
/**
 * R4-16（P4）：Ctrl+Shift+P 命令面板单测（jsdom，createRoot + act，照 AppMenuBar.test.tsx 惯例）。
 * 覆盖：纯函数（快捷键判据/扁平化/过滤/分组/走位跳过 disabled）；组件（打开显示/过滤 label·分组·最近·快捷键·
 * 空结果/↑↓/Home/End/Enter/点击/勾选保持并更新 aria-checked/普通命令与最近打开关闭/recent.open 带 path/
 * Esc·Tab·scrim 关闭/disabled 不可执行）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import {
  CommandPalette,
  PALETTE_RECENT_GROUP,
  edgeEnabledIndex,
  filterPaletteEntries,
  flattenPaletteEntries,
  groupPaletteEntries,
  isPaletteShortcut,
  nextEnabledIndex,
  nextPaletteIndex,
  paletteShortcutLabel,
  type PaletteEntry,
} from './CommandPalette'
import { createAppMenuModel, type AppMenuState } from './shared/app-menu'
import type { AppMenuInvokeRequest } from './AppMenuBar'

const BASE: AppMenuState = {
  focusMode: false,
  typewriterMode: false,
  recentFiles: ['C:\\docs\\笔记.md', 'C:\\docs\\另一篇.md'],
  keymapPlatform: 'win',
}

interface Mounted {
  readonly container: HTMLElement
  readonly root: Root
  readonly invokes: AppMenuInvokeRequest[]
  readonly closed: () => number
  readonly rerender: (state?: AppMenuState, open?: boolean) => void
  readonly cleanup: () => void
}

const mounted: Mounted[] = []

function mountPalette(state: AppMenuState = BASE, open = true): Mounted {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const invokes: AppMenuInvokeRequest[] = []
  let closed = 0
  let currentState = state
  let currentOpen = open
  const render = (): void => {
    act(() => {
      root.render(
        <CommandPalette
          open={currentOpen}
          state={currentState}
          onInvoke={(request) => invokes.push(request)}
          onClose={() => {
            closed += 1
          }}
        />,
      )
    })
  }
  render()
  const m: Mounted = {
    container,
    root,
    invokes,
    closed: () => closed,
    rerender: (nextState = currentState, nextOpen = currentOpen) => {
      currentState = nextState
      currentOpen = nextOpen
      render()
    },
    cleanup: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
  mounted.push(m)
  return m
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.cleanup()
})

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function key(input: HTMLElement, keyName: string): void {
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }))
  })
}

const visibleIds = (container: HTMLElement): string[] =>
  Array.from(container.querySelectorAll<HTMLElement>('.palette__item')).map(
    (el) => el.dataset.id ?? '',
  )

const activeId = (container: HTMLElement): string | null =>
  container.querySelector<HTMLElement>('.palette__item--active')?.dataset.id ?? null

describe('R4-16（P4）：纯函数', () => {
  it('isPaletteShortcut：win Ctrl+Shift+P / mac Cmd+Shift+P；无 alt；其它键/跨平台修饰键不认', () => {
    const ev = (over: Partial<{ key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
      key: 'p',
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...over,
    })
    expect(isPaletteShortcut(ev({ ctrlKey: true, shiftKey: true }), 'win')).toBe(true)
    expect(isPaletteShortcut(ev({ key: 'P', ctrlKey: true, shiftKey: true }), 'win')).toBe(true)
    expect(isPaletteShortcut(ev({ metaKey: true, shiftKey: true }), 'win')).toBe(false)
    expect(isPaletteShortcut(ev({ metaKey: true, shiftKey: true }), 'mac')).toBe(true)
    expect(isPaletteShortcut(ev({ ctrlKey: true, shiftKey: true }), 'mac')).toBe(false)
    // R3-7：Ctrl+K（无 Shift）是 format.link 链接，不再归命令面板；Ctrl+P（无 Shift）也不认
    expect(isPaletteShortcut(ev({ key: 'k', ctrlKey: true }), 'win')).toBe(false)
    expect(isPaletteShortcut(ev({ ctrlKey: true }), 'win')).toBe(false)
    expect(isPaletteShortcut(ev({ ctrlKey: true, shiftKey: true, altKey: true }), 'win')).toBe(false)
    expect(isPaletteShortcut(ev({ key: 'j', ctrlKey: true, shiftKey: true }), 'win')).toBe(false)
    expect(paletteShortcutLabel('win')).toBe('Ctrl+Shift+P')
    expect(paletteShortcutLabel('mac')).toBe('Cmd+Shift+P')
  })

  it('flattenPaletteEntries：最近打开（+清空）排最前，再文件/编辑/视图/帮助；勾选态/快捷键保留', () => {
    const entries = flattenPaletteEntries(createAppMenuModel(BASE), 'win')
    expect(entries[0]).toMatchObject({ kind: 'recent', id: 'recent.open', path: 'C:\\docs\\笔记.md', group: PALETTE_RECENT_GROUP })
    expect(entries[1]).toMatchObject({ kind: 'recent', path: 'C:\\docs\\另一篇.md' })
    const clear = entries.find((entry) => entry.id === 'recent.clear')
    expect(clear).toMatchObject({ kind: 'command', group: PALETTE_RECENT_GROUP, disabled: false })
    const save = entries.find((entry) => entry.id === 'file.save')
    expect(save).toMatchObject({ kind: 'command', label: '保存', accelerator: 'Ctrl+S', group: '文件', disabled: false })
    const sourceMode = entries.find((entry) => entry.id === 'view.source-mode')
    expect(sourceMode).toMatchObject({ kind: 'checkbox', label: '源码模式', checked: false })
    // 分组顺序：最近打开 → 文件 → 编辑 → 视图 → 帮助
    expect(groupPaletteEntries(entries).map((group) => group.label)).toEqual([
      PALETTE_RECENT_GROUP,
      '文件',
      '编辑',
      '视图',
      '帮助',
    ])
  })

  it('filterPaletteEntries：label / 分组 / 最近文件名·路径 / 快捷键 / id 大小写不敏感；空查询全量；无匹配空', () => {
    const entries = flattenPaletteEntries(createAppMenuModel(BASE), 'win')
    expect(filterPaletteEntries(entries, '')).toHaveLength(entries.length)
    expect(filterPaletteEntries(entries, '保存').map((e) => e.id)).toEqual(['file.save'])
    expect(filterPaletteEntries(entries, '视图').every((e) => e.group === '视图')).toBe(true)
    expect(filterPaletteEntries(entries, 'ctrl+shift+e').map((e) => e.id)).toContain('file.export-html')
    expect(filterPaletteEntries(entries, '笔记').map((e) => `${e.kind}:${e.path ?? e.id}`)).toEqual([
      'recent:C:\\docs\\笔记.md',
    ])
    expect(filterPaletteEntries(entries, 'FILE.OPEN').map((e) => e.id)).toEqual(['file.open'])
    expect(filterPaletteEntries(entries, 'zzz-不存在')).toEqual([])
  })

  it('nextPaletteIndex 循环；nextEnabledIndex/edgeEnabledIndex 跳过 disabled（全禁用安全）', () => {
    expect(nextPaletteIndex(0, -1, 3)).toBe(2)
    expect(nextPaletteIndex(2, 1, 3)).toBe(0)
    expect(nextPaletteIndex(0, 1, 0)).toBe(-1)
    const rows: readonly PaletteEntry[] = [
      { kind: 'command', id: 'a', label: 'A', group: 'g', disabled: true },
      { kind: 'command', id: 'b', label: 'B', group: 'g', disabled: false },
      { kind: 'command', id: 'c', label: 'C', group: 'g', disabled: true },
      { kind: 'command', id: 'd', label: 'D', group: 'g', disabled: false },
    ]
    expect(nextEnabledIndex(rows, 1, 1)).toBe(3)
    expect(nextEnabledIndex(rows, 3, 1)).toBe(1) // 环绕跳过 a
    expect(nextEnabledIndex(rows, 1, -1)).toBe(3) // 上移跳过 c
    expect(edgeEnabledIndex(rows, 'first')).toBe(1)
    expect(edgeEnabledIndex(rows, 'last')).toBe(3)
    const allDisabled = rows.map((row) => ({ ...row, disabled: true }))
    expect(nextEnabledIndex(allDisabled, 0, 1)).toBe(0)
    expect(edgeEnabledIndex(allDisabled, 'first')).toBe(-1)
    expect(edgeEnabledIndex([], 'last')).toBe(-1)
  })
})

describe('R4-16（P4）：CommandPalette 组件', () => {
  it('打开：dialog/aria-label、输入框聚焦、最近打开+四组全显示；勾选项 aria-checked=false；关闭态不渲染', () => {
    const m = mountPalette()
    const dialog = m.container.querySelector('[role="dialog"]')
    expect(dialog?.getAttribute('aria-label')).toBe('命令面板')
    expect(m.container.querySelector('[data-testid="command-palette"]')).toBeTruthy()
    const input = m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')
    expect(document.activeElement).toBe(input)
    expect(m.container.textContent).toContain(PALETTE_RECENT_GROUP)
    for (const label of ['文件', '编辑', '视图', '帮助']) {
      expect(m.container.querySelector(`[role="group"][aria-label="${label}"]`)).toBeTruthy()
    }
    expect(m.container.querySelectorAll('[data-testid="palette-item-recent"]')).toHaveLength(2)
    const sourceMode = m.container.querySelector<HTMLElement>('[data-testid="palette-item-view.source-mode"]')
    expect(sourceMode?.getAttribute('role')).toBe('menuitemcheckbox')
    expect(sourceMode?.getAttribute('aria-checked')).toBe('false')
    m.rerender(BASE, false)
    expect(m.container.querySelector('[data-testid="command-palette"]')).toBeNull()
  })

  it('过滤：label/分组/快捷键/最近文件名/空结果；清空恢复全量并保留分组', () => {
    const m = mountPalette()
    const input = m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!
    setInput(input, '保存')
    expect(visibleIds(m.container)).toEqual(['file.save'])
    setInput(input, '视图')
    expect(visibleIds(m.container).every((id) => id.startsWith('view.'))).toBe(true)
    setInput(input, 'Ctrl+Shift+E')
    expect(visibleIds(m.container)).toEqual(['file.export-html'])
    setInput(input, '笔记')
    expect(visibleIds(m.container)).toEqual(['recent.open'])
    expect(m.container.querySelector<HTMLElement>('[data-testid="palette-item-recent"]')?.dataset.path).toBe(
      'C:\\docs\\笔记.md',
    )
    setInput(input, 'zzz-不存在')
    expect(m.container.querySelectorAll('.palette__item')).toHaveLength(0)
    expect(m.container.querySelector('[data-testid="palette-empty"]')?.textContent).toContain('没有匹配')
    setInput(input, '')
    expect(m.container.querySelectorAll('.palette__item').length).toBeGreaterThan(10)
    expect(m.container.querySelector('[role="group"][aria-label="帮助"]')).toBeTruthy()
  })

  it('↑↓/Home/End 循环；Enter 执行普通命令 → onInvoke(id) + onClose；点击同样执行', () => {
    // 单条最近打开：首项 recent.open → recent.clear → file.open（便于断言走位顺序）
    const m = mountPalette({ ...BASE, recentFiles: ['C:\\docs\\笔记.md'] })
    const input = m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!
    expect(activeId(m.container)).toBe('recent.open')
    key(input, 'ArrowDown')
    expect(activeId(m.container)).toBe('recent.clear')
    key(input, 'ArrowDown')
    expect(activeId(m.container)).toBe('file.open')
    key(input, 'ArrowUp')
    expect(activeId(m.container)).toBe('recent.clear')
    key(input, 'End')
    expect(activeId(m.container)).toBe('help.about')
    key(input, 'Home')
    expect(activeId(m.container)).toBe('recent.open')
    key(input, 'ArrowUp') // 环绕到末项
    expect(activeId(m.container)).toBe('help.about')
    key(input, 'Enter')
    expect(m.invokes).toEqual([{ id: 'help.about' }])
    expect(m.closed()).toBe(1)

    // 点击执行（普通命令）
    const m2 = mountPalette()
    const save = m2.container.querySelector<HTMLButtonElement>('[data-testid="palette-item-file.save"]')!
    act(() => {
      save.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(m2.invokes).toEqual([{ id: 'file.save' }])
    expect(m2.closed()).toBe(1)
  })

  it('勾选态：Enter 执行 → onInvoke(id) 但不 onClose；状态回流后 aria-checked 更新且面板保持打开', () => {
    const m = mountPalette()
    const input = m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!
    setInput(input, '源码')
    expect(visibleIds(m.container)).toEqual(['view.source-mode'])
    key(input, 'Enter')
    expect(m.invokes).toEqual([{ id: 'view.source-mode' }])
    expect(m.closed()).toBe(0)
    expect(m.container.querySelector('[data-testid="command-palette"]')).toBeTruthy()
    // App 回流：sourceMode true → 勾选更新
    m.rerender({ ...BASE, sourceMode: true })
    const sourceMode = m.container.querySelector<HTMLElement>('[data-testid="palette-item-view.source-mode"]')
    expect(sourceMode?.getAttribute('aria-checked')).toBe('true')
    // 再执行一次仍保持打开
    key(input, 'Enter')
    expect(m.invokes).toHaveLength(2)
    expect(m.closed()).toBe(0)
  })

  it('最近打开：点击/Enter → onInvoke({id:"recent.open", path}) + onClose', () => {
    const m = mountPalette()
    const recent = m.container.querySelector<HTMLButtonElement>('[data-testid="palette-item-recent"]')!
    act(() => {
      recent.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(m.invokes).toEqual([{ id: 'recent.open', path: 'C:\\docs\\笔记.md' }])
    expect(m.closed()).toBe(1)
  })

  it('disabled：空最近列表时「清空最近打开」禁用且不可执行/不可选中（首项落到 file.open，环绕跳过它）', () => {
    const m = mountPalette({ ...BASE, recentFiles: [] })
    const clear = m.container.querySelector<HTMLButtonElement>('[data-testid="palette-item-recent.clear"]')!
    expect(clear.disabled).toBe(true)
    // 初始选中 = 首个可选项（跳过 disabled）
    expect(activeId(m.container)).toBe('file.open')
    key(m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!, 'Home')
    expect(activeId(m.container)).toBe('file.open')
    key(m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!, 'End')
    expect(activeId(m.container)).toBe('help.about')
    // 末项再下移环绕：跳过 disabled 的 recent.clear → file.open
    key(m.container.querySelector<HTMLInputElement>('[data-testid="command-palette-input"]')!, 'ArrowDown')
    expect(activeId(m.container)).toBe('file.open')
    // 点击 disabled 项不执行
    act(() => {
      clear.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(m.invokes).toEqual([])
    expect(m.closed()).toBe(0)
  })

  it('Esc / Tab / 点 scrim → onClose（不执行任何命令）', () => {
    const m = mountPalette()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(m.closed()).toBe(1)
    expect(m.invokes).toEqual([])
    const m2 = mountPalette()
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
    })
    expect(m2.closed()).toBe(1)
    const m3 = mountPalette()
    const scrim = m3.container.querySelector<HTMLElement>('[data-testid="command-palette"]')!
    act(() => {
      scrim.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(m3.closed()).toBe(1)
    expect(m3.invokes).toEqual([])
  })
})
