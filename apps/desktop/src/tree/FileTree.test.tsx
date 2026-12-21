// @vitest-environment jsdom
/**
 * 文件树（M1-190）：纯渲染＋键盘导航。
 *
 * 这里只钉 `FileTree` 自己的契约——它不判规则、不发通道调用，所有动作都经 props 上报。
 * 所以一边用 spy 接回调，一边由测试自己改 `expanded`／`focusPath` 再重渲染，等于把
 * App 那层的状态机手动走一遍（真编排在 `App.tree-crud.test.tsx` 里跑）。
 *
 * 键盘监听挂在根 `<ul role="tree">`（不挂 document），所以事件从根或行上派发都能到；
 * 焦点搬迁（`focusSeq`）只在 depth 0 做，这条单独钉一行。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceEntry } from '@md-studio/host'

import { FileTree, type FileTreeProps, type TreeInlineEdit } from './FileTree'

function dir(path: string, children?: readonly WorkspaceEntry[]): WorkspaceEntry {
  const name = path.slice(path.lastIndexOf('\\') + 1)
  return children === undefined
    ? { name, path, kind: 'directory' }
    : { name, path, kind: 'directory', children }
}

function file(path: string): WorkspaceEntry {
  return { name: path.slice(path.lastIndexOf('\\') + 1), path, kind: 'file' }
}

const ENTRIES: WorkspaceEntry[] = [
  dir('C:\\w\\docs', [file('C:\\w\\docs\\a.md'), file('C:\\w\\docs\\b.md')]),
  file('C:\\w\\c.md'),
]

let root: Root | null = null
let container: HTMLDivElement | null = null

function baseProps(overrides: Partial<FileTreeProps> = {}): FileTreeProps {
  return {
    entries: ENTRIES,
    expanded: new Set<string>(),
    activePath: null,
    focusPath: 'C:\\w\\docs',
    focusSeq: 0,
    edit: null,
    onToggle: vi.fn(),
    onOpen: vi.fn(),
    onFocusRow: vi.fn(),
    onRequestFocus: vi.fn(),
    onEditInput: vi.fn(),
    onEditSubmit: vi.fn(),
    onEditCancel: vi.fn(),
    onContextMenu: vi.fn(),
    onRenameRequest: vi.fn(),
    onDeleteRequest: vi.fn(),
    ...overrides,
  }
}

function render(props: FileTreeProps): void {
  act(() => {
    root?.render(<FileTree {...props} />)
  })
}

function tree(): HTMLUListElement {
  const node = container?.querySelector<HTMLUListElement>('ul.tree') ?? null
  if (!node) throw new Error('树未渲染')
  return node
}

/** 按 data-path 找行（路径里有反斜杠，不能塞进 CSS 选择器——会被当转义）。 */
function row(path: string): HTMLButtonElement {
  const node = rows().find((candidate) => candidate.dataset.path === path) ?? null
  if (!node) throw new Error(`行不在场：${path}`)
  return node
}

function rows(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('button[role="treeitem"]') ?? [])]
}

/** 改输入框的值：绕开 React 的 value tracker，否则 input 事件会被当成「没变」吞掉。 */
function typeInto(node: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(node, value)
    node.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  })
}

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  const current = root
  root = null
  if (current) {
    act(() => {
      current.unmount()
    })
  }
  container?.remove()
  container = null
})

