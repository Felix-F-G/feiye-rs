// @vitest-environment jsdom
/**
 * R3-14 / R3-15：表格格内编辑态（textarea 持焦）下的保存与切源码模式。
 *
 * beta.1 真机回填（`docs/status/m3-windows-issues.md` 格 4）：
 * - R3-14：格内编辑时一次 Ctrl+S 不能完成保存，需两次（第一次写旧内容——textarea 未提交值
 *   还没写回 doc，保存读的是旧 doc）；
 * - R3-15：Ctrl+/ 切源码模式时最后一行表格数据丢失（mode 重配的 `setTableEdit.of(null)`
 *   直接清掉编辑态，未提交的 textarea 值被丢）。
 *
 * 两条同一根因：保存/切模式前必须先把活动格内编辑 flush 回 doc（`flushActiveTableCellEdit`）。
 * 这里走真 App 链路：`?e2e=1` 测试桥载入带表格的文档 → 真事务进格内编辑态 → 真键位面
 * （keydown 打在 textarea 上、冒泡到 window 的 App 键位监听）→ 读假盘写入 / CM6 文档。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorView } from '@codemirror/view'
import { isCellEditActive, setTableEdit } from '@md-studio/editor-core'
import type { OpenFile, SaveResult } from '@md-studio/host'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import type { HostApi } from './shared/api'
import type { MdStudioTestBridge } from './testing/test-bridge'

/**
 * 假盘（hoisted：`vi.mock` 工厂先于 import 求值）。`writes` 是「真写过几次盘」的唯一读数源。
 */
const disk = vi.hoisted(() => {
  const writes: { path: string; text: string }[] = []
  let mtime = 1000

  function write(path: string, name: string, text: string): SaveResult {
    writes.push({ path, text })
    mtime += 1
    return { mode: 'handle', name, pathHint: path, mtimeMs: mtime }
  }

  async function saveFile(file: OpenFile, text: string): Promise<SaveResult> {
    const path = file.pathHint ?? file.name
    return write(path, path.split(/[\\/]/).pop() ?? path, text)
  }

  async function saveFileAs(text: string, suggestedName: string): Promise<SaveResult | null> {
    return write(suggestedName, suggestedName, text)
  }

  return {
    writes,
    saveFile,
    saveFileAs,
    reset(): void {
      writes.length = 0
      mtime = 1000
    },
  }
})

/**
 * R3-14 导出链路观测面：`@md-studio/export` 的 `exportHtml` 用假实现固定产物并记下收到的
 * markdown（真实导出在 jsdom 里会跑 KaTeX/Shiki/Mermaid）；浏览器下载 sink 的 `triggerDownload`
 * 记下产物名/内容（jsdom 无 `URL.createObjectURL`）。
 */
const exportCalls = vi.hoisted(() => ({
  markdown: [] as string[],
  downloads: [] as { name: string; text: string; mime: string | undefined }[],
}))

vi.mock('@md-studio/export', () => ({
  exportHtml: vi.fn(async (options: { markdown: string }) => {
    exportCalls.markdown.push(options.markdown)
    return {
      ok: true,
      value: { html: '<!doctype html><p>导出正文</p>', title: '笔记', warnings: [] },
    }
  }),
}))

vi.mock('./services/browser-file-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/browser-file-service')>()
  const withFakeDisk: typeof actual.createBrowserFileService = (...args) => {
    const base = actual.createBrowserFileService(...args)
    return { ...base, saveFile: disk.saveFile, saveFileAs: disk.saveFileAs }
  }
  return {
    ...actual,
    createBrowserFileService: withFakeDisk,
    triggerDownload: (name: string, text: string, mime?: string) => {
      exportCalls.downloads.push({ name, text, mime })
    },
  }
})

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

type WindowWithBridge = Window & { __mdstudioTest?: MdStudioTestBridge }

let root: Root | null = null
let container: HTMLDivElement | null = null

