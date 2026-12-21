// @vitest-environment jsdom
/**
 * M1-33 应用内版本可见面——设置面板版本行（红测先行，Chief 2026-11-15 令：
 * 红测可单独一笔入库，票面写明「红，实现未落」）。
 *
 * 契约两态（零新桥：只读既有 readHostBridge().describe()，渲染层不硬编码版本串）：
 * 有桥 → 画「应用 扉页 <ver>」一行（版本取自 describe() 返回值）；
 * 无桥（浏览器腿无 window.host）→ 不画版本行。
 * TDD 红绿证据（同笔入库，记账见票面）：红＝实现未落时收集崩（EXIT=1，
 * Failed to resolve import "./AppVersionRow"，收集 1 文件 0 用例）；绿＝实现落树后
 * 本文件 2/2、全量 117 文件 1746 条 EXIT=0。
 * jsdom 只在本文件启用（先例 ErrorBoundary.test.tsx；根配置保持 node）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppVersionRow } from './AppVersionRow'
import { readHostBridge } from '../services/electron-file-service'
import type { HostApi } from '../shared/api'

vi.mock('../services/electron-file-service', () => ({
  readHostBridge: vi.fn(),
}))

describe('M1-33 AppVersionRow（设置面板版本行）', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
  })

  it('有桥：画「应用 扉页 <ver>」一行，版本取自 describe() 不硬编码', async () => {
    vi.mocked(readHostBridge).mockReturnValue({
      describe: async () => ({ name: '扉页', version: '0.5.2.0', platform: 'win32' }),
    } as unknown as HostApi)
    await act(async () => {
      root.render(<AppVersionRow />)
    })
    const row = container.querySelector('[data-testid="app-version"]')
    expect(row).not.toBeNull()
    expect(row?.textContent).toContain('应用')
    expect(row?.textContent).toContain('扉页')
    expect(row?.textContent).toContain('0.5.2.0')
  })

  it('无桥（浏览器腿）：不画版本行', async () => {
    vi.mocked(readHostBridge).mockReturnValue(undefined)
    await act(async () => {
      root.render(<AppVersionRow />)
    })
    expect(container.querySelector('[data-testid="app-version"]')).toBeNull()
  })
})
