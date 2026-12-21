// @vitest-environment jsdom
/**
 * m1-263 动作面包屑——App 级断言（Chief #W335 补单，票面验收第 4 条）。
 *
 * 模块级断言已在 `services/action-trace.test.ts`：出口、event 名、字数行数、正文不进日志。
 * 那一组钉的是「模块被调用时做了什么」，钉不住「App 到底有没有调用」——本条补的正是后者：
 *
 * 1. 激活一次恰出一条 `doc-activate`（挂载的初始文档算一次，切一次算一次，不重复刷）；
 * 2. 外观「首帧不记」在 App 级成立：挂载不落 `theme-switch`，用户切一次才有一条；
 * 3. App 链上正文一个字符都不进日志（红线与模块级同口径，这里走真 App 渲染）。
 *
 * 链路是真实的：App → `services/action-trace` → `services/diagnostics` → `window.host.diag.report`，
 * 只把最后那一下（主进程落盘）换成收集器；不 mock 中间模块，免得断言过了而真链断了。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { SETTINGS_STORAGE_KEY } from './settings/local-settings'
import type { HostApi } from './shared/api'
import type { HostDiagEntry } from './shared/diag'
import type { MdStudioTestBridge } from './testing/test-bridge'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & {
  __mdstudioTest?: MdStudioTestBridge
  host?: { readonly diag?: { readonly report: (entry: HostDiagEntry) => void } }
}

let root: Root | null = null
let container: HTMLDivElement | null = null
/** 主进程落盘面的替身：只收集，不判语义（语义在模块级断言）。 */
let entries: HostDiagEntry[] = []

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

/** 按 event 过滤；面包屑只认这三条，别的诊断事件（error 等）不参与断言。 */
function traceEntries(event?: HostDiagEntry['event']): HostDiagEntry[] {
  return entries.filter((entry) => (event ? entry.event === event : true))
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
  await flush()
}

async function clickTestId(id: string): Promise<void> {
  await act(async () => {
    testid(id)?.click()
  })
  await flush()
}

/** 全形设置种子：读取发生在 App 挂载时，所以必须在 `mount()` 之前写。 */
function seedSettings(style: 'settings' | 'outlook', theme: 'light' | 'dark'): void {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({
      version: 3,
      style,
      sidebar: { width: 300, collapsed: false },
      theme,
      autosave: { enabled: true, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false },
      recentFiles: [],
    }),
  )
}

beforeEach(() => {
  // `act` 取自 react 而非 RTL：不置这个旗标，React 19 会按「未声明 act 环境」告警
  // （与 App.dialog-last-dir / App.source-mode / App.fullscreen 三处同口径）。
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  entries = []
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    // 设置面板的页脚版本行读它；不提供会让开面板那一步抛错（与 App.style 同口径）。
    describe: vi.fn(() => Promise.resolve({ version: '1.1.0' })),
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
  } as unknown as HostApi)
  // 诊断出口的落点：产品链读的是 window.host.diag（不是 readHostBridge）。
  ;(window as WindowWithBridge).host = {
    diag: {
      report: (entry: HostDiagEntry): void => {
        entries.push(entry)
      },
    },
  }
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
  Reflect.deleteProperty(window, 'host')
  delete (window as WindowWithBridge).__mdstudioTest
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('m1-263 App 级：激活文档恰一条 doc-activate', () => {
  it('挂载＝激活初始文档一次，记一条（文件名与 0 字 0 行）', async () => {
    seedSettings('outlook', 'light')
    await mount()

    const activates = traceEntries('doc-activate')
    expect(activates).toHaveLength(1)
    expect(activates[0]).toEqual({
      level: 'info',
      event: 'doc-activate',
      message: '未命名.md',
      extra: { chars: 0, lines: 0 },
    })
  })

  it('再激活一次（开档）恰好多一条，字段是真文件名与真实字数行数', async () => {
    seedSettings('outlook', 'light')
    await mount()

    const text = '# 标题\n正文一行\n尾巴'
    act(() => {
      bridge().openDocument({ name: '第二篇.md', text })
    })
    await flush()

    const activates = traceEntries('doc-activate')
    expect(activates).toHaveLength(2)
    expect(activates[1]).toEqual({
      level: 'info',
      event: 'doc-activate',
      message: '第二篇.md',
      extra: { chars: text.length, lines: 3 },
    })
  })

  it('激活不变的重渲染不重复记（键没变不刷日志）', async () => {
    seedSettings('outlook', 'light')
    await mount()
    expect(traceEntries('doc-activate')).toHaveLength(1)

    // 一次纯 UI 交互：开设置面板（activeId 不变，只重渲染）
    await clickTestId('open-settings')
    expect(testid('settings-panel')).not.toBeNull()

    expect(traceEntries('doc-activate')).toHaveLength(1)
  })
})

describe('m1-263 App 级：外观首帧不记，切一次记一条', () => {
  it('挂载不落 theme-switch；切暗色一条、切回亮色再来一条', async () => {
    seedSettings('outlook', 'light')
    await mount()

    expect(traceEntries('theme-switch')).toHaveLength(0)

    await clickTestId('open-settings')
    await clickTestId('theme-dark')
    expect(document.documentElement.dataset['theme']).toBe('dark')

    const afterDark = traceEntries('theme-switch')
    expect(afterDark).toHaveLength(1)
    expect(afterDark[0]).toEqual({
      level: 'info',
      event: 'theme-switch',
      message: 'dark/outlook',
      extra: { dark: true },
    })

    await clickTestId('theme-light')
    expect(document.documentElement.dataset['theme']).toBe('light')

    const afterLight = traceEntries('theme-switch')
    expect(afterLight).toHaveLength(2)
    expect(afterLight[1]).toEqual({
      level: 'info',
      event: 'theme-switch',
      message: 'light/outlook',
      extra: { dark: false },
    })
  })
})

describe('m1-263 App 级：正文不进日志', () => {
  it('App 链记下的东西里搜不到文档正文', async () => {
    seedSettings('outlook', 'light')
    await mount()

    const secret = '# 机密标题\n不该出现在日志里的正文'
    act(() => {
      bridge().openDocument({ name: 'secret.md', text: secret })
    })
    await flush()

    const dumped = JSON.stringify(entries)
    expect(traceEntries('doc-activate')).toHaveLength(2)
    expect(dumped).not.toContain('机密标题')
    expect(dumped).not.toContain('不该出现在日志里的正文')
  })
})
