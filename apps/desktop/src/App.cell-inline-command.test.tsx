// @vitest-environment jsdom
/**
 * m1-308（Host 半边）：格内编辑中的菜单命令，App 级 jsdom 腿。
 *
 * 病灶：命令栏「格式 ▾」与 mac 原生菜单共用同一入口 `runEditorCommand(name)`，而它只有
 * `commandByName(name)?.run(view)` 两行——格内编辑时选中的字活在 table-edit 叠的 textarea
 * 里，那条命令改的是**正文**；`view.focus()` 还会把焦点从格内抢走（未提交的字一起丢）。
 *
 * 本文件钉三条口径（走真链路：`?e2e=1` 测试桥载入文档、主进程意图通道推命令 id）：
 * ① 格内编辑 ＋ 行内命令（`format.bold`）⇒ textarea 就地加粗、**正文一字不动**、
 *    焦点仍在格内、`view.focus()` 一次都不调（不把焦点抢回正文）；
 * ② 格内编辑 ＋ 非行内命令（`block.heading1` / `insert.image`）⇒ 正文一字不动、
 *    焦点仍在格内、不抛（红线：格内编辑中绝不落到正文命令体，宁可这次点不动）；
 * ③ 无格内编辑面 ⇒ 原行为不变（命令真跑了、跑完回焦编辑器）。
 *
 * 进格内编辑态走真事务置表（与鼠标链等价的状态）：`setTableEdit.of(...)`——怎么进态的
 * 不属本票，Core 侧 `table-cell-format.test.ts` 同款。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorView } from '@codemirror/view'
import { setTableEdit } from '@md-studio/editor-core'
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

let root: Root | null = null
let container: HTMLDivElement | null = null

const TABLE_CELL_EDITOR = 'textarea.md-table-cell-editor'

const HEAD = '第一段普通文本。\n\n'
const TABLE = '| 甲一 bar | 乙二 |\n| --- | --- |\n| 丙三 | 丁四 |'
const DOC = `${HEAD}${TABLE}\n`
/** 表格块源码区间（CM6 doc 只见 `\n`）：块外那段正文用来证明「命令没落到正文」。 */
const T_FROM = HEAD.length
const T_TO = T_FROM + TABLE.length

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

function editorView(): EditorView {
  const dom = container?.querySelector<HTMLElement>('.cm-editor') ?? null
  if (!dom) throw new Error('编辑器未就绪')
  const view = EditorView.findFromDOM(dom)
  if (!view) throw new Error('取不到编辑器 view')
  return view
}

/** 载入文档 → 正文选 0..3（三字）→ 进格内编辑态 → 格内全选。 */
async function enterCellEdit(): Promise<{
  view: EditorView
  editor: HTMLTextAreaElement
}> {
  await act(async () => {
    bridge().loadMarkdown(DOC)
  })
  await flush()
  const view = editorView()
  // 正文选区：若命令漏进正文，这三字会被包成 `**第一段**`——一读 doc 就露。
  view.dispatch({ selection: { anchor: 0, head: 3 } })
  view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 1, col: 0 }) })
  const editor = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
  if (!editor) throw new Error('格内编辑面未物化')
  await act(async () => {
    editor.focus({ preventScroll: true })
    editor.select()
  })
  return { view, editor }
}

async function push(id: string): Promise<void> {
  expect(requested).not.toBeNull()
  await act(async () => {
    requested?.({ id })
  })
  await flush()
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  requested = null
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
  delete (window as WindowWithBridge).__mdstudioTest
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('m1-308 格内编辑中的编辑器命令（不落回正文）', () => {
  it('格内编辑 ＋ format.bold：就地加粗格内文字，正文不动、焦点留在格内、不抢焦', async () => {
    await mount()
    const { view, editor } = await enterCellEdit()
    const focusSpy = vi.spyOn(view, 'focus')

    await push('format.bold')

    // ① 格内 textarea 真的被改（不是「分派到了就算」）：整段选中 ⇒ 首尾包标记。
    expect(editor.value).toBe('**丙三**')
    // ② 正文一字不动——漏进正文就是 `**第一段**普通文本。…`。
    expect(bridge().getMarkdown()).toBe(DOC)
    // ③ 焦点仍在格内，且没有任何 `view.focus()`（抢回正文即丢未提交的字）。
    expect(document.activeElement).toBe(editor)
    expect(focusSpy).not.toHaveBeenCalled()
  })

  it('格内编辑 ＋ 非行内命令（block.heading1／insert.image）：正文一字不动、焦点仍在格内、不抛', async () => {
    await mount()
    const { view, editor } = await enterCellEdit()
    const focusSpy = vi.spyOn(view, 'focus')

    await push('block.heading1')
    await push('insert.image')

    expect(bridge().getMarkdown()).toBe(DOC)
    expect(editor.value).toBe('丙三')
    expect(document.activeElement).toBe(editor)
    expect(focusSpy).not.toHaveBeenCalled()
  })

  it('无格内编辑面 ⇒ 原行为不变：format.bold 真跑、跑完回焦编辑器', async () => {
    await mount()
    await act(async () => {
      bridge().loadMarkdown('第一段普通文本。')
    })
    await flush()
    const view = editorView()
    view.dispatch({ selection: { anchor: 0, head: 3 } })
    expect(view.contentDOM.querySelector(TABLE_CELL_EDITOR)).toBeNull()

    await push('format.bold')

    expect(bridge().getMarkdown()).toBe('**第一段**普通文本。')
    expect(document.activeElement).toBe(view.contentDOM)
  })
})
