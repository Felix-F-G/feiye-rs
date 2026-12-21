// @vitest-environment jsdom
/**
 * M1-271「格式 ▾」面板（形态方向 B：两栏三段）的交互与单源约束。
 *
 * 钉三件事：
 * ① 项**全部来自 `COMMAND_MENU_GROUPS`**（8／12／7），面板里没有第二份命令表；
 * ② 键位提示串与 `commandByName(name).key` 逐字同源，无键位的项不渲染键节点；
 * ③ 键盘／关法照 OverflowMenu：开即首项、↑↓ 跨栏一维循环、Home/End、Enter
 *    触发并关、Esc／Tab 关且回触发钮、点外关。
 *
 * jsdom 只在本文件启用（先例 OverflowMenu.test.tsx）；渲染走 createRoot + act +
 * 原生 DOM 事件，不引测试库。两栏是视觉排版、不是二级菜单，所以这里**没有**
 * ←→ 跨列跳的用例——那是设计上明确不实现的键法。
 */
import { act } from 'react'
import { useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { commandByName } from '@md-studio/editor-core'

import { FormatMenu } from './FormatMenu'
import { COMMAND_MENU_GROUPS } from './services/command-groups'

function Harness({ onRun, onClose }: { onRun: (name: string) => void; onClose: () => void }) {
  const [open, setOpen] = useState(true)
  const triggerRef = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        data-testid="format-trigger"
        onClick={() => setOpen(true)}
      >
        格式
      </button>
      <FormatMenu
        open={open}
        onClose={() => {
          setOpen(false)
          onClose()
        }}
        onRun={onRun}
        triggerRef={triggerRef}
      />
    </>
  )
}

function mountHarness(onRun = vi.fn(), onClose = vi.fn()): {
  root: Root
  container: HTMLDivElement
  trigger: HTMLButtonElement
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => {
    root.render(<Harness onRun={onRun} onClose={onClose} />)
  })
  const trigger = container.querySelector<HTMLButtonElement>('[data-testid="format-trigger"]')
  if (!trigger) throw new Error('format trigger 钮不在场')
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

const panel = (): HTMLElement => {
  const el = document.querySelector<HTMLElement>('[data-testid="format-panel"]')
  if (!el) throw new Error('格式面板不在场')
  return el
}

const items = (): HTMLButtonElement[] => [
  ...document.querySelectorAll<HTMLButtonElement>('[data-format-item]'),
]

const pressPanel = (key: string): void => {
  act(() => {
    panel().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })
}

