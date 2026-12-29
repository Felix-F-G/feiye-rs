// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import type { MenuSpec } from '@md-studio/editor-core'
import { ContextMenu } from './ContextMenu'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ITEMS: readonly MenuSpec[] = [
  { kind: 'item', id: 'undo', label: '撤销', shortcut: 'Ctrl+Z' },
  { kind: 'separator' },
  {
    kind: 'submenu',
    id: 'format',
    label: '格式',
    items: [
      { kind: 'item', id: 'format.superscript', label: '上标' },
      { kind: 'item', id: 'format.subscript', label: '下标' },
      { kind: 'item', id: 'format.bold', label: '加粗', disabled: true },
    ],
  },
]

describe('R7-1（A 方案）ContextMenu 自绘右键菜单', () => {
  let container: HTMLDivElement
  let root: Root
  let onPick: Mock<(id: string) => void>
  let onClose: Mock<() => void>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onPick = vi.fn<(id: string) => void>()
    onClose = vi.fn<() => void>()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const mount = (): void => {
    act(() => {
      root.render(<ContextMenu items={ITEMS} x={100} y={120} onPick={onPick} onClose={onClose} />)
    })
  }

  it('渲染顶层项/分隔线/子菜单；点可用项回 id，禁用项不回', () => {
    mount()
    const menu = container.querySelector('[data-testid="context-menu"]')
    expect(menu).toBeTruthy()
    // 2.0.6：菜单根带 data-cell-edit-keep（格编辑面开着时点菜单不写回/不退态——
    // 右键格式只作用于格内选区的根因修复）。
    expect(menu?.hasAttribute('data-cell-edit-keep')).toBe(true)
    const undo = container.querySelector<HTMLButtonElement>('[data-testid="context-menu-item-undo"]')
    expect(undo?.textContent).toContain('撤销')
    expect(undo?.textContent).toContain('Ctrl+Z')
    act(() => undo?.click())
    expect(onPick).toHaveBeenCalledWith('undo')
    // 子菜单：点格式展开，再点上标
    act(() => container.querySelector<HTMLButtonElement>('[data-testid="context-menu-item-format"]')?.click())
    const sup = container.querySelector<HTMLButtonElement>('[data-testid="context-menu-item-format.superscript"]')
    expect(sup?.textContent).toContain('上标')
    act(() => sup?.click())
    expect(onPick).toHaveBeenCalledWith('format.superscript')
    // 禁用项不回
    const bold = container.querySelector<HTMLButtonElement>('[data-testid="context-menu-item-format.bold"]')
    expect(bold?.disabled).toBe(true)
    act(() => bold?.click())
    expect(onPick).not.toHaveBeenCalledWith('format.bold')
  })

  it('Esc 关（onClose）；点菜单外关；点菜单内不关', () => {
    mount()
    const menu = container.querySelector<HTMLElement>('[data-testid="context-menu"]')
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => {
      menu?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
