// @vitest-environment jsdom
/**
 * M1-190 文件树 CRUD 的 App 级编排（新建／重命名／删除），jsdom 腿。
 *
 * 为什么在 App 层：`tree/*` 只报事件，真正的状态机全在 `App.tsx` 里——展开集重写、
 * 标签 `retarget`（保 id）、脏文件先问、回收站／永久删除两段框、mutation 后的定点
 * 重扫与回焦。组件级测试（`tree/FileTree.test.tsx`、`tree/TreeMenu` 等）用手搓 props
 * 走一遍等于把编排抄进测试自证，所以这里一律从 DOM 的真实入口（`files-new`、行上
 * 右键、就地输入框的 Enter／Esc）驱动，断言只看 DOM 与桥读数。
 *
 * 工作区腿走**虚拟表**（M1-5 注入面）：`bridge().search.setFiles([...])` 之后
 * `services.workspace.available === true`、`scan` 出合成树、写通道落在虚拟表上，
 * 所以不需要 `showDirectoryPicker`，也不需要真机。
 *
 * 路径口径：虚拟表把注入路径归一成 `/` 分隔的相对串（`docs/a.md`），标签 `pathHint`
 * 与之逐字同源——下面断言 `data-path` 与标签名时都按这个口径。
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

function testid(id: string): HTMLElement | null {
  if (!container) throw new Error('未挂载')
  return container.querySelector<HTMLElement>(`[data-testid="${id}"]`)
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function rightClick(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 24, clientY: 48 }),
    )
  })
}

function press(target: HTMLElement, key: string): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

/** 路径里有斜杠／反斜杠，不能塞进 CSS 选择器，只能按 `data-path` 遍历比。 */
function rowByPath(path: string): HTMLButtonElement {
  const found = rows().find((row) => row.dataset.path === path) ?? null
  if (!found) throw new Error(`行不在场：${path}`)
  return found
}

function rows(): HTMLButtonElement[] {
  // 大纲面板的行同样是 button[role="treeitem"]，不限定在树根容器内会多算（M1-200）
  return [...(container?.querySelectorAll<HTMLButtonElement>('.tree [role="treeitem"]') ?? [])]
}

