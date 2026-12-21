// @vitest-environment jsdom
/**
 * M1-51 溢出菜单键盘路径（§3 硬规则，进验收）。
 * jsdom 只在本文件启用（先例 ErrorBoundary.test.tsx）；渲染走仓库惯例
 * createRoot + act + 原生 DOM 事件，不引测试库（票面硬要求：零新依赖）。
 */
import { act } from 'react'
import { useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OverflowMenu } from './OverflowMenu'
import type { OverflowEntry } from './OverflowMenu'

const ENTRIES: readonly OverflowEntry[] = [
  { id: 'open-folder', label: '选择文件夹', testid: 'open-folder', onAction: vi.fn() },
  { id: 'export-html', label: '导出 HTML', testid: 'export-html', onAction: vi.fn() },
  { id: 'export-pdf', label: '导出 PDF', testid: 'export-pdf', onAction: vi.fn() },
]

/**
 * harness 必须全 React：React 18 createRoot 渲染会清掉 container 里非 React
 * 挂载的节点（实测），trigger 一旦被清，Esc/Tab 回焦点断言全空。受控 Harness
 * 与 App 真实用法同构（触发钮 + 面板是兄弟 React 节点，open 默认开）。
 */
function Harness({ entries }: { entries: readonly OverflowEntry[] }) {
  const [open, setOpen] = useState(true)
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button type="button" ref={triggerRef} data-testid="overflow-trigger" onClick={() => setOpen(true)}>
        ⋯ 更多
      </button>
      <OverflowMenu open={open} onClose={() => setOpen(false)} entries={entries} triggerRef={triggerRef} />
    </>
  )
}

/** 挂载 harness：触发钮 + 开态受控面板，全 React 树。 */
function mountHarness(entries: readonly OverflowEntry[] = ENTRIES): {
  root: Root
  container: HTMLDivElement
  trigger: HTMLButtonElement
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(<Harness entries={entries} />)
  })
  const trigger = container.querySelector<HTMLButtonElement>('[data-testid="overflow-trigger"]')
  if (!trigger) throw new Error('trigger 钮不在场')
  return { root, container, trigger }
}

let mounted: ReturnType<typeof mountHarness> | null = null

beforeEach(() => {
  document.body.innerHTML = ''
  mounted = null
})

afterEach(() => {
  if (mounted) act(() => mounted!.root.unmount())
})

const menu = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[role="menu"]')
  if (!el) throw new Error('menu 面板不在场')
  return el
}

/**
 * 面板内全部项：普通命令项 `menuitem` 与 M1-94 的状态开关项 `menuitemcheckbox`
 * 一视同仁（与组件内 ITEM_SELECTOR 同口径）——键盘用例要能跨两类走。
 */
const items = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>(
    '[role="menuitem"], [role="menuitemcheckbox"]',
  ),
]