describe('结构口径（票面补遗 §1）：容器不进 Tab 序，行是 treeitem', () => {
  it('根是 role=tree、有 aria-label、tabIndex=-1', () => {
    render(baseProps())
    expect(tree().getAttribute('role')).toBe('tree')
    expect(tree().getAttribute('aria-label')).toBe('文件')
    expect(tree().tabIndex).toBe(-1)
  })

  it('roving tabindex：恰一行是 0，其余 -1', () => {
    render(baseProps())
    const tabs = rows().map((node) => node.tabIndex)
    expect(tabs.filter((value) => value === 0)).toHaveLength(1)
    expect(row('C:\\w\\docs').tabIndex).toBe(0)
    expect(row('C:\\w\\c.md').tabIndex).toBe(-1)
  })

  it('aria-level：顶层 1，展开后的子行 2；目录带 aria-expanded，文件不带', () => {
    render(baseProps({ expanded: new Set(['C:\\w\\docs']) }))
    expect(row('C:\\w\\docs').getAttribute('aria-level')).toBe('1')
    expect(row('C:\\w\\docs\\a.md').getAttribute('aria-level')).toBe('2')
    expect(row('C:\\w\\docs').getAttribute('aria-expanded')).toBe('true')
    expect(row('C:\\w\\docs\\a.md').hasAttribute('aria-expanded')).toBe(false)
  })

  it('收起时 aria-expanded=false，子行不渲染', () => {
    render(baseProps())
    expect(row('C:\\w\\docs').getAttribute('aria-expanded')).toBe('false')
    expect(container?.querySelector('button[data-path="C:\\w\\docs\\a.md"]')).toBeNull()
  })

  it('当前打开文件带 aria-current，选中行带 aria-selected；title 是全路径', () => {
    render(baseProps({ activePath: 'C:\\w\\c.md', focusPath: 'C:\\w\\c.md' }))
    expect(row('C:\\w\\c.md').getAttribute('aria-current')).toBe('true')
    expect(row('C:\\w\\c.md').getAttribute('aria-selected')).toBe('true')
    expect(row('C:\\w\\docs').hasAttribute('aria-current')).toBe(false)
    expect(row('C:\\w\\docs').getAttribute('title')).toBe('C:\\w\\docs')
  })

  it('行节点是 li[role=none] 里的按钮', () => {
    render(baseProps())
    expect(row('C:\\w\\c.md').closest('li')?.getAttribute('role')).toBe('none')
    expect(row('C:\\w\\c.md').tagName).toBe('BUTTON')
  })

  it('空树只剩容器本身（没有行）', () => {
    render(baseProps({ entries: [] }))
    expect(rows()).toHaveLength(0)
    expect(tree()).not.toBeNull()
  })
})

describe('鼠标：目录切换展开，文件打开', () => {
  it('点目录报 toggle，不报 open', () => {
    const props = baseProps()
    render(props)
    act(() => {
      row('C:\\w\\docs').click()
    })
    expect(props.onToggle).toHaveBeenCalledWith('C:\\w\\docs')
    expect(props.onOpen).not.toHaveBeenCalled()
  })

  it('点文件报 open，条目原样传出', () => {
    const props = baseProps()
    render(props)
    act(() => {
      row('C:\\w\\c.md').click()
    })
    expect(props.onOpen).toHaveBeenCalledOnce()
    expect((props.onOpen as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      path: 'C:\\w\\c.md',
      kind: 'file',
    })
    expect(props.onToggle).not.toHaveBeenCalled()
  })
})

describe('键盘导航：上下 Home End 带 clamp', () => {
  it('ArrowDown 走下一行、ArrowUp 走上一行', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'ArrowDown')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\c.md')
  })

  it('ArrowDown 在最后一行夹住不动', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), 'ArrowDown')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\c.md')
  })

  it('ArrowUp 在第一行夹住不动', () => {
    const props = baseProps({ focusPath: 'C:\\w\\docs' })
    render(props)
    press(tree(), 'ArrowUp')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\docs')
  })

  it('Home 到首行、End 到末行', () => {
    const props = baseProps({ focusPath: null })
    render(props)
    press(tree(), 'Home')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\docs')
    press(tree(), 'End')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\c.md')
  })

  it('未设焦点（focusPath=null）：0 停靠行＝首行，聚焦后 focusPath 同步，再按 ArrowDown 走下一行', () => {
    const props = baseProps({ focusPath: null })
    render(props)
    const dock = rows().find((candidate) => candidate.tabIndex === 0) ?? null
    expect(dock).toBe(row('C:\\w\\docs'))

    // 真机顺序：Tab 进树 → 停靠行拿到 DOM 焦点 → onFocus 报路径，App 把它写回 focusPath
    act(() => {
      dock?.focus()
    })
    expect(props.onFocusRow).toHaveBeenCalledWith('C:\\w\\docs')
    render({ ...props, focusPath: 'C:\\w\\docs' })

    press(tree(), 'ArrowDown')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\c.md')
  })

  it('空树上按方向键不炸、不报焦点', () => {
    const props = baseProps({ entries: [] })
    render(props)
    press(tree(), 'ArrowDown')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
  })
})