/** 改输入框的值：绕开 React 的 value tracker，否则 input 事件会被当成「没变」吞掉。 */
function typeInto(node: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function editInput(): HTMLInputElement | null {
  return container?.querySelector<HTMLInputElement>('[data-testid="tree-rename-input"]') ?? null
}

function tabIds(): string[] {
  return bridge().getTabs().map((tab) => tab.id)
}

function tabNames(): string[] {
  return bridge().getTabs().map((tab) => tab.name)
}

function statusText(): string {
  return container?.textContent ?? ''
}

/** 等 React 把异步链路（scan／read／mutation 续跑）的 setState 落完。 */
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

/** 注入虚拟工作区表并等重扫落地（`setFiles` → subscribe → 重扫缩到根）。 */
async function openWorkspace(files: readonly { readonly path: string; readonly text: string }[]): Promise<void> {
  const search = bridge().search
  if (!search) throw new Error('桥没有 search 面（浏览器腿应装）')
  act(() => {
    search.setFiles(files)
  })
  await flush()
}

function editorView(): EditorView {
  const content = container?.querySelector<HTMLElement>('.cm-content') ?? null
  const view = content ? EditorView.findFromDOM(content) : null
  if (!view) throw new Error('CM6 view 未就绪')
  return view
}

/** 在活动文档里写一个字，把它变成脏标签（脏判定走 CM6 的真实事务面）。 */
function makeDirty(): void {
  const view = editorView()
  act(() => {
    view.dispatch({ changes: { from: 0, insert: 'X' } })
  })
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

describe('M1-190 §5 谓词：工作区不可变更时「新建」整组不渲染', () => {
  it('没有虚拟表也没有目录选择器 → 只有「不支持」空态，没有 files-new', async () => {
    await mount()

    expect(testid('files-new')).toBeNull()
    expect(testid('files-no-folder')).not.toBeNull()
  })

  it('注入虚拟表 → files-new 出现，且菜单只有「新建」两项', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    const button = testid('files-new')
    expect(button).not.toBeNull()
    expect(button?.getAttribute('aria-haspopup')).toBe('menu')
    expect(button?.getAttribute('aria-label')).toBe('新建文件或文件夹')
    expect((button as HTMLButtonElement).disabled).toBe(false)

    click(button)
    expect(testid('tree-menu')?.getAttribute('aria-label')).toBe('新建')
    expect(testid('tree-menu-new-file')).not.toBeNull()
    expect(testid('tree-menu-new-folder')).not.toBeNull()
    // 空白处（页头钮）没有节点操作
    expect(testid('tree-menu-rename')).toBeNull()
    expect(testid('tree-menu-delete')).toBeNull()

    press(testid('tree-menu') as HTMLElement, 'Escape')
    expect(testid('tree-menu')).toBeNull()
  })
})

describe('M1-190 §2 新建文件：建完直接进编辑态，不进就地输入', () => {
  it('点「新建文件」→ 树行＋标签到位、焦点进编辑器、不出现重命名输入框', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    const before = tabIds()

    click(testid('files-new'))
    click(testid('tree-menu-new-file'))
    await flush()

    // 树：根下多了未命名.md（虚拟表撞名会序号化，这里名字是空的所以是原名）
    expect(rowByPath('未命名.md')).not.toBeNull()
    // 标签：新开一个带路径的标签，原有标签一个不少
    expect(tabNames()).toHaveLength(before.length + 1)
    expect(tabNames().at(-1)).toBe('未命名.md')
    expect(tabIds().slice(0, before.length)).toEqual(before)

    // 不进就地输入（§2 明确：新建文件不命名，直接可写）
    expect(editInput()).toBeNull()
    // 焦点在编辑器里，不在树／页头钮上
    const active = document.activeElement
    expect(active).not.toBe(testid('files-new'))
    expect(container?.querySelector('.cm-content')?.contains(active)).toBe(true)
    expect(statusText()).toContain('已打开 未命名.md')
  })
})

