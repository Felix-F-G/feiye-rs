// @vitest-environment jsdom
/**
 * M1-254 点回正文：焦点与组字计数两条路都要走通（锋哥 2026-11-29 1.3.1 真机：
 * 「新开一个空白文档，鼠标点击非编辑区，那么就无法写字了。只有切换到别的 tab，
 * 再切换回来才行。」；非编辑区＝侧栏／工具栏／标签条／状态栏四处全中）。
 *
 * 为什么在 App 层：这是产品入口的整条路——点侧栏让焦点离场，再点回正文，焦点必须
 * 回到编辑器；组字计数卡住时还要同时自愈（复位动作＝`view.setState`，与「切标签能
 * 救活」同一刀）。单测从真实入口走，不复制任何装配。
 *
 * 落点用**正文下方空白**（`.cm-scroller`）：空白文档下真实点击的多数落点，也是 jsdom
 * 里唯一能触发 Core `blank-click.ts` 那条 early-return 的地方（组字态 `:48` 挡板）。
 * 正文文字（`.cm-content`）单独一条作控制组：CM6 原生取焦，改动不许弄坏它。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorView } from '@codemirror/view'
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

function need<T extends Element>(selector: string): T {
  const found = container?.querySelector<T>(selector) ?? null
  if (!found) throw new Error(`元素不在场：${selector}`)
  return found
}

function focusIsInEditor(): boolean {
  return need('.cm-content').contains(document.activeElement)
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
  await flush() // journal read / 设置诊断落地
}

/** jsdom 无 PointerEvent 构造器；button/bubbles 是 MouseEvent 共享的事件面。 */
function fire(element: Element, type: 'pointerdown' | 'mousedown'): void {
  act(() => {
    element.dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true }))
  })
}

/** 一次真实点击的顺序：pointerdown → mousedown（CM6 在 mousedown 里取焦）。 */
function click(element: Element): void {
  fire(element, 'pointerdown')
  fire(element, 'mousedown')
}

/** 点非编辑区：派 mousedown 复刻浏览器路径，再补上浏览器的默认动作（焦点交回 body）。 */
function clickNonEditorArea(): void {
  fire(need('.app__sidebar'), 'mousedown')
  ;(document.activeElement as HTMLElement | null)?.blur()
}

/** 产品 view（从 DOM 反查，CM6 公开静态方法；不打测试桥私口）。 */
function editorView(): EditorView {
  const view = EditorView.findFromDOM(need<HTMLElement>('.cm-content'))
  if (!view) throw new Error('从 .cm-content 反查不到 EditorView')
  return view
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

describe('M1-254 点回正文拿得回焦点', () => {
  it('组字计数卡住时：点侧栏离场，再点正文下方空白，焦点回到编辑器且 DocView 复位', async () => {
    await mount()
    expect(focusIsInEditor()).toBe(true) // 前提：首屏焦点在编辑器（M1-243）
    const view = editorView()
    // 桩住产品读到的那个布尔（jsdom 没 IME，造不出真组字）。
    Object.defineProperty(view, 'composing', { configurable: true, value: true })
    const setState = vi.spyOn(view, 'setState')

    clickNonEditorArea()
    expect(focusIsInEditor()).toBe(false)

    click(need('.cm-scroller'))

    expect(setState).toHaveBeenCalledTimes(1)
    expect(focusIsInEditor()).toBe(true)
  })

  it('没有组字卡住时，同一条路也把焦点交回（不依赖组字分支）', async () => {
    await mount()
    const view = editorView()
    expect(view.composing).toBe(false)

    clickNonEditorArea()
    expect(focusIsInEditor()).toBe(false)

    click(need('.cm-scroller'))

    expect(focusIsInEditor()).toBe(true)
  })

  it('控制组：点正文里的文字（CM6 原生取焦）照样落在编辑器内', async () => {
    await mount()
    clickNonEditorArea()
    expect(focusIsInEditor()).toBe(false)

    click(need('.cm-content'))

    expect(focusIsInEditor()).toBe(true)
  })

  it('负向：点标签条的按钮，兜底不许把焦点抢回编辑器', async () => {
    await mount()
    const label = need<HTMLElement>('.tab__label')
    act(() => {
      label.focus()
    })
    expect(document.activeElement).toBe(label)

    click(label)

    expect(document.activeElement).toBe(label)
    expect(focusIsInEditor()).toBe(false)
  })
})