describe('FormatMenu（M1-271 两栏三段）', () => {
  it('两栏三段：小标题 格式／插入／段落，且都是 aria-hidden 的视觉分隔', () => {
    mounted = mountHarness()
    const headings = [...panel().querySelectorAll<HTMLElement>('.app__format-heading')]
    expect(headings.map((heading) => heading.textContent)).toEqual(['格式', '插入', '段落'])
    for (const heading of headings) {
      expect(heading.getAttribute('aria-hidden')).toBe('true')
      // 标题不是菜单项：不进键盘序列、不进可访问名。
      expect(heading.getAttribute('role')).toBeNull()
      expect(heading.tagName).not.toBe('BUTTON')
    }
    expect(panel().querySelectorAll('.app__format-col')).toHaveLength(2)
    expect(panel().querySelectorAll('.app__format-divider')).toHaveLength(1)
  })

  it('项数与组表一致：格式 11／插入 7／段落 12 ＝ 30，item 顺序就是组表顺序', () => {
    mounted = mountHarness()
    expect(items()).toHaveLength(30)
    // DOM 顺序：左栏 格式→插入，再接右栏 段落（与组表的 格式→段落→插入 不同序）。
    const groupOf = (groupLabel: string): readonly string[] => {
      const group = COMMAND_MENU_GROUPS.find((candidate) => candidate.label === groupLabel)
      if (!group) throw new Error(`组表缺组：${groupLabel}`)
      return group.commands
    }
    const expected = [...groupOf('格式'), ...groupOf('插入'), ...groupOf('段落')]
    expect(items().map((item) => item.dataset.formatItem)).toEqual(expected)
    // 计数按组表自己的顺序（格式 11／段落 12／插入 7／编辑 1）：面板项仍是三组之和 30
    // （m1-288 的「编辑」组只喂效率指南，`FormatMenu` 两栏不渲染它）。
    const counts = COMMAND_MENU_GROUPS.map((group) => group.commands.length)
    expect(counts).toEqual([11, 12, 7, 1])
  })

  it('键位提示串与 commandByName(name).key 逐字相同；无键位项不渲染键节点', () => {
    mounted = mountHarness()
    let withKey = 0
    let withoutKey = 0
    for (const item of items()) {
      const name = item.dataset.formatItem ?? ''
      const key = commandByName(name)?.key
      const hint = item.querySelector<HTMLElement>(`[data-format-key="${name}"]`)
      if (key === undefined) {
        expect(hint, `${name} 无键位却渲染了提示节点`).toBeNull()
        withoutKey += 1
      } else {
        expect(hint, `${name} 有键位但缺提示节点`).not.toBeNull()
        expect(hint!.textContent).toBe(key)
        withKey += 1
      }
    }
    // 表实况：23 条带键、7 条无键（highlight/thematicBreak/inlineMath/mermaid；m1-286 补了 underline，m1-289 高亮让出 Ctrl-E 变零键，m1-287 上标／下标两行零键，m1-285 注释零键）。
    expect([withKey, withoutKey]).toEqual([23, 7])
  })

  it('三个组的项各在自己的小节里（不只是顺序对，分组也真的落了）', () => {
    mounted = mountHarness()
    const sections = [...panel().querySelectorAll<HTMLElement>('.app__format-section')]
    expect(sections.map((section) => section.textContent)).toHaveLength(3)
    // 按小标题取成员（DOM 顺序是左栏 格式／插入、右栏 段落，与组表顺序不同）。
    const groupOf = (groupLabel: string): readonly string[] => {
      const group = COMMAND_MENU_GROUPS.find((candidate) => candidate.label === groupLabel)
      if (!group) throw new Error(`组表缺组：${groupLabel}`)
      return group.commands
    }
    const namesIn = (index: number): (string | undefined)[] => [
      ...sections[index]!.querySelectorAll<HTMLButtonElement>('[data-format-item]'),
    ].map((button) => button.dataset.formatItem)
    expect(namesIn(0)).toEqual([...groupOf('格式')])
    expect(namesIn(1)).toEqual([...groupOf('插入')])
    expect(namesIn(2)).toEqual([...groupOf('段落')])
  })

  it('开即 focus 首项（加粗）', () => {
    mounted = mountHarness()
    expect(document.activeElement).toBe(items()[0])
    expect(items()[0]!.dataset.formatItem).toBe('format.bold')
  })

  it('↑↓ 按 DOM 顺序跨栏一维循环（↓ 到底回头、↑ 到顶回尾）', () => {
    mounted = mountHarness()
    pressPanel('ArrowDown')
    expect(document.activeElement).toBe(items()[1])
    pressPanel('ArrowUp')
    expect(document.activeElement).toBe(items()[0])
    pressPanel('ArrowUp')
    expect(document.activeElement).toBe(items()[items().length - 1])
    pressPanel('ArrowDown')
    expect(document.activeElement).toBe(items()[0])
  })

  it('Home / End 跳首尾', () => {
    mounted = mountHarness()
    pressPanel('End')
    expect(document.activeElement).toBe(items()[items().length - 1])
    pressPanel('Home')
    expect(document.activeElement).toBe(items()[0])
  })

  it('Enter（click）触发 onRun(name) 并关面板', () => {
    const onRun = vi.fn()
    const onClose = vi.fn()
    mounted = mountHarness(onRun, onClose)
    act(() => {
      items()[0]!.click()
    })
    expect(onRun).toHaveBeenCalledWith('format.bold')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[data-testid="format-panel"]')).toBeNull()
  })

  it('Esc 关面板并把焦点还给触发钮', () => {
    mounted = mountHarness()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('[data-testid="format-panel"]')).toBeNull()
    expect(document.activeElement).toBe(mounted.trigger)
  })

  it('Tab 关面板并回触发钮（不把焦点放进页面深处）', () => {
    mounted = mountHarness()
    pressPanel('Tab')
    expect(document.querySelector('[data-testid="format-panel"]')).toBeNull()
    expect(document.activeElement).toBe(mounted.trigger)
  })

  it('点外关；点面板内不关', () => {
    mounted = mountHarness()
    act(() => {
      panel().dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(document.querySelector('[data-testid="format-panel"]')).not.toBeNull()
    act(() => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    })
    expect(document.querySelector('[data-testid="format-panel"]')).toBeNull()
  })
})
