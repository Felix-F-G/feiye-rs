// @vitest-environment jsdom
/**
 * #W765（Host 半边）：格内编辑中打开命令栏「格式 ▾」，不再被应用外框的手势退掉格内态。
 *
 * 病灶（锋哥真机原话「在单元格选中某段文字，使用命令栏中的“格式”，光标会跳出表格」）：
 * 点触发钮的 mousedown 先被 `tableCellEditGuard()` 当成「点了表格外面」写回退态；面板开
 * 又首项获焦，`flushOnFocusOut` 再补一刀。等命令跑到 `runEditorCommand`，格内编辑面已空，
 * 命令落到正文选区。
 *
 * #W764 给了两条闸：命中 `CELL_EDIT_KEEP_ATTR` 的 mousedown 只 preventDefault、不写回退态；
 * focusout 去向落在标记内也不写回。本文件钉 Host 半边四条：
 * a. 格内选中「丙三」→ 真 mousedown＋click 触发钮 ⇒ 面板出现、格内态仍活、textarea 在、
 *    值未写回、doc 一字未变（且触发钮与面板根真带着标记属性）；
 * b. 面板点「加粗」⇒ 格内 textarea 变 `**丙三**`、正文 `toBe(DOC)`、`activeElement` 仍是
 *    格内 textarea；
 * c. 面板里块级项按 Core 的唯一名单置灰（逐项与 `isCellModeDisabledCommand` 对齐）；
 *    「标题 1」点了正文与格内都不变；
 * d. Esc 关面板 ⇒ 仍在格内态、焦点回格内 textarea。
 *
 * 走真链路：`?e2e=1` 桥载文档 → 真事务 `setTableEdit.of(...)` 进格内态 → 真 DOM 事件。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { EditorView } from '@codemirror/view'
import {
  CELL_EDIT_KEEP_ATTR,
  isCellEditActive,
  isCellModeDisabledCommand,
  setTableEdit,
} from '@md-studio/editor-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { COMMAND_MENU_GROUPS } from './services/command-groups'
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

/** 与 Core `TABLE_CELL_EDITOR_CLASS` 同串（包根未导出该类名常量）。 */
const TABLE_CELL_EDITOR = 'textarea.md-table-cell-editor'

const HEAD = '第一段普通文本。\n\n'
const TABLE = '| 甲一 bar | 乙二 |\n| --- | --- |\n| 丙三 | 丁四 |'
const DOC = `${HEAD}${TABLE}\n`
/** 表格块源码区间（CM6 doc 只见 `\n`）：块外那段正文用来证明「命令没落到正文」。 */
const T_FROM = HEAD.length
const T_TO = T_FROM + TABLE.length

/** 面板只渲染 格式／插入／段落 三组（「编辑」组只喂效率指南）。 */
const PANEL_GROUP_LABELS = ['格式', '插入', '段落']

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

/** 载入文档 → 正文选 0..3（三字，漏进正文即露）→ 进格内编辑态 → 格内全选。 */
async function enterCellEdit(): Promise<{
  view: EditorView
  editor: HTMLTextAreaElement
}> {
  await act(async () => {
    bridge().loadMarkdown(DOC)
  })
  await flush()
  const view = editorView()
  view.dispatch({ selection: { anchor: 0, head: 3 } })
  view.dispatch({ effects: setTableEdit.of({ from: T_FROM, to: T_TO, row: 1, col: 0 }) })
  const editor = view.contentDOM.querySelector<HTMLTextAreaElement>(TABLE_CELL_EDITOR)
  if (!editor) throw new Error('格内编辑面未物化')
  await act(async () => {
    editor.focus({ preventScroll: true })
    editor.select()
  })
  // Core 进格时挂了 double-rAF 的「连接后确定性补焦」（table-edit.ts）：jsdom 的 rAF 要等
  // 一个宏任务才跑，若不先让它跑完，它会在面板开后才把焦点抢回 textarea，本文件的
  // 「开即首项获焦」判定就成了假红。真机这段是两帧，用户点菜单时早已过去。
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50))
  })
  return { view, editor }
}

function trigger(): HTMLButtonElement {
  const button = container?.querySelector<HTMLButtonElement>('[data-testid="format-menu"]') ?? null
  if (!button) throw new Error('命令栏「格式」触发钮不在场')
  return button
}

function panel(): HTMLElement {
  const opened = container?.querySelector<HTMLElement>('[data-testid="format-panel"]') ?? null
  if (!opened) throw new Error('「格式」面板未打开')
  return opened
}