describe('M1-190 §2 新建文件夹：建完进就地命名，Esc 留空目录不回滚', () => {
  it('点「新建文件夹」→ 输入框在场（文件夹名）、files-new 禁用、状态栏给下一步提示', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(testid('files-new'))
    click(testid('tree-menu-new-folder'))
    await flush()

    const input = editInput()
    expect(input).not.toBeNull()
    expect(input?.dataset.kind).toBe('directory')
    expect(input?.getAttribute('aria-label')).toBe('文件夹名')
    expect(input?.value).toBe('新建文件夹')
    // mutation 后进命名态：页头「新建」钮在命名完成前不可再点（§6 同一把闸）
    expect((testid('files-new') as HTMLButtonElement).disabled).toBe(true)
    expect(statusText()).toContain('已新建文件夹，输入名字后回车')
  })

  it('Esc 取消命名 → 输入框消失、空目录行还在（不回滚、不弹删除框）', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(testid('files-new'))
    click(testid('tree-menu-new-folder'))
    await flush()

    press(editInput() as HTMLInputElement, 'Escape')
    await flush()

    expect(editInput()).toBeNull()
    expect(testid('tree-confirm')).toBeNull()
    // 目录行还在：Esc 只是放弃改名，不删已建的目录（§2 新口径）
    expect(rowByPath('新建文件夹')).not.toBeNull()
    expect((testid('files-new') as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('M1-190 §3 重命名：树与标签一起跟，标签 id 不动', () => {
  it('打开中的文件改名 → 行换路径、标签换 name/pathHint、id 不变', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    expect(tabNames()).toContain('a.md')
    const ids = tabIds()

    rightClick(rowByPath('docs/a.md'))
    expect(testid('tree-menu')?.getAttribute('aria-label')).toBe('文件操作')
    click(testid('tree-menu-rename'))

    const input = editInput()
    expect(input?.dataset.kind).toBe('file')
    // §2「初值选区」：输入框里是**全名**，只有主名那一段（去 `.md`）被选中——
    // 用户直接打字只会替换主名，扩展名不会被顺手抹掉。
    expect(input?.value).toBe('a.md')
    expect(input?.selectionStart).toBe(0)
    expect(input?.selectionEnd).toBe(1)

    typeInto(input as HTMLInputElement, 'c.md')
    press(input as HTMLInputElement, 'Enter')
    await flush()

    expect(rowByPath('docs/c.md')).not.toBeNull()
    expect(rows().some((row) => row.dataset.path === 'docs/a.md')).toBe(false)
    expect(tabNames()).toEqual(expect.arrayContaining(['c.md']))
    expect(tabNames()).not.toContain('a.md')
    expect(tabIds()).toEqual(ids)
    expect(statusText()).toContain('已重命名为「c.md」')

    // pathHint 也跟过去了：再点改名后的行，命中同一个标签（不新开）
    const count = tabIds().length
    click(rowByPath('docs/c.md'))
    await flush()
    expect(tabIds()).toHaveLength(count)
    expect(tabIds()).toEqual(ids)
  })

  it('重命名撞名 → 输入框留住、错误行在场、磁盘与标签都没动', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    const before = tabNames()

    click(rowByPath('docs'))
    await flush()
    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-rename'))

    const input = editInput() as HTMLInputElement
    typeInto(input, 'b.md')
    press(input, 'Enter')
    await flush()

    expect(testid('tree-rename-error')?.textContent).toBe('重命名失败：这个名字已经有了')
    // 留在输入态（改名没成，用户还能改）：原行此刻被输入框替着，按 `data-path` 认
    const still = editInput()
    expect(still?.dataset.path).toBe('docs/a.md')
    expect(still?.value).toBe('b.md')
    expect(still?.readOnly).toBe(false)
    expect(rowByPath('docs/b.md')).not.toBeNull()
    // 撞名不动标签：启始那个空标签原样，没多出 a.md／b.md
    expect(tabNames()).toEqual(before)
  })
})

describe('M1-190 §4 删除：回收站单段确认（默认焦点在取消）', () => {
  it('行上「删除」→ trash 框在场（标题／正文／默认焦点）→ 确认后行消失、状态栏记账', async () => {
    await mount()
    // 兄弟文件必须在场：删掉唯一文件后虚拟表连 `docs` 目录一起没了（目录由文件推导），
    // 树会整棵变空态，就测不到「删除后仍有恰一行 0」这件事。
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])

    click(rowByPath('docs'))
    await flush()
    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-delete'))
    await flush()

    const dialog = testid('tree-confirm')
    expect(dialog).not.toBeNull()
    expect(dialog?.dataset.stage).toBe('trash')
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    // 标题没有独立 testid（spec §8 定稿只有 detail），按框内的类名取
    expect(dialog?.querySelector('.close-confirm__title')?.textContent).toBe('删除「a.md」？')
    expect(dialog?.querySelector('.close-confirm__message')?.textContent).toBe(
      '将移到回收站，可以从回收站还原。',
    )
    // 文件段不渲染 detail 行（spec v1.2 §8：detail 仅目录删除或 hard 段在场）
    expect(testid('tree-confirm-detail')).toBeNull()
    expect(testid('tree-confirm-accept')?.textContent).toBe('移到回收站')
    expect(document.activeElement).toBe(testid('tree-confirm-cancel'))

    click(testid('tree-confirm-accept'))
    await flush()

    expect(testid('tree-confirm')).toBeNull()
    expect(rows().some((row) => row.dataset.path === 'docs/a.md')).toBe(false)
    expect(statusText()).toContain('已把「a.md」移到回收站')
    // 删掉焦点行后：树内仍恰有一行 tabIndex=0（M1-200 ⑦）
    expect(rows().filter((row) => row.tabIndex === 0)).toHaveLength(1)
  })

  it('Esc＝取消：框消失、行还在、焦点回那一行', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(rowByPath('docs'))
    await flush()
    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-delete'))
    await flush()
    expect(testid('tree-confirm')).not.toBeNull()

    press(window as unknown as HTMLElement, 'Escape')
    await flush()

    expect(testid('tree-confirm')).toBeNull()
    expect(rowByPath('docs/a.md')).not.toBeNull()
  })
})

