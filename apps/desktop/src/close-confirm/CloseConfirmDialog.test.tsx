// @vitest-environment jsdom
/**
 * M1-152 关窗弹窗组件（jsdom 腿）。
 * 断言面全部落在判据文档 L2 认的那组 `data-testid` 上：改名等于改验收。
 * 渲染走仓库惯例 createRoot + act + 原生 DOM 事件，零新依赖（同 OverflowMenu.test.tsx）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CloseConfirmDialog } from './CloseConfirmDialog'
import {
  IDLE_CLOSE_CONFIRM,
  beginCloseSave,
  failCloseSave,
  openCloseConfirm,
  revertCloseSave,
  type CloseConfirmState,
} from './state'

interface Mounted {
  readonly root: Root
  readonly container: HTMLDivElement
  readonly onCancel: ReturnType<typeof vi.fn>
  readonly onDiscard: ReturnType<typeof vi.fn>
  readonly onSaveAll: ReturnType<typeof vi.fn>
}

let mounted: Mounted | null = null

function mount(
  state: CloseConfirmState,
  scope?: {
    readonly scope?: 'window' | 'tab'
    readonly tabName?: string
    readonly intent?: 'close' | 'rename'
  },
): Mounted {
  const container = document.createElement('div')
  document.body.append(container)
  const onCancel = vi.fn()
  const onDiscard = vi.fn()
  const onSaveAll = vi.fn()
  const root = createRoot(container)
  act(() => {
    root.render(
      <CloseConfirmDialog
        state={state}
        scope={scope?.scope}
        tabName={scope?.tabName}
        intent={scope?.intent}
        onCancel={onCancel}
        onDiscard={onDiscard}
        onSaveAll={onSaveAll}
      />,
    )
  })
  mounted = { root, container, onCancel, onDiscard, onSaveAll }
  return mounted
}

function query(testid: string): HTMLElement | null {
  if (!mounted) throw new Error('未挂载')
  return mounted.container.querySelector<HTMLElement>(`[data-testid="${testid}"]`)
}

function click(element: HTMLElement | null): void {
  if (!element) throw new Error('元素不在场')
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

function pressEscape(): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
}

beforeEach(() => {
  document.body.innerHTML = ''
  mounted = null
})

function unmountNow(): void {
  const current = mounted
  mounted = null
  if (!current) return
  act(() => {
    current.root.unmount()
  })
  current.container.remove()
}

afterEach(unmountNow)

describe('M1-152 关窗弹窗：prompt 态', () => {
  it('idle 不渲染任何东西', () => {
    mount(IDLE_CLOSE_CONFIRM)
    expect(query('close-confirm')).toBeNull()
    expect(query('close-confirm-scrim')).toBeNull()
  })

  it('三个按钮在场、顺序正确，默认焦点在「全部保存并关闭」', () => {
    mount(openCloseConfirm(IDLE_CLOSE_CONFIRM, 3))
    const dialog = query('close-confirm')
    expect(dialog?.getAttribute('data-mode')).toBe('prompt')
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(query('close-confirm-message')?.textContent).toContain('3')

    const labels = ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all'].map(
      (testid) => query(testid)?.textContent?.trim() ?? '',
    )
    expect(labels).toEqual(['取消', '不保存，直接关闭', '全部保存并关闭'])
    expect(document.activeElement).toBe(query('close-confirm-save-all'))
  })

  it('三键各自触发对应回调', () => {
    const state = openCloseConfirm(IDLE_CLOSE_CONFIRM, 1)
    const current = mount(state)
    click(query('close-confirm-cancel'))
    click(query('close-confirm-discard'))
    click(query('close-confirm-save-all'))
    expect(current.onCancel).toHaveBeenCalledTimes(1)
    expect(current.onDiscard).toHaveBeenCalledTimes(1)
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })

  it('Esc＝取消', () => {
    const current = mount(openCloseConfirm(IDLE_CLOSE_CONFIRM, 1))
    pressEscape()
    expect(current.onCancel).toHaveBeenCalledTimes(1)
  })

  it('点遮罩无动作（Chief 决定：alertdialog 不靠点外部关闭）', () => {
    const current = mount(openCloseConfirm(IDLE_CLOSE_CONFIRM, 1))
    click(query('close-confirm-scrim'))
    expect(current.onCancel).not.toHaveBeenCalled()
    expect(current.onDiscard).not.toHaveBeenCalled()
    expect(current.onSaveAll).not.toHaveBeenCalled()
  })
})

describe('M1-152 关窗弹窗：saving 态（L2 可测性口径）', () => {
  it('data-mode=saving + aria-busy=true + 三键全禁', () => {
    mount(beginCloseSave(openCloseConfirm(IDLE_CLOSE_CONFIRM, 3)))
    const dialog = query('close-confirm')
    expect(dialog?.getAttribute('data-mode')).toBe('saving')
    expect(dialog?.getAttribute('aria-busy')).toBe('true')
    for (const testid of ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all']) {
      expect(query(testid)?.hasAttribute('disabled')).toBe(true)
    }
    expect(query('close-confirm-message')?.textContent).toContain('正在保存')
  })

  it('保存中点键子与 Esc 都不触发回调（防连点造成两次关闭）', () => {
    const current = mount(beginCloseSave(openCloseConfirm(IDLE_CLOSE_CONFIRM, 2)))
    click(query('close-confirm-cancel'))
    click(query('close-confirm-discard'))
    pressEscape()
    expect(current.onCancel).not.toHaveBeenCalled()
    expect(current.onDiscard).not.toHaveBeenCalled()
  })
})

describe('M1-152 关窗弹窗：failed 态', () => {
  const failedState = failCloseSave(beginCloseSave(openCloseConfirm(IDLE_CLOSE_CONFIRM, 2)), [
    { file: '只读.md', reason: 'EROFS: 只读文件系统' },
    { file: '未命名文档', reason: '保存位置选择被取消' },
  ])

  it('按钮退成「取消 / 重试」，主按钮焦点在重试上', () => {
    mount(failedState)
    const dialog = query('close-confirm')
    expect(dialog?.getAttribute('data-mode')).toBe('failed')
    expect(query('close-confirm-retry')?.textContent?.trim()).toBe('重试')
    expect(query('close-confirm-discard')).toBeNull()
    expect(query('close-confirm-save-all')).toBeNull()
    expect(document.activeElement).toBe(query('close-confirm-retry'))
  })

  it('逐行列出没存上的文件与原因（每行带 data-file）', () => {
    mount(failedState)
    const rows = mounted
      ? [...mounted.container.querySelectorAll<HTMLElement>('[data-testid="close-confirm-failure"]')]
      : []
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.getAttribute('data-file'))).toEqual([
      '只读.md',
      '未命名文档',
    ])
    expect(rows[0]?.textContent).toContain('EROFS')
  })

  it('重试复用 onSaveAll', () => {
    const current = mount(failedState)
    click(query('close-confirm-retry'))
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })
})

describe('M1-152 关窗弹窗：退回 prompt 态带提示', () => {
  it('未命名取消保存位置后，detail 说明哪个文件没保存', () => {
    mount(revertCloseSave(beginCloseSave(openCloseConfirm(IDLE_CLOSE_CONFIRM, 2)), '未命名文档'))
    expect(query('close-confirm')?.getAttribute('data-mode')).toBe('prompt')
    expect(query('close-confirm-detail')?.textContent).toContain('未命名文档')
  })
})

/**
 * M1-168：单标签关闭复用同一套弹窗。
 * 判据②按两个作用域分列——`window` 三键文字保持 0.22.0 原口径逐字不变；`tab` 第三键换字
 * 「保存并关闭」（文案澄清，不是三键口径变更，test id 与状态机不动）。所以这里逐字比对
 * 按钮文字，不是只看回调有没有被调（不传 scope／`scope='window'` 的用例另有机读钉住）。
 */
