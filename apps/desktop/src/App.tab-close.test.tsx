// @vitest-environment jsdom
/**
 * M1-168 单标签关闭（jsdom 腿，App 级）。
 *
 * 判据①的行为面：「点脏标签的 × 不再关闭」——这条只能在真实点击链上取证，所以本文件
 * 不用任何内部函数直调，走 `aria-label="关闭 x"` 的按钮 `click`。几何面（`.tab__dirty`
 * 与 `.tab__close` 的 rect 不重叠）jsdom 没有布局，归 e2e（QA）与真机，见票面。
 *
 * 判据②的面：弹窗文案与三键口径在 `close-confirm/CloseConfirmDialog.test.tsx`（含
 * `scope='tab'` 一组）；这里只验 App 把 `scope='tab'` 与标签名接上去了、且三键各自
 * 落到正确结果（取消＝留、不保存＝关）。
 *
 * 装桥走 `?e2e=1`：`loadMarkdown` 是产品链路（`dispatch({type:'replace'})`），只为了让
 * 标签变脏，不绕过 `isDirtyOf`。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EditorView } from '@codemirror/view'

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

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function tabCloseButton(name: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`.tab__close[aria-label="关闭 ${name}"]`)
}

function tabNames(): string[] {
  return bridge()
    .getTabs()
    .map((tab) => tab.name)
}

beforeEach(() => {
  // 桥只在 `?e2e=1` 装；App 的挂载点读的是 location.search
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
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

async function mountWithDirtyTab(name: string): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await act(async () => {}) // journal read 落地
  act(() => {
    bridge().openTab(name, '# 原文')
  })
  // 变脏必须走真实编辑链路：`loadMarkdown` 是「整体载入＝干净基线」（`app-store.ts:184`
  // 把 savedText 一起改掉），拿它造脏是假脏。这里从 DOM 找回 CM6 view 派发一次真实
  // 事务，走 updateListener → onChange → `dispatch({type:'text'})`。
  const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
  const view = content ? EditorView.findFromDOM(content) : null
  if (!view) throw new Error('CM6 view 未就绪')
  act(() => {
    view.dispatch({ changes: { from: 0, insert: 'X' } })
  })
  expect(bridge().getTabs().find((tab) => tab.name === name)?.dirty).toBe(true)
}

describe('M1-168 脏标签点 × 不再直关（走自绘弹窗）', () => {
  it('点 × 打开单标签弹窗、标签还在，文案带标签名', async () => {
    await mountWithDirtyTab('笔记.md')
    // 前提：没有弹窗时关一次干净的行为不在这里验（夹具就是脏的）
    expect(testid('close-confirm')).toBeNull()

    click(tabCloseButton('笔记.md'))

    expect(tabNames()).toContain('笔记.md')
    const dialog = testid('close-confirm')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('data-mode')).toBe('prompt')
    expect(testid('close-confirm-title')?.textContent?.trim()).toBe('关闭「笔记.md」？')
    // 桥读数与 DOM 同源（QA e2e 断言面）
    expect(bridge().tabClose?.state()).toMatchObject({
      open: true,
      target: '笔记.md',
      mode: 'prompt',
    })
  })

  it('「取消」＝标签留下、弹窗收掉、脏标记还在', async () => {
    await mountWithDirtyTab('笔记.md')
    click(tabCloseButton('笔记.md'))
    click(testid('close-confirm-cancel'))

    expect(tabNames()).toContain('笔记.md')
    expect(testid('close-confirm')).toBeNull()
    expect(bridge().tabClose?.state().open).toBe(false)
    expect(bridge().getTabs().find((tab) => tab.name === '笔记.md')?.dirty).toBe(true)
  })

  it('「不保存，直接关闭」＝标签关掉、弹窗收掉', async () => {
    await mountWithDirtyTab('笔记.md')
    click(tabCloseButton('笔记.md'))
    click(testid('close-confirm-discard'))

    expect(tabNames()).not.toContain('笔记.md')
    expect(testid('close-confirm')).toBeNull()
    expect(bridge().tabClose?.state().open).toBe(false)
  })

  it('弹窗开着再点 × 不叠第二张（同一时刻只有一个 alertdialog）', async () => {
    await mountWithDirtyTab('笔记.md')
    click(tabCloseButton('笔记.md'))
    click(tabCloseButton('笔记.md'))

    const dialogs = container?.querySelectorAll('[role="alertdialog"]') ?? []
    expect(dialogs).toHaveLength(1)
    expect(bridge().tabClose?.state().saveRuns).toBe(0)
  })

  it('干净标签点 × 仍然直关（回归：不许给所有标签加一道门）', async () => {
    await act(async () => {
      root?.render(<App />)
    })
    await act(async () => {})
    act(() => {
      bridge().openTab('干净.md', '# 原文')
    })
    expect(bridge().getTabs().find((tab) => tab.name === '干净.md')?.dirty).toBe(false)

    click(tabCloseButton('干净.md'))

    expect(tabNames()).not.toContain('干净.md')
    expect(testid('close-confirm')).toBeNull()
  })
})