describe('键盘导航：左右展开与父子跳转', () => {
  it('ArrowRight：收起目录 → 报 toggle（展开）', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'ArrowRight')
    expect(props.onToggle).toHaveBeenCalledWith('C:\\w\\docs')
  })

  it('ArrowRight：已展开目录 → 焦点进第一个子行', () => {
    const props = baseProps({ expanded: new Set(['C:\\w\\docs']) })
    render(props)
    press(tree(), 'ArrowRight')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\docs\\a.md')
  })

  it('ArrowRight：已展开的空目录 → 不动（下一行不是子行）', () => {
    const props = baseProps({ entries: [dir('C:\\w\\empty', [])], expanded: new Set(['C:\\w\\empty']) })
    render(props)
    press(tree(), 'ArrowRight')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
    expect(props.onToggle).not.toHaveBeenCalled()
  })

  it('ArrowLeft：展开目录 → 收起', () => {
    const props = baseProps({ expanded: new Set(['C:\\w\\docs']) })
    render(props)
    press(tree(), 'ArrowLeft')
    expect(props.onToggle).toHaveBeenCalledWith('C:\\w\\docs')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
  })

  it('ArrowLeft：子行 → 回父目录', () => {
    const props = baseProps({ expanded: new Set(['C:\\w\\docs']), focusPath: 'C:\\w\\docs\\b.md' })
    render(props)
    press(tree(), 'ArrowLeft')
    expect(props.onRequestFocus).toHaveBeenLastCalledWith('C:\\w\\docs')
  })

  it('ArrowLeft：顶层文件无父可回 → 不动', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), 'ArrowLeft')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
  })

  it('ArrowLeft：收起状态的顶层目录无父 → 不动', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'ArrowLeft')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
    expect(props.onToggle).not.toHaveBeenCalled()
  })
})

describe('键盘：Enter/Space 激活、F2 改名、Delete 删除', () => {
  it('Enter 在目录上报 toggle', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'Enter')
    expect(props.onToggle).toHaveBeenCalledWith('C:\\w\\docs')
  })

  it('Enter 在文件上报 open', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), 'Enter')
    expect(props.onOpen).toHaveBeenCalledOnce()
  })

  it('Space 与 Enter 同义', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), ' ')
    expect(props.onOpen).toHaveBeenCalledOnce()
  })

  it('F2 报 onRenameRequest（携带条目）', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), 'F2')
    expect(props.onRenameRequest).toHaveBeenCalledOnce()
    expect((props.onRenameRequest as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      path: 'C:\\w\\c.md',
    })
  })

  it('Delete 报 onDeleteRequest（携带条目）', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(tree(), 'Delete')
    expect(props.onDeleteRequest).toHaveBeenCalledOnce()
    expect((props.onDeleteRequest as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      path: 'C:\\w\\c.md',
    })
  })

  it('键在树外（编辑器／document）时 F2／Delete 不触发树动作（监听只挂树根）', () => {
    const props = baseProps({ focusPath: 'C:\\w\\c.md' })
    render(props)
    press(document.body as unknown as HTMLElement, 'F2')
    press(document.body as unknown as HTMLElement, 'Delete')
    expect(props.onRenameRequest).not.toHaveBeenCalled()
    expect(props.onDeleteRequest).not.toHaveBeenCalled()
  })
})

describe('右键：行上报条目、空白处报 null、F10+shift 等价', () => {
  it('行右键先聚焦再报坐标', () => {
    const props = baseProps()
    render(props)
    act(() => {
      row('C:\\w\\c.md').dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, clientX: 12, clientY: 34 }),
      )
    })
    expect(props.onFocusRow).toHaveBeenCalledWith('C:\\w\\c.md')
    expect(props.onContextMenu).toHaveBeenCalledOnce()
    const call = (props.onContextMenu as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[0]).toMatchObject({ path: 'C:\\w\\c.md' })
    expect(call[1]).toBe(12)
    expect(call[2]).toBe(34)
  })

  it('树空白处右键报 null（新建两项的入口）', () => {
    const props = baseProps()
    render(props)
    act(() => {
      tree().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 6 }))
    })
    expect(props.onContextMenu).toHaveBeenCalledOnce()
    expect((props.onContextMenu as ReturnType<typeof vi.fn>).mock.calls[0][0]).toBeNull()
  })

  it('F10 单独按不放菜单，Shift+F10 才放', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'F10')
    expect(props.onContextMenu).not.toHaveBeenCalled()
    press(tree(), 'F10', { shiftKey: true })
    expect(props.onContextMenu).toHaveBeenCalledOnce()
    expect((props.onContextMenu as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      path: 'C:\\w\\docs',
    })
  })

  it('ContextMenu 键等价于右键', () => {
    const props = baseProps()
    render(props)
    press(tree(), 'ContextMenu')
    expect(props.onContextMenu).toHaveBeenCalledOnce()
  })
})