describe('M1-168 单标签关闭：scope=tab 文案与三键口径', () => {
  const promptState = openCloseConfirm(IDLE_CLOSE_CONFIRM, 1)

  it('标题与正文换主体（标签名），第三键换字「保存并关闭」、前两键不变', () => {
    mount(promptState, { scope: 'tab', tabName: '笔记.md' })
    expect(query('close-confirm-title')?.textContent?.trim()).toBe('关闭「笔记.md」？')
    expect(query('close-confirm-message')?.textContent?.trim()).toBe(
      '「笔记.md」有未保存的修改。',
    )
    expect(query('close-confirm-detail')?.textContent).toContain('这个标签')
    expect(query('close-confirm-detail')?.textContent).toContain('「保存并关闭」')
    const labels = ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all'].map(
      (testid) => query(testid)?.textContent?.trim() ?? '',
    )
    expect(labels).toEqual(['取消', '不保存，直接关闭', '保存并关闭'])
    // 主按钮与 test id 都不动：换的只是字。
    expect(document.activeElement).toBe(query('close-confirm-save-all'))
  })

  it('三键仍各自触发对应回调（复用不新开路径）', () => {
    const current = mount(promptState, { scope: 'tab', tabName: '笔记.md' })
    click(query('close-confirm-cancel'))
    click(query('close-confirm-discard'))
    click(query('close-confirm-save-all'))
    expect(current.onCancel).toHaveBeenCalledTimes(1)
    expect(current.onDiscard).toHaveBeenCalledTimes(1)
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })

  it('saving 态说「正在保存「x」」而不是「正在保存 N 个标签」', () => {
    mount(beginCloseSave(promptState), { scope: 'tab', tabName: '笔记.md' })
    expect(query('close-confirm')?.getAttribute('aria-busy')).toBe('true')
    expect(query('close-confirm-message')?.textContent?.trim()).toBe('正在保存「笔记.md」…')
    expect(query('close-confirm-detail')?.textContent).toContain('关闭这个标签')
  })

  it('failed 态说「标签保持不动」，重试路径不变', () => {
    const failed = failCloseSave(beginCloseSave(promptState), [
      { file: '笔记.md', reason: 'EACCES: 权限不足' },
    ])
    const current = mount(failed, { scope: 'tab', tabName: '笔记.md' })
    expect(query('close-confirm-message')?.textContent?.trim()).toBe(
      '标签保持不动，未保存的修改都还在。',
    )
    expect(query('close-confirm-detail')?.textContent).toContain('留在标签里')
    expect(query('close-confirm-retry')?.textContent?.trim()).toBe('重试')
    click(query('close-confirm-retry'))
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })

  it('scope=tab 但没给标签名时退成「本标签」（不许渲染出 undefined）', () => {
    mount(promptState, { scope: 'tab' })
    expect(query('close-confirm-title')?.textContent?.trim()).toBe('关闭「本标签」？')
  })

  it('scope=window 与不传 scope 逐字同文、第三键仍是「全部保存并关闭」（回归：0.22.0 关窗口径一个不动）', () => {
    const readAll = (): { title: string; message: string; detail: string; labels: string[] } => ({
      title: query('close-confirm-title')?.textContent ?? '',
      message: query('close-confirm-message')?.textContent ?? '',
      detail: query('close-confirm-detail')?.textContent ?? '',
      labels: ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all'].map(
        (testid) => query(testid)?.textContent?.trim() ?? '',
      ),
    })
    mount(promptState, { scope: 'window' })
    const withScope = readAll()
    unmountNow()
    mount(promptState)
    expect(withScope.title).toBe('关闭 扉页？')
    expect(withScope.labels).toEqual(['取消', '不保存，直接关闭', '全部保存并关闭'])
    expect(readAll()).toEqual(withScope)
  })
})

