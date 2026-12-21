// @vitest-environment jsdom
/**
 * M1-173 覆盖确认弹窗（jsdom 腿）。
 *
 * 断言面全落在本票自己那组 `overwrite-confirm-*` 上（不借 `close-confirm-*` 的名字——
 * 那是判据文档 L2 认的已验收面，混用等于两张票的账互相背书）。渲染走仓库惯例
 * createRoot + act + 原生 DOM 事件，零新依赖。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OverwriteConfirmDialog } from './OverwriteConfirmDialog'

interface Mounted {
  readonly root: Root
  readonly container: HTMLDivElement
  readonly onCancel: ReturnType<typeof vi.fn>
  readonly onContinue: ReturnType<typeof vi.fn>
}

let mounted: Mounted | null = null

function mount(name: string | null): Mounted {
  const container = document.createElement('div')
  document.body.append(container)
  const onCancel = vi.fn()
  const onContinue = vi.fn()
  const root = createRoot(container)
  act(() => {
    root.render(
      <OverwriteConfirmDialog name={name} onCancel={onCancel} onContinue={onContinue} />,
    )
  })
  mounted = { root, container, onCancel, onContinue }
  return mounted
}

function query(testid: string): HTMLElement | null {
  if (!mounted) throw new Error('未挂载')
  return mounted.container.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function pressEscape(): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
}

beforeEach(() => {
  document.body.innerHTML = ''
  mounted = null
})

function unmountNow(): void {
  const current = mounted
  mounted = null
  if (!current) return
  act(() => {
    current.root.unmount()
  })
  current.container.remove()
}

afterEach(unmountNow)

describe('M1-173 覆盖确认弹窗', () => {
  it('没有待答请求（name=null）时什么都不渲染', () => {
    mount(null)
    expect(query('overwrite-confirm')).toBeNull()
    expect(query('overwrite-confirm-scrim')).toBeNull()
  })

  it('两个按钮在场、默认焦点在「继续保存」、文案点名标签', () => {
    mount('笔记.md')
    const dialog = query('overwrite-confirm')
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(query('overwrite-confirm-message')?.textContent).toContain('笔记.md')

    const labels = ['overwrite-confirm-cancel', 'overwrite-confirm-continue'].map(
      (testid) => query(testid)?.textContent?.trim() ?? '',
    )
    expect(labels).toEqual(['取消', '继续保存'])
    expect(document.activeElement).toBe(query('overwrite-confirm-continue'))
  })

  it('两键各自触发对应回调；Esc＝取消', () => {
    const current = mount('笔记.md')
    click(query('overwrite-confirm-cancel'))
    click(query('overwrite-confirm-continue'))
    pressEscape()
    expect(current.onCancel).toHaveBeenCalledTimes(2)
    expect(current.onContinue).toHaveBeenCalledTimes(1)
  })

  it('点遮罩无动作', () => {
    const current = mount('笔记.md')
    click(query('overwrite-confirm-scrim'))
    expect(current.onCancel).not.toHaveBeenCalled()
    expect(current.onContinue).not.toHaveBeenCalled()
  })

  it('testid 独立一套：不出现任何 close-confirm-* 的名字', () => {
    mount('笔记.md')
    const container = mounted?.container
    if (!container) throw new Error('未挂载')
    expect(container.querySelector('[data-testid^="close-confirm"]')).toBeNull()
  })
})
