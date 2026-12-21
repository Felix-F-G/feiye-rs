// @vitest-environment jsdom
/**
 * M1-226：视图按钮的 caret 接线（App 级、jsdom 腿）。M1-271 起「格式 ▾」同款接线。
 *
 * 为什么是 App 级而不是只测图标：图标本身在 `command-icons.test.tsx` 钉了几何，
 * 但「那颗图有没有真的挂到按钮上」以及**屏外量测行是否同构**都只在 App 的渲染里成立。
 * 后者是宽度账的地基——量测行少挂一颗 caret，栏上按钮就比量到的宽 15px，
 * 344／544 档的收起判定会整体前移，而单测集合断言看不出这件事。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi } from './shared/api'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

/** 按钮里的 caret（没有就返回 null，方便断言「别的按钮不许有」）。 */
function caretIn(element: Element | null): SVGElement | null {
  return element?.querySelector<SVGElement>('svg.app__cmd-caret') ?? null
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
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-226 视图按钮的 caret（M1-271「格式」同款）', () => {
  it('栏上「视图」钮挂了一颗 caret，几何照稿（viewBox 12／1.4／一条折线）', async () => {
    await mount()
    const button = container?.querySelector('[data-testid="view-menu"]') ?? null
    expect(button).not.toBeNull()

    const caret = caretIn(button)
    expect(caret).not.toBeNull()
    expect(caret?.getAttribute('viewBox')).toBe('0 0 12 12')
    expect(caret?.getAttribute('stroke-width')).toBe('1.4')
    expect(caret?.getAttribute('stroke-linecap')).toBe('round')
    expect(caret?.getAttribute('aria-hidden')).toBe('true')
    expect(caret?.querySelector('path')?.getAttribute('d')).toBe('M3 4.5 6 7.5 9 4.5')
  })

  it('caret 排在「视图」二字之后（下拉提示在右，不挤到图标与文字中间）', async () => {
    await mount()
    const button = container?.querySelector('[data-testid="view-menu"]') ?? null
    const caret = caretIn(button)
    const label = button?.querySelector('.app__cmd-label') ?? null
    expect(caret).not.toBeNull()
    expect(label).not.toBeNull()
    if (!caret || !label) throw new Error('caret／label 不在场')
    // 文本节点顺序：label 在 caret 之前（comparison 用位序，jsdom 无布局也能判）
    expect(label.compareDocumentPosition(caret) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('屏外量测行与栏上同构：量测的「视图」钮也带同一颗 caret（否则量到的宽偏小 15px）', async () => {
    await mount()
    const measured = container?.querySelector('[data-measure-id="view-menu"]') ?? null
    expect(measured).not.toBeNull()
    expect(caretIn(measured)).not.toBeNull()
    expect(caretIn(measured)?.getAttribute('viewBox')).toBe('0 0 12 12')
  })

  it('「格式 ▾」与「视图 ▾」两颗带 caret（M1-271 方向 B 的触发钮形状）', async () => {
    await mount()
    const button = container?.querySelector('[data-testid="format-menu"]') ?? null
    expect(button).not.toBeNull()
    const caret = caretIn(button)
    expect(caret).not.toBeNull()
    expect(caret?.getAttribute('viewBox')).toBe('0 0 12 12')
    expect(caret?.getAttribute('stroke-width')).toBe('1.4')
  })

  it('只有「格式」「视图」两颗带 caret，其余栏上按钮与量测行按钮都不许有', async () => {
    await mount()
    // 带 caret 的两颗都包在 `.app__more-wrap` 里，所以直接子按钮只能是没有 caret 的那批。
    const barButtons = [...(container?.querySelectorAll('.app__commands > button') ?? [])]
    expect(barButtons.length).toBeGreaterThan(0)
    for (const button of barButtons) {
      expect(caretIn(button), `按钮 ${button.getAttribute('data-testid')} 不该有 caret`).toBeNull()
    }
    const measuredButtons = [...(container?.querySelectorAll('.app__cmd-measure button') ?? [])]
    const withCaret = measuredButtons.filter((button) => caretIn(button) !== null)
    expect(withCaret.map((button) => button.getAttribute('data-measure-id'))).toEqual([
      'format-menu',
      'view-menu',
    ])
  })
})
