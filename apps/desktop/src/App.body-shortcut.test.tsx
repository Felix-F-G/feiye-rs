// @vitest-environment jsdom
/**
 * m1-282：正文键的 App 级接线（主进程兜底 → 意图通道 → 命令栏同一个执行入口）。
 *
 * 真机上 `Ctrl+0`／`Ctrl+Shift+0` 到不了页面，所以真正按键的那一腿在 main 的
 * `before-input-event` 里（判据单测见 `main/menu-zoom-shortcut.test.ts`）。这里钉的是
 * 后半段：主进程推来的 `{ id: 'edit.body' }` 必须落到 `commandByName('block.body')`
 * 这条命令上——分派表里不许另写一套切正文逻辑。
 *
 * 断言方式是真链路：`?e2e=1` 的测试桥载入一行标题，推意图后读 CM6 文档，
 * 标题前缀被去掉即说明命令真的跑了（不是「分派到了就算」）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi, HostAppMenuInvokeRequest } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

/** 主进程推意图用的回调（App 挂载时经 `appMenu.onRequested` 注册进来）。 */
let requested: ((request: HostAppMenuInvokeRequest) => void) | null = null
/** 走主进程执行的命令 id（正文键不许出现在这里）。 */
const invoked: { id: string }[] = []

let root: Root | null = null
let container: HTMLDivElement | null = null

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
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
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  requested = null
  invoked.length = 0
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
    appMenu: {
      invoke: vi.fn((request: { id: string }) => {
        invoked.push(request)
        return Promise.resolve({ ok: true })
      }),
      onRequested: vi.fn((listener: (request: HostAppMenuInvokeRequest) => void) => {
        requested = listener
        return () => {
          requested = null
        }
      }),
      onRecentMissing: vi.fn(() => () => undefined),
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
  requested = null
  invoked.length = 0
  delete (window as WindowWithBridge).__mdstudioTest
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('m1-282 正文键：主进程推来的 edit.body 走命令栏同一个执行入口', () => {
  it('把当前行标题切成正文（block.body 真跑了，不是只「分派到了」）', async () => {
    await mount()
    await act(async () => {
      bridge().loadMarkdown('## 标题')
    })
    await flush()
    // 前提：载入的确是标题行，否则下面的断言证明不了任何事
    expect(bridge().getMarkdown()).toBe('## 标题')

    expect(requested).not.toBeNull()
    await act(async () => {
      requested?.({ id: 'edit.body' })
    })
    await flush()

    expect(bridge().getMarkdown()).toBe('标题')
  })

  it('正文键不绕主进程：renderer 分派表本地执行，appMenu.invoke 一次都不发', async () => {
    await mount()
    await act(async () => {
      bridge().loadMarkdown('# 小标题')
    })
    await flush()

    await act(async () => {
      requested?.({ id: 'edit.body' })
    })
    await flush()

    expect(bridge().getMarkdown()).toBe('小标题')
    expect(invoked).toEqual([])
  })
})