const pressPanel = (key: string): void => {
  act(() => {
    menu().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

const pressDocument = (key: string): void => {
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

describe('OverflowMenu（M1-51 键盘路径）', () => {
  it('开即渲染 menu 面板与三个 menuitem，testid 随按钮迁移', () => {
    mounted = mountHarness()
    expect(menu()).toBeTruthy()
    expect(document.querySelector('[data-testid="export-pdf"]')).toBeTruthy()
  })

  it('open=false → 面板不挂载（不占位/不可 Tab/不进可访问树，Chief 认口径①）', () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    act(() => {
      root.render(
        <OverflowMenu open={false} onClose={() => {}} entries={ENTRIES} triggerRef={{ current: null }} />,
      )
    })
    expect(container.querySelector('[role="menu"]')).toBeNull()
    act(() => root.unmount())
  })

  it('开即 focus 首个可用项（Enter 开 → 焦点在第一项）', () => {
    mounted = mountHarness()
    expect(document.activeElement).toBe(items()[0])
  })

  it('ArrowDown / ArrowUp 循环移动 focus', () => {
    mounted = mountHarness()
    pressPanel('ArrowDown')
    expect(document.activeElement).toBe(items()[1])
    pressPanel('ArrowUp')
    expect(document.activeElement).toBe(items()[0])
  })

  it('Home / End 跳首尾', () => {
    mounted = mountHarness()
    pressPanel('End')
    expect(document.activeElement).toBe(items()[2])
    pressPanel('Home')
    expect(document.activeElement).toBe(items()[0])
  })

  it('Enter（click）触发原 handler 并关菜单（选中即关）', () => {
    const onAction = vi.fn()
    mounted = mountHarness([{ ...ENTRIES[0], onAction }])
    act(() => {
      items()[0]!.click()
    })
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('Escape 关菜单并回焦点触发钮（只在开态吞——关态监听不存在）', () => {
    mounted = mountHarness()
    pressDocument('Escape')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(mounted!.trigger)
    // 关态再按 Esc：无监听、无副作用（编辑器快捷键不受本组件影响）。
    expect(() => pressDocument('Escape')).not.toThrow()
  })

  it('外点（pointerdown 捕获）关菜单', () => {
    mounted = mountHarness()
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })

  it('面板内 pointerdown 不关（外点判定的反例）', () => {
    mounted = mountHarness()
    act(() => {
      menu().dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(menu()).toBeTruthy()
  })

  it('disabled 项不可获焦：开场焦点跳过它落在首个可用项', () => {
    mounted = mountHarness([{ ...ENTRIES[0], disabled: true }, ...ENTRIES.slice(1)])
    const disabled = items().find((el) => el.dataset['overflowItem'] === 'open-folder')
    expect(disabled?.disabled).toBe(true)
    expect(document.activeElement).toBe(items().find((el) => el.dataset['overflowItem'] === 'export-html'))
  })

  it('面板内 Tab 关菜单回触发钮（Fluent 惯例）', () => {
    mounted = mountHarness()
    pressPanel('Tab')
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(document.activeElement).toBe(mounted!.trigger)
  })
})

/**
 * M1-94：状态开关项（`checked`）。命令栏「视图」下拉的两项走同一套面板交互，
 * 只是多了 role/aria-checked/勾号——M1-51「按钮移动而非复制」的契约不变。
 */
const VIEW_ENTRIES: readonly OverflowEntry[] = [
  { id: 'focus-mode', label: '专注模式', testid: 'view-focus-mode', checked: true, onAction: vi.fn() },
  {
    id: 'typewriter-mode',
    label: '打字机模式',
    testid: 'view-typewriter-mode',
    checked: false,
    onAction: vi.fn(),
  },
]

const byTestid = (testid: string): HTMLButtonElement => {
  const el = document.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`)
  if (!el) throw new Error(`菜单项 ${testid} 不在场`)
  return el
}

describe('OverflowMenu 状态开关项（M1-94）', () => {
  it('checked 项渲染 menuitemcheckbox ＋ aria-checked（true/false 都显式给出）', () => {
    mounted = mountHarness(VIEW_ENTRIES)
    const focus = byTestid('view-focus-mode')
    const typewriter = byTestid('view-typewriter-mode')
    expect(focus.getAttribute('role')).toBe('menuitemcheckbox')
    expect(focus.getAttribute('aria-checked')).toBe('true')
    expect(typewriter.getAttribute('role')).toBe('menuitemcheckbox')
    expect(typewriter.getAttribute('aria-checked')).toBe('false')
  })

  it('勾选态可见：开着的带 ✓、关着的槽在但为空（定宽槽保证两态文案左缘对齐）', () => {
    mounted = mountHarness(VIEW_ENTRIES)
    const focusSlot = byTestid('view-focus-mode').querySelector('.app__overflow-check')
    const typewriterSlot = byTestid('view-typewriter-mode').querySelector('.app__overflow-check')
    expect(focusSlot?.textContent).toBe('✓')
    expect(typewriterSlot?.textContent).toBe('')
    // 关闭态槽仍在场：不靠「有没有 span」表达状态，两行文案才不会错位。
    expect(typewriterSlot).not.toBeNull()
  })

  it('勾号槽 aria-hidden：可访问名只有 label，状态只走 aria-checked', () => {
    mounted = mountHarness(VIEW_ENTRIES)
    const focus = byTestid('view-focus-mode')
    expect(focus.querySelector('.app__overflow-check')?.getAttribute('aria-hidden')).toBe('true')
    // 勾号是 DOM 文本（视觉用），但 aria-hidden 把它排除在可访问名之外。
    expect(focus.textContent).toContain('专注模式')
  })

  it('普通命令项不受影响：仍是 menuitem、没有 aria-checked、没有勾号槽', () => {
    mounted = mountHarness(ENTRIES)
    const item = byTestid('export-html')
    expect(item.getAttribute('role')).toBe('menuitem')
    expect(item.hasAttribute('aria-checked')).toBe(false)
    expect(item.querySelector('.app__overflow-check')).toBeNull()
  })

  it('键盘路径跨两类项：开态首焦第一项，ArrowDown 从 menuitem 进 menuitemcheckbox', () => {
    const mixed: readonly OverflowEntry[] = [
      { id: 'save', label: '保存', testid: 'save-item', onAction: vi.fn() },
      ...VIEW_ENTRIES,
    ]
    mounted = mountHarness(mixed)
    expect(document.activeElement).toBe(byTestid('save-item'))
    pressPanel('ArrowDown')
    expect(document.activeElement).toBe(byTestid('view-focus-mode'))
    pressPanel('End')
    expect(document.activeElement).toBe(byTestid('view-typewriter-mode'))
    pressPanel('Home')
    expect(document.activeElement).toBe(byTestid('save-item'))
  })

  it('点选 checkbox 项：执行一次原 handler 并关面板（点击即关，票面定案）', () => {
    const onAction = vi.fn()
    mounted = mountHarness([{ ...VIEW_ENTRIES[0]!, onAction }])
    act(() => {
      byTestid('view-focus-mode').click()
    })
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[role="menu"]')).toBeNull()
  })
})
