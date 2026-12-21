// @vitest-environment jsdom
/**
 * M1-238 状态栏字数的 App 级编排（jsdom 腿）。
 *
 * 为什么在 App 层：计数口径由纯函数单测钉死（`editor/word-count.test.ts`），这里要钉
 * 的是「状态栏上那一段什么时候跟着变」——常驻显示、切标签/打开立即刷新、同一篇内
 * 输入走 300ms 防抖（不逐键重算）。三条都在 App 的接线里，组件级测不到。
 *
 * 文本走测试桥（`loadMarkdown` / `openTab` / `activateTab`）：它们就是产品链路的
 * `dispatch({type:'replace'|'open'|'activate'})`，不绕过状态机。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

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

/** 状态栏字数那一段的原话（含「字数 」前缀，显示格式由它整体钉住）。 */
function wordCountText(): string {
  const node = container?.querySelector<HTMLElement>('[data-testid="word-count"]') ?? null
  return node?.textContent?.trim() ?? ''
}

async function flush(): Promise<void> {
  await act(async () => {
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

/** 等过防抖窗（300ms）再读；给 350ms 余量，别卡在边界上。 */
async function pastDebounce(): Promise<void> {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 350))
  })
  await flush()
}

// jsdom 没有真实布局：CM6 的测量循环会去调 Range#getClientRects（jsdom 未实现），
// 抛到 window 上就成了「未处理异常」。这里给空几何，等价于「量不到」——字数逻辑
// 不依赖几何，本文件也不断言任何排版。
const originalGetClientRects = Range.prototype.getClientRects
const originalGetBoundingClientRect = Range.prototype.getBoundingClientRect

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})

afterAll(() => {
  Range.prototype.getClientRects = originalGetClientRects
  Range.prototype.getBoundingClientRect = originalGetBoundingClientRect
})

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

describe('M1-238 状态栏字数', () => {
  it('无文档时也常驻显示「字数 0」', async () => {
    await mount()
    expect(wordCountText()).toBe('字数 0')
  })

  it('打开文档立即出数，显示格式「字数 N」', async () => {
    await mount()
    // 启动时 App 自带一个空文档（字数 0），打开新文件＝新标签＝立即出数，不等防抖。
    // 标题(2)＋你好(2)＋world(1)＝5
    act(() => bridge().openTab('a.md', '# 标题\n\n你好 world'))
    await flush()
    expect(wordCountText()).toBe('字数 5')
  })

  it('同一篇内输入走 300ms 防抖：先读旧值，过了防抖窗才换新值', async () => {
    await mount()
    act(() => bridge().openTab('a.md', '你好 world'))
    await flush()
    expect(wordCountText()).toBe('字数 3')

    // 同一标签整体换文本（桥的 replace 走同一 dispatch）：此刻必须还是旧值
    act(() => bridge().loadMarkdown('你好 world hello'))
    await flush()
    expect(wordCountText()).toBe('字数 3')

    // 过了 300ms 防抖窗才刷新：你好(2)＋world(1)＋hello(1)＝4
    await pastDebounce()
    expect(wordCountText()).toBe('字数 4')
  })

  it('切换文档字数立即跟着换（不走防抖）', async () => {
    await mount()
    act(() => bridge().openTab('a.md', '你好 world'))
    await flush()
    expect(wordCountText()).toBe('字数 3')

    // 新标签激活即出数，不等防抖：hello／world／foo／bar 四词
    act(() => bridge().openTab('b.md', 'hello world foo bar'))
    await flush()
    expect(wordCountText()).toBe('字数 4')

    // 切到另一篇：中文五个字，立刻换
    act(() => bridge().openTab('c.md', '中文四个字'))
    await flush()
    expect(wordCountText()).toBe('字数 5')

    // 切回 b.md：同样立刻换回 4
    act(() => {
      expect(bridge().activateTab('b.md')).toBe(true)
    })
    await flush()
    expect(wordCountText()).toBe('字数 4')
  })
})
