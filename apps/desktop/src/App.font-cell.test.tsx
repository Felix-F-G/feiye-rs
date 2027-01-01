// @vitest-environment jsdom
/**
 * R7-6 2.1.2：表格格内编辑面选中文字后，设置面板改「正文字体」只作用于格内选中文字
 * （textarea 值里包 `<span style="font-family: '…'">`），正文 doc 与整篇设置都不变；
 * 格内无选区时改字体仍走整篇设置。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorView } from '@codemirror/view'
import { setTableEdit } from '@md-studio/editor-core'
import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

const TABLE_CELL_EDITOR = 'textarea.md-table-cell-editor'
const HEAD = '第一段普通文本。\n\n'
const TABLE = '| 甲一 bar | 乙二 |\n| --- | --- |\n| 丙三 | 丁四 |'
const DOC = `${HEAD}${TABLE}\n`
const T_FROM = HEAD.length
const T_TO = T_FROM + TABLE.length

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }
function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上')
  return installed
}
function testid(id: string): HTMLElement | null {
  return container?.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? null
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
function editorView(): EditorView {
  const dom = container?.querySelector<HTMLElement>('.cm-editor') ?? null
  if (!dom) throw new Error('编辑器未就绪')
  const view = EditorView.findFromDOM(dom)
  if (!view) throw new Error('取不到编辑器 view')
  return view
}
async function selectInSelect(select: HTMLSelectElement, value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
    setter?.call(select, value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?e2e=1')
  localStorage.setItem(
    'hehymd:settings:v1',
    JSON.stringify({
      version: 3,
      sidebar: { width: 260, collapsed: false },
      theme: 'light',
      autosave: { enabled: false, intervalMs: 2000 },
      editor: { fontSize: 16, focusMode: false, typewriterMode: false, activeLineHighlight: true },
      recentFiles: [],
      lastOpenDirs: {},
    }),
  )
  vi.mocked(readHostBridge).mockReturnValue({
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
    describe: vi.fn(() => Promise.resolve({ name: '扉页', version: '2.1.2', platform: 'win32' })),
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

describe('R7-6 2.1.2 表格格内选区字体', () => {
  it('格内选中「甲一」改正文字体 → 只给格内选中文字包 span；正文 doc 与整篇设置不变', async () => {
    await mount()
    act(() => {
      bridge().loadMarkdown(DOC)
    })
    await flush()
    const view = editorView()
    act(() => {
      view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 0, col: 0 }) })
    })
    await flush()
    const cell = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
    expect(cell).not.toBeNull()
    // 选格内前两个字「甲一」。
    await act(async () => {
      cell!.focus({ preventScroll: true })
      cell!.setSelectionRange(0, 2)
    })
    const beforeDoc = view.state.doc.toString()

    await act(async () => {
      testid('open-settings')?.click()
    })
    await flush()
    const select = testid('font-family') as HTMLSelectElement
    expect(select).not.toBeNull()
    await selectInSelect(select, 'Microsoft YaHei')

    // 格内 textarea 值被包 span（选中文字 = 甲一）。
    expect(cell!.value).toBe(`<span style="font-family: 'Microsoft YaHei'">甲一</span> bar`)
    // 正文 doc 一字未变。
    expect(view.state.doc.toString()).toBe(beforeDoc)
    // 整篇设置没被改（html 上没有内联 --md-font-family）。
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('')
    const stored = JSON.parse(localStorage.getItem('hehymd:settings:v1') ?? '{}') as {
      editor?: { fontFamily?: string }
    }
    expect(stored.editor?.fontFamily ?? '').toBe('')
  })

  it('格内无选区时改正文字体 → 整篇设置生效（textarea 不插空 span）', async () => {
    await mount()
    act(() => {
      bridge().loadMarkdown(DOC)
    })
    await flush()
    const view = editorView()
    act(() => {
      view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 0, col: 0 }) })
    })
    await flush()
    const cell = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
    expect(cell).not.toBeNull()
    await act(async () => {
      cell!.focus({ preventScroll: true })
      cell!.setSelectionRange(1, 1)
    })
    await act(async () => {
      testid('open-settings')?.click()
    })
    await flush()
    const select = testid('font-family') as HTMLSelectElement
    await selectInSelect(select, 'SimSun')
    expect(cell!.value).not.toContain('<span')
    expect(document.documentElement.style.getPropertyValue('--md-font-family')).toBe('SimSun')
  })
})