describe('M1-190 ADR-0025⑥ 脏文件先问：删除与改名都先过标签确认', () => {
  it('删除脏的打开文件 → 先弹关标签确认，取消后树与标签都没动', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    makeDirty()
    expect(bridge().getTabs().some((tab) => tab.name === 'a.md' && tab.dirty)).toBe(true)

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-delete'))
    await flush()

    // 先问标签，不进回收站框
    expect(testid('close-confirm')).not.toBeNull()
    expect(testid('tree-confirm')).toBeNull()

    click(testid('close-confirm-cancel'))
    await flush()

    expect(testid('close-confirm')).toBeNull()
    expect(testid('tree-confirm')).toBeNull()
    expect(rowByPath('docs/a.md')).not.toBeNull()
    expect(tabNames()).toContain('a.md')
  })

  it('删除脏的打开文件 → 确认「不保存，直接删除」后标签关掉、回收站框接上，接受后行消失', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    makeDirty()

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-delete'))
    await flush()
    click(testid('close-confirm-discard'))
    await flush()

    // 标签关了，回收站框才出现（第二次确认）
    expect(tabNames()).not.toContain('a.md')
    const dialog = testid('tree-confirm')
    expect(dialog?.dataset.stage).toBe('trash')
    click(testid('tree-confirm-accept'))
    await flush()

    expect(testid('tree-confirm')).toBeNull()
    expect(rows().some((row) => row.dataset.path === 'docs/a.md')).toBe(false)
    expect(statusText()).toContain('已把「a.md」移到回收站')
  })

  it('改名脏的打开文件 → 先问（改名口径），取消后输入框回到可编辑且值还在', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    makeDirty()

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-rename'))
    const input = editInput() as HTMLInputElement
    typeInto(input, 'c.md')
    press(input, 'Enter')
    await flush()

    // 改名口径的确认框：标题与三键文案都换词
    expect(testid('close-confirm')).not.toBeNull()
    expect(testid('tree-confirm')).toBeNull()
    expect(testid('close-confirm-title')?.textContent).toBe('改名「a.md」？')
    const labels = [...(container?.querySelectorAll<HTMLButtonElement>('.close-confirm__button') ?? [])].map(
      (button) => button.textContent,
    )
    expect(labels).toEqual(['取消', '不保存，直接改名', '保存并改名'])

    click(testid('close-confirm-cancel'))
    await flush()

    // 退回就地输入：可编辑、值还是用户敲的 c.md（不丢输入）；行仍被输入框替着
    const back = editInput()
    expect(back).not.toBeNull()
    expect(back?.dataset.path).toBe('docs/a.md')
    expect(back?.value).toBe('c.md')
    expect(back?.readOnly).toBe(false)
    expect(tabNames()).toContain('a.md')
  })
})