const TABLE_CELL_EDITOR = 'textarea.md-table-cell-editor'
const NOTE = 'C:\\w\\笔记.md'
const HEAD = '第一段普通文本。\n\n'
const TABLE = '| 甲一 bar | 乙二 |\n| --- | --- |\n| 丙三 | 丁四 |'
const DOC = `${HEAD}${TABLE}\n`
/** 表格块源码区间（CM6 doc 只见 `\n`）；行 1 列 0 ＝ body 首格「丙三」。 */
const T_FROM = HEAD.length
const T_TO = T_FROM + TABLE.length
const EDITED = DOC.replace('丙三', '丙三改')

function bridge(): MdStudioTestBridge {
  const installed = (window as WindowWithBridge).__mdstudioTest
  if (!installed) throw new Error('桥未装上（?e2e=1 下应装）')
  return installed
}

function editorView(): EditorView {
  const dom = container?.querySelector<HTMLElement>('.cm-editor') ?? null
  if (!dom) throw new Error('编辑器未就绪')
  const view = EditorView.findFromDOM(dom)
  if (!view) throw new Error('取不到编辑器 view')
  return view
}

/** 把在途 promise 的后续与 React 更新推干净（真定时器 + 同步 act；`await act(async…)` 会卡，见 App.save-overwrite 注释）。 */
async function flush(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
  act(() => {})
}

async function until(predicate: () => boolean, label: string): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (predicate()) return
    await flush()
  }
  throw new Error(`等不到：${label}`)
}

async function mount(): Promise<void> {
  act(() => {
    root?.render(<App />)
  })
  await flush()
}

/** 真事务进格内编辑态（与鼠标链等价的状态），把未提交的新值打进 textarea（不派发 input）。 */
function enterCellEdit(): { view: EditorView; editor: HTMLTextAreaElement } {
  act(() => {
    bridge().openTab('笔记.md', DOC, NOTE)
  })
  const view = editorView()
  act(() => {
    view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 1, col: 0 }) })
  })
  const editor = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
  if (!editor) throw new Error('格内编辑面未物化')
  act(() => {
    editor.focus({ preventScroll: true })
    editor.select()
  })
  editor.value = '丙三改'
  return { view, editor }
}