describe('就地输入（改名／新建文件夹共用）', () => {
  function edit(overrides: Partial<TreeInlineEdit> = {}): TreeInlineEdit {
    return {
      path: 'C:\\w\\c.md',
      value: 'c.md',
      busy: false,
      error: null,
      seq: 1,
      start: 0,
      end: 1,
      ...overrides,
    }
  }

  function input(): HTMLInputElement {
    const node = container?.querySelector<HTMLInputElement>('input[data-testid="tree-rename-input"]')
    if (!node) throw new Error('输入框不在场')
    return node
  }

  it('该行换成输入框：文件 aria-label 是「文件名」，目录是「文件夹名」', () => {
    render(baseProps({ edit: edit() }))
    expect(input().getAttribute('aria-label')).toBe('文件名')
    expect(input().hasAttribute('data-kind')).toBe(true)
    render(baseProps({ edit: edit({ path: 'C:\\w\\docs', value: 'docs' }) }))
    expect(input().getAttribute('aria-label')).toBe('文件夹名')
    expect(container?.querySelector('button[data-path="C:\\w\\docs"]')).toBeNull()
  })

  it('输入报 onEditInput', () => {
    const props = baseProps({ edit: edit() })
    render(props)
    typeInto(input(), 'c2.md')
    expect(props.onEditInput).toHaveBeenCalledWith('c2.md')
  })

  it('Enter 提交', () => {
    const props = baseProps({ edit: edit() })
    render(props)
    press(input(), 'Enter')
    expect(props.onEditSubmit).toHaveBeenCalledOnce()
    // Enter 不带走方向（原地收尾）
    expect((props.onEditSubmit as ReturnType<typeof vi.fn>).mock.calls[0]).toHaveLength(0)
  })

  it('Tab＝提交后按方向前移：Tab 报 next，Shift+Tab 报 prev，且吃掉原生跳焦（§3.5）', () => {
    const props = baseProps({ edit: edit() })
    render(props)

    const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => {
      input().dispatchEvent(event)
    })
    expect(event.defaultPrevented).toBe(true)
    expect(props.onEditSubmit).toHaveBeenCalledTimes(1)
    expect(props.onEditSubmit).toHaveBeenCalledWith('next')

    const back = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
      shiftKey: true,
    })
    act(() => {
      input().dispatchEvent(back)
    })
    expect(back.defaultPrevented).toBe(true)
    expect(props.onEditSubmit).toHaveBeenLastCalledWith('prev')
  })

  it('busy 时 Tab 既不提交也不吞键（提交在途只读）', () => {
    const props = baseProps({ edit: edit({ busy: true }) })
    render(props)
    press(input(), 'Tab')
    expect(props.onEditSubmit).not.toHaveBeenCalled()
  })

  it('Esc 取消（不提交）', () => {
    const props = baseProps({ edit: edit() })
    render(props)
    press(input(), 'Escape')
    expect(props.onEditCancel).toHaveBeenCalledOnce()
    expect(props.onEditSubmit).not.toHaveBeenCalled()
  })

  it('失焦即提交', () => {
    const props = baseProps({ edit: edit() })
    render(props)
    act(() => {
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(props.onEditSubmit).toHaveBeenCalledOnce()
  })

  it('busy 时输入框只读，Enter／失焦都不提交（提交在途不许再发一次）', () => {
    const props = baseProps({ edit: edit({ busy: true }) })
    render(props)
    expect(input().readOnly).toBe(true)
    expect(input().getAttribute('aria-busy')).toBe('true')
    press(input(), 'Enter')
    act(() => {
      input().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
    expect(props.onEditSubmit).not.toHaveBeenCalled()
  })

  it('busy 时 Esc 仍可取消（回滚入口不许被锁死）', () => {
    const props = baseProps({ edit: edit({ busy: true }) })
    render(props)
    press(input(), 'Escape')
    expect(props.onEditCancel).toHaveBeenCalledOnce()
  })

  it('输入框里的方向键不会被树的导航抢走', () => {
    const props = baseProps({ edit: edit() })
    render(props)
    press(input(), 'ArrowDown')
    expect(props.onRequestFocus).not.toHaveBeenCalled()
  })

  it('错误行 role=alert 渲染在输入框下面', () => {
    render(baseProps({ edit: edit({ error: '已有同名文件' }) }))
    const alert = container?.querySelector('[data-testid="tree-rename-error"]')
    expect(alert?.getAttribute('role')).toBe('alert')
    expect(alert?.textContent).toBe('已有同名文件')
  })

  it('无错误时不渲染错误行', () => {
    render(baseProps({ edit: edit() }))
    expect(container?.querySelector('[data-testid="tree-rename-error"]')).toBeNull()
  })
})

describe('空文件夹行：展开态给一行 muted 文字（不是按钮、不进 Tab 序）', () => {
  it('空目录展开后出现「空文件夹」，没有 button', () => {
    render(baseProps({ entries: [dir('C:\\w\\empty', [])], expanded: new Set(['C:\\w\\empty']) }))
    const empty = container?.querySelector('.tree__node--empty .tree__empty')
    expect(empty?.textContent).toBe('空文件夹')
    expect(container?.querySelector('.tree__node--empty button')).toBeNull()
    expect(container?.querySelector('.tree__node--empty .tree__row')?.getAttribute('tabindex')).toBeNull()
  })

  it('空目录收起时不渲染', () => {
    render(baseProps({ entries: [dir('C:\\w\\empty', [])] }))
    expect(container?.querySelector('.tree__node--empty')).toBeNull()
  })
})

describe('Tab 停靠点：树内任何时刻恰一行 tabIndex=0（M1-200 ①⑦／spec §6.1 §6.2）', () => {
  function tabbable(): HTMLButtonElement[] {
    return rows().filter((candidate) => candidate.tabIndex === 0)
  }

  it('focusPath 命中可见行 → 只有它是 0，其余全是 -1', () => {
    render(baseProps({ focusPath: 'C:\\w\\c.md' }))
    expect(tabbable()).toEqual([row('C:\\w\\c.md')])
    expect(rows().filter((candidate) => candidate.tabIndex === -1)).toHaveLength(rows().length - 1)
  })

  it('未设焦点（focusPath=null）→ 回落第一个可见行，不是全树 -1', () => {
    render(baseProps({ focusPath: null }))
    expect(tabbable()).toEqual([rows()[0]])
  })

  it('已设焦点行不可见（父目录收起）→ 回落第一个可见行', () => {
    // 焦点在 docs/a.md，但 docs 没收起：a.md 不可见
    render(baseProps({ focusPath: 'C:\\w\\docs\\a.md', expanded: new Set<string>() }))
    expect(tabbable()).toEqual([rows()[0]])
    expect(rows()[0].dataset.path).toBe('C:\\w\\docs')
  })

  it('已设焦点行不可见但当前打开文件可见 → 取当前打开文件行（§6.2 优先序）', () => {
    render(
      baseProps({
        focusPath: 'C:\\w\\docs\\a.md',
        activePath: 'C:\\w\\c.md',
        expanded: new Set<string>(),
      }),
    )
    expect(tabbable()).toEqual([row('C:\\w\\c.md')])
  })

  it('嵌套层不各挑一行：展开 docs 后全树仍恰一行 0（子层不设停靠点）', () => {
    render(
      baseProps({
        focusPath: 'C:\\w\\docs\\a.md',
        expanded: new Set<string>(['C:\\w\\docs']),
      }),
    )
    const all = [
      ...(container?.querySelectorAll<HTMLButtonElement>('button[role="treeitem"]') ?? []),
    ]
    expect(all.filter((candidate) => candidate.tabIndex === 0)).toEqual([row('C:\\w\\docs\\a.md')])
    expect(all.filter((candidate) => candidate.tabIndex === -1)).toHaveLength(all.length - 1)
  })

  it('空工作区不渲染行，也不冒出一个假的 0', () => {
    render(baseProps({ entries: [], focusPath: null }))
    expect(rows()).toHaveLength(0)
  })
})

describe('焦点搬迁：只有 focusSeq 变化才动，且只在 depth 0 做', () => {
  it('focusSeq 递增把 DOM 焦点挪到 focusPath 那行', () => {
    render(baseProps({ focusPath: 'C:\\w\\c.md', focusSeq: 0 }))
    expect(document.activeElement).not.toBe(row('C:\\w\\c.md'))
    render(baseProps({ focusPath: 'C:\\w\\c.md', focusSeq: 1 }))
    expect(document.activeElement).toBe(row('C:\\w\\c.md'))
  })

  it('focusPath 不可见时焦点落到回落行（不是容器，键盘仍有落点）', () => {
    render(baseProps({ focusPath: 'C:\\w\\gone.md', focusSeq: 1 }))
    expect(document.activeElement).toBe(row('C:\\w\\docs'))
  })
})