describe('M1-200 ①⑦ 树内恰一行 tabIndex=0：五个时刻', () => {
  function tabbableRows(): HTMLButtonElement[] {
    return rows().filter((row) => row.tabIndex === 0)
  }

  function pressWith(
    target: HTMLElement,
    key: string,
    init: KeyboardEventInit = {},
  ): KeyboardEvent {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    })
    act(() => {
      target.dispatchEvent(event)
    })
    return event
  }

  function tabCloseButton(name: string): HTMLElement | null {
    return container?.querySelector<HTMLElement>(`.tab__close[aria-label="关闭 ${name}"]`) ?? null
  }

  it('打开文件夹后：恰一行 0＝第一个可见行；files-new 在它之前、树容器自身不进 Tab 序（②）', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'c.md', text: '# C' },
    ])

    // 收起态可见行＝docs、c.md
    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs')

    // jsdom 不做原生 Tab 跳焦，这里钉可停靠性：files-new 在 DOM 次序上先于那行，
    // 且树容器 tabIndex=-1、行内只有一行可停靠——浏览器 Tab 的落点就是它。
    const newButton = testid('files-new') as HTMLButtonElement
    expect(
      newButton.compareDocumentPosition(tabbableRows()[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    const treeRegion = container?.querySelector<HTMLElement>('ul.tree') ?? null
    expect(treeRegion?.tabIndex).toBe(-1)
    expect(
      [...(treeRegion?.querySelectorAll<HTMLElement>('[tabindex]') ?? [])].filter(
        (node) => node.tabIndex >= 0,
      ),
    ).toEqual([tabbableRows()[0]])
  })

  it('打开文件后：0 落在当前打开文件行', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()

    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs/a.md')
  })

  it('收掉焦点行所在父目录后：0 回落第一个可见行（不是全树 -1）', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    expect(tabbableRows()[0].dataset.path).toBe('docs/a.md')

    click(rowByPath('docs'))
    await flush()

    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs')
  })

  it('删掉焦点行后：0 落到下一可见行', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-delete'))
    await flush()
    click(testid('tree-confirm-accept'))
    await flush()

    expect(rows().some((row) => row.dataset.path === 'docs/a.md')).toBe(false)
    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs/b.md')
  })

  it('删掉的是最后一个可见行（无下一行）：0 落到上一可见行（spec §4.6）', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/b.md'))
    await flush()

    rightClick(rowByPath('docs/b.md'))
    click(testid('tree-menu-delete'))
    await flush()
    click(testid('tree-confirm-accept'))
    await flush()

    expect(rows().some((row) => row.dataset.path === 'docs/b.md')).toBe(false)
    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs/a.md')
  })

  it('删掉树上唯一的行（上下都没有）：树空、0 行 0 停靠点，焦点交还 files-new（spec §4.6）', async () => {
    await mount()
    await openWorkspace([{ path: 'c.md', text: '# C' }])
    click(rowByPath('c.md'))
    await flush()

    rightClick(rowByPath('c.md'))
    click(testid('tree-menu-delete'))
    await flush()
    click(testid('tree-confirm-accept'))
    await flush()

    expect(rows()).toHaveLength(0)
    expect(tabbableRows()).toHaveLength(0)
    // 树空＝空态提示接手，`files-new` 是这时的唯一 Tab 停靠点
    expect(testid('files-empty')).not.toBeNull()
    expect(testid('files-new')).not.toBeNull()
  })

  it('关掉当前文件后：0 仍恰一行（回落当前可见行）', async () => {
    await mount()
    await openWorkspace([{ path: 'c.md', text: '# C' }])
    click(rowByPath('c.md'))
    await flush()
    expect(tabbableRows()[0].dataset.path).toBe('c.md')

    click(tabCloseButton('c.md'))
    await flush()

    expect(tabbableRows()).toHaveLength(1)
  })

  it('折叠叫回后：0 恰一行且仍是原来那行（§1.3：已设焦点行可见时保持）', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    const before = tabbableRows()
    expect(before.map((row) => row.dataset.path)).toEqual(['docs/a.md'])

    await pressWith(window as unknown as HTMLElement, 'l', { ctrlKey: true, shiftKey: true })
    await flush()
    expect(rows()).toHaveLength(0) // 侧栏收起，树整棵不在场

    await pressWith(window as unknown as HTMLElement, 'l', { ctrlKey: true, shiftKey: true })
    await flush()

    expect(tabbableRows()).toHaveLength(1)
    expect(tabbableRows()[0].dataset.path).toBe('docs/a.md')
  })
})