/**
 * M1-190：同一个脏文件还有第三种要先问的动作——改名。`intent='rename'` 只换文案
 * （主体仍是标签名，第三键「保存并改名」、第二键「不保存，直接改名」），
 * 状态机、三个回调与 test id 一个不动；收尾由 App 侧续跑改名。
 */
describe('M1-190 改名确认：intent=rename 文案与三键口径', () => {
  const promptState = openCloseConfirm(IDLE_CLOSE_CONFIRM, 1)

  it('prompt 态：标题「改名「x」？」、两键换字、焦点仍在主按钮', () => {
    mount(promptState, { scope: 'tab', tabName: '笔记.md', intent: 'rename' })
    expect(query('close-confirm-title')?.textContent?.trim()).toBe('改名「笔记.md」？')
    expect(query('close-confirm-message')?.textContent?.trim()).toBe(
      '「笔记.md」有未保存的修改。',
    )
    expect(query('close-confirm-detail')?.textContent).toContain('「保存并改名」')
    expect(query('close-confirm-detail')?.textContent).toContain('「不保存，直接改名」')
    const labels = ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all'].map(
      (testid) => query(testid)?.textContent?.trim() ?? '',
    )
    expect(labels).toEqual(['取消', '不保存，直接改名', '保存并改名'])
    expect(document.activeElement).toBe(query('close-confirm-save-all'))
  })

  it('三键仍各自触发对应回调（不改状态机，只换字）', () => {
    const current = mount(promptState, { scope: 'tab', tabName: '笔记.md', intent: 'rename' })
    click(query('close-confirm-cancel'))
    click(query('close-confirm-discard'))
    click(query('close-confirm-save-all'))
    expect(current.onCancel).toHaveBeenCalledTimes(1)
    expect(current.onDiscard).toHaveBeenCalledTimes(1)
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })

  it('saving 态：detail 说「保存成功才改名。」，三键仍全禁', () => {
    const current = mount(beginCloseSave(promptState), {
      scope: 'tab',
      tabName: '笔记.md',
      intent: 'rename',
    })
    expect(query('close-confirm')?.getAttribute('aria-busy')).toBe('true')
    expect(query('close-confirm-message')?.textContent?.trim()).toBe('正在保存「笔记.md」…')
    expect(query('close-confirm-detail')?.textContent?.trim()).toBe('保存成功才改名。')
    pressEscape()
    expect(current.onCancel).not.toHaveBeenCalled()
  })

  it('failed 态：标题仍是「有几个文件没存上」，正文说「文件保持原名」', () => {
    const failed = failCloseSave(beginCloseSave(promptState), [
      { file: '笔记.md', reason: 'EACCES: 权限不足' },
    ])
    const current = mount(failed, { scope: 'tab', tabName: '笔记.md', intent: 'rename' })
    expect(query('close-confirm-title')?.textContent?.trim()).toBe('有几个文件没存上')
    expect(query('close-confirm-message')?.textContent?.trim()).toBe(
      '文件保持原名，未保存的修改都还在。',
    )
    expect(query('close-confirm-detail')?.textContent).toContain('放弃改名')
    expect(query('close-confirm-retry')?.textContent?.trim()).toBe('重试')
    click(query('close-confirm-retry'))
    expect(current.onSaveAll).toHaveBeenCalledTimes(1)
  })

  it('intent=rename 但没给标签名时退成「本标签」（不许渲染出 undefined）', () => {
    mount(promptState, { scope: 'tab', intent: 'rename' })
    expect(query('close-confirm-title')?.textContent?.trim()).toBe('改名「本标签」？')
  })

  it('intent=close 与不传 intent 逐字同文（改名文案不会漏到关标签路径）', () => {
    const readAll = (): { title: string; labels: string[] } => ({
      title: query('close-confirm-title')?.textContent ?? '',
      labels: ['close-confirm-cancel', 'close-confirm-discard', 'close-confirm-save-all'].map(
        (testid) => query(testid)?.textContent?.trim() ?? '',
      ),
    })
    mount(promptState, { scope: 'tab', tabName: '笔记.md', intent: 'close' })
    const explicit = readAll()
    unmountNow()
    mount(promptState, { scope: 'tab', tabName: '笔记.md' })
    expect(explicit.title).toBe('关闭「笔记.md」？')
    expect(explicit.labels).toEqual(['取消', '不保存，直接关闭', '保存并关闭'])
    expect(readAll()).toEqual(explicit)
  })
})
