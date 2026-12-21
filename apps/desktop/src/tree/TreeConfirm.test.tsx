// @vitest-environment jsdom
/**
 * 删除确认框（M1-190 §4，Designer spec v1.2 §4.3／§4.4／§8）：两段共用一个外观，
 * `data-stage` 分岔。
 *
 * 组件级只钉它自己的契约——文案、`data-stage`、默认焦点在「取消」、Esc＝取消、
 * 两键间 Tab 循环、提交中两键全禁且 Esc 不撤。App 级的编排（trash → trash-failed
 * → hard）在 `App.tree-crud.test.tsx` 走虚拟表；`trash-failed` 的注入面由测试桥
 * `workspace.setTrashFailure`（`testing/test-bridge.ts` → 虚拟表 `trashFailure`）提供，
 * 第二段框的文案与焦点仍在这一层钉（本文件钉的是组件契约）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TreeConfirm, type TreeConfirmProps } from './TreeConfirm'

let root: Root | null = null
let container: HTMLDivElement | null = null

function baseProps(overrides: Partial<TreeConfirmProps> = {}): TreeConfirmProps {
  return {
    state: {
      stage: 'trash',
      kind: 'file',
      path: 'C:\\w\\docs\\a.md',
      name: 'a.md',
      reason: null,
      busy: false,
    },
    onCancel: vi.fn(),
    onAccept: vi.fn(),
    ...overrides,
  }
}

function render(props: TreeConfirmProps): void {
  act(() => {
    root?.render(<TreeConfirm {...props} />)
  })
}

function testid(id: string): HTMLElement | null {
  return container?.querySelector<HTMLElement>(`[data-testid="${id}"]`) ?? null
}

function press(target: HTMLElement, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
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
  vi.restoreAllMocks()
})

describe('M1-200 §4.3 回收站段（trash）：文案按 spec v1.2 原文', () => {
  it('文件段：标题「删除「x」？」、正文「将移到回收站，可以从回收站还原。」，不渲染 detail 行', () => {
    render(baseProps())

    const dialog = testid('tree-confirm')
    expect(dialog?.dataset.stage).toBe('trash')
    expect(dialog?.getAttribute('role')).toBe('alertdialog')
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-labelledby')).toBe('tree-confirm-title')
    expect(dialog?.querySelector('.close-confirm__title')?.textContent).toBe('删除「a.md」？')
    expect(dialog?.querySelector('.close-confirm__message')?.textContent).toBe(
      '将移到回收站，可以从回收站还原。',
    )
    // §8：detail 行只在目录删除或 hard 段在场——文件段不渲染，aria-describedby 也不许指空
    expect(testid('tree-confirm-detail')).toBeNull()
    expect(dialog?.hasAttribute('aria-describedby')).toBe(false)
    expect(testid('tree-confirm-cancel')?.textContent).toBe('取消')
    expect(testid('tree-confirm-accept')?.textContent).toBe('移到回收站')
  })

  it('目录段：追加 detail「「x」里的内容会一起移动。」，id 与 aria-describedby 对得上', () => {
    render(
      baseProps({
        state: {
          stage: 'trash',
          kind: 'directory',
          path: 'C:\\w\\docs',
          name: 'docs',
          reason: null,
          busy: false,
        },
      }),
    )

    const dialog = testid('tree-confirm')
    expect(dialog?.querySelector('.close-confirm__title')?.textContent).toBe('删除「docs」？')
    expect(dialog?.querySelector('.close-confirm__message')?.textContent).toBe(
      '将移到回收站，可以从回收站还原。',
    )

    const detail = testid('tree-confirm-detail')
    expect(detail?.textContent).toBe('「docs」里的内容会一起移动。')
    expect(detail?.id).toBe('tree-confirm-detail')
    expect(dialog?.getAttribute('aria-describedby')).toBe('tree-confirm-detail')
    // 指向真实存在的节点（M1-200 ⑥）
    expect(dialog?.getAttribute('aria-describedby')).toBe(detail?.id)
  })

  it('默认焦点在「取消」（破坏性动作不抢焦点），确认／取消分别回调', () => {
    const props = baseProps()
    render(props)

    expect(document.activeElement).toBe(testid('tree-confirm-cancel'))

    act(() => {
      testid('tree-confirm-accept')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(props.onAccept).toHaveBeenCalledTimes(1)
    expect(props.onCancel).not.toHaveBeenCalled()
  })

  it('Esc＝取消；点遮罩不关（alertdialog 不靠点外部关闭）', () => {
    const props = baseProps()
    render(props)

    press(window as unknown as HTMLElement, 'Escape')
    expect(props.onCancel).toHaveBeenCalledTimes(1)

    act(() => {
      testid('tree-confirm-scrim')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(props.onCancel).toHaveBeenCalledTimes(1)
    expect(props.onAccept).not.toHaveBeenCalled()
  })

  it('Tab 在两颗钮间循环：取消→确认→取消；Shift+Tab 反向（§4.3）', () => {
    render(baseProps())
    const cancel = testid('tree-confirm-cancel') as HTMLButtonElement
    const accept = testid('tree-confirm-accept') as HTMLButtonElement
    expect(document.activeElement).toBe(cancel)

    expect(press(cancel, 'Tab').defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(accept)

    expect(press(accept, 'Tab').defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(cancel)

    expect(press(cancel, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(accept)

    expect(press(accept, 'Tab', { shiftKey: true }).defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(cancel)
  })
})

describe('M1-200 §4.4 永久删除段（hard，仅 trash-failed 后出现）', () => {
  it('正文「仍然要永久删除吗？」＋detail「删除后无法恢复…原因：{reason}」，原因原文照通道给', () => {
    render(
      baseProps({
        state: {
          stage: 'hard',
          kind: 'file',
          path: 'C:\\w\\docs\\a.md',
          name: 'a.md',
          reason: '回收站不可用',
          busy: false,
        },
      }),
    )

    const dialog = testid('tree-confirm')
    expect(dialog?.dataset.stage).toBe('hard')
    expect(dialog?.className).toContain('close-confirm--failed')
    expect(dialog?.querySelector('.close-confirm__title')?.textContent).toBe('「a.md」无法移到回收站')
    expect(dialog?.querySelector('.close-confirm__message')?.textContent).toBe('仍然要永久删除吗？')
    const detail = testid('tree-confirm-detail')
    expect(detail?.textContent).toBe('删除后无法恢复，也不能从回收站还原。原因：回收站不可用')
    expect(detail?.id).toBe('tree-confirm-detail')
    expect(dialog?.getAttribute('aria-describedby')).toBe('tree-confirm-detail')
    expect(testid('tree-confirm-accept')?.textContent).toBe('永久删除')
    // 破坏性更强的一段同样默认焦点在取消
    expect(document.activeElement).toBe(testid('tree-confirm-cancel'))
  })

  it('原因缺失时省略原因句（不编造），正文与 detail 其余字面照旧', () => {
    render(
      baseProps({
        state: {
          stage: 'hard',
          kind: 'file',
          path: 'C:\\w\\docs\\a.md',
          name: 'a.md',
          reason: null,
          busy: false,
        },
      }),
    )
    const dialog = testid('tree-confirm')
    expect(dialog?.querySelector('.close-confirm__message')?.textContent).toBe('仍然要永久删除吗？')
    expect(testid('tree-confirm-detail')?.textContent).toBe('删除后无法恢复，也不能从回收站还原。')
  })
})

describe('M1-190 §4 提交中（busy）：两键全禁、Esc 不撤', () => {
  it('aria-busy=true、两键 disabled、Esc 不触发取消', () => {
    const props = baseProps({
      state: {
        stage: 'trash',
        kind: 'file',
        path: 'C:\\w\\docs\\a.md',
        name: 'a.md',
        reason: null,
        busy: true,
      },
    })
    render(props)

    expect(testid('tree-confirm')?.getAttribute('aria-busy')).toBe('true')
    expect((testid('tree-confirm-cancel') as HTMLButtonElement).disabled).toBe(true)
    expect((testid('tree-confirm-accept') as HTMLButtonElement).disabled).toBe(true)

    press(window as unknown as HTMLElement, 'Escape')
    expect(props.onCancel).not.toHaveBeenCalled()
  })
})
