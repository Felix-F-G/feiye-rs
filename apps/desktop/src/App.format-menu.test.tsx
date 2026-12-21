// @vitest-environment jsdom
/**
 * M1-271：命令栏「格式 ▾」与「更多」图标-only 的 App 级接线（jsdom 腿）。
 *
 * 只钉**结构事实**，不钉尺寸：jsdom 没有布局，量宽必须走浏览器腿（e2e 草稿
 * `/tmp/m1-271-format-menu.spec.ts`，入库归 QA）。这里钉三类易漏点：
 * ①「格式」钮真的在栏上、排在保存之后、带 popup 语义，点开有 30 项；
 * ② 面板读的是单源组表（项数＝组表合计，现 30），不是面板自己抄的一份；
 * ③「更多」删掉 `.app__cmd-label` 后量测行仍在且无 label（栏上那颗只在有收起时
 *   才渲染，jsdom 无布局收不起，其 aria-label／title 由 e2e 腿钉）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
import { COMMAND_MENU_GROUPS } from './services/command-groups'
import type { HostApi } from './shared/api'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
  hasNativeFiles: vi.fn(() => false),
  describeHostError: vi.fn((error: unknown) => String(error)),
}))

let root: Root | null = null
let container: HTMLDivElement | null = null

async function mount(): Promise<void> {
  await act(async () => {
    root?.render(<App />)
  })
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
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
  localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

describe('M1-271 命令栏「格式 ▾」与「更多」图标-only', () => {
  it('「格式」钮在栏上、排在「保存」之后、文字＝格式、带 popup 语义', async () => {
    await mount()
    const trigger = container?.querySelector<HTMLElement>('[data-testid="format-menu"]') ?? null
    expect(trigger).not.toBeNull()
    expect(trigger!.textContent).toContain('格式')
    expect(trigger!.getAttribute('aria-haspopup')).toBe('menu')
    expect(trigger!.getAttribute('aria-expanded')).toBe('false')

    // 栏序不靠布局：量测行与栏上同构、同序（保存 → 格式）。
    const measuredIds = [
      ...(container?.querySelectorAll<HTMLElement>('.app__cmd-measure button') ?? []),
    ].map((button) => button.getAttribute('data-measure-id'))
    expect(measuredIds.indexOf('format-menu')).toBe(measuredIds.indexOf('save') + 1)
  })

  it('点开「格式」→ 面板在场、项数＝面板三组之和（现 30）、三小标题（读单源表）', async () => {
    await mount()
    const trigger = container?.querySelector<HTMLButtonElement>('[data-testid="format-menu"]') ?? null
    expect(trigger).not.toBeNull()
    act(() => {
      trigger!.click()
    })
    const panel = container?.querySelector<HTMLElement>('[data-testid="format-panel"]') ?? null
    expect(panel).not.toBeNull()
    // 项数从单源组表现算：面板只渲染 格式／插入／段落 三组（m1-288 起组表多了「编辑」组，
    // 成员是粘贴为纯文本，只喂效率指南、不进「格式 ▾」面板），故按三组求和；
    // 组表全量 31 条与「不漏命令」由 command-groups ① 钉。
    const panelGroups = ['格式', '插入', '段落']
    const total = COMMAND_MENU_GROUPS.reduce(
      (sum, group) => sum + (panelGroups.includes(group.label) ? group.commands.length : 0),
      0,
    )
    expect(total).toBe(30)
    expect(panel!.querySelectorAll('[data-format-item]')).toHaveLength(total)
    expect(
      [...(panel!.querySelectorAll('.app__format-heading') ?? [])].map((node) => node.textContent),
    ).toEqual(['格式', '插入', '段落'])
    expect(trigger!.getAttribute('aria-expanded')).toBe('true')
  })

  it('「更多」量测行：有、无文字 label（图标-only 不会让屏外代量失真）', async () => {
    await mount()
    const measured = container?.querySelector<HTMLElement>('[data-measure-id="__more"]') ?? null
    expect(measured).not.toBeNull()
    expect(measured!.querySelector('.app__cmd-label')).toBeNull()
    // 图标还在：只剩 svg 时按钮不是空的（视觉占宽由 svg＋padding 决定）。
    expect(measured!.querySelector('svg')).not.toBeNull()
  })
})