/** 真 mousedown（冒泡到 document，Core 的 guard 在捕获阶段跑）——返回事件供查 defaultPrevented。 */
async function realMousedown(target: Element): Promise<MouseEvent> {
  const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
  await act(async () => {
    target.dispatchEvent(event)
  })
  return event
}

async function realClick(target: HTMLElement): Promise<void> {
  await act(async () => {
    target.click()
  })
  await flush()
}

/** 真手势开面板：mousedown（必须被标记闸 preventDefault）→ click。 */
async function openFormatMenu(): Promise<void> {
  const down = await realMousedown(trigger())
  expect(down.defaultPrevented).toBe(true)
  await realClick(trigger())
}

function item(name: string): HTMLButtonElement {
  const button = panel().querySelector<HTMLButtonElement>(`[data-format-item="${name}"]`)
  if (!button) throw new Error(`面板缺项：${name}`)
  return button
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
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
      // 本文件走真 DOM 点击，不用意图通道；App 挂载时仍会订阅，给个空退订即可。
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

describe('#W765 格内编辑中打开命令栏「格式」面板', () => {
  it('a：真 mousedown＋click 触发钮 ⇒ 面板开、格内态仍活、textarea 与 doc 一字未变', async () => {
    await mount()
    const { view, editor } = await enterCellEdit()
    expect(isCellEditActive(view.state)).toBe(true)

    const button = trigger()
    // 标记属性的实际落点：触发钮自己带（Core 按 closest 命中）。
    expect(button.getAttribute(CELL_EDIT_KEEP_ATTR)).toBe('1')

    const down = await realMousedown(button)
    // 关键实证：命中标记 ⇒ guard 只 preventDefault，没写回退态（下面 state 仍活）。
    expect(down.defaultPrevented).toBe(true)
    await realClick(button)

    const opened = panel()
    // 面板根也带标记：面板内两栏三段外壳全在它底下。
    expect(opened.getAttribute(CELL_EDIT_KEEP_ATTR)).toBe('1')
    expect(isCellEditActive(view.state)).toBe(true)
    expect(editor.isConnected).toBe(true)
    expect(editor.value).toBe('丙三')
    expect(bridge().getMarkdown()).toBe(DOC)
  })

  it('b：面板点「加粗」⇒ 格内变 **丙三**、正文不动、焦点仍在格内 textarea', async () => {
    await mount()
    const { editor } = await enterCellEdit()
    await openFormatMenu()

    const bold = item('format.bold')
    expect(bold.disabled).toBe(false)
    await realMousedown(bold)
    await realClick(bold)

    expect(editor.value).toBe('**丙三**')
    expect(bridge().getMarkdown()).toBe(DOC)
    expect(document.activeElement).toBe(editor)
    // 执行完即关面板（与既有口径一致），焦点没留在面板上。
    expect(container?.querySelector('[data-testid="format-panel"]')).toBeNull()
  })

  it('c：块级项按 Core 唯一名单置灰；点「标题 1」正文与格内都不变', async () => {
    await mount()
    const { view, editor } = await enterCellEdit()
    await openFormatMenu()

    // 逐项与 Core 的判定对齐（面板不抄名单）：整组 12 条段落、插入组里的块级项都灰，
    // 行内项（含插入组的链接／行内公式）可点。
    for (const group of COMMAND_MENU_GROUPS) {
      if (!PANEL_GROUP_LABELS.includes(group.label)) continue
      for (const name of group.commands) {
        expect(item(name).disabled).toBe(isCellModeDisabledCommand(name))
      }
    }
    expect(item('block.heading1').disabled).toBe(true)

    await realClick(item('block.heading1'))

    expect(bridge().getMarkdown()).toBe(DOC)
    expect(editor.value).toBe('丙三')
    expect(isCellEditActive(view.state)).toBe(true)
  })

  it('d：Esc 关面板 ⇒ 仍在格内态、焦点回格内 textarea', async () => {
    await mount()
    const { view, editor } = await enterCellEdit()
    await openFormatMenu()
    // 开即首项获焦（加粗），Esc 要从这里把焦点交回格内，而不是回触发钮。
    expect(document.activeElement).toBe(item('format.bold'))

    await act(async () => {
      document.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    })
    await flush()

    expect(container?.querySelector('[data-testid="format-panel"]')).toBeNull()
    expect(isCellEditActive(view.state)).toBe(true)
    expect(document.activeElement).toBe(editor)
    expect(bridge().getMarkdown()).toBe(DOC)
  })
})
