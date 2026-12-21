// @vitest-environment jsdom
/**
 * M1-272：命令栏「查找替换」一颗（App 级接线，jsdom 腿）。
 *
 * 只钉**结构事实**：栏上恰一颗（票面可机读断言原话「查找／替换相关命令栏入口数 === 1」）、
 * 标签恰四字、位置在「格式」之后且不带 caret、无活动文档置灰、title 写明两条键路。
 *
 * 点开后的行为（直进替换档、替换框与两个替换钮在 DOM）不在本文件钉：
 * 「mode 必须是 replace」由 `services/find-entry.test.ts` 拿假 view 钉死，
 * DOM 层由浏览器腿 e2e 草稿 `/tmp/m1-272-find-entry.spec.ts` 覆盖（入库归 QA）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from './App'
import { readHostBridge } from './services/electron-file-service'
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

/** 栏上**渲染行**的按钮（屏外量测行 `[data-measure-id]` 与栏上同构、不能算入口）。 */
function barButtons(): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('.app__commands button') ?? [])].filter(
    (button) => button.getAttribute('data-measure-id') === null,
  )
}

describe('M1-272 命令栏「查找替换」一颗', () => {
  it('查找／替换相关命令栏入口数 === 1（不与「查找」「替换」并列成两颗）', async () => {
    await mount()
    const related = barButtons().filter((button) => /查找|替换/.test(button.textContent ?? ''))
    expect(related).toHaveLength(1)
    expect(related[0]?.getAttribute('data-testid')).toBe('find-replace')
  })

  it('标签恰四字「查找替换」，图标是装饰（可访问名只由文字提供）', async () => {
    await mount()
    const button = container?.querySelector<HTMLElement>('[data-testid="find-replace"]') ?? null
    expect(button).not.toBeNull()
    const label = button!.querySelector('.app__cmd-label')
    expect(label?.textContent).toBe('查找替换')
    expect(label!.textContent).toHaveLength(4)
    // 图标 svg 是 aria-hidden 装饰，可访问名不靠 title 也不靠图标。
    const svg = button!.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })

  it('栏序在「格式」之后（编辑组内第二颗），且**不带** caret（它不是菜单，点了就执行）', async () => {
    await mount()
    const measureIds = [
      ...(container?.querySelectorAll('.app__cmd-measure button') ?? []),
    ].map((button) => button.getAttribute('data-measure-id'))
    expect(measureIds.indexOf('find-replace')).toBe(measureIds.indexOf('format-menu') + 1)
    expect(measureIds.indexOf('find-replace')).toBeLessThan(measureIds.indexOf('view-menu'))
    const button = container?.querySelector<HTMLElement>('[data-testid="find-replace"]') ?? null
    expect(button!.querySelector('.app__cmd-caret')).toBeNull()
    expect(button!.getAttribute('aria-haspopup')).toBeNull()
  })

  it('置灰口径与「格式」一致（同属编辑面：无活动文档一起置灰），标题写明两条键路', async () => {
    await mount()
    const button = container?.querySelector<HTMLButtonElement>('[data-testid="find-replace"]') ?? null
    const format = container?.querySelector<HTMLButtonElement>('[data-testid="format-menu"]') ?? null
    // 不在 jsdom 里断言「一定 disabled」：e2e 装置会预置一个空文档，activeId 非空。
    // 钉的是**同口径**——两者都作用于正文，任何时刻的可用态必须一起变。
    expect(button!.disabled).toBe(format!.disabled)
    expect(button!.getAttribute('title')).toBe('查找替换（Ctrl+F 查找 / Ctrl+H 替换）')
  })
})
