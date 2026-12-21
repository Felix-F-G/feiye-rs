// @vitest-environment jsdom
/**
 * M1-24 错误边界真实验证（Chief 令 2026-11-15：保底处理要在**真实渲染异常路径**上验证过）：
 * 子组件在 render 里真抛异常（不是手调 componentDidCatch），断言三件事——
 * 兜底卡真的画出来、report 走诊断契约（`react-render-error` + componentStack）、
 * 有桥/无桥两态的按钮与路径提示各自正确。
 * jsdom 只在本文件启用（根配置保持 node，perf 基准要干净环境；用法先例见根 vitest.config.ts 头注）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { readHostBridge } from './services/electron-file-service'

vi.mock('./services/electron-file-service', () => ({
  readHostBridge: vi.fn(() => undefined),
}))

/** render 即抛的子组件：真实走 React 的边界回退路径。 */
function Boom(): never {
  throw new Error('boom-渲染异常')
}

function Fine(): string {
  return '<p>正常内容</p>'
}

describe('ErrorBoundary（真实渲染异常路径）', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    // React 捕获到的渲染异常会照常打 console.error，测试输出静音
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  function mount(report: (entry: unknown) => void, children: React.ReactNode): void {
    act(() => {
      root.render(<ErrorBoundary report={report}>{children}</ErrorBoundary>)
    })
  }

  it('无异常时边界透明：子内容原样渲染', () => {
    mount(vi.fn(), <Fine />)
    expect(container.textContent).toContain('正常内容')
    expect(container.querySelector('.diag-fallback')).toBeNull()
  })

  it('渲染真抛异常 → 兜底卡画出 + report 走 react-render-error 契约', () => {
    const report = vi.fn()
    mount(report, <Boom />)

    const fallback = container.querySelector('.diag-fallback')
    expect(fallback).not.toBeNull()
    expect(container.querySelector('h1')?.textContent).toBe('界面出错了')
    expect(container.querySelector('.diag-fallback__message')?.textContent).toBe('boom-渲染异常')

    expect(report).toHaveBeenCalledTimes(1)
    const entry = report.mock.calls[0]?.[0] as {
      level: string
      event: string
      message: string
      stack?: string
      extra?: { componentStack?: string }
    }
    expect(entry.level).toBe('error')
    expect(entry.event).toBe('react-render-error')
    expect(entry.message).toBe('boom-渲染异常')
    expect(typeof entry.stack).toBe('string')
    // componentStack 的具体格式是 React 内部契约，只断言「有内容」不钉形状（M1-10 教训）
    expect((entry.extra?.componentStack ?? '').length).toBeGreaterThan(0)
  })

  it('无桥（浏览器腿）：不画「打开日志目录」按钮，路径提示走控制台口径', () => {
    vi.mocked(readHostBridge).mockReturnValue(undefined)
    mount(vi.fn(), <Boom />)

    expect(container.textContent).toContain('重载界面')
    expect(container.textContent).not.toContain('打开日志目录')
    expect(container.querySelector('.diag-fallback__path')?.textContent).toBe(
      '浏览器模式没有日志文件，错误详情在开发者工具控制台。',
    )
  })

  it('有桥：画「打开日志目录」按钮，日志路径异步取到后展示', async () => {
    const openLogsDir = vi.fn(() => Promise.resolve(true))
    vi.mocked(readHostBridge).mockReturnValue({
      diag: { logsPath: () => Promise.resolve('/mock/userData/logs'), openLogsDir },
    } as never)
    const report = vi.fn()
    mount(report, <Boom />)

    expect(container.textContent).toContain('打开日志目录')
    expect(container.querySelector('.diag-fallback__path')?.textContent).toBe('正在取日志目录…')
    await act(async () => {}) // 放空轮微任务：logsPath 的 Promise 落地
    expect(container.querySelector('.diag-fallback__path')?.textContent).toBe('/mock/userData/logs')
  })

  it('「打开日志目录」按钮点击 → openLogsDir 走桥', async () => {
    const openLogsDir = vi.fn(() => Promise.resolve(true))
    vi.mocked(readHostBridge).mockReturnValue({
      diag: { logsPath: () => Promise.resolve('/mock/userData/logs'), openLogsDir },
    } as never)
    mount(vi.fn(), <Boom />)

    const button = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === '打开日志目录',
    )
    expect(button).toBeDefined()
    await act(async () => {
      button?.click()
    })
    expect(openLogsDir).toHaveBeenCalledTimes(1)
  })
})
