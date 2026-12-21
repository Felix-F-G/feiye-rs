// @vitest-environment jsdom
/**
 * M1-273 第二段：浮层的 DOM 语义与三条关法（jsdom 腿）。
 *
 * 为什么在组件层：分组与键位排版由 `services/efficiency-guide.test.ts` 钉纯逻辑；这里钉
 * 只有渲染出来才成立的事——三列表头是不是真表头、四组是不是四个 `<tbody>`、Esc／点外／
 * 入口按钮三种点击各走哪条路、开面板焦点落在哪。App 级那条腿（入口按钮开合）走 e2e，
 * 组件单测不重造 App。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EfficiencyGuide } from './EfficiencyGuide'

let root: Root | null = null
let container: HTMLDivElement | null = null

function mount(onClose: () => void, entry?: HTMLButtonElement): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  const entryRef = { current: entry ?? null }
  root = createRoot(container)
  act(() => {
    root?.render(<EfficiencyGuide onClose={onClose} entryRef={entryRef} />)
  })
  return container
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 0
  })
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  container?.remove()
  container = null
  vi.unstubAllGlobals()
})

describe('M1-273 效率指南浮层', () => {
  it('是三列语义表：三个 th[scope=col]、每组一个 tbody 且首行是 colgroup 小标题', () => {
    const host = mount(() => {})
    const cols = [...host.querySelectorAll('th[scope="col"]')].map((node) => node.textContent)
    expect(cols).toEqual(['功能', '快捷键', 'Markdown'])

    const bodies = [...host.querySelectorAll('tbody')]
    expect(bodies.map((body) => body.querySelector('th[scope="colgroup"]')?.textContent)).toEqual([
      '行内格式',
      '段落',
      '插入',
      '编辑',
      '查找替换',
    ])
    // 非 modal：不铺遮罩、不设 aria-modal（指南要能一边看一边按正文键）。
    const dialog = host.querySelector('[role="dialog"]')
    expect(dialog?.getAttribute('aria-modal')).toBeNull()
    expect(host.querySelector('[data-testid="guide-scroll"] table')).not.toBeNull()
  })

  it('Esc 关（IME 组合态不算），关完由 App 决定焦点归宿', () => {
    const onClose = vi.fn()
    mount(onClose)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, isComposing: true }),
      )
    })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('点面板内不关、点外关、点入口按钮自己不关（否则先关再开，像没反应）', () => {
    const onClose = vi.fn()
    const entry = document.createElement('button')
    document.body.append(entry)
    const host = mount(onClose, entry)

    const inside = host.querySelector('.guide__title') as HTMLElement
    act(() => {
      inside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      entry.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()

    act(() => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    expect(onClose).toHaveBeenCalledTimes(1)
    entry.remove()
  })

  it('开面板焦点落到面板本体（读屏从「效率指南」念起）', () => {
    const host = mount(() => {})
    expect(document.activeElement).toBe(host.querySelector('[data-testid="guide"]'))
  })
})
