// @vitest-environment jsdom
/**
 * W346 诊断打点接线单测（Chief #W363 自证①的接线腿）：真装配 MarkdownEditor
 * 切 mode（hybrid→source），阶段行 mode-reconfigure-begin → mode-reconfigure-end
 * → mode-switch-done 依序落盘。打点模块自身的顺序与字段面在
 * services/mode-switch-diag.test.ts；这里钉的是「重配 effect 里真的接了打点」。
 *
 * 桩法照 action-trace.test.ts：vi.mock 掉 diagnostics 的 report 出口全量收集
 * （mode-switch-diag 与本测试都解析到同一模块，mock 对两处同时生效）。
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor'
import type { HostDiagEntry } from '../shared/diag'

const reportCalls: HostDiagEntry[] = []
vi.mock('../services/diagnostics', () => ({
  reportRendererDiagnostic: (entry: HostDiagEntry): void => {
    reportCalls.push(entry)
  },
}))

// jsdom 没有布局：CM6 measure 走 `Range.getClientRects`，补空实现（ctrl-slash 同款）。
Range.prototype.getClientRects = () => ({ length: 0, item: () => null }) as unknown as DOMRectList

const DOC = '# w346 诊断\n\n| 甲 | 乙 |\n| - | - |\n| 1 | 2 |\n'

describe('W346 模式切换诊断打点接线（MarkdownEditor）', () => {
  let container: HTMLDivElement | null = null
  let root: Root | null = null

  beforeEach(() => {
    reportCalls.length = 0
  })
  afterEach(() => {
    act(() => {
      root?.unmount()
    })
    container?.remove()
    container = null
    root = null
  })

  it('mode hybrid→source：begin→end→done 依序落盘，字段面齐', async () => {
    const handle: { current: MarkdownEditorHandle | null } = { current: null }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    await act(async () => {
      root?.render(
        <MarkdownEditor ref={handle} docKey="w346-diag" value={DOC} onChange={() => {}} mode="hybrid" />,
      )
    })
    // 普通挂载腿本来就可能带一次重配（M1-108 凭据只挡切标签的新建腿）：先把挂载
    // 帧的 measure 出清（挂载的 requestMeasure 在下一帧才跑），再记基线，只钉
    // rerender 的增量行。
    await act(async () => {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    })
    const mountLineCount = reportCalls.length

    await act(async () => {
      root?.render(
        <MarkdownEditor ref={handle} docKey="w346-diag" value={DOC} onChange={() => {}} mode="source" />,
      )
    })
    // done 挂在 requestMeasure（下一帧 measure 周期）：等两帧 rAF 把它放出来。
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
      })
    }

    expect(reportCalls.slice(mountLineCount).map((entry) => entry.event)).toEqual([
      'mode-reconfigure-begin',
      'mode-reconfigure-end',
      'mode-switch-done',
    ])
    const begin = reportCalls[mountLineCount]!
    expect(begin.level).toBe('info')
    expect(begin.extra).toEqual({ mode: 'source', docLen: DOC.length })
    const end = reportCalls[mountLineCount + 1]!
    expect(end.extra!.mode).toBe('source')
    expect(end.extra!.docLen).toBe(DOC.length)
    expect(typeof end.extra!.ms).toBe('number')
    const done = reportCalls[mountLineCount + 2]!
    expect(done.extra!.mode).toBe('source')
    expect(done.extra!.docLen).toBe(DOC.length)
    // 本测试不走 App 的 start 行，switchStartedAt 未置位 → totalMs 缺位是预期。
    expect(done.extra!.totalMs).toBe(null)
  })
})
