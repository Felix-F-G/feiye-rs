// @vitest-environment jsdom
/**
 * M1-243 新建／启动后焦点不进编辑器（锋哥 1.3.0 真机原话：「新建一个未命名.md，无法输入
 * 任何文字」，追问「都不行」＝启动自带那篇与新建出来的那篇都不行）。
 *
 * 为什么是 App 级：病灶在 `App.newTab` 与 `[activeId]` 取焦 effect 的配合上（程序化新建
 * 不经过点标签，`tabRefocusRef` 排不上队），单独测 MarkdownEditor 等于把取焦链抄进测试。
 * 这里只从真实入口走（启动 + 点标签栏加号），断言 `document.activeElement` 落在
 * `.cm-content` 内。
 *
 * 为什么不断言「键入后正文里出现字」：jsdom 没有 contenteditable 编辑引擎，真实键入
 * （浏览器把字符插进 DOM → CM6 的 input 观测器转事务）在这条腿里不存在；焦点在
 * `.cm-content` 内就是「键入会落到编辑器」的可测代理，键入手感归真机验收（票面已列）。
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
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function tabNames(): string[] {
  return bridge()
    .getTabs()
    .map((tab) => tab.name)
}

function content(): HTMLElement {
  const found = container?.querySelector<HTMLElement>('.cm-content') ?? null
  if (!found) throw new Error('编辑器未就绪')
  return found
}

function focusIsInEditor(): boolean {
  return content().contains(document.activeElement)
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

describe('M1-243 启动首屏就取焦', () => {
  it('启动自带的那篇未命名.md 就绪后，焦点在 .cm-content 内', async () => {
    await mount()

    // 前提：启动确实带着一篇可写的标签（不是无标签空态）
    expect(tabNames()).toEqual(['未命名.md'])
    expect(focusIsInEditor()).toBe(true)
  })
})

describe('M1-243 程序化新建也取焦', () => {
  it('点标签栏加号新建后，焦点落进新文档的编辑器（不留在按钮上）', async () => {
    await mount()
    const plus = container?.querySelector<HTMLElement>('.tabs__new') ?? null
    expect(plus).not.toBeNull()

    click(plus)
    await flush()

    // 新建真的出了第二个标签
    expect(tabNames()).toEqual(['未命名.md', '未命名.md'])
    expect(focusIsInEditor()).toBe(true)
    expect(document.activeElement).not.toBe(plus)
  })
})