describe('M1-200 ③ 就地输入 Tab＝提交后按方向前移；⑤ 删目录 detail', () => {
  it('改名后按 Tab：提交成功、焦点前移到下一可见行（不被拉回原行）', async () => {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    click(rowByPath('docs'))
    await flush()

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-rename'))
    const input = editInput() as HTMLInputElement
    typeInto(input, 'x.md')
    press(input, 'Tab')
    await flush()

    expect(rows().some((row) => row.dataset.path === 'docs/x.md')).toBe(true)
    expect(document.activeElement).toBe(rowByPath('docs/b.md'))
  })

  it('删目录：trash 框 detail＝「docs」里的内容会一起移动。，id 与 aria-describedby 对得上（⑤⑥）', async () => {
    await mount()
    await openWorkspace([{ path: 'docs/a.md', text: '# A' }])

    rightClick(rowByPath('docs'))
    click(testid('tree-menu-delete'))
    await flush()

    const dialog = testid('tree-confirm')
    expect(dialog?.dataset.stage).toBe('trash')
    expect(dialog?.querySelector('.close-confirm__title')?.textContent).toBe('删除「docs」？')
    const detail = testid('tree-confirm-detail')
    expect(detail?.textContent).toBe('「docs」里的内容会一起移动。')
    expect(detail?.id).toBe('tree-confirm-detail')
    expect(dialog?.getAttribute('aria-describedby')).toBe(detail?.id)

    click(testid('tree-confirm-cancel'))
    await flush()
  })
})

describe('M1-200 条件 1：脏文件改名的 Tab 方向要跨过「改名？」那一问', () => {
  /** 打开 `docs/a.md`（脏）并进入改名态，把名字敲成 `a2.md`。 */
  async function beginDirtyRename(nextName: string): Promise<HTMLInputElement> {
    await mount()
    await openWorkspace([
      { path: 'docs/a.md', text: '# A' },
      { path: 'docs/b.md', text: '# B' },
    ])
    click(rowByPath('docs'))
    await flush()
    click(rowByPath('docs/a.md'))
    await flush()
    makeDirty()

    rightClick(rowByPath('docs/a.md'))
    click(testid('tree-menu-rename'))
    const input = editInput() as HTMLInputElement
    typeInto(input, nextName)
    return input
  }

  it('Tab 提交 →「不保存，直接改名」接受：方向带过确认框，焦点前移到下一可见行', async () => {
    const input = await beginDirtyRename('a2.md')
    press(input, 'Tab')
    await flush()

    // 脏文件先问：框在场，此刻磁盘上还叫 a.md（那一行被输入框替着，只能按 `data-path` 认）
    expect(testid('close-confirm')).not.toBeNull()
    expect(testid('close-confirm-title')?.textContent).toBe('改名「a.md」？')
    expect(editInput()?.dataset.path).toBe('docs/a.md')

    click(testid('close-confirm-discard'))
    await flush()

    // 改名落地、标签跟着换名
    expect(testid('close-confirm')).toBeNull()
    expect(rows().some((row) => row.dataset.path === 'docs/a2.md')).toBe(true)
    expect(tabNames()).toContain('a2.md')
    // 方向没被这一问吃掉：焦点落在改名行的下一可见行，而不是被拉回改名后的行
    expect(document.activeElement).toBe(rowByPath('docs/b.md'))
  })

  it('取消那一问：焦点回原行、输入值还在；下一次 Enter 不带上次的 Tab 方向', async () => {
    const input = await beginDirtyRename('a2.md')
    press(input, 'Tab')
    await flush()
    click(testid('close-confirm-cancel'))
    await flush()

    // 退回就地输入：焦点回到原行（此刻行被输入框替着），用户敲的值一个不丢
    const back = editInput()
    expect(back).not.toBeNull()
    expect(back?.dataset.path).toBe('docs/a.md')
    expect(back?.value).toBe('a2.md')
    expect(document.activeElement).toBe(back)
    // 行仍被输入框替着：按 `data-path` 认「此刻还叫 a.md」，不能拿按钮行去数
    expect(editInput()?.dataset.path).toBe('docs/a.md')

    // 第二次是 Enter 提交（不带方向）：方向必须已被清掉，不能沿用上一次的 Tab
    press(back as HTMLInputElement, 'Enter')
    await flush()
    expect(testid('close-confirm')).not.toBeNull()
    click(testid('close-confirm-discard'))
    await flush()

    expect(rows().some((row) => row.dataset.path === 'docs/a2.md')).toBe(true)
    // 不带方向 ⇒ 焦点停在改名后的那一行，而不是又被推到下一行
    expect(document.activeElement).toBe(rowByPath('docs/a2.md'))
  })
})
