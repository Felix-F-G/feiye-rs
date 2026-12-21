// @vitest-environment jsdom
/**
 * M1-192 侧栏收起钮（spec v3 §4.2，票面验收 C1／C2）。
 *
 * 三件事在这里钉死：
 * 1. **钮永远在场**——`hasDocument` 为 false（「没有打开的文档」空态）时也要能收起侧栏，
 *    否则用户先关掉文档就再也叫不回那块宽度。
 * 2. **无障碍名字与快捷键提示同源**：`aria-label` 与 `title` 都是「隐藏侧栏（Ctrl+Shift+L）」
 *    （win 列；m1-294 起侧栏从 `Ctrl+\` 挪到 `Ctrl+Shift+L`），
 *    括号里的键位与键盘处理器必须逐字一致；两处文案漂移过（M1-192 spec v3 §4.2 注）。
 * 3. **图标是 16px 双 chevron**：`viewBox="0 0 16 16"`、`stroke-width="1.5"`、`fill="none"`、
 *    `aria-hidden`＋`focusable="false"`（不让 SVG 抢焦点、不重复念读）。
 *
 * 渲染走仓库惯例 createRoot + act + 原生 DOM 事件（零新依赖，先例 OutlinePanel 同区
 * 的 AppMenuBar.test.tsx / ErrorBoundary.test.tsx）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { OutlinePanel } from './OutlinePanel'
import { buildOutlineView, emptyOutlineView, type OutlineEntry } from './outline-model'

const HIDDEN_LABEL = '隐藏侧栏（Ctrl+Shift+L）'

interface Mounted {
  readonly container: HTMLElement
  readonly root: Root
  readonly collapses: () => number
  readonly selects: OutlineEntry[]
}

const mounted: Mounted[] = []

function mountPanel(
  options: { readonly hasDocument?: boolean; readonly markdown?: string } = {},
): Mounted {
  const hasDocument = options.hasDocument ?? true
  const view = hasDocument
    ? buildOutlineView('tab-1', options.markdown ?? '# 甲\n\n## 甲-一\n')
    : emptyOutlineView()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  let collapses = 0
  const selects: OutlineEntry[] = []
  act(() => {
    root.render(
      <OutlinePanel
        hasDocument={hasDocument}
        view={view}
        currentKey={null}
        onSelect={(entry) => {
          selects.push(entry)
        }}
        onCollapseSidebar={() => {
          collapses += 1
        }}
      />,
    )
  })
  const entry: Mounted = { container, root, collapses: () => collapses, selects }
  mounted.push(entry)
  return entry
}

afterEach(() => {
  for (const entry of mounted.splice(0)) {
    act(() => {
      entry.root.unmount()
    })
    entry.container.remove()
  }
})

function collapseButton(container: HTMLElement): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>('[data-testid="sidebar-collapse"]')
  expect(button, '标题行里必须有收起钮').not.toBeNull()
  return button!
}

describe('M1-192 §4.2：标题行第三子元素是收起钮', () => {
  it('钮在 `.outline__head` 内，且是 `<button type="button">`', () => {
    const { container } = mountPanel()
    const head = container.querySelector('.outline__head')
    expect(head).not.toBeNull()
    const button = collapseButton(container)
    expect(button.getAttribute('type')).toBe('button')
    expect(head!.contains(button)).toBe(true)
  })

  it('顺序＝标题、计数、收起钮（钮在最右）', () => {
    const { container } = mountPanel()
    const head = container.querySelector('.outline__head')!
    const children = Array.from(head.children)
    expect(children.map((node) => node.className)).toEqual([
      'outline__title',
      'outline__count',
      'outline__collapse',
    ])
    expect(children[2]!.getAttribute('data-testid')).toBe('sidebar-collapse')
  })

  it('没有打开的文档时钮仍在（空态也能收起）', () => {
    const { container } = mountPanel({ hasDocument: false })
    expect(container.querySelector('[data-testid="outline-empty"]')).not.toBeNull()
    expect(collapseButton(container)).not.toBeNull()
  })
})

describe('M1-192 §4.2：无障碍名字与快捷键提示逐字一致', () => {
  it('aria-label 与 title 都是「隐藏侧栏（Ctrl+Shift+L）」，键帽与真键逐字一致', () => {
    const { container } = mountPanel()
    const button = collapseButton(container)
    expect(button.getAttribute('aria-label')).toBe(HIDDEN_LABEL)
    expect(button.getAttribute('title')).toBe(HIDDEN_LABEL)
    // m1-294：侧栏键是 `Ctrl+Shift+L`（win 列）——文案里不许再留 1.12.0 前的 `Ctrl+\`，
    // 也不许出现转义残留的 `\\`。
    expect(HIDDEN_LABEL).toContain('Ctrl+Shift+L）')
    expect(HIDDEN_LABEL).not.toContain('\\\\')
    expect(HIDDEN_LABEL).not.toContain('Ctrl+\\）')
  })
})

describe('M1-192 §4.2：图标 16px 双 chevron，不进焦点链、不重复念读', () => {
  it('SVG 是 16×16、1.5 描边、无填充、aria-hidden', () => {
    const { container } = mountPanel()
    const svg = collapseButton(container).querySelector('svg')
    expect(svg, '收起钮里应有 SVG 图标').not.toBeNull()
    expect(svg!.getAttribute('viewBox')).toBe('0 0 16 16')
    expect(svg!.getAttribute('width')).toBe('16')
    expect(svg!.getAttribute('height')).toBe('16')
    expect(svg!.getAttribute('stroke-width')).toBe('1.5')
    expect(svg!.getAttribute('stroke')).toBe('currentColor')
    expect(svg!.getAttribute('fill')).toBe('none')
    expect(svg!.getAttribute('aria-hidden')).toBe('true')
    expect(svg!.getAttribute('focusable')).toBe('false')
  })

  it('两个 chevron 都朝左（收起方向）：`.outline__collapse` 类名在钮上', () => {
    const { container } = mountPanel()
    const button = collapseButton(container)
    expect(button.className).toBe('outline__collapse')
    // 双击提示：两个 path（`«`），不是一条。
    expect(button.querySelectorAll('svg path').length).toBe(2)
  })
})

describe('M1-192 C2：点钮只交回调，不碰标题选择', () => {
  it('点一次 onCollapseSidebar 恰一次，onSelect 零次', () => {
    const { container } = mountPanel()
    const button = collapseButton(container)
    act(() => {
      button.click()
    })
    const entry = mounted[mounted.length - 1]!
    expect(entry.collapses()).toBe(1)
    expect(entry.selects).toHaveLength(0)
  })

  it('标题行原有点击照旧（钮不影响标题项）', () => {
    const { container } = mountPanel({ markdown: '# 甲\n' })
    const item = container.querySelector<HTMLButtonElement>('[data-outline-key]')!
    act(() => {
      item.click()
    })
    const entry = mounted[mounted.length - 1]!
    expect(entry.selects).toHaveLength(1)
    expect(entry.collapses()).toBe(0)
  })
})