/** 与用户按键一样：keydown 打在持焦的格内 textarea 上、冒泡到 window 的 App 键位面。 */
function pressOn(element: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  act(() => {
    element.dispatchEvent(event)
  })
  return event
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  disk.reset()
  exportCalls.markdown.length = 0
  exportCalls.downloads.length = 0
  window.history.replaceState(null, '', '/?e2e=1')
  vi.mocked(readHostBridge).mockReturnValue({
    journal: {
      read: vi.fn(() => Promise.resolve([])),
      write: vi.fn(() => Promise.resolve()),
      clear: vi.fn(() => Promise.resolve()),
      flush: vi.fn((): void => undefined),
    },
    appMenu: {
      invoke: vi.fn(() => Promise.resolve({ ok: true })),
      onRequested: vi.fn(() => () => undefined),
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
  delete (window as WindowWithBridge).__mdstudioTest
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('R3-14：表格格内编辑时 Ctrl+S 一次保存新值', () => {
  it('格内输入后按一次 Ctrl+S：落盘即新值、只写一次、保存后仍在格内编辑态且不丢字', async () => {
    await mount()
    const { view } = enterCellEdit()
    expect(view.state.doc.toString()).toBe(DOC)

    const event = pressOn(view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)!, 's', {
      ctrlKey: true,
    })
    expect(event.defaultPrevented).toBe(true)
    await flush()
    await until(() => disk.writes.length > 0, 'Ctrl+S 写盘')
    await flush()

    // ① 一次保存就带新值（不是第一次旧值、第二次才新值）
    expect(disk.writes).toHaveLength(1)
    expect(disk.writes[0]?.path).toBe(NOTE)
    expect(disk.writes[0]?.text).toBe(EDITED)
    // ② doc 已写回新值；未提交 textarea 值不再丢
    expect(view.state.doc.toString()).toBe(EDITED)
    expect(bridge().getMarkdown()).toBe(EDITED)
    // ③ 保存后编辑态/焦点合理：仍在格内编辑态、新编辑面值是新值、焦点留在格内（不回正文）
    expect(isCellEditActive(view.state)).toBe(true)
    const next = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
    expect(next).not.toBeNull()
    expect(next?.value).toBe('丙三改')
    expect(document.activeElement).toBe(next)
    expect(view.state.selection.main.anchor).toBe(0)
  })

  it('表格外 Ctrl+S 不回归：一次保存写入改动后的文本', async () => {
    await mount()
    act(() => {
      bridge().openTab('笔记.md', DOC, NOTE)
    })
    const view = editorView()
    act(() => {
      view.dispatch({ changes: { from: 0, insert: 'X' } })
    })
    expect(view.contentDOM.querySelector(TABLE_CELL_EDITOR)).toBeNull()

    const event = pressOn(view.contentDOM, 's', { ctrlKey: true })
    expect(event.defaultPrevented).toBe(true)
    await flush()
    await until(() => disk.writes.length > 0, 'Ctrl+S 写盘')
    await flush()

    expect(disk.writes).toHaveLength(1)
    expect(disk.writes[0]?.text).toBe(`X${DOC}`)
    expect(view.state.doc.toString()).toBe(`X${DOC}`)
  })
})

describe('R3-14：导出 HTML 前也 flush 格内未提交编辑', () => {
  it('格内输入未提交 → Ctrl+Shift+E 导出：传给导出器的 markdown 含新值、编辑态保持', async () => {
    await mount()
    const { view } = enterCellEdit()

    const event = pressOn(
      view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)!,
      'e',
      { ctrlKey: true, shiftKey: true },
    )
    expect(event.defaultPrevented).toBe(true)
    await flush()
    await until(() => exportCalls.markdown.length > 0, '导出渲染调用')
    await flush()

    // ① 导出器拿到的是写回后的新文本（不是旧 doc）
    expect(exportCalls.markdown[0]).toBe(EDITED)
    expect(view.state.doc.toString()).toBe(EDITED)
    // ② 浏览器腿 sink 走 triggerDownload（假件捕获产物名/HTML）
    expect(exportCalls.downloads).toHaveLength(1)
    expect(exportCalls.downloads[0]?.name).toBe('笔记.html')
    expect(exportCalls.downloads[0]?.text).toBe('<!doctype html><p>导出正文</p>')
    // ③ 导出后仍在格内编辑态、不丢字（flush 保持编辑态与焦点）
    expect(isCellEditActive(view.state)).toBe(true)
    const next = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
    expect(next?.value).toBe('丙三改')
    expect(document.activeElement).toBe(next)
  })
})

describe('R3-15：格内编辑时 Ctrl+/ 切源码模式不丢最后一行表格数据', () => {
  it('格内输入后按 Ctrl+/：源码文本含新值；再切回 hybrid 内容一致、编辑态不复活', async () => {
    await mount()
    const { view } = enterCellEdit()

    const toSource = pressOn(view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)! , '/', {
      ctrlKey: true,
    })
    expect(toSource.defaultPrevented).toBe(true)
    await flush()
    await flush()

    // ① 切源码后 doc 含未提交的新值（修前这里还是旧的「丙三」→ 丢最后一行）
    expect(view.state.doc.toString()).toBe(EDITED)
    expect(bridge().getMarkdown()).toBe(EDITED)
    // ② 编辑态已收尾、编辑面卸下（不卡死契约：切模式同拍终结）
    expect(isCellEditActive(view.state)).toBe(false)
    expect(view.contentDOM.querySelector(TABLE_CELL_EDITOR)).toBeNull()

    // ③ 再切回 hybrid：内容一致、编辑态不复活
    const toHybrid = pressOn(view.contentDOM, '/', { ctrlKey: true })
    expect(toHybrid.defaultPrevented).toBe(true)
    await flush()
    await flush()
    expect(view.state.doc.toString()).toBe(EDITED)
    expect(isCellEditActive(view.state)).toBe(false)
    expect(view.contentDOM.querySelector(TABLE_CELL_EDITOR)).toBeNull()
  })
})
