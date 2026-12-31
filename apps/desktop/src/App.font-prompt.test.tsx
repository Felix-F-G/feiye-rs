// @vitest-environment jsdom
/**
 * R7-6 2.1.1：右键「格式 → 字体 → 自定义…」弹窗（FontPromptDialog）App 级接线：
 * 打开时显示输入框；输入字族名点确定 → 给选区包行内字体 span；取消/Esc → 不落笔。
 */
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FontPromptDialog } from './FontPromptDialog'

let root: Root | null = null
let container: HTMLDivElement | null = null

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

beforeEach(() => {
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
})

function Harness(props: {
  onCancel: () => void
  onConfirm: (family: string) => void
}): ReactElement {
  return <FontPromptDialog open onCancel={props.onCancel} onConfirm={props.onConfirm} />
}

describe('R7-6 2.1.1 字体输入弹窗', () => {
  it('输入字族名点确定 → onConfirm(trim 后名字)；空串 → onCancel；Esc → onCancel', async () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    await act(async () => {
      root?.render(<Harness onCancel={onCancel} onConfirm={onConfirm} />)
    })
    await flush()
    expect(testid('font-prompt')).not.toBeNull()
    const input = testid('font-prompt-input') as HTMLInputElement
    expect(input).not.toBeNull()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '  思源宋体  ')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await flush()
    act(() => {
      testid('font-prompt-ok')?.click()
    })
    expect(onConfirm).toHaveBeenCalledWith('思源宋体')
    expect(onCancel).not.toHaveBeenCalled()

    // 空串 → 取消（不落笔）。
    onConfirm.mockClear()
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, '   ')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      testid('font-prompt-ok')?.click()
    })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).toHaveBeenCalledTimes(1)

    // Esc → 取消。
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
